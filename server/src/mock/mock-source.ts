/**
 * Mock 데이터 소스 — OpenSky 가 막혀 있거나 크레딧을 아끼고 싶을 때.
 *
 * 각 비행기의 위치를 "시간의 함수"로 계산하므로 서버 상태가 없고,
 * 언제 요청해도 연속적이고 일관된 궤적이 나온다.
 *  - 여객기: 두 공항 사이를 대권항로로 왕복 (이륙·상승·순항·강하·착륙·지상 대기)
 *  - GA/헬기: 도시 주변을 저고도로 선회
 */
import type { Aircraft, BBox, StatesResponse, TrackPoint, TrackResponse } from '../../../shared/types';
import { destinationPoint, haversine, inBBox, initialBearing, interpolateGreatCircle, normalizeDeg } from '../../../shared/geo';
import { AIRLINES, AIRPORTS, COUNTRY_NAMES, GA_CENTERS, GA_PREFIX, ICAO_BLOCKS, ROUTE_WEIGHT, type Airport } from './data';

/** 결정적 의사난수 (mulberry32) — 재시작해도 같은 교통 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const V_LIFTOFF = 80; // m/s
const TAXI_SEC = 240; // 지상 이동(트랜스폰더 켜짐) 구간
const FT = 0.3048;

interface Leg {
  from: Airport;
  to: Airport;
  dist: number;
  callsign: string;
  cruiseAlt: number;
  vCruise: number;
  tClimb: number;
  tCruise: number;
  tDescent: number;
  /** 비행 시간 합 */
  tFlight: number;
}

interface Airliner {
  kind: 'airliner';
  icao24: string;
  country: string;
  category: number;
  legs: [Leg, Leg];
  turnaround: number;
  period: number;
  offset: number;
  geoOffset: number;
  squawk: string;
}

interface GaFlight {
  kind: 'ga';
  icao24: string;
  country: string;
  callsign: string;
  category: number;
  centerLat: number;
  centerLon: number;
  radius: number;
  speed: number;
  alt: number;
  clockwise: boolean;
  offset: number;
  squawk: string;
}

type MockAircraft = Airliner | GaFlight;

interface Sample {
  lat: number;
  lon: number;
  alt: number;
  velocity: number;
  track: number;
  vRate: number;
  onGround: boolean;
  callsign: string;
}

function makeLeg(from: Airport, to: Airport, callsign: string, rand: () => number): Leg {
  const dist = haversine(from.lat, from.lon, to.lat, to.lon);
  let cruiseAlt: number;
  let vCruise: number;
  if (dist < 600_000) {
    cruiseAlt = (20000 + Math.floor(rand() * 9) * 1000) * FT; // FL200–FL280
    vCruise = 190 + rand() * 25;
  } else if (dist < 2_000_000) {
    cruiseAlt = (31000 + Math.floor(rand() * 7) * 1000) * FT; // FL310–FL370
    vCruise = 220 + rand() * 20;
  } else {
    cruiseAlt = (34000 + Math.floor(rand() * 8) * 1000) * FT; // FL340–FL410
    vCruise = 235 + rand() * 22;
  }
  const climbRate = 8.5 + rand() * 2;
  const descentRate = 7 + rand() * 1.5;
  let tClimb = cruiseAlt / climbRate;
  let tDescent = cruiseAlt / descentRate;
  const vAvg = (V_LIFTOFF + vCruise) / 2;
  const dClimbDescent = vAvg * (tClimb + tDescent);
  let tCruise = 0;
  if (dClimbDescent >= dist) {
    // 너무 짧은 노선 → 순항 고도를 낮춘다
    const k = dist / dClimbDescent;
    tClimb *= k;
    tDescent *= k;
    cruiseAlt *= k;
  } else {
    tCruise = (dist - dClimbDescent) / vCruise;
  }
  return { from, to, dist, callsign, cruiseAlt, vCruise, tClimb, tCruise, tDescent, tFlight: tClimb + tCruise + tDescent };
}

