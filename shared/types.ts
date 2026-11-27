/**
 * 서버 ↔ 프론트엔드가 공유하는 데이터 타입.
 *
 * OpenSky `/states/all` 응답의 `states[i]` 배열(인덱스 0~17)을
 * 서버에서 아래 `Aircraft` 객체로 정규화해서 내려줍니다.
 */

export type DataSource = 'opensky' | 'mock';

export interface BBox {
  /** 위도 하한 (deg) */
  lamin: number;
  /** 경도 하한 (deg) */
  lomin: number;
  /** 위도 상한 (deg) */
  lamax: number;
  /** 경도 상한 (deg) */
  lomax: number;
}

export interface Aircraft {
  /** [0] ICAO 24-bit 트랜스폰더 주소 (소문자 hex) */
  icao24: string;
  /** [1] 콜사인 (공백 제거). 수신되지 않았으면 null */
  callsign: string | null;
  /** [2] ICAO 주소로 추정한 국가명 (영문) */
  country: string;
  /** [3] 마지막 위치 갱신 시각 (unix s). 15초 내 위치 보고가 없으면 null */
  timePosition: number | null;
  /** [4] 마지막 메시지 수신 시각 (unix s) */
  lastContact: number;
  /** [5] 경도 (WGS-84 deg) */
  lon: number;
  /** [6] 위도 (WGS-84 deg) */
  lat: number;
  /** [7] 기압 고도 (m) */
  baroAltitude: number | null;
  /** [8] 지상(surface position report) 여부 */
  onGround: boolean;
  /** [9] 대지 속도 (m/s) */
  velocity: number | null;
  /** [10] 진행 방향 true track (deg, 북=0, 시계방향) */
  track: number | null;
  /** [11] 수직 속도 (m/s, +상승 / -하강) */
  verticalRate: number | null;
  /** [13] 기하(GNSS) 고도 (m) */
  geoAltitude: number | null;
  /** [14] 스쿽 코드 */
  squawk: string | null;
  /** [15] Special Purpose Indicator */
  spi: boolean;
  /** [16] 위치 출처 0=ADS-B 1=ASTERIX 2=MLAT 3=FLARM */
  positionSource: number;
  /** [17] 기체 분류 (extended=1 일 때만) */
  category: number | null;
}

export interface CreditInfo {
  /** OAuth2 자격 증명으로 호출 중인지 */
  authenticated: boolean;
  /** X-Rate-Limit-Remaining 헤더 값 (알 수 없으면 null) */
  remaining: number | null;
  /** 설정된 하루 크레딧 한도 */
  dailyQuota: number;
  /** 마지막 업스트림 호출의 예상 크레딧 비용 */
  lastCost: number | null;
  /** 429 이후 대기해야 하는 시간(초) */
  retryAfterSec: number | null;
}

export interface StatesResponse {
  source: DataSource;
  /** 상태 벡터의 기준 시각 (OpenSky `time`, unix s) */
  time: number;
  /** 응답 시점의 서버 시각 (unix s, 소수) — 클라이언트 시계 보정용 */
  serverTime: number;
  /** 업스트림에서 실제로 가져온 시각 (unix s) */
  fetchedAt: number;
  /** 캐시가 만료됐지만(업스트림 오류/제한) 이전 데이터를 대신 주는 경우 */
  stale: boolean;
  /** 다음에 새 데이터가 준비될 때까지 남은 시간(초) — 프론트 폴링 간격 힌트 */
  nextRefreshSec: number;
  /** 업스트림 조회 범위 */
  scope: 'global' | 'bbox';
  /** 실제 업스트림 조회 bbox (전역이면 null) */
  bbox: BBox | null;
  credits: CreditInfo;
  /** 사용자에게 보여줄 안내 */
  notice?: string;
  /** 오류 메시지 (stale 데이터와 함께 올 수 있음) */
  error?: string;
  states: Aircraft[];
}

export interface TrackPoint {
  time: number;
  lat: number;
  lon: number;
  baroAltitude: number | null;
  track: number | null;
  onGround: boolean;
}

export interface TrackResponse {
  source: DataSource;
  icao24: string;
  callsign: string | null;
  startTime: number | null;
  endTime: number | null;
  path: TrackPoint[];
  error?: string;
}

export interface ConfigResponse {
  defaultSource: DataSource;
  allowSourceOverride: boolean;
  authenticated: boolean;
  dailyQuota: number;
  ttl: { local: number; global: number };
  version: string;
}

export interface ErrorResponse {
  error: string;
  retryAfterSec?: number;
}
