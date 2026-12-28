/**
 * The terminal in the dock strip (TASK-746, layout A of the Phase 7 study): one session, in the
 * timeline's place. It is not a shell: a panel session gets a prompt line with the session view's
 * drafts and guards, the others say why they have none (`fleet/term.ts`).
 *
 *   head (in the strip's head) — the session shown, one press from the other live ones; "Karar ver",
 *                                "Durdur" (asks twice, D-229), "Panelde aç"
 *   el                         — the output (`term-log.ts`) and the prompt line
 *
 * A render caused by an event never moves the focus, closes the list or touches what was typed.
 */
import { DOCK_TERM as D } from '../content/dock-term.ts';
import { JOBS, SESSION_VIEW as V, WORK_STATE as W } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import { boxState, type Drafts } from '../fleet/composer.ts';
import { createSure } from '../fleet/sure.ts';
import { askTail, logBlocks, type LogBlock } from '../fleet/log.ts';
import type { FleetSession } from '../fleet/protocol.ts';
import { subagentsOf } from '../fleet/session-view.ts';
import {
  factRows,
  gatedSessions,
  liveList,
  promptLine,
  termRows,
  type RowCache,
} from '../fleet/term.ts';
import { isTerminal, stateGlyph, workState } from '../fleet/state.ts';
import type { ThemeId } from '../world/types.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';
import { createTermLog } from './term-log.ts';

export interface DockTerm {
  /** Goes into the strip's head. */
  head: HTMLElement;
  /** The list of the live sessions: a child of the strip, over its head. */
  menu: HTMLElement;
  el: HTMLElement;
  readonly sessionId: string;
  show(sessionId: string): void;
  /** The user is typing or choosing here: another view must not change the session under them. */
  busy(): boolean;
  render(now: number): void;
  /** Off screen: a bridge may come and go meanwhile, so the next render asks for the gap. */
  hide(): void;
  /** Keyboard into the output (never onto a button). */
  focus(): void;
  dispose(): void;
}

export interface DockTermOptions {
  store: FleetStore;
  drafts: Drafts;
  accents: Readonly<Record<ThemeId, string>>;
  tzMin(now: number): number;
  now(): number;
  /** The session shown changed by a choice made here. */
  onPick(id: string): void;
  onPanel(id: string, byKey: boolean): void;
  onGate(gateId: string): void;
  /** The conversation of a route (`admin=sohbet:<id>`). */
  onRoute(chat: string): void;
  /** Something the user did needs a render now. */
  onChange(): void;
}

