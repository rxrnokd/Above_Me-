/**
 * 지도 위 Canvas 2D 오버레이.
 * - 수천 대도 부드럽게: 화면 밖 컬링, 미리 그린 스프라이트, 프레임당 투영값 1회 계산
 * - 클릭/호버 판정은 마지막으로 그린 화면 좌표로 수행
 */
import type { Map as MlMap } from 'maplibre-gl';
import { destinationPoint } from '../../../shared/geo';
import { altitudeBucket, altitudeColor } from '../colors';
import type { Flight, TrailPoint } from '../flights';
import { flightLevel, trendArrow } from '../format';
import { Projector } from '../map/projector';
import { SPRITE_CSS, SpriteAtlas, shapeFor } from './sprites';

export interface Observer {
  lat: number;
  lon: number;
}

export interface MapFrame {
  flights: Flight[];
  /** 그릴 비행기 필터 (내 머리 위 모드의 반경 등) */
  include: (f: Flight) => boolean;
  selectedId: string | null;
  hoverId: string | null;
  trail: TrailPoint[] | null;
  observer: Observer | null;
  radiusM: number | null;
  /** 레이더 스윕 등 장식 애니메이션용 시간 (ms) */
  t: number;
  labels: 'auto' | 'always' | 'never';
  /** false 면 맥동 같은 장식 애니메이션 없이 정지 상태로 (저빈도 재그리기용) */
  animate: boolean;
}

const HIT_RADIUS = 14;

