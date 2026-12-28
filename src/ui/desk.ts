import { DESK } from '../content/desk.ts';
import { ADMIN, FLEET_CARD, FLEET_KEY_CARD } from '../content/fleet.ts';
import { FRAME } from '../content/frame.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { KbApi } from '../fleet/kb.ts';
import { createDrafts } from '../fleet/composer.ts';
import { storeCounts } from '../fleet/counts.ts';
import { inboxItems, waitingJobs } from '../fleet/inbox.ts';
import { gatedSessions, parseDockMark, termSession } from '../fleet/term.ts';
import type { ThemeId } from '../world/types.ts';
import { DOCK_TERM } from '../content/dock-term.ts';
import { createCommand } from './command.ts';
import { coveredBoxes, deskLayout, type Box, type DeskLayout } from './desk-layout.ts';
import { createDockTerm } from './dock-term.ts';
import { createGive, type Give } from './give.ts';
import { howTo } from './how.ts';
import { createInspector, type Inspector } from './inspector.ts';
import { createTimelineDock } from './timeline-dock.ts';

/**
 * The fleet's frame (TASK-756, D-243), laid out by `deskLayout`: the command card on the map while
 * the panel is closed, the panel on the right (`inspector.ts`, the timeline inside it), the terminal
 * strip at the bottom once a session was opened in it. This file owns what they share:
 *
 *   layout  — on resize, when the panel changes its mode, when the first snapshot arrives; the
 *             boxes go to the cards, to the HUD row and compass (CSS variables) and to `onLayout`
 *   renders — a store event marks the cards dirty; they render at most every `DESK.renderMs`, on
 *             the slow timer `DESK.growMs` (durations, growing bars), and at once after a click.
 *             `update` only compares two numbers on every other frame
 *
 * Without a fleet snapshot (no bridge) there is no command card and the HUD stays as it was; the public
 * page (fleet off) never creates the desk. A bridge that refuses this page (TASK-752): the cards make
 * room for one that says what to do, and are as they were once it lets the page in.
 */
export interface Desk {
  readonly inspector: Inspector;
  /** The steps of giving a job (TASK-758), on the command card or in the panel. */
  readonly give: Give;
  readonly layout: DeskLayout;
  /** Boxes the labels and the courier card keep clear of (a new array on every layout). */
  readonly covered: readonly Box[];
  /** Px at the viewport's bottom the courier card keeps free. */
  readonly bottomClear: number;
  /** The full panel, on Bugün (`panel=admin`). */
  setBoardOpen(open: boolean): void;
  /** The list card of this island (its label was clicked). */
  openIsland(t: ThemeId): void;
  /** Island under the camera (null: open sea or the overview): its lane is lit. */
  setFocusIsland(t: ThemeId | null): void;
  /** Every frame; `visible`: the HUD is on screen (not photo / edit mode, not hidden). */
  update(now: number, visible: boolean): void;
  /** Render the cards now. */
  flush(): void;
  /** TASK-746: this session in the terminal strip; false when it does not fit. */
  openTerminal(sessionId: string): boolean;
  dispose(): void;
}

export interface DeskOptions {
  store: FleetStore;
  kb: KbApi | null;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  islandName(theme: ThemeId): string;
  /** Fleet clock (ms; fixed under capture). */
  now(): number;
  capture: boolean;
  /** Bring this island into view. */
  onFly(t: ThemeId): void;
  /** The boxes changed: HUD row place, labels, camera insets. */
  onLayout(layout: DeskLayout): void;
  /** Wide mode opened / closed, or the number of pending gates changed (HUD button). */
  onState(s: { board: boolean; waiting: number }): void;
  covered(): boolean;
  cardOpen(): boolean;
}

