import { CONTINUE } from '../content/continue.ts';
import { ADMIN } from '../content/fleet.ts';
import { TODAY } from '../content/inbox.ts';
import { JOBS as J } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { boxKey, createDrafts } from '../fleet/composer.ts';
import { groupOfJob } from '../fleet/counts.ts';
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
import { filterWords } from '../fleet/job-view.ts';
import {
  boardOf,
  buildJobs,
  DEFAULT_FILTERS,
  filtersActive,
  PROJECT_ALL,
  PROJECT_NONE,
  type Board,
  type Job,
  type JobColumn,
  type JobFilters,
  type JobWait,
} from '../fleet/jobs.ts';
import type { KbTreeResponse } from '../fleet/kb.ts';
import type { FleetProject } from '../fleet/protocol.ts';
import { syncKeyed } from '../fleet/rows.ts';
import { pageOf } from '../fleet/sessions.ts';
import { dayStart } from '../fleet/stats.ts';
import { usableAgents } from '../fleet/studio-view.ts';
import { createSure } from '../fleet/sure.ts';
import { jobRow } from '../fleet/today.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { guardSwap, put, setHtml } from './dom.ts';
import { createJobMenu, createRedoForm, createReplyBox, type Redo } from './job-controls.ts';
import { createJobFile } from './job-file.ts';
import { createJobPage } from './job-page.ts';
import { escHtml as esc } from './md.ts';
import { drawJobRow, makeJobRow, type JobRowEl } from './today.ts';

const F = ADMIN.sessions;
const W = J.filter;
const COLUMNS = ['waiting', 'running', 'done'] as const satisfies readonly JobColumn[];

/** Deep links of the tab besides "open this job" (`admin=sessionlar:@…`, `board.ts`). */
export type JobsShow = 'menu' | 'cevap' | 'tekrar' | 'sabit' | 'arsiv' | 'suz' | 'ayrinti';

/**
 * İşler (TASK-744, D-221; the look of Phase 8 since TASK-759): the jobs in three groups under each
 * other, in the rows of Bugün. A row opens the job (`job-page.ts`); its "…" has every action, and what
 * waits or broke off has its first one as a button. Search and "Süz" stand in the panel's bar.
 *
 * "Cevapla" opens the hand-off's card in the inbox, so an approval keeps its one guarded place (D-209);
 * of a terminal job it opens the page, where the job is answered (TASK-763).
 *
 * TASK-745: go on, stop, try again, pin and archive, by state (`fleet/job-actions.ts`). Nothing that
 * spends quota starts from one press: a text is typed first, "try again" only fills a form.
 */
export interface JobsTab {
  el: HTMLElement;
  /** The search field and "Süz": the board shows them in its bar, over the list only. */
  tools: HTMLElement;
  render(): void;
  /** Search text; setting it shows the list. */
  query: string;
  /** Deep link: open this job (`done`: the first of the finished ones). */
  open(id: string): void;
  /** Deep link: a job's menu, reply box, form or technical fold, or "Süz"; marks (capture only), ids joined by `~`. */
  show(what: JobsShow, arg: string): void;
  /** Close what is open (menu, reply box, form, file, job); false when the list is on screen already. */
  back(): boolean;
  /** TASK-757: a job or its form is open, so the list is covered. */
  readonly covering: boolean;
  /** Who shows an open job: null the list of İşler, else the page it was opened from. */
  home: JobsHome | null;
  /** Jobs put away by the user. */
  archived(): ReadonlySet<string>;
  /** Everything a job asked for is on screen (capture). */
  settled(): Promise<void>;
  dispose(): void;
}

/** A page besides İşler that opens a job (TASK-757): its name on the way back, and that way. */
export interface JobsHome {
  back: string;
  backLabel: string;
  /** The open job is closed; `id`: the job to stand on. */
  leave(id: string): void;
}

interface Card extends JobRowEl {
  more: HTMLButtonElement;
  note: HTMLElement;
}

