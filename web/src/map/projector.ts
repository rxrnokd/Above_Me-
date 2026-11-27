/**
 * 빠른 Web Mercator 투영 — 회전·기울기를 끈 MapLibre 지도와 같은 결과.
 * map.project() 를 수천 번 부르는 대신 프레임당 한 번 카메라 값을 읽고 직접 계산한다.
 * (MapLibre 타일 크기 512 기준: worldSize = 512 · 2^zoom)
 */
import type { Map as MlMap } from 'maplibre-gl';

const MAX_LAT = 85.051129;

export function mercX(lon: number): number {
  return (lon + 180) / 360;
}

export function mercY(lat: number): number {
  const l = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const s = Math.sin((l * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

export class Projector {
  width = 0;
  height = 0;
  worldSize = 512;
  private cx = 0.5;
  private cy = 0.5;

  update(map: MlMap): void {
    const c = map.getCenter();
    const canvas = map.getCanvas();
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    this.worldSize = 512 * 2 ** map.getZoom();
    this.cx = mercX(c.lng);
    this.cy = mercY(c.lat);
  }

  /** 화면 중심에 가장 가까운 세계 사본 기준 x */
  x(lon: number): number {
    let dx = mercX(lon) - this.cx;
    dx -= Math.round(dx);
    return dx * this.worldSize + this.width / 2;
  }

  y(lat: number): number {
    return (mercY(lat) - this.cy) * this.worldSize + this.height / 2;
  }

  /** 1 m 가 화면에서 몇 px 인지 (위도별) */
  pxPerMeter(lat: number): number {
    return this.worldSize / (40_075_016.686 * Math.cos((lat * Math.PI) / 180));
  }
}