/** 비행 시작 후 t초 시점의 이동 거리·고도·속도 */
function flightProfile(leg: Leg, t: number): { s: number; alt: number; v: number; vRate: number } {
  const { tClimb, tCruise, tDescent, vCruise, cruiseAlt } = leg;
  const dv = vCruise - V_LIFTOFF;
  if (t < tClimb) {
    return {
      s: V_LIFTOFF * t + (dv * t * t) / (2 * tClimb),
      alt: (cruiseAlt * t) / tClimb,
      v: V_LIFTOFF + (dv * t) / tClimb,
      vRate: cruiseAlt / tClimb,
    };
  }
  const sClimb = ((V_LIFTOFF + vCruise) / 2) * tClimb;
  if (t < tClimb + tCruise) {
    return { s: sClimb + vCruise * (t - tClimb), alt: cruiseAlt, v: vCruise, vRate: 0 };
  }
  const tau = Math.min(t - tClimb - tCruise, tDescent);
  return {
    s: sClimb + vCruise * tCruise + vCruise * tau - (dv * tau * tau) / (2 * tDescent),
    alt: cruiseAlt * (1 - tau / tDescent),
    v: vCruise - (dv * tau) / tDescent,
    vRate: -cruiseAlt / tDescent,
  };
}

export class MockSource {
  private readonly aircraft: MockAircraft[] = [];
  private readonly byIcao = new Map<string, MockAircraft>();
  private snapshotTime = -1;
  private snapshot: Aircraft[] = [];

  /**
   * @param scale 노선당 비행기 수 배율 (기본 2.5 → 전 세계 동시 비행 약 2~3천 대)
   */
  constructor({ seed = 20261127, scale = 2.5 }: { seed?: number; scale?: number } = {}) {
    const rand = mulberry32(seed);
    const usedIcao = new Set<string>();
    const icaoFor = (cc: string): string => {
      const [start, size] = ICAO_BLOCKS[cc] ?? [0x700000, 0x10000];
      for (;;) {
        const id = (start + Math.floor(rand() * size)).toString(16).padStart(6, '0');
        if (!usedIcao.has(id)) {
          usedIcao.add(id);
          return id;
        }
      }
    };
    const squawkFor = () =>
      Array.from({ length: 4 }, () => Math.floor(rand() * 8)).join('');

    // ── 여객기 ──
    for (const airline of AIRLINES) {
      for (const [hub, dests] of Object.entries(airline.routes)) {
        const a = AIRPORTS[hub];
        if (!a) continue;
        for (const dest of dests) {
          const b = AIRPORTS[dest];
          if (!b || b === a) continue;
          const dist = haversine(a.lat, a.lon, b.lat, b.lon);
          const weight = ROUTE_WEIGHT[`${hub}-${dest}`] ?? ROUTE_WEIGHT[`${dest}-${hub}`] ?? 1;
          const base = dist < 1_500_000 ? 2 : dist < 6_000_000 ? 1.6 : 1.3;
          const count = Math.max(1, Math.round((base * weight + rand() * 0.8) * scale));
          for (let i = 0; i < count; i++) {
            const num = 100 + Math.floor(rand() * 4400) * 2; // 짝수 = 출발편, +1 = 복편
            const out = makeLeg(a, b, `${airline.icao}${num}`, rand);
            const back = makeLeg(b, a, `${airline.icao}${num + 1}`, rand);
            const turnaround = (45 + rand() * 50) * 60;
            const period = out.tFlight + back.tFlight + 2 * turnaround;
            const ac: Airliner = {
              kind: 'airliner',
              icao24: icaoFor(airline.cc),
              country: COUNTRY_NAMES[airline.cc] ?? airline.cc,
              category: dist > 5_000_000 ? 6 : dist > 1_200_000 ? 4 : 3,
              legs: [out, back],
              turnaround,
              period,
              offset: rand() * period,
              geoOffset: (rand() - 0.3) * 200,
              squawk: squawkFor(),
            };
            this.aircraft.push(ac);
          }
        }
      }
    }

    // ── GA / 헬기 선회 ──
    for (let k = 0; k < Math.max(1, Math.round(scale * 1.6)); k++) {
      for (const code of GA_CENTERS) {
        const ap = AIRPORTS[code];
        if (!ap) continue;
        const [lat, lon] = destinationPoint(ap.lat, ap.lon, rand() * 360, 5_000 + rand() * 30_000);
        const heli = rand() < 0.35;
        const prefix = GA_PREFIX[ap.cc] ?? 'N';
        const tail =
          ap.cc === 'US'
            ? `${100 + Math.floor(rand() * 899)}${String.fromCharCode(65 + Math.floor(rand() * 26))}${String.fromCharCode(65 + Math.floor(rand() * 26))}`
            : `${1000 + Math.floor(rand() * 8999)}`;
        this.aircraft.push({
          kind: 'ga',
          icao24: icaoFor(ap.cc),
          country: COUNTRY_NAMES[ap.cc] ?? ap.cc,
          callsign: `${prefix}${tail}`,
          category: heli ? 8 : 2,
          centerLat: lat,
          centerLon: lon,
          radius: heli ? 2_000 + rand() * 5_000 : 4_000 + rand() * 12_000,
          speed: heli ? 40 + rand() * 25 : 50 + rand() * 25,
          alt: heli ? 250 + rand() * 500 : 600 + rand() * 1500,
          clockwise: rand() < 0.5,
          offset: rand() * 100_000,
          squawk: squawkFor(),
        });
      }
    }

    for (const ac of this.aircraft) this.byIcao.set(ac.icao24, ac);
  }

