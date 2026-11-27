import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  angleDiff,
  bboxAround,
  closestApproach,
  destinationPoint,
  haversine,
  initialBearing,
  interpolateGreatCircle,
  lookAngles,
  normalizeLon,
} from './geo';

const near = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} ± ${tol}, got ${a}`);

describe('geo', () => {
  it('haversine: 1° of latitude ≈ 111.2 km', () => {
    near(haversine(0, 0, 1, 0), 111_195, 50);
  });

  it('destinationPoint is the inverse of bearing+distance', () => {
    const [lat, lon] = destinationPoint(37.5665, 126.978, 45, 100_000);
    near(haversine(37.5665, 126.978, lat, lon), 100_000, 1);
    near(initialBearing(37.5665, 126.978, lat, lon), 45, 0.01);
  });

  it('interpolateGreatCircle hits endpoints and midpoint distance', () => {
    const a = [37.46, 126.44] as const;
    const b = [35.77, 140.39] as const;
    const [l0, o0] = interpolateGreatCircle(a[0], a[1], b[0], b[1], 0);
    const [l1, o1] = interpolateGreatCircle(a[0], a[1], b[0], b[1], 1);
    near(l0, a[0], 1e-9);
    near(o0, a[1], 1e-9);
    near(l1, b[0], 1e-9);
    near(o1, b[1], 1e-9);
    const [lm, om] = interpolateGreatCircle(a[0], a[1], b[0], b[1], 0.5);
    near(haversine(a[0], a[1], lm, om), haversine(a[0], a[1], b[0], b[1]) / 2, 1);
  });

  it('normalizeLon / angleDiff wrap correctly', () => {
    near(normalizeLon(190), -170, 1e-9);
    near(normalizeLon(-181), 179, 1e-9);
    near(angleDiff(350, 10), 20, 1e-9);
    near(angleDiff(10, 350), -20, 1e-9);
  });

  it('bboxAround covers the radius', () => {
    const b = bboxAround(37.5, 127, 50_000);
    near(haversine(37.5, 127, b.lamax, 127), 50_000, 5);
    near(haversine(37.5, 127, 37.5, b.lomax), 50_000, 300); // 위선 위 거리 ≥ 대권 거리 (근사)
  });

  it('lookAngles: aircraft straight overhead is at elevation 90°', () => {
    const la = lookAngles(37.5, 127, 0, 37.5, 127, 10_000);
    near(la.elevation, 90, 1e-6);
    near(la.slantRange, 10_000, 1);
  });

  it('lookAngles: azimuth points east and elevation drops with distance', () => {
    const [lat, lon] = destinationPoint(37.5, 127, 90, 50_000);
    const la = lookAngles(37.5, 127, 0, lat, lon, 10_000);
    near(la.azimuth, 90, 0.5);
    // atan(10/50) ≈ 11.3°, 지구 곡률로 약간 더 낮다
    assert.ok(la.elevation < 11.31 && la.elevation > 10.5, `elevation ${la.elevation}`);
  });

  it('closestApproach: head-on aircraft arrives after distance/speed', () => {
    const [lat, lon] = destinationPoint(37.5, 127, 0, 30_000); // 북쪽 30km
    const ca = closestApproach(37.5, 127, lat, lon, 9000, 250, 180); // 남쪽으로 비행
    assert.ok(ca);
    near(ca.inSec, 120, 1);
    near(ca.groundDistance, 0, 50);
    near(ca.slantDistance, 9000, 50);
    assert.equal(ca.receding, false);
  });

  it('closestApproach: passing offset and receding cases', () => {
    // 북쪽 10km·동쪽 5km 에서 동쪽으로 비행 → 이미 지나감
    const [la0, lo0] = destinationPoint(37.5, 127, 0, 10_000);
    const [lat, lon] = destinationPoint(la0, lo0, 90, 5_000);
    const pass = closestApproach(37.5, 127, lat, lon, 0, 200, 90);
    assert.ok(pass);
    assert.equal(pass.receding, true);
    assert.equal(pass.inSec, 0);
    near(pass.groundDistance, Math.hypot(10_000, 5_000), 30);

    const [lat2, lon2] = destinationPoint(37.5, 127, 270, 20_000); // 서쪽 20km, 북쪽 5km 에서 동쪽으로
    const [lat3, lon3] = destinationPoint(lat2, lon2, 0, 5_000);
    const ca = closestApproach(37.5, 127, lat3, lon3, 0, 200, 90);
    assert.ok(ca);
    near(ca.inSec, 100, 2);
    near(ca.groundDistance, 5_000, 30);
  });

  it('closestApproach returns null without motion data', () => {
    assert.equal(closestApproach(0, 0, 1, 1, 0, null, 90), null);
    assert.equal(closestApproach(0, 0, 1, 1, 0, 0.2, 90), null);
  });
});
