import { ADMIN, FLEET_DURATION, FLEET_TERM } from '../content/fleet.ts';
import { TODAY } from '../content/inbox.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { JOBS as J, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { boxKey, createDrafts } from '../fleet/composer.ts';
import { countJobs, groupOfJob } from '../fleet/counts.ts';
import { sinceText } from '../fleet/inbox.ts';
import {
  jobActions,
  replyTarget,
  retryTarget,
  stopTargets,
  termTarget,
  type JobAct,
  type JobActions,
} from '../fleet/job-actions.ts';
import { createMarkStore, pruneMarks, setMark } from '../fleet/job-marks.ts';
import { createSure } from '../fleet/sure.ts';
import {
  boardOf,
  buildJobs,
  DEFAULT_FILTERS,
  filtersActive,
  jobLine,
  PROJECT_ALL,
  PROJECT_NONE,
  stepsDone,
  summaryText,
  waitText,
  type Board,
  type Job,
  type JobColumn,
  type JobFilters,
  type JobStep,
  type JobWait,
} from '../fleet/jobs.ts';
import type { FleetProject, FleetSession } from '../fleet/protocol.ts';
import { reasonText } from '../fleet/reason.ts';
import { costText, turnsText, workText } from '../fleet/report.ts';
import { clipWords, tidyPaths } from '../fleet/report-text.ts';
import { formatDuration, glyphSvg, sessionSpan, syncKeyed, terminalMark } from '../fleet/rows.ts';
import { pageOf, relTime } from '../fleet/sessions.ts';
import { dayStart, longRunning } from '../fleet/stats.ts';
import { usableAgents } from '../fleet/studio-view.ts';
import { isTerminal, stateGlyph, whoOf } from '../fleet/state.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { setHtml } from './dom.ts';
import { createJobMenu, createRedoForm, createReplyBox, type Redo } from './job-controls.ts';
import { escHtml as esc } from './md.ts';

const F = ADMIN.sessions;
const ST = ADMIN.stats;
const LONG = { runMs: ST.longRunMs, openMs: ST.longOpenMs };
const COLUMNS = ['waiting', 'running', 'done'] as const satisfies readonly JobColumn[];

/** Deep links of the tab besides "open this job" (`admin=sessionlar:@…`, `board.ts`). */
export type JobsShow = 'menu' | 'cevap' | 'tekrar' | 'sabit' | 'arsiv';

/**
 * İşler tab (TASK-744, D-221; layout A of the Phase 7 study): jobs on a board of three columns
 * ("Seni bekliyor", "Çalışıyor", "Bitti"), one list on a narrow card. A card opens the job: every
 * step with what its report says, and from there the session view.
 *
 * No answer is sent from here. "Karar ver" opens the hand-off's card in the inbox, so an approval
 * keeps its one guarded place (D-209).
 *
 * TASK-745: reply, stop, try again, pin and archive, by state (`fleet/job-actions.ts`). Nothing that
 * spends quota starts from one press: a reply is typed first, "try again" only fills a form.
 */
export interface JobsTab {
  el: HTMLElement;
  render(): void;
  /** Tab label count ("30", or "4/30" once a filter or the search narrows the board). */
  count(): string;
  /** Search text (the board's search field while this tab is active); setting it shows the board. */
  query: string;
  /** Deep link: open this job (`done`: the first of the finished ones). */
  open(id: string): void;
  /** Deep link: a job's menu, reply box or form; marks (capture only), ids joined by `~`. */
  show(what: JobsShow, arg: string): void;
  /** Close what is open (menu, reply box, form, job); false when the board is on screen already. */
  back(): boolean;
  /** TASK-757: a job or its form is open, so the list is covered. */
  readonly covering: boolean;
  /** Who shows an open job: null the list of İşler, else the page it was opened from. */
  home: JobsHome | null;
  /** Jobs put away by the user. */
  archived(): ReadonlySet<string>;
  dispose(): void;
}

/** A page besides İşler that opens a job (TASK-757): its name on the way back, and that way. */
export interface JobsHome {
  back: string;
  backLabel: string;
  /** The open job is closed; `id`: the job to stand on. */
  leave(id: string): void;
}

interface Card {
  el: HTMLLIElement;
  open: HTMLButtonElement;
  more: HTMLButtonElement;
  acts: HTMLElement;
  note: HTMLElement;
}