  get size(): number {
    return this.aircraft.length;
  }

  /** 시각 t(unix s)의 상태. 트랜스폰더가 꺼진 지상 대기 중이면 null */
  private sample(ac: MockAircraft, t: number): Sample | null {
    if (ac.kind === 'ga') {
      const angSpeed = ac.speed / ac.radius; // rad/s
      const ang = ((t + ac.offset) * angSpeed) % (2 * Math.PI);
      const deg = (ang * 180) / Math.PI;
      const bearingFromCenter = ac.clockwise ? deg : 360 - deg;
      const [lat, lon] = destinationPoint(ac.centerLat, ac.centerLon, bearingFromCenter, ac.radius);
      return {
        lat,
        lon,
        alt: ac.alt + 40 * Math.sin(ang * 3),
        velocity: ac.speed,
        track: normalizeDeg(bearingFromCenter + (ac.clockwise ? 90 : -90)),
        vRate: 40 * 3 * angSpeed * Math.cos(ang * 3),
        onGround: false,
        callsign: ac.callsign,
      };
    }

    let phase = (t + ac.offset) % ac.period;
    for (const leg of ac.legs) {
      // [taxi-out 대기] → 비행 → [taxi-in] 순서. 대기 시간 중 나머지는 송신 없음
      if (phase < ac.turnaround) {
        const untilDeparture = ac.turnaround - phase;
        if (untilDeparture <= TAXI_SEC) return this.groundSample(leg.from, leg.to, leg.callsign, untilDeparture);
        return null;
      }
      phase -= ac.turnaround;
      if (phase < leg.tFlight) {
        const p = flightProfile(leg, phase);
        const f = Math.min(1, p.s / leg.dist);
        const [lat, lon] = interpolateGreatCircle(leg.from.lat, leg.from.lon, leg.to.lat, leg.to.lon, f);
        const track =
          f < 0.999
            ? initialBearing(lat, lon, leg.to.lat, leg.to.lon)
            : initialBearing(leg.from.lat, leg.from.lon, leg.to.lat, leg.to.lon);
        return { lat, lon, alt: Math.max(0, p.alt), velocity: p.v, track, vRate: p.vRate, onGround: false, callsign: leg.callsign };
      }
      phase -= leg.tFlight;
      if (phase < TAXI_SEC) return this.groundSample(leg.to, leg.from, leg.callsign, phase);
    }
    return null;
  }

