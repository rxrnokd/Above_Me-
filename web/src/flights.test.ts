import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Aircraft, StatesResponse } from '../../shared/types';
import { haversine } from '../../shared/geo';
import { FlightStore, mergeTrack } from './flights';

const T0 = 1_800_000_000;

function plane(over: Partial<Aircraft> = {}): Aircraft {
  return {
    icao24: 'abc123',
    callsign: 'TEST1',
    country: 'Test',
    timePosition: T0,
    lastContact: T0,
    lat: 37.5,
    lon: 127,
    baroAltitude: 10_000,
    onGround: false,
    velocity: 250,
    track: 90,
    verticalRate: 5,
    geoAltitude: 10_100,
    squawk: null,
    spi: false,
    positionSource: 0,
    category: null,
    ...over,
  };
}

function resp(states: Aircraft[], time = T0): StatesResponse {
  return {
    source: 'mock',
    time,
    serverTime: time,
    fetchedAt: time,
    stale: false,
    nextRefreshSec: 10,
    scope: 'bbox',
    bbox: null,
    credits: { authenticated: false, remaining: null, dailyQuota: 0, lastCost: null, retryAfterSec: null },
    states,
  };
}

describe('FlightStore dead reckoning', () => {
  it('extrapolates position and altitude from velocity, track and vertical rate', () => {
    const s = new FlightStore();
    s.ingest(resp([plane()]), T0);
    const f = s.flights.get('abc123')!;
    s.step(f, T0 + 10);
    // 동쪽으로 250 m/s × 10 s = 2.5 km
    assert.ok(Math.abs(haversine(37.5, 127, f.lat, f.lon) - 2500) < 5, `moved ${haversine(37.5, 127, f.lat, f.lon)}`);
    assert.ok(Math.abs(f.lat - 37.5) < 1e-4);
    assert.ok(Math.abs((f.alt ?? 0) - 10_050) < 0.01);
  });

  it('stops extrapolating after the maximum horizon', () => {
    const s = new FlightStore();
    s.ingest(resp([plane()]), T0);
    const f = s.flights.get('abc123')!;
    s.step(f, T0 + 180);
    const at180 = f.lon;
    s.step(f, T0 + 1000);
    assert.equal(f.lon, at180);
  });

  it('blends into a corrected track without jumping', () => {
    const s = new FlightStore();
    s.ingest(resp([plane()]), T0);
    const f = s.flights.get('abc123')!;
    const now = T0 + 20;
    s.step(f, now);
    const shownLat = f.lat;
    const shownLon = f.lon;

    // 새 보고: 실제로는 북쪽으로 약간 비켜 있었고 방향도 바뀜
    s.ingest(resp([plane({ timePosition: T0 + 18, lastContact: T0 + 18, lat: 37.51, lon: 127.05, track: 80 })], T0 + 18), now);
    s.step(f, now);
    assert.ok(Math.abs(f.lat - shownLat) < 1e-9, 'no jump at the moment of update');
    assert.ok(Math.abs(f.lon - shownLon) < 1e-9);

    // 2.5초 블렌딩 후에는 새 데이터 기준 추정과 일치
    s.step(f, now + 3);
    const s2 = new FlightStore();
    s2.ingest(resp([plane({ timePosition: T0 + 18, lastContact: T0 + 18, lat: 37.51, lon: 127.05, track: 80 })], T0 + 18), now + 3);
    const ref = s2.flights.get('abc123')!;
    s2.step(ref, now + 3);
    assert.ok(Math.abs(f.lat - ref.lat) < 1e-9 && Math.abs(f.lon - ref.lon) < 1e-9);
    assert.ok(Math.abs(f.hdg - 80) < 1e-9);
  });

  it('ignores a re-delivered (cached) report and removes vanished aircraft', () => {
    const s = new FlightStore();
    s.ingest(resp([plane()]), T0);
    const f = s.flights.get('abc123')!;
    s.ingest(resp([plane()]), T0 + 5);
    assert.equal(f.offT, 0, 'same report must not reset blending');
    assert.equal(f.trail.length, 1);

    s.ingest(resp([]), T0 + 10);
    assert.equal(s.flights.size, 0);
    // 다시 나타나면 항적을 이어 붙인다
    s.ingest(resp([plane({ timePosition: T0 + 30, lon: 127.1 })]), T0 + 30);
    assert.equal(s.flights.get('abc123')!.trail.length, 2);
  });

  it('merges server track, local trail and the live position in time order', () => {
    const s = new FlightStore();
    s.ingest(resp([plane()]), T0);
    const f = s.flights.get('abc123')!;
    const merged = mergeTrack(
      [
        { time: T0 - 600, lat: 37.4, lon: 126.5, baroAltitude: 3000, track: 90, onGround: false },
        { time: T0 - 300, lat: 37.45, lon: 126.8, baroAltitude: 8000, track: 90, onGround: false },
      ],
      f,
    );
    assert.equal(merged.length, 4);
    assert.ok(merged.every((p, i) => i === 0 || p.t > merged[i - 1].t));
  });
});
