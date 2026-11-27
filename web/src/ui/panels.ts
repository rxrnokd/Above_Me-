/** 패널 HTML 렌더링 (상태 없음 — app.ts 가 1초마다 호출) */
import type { ClosestApproach } from '../../../shared/geo';
import { altitudeColor } from '../colors';
import type { Flight } from '../flights';
import {
  CATEGORY_KO,
  POSITION_SOURCE,
  compassKo,
  countryKo,
  escapeHtml,
  fmtAgo,
  fmtAltitude,
  fmtClock,
  fmtDistance,
  fmtDuration,
  fmtInt,
  fmtSpeed,
  fmtVertical,
  trendArrow,
  trendOf,
} from '../format';

export interface NearbyEntry {
  f: Flight;
  /** 지표 거리 (m) */
  dist: number;
  /** 관측자 → 비행기 방위각 */
  bearing: number;
  /** 고도각 */
  elevation: number;
  approach: ClosestApproach | null;
}

const csOf = (f: Flight) => f.data.callsign ?? f.id.toUpperCase();

function approachText(a: ClosestApproach | null, short: boolean): { text: string; soon: boolean } {
  if (!a) return { text: short ? '' : '속도 정보 없음', soon: false };
  if (a.receding) return { text: short ? '멀어지는 중' : '이미 가장 가까운 지점을 지나 멀어지는 중', soon: false };
  if (a.inSec > 3600) return { text: short ? '1시간+ 후' : '1시간 이상 뒤', soon: false };
  const when = fmtDuration(a.inSec);
  return {
    text: short ? `최근접 ${when} 후 · ${fmtDistance(a.groundDistance)}` : when,
    soon: a.inSec < 600,
  };
}

interface ItemRefs {
  li: HTMLLIElement;
  arrowBox: HTMLDivElement;
  arrow: HTMLSpanElement;
  cs: HTMLDivElement;
  dist: HTMLDivElement;
  sub: HTMLDivElement;
  eta: HTMLDivElement;
}

const listItems = new WeakMap<HTMLElement, Map<string, ItemRefs>>();

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function createItem(id: string): ItemRefs {
  const li = document.createElement('li');
  li.className = 'flight-item';
  li.dataset.id = id;
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
    const e = document.createElement(tag);
    e.className = cls;
    return e;
  };
  const arrowBox = mk('div', 'fi-arrow');
  const arrow = document.createElement('span');
  arrow.textContent = '↑';
  arrowBox.appendChild(arrow);
  const refs: ItemRefs = { li, arrowBox, arrow, cs: mk('div', 'fi-cs'), dist: mk('div', 'fi-dist'), sub: mk('div', 'fi-sub'), eta: mk('div', 'fi-eta') };
  li.append(refs.arrowBox, refs.cs, refs.dist, refs.sub, refs.eta);
  return refs;
}

/**
 * 근처 목록 — 매초 갱신되지만 DOM 노드는 비행기별로 재사용하고 바뀐 글자만 고친다.
 * (innerHTML 로 통째로 바꾸면 클릭 도중 요소가 사라져 클릭이 씹힌다)
 */
export function renderNearby(el: HTMLElement, entries: NearbyEntry[], selectedId: string | null, ready: boolean): void {
  let items = listItems.get(el);
  if (!items) {
    items = new Map();
    listItems.set(el, items);
  }
  const message = !ready
    ? '관측 위치를 확인하는 중…'
    : entries.length === 0
      ? '지금은 반경 안에 비행기가 없어요. 반경을 넓혀 보세요.'
      : null;
  if (message) {
    items.clear();
    if (el.childElementCount !== 1 || !el.firstElementChild?.classList.contains('empty')) {
      el.innerHTML = '<li class="empty"></li>';
    }
    setText(el.firstElementChild as HTMLElement, message);
    return;
  }
  el.querySelector('.empty')?.remove();

  const keep = new Set<string>();
  let prev: Element | null = null;
  for (const e of entries.slice(0, 80)) {
    const f = e.f;
    keep.add(f.id);
    let r = items.get(f.id);
    if (!r) {
      r = createItem(f.id);
      items.set(f.id, r);
    }
    const color = altitudeColor(f.alt, f.data.onGround);
    const ap = approachText(e.approach, true);
    if (r.cs.style.color !== color) {
      r.cs.style.color = color;
      r.arrowBox.style.color = color;
      r.arrowBox.style.borderColor = color;
    }
    const rot = `rotate(${e.bearing.toFixed(0)}deg)`;
    if (r.arrow.style.transform !== rot) r.arrow.style.transform = rot;
    r.arrowBox.title = `${compassKo(e.bearing)}쪽`;
    setText(r.cs, csOf(f));
    setText(r.dist, fmtDistance(e.dist));
    setText(
      r.sub,
      `${f.data.onGround ? '지상' : f.alt == null ? '고도 —' : `${fmtInt(f.alt)} m`} ${trendArrow(f.data.verticalRate, f.data.onGround)} · ${compassKo(e.bearing)} ${Math.max(0, Math.round(e.elevation))}°`,
    );
    setText(r.eta, ap.text);
    r.eta.classList.toggle('soon', ap.soon);
    r.li.classList.toggle('selected', f.id === selectedId);
    r.li.setAttribute('aria-label', `${csOf(f)} ${fmtDistance(e.dist)}`);

    const expected: ChildNode | null = prev ? prev.nextSibling : el.firstChild;
    if (expected !== r.li) el.insertBefore(r.li, expected);
    prev = r.li;
  }
  for (const [id, r] of items) {
    if (!keep.has(id)) {
      r.li.remove();
      items.delete(id);
    }
  }
}

