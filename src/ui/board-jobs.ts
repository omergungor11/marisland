import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { JOBS as J, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { sinceText, type InboxItem } from '../fleet/inbox.ts';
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
} from '../fleet/jobs.ts';
import type { FleetProject, FleetSession } from '../fleet/protocol.ts';
import { costText, turnsText, workText } from '../fleet/report.ts';
import { clipWords, tidyPaths } from '../fleet/report-text.ts';
import {
  formatDuration,
  glyphSvg,
  sessionDuration,
  syncKeyed,
  terminalMark,
} from '../fleet/rows.ts';
import { pageOf, relTime } from '../fleet/sessions.ts';
import { longRunning } from '../fleet/stats.ts';
import { isTerminal, stateGlyph, whoOf } from '../fleet/state.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';

const F = ADMIN.sessions;
const ST = ADMIN.stats;
const LONG = { runMs: ST.longRunMs, openMs: ST.longOpenMs };
const COLUMNS = ['waiting', 'running', 'done'] as const satisfies readonly JobColumn[];

/**
 * İşler tab (TASK-744, D-221; layout A of the Phase 7 study): jobs on a board of three columns
 * ("Seni bekliyor", "Çalışıyor", "Bitti"), one list on a narrow card. A card opens the job: every
 * step with what its report says, and from there the session view.
 *
 * No answer is sent from here. "Karar ver" opens the hand-off's card in the inbox, so an approval
 * keeps its one guarded place (D-209).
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
  /** Leave the open job; false when the board is on screen already. */
  back(): boolean;
  dispose(): void;
}