interface Column {
  head: HTMLElement;
  list: HTMLUListElement;
  none: HTMLElement;
  more: HTMLButtonElement;
  cards: Map<string, Card>;
  order: string[];
  pages: number;
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createJobsTab(
  o: BoardContext & { openChat(id: string): void },
  projects: () => FleetProject[],
  /** The tab cleared its search itself ("filtreleri temizle"). */
  onQuery: () => void,
): JobsTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-jobs';
  el.innerHTML = `
    <div class="mar-jobs-list">
      <div class="mar-jobs-bar">
        <div class="mar-jobs-isles" role="group" aria-label="${esc(F.islandsLabel)}"><button class="mar-asf mar-jobs-all" type="button" data-sisle="" aria-pressed="true">${esc(F.islandsAll)}</button>${THEME_IDS.map(
          (t) =>
            `<button class="mar-asdisc" type="button" data-sisle="${t}" aria-pressed="false" style="--acc:${o.accents[t]}" title="${esc(THEMES[t].displayName)}" aria-label="${esc(THEMES[t].displayName)}"></button>`,
        ).join('')}</div>
        <select class="mar-asess-proj" data-sel="project" aria-label="${esc(F.project.label)}"></select>
        <select class="mar-asess-proj" data-sel="period" aria-label="${esc(F.periodLabel)}">${F.period
          .map(([v, l]) => `<option value="${v}">${esc(l)}</option>`)
          .join('')}</select>
        <button class="mar-asf mar-jobs-filter" type="button" data-act="filter" aria-expanded="false"></button>
      </div>
      <div class="mar-jobs-extra" hidden>
        <span class="mar-jobs-grp" role="group" aria-label="${esc(F.sortLabel)}"><span aria-hidden="true">${esc(F.sortLabel)}</span>${F.sort
          .map(
            ([id, label]) =>
              `<button class="mar-asf" type="button" data-sort="${id}" aria-pressed="false">${esc(label)}</button>`,
          )
          .join('')}</span>
        <button class="mar-asf" type="button" data-act="failed" aria-pressed="false">${esc(F.failedOnly)}</button>
        <button class="mar-asf" type="button" data-act="archived" aria-pressed="false">${esc(J.archivedFilter)}</button>
      </div>
      <p class="mar-jobs-empty" hidden></p>
      <div class="mar-jobs-cols">${COLUMNS.map(
        (c) =>
          `<section class="mar-jobs-col" data-col="${c}" aria-labelledby="mar-jobs-h-${c}"><h3 id="mar-jobs-h-${c}" tabindex="-1"></h3><div class="mar-jobs-scroll"><ul></ul><p class="mar-jobs-none" hidden>${esc(J.none[c])}</p><button class="mar-abtn mar-jobs-page" type="button" data-page="${c}" hidden></button></div></section>`,
      ).join('')}</div>
    </div>
    <div class="mar-job" hidden>
      <button class="mar-asf mar-job-back" type="button" data-act="back" aria-label="${esc(J.backLabel)}">‹ ${esc(J.back)}</button>
      <h3 class="mar-job-title" tabindex="-1"></h3>
      <div class="mar-job-head"></div>
      <div class="mar-job-waits"></div>
      <div class="mar-job-acts"><span></span><button class="mar-jmore" type="button" aria-haspopup="menu" aria-expanded="false">${esc(J.more)}</button></div>
      <div class="mar-job-reply"></div>
      <p class="mar-jnote" role="status"></p>
      <h4 class="mar-job-stepshead"></h4>
      <ol class="mar-job-steps"></ol>
    </div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const listEl = q<HTMLElement>('.mar-jobs-list');
  const extra = q<HTMLElement>('.mar-jobs-extra');
  const filterBtn = q<HTMLButtonElement>('[data-act="filter"]');
  const emptyEl = q<HTMLElement>('.mar-jobs-empty');
  const colsEl = q<HTMLElement>('.mar-jobs-cols');
  const projSel = q<HTMLSelectElement>('[data-sel="project"]');
  const periodSel = q<HTMLSelectElement>('[data-sel="period"]');
  const jobEl = q<HTMLElement>('.mar-job');
  const jobTitle = q<HTMLElement>('.mar-job-title');
  const jobHead = q<HTMLElement>('.mar-job-head');
  const jobWaits = q<HTMLElement>('.mar-job-waits');
  const stepsHead = q<HTMLElement>('.mar-job-stepshead');
  const stepsEl = q<HTMLOListElement>('.mar-job-steps');
  const jobActs = q<HTMLElement>('.mar-job-acts');
  const jobMain = q<HTMLElement>('.mar-job-acts>span');
  const jobMore = q<HTMLButtonElement>('.mar-job-acts>.mar-jmore');
  const jobReply = q<HTMLElement>('.mar-job-reply');
  const jobNote = q<HTMLElement>('.mar-job>.mar-jnote');
  const menu = createJobMenu();
  const reply = createReplyBox();
  const form = createRedoForm();
  form.el.hidden = true;
  el.append(form.el);

  const columns = new Map<JobColumn, Column>(
    COLUMNS.map((c) => {
      const s = q<HTMLElement>(`[data-col="${c}"]`);
      return [
        c,
        {
          head: s.querySelector('h3') as HTMLElement,
          list: s.querySelector('ul') as HTMLUListElement,
          none: s.querySelector('.mar-jobs-none') as HTMLElement,
          more: s.querySelector('.mar-jobs-page') as HTMLButtonElement,
          cards: new Map(),
          order: [],
          pages: 1,
        },
      ];
    }),
  );

  let filters: JobFilters = { ...DEFAULT_FILTERS };
  let query = '';
  let extraOpen = false;
  /** The open job ('' the board). */
  let openId = '';
  const stepNodes = new Map<string, HTMLLIElement>();
  let stepOrder: string[] = [];
  let projKey = '';
  const marks = createMarkStore(o.capture ? null : browserStorage(), store.mode);
  /** Read once per drawing (`build`), not once per card. */
  let marked = marks.get();
  /** The same guarded drafts as the session view: a text leaves them once the bridge took it. */
  const drafts = createDrafts();
  /** The job whose menu, reply box or "try again" form is open ('' none). */
  let menuId = '';
  /** The job whose "Durdur" was pressed once; it falls back by itself. */
  const sure = createSure((id) => fallBack(id));
  let replyId = '';
  let replyFor = '';
  let redoId = '';
  /** A deep link's form waits for its job. */
  let wantRedo = '';
  const redos = new Map<string, Redo>();
  let redoSent: { job: string; island: ThemeId } | null = null;
  /** "Not sent": said on the job it was pressed on. */
  let unsent = '';
  let home: JobsHome | null = null;
  /** What has just opened is scrolled into view, once it is laid out. */
  let reveal: HTMLElement | null = null;

  const projectName = (id: string): string => projects().find((p) => p.id === id)?.name ?? id;
  const actionsOf = (job: Job): JobActions =>
    jobActions(job, {
      connected: store.connected,
      pinned: marked.pins.includes(job.id),
      archived: marked.archive.includes(job.id),
      term: o.hasTerminal(),
    });
  const build = (): { jobs: Job[]; board: Board; now: number; tz: number } => {
    const now = o.now();
    const tz = o.tzMin(now);
    const jobs = buildJobs(store, now);
    let m = marks.get();
    // only what the bridge's own records say is gone
    if (store.ready && store.connected) {
      const pruned = pruneMarks(m, jobs);
      if (pruned !== m) marks.put((m = pruned));
    }
    marked = m;
    const board = boardOf(jobs, {
      filters,
      query,
      now,
      tzMin: tz,
      islandName: o.islandName,
      projectName,
      pins: new Set(m.pins),
      archive: new Set(m.archive),
    });
    return { jobs, board, now, tz };
  };

  // ---- shared pieces -----------------------------------------------------------------------------
  const glyph = (step: Pick<JobStep, 'state'>): string => {
    if (step.state === 'planned')
      return `<i class="mar-jglyph" aria-hidden="true">${glyphSvg('dashed', 11)}</i>`;
    const g = stateGlyph(step.state);
    return `<i class="mar-jglyph" aria-hidden="true" style="color:${g.color}">${g.svg}</i>`;
  };
  const stateWord = (step: Pick<JobStep, 'state'>): string =>
    step.state === 'planned' ? J.planned : WORK_STATE.label[step.state];
  const chip = (step: JobStep): string =>
    `<span class="mar-jchip" data-s="${step.state}" style="--acc:${o.accents[step.island]}" title="${esc(`${THEMES[step.island].displayName}: ${stateWord(step)}`)}">${glyph(step)}${esc(THEMES[step.island].displayName)}<span class="mar-jsr">, ${esc(stateWord(step))}</span></span>`;
  const chips = (job: Job): string => {
    const shown = job.steps.slice(0, J.chips);
    const rest = job.steps.length - shown.length;
    return `<span class="mar-jchips">${shown
      .map(chip)
      .join(
        `<span class="mar-jarrow" aria-hidden="true">${J.arrow}</span>`,
      )}${rest > 0 ? `<span class="mar-jchip">${esc(J.moreChips(rest))}</span>` : ''}</span>`;
  };
  const who = (job: Job): string => {
    const project = job.project ? projectName(job.project) : (job.projectName ?? '');
    const term = job.terminal
      ? `<span class="mar-jterm">${terminalMark(11)} ${esc(J.terminal)}</span>`
      : '';
    return project || term
      ? `<span class="mar-jwho">${project ? `<b>${esc(project)}</b>` : ''}${term}</span>`
      : '';
  };
  const tags = (job: Job, now: number): string => {
    const ran = job.steps
      .map((x) => (x.session ? longRunning(x.session, now, LONG) : null))
      .filter((ms): ms is number => ms !== null);
    const list = [
      marked.pins.includes(job.id)
        ? `<span class="mar-atag mar-jtag-pin">${esc(J.pinnedTag)}</span>`
        : '',
      job.failed ? `<span class="mar-atag mar-jtag-fail">${esc(J.failedTag)}</span>` : '',
      job.stopped ? `<span class="mar-atag">${esc(J.stoppedTag)}</span>` : '',
      job.scheduled
        ? `<span class="mar-atag mar-sch-tag" title="${esc(SCHEDULE.tagHint)}">${esc(SCHEDULE.tag)}</span>`
        : '',
      ran.length
        ? `<span class="mar-atag mar-jtag-long" title="${esc(ST.longHint(formatDuration(Math.max(...ran))))}">${esc(ST.long)}</span>`
        : '',
    ].join('');
    return list ? `<span class="mar-jtags">${list}</span>` : '';
  };
  const worked = (job: Job): string => FLEET_DURATION.worked(workText(job.totals.workMs));
  const meta = (job: Job, now: number, tz: number): string => {
    if (job.column === 'waiting') return sinceText(job.waits[0].since, now);
    const count = job.steps.length > 1 ? J.steps(stepsDone(job), job.steps.length) : '';
    if (job.column === 'running')
      return [job.idle ? relTime(job.updatedAt, now, tz) : worked(job), count]
        .filter(Boolean)
        .join(' · ');
    const files = job.files.length + job.moreFiles;
    return [
      relTime(job.endedAt ?? job.updatedAt, now, tz),
      worked(job),
      job.totals.costUsd === null ? '' : costText(job.totals),
      files ? J.files(files) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const button = (job: Job, key: string, attr: string, label: string, tone = ''): string =>
    `<button class="mar-jact" type="button" data-id="${esc(job.id)}" data-k="${esc(key)}" ${attr}${tone ? ` data-tone="${tone}"` : ''} aria-label="${esc(`${label}: ${job.title}`)}">${esc(label)}</button>`;
  /** The button a waiting item brings: the inbox card, the session, the route's conversation. */
  const action = (it: JobWait, job: Job): string => {
    const [attr, label] =
      it.kind === 'gate'
        ? [`data-gate="${esc(it.gate.id)}"`, J.decide]
        : it.kind === 'ask'
          ? [`data-sid="${esc(it.session.id)}"`, J.seeAsk]
          : [`data-chat="${esc(it.run.chat)}"`, J.act.route];
    return button(job, `act:${it.id}`, attr, label);
  };
  /** The one button of a job that waits for nothing. */
  const mainButton = (job: Job, act: JobAct): string => {
    if (act === 'route')
      return button(
        job,
        `do:${job.id}:route`,
        `data-chat="${esc(job.route?.chat ?? '')}"`,
        J.act.route,
      );
    if (act === 'decide' || act === 'ask') return '';
    // with the menu open the question stands there
    const ask = act === 'stop' && sure.id === job.id && menuId !== job.id;
    const tone = ask ? 'sure' : act === 'stop' ? 'quiet' : '';
    const label = ask ? J.act.stopSure : J.act[act];
    const main = button(job, `do:${job.id}:${act}`, `data-do="${act}"`, label, tone);
    return ask
      ? main + button(job, `do:${job.id}:keep`, 'data-do="keep"', J.act.stopKeep, 'quiet')
      : main;
  };
  /** Why the last command of this job was not taken ('' none). */
  const problemOf = (job: Job): string =>
    job.steps.map((x) => (x.session ? drafts.problem(x.session.id) : '')).find(Boolean) ?? '';
  const noteOf = (job: Job): string => problemOf(job) || (unsent === job.id ? J.notSent : '');

  // ---- board -------------------------------------------------------------------------------------
  const makeCard = (): Card => {
    const li = document.createElement('li');
    li.className = 'mar-jcard';
    li.innerHTML = `<button class="mar-jcard-open" type="button"></button><button class="mar-jmore" type="button" aria-haspopup="menu" aria-expanded="false">${esc(J.more)}</button><div class="mar-jcard-acts"></div><p class="mar-jnote" role="status"></p>`;
    const [open, more, acts, note] = li.children as unknown as HTMLElement[];
    return { el: li, open: open as HTMLButtonElement, more: more as HTMLButtonElement, acts, note };
  };
  const setMore = (b: HTMLButtonElement, job: Job): void => {
    b.dataset.more = job.id;
    b.dataset.id = job.id;
    b.dataset.k = `more:${job.id}`;
    b.setAttribute('aria-label', J.moreLabel(job.title));
    b.setAttribute('aria-expanded', String(menuId === job.id));
  };
  const setNote = (e: HTMLElement, text: string): void => {
    if (e.textContent !== text) e.textContent = text;
  };
  const renderColumn = (c: JobColumn, list: Job[], now: number, tz: number): void => {
    const col = columns.get(c) as Column;
    // today's finished first, whatever the sort or a pin says
    const day = dayStart(now, tz);
    const old = (j: Job): number => Number(c === 'done' && groupOfJob(j, day) === null);
    const jobs = [...list].sort((a, b) => old(a) - old(b));
    const page = pageOf(jobs, col.pages, F.pageSize);
    const idle = jobs.filter((j) => j.idle).length;
    // "Bugün bitti" counts today's; the older ones stand below, under a line of their own
    const today = c === 'done' ? countJobs(jobs, now, tz) : null;
    const bad = today ? today.failed + today.stopped : 0;
    setHtml(
      col.head,
      `${esc(J.columns[c])} <em>${today ? today.finished : jobs.length - idle}</em>${bad ? `<em class="mar-jobs-bad">${esc(J.failedCount(bad))}</em>` : ''}`,
    );
    // the open terminals stand under a line of their own, inside the running column
    const keys = page.rows.map((j) => j.id);
    const firstIdle = page.rows.findIndex((j) => j.idle);
    if (firstIdle >= 0) keys.splice(firstIdle, 0, '#idle');
    const from = dayStart(now, tz);
    const firstOld = c === 'done' ? page.rows.findIndex((j) => groupOfJob(j, from) === null) : -1;
    if (firstOld >= 0) keys.splice(firstOld, 0, '#older');
    col.order = syncKeyed(col.cards, col.order, keys, {
      make: makeCard,
      insert: (n, ref) => col.list.insertBefore(n.el, ref ? ref.el : null),
      drop: (n) => n.el.remove(),
    });
    const rest = col.cards.get('#idle');
    if (rest && rest.el.className !== 'mar-jobs-idle') rest.el.className = 'mar-jobs-idle';
    if (rest) setHtml(rest.el, esc(J.idleHead(idle)));
    const older = col.cards.get('#older');
    if (older && older.el.className !== 'mar-jobs-idle') older.el.className = 'mar-jobs-idle';
    if (older && today) setHtml(older.el, esc(J.olderHead(jobs.length - today.finished)));
    for (const job of page.rows) {
      const card = col.cards.get(job.id) as Card;
      card.el.style.setProperty('--acc', o.accents[job.steps[0].island]);
      card.el.toggleAttribute('data-failed', job.failed);
      card.open.dataset.job = job.id;
      card.open.dataset.k = `job:${job.id}`;
      setHtml(
        card.open,
        `<span class="mar-jtitle">${esc(job.title)}</span>${who(job)}${tags(job, now)}${chips(job)}<span class="mar-jline">${esc(jobLine(job))}</span><span class="mar-jmeta">${esc(meta(job, now, tz))}</span>`,
      );
      const more = job.waits.length - 1;
      const { main } = actionsOf(job);
      setHtml(
        card.acts,
        job.waits.length
          ? `${action(job.waits[0], job)}${more > 0 ? `<span>${esc(J.alsoWaits(more))}</span>` : ''}`
          : main
            ? mainButton(job, main)
            : '',
      );
      setMore(card.more, job);
      setNote(card.note, noteOf(job));
    }
    col.none.hidden = jobs.length > 0;
    col.more.hidden = page.more === 0;
    if (page.more) col.more.textContent = F.more(page.more);
  };
  const syncBar = (): void => {
    for (const b of el.querySelectorAll<HTMLElement>('[data-sisle]')) {
      const t = b.dataset.sisle as ThemeId | '';
      const on = t ? filters.islands.includes(t) : filters.islands.length === 0;
      b.setAttribute('aria-pressed', String(on));
    }
    for (const b of el.querySelectorAll<HTMLElement>('[data-sort]'))
      b.setAttribute('aria-pressed', String(filters.sort === b.dataset.sort));
    q<HTMLElement>('[data-act="failed"]').setAttribute('aria-pressed', String(filters.failedOnly));
    q<HTMLElement>('[data-act="archived"]').setAttribute('aria-pressed', String(filters.archived));
    // the fold says what it hides
    const hidden =
      Number(filters.failedOnly) +
      Number(filters.archived) +
      Number(filters.sort !== DEFAULT_FILTERS.sort);
    const label = F.filter(hidden);
    if (filterBtn.textContent !== label) filterBtn.textContent = label;
    filterBtn.setAttribute('aria-expanded', String(extraOpen));
    extra.hidden = !extraOpen;
    // project options: rebuilt only when the project set changes (an open select survives)
    const ps = projects();
    const key = JSON.stringify(ps.map((p) => [p.id, p.name]));
    if (key !== projKey) {
      projKey = key;
      projSel.innerHTML = [
        [PROJECT_ALL, F.project.all],
        ...ps.map((p) => [p.id, p.name]),
        [PROJECT_NONE, F.project.none],
      ]
        .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
        .join('');
    }
    if (projSel.value !== filters.project) projSel.value = filters.project;
    if (periodSel.value !== filters.period) periodSel.value = filters.period;
    projSel.classList.toggle('mar-asess-proj-on', filters.project !== PROJECT_ALL);
    periodSel.classList.toggle('mar-asess-proj-on', filters.period !== 'all');
  };
  const renderBoard = (board: Board, now: number, tz: number): void => {
    syncBar();
    for (const c of COLUMNS) renderColumn(c, board[c], now, tz);
    const narrowed = filtersActive(filters) || query.trim() !== '';
    emptyEl.hidden = board.shown > 0;
    colsEl.hidden = board.shown === 0;
    // the archive holds finished jobs only
    colsEl.classList.toggle('mar-jobs-arch', filters.archived);
    if (board.shown === 0)
      setHtml(
        emptyEl,
        narrowed
          ? `${esc(filters.archived ? J.archiveEmpty : F.empty)} · <button class="mar-alink" type="button" data-act="clear" data-k="clear">${esc(F.clear)}</button>`
          : `<b>${esc(J.empty)}</b>${esc(J.emptyHint)}`,
      );
  };

  // ---- one job -----------------------------------------------------------------------------------
  const stepFacts = (s: FleetSession, now: number): string =>
    [
      sessionSpan(s, now),
      ...(isTerminal(s) ? [] : [FLEET_TERM.turns(s.turns)]),
      ...(s.costUsd !== undefined ? [FLEET_TERM.cost(s.costUsd)] : []),
    ].join(' · ');
  const stepBody = (step: JobStep): string => {
    const s = step.session;
    if (!s) {
      const g = step.gate as NonNullable<JobStep['gate']>;
      return `<p class="mar-jtext">${esc(clipWords(tidyPaths(g.prompt), F.promptMax))}</p>`;
    }
    const report = s.report;
    const summary = summaryText(s);
    const term = isTerminal(s);
    const none = term
      ? J.terminalNoSummary
      : step.state === 'done' || step.state === 'error' || step.state === 'stopped'
        ? J.noSummary
        : '';
    const files = report?.files ?? [];
    return [
      // in words, as the row that led here; the raw text under it
      s.status === 'error'
        ? `<p class="mar-jreason">${esc(TODAY.cut(reasonText(s.reason)))}</p>${s.reason ? `<p class="mar-jquiet">${esc(tidyPaths(s.reason))}</p>` : ''}`
        : s.status === 'stopped'
          ? `<p class="mar-jreason">${esc(TODAY.stopped)}</p>`
          : '',
      summary
        ? `<p class="mar-jtext">${esc(summary)}</p>`
        : none
          ? `<p class="mar-jquiet">${esc(none)}</p>`
          : '',
      term && s.lastLine ? `<p class="mar-jquiet">${esc(J.lastTool(s.lastLine))}</p>` : '',
      files.length
        ? `<h5>${esc(J.stepFiles)}</h5><ul class="mar-jfiles">${files.map((f) => `<li>${esc(f)}</li>`).join('')}${report?.moreFiles ? `<li>${esc(J.moreFiles(report.moreFiles))}</li>` : ''}</ul>`
        : '',
      report?.next
        ? `<h5>${esc(J.stepNext)}</h5><p class="mar-jtext mar-jnext">${esc(tidyPaths(report.next))}</p>`
        : '',
      s.web?.opened.length
        ? `<h5>${esc(J.stepOpened)}</h5><ul class="mar-jfiles">${s.web.opened.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>`
        : '',
    ].join('');
  };
  const stepHtml = (step: JobStep, now: number): string => {
    const s = step.session;
    const facts = s ? stepFacts(s, now) : '';
    const head = `<div class="mar-jstep-head">${chip(step)}${s ? `<b>${esc(whoOf(s))}</b>` : ''}<span aria-hidden="true">${esc(stateWord(step))}</span>${facts ? `<span>${esc(facts)}</span>` : ''}</div>`;
    const title = s ? `<p class="mar-jstep-title">${esc(tidyPaths(s.title))}</p>` : '';
    const open = s
      ? `<div class="mar-jstep-acts"><button class="mar-asf" type="button" data-sid="${esc(s.id)}" data-k="open:${esc(s.id)}" aria-label="${esc(`${J.openSession}: ${s.title}`)}">${esc(J.openSession)}</button>${
          o.hasTerminal()
            ? `<button class="mar-asf" type="button" data-term="${esc(s.id)}" data-k="term:${esc(s.id)}" aria-label="${esc(`${J.act.term}: ${s.title}`)}">${esc(J.act.term)}</button>`
            : ''
        }</div>`
      : '';
    return `${head}${title}${stepBody(step)}${open}`;
  };
  const renderJob = (job: Job, now: number, tz: number): void => {
    if (jobTitle.textContent !== job.title) jobTitle.textContent = job.title;
    const facts = [
      relTime(job.startedAt, now, tz),
      worked(job),
      job.totals.costUsd === null ? '' : costText(job.totals),
      job.totals.sessions && !job.terminal ? J.turns(turnsText(job.totals)) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    setHtml(
      jobHead,
      `${who(job)}${tags(job, now)}<span class="mar-jmeta">${esc(facts)}</span>${chips(job)}`,
    );
    setHtml(
      jobWaits,
      job.waits.length
        ? `<h4>${esc(J.waitsHead)}</h4>${job.waits
            .map(
              (it) => `<div class="mar-jwait"><p>${esc(waitText(it))}</p>${action(it, job)}</div>`,
            )
            .join('')}`
        : '',
    );
    const { main } = actionsOf(job);
    // what waits has its button above
    setHtml(jobMain, job.waits.length || !main ? '' : mainButton(job, main));
    // "…" stands beside the job's actions: under a waiting box they are in that box
    const box = jobWaits.querySelector<HTMLElement>('.mar-jwait:last-child');
    if (box && jobActs.parentElement !== box) box.append(jobActs);
    else if (!box && jobActs.nextElementSibling !== jobReply) jobReply.before(jobActs);
    setMore(jobMore, job);
    setNote(jobNote, noteOf(job));
    stepsHead.textContent = J.stepsHead(job.steps.length);
    stepOrder = syncKeyed(
      stepNodes,
      stepOrder,
      job.steps.map((x) => x.key),
      {
        make: () => document.createElement('li'),
        insert: (n, ref) => stepsEl.insertBefore(n, ref),
        drop: (n) => n.remove(),
      },
    );
    for (const step of job.steps) {
      const li = stepNodes.get(step.key) as HTMLLIElement;
      li.style.setProperty('--acc', o.accents[step.island]);
      li.style.setProperty('--depth', String(Math.min(step.depth, 3)));
      setHtml(li, stepHtml(step, now));
    }
  };

  // ---- menu, reply box, form ---------------------------------------------------------------------
  const hostOf = (id: string): HTMLElement | null => {
    if (openId) return openId === id ? jobActs : null;
    for (const c of columns.values()) {
      const card = c.cards.get(id);
      if (card) return card.el;
    }
    return null;
  };
  const renderMenu = (jobs: readonly Job[]): void => {
    const job = menuId ? jobs.find((j) => j.id === menuId) : undefined;
    const items = job ? actionsOf(job).menu : [];
    const host = job && items.length ? hostOf(job.id) : null;
    if (!job || !host) {
      menuId = '';
      menu.el.remove();
      return;
    }
    menu.draw(job.id, job.title, items, sure.id === job.id);
    if (menu.el.parentElement !== host) {
      host.append(menu.el);
      reveal = menu.el;
    }
  };
  const renderReply = (jobs: readonly Job[]): void => {
    const job = replyId ? jobs.find((j) => j.id === replyId) : undefined;
    const to = job && actionsOf(job);
    const offered = !!to && (to.main === 'reply' || to.menu.includes('reply'));
    const target = job ? replyTarget(job) : null;
    const host = job && (openId ? (openId === job.id ? jobReply : null) : hostOf(job.id));
    // a lost bridge keeps what is typed on screen; a job that runs again takes the box away
    if (!job || !target || !host || (!offered && store.connected)) {
      if (!job || (!offered && store.connected)) replyId = replyFor = '';
      reply.el.remove();
      return;
    }
    if (replyFor !== job.id) {
      replyFor = job.id;
      reply.open(job.id, job.title, drafts.text(target.id));
    }
    reply.draw({
      text: drafts.text(target.id),
      sending: drafts.sentAt(target.id) !== null,
      connected: store.connected,
    });
    if (reply.el.parentElement !== host) {
      // the card's last line says why a reply was not taken
      host.insertBefore(reply.el, openId ? null : host.querySelector(':scope>.mar-jnote'));
      reveal = reply.el;
    }
  };
  const redoOf = (job: Job): Redo | null => {
    const s = retryTarget(job);
    if (!s) return null;
    const known = !s.project || projects().some((p) => p.id === s.project);
    const agentKnown = usableAgents(store.studio, s.island).some((a) => a.name === s.agent);
    return {
      island: s.island,
      agent: agentKnown ? s.agent : '',
      agentGone: !agentKnown && s.agent !== 'default',
      project: known ? (s.project ?? '') : '',
      text: s.prompt ?? '',
      noPrompt: s.prompt === undefined,
      projectGone: !known,
    };
  };
  const openRedo = (job: Job): void => {
    const redo = redos.get(job.id) ?? redoOf(job);
    if (!redo) return;
    redos.set(job.id, redo);
    redoId = job.id;
    menuId = '';
    form.open(redo);
  };
  const renderRedo = (): void => {
    const redo = redos.get(redoId);
    form.el.hidden = !redo;
    if (!redo) return;
    listEl.hidden = jobEl.hidden = true;
    const key = boxKey('', redo.island);
    form.draw({
      redo,
      store,
      projects: projects(),
      sending: redoSent?.job === redoId && drafts.sentAt(key) !== null,
      problem: drafts.problem(key),
    });
  };
  /** What the bridge said since: a taken text closes its box, a new job takes the form's place. */
  const settle = (): string => {
    const job = replyId ? build().jobs.find((j) => j.id === replyId) : undefined;
    const to = job ? replyTarget(job) : null;
    const sending = !!to && drafts.sentAt(to.id) !== null;
    const started = drafts.settle(store);
    if (to && sending && drafts.sentAt(to.id) === null && !drafts.problem(to.id))
      replyId = replyFor = '';
    if (!redoSent) return '';
    const key = boxKey('', redoSent.island);
    const id = started.get(key);
    const was = redoSent.job;
    if (id === undefined && drafts.sentAt(key) !== null) return '';
    redoSent = null;
    if (id === undefined) return '';
    redos.delete(was);
    if (redoId !== was) return '';
    redoId = openId = '';
    return store.sessions.get(id)?.requestId ?? '';
  };

  const focusKey = (k: string): boolean => {
    // the board and the open job share keys: only the one on screen can take the focus
    const node = [...el.querySelectorAll<HTMLElement>(`[data-k="${CSS.escape(k)}"]`)].find(
      (n) => !n.closest('[hidden]'),
    );
    node?.focus({ preventScroll: true });
    return !!node;
  };
  const render = (): void => {
    // a removed project must not leave the board filtered to nothing
    const { project } = filters;
    if (
      project !== PROJECT_ALL &&
      project !== PROJECT_NONE &&
      !projects().some((p) => p.id === project)
    )
      filters = { ...filters, project: PROJECT_ALL };
    // a card that changes its column is moved in the DOM, which drops the focus
    const active = document.activeElement as HTMLElement | null;
    const had = active && el.contains(active) ? active.dataset.k : undefined;
    const inForm = !!active && form.el.contains(active);
    const started = settle();
    const { jobs, board, now, tz } = build();
    if (openId === 'done') openId = board.done[0]?.id ?? '';
    const job = openId ? jobs.find((j) => j.id === openId) : undefined;
    // the job left the store (an old terminal session): the board again
    if (!job) openId = '';
    listEl.hidden = !!job;
    jobEl.hidden = !job;
    if (job) renderJob(job, now, tz);
    else renderBoard(board, now, tz);
    renderReply(jobs);
    renderMenu(jobs);
    if (wantRedo) {
      const want = jobs.find((j) => j.id === wantRedo);
      if (want) {
        wantRedo = '';
        openRedo(want);
      }
    }
    renderRedo();
    if (reveal && reveal.offsetParent) {
      reveal.scrollIntoView({ block: 'nearest' });
      reveal = null;
    }
    if (inForm && started && home) home.leave(started);
    else if (inForm && started && !o.capture) focusKey(`job:${started}`);
    else if (had && (document.activeElement !== active || !active?.isConnected)) {
      if (focusKey(had)) return;
      // its button is gone with what it did: the job's card or its title, never another button
      const id =
        active?.dataset.id ??
        active?.closest('li')?.querySelector<HTMLElement>('[data-job]')?.dataset.job;
      if (id && !focusKey(`job:${id}`) && openId === id) jobTitle.focus({ preventScroll: true });
    }
  };

  const resetPages = (): void => {
    for (const c of columns.values()) {
      c.pages = 1;
      (c.list.parentElement as HTMLElement).scrollTop = 0;
    }
    colsEl.scrollTop = 0;
  };
  const showJob = (id: string): void => {
    sure.clear();
    openId = id;
    menuId = replyId = replyFor = redoId = '';
    for (const n of stepNodes.values()) n.remove();
    stepNodes.clear();
    stepOrder = [];
    jobEl.scrollTop = 0;
    render();
    if (openId && !o.capture) jobTitle.focus({ preventScroll: true });
  };
  const focusOn = (k: string): void => {
    if (!o.capture) focusKey(k);
  };
  const closeMenu = (): void => {
    const id = menuId;
    if (!id) return;
    menuId = '';
    render();
    focusOn(`more:${id}`);
  };
  const closeReply = (): void => {
    const id = replyId;
    replyId = replyFor = '';
    render();
    focusOn(`more:${id}`);
  };
  const closeRedo = (): void => {
    const id = redoId;
    redoId = '';
    if (home && !openId) return home.leave(id);
    render();
    focusOn(openId ? `more:${id}` : `job:${id}`);
  };
  /** "Vazgeç", Esc or the lapse: "Durdur" again, with the keyboard back on it. */
  const fallBack = (id: string): void => {
    const on = document.activeElement as HTMLElement | null;
    const k = on && el.contains(on) ? (on.dataset.k ?? '') : '';
    render();
    if (/^(menu|do:.*):(keep|stop)$/.test(k))
      focusOn(menuId === id ? 'menu:stop' : `do:${id}:stop`);
  };
  const keepGoing = (): void => {
    const id = sure.id;
    sure.clear();
    fallBack(id);
  };
  const back = (): boolean => {
    if (sure.id) keepGoing();
    else if (menuId) closeMenu();
    else if (redoId) closeRedo();
    else if (replyId) closeReply();
    else return leaveJob();
    return true;
  };
  const leaveJob = (): boolean => {
    if (!openId) return false;
    const id = openId;
    openId = '';
    if (home) {
      home.leave(id);
      return true;
    }
    render();
    if (!o.capture) focusKey(`job:${id}`);
    return true;
  };

  const sendReply = (): void => {
    const job = build().jobs.find((j) => j.id === replyId);
    const to = job && replyTarget(job);
    if (!job || !to || drafts.sentAt(to.id) !== null || !drafts.text(to.id).trim()) return;
    unsent = '';
    if (!drafts.submit(store, to.id, null, o.now())) unsent = job.id;
    render();
  };
  const startRedo = (): void => {
    const redo = redos.get(redoId);
    if (!redo || redoSent || !redo.text.trim() || !store.connected) return;
    const key = boxKey('', redo.island);
    drafts.set(key, redo.text);
    redoSent = { job: redoId, island: redo.island };
    // the mock answers inside `submit`, and that render settles it
    if (!drafts.submit(store, '', redo.island, o.now(), redo.agent, redo.project)) redoSent = null;
    render();
  };
  const run = (act: JobAct, job: Job): void => {
    // cards move while jobs run: the first press only asks, on the job it was meant for
    if (act === 'stop') {
      if (!sure.press(job.id)) {
        render();
        // on "Vazgeç", as in every other question
        return focusOn(menuId === job.id ? 'menu:keep' : `do:${job.id}:keep`);
      }
    } else sure.clear();
    const fromMenu = menuId === job.id;
    menuId = '';
    unsent = '';
    // a new command: what the last one said goes
    for (const x of job.steps)
      if (x.session && drafts.problem(x.session.id))
        drafts.set(x.session.id, drafts.text(x.session.id));
    if (act === 'route') return o.openChat(job.route?.chat ?? '');
    if (act === 'decide') {
      const it = job.waits[0];
      return it?.kind === 'gate' ? o.openGate(it.gate.id) : undefined;
    }
    if (act === 'ask') {
      const it = job.waits[0];
      return it?.kind === 'ask' ? o.openSession(it.session.id) : undefined;
    }
    if (act === 'term') {
      const s = termTarget(job);
      render();
      if (s) o.openTerminal(s.id);
      return;
    }
    if (act === 'retry') {
      openRedo(job);
      render();
      if (!o.capture) form.title.focus({ preventScroll: true });
      return;
    }
    if (act === 'reply') {
      replyId = job.id;
      replyFor = '';
      render();
      if (!o.capture) reply.field.focus();
      return;
    }
    if (act === 'stop') {
      for (const id of stopTargets(job)) if (!drafts.stop(store, id)) unsent = job.id;
    } else {
      const m = marks.get();
      marks.put(
        act === 'pin' || act === 'unpin'
          ? setMark(m, 'pins', job.id, act === 'pin')
          : setMark(m, 'archive', job.id, act === 'archive'),
      );
    }
    render();
    if (!fromMenu || o.capture || focusKey(`more:${job.id}`)) return;
    // the card left its column (archived): the column's head, not another card's button
    columns.get(job.column)?.head.focus({ preventScroll: true });
  };

  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    const d = b.dataset;
    // the second click of a double click lands on whatever the first one brought up
    if (e.detail > 1 && (d.gate || d.sid || d.job || d.do || d.chat || d.more || d.term)) return;
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (d.more) {
      if (menuId === d.more) return closeMenu();
      menuId = d.more;
      render();
      if (!o.capture) menu.focus('first');
      return;
    }
    if (d.do === 'keep') return keepGoing();
    if (d.do) {
      const job = build().jobs.find((j) => j.id === d.id);
      // the state may be ahead of the screen: only what is still offered
      const to = job && actionsOf(job);
      if (job && to && (to.main === d.do || to.menu.includes(d.do as JobAct)))
        return run(d.do as JobAct, job);
      return render();
    }
    if (d.chat) return o.openChat(d.chat);
    if (d.act === 'reply-send') return sendReply();
    if (d.act === 'reply-cancel') return closeReply();
    if (d.act === 'redo-go') return startRedo();
    if (d.act === 'redo-cancel') return closeRedo();
    if (d.gate) return o.openGate(d.gate);
    if (d.sid) return o.openSession(d.sid);
    if (d.term) return o.openTerminal(d.term);
    if (d.job) return showJob(d.job);
    if (d.page) {
      (columns.get(d.page as JobColumn) as Column).pages++;
      return render();
    }
    if (d.act === 'back') return redoId ? closeRedo() : void leaveJob();
    if (d.act === 'filter') {
      extraOpen = !extraOpen;
      return render();
    }
    if (d.sort) filters = { ...filters, sort: d.sort as JobFilters['sort'] };
    else if (d.sisle !== undefined) {
      const isle = d.sisle as ThemeId | '';
      const cur = filters.islands;
      filters = {
        ...filters,
        islands: !isle
          ? []
          : cur.includes(isle)
            ? cur.filter((x) => x !== isle)
            : THEME_IDS.filter((x) => x === isle || cur.includes(x)),
      };
    } else if (d.act === 'failed') filters = { ...filters, failedOnly: !filters.failedOnly };
    else if (d.act === 'archived') filters = { ...filters, archived: !filters.archived };
    else if (d.act === 'clear') {
      filters = { ...DEFAULT_FILTERS, sort: filters.sort };
      query = '';
      onQuery();
    } else return;
    resetPages();
    render();
  };
  const onInput = (e: Event): void => {
    const t = e.target as HTMLElement;
    if (t === reply.field) {
      const job = build().jobs.find((j) => j.id === replyId);
      const to = job && replyTarget(job);
      if (!to) return;
      drafts.set(to.id, reply.field.value);
      unsent = '';
      render();
    } else if (t.dataset.redo) editRedo();
  };
  const editRedo = (): void => {
    const redo = redos.get(redoId);
    if (!redo) return;
    const was = redo.island;
    form.read(redo);
    // another island has other agents
    if (redo.island !== was) redo.agent = '';
    const key = boxKey('', redo.island);
    if (drafts.problem(key)) drafts.set(key, redo.text);
    render();
  };
  const onChange = (e: Event): void => {
    const s = e.target as HTMLSelectElement;
    if (s.dataset.redo) return editRedo();
    if (s.dataset.sel === 'project') filters = { ...filters, project: s.value };
    else if (s.dataset.sel === 'period')
      filters = { ...filters, period: s.value as JobFilters['period'] };
    else return;
    resetPages();
    render();
  };
  /** A held key must not walk on into what comes up next. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) return e.preventDefault();
    const t = e.target as HTMLElement;
    if (t === reply.field) {
      // Enter sends, as in the session view; with Shift it breaks the line
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendReply();
      }
    } else if (menu.el.contains(t)) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu();
      } else if (e.key === 'Tab') closeMenu();
      else menu.move(e);
    } else if (t.dataset.more && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      menuId = t.dataset.more;
      render();
      menu.focus(e.key === 'ArrowDown' ? 'first' : 'last');
    }
  };
  /** A press anywhere else closes the menu; the focus goes where the press was. */
  const onOutside = (e: PointerEvent): void => {
    const t = e.target as HTMLElement;
    // a button answers for itself: a redraw now could take it away before its click
    if (sure.id && !t.closest?.('button')) {
      sure.clear();
      render();
    }
    if (!menuId || menu.el.contains(t) || t.closest?.(`[data-more="${CSS.escape(menuId)}"]`))
      return;
    menuId = '';
    menu.el.remove();
    for (const b of el.querySelectorAll('.mar-jmore')) b.setAttribute('aria-expanded', 'false');
  };

  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('keydown', onKey);
  el.addEventListener('input', onInput);
  document.addEventListener('pointerdown', onOutside, true);
  return {
    el,
    render,
    count() {
      const { board } = build();
      return F.tabCount(board.shown, board.total, filtersActive(filters) || query.trim() !== '');
    },
    get query() {
      return query;
    },
    set query(text) {
      query = text;
      openId = menuId = redoId = wantRedo = '';
      resetPages();
    },
    open(id) {
      openId = id;
      // a form left open over another job
      menuId = redoId = wantRedo = '';
      jobEl.scrollTop = 0;
    },
    show(what, arg) {
      openId = menuId = replyId = replyFor = redoId = '';
      if (what === 'menu') menuId = arg;
      else if (what === 'cevap') replyId = arg;
      else if (what === 'tekrar') wantRedo = arg;
      else if (o.capture) {
        // a shot's marks; a link never writes into the user's own
        const kind = what === 'sabit' ? 'pins' : 'archive';
        let m = marks.get();
        for (const id of arg.split('~')) m = setMark(m, kind, id, true);
        marks.put(m);
        filters = { ...filters, archived: what === 'arsiv' };
      }
    },
    back,
    get covering() {
      return openId !== '' || redoId !== '';
    },
    get home() {
      return home;
    },
    set home(to) {
      if (to === home) return;
      home = to;
      for (const b of el.querySelectorAll<HTMLElement>('.mar-job-back')) {
        b.textContent = `‹ ${to?.back ?? J.back}`;
        b.setAttribute('aria-label', to?.backLabel ?? J.backLabel);
      }
    },
    archived: () => new Set(marks.get().archive),
    dispose() {
      sure.clear();
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('input', onInput);
      document.removeEventListener('pointerdown', onOutside, true);
      el.remove();
    },
  };
}
