/**
 * 앱 오케스트레이션: 지도·폴링·애니메이션 루프·모드 전환·UI 갱신.
 */
import { AttributionControl, Map as MlMap, NavigationControl, type StyleSpecification, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre v6 는 워커를 별도 파일에서 import.meta.url 기준으로 찾는다.
// 번들 후에는 그 경로가 달라지므로, Vite 가 내보낸 워커 파일 URL 을 직접 알려준다.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { ConfigResponse, DataSource, StatesResponse, TrackPoint } from '../../shared/types';
import { bboxAround, closestApproach, haversine, initialBearing, lookAngles } from '../../shared/geo';
import { ApiError, fetchConfig, fetchStates, fetchTrack } from './api';
import { legendGradient } from './colors';
import { type Flight, FlightStore, ServerClock, type TrailPoint, mergeTrack } from './flights';
import { compassKo, escapeHtml, fmtAgo, fmtAltShort, fmtDistance, fmtInt } from './format';
import { type Basemap, resolveBasemap } from './map/basemap';
import { NotifyManager } from './notify';
import { PlaneLayer } from './render/plane-layer';
import { SkyView } from './render/sky-view';
import { type NearbyEntry, computeStats, renderInfo, renderNearby, renderStats } from './ui/panels';
import { toast } from './ui/toast';

type Mode = 'world' | 'local';
type View = 'map' | 'sky';

interface ObserverState {
  lat: number;
  lon: number;
  kind: 'gps' | 'default' | 'manual';
  accuracy?: number;
  note?: string;
}

interface Settings {
  mode: Mode;
  radiusKm: number;
  notify: boolean;
  mapOrientation: boolean;
  source?: DataSource;
}

setWorkerUrl(maplibreWorkerUrl);

const SEOUL = { lat: 37.5665, lon: 126.978 };
const M_PER_DEG = 111_194.93;
const SETTINGS_KEY = 'above-me:settings:v1';

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#05090e' } }],
};

