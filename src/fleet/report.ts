/**
 * Daily / weekly report (TASK-732). Pure: no DOM, no clock; `now` and the time zone come in. Every
 * number comes from `fleet/stats.ts` (D-213): this module only picks windows and groups sessions.
 *
 * - day: a local calendar day; week: the rolling 7 × 24 h of the counters. `back` steps back.
 * - a session belongs to a period when a run of it overlaps the window. Finished / failed: it ended
 *   inside the window. A session that ended later, or runs still, is "open" there.
 * - terminal sessions exist only as long as the bridge lists them, so a window that starts before
 *   that is partly covered; the report says so instead of showing the rest as the whole.
 */
import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { REPORT as R } from '../content/report.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { WORK_STATE, type WorkState } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { THEME_IDS } from '../world/types.ts';
import type { BridgeInfo, FleetGate, FleetIsland, FleetSession } from './protocol.ts';
import { resultBar } from './rows.ts';
import { clockTime } from './sessions.ts';
import { byItself, workState } from './state.ts';
import { dayStart, periodWindows, windowTotals, type Totals, type Window } from './stats.ts';

const DAY = 86_400_000;
const ST = ADMIN.stats;
const AGO = ADMIN.sessions.ago;

export type ReportKind = 'day' | 'week';
export interface ReportSpec {
  kind: ReportKind;
  /** Periods back from the current one (0 = today / the last 7 days). */
  back: number;
  /** '' = the whole fleet. */
  island: FleetIsland | '';
}
export const DEFAULT_SPEC: ReportSpec = { kind: 'day', back: 0, island: '' };

/** Deep link `@<day|week>[,<back>[,<island>]]` (`admin=raporlar:@week,0,coding`); null: not one. */
export function parseReportSpec(arg: string): ReportSpec | null {
  if (!arg.startsWith('@')) return null;
  const [kind, back, island] = arg.slice(1).split(',');
  return {
    kind: kind === 'week' ? 'week' : 'day',
    back: Math.max(0, Math.floor(Number(back ?? 0)) || 0),
    island: THEME_IDS.find((t) => t === island) ?? '',
  };
}

/** The window of a period; `back` 0 is exactly the counters' "today" / "7 days" (`periodWindows`). */
export function reportWindow(
  kind: ReportKind,
  back: number,
  now: number,
  tzMin: number,
  weekDays: number,
): Window {
  const w = periodWindows(now, tzMin, weekDays)[kind === 'day' ? 'today' : 'week'];
  if (back === 0) return w;
  if (kind === 'day') {
    const from = dayStart(now, tzMin) - back * DAY;
    return { from, to: from + DAY };
  }
  const span = weekDays * DAY;
  return { from: w.from - back * span, to: now - back * span };
}

export type ItemState = WorkState | 'later';

export interface ReportItem {
  id: string;
  island: FleetIsland;
  title: string;
  terminal: boolean;
  /** Started by a schedule, without the user (TASK-733). */
  scheduled: boolean;
  state: ItemState;
  /** Time inside the window. */
  ms: number;
  /** Cost that counts in the window; null: none known. */
  costUsd: number | null;
  summary?: string;
  reason?: string;
  /** End inside the window, else the last activity: the sort key, newest first. */
  at: number;
}

export interface ScopeRow {
  totals: Totals;
  done: number;
  open: number;
  failed: number;
}

export interface ReportDay extends ScopeRow {
  window: Window;
  /** Days back from today. */
  back: number;
  label: string;
  /** Only partly inside the period or the terminal coverage. */
  part: boolean;
}

export interface Coverage {
  /** `full` also when there is nothing to miss (mock or bridge without gaps). */
  state: 'full' | 'off' | 'partial' | 'capped' | 'unknown';
  /** Hours (`partial`) or sessions (`capped`). */
  n: number;
}

