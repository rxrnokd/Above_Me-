import type { Aircraft, BBox } from '../../shared/types';
import type { AppConfig } from '../src/config';
import type { UpstreamStates, UpstreamTrack } from '../src/opensky/client';
import type { StatesUpstream } from '../src/states-service';

export function testConfig(overrides: Partial<AppConfig['cache']> = {}, quota = 400): AppConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    dataSource: 'opensky',
    allowSourceOverride: true,
    corsOrigins: [],
    webDist: '/nonexistent',
    mockScale: 1,
    opensky: {
      apiBase: 'http://invalid',
      tokenUrl: 'http://invalid/token',
      credentials: null,
      extended: true,
      timeoutMs: 2000,
      dailyQuota: quota,
    },
    cache: {
      ttlLocalSec: null,
      ttlGlobalSec: null,
      staleMaxSec: 600,
      gridDeg: 0.5,
      globalThresholdSqDeg: 100,
      minUpstreamIntervalMs: 0,
      trackTtlSec: 120,
      ...overrides,
    },
  };
}

export function aircraft(icao24: string, lat: number, lon: number): Aircraft {
  return {
    icao24,
    callsign: icao24.toUpperCase(),
    country: 'Test',
    timePosition: 1000,
    lastContact: 1000,
    lat,
    lon,
    baroAltitude: 10000,
    onGround: false,
    velocity: 230,
    track: 90,
    verticalRate: 0,
    geoAltitude: 10100,
    squawk: null,
    spi: false,
    positionSource: 0,
    category: null,
  };
}

/** 호출 기록을 남기는 가짜 업스트림 */
export class FakeUpstream implements StatesUpstream {
  authenticated = false;
  calls: (BBox | null)[] = [];
  remaining: number | null = 390;
  fail: Error | null = null;
  fleet: Aircraft[] = [aircraft('aaaaaa', 37.5, 127.0), aircraft('bbbbbb', 35.0, 129.0), aircraft('cccccc', 51.5, -0.1)];

  async getStates(bbox: BBox | null): Promise<UpstreamStates> {
    this.calls.push(bbox);
    if (this.fail) throw this.fail;
    const states = bbox
      ? this.fleet.filter((a) => a.lat >= bbox.lamin && a.lat <= bbox.lamax && a.lon >= bbox.lomin && a.lon <= bbox.lomax)
      : this.fleet;
    return { time: 1000, states, rate: { remaining: this.remaining } };
  }

  async getTrack(icao24: string): Promise<UpstreamTrack | null> {
    return { icao24, callsign: 'TEST1', startTime: 1, endTime: 2, path: [], rate: { remaining: null } };
  }
}

/** 수동으로 진행시키는 시계 */
export function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (sec: number) => {
      t += sec * 1000;
    },
  };
}
