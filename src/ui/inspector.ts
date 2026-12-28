import { DESK, type InspectorMode } from '../content/desk.ts';
import { FLEET_PANEL as P } from '../content/fleet.ts';
import { FRAME, GIVE } from '../content/frame.ts';
import { INBOX } from '../content/inbox.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { Drafts } from '../fleet/composer.ts';
import { createContinues } from '../fleet/continue.ts';
import type { KbApi } from '../fleet/kb.ts';
import { countJobs, runningOn } from '../fleet/counts.ts';
import { buildJobs } from '../fleet/jobs.ts';
import { inboxItems, waitingJobs, waitingSummary, type InboxItem } from '../fleet/inbox.ts';
import { formatDuration } from '../fleet/rows.ts';
import type { ThemeId } from '../world/types.ts';
import { createBoard } from './board.ts';
import { guardSwap } from './dom.ts';
import type { DeskLayout } from './desk-layout.ts';
import { createFleetList } from './fleet-list.ts';
import { createFleetTerm } from './fleet-term.ts';
import type { Give } from './give.ts';
import { createInbox } from './inbox.ts';

const C = DESK.copy;

/**
 * The panel (TASK-720, its frame TASK-756): the one card on the right. Narrow for one thing the user
 * clicked, or full with the menu:
 *
 *   list   — sessions of the fleet or of one island (`fleet-list.ts`)
 *   term   — one session, or the prompt box of a new one (`fleet-term.ts`)
 *   inbox  — everything that waits for the user, answered one by one (`inbox.ts`, TASK-722)
 *   board  — full: Bugün, İşler, Sohbet, Dosyalar, Ayarlar (`board.ts`)
 *
 * The inbox is one element: it stands in the narrow card or in Bugün. Answers are given there only, so
 * an approval has one guarded place. How much waits is said in the menu, and not again.
 *
 * Views opened from outside (dock, bot, ship, HUD) start a new trail; a view opened from inside
 * keeps the one before it. Back and Esc go one step back, then close.
 */
export type InspectorView =
  | { kind: 'list'; island: ThemeId | null }
  | { kind: 'session'; id: string }
  | { kind: 'draft'; island: ThemeId }
  | { kind: 'inbox' }
  | { kind: 'board' };

const sameView = (a: InspectorView | undefined, b: InspectorView): boolean =>
  a?.kind === 'session' && b.kind === 'session'
    ? a.id === b.id
    : a?.kind === 'inbox' && b.kind === 'inbox';

export interface Inspector {
  el: HTMLElement;
  readonly mode: InspectorMode;
  /** The session on screen ('' none). */
  readonly sessionId: string;
  /** `byKey`: opened with the keyboard, so the focus moves in (and back out on close). */
  open(view: InspectorView, byKey?: boolean): void;
  /** The same from inside the full panel (its timeline): Back returns there. */
  push(view: InspectorView): void;
  /** The page "Yeni iş ver" is on screen: the steps of giving a job stand there (TASK-758). */
  readonly giving: boolean;
  /** The timeline is on screen. */
  readonly line: boolean;
  /** Jobs put away by the user: no count has them. */
  archived(): ReadonlySet<string>;
  /** `bugun` or `<tab>[:<arg>]` of the full panel (`admin=`), opened. */
  showBoard(spec: string, byKey?: boolean): void;
  /** TASK-749: `Board.mapFocus` while the wide mode is on screen, else the command card's conversation. */
  mapFocus(): string | null;
  /** The inbox at this hand-off's card. */
  openGate(gateId: string): void;
  close(): void;
  setQuery(q: string): void;
  /** First live session of the list ('' none); renders the list first. */
  firstLive(now: number): string;
  place(layout: DeskLayout): void;
  render(now: number): void;
  settled(): Promise<void>;
  dispose(): void;
}

