/**
 * 하늘 시점 레이더 — 누워서 하늘을 올려다본 것처럼 방위각/고도각으로 배치.
 *  - 원의 중심 = 천정(고도각 90°), 가장자리 = 지평선(0°)
 *  - 반지름 r = (90° − 고도각) / 90° × R  (등거리 방위 투영)
 *  - 하늘을 올려다보면 북쪽을 위로 두었을 때 동쪽이 "왼쪽"에 온다 (성도와 같은 방향).
 *    mirror=true 로 지도처럼 동쪽을 오른쪽에 둘 수도 있다.
 */
import { lookAngles } from '../../../shared/geo';
import { altitudeBucket, altitudeColor } from '../colors';
import type { Flight, FlightStore, TrailPoint } from '../flights';
import type { Observer } from './plane-layer';
import { SpriteAtlas, shapeFor } from './sprites';

export interface SkyFrame {
  flights: Flight[];
  store: FlightStore;
  observer: Observer;
  now: number;
  selectedId: string | null;
  hoverId: string | null;
  trail: TrailPoint[] | null;
  /** true 면 동쪽이 오른쪽 (지도 방향) */
  mapOrientation: boolean;
  t: number;
  /** 패널에 가려지는 영역 (CSS px) */
  insets: { top: number; right: number; bottom: number; left: number };
}

interface Placed {
  f: Flight;
  x: number;
  y: number;
  el: number;
}

export class SkyView {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private atlas: SpriteAtlas;
  private placed: Placed[] = [];
  private cx = 0;
  private cy = 0;
  private R = 100;
  /** 마지막 프레임에 지평선 위에 있던 비행기 수 */
  aboveHorizon = 0;

  constructor(el: HTMLElement) {
    this.el = el;
    this.canvas = document.createElement('canvas');
    el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.atlas = new SpriteAtlas(this.dpr);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (dpr !== this.dpr) {
      this.dpr = dpr;
      this.atlas = new SpriteAtlas(dpr);
    }
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
  }

  /** (방위각, 고도각) → 화면 좌표 */
  private toXY(az: number, el: number, mapOrientation: boolean): [number, number] {
    const r = ((90 - el) / 90) * this.R;
    const a = (az * Math.PI) / 180;
    const sx = mapOrientation ? 1 : -1;
    return [this.cx + sx * r * Math.sin(a), this.cy - r * Math.cos(a)];
  }

  draw(frame: SkyFrame): void {
    this.resize();
    const { ctx, dpr } = this;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    // 패널을 피한 영역 한가운데에 배치 (방위 라벨 자리 확보)
    const { top, right, bottom, left } = frame.insets;
    const areaW = Math.max(160, w - left - right);
    const areaH = Math.max(160, h - top - bottom);
    this.cx = left + areaW / 2;
    this.cy = top + areaH / 2;
    this.R = Math.max(70, Math.min(areaW, areaH) / 2 - 34);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.drawScope(frame);

    // 비행기 배치
    const obs = frame.observer;
    const placed: Placed[] = [];
    for (const f of frame.flights) {
      const alt = f.alt ?? 0;
      const la = lookAngles(obs.lat, obs.lon, 0, f.lat, f.lon, alt);
      if (la.elevation < 0) continue; // 지평선 아래 (지구 곡률)
      const [x, y] = this.toXY(la.azimuth, la.elevation, frame.mapOrientation);
      placed.push({ f, x, y, el: la.elevation });
    }
    // 고도각이 높은(가까운) 비행기를 위에
    placed.sort((a, b) => a.el - b.el);
    this.placed = placed;
    this.aboveHorizon = placed.length;

    // 선택된 비행기의 하늘 궤적
    if (frame.trail && frame.trail.length > 1) this.drawTrail(frame);

    this.labelGrid.fill(0);
    const needed = Math.ceil(w / 8 + 2) * Math.ceil(h / 8 + 2);
    if (this.labelGrid.length < needed) this.labelGrid = new Uint8Array(needed);
    this.gridCols = Math.ceil(w / 8 + 2);
    // 라벨은 고도각 높은(가까운) 비행기부터 자리 차지
    const labelOrder = [...placed].reverse();
    const labelled = new Set<Flight>();
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const charW = ctx.measureText('M').width;
    for (const p of labelOrder) {
      const cs = p.f.data.callsign ?? p.f.id;
      const lw = cs.length * charW;
      const css = 16 + (p.el / 90) * 18;
      const sel = p.f.id === frame.selectedId;
      if (sel || this.claim(p.x + css * 0.55, p.y - 11, lw, 24)) labelled.add(p.f);
    }
    for (const p of placed) this.drawPlane(p, frame, labelled.has(p.f));
    if (placed.length === 0) {
      ctx.fillStyle = 'rgba(160, 220, 210, 0.6)';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('지금 반경 안 하늘에 보이는 비행기가 없습니다', this.cx, this.cy + this.R + 40);
    }
  }

