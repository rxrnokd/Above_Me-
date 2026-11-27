/** 표시용 단위 변환·포맷 */

const nf0 = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

export const M_TO_FT = 3.28084;
export const MS_TO_KMH = 3.6;
export const MS_TO_KT = 1.943844;
export const MS_TO_FPM = 196.8504;

export function fmtInt(n: number): string {
  return nf0.format(n);
}

export function fmtAltitude(m: number | null, onGround = false): string {
  if (onGround) return '지상';
  if (m == null) return '—';
  return `${nf0.format(m)} m · ${nf0.format(m * M_TO_FT)} ft`;
}

export function fmtAltShort(m: number | null, onGround = false): string {
  if (onGround) return '지상';
  if (m == null) return '—';
  return m >= 1000 ? `${nf1.format(m / 1000)} km` : `${nf0.format(m)} m`;
}

/** 관제 데이터블록 스타일: 비행고도(FL, 100ft 단위) */
export function flightLevel(m: number | null): string {
  if (m == null) return '---';
  return String(Math.max(0, Math.round((m * M_TO_FT) / 100))).padStart(3, '0');
}

export function fmtSpeed(ms: number | null): string {
  if (ms == null) return '—';
  return `${nf0.format(ms * MS_TO_KMH)} km/h · ${nf0.format(ms * MS_TO_KT)} kt`;
}

export function fmtDistance(m: number): string {
  if (m < 1000) return `${nf0.format(m)} m`;
  return m < 100_000 ? `${nf1.format(m / 1000)} km` : `${nf0.format(m / 1000)} km`;
}

export type Trend = 'climb' | 'descend' | 'level' | 'unknown';

export function trendOf(vr: number | null, onGround = false): Trend {
  if (onGround || vr == null) return 'unknown';
  if (vr > 1) return 'climb';
  if (vr < -1) return 'descend';
  return 'level';
}

export function fmtVertical(vr: number | null, onGround = false): string {
  const t = trendOf(vr, onGround);
  if (t === 'unknown' || vr == null) return onGround ? '지상' : '—';
  const fpm = `${vr > 0 ? '+' : ''}${nf0.format(vr * MS_TO_FPM)} ft/min`;
  if (t === 'climb') return `▲ 상승 중 (${fpm})`;
  if (t === 'descend') return `▼ 하강 중 (${fpm})`;
  return `■ 수평 비행`;
}

export function trendArrow(vr: number | null, onGround = false): string {
  const t = trendOf(vr, onGround);
  return t === 'climb' ? '↑' : t === 'descend' ? '↓' : t === 'level' ? '→' : '';
}

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
export function compassKo(deg: number): string {
  return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${s % 60}초`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

export function fmtAgo(sec: number): string {
  if (sec < 2) return '방금';
  return `${fmtDuration(sec)} 전`;
}

export function fmtClock(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const COUNTRY_KO: Record<string, string> = {
  'Republic of Korea': '대한민국', 'Korea, Republic of': '대한민국',
  "Democratic People's Republic of Korea": '북한', Japan: '일본', China: '중국', Taiwan: '대만',
  'Hong Kong': '홍콩', Philippines: '필리핀', 'Viet Nam': '베트남', Vietnam: '베트남', Thailand: '태국',
  Singapore: '싱가포르', Malaysia: '말레이시아', Indonesia: '인도네시아', India: '인도',
  'United Arab Emirates': '아랍에미리트', Qatar: '카타르', Turkey: '튀르키예', 'Türkiye': '튀르키예',
  'United Kingdom': '영국', France: '프랑스', Germany: '독일', 'Kingdom of the Netherlands': '네덜란드',
  Netherlands: '네덜란드', Spain: '스페인', Italy: '이탈리아', Switzerland: '스위스', Austria: '오스트리아',
  Denmark: '덴마크', Finland: '핀란드', Poland: '폴란드', Ireland: '아일랜드', Portugal: '포르투갈',
  'United States': '미국', Canada: '캐나다', Mexico: '멕시코', Brazil: '브라질', Argentina: '아르헨티나',
  Colombia: '콜롬비아', Chile: '칠레', Peru: '페루', Australia: '호주', 'New Zealand': '뉴질랜드',
  'South Africa': '남아프리카공화국', Egypt: '이집트', Ethiopia: '에티오피아', Kenya: '케냐',
  'Russian Federation': '러시아', Mongolia: '몽골', 'Saudi Arabia': '사우디아라비아', Israel: '이스라엘',
};

export function countryKo(name: string): string {
  if (!name) return '알 수 없음';
  const ko = COUNTRY_KO[name];
  return ko ? `${ko} (${name})` : name;
}

export const CATEGORY_KO: Record<number, string> = {
  0: '정보 없음', 1: 'ADS-B 분류 정보 없음', 2: '경량기 (< 15,500 lbs)', 3: '소형기 (15,500–75,000 lbs)',
  4: '대형기 (75,000–300,000 lbs)', 5: '고와류 대형기 (B757 등)', 6: '초대형기 (> 300,000 lbs)',
  7: '고성능기', 8: '회전익기 (헬기)', 9: '글라이더', 10: '경항공기(기구 등)', 11: '낙하산',
  12: '초경량기·패러글라이더', 13: '예약', 14: '무인기 (UAV)', 15: '우주/대기권 재진입체',
  16: '지상 차량 (긴급)', 17: '지상 차량 (서비스)', 18: '점 장애물', 19: '군집 장애물', 20: '선형 장애물',
};

export const POSITION_SOURCE: Record<number, string> = { 0: 'ADS-B', 1: 'ASTERIX', 2: 'MLAT', 3: 'FLARM' };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
