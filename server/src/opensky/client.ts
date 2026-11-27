/**
 * OpenSky REST API 클라이언트 (서버 전용).
 *   GET {apiBase}/states/all?lamin&lomin&lamax&lomax[&extended=1]
 *   GET {apiBase}/tracks/all?icao24=xxxxxx&time=0   (실험적 엔드포인트)
 */
import type { Aircraft, BBox, TrackPoint } from '../../../shared/types';
import type { TokenManager } from './auth';
import { RateLimitError, UpstreamError } from './errors';
import { parseStates, parseTrackPath } from './parse';

export interface RateInfo {
  /** X-Rate-Limit-Remaining */
  remaining: number | null;
}

export interface UpstreamStates {
  time: number;
  states: Aircraft[];
  rate: RateInfo;
}

export interface UpstreamTrack {
  icao24: string;
  callsign: string | null;
  startTime: number | null;
  endTime: number | null;
  path: TrackPoint[];
  rate: RateInfo;
}

export interface OpenSkyClientOptions {
  apiBase: string;
  tokenManager: TokenManager | null;
  extended: boolean;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

function headerNumber(res: Response, name: string): number | null {
  const v = res.headers.get(name);
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export class OpenSkyClient {
  private readonly opts: OpenSkyClientOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OpenSkyClientOptions) {
    this.opts = opts;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  get authenticated(): boolean {
    return this.opts.tokenManager != null;
  }

  async getStates(bbox: BBox | null): Promise<UpstreamStates> {
    const url = new URL(`${this.opts.apiBase}/states/all`);
    if (bbox) {
      // 네 값을 모두 넣어야 bbox 조회가 된다 (WGS84 십진 도수)
      url.searchParams.set('lamin', bbox.lamin.toFixed(4));
      url.searchParams.set('lomin', bbox.lomin.toFixed(4));
      url.searchParams.set('lamax', bbox.lamax.toFixed(4));
      url.searchParams.set('lomax', bbox.lomax.toFixed(4));
    }
    if (this.opts.extended) url.searchParams.set('extended', '1');

    const res = await this.request(url);
    const json = (await res.json()) as { time?: unknown; states?: unknown };
    return {
      time: typeof json.time === 'number' ? json.time : Math.floor(Date.now() / 1000),
      // 해당 범위에 비행기가 없으면 states 가 null 로 온다
      states: parseStates(json.states ?? []),
      rate: { remaining: headerNumber(res, 'X-Rate-Limit-Remaining') },
    };
  }

  /** 실시간 경로. 진행 중인 비행이 없으면 null (HTTP 404) */
  async getTrack(icao24: string): Promise<UpstreamTrack | null> {
    const url = new URL(`${this.opts.apiBase}/tracks/all`);
    url.searchParams.set('icao24', icao24);
    url.searchParams.set('time', '0');
    const res = await this.request(url, { allow404: true });
    if (res.status === 404) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const json = (await res.json()) as Record<string, unknown>;
    // 문서 표에는 'calllsign' 오타가 있어 두 키 모두 확인
    const cs = json.callsign ?? json.calllsign;
    return {
      icao24,
      callsign: typeof cs === 'string' && cs.trim() ? cs.trim() : null,
      startTime: typeof json.startTime === 'number' ? json.startTime : null,
      endTime: typeof json.endTime === 'number' ? json.endTime : null,
      path: parseTrackPath(json.path),
      rate: { remaining: headerNumber(res, 'X-Rate-Limit-Remaining') },
    };
  }

  private async request(url: URL, { allow404 = false, retried = false } = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'above-me/0.1' };
    const tm = this.opts.tokenManager;
    if (tm) headers.Authorization = `Bearer ${await tm.getToken()}`;

    const res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(this.opts.timeoutMs) });

    if (res.status === 401 && tm && !retried) {
      // 토큰 만료(30분) → 재발급 후 한 번만 재시도
      await res.body?.cancel().catch(() => undefined);
      tm.invalidate();
      return this.request(url, { allow404, retried: true });
    }
    if (res.status === 429) {
      await res.body?.cancel().catch(() => undefined);
      const retryAfter = headerNumber(res, 'X-Rate-Limit-Retry-After-Seconds') ?? 60;
      throw new RateLimitError(Math.max(1, retryAfter));
    }
    if (res.ok || (allow404 && res.status === 404)) return res;

    await res.body?.cancel().catch(() => undefined);
    const msg =
      res.status === 401 || res.status === 403
        ? `OpenSky 인증 거부 (HTTP ${res.status})`
        : res.status === 400
          ? 'OpenSky 요청 형식 오류 (HTTP 400)'
          : `OpenSky 오류 (HTTP ${res.status})`;
    throw new UpstreamError(msg, res.status);
  }
}
