import { DESK } from '../content/desk.ts';
import { ADMIN, FLEET_CARD } from '../content/fleet.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { KbApi } from '../fleet/kb.ts';
import { waitingItems } from '../fleet/inbox.ts';
import type { ThemeId } from '../world/types.ts';
import { coveredBoxes, deskLayout, type Box, type DeskLayout } from './desk-layout.ts';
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
 * page (fleet off) never creates the desk.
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
  let waiting = -1;
  let board = false;

  const shared = {
    store,
    accents: o.accents,
    iconFor: o.iconFor,
    islandName: o.islandName,
    tzMin,
  };
  const inspector = createInspector(root, {
    ...shared,
    kb: o.kb,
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
  });
  // Tab order: the dock comes first, then the card it opens
  root.insertBefore(dock.el, inspector.el);

  function relayout(): void {
    layout = deskLayout(window.innerWidth, window.innerHeight, inspector.mode, store.ready);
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
    const n = waitingItems(store).length;
    const wide = inspector.mode === 'wide';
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
    if (store.ready !== ready) {
      ready = store.ready;
      relayout();
    }
    dock.setSelected(inspector.sessionId);
    dock.render(last);
    inspector.render(last);
    state();
    rendering = false;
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
    dispose() {
      unsub();
      window.removeEventListener('resize', onResize);
      dock.dispose();
      inspector.dispose();
    },
  };
}
