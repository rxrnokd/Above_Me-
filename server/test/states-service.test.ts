import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StatesResponse } from '../../shared/types';
import { RateLimitError, UpstreamError } from '../src/opensky/errors';
import { StatesService, creditCost, snapBBox } from '../src/states-service';
import { FakeUpstream, fakeClock, testConfig } from './helpers';

const SEOUL = { lamin: 37.1, lomin: 126.6, lamax: 37.9, lomax: 127.4 };

describe('credit cost & snapping (docs table)', () => {
  it('maps area to credits', () => {
    assert.equal(creditCost(10), 1);
    assert.equal(creditCost(25), 1);
    assert.equal(creditCost(26), 2);
    assert.equal(creditCost(100), 2);
    assert.equal(creditCost(399), 3);
    assert.equal(creditCost(401), 4);
    assert.equal(creditCost(null), 4);
  });

  it('snaps outward to the grid', () => {
    assert.deepEqual(snapBBox(SEOUL, 0.5), { lamin: 37, lomin: 126.5, lamax: 38, lomax: 127.5 });
    assert.deepEqual(snapBBox({ lamin: -89.9, lomin: -179.9, lamax: 89.9, lomax: 179.9 }, 1), {
      lamin: -90,
      lomin: -180,
      lamax: 90,
      lomax: 180,
    });
  });
});

describe('StatesService caching', () => {
  it('serves repeated and nearby requests from cache', async () => {
    const up = new FakeUpstream();
    const clock = fakeClock();
    const svc = new StatesService(testConfig(), up, clock.now);

    const r1 = await svc.getStates(SEOUL);
    assert.equal(r1.status, 200);
    const body = r1.body as StatesResponse;
    assert.equal(body.scope, 'bbox');
    assert.deepEqual(body.bbox, { lamin: 37, lomin: 126.5, lamax: 38, lomax: 127.5 });
    assert.equal(body.states.length, 1);
    assert.equal(body.credits.lastCost, 1);
    assert.equal(body.credits.remaining, 390);

    // 살짝 이동한 요청 → 같은 스냅 bbox 안 → 업스트림 호출 없음
    await svc.getStates({ lamin: 37.2, lomin: 126.7, lamax: 37.95, lomax: 127.45 });
    assert.equal(up.calls.length, 1);

    // 익명 지역 TTL 30s 경과 후 재호출
    clock.advance(31);
    await svc.getStates(SEOUL);
    assert.equal(up.calls.length, 2);
  });

  it('dedupes concurrent identical requests', async () => {
    const up = new FakeUpstream();
    const svc = new StatesService(testConfig(), up);
    await Promise.all([svc.getStates(SEOUL), svc.getStates(SEOUL), svc.getStates(SEOUL)]);
    assert.equal(up.calls.length, 1);
  });

  it('uses a global query for large areas and answers bbox requests from it', async () => {
    const up = new FakeUpstream();
    const svc = new StatesService(testConfig(), up);
    const big = await svc.getStates({ lamin: 30, lomin: 120, lamax: 45, lomax: 140 }); // 300 sq° > 100
    assert.equal((big.body as StatesResponse).scope, 'global');
    assert.equal(up.calls[0], null);

    const local = await svc.getStates(SEOUL);
    assert.equal(up.calls.length, 1, 'fresh global cache must cover the bbox request');
    const states = (local.body as StatesResponse).states;
    assert.deepEqual(
      states.map((s) => s.icao24),
      ['aaaaaa'],
    );
  });

  it('upgrades to global when many distinct bboxes are requested', async () => {
    const up = new FakeUpstream();
    const svc = new StatesService(testConfig(), up);
    for (let i = 0; i < 4; i++) {
      await svc.getStates({ lamin: 10 + i * 5, lomin: 10, lamax: 11 + i * 5, lomax: 11 });
    }
    assert.equal(up.calls.length, 4);
    assert.equal(up.calls[3], null, '4th distinct bbox becomes a global request');
  });

  it('stretches TTL when credits run low and respects resolution floor', () => {
    const up = new FakeUpstream();
    const svc = new StatesService(testConfig({ ttlLocalSec: 1 }), up);
    assert.equal(svc.ttlSec('bbox'), 10, 'anonymous resolution is 10s');
    up.authenticated = true;
    assert.equal(svc.ttlSec('bbox'), 5, 'authenticated resolution is 5s');
  });

  it('applies low-credit multipliers', async () => {
    const up = new FakeUpstream();
    const svc = new StatesService(testConfig(), up);
    up.remaining = 80; // 20% of 400
    await svc.getStates(SEOUL);
    assert.equal(svc.ttlSec('bbox'), 60);
    up.remaining = 20; // 5%
    await svc.getStates({ lamin: 10, lomin: 10, lamax: 11, lomax: 11 });
    assert.equal(svc.ttlSec('bbox'), 120);
  });
});

describe('StatesService failures', () => {
  it('serves stale data during a 429 back-off and stops calling upstream', async () => {
    const up = new FakeUpstream();
    const clock = fakeClock();
    const svc = new StatesService(testConfig(), up, clock.now);
    await svc.getStates(SEOUL);

    clock.advance(31);
    up.fail = new RateLimitError(3600);
    const r = await svc.getStates(SEOUL);
    assert.equal(r.status, 200);
    const body = r.body as StatesResponse;
    assert.equal(body.stale, true);
    assert.match(body.error ?? '', /크레딧/);
    assert.equal(body.credits.remaining, 0);
    assert.equal(body.credits.retryAfterSec, 3600);
    assert.ok(body.nextRefreshSec > 3000);

    const callsBefore = up.calls.length;
    clock.advance(60);
    await svc.getStates(SEOUL);
    assert.equal(up.calls.length, callsBefore, 'no upstream calls during back-off');
  });

  it('returns 503 with retry hint when nothing is cached, then backs off exponentially', async () => {
    const up = new FakeUpstream();
    const clock = fakeClock();
    const svc = new StatesService(testConfig(), up, clock.now);
    up.fail = new UpstreamError('OpenSky 오류 (HTTP 502)', 502);

    const r1 = await svc.getStates(SEOUL);
    assert.equal(r1.status, 503);
    assert.equal((r1.body as { retryAfterSec: number }).retryAfterSec, 5);

    clock.advance(6);
    const r2 = await svc.getStates(SEOUL);
    assert.equal((r2.body as { retryAfterSec: number }).retryAfterSec, 10);

    clock.advance(11);
    up.fail = null;
    const r3 = await svc.getStates(SEOUL);
    assert.equal(r3.status, 200);
  });
});