export interface InspectorOptions {
  store: FleetStore;
  kb: KbApi | null;
  /** Prompt drafts, shared with the strip's terminal (TASK-746). */
  drafts: Drafts;
  /** The steps of giving a job; the page "Yeni iş ver" shows them. */
  give: Give;
  /** Holds the timeline; the İşler section shows it. */
  lineEl: HTMLElement;
  /** The terminal strip fits: a session can be opened in it. */
  hasStrip(): boolean;
  onTerminal(sessionId: string): void;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  islandName(theme: ThemeId): string;
  now(): number;
  tzMin(now: number): number;
  capture: boolean;
  /** A row of the fleet list was opened: show its island. */
  onFly(t: ThemeId): void;
  /** Mode or session changed: lay the cards out again and render. */
  onView(): void;
  /** Render now (a click changed something). */
  onChange(): void;
  /** A layer above is open (settings sheet): Esc belongs to it. */
  covered(): boolean;
  /** The courier card is on screen: Esc closes it before a narrow inspector (the wide mode goes first). */
  cardOpen(): boolean;
}

const svg = (d: string, w = 2.6): string =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const BACK = svg('M15 5l-7 7 7 7', 2.8);
const CLOSE = svg('M7 7l10 10M17 7L7 17', 2.8);
const WIDEN = svg('M14 5H5v9M5 5l7 7M19 10v9h-9');