export class PlaneLayer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: MlMap;
  private readonly proj = new Projector();
  private dpr = 1;
  private atlas: SpriteAtlas;

  // 히트 테스트용 마지막 프레임 화면 좌표
  private hitX = new Float32Array(0);
  private hitY = new Float32Array(0);
  private hitFlights: Flight[] = [];
  private hitCount = 0;

  /** 마지막 프레임에 화면 안에 있던 비행기 수 */
  visibleCount = 0;
  visibleFlights: Flight[] = [];

  constructor(map: MlMap) {
    this.map = map;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'plane-layer';
    map.getContainer().appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.atlas = new SpriteAtlas(this.dpr);
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (dpr !== this.dpr) {
      this.dpr = dpr;
      this.atlas = new SpriteAtlas(dpr);
    }
    const el = this.map.getContainer();
    const w = el.clientWidth;
    const h = el.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  draw(frame: MapFrame): void {
    const { ctx, proj, dpr } = this;
    proj.update(this.map);
    const W = proj.width;
    const H = proj.height;
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) this.resize();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (frame.observer && frame.radiusM) this.drawRadar(frame.observer, frame.radiusM, frame.t);

    const zoom = this.map.getZoom();
    const iconCss = frame.observer ? 26 : zoom < 3 ? 13 : zoom < 5 ? 16 : zoom < 7 ? 20 : 24;
    const margin = iconCss;
    const copies = proj.worldSize < W + margin * 2 ? [-proj.worldSize, 0, proj.worldSize] : [0];

    // 1) 화면 안 비행기 수집 (컬링)
    const n = frame.flights.length;
    if (this.hitX.length < n * copies.length) {
      this.hitX = new Float32Array(n * copies.length * 2);
      this.hitY = new Float32Array(n * copies.length * 2);
    }
    let count = 0;
    const visible: Flight[] = [];
    this.hitFlights.length = 0;
    for (let i = 0; i < n; i++) {
      const f = frame.flights[i];
      if (!frame.include(f)) continue;
      const y = proj.y(f.lat);
      if (y < -margin || y > H + margin) continue;
      const x0 = proj.x(f.lon);
      let seen = false;
      for (const off of copies) {
        const x = x0 + off;
        if (x < -margin || x > W + margin) continue;
        this.hitX[count] = x;
        this.hitY[count] = y;
        this.hitFlights[count] = f;
        count++;
        seen = true;
      }
      if (seen) visible.push(f);
    }
    this.hitCount = count;
    this.visibleFlights = visible;
    this.visibleCount = visible.length;

    // 2) 선택된 비행기의 경로
    if (frame.trail && frame.trail.length > 1) this.drawTrail(frame.trail);

    // 3) 비행기
    const scale = iconCss / SPRITE_CSS;
    const spriteSize = SPRITE_CSS * scale;
    let selIdx = -1;
    for (let i = 0; i < count; i++) {
      const f = this.hitFlights[i];
      if (f.id === frame.selectedId) {
        selIdx = i;
        continue;
      }
      const onGround = f.data.onGround;
      const sprite = this.atlas.get(shapeFor(f.data.category), onGround || f.alt == null ? null : altitudeBucket(f.alt));
      const rad = (f.hdg * Math.PI) / 180;
      const cos = Math.cos(rad) * scale;
      const sin = Math.sin(rad) * scale;
      ctx.globalAlpha = onGround ? 0.55 : 1;
      // 회전 + 축소 + 이동을 한 번에 (스프라이트는 이미 기기 픽셀 해상도)
      ctx.setTransform(cos, sin, -sin, cos, this.hitX[i] * dpr, this.hitY[i] * dpr);
      const half = sprite.width / 2;
      ctx.drawImage(sprite, -half, -half);
      if (f.id === frame.hoverId) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1.5 / scale;
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.75, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 4) 라벨 (데이터 블록)
    const showLabels =
      frame.labels === 'always' || (frame.labels === 'auto' && (frame.observer != null || (zoom >= 7 && count < 160)));
    if (showLabels) this.drawLabels(count, iconCss, frame.selectedId, zoom);

    // 5) 선택된 비행기는 맨 위에
    if (selIdx >= 0) this.drawSelected(selIdx, scale, spriteSize, frame.animate ? frame.t : 500);
  }

  private drawSelected(i: number, scale: number, spriteSize: number, t: number): void {
    const { ctx, dpr } = this;
    const f = this.hitFlights[i];
    const x = this.hitX[i];
    const y = this.hitY[i];
    const color = altitudeColor(f.alt, f.data.onGround);
    const pulse = (t % 1600) / 1600;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 1 - pulse;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, spriteSize * 0.5 + pulse * 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.2;
    const r = spriteSize * 0.62;
    // 관제 화면식 코너 브래킷
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * r, y + sy * r * 0.45);
      ctx.lineTo(x + sx * r, y + sy * r);
      ctx.lineTo(x + sx * r * 0.45, y + sy * r);
      ctx.stroke();
    }
    const sprite = this.atlas.getSelected(shapeFor(f.data.category), color);
    const s = scale * 1.25;
    const rad = (f.hdg * Math.PI) / 180;
    ctx.setTransform(Math.cos(rad) * s, Math.sin(rad) * s, -Math.sin(rad) * s, Math.cos(rad) * s, x * dpr, y * dpr);
    ctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * 관제 화면식 데이터 블록 (콜사인 / 비행고도+추세).
   * 겹치는 라벨은 건너뛴다 — 위에 그려진(높은 고도) 비행기와 선택된 비행기 우선.
   */
  private drawLabels(count: number, iconCss: number, selectedId: string | null, zoom: number): void {
    const { ctx } = this;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';
    const charW = ctx.measureText('M').width;
    const CELL = 8;
    const cols = Math.ceil(this.proj.width / CELL) + 2;
    const occupied = new Uint8Array(cols * (Math.ceil(this.proj.height / CELL) + 2));
    const fits = (x: number, y: number, w: number, h: number, mark: boolean): boolean => {
      const c0 = Math.max(0, Math.floor(x / CELL));
      const c1 = Math.min(cols - 1, Math.floor((x + w) / CELL));
      const r0 = Math.max(0, Math.floor(y / CELL));
      const r1 = Math.floor((y + h) / CELL);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          if (i >= occupied.length) continue;
          if (mark) occupied[i] = 1;
          else if (occupied[i]) return false;
        }
      }
      return true;
    };

    const order: number[] = [];
    for (let i = count - 1; i >= 0; i--) {
      const f = this.hitFlights[i];
      if (f.id === selectedId) order.unshift(i);
      else if (!f.data.onGround || zoom >= 12) order.push(i);
    }
    let drawn = 0;
    for (const i of order) {
      if (drawn >= 300) break;
      const f = this.hitFlights[i];
      const x = this.hitX[i] + iconCss * 0.55;
      const y = this.hitY[i] - 12;
      const cs = f.data.callsign ?? f.id.toUpperCase();
      const fl = f.data.onGround ? 'GND' : `${flightLevel(f.alt)}${trendArrow(f.data.verticalRate)}`;
      const w = Math.max(cs.length, fl.length) * charW;
      const sel = f.id === selectedId;
      if (!sel && !fits(x, y, w, 24, false)) continue;
      fits(x, y, w, 24, true);
      drawn++;
      ctx.fillStyle = sel ? '#ffffff' : 'rgba(190, 236, 255, 0.85)';
      ctx.fillText(cs, x, y);
      ctx.fillStyle = sel ? 'rgba(255,255,255,0.85)' : 'rgba(140, 190, 210, 0.7)';
      ctx.fillText(fl, x, y + 12);
    }
  }

  private drawTrail(trail: TrailPoint[]): void {
    const { ctx, proj } = this;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = 6;
    let px = proj.x(trail[0].lon);
    let py = proj.y(trail[0].lat);
    for (let i = 1; i < trail.length; i++) {
      const p = trail[i];
      let x = proj.x(p.lon);
      const y = proj.y(p.lat);
      // 날짜변경선을 넘는 구간은 가까운 쪽으로 이어 그림
      if (Math.abs(x - px) > proj.worldSize / 2) x += x < px ? proj.worldSize : -proj.worldSize;
      const color = altitudeColor(p.alt, p.alt === 0);
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.globalAlpha = 0.35 + 0.65 * (i / trail.length);
      ctx.lineWidth = 2.5;
      if (i === trail.length - 1) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
      px = x;
      py = y;
    }
    ctx.restore();
  }

  private drawRadar(obs: Observer, radiusM: number, t: number): void {
    const { ctx, proj } = this;
    const cx = proj.x(obs.lon);
    const cy = proj.y(obs.lat);
    // 반경 원: 측지선 원을 투영 (메르카토르에서는 남북으로 약간 늘어남)
    const ring = (r: number) => {
      ctx.beginPath();
      for (let b = 0; b <= 360; b += 4) {
        const [la, lo] = destinationPoint(obs.lat, obs.lon, b, r);
        const x = proj.x(lo);
        const y = proj.y(la);
        if (b === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    const rPx = radiusM * proj.pxPerMeter(obs.lat);

    ctx.save();
    ring(radiusM);
    ctx.fillStyle = 'rgba(40, 255, 190, 0.035)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(61, 255, 190, 0.75)';
    ctx.shadowColor = 'rgba(61,255,190,0.8)';
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = 'rgba(61, 255, 190, 0.25)';
    ctx.lineWidth = 1;
    for (const k of [1 / 3, 2 / 3]) {
      ring(radiusM * k);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 스윕 (6초 주기)
    const ctxAny = ctx as CanvasRenderingContext2D & { createConicGradient?: CanvasRenderingContext2D['createConicGradient'] };
    if (typeof ctxAny.createConicGradient === 'function') {
      const ang = ((t / 6000) % 1) * Math.PI * 2 - Math.PI / 2;
      const g = ctx.createConicGradient(ang - 0.9, cx, cy);
      g.addColorStop(0, 'rgba(61,255,190,0)');
      g.addColorStop(0.14, 'rgba(61,255,190,0.16)');
      g.addColorStop(0.1433, 'rgba(61,255,190,0)');
      g.addColorStop(1, 'rgba(61,255,190,0)');
      ring(radiusM);
      ctx.fillStyle = g;
      ctx.fill();
    }

    // 거리 라벨
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(61,255,190,0.7)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const km = radiusM / 1000;
    ctx.fillText(`${Math.round(km)} km`, cx + 4, cy - rPx - 2);
    ctx.fillStyle = 'rgba(61,255,190,0.45)';
    ctx.fillText(`${Math.round((km * 2) / 3)} km`, cx + 4, cy - rPx * (2 / 3) - 2);
    ctx.fillText(`${Math.round(km / 3)} km`, cx + 4, cy - rPx / 3 - 2);

    // 내 위치
    const pulse = (t % 2000) / 2000;
    ctx.fillStyle = `rgba(61,255,190,${0.35 * (1 - pulse)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 6 + pulse * 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3dffbe';
    ctx.shadowColor = '#3dffbe';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#04110d';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  /** 화면 좌표 (CSS px) 에서 가장 가까운 비행기 */
  hitTest(x: number, y: number): Flight | null {
    let best: Flight | null = null;
    let bestD = HIT_RADIUS * HIT_RADIUS;
    for (let i = 0; i < this.hitCount; i++) {
      const dx = this.hitX[i] - x;
      const dy = this.hitY[i] - y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = this.hitFlights[i];
      }
    }
    return best;
  }

  setVisible(v: boolean): void {
    this.canvas.style.display = v ? '' : 'none';
  }
}
