/**
 * 비행기 상태 저장소 + 추측항법(dead reckoning).
 *
 * 업데이트 간격(익명 10~120초) 사이에는 마지막 보고 위치에서
 *   위치(t) = 기준위치 + 속도벡터 × (t − time_position)
 * 로 추정해서 매 프레임 그린다. 새 데이터가 오면 "지금 화면에 보이는 위치"와
 * "새 데이터로 추정한 위치"의 차이를 보정 오프셋으로 저장하고 2.5초에 걸쳐
 * 0으로 줄여서, 순간이동 없이 부드럽게 새 궤적으로 합류시킨다.
 */
import type { Aircraft, StatesResponse, TrackPoint } from '../../shared/types';
import { angleDiff, normalizeDeg } from '../../shared/geo';

/** 위도 1° 당 미터 */
const M_PER_DEG = 111_194.93;
/** 추정을 이어갈 최대 시간 (이후에는 정지) */
const MAX_EXTRAPOLATE_SEC = 180;
const MAX_EXTRAPOLATE_ALT_SEC = 60;
const BLEND_SEC = 2.5;
const MAX_TRAIL = 240;

/** 서버 시각에 맞춘 시계 — OpenSky 타임스탬프와 같은 기준으로 추정하기 위해 */
export class ServerClock {
  private offset = 0;
  private samples: number[] = [];

  sync(serverTime: number): void {
    this.samples.push(serverTime - Date.now() / 1000);
    if (this.samples.length > 7) this.samples.shift();
    const sorted = [...this.samples].sort((a, b) => a - b);
    this.offset = sorted[Math.floor(sorted.length / 2)];
  }

  now(): number {
    return Date.now() / 1000 + this.offset;
  }
}

export interface TrailPoint {
  t: number;
  lat: number;
  lon: number;
  alt: number | null;
}

export interface Flight {
  id: string;
  data: Aircraft;
  /** 정렬·색상용 대표 고도 (m) */
  altitude: number | null;

  // 추측항법 기준
  baseT: number;
  baseLat: number;
  baseLon: number;
  vLat: number; // deg/s
  vLon: number; // deg/s
  baseAlt: number | null;
  vAlt: number;
  heading: number;

  // 보정 오프셋
  offLat: number;
  offLon: number;
  offHdg: number;
  offAlt: number;
  offT: number;

  // 매 프레임 계산되는 현재 추정값
  lat: number;
  lon: number;
  alt: number | null;
  hdg: number;

  trail: TrailPoint[];
}

function smoothFade(dt: number): number {
  if (dt <= 0) return 1;
  if (dt >= BLEND_SEC) return 0;
  const x = dt / BLEND_SEC;
  return 1 - x * x * (3 - 2 * x);
}

function bestAltitude(a: Aircraft): number | null {
  if (a.onGround) return 0;
  return a.baroAltitude ?? a.geoAltitude;
}

function setBase(f: Flight, a: Aircraft, fallbackT: number): void {
  const t = a.timePosition ?? a.lastContact ?? fallbackT;
  const v = a.velocity ?? 0;
  const hdg = a.track ?? f.heading ?? 0;
  const rad = (hdg * Math.PI) / 180;
  const cosLat = Math.max(0.05, Math.cos((a.lat * Math.PI) / 180));
  f.baseT = t;
  f.baseLat = a.lat;
  f.baseLon = a.lon;
  f.vLat = a.track == null ? 0 : (v * Math.cos(rad)) / M_PER_DEG;
  f.vLon = a.track == null ? 0 : (v * Math.sin(rad)) / (M_PER_DEG * cosLat);
  f.baseAlt = bestAltitude(a);
  f.vAlt = a.onGround ? 0 : (a.verticalRate ?? 0);
  f.heading = hdg;
  f.altitude = bestAltitude(a);
  f.data = a;
}

/** 오프셋을 제외한 순수 추정 위치 */
function predict(f: Flight, now: number): { lat: number; lon: number; alt: number | null } {
  const maxDt = f.data.onGround ? 30 : MAX_EXTRAPOLATE_SEC;
  const dt = Math.max(-5, Math.min(maxDt, now - f.baseT));
  const altDt = Math.max(-5, Math.min(MAX_EXTRAPOLATE_ALT_SEC, dt));
  return {
    lat: f.baseLat + f.vLat * dt,
    lon: f.baseLon + f.vLon * dt,
    alt: f.baseAlt == null ? null : Math.max(0, f.baseAlt + f.vAlt * altDt),
  };
}

export class FlightStore {
  readonly flights = new Map<string, Flight>();
  /** 고도 오름차순 (높은 비행기가 위에 그려지도록) */
  list: Flight[] = [];
  /** 화면에서 사라진 비행기의 항적 (다시 나타나면 이어 붙임) */
  private trailCache = new Map<string, TrailPoint[]>();
  lastResponse: StatesResponse | null = null;

  clear(): void {
    for (const f of this.flights.values()) this.trailCache.set(f.id, f.trail);
    this.flights.clear();
    this.list = [];
    this.lastResponse = null;
  }

