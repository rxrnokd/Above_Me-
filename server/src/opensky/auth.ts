/**
 * OpenSky OAuth2 client-credentials 토큰 관리.
 *
 * 문서: 2026-03-18 부터 Basic 인증은 지원 종료, client credentials 흐름만 허용.
 *   POST {tokenUrl}  (application/x-www-form-urlencoded)
 *     grant_type=client_credentials & client_id=... & client_secret=...
 *   → { access_token, expires_in(=1800, 30분) }
 *   API 호출 시 `Authorization: Bearer <token>`. 401 이면 토큰 만료 → 재발급 후 재시도.
 */
import { AuthError } from './errors';

export interface TokenManagerOptions {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  /** 만료 몇 초 전에 미리 갱신할지 (공식 클라이언트와 동일하게 30초) */
  refreshMarginSec?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class TokenManager {
  private readonly opts: Required<Omit<TokenManagerOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };
  private token: string | null = null;
  private expiresAt = 0;
  private inflight: Promise<string> | null = null;

  constructor(opts: TokenManagerOptions) {
    this.opts = {
      refreshMarginSec: 30,
      timeoutMs: 15_000,
      fetchImpl: globalThis.fetch.bind(globalThis),
      ...opts,
    };
  }

  /** 유효한 토큰을 반환 (필요할 때만 새로 발급, 동시 호출은 하나로 합침) */
  async getToken(): Promise<string> {
    if (this.token && Date.now() < this.expiresAt) return this.token;
    if (!this.inflight) {
      this.inflight = this.refresh().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  /** 401 응답을 받았을 때 호출 → 다음 getToken() 에서 재발급 */
  invalidate(): void {
    this.token = null;
    this.expiresAt = 0;
  }

  private async refresh(): Promise<string> {
    const { tokenUrl, clientId, clientSecret, refreshMarginSec, timeoutMs, fetchImpl } = this.opts;
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });
    const res = await fetchImpl(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      const hint =
        res.status === 400 || res.status === 401
          ? ' — client_id / client_secret 을 확인하세요.'
          : '';
      throw new AuthError(`OpenSky 토큰 발급 실패 (HTTP ${res.status})${hint}`, res.status);
    }
    const data = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof data.access_token !== 'string' || data.access_token === '') {
      throw new AuthError('OpenSky 토큰 응답에 access_token 이 없습니다.', 502);
    }
    const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 1800;
    this.token = data.access_token;
    this.expiresAt = Date.now() + Math.max(10, expiresIn - refreshMarginSec) * 1000;
    return this.token;
  }
}
