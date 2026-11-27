/**
 * OpenSky 응답 배열 → 정규화된 객체 변환.
 *
 * states[i] 인덱스 (공식 문서 states-response):
 *  0 icao24 · 1 callsign · 2 origin_country · 3 time_position · 4 last_contact
 *  5 longitude · 6 latitude · 7 baro_altitude(m) · 8 on_ground · 9 velocity(m/s)
 * 10 true_track(deg) · 11 vertical_rate(m/s) · 12 sensors · 13 geo_altitude(m)
 * 14 squawk · 15 spi · 16 position_source · 17 category(extended=1)
 *
 * tracks path[i]: 0 time · 1 latitude · 2 longitude · 3 baro_altitude · 4 true_track · 5 on_ground
 */
import type { Aircraft, TrackPoint } from '../../../shared/types';

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s === '' ? null : s;
};

/** 위치가 없는 상태 벡터는 지도에 그릴 수 없으므로 null 반환 */
export function parseStateRow(row: unknown): Aircraft | null {
  if (!Array.isArray(row) || row.length < 17) return null;
  const icao24 = strOrNull(row[0]);
  const lon = numOrNull(row[5]);
  const lat = numOrNull(row[6]);
  if (!icao24 || lon == null || lat == null) return null;
  return {
    icao24: icao24.toLowerCase(),
    callsign: strOrNull(row[1]),
    country: strOrNull(row[2]) ?? '',
    timePosition: numOrNull(row[3]),
    lastContact: numOrNull(row[4]) ?? 0,
    lon,
    lat,
    baroAltitude: numOrNull(row[7]),
    onGround: row[8] === true,
    velocity: numOrNull(row[9]),
    track: numOrNull(row[10]),
    verticalRate: numOrNull(row[11]),
    geoAltitude: numOrNull(row[13]),
    squawk: strOrNull(row[14]),
    spi: row[15] === true,
    positionSource: numOrNull(row[16]) ?? 0,
    category: row.length > 17 ? numOrNull(row[17]) : null,
  };
}

export function parseStates(rows: unknown): Aircraft[] {
  if (!Array.isArray(rows)) return [];
  const out: Aircraft[] = [];
  for (const row of rows) {
    const a = parseStateRow(row);
    if (a) out.push(a);
  }
  return out;
}

export function parseTrackPath(path: unknown): TrackPoint[] {
  if (!Array.isArray(path)) return [];
  const out: TrackPoint[] = [];
  for (const p of path) {
    if (!Array.isArray(p)) continue;
    const time = numOrNull(p[0]);
    const lat = numOrNull(p[1]);
    const lon = numOrNull(p[2]);
    if (time == null || lat == null || lon == null) continue;
    out.push({ time, lat, lon, baroAltitude: numOrNull(p[3]), track: numOrNull(p[4]), onGround: p[5] === true });
  }
  return out;
}
