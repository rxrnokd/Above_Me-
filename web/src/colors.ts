/**
 * 고도 → 색상 그라데이션.
 * 낮은 고도는 따뜻한 색(호박·노랑), 높아질수록 초록 → 시안 → 파랑 → 보라.
 */

export interface Stop {
  alt: number; // m
  color: [number, number, number];
}

export const ALTITUDE_STOPS: Stop[] = [
  { alt: 0, color: [255, 138, 61] }, // #ff8a3d
  { alt: 1500, color: [255, 210, 63] }, // #ffd23f
  { alt: 4000, color: [124, 242, 124] }, // #7cf27c
  { alt: 7000, color: [46, 230, 214] }, // #2ee6d6
  { alt: 10000, color: [74, 168, 255] }, // #4aa8ff
  { alt: 12500, color: [180, 140, 255] }, // #b48cff
];

export const MAX_ALT = 13000;
export const GROUND_COLOR = '#7d8b9c';
export const COLOR_BUCKETS = 40;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function altitudeRgb(alt: number): [number, number, number] {
  const a = Math.max(0, Math.min(MAX_ALT, alt));
  for (let i = 1; i < ALTITUDE_STOPS.length; i++) {
    const s0 = ALTITUDE_STOPS[i - 1];
    const s1 = ALTITUDE_STOPS[i];
    if (a <= s1.alt) {
      const t = (a - s0.alt) / (s1.alt - s0.alt);
      return [lerp(s0.color[0], s1.color[0], t), lerp(s0.color[1], s1.color[1], t), lerp(s0.color[2], s1.color[2], t)];
    }
  }
  return ALTITUDE_STOPS[ALTITUDE_STOPS.length - 1].color;
}

export function altitudeColor(alt: number | null, onGround = false): string {
  if (onGround || alt == null) return GROUND_COLOR;
  const [r, g, b] = altitudeRgb(alt);
  return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
}

/** 스프라이트 캐시용 버킷 번호 (0..COLOR_BUCKETS-1) */
export function altitudeBucket(alt: number): number {
  const a = Math.max(0, Math.min(MAX_ALT, alt));
  return Math.min(COLOR_BUCKETS - 1, Math.floor((a / MAX_ALT) * COLOR_BUCKETS));
}

export function bucketAltitude(bucket: number): number {
  return ((bucket + 0.5) / COLOR_BUCKETS) * MAX_ALT;
}

/** 범례용 CSS linear-gradient */
export function legendGradient(): string {
  const parts = ALTITUDE_STOPS.map((s) => `rgb(${s.color.join(',')}) ${((s.alt / MAX_ALT) * 100).toFixed(1)}%`);
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}