export function createDesk(root: HTMLElement, o: DeskOptions): Desk {
  const { store } = o;
  const tzMin = (now: number): number =>
    o.capture ? ADMIN.sessions.captureTzMin : -new Date(now).getTimezoneOffset();
  let layout = deskLayout(window.innerWidth, window.innerHeight, 'closed', false);
  let covered: Box[] = [];
  let dirty = true;
  let last = -Infinity;
  let sampleEl: HTMLElement | null = null;
  let rendering = false;
  let ready = false;
  let refused = false;
  let waiting = -1;
  let board = false;

  const shared = {
    store,
    accents: o.accents,
    iconFor: o.iconFor,
    islandName: o.islandName,
    tzMin,
  };
  /** The terminal strip is open; where the focus was then; whether it fits beside the panel. */
  let stripOpen = false;
  let stripFrom: HTMLElement | null = null;
  let stripFits = false;
  // TASK-746: the last session opened, remembered in this browser
  const markKey = `${DOCK_TERM.key}${store.mode}`;
  const box = ((): Storage | null => {
    try {
      return o.capture ? null : window.localStorage;
    } catch {
      return null;
    }
  })();
  const readMark = (): string | null => {
    try {
      return box?.getItem(markKey) ?? null;
    } catch {
      return null;
    }
  };
  const mark = parseDockMark(readMark());
  const saveMark = (): void => {
    try {
      box?.setItem(markKey, JSON.stringify(mark));
    } catch {
      // full or refused: the choice lasts as long as the page
    }
  };
  /** The inspector's session as last seen. */
  let seen = '';
  /** A session opened elsewhere that the terminal has not taken yet. */
  let follow = '';

  if (store.mode === 'mock') {
    const sample = document.createElement('p');
    sample.className = 'mar-sample';
    sample.textContent = FRAME.sample;
    sample.title = FRAME.sampleTip;
    root.appendChild(sample);
    sampleEl = sample;
    root.classList.add('mar-sampled');
  }

  const drafts = createDrafts();
  // before the inspector: its Esc runs first
  const term = createDockTerm({
    store,
    drafts,
    accents: o.accents,
    tzMin,
    now: o.now,
    onPick(id) {
      mark.session = id;
      follow = '';
      saveMark();
      flush();
    },
    onPanel(id, byKey) {
      const s = store.sessions.get(id);
      inspector.open({ kind: 'session', id }, byKey);
      if (s) o.onFly(s.island);
    },
    onGate: (id) => inspector.openGate(id),
    onRoute: (chat) => inspector.showBoard(`sohbet:${chat}`),
    onChange: () => flush(),
  });
  const lineEl = document.createElement('div');
  lineEl.className = 'mar-line';
  lineEl.hidden = true;
  const give = createGive({
    store,
    accents: o.accents,
    now: o.now,
    tzMin,
    capture: o.capture,
    openJob: (id) => inspector.showBoard(id ? `sessionlar:@is,${id}` : 'sessionlar', true),
    openChat: (id) => inspector.showBoard(`sohbet:${id}`, true),
    onIsland(t) {
      inspector.push({ kind: 'draft', island: t });
      o.onFly(t);
    },
    onChange: () => flush(),
  });
  const inspector = createInspector(root, {
    ...shared,
    give,
    kb: o.kb,
    drafts,
    lineEl,
    hasStrip: () => stripFits,
    onTerminal: (id) => void openTerminal(id),
    now: o.now,
    capture: o.capture,
    onFly: o.onFly,
    onView: () => {
      relayout();
      flush();
    },
    onChange: () => flush(),
    covered: o.covered,
    cardOpen: o.cardOpen,
  });
  const dock = createTimelineDock(lineEl, {
    ...shared,
    onSession(id) {
      const s = store.sessions.get(id);
      if (!s) return;
      // the job of that bar, over the timeline (TASK-759)
      inspector.showBoard(`sessionlar:@cizelge,${s.requestId}`);
      o.onFly(s.island);
    },
    onIsland(t) {
      inspector.push({ kind: 'list', island: t });
      o.onFly(t);
    },
    onFleet: () => inspector.push({ kind: 'list', island: null }),
    onOlder: () => inspector.showBoard('sessionlar'),
    onNew(t) {
      inspector.push({ kind: 'draft', island: t });
      o.onFly(t);
    },
    onRange: () => flush(),
  });
  const command = createCommand(root, {
    counts: () => {
      const now = o.now();
      return storeCounts(store, now, tzMin(now), inspector.archived());
    },
    onWaiting: (byKey) => inspector.open({ kind: 'inbox' }, byKey),
    onJobs: (byKey) => inspector.showBoard('sessionlar', byKey),
    onPanel: (byKey) => inspector.showBoard('bugun', byKey),
  });
  // Tab order: the command card comes first, then the card it opens
  root.insertBefore(command.el, inspector.el);

  // ---- terminal strip (TASK-746; a card of its own since TASK-756)
  const strip = document.createElement('section');
  strip.className = 'mar-tl mar-strip';
  strip.hidden = true;
  strip.setAttribute('aria-label', FRAME.terminal);
  strip.innerHTML = `<header class="mar-tl-head"><b>${FRAME.terminal}</b></header>`;
  const stripX = document.createElement('button');
  stripX.type = 'button';
  stripX.className = 'mar-strip-x';
  stripX.textContent = '×';
  stripX.title = FRAME.closeTerminal;
  stripX.setAttribute('aria-label', FRAME.closeTerminal);
  (strip.firstElementChild as HTMLElement).append(term.head, stripX);
  strip.append(term.el, term.menu);
  root.appendChild(strip);
  const closeStrip = (): void => {
    const had = strip.contains(document.activeElement);
    stripOpen = false;
    relayout();
    flush();
    if (had && stripFrom?.isConnected) stripFrom.focus({ preventScroll: true });
    stripFrom = null;
  };
  stripX.addEventListener('click', closeStrip);
  function openTerminal(id: string): boolean {
    if (!store.sessions.has(id)) return false;
    mark.session = id;
    follow = '';
    saveMark();
    term.show(id);
    if (!stripOpen) stripFrom = document.activeElement as HTMLElement | null;
    stripOpen = true;
    relayout();
    flush();
    if (!layout.strip) return false;
    if (!o.capture) term.focus();
    return true;
  }
  const keyCard = document.createElement('div');
  keyCard.className = 'mar-key';
  keyCard.tabIndex = -1;
  keyCard.setAttribute('role', 'status');
  keyCard.hidden = true;
  root.appendChild(keyCard);
  function showKeyCard(on: boolean): void {
    keyCard.hidden = !on;
    const K = FLEET_KEY_CARD;
    keyCard.innerHTML = on
      ? `<div class="mar-astate"><b>${K.title}</b>${K.lines.map((l) => `<p>${l}</p>`).join('')}${howTo('program')}</div>`
      : '';
    root.classList.toggle('mar-nokey', on);
  }

  function relayout(): void {
    const shut = store.refused;
    const mode = shut ? 'closed' : inspector.mode;
    const [vw, vh] = [window.innerWidth, window.innerHeight];
    const fleet = store.ready && !shut;
    // `high` counts by its class only: the camera does not follow every line of a plan
    layout = deskLayout(vw, vh, mode, fleet, stripOpen, give.high);
    stripFits = !!layout.strip || deskLayout(vw, vh, mode, fleet, true).strip !== null;
    covered = coveredBoxes(layout);
    const { bar, barAt } = layout;
    const cls = root.classList;
    cls.toggle('mar-desk', barAt !== 'bottom');
    cls.toggle('mar-bar-low', barAt === 'low');
    cls.toggle('mar-bar-top', barAt === 'top');
    cls.toggle('mar-bar-off', barAt === 'off');
    if (bar) {
      root.style.setProperty('--mar-bar-l', `${bar.l}px`);
      root.style.setProperty('--mar-bar-t', `${bar.t}px`);
      root.style.setProperty('--mar-bar-r', `${vw - bar.r}px`);
      root.style.setProperty('--mar-bar-b', `${vh - bar.t}px`);
    }
    root.style.setProperty('--mar-cshift', `${layout.compassShift}px`);
    command.place(layout.command, layout.commandShort, layout.mode === 'desk', layout.commandHigh);
    // the narrow card has its own way to the panel
    command.el.classList.toggle('mar-cmd-aside', mode === 'narrow');
    dock.place(layout.line);
    const s = layout.strip;
    strip.hidden = !s;
    if (s) {
      strip.style.left = `${s.l}px`;
      strip.style.top = `${s.t}px`;
      strip.style.width = `${s.r - s.l}px`;
      strip.style.height = `${s.b - s.t}px`;
      strip.classList.toggle('mar-tl-tight', s.r - s.l < DOCK_TERM.tightW);
    }
    inspector.place(layout);
    o.onLayout(layout);
  }
  const state = (): void => {
    const n = store.refused ? 0 : waitingJobs(inboxItems(store));
    const wide = !store.refused && inspector.mode === 'wide';
    if (n === waiting && wide === board) return;
    waiting = n;
    board = wide;
    o.onState({ board, waiting });
  };
  function flush(): void {
    if (rendering) {
      dirty = true; // a view changed itself while it rendered: next frame
      return;
    }
    rendering = true;
    dirty = false;
    last = o.now();
    if (store.ready !== ready || store.refused !== refused) {
      ready = store.ready;
      if (store.refused !== refused) showKeyCard((refused = store.refused));
      relayout();
    }
    // the bar of the last session opened stays marked: Back leads to it
    if (inspector.sessionId) dock.setSelected(inspector.sessionId);
    command.render();
    syncGive();
    syncTerm();
    inspector.render(last);
    if (inspector.line) dock.render(last);
    state();
    rendering = false;
  }

  /** The one element of the steps: on the panel's page while that is open, else on the map's card. */
  function syncGive(): void {
    if (!inspector.giving) command.hold(give.el);
    give.place(inspector.giving ? 'page' : layout.command ? 'map' : '');
    // the page just opened: it takes the element before that is drawn
    if (inspector.giving && command.el.contains(give.el)) inspector.render(last);
    give.render();
    if (give.high !== layout.commandHigh) {
      relayout();
      give.moved();
    }
  }

  /** The terminal shows the last session opened; hidden, it asks for nothing. */
  function syncTerm(): void {
    const id = inspector.sessionId;
    if (id !== seen) {
      seen = id;
      if (id) {
        follow = mark.session = id;
        saveMark();
      }
    }
    if (!layout.strip || !store.ready) return term.hide();
    if (follow && !term.busy()) {
      term.show(follow);
      follow = '';
    }
    if (!term.sessionId) term.show(termSession(store.sessions, mark.session, gatedSessions(store)));
    term.render(last);
  }

  const unsub = store.subscribe(() => {
    dirty = true;
  });
  window.addEventListener('resize', onResize);
  function onResize(): void {
    relayout();
    flush();
  }
  relayout();

  return {
    inspector,
    give,
    get layout() {
      return layout;
    },
    get covered() {
      return covered;
    },
    get bottomClear() {
      return layout.barAt === 'bottom' ? FLEET_CARD.bottomClear : DESK.layout.margin;
    },
    setBoardOpen(open) {
      if (store.refused) {
        if (open) keyCard.focus({ preventScroll: true });
        return;
      }
      if (open) {
        const byKey = !!document.activeElement?.matches(':focus-visible');
        if (inspector.mode !== 'wide') inspector.showBoard('bugun', byKey);
      } else if (inspector.mode === 'wide') inspector.close();
    },
    openIsland(t) {
      if (store.ready && !store.refused) inspector.open({ kind: 'list', island: t });
    },
    setFocusIsland: dock.setFocusIsland,
    update(now, visible) {
      if (!visible) return;
      const age = Math.abs(now - last);
      if (dirty ? o.capture || age >= DESK.renderMs : age >= DESK.growMs) flush();
    },
    flush,
    openTerminal,
    dispose() {
      unsub();
      window.removeEventListener('resize', onResize);
      keyCard.remove();
      root.classList.remove('mar-nokey');
      stripX.removeEventListener('click', closeStrip);
      term.dispose();
      strip.remove();
      sampleEl?.remove();
      root.classList.remove('mar-sampled');
      give.dispose();
      command.dispose();
      dock.dispose();
      inspector.dispose();
    },
  };
}