function loadSettings(): Settings {
  const defaults: Settings = { mode: 'local', radiusKm: 50, notify: false, mapOrientation: false };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...defaults, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* 저장소 사용 불가 (사생활 보호 모드 등) */
  }
  return defaults;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class App {
  private map!: MlMap;
  private layer!: PlaneLayer;
  private sky!: SkyView;
  private basemap: Basemap | null = null;

  private readonly store = new FlightStore();
  private readonly clock = new ServerClock();
  private readonly notify = new NotifyManager();
  private settings = loadSettings();
  private config: ConfigResponse | null = null;

  private mode: Mode = 'local';
  private view: View = 'map';
  private source: DataSource = 'opensky';
  private observer: ObserverState | null = null;
  private locating = false;

  private selectedId: string | null = null;
  private hoverId: string | null = null;
  private track: { id: string; path: TrackPoint[] | null; loading: boolean; error: string | null } | null = null;

  private pollTimer: number | undefined;
  private pollAbort: AbortController | null = null;
  private nextPollAt = 0;
  private lastError: string | null = null;
  private lastErrorStatus = 0;
  private picking = false;
  private nearby: NearbyEntry[] = [];
  private moveDebounce: number | undefined;
  /** 다시 그려야 할 변화가 있었는지 (데이터·선택·호버 등) */
  private dirty = true;
  private lastMapDraw = 0;
  /** 패널이 차지하는 화면 여백 (하늘 시점 배치용) */
  private insets = { top: 76, right: 344, bottom: 40, left: 344 };
  private radiusDebounce: number | undefined;

  async start(): Promise<void> {
    const params = new URLSearchParams(location.search);
    $('legend-bar').style.background = legendGradient();

    this.config = await fetchConfig().catch(() => null);
    const urlSource = params.get('source');
    const wanted: DataSource | undefined =
      urlSource === 'mock' || urlSource === 'opensky' ? urlSource : this.settings.source;
    this.source =
      this.config && !this.config.allowSourceOverride
        ? this.config.defaultSource
        : (wanted ?? this.config?.defaultSource ?? 'opensky');

    const urlMode = params.get('mode');
    this.mode = urlMode === 'world' || urlMode === 'local' ? urlMode : this.settings.mode;
    const r = Number(params.get('radius'));
    if (r >= 5 && r <= 200) this.settings.radiusKm = r;

    this.createMap();
    this.bindUi();
    this.setRadiusUi();
    void this.loadBasemap(params.has('offline'));

    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    if (params.has('lat') && params.has('lon') && Number.isFinite(lat) && Number.isFinite(lon)) {
      this.setObserver({ lat, lon, kind: 'manual' });
    }

    this.setMode(this.mode, true);
    if (params.get('view') === 'sky' && this.mode === 'local') this.setView('sky');
    if (this.settings.notify) {
      // 권한이 이미 허용된 경우에만 자동 재개 (권한 요청은 사용자 클릭으로)
      if (this.notify.permission === 'granted') this.notify.enabled = true;
      ($('notify-toggle') as HTMLInputElement).checked = this.notify.enabled;
    }

    requestAnimationFrame(this.frame);
    window.setInterval(() => this.tick(), 1000);
    this.tick();
  }

  // ── 지도 ─────────────────────────────────────────────────

  private createMap(): void {
    const start = this.observer ?? SEOUL;
    this.map = new MlMap({
      container: 'map',
      style: EMPTY_STYLE,
      center: [start.lon, start.lat],
      zoom: this.mode === 'local' ? 8.5 : 3,
      minZoom: 1,
      maxZoom: 15,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      renderWorldCopies: true,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    this.map.addControl(
      new AttributionControl({
        customAttribution:
          '항공기 데이터 © <a href="https://opensky-network.org" target="_blank" rel="noopener">The OpenSky Network</a>',
      }),
      'bottom-left',
    );

    this.layer = new PlaneLayer(this.map);
    this.sky = new SkyView($('sky'));

    this.map.on('resize', () => {
      this.layer.resize();
      this.markDirty();
    });
    this.map.on('styledata', () => this.markDirty());
    // 지도가 움직이는 동안에는 지도 렌더 직후에 그려서 1프레임 어긋남(흔들림)을 없앤다
    this.map.on('render', () => {
      if (this.view === 'map' && this.map.isMoving()) this.drawMap(performance.now());
    });
    this.map.on('moveend', () => {
      if (this.mode !== 'world') return;
      clearTimeout(this.moveDebounce);
      this.moveDebounce = window.setTimeout(() => this.poll(), 450);
    });
    this.map.on('mousemove', (e) => {
      if (this.view !== 'map') return;
      const f = this.layer.hitTest(e.point.x, e.point.y);
      if ((f?.id ?? null) !== this.hoverId) this.markDirty();
      this.hoverId = f?.id ?? null;
      this.map.getCanvas().style.cursor = this.picking ? 'crosshair' : f ? 'pointer' : '';
    });
    this.map.on('click', (e) => {
      if (this.picking) {
        this.setPicking(false);
        this.setObserver({ lat: e.lngLat.lat, lon: e.lngLat.wrap().lng, kind: 'manual' });
        return;
      }
      const f = this.layer.hitTest(e.point.x, e.point.y);
      this.select(f?.id ?? null);
    });
  }

  private async loadBasemap(forceOffline: boolean): Promise<void> {
    this.basemap = await resolveBasemap(forceOffline);
    this.map.setStyle(this.basemap.style, { diff: false });
    this.renderSourceMeta();
  }

  private fitRadius(animate = true): void {
    if (!this.observer) return;
    const b = bboxAround(this.observer.lat, this.observer.lon, this.settings.radiusKm * 1000 * 1.08);
    // 실제 패널 위치를 읽어서 반경 원이 패널에 가리지 않는 영역에 맞춘다
    this.measureInsets();
    const { top, right, bottom, left } = this.insets;
    const padding = { top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom), left: Math.round(left) };
    // 패딩이 지도보다 크면 MapLibre 가 경고하므로 보정
    const w = this.map.getContainer().clientWidth;
    const h = this.map.getContainer().clientHeight;
    if (padding.left + padding.right > w - 80) padding.left = padding.right = 16;
    if (padding.top + padding.bottom > h - 80) padding.top = padding.bottom = 16;
    this.map.fitBounds(
      [
        [b.lomin, b.lamin],
        [b.lomax, b.lamax],
      ],
      { padding, duration: animate ? 900 : 0, maxZoom: 13 },
    );
  }

  // ── 모드 / 보기 ──────────────────────────────────────────

  private setMode(mode: Mode, initial = false): void {
    this.mode = mode;
    $('app').dataset.mode = mode;
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
      b.setAttribute('aria-selected', String(b.dataset.mode === mode));
    });
    $('stats-scope').textContent = mode === 'local' ? '반경 안' : '화면 안';
    this.notify.reset();

    if (mode === 'world') {
      this.setView('map');
      if (!initial) this.map.easeTo({ zoom: Math.min(this.map.getZoom(), 4), duration: 900 });
    } else {
      if (!this.observer && !this.locating) this.locate();
      else this.fitRadius(!initial);
    }
    this.settings.mode = mode;
    this.saveSettings();
    this.markDirty();
    this.poll();
  }

  private setView(view: View): void {
    if (view === 'sky' && this.mode !== 'local') view = 'map';
    this.view = view;
    const skyEl = $('sky');
    skyEl.hidden = view !== 'sky';
    this.layer.setVisible(view === 'map');
    $('mirror-row').hidden = view !== 'sky';
    this.dirty = true;
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
      b.setAttribute('aria-selected', String(b.dataset.view === view));
    });
  }

  // ── 관측 위치 ────────────────────────────────────────────

  private locate(): void {
    this.locating = true;
    this.renderLocation();
    const fallback = (note: string) => {
      this.locating = false;
      this.setObserver({ ...SEOUL, kind: 'default', note });
    };
    if (!('geolocation' in navigator)) {
      fallback('이 브라우저는 위치 기능을 지원하지 않아요');
      return;
    }
    if (!window.isSecureContext) {
      fallback('HTTPS(또는 localhost)가 아니면 위치를 쓸 수 없어요');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.locating = false;
        this.setObserver({ lat: pos.coords.latitude, lon: pos.coords.longitude, kind: 'gps', accuracy: pos.coords.accuracy });
      },
      (err) => {
        const note =
          err.code === err.PERMISSION_DENIED
            ? '위치 권한이 거부되어'
            : err.code === err.TIMEOUT
              ? '위치 확인 시간이 초과되어'
              : '위치를 확인할 수 없어';
        fallback(note);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  }

  private setObserver(obs: ObserverState): void {
    this.observer = obs;
    this.markDirty();
    this.notify.reset();
    this.renderLocation();
    if (this.mode === 'local') {
      this.fitRadius();
      this.poll();
    }
  }

  private renderLocation(): void {
    const el = $('loc-line');
    if (this.locating && !this.observer) {
      el.innerHTML = '위치 권한을 확인하는 중… <span class="muted">(거부하면 서울을 기준으로 보여드려요)</span>';
      return;
    }
    const o = this.observer;
    if (!o) {
      el.textContent = '—';
      return;
    }
    const coord = `<span class="coord">${o.lat.toFixed(4)}, ${o.lon.toFixed(4)}</span>`;
    if (o.kind === 'gps') {
      el.innerHTML = `📍 현재 위치 ${o.accuracy ? `<span class="muted">(±${fmtDistance(o.accuracy)})</span>` : ''}<br>${coord}`;
    } else if (o.kind === 'manual') {
      el.innerHTML = `📌 지정한 위치<br>${coord}`;
    } else {
      el.innerHTML = `<span class="warn">${escapeHtml(o.note ?? '')} 기본 위치(서울)를 사용합니다.</span><br>${coord}`;
    }
  }

  private setPicking(on: boolean): void {
    this.picking = on;
    $('pick-hint').hidden = !on;
    $('btn-pick').classList.toggle('active', on);
    this.map.getCanvas().style.cursor = on ? 'crosshair' : '';
    if (on && this.view === 'sky') this.setView('map');
  }

  // ── 데이터 폴링 ──────────────────────────────────────────

  private requestBBox() {
    if (this.mode === 'local') {
      if (!this.observer) return undefined; // 위치 확인 전에는 호출하지 않음 (크레딧 절약)
      // 반경보다 약간 넓게 → 곧 들어올 비행기도 미리 알 수 있도록
      const b = bboxAround(this.observer.lat, this.observer.lon, this.settings.radiusKm * 1000 * 1.25 + 15_000);
      if (b.lomin < -180 || b.lomax > 180) return null;
      return b;
    }
    const zoom = this.map.getZoom();
    const bounds = this.map.getBounds();
    const w = bounds.getWest();
    const e = bounds.getEast();
    if (zoom < 3.5 || e - w >= 360 || w < -180 || e > 180) return null; // 전역 (캐시 공유)
    return {
      lamin: Math.max(-90, bounds.getSouth()),
      lamax: Math.min(90, bounds.getNorth()),
      lomin: w,
      lomax: e,
    };
  }

  private poll(): void {
    clearTimeout(this.pollTimer);
    const bbox = this.requestBBox();
    if (bbox === undefined) return;
    this.pollAbort?.abort();
    const ctrl = new AbortController();
    this.pollAbort = ctrl;
    const source = this.source;
    const mode = this.mode;

    fetchStates(bbox, source, ctrl.signal)
      .then((resp) => {
        if (ctrl.signal.aborted || source !== this.source || mode !== this.mode) return;
        this.onStates(resp);
        this.schedulePoll(resp.nextRefreshSec);
      })
      .catch((err: unknown) => {
        if ((err as Error).name === 'AbortError') return;
        const e = err as ApiError;
        this.lastError = e.message ?? String(err);
        this.lastErrorStatus = e.status ?? 0;
        this.renderBanner();
        this.schedulePoll(e.retryAfterSec ?? 15);
      });
  }

  private schedulePoll(sec: number): void {
    clearTimeout(this.pollTimer);
    // 캐시 만료 직후에 맞춰 + 약간의 지터 (여러 탭이 동시에 몰리지 않도록)
    const delay = Math.min(300, Math.max(3, sec + 0.4 + Math.random() * 0.8));
    this.nextPollAt = Date.now() + delay * 1000;
    this.pollTimer = window.setTimeout(() => this.poll(), delay * 1000);
  }

  private onStates(resp: StatesResponse): void {
    this.clock.sync(resp.serverTime);
    this.store.ingest(resp, this.clock.now());
    this.markDirty();
    this.lastError = resp.error ?? null;
    this.lastErrorStatus = 0;
    if (this.selectedId && !this.store.flights.has(this.selectedId)) {
      toast(`선택한 비행기가 수신 범위를 벗어났어요.`);
      this.select(null);
    }
    this.renderBanner();
    this.renderStatus();
  }

  // ── 선택 / 경로 ──────────────────────────────────────────

  private select(id: string | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.track = null;
    this.markDirty();
    if (id) {
      const t = { id, path: null as TrackPoint[] | null, loading: true, error: null as string | null };
      this.track = t;
      fetchTrack(id, this.source)
        .then((res) => {
          t.path = res.path;
          t.error = res.error ?? (res.path.length === 0 ? '진행 중인 경로 정보 없음' : null);
        })
        .catch((err: unknown) => {
          t.error = (err as Error).message;
        })
        .finally(() => {
          t.loading = false;
          if (this.selectedId === id) this.renderInfoCard();
          this.markDirty();
        });
    }
    this.renderInfoCard();
    this.renderNearbyList();
  }

  /** 선택된 비행기를 지도 중심 근처로 (화면 밖일 때만) */
  private reveal(f: Flight): void {
    if (this.view !== 'map') return;
    const p = this.map.project([f.lon, f.lat]);
    const c = this.map.getContainer();
    if (p.x < 340 || p.x > c.clientWidth - 340 || p.y < 80 || p.y > c.clientHeight - 40) {
      this.map.easeTo({ center: [f.lon, f.lat], duration: 700 });
    }
  }

  private currentTrail(): TrailPoint[] | null {
    if (!this.selectedId) return null;
    const f = this.store.flights.get(this.selectedId);
    if (!f) return null;
    const server = this.track?.id === f.id ? this.track.path : null;
    return mergeTrack(server, f);
  }

  // ── 렌더 루프 ────────────────────────────────────────────

  private inRadiusFn(): (f: Flight) => boolean {
    const o = this.observer;
    if (this.mode !== 'local' || !o) return () => true;
    const lat0 = o.lat;
    const lon0 = o.lon;
    const kx = Math.cos((lat0 * Math.PI) / 180) * M_PER_DEG;
    const r = this.settings.radiusKm * 1000;
    const r2 = r * r;
    return (f) => {
      const dy = (f.lat - lat0) * M_PER_DEG;
      let dl = f.lon - lon0;
      if (dl > 180) dl -= 360;
      else if (dl < -180) dl += 360;
      const dx = dl * kx;
      return dx * dx + dy * dy <= r2;
    };
  }

  /**
   * 전 세계 모드에서는 비행기가 화면에서 0.3px 이상 움직일 때만 다시 그린다.
   * (줌 2에서 제트기는 초당 0.01px 정도 — 60fps 로 수천 대를 그릴 이유가 없다)
   */
  private redrawIntervalMs(): number {
    if (this.mode === 'local') return 0;
    const z = this.map.getZoom();
    const lat = this.map.getCenter().lat;
    const pxPerSec = (300 * 512 * 2 ** z) / (40_075_016.686 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    return Math.min(250, Math.max(16, 300 / pxPerSec));
  }

  private markDirty(): void {
    this.dirty = true;
  }

  private frame = (tMs: number): void => {
    requestAnimationFrame(this.frame);
    if (this.view === 'map') {
      // 지도가 움직이는 중에는 'render' 이벤트에서 그림
      if (this.map.isMoving()) return;
      if (this.dirty || tMs - this.lastMapDraw >= this.redrawIntervalMs()) this.drawMap(tMs);
    } else if (this.observer) {
      const now = this.clock.now();
      this.store.stepAll(now);
      const inside = this.inRadiusFn();
      this.sky.draw({
        flights: this.store.list.filter(inside),
        store: this.store,
        observer: this.observer,
        now,
        selectedId: this.selectedId,
        hoverId: this.hoverId,
        trail: this.currentTrail(),
        mapOrientation: this.settings.mapOrientation,
        t: tMs,
        insets: this.insets,
      });
    }
  };

  private drawMap(tMs: number): void {
    this.dirty = false;
    this.lastMapDraw = tMs;
    this.store.stepAll(this.clock.now());
    const local = this.mode === 'local' && this.observer != null;
    this.layer.draw({
      animate: local || this.redrawIntervalMs() <= 40,
      flights: this.store.list,
      include: this.inRadiusFn(),
      selectedId: this.selectedId,
      hoverId: this.hoverId,
      trail: this.currentTrail(),
      observer: local ? this.observer : null,
      radiusM: local ? this.settings.radiusKm * 1000 : null,
      t: tMs,
      labels: 'auto',
    });
  }

  // ── 1초 주기 UI 갱신 ─────────────────────────────────────

  /** 패널 위치를 읽어 하늘 시점이 피해야 할 여백 계산 */
  private measureInsets(): void {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const top = $('app').querySelector('.topbar')!.getBoundingClientRect().bottom + 8;
    if (W < 760) {
      const left = $('panel-left').getBoundingClientRect();
      this.insets = { top: top + 24, right: 8, bottom: H - left.top + 26, left: 8 };
    } else {
      const l = $('panel-left').getBoundingClientRect();
      const r = $('panel-right').getBoundingClientRect();
      this.insets = { top: top + 22, right: W - r.left + 12, bottom: 36, left: l.right + 12 };
    }
  }

  private tick(): void {
    this.measureInsets();
    this.computeNearby();
    this.renderNearbyList();
    this.renderInfoCard();
    this.renderStatus();
    const flights = this.mode === 'local' ? this.nearby.map((n) => n.f) : this.layer.visibleFlights;
    renderStats(computeStats(flights));
    if (this.mode === 'local') {
      this.notify.evaluate(
        this.nearby
          .filter((n) => !n.f.data.onGround)
          .map((n) => ({
            id: n.f.id,
            callsign: n.f.data.callsign ?? n.f.id.toUpperCase(),
            detail: `${compassKo(n.bearing)}쪽 ${fmtDistance(n.dist)} · 고도 ${fmtAltShort(n.f.alt)}`,
          })),
      );
    }
  }

  private computeNearby(): void {
    const o = this.observer;
    if (this.mode !== 'local' || !o) {
      this.nearby = [];
      return;
    }
    const inside = this.inRadiusFn();
    const out: NearbyEntry[] = [];
    for (const f of this.store.list) {
      if (!inside(f)) continue;
      const alt = f.alt ?? 0;
      out.push({
        f,
        dist: haversine(o.lat, o.lon, f.lat, f.lon),
        bearing: initialBearing(o.lat, o.lon, f.lat, f.lon),
        elevation: lookAngles(o.lat, o.lon, 0, f.lat, f.lon, alt).elevation,
        approach: f.data.onGround ? null : closestApproach(o.lat, o.lon, f.lat, f.lon, alt, f.data.velocity, f.data.track == null ? null : f.hdg),
      });
    }
    out.sort((a, b) => a.dist - b.dist);
    this.nearby = out;
    $('nearby-count').textContent = fmtInt(out.length);
  }

  private renderNearbyList(): void {
    if (this.mode !== 'local') return;
    renderNearby($('nearby-list'), this.nearby, this.selectedId, this.observer != null);
  }

  private renderInfoCard(): void {
    const card = $('info-card');
    const f = this.selectedId ? this.store.flights.get(this.selectedId) : undefined;
    if (!f) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const rel = this.mode === 'local' ? (this.nearby.find((n) => n.f.id === f.id) ?? this.relativeTo(f)) : null;
    const merged = this.currentTrail();
    renderInfo(card, {
      f,
      now: this.clock.now(),
      rel,
      trackPoints: merged ? merged.length - 1 : 0,
      trackLoading: this.track?.loading ?? false,
      trackError: this.track?.error ?? null,
      source: this.store.lastResponse?.source ?? this.source,
    });
  }

  private relativeTo(f: Flight): NearbyEntry | null {
    const o = this.observer;
    if (!o) return null;
    const alt = f.alt ?? 0;
    return {
      f,
      dist: haversine(o.lat, o.lon, f.lat, f.lon),
      bearing: initialBearing(o.lat, o.lon, f.lat, f.lon),
      elevation: lookAngles(o.lat, o.lon, 0, f.lat, f.lon, alt).elevation,
      approach: closestApproach(o.lat, o.lon, f.lat, f.lon, alt, f.data.velocity, f.hdg),
    };
  }

  private renderStatus(): void {
    const el = $('status');
    const resp = this.store.lastResponse;
    const label = el.querySelector('.status-label')!;
    const detail = el.querySelector('.status-detail')!;
    if (!resp) {
      el.dataset.state = this.lastError ? 'error' : 'idle';
      label.textContent = this.lastError ? 'OFFLINE' : this.locating ? '위치 확인' : '연결 중';
      detail.textContent = this.lastError ?? '';
      return;
    }
    const dataAge = Math.max(0, this.clock.now() - resp.time);
    const next = Math.max(0, Math.round((this.nextPollAt - Date.now()) / 1000));
    const parts: string[] = [];
    if (resp.source === 'mock') {
      el.dataset.state = 'mock';
      label.textContent = 'MOCK';
      parts.push('모의 데이터');
    } else {
      el.dataset.state = resp.stale ? 'stale' : 'live';
      label.textContent = resp.stale ? 'STALE' : 'LIVE';
      parts.push('OpenSky');
      const c = resp.credits;
      if (c.remaining != null) parts.push(`크레딧 ${fmtInt(c.remaining)}/${fmtInt(c.dailyQuota)}`);
    }
    parts.push(`데이터 ${fmtAgo(dataAge)}`);
    parts.push(`갱신 ${next}s`);
    detail.textContent = parts.join(' · ');
  }

  private renderBanner(): void {
    const el = $('banner');
    const resp = this.store.lastResponse;
    const err = this.lastError;
    if (!err) {
      el.hidden = true;
      return;
    }
    const canMock = this.source === 'opensky' && (this.config?.allowSourceOverride ?? true);
    const stale = resp && resp.stale ? ' 이전 데이터를 보여주는 중이며 위치는 추정값입니다.' : '';
    el.innerHTML =
      `⚠ ${escapeHtml(err)}.${stale}` +
      (canMock ? `<br><button class="btn" data-action="mock">Mock 데이터로 보기</button>` : '');
    el.hidden = false;
  }

  private renderSourceMeta(): void {
    const el = $('source-meta');
    const lines: string[] = [];
    if (this.source === 'mock') {
      lines.push('모의 데이터 — 실제 항공기가 아닙니다');
    } else if (this.config) {
      lines.push(this.config.authenticated ? `OAuth2 인증 · 하루 ${fmtInt(this.config.dailyQuota)} 크레딧` : `익명 · 하루 ${fmtInt(this.config.dailyQuota)} 크레딧`);
      lines.push(`서버 캐시 지역 ${this.config.ttl.local}s / 전역 ${this.config.ttl.global}s`);
    }
    if (this.basemap) lines.push(`지도: ${this.basemap.label}`);
    el.innerHTML = lines.map(escapeHtml).join('<br>');
    document.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((b) => {
      b.classList.toggle('active', b.dataset.source === this.source);
      b.disabled = this.config ? !this.config.allowSourceOverride && b.dataset.source !== this.source : false;
    });
  }

  private setSource(source: DataSource): void {
    if (source === this.source) return;
    this.source = source;
    this.settings.source = source;
    this.saveSettings();
    this.store.clear();
    this.select(null);
    this.lastError = null;
    this.renderBanner();
    this.renderSourceMeta();
    this.poll();
  }

  private setRadiusUi(): void {
    ($('radius') as HTMLInputElement).value = String(this.settings.radiusKm);
    $('radius-value').textContent = String(this.settings.radiusKm);
    ($('mirror-toggle') as HTMLInputElement).checked = this.settings.mapOrientation;
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      /* ignore */
    }
  }

  // ── 이벤트 바인딩 ────────────────────────────────────────

  private bindUi(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => this.setMode(b.dataset.mode as Mode)),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
      b.addEventListener('click', () => this.setView(b.dataset.view as View)),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((b) =>
      b.addEventListener('click', () => this.setSource(b.dataset.source as DataSource)),
    );
    this.renderSourceMeta();

    $('btn-locate').addEventListener('click', () => this.locate());
    $('btn-pick').addEventListener('click', () => this.setPicking(!this.picking));
    $('pick-cancel').addEventListener('click', () => this.setPicking(false));

    const radius = $('radius') as HTMLInputElement;
    radius.addEventListener('input', () => {
      this.settings.radiusKm = Number(radius.value);
      $('radius-value').textContent = radius.value;
      this.notify.reset();
      clearTimeout(this.radiusDebounce);
      this.radiusDebounce = window.setTimeout(() => {
        this.saveSettings();
        this.fitRadius();
        this.poll();
      }, 350);
    });

    const notifyToggle = $('notify-toggle') as HTMLInputElement;
    notifyToggle.addEventListener('change', async () => {
      if (notifyToggle.checked) await this.notify.enable();
      else this.notify.disable();
      this.settings.notify = notifyToggle.checked;
      this.saveSettings();
    });

    const mirror = $('mirror-toggle') as HTMLInputElement;
    mirror.addEventListener('change', () => {
      this.settings.mapOrientation = mirror.checked;
      this.saveSettings();
    });

    const list = $('nearby-list');
    const pickFromList = (target: EventTarget | null) => {
      const li = (target as HTMLElement | null)?.closest<HTMLElement>('[data-id]');
      if (!li?.dataset.id) return;
      const id = li.dataset.id;
      this.select(id === this.selectedId ? null : id);
    };
    list.addEventListener('click', (e) => pickFromList(e.target));
    list.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pickFromList(e.target);
      }
    });

    $('info-card').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-action="close"]')) this.select(null);
    });
    $('banner').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-action="mock"]')) this.setSource('mock');
    });

    for (const [btn, key] of [
      ['stat-high', 'highest'],
      ['stat-fast', 'fastest'],
    ] as const) {
      $(btn).addEventListener('click', () => {
        const flights = this.mode === 'local' ? this.nearby.map((n) => n.f) : this.layer.visibleFlights;
        const f = computeStats(flights)[key];
        if (!f) return;
        this.select(f.id);
        this.reveal(f);
      });
    }

    const skyEl = $('sky');
    skyEl.addEventListener('mousemove', (e) => {
      const r = skyEl.getBoundingClientRect();
      const f = this.sky.hitTest(e.clientX - r.left, e.clientY - r.top);
      this.hoverId = f?.id ?? null;
      skyEl.style.cursor = f ? 'pointer' : '';
    });
    skyEl.addEventListener('click', (e) => {
      const r = skyEl.getBoundingClientRect();
      const f = this.sky.hitTest(e.clientX - r.left, e.clientY - r.top);
      this.select(f?.id ?? null);
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.picking) this.setPicking(false);
        else this.select(null);
      }
    });
    document.addEventListener('visibilitychange', () => {
      // 탭이 다시 보이면 바로 갱신 (백그라운드에서는 타이머가 느려질 수 있음)
      if (!document.hidden && Date.now() > this.nextPollAt) this.poll();
    });
  }
}
