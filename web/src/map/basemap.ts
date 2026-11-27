/**
 * 베이스맵 선택.
 *
 * - 기본: OpenFreeMap "dark" (CARTO Dark Matter 포크, API 키·가입·호출 제한 없음)
 *     https://tiles.openfreemap.org/styles/dark — 출처 표기는 MapLibre 가 스타일에서 자동으로 표시
 * - VITE_CARTO_API_KEY 가 있으면 CARTO Dark Matter (2026년부터 CARTO 는 키 필수)
 * - 둘 다 닿지 않으면(오프라인·방화벽) Natural Earth 해안선으로 만든 내장 지도
 */
import type { StyleSpecification } from 'maplibre-gl';

export type BasemapKind = 'openfreemap' | 'carto' | 'offline';

export interface Basemap {
  kind: BasemapKind;
  style: string | StyleSpecification;
  label: string;
}

const OPENFREEMAP_DARK = 'https://tiles.openfreemap.org/styles/dark';
const CARTO_DARK = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

async function reachable(url: string, timeoutMs = 5000): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function resolveBasemap(forceOffline = false): Promise<Basemap> {
  if (!forceOffline) {
    const key = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
    if (key) {
      const url = `${CARTO_DARK}?key=${encodeURIComponent(key)}`;
      if (await reachable(url)) return { kind: 'carto', style: url, label: 'CARTO Dark Matter' };
    }
    if (await reachable(OPENFREEMAP_DARK)) return { kind: 'openfreemap', style: OPENFREEMAP_DARK, label: 'OpenFreeMap Dark' };
  }
  return { kind: 'offline', style: await offlineStyle(), label: '내장 지도 (Natural Earth)' };
}

/** 키도 네트워크도 필요 없는 최소 다크 지도 */
export async function offlineStyle(): Promise<StyleSpecification> {
  const [{ feature, mesh }, landTopo, countriesTopo] = await Promise.all([
    import('topojson-client'),
    import('world-atlas/land-110m.json'),
    import('world-atlas/countries-110m.json'),
  ]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const land = landTopo.default as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const countries = countriesTopo.default as any;
  const landGeo = feature(land, land.objects.land);
  const borders = mesh(countries, countries.objects.countries, (a: unknown, b: unknown) => a !== b);

  const graticule: GeoJSON.Feature[] = [];
  for (let lon = -180; lon <= 180; lon += 15) {
    const coords: [number, number][] = [];
    for (let lat = -85; lat <= 85; lat += 5) coords.push([lon, lat]);
    graticule.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const coords: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 5) coords.push([lon, lat]);
    graticule.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }

  return {
    version: 8,
    sources: {
      land: { type: 'geojson', data: landGeo as GeoJSON.GeoJSON, attribution: 'Natural Earth (public domain)' },
      borders: { type: 'geojson', data: borders as GeoJSON.GeoJSON },
      graticule: { type: 'geojson', data: { type: 'FeatureCollection', features: graticule } },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#070b11' } },
      { id: 'graticule', type: 'line', source: 'graticule', paint: { 'line-color': '#0f1d27', 'line-width': 0.6 } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#111922' } },
      { id: 'coast', type: 'line', source: 'land', paint: { 'line-color': '#24394a', 'line-width': 0.8 } },
      {
        id: 'borders',
        type: 'line',
        source: 'borders',
        paint: { 'line-color': '#1f3140', 'line-width': 0.6, 'line-dasharray': [2, 2] },
      },
    ],
  };
}