export interface Report extends ScopeRow {
  spec: ReportSpec;
  window: Window;
  label: string;
  /** The period has not ended. */
  running: boolean;
  items: { done: ReportItem[]; failed: ReportItem[]; open: ReportItem[] };
  /** Terminal sessions that are open and idle (turn ended): counted, not listed. */
  idle: number;
  longest: ReportItem[];
  islands: (ScopeRow & { island: FleetIsland })[];
  projects: { name: string; totals: Totals }[];
  days: ReportDay[];
  /** null: the previous period has no data. `panelOnly`: terminal sessions left out of both. */
  change: { previous: ScopeRow; current: ScopeRow; panelOnly: boolean } | null;
  coverage: Coverage;
  /** A period further back still holds a session. */
  older: boolean;
}

export interface ReportInput {
  sessions: Iterable<FleetSession>;
  gates: Iterable<Pick<FleetGate, 'fromSessionId' | 'status'>>;
  /** The snapshot's `bridge.terminal`: null = off, undefined = an older bridge. */
  terminal: BridgeInfo['terminal'];
  now: number;
  /** Minutes east of UTC. */
  tzMin: number;
  weekDays: number;
  /** Name of a registered project. */
  projectName(id: string): string;
}

const coverageOf = (w: Window, i: ReportInput, listed: number): Coverage => {
  const t = i.terminal;
  if (t === null) return { state: 'off', n: 0 };
  const hours = t?.windowHours ?? R.assumedTerminalHours;
  if (w.from < i.now - hours * 3_600_000)
    return t ? { state: 'partial', n: hours } : { state: 'unknown', n: hours };
  if (t && listed >= t.maxSessions) return { state: 'capped', n: t.maxSessions };
  return { state: 'full', n: 0 };
};

/** Terminal sessions of the window are missing: a comparison with it would be wrong. */
const gaps = (c: Coverage): boolean => c.state !== 'full' && c.state !== 'off';

function itemsOf(
  sessions: readonly FleetSession[],
  w: Window,
  now: number,
  gates: ReadonlyMap<string, number>,
): { done: ReportItem[]; failed: ReportItem[]; open: ReportItem[]; idle: number } {
  const done: ReportItem[] = [];
  const failed: ReportItem[] = [];
  const open: ReportItem[] = [];
  let idle = 0;
  for (const s of sessions) {
    const t = windowTotals([s], w, now);
    if (!t.sessions) continue;
    const end = s.status === 'done' || s.status === 'error' || s.status === 'stopped';
    const at = end ? (s.endedAt ?? s.updatedAt) : s.updatedAt;
    const state: ItemState = end && at >= w.to ? 'later' : workState(s, gates.get(s.id) ?? 0);
    const item: ReportItem = {
      id: s.id,
      island: s.island,
      title: s.title,
      terminal: s.source === 'terminal',
      scheduled: byItself(s),
      state,
      ms: t.workMs,
      costUsd: t.costUsd,
      ...(s.summary && state === 'done' ? { summary: s.summary } : {}),
      ...(s.reason && (state === 'error' || state === 'stopped')
        ? { reason: resultBar(s.reason) }
        : {}),
      at: Math.min(at, w.to),
    };
    if (state === 'done') done.push(item);
    else if (state === 'error' || state === 'stopped') failed.push(item);
    else if (state === 'turn') idle++;
    else open.push(item);
  }
  const newest = (a: ReportItem, b: ReportItem): number => b.at - a.at || (a.id < b.id ? -1 : 1);
  done.sort(newest);
  failed.sort(newest);
  open.sort(newest);
  return { done, failed, open, idle };
}

function rowOf(
  sessions: readonly FleetSession[],
  w: Window,
  now: number,
  gates: ReadonlyMap<string, number>,
): ScopeRow {
  const l = itemsOf(sessions, w, now, gates);
  return {
    totals: windowTotals(sessions, w, now),
    done: l.done.length,
    open: l.open.length,
    failed: l.failed.length,
  };
}

/** "25 Ara" at the viewer's offset. */
const dayMonth = (t: number, tzMin: number): string => {
  const d = new Date(t + tzMin * 60_000);
  return `${d.getUTCDate()} ${AGO.months[d.getUTCMonth()]}`;
};
const weekday = (t: number, tzMin: number): string =>
  AGO.weekdays[new Date(t + tzMin * 60_000).getUTCDay()]!;

