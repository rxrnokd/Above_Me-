/** 업스트림(OpenSky) 호출 관련 오류 타입 */

export class UpstreamError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

/** HTTP 429 — 크레딧 소진. X-Rate-Limit-Retry-After-Seconds 만큼 기다려야 함 */
export class RateLimitError extends UpstreamError {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(`OpenSky 크레딧이 소진되었습니다. 약 ${formatWait(retryAfterSec)} 후 다시 시도합니다.`, 429);
    this.name = 'RateLimitError';
    this.retryAfterSec = retryAfterSec;
  }
}

export class AuthError extends UpstreamError {
  constructor(message: string, status: number) {
    super(message, status);
    this.name = 'AuthError';
  }
}

function formatWait(sec: number): string {
  if (sec >= 3600) return `${Math.round(sec / 360) / 10}시간`;
  if (sec >= 60) return `${Math.round(sec / 60)}분`;
  return `${Math.round(sec)}초`;
}

/** fetch 실패 원인을 사람이 읽을 수 있게 */
export function describeError(err: unknown): string {
  if (err instanceof UpstreamError) return err.message;
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'OpenSky 응답 시간 초과';
    const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code) return `OpenSky 연결 실패 (${cause.code})`;
    return `OpenSky 요청 실패: ${err.message}`;
  }
  return 'OpenSky 요청 실패';
}
