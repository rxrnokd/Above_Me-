/** 백엔드 프록시 호출 — 프론트는 OpenSky 를 직접 호출하지 않는다 */
import type { BBox, ConfigResponse, DataSource, ErrorResponse, StatesResponse, TrackResponse } from '../../shared/types';

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSec: number | null;
  constructor(message: string, status: number, retryAfterSec: number | null) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

async function getJson<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  let res: Response;
  try {
    res = await fetch(qs ? `${path}?${qs}` : path, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('백엔드 서버에 연결할 수 없습니다. 서버가 실행 중인지 확인하세요.', 0, 10);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* 비JSON 응답 */
  }
  if (!res.ok) {
    const e = body as Partial<ErrorResponse> | null;
    throw new ApiError(e?.error ?? `HTTP ${res.status}`, res.status, e?.retryAfterSec ?? null);
  }
  return body as T;
}

export function fetchConfig(): Promise<ConfigResponse> {
  return getJson<ConfigResponse>('/api/config', {});
}

export function fetchStates(bbox: BBox | null, source: DataSource, signal?: AbortSignal): Promise<StatesResponse> {
  const params: Record<string, string> = { source };
  if (bbox) {
    params.lamin = bbox.lamin.toFixed(3);
    params.lomin = bbox.lomin.toFixed(3);
    params.lamax = bbox.lamax.toFixed(3);
    params.lomax = bbox.lomax.toFixed(3);
  }
  return getJson<StatesResponse>('/api/states', params, signal);
}

export function fetchTrack(icao24: string, source: DataSource, signal?: AbortSignal): Promise<TrackResponse> {
  return getJson<TrackResponse>('/api/track', { icao24, source }, signal);
}