export function periodLabel(spec: ReportSpec, w: Window, tzMin: number): string {
  if (spec.kind === 'week') {
    const range = `${dayMonth(w.from, tzMin)} ${clockTime(w.from, tzMin)} – ${dayMonth(w.to - 1, tzMin)}`;
    return spec.back === 0 ? `${R.lastDays(ADMIN.sessions.weekDays)} · ${range}` : range;
  }
  const date = `${dayMonth(w.from, tzMin)} ${weekday(w.from, tzMin)}`;
  if (spec.back === 0) return `${R.today} · ${date}`;
  return spec.back === 1 ? `${R.yesterday} · ${date}` : date;
}

export function buildReport(spec: ReportSpec, i: ReportInput): Report {
  const { now, tzMin, weekDays } = i;
  const all = [...i.sessions];
  const scope = spec.island ? all.filter((s) => s.island === spec.island) : all;
  const gates = new Map<string, number>();
  for (const g of i.gates)
    if (g.status === 'pending') gates.set(g.fromSessionId, (gates.get(g.fromSessionId) ?? 0) + 1);
  const listed = all.filter((s) => s.source === 'terminal').length;
  const windowOf = (back: number, kind: ReportKind = spec.kind): Window =>
    reportWindow(kind, back, now, tzMin, weekDays);
  const w = windowOf(spec.back);
  const coverage = coverageOf(w, i, listed);
  const lists = itemsOf(scope, w, now, gates);
  const totals = windowTotals(scope, w, now);

  const islands = spec.island
    ? []
    : THEME_IDS.map((island) => ({
        island,
        ...rowOf(
          scope.filter((s) => s.island === island),
          w,
          now,
          gates,
        ),
      }))
        .filter((r) => r.totals.sessions)
        .sort((a, b) => b.totals.workMs - a.totals.workMs);

  const byProject = new Map<string, FleetSession[]>();
  for (const s of scope) {
    const name = s.project ? i.projectName(s.project) : (s.projectName ?? '');
    const list = byProject.get(name) ?? [];
    byProject.set(name, list);
    list.push(s);
  }
  const projects = [...byProject]
    .map(([name, list]) => ({ name: name || R.noProject, totals: windowTotals(list, w, now) }))
    .filter((p) => p.totals.sessions)
    .sort((a, b) => b.totals.workMs - a.totals.workMs || (a.name < b.name ? -1 : 1))
    .slice(0, R.topProjects);

  // calendar days: the week's own (the first one cut by the rolling edge), or the days up to the shown one
  const days: ReportDay[] = [];
  const last = Math.round((dayStart(now, tzMin) - dayStart(w.to - 1, tzMin)) / DAY);
  const first =
    spec.kind === 'week'
      ? Math.round((dayStart(now, tzMin) - dayStart(w.from, tzMin)) / DAY)
      : last + R.chartDays - 1;
  for (let back = first; back >= last; back--) {
    const full = windowOf(back, 'day');
    const win =
      spec.kind === 'week'
        ? { from: Math.max(full.from, w.from), to: Math.min(full.to, w.to) }
        : full;
    const clipped = win.from > full.from || (win.to < full.to && back > 0);
    days.push({
      window: win,
      back,
      label: `${weekday(full.from, tzMin)} ${new Date(full.from + tzMin * 60_000).getUTCDate()}`,
      part: clipped || gaps(coverageOf(win, i, listed)),
      ...rowOf(scope, win, now, gates),
    });
  }

  const before = windowOf(spec.back + 1);
  const panelOnly = gaps(coverageOf(before, i, listed));
  const compared = panelOnly ? scope.filter((s) => s.source !== 'terminal') : scope;
  const previous = rowOf(compared, before, now, gates);
  const change = previous.totals.sessions
    ? { previous, current: rowOf(compared, w, now, gates), panelOnly }
    : null;

  return {
    spec,
    window: w,
    label: periodLabel(spec, w, tzMin),
    running: spec.back === 0,
    totals,
    done: lists.done.length,
    open: lists.open.length,
    failed: lists.failed.length,
    items: { done: lists.done, failed: lists.failed, open: lists.open },
    idle: lists.idle,
    longest: [...lists.done, ...lists.failed, ...lists.open]
      .sort((a, b) => b.ms - a.ms || (a.id < b.id ? -1 : 1))
      .slice(0, R.topLongest),
    islands,
    projects,
    days,
    change,
    coverage,
    older: scope.some((s) => s.startedAt < w.from),
  };
}