export interface InfoContext {
  f: Flight;
  now: number;
  /** 관측자 기준 정보 (내 머리 위 모드) */
  rel: NearbyEntry | null;
  trackPoints: number;
  trackLoading: boolean;
  trackError: string | null;
  source: 'opensky' | 'mock';
}

export function renderInfo(el: HTMLElement, ctx: InfoContext): void {
  const { f, now, rel } = ctx;
  const a = f.data;
  const color = altitudeColor(f.alt, a.onGround);
  const trend = trendOf(a.verticalRate, a.onGround);
  const trendCls = trend === 'climb' ? 'trend-climb' : trend === 'descend' ? 'trend-descend' : '';
  const age = Math.max(0, now - (a.timePosition ?? a.lastContact));
  const rows: [string, string][] = [
    ['고도 (기압)', fmtAltitude(a.baroAltitude, a.onGround)],
    ['고도 (GNSS)', fmtAltitude(a.geoAltitude, a.onGround)],
    ['속도', fmtSpeed(a.velocity)],
    ['진행 방향', a.track == null ? '—' : `${Math.round(a.track)}° (${compassKo(a.track)})`],
    ['상승/하강', `<span class="${trendCls}">${fmtVertical(a.verticalRate, a.onGround)}</span>`],
    ['출발 국가', escapeHtml(countryKo(a.country))],
  ];
  if (a.squawk) rows.push(['스쿽', a.squawk]);
  if (a.category != null && a.category > 1) rows.push(['기체 분류', CATEGORY_KO[a.category] ?? String(a.category)]);
  rows.push(['위치 출처', POSITION_SOURCE[a.positionSource] ?? String(a.positionSource)]);
  if (rel) {
    rows.push(['내 위치에서', `${fmtDistance(rel.dist)} · ${compassKo(rel.bearing)}쪽`]);
    rows.push(['올려다볼 각도', `방위 ${Math.round(rel.bearing)}° · 고도각 ${Math.max(0, Math.round(rel.elevation))}°`]);
  }

  let approach = '';
  if (rel) {
    const ap = rel.approach;
    if (!ap) approach = '속도·방향 정보가 없어 최근접 시각을 계산할 수 없어요.';
    else if (ap.receding)
      approach = `이미 가장 가까운 지점을 지나 <b>멀어지는 중</b>이에요. (현재 직선거리 ${fmtDistance(ap.slantDistance)})`;
    else
      approach =
        `가장 가까워지는 예상 시각 <b>${fmtClock(now + ap.inSec)}</b> (${fmtDuration(ap.inSec)} 후)<br>` +
        `그때 거리: 지표 ${fmtDistance(ap.groundDistance)} · 직선 ${fmtDistance(ap.slantDistance)}`;
  }

  const trackNote = ctx.trackLoading
    ? '경로 불러오는 중…'
    : ctx.trackError
      ? `서버 경로 없음 (${escapeHtml(ctx.trackError)}) · 브라우저 수집 항적 표시`
      : `경로 점 ${ctx.trackPoints}개`;

  el.innerHTML =
    `<div class="info-head">` +
    `<div class="info-swatch" style="background:${color};color:${color}"></div>` +
    `<div><div class="info-cs" style="color:${color}">${escapeHtml(csOf(f))}</div>` +
    `<div class="info-sub">ICAO24 ${a.icao24}${a.category != null && a.category > 1 ? ` · ${CATEGORY_KO[a.category]?.split(' (')[0] ?? ''}` : ''}${ctx.source === 'mock' ? ' · 모의 데이터' : ''}</div></div>` +
    `<button class="info-close" data-action="close" aria-label="닫기">✕</button></div>` +
    `<dl class="info-grid">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` +
    (approach ? `<div class="info-approach">${approach}<div class="muted small">현재 속도·방향이 유지된다고 가정한 추정</div></div>` : '') +
    `<div class="info-foot">마지막 위치 수신 ${fmtAgo(age)} · ${trackNote}</div>`;
}

export interface Stats {
  count: number;
  highest: Flight | null;
  fastest: Flight | null;
}

export function computeStats(flights: Flight[]): Stats {
  let highest: Flight | null = null;
  let fastest: Flight | null = null;
  for (const f of flights) {
    if (f.data.onGround) continue;
    if (f.alt != null && (!highest || f.alt > (highest.alt ?? -1))) highest = f;
    const v = f.data.velocity;
    if (v != null && (!fastest || v > (fastest.data.velocity ?? -1))) fastest = f;
  }
  return { count: flights.length, highest, fastest };
}

export function renderStats(s: Stats): void {
  const set = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set('stat-count', fmtInt(s.count));
  set('stat-high-value', s.highest?.alt != null ? `${fmtInt(s.highest.alt)} m` : '—');
  set('stat-high-cs', s.highest ? csOf(s.highest) : '');
  set('stat-fast-value', s.fastest?.data.velocity != null ? `${fmtInt(s.fastest.data.velocity * 3.6)} km/h` : '—');
  set('stat-fast-cs', s.fastest ? csOf(s.fastest) : '');
}