  private drawScope(frame: SkyFrame): void {
    const { ctx, cx, cy, R } = this;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.15);
    bg.addColorStop(0, 'rgba(20, 60, 70, 0.55)');
    bg.addColorStop(0.7, 'rgba(8, 24, 32, 0.6)');
    bg.addColorStop(1, 'rgba(4, 10, 14, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 1;
    for (const el of [0, 15, 30, 45, 60, 75]) {
      const r = ((90 - el) / 90) * R;
      ctx.strokeStyle = el === 0 ? 'rgba(61,255,190,0.65)' : el % 30 === 0 ? 'rgba(61,255,190,0.28)' : 'rgba(61,255,190,0.12)';
      ctx.setLineDash(el % 30 === 0 ? [] : [2, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (let az = 0; az < 360; az += 30) {
      const [x, y] = this.toXY(az, 0, frame.mapOrientation);
      ctx.strokeStyle = az % 90 === 0 ? 'rgba(61,255,190,0.3)' : 'rgba(61,255,190,0.12)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    // 눈금
    ctx.strokeStyle = 'rgba(61,255,190,0.45)';
    for (let az = 0; az < 360; az += 5) {
      const [x0, y0] = this.toXY(az, 0, frame.mapOrientation);
      const [x1, y1] = this.toXY(az, az % 15 === 0 ? 3 : 1.5, frame.mapOrientation);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // 스윕
    const ctxAny = ctx as CanvasRenderingContext2D & { createConicGradient?: unknown };
    if (typeof ctxAny.createConicGradient === 'function') {
      const sign = frame.mapOrientation ? 1 : -1;
      const ang = sign * ((frame.t / 5000) % 1) * Math.PI * 2 - Math.PI / 2;
      const g = ctx.createConicGradient(frame.mapOrientation ? ang - 1.2 : ang, cx, cy);
      if (frame.mapOrientation) {
        g.addColorStop(0, 'rgba(61,255,190,0)');
        g.addColorStop(0.19, 'rgba(61,255,190,0.22)');
        g.addColorStop(0.1905, 'rgba(61,255,190,0)');
      } else {
        g.addColorStop(0, 'rgba(61,255,190,0.22)');
        g.addColorStop(0.19, 'rgba(61,255,190,0)');
      }
      g.addColorStop(1, 'rgba(61,255,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
    }

    // 방위 라벨
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels: [number, string, string][] = [
      [0, 'N', '북'],
      [90, 'E', '동'],
      [180, 'S', '남'],
      [270, 'W', '서'],
    ];
    for (const [az, en, ko] of labels) {
      const [x, y] = this.toXY(az, -9, frame.mapOrientation);
      ctx.fillStyle = az === 0 ? '#ff6b6b' : 'rgba(61,255,190,0.9)';
      ctx.fillText(en, x, y - 6);
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(160,220,210,0.7)';
      ctx.fillText(ko, x, y + 8);
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    }
    // 고도각 라벨
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(61,255,190,0.55)';
    ctx.textAlign = 'left';
    for (const el of [30, 60]) {
      const r = ((90 - el) / 90) * R;
      ctx.fillText(`${el}°`, cx + 3, cy - r + 8);
    }
    ctx.fillText('천정 90°', cx + 4, cy + 8);
    ctx.beginPath();
    ctx.fillStyle = 'rgba(61,255,190,0.8)';
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private labelGrid = new Uint8Array(0);
  private gridCols = 0;

  /** 8px 격자에 라벨 영역을 표시 — 이미 차 있으면 false */
  private claim(x: number, y: number, w: number, h: number): boolean {
    const C = 8;
    const c0 = Math.max(0, Math.floor(x / C));
    const c1 = Math.min(this.gridCols - 1, Math.floor((x + w) / C));
    const r0 = Math.max(0, Math.floor(y / C));
    const r1 = Math.floor((y + h) / C);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) if (this.labelGrid[r * this.gridCols + c]) return false;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.labelGrid[r * this.gridCols + c] = 1;
    return true;
  }

  private drawPlane(p: Placed, frame: SkyFrame, withLabel: boolean): void {
    const { ctx, dpr } = this;
    const f = p.f;
    // 화면상 진행 방향: 2초 뒤 추정 위치를 같은 투영으로 찍어 벡터 계산
    const ahead = frame.store.peek(f, frame.now + 2);
    const la2 = lookAngles(frame.observer.lat, frame.observer.lon, 0, ahead.lat, ahead.lon, f.alt ?? 0);
    const [x2, y2] = this.toXY(la2.azimuth, Math.max(-5, la2.elevation), frame.mapOrientation);
    const moving = Math.hypot(x2 - p.x, y2 - p.y) > 0.05;
    const rot = moving ? Math.atan2(x2 - p.x, -(y2 - p.y)) : (f.hdg * Math.PI) / 180;

    const selected = f.id === frame.selectedId;
    const color = altitudeColor(f.alt, f.data.onGround);
    const sprite = selected
      ? this.atlas.getSelected(shapeFor(f.data.category), color)
      : this.atlas.get(shapeFor(f.data.category), f.alt == null ? null : altitudeBucket(f.alt));
    // 고도각이 높을수록(가까울수록) 크게
    const css = (16 + (p.el / 90) * 18) * (selected ? 1.3 : 1);
    const scale = css / (sprite.width / dpr);
    ctx.setTransform(Math.cos(rot) * scale, Math.sin(rot) * scale, -Math.sin(rot) * scale, Math.cos(rot) * scale, p.x * dpr, p.y * dpr);
    ctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (selected || f.id === frame.hoverId) {
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, css * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!withLabel) return;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = selected ? '#fff' : 'rgba(200, 240, 255, 0.9)';
    ctx.fillText(f.data.callsign ?? f.id.toUpperCase(), p.x + css * 0.55, p.y - 11);
    ctx.fillStyle = 'rgba(140, 200, 210, 0.75)';
    ctx.fillText(`${Math.round(p.el)}°`, p.x + css * 0.55, p.y + 1);
  }

  private drawTrail(frame: SkyFrame): void {
    const { ctx } = this;
    const obs = frame.observer;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 4]);
    let prev: [number, number] | null = null;
    for (const p of frame.trail!) {
      const la = lookAngles(obs.lat, obs.lon, 0, p.lat, p.lon, p.alt ?? 0);
      if (la.elevation < 0) {
        prev = null;
        continue;
      }
      const xy = this.toXY(la.azimuth, la.elevation, frame.mapOrientation);
      if (prev) {
        ctx.strokeStyle = altitudeColor(p.alt, p.alt === 0);
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        ctx.lineTo(xy[0], xy[1]);
        ctx.stroke();
      }
      prev = xy;
    }
    ctx.restore();
  }

  hitTest(x: number, y: number): Flight | null {
    let best: Flight | null = null;
    let bestD = 18 * 18;
    for (const p of this.placed) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = p.f;
      }
    }
    return best;
  }
}