  ingest(resp: StatesResponse, now: number): void {
    this.lastResponse = resp;
    const seen = new Set<string>();

    for (const a of resp.states) {
      seen.add(a.icao24);
      let f = this.flights.get(a.icao24);
      if (!f) {
        f = {
          id: a.icao24,
          data: a,
          altitude: null,
          baseT: 0,
          baseLat: a.lat,
          baseLon: a.lon,
          vLat: 0,
          vLon: 0,
          baseAlt: null,
          vAlt: 0,
          heading: a.track ?? 0,
          offLat: 0,
          offLon: 0,
          offHdg: 0,
          offAlt: 0,
          offT: 0,
          lat: a.lat,
          lon: a.lon,
          alt: null,
          hdg: a.track ?? 0,
          trail: this.trailCache.get(a.icao24) ?? [],
        };
        this.trailCache.delete(a.icao24);
        setBase(f, a, resp.time);
        this.flights.set(f.id, f);
        this.pushTrail(f, a, resp.time);
        this.step(f, now);
        continue;
      }

      const t = a.timePosition ?? a.lastContact ?? resp.time;
      if (t === f.baseT && a.lat === f.baseLat && a.lon === f.baseLon) {
        f.data = a; // 같은 보고(캐시 응답) — 추정 궤적 유지
        continue;
      }

      // 현재 화면 위치를 기억 → 새 기준으로 바꾼 뒤 차이를 오프셋으로
      this.step(f, now);
      const shownLat = f.lat;
      const shownLon = f.lon;
      const shownHdg = f.hdg;
      const shownAlt = f.alt;
      setBase(f, a, resp.time);
      const p = predict(f, now);
      let dLat = shownLat - p.lat;
      let dLon = shownLon - p.lon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      // 0.5° (~50km) 이상 차이는 데이터 점프로 보고 보정하지 않음
      if (Math.abs(dLat) > 0.5 || Math.abs(dLon) > 0.5) {
        dLat = 0;
        dLon = 0;
      }
      f.offLat = dLat;
      f.offLon = dLon;
      f.offHdg = angleDiff(f.heading, shownHdg);
      f.offAlt = shownAlt != null && p.alt != null ? shownAlt - p.alt : 0;
      f.offT = now;
      this.pushTrail(f, a, t);
    }

    for (const [id, f] of this.flights) {
      if (!seen.has(id)) {
        this.trailCache.set(id, f.trail);
        this.flights.delete(id);
      }
    }
    if (this.trailCache.size > 3000) {
      const drop = this.trailCache.size - 2500;
      let i = 0;
      for (const k of this.trailCache.keys()) {
        if (i++ >= drop) break;
        this.trailCache.delete(k);
      }
    }

    this.list = [...this.flights.values()].sort((a, b) => (a.altitude ?? -1) - (b.altitude ?? -1));
  }

  private pushTrail(f: Flight, a: Aircraft, t: number): void {
    const last = f.trail[f.trail.length - 1];
    if (last && (last.t >= t || (last.lat === a.lat && last.lon === a.lon))) return;
    f.trail.push({ t, lat: a.lat, lon: a.lon, alt: bestAltitude(a) });
    if (f.trail.length > MAX_TRAIL) f.trail.splice(0, f.trail.length - MAX_TRAIL);
  }

  /** 한 비행기의 현재 추정 위치 계산 */
  step(f: Flight, now: number): void {
    const p = predict(f, now);
    const k = smoothFade(now - f.offT);
    f.lat = p.lat + f.offLat * k;
    let lon = p.lon + f.offLon * k;
    if (lon > 180 || lon < -180) lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    f.lon = lon;
    f.alt = p.alt == null ? null : Math.max(0, p.alt + f.offAlt * k);
    f.hdg = normalizeDeg(f.heading + f.offHdg * k);
  }

  /** 모든 비행기 위치를 now 시점으로 갱신 (매 프레임) */
  stepAll(now: number): void {
    for (const f of this.list) this.step(f, now);
  }

  /** 추정 위치 (상태를 바꾸지 않음) — 하늘 시점에서 진행 방향 계산용 */
  peek(f: Flight, now: number): { lat: number; lon: number } {
    const p = predict(f, now);
    const k = smoothFade(now - f.offT);
    return { lat: p.lat + f.offLat * k, lon: p.lon + f.offLon * k };
  }
}

/** 서버 경로 + 브라우저가 모은 항적 + 현재 위치를 이어 붙인다 */
export function mergeTrack(server: TrackPoint[] | null, f: Flight): TrailPoint[] {
  const out: TrailPoint[] = [];
  let lastT = -Infinity;
  if (server) {
    for (const p of server) {
      out.push({ t: p.time, lat: p.lat, lon: p.lon, alt: p.onGround ? 0 : p.baroAltitude });
      lastT = p.time;
    }
  }
  for (const p of f.trail) {
    if (p.t > lastT + 1) out.push(p);
  }
  out.push({ t: Infinity, lat: f.lat, lon: f.lon, alt: f.alt });
  return out;
}
