import { DESK } from '../content/desk.ts';
import { ADMIN, FLEET_CARD, FLEET_KEY_CARD } from '../content/fleet.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { KbApi } from '../fleet/kb.ts';
import { createDrafts } from '../fleet/composer.ts';
import { inboxItems, waitingJobs } from '../fleet/inbox.ts';
import { gatedSessions, parseDockMark, termSession, type DockFace } from '../fleet/term.ts';
import type { ThemeId } from '../world/types.ts';
import { DOCK_TERM } from '../content/dock-term.ts';
import { coveredBoxes, deskLayout, type Box, type DeskLayout } from './desk-layout.ts';
import { createDockTerm } from './dock-term.ts';
import { createInspector, type Inspector } from './inspector.ts';
import { createTimelineDock } from './timeline-dock.ts';

/**
 * Panel v2 (TASK-720, D-203 "Harita Masası"): the timeline dock at the bottom and the inspector on
 * the right, laid out together by `deskLayout`. This file owns what both share:
 *
 *   layout  — on resize, when the inspector changes its mode, when the first snapshot arrives; the
 *             boxes go to both cards, to the HUD row and compass (CSS variables) and to `onLayout`
 *   renders — a store event marks the cards dirty; they render at most every `DESK.renderMs`, on
 *             the slow timer `DESK.growMs` (durations, growing bars), and at once after a click.
 *             `update` only compares two numbers on every other frame
 *
 * Without a fleet snapshot (no bridge) there is no dock and the HUD stays as it was; the public
 * page (fleet off) never creates the desk. A bridge that refuses this page (TASK-752): the cards make
 * room for one that says what to do, and are as they were once it lets the page in.
 */
export interface Desk {
  readonly inspector: Inspector;
  readonly layout: DeskLayout;
  /** Boxes the labels and the courier card keep clear of (a new array on every layout). */
  readonly covered: readonly Box[];
  /** Px at the viewport's bottom the courier card keeps free. */
  readonly bottomClear: number;
  /** HUD Admin button. */
  setBoardOpen(open: boolean): void;
  /** Island under the camera (null: open sea or the overview): its lane is lit. */
  setFocusIsland(t: ThemeId | null): void;
  /** Every frame; `visible`: the HUD is on screen (not photo / edit mode, not hidden). */
  update(now: number, visible: boolean): void;
  /** Render both cards now. */
  flush(): void;
  /** TASK-746: this session in the strip's terminal; false when there is no strip. */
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
  // TASK-746: the strip's face and the last session opened, remembered in this browser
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
  const inspector = createInspector(root, {
    ...shared,
    kb: o.kb,
    drafts,
    hasDock: () => layout.dock !== null,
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
  const dock = createTimelineDock(root, {
    ...shared,
    onSession(id, byKey) {
      const s = store.sessions.get(id);
      inspector.open({ kind: 'session', id }, byKey);
      if (s) o.onFly(s.island);
    },
    onIsland(t, byKey) {
      inspector.open({ kind: 'list', island: t }, byKey);
      o.onFly(t);
    },
    onFleet: (byKey) => inspector.open({ kind: 'list', island: null }, byKey),
    onWaiting: (byKey) => inspector.open({ kind: 'inbox' }, byKey),
    onOlder: () => inspector.showBoard('sessionlar'),
    onNew(t) {
      inspector.open({ kind: 'draft', island: t });
      o.onFly(t);
    },
    onRange: () => flush(),
    term,
    onFace(face) {
      setFace(face);
      flush();
    },
  });
  function setFace(face: DockFace): void {
    if (mark.face !== face) {
      mark.face = face;
      saveMark();
    }
    dock.setFace(face);
  }
  function openTerminal(id: string): boolean {
    if (!store.sessions.has(id)) return false;
    mark.session = id;
    follow = '';
    saveMark();
    term.show(id);
    setFace('terminal');
    // a wide board may have taken the strip's place
    relayout();
    flush();
    if (!layout.dock) return false;
    if (!o.capture) term.focus();
    return true;
  }
  dock.setFace(mark.face);
  // Tab order: the dock comes first, then the card it opens
  root.insertBefore(dock.el, inspector.el);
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
      ? `<div class="mar-astate"><b>${K.title}</b>${K.lines.map((l) => `<p>${l}</p>`).join('')}</div>`
      : '';
    root.classList.toggle('mar-nokey', on);
  }

  function relayout(): void {
    const shut = store.refused;
    const mode = shut ? 'closed' : inspector.mode;
    layout = deskLayout(window.innerWidth, window.innerHeight, mode, store.ready && !shut);
    covered = coveredBoxes(layout);
    const b = layout.bar;
    root.classList.toggle('mar-desk', b !== null);
    root.classList.toggle('mar-insp-sheet', layout.mode === 'sheet' && layout.inspector !== null);
    root.style.setProperty('--mar-bar-w', b ? `${b.r - b.l}px` : 'none');
    root.style.setProperty('--mar-bar-b', b ? `${b.b}px` : '0px');
    root.style.setProperty('--mar-cshift', `${layout.compassShift}px`);
    dock.place(layout);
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
    dock.setSelected(inspector.sessionId);
    dock.render(last);
    syncTerm();
    inspector.render(last);
    state();
    rendering = false;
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
    if (mark.face !== 'terminal' || !layout.dock || !store.ready) return term.hide();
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
    get layout() {
      return layout;
    },
    get covered() {
      return covered;
    },
    get bottomClear() {
      return layout.dock ? DESK.layout.margin : FLEET_CARD.bottomClear;
    },
    setBoardOpen(open) {
      if (store.refused) {
        if (open) keyCard.focus({ preventScroll: true });
        return;
      }
      if (open) {
        const byKey = !!document.activeElement?.matches(':focus-visible');
        if (inspector.mode !== 'wide') inspector.open({ kind: 'board' }, byKey);
      } else if (inspector.mode === 'wide') inspector.close();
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
      term.dispose();
      dock.dispose();
      inspector.dispose();
    },
  };
}