interface Card {
  el: HTMLLIElement;
  open: HTMLButtonElement;
  acts: HTMLElement;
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

export function createJobsTab(
  o: BoardContext,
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
      </div>
      <p class="mar-jobs-empty" hidden></p>
      <div class="mar-jobs-cols">${COLUMNS.map(
        (c) =>
          `<section class="mar-jobs-col" data-col="${c}" aria-labelledby="mar-jobs-h-${c}"><h3 id="mar-jobs-h-${c}"></h3><div class="mar-jobs-scroll"><ul></ul><p class="mar-jobs-none" hidden>${esc(J.none[c])}</p><button class="mar-abtn mar-jobs-page" type="button" data-page="${c}" hidden></button></div></section>`,
      ).join('')}</div>
    </div>
    <div class="mar-job" hidden>
      <button class="mar-asf mar-job-back" type="button" data-act="back" aria-label="${esc(J.backLabel)}">‹ ${esc(J.back)}</button>
      <h3 class="mar-job-title" tabindex="-1"></h3>
      <div class="mar-job-head"></div>
      <div class="mar-job-waits"></div>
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

  const projectName = (id: string): string => projects().find((p) => p.id === id)?.name ?? id;
  const build = (): { jobs: Job[]; board: Board; now: number; tz: number } => {
    const now = o.now();
    const tz = o.tzMin(now);
    const jobs = buildJobs(store, now);
    const board = boardOf(jobs, {
      filters,
      query,
      now,
      tzMin: tz,
      islandName: o.islandName,
      projectName,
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
  const meta = (job: Job, now: number, tz: number): string => {
    if (job.column === 'waiting') return sinceText(job.waits[0].since, now);
    const count = job.steps.length > 1 ? J.steps(stepsDone(job), job.steps.length) : '';
    if (job.column === 'running')
      return [job.idle ? relTime(job.updatedAt, now, tz) : workText(job.totals.workMs), count]
        .filter(Boolean)
        .join(' · ');
    const files = job.files.length + job.moreFiles;
    return [
      relTime(job.endedAt ?? job.updatedAt, now, tz),
      workText(job.totals.workMs),
      job.totals.costUsd === null ? '' : costText(job.totals),
      files ? J.files(files) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
  /** The button a waiting item brings: the inbox card of a hand-off, the session of a question. */
  const action = (it: InboxItem, title: string): string => {
    const [attr, label] =
      it.kind === 'gate'
        ? [`data-gate="${esc(it.gate.id)}"`, J.decide]
        : [`data-sid="${esc(it.session.id)}"`, J.seeAsk];
    return `<button class="mar-jact" type="button" data-k="act:${esc(it.id)}" ${attr} aria-label="${esc(`${label}: ${title}`)}">${esc(label)}</button>`;
  };

  // ---- board -------------------------------------------------------------------------------------
  const makeCard = (): Card => {
    const li = document.createElement('li');
    li.className = 'mar-jcard';
    li.innerHTML =
      '<button class="mar-jcard-open" type="button"></button><div class="mar-jcard-acts"></div>';
    return {
      el: li,
      open: li.firstElementChild as HTMLButtonElement,
      acts: li.lastElementChild as HTMLElement,
    };
  };
  const renderColumn = (c: JobColumn, jobs: Job[], now: number, tz: number): void => {
    const col = columns.get(c) as Column;
    const page = pageOf(jobs, col.pages, F.pageSize);
    const failed = c === 'done' ? jobs.filter((j) => j.failed).length : 0;
    const idle = jobs.filter((j) => j.idle).length;
    setHtml(
      col.head,
      `${esc(J.columns[c])} <em>${jobs.length - idle}</em>${failed ? `<em class="mar-jobs-bad">${esc(J.failedCount(failed))}</em>` : ''}`,
    );
    // the open terminals stand under a line of their own, inside the running column
    const keys = page.rows.map((j) => j.id);
    const firstIdle = page.rows.findIndex((j) => j.idle);
    if (firstIdle >= 0) keys.splice(firstIdle, 0, '#idle');
    col.order = syncKeyed(col.cards, col.order, keys, {
      make: makeCard,
      insert: (n, ref) => col.list.insertBefore(n.el, ref ? ref.el : null),
      drop: (n) => n.el.remove(),
    });
    const rest = col.cards.get('#idle');
    if (rest && rest.el.className !== 'mar-jobs-idle') rest.el.className = 'mar-jobs-idle';
    if (rest) setHtml(rest.el, esc(J.idleHead(idle)));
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
      setHtml(
        card.acts,
        job.waits.length
          ? `${action(job.waits[0], job.title)}${more > 0 ? `<span>${esc(J.alsoWaits(more))}</span>` : ''}`
          : '',
      );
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
    // the fold says what it hides
    const hidden = Number(filters.failedOnly) + Number(filters.sort !== DEFAULT_FILTERS.sort);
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
    if (board.shown === 0)
      setHtml(
        emptyEl,
        narrowed
          ? `${esc(F.empty)} · <button class="mar-alink" type="button" data-act="clear" data-k="clear">${esc(F.clear)}</button>`
          : `<b>${esc(J.empty)}</b>${esc(J.emptyHint)}`,
      );
  };

  // ---- one job -----------------------------------------------------------------------------------
  const stepFacts = (s: FleetSession, now: number): string =>
    [
      sessionDuration(s, now),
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
      s.status === 'error' || s.status === 'stopped'
        ? `<p class="mar-jreason">${esc(tidyPaths(s.reason ?? ''))}</p>`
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
      ? `<button class="mar-asf" type="button" data-sid="${esc(s.id)}" data-k="open:${esc(s.id)}" aria-label="${esc(`${J.openSession}: ${s.title}`)}">${esc(J.openSession)}</button>`
      : '';
    return `${head}${title}${stepBody(step)}${open}`;
  };
  const renderJob = (job: Job, now: number, tz: number): void => {
    if (jobTitle.textContent !== job.title) jobTitle.textContent = job.title;
    const facts = [
      relTime(job.startedAt, now, tz),
      workText(job.totals.workMs),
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
              (it) =>
                `<div class="mar-jwait"><p>${esc(waitText(it))}</p>${action(it, job.title)}</div>`,
            )
            .join('')}`
        : '',
    );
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

  const focusKey = (k: string): boolean => {
    const node = el.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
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
    const { jobs, board, now, tz } = build();
    if (openId === 'done') openId = board.done[0]?.id ?? '';
    const job = openId ? jobs.find((j) => j.id === openId) : undefined;
    // the job left the store (an old terminal session): the board again
    if (!job) openId = '';
    listEl.hidden = !!job;
    jobEl.hidden = !job;
    if (job) renderJob(job, now, tz);
    else renderBoard(board, now, tz);
    if (had && document.activeElement !== active && !focusKey(had)) {
      // its button is gone with the question it answered: the job's card stays
      const id = active?.closest('li')?.querySelector<HTMLElement>('[data-job]')?.dataset.job;
      if (id) focusKey(`job:${id}`);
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
    openId = id;
    for (const n of stepNodes.values()) n.remove();
    stepNodes.clear();
    stepOrder = [];
    jobEl.scrollTop = 0;
    render();
    if (openId && !o.capture) jobTitle.focus({ preventScroll: true });
  };
  const back = (): boolean => {
    if (!openId) return false;
    const id = openId;
    openId = '';
    render();
    if (!o.capture) focusKey(`job:${id}`);
    return true;
  };

  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    const d = b.dataset;
    // the second click of a double click lands on whatever the first one brought up
    if (e.detail > 1 && (d.gate || d.sid || d.job)) return;
    if (d.gate) return o.openGate(d.gate);
    if (d.sid) return o.openSession(d.sid);
    if (d.job) return showJob(d.job);
    if (d.page) {
      (columns.get(d.page as JobColumn) as Column).pages++;
      return render();
    }
    if (d.act === 'back') return void back();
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
    else if (d.act === 'clear') {
      filters = { ...DEFAULT_FILTERS, sort: filters.sort };
      query = '';
      onQuery();
    } else return;
    resetPages();
    render();
  };
  const onChange = (e: Event): void => {
    const s = e.target as HTMLSelectElement;
    if (s.dataset.sel === 'project') filters = { ...filters, project: s.value };
    else if (s.dataset.sel === 'period')
      filters = { ...filters, period: s.value as JobFilters['period'] };
    else return;
    resetPages();
    render();
  };
  /** A held key must not walk on into what comes up next. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };

  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('keydown', onKey);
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
      openId = '';
      resetPages();
    },
    open(id) {
      openId = id;
    },
    back,
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
