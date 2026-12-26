import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { TERMINAL_VIEW, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { isLive, type FleetProject, type FleetSession } from '../fleet/protocol.ts';
import {
  gatedSessions,
  requestTitle,
  resultBar,
  formatDuration,
  sessionDuration,
  syncKeyed,
  terminalMark,
} from '../fleet/rows.ts';
import { byItself, isTerminal, stateGlyph, whoOf, workState } from '../fleet/state.ts';
import {
  DEFAULT_FILTERS,
  filterSessions,
  filtersActive,
  pageOf,
  PROJECT_ALL,
  PROJECT_NONE,
  relTime,
  sessionDepth,
  type SessionFilters,
  type SessionList,
  type SessionNames,
} from '../fleet/sessions.ts';
import { longRunning } from '../fleet/stats.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { createStatsStrip } from './board-stats.ts';
import { escHtml as esc } from './md.ts';

const SS = ADMIN.sessions;
const ST = ADMIN.stats;
const LONG = { runMs: ST.longRunMs, openMs: ST.longOpenMs };

/**
 * Session'lar tab (TASK-630): every session of the store. A filter bar built once (status group
 * chips with counts, island discs, period, project select, "yalnız kök", sort) over keyed rows
 * (newest first, a page of `ADMIN.sessions.pageSize` + "N daha"); a row opens the session.
 */
export interface SessionsTab {
  el: HTMLElement;
  render(): void;
  /** Tab label count ("30", or "4/30" once a filter or the search narrows the list). */
  count(): string;
  /** Search text (the board's search field while this tab is active). */
  query: string;
  dispose(): void;
}

interface Row {
  el: HTMLButtonElement;
  key: string;
}

export function createSessionsTab(
  o: BoardContext,
  projects: () => FleetProject[],
  /** The tab cleared its search itself ("filtreleri temizle"). */
  onQuery: () => void,
): SessionsTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-admin-sessions';
  el.innerHTML = `
    <div class="mar-asess-bar">
      <div class="mar-asess-grp">${SS.status
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-status="${id}" aria-pressed="false"><span>${esc(label)}</span><em></em></button>`,
        )
        .join('')}</div>
      <div class="mar-asess-grp mar-asess-sort"><span class="mar-asess-lbl">${esc(SS.sortLabel)}</span>${SS.sort
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-sort="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</div>
      <div class="mar-asess-grp"><button class="mar-asf" type="button" data-sisle="" aria-pressed="true">${esc(SS.islandsAll)}</button>${THEME_IDS.map(
        (t) =>
          `<button class="mar-asdisc" type="button" data-sisle="${t}" aria-pressed="false" style="--acc:${o.accents[t]}" title="${esc(THEMES[t].displayName)}" aria-label="${esc(THEMES[t].displayName)}"></button>`,
      ).join('')}</div>
      <div class="mar-asess-grp">${SS.period
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-period="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</div>
      <select class="mar-asess-proj" aria-label="${esc(SS.project.label)}"></select>
      <button class="mar-asf" type="button" data-act="root" aria-pressed="false" title="${esc(SS.rootOnlyHint)}">${esc(SS.rootOnly)}</button>
    </div>
    <div class="mar-asess-list"><div class="mar-asess-foot"></div></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const sessBar = q<HTMLElement>('.mar-asess-bar');
  const sessList = q<HTMLElement>('.mar-asess-list');
  const sessFoot = q<HTMLElement>('.mar-asess-foot');
  const projSel = q<HTMLSelectElement>('.mar-asess-proj');

  let filters: SessionFilters = { ...DEFAULT_FILTERS };
  let sessQuery = '';
  let pages = 1;
  const rows = new Map<string, Row>();
  let rowOrder: string[] = [];
  let projKey = '';
  const projectName = (id: string): string => projects().find((p) => p.id === id)?.name ?? id;
  const names: SessionNames = {
    island: (s) => `${THEMES[s.island].displayName} ${o.islandName(s.island)}`,
    project: (s) => (s.project ? projectName(s.project) : (s.projectName ?? '')),
    request: (s) => requestTitle(store, s.requestId),
  };
  const listSessions = (): SessionList => {
    const now = o.now();
    return filterSessions(store.sessions.values(), filters, sessQuery, {
      names,
      now,
      tzMin: o.tzMin(now),
    });
  };
  const countText = (list: SessionList): string =>
    SS.tabCount(list.rows.length, list.total, filtersActive(filters) || sessQuery.trim() !== '');
  const stats = createStatsStrip(o);
  el.insertBefore(stats.el, sessList);
  let gated = new Set<string>();
  const rowHtml = (s: FleetSession, now: number, tz: number): string => {
    const w = workState(s, gated.has(s.id) ? 1 : 0);
    const g = stateGlyph(w);
    const term = isTerminal(s);
    const depth = sessionDepth(s, store.sessions);
    const req = requestTitle(store, s.requestId);
    const nums = [
      sessionDuration(s, now),
      FLEET_TERM.turns(s.turns),
      ...(s.costUsd !== undefined ? [FLEET_TERM.cost(s.costUsd)] : []),
    ].join(' · ');
    const ran = longRunning(s, now, LONG);
    const long =
      ran === null
        ? ''
        : `<span class="mar-atag mar-asrow-long" title="${esc(ST.longHint(formatDuration(ran)))}">${esc(ST.long)}</span>`;
    return `<span class="mar-asrow-l1"><i class="mar-fdot" data-s="${s.status}" style="color:${g.color}" title="${WORK_STATE.label[w]}">${g.svg}</i><i class="mar-asrow-disc"></i>${depth ? `<span class="mar-asrow-kid">${esc(SS.childMark.repeat(Math.min(depth, 3)))}</span>` : ''}<span class="mar-asrow-agent">${term ? `${terminalMark(11)} ` : ''}${esc(whoOf(s))}</span><b class="mar-asrow-title">${esc(s.title)}</b>${long}<span class="mar-asrow-time">${esc(relTime(s.startedAt, now, tz))}</span></span><span class="mar-asrow-l2">${byItself(s) ? `<span class="mar-atag mar-sch-tag" title="${esc(SCHEDULE.tagHint)}">${esc(SCHEDULE.tag)}</span>` : ''}${s.project ? `<span class="mar-atag mar-asrow-proj">${esc(projectName(s.project))}</span>` : ''}${req && req !== s.title ? `<span class="mar-asrow-req">${esc(req)}</span>` : ''}<span class="mar-asrow-nums">${esc(nums)}</span>${s.lastLine ? `<span class="mar-asrow-last">${esc(term ? TERMINAL_VIEW.lastTool(s.lastLine) : resultBar(s.lastLine))}</span>` : ''}</span>`;
  };
  const syncBar = (list: SessionList): void => {
    for (const b of sessBar.querySelectorAll<HTMLElement>('[data-status]')) {
      const id = b.dataset.status as SessionFilters['status'];
      b.setAttribute('aria-pressed', String(filters.status === id));
      (b.querySelector('em') as HTMLElement).textContent = String(list.counts[id]);
    }
    for (const b of sessBar.querySelectorAll<HTMLElement>('[data-sort]'))
      b.setAttribute('aria-pressed', String(filters.sort === b.dataset.sort));
    for (const b of sessBar.querySelectorAll<HTMLElement>('[data-period]'))
      b.setAttribute('aria-pressed', String(filters.period === b.dataset.period));
    for (const b of sessBar.querySelectorAll<HTMLElement>('[data-sisle]')) {
      const t = b.dataset.sisle as ThemeId | '';
      const on = t ? filters.islands.includes(t) : filters.islands.length === 0;
      b.setAttribute('aria-pressed', String(on));
    }
    (sessBar.querySelector('[data-act="root"]') as HTMLElement).setAttribute(
      'aria-pressed',
      String(filters.rootOnly),
    );
    // project options: rebuilt only when the project set changes (an open select survives)
    const ps = projects();
    const key = JSON.stringify(ps.map((p) => [p.id, p.name]));
    if (key !== projKey) {
      projKey = key;
      projSel.innerHTML = [
        [PROJECT_ALL, SS.project.all],
        ...ps.map((p) => [p.id, p.name]),
        [PROJECT_NONE, SS.project.none],
      ]
        .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
        .join('');
    }
    if (projSel.value !== filters.project) projSel.value = filters.project;
    projSel.classList.toggle('mar-asess-proj-on', filters.project !== PROJECT_ALL);
  };
  const renderSessions = (): void => {
    // a removed project must not leave the list filtered to nothing
    const { project } = filters;
    if (
      project !== PROJECT_ALL &&
      project !== PROJECT_NONE &&
      !projects().some((p) => p.id === project)
    )
      filters = { ...filters, project: PROJECT_ALL };
    const list = listSessions();
    syncBar(list);
    const now = o.now();
    const tz = o.tzMin(now);
    // the counters follow every filter but the period: they show today and the week themselves
    const scope = filterSessions(
      store.sessions.values(),
      { ...filters, period: 'all' },
      sessQuery,
      {
        names,
        now,
        tzMin: tz,
      },
    ).rows;
    stats.render(scope, filtersActive({ ...filters, period: 'all' }) || sessQuery.trim() !== '');
    gated = gatedSessions(store);
    const page = pageOf(list.rows, pages);
    rowOrder = syncKeyed(
      rows,
      rowOrder,
      page.rows.map((s) => s.id),
      {
        make: (id) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mar-asrow';
          b.dataset.sid = id;
          return { el: b, key: '' };
        },
        insert: (n, ref) => sessList.insertBefore(n.el, ref ? ref.el : sessFoot),
        drop: (n) => n.el.remove(),
      },
    );
    for (const s of page.rows) {
      const r = rows.get(s.id) as Row;
      const html = rowHtml(s, now, tz);
      if (html === r.key) continue;
      r.key = html;
      r.el.innerHTML = html;
      r.el.style.setProperty('--acc', o.accents[s.island]);
      r.el.classList.toggle('mar-asrow-done', !isLive(s));
      r.el.title = `${s.title}\n${s.cwd}`;
    }
    sessFoot.innerHTML = page.more
      ? `<button class="mar-abtn mar-asess-more" type="button" data-act="more">${esc(SS.more(page.more))}</button>`
      : list.rows.length
        ? ''
        : `<p class="mar-aempty">${esc(SS.empty)} · <button class="mar-alink" type="button" data-act="clear">${esc(SS.clear)}</button></p>`;
  };
  const resetPage = (): void => {
    pages = 1;
    sessList.scrollTop = 0;
  };
  const onSessClick = (e: MouseEvent): void => {
    const t = e.target as Element;
    const row = t.closest<HTMLElement>('.mar-asrow');
    if (row?.dataset.sid) return o.openSession(row.dataset.sid);
    const b = t.closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    if (d.status) filters = { ...filters, status: d.status as SessionFilters['status'] };
    else if (d.sort) filters = { ...filters, sort: d.sort as SessionFilters['sort'] };
    else if (d.period) filters = { ...filters, period: d.period as SessionFilters['period'] };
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
    } else if (d.act === 'root') filters = { ...filters, rootOnly: !filters.rootOnly };
    else if (d.act === 'more') {
      pages++;
      return renderSessions();
    } else if (d.act === 'clear') {
      filters = { ...DEFAULT_FILTERS, sort: filters.sort };
      sessQuery = '';
      onQuery();
    } else return;
    resetPage();
    renderSessions();
  };
  const onProject = (): void => {
    filters = { ...filters, project: projSel.value };
    resetPage();
    renderSessions();
  };

  el.addEventListener('click', onSessClick);
  projSel.addEventListener('change', onProject);
  return {
    el,
    render: renderSessions,
    count: () => countText(listSessions()),
    get query() {
      return sessQuery;
    },
    set query(text) {
      sessQuery = text;
      resetPage();
    },
    dispose() {
      stats.dispose();
      el.removeEventListener('click', onSessClick);
      projSel.removeEventListener('change', onProject);
      el.remove();
    },
  };
}
