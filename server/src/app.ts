/**
 * Express 앱 — 프론트엔드는 이 서버의 /api/* 만 호출한다.
 *   GET /api/config               서버 설정 요약 (인증 여부 등, 비밀값 제외)
 *   GET /api/states?lamin&lomin&lamax&lomax[&source=mock|opensky]
 *   GET /api/track?icao24=abc123[&source=...]
 *   GET /api/health
 * 프로덕션에서는 web/dist 정적 파일도 함께 제공한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { BBox, ConfigResponse, DataSource } from '../../shared/types';
import type { AppConfig } from './config';
import type { MockSource } from './mock/mock-source';
import type { StatesService } from './states-service';

export interface AppDeps {
  config: AppConfig;
  states: StatesService;
  mock: MockSource;
}

const ICAO_RE = /^[0-9a-f]{6}$/;

function parseNum(v: unknown): number | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 쿼리의 bbox 검증. 없으면 null(전역), 잘못되면 문자열 오류 */
export function parseBBox(q: Request['query']): BBox | null | string {
  const keys = ['lamin', 'lomin', 'lamax', 'lomax'] as const;
  const present = keys.filter((k) => q[k] != null);
  if (present.length === 0) return null;
  if (present.length !== 4) return 'lamin, lomin, lamax, lomax 네 값을 모두 지정해야 합니다.';
  const [lamin, lomin, lamax, lomax] = keys.map((k) => parseNum(q[k]));
  if (lamin == null || lomin == null || lamax == null || lomax == null) return 'bbox 값은 숫자여야 합니다.';
  if (lamin < -90 || lamax > 90 || lamin >= lamax) return '위도 범위가 올바르지 않습니다.';
  if (lomin < -180 || lomax > 180) return '경도는 -180 ~ 180 범위여야 합니다.';
  // lomin > lomax 는 날짜변경선을 걸친 경우 → 서비스에서 전역 조회로 처리
  return { lamin, lomin, lamax, lomax };
}

export function createApp({ config, states, mock }: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(compression());

  // CORS — 같은 출처(Vite 프록시/정적 서빙)에서는 필요 없음. 다른 출처만 명시적으로 허용.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const pickSource = (req: Request): DataSource => {
    const q = req.query.source;
    if (config.allowSourceOverride && (q === 'mock' || q === 'opensky')) return q;
    return config.dataSource;
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now() / 1000 });
  });

  app.get('/api/config', (_req, res) => {
    const body: ConfigResponse = {
      defaultSource: config.dataSource,
      allowSourceOverride: config.allowSourceOverride,
      authenticated: config.opensky.credentials != null,
      dailyQuota: config.opensky.dailyQuota,
      ttl: { local: states.ttlSec('bbox'), global: states.ttlSec('global') },
      version: '0.1.0',
    };
    res.json(body);
  });

  app.get('/api/states', async (req, res) => {
    const bbox = parseBBox(req.query);
    if (typeof bbox === 'string') {
      res.status(400).json({ error: bbox });
      return;
    }
    if (pickSource(req) === 'mock') {
      res.json(mock.getStates(bbox && bbox.lomin <= bbox.lomax ? bbox : null));
      return;
    }
    const result = await states.getStates(bbox);
    res.status(result.status).json(result.body);
  });

  app.get('/api/track', async (req, res) => {
    const icao24 = typeof req.query.icao24 === 'string' ? req.query.icao24.toLowerCase() : '';
    if (!ICAO_RE.test(icao24)) {
      res.status(400).json({ error: 'icao24 는 6자리 16진수여야 합니다.' });
      return;
    }
    if (pickSource(req) === 'mock') {
      res.json(mock.getTrack(icao24));
      return;
    }
    const result = await states.getTrack(icao24);
    res.status(result.status).json(result.body);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // 프로덕션: 빌드된 프론트엔드 제공
  if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist, { index: 'index.html', maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(config.webDist, 'index.html'));
    });
  }

  // 예기치 못한 오류 — 내부 정보(스택, 비밀값)는 응답에 넣지 않는다
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] unhandled error', err);
    if (!res.headersSent) res.status(500).json({ error: '서버 내부 오류' });
  });

  return app;
}