export function createInspector(root: HTMLElement, o: InspectorOptions): Inspector {
  const { store } = o;
  const el = document.createElement('aside');
  el.className = 'mar-insp';
  el.setAttribute('aria-label', C.inspector);
  el.innerHTML = `
    <header class="mar-insp-nav">
      <button class="mar-insp-btn mar-insp-back" type="button" title="${C.back}" aria-label="${C.back}">${BACK}</button>
      <span class="mar-insp-disc"></span>
      <h2 class="mar-insp-title" tabindex="-1"><b></b><span></span></h2>
      <button class="mar-fleet-new" type="button" title="${P.newSession}" aria-label="${P.newSession}">+</button>
      <button class="mar-insp-btn mar-insp-mode" type="button">${WIDEN}<span>${FRAME.openPanel}</span></button>
      <button class="mar-insp-give" type="button">${FRAME.newJob}</button>
      <button class="mar-insp-btn mar-insp-x" type="button" title="${C.close}" aria-label="${C.close}">${CLOSE}</button>
    </header>`;
  root.appendChild(el);
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const backBtn = q<HTMLButtonElement>('.mar-insp-back');
  const disc = q<HTMLElement>('.mar-insp-disc');
  const titleBox = q<HTMLElement>('.mar-insp-title');
  const titleEl = q<HTMLElement>('.mar-insp-title b');
  const subEl = q<HTMLElement>('.mar-insp-title span');
  const newBtn = q<HTMLButtonElement>('.mar-fleet-new');
  const modeBtn = q<HTMLButtonElement>('.mar-insp-mode');
  const closeBtn = q<HTMLButtonElement>('.mar-insp-x');
  const giveBtn = q<HTMLButtonElement>('.mar-insp-give');

  let view: InspectorView | null = null;
  let trail: InspectorView[] = [];
  /** Bugün was on screen at the last render. */
  let inToday = false;
  /** Where the focus was when the card opened: closing gives it back. */
  let opener: HTMLElement | null = null;
  const remember = (byKey: boolean): void => {
    const a = document.activeElement as HTMLElement | null;
    if ((!view || byKey) && !el.contains(a)) opener = a;
  };

  const shared = {
    store,
    accents: o.accents,
    iconFor: o.iconFor,
    islandName: o.islandName,
    onChange: o.onChange,
  };
  /** TASK-763: another view comes under the pointer that pressed "Buradan devam et". */
  const swap = guardSwap(el);
  const answers = createContinues();
  const onCopy = (id: string): void => {
    swap.swapped();
    const s = store.sessions.get(id);
    if (view?.kind === 'board' && s) {
      board.show(`bugun:@is,${s.requestId}`);
      o.onChange();
      takeFocus();
    } else go({ kind: 'session', id }, view?.kind === 'session' ? 'replace' : 'push');
  };
  const inbox = createInbox({
    ...shared,
    answers,
    onCopy,
    onFocusLost: () => takeFocus(),
    onSession: (id) => go({ kind: 'session', id }, 'push'),
    onRoute: (chat) => {
      board.show(`sohbet:${chat}`);
      go({ kind: 'board' }, 'push');
    },
  });
  const list = createFleetList({
    ...shared,
    onSession: (id, fly) => {
      const s = store.sessions.get(id);
      if (fly && s) o.onFly(s.island);
      go({ kind: 'session', id }, 'push');
    },
    onNew: (t) => {
      o.onFly(t);
      go({ kind: 'draft', island: t }, 'push');
    },
    onMore: () => {
      board.show('sessionlar');
      go({ kind: 'board' }, 'push');
    },
  });
  const term = createFleetTerm(store, {
    ...shared,
    drafts: o.drafts,
    answers,
    onCopy,
    focus: !o.capture,
    tzMin: o.tzMin,
    onSession: (id) => go({ kind: 'session', id }, 'push'),
    onStarted: (id) => go({ kind: 'session', id }, 'replace'),
    onGate: (id) => {
      inbox.openGate(id);
      go({ kind: 'inbox' }, 'push');
    },
  });
  const board = createBoard(
    {
      store,
      kb: o.kb,
      answers,
      accents: o.accents,
      iconFor: o.iconFor,
      islandName: o.islandName,
      now: o.now,
      tzMin: o.tzMin,
      capture: o.capture,
      openSession: (id) => go({ kind: 'session', id }, 'push'),
      openGate: (id) => {
        inbox.openGate(id);
        board.show('bugun');
        o.onChange();
        takeFocus();
      },
      onSection: o.onChange,
      hasTerminal: o.hasStrip,
      openTerminal: o.onTerminal,
      active: () => view?.kind === 'board',
    },
    { inbox: inbox.el, line: o.lineEl, steps: o.give, give: () => onGive() },
  );
  el.prepend(board.menu);
  el.append(inbox.el, list.el, term.el, board.el);

  const put = (e: HTMLElement, text: string): void => {
    if (e.textContent !== text) e.textContent = text;
  };
  const islandOf = (v: InspectorView): ThemeId | null =>
    v.kind === 'session'
      ? (store.sessions.get(v.id)?.island ?? null)
      : v.kind === 'board' || v.kind === 'inbox'
        ? null
        : v.island;

  /** A view in the Back button's words. */
  const nameOf = (v: InspectorView): string =>
    v.kind === 'board'
      ? board.title()
      : v.kind === 'inbox'
        ? INBOX.title
        : v.kind === 'session'
          ? (store.sessions.get(v.id)?.title ?? '')
          : v.kind === 'list' && !v.island
            ? P.fleetTitle
            : THEMES[v.island as ThemeId].displayName;

  /** Title row of the view. */
  const renderNav = (v: InspectorView, items: readonly InboxItem[], now: number): void => {
    const t = islandOf(v);
    const wide = v.kind === 'board';
    disc.hidden = !t;
    if (t && disc.dataset.t !== t) {
      disc.dataset.t = t;
      disc.style.background = o.accents[t];
      disc.innerHTML = o.iconFor(t);
    }
    if (t) el.style.setProperty('--acc', o.accents[t]);
    else el.style.removeProperty('--acc');
    const jobs = buildJobs(store, now);
    const running = t ? runningOn(jobs, t) : countJobs(jobs, now, 0).running;
    const box = v.kind === 'inbox';
    put(
      titleEl,
      wide ? board.heading() : box ? INBOX.title : t ? THEMES[t].displayName : P.fleetTitle,
    );
    put(
      subEl,
      wide
        ? ''
        : box
          ? items.length
            ? INBOX.sub(
                waitingJobs(items),
                formatDuration(now - Math.min(...items.map((i) => i.since))),
              )
            : INBOX.subEmpty
          : `${t ? o.islandName(t) : P.fleetIslands(Object.keys(THEMES).length)} · ${P.runningCount(running)}`,
    );
    const prev = trail.at(-1);
    backBtn.hidden = !prev;
    if (prev) {
      const to = `${C.back}: ${nameOf(prev)}`;
      if (backBtn.title !== to) {
        backBtn.title = to;
        backBtn.setAttribute('aria-label', to);
      }
    }
    newBtn.hidden = v.kind !== 'list' || !v.island;
    modeBtn.hidden = wide;
    giveBtn.hidden = !wide || board.newOpen();
    // a plan that came meanwhile waits on that page
    put(giveBtn, o.give.ready ? GIVE.page.ready[o.give.ready] : FRAME.newJob);
  };

  /** Put the view's parts on screen. */
  const apply = (v: InspectorView): void => {
    view = v;
    const wide = v.kind === 'board';
    // first: a new session's prompt box takes the focus, which a hidden card would refuse
    el.classList.add('mar-insp-on');
    el.classList.toggle('mar-insp-wide', wide);
    list.el.hidden = v.kind !== 'list';
    term.el.hidden = v.kind !== 'session' && v.kind !== 'draft';
    board.el.hidden = board.menu.hidden = !wide;
    // Bugün takes it back when it is on screen
    inbox.el.hidden = v.kind !== 'inbox';
    inToday = false;
    if (v.kind === 'inbox') {
      if (inbox.el.parentElement !== el) el.append(inbox.el);
      inbox.enter();
    }
    if (v.kind === 'list') list.setIsland(v.island);
    if (v.kind === 'session') term.show(v.id);
    else if (v.kind === 'draft') term.draft(v.island);
    else term.close();
  };
  function go(v: InspectorView, how: 'reset' | 'push' | 'replace'): void {
    const had = el.contains(document.activeElement);
    if (how === 'reset') trail = [];
    // parent → child → parent is a step back, not a longer trail
    else if (how === 'push' && sameView(trail.at(-1), v)) trail.pop();
    else if (how === 'push' && view) trail.push(view);
    apply(v);
    o.onView();
    // the button that led here is gone with its view; a hidden one still counts as focused until
    // the next frame, then the focus would fall to the page
    const now = document.activeElement;
    if (had && (!el.contains(now) || now?.closest('[hidden]'))) takeFocus();
  }

  function takeFocus(): void {
    if (o.capture) return;
    // the title, not a button: a held Enter must not press what comes up next. A draft put the
    // focus into its prompt box
    if (view?.kind !== 'draft') titleBox.focus({ preventScroll: true });
  }
  const back = (): void => {
    const v = trail.pop();
    if (!v) return api.close();
    const had = el.contains(document.activeElement);
    apply(v);
    o.onView();
    if (had) takeFocus();
  };

  // ---- events ---------------------------------------------------------------------------------
  const onNew = (): void => {
    if (view?.kind === 'list' && view.island) go({ kind: 'draft', island: view.island }, 'push');
  };
  const onMode = (): void => {
    board.show('bugun');
    go({ kind: 'board' }, 'push');
  };
  const onGive = (): void => {
    board.compose('');
    o.onChange();
  };
  const onClose = (): void => api.close();
  const isField = (t: HTMLElement | null): boolean =>
    t?.tagName === 'INPUT' ||
    t?.tagName === 'TEXTAREA' ||
    t?.tagName === 'SELECT' ||
    !!t?.isContentEditable;
  /**
   * Esc, capture phase, registered before the courier card's: a focused field blurs, then the wide
   * mode steps back, then the courier card (its own listener), then the narrow view. The HUD's Esc
   * (settings, photo, edit) skips a handled one.
   */
  const onEsc = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !view || e.isComposing || e.defaultPrevented) return;
    if (o.covered() || getComputedStyle(el).visibility !== 'visible') return;
    const t = e.target as HTMLElement | null;
    if (isField(t)) {
      if (!el.contains(t)) return;
      e.preventDefault();
      t?.blur();
      // the keyboard stays in the card: the next Esc steps back or closes
      takeFocus();
      return;
    }
    if (view.kind !== 'board' && o.cardOpen()) return;
    e.preventDefault();
    // an open job closes before the wide mode steps back (TASK-744)
    if (view.kind === 'board' && board.back()) return;
    if (view.kind === 'session' && term.back()) return;
    back();
  };
  backBtn.addEventListener('click', back);
  newBtn.addEventListener('click', onNew);
  modeBtn.addEventListener('click', onMode);
  closeBtn.addEventListener('click', onClose);
  giveBtn.addEventListener('click', onGive);
  window.addEventListener('keydown', onEsc, true);

  const api: Inspector = {
    el,
    get mode() {
      return !view ? 'closed' : view.kind === 'board' ? 'wide' : 'narrow';
    },
    get sessionId() {
      return view?.kind === 'session' ? view.id : '';
    },
    open(v, byKey = false) {
      if (v.kind === 'session' && !store.sessions.has(v.id)) return;
      remember(byKey);
      go(v, 'reset');
      if (byKey) takeFocus();
    },
    push: (v) => go(v, 'push'),
    get line() {
      return view?.kind === 'board' && board.line();
    },
    archived: () => board.archived(),
    get giving() {
      return view?.kind === 'board' && board.newOpen();
    },
    showBoard(spec, byKey = false) {
      remember(byKey);
      board.show(spec);
      go({ kind: 'board' }, 'reset');
      if (byKey) takeFocus();
    },
    mapFocus: () => (view?.kind === 'board' ? board.mapFocus() : o.give.focus()),
    openGate(id) {
      inbox.openGate(id);
      go({ kind: 'inbox' }, 'reset');
    },
    close() {
      if (!view) return;
      const had = el.contains(document.activeElement);
      view = null;
      trail = [];
      term.close();
      el.classList.remove('mar-insp-on', 'mar-insp-wide');
      const to = opener;
      opener = null;
      // first: the command card, where the focus came from, is hidden beside the full panel
      o.onView();
      if (!had) return;
      if (to?.isConnected) to.focus({ preventScroll: true });
      if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    },
    setQuery: list.setQuery,
    firstLive(now) {
      list.render(now);
      return list.firstLive();
    },
    place(l) {
      const b = l.inspector;
      if (!b) return;
      const st = el.style;
      st.left = `${b.l}px`;
      st.top = `${b.t}px`;
      st.width = `${b.r - b.l}px`;
      st.height = `${b.b - b.t}px`;
      const row = l.mode === 'sheet';
      const w = b.r - b.l - (row ? 0 : DESK.layout.menu.width);
      el.classList.toggle('mar-admin-narrow', w < DESK.layout.boardNarrow);
      el.classList.toggle('mar-insp-row', row);
      board.setMenuRow(row);
    },
    render(now) {
      if (!view) return;
      const items = inboxItems(store);
      renderNav(view, items, now);
      if (view.kind === 'board') {
        board.setWaiting(waitingJobs(items), waitingSummary(items));
        board.refresh();
        const today = board.today();
        // back on screen: whatever card is open has to be read again
        if (today && !inToday) inbox.enter();
        inToday = today;
        if (today) inbox.render(now);
        return;
      }
      if (view.kind === 'inbox') inbox.render(now);
      else if (view.kind === 'list') list.render(now);
      else term.render(now);
    },
    settled: () => board.settled(),
    dispose() {
      backBtn.removeEventListener('click', back);
      newBtn.removeEventListener('click', onNew);
      modeBtn.removeEventListener('click', onMode);
      closeBtn.removeEventListener('click', onClose);
      giveBtn.removeEventListener('click', onGive);
      window.removeEventListener('keydown', onEsc, true);
      swap.dispose();
      inbox.dispose();
      list.dispose();
      term.dispose();
      board.dispose();
      el.remove();
    },
  };
  return api;
}
