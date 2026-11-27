/**
 * OpenSky 호출을 크레딧 한도 안에서 관리하는 캐시 계층.
 *
 * 핵심 전략
 *  1) bbox 를 격자(기본 0.5°)에 맞춰 바깥으로 스냅 → 조금씩 움직여도 같은 캐시 키
 *  2) 신선한 "전역" 캐시가 있으면 어떤 bbox 요청이든 거기서 잘라서 응답 (비용 0)
 *  3) 스냅 후 면적이 크면(>100 sq°) 처음부터 전역 조회 (비용 4로 모두가 재사용)
 *  4) 서로 다른 bbox 요청이 짧은 시간에 몰리면 전역 조회로 승격 (크레딧 낭비/캐시 우회 방지)
 *  5) 같은 키 동시 요청은 하나의 업스트림 호출로 합침 + 업스트림 호출 간 최소 간격
 *  6) TTL 은 인증 여부·남은 크레딧(X-Rate-Limit-Remaining)에 따라 자동으로 늘어남
 *  7) 429 → Retry-After 만큼, 기타 오류 → 지수 백오프. 그동안 이전 데이터(stale)로 응답
 */
import type { Aircraft, BBox, CreditInfo, ErrorResponse, StatesResponse, TrackResponse } from '../../shared/types';
import { bboxArea } from '../../shared/geo';
import type { AppConfig } from './config';
import type { UpstreamStates, UpstreamTrack } from './opensky/client';
import { RateLimitError, describeError } from './opensky/errors';

export interface StatesUpstream {
  readonly authenticated: boolean;
  getStates(bbox: BBox | null): Promise<UpstreamStates>;
  getTrack(icao24: string): Promise<UpstreamTrack | null>;
}

export interface ServiceResult<T> {
  status: number;
  body: T | ErrorResponse;
}

interface Plan {
  key: string;
  scope: 'global' | 'bbox';
  bbox: BBox | null;
  cost: number;
}

interface CacheEntry extends Plan {
  time: number;
  states: Aircraft[];
  fetchedAt: number;
  expiresAt: number;
}

interface TrackEntry {
  data: TrackResponse;
  expiresAt: number;
}

const GLOBAL_PLAN: Plan = { key: 'global', scope: 'global', bbox: null, cost: 4 };
const MAX_ENTRIES = 64;
/** 응답에서 요청 bbox 바깥 여유분 (deg) */
const RESPONSE_MARGIN_DEG = 0.25;

/** 문서의 /states/all 크레딧 표: ≤25 → 1, 25–100 → 2, 100–400 → 3, >400/전역 → 4 */
export function creditCost(areaSqDeg: number | null): number {
  if (areaSqDeg == null) return 4;
  if (areaSqDeg <= 25) return 1;
  if (areaSqDeg <= 100) return 2;
  if (areaSqDeg <= 400) return 3;
  return 4;
}

export function snapBBox(b: BBox, grid: number): BBox {
  const floor = (v: number) => Math.floor(v / grid + 1e-9) * grid;
  const ceil = (v: number) => Math.ceil(v / grid - 1e-9) * grid;
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    lamin: r(Math.max(-90, floor(b.lamin))),
    lamax: r(Math.min(90, ceil(b.lamax))),
    lomin: r(Math.max(-180, floor(b.lomin))),
    lomax: r(Math.min(180, ceil(b.lomax))),
  };
}

