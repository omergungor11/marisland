import { CONTINUE } from '../content/continue.ts';
import { FLEET_TERM as T } from '../content/fleet.ts';
import { PORTRAIT } from '../content/fleet-portrait.ts';
import { SCHEDULE } from '../content/schedule.ts';
import {
  JOBS,
  SESSION_VIEW as V,
  TERMINAL_VIEW as X,
  WORK_STATE as W,
} from '../content/session-view.ts';
import { STUDIO } from '../content/studio.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import { boxKey, boxState, createDrafts, type Drafts } from '../fleet/composer.ts';
import type { Continues } from '../fleet/continue.ts';
import { createSure } from '../fleet/sure.ts';
import { askTail, filesWritten, shortPath, type LogBlock } from '../fleet/log.ts';
import type { FleetSession } from '../fleet/protocol.ts';
import { sessionDuration, sessionSpan, terminalMark } from '../fleet/rows.ts';
import { relTime } from '../fleet/sessions.ts';
import {
  chainLinks,
  nowView,
  subagentsOf,
  type ChainLinks,
  type NowView,
} from '../fleet/session-view.ts';
import {
  agentName,
  byItself,
  isTerminal,
  outOfTurns,
  stateGlyph,
  workState,
} from '../fleet/state.ts';
import type { ThemeId } from '../world/types.ts';
import { agentOptions } from './agent-pick.ts';
import { putPortrait, sessionLook } from './bot-portrait.ts';
import { createContinueForm } from './continue.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';
import { createSessionLog } from './session-log.ts';

/**
 * Session view of the inspector (M41, TASK-721; look in `session-styles.ts`). Top to bottom it
 * answers what the user asks when opening a session:
 *
 *   title    — portrait, title, "agent · model · sen başlattın" (or a button to the parent)
 *   now      — state in words, the running call or the result, whether it waits for the user
 *   facts    — how long, how many turns, how much
 *   chain    — what it handed on, one button each (the inspector's Back returns)
 *   output   — files it wrote (a click lists them)
 *   log      — `session-log.ts`
 *   prompt   — always takes text; `fleet/composer.ts` says when it can go out and keeps the drafts
 *
 * A terminal session (D-207) has neither log nor prompt: the form that goes on with it (TASK-763), the
 * facts and its subagents.
 * Back, close and Esc belong to the inspector (`ui/inspector.ts`).
 */
export interface FleetTerm {
  el: HTMLElement;
  /** Shown session ('' closed or in draft mode). */
  readonly sessionId: string;
  show(sessionId: string): void;
  /** New-session prompt box for an island. */
  draft(island: ThemeId): void;
  close(): void;
  render(now: number): void;
  /** Esc: takes back a first press of "Durdur"; false when there is none. */
  back(): boolean;
  dispose(): void;
}

export interface FleetTermOptions {
  /** Shared with the strip's terminal: one draft per session, wherever it is typed. */
  drafts?: Drafts;
  /** Shared by every form that answers a terminal job (TASK-763). */
  answers: Continues;
  /** Such a form started this copy. */
  onCopy(id: string): void;
  accents: Readonly<Record<ThemeId, string>>;
  islandName(theme: ThemeId): string;
  /** Island icon markup (chain buttons). */
  iconFor(theme: ThemeId): string;
  /** Minutes east of UTC at `now`. */
  tzMin(now: number): number;
  /** A chain button: another session (the inspector keeps this one behind it). */
  onSession(id: string): void;
  /** The draft on screen became this session. */
  onStarted(id: string): void;
  /** A pending hand-off of the chain was clicked. */
  onGate(gateId: string): void;
  /** Something the user did needs a render now. */
  onChange(): void;
  /** Interactive (not capture): focus the prompt box of a draft. */
  focus: boolean;
}

