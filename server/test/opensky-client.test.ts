/**
 * 실제 HTTP 로 OAuth2 토큰 발급 → Bearer 호출 → 401 재발급 → 429 처리 흐름을 검증.
 * OpenSky 대신 로컬 가짜 서버를 띄운다 (문서의 요청/응답 형식을 그대로 흉내).
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { TokenManager } from '../src/opensky/auth';
import { OpenSkyClient } from '../src/opensky/client';
import { AuthError, RateLimitError } from '../src/opensky/errors';

interface Recorded {
  tokenBodies: URLSearchParams[];
  apiAuth: (string | undefined)[];
  apiQueries: URLSearchParams[];
}

const rec: Recorded = { tokenBodies: [], apiAuth: [], apiQueries: [] };
let tokenSeq = 0;
let expireNextToken = false;
let rateLimited = false;
let base = '';
let server: http.Server;

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'POST' && url.pathname === '/token') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = new URLSearchParams(raw);
        rec.tokenBodies.push(body);
        if (body.get('client_secret') !== 'secret') {
          res.writeHead(401).end('{"error":"invalid_client"}');
          return;
        }
        tokenSeq += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: `tok-${tokenSeq}`, expires_in: 1800, token_type: 'Bearer' }));
      });
      return;
    }
    if (url.pathname === '/api/states/all') {
      rec.apiAuth.push(req.headers.authorization);
      rec.apiQueries.push(url.searchParams);
      if (rateLimited) {
        res.writeHead(429, { 'X-Rate-Limit-Retry-After-Seconds': '1234' }).end();
        return;
      }
      if (expireNextToken && req.headers.authorization === 'Bearer tok-1') {
        expireNextToken = false;
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Rate-Limit-Remaining': '3996' });
      res.end(
        JSON.stringify({
          time: 1700000000,
          states: [
            ['71be01', 'KAL123  ', 'Republic of Korea', 1699999999, 1700000000, 126.9, 37.5, 9000, false, 230, 45, 2.5, null, 9100, '1234', false, 0, 4],
            ['71be02', null, 'Republic of Korea', null, 1700000000, null, null, null, false, null, null, null, null, null, null, false, 0, 0],
          ],
        }),
      );
      return;
    }
    if (url.pathname === '/api/tracks/all') {
      if (url.searchParams.get('icao24') === '000000') {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          icao24: url.searchParams.get('icao24'),
          callsign: 'KAL123  ',
          startTime: 1699990000,
          endTime: 1700000000,
          path: [
            [1699990000, 37.4, 126.4, 0, 120, true],
            [1700000000, 37.5, 126.9, 9000, 45, false],
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

function client(secret = 'secret') {
  const tm = new TokenManager({ tokenUrl: `${base}/token`, clientId: 'my-client', clientSecret: secret });
  return new OpenSkyClient({ apiBase: `${base}/api`, tokenManager: tm, extended: true, timeoutMs: 2000 });
}

describe('OpenSky client (OAuth2 client credentials)', () => {
  it('requests a token with the documented form body and sends it as Bearer', async () => {
    const c = client();
    const r = await c.getStates({ lamin: 37, lomin: 126.5, lamax: 38, lomax: 127.5 });

    const body = rec.tokenBodies.at(-1)!;
    assert.equal(body.get('grant_type'), 'client_credentials');
    assert.equal(body.get('client_id'), 'my-client');
    assert.equal(body.get('client_secret'), 'secret');
    assert.equal(rec.apiAuth.at(-1), 'Bearer tok-1');

    const q = rec.apiQueries.at(-1)!;
    assert.equal(q.get('lamin'), '37.0000');
    assert.equal(q.get('lomin'), '126.5000');
    assert.equal(q.get('lamax'), '38.0000');
    assert.equal(q.get('lomax'), '127.5000');
    assert.equal(q.get('extended'), '1');

    assert.equal(r.time, 1700000000);
    assert.equal(r.rate.remaining, 3996);
    assert.equal(r.states.length, 1, 'row without position is dropped');
    assert.equal(r.states[0].callsign, 'KAL123');
    assert.equal(r.states[0].category, 4);
  });

  it('reuses the token, then refreshes once on 401 and retries', async () => {
    const c = client();
    tokenSeq = 0;
    await c.getStates(null);
    const tokensBefore = rec.tokenBodies.length;
    await c.getStates(null);
    assert.equal(rec.tokenBodies.length, tokensBefore, 'token cached between calls');

    expireNextToken = true;
    const r = await c.getStates(null);
    assert.equal(r.states.length, 1);
    assert.equal(rec.tokenBodies.length, tokensBefore + 1, 'exactly one refresh');
    assert.equal(rec.apiAuth.at(-1), 'Bearer tok-2');
  });

  it('throws RateLimitError with Retry-After on 429', async () => {
    rateLimited = true;
    try {
      await assert.rejects(client().getStates(null), (err: unknown) => {
        assert.ok(err instanceof RateLimitError);
        assert.equal(err.retryAfterSec, 1234);
        return true;
      });
    } finally {
      rateLimited = false;
    }
  });

  it('reports bad credentials as AuthError', async () => {
    await assert.rejects(client('wrong').getStates(null), (err: unknown) => err instanceof AuthError);
  });

  it('works anonymously without Authorization header', async () => {
    const c = new OpenSkyClient({ apiBase: `${base}/api`, tokenManager: null, extended: false, timeoutMs: 2000 });
    await c.getStates(null);
    assert.equal(rec.apiAuth.at(-1), undefined);
    assert.equal(rec.apiQueries.at(-1)!.get('extended'), null);
  });

  it('parses tracks and maps 404 to null', async () => {
    const c = client();
    const t = await c.getTrack('71be01');
    assert.ok(t);
    assert.equal(t.callsign, 'KAL123');
    assert.equal(t.path.length, 2);
    assert.equal(t.path[1].baroAltitude, 9000);
    assert.equal(await c.getTrack('000000'), null);
  });
});
