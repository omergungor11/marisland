import { DESK } from '../content/desk.ts';
import { FLEET_PANEL as P } from '../content/fleet.ts';
import { TODAY } from '../content/inbox.ts';
import { TERMINAL_VIEW, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { FleetSession } from '../fleet/protocol.ts';
import { countJobs, runningOn } from '../fleet/counts.ts';
import { buildJobs } from '../fleet/jobs.ts';
import {
  pendingGates,
  resultBar,
  sessionDuration,
  syncKeyed,
  terminalMark,
} from '../fleet/rows.ts';
import { relTime } from '../fleet/sessions.ts';
import { isTerminal, stateGlyph, whoOf, workState } from '../fleet/state.ts';
import {
  autoSpan,
  barNeighbour,
  layoutLanes,
  nowX,
  ticks,
  type Bar,
  type BarState,
  type Lane,
} from '../fleet/timeline.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { LineSize } from './desk-layout.ts';
import { put, setHtml } from './dom.ts';
import { missing } from './how.ts';
import { mixHex } from './hud-math.ts';
import { escHtml as esc } from './md.ts';

const T = DESK.timeline;
const C = DESK.copy;
const COL = DESK.colors;

/**
 * Timeline (TASK-720; since TASK-756 inside the panel, under İşler): one lane per island, a bar per
 * session, its length the time it ran. `fleet/timeline.ts` decides every box; this file only writes the
 * ones that changed (keyed nodes), so hover and keyboard focus survive the feed.
 *
 *   head   — "Filo · 15 canlı" (opens the list), "N eski", ranges
 *   lane   — island name (opens its list), "+N" sessions without a row, "+" new session, bars
 *   bar    — a click opens the session. Tab reaches one bar, the arrow keys go through the others;
 *            hover and focus show the tip (whole title, island, agent, state, how long)
 */
export interface TimelineDock {
  el: HTMLElement;
  /** Size and rows from `deskLayout`; the next `render` draws at that size. */
  place(size: LineSize | null): void;
  render(now: number): void;
  /** Island the camera looks at (its lane name is lit); null over open sea. */
  setFocusIsland(t: ThemeId | null): void;
  /** The session open in the inspector ('' none). */
  setSelected(id: string): void;
  dispose(): void;
}

export interface TimelineDockOptions {
  store: FleetStore;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  islandName(theme: ThemeId): string;
  /** Minutes east of UTC at `now` (fixed under capture). */
  tzMin(now: number): number;
  onSession(id: string, byKey: boolean): void;
  onIsland(t: ThemeId, byKey: boolean): void;
  onFleet(byKey: boolean): void;
  onOlder(byKey: boolean): void;
  onNew(t: ThemeId): void;
  /** The range changed: render now. */
  onRange(): void;
}

interface BarNode {
  el: HTMLButtonElement;
  fill: HTMLElement;
  glyph: HTMLElement;
  text: HTMLElement;
  dur: HTMLElement;
  key: string;
}
interface LaneNode {
  el: HTMLElement;
  name: HTMLButtonElement;
  hid: HTMLButtonElement;
  track: HTMLElement;
  note: HTMLElement;
  bars: Map<string, BarNode>;
  order: string[];
  key: string;
}

const px = (n: number): string => `${Math.round(n * 10) / 10}px`;

/** Fill and edge of a bar. */
function barColors(state: BarState, accent: string): { fill: string; edge: string } {
  switch (state) {
    case 'mine':
      return { fill: COL.mine, edge: COL.mineEdge };
    case 'handoff':
      return { fill: COL.handoff, edge: COL.mineEdge };
    case 'running':
      return { fill: mixHex(accent, '#FFFFFF', COL.liveMix), edge: accent };
    case 'queued':
      return { fill: 'transparent', edge: accent };
    case 'turn':
      return { fill: COL.turn, edge: COL.turnEdge };
    case 'stopped':
      return { fill: COL.stopped, edge: 'transparent' };
    default:
      return { fill: mixHex(accent, '#FFFFFF', COL.doneMix), edge: 'transparent' };
  }
}

const stateText = (b: Bar, s: FleetSession): string => WORK_STATE.label[workState(s, b.gates)];
/** Island · who (a terminal session says so) · state. */
const tipParts = (b: Bar, s: FleetSession): string[] => [
  THEMES[s.island].displayName,
  ...(isTerminal(s) ? [TERMINAL_VIEW.name] : []),
  whoOf(s),
  stateText(b, s),
];

export function createTimelineDock(root: HTMLElement, o: TimelineDockOptions): TimelineDock {
  const { store } = o;
  const el = document.createElement('section');
  el.className = 'mar-tl';
  el.setAttribute('aria-label', C.dock);
  el.innerHTML = `
    <header class="mar-tl-head">
      <button class="mar-tl-fleet" type="button" title="${C.openFleet}"><b>${C.fleet}</b><span></span></button>
      <span class="mar-tl-off" hidden>${C.offline[0]}<span>${C.offline[1]}</span></span>
      <span class="mar-tl-sp"></span>
      <button class="mar-tl-older" type="button" title="${C.olderHint}" hidden></button>
      <div class="mar-tl-spans" role="group" aria-label="${C.spans}">${[[0, T.auto], ...T.spans]
        .map(([v, l]) => `<button type="button" data-span="${v}">${l}</button>`)
        .join('')}</div>
    </header>
    <div class="mar-tl-body"><div class="mar-tl-grid" aria-hidden="true"></div></div>
    <div class="mar-tl-empty" hidden></div>
    <div class="mar-tl-tip" role="tooltip" id="mar-tl-tip"></div>`;
  root.appendChild(el);
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const fleetBtn = q<HTMLButtonElement>('.mar-tl-fleet');
  const liveEl = q<HTMLElement>('.mar-tl-fleet span');
  const offEl = q<HTMLElement>('.mar-tl-off');
  const olderBtn = q<HTMLButtonElement>('.mar-tl-older');
  const spansEl = q<HTMLElement>('.mar-tl-spans');
  const body = q<HTMLElement>('.mar-tl-body');
  const grid = q<HTMLElement>('.mar-tl-grid');
  const emptyEl = q<HTMLElement>('.mar-tl-empty');
  const tip = q<HTMLElement>('.mar-tl-tip');

  const laneNodes = THEME_IDS.map((t): LaneNode => {
    const l = document.createElement('div');
    l.className = 'mar-tl-lane';
    l.setAttribute('role', 'group');
    l.style.setProperty('--acc', o.accents[t]);
    const label = THEMES[t].displayName;
    l.innerHTML = `<div class="mar-tl-lhead"><button class="mar-tl-name" type="button" data-isle="${t}"><span class="mar-tl-disc">${o.iconFor(t)}</span><b>${esc(label)}</b></button><button class="mar-tl-hid" type="button" data-isle="${t}" hidden></button><button class="mar-tl-new" type="button" data-new="${t}" title="${P.newSession} · ${esc(label)}" aria-label="${P.newSession} · ${esc(label)}">+</button></div><div class="mar-tl-track"><span class="mar-tl-note" hidden></span></div>`;
    body.appendChild(l);
    const e = <E extends HTMLElement>(sel: string): E => l.querySelector(sel) as E;
    return {
      el: l,
      name: e<HTMLButtonElement>('.mar-tl-name'),
      hid: e<HTMLButtonElement>('.mar-tl-hid'),
      track: e<HTMLElement>('.mar-tl-track'),
      note: e<HTMLElement>('.mar-tl-note'),
      bars: new Map(),
      order: [],
      key: '',
    };
  });

  let layout: LineSize | null = null;
  let laneHead: number = DESK.layout.laneHead;
  let width = 0;
  /** 0 = auto. */
  let pinned = 0;
  let span = 0;
  let lanes: Lane[] = [];
  let now = 0;
  let gridKey = '';
  /** The one bar in the tab order. */
  let rove = '';
  let selected = '';
  let here: ThemeId | null = null;
  let tipId = '';

  const node = (id: string): BarNode | undefined => {
    for (const l of laneNodes) {
      const n = l.bars.get(id);
      if (n) return n;
    }
    return undefined;
  };
  const makeBar = (id: string): BarNode => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mar-tl-bar';
    b.dataset.sid = id;
    b.tabIndex = -1;
    b.innerHTML =
      '<i class="mar-tl-fill"></i><span class="mar-tl-txt"><i class="mar-tl-glyph"></i><span></span><em></em></span>';
    const txt = b.lastElementChild as HTMLElement;
    return {
      el: b,
      fill: b.firstElementChild as HTMLElement,
      glyph: txt.children[0] as HTMLElement,
      text: txt.children[1] as HTMLElement,
      dur: txt.children[2] as HTMLElement,
      key: '',
    };
  };

  const drawBar = (n: BarNode, b: Bar, s: FleetSession): void => {
    const row = layout?.row ?? DESK.layout.rows[0].row;
    const dur = sessionDuration(s, now);
    const key = `${px(b.hitX)}|${px(b.hitW)}|${px(b.x)}|${px(b.w)}|${b.row}|${row}|${b.label}|${b.state}|${b.gates}|${b.cut}|${b.dur}|${s.status}|${dur}|${s.agent}|${s.title}|${s.lastLine === undefined ? '' : stateText(b, s)}`;
    if (key === n.key) return;
    n.key = key;
    const st = n.el.style;
    st.left = px(b.hitX);
    st.width = px(b.hitW);
    st.top = px(b.row * row);
    st.height = px(row - 2);
    n.fill.style.left = px(b.x - b.hitX);
    n.fill.style.width = px(b.w);
    const { fill, edge } = barColors(b.state, o.accents[s.island]);
    n.el.style.setProperty('--fill', fill);
    n.el.style.setProperty('--edge', edge);
    n.el.dataset.s = b.state;
    n.el.dataset.at = b.label;
    n.el.classList.toggle('mar-tl-cut', b.cut);
    n.el.classList.toggle('mar-tl-live', b.live);
    // the title box: over the fill, or the free px beside it
    const txt = n.text.parentElement as HTMLElement;
    const l = b.label === 'right' ? b.x + b.w - b.hitX : 0;
    const w =
      b.label === 'in' ? b.w : b.label === 'left' ? b.x - b.hitX : b.hitW - (b.x + b.w - b.hitX);
    txt.style.left = px(l);
    txt.style.width = px(Math.max(0, w));
    const term = isTerminal(s);
    const bare = b.label === 'none';
    if (bare) {
      // no room for a title: a terminal session still shows its mark on the bar
      txt.style.left = px(b.x - b.hitX);
      txt.style.width = px(b.w);
    }
    txt.hidden = bare && !(term && b.w >= T.markMin);
    const g = stateGlyph(workState(s, b.gates));
    // the terminal mark stands before every title, also beside a short bar
    n.glyph.innerHTML = `${term ? terminalMark(11) : ''}${b.label === 'in' ? g.svg : ''}`;
    n.glyph.style.color = b.live ? '' : g.color;
    put(n.text, bare ? '' : b.gates > 1 ? `${b.gates} · ${s.title}` : s.title);
    put(n.dur, b.label === 'in' && b.dur ? dur : '');
    n.el.setAttribute('aria-label', `${s.title}, ${tipParts(b, s).join(', ')}, ${dur}`);
  };

  const renderGrid = (tz: number): void => {
    // ticks sit on whole minutes: the key changes with the drawn px, not with every call
    const list = ticks(now, span, width, tz);
    const key = `${width}|${span}|${list.map((t) => `${t.x.toFixed(1)}${t.label}`).join()}`;
    if (key === gridKey) return;
    gridKey = key;
    grid.innerHTML = `${list
      .map((t) => `<i style="left:${px(t.x)}">${t.label ? `<span>${esc(t.label)}</span>` : ''}</i>`)
      .join('')}<i class="mar-tl-now" style="left:${px(nowX(width))}"><span>${C.now}</span></i>`;
  };

  // ---- tip ------------------------------------------------------------------------------------
  const showTip = (id: string): void => {
    const s = store.sessions.get(id);
    const li = lanes.findIndex((l) => l.bars.some((b) => b.id === id));
    const b = lanes[li]?.bars.find((x) => x.id === id);
    if (!s || !b || !layout) return hideTip();
    tipId = id;
    const parts = tipParts(b, s);
    const last = isTerminal(s)
      ? s.lastLine && TERMINAL_VIEW.lastTool(s.lastLine)
      : resultBar(s.lastLine ?? '');
    tip.innerHTML = `<b>${esc(s.title)}</b><span>${esc(parts.join(' · '))}</span><span>${esc(sessionDuration(s, now))} · ${esc(C.started(relTime(s.startedAt, now, o.tzMin(now))))}</span>${last ? `<span class="mar-tl-tiplast">${esc(last)}</span>` : ''}`;
    tip.style.setProperty('--acc', o.accents[s.island]);
    const w = tip.offsetWidth;
    const { padX, headH, axisH } = DESK.layout;
    const mid = padX + laneHead + Math.max(b.x, b.hitX) + Math.min(b.w, b.hitW) / 2;
    const max = layout.w - w;
    const left = Math.max(0, Math.min(max, mid - w / 2));
    const top = headH + axisH + lanes[li].y + b.row * layout.row - 6;
    tip.style.transform = `translate(${px(left)},calc(${px(top)} - 100%))`;
    tip.classList.add('mar-tl-tipon');
  };
  function hideTip(): void {
    tipId = '';
    tip.classList.remove('mar-tl-tipon');
  }

  const setRove = (id: string): void => {
    if (id === rove) return;
    const was = node(rove);
    if (was) was.el.tabIndex = -1;
    rove = id;
    const n = node(id);
    if (n) n.el.tabIndex = 0;
  };

  // ---- events ---------------------------------------------------------------------------------
  /** A click made with the keyboard (Enter / Space) has no pointer detail. */
  const byKey = (e: MouseEvent): boolean => e.detail === 0;
  const onClick = (e: MouseEvent): void => {
    const t = (e.target as Element).closest<HTMLElement>('button');
    if (!t) return;
    const { sid, isle, span: sp } = t.dataset;
    if (sid) {
      setRove(sid);
      hideTip();
      return o.onSession(sid, byKey(e));
    }
    if (isle) return o.onIsland(isle as ThemeId, byKey(e));
    if (t.dataset.new) return o.onNew(t.dataset.new as ThemeId);
    if (sp !== undefined) {
      pinned = Number(sp);
      return o.onRange();
    }
    if (t === fleetBtn) o.onFleet(byKey(e));
    else if (t === olderBtn) o.onOlder(byKey(e));
  };
  const barId = (e: Event): string =>
    (e.target as Element).closest<HTMLElement>('.mar-tl-bar')?.dataset.sid ?? '';
  const onOver = (e: Event): void => {
    const id = barId(e);
    if (id) showTip(id);
    else if (tipId) hideTip();
  };
  const onFocus = (e: Event): void => {
    const id = barId(e);
    if (!id) return hideTip();
    setRove(id);
    if ((e.target as Element).matches(':focus-visible')) showTip(id);
  };
  const onLeave = (): void => hideTip();
  const onKey = (e: KeyboardEvent): void => {
    const id = barId(e);
    const k = e.key;
    if (
      !id ||
      (k !== 'ArrowLeft' &&
        k !== 'ArrowRight' &&
        k !== 'ArrowUp' &&
        k !== 'ArrowDown' &&
        k !== 'Home' &&
        k !== 'End')
    )
      return;
    // the camera uses the arrows too: on a bar they walk the timeline
    e.preventDefault();
    e.stopPropagation();
    node(barNeighbour(lanes, id, k))?.el.focus();
  };
  el.addEventListener('click', onClick);
  body.addEventListener('pointerover', onOver);
  body.addEventListener('pointerleave', onLeave);
  body.addEventListener('focusin', onFocus);
  body.addEventListener('focusout', onLeave);
  body.addEventListener('keydown', onKey);

  return {
    el,
    place(size) {
      layout = size;
      hideTip();
      if (!size) return;
      el.style.width = px(size.w);
      el.style.height = px(size.h);
      const tight = size.w < DESK.layout.line.tightW;
      el.classList.toggle('mar-tl-tight', tight);
      laneHead = tight ? DESK.layout.laneHeadTight : DESK.layout.laneHead;
      el.style.setProperty('--tl-head', px(laneHead));
      width = size.w - 2 * DESK.layout.padX - laneHead;
    },
    render(at) {
      if (!layout) return;
      now = at;
      const tz = o.tzMin(now);
      const all = [...store.sessions.values()];
      const auto = autoSpan(all, now);
      span = pinned || auto;
      const gates = new Map<string, number>();
      const pending = pendingGates(store);
      for (const g of pending) gates.set(g.fromSessionId, (gates.get(g.fromSessionId) ?? 0) + 1);
      lanes = layoutLanes(all, {
        now,
        span,
        width,
        lanes: THEME_IDS,
        gates,
        rows: layout.rows,
        row: layout.row,
      });

      let older = 0;
      for (const l of lanes) {
        older += l.older;
      }
      const jobs = buildJobs(store, now);
      put(liveEl, P.runningCount(countJobs(jobs, now, tz).running));
      offEl.hidden = store.connected || !store.ready;
      olderBtn.hidden = older === 0;
      put(olderBtn, C.older(older));
      emptyEl.hidden = all.length > 0;
      // without a word from a bridge nothing is known: no "no jobs"
      const known = store.connected || store.ready;
      fleetBtn.hidden = !known;
      setHtml(emptyEl, known ? `<p>${esc(C.empty)}</p>` : missing(TODAY.link.none, 'program'));
      for (const b of spansEl.children as unknown as HTMLElement[]) {
        const v = Number(b.dataset.span);
        b.setAttribute('aria-pressed', String(v === pinned));
        b.classList.toggle('mar-tl-cur', !pinned && v === span);
      }
      renderGrid(tz);

      const shown = new Set<string>();
      lanes.forEach((lane, i) => {
        const n = laneNodes[i];
        const label = THEMES[lane.island].displayName;
        const idle = lane.bars.length || lane.hidden || !all.length;
        const note = idle
          ? ''
          : lane.lastEnd === null
            ? C.laneIdle
            : C.laneLast(relTime(lane.lastEnd, now, tz));
        const running = runningOn(jobs, lane.island);
        const key = `${lane.y}|${lane.h}|${lane.hidden}|${running}|${note}|${o.islandName(lane.island)}`;
        if (key !== n.key) {
          n.key = key;
          n.el.style.top = px(lane.y);
          n.el.style.height = px(lane.h);
          n.el.setAttribute('aria-label', `${label}, ${P.runningCount(running)}`);
          n.name.title = C.openIsland(`${label} · ${o.islandName(lane.island)}`);
          n.hid.hidden = lane.hidden === 0;
          put(n.hid, C.hidden(lane.hidden));
          n.hid.title = C.hiddenHint(lane.hidden);
          n.hid.setAttribute('aria-label', `${label}, ${C.hiddenHint(lane.hidden)}`);
          put(n.note, note);
          n.note.hidden = !note;
        }
        n.order = syncKeyed(
          n.bars,
          n.order,
          lane.bars.map((b) => b.id),
          {
            make: makeBar,
            insert: (b, ref) => n.track.insertBefore(b.el, ref ? ref.el : n.note),
            drop: (b) => b.el.remove(),
          },
        );
        for (const b of lane.bars) {
          shown.add(b.id);
          drawBar(n.bars.get(b.id) as BarNode, b, store.sessions.get(b.id) as FleetSession);
        }
      });
      if (!shown.has(rove)) {
        const bars = lanes.flatMap((l) => l.bars);
        rove = '';
        setRove(
          (bars.find((b) => b.state === 'mine') ?? bars.find((b) => b.live) ?? bars[0])?.id ?? '',
        );
      } else {
        const n = node(rove);
        if (n && n.el.tabIndex !== 0) n.el.tabIndex = 0;
      }
      const sel = node(selected);
      if (sel) sel.el.setAttribute('aria-current', 'true');
      if (tipId) {
        if (shown.has(tipId)) showTip(tipId);
        else hideTip();
      }
    },
    setFocusIsland(t) {
      if (t === here) return;
      here = t;
      laneNodes.forEach((n, i) => n.el.classList.toggle('mar-tl-here', THEME_IDS[i] === t));
    },
    setSelected(id) {
      if (id === selected) return;
      node(selected)?.el.removeAttribute('aria-current');
      selected = id;
      node(id)?.el.setAttribute('aria-current', 'true');
    },
    dispose() {
      el.removeEventListener('click', onClick);
      body.removeEventListener('pointerover', onOver);
      body.removeEventListener('pointerleave', onLeave);
      body.removeEventListener('focusin', onFocus);
      body.removeEventListener('focusout', onLeave);
      body.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
