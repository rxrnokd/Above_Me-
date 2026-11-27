/**
 * 비행기 아이콘 스프라이트 — 색상 버킷별로 글로우까지 미리 그려 두고
 * 매 프레임에는 회전 + drawImage 만 한다 (shadowBlur 를 프레임마다 쓰면 매우 느림).
 */
import { COLOR_BUCKETS, GROUND_COLOR, altitudeColor, bucketAltitude } from '../colors';

export type SpriteShape = 'jet' | 'heli' | 'light';

/** 스프라이트 한 변(CSS px) — 실제 그릴 때는 축소해서 사용 */
export const SPRITE_CSS = 44;

function jetPath(ctx: CanvasRenderingContext2D, s: number): void {
  // 북쪽(위)을 향한 여객기 실루엣, 좌표 범위 -1..1
  const p = (x: number, y: number): [number, number] => [x * s, y * s];
  const right: [number, number][] = [
    [0.07, -0.86], [0.1, -0.7], [0.1, -0.22], [0.92, 0.2], [0.92, 0.32], [0.1, 0.12],
    [0.08, 0.6], [0.38, 0.8], [0.38, 0.9], [0.05, 0.84], [0, 0.96],
  ];
  ctx.beginPath();
  ctx.moveTo(...p(0, -1));
  for (const [x, y] of right) ctx.lineTo(...p(x, y));
  for (let i = right.length - 2; i >= 0; i--) ctx.lineTo(...p(-right[i][0], right[i][1]));
  ctx.closePath();
}

function lightPath(ctx: CanvasRenderingContext2D, s: number): void {
  // 직선익 소형기
  const p = (x: number, y: number): [number, number] => [x * s, y * s];
  const right: [number, number][] = [
    [0.09, -0.8], [0.1, -0.35], [0.95, -0.3], [0.95, -0.12], [0.1, -0.08], [0.06, 0.55],
    [0.36, 0.62], [0.36, 0.78], [0.04, 0.78], [0, 0.85],
  ];
  ctx.beginPath();
  ctx.moveTo(...p(0, -0.95));
  for (const [x, y] of right) ctx.lineTo(...p(x, y));
  for (let i = right.length - 2; i >= 0; i--) ctx.lineTo(...p(-right[i][0], right[i][1]));
  ctx.closePath();
}

function heliPath(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.ellipse(0, -0.15 * s, 0.3 * s, 0.42 * s, 0, 0, Math.PI * 2);
  ctx.rect(-0.05 * s, 0.2 * s, 0.1 * s, 0.7 * s);
  ctx.rect(-0.25 * s, 0.82 * s, 0.5 * s, 0.1 * s);
}

function drawShape(ctx: CanvasRenderingContext2D, shape: SpriteShape, s: number): void {
  if (shape === 'heli') heliPath(ctx, s);
  else if (shape === 'light') lightPath(ctx, s);
  else jetPath(ctx, s);
}

function render(color: string, shape: SpriteShape, dpr: number, opts: { glow: boolean; outline?: string }): HTMLCanvasElement {
  const size = Math.ceil(SPRITE_CSS * dpr);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.translate(size / 2, size / 2);
  const s = size * 0.3; // 글로우 여백 확보
  if (opts.glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.2;
  }
  ctx.fillStyle = color;
  drawShape(ctx, shape, s);
  ctx.fill();
  ctx.shadowBlur = 0;
  // 가운데를 살짝 밝게 → 작은 크기에서도 형태가 또렷
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#ffffff';
  ctx.scale(0.45, 0.85);
  drawShape(ctx, shape, s * 0.5);
  ctx.fill();
  ctx.setTransform(1, 0, 0, 1, size / 2, size / 2);
  ctx.globalAlpha = 1;
  if (opts.outline) {
    ctx.lineWidth = Math.max(1, dpr * 1.2);
    ctx.strokeStyle = opts.outline;
    drawShape(ctx, shape, s);
    ctx.stroke();
  }
  return c;
}

export class SpriteAtlas {
  readonly dpr: number;
  private buckets = new Map<SpriteShape, HTMLCanvasElement[]>();
  private ground = new Map<SpriteShape, HTMLCanvasElement>();
  private selected = new Map<string, HTMLCanvasElement>();

  constructor(dpr: number) {
    this.dpr = dpr;
    for (const shape of ['jet', 'heli', 'light'] as SpriteShape[]) {
      const arr: HTMLCanvasElement[] = [];
      for (let b = 0; b < COLOR_BUCKETS; b++) arr.push(render(altitudeColor(bucketAltitude(b)), shape, dpr, { glow: true }));
      this.buckets.set(shape, arr);
      this.ground.set(shape, render(GROUND_COLOR, shape, dpr, { glow: false }));
    }
  }

  get(shape: SpriteShape, bucket: number | null): HTMLCanvasElement {
    if (bucket == null) return this.ground.get(shape)!;
    return this.buckets.get(shape)![bucket];
  }

  /** 선택된 비행기: 흰 외곽선 강조 */
  getSelected(shape: SpriteShape, color: string): HTMLCanvasElement {
    const key = `${shape}|${color}`;
    let c = this.selected.get(key);
    if (!c) {
      c = render(color, shape, this.dpr, { glow: true, outline: '#ffffff' });
      if (this.selected.size > 64) this.selected.clear();
      this.selected.set(key, c);
    }
    return c;
  }
}

export function shapeFor(category: number | null): SpriteShape {
  if (category === 8) return 'heli';
  if (category === 2 || category === 9 || category === 12) return 'light';
  return 'jet';
}