// ---- texts shared by the view, the counters strip and the export -------------------------------

export const workText = (ms: number): string => {
  if (ms < 60_000) return ST.short;
  return ms < 3_600_000 ? ST.minutes(Math.floor(ms / 60_000)) : ST.hours(ms / 3_600_000);
};

/** D-213: an unknown cost is never $0; a total that leaves something out reads "≥". */
export function costText(t: Totals): string {
  if (t.costUsd === null) return t.sessions ? ST.none : FLEET_TERM.cost(0);
  return `${t.costUnknown + t.terminal > 0 ? ST.atLeast : ''}${FLEET_TERM.cost(t.costUsd)}`;
}

export const turnsText = (t: Totals): string => `${t.turnsAtLeast ? ST.atLeast : ''}${t.turns}`;

export const stateText = (s: ItemState): string => (s === 'later' ? R.later : WORK_STATE.label[s]);

/** What the totals leave out, the period's coverage first. */
export function reportNotes(r: Report): string[] {
  const c = r.coverage;
  const t = r.totals;
  const cover =
    c.state === 'off'
      ? R.coverage.off
      : c.state === 'partial'
        ? R.coverage.partial(c.n)
        : c.state === 'capped'
          ? R.coverage.capped(c.n)
          : c.state === 'unknown'
            ? R.coverage.unknown
            : '';
  if (!t.sessions) return cover ? [cover] : [];
  const open = t.estimated - t.terminal;
  return [
    cover,
    r.running ? R.running : '',
    t.terminal ? ST.noteTerminal(t.terminal) : '',
    t.costUnknown ? ST.noteUnknown(t.costUnknown) : '',
    open > 0 ? ST.noteEstimated(open) : '',
    r.open ? R.statusNote : '',
    r.change ? (r.change.panelOnly ? R.previousNote.panelOnly : R.previousNote[r.spec.kind]) : '',
  ].filter(Boolean);
}

export interface Tile {
  id: keyof typeof R.tiles;
  value: string;
  /** The line against the previous period, when it has data. */
  was?: string;
  /** -1 / 0 / 1 against the previous period (counts and time only: a lower bound has no direction). */
  dir?: number;
}

export function reportTiles(r: Report): Tile[] {
  const c = r.change;
  const tile = (
    id: Tile['id'],
    value: string,
    of: (x: ScopeRow) => string,
    num?: (x: ScopeRow) => number,
  ): Tile => ({
    id,
    value,
    ...(c
      ? {
          was: c.panelOnly
            ? R.previousPanel(of(c.current), of(c.previous))
            : R.previous(of(c.previous)),
        }
      : {}),
    ...(c && num ? { dir: Math.sign(num(c.current) - num(c.previous)) } : {}),
  });
  return [
    tile(
      'done',
      String(r.done),
      (x) => String(x.done),
      (x) => x.done,
    ),
    // open work is a state of now: the previous period has nothing to compare it with
    { id: 'open', value: String(r.open) },
    tile(
      'failed',
      String(r.failed),
      (x) => String(x.failed),
      (x) => x.failed,
    ),
    tile(
      'work',
      workText(r.totals.workMs),
      (x) => workText(x.totals.workMs),
      (x) => x.totals.workMs,
    ),
    tile('cost', costText(r.totals), (x) => costText(x.totals)),
    tile(
      'sessions',
      String(r.totals.sessions),
      (x) => String(x.totals.sessions),
      (x) => x.totals.sessions,
    ),
    tile('turns', turnsText(r.totals), (x) => turnsText(x.totals)),
  ];
}

