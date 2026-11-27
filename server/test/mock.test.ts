import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { haversine } from '../../shared/geo';
import { MockSource } from '../src/mock/mock-source';

describe('MockSource', () => {
  it('is deterministic for the same seed', () => {
    const a = new MockSource({ scale: 1 });
    const b = new MockSource({ scale: 1 });
    const sa = a.getStates(null).states.slice(0, 20);
    const sb = b.getStates(null).states.slice(0, 20);
    assert.deepEqual(
      sa.map((s) => s.icao24),
      sb.map((s) => s.icao24),
    );
  });

  it('produces plenty of traffic around Seoul with valid fields', () => {
    const m = new MockSource({ scale: 1 });
    const r = m.getStates({ lamin: 36.5, lomin: 126, lamax: 38.5, lomax: 128 });
    assert.equal(r.source, 'mock');
    assert.ok(r.states.length >= 10, `only ${r.states.length} aircraft near Seoul`);
    for (const s of r.states) {
      assert.match(s.icao24, /^[0-9a-f]{6}$/);
      assert.ok(s.lat >= 36.5 && s.lat <= 38.5);
      assert.ok(s.track != null && s.track >= 0 && s.track < 360);
      assert.ok(s.velocity != null && s.velocity > 0);
    }
  });

  it('track ends near the current position', () => {
    const m = new MockSource({ scale: 1 });
    const plane = m.getStates(null).states.find((s) => !s.onGround && s.category !== 8);
    assert.ok(plane);
    const t = m.getTrack(plane.icao24);
    assert.ok(t.path.length > 1);
    const last = t.path[t.path.length - 1];
    // 샘플 간격(60s) 이내의 거리
    assert.ok(haversine(last.lat, last.lon, plane.lat, plane.lon) < (plane.velocity ?? 300) * 61);
    assert.equal(m.getTrack('ffffff').path.length, 0);
  });
});
