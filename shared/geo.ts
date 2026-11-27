/**
 * 지리 계산 유틸 — 서버(mock 생성)와 프론트(추측항법·레이더)가 함께 사용.
 * 거리 단위는 모두 미터, 각도는 degree.
 */
import type { BBox } from './types';

export const EARTH_RADIUS_M = 6_371_008.8;
const DEG = Math.PI / 180;

export const toRad = (deg: number): number => deg * DEG;
export const toDeg = (rad: number): number => rad / DEG;

/** 경도를 [-180, 180) 범위로 */
export function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** 각도를 [0, 360) 범위로 */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 두 각의 최소 차이 (b - a), [-180, 180) */
export function angleDiff(a: number, b: number): number {
  return normalizeDeg(b - a + 180) - 180;
}

/** 대권 거리 (haversine) */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dp = (lat2 - lat1) * DEG;
  const dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** 출발점에서 도착점을 향하는 초기 방위각 (북=0, 시계방향) */
export function initialBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dl = (lon2 - lon1) * DEG;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return normalizeDeg(toDeg(Math.atan2(y, x)));
}

/** 시작점에서 방위각 bearing 으로 distance 만큼 대권을 따라 이동한 지점 [lat, lon] */
export function destinationPoint(lat: number, lon: number, bearing: number, distance: number): [number, number] {
  const d = distance / EARTH_RADIUS_M;
  const t = bearing * DEG;
  const p1 = lat * DEG;
  const l1 = lon * DEG;
  const sinP2 = Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t);
  const p2 = Math.asin(Math.max(-1, Math.min(1, sinP2)));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * sinP2);
  return [toDeg(p2), normalizeLon(toDeg(l2))];
}

/** 대권 위의 중간점 (f=0 → 시작, f=1 → 끝) [lat, lon] */
export function interpolateGreatCircle(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  f: number,
): [number, number] {
  const d = haversine(lat1, lon1, lat2, lon2) / EARTH_RADIUS_M;
  if (d < 1e-12) return [lat1, lon1];
  const p1 = lat1 * DEG;
  const l1 = lon1 * DEG;
  const p2 = lat2 * DEG;
  const l2 = lon2 * DEG;
  const a = Math.sin((1 - f) * d) / Math.sin(d);
  const b = Math.sin(f * d) / Math.sin(d);
  const x = a * Math.cos(p1) * Math.cos(l1) + b * Math.cos(p2) * Math.cos(l2);
  const y = a * Math.cos(p1) * Math.sin(l1) + b * Math.cos(p2) * Math.sin(l2);
  const z = a * Math.sin(p1) + b * Math.sin(p2);
  return [toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))), normalizeLon(toDeg(Math.atan2(y, x)))];
}

/** 중심에서 반경 radius(m)를 덮는 bbox. 경도는 ±180 을 넘을 수 있음(호출 측에서 처리). */
export function bboxAround(lat: number, lon: number, radius: number): BBox {
  const dLat = toDeg(radius / EARTH_RADIUS_M);
  const cosLat = Math.max(Math.cos(lat * DEG), 0.01);
  const dLon = Math.min(180, dLat / cosLat);
  return {
    lamin: Math.max(-90, lat - dLat),
    lamax: Math.min(90, lat + dLat),
    lomin: lon - dLon,
    lomax: lon + dLon,
  };
}

export function bboxArea(b: BBox): number {
  return (b.lamax - b.lamin) * (b.lomax - b.lomin);
}

export function inBBox(lat: number, lon: number, b: BBox): boolean {
  return lat >= b.lamin && lat <= b.lamax && lon >= b.lomin && lon <= b.lomax;
}

// ── 관측자 기준 방위각/고도각 (하늘 시점 레이더) ──────────────────────

const WGS84_A = 6_378_137;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);

function ecef(lat: number, lon: number, h: number): [number, number, number] {
  const p = lat * DEG;
  const l = lon * DEG;
  const sinP = Math.sin(p);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinP * sinP);
  return [
    (n + h) * Math.cos(p) * Math.cos(l),
    (n + h) * Math.cos(p) * Math.sin(l),
    (n * (1 - WGS84_E2) + h) * sinP,
  ];
}

/** 관측자 기준 지역 동(e)·북(n)·천정(u) 좌표 (m). 지구 곡률이 반영됨. */
export function enu(
  obsLat: number,
  obsLon: number,
  obsH: number,
  lat: number,
  lon: number,
  h: number,
): { e: number; n: number; u: number } {
  const [x0, y0, z0] = ecef(obsLat, obsLon, obsH);
  const [x1, y1, z1] = ecef(lat, lon, h);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const p = obsLat * DEG;
  const l = obsLon * DEG;
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  const sl = Math.sin(l);
  const cl = Math.cos(l);
  return {
    e: -sl * dx + cl * dy,
    n: -sp * cl * dx - sp * sl * dy + cp * dz,
    u: cp * cl * dx + cp * sl * dy + sp * dz,
  };
}

export interface LookAngles {
  /** 방위각 (deg, 북=0, 시계방향) */
  azimuth: number;
  /** 고도각 (deg, 수평선=0, 천정=90) */
  elevation: number;
  /** 관측자-비행기 직선 거리 (m) */
  slantRange: number;
}

export function lookAngles(
  obsLat: number,
  obsLon: number,
  obsH: number,
  lat: number,
  lon: number,
  h: number,
): LookAngles {
  const { e, n, u } = enu(obsLat, obsLon, obsH, lat, lon, h);
  const horiz = Math.hypot(e, n);
  return {
    azimuth: normalizeDeg(toDeg(Math.atan2(e, n))),
    elevation: toDeg(Math.atan2(u, horiz)),
    slantRange: Math.hypot(e, n, u),
  };
}

export interface ClosestApproach {
  /** 지금부터 최근접까지 남은 시간(초). 이미 멀어지는 중이면 0 */
  inSec: number;
  /** 최근접 시 지표 거리 (m) */
  groundDistance: number;
  /** 최근접 시 직선 거리 (고도 포함, m) */
  slantDistance: number;
  /** 이미 최근접을 지나 멀어지는 중인지 */
  receding: boolean;
}

/**
 * 현재 속도·진행 방향이 유지된다고 가정했을 때 관측자에게 가장 가까워지는 시점.
 * 관측자 중심 국지 평면(ENU)에서 직선 운동으로 근사 — 수백 km 이내에서 충분히 정확.
 *   p(t) = p0 + v·t  →  t* = -(p0·v)/|v|²
 */
export function closestApproach(
  obsLat: number,
  obsLon: number,
  lat: number,
  lon: number,
  altitude: number,
  velocity: number | null,
  track: number | null,
): ClosestApproach | null {
  if (velocity == null || track == null || velocity < 1) return null;
  const { e, n } = enu(obsLat, obsLon, 0, lat, lon, 0);
  const vx = velocity * Math.sin(track * DEG);
  const vy = velocity * Math.cos(track * DEG);
  const tStar = -(e * vx + n * vy) / (vx * vx + vy * vy);
  const receding = tStar <= 0;
  const t = receding ? 0 : tStar;
  const ground = Math.hypot(e + vx * t, n + vy * t);
  return {
    inSec: t,
    groundDistance: ground,
    slantDistance: Math.hypot(ground, Math.max(0, altitude)),
    receding,
  };
}