export const scopeName = (island: FleetIsland | ''): string =>
  island ? THEMES[island].displayName : R.fleet;

// ---- export ------------------------------------------------------------------------------------

/** One line of plain text in Markdown: no markup, no HTML, no broken table cell. */
export const mdText = (s: string): string =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]|#~!]/g, '\\$&');

const table = (cols: readonly string[], rows: readonly string[][]): string =>
  [cols, cols.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

export function reportMarkdown(r: Report): string {
  const M = R.md;
  const out = [`# ${mdText(R.heading(scopeName(r.spec.island), r.label))}`];
  const notes = reportNotes(r).map((n) => `> ${mdText(n)}`);
  if (!r.totals.sessions) return `${[out[0], R.empty, ...notes].join('\n\n')}\n`;
  out.push(
    `## ${M.summary}`,
    reportTiles(r)
      .map((t) => `- ${R.tiles[t.id]}: ${mdText(t.value)}${t.was ? ` (${mdText(t.was)})` : ''}`)
      .join('\n'),
  );
  out.push(
    `## ${M.days}`,
    table(
      M.dayCols,
      r.days.map((d) => [
        `${d.label}${d.part ? ` (${R.chart.part})` : ''}`,
        mdText(workText(d.totals.workMs)),
        String(d.done),
        String(d.totals.sessions),
      ]),
    ),
  );
  if (r.islands.length) {
    const c = R.islands.cols;
    out.push(
      `## ${R.islands.title}`,
      table(
        [c.name, c.work, c.done, c.open, c.failed, c.cost],
        r.islands.map((x) => [
          scopeName(x.island),
          mdText(workText(x.totals.workMs)),
          String(x.done),
          String(x.open),
          String(x.failed),
          mdText(costText(x.totals)),
        ]),
      ),
    );
  }
  const item = (x: ReportItem, extra: string): string => {
    const who = [
      r.spec.island ? '' : scopeName(x.island),
      x.terminal ? R.terminal : '',
      x.scheduled ? SCHEDULE.tag : '',
    ]
      .filter(Boolean)
      .join(', ');
    return `- ${who ? `\\[${who}\\] ` : ''}${mdText(x.title)} · ${mdText(workText(x.ms))}${extra}`;
  };
  const list = (
    head: string,
    items: readonly ReportItem[],
    line: (x: ReportItem) => string,
  ): void => {
    if (items.length) out.push(`## ${head}`, items.map(line).join('\n'));
  };
  list(R.lists.done, r.items.done, (x) => item(x, x.summary ? `\n  ${mdText(x.summary)}` : ''));
  list(R.lists.failed, r.items.failed, (x) =>
    item(x, ` · ${stateText(x.state)}${x.reason ? `: ${mdText(x.reason)}` : ''}`),
  );
  list(R.lists.open, r.items.open, (x) => item(x, ` · ${stateText(x.state)}`));
  if (r.idle) out.push(mdText(R.idle(r.idle)));
  list(R.lists.longest, r.longest, (x) => item(x, ''));
  if (r.projects.length)
    out.push(
      `## ${R.lists.projects}`,
      table(
        M.projectCols,
        r.projects.map((p) => [
          mdText(p.name),
          mdText(workText(p.totals.workMs)),
          String(p.totals.sessions),
          mdText(costText(p.totals)),
        ]),
      ),
    );
  if (notes.length) out.push(`## ${R.coverage.title}`, notes.join('\n>\n'));
  return `${out.join('\n\n')}\n`;
}

/** `marisland-rapor-filo-hafta-2026-12-25.md` (the period's last day). */
export function reportFileName(r: Report, tzMin: number): string {
  const day = new Date(r.window.to - 1 + tzMin * 60_000).toISOString().slice(0, 10);
  const f = R.file;
  return `${f.prefix}-${r.spec.island || f.fleet}-${f[r.spec.kind]}-${day}.md`;
}