interface Column {
  el: HTMLElement;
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
  o: BoardContext & {
    openChat(id: string): void;
    iconFor(theme: ThemeId): string;
    /** "Yeni iş ver". */
    give(): void;
  },
  projects: () => FleetProject[],
): JobsTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-jobs';
  const chips = (label: string, cls: string, items: string): string =>
    `<div class="mar-jf-row ${cls}" role="group" aria-label="${esc(label)}"><span aria-hidden="true">${esc(label)}</span><div>${items}</div></div>`;
  const chip = (attr: string, value: string, label: string, disc = ''): string =>
    `<button type="button" ${attr}="${value}" aria-pressed="false">${disc}${esc(label)}</button>`;
  el.innerHTML = `
    <div class="mar-td mar-jobs-list">
      <div class="mar-jf" id="mar-jf" hidden>
        ${chips(
          W.islands,
          'mar-jf-isles',
          THEME_IDS.map((t) =>
            chip(
              'data-sisle',
              t,
              THEMES[t].displayName,
              `<i style="background:${o.accents[t]}" aria-hidden="true"></i>`,
            ),
          ).join(''),
        )}
        <label class="mar-jf-row"><span>${esc(W.project)}</span><select data-sel="project"></select></label>
        ${chips(W.period, '', F.period.map(([v, l]) => chip('data-period', v, l)).join(''))}
        ${chips(W.show, '', chip('data-act', 'failed', W.failed) + chip('data-act', 'archived', W.archived))}
        ${chips(W.sort, '', F.sort.map(([id]) => chip('data-sort', id, W.sorts[id])).join(''))}
      </div>
      <p class="mar-jf-now" role="status" hidden><span></span> <button class="mar-td-all" type="button" data-act="clear" data-k="clear">${esc(W.clear)}</button></p>
      <p class="mar-td-link" role="status" hidden></p>
      <section class="mar-td-first mar-jobs-empty" hidden></section>
      <div class="mar-td-cols mar-jobs-cols">${COLUMNS.map(
        (c) =>
          `<section data-col="${c}" aria-labelledby="mar-jobs-h-${c}"><h3 id="mar-jobs-h-${c}" tabindex="-1"></h3><p class="mar-td-none" hidden>${esc(J.none[c])}</p><ul></ul><button class="mar-td-all mar-jobs-page" type="button" data-page="${c}" hidden></button></section>`,
      ).join('')}</div>
    </div>`;
  const tools = document.createElement('div');
  tools.className = 'mar-jobs-tools';
  tools.innerHTML = `<input class="mar-jobs-q" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(W.search)}" aria-label="${esc(W.search)}"><button class="mar-jobs-filter" type="button" data-act="filter" aria-expanded="false" aria-controls="mar-jf">${esc(W.button)}</button>`;
  const [searchEl, filterBtn] = tools.children as unknown as [HTMLInputElement, HTMLButtonElement];
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const listEl = q<HTMLElement>('.mar-jobs-list');
  const extra = q<HTMLElement>('.mar-jf');
  const nowEl = q<HTMLElement>('.mar-jf-now');
  const linkEl = q<HTMLElement>('.mar-td-link');
  const emptyEl = q<HTMLElement>('.mar-jobs-empty');
  const colsEl = q<HTMLElement>('.mar-jobs-cols');
  const projSel = q<HTMLSelectElement>('[data-sel="project"]');
  const menu = createJobMenu();
  const reply = createReplyBox();
  const form = createRedoForm();
  form.el.hidden = true;

  const columns = new Map<JobColumn, Column>(
    COLUMNS.map((c) => {
      const s = q<HTMLElement>(`[data-col="${c}"]`);
      return [
        c,
        {
          el: s,
          head: s.querySelector('h3') as HTMLElement,
          list: s.querySelector('ul') as HTMLUListElement,
          none: s.querySelector('.mar-td-none') as HTMLElement,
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
  /**
   * On the whole page: a press here can bring up Bugün, the timeline or the session view, and the
   * second half of a double click must do nothing there either.
   */
  const guard = guardSwap(document.body);
  let screen = '';
  /** The files the panel can show, asked for once per opened job that names one. */
  let tree: KbTreeResponse | null = null;
  let treeFor = '';
  const loads = new Set<Promise<unknown>>();
  const track = (p: Promise<unknown>): void => {
    loads.add(p);
    void p.finally(() => loads.delete(p));
  };
  const loadTree = (job: Job): void => {
    if (!o.kb || !store.connected || treeFor === job.id || !job.files.length) return;
    treeFor = job.id;
    track(
      o.kb.tree().then(
        (t) => {
          tree = t;
          if (o.active()) render();
        },
        // without an answer the paths can still be copied
        () => {
          tree ??= { sources: [], files: [] };
          if (o.active()) render();
        },
      ),
    );
  };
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
  const button = (job: Job, key: string, attr: string, label: string, tone = ''): string =>
    `<button class="mar-jact" type="button" data-id="${esc(job.id)}" data-k="${esc(key)}" ${attr}${tone ? ` data-tone="${tone}"` : ''} aria-label="${esc(`${label}: ${job.title}`)}">${esc(label)}</button>`;
  /** Where a waiting item leads: the inbox card, the job's page, the route's conversation. */
  const leadOf = (it: JobWait): { key: 'gate' | 'job' | 'chat'; to: string; label: string } =>
    it.kind === 'gate'
      ? { key: 'gate', to: it.gate.id, label: J.decide }
      : it.kind === 'ask'
        ? { key: 'job', to: it.session.requestId, label: J.decide }
        : { key: 'chat', to: it.run.chat, label: J.act.route };
  const action = (it: JobWait, job: Job, first: boolean): string => {
    const { key, to, label } = leadOf(it);
    return button(job, `act:${it.id}`, `data-${key}="${esc(to)}"`, label, first ? '' : 'quiet');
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
  const makeCard = (id: string): Card => {
    const row = makeJobRow(id);
    const more = document.createElement('button');
    more.className = 'mar-jmore';
    more.type = 'button';
    more.textContent = J.more;
    more.setAttribute('aria-haspopup', 'menu');
    row.open.after(more);
    const note = document.createElement('p');
    note.className = 'mar-jnote';
    note.setAttribute('role', 'status');
    row.li.append(note);
    return { ...row, more, note };
  };
  /** The one thing a row offers beside opening it: the answer, or the next try. */
  const setAct = (b: HTMLButtonElement, job: Job): void => {
    const lead = job.waits.length ? leadOf(job.waits[0]) : null;
    const main = lead ? null : actionsOf(job).main;
    // "Devam et" spends quota: its page says so first
    const more = main === 'more';
    b.hidden = !lead && !more && !(job.failed && main === 'retry');
    if (b.hidden) return;
    const label = lead?.label ?? (more ? J.act.more : J.act.retry);
    for (const k of ['gate', 'job', 'chat', 'do']) delete b.dataset[k];
    if (lead) b.dataset[lead.key] = lead.to;
    else if (more) b.dataset.job = job.id;
    else b.dataset.do = 'retry';
    b.dataset.id = job.id;
    b.dataset.k = `row:${job.id}`;
    put(b, label);
    b.setAttribute('aria-label', `${label}: ${job.title}`);
  };
  const setMore = (b: HTMLButtonElement, job: Job): void => {
    b.dataset.more = job.id;
    b.dataset.id = job.id;
    b.dataset.k = `more:${job.id}`;
    b.setAttribute('aria-label', J.moreLabel(job.title));
    b.setAttribute('aria-expanded', String(menuId === job.id));
  };
  const renderColumn = (
    c: JobColumn,
    list: Job[],
    now: number,
    tz: number,
    bare: boolean,
  ): void => {
    const col = columns.get(c) as Column;
    // today's finished first, whatever the sort or a pin says
    const day = dayStart(now, tz);
    const old = (j: Job): number =>
      Number(c === 'done' && !filters.archived && groupOfJob(j, day) === null);
    const jobs = [...list].sort((a, b) => old(a) - old(b));
    const page = pageOf(jobs, col.pages, F.pageSize);
    const idle = jobs.filter((j) => j.idle).length;
    const older = jobs.filter((j) => old(j)).length;
    const n = jobs.length - idle - older;
    put(col.head, `${c === 'done' && filters.archived ? W.archived : J.columns[c]} · ${n}`);
    // the open terminals and the older ones stand under a line of their own, not in the number
    const keys = page.rows.map((j) => j.id);
    const firstIdle = page.rows.findIndex((j) => j.idle);
    if (firstIdle >= 0) keys.splice(firstIdle, 0, '#idle');
    const firstOld = page.rows.findIndex((j) => old(j));
    if (firstOld >= 0) keys.splice(firstOld, 0, '#older');
    col.order = syncKeyed(col.cards, col.order, keys, {
      make: makeCard,
      insert: (x, ref) => col.list.insertBefore(x.li, ref ? ref.li : null),
      drop: (x) => x.li.remove(),
    });
    for (const [key, text] of [
      ['#idle', J.idleHead(idle)],
      ['#older', J.olderHead(older)],
    ] as const) {
      const sub = col.cards.get(key);
      if (!sub) continue;
      sub.li.className = 'mar-jobs-sub';
      setHtml(sub.li, `<h4>${esc(text)}</h4>`);
    }
    for (const job of page.rows) {
      const card = col.cards.get(job.id) as Card;
      drawJobRow(
        o,
        card,
        jobRow(job, now, tz, store.connected),
        marked.pins.includes(job.id) ? J.pinnedTag : '',
      );
      setAct(card.act, job);
      setMore(card.more, job);
      put(card.note, noteOf(job));
    }
    // while something narrows the list, an empty group is no news
    col.el.hidden = bare && !jobs.length;
    col.none.hidden = n > 0;
    col.more.hidden = page.more === 0;
    if (page.more) put(col.more, F.more(page.more));
  };
  const syncBar = (): void => {
    const press = (sel: string, on: (b: HTMLElement) => boolean): void => {
      for (const b of extra.querySelectorAll<HTMLElement>(sel))
        b.setAttribute('aria-pressed', String(on(b)));
    };
    press('[data-sisle]', (b) => filters.islands.includes(b.dataset.sisle as ThemeId));
    press('[data-period]', (b) => filters.period === b.dataset.period);
    press('[data-sort]', (b) => filters.sort === b.dataset.sort);
    press('[data-act="failed"]', () => filters.failedOnly);
    press('[data-act="archived"]', () => filters.archived);
    filterBtn.setAttribute('aria-expanded', String(extraOpen));
    extra.hidden = !extraOpen;
    if (searchEl.value !== query) searchEl.value = query;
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
    const words = filterWords(filters, query, projectName);
    nowEl.hidden = !words;
    put(nowEl.firstElementChild as HTMLElement, words ? W.active(words) : '');
  };
  const renderBoard = (board: Board, now: number, tz: number): void => {
    syncBar();
    // without a word from a bridge nothing is known: no "no jobs"
    const link = store.connected ? '' : store.ready ? TODAY.link.lost : TODAY.link.none;
    linkEl.hidden = !link;
    setHtml(linkEl, esc(link).replace(/`(.+?)`/g, '<code>$1</code>'));
    const known = store.connected || store.ready;
    const narrowed = filtersActive(filters) || query.trim() !== '';
    for (const c of COLUMNS) renderColumn(c, board[c], now, tz, narrowed);
    emptyEl.hidden = !known || board.shown > 0;
    colsEl.hidden = !known || board.shown === 0;
    if (emptyEl.hidden) return;
    const [title, hint, act, label] = !narrowed
      ? [J.empty, J.emptyHint, 'give', TODAY.give]
      : filters.archived && !marked.archive.length
        ? [W.archiveEmpty, W.archiveHint, 'clear', W.clear]
        : [W.nothing, W.nothingHint, 'clear', W.clear];
    setHtml(
      emptyEl,
      `<h3>${esc(title)}</h3><p>${esc(hint)}</p><button class="mar-td-go" type="button" data-act="${act}" data-k="empty">${esc(label)}</button>`,
    );
  };

  const jobPage = createJobPage(o, {
    action,
    main(job) {
      const { main } = actionsOf(job);
      return main ? mainButton(job, main) : '';
    },
    setMore,
    note: noteOf,
    projectName,
    tree: () => tree,
    openJobOf(id) {
      const s = store.sessions.get(id);
      if (s) showJob(s.requestId);
    },
    render: () => render(),
  });
  const { el: jobEl, title: jobTitle, acts: jobActs, reply: jobReply } = jobPage;
  const file = createJobFile(o, { tree: () => tree, track, changed: () => showFile() });
  el.append(jobEl, file.el, form.el);

  // ---- menu, reply box, form ---------------------------------------------------------------------
  const hostOf = (id: string): HTMLElement | null => {
    if (openId) return openId === id ? jobActs : null;
    for (const c of columns.values()) {
      const card = c.cards.get(id);
      if (card) return card.li;
    }
    return null;
  };
  /** On its page a job has its first action as a button; in the list it stands on top of the menu. */
  const menuOf = (job: Job): JobAct[] => {
    const { main, menu } = actionsOf(job);
    const shown = !main || openId || job.waits.length || (main === 'retry' && job.failed);
    return shown ? menu : [main, ...menu];
  };
  const renderMenu = (jobs: readonly Job[]): void => {
    const job = menuId ? jobs.find((j) => j.id === menuId) : undefined;
    const items = job ? menuOf(job) : [];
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
    const host = job && openId === job.id ? jobReply : null;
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
      host.append(reply.el);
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
    if (!job) file.close();
    jobEl.hidden = !job || file.path !== '';
    file.render();
    if (job) loadTree(job);
    if (job) jobPage.draw(job, now, tz);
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
    tools.hidden = openId !== '' || redoId !== '';
    const at = `${openId}|${redoId}|${file.path}`;
    if (at !== screen) guard.swapped();
    screen = at;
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
    }
    listEl.scrollTop = 0;
  };
  /** Another job on the page, or none: nothing of the last one stays open. */
  const setOpen = (id: string): void => {
    openId = id;
    file.close();
    jobPage.reset();
    jobEl.scrollTop = 0;
  };
  const showJob = (id: string): void => {
    sure.clear();
    setOpen(id);
    menuId = replyId = replyFor = redoId = '';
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
    else if (file.path) closeFile();
    else if (replyId) closeReply();
    else return leaveJob();
    return true;
  };
  const showFile = (): void => {
    render();
    if (!o.capture) file.title.focus({ preventScroll: true });
  };
  /** From a file back to the one before it, or to the job that made it, onto its "Aç". */
  const closeFile = (): void => {
    const was = file.path;
    if (file.back()) return showFile();
    render();
    if (!o.capture)
      (jobEl.querySelector<HTMLElement>(`[data-file="${CSS.escape(was)}"]`) ?? jobTitle).focus({
        preventScroll: true,
      });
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
      return it?.kind === 'ask' ? showJob(job.id) : undefined;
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
      // the box stands on the job's page, under what the job came to
      if (openId !== job.id) setOpen(job.id);
      replyId = job.id;
      replyFor = '';
      render();
      if (!o.capture) reply.field.focus();
      return;
    }
    if (act === 'more') {
      if (drafts.sentAt(job.paused) !== null) return render();
      // what the user has typed goes instead
      if (!drafts.text(job.paused).trim()) drafts.set(job.paused, CONTINUE.turns.prompt);
      if (!drafts.submit(store, job.paused, null, o.now())) unsent = job.id;
      return render();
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
    if (e.detail > 1) return;
    guard.swapped();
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
    if (d.file) {
      file.open(d.file);
      return showFile();
    }
    if (jobPage.press(b)) return;
    if (d.job) return showJob(d.job);
    if (d.page) {
      (columns.get(d.page as JobColumn) as Column).pages++;
      return render();
    }
    if (d.act === 'back') return redoId ? closeRedo() : file.path ? closeFile() : void leaveJob();
    if (d.act === 'filter') {
      extraOpen = !extraOpen;
      if (extraOpen) listEl.scrollTop = 0;
      return render();
    }
    if (d.act === 'give') return o.give();
    if (d.sort) filters = { ...filters, sort: d.sort as JobFilters['sort'] };
    else if (d.sisle !== undefined) {
      const isle = d.sisle as ThemeId;
      const cur = filters.islands;
      filters = {
        ...filters,
        islands: cur.includes(isle)
          ? cur.filter((x) => x !== isle)
          : THEME_IDS.filter((x) => x === isle || cur.includes(x)),
      };
    } else if (d.period) filters = { ...filters, period: d.period as JobFilters['period'] };
    else if (d.act === 'failed') filters = { ...filters, failedOnly: !filters.failedOnly };
    else if (d.act === 'archived') filters = { ...filters, archived: !filters.archived };
    else if (d.act === 'clear') {
      filters = DEFAULT_FILTERS;
      query = '';
    } else return;
    resetPages();
    render();
    // "Temizle" is gone with what it cleared
    if (d.act === 'clear' && !o.capture) searchEl.focus({ preventScroll: true });
  };
  const onInput = (e: Event): void => {
    const t = e.target as HTMLElement;
    if (t === searchEl) {
      query = searchEl.value;
      resetPages();
      render();
    } else if (t === reply.field) {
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
    if (s.dataset.sel !== 'project') return;
    filters = { ...filters, project: s.value };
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

  for (const part of [el, tools]) {
    part.addEventListener('click', onClick);
    part.addEventListener('keydown', onKey);
    part.addEventListener('input', onInput);
  }
  el.addEventListener('change', onChange);
  document.addEventListener('pointerdown', onOutside, true);
  return {
    el,
    tools,
    render,
    get query() {
      return query;
    },
    set query(text) {
      query = text;
      setOpen('');
      menuId = replyId = replyFor = redoId = wantRedo = '';
      resetPages();
    },
    open(id) {
      setOpen(id);
      // what was left open over another job
      menuId = replyId = replyFor = redoId = wantRedo = '';
    },
    show(what, arg) {
      setOpen(what === 'cevap' || what === 'ayrinti' ? arg : '');
      menuId = replyId = replyFor = redoId = '';
      if (what === 'menu') menuId = arg;
      else if (what === 'cevap') replyId = arg;
      else if (what === 'tekrar') wantRedo = arg;
      else if (what === 'suz') extraOpen = true;
      else if (what === 'ayrinti') jobPage.unfold();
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
      for (const b of [jobEl, form.el].map(
        (e) => e.querySelector('.mar-job-back') as HTMLElement,
      )) {
        b.textContent = `‹ ${to?.back ?? J.back}`;
        b.setAttribute('aria-label', to?.backLabel ?? J.backLabel);
      }
    },
    archived: () => new Set(marks.get().archive),
    async settled() {
      while (loads.size) await Promise.all(loads);
    },
    dispose() {
      sure.clear();
      for (const part of [el, tools]) {
        part.removeEventListener('click', onClick);
        part.removeEventListener('keydown', onKey);
        part.removeEventListener('input', onInput);
      }
      el.removeEventListener('change', onChange);
      guard.dispose();
      jobPage.dispose();
      file.dispose();
      tools.remove();
      document.removeEventListener('pointerdown', onOutside, true);
      el.remove();
    },
  };
}
