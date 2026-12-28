import { PORTRAIT } from '../content/fleet-portrait.ts';
import { FLEET_GATE as G, FLEET_PANEL as P } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { TERMINAL_VIEW, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import { isLive, type FleetSession, type SessionStatus } from '../fleet/protocol.ts';
import {
  fleetBlocks,
  gatedSessions,
  groupRows,
  matchesQuery,
  panelRows,
  requestTitle,
  resultBar,
  sessionDuration,
  syncKeyed,
  terminalMark,
} from '../fleet/rows.ts';
import { runningOn } from '../fleet/counts.ts';
import { oneEachJob, sinceText, waitingItems, waitingSessions } from '../fleet/inbox.ts';
import { buildJobs } from '../fleet/jobs.ts';
import { isTerminal, stateGlyph, whoOf, workState } from '../fleet/state.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { injectPortraitCss, putPortrait, sessionLook } from './bot-portrait.ts';
import { escHtml as esc } from './md.ts';

/**
 * Session list of the inspector (TASK-563 / 569; the left fleet card before TASK-720): one island's
 * rows, or the whole fleet with a search box and one block per island (disc, name, "N canlı", "+").
 *
 *   rows     — portrait, status glyph, agent, duration, title (2 lines), last line; live first
 *   waiting  — sessions that need the user stand on top, oldest first, with how long (TASK-633)
 *   requests — fleet: a multi-session request's rows sit under its title, children indented
 *
 * Rows are keyed nodes updated in place (`syncKeyed`), so hover and keyboard focus survive the feed.
 */
export interface FleetList {
  el: HTMLElement;
  /** null = the whole fleet. */
  setIsland(t: ThemeId | null): void;
  render(now: number): void;
  setQuery(q: string): void;
  /** First live session of the list as drawn, terminal and waiting ones aside (capture preset `fleetOpen: 'running'`). */
  firstLive(): string;
  dispose(): void;
}

export interface FleetListOptions {
  store: FleetStore;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  islandName(theme: ThemeId): string;
  /** `fly`: the row stands in the fleet list (its island may be far away). */
  onSession(id: string, fly: boolean): void;
  onNew(t: ThemeId): void;
  /** "+N daha": all sessions, in the wide mode. */
  onMore(): void;
  onChange(): void;
}

interface RowNode {
  mark: HTMLElement;
  li: HTMLLIElement;
  btn: HTMLButtonElement;
  bot: HTMLElement;
  dot: HTMLElement;
  agent: HTMLElement;
  dur: HTMLElement;
  title: HTMLElement;
  line: HTMLElement;
}
interface HeadNode {
  li: HTMLLIElement;
  name: HTMLElement;
  live: HTMLElement;
}
type Node = { row: RowNode } | { head: HeadNode } | { req: HTMLLIElement };
/** A list item: island head (fleet), request group label, session row (hand-off depth). */
type Item =
  | { k: string; head: ThemeId; live: number }
  | { k: string; req: string }
  | { k: string; s: FleetSession; depth: number; since?: number };

const put = (e: HTMLElement, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};

export function createFleetList(o: FleetListOptions): FleetList {
  injectPortraitCss();
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-fleet';
  el.innerHTML = `
    <input class="mar-fleet-search" type="search" placeholder="${P.searchPlaceholder}" aria-label="${P.searchPlaceholder}" spellcheck="false" autocomplete="off">
    <ol class="mar-fleet-rows"></ol>
    <button class="mar-fleet-more" type="button" hidden></button>
    <p class="mar-fleet-none" hidden></p>`;
  const [search, list, moreEl, noneEl] = el.children as unknown as [
    HTMLInputElement,
    HTMLOListElement,
    HTMLButtonElement,
    HTMLElement,
  ];
  let island: ThemeId | null = null;
  let query = '';
  const nodes = new Map<string, Node>();
  let order: string[] = [];
  let items: Item[] = [];

  const makeRow = (id: string): RowNode => {
    const li = document.createElement('li');
    li.innerHTML = `<button class="mar-frow" type="button" data-id="${esc(id)}"><span class="mar-fbot"></span><i class="mar-fdot"></i><span class="mar-fagent"><i hidden>${terminalMark(12)}</i><span></span></span><span class="mar-fdur"></span><span class="mar-ftitle"></span><span class="mar-fline"></span></button>`;
    const btn = li.firstElementChild as HTMLButtonElement;
    const [bot, dot, who, dur, title, line] = btn.children as unknown as HTMLElement[];
    const [mark, agent] = who.children as unknown as HTMLElement[];
    return { li, btn, bot, dot, mark, agent, dur, title, line };
  };
  const makeHead = (): HeadNode => {
    const li = document.createElement('li');
    li.className = 'mar-fblock';
    li.innerHTML = `<span class="mar-fleet-disc"></span><span class="mar-fblock-name"></span><span class="mar-fleet-live"></span><button class="mar-fleet-new" type="button" title="${P.newSession}" aria-label="${P.newSession}">+</button>`;
    return { li, name: li.children[1] as HTMLElement, live: li.children[2] as HTMLElement };
  };
  const makeReq = (): HTMLLIElement => {
    const li = document.createElement('li');
    li.className = 'mar-freq';
    return li;
  };
  const liOf = (n: Node): HTMLLIElement =>
    'row' in n ? n.row.li : 'head' in n ? n.head.li : n.req;

  const setRow = (
    r: RowNode,
    s: FleetSession,
    now: number,
    status: SessionStatus,
    depth: number,
    gated: boolean,
    since?: number,
  ): void => {
    putPortrait(
      r.bot,
      sessionLook({ ...s, status }, gated),
      island === null ? PORTRAIT.px.fleetRow : PORTRAIT.px.row,
    );
    const w = workState(s, gated ? 1 : 0);
    if (r.dot.dataset.w !== w) {
      const g = stateGlyph(w);
      r.dot.dataset.w = w;
      r.dot.dataset.s = status;
      r.dot.innerHTML = g.svg;
      r.dot.style.color = g.color;
      r.dot.title = WORK_STATE.label[w];
    }
    const d = depth ? String(depth) : '';
    if ((r.li.dataset.depth ?? '') !== d) {
      if (d) {
        r.li.dataset.depth = d;
        r.li.style.setProperty('--depth', d);
      } else {
        delete r.li.dataset.depth;
        r.li.style.removeProperty('--depth');
      }
    }
    const term = isTerminal(s);
    r.mark.hidden = !term;
    put(r.agent, whoOf(s));
    const waits = since !== undefined;
    r.dur.classList.toggle('mar-fdur-wait', waits);
    put(r.dur, waits ? sinceText(since, now) : sessionDuration(s, now));
    put(r.title, s.title);
    // a result line ("done · 13 turns · …") reads as the terminal's Turkish result bar
    const quiet = w === 'turn' || w === 'question' || w === 'approval';
    put(
      r.line,
      quiet
        ? WORK_STATE.head[w]
        : term && s.lastLine
          ? TERMINAL_VIEW.lastTool(s.lastLine)
          : resultBar(s.lastLine ?? ''),
    );
    r.line.hidden = !quiet && !s.lastLine;
  };
  const setHead = (h: HeadNode, t: ThemeId, live: number): void => {
    if (!h.li.dataset.t) {
      h.li.dataset.t = t;
      (h.li.lastElementChild as HTMLElement).dataset.new = t;
      h.li.style.setProperty('--acc', o.accents[t]);
      const d = h.li.firstElementChild as HTMLElement;
      d.style.background = o.accents[t];
      d.innerHTML = o.iconFor(t);
      h.name.innerHTML = `${esc(THEMES[t].displayName)}<span class="mar-fleet-isle">${esc(o.islandName(t))}</span>`;
    }
    put(h.live, P.runningCount(live));
    h.live.hidden = live === 0;
  };

  const collect = (now: number): number => {
    items = [];
    const label = (s: FleetSession): string =>
      `${THEMES[s.island].displayName} ${o.islandName(s.island)} ${requestTitle(store, s.requestId)}`;
    const top = new Set<string>();
    for (const [id, since] of waitingSessions(oneEachJob(waitingItems(store)))) {
      const s = store.sessions.get(id);
      if (!s || (island ? s.island !== island : !matchesQuery(s, label(s), query))) continue;
      top.add(id);
      items.push({ k: `s:${id}`, s, depth: 0, since });
    }
    const rest = (rows: readonly FleetSession[]): FleetSession[] =>
      rows.filter((s) => !top.has(s.id));
    if (island) {
      const r = panelRows(store.sessions.values(), island, P.rowCap);
      items.push(...rest(r.rows).map((s) => ({ k: `s:${s.id}`, s, depth: 0 })));
      return r.more;
    }
    if (top.size) items.unshift({ k: 'r:wait', req: INBOX.title });
    let more = 0;
    const jobs = buildJobs(store, now);
    for (const b of fleetBlocks(store.sessions.values(), THEME_IDS, P.rowCap, (s) =>
      matchesQuery(s, label(s), query),
    )) {
      items.push({ k: `h:${b.island}`, head: b.island, live: runningOn(jobs, b.island) });
      for (const it of groupRows(rest(b.rows), store))
        items.push(
          it.kind === 'req'
            ? { k: `r:${b.island}:${it.requestId}`, req: G.group(it.title) }
            : { k: `s:${it.session.id}`, s: it.session, depth: it.depth },
        );
      more += b.more;
    }
    return more;
  };

  const onClick = (e: MouseEvent): void => {
    const t = e.target as Element;
    const isle = t.closest<HTMLElement>('[data-new]')?.dataset.new as ThemeId | undefined;
    if (isle) return o.onNew(isle);
    const id = t.closest<HTMLElement>('.mar-frow')?.dataset.id;
    if (id && store.sessions.has(id)) o.onSession(id, island === null);
  };
  const onInput = (): void => {
    query = search.value;
    o.onChange();
  };
  const onMore = (): void => o.onMore();
  list.addEventListener('click', onClick);
  search.addEventListener('input', onInput);
  moreEl.addEventListener('click', onMore);

  return {
    el,
    setIsland(t) {
      if (t === island) return;
      island = t;
      list.scrollTop = 0;
      if (t) el.style.setProperty('--acc', o.accents[t]);
      else el.style.removeProperty('--acc');
    },
    render(now) {
      const more = collect(now);
      el.classList.toggle('mar-fleet-all', island === null);
      search.hidden = island !== null;
      const gated = gatedSessions(store);
      order = syncKeyed(
        nodes,
        order,
        items.map((it) => it.k),
        {
          make: (k) =>
            k.startsWith('h:')
              ? { head: makeHead() }
              : k.startsWith('r:')
                ? { req: makeReq() }
                : { row: makeRow(k.slice(2)) },
          insert: (n, ref) => list.insertBefore(liOf(n), ref ? liOf(ref) : null),
          drop: (n) => liOf(n).remove(),
        },
      );
      for (const it of items) {
        const n = nodes.get(it.k) as Node;
        if ('row' in n && 's' in it) {
          // the fleet list: each row carries its island accent
          if (island === null) n.row.li.style.setProperty('--acc', o.accents[it.s.island]);
          else n.row.li.style.removeProperty('--acc');
          const g = gated.has(it.s.id);
          // a pending gate shows the waiting ring even before the session event says so
          setRow(
            n.row,
            it.s,
            now,
            g && isLive(it.s) ? 'waiting' : it.s.status,
            it.depth,
            g,
            it.since,
          );
        } else if ('head' in n && 'head' in it) setHead(n.head, it.head, it.live);
        else if ('req' in n && 'req' in it) put(n.req, it.req);
      }
      moreEl.hidden = more === 0;
      put(moreEl, P.more(more));
      noneEl.hidden = items.length > 0;
      put(noneEl, island === null && query.trim() ? P.searchEmpty : P.empty);
    },
    setQuery(q) {
      query = search.value = q;
    },
    firstLive() {
      const it = items.find(
        (x) => 's' in x && x.since === undefined && isLive(x.s) && !isTerminal(x.s),
      );
      return it && 's' in it ? it.s.id : '';
    },
    dispose() {
      list.removeEventListener('click', onClick);
      search.removeEventListener('input', onInput);
      moreEl.removeEventListener('click', onMore);
      el.remove();
    },
  };
}