function contains(outer: BBox, inner: BBox): boolean {
  return (
    outer.lamin <= inner.lamin && outer.lamax >= inner.lamax && outer.lomin <= inner.lomin && outer.lomax >= inner.lomax
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class StatesService {
  private readonly cfg: AppConfig;
  private readonly upstream: StatesUpstream;
  private readonly now: () => number;

  private entries = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<CacheEntry>>();
  private recentBboxFetches: { key: string; at: number }[] = [];

  private backoffUntil = 0;
  private errorStreak = 0;
  private lastError: string | null = null;
  private remaining: number | null = null;
  private lastCost: number | null = null;
  private retryAfterSec: number | null = null;

  private upstreamGate: Promise<void> = Promise.resolve();
  private lastUpstreamAt = 0;

  private tracks = new Map<string, TrackEntry>();
  private trackInflight = new Map<string, Promise<TrackResponse>>();
  private trackBackoffUntil = 0;

  constructor(cfg: AppConfig, upstream: StatesUpstream, now: () => number = Date.now) {
    this.cfg = cfg;
    this.upstream = upstream;
    this.now = now;
  }

  // ── public ────────────────────────────────────────────────

  credits(): CreditInfo {
    return {
      authenticated: this.upstream.authenticated,
      remaining: this.remaining,
      dailyQuota: this.cfg.opensky.dailyQuota,
      lastCost: this.lastCost,
      retryAfterSec: this.now() < this.backoffUntil ? this.retryAfterSec : null,
    };
  }

  ttlSec(scope: 'global' | 'bbox'): number {
    const auth = this.upstream.authenticated;
    const c = this.cfg.cache;
    let ttl = scope === 'global' ? (c.ttlGlobalSec ?? (auth ? 60 : 120)) : (c.ttlLocalSec ?? (auth ? 10 : 30));
    // 시간 해상도(익명 10s / 로그인 5s)보다 자주 받아도 같은 데이터
    ttl = Math.max(ttl, auth ? 5 : 10);
    const quota = this.cfg.opensky.dailyQuota;
    if (this.remaining != null && quota > 0) {
      const ratio = this.remaining / quota;
      if (ratio < 0.1) ttl *= 4;
      else if (ratio < 0.25) ttl *= 2;
    }
    return ttl;
  }

  async getStates(req: BBox | null): Promise<ServiceResult<StatesResponse>> {
    const now = this.now();
    this.prune(now);

    const fresh = this.findFresh(req, now);
    if (fresh) return { status: 200, body: this.respond(fresh, req, false) };

    if (now < this.backoffUntil) return this.staleOrError(req, now);

    let plan = this.plan(req);
    if (plan.scope === 'bbox' && this.bboxPressure(now, plan.key)) plan = GLOBAL_PLAN;

    try {
      const entry = await this.fetchEntry(plan);
      return { status: 200, body: this.respond(entry, req, false) };
    } catch (err) {
      this.recordFailure(err);
      return this.staleOrError(req, this.now());
    }
  }

  async getTrack(icao24: string): Promise<ServiceResult<TrackResponse>> {
    const now = this.now();
    const cached = this.tracks.get(icao24);
    if (cached && cached.expiresAt > now) return { status: 200, body: cached.data };
    if (now < this.trackBackoffUntil) {
      if (cached) return { status: 200, body: cached.data };
      return { status: 429, body: { error: '경로 조회 크레딧이 잠시 소진되었습니다.', retryAfterSec: Math.ceil((this.trackBackoffUntil - now) / 1000) } };
    }

    let p = this.trackInflight.get(icao24);
    if (!p) {
      p = this.schedule(() => this.upstream.getTrack(icao24))
        // 경로(/tracks)는 states 와 별도 크레딧 버킷이므로 잔량을 섞지 않는다
        .then((t): TrackResponse => {
          return {
            source: 'opensky',
            icao24,
            callsign: t?.callsign ?? null,
            startTime: t?.startTime ?? null,
            endTime: t?.endTime ?? null,
            path: t?.path ?? [],
          };
        })
        .finally(() => this.trackInflight.delete(icao24));
      this.trackInflight.set(icao24, p);
    }
    try {
      const data = await p;
      this.tracks.set(icao24, { data, expiresAt: this.now() + this.cfg.cache.trackTtlSec * 1000 });
      if (this.tracks.size > 200) this.tracks.delete(this.tracks.keys().next().value as string);
      return { status: 200, body: data };
    } catch (err) {
      if (err instanceof RateLimitError) this.trackBackoffUntil = this.now() + err.retryAfterSec * 1000;
      else this.trackBackoffUntil = this.now() + 30_000;
      if (cached) return { status: 200, body: { ...cached.data, error: describeError(err) } };
      return { status: err instanceof RateLimitError ? 429 : 502, body: { error: describeError(err) } };
    }
  }

  // ── planning / cache lookup ───────────────────────────────

  plan(req: BBox | null): Plan {
    if (!req || req.lomin > req.lomax) return GLOBAL_PLAN;
    const snapped = snapBBox(req, this.cfg.cache.gridDeg);
    const area = bboxArea(snapped);
    if (area > this.cfg.cache.globalThresholdSqDeg) return GLOBAL_PLAN;
    return {
      key: `b:${snapped.lamin},${snapped.lomin},${snapped.lamax},${snapped.lomax}`,
      scope: 'bbox',
      bbox: snapped,
      cost: creditCost(area),
    };
  }

  private findFresh(req: BBox | null, now: number): CacheEntry | null {
    const g = this.entries.get('global');
    if (g && g.expiresAt > now) return g;
    if (!req) return null;
    for (const e of this.entries.values()) {
      if (e.bbox && e.expiresAt > now && contains(e.bbox, req)) return e;
    }
    return null;
  }

  private findStale(req: BBox | null, now: number): CacheEntry | null {
    const maxAge = this.cfg.cache.staleMaxSec * 1000;
    let best: CacheEntry | null = null;
    for (const e of this.entries.values()) {
      if (now - e.fetchedAt > maxAge) continue;
      const covers = e.scope === 'global' || (req != null && e.bbox != null && contains(e.bbox, req));
      if (covers && (!best || e.fetchedAt > best.fetchedAt)) best = e;
    }
    return best;
  }

  /** 최근 전역 TTL 동안 서로 다른 bbox 를 이미 3개 가져왔는데 또 새 bbox 가 필요하면 전역 한 번이 더 경제적 */
  private bboxPressure(now: number, nextKey: string): boolean {
    const windowMs = this.ttlSec('global') * 1000;
    this.recentBboxFetches = this.recentBboxFetches.filter((f) => now - f.at < windowMs);
    const keys = new Set(this.recentBboxFetches.map((f) => f.key));
    keys.add(nextKey);
    return keys.size >= 4;
  }

  // ── upstream ──────────────────────────────────────────────

  /** 업스트림 호출 사이 최소 간격 보장 */
  private schedule<T>(fn: () => Promise<T>): Promise<T> {
    const gate = this.upstreamGate.then(async () => {
      const wait = this.lastUpstreamAt + this.cfg.cache.minUpstreamIntervalMs - this.now();
      if (wait > 0) await sleep(wait);
      this.lastUpstreamAt = this.now();
    });
    this.upstreamGate = gate.catch(() => undefined);
    return gate.then(fn);
  }

  private fetchEntry(plan: Plan): Promise<CacheEntry> {
    const existing = this.inflight.get(plan.key);
    if (existing) return existing;

    const p = this.schedule(() => this.upstream.getStates(plan.bbox))
      .then((res): CacheEntry => {
        const now = this.now();
        if (res.rate.remaining != null) this.remaining = res.rate.remaining;
        this.lastCost = plan.cost;
        this.errorStreak = 0;
        this.lastError = null;
        this.retryAfterSec = null;
        if (plan.scope === 'bbox') this.recentBboxFetches.push({ key: plan.key, at: now });
        const entry: CacheEntry = {
          ...plan,
          time: res.time,
          states: res.states,
          fetchedAt: now,
          expiresAt: now + this.ttlSec(plan.scope) * 1000,
        };
        this.entries.delete(plan.key);
        this.entries.set(plan.key, entry);
        return entry;
      })
      .finally(() => this.inflight.delete(plan.key));

    this.inflight.set(plan.key, p);
    return p;
  }

  private recordFailure(err: unknown): void {
    const now = this.now();
    this.lastError = describeError(err);
    if (err instanceof RateLimitError) {
      this.retryAfterSec = err.retryAfterSec;
      this.remaining = 0;
      this.backoffUntil = now + err.retryAfterSec * 1000;
      return;
    }
    this.errorStreak += 1;
    const backoffSec = Math.min(300, 5 * 2 ** (this.errorStreak - 1));
    this.retryAfterSec = backoffSec;
    this.backoffUntil = now + backoffSec * 1000;
    console.warn(`[opensky] ${this.lastError} — ${backoffSec}s 후 재시도`);
  }

  // ── response ──────────────────────────────────────────────

  private staleOrError(req: BBox | null, now: number): ServiceResult<StatesResponse> {
    const stale = this.findStale(req, now);
    const waitSec = Math.max(1, Math.ceil((this.backoffUntil - now) / 1000));
    const error = this.lastError ?? 'OpenSky 데이터를 가져오지 못했습니다.';
    if (stale) return { status: 200, body: this.respond(stale, req, true, error, waitSec) };
    const status = this.retryAfterSec != null && this.remaining === 0 ? 429 : 503;
    return { status, body: { error, retryAfterSec: waitSec } };
  }

  private respond(
    entry: CacheEntry,
    req: BBox | null,
    stale: boolean,
    error?: string,
    waitSec?: number,
  ): StatesResponse {
    const now = this.now();
    let states = entry.states;
    if (req) {
      const m = RESPONSE_MARGIN_DEG;
      states = states.filter(
        (a) => a.lat >= req.lamin - m && a.lat <= req.lamax + m && a.lon >= req.lomin - m && a.lon <= req.lomax + m,
      );
    }
    const nextRefreshSec = stale ? (waitSec ?? 10) : Math.max(1, (entry.expiresAt - now) / 1000);
    return {
      source: 'opensky',
      time: entry.time,
      serverTime: now / 1000,
      fetchedAt: entry.fetchedAt / 1000,
      stale,
      nextRefreshSec: Math.round(nextRefreshSec * 10) / 10,
      scope: entry.scope,
      bbox: entry.bbox,
      credits: this.credits(),
      ...(error ? { error } : {}),
      states,
    };
  }

  private prune(now: number): void {
    const maxAge = this.cfg.cache.staleMaxSec * 1000;
    for (const [k, e] of this.entries) {
      if (now - e.fetchedAt > maxAge) this.entries.delete(k);
    }
    while (this.entries.size > MAX_ENTRIES) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
  }
}
