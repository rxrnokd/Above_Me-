/**
 * 서버 설정 — 저장소 루트의 `.env` 를 읽어 들인다.
 * 인증 정보(client secret)는 이 프로세스 안에서만 쓰이고 프론트엔드로 절대 내려가지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DataSource } from '../../shared/types';

export const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

function loadDotEnv(): void {
  const file = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(file)) return;
  try {
    // Node 20.12+ 내장 .env 로더 (이미 설정된 환경 변수는 덮어쓰지 않음)
    process.loadEnvFile(file);
  } catch (err) {
    console.warn(`[config] .env 를 읽지 못했습니다: ${(err as Error).message}`);
  }
}

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v == null || v.trim() === '' ? fallback : v.trim();
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function optionalNum(name: string): number | null {
  const raw = process.env[name];
  if (raw == null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null || raw.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

interface Credentials {
  clientId: string;
  clientSecret: string;
}

function readCredentials(): Credentials | null {
  const clientId = str('OPENSKY_CLIENT_ID');
  const clientSecret = str('OPENSKY_CLIENT_SECRET');
  if (clientId && clientSecret) return { clientId, clientSecret };

  const file = str('OPENSKY_CREDENTIALS_FILE');
  if (!file) return null;
  const resolved = path.isAbsolute(file) ? file : path.join(ROOT_DIR, file);
  try {
    // OpenSky 계정 페이지에서 내려받는 credentials.json 형식: { "clientId": "...", "clientSecret": "..." }
    const json = JSON.parse(fs.readFileSync(resolved, 'utf8')) as Partial<Credentials>;
    if (json.clientId && json.clientSecret) return { clientId: json.clientId, clientSecret: json.clientSecret };
    console.warn(`[config] ${resolved} 에 clientId/clientSecret 이 없습니다.`);
  } catch (err) {
    console.warn(`[config] 자격 증명 파일을 읽지 못했습니다 (${resolved}): ${(err as Error).message}`);
  }
  return null;
}

export interface AppConfig {
  port: number;
  host: string;
  dataSource: DataSource;
  allowSourceOverride: boolean;
  corsOrigins: string[];
  webDist: string;
  /** Mock 교통량 배율 */
  mockScale: number;
  opensky: {
    apiBase: string;
    tokenUrl: string;
    credentials: Credentials | null;
    extended: boolean;
    timeoutMs: number;
    dailyQuota: number;
  };
  cache: {
    /** 지역(bbox) 조회 캐시 TTL — null 이면 인증 여부에 따라 자동 */
    ttlLocalSec: number | null;
    /** 전역 조회 캐시 TTL — null 이면 자동 */
    ttlGlobalSec: number | null;
    /** 업스트림 오류 시 이전 데이터를 대신 내줄 최대 나이 */
    staleMaxSec: number;
    /** bbox 를 이 격자(deg)에 맞춰 바깥쪽으로 스냅 → 캐시 재사용률 ↑ */
    gridDeg: number;
    /** 스냅된 bbox 면적이 이보다 크면 전역 조회로 전환 (sq deg) */
    globalThresholdSqDeg: number;
    /** 업스트림 호출 사이 최소 간격 */
    minUpstreamIntervalMs: number;
    /** 경로(track) 캐시 TTL */
    trackTtlSec: number;
  };
}

export function loadConfig(argv: string[] = process.argv): AppConfig {
  loadDotEnv();
  const credentials = readCredentials();
  const forcedMock = argv.includes('--mock');
  const envSource = str('DATA_SOURCE', 'opensky').toLowerCase();
  const dataSource: DataSource = forcedMock || envSource === 'mock' ? 'mock' : 'opensky';

  return {
    port: num('PORT', 8787),
    host: str('HOST', '127.0.0.1'),
    dataSource,
    allowSourceOverride: bool('ALLOW_SOURCE_OVERRIDE', true),
    corsOrigins: str('CORS_ORIGINS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    webDist: path.join(ROOT_DIR, 'web', 'dist'),
    mockScale: Math.min(10, Math.max(0.2, num('MOCK_SCALE', 2.5))),
    opensky: {
      apiBase: str('OPENSKY_API_BASE', 'https://opensky-network.org/api').replace(/\/+$/, ''),
      tokenUrl: str(
        'OPENSKY_TOKEN_URL',
        'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
      ),
      credentials,
      extended: bool('OPENSKY_EXTENDED', true),
      timeoutMs: num('OPENSKY_TIMEOUT_MS', 15_000),
      dailyQuota: num('OPENSKY_DAILY_CREDITS', credentials ? 4000 : 400),
    },
    cache: {
      ttlLocalSec: optionalNum('CACHE_TTL_LOCAL_SECONDS'),
      ttlGlobalSec: optionalNum('CACHE_TTL_GLOBAL_SECONDS'),
      staleMaxSec: num('CACHE_STALE_MAX_SECONDS', 600),
      gridDeg: num('CACHE_GRID_DEG', 0.5),
      globalThresholdSqDeg: num('CACHE_GLOBAL_THRESHOLD_SQDEG', 100),
      minUpstreamIntervalMs: num('MIN_UPSTREAM_INTERVAL_MS', 2000),
      trackTtlSec: num('TRACK_CACHE_TTL_SECONDS', 120),
    },
  };
}