export function createDockTerm(o: DockTermOptions): DockTerm {
  const { store, drafts } = o;
  const head = document.createElement('div');
  head.className = 'mar-term-head';
  head.innerHTML = `
    <button class="mar-term-pick" type="button" aria-haspopup="menu" aria-expanded="false" title="${D.pick}"><i class="mar-term-glyph" aria-hidden="true"></i><b></b><span></span><em aria-hidden="true">▾</em></button>
    <button class="mar-term-decide" type="button" hidden>${D.decide}</button>
    <i class="mar-term-gap"></i>
    <button class="mar-term-stop" type="button" hidden></button>
    <button class="mar-term-keep" type="button" hidden>${JOBS.act.stopKeep}</button>
    <button class="mar-term-open" type="button" title="${D.openHint}" aria-label="${D.open}"><span>${D.open}</span><em aria-hidden="true">↗</em></button>
    <span class="mar-term-sr" role="status"></span>`;
  const menu = document.createElement('div');
  menu.className = 'mar-term-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  const log = createTermLog(() => o.onChange());
  const el = document.createElement('div');
  el.className = 'mar-term';
  el.innerHTML = `
    <p class="mar-term-empty" hidden>${esc(D.none)}</p>
    <div class="mar-term-foot">
      <p class="mar-term-note" role="status" id="mar-term-note"></p>
      <div class="mar-term-line"><i aria-hidden="true">${D.mark.prompt}</i><textarea class="mar-term-prompt" rows="1" spellcheck="false" aria-label="${V.box.label}" aria-describedby="mar-term-note"></textarea><button class="mar-term-go" type="button">${D.send}</button></div>
      <button class="mar-term-route" type="button" hidden>${D.route}</button>
      <button class="mar-term-answer" type="button" hidden>${D.answer}</button>
    </div>`;
  el.prepend(log.el);
  const q = <E extends HTMLElement>(from: HTMLElement, sel: string): E =>
    from.querySelector(sel) as E;
  const pick = q<HTMLButtonElement>(head, '.mar-term-pick');
  const glyphEl = q<HTMLElement>(head, '.mar-term-glyph');
  const titleEl = q<HTMLElement>(head, '.mar-term-pick b');
  const whoEl = q<HTMLElement>(head, '.mar-term-pick span');
  const decide = q<HTMLButtonElement>(head, '.mar-term-decide');
  const stopBtn = q<HTMLButtonElement>(head, '.mar-term-stop');
  const keepBtn = q<HTMLButtonElement>(head, '.mar-term-keep');
  const openBtn = q<HTMLButtonElement>(head, '.mar-term-open');
  const said = q<HTMLElement>(head, '.mar-term-sr');
  const empty = q<HTMLElement>(el, '.mar-term-empty');
  const foot = q<HTMLElement>(el, '.mar-term-foot');
  const note = q<HTMLElement>(el, '.mar-term-note');
  const line = q<HTMLElement>(el, '.mar-term-line');
  const field = q<HTMLTextAreaElement>(el, '.mar-term-prompt');
  const go = q<HTMLButtonElement>(el, '.mar-term-go');
  const routeBtn = q<HTMLButtonElement>(el, '.mar-term-route');
  const answerBtn = q<HTMLButtonElement>(el, '.mar-term-answer');

  let sessionId = '';
  let at = 0;
  let online = store.connected;
  let sig = '';
  let blocks: LogBlock[] = [];
  const cache: RowCache = new Map();
  /** The session whose "Durdur" was pressed once; it falls back by itself. */
  const sure = createSure(() => fallBack());

  const session = (): FleetSession | null => store.sessions.get(sessionId) ?? null;
  const gateOf = (id: string): string => {
    for (const g of store.gates.values())
      if (g.fromSessionId === id && g.status === 'pending') return g.id;
    return '';
  };
  const gatesOf = (id: string): number => {
    let n = 0;
    for (const g of store.gates.values()) if (g.fromSessionId === id && g.status === 'pending') n++;
    return n;
  };
  const runOf = (s: FleetSession) => store.chat?.routes?.find((r) => r.id === s.requestId);
  const glyph = (s: FleetSession): string => {
    const g = stateGlyph(workState(s, gatesOf(s.id)));
    return `<i style="color:${g.color || o.accents[s.island]}">${g.svg}</i>`;
  };

  /** "Durdur", or the question in its place with "Vazgeç" beside it. */
  const paintStop = (can: boolean): void => {
    const ask = can && sure.id === sessionId;
    stopBtn.hidden = !can;
    put(stopBtn, ask ? D.stopSure : D.stop);
    stopBtn.classList.toggle('mar-term-sure', ask);
    keepBtn.hidden = !ask;
  };
  /** "Vazgeç", Esc or the lapse. */
  const fallBack = (): void => {
    const held = document.activeElement === keepBtn || document.activeElement === stopBtn;
    paintStop(!stopBtn.hidden);
    if (held && !stopBtn.hidden) stopBtn.focus({ preventScroll: true });
  };
  const keepGoing = (): void => {
    sure.clear();
    fallBack();
  };

  // ---- the list of live sessions --------------------------------------------------------------
  const items = (): HTMLButtonElement[] => [...menu.querySelectorAll('button')];
  const drawMenu = (): void => {
    const live = liveList(store.sessions.values(), gatedSessions(store));
    setHtml(
      menu,
      `<p>${esc(D.pickHead(live.length))}</p>${live
        .map(
          (s) =>
            `<button type="button" role="menuitemradio" aria-checked="${s.id === sessionId}" tabindex="-1" data-term="${esc(s.id)}" data-k="${esc(s.id)}">${glyph(s)}<b>${esc(s.title)}</b><span>${esc(`${THEMES[s.island].displayName} · ${W.label[workState(s, gatesOf(s.id))]}`)}</span></button>`,
        )
        .join('')}`,
    );
  };
  const openMenu = (which: 'current' | 'first' | 'last'): void => {
    menu.hidden = false;
    pick.setAttribute('aria-expanded', 'true');
    drawMenu();
    const all = items();
    const cur = all.find((b) => b.getAttribute('aria-checked') === 'true');
    const to = which === 'last' ? all.at(-1) : which === 'current' ? (cur ?? all[0]) : all[0];
    to?.focus({ preventScroll: false });
  };
  const closeMenu = (back: boolean): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    pick.setAttribute('aria-expanded', 'false');
    if (back) pick.focus({ preventScroll: true });
  };

  // ---- render ---------------------------------------------------------------------------------
  const fit = (): void => {
    field.style.height = 'auto';
    field.style.height = `${Math.min(52, Math.max(24, field.scrollHeight))}px`;
  };
  const load = (): void => {
    const text = drafts.text(sessionId);
    if (field.value === text) return;
    field.value = text;
    fit();
  };
  const output = (s: FleetSession, tz: number): void => {
    const cols = log.cols();
    if (isTerminal(s)) {
      const subs = s.parentId ? [] : subagentsOf(store, s);
      const rows = factRows(s, subs, cols);
      const next = `${s.id}|${cols}|${rows.map((r) => r.text).join('\n')}`;
      if (next === sig) return;
      sig = next;
      blocks = [];
      return log.set(rows, blocks);
    }
    const lines = store.linesOf(s.id);
    const next = `${s.id}|${cols}|${lines.length}|${lines[0]?.seq}|${lines.at(-1)?.seq}|${tz}`;
    if (next === sig) return;
    sig = next;
    blocks = logBlocks(lines);
    log.set(termRows(blocks, cols, cache), blocks);
  };

  /** Draws the prompt line; true when its text can go out now. */
  const renderFoot = (s: FleetSession, now: number): boolean => {
    const p = promptLine(s, runOf(s));
    const b = boxState(s, {
      text: field.value,
      connected: store.connected,
      gates: gatesOf(s.id),
      sentAt: drafts.sentAt(s.id),
      problem: drafts.problem(s.id),
      now,
    });
    line.hidden = !p.input;
    routeBtn.hidden = !p.chat;
    routeBtn.dataset.chat = p.chat;
    answerBtn.hidden = !p.answer;
    put(note, p.input ? b.note || p.why : p.why);
    note.classList.toggle('mar-term-warn', p.input && b.warn);
    if (field.placeholder !== b.placeholder) field.placeholder = b.placeholder;
    field.readOnly = b.busy;
    // not `disabled`: a focused button would lose the keyboard when the state changes
    go.setAttribute('aria-disabled', String(!b.canSend));
    const stop = p.stop && store.connected;
    if (!stop && sure.id === s.id) sure.clear();
    paintStop(stop);
    return p.input && b.canSend;
  };

  const render = (now: number): void => {
    const had = document.activeElement;
    const mine = !!had && (head.contains(had) || el.contains(had)) && !had.closest('[hidden]');
    draw(now);
    // a button that goes away hands the keyboard to the output, never to another button
    if (mine && had.closest('[hidden]')) log.body.focus({ preventScroll: true });
  };
  const draw = (now: number): void => {
    at = now;
    const s = session();
    if (store.connected !== online) {
      online = store.connected;
      if (online) askTail(store, sessionId);
    }
    drafts.settle(store, sessionId);
    empty.hidden = sessionId !== '' || !store.ready;
    log.el.hidden = !sessionId;
    pick.hidden = !sessionId && store.sessions.size === 0;
    if (!menu.hidden) drawMenu();
    if (!s) {
      // left the store: the last output stays, named as such
      foot.hidden = !sessionId;
      line.hidden = routeBtn.hidden = answerBtn.hidden = true;
      decide.hidden = stopBtn.hidden = keepBtn.hidden = openBtn.hidden = true;
      put(note, sessionId ? V.gone : '');
      put(titleEl, sessionId ? titleEl.textContent : D.pick);
      return;
    }
    foot.hidden = openBtn.hidden = false;
    load();
    output(s, o.tzMin(now));
    const gates = gatesOf(s.id);
    const state = workState(s, gates);
    setHtml(glyphEl, glyph(s));
    put(titleEl, s.title);
    put(whoEl, `${THEMES[s.island].displayName} · ${W.label[state]}`);
    pick.setAttribute('aria-label', `${D.pick}: ${s.title}, ${whoEl.textContent}`);
    // said when the state changes, never line by line
    put(said, `${s.title}: ${W.label[state]}`);
    decide.hidden = !gates;
    decide.dataset.gate = gateOf(s.id);
    renderFoot(s, now);
  };

  const show = (id: string): void => {
    if (id === sessionId) return;
    sure.clear();
    sessionId = id;
    sig = '';
    blocks = [];
    cache.clear();
    log.reset();
    load();
    online = store.connected;
    askTail(store, id);
  };

  // ---- events ---------------------------------------------------------------------------------
  const submit = (): void => {
    const s = session();
    if (!s) return;
    if (renderFoot(s, at)) {
      drafts.submit(store, s.id, null, o.now());
      o.onChange();
    } else if (field.value.trim()) note.classList.add('mar-term-warn');
  };
  const onHead = (e: MouseEvent): void => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    if (b === pick) {
      if (menu.hidden) openMenu('current');
      else closeMenu(true);
    } else if (b === decide) o.onGate(decide.dataset.gate ?? '');
    else if (b === openBtn) o.onPanel(sessionId, e.detail === 0);
    else if (b === stopBtn) {
      // the second click of a double click must not confirm
      if (e.detail > 1) return;
      if (sure.press(sessionId)) {
        drafts.stop(store, sessionId);
        paintStop(!stopBtn.hidden);
      } else {
        paintStop(true);
        keepBtn.focus({ preventScroll: true });
      }
      o.onChange();
    } else if (b === keepBtn) keepGoing();
  };
  const onMenu = (e: MouseEvent): void => {
    const id = (e.target as Element).closest<HTMLElement>('[data-term]')?.dataset.term;
    if (!id) return;
    closeMenu(true);
    show(id);
    o.onPick(id);
  };
  const onMenuKey = (e: KeyboardEvent): void => {
    if (e.key === 'Tab') return closeMenu(false);
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === 'ArrowDown'
        ? i + 1
        : e.key === 'ArrowUp'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? -1
              : null;
    if (to === null) return;
    // the camera uses the arrows too
    e.preventDefault();
    e.stopPropagation();
    all[(to + all.length) % all.length]?.focus();
  };
  const onPickKey = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    openMenu(e.key === 'ArrowDown' ? 'first' : 'last');
  };
  /**
   * Esc, capture phase, registered before the inspector's: the list closes, then the prompt line
   * lets go of the keyboard.
   */
  const onEsc = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (!menu.hidden) closeMenu(true);
    else if (sure.id) keepGoing();
    else if (e.target === field) log.body.focus({ preventScroll: true });
    else return;
    e.preventDefault();
  };
  const onOutside = (e: PointerEvent): void => {
    const t = e.target as Node;
    if (sure.id && !(t instanceof Element && t.closest('button'))) keepGoing();
    if (!menu.contains(t) && !pick.contains(t)) closeMenu(false);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    // a held Enter must not send the next prompt
    if (!e.repeat) submit();
  };
  const onInput = (): void => {
    drafts.set(sessionId, field.value);
    fit();
    // the same draft may be on screen in the session view
    o.onChange();
  };
  /** A held key must not press the button it has just brought up. */
  const onRepeat = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target !== field) e.preventDefault();
  };
  const onAnswer = (e: MouseEvent): void => {
    if (e.detail <= 1) o.onPanel(sessionId, e.detail === 0);
  };
  const onRoute = (): void => o.onRoute(routeBtn.dataset.chat ?? '');
  head.addEventListener('click', onHead);
  head.addEventListener('keydown', onRepeat);
  pick.addEventListener('keydown', onPickKey);
  menu.addEventListener('click', onMenu);
  menu.addEventListener('keydown', onMenuKey);
  go.addEventListener('click', submit);
  routeBtn.addEventListener('click', onRoute);
  answerBtn.addEventListener('click', onAnswer);
  field.addEventListener('keydown', onKey);
  field.addEventListener('input', onInput);
  window.addEventListener('keydown', onEsc, true);
  document.addEventListener('pointerdown', onOutside, true);

  return {
    head,
    menu,
    el,
    get sessionId() {
      return sessionId;
    },
    show,
    busy: () => !menu.hidden || document.activeElement === field,
    render,
    hide() {
      online = false;
    },
    focus: () => log.body.focus({ preventScroll: true }),
    dispose() {
      sure.clear();
      head.removeEventListener('click', onHead);
      head.removeEventListener('keydown', onRepeat);
      pick.removeEventListener('keydown', onPickKey);
      menu.removeEventListener('click', onMenu);
      menu.removeEventListener('keydown', onMenuKey);
      go.removeEventListener('click', submit);
      routeBtn.removeEventListener('click', onRoute);
      answerBtn.removeEventListener('click', onAnswer);
      field.removeEventListener('keydown', onKey);
      field.removeEventListener('input', onInput);
      window.removeEventListener('keydown', onEsc, true);
      document.removeEventListener('pointerdown', onOutside, true);
      log.dispose();
      head.remove();
      menu.remove();
      el.remove();
    },
  };
}