export function createFleetTerm(store: FleetStore, o: FleetTermOptions): FleetTerm {
  const el = document.createElement('div');
  el.className = 'mar-fterm';
  el.innerHTML = `
    <header class="mar-ses-head">
      <div class="mar-ses-id"><span class="mar-fbot"></span><div><h3></h3><p class="mar-ses-sub"></p></div></div>
      <div class="mar-ses-now"></div>
      <p class="mar-ses-facts"></p>
      <div class="mar-ses-chain" hidden></div>
      <div class="mar-ses-out" hidden></div>
    </header>
    <div class="mar-ses-term" hidden tabindex="0" role="group" aria-label="${X.name}"><div class="mar-ses-tinfo"></div></div>
    <p class="mar-ses-note" hidden></p>
    <footer class="mar-ses-foot">
      <label class="mar-stu-pick" hidden><span>${STUDIO.pick.label}</span><select class="mar-ainput"></select></label>
      <p class="mar-ses-state" role="status" id="mar-ses-state"></p>
      <textarea class="mar-fterm-prompt" rows="1" spellcheck="false" aria-label="${V.box.label}" aria-describedby="mar-ses-state"></textarea>
      <button class="mar-fterm-go" type="button"></button>
      <button class="mar-fterm-stop" type="button">${T.stop}</button>
      <button class="mar-fterm-stop mar-fterm-keep" type="button" hidden>${JOBS.act.stopKeep}</button>
    </footer>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const bot = q<HTMLElement>('.mar-fbot');
  const titleEl = q<HTMLElement>('h3');
  const sub = q<HTMLElement>('.mar-ses-sub');
  const nowEl = q<HTMLElement>('.mar-ses-now');
  const facts = q<HTMLElement>('.mar-ses-facts');
  const chainEl = q<HTMLElement>('.mar-ses-chain');
  const outEl = q<HTMLElement>('.mar-ses-out');
  const termEl = q<HTMLElement>('.mar-ses-term');
  const infoEl = q<HTMLElement>('.mar-ses-tinfo');
  const answer = createContinueForm({
    store,
    answers: o.answers,
    onOpen: o.onSession,
    onStarted: o.onCopy,
    onChange: o.onChange,
  });
  termEl.prepend(answer.el);
  const note = q<HTMLElement>('.mar-ses-note');
  const foot = q<HTMLElement>('.mar-ses-foot');
  const stateEl = q<HTMLElement>('.mar-ses-state');
  const pick = q<HTMLElement>('.mar-stu-pick');
  const agentEl = q<HTMLSelectElement>('.mar-stu-pick select');
  const prompt = q<HTMLTextAreaElement>('.mar-fterm-prompt');
  const go = q<HTMLButtonElement>('.mar-fterm-go');
  const stopBtn = q<HTMLButtonElement>('.mar-fterm-stop');
  const keepBtn = q<HTMLButtonElement>('.mar-fterm-keep');
  const log = createSessionLog(o.onChange);
  el.insertBefore(log.el, note);

  let mode: 'closed' | 'session' | 'draft' = 'closed';
  let sessionId = '';
  let draftIsland: ThemeId | null = null;
  const drafts = o.drafts ?? createDrafts();
  /** The session whose "Durdur" was pressed once; it falls back by itself. */
  const sure = createSure(() => fallBack());
  const paintStop = (can: boolean): void => {
    const ask = can && sure.id === sessionId;
    stopBtn.hidden = !can;
    put(stopBtn, ask ? JOBS.act.stopSure : T.stop);
    stopBtn.toggleAttribute('data-sure', ask);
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
  /** Agent chosen for the new session of an island (TASK-734). */
  const agents = new Map<ThemeId, string>();
  let filesOpen = false;
  let online = store.connected;

  const key = (): string => boxKey(sessionId, draftIsland);
  /** Island accent (glyphs, buttons) and the button label colour on it. */
  const accent = (t: ThemeId): void => {
    el.style.setProperty('--acc', o.accents[t]);
    el.style.setProperty('--on-acc', T.onAccent[t]);
  };
  const disc = (t: ThemeId): string =>
    `<span class="mar-ses-disc" style="background:${o.accents[t]}">${o.iconFor(t)}</span>`;
  /** State glyph in the accent of that session's island. */
  const glyph = (s: FleetSession, gates = 0): string => {
    const g = stateGlyph(workState(s, gates));
    return `<i class="mar-fdot" style="--acc:${o.accents[s.island]};color:${g.color}">${g.svg}</i>`;
  };
  const gatesOf = (id: string): number => {
    let n = 0;
    for (const g of store.gates.values()) if (g.fromSessionId === id && g.status === 'pending') n++;
    return n;
  };

  // ---- head -----------------------------------------------------------------------------------
  const subHtml = (s: FleetSession, links: ChainLinks): string => {
    const term = isTerminal(s);
    const who = term && !s.parentId ? (s.projectName ?? X.noProject) : agentName(s.agent);
    const parts = [`<b>${term ? `${terminalMark(12)} ` : ''}${esc(who)}</b>`];
    if (s.model) parts.push(esc(s.model));
    const p = links.parent;
    parts.push(
      p
        ? `<button class="mar-ses-parent" type="button" data-k="parent" data-id="${esc(p.id)}" title="${esc(V.parentHint(p.title))}">↰ ${esc(term ? V.subParent : V.parent(THEMES[p.island].displayName))}</button>`
        : term
          ? V.origin.terminal
          : byItself(s)
            ? SCHEDULE.origin
            : s.from
              ? `<button class="mar-ses-from" type="button" data-k="from" data-id="${esc(s.from.id)}" title="${esc(CONTINUE.fromHint(s.from.title))}">${CONTINUE.from}</button>`
              : V.origin.you,
    );
    return parts.join('<i>·</i>');
  };
  const nowHtml = (s: FleetSession, now: NowView, gate?: string): string => {
    const M = CONTINUE.turns;
    const more = outOfTurns(s);
    const v = more
      ? { ...now, state: 'turn' as const, head: M.head, tool: '', text: '', wait: M.text }
      : now;
    const g = stateGlyph(v.state);
    const body = v.tool || v.text;
    const mono = v.tool ? ' mar-ses-mono' : '';
    return `<div class="mar-ses-l1"><i class="mar-fdot" style="color:${g.color}"${v.state === 'running' ? ' data-s="running"' : ''}>${g.svg}</i><b>${esc(v.head)}</b><span>${esc(v.when)}</span></div>${
      body
        ? `<p class="mar-ses-what${mono}">${v.tool ? `<b>${esc(v.tool)}</b> ` : ''}${esc(v.text)}</p>`
        : ''
    }${v.wait && !isTerminal(s) ? `<p class="mar-ses-wait">${esc(v.wait)}</p>` : ''}${gate ? `<button class="mar-ses-decide" type="button" data-k="decide" data-gate="${esc(gate)}">${V.decide}</button>` : ''}${more ? `<button class="mar-ses-decide" type="button" data-k="again" data-again>${M.go}</button>` : ''}`;
  };
  const chainHtml = (links: ChainLinks): string => {
    const chips = links.children.map(({ session: s, gate: g }) => {
      const t = s?.island ?? g?.toIsland;
      if (!t) return '';
      const name = esc(THEMES[t].displayName);
      return s
        ? `<button type="button" data-k="${esc(s.id)}" data-id="${esc(s.id)}" title="${esc(s.title)}">${disc(t)}<b>${name}</b>${glyph(s, gatesOf(s.id))}<span>${W.label[workState(s, gatesOf(s.id))]}</span></button>`
        : `<button class="mar-ses-gate" type="button" data-k="${esc(g?.id ?? '')}" data-gate="${esc(g?.id ?? '')}" title="${esc(g?.prompt ?? '')}">${disc(t)}<b>${name}</b><span>${W.label.approval}</span></button>`;
    });
    return `<span class="mar-ses-lbl">${V.children}</span>${chips.join('')}`;
  };
  const outHtml = (files: readonly string[], live: boolean): string => {
    if (!files.length)
      return `<span class="mar-ses-lbl">${live ? V.output.none : V.output.noneEnded}</span>`;
    const list = filesOpen
      ? `<ul>${files.map((f) => `<li title="${esc(f)}">${esc(shortPath(f))}</li>`).join('')}</ul>`
      : '';
    return `<button type="button" data-k="files" data-files aria-expanded="${filesOpen}" title="${V.output.hint}"><b>${V.output.files(files.length)}</b><span>${esc(files.map((f) => f.split('/').pop() ?? f).join(', '))}</span></button>${list}`;
  };
  const renderHead = (s: FleetSession, blocks: readonly LogBlock[], now: number): void => {
    accent(s.island);
    const links = chainLinks(store, s.id);
    const v = nowView(s, links, blocks, now);
    putPortrait(bot, sessionLook(s, v.state === 'approval'), PORTRAIT.px.term);
    bot.hidden = false;
    put(titleEl, s.title);
    titleEl.title = s.title;
    setHtml(sub, subHtml(s, links));
    const live =
      v.state !== 'done' && v.state !== 'error' && v.state !== 'stopped' && !outOfTurns(s);
    nowEl.hidden = false;
    nowEl.dataset.w = v.needs || outOfTurns(s) ? 'needs' : live ? 'live' : v.state;
    setHtml(nowEl, nowHtml(s, v, links.children.find((c) => c.gate)?.gate?.id));
    const term = isTerminal(s);
    const f = [
      `${V.facts.time} <b>${esc(sessionSpan(s, now))}</b>`,
      `${V.facts.turns} <b>${s.turns}</b>`,
    ];
    if (s.costUsd !== undefined) f.push(`${V.facts.cost} <b>${esc(T.cost(s.costUsd))}</b>`);
    facts.hidden = false;
    setHtml(facts, f.map((x) => `<span>${x}</span>`).join(''));
    chainEl.hidden = term || links.children.length === 0;
    if (!chainEl.hidden) {
      setHtml(chainEl, chainHtml(links));
      chainEl.title = links.request ? V.request(links.request.title, links.request.count) : '';
    }
    outEl.hidden = term || blocks.length === 0;
    if (!outEl.hidden) setHtml(outEl, outHtml(filesWritten(blocks), live));
  };

  // ---- terminal session -----------------------------------------------------------------------
  const renderTerminal = (s: FleetSession, now: number): void => {
    const F = X.facts;
    const main = !s.parentId;
    const row = (k: string, v: string): string => `<dt>${k}</dt><dd>${v}</dd>`;
    const subs = main ? subagentsOf(store, s) : [];
    const subRow = (x: FleetSession): string =>
      `<li><button type="button" data-k="${esc(x.id)}" data-id="${esc(x.id)}" title="${esc(x.title)}">${disc(x.island)}<span><b>${esc(x.title)}</b><small>${esc(agentName(x.agent))} · ${esc(THEMES[x.island].displayName)}</small></span><span class="mar-ses-substate">${glyph(x)}${W.label[workState(x, 0)]}<small>${esc(sessionDuration(x, now))}</small></span></button></li>`;
    answer.show(s.id);
    answer.render(now);
    setHtml(
      infoEl,
      `<dl>${row(F.project, esc(s.projectName ?? X.noProject))}${row(F.agent, esc(main ? X.main : agentName(s.agent)))}${row(F.started, esc(relTime(s.startedAt, now, o.tzMin(now))))}</dl>${
        main
          ? subs.length
            ? `<h4>${X.subs(subs.length)}</h4><ul>${subs.map(subRow).join('')}</ul>`
            : `<h4>${X.noSubs}</h4>`
          : ''
      }`,
    );
  };

  // ---- prompt box -----------------------------------------------------------------------------
  const fit = (): void => {
    prompt.style.height = 'auto';
    prompt.style.height = `${Math.min(T.promptPx[1], Math.max(T.promptPx[0], prompt.scrollHeight))}px`;
  };
  const load = (): void => {
    const text = drafts.text(key());
    if (prompt.value === text) return;
    prompt.value = text;
    fit();
  };
  const renderBox = (s: FleetSession | null, now: number): boolean => {
    const b = boxState(s, {
      text: prompt.value,
      connected: store.connected,
      gates: s ? gatesOf(s.id) : 0,
      sentAt: drafts.sentAt(key()),
      problem: drafts.problem(key()),
      now,
    });
    if (prompt.placeholder !== b.placeholder) prompt.placeholder = b.placeholder;
    prompt.readOnly = b.busy;
    put(stateEl, b.note);
    stateEl.classList.toggle('mar-ses-warn', b.warn);
    put(go, s ? T.send : T.start);
    go.hidden = b.stop;
    // not `disabled`: a focused button would lose the keyboard when the state changes
    go.setAttribute('aria-disabled', String(!b.canSend));
    if (!b.stop) sure.clear();
    paintStop(b.stop);
    return b.canSend;
  };

  let at = 0;
  const current = (): FleetSession | null =>
    mode === 'session' ? (store.sessions.get(sessionId) ?? null) : null;
  const tail = (): void => askTail(store, sessionId);

  const render = (now: number): void => {
    at = now;
    if (mode === 'closed') return;
    // back after a lost bridge: fill the gap
    if (store.connected !== online) {
      online = store.connected;
      if (online && mode === 'session') tail();
    }
    const started = drafts.settle(store).get(key());
    if (mode === 'draft' && started) {
      if (draftIsland) agents.delete(draftIsland);
      return o.onStarted(started);
    }
    pick.hidden = true;
    load();
    if (mode === 'session') {
      const s = store.sessions.get(sessionId);
      if (!s) {
        // left the store (a terminal session past its window): the last picture stays, named as such
        foot.hidden = true;
        note.hidden = false;
        return put(note, V.gone);
      }
      const term = isTerminal(s);
      el.classList.toggle('mar-ses-ext', term);
      log.el.hidden = foot.hidden = term;
      termEl.hidden = !term;
      renderBox(s, now);
      const w = workState(s, 0);
      const lines = term ? [] : store.linesOf(sessionId);
      const blocks = log.render(lines, {
        live: w === 'running' || w === 'queued',
        tzMin: o.tzMin(now),
      });
      renderHead(s, blocks, now);
      if (term) renderTerminal(s, now);
      note.hidden = term || lines.length > 0;
      put(note, T.noLines);
    } else if (draftIsland) {
      accent(draftIsland);
      el.classList.remove('mar-ses-ext');
      foot.hidden = false;
      bot.hidden = nowEl.hidden = facts.hidden = chainEl.hidden = outEl.hidden = true;
      termEl.hidden = log.el.hidden = true;
      put(titleEl, T.newTitle);
      titleEl.title = '';
      setHtml(
        sub,
        `<b>${THEMES[draftIsland].displayName}</b><i>·</i>${esc(o.islandName(draftIsland))}`,
      );
      note.hidden = false;
      put(note, T.newHint);
      const options = agentOptions(store, draftIsland, agents.get(draftIsland) ?? '');
      setHtml(agentEl, options);
      pick.hidden = !options;
      renderBox(null, now);
    }
  };

  // ---- events ---------------------------------------------------------------------------------
  const submit = (): void => {
    if (renderBox(current(), at)) {
      drafts.submit(store, mode === 'session' ? sessionId : '', draftIsland, at, agentEl.value);
      o.onChange();
    } else if (prompt.value.trim()) stateEl.classList.add('mar-ses-warn');
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    // a held Enter must not send the next prompt
    if (!e.repeat) submit();
  };
  const onInput = (): void => {
    drafts.set(key(), prompt.value);
    fit();
    renderBox(current(), at);
    // the same draft may be on screen in the strip's terminal
    o.onChange();
  };
  const onAgent = (): void => {
    if (draftIsland) agents.set(draftIsland, agentEl.value);
  };
  const onStop = (e: MouseEvent): void => {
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
  };
  /** A held key must not press what it has just brought up. */
  const onRepeat = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target !== prompt) e.preventDefault();
  };
  const onHead = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const { id, gate, files, again } = b.dataset;
    if (again !== undefined) {
      if (e.detail > 1) return;
      // what the user has typed goes instead
      if (!prompt.value.trim()) drafts.set(key(), CONTINUE.turns.prompt);
      load();
      return submit();
    }
    if (files !== undefined) {
      filesOpen = !filesOpen;
      o.onChange();
    } else if (gate) o.onGate(gate);
    else if (id && id !== sessionId && store.sessions.has(id)) o.onSession(id);
  };
  const head = q<HTMLElement>('.mar-ses-head');
  head.addEventListener('click', onHead);
  termEl.addEventListener('click', onHead);
  go.addEventListener('click', submit);
  stopBtn.addEventListener('click', onStop);
  keepBtn.addEventListener('click', keepGoing);
  foot.addEventListener('keydown', onRepeat);
  prompt.addEventListener('keydown', onKey);
  prompt.addEventListener('input', onInput);
  agentEl.addEventListener('change', onAgent);

  return {
    el,
    get sessionId() {
      return mode === 'session' ? sessionId : '';
    },
    show(id) {
      if (mode === 'session' && id === sessionId) return;
      sure.clear();
      answer.leave();
      mode = 'session';
      sessionId = id;
      draftIsland = null;
      filesOpen = false;
      log.reset();
      load();
      online = store.connected;
      tail();
    },
    draft(island) {
      answer.leave();
      mode = 'draft';
      sessionId = '';
      draftIsland = island;
      foot.hidden = false; // hidden by a terminal session; a hidden box refuses the focus
      load();
      if (o.focus) prompt.focus({ preventScroll: true });
    },
    close() {
      if (mode === 'closed') return;
      sure.clear();
      answer.show('');
      answer.leave();
      mode = 'closed';
      prompt.blur();
    },
    render,
    back() {
      if (!sure.id) return false;
      keepGoing();
      return true;
    },
    dispose() {
      head.removeEventListener('click', onHead);
      termEl.removeEventListener('click', onHead);
      go.removeEventListener('click', submit);
      stopBtn.removeEventListener('click', onStop);
      keepBtn.removeEventListener('click', keepGoing);
      foot.removeEventListener('keydown', onRepeat);
      sure.clear();
      prompt.removeEventListener('keydown', onKey);
      prompt.removeEventListener('input', onInput);
      agentEl.removeEventListener('change', onAgent);
      log.dispose();
      answer.dispose();
      el.remove();
    },
  };
}
