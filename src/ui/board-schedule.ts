import { FLEET_TERM } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { MORNING as M } from '../content/morning.ts';
import { SCHEDULE as S } from '../content/schedule.ts';
import { WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import type {
  FleetProject,
  FleetSession,
  MorningState,
  ScheduleCommand,
  ScheduleInput,
  ScheduleLogEntry,
  ScheduleState,
} from '../fleet/protocol.ts';
import { draftTitle } from '../fleet/protocol.ts';
import {
  costText,
  daysText,
  logText,
  morningLog,
  morningOff,
  morningRun,
  nextText,
  parseTime,
  pastCost,
} from '../fleet/schedule-view.ts';
import { relTime } from '../fleet/sessions.ts';
import { stateGlyph, workState } from '../fleet/state.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml, typedIn } from './dom.ts';
import { howTo, missing } from './how.ts';
import { escHtml as esc } from './md.ts';

/**
 * Ayarlar → Zamanlanmış işler (TASK-733): the schedules, what they did, and the form of a new one. A
 * schedule is one row that opens (TASK-760); one the bridge switched off stands on top, with what to do.
 * The bridge decides and enforces; this view sends `schedule` commands and shows its state. Every
 * step that lets something run without the user, spends quota or deletes asks first, in the row.
 *
 * First the morning summary (TASK-751): one switch, whose question names the most it can cost.
 */
export interface ScheduleView {
  el: HTMLElement;
  render(): void;
  /** Esc: the open question or the form closes, the focus goes back to what opened it. */
  back(): boolean;
  /**
   * `new`, `on,<n>`, `run,<n>`, `del,<n>` (n-th schedule), `sabah` (the question before the morning
   * summary); with the mock also `off`, `empty`, `sabah-sohbet`, `sabah-sinir`.
   */
  show(arg: string): void;
  dispose(): void;
}

type Item = ScheduleState['items'][number];
const SUN =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 5v3M4.5 10.5l2 1.6M19.5 10.5l-2 1.6"/></svg>';
type AskKind = 'on' | 'run' | 'del';
const ASK = { on: S.askOn, run: S.askRun, del: S.askDel } as const;

/** What the user reads before a yes: changed underneath, the question is withdrawn. */
const signature = (s: ScheduleInput): string =>
  JSON.stringify([s.island, s.project ?? '', s.prompt, s.time, s.days]);

export function createScheduleView(
  o: BoardContext & { openChat(id: string): void; iconFor(theme: ThemeId): string },
  projects: () => FleetProject[],
): ScheduleView {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-sch mar-set';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', S.title);
  el.innerHTML = `
    <div class="mar-sch-how"></div>
    <div class="mar-sch-on">
      <div class="mar-sch-notes" role="status"></div>
      <div class="mar-sch-alerts"></div>
      <div class="mar-sch-bar">
        <p class="mar-sch-used">${esc(S.about)} <span></span></p>
        <button class="mar-fl-btn mar-sch-add" type="button" data-act="new">${esc(S.add)}</button>
      </div>
      <div class="mar-sch-form"></div>
      <section class="mar-sch-item mar-sch-morning" aria-label="${esc(M.title)}"><div></div><div class="mar-sch-mask"></div></section>
      <ul class="mar-sch-list"></ul>
      <details class="mar-fold mar-sch-log"><summary>${esc(S.log.title)}</summary><div></div></details>
      <details class="mar-fold"><summary>${esc(S.rulesTitle)}</summary><p class="mar-sch-rules"></p><button class="mar-fl-btn" type="button" data-act="pause"></button></details>
    </div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const how = q<HTMLElement>('.mar-sch-how');
  const main = q<HTMLElement>('.mar-sch-on');
  const used = q<HTMLElement>('.mar-sch-used span');
  const pauseBtn = q<HTMLButtonElement>('[data-act="pause"]');
  const notes = q<HTMLElement>('.mar-sch-notes');
  const alerts = q<HTMLElement>('.mar-sch-alerts');
  const formEl = q<HTMLElement>('.mar-sch-form');
  const morningEl = q<HTMLElement>('.mar-sch-morning > div');
  const morningAsk = q<HTMLElement>('.mar-sch-mask');
  const list = q<HTMLElement>('.mar-sch-list');
  const rules = q<HTMLElement>('.mar-sch-rules');
  const logEl = q<HTMLElement>('.mar-sch-log > div');

  let ask: { id: string; kind: AskKind; sig: string; at: number; fresh: boolean } | null = null;
  /** The form on screen: the id it saves under, and the save under way. */
  let form: { id: string; edit: boolean } | null = null;
  let saving: { input: ScheduleInput; before: ScheduleState | undefined } | null = null;
  /** Refusals seen when the last command left; a higher count is its answer. */
  let refusalsBefore = Infinity;
  let localNote = '';
  let logOpen = false;
  /** Rows that are open: schedule ids, and the summary's. */
  const opened = new Set<string>();
  /** Mock only: a state the sample data does not have (`show`). */
  let sample: '' | 'off' | 'empty' | 'sabah' | 'sabah-sohbet' | 'sabah-sinir' = '';
  /** The summary's question is open: the cap it names, and since when it can be read. */
  let asking: { cap: number; at: number; fresh: boolean } | null = null;

  const state = (): ScheduleState | undefined => {
    let s = store.schedules;
    if (!s || !sample) return s;
    const { last, ...m } = s.morning!;
    const none: MorningState = { ...m, enabled: false, nextAt: null };
    if (sample === 'sabah') return { ...s, morning: none };
    if (sample === 'sabah-sohbet') return { ...s, morning: { ...none, why: 'chat' } };
    if (sample === 'sabah-sinir') {
      const cost = M.capUsd * 1.4;
      return { ...s, morning: { ...none, overCap: cost, last: { ...last!, costUsd: cost } } };
    }
    if (sample === 'empty') s = { ...s, morning: none };
    return { ...s, enabled: sample !== 'off', items: [], log: [], startsToday: 0 };
  };
  const itemOf = (id: string): Item | undefined => state()?.items.find((s) => s.id === id);
  const projectName = (id: string): string => projects().find((p) => p.id === id)?.name ?? id;
  const send = (cmd: ScheduleCommand): boolean => {
    refusalsBefore = store.refusals.get('schedule')?.n ?? 0;
    localNote = store.send(cmd) ? '' : S.offline;
    return !localNote;
  };
  const refusal = (): string => {
    const r = store.refusals.get('schedule');
    return r && r.n > refusalsBefore ? r.message : '';
  };
  const focusOn = (sel: string): void => {
    if (!o.capture) el.querySelector<HTMLElement>(sel)?.focus();
  };

  // ---- markup ---------------------------------------------------------------------------------
  const disc = (t: ThemeId): string =>
    `<i class="mar-asrow-disc" style="--acc:${o.accents[t]}"></i>`;
  const howHtml = (old: boolean): string =>
    `<div class="mar-astate"><b>${esc(S.how.title)}</b>${
      old
        ? missing(S.how.old, 'old')
        : `<p>${esc(S.how.text)}</p><p>${esc(S.how.after)}</p><p>${esc(M.needs)}</p>${howTo('schedule')}`
    }</div>`;

  const sessionBtn = (s: FleetSession, key: string, text: string): string => {
    const g = stateGlyph(workState(s, 0));
    return `<button class="mar-alink mar-sch-ses" type="button" data-sid="${esc(s.id)}" data-k="${esc(key)}" title="${esc(s.title)}"><i style="--acc:${o.accents[s.island]};color:${g.color}">${g.svg}</i>${esc(text)}</button>`;
  };
  const entryHtml = (e: ScheduleLogEntry, key: string): string => {
    if (e.id === M.id) return `<span>${esc(morningLog(e, state()?.morning))}</span>`;
    const s = e.sessionId ? store.sessions.get(e.sessionId) : undefined;
    const text = logText(e, s);
    return s && e.kind === 'start' ? sessionBtn(s, key, text) : `<span>${esc(text)}</span>`;
  };

  const askHtml = (s: Item, st: ScheduleState, now: number): string => {
    if (ask?.id !== s.id) return '';
    const a = ASK[ask.kind];
    const lines =
      ask.kind === 'on'
        ? [
            S.askOn.alone(`${daysText(s.days)} ${s.time}`),
            `${S.askOn.quota} ${costText(pastCost(store.sessions.values(), s.island, now), s.island)}`,
            S.askOn.cap(st.maxPerDay, st.items.filter((x) => x.enabled && x.id !== s.id).length),
          ]
        : [ask.kind === 'run' ? S.askRun.text : S.askDel.text];
    return `<div class="mar-sch-ask" role="group" aria-label="${esc(a.title)}"><b>${esc(a.title)}</b>${lines
      .map((l) => `<p>${esc(l)}</p>`)
      .join(
        '',
      )}<div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="no" data-k="no">${esc(S.cancel)}</button><button class="mar-fl-btn ${ask.kind === 'del' ? 'mar-fl-danger' : 'mar-fl-go'}" type="button" data-act="yes" data-k="yes">${esc(a.go)}</button></div></div>`;
  };

  const fact = (name: string, text: string): string =>
    `<div><dt>${esc(name)}</dt><dd>${text}</dd></div>`;
  /** One line per schedule: what, when, how the last one went; the switch beside it. */
  const rowHtml = (
    r: { id: string; title: string; when: string; last: string; bad: boolean },
    sw: { act: string; on: boolean; label: string; locked?: boolean },
    face: string,
  ): string => {
    const open = opened.has(r.id);
    return `<div class="mar-sch-top"><button class="mar-sch-main" type="button" data-act="open" data-open="${esc(r.id)}" data-k="open:${esc(r.id)}" aria-expanded="${open}">${face}<b>${esc(r.title)}</b><span class="mar-sch-meta">${esc(r.when)}</span><span class="mar-sch-meta${r.bad ? ' mar-sch-bad' : ''}">${esc(`${S.last}: ${r.last}`)}</span></button><button class="mar-sch-switch" type="button" role="switch" aria-checked="${sw.on}" data-act="${sw.act}" data-k="${sw.act === 'switch' ? `switch:${esc(r.id)}` : sw.act}" aria-label="${esc(sw.label)}"${sw.locked ? ' aria-disabled="true"' : ''}><i></i><span>${esc(sw.on ? S.on : S.off)}</span></button></div>`;
  };
  /** How the last run of a schedule went, in words. */
  const lastText = (e: ScheduleLogEntry | undefined, now: number): string => {
    if (!e) return S.never;
    const s = e.sessionId ? store.sessions.get(e.sessionId) : undefined;
    const how = s ? WORK_STATE.label[workState(s, 0)] : logText(e, s);
    return `${relTime(e.dueAt ?? e.at, now, o.tzMin(now))}, ${how}`;
  };
  const lastOf = (id: string, st: ScheduleState): ScheduleLogEntry | undefined =>
    st.log.find((e) => e.id === id && e.kind !== 'off');
  const failedRun = (e: ScheduleLogEntry | undefined): boolean =>
    e?.kind === 'fail' ||
    (e?.sessionId !== undefined && store.sessions.get(e.sessionId)?.status === 'error');

  const itemHtml = (s: Item, st: ScheduleState, now: number): string => {
    const title = draftTitle(s.prompt, S.titleMax);
    const last = lastOf(s.id, st);
    const act = (id: string, label: string): string =>
      `<button class="mar-fl-btn" type="button" data-act="${id}" data-k="${id}:${esc(s.id)}" aria-label="${esc(`${label}: ${title}`)}">${esc(label)}</button>`;
    const where = `${THEMES[s.island].displayName}${s.project ? ` · ${projectName(s.project)}` : ''}`;
    const row = rowHtml(
      {
        id: s.id,
        title,
        when: `${daysText(s.days)} ${s.time} · ${THEMES[s.island].displayName}`,
        last: lastText(last, now),
        bad: failedRun(last),
      },
      { act: 'switch', on: s.enabled, label: S.switchLabel(title) },
      `<span class="mar-fl-disc" style="background:${o.accents[s.island]}" aria-hidden="true">${o.iconFor(s.island)}</span>`,
    );
    const more = opened.has(s.id)
      ? `<dl class="mar-facts">${title === s.prompt.trim() ? '' : fact(S.what, esc(s.prompt))}${fact(S.where, esc(where))}${fact(S.next, esc(nextText(s, st.paused || st.problem !== undefined, now, (t) => o.tzMin(t))))}${fact(
          S.last,
          last
            ? `${esc(relTime(last.dueAt ?? last.at, now, o.tzMin(now)))} · ${entryHtml(last, `last:${s.id}`)}`
            : esc(S.never),
        )}</dl>`
      : '';
    const ask = askHtml(s, st, now);
    return `<li class="mar-sch-item" data-id="${esc(s.id)}" style="--acc:${o.accents[s.island]};--on:${FLEET_TERM.onAccent[s.island]}">${row}${more}${
      ask ||
      (more
        ? `<div class="mar-sch-acts">${act('run', S.run)}${act('edit', S.edit)}${act('del', S.remove)}</div>`
        : '')
    }</li>`;
  };

  /** What the bridge switched off by itself: why, and what to do. Dealt with, it is gone. */
  const alertsHtml = (st: ScheduleState): string => {
    const button = (act: string, label: string, k: string, go = false): string =>
      `<button class="mar-fl-btn${go ? ' mar-fl-go' : ''}" type="button" data-act="${act}" data-k="${esc(k)}">${esc(label)}</button>`;
    const one = (id: string, title: string, why: string, now: string, acts: string): string =>
      `<section class="mar-sch-alert" data-id="${esc(id)}"><b>${esc(title)}</b><p>${esc(why)}</p><p>${esc(now)}</p><div class="mar-fl-acts">${acts}</div></section>`;
    const out: string[] = [];
    const m = st.morning;
    const off = m && morningOff(m);
    if (m && off && !asking)
      out.push(
        one(
          M.id,
          M.title,
          off,
          M.offWhatNow,
          `${canOpen(m) ? button('m-open', M.open, 'm-look') : ''}${button('m-off', S.ok, 'm-off')}${m.why ? '' : button('m-switch', S.offAgain, 'm-again', true)}`,
        ),
      );
    for (const s of st.items) {
      // its question is open: that is the answer to this
      if (s.failedOff === undefined || (ask?.id === s.id && ask.kind === 'on')) continue;
      const e = lastOf(s.id, st);
      const run = e?.sessionId && store.sessions.has(e.sessionId) ? e.sessionId : '';
      out.push(
        one(
          s.id,
          draftTitle(s.prompt, S.titleMax),
          S.offNotice(s.failedOff),
          S.offWhatNow,
          `${run ? `<button class="mar-fl-btn mar-fl-go" type="button" data-sid="${esc(run)}" data-k="${esc(`look:${s.id}`)}">${esc(S.offLook)}</button>` : ''}${button('switch', S.offAgain, `again:${s.id}`)}${button('ok', S.ok, `ok:${s.id}`)}`,
        ),
      );
    }
    return out.join('');
  };

  const canOpen = (m: MorningState): boolean =>
    m.last?.status !== undefined && !!store.chat?.chats.some((c) => c.id === M.id);
  const morningHtml = (st: ScheduleState, now: number): string => {
    const m = st.morning;
    if (!m)
      return `<b>${esc(M.title)}</b><div class="mar-sch-meta">${missing(M.why.old, 'old')}</div>`;
    const last = m.last
      ? `${relTime(m.last.at, now, o.tzMin(now))}, ${morningRun(m.last)}`
      : S.never;
    const row = rowHtml(
      {
        id: M.id,
        title: M.title,
        when: M.meta(m.time),
        last,
        bad: m.last?.status === 'error' || m.last?.status === 'interrupted',
      },
      {
        act: 'm-switch',
        on: m.enabled,
        label: M.switchLabel,
        // off can always be pressed; on only when it could run
        locked: m.why !== undefined && !m.enabled,
      },
      `<span class="mar-fl-disc" aria-hidden="true">${SUN}</span>`,
    );
    const why = m.why
      ? `<div class="mar-sch-warn">${m.why === 'chat' ? missing(M.why.chat, 'morning') : `<p>${esc(M.why[m.why])}</p>`}</div>`
      : '';
    // the question says the cap itself, and has to fit a low panel together with its buttons
    if (asking || !opened.has(M.id)) return `${row}${why}`;
    const acts = `${canOpen(m) ? `<button class="mar-fl-btn" type="button" data-act="m-open" data-k="m-open">${esc(M.open)}</button>` : ''}${m.enabled ? `<button class="mar-fl-btn" type="button" data-act="m-time" data-k="m-time">${esc(M.change)}</button>` : ''}`;
    return `${row}${why}<dl class="mar-facts">${fact(S.what, esc(M.about))}${fact(M.cap, esc(M.capText(m.capUsd)))}${fact(S.next, esc(nextText(m, st.paused || st.problem !== undefined, now, (t) => o.tzMin(t))))}</dl>${acts ? `<div class="mar-sch-acts">${acts}</div>` : ''}`;
  };
  /** Built once per opening, as the form: a store event never touches the time being typed. */
  const openMorning = (m: MorningState): void => {
    asking = { cap: M.capUsd, at: performance.now(), fresh: true };
    ask = null;
    const title = M.ask.title(asking.cap);
    morningAsk.innerHTML = `<div class="mar-sch-ask" role="group" aria-label="${esc(title)}"><b>${esc(title)}</b>${M.ask.lines.map((l) => `<p>${esc(l)}</p>`).join('')}<div class="mar-sch-mrow"><label class="mar-sch-field mar-sch-mtime"><span>${esc(M.ask.time)}</span><input class="mar-ainput" data-f="m-time" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="${esc(S.form.timeHint)}" value="${esc(m.time)}"></label><div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="m-no">${esc(S.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="m-yes">${esc(M.ask.go(asking.cap))}</button></div></div><p class="mar-aerr" role="alert" hidden></p></div>`;
    focusAfter = '[data-act="m-no"]';
  };
  const closeMorning = (): void => {
    asking = null;
    morningAsk.innerHTML = '';
  };
  /** The time in the question; one that is no time is said so, under it. */
  const morningTime = (): string | null => {
    const time = parseTime(
      morningAsk.querySelector<HTMLInputElement>('[data-f="m-time"]')?.value ?? '',
    );
    const err = morningAsk.querySelector<HTMLElement>('.mar-aerr')!;
    put(err, time ? '' : S.errors.time);
    err.hidden = !!time;
    return time;
  };
  /** The one press that approves a run a day. */
  const approveMorning = (e: MouseEvent): void => {
    if (!asking || e.detail > 1 || e.timeStamp - asking.at < INBOX.armMs) return;
    const time = morningTime();
    if (!time) return focusOn('[data-f="m-time"]');
    const { cap } = asking;
    closeMorning();
    send({ type: 'schedule', op: 'morning', on: true, time, capUsd: cap });
    focusAfter = '[data-act="m-switch"]';
  };
  const cancelMorning = (): void => {
    closeMorning();
    focusAfter = state()?.morning?.enabled ? '[data-act="m-time"]' : '[data-act="m-switch"]';
  };
  const cancelAsk = (): void => {
    if (!ask) return;
    focusAfter = `[data-k="${ask.kind === 'on' ? 'switch' : ask.kind}:${ask.id}"]`;
    ask = null;
  };
  const cancelForm = (): void => {
    const opener = form?.edit ? `[data-k="edit:${form.id}"]` : '.mar-sch-add';
    closeForm();
    focusAfter = opener;
  };
  const onMorning = (act: string, e: MouseEvent): void => {
    const m = state()?.morning;
    if (!m) return;
    if (act === 'm-open') return o.openChat(M.id);
    if (act === 'm-yes') approveMorning(e);
    else if (act === 'm-no') cancelMorning();
    else if (act === 'm-off' || (act === 'm-switch' && m.enabled)) {
      closeMorning();
      send({ type: 'schedule', op: 'morning', on: false });
    } else if (!m.why && !asking) openMorning(m);
    render();
  };

  const logHtml = (st: ScheduleState, now: number): string => {
    const tz = o.tzMin(now);
    const rows = logOpen ? st.log : st.log.slice(0, S.logRows);
    const rest = st.log.length - S.logRows;
    return `${
      st.log.length
        ? `<ul>${rows
            .map(
              (e, i) =>
                `<li><time>${esc(relTime(e.dueAt ?? e.at, now, tz))}</time><div><b>${e.id === M.id ? '' : `${disc(e.island)} `}${esc(e.title)}</b>${entryHtml(e, `log:${st.log.length - i}`)}</div></li>`,
            )
            .join('')}</ul>`
        : `<p>${esc(S.log.empty)}</p>`
    }${rest > 0 ? `<button class="mar-alink" type="button" data-act="log" data-k="log" aria-expanded="${logOpen}">${esc(logOpen ? S.log.less : S.log.more(rest))}</button>` : ''}`;
  };

  // ---- form: built once per opening, so a store event never touches what is being typed ---------
  const openForm = (s?: Item): void => {
    form = { id: s?.id ?? crypto.randomUUID(), edit: !!s };
    saving = null;
    ask = null;
    const F = S.form;
    const ps = projects();
    const options = [
      ['', F.noProject],
      ...ps.map((p) => [p.id, p.name]),
      ...(s?.project && !ps.some((p) => p.id === s.project)
        ? [[s.project, F.gone(s.project)]]
        : []),
    ];
    const chosen = s?.island ?? THEME_IDS[0];
    const days: readonly number[] = s?.days ?? S.days.order;
    formEl.innerHTML = `<h4>${esc(s ? F.edit : F.create)}</h4>
      <div class="mar-sch-field"><span>${esc(F.island)}</span><div class="mar-aisles" role="group" aria-label="${esc(F.island)}">${THEME_IDS.map(
        (t) =>
          `<button class="mar-aisle" type="button" data-isle="${t}" aria-pressed="${t === chosen}" style="--acc:${o.accents[t]};--on:${FLEET_TERM.onAccent[t]}">${esc(THEMES[t].displayName)}</button>`,
      ).join('')}</div></div>
      <label class="mar-sch-field"><span>${esc(F.prompt)}</span><textarea class="mar-aprompt" data-f="prompt" rows="3" maxlength="${S.promptMax}" spellcheck="false" placeholder="${esc(F.promptHint)}">${esc(s?.prompt ?? '')}</textarea></label>
      <div class="mar-sch-two">
        <label class="mar-sch-field"><span>${esc(F.time)}</span><input class="mar-ainput" data-f="time" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="${esc(F.timeHint)}" value="${esc(s?.time ?? '')}"></label>
        <label class="mar-sch-field"><span>${esc(F.project)}</span><select class="mar-ainput" data-f="project">${options
          .map(
            ([v, l]) =>
              `<option value="${esc(v!)}"${v === (s?.project ?? '') ? ' selected' : ''}>${esc(l!)}</option>`,
          )
          .join('')}</select></label>
      </div>
      <div class="mar-sch-field"><span>${esc(F.days)}</span><div class="mar-sch-days" role="group" aria-label="${esc(F.days)}">${S.days.order
        .map(
          (d) =>
            `<button class="mar-asf" type="button" data-day="${d}" aria-pressed="${days.includes(d)}" aria-label="${esc(S.days.full[d])}">${esc(daysText([d]))}</button>`,
        )
        .join('')}</div></div>
      <p class="mar-aerr" role="alert" hidden></p>
      <div class="mar-fl-acts"><p class="mar-sch-hint">${esc(F.savedOff)}</p><button class="mar-fl-btn" type="button" data-act="form-cancel">${esc(S.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="save">${esc(F.save)}</button></div>`;
    render();
    focusOn('[data-f="prompt"]');
    if (!o.capture) formEl.scrollIntoView({ block: 'nearest' });
  };
  const closeForm = (): void => {
    form = null;
    saving = null;
    formEl.innerHTML = '';
  };
  const formError = (text: string): void => {
    const e = formEl.querySelector<HTMLElement>('.mar-aerr');
    if (!e) return;
    put(e, text);
    e.hidden = !text;
  };
  const submit = (): void => {
    if (!form || saving) return;
    const value = (f: string): string =>
      formEl.querySelector<HTMLInputElement>(`[data-f="${f}"]`)?.value.trim() ?? '';
    const prompt = value('prompt');
    const time = parseTime(value('time'));
    const project = value('project');
    const days = [...formEl.querySelectorAll<HTMLElement>('[data-day][aria-pressed="true"]')]
      .map((b) => Number(b.dataset.day))
      .sort((a, b) => a - b);
    const isle = formEl.querySelector<HTMLElement>('[data-isle][aria-pressed="true"]');
    if (!prompt || !time || !days.length) {
      formError(!prompt ? S.errors.prompt : !time ? S.errors.time : S.errors.days);
      return focusOn(!prompt ? '[data-f="prompt"]' : !time ? '[data-f="time"]' : '[data-day]');
    }
    const input: ScheduleInput = {
      id: form.id,
      island: isle?.dataset.isle as ThemeId,
      ...(project ? { project } : {}),
      prompt,
      time,
      days,
    };
    formError('');
    saving = { input, before: store.schedules };
    if (!send({ type: 'schedule', op: 'save', schedule: input })) {
      saving = null;
      formError(S.offline);
      localNote = '';
    }
    render();
  };
  /** The answer to a save: the refusal in the form, or the stored schedule and its question. */
  const settleSave = (): void => {
    if (!saving) return;
    const why = refusal();
    if (why) {
      saving = null;
      refusalsBefore = Infinity;
      return formError(why);
    }
    const s = itemOf(saving.input.id);
    if (store.schedules === saving.before || !s || signature(s) !== signature(saving.input)) return;
    const had = formEl.contains(document.activeElement);
    closeForm();
    openAsk(s, 'on');
    if (had) focusAfter = '[data-act="no"]';
  };
  /** Selector that takes the focus once the list is drawn. */
  let focusAfter = '';

  const openAsk = (s: Item, kind: AskKind): void => {
    closeMorning();
    // open: the button that asked is there again after "Vazgeç"
    if (kind !== 'on') opened.add(s.id);
    ask = { id: s.id, kind, sig: signature(s), at: performance.now(), fresh: true };
  };

  // ---- render ---------------------------------------------------------------------------------
  function render(): void {
    const st = state();
    const on = st?.enabled === true;
    how.hidden = on;
    main.hidden = !on;
    if (!on) return setHtml(how, howHtml(!st));
    const now = o.now();
    settleSave();
    const asked = ask && itemOf(ask.id);
    if (ask && (!asked || signature(asked) !== ask.sig)) ask = null;

    put(used, S.used(st.startsToday, st.maxPerDay));
    put(pauseBtn, st.paused ? S.resume : S.pause);
    pauseBtn.classList.toggle('mar-sch-resume', st.paused);
    const offline = store.mode === 'live' && !store.connected;
    if (offline && saving) {
      // no answer will come: the form keeps its text
      saving = null;
      formError(S.offline);
    }
    const lines: [string, string][] = [];
    if (offline) lines.push(['bad', S.offline]);
    if (st.problem) lines.push(['bad', S.problem[st.problem]]);
    if (st.paused) lines.push(['warn', S.paused]);
    const said = localNote || (saving ? '' : refusal());
    if (said && !(offline && said === S.offline)) lines.push(['bad', said]);
    setHtml(
      notes,
      lines
        .map(
          ([k, l]) =>
            `<div class="mar-sch-note" data-n="${k}">${l === S.offline ? missing(l, 'program') : `<p>${esc(l)}</p>`}</div>`,
        )
        .join(''),
    );
    formEl.hidden = !form;
    const saveBtn = formEl.querySelector<HTMLButtonElement>('[data-act="save"]');
    saveBtn?.setAttribute('aria-disabled', String(saving !== null));

    // what the question says no longer holds
    if (asking && (st.morning?.why || !st.morning)) closeMorning();
    setHtml(alerts, alertsHtml(st));
    setHtml(morningEl, morningHtml(st, now));
    const shown = st.items.filter((s) => s.id !== form?.id);
    setHtml(
      list,
      st.items.length
        ? shown.map((s) => itemHtml(s, st, now)).join('')
        : form
          ? ''
          : `<li class="mar-fl-say">${esc(S.empty)}</li>`,
    );
    put(rules, S.rules(st.graceMinutes));
    setHtml(logEl, logHtml(st, now));
    if (ask?.fresh) {
      ask.fresh = false;
      list.querySelector('.mar-sch-ask')?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }
    if (asking?.fresh) {
      asking.fresh = false;
      morningAsk.scrollIntoView({ block: 'nearest' });
    }
    if (focusAfter) {
      focusOn(focusAfter);
      focusAfter = '';
    }
  }

  // ---- events ---------------------------------------------------------------------------------
  const confirm = (s: Item, kind: AskKind): void => {
    ask = null;
    if (kind === 'on') send({ type: 'schedule', op: 'switch', id: s.id, on: true });
    else if (kind === 'run') send({ type: 'schedule', op: 'run', id: s.id });
    else send({ type: 'schedule', op: 'remove', id: s.id });
    focusAfter =
      kind === 'del' ? '.mar-sch-add' : `[data-k="${kind === 'on' ? 'switch' : 'run'}:${s.id}"]`;
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    if (d.sid) return o.openSession(d.sid);
    if (d.isle) {
      for (const x of formEl.querySelectorAll<HTMLElement>('[data-isle]'))
        x.setAttribute('aria-pressed', String(x === b));
      return;
    }
    if (d.day)
      return b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    if (d.act?.startsWith('m-')) return onMorning(d.act, e);
    if (d.act === 'new') return openForm();
    if (d.act === 'save') return submit();
    if (d.act === 'form-cancel') {
      cancelForm();
      return render();
    }
    if (d.act === 'open') {
      const id = d.open ?? '';
      if (!opened.delete(id)) opened.add(id);
    } else if (d.act === 'log') logOpen = !logOpen;
    else if (d.act === 'pause')
      send({ type: 'schedule', op: 'pause', paused: !(state()?.paused ?? false) });
    else {
      const s = itemOf(b.closest<HTMLElement>('[data-id]')?.dataset.id ?? '');
      if (!s) return;
      if (d.act === 'edit') return openForm(s);
      if (d.act === 'run' || d.act === 'del' || (d.act === 'switch' && !s.enabled)) {
        openAsk(s, d.act === 'switch' ? 'on' : d.act);
        // on "Vazgeç": a second press of the same key gives nothing away
        focusAfter = '[data-act="no"]';
      } else if (d.act === 'switch' || d.act === 'ok')
        send({ type: 'schedule', op: 'switch', id: s.id, on: false });
      else if (d.act === 'no' && ask) cancelAsk();
      else if (d.act === 'yes' && ask) {
        // neither the second click of a double click nor a press before it can have been read
        if (e.detail > 1 || e.timeStamp - ask.at < INBOX.armMs) return;
        confirm(s, ask.kind);
      } else return;
    }
    render();
  };
  /** A held key must not walk through a question. */
  const onKey = (e: KeyboardEvent): void => {
    // Enter in the time field only checks it: the daily run stays a press on "Evet, …"
    if (e.key === 'Enter' && !e.isComposing && (e.target as HTMLElement).dataset.f === 'm-time') {
      e.preventDefault();
      morningTime();
      return;
    }
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('button'))
      e.preventDefault();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);

  return {
    el,
    render,
    back() {
      if (asking) cancelMorning();
      else if (ask) cancelAsk();
      else if (!form) return false;
      else if (typedIn(formEl)) {
        focusOn('[data-act="form-cancel"]');
        return true;
      } else cancelForm();
      render();
      return true;
    },
    show(arg) {
      const [what, n] = arg.split(',');
      const s = store.schedules?.items[Number(n ?? 1) - 1];
      closeMorning();
      if (store.mode === 'mock')
        sample =
          what === 'off' ||
          what === 'empty' ||
          what === 'sabah' ||
          what === 'sabah-sohbet' ||
          what === 'sabah-sinir'
            ? what
            : '';
      if (what === 'sabah' && store.schedules?.morning) openMorning(store.schedules.morning);
      if (what === 'new' && store.schedules?.enabled) openForm();
      else if (s && (what === 'on' || what === 'run' || what === 'del')) openAsk(s, what);
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