  private groundSample(at: Airport, toward: Airport, callsign: string, sec: number): Sample {
    const track = initialBearing(at.lat, at.lon, toward.lat, toward.lon);
    const [lat, lon] = destinationPoint(at.lat, at.lon, (track + 90) % 360, 300 + (sec % 60) * 8);
    return { lat, lon, alt: 0, velocity: 7, track, vRate: 0, onGround: true, callsign };
  }

  private toAircraft(ac: MockAircraft, s: Sample, t: number): Aircraft {
    const geoOffset = ac.kind === 'airliner' ? ac.geoOffset : 30;
    return {
      icao24: ac.icao24,
      callsign: s.callsign,
      country: ac.country,
      timePosition: t,
      lastContact: t,
      lon: Math.round(s.lon * 1e5) / 1e5,
      lat: Math.round(s.lat * 1e5) / 1e5,
      baroAltitude: s.onGround ? null : Math.round(s.alt * 100) / 100,
      onGround: s.onGround,
      velocity: Math.round(s.velocity * 100) / 100,
      track: Math.round(s.track * 100) / 100,
      verticalRate: Math.round(s.vRate * 100) / 100,
      geoAltitude: s.onGround ? null : Math.round((s.alt + geoOffset) * 100) / 100,
      squawk: ac.squawk,
      spi: false,
      positionSource: 0,
      category: ac.category,
    };
  }

  private statesAt(t: number): Aircraft[] {
    if (t === this.snapshotTime) return this.snapshot;
    const out: Aircraft[] = [];
    for (const ac of this.aircraft) {
      const s = this.sample(ac, t);
      if (s) out.push(this.toAircraft(ac, s, t));
    }
    this.snapshotTime = t;
    this.snapshot = out;
    return out;
  }

  getStates(bbox: BBox | null): StatesResponse {
    const nowMs = Date.now();
    const t = Math.floor(nowMs / 1000);
    const all = this.statesAt(t);
    const states = bbox ? all.filter((a) => inBBox(a.lat, a.lon, bbox)) : all;
    return {
      source: 'mock',
      time: t,
      serverTime: nowMs / 1000,
      fetchedAt: t,
      stale: false,
      nextRefreshSec: 5,
      scope: bbox ? 'bbox' : 'global',
      bbox,
      credits: { authenticated: false, remaining: null, dailyQuota: 0, lastCost: 0, retryAfterSec: null },
      notice: 'Mock 모드: 실제 항공기가 아닌 모의 데이터입니다.',
      states,
    };
  }

  getTrack(icao24: string): TrackResponse {
    const ac = this.byIcao.get(icao24);
    const empty: TrackResponse = { source: 'mock', icao24, callsign: null, startTime: null, endTime: null, path: [] };
    if (!ac) return empty;
    const now = Math.floor(Date.now() / 1000);
    const step = ac.kind === 'ga' ? 20 : 60;
    const span = ac.kind === 'ga' ? 15 * 60 : 3 * 3600;
    const path: TrackPoint[] = [];
    let callsign: string | null = null;
    for (let t = now - span; t <= now; t += step) {
      const s = this.sample(ac, t);
      if (!s) {
        path.length = 0; // 지상 대기 이전 구간은 다른 비행이므로 버린다
        continue;
      }
      if (callsign && s.callsign !== callsign) path.length = 0;
      callsign = s.callsign;
      path.push({ time: t, lat: s.lat, lon: s.lon, baroAltitude: s.onGround ? null : s.alt, track: s.track, onGround: s.onGround });
    }
    return {
      ...empty,
      callsign,
      startTime: path[0]?.time ?? null,
      endTime: path[path.length - 1]?.time ?? null,
      path,
    };
  }
}
