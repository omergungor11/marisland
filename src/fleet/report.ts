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
import { buildJobs, resultText, type Job } from './jobs.ts';
import type {
  BridgeInfo,
  FleetGate,
  FleetIsland,
  FleetRequest,
  FleetSession,
  RouteRun,
} from './protocol.ts';
import { reasonText } from './reason.ts';
import { formatRunTime } from './rows.ts';
import { clockTime } from './sessions.ts';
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

/** One **job** of the period (TASK-755): the same job every other screen counts. */
export interface ReportItem {
  /** The session a press opens: the one that asks, the one that failed, else the job's first. */
  id: string;
  island: FleetIsland;
  title: string;
  terminal: boolean;
  /** Started by a schedule, without the user (TASK-733). */
  scheduled: boolean;
  state: ItemState;
  /** Time of its steps inside the window. */
  ms: number;
  /** Cost that counts in the window; null: none known. */
  costUsd: number | null;
  summary?: string;
  reason?: string;
  /** End inside the window, else the last activity: the sort key, newest first. */
  at: number;
}

export interface ScopeRow {
  /** Of the sessions (the job's steps): time, cost, turns. */
  totals: Totals;
  /** Jobs finished without trouble. */
  done: number;
  /** Jobs waiting or running. */
  open: number;
  /** Jobs that failed or were stopped. */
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
  /** The period has not ended: `waiting` and `running` are the state of now. */
  running: boolean;
  /** `done` + `failed`. */
  finished: number;
  waiting: number;
  runningJobs: number;
  items: { done: ReportItem[]; failed: ReportItem[]; open: ReportItem[] };
  /** Terminal jobs that are open and idle (turn ended): counted apart, not listed. */
  idle: number;
  longest: ReportItem[];
  islands: (ScopeRow & { island: FleetIsland })[];
  projects: { name: string; totals: Totals }[];
  days: ReportDay[];
  /** null: the previous period has no data. `panelOnly`: terminal jobs left out of both. */
  change: { previous: ScopeRow; current: ScopeRow; panelOnly: boolean } | null;
  coverage: Coverage;
  /** A period further back still holds a session. */
  older: boolean;
}

export interface ReportInput {
  sessions: Iterable<FleetSession>;
  gates: Iterable<FleetGate>;
  requests?: ReadonlyMap<string, FleetRequest>;
  /** Approved routes: a held one is a waiting job. */
  routes?: readonly RouteRun[];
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

/** A job with the sessions of it that are in the report's scope. */
interface Scoped {
  job: Job;
  sessions: FleetSession[];
}

interface Lists {
  done: ReportItem[];
  failed: ReportItem[];
  open: ReportItem[];
  idle: number;
}

const sessionsOfJob = (job: Job): FleetSession[] =>
  job.steps.flatMap((x) => (x.session ? [x.session] : []));

/** The session a row stands for. */
function faceOf(job: Job): FleetSession | undefined {
  const all = sessionsOfJob(job);
  const w = job.column === 'waiting' ? job.waits[0] : undefined;
  if (w && w.kind !== 'route') {
    const id = w.kind === 'gate' ? w.gate.fromSessionId : w.session.id;
    const s = all.find((x) => x.id === id);
    if (s) return s;
  }
  return all.find((x) => x.status === 'error') ?? all[0];
}

/**
 * The jobs of a window. `current`: the period still runs, so what waits or runs is the state of now,
 * with or without a run inside the window. A past period: what had not ended by its end is `later`.
 */
function itemsOf(jobs: readonly Scoped[], w: Window, now: number, current: boolean): Lists {
  const out: Lists = { done: [], failed: [], open: [], idle: 0 };
  for (const { job, sessions } of jobs) {
    const t = windowTotals(sessions, w, now);
    const endedAt = job.column === 'done' ? (job.endedAt ?? job.updatedAt) : null;
    let state: ItemState;
    if (!current) {
      if (!t.sessions) continue;
      if (endedAt !== null && endedAt < w.to) state = finishedState(job);
      else state = endedAt !== null || job.idle ? 'later' : openState(job);
    } else if (endedAt !== null) {
      if (endedAt < w.from) continue;
      state = finishedState(job);
    } else if (job.idle && job.column === 'running') {
      out.idle++;
      continue;
    } else state = openState(job);
    const face = faceOf(job);
    if (!face) continue;
    const summary = state === 'done' ? resultText(job) : '';
    const bad = state === 'error' ? sessions.find((s) => s.status === 'error') : undefined;
    const item: ReportItem = {
      id: face.id,
      island: face.island,
      title: job.title,
      terminal: job.terminal,
      scheduled: job.scheduled,
      state,
      ms: t.workMs,
      costUsd: t.costUsd,
      ...(summary ? { summary } : {}),
      ...(bad?.reason ? { reason: reasonText(bad.reason) } : {}),
      at: Math.min(endedAt ?? job.updatedAt, w.to),
    };
    if (state === 'done') out.done.push(item);
    else if (state === 'error' || state === 'stopped') out.failed.push(item);
    else out.open.push(item);
  }
  const newest = (a: ReportItem, b: ReportItem): number => b.at - a.at || (a.id < b.id ? -1 : 1);
  out.done.sort(newest);
  out.failed.sort(newest);
  out.open.sort(newest);
  return out;
}

const finishedState = (job: Job): ItemState =>
  job.failed ? 'error' : job.stopped ? 'stopped' : 'done';

function openState(job: Job): ItemState {
  if (job.column === 'waiting') return job.waits[0]?.kind === 'ask' ? 'question' : 'approval';
  return job.steps.some((x) => x.state === 'running') ? 'running' : 'queued';
}

function rowOf(jobs: readonly Scoped[], w: Window, now: number, current: boolean): ScopeRow {
  const l = itemsOf(jobs, w, now, current);
  return {
    totals: windowTotals(
      jobs.flatMap((j) => j.sessions),
      w,
      now,
    ),
    done: l.done.length,
    open: l.open.length,
    failed: l.failed.length,
  };
}

/** The jobs with a step on the island, with that island's sessions; '' = the whole fleet. */
const scoped = (jobs: readonly Job[], island: FleetIsland | ''): Scoped[] =>
  jobs
    .filter((job) => !island || job.steps.some((x) => x.island === island))
    .map((job) => ({
      job,
      sessions: sessionsOfJob(job).filter((s) => !island || s.island === island),
    }));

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
  const jobs = buildJobs(
    {
      sessions: new Map(all.map((s) => [s.id, s])),
      requests: i.requests ?? new Map(),
      gates: new Map([...i.gates].map((g) => [g.id, g])),
      chat: { routes: i.routes ?? [] },
    },
    now,
  );
  const mine = scoped(jobs, spec.island);
  const current = spec.back === 0;
  const listed = all.filter((s) => s.source === 'terminal').length;
  const windowOf = (back: number, kind: ReportKind = spec.kind): Window =>
    reportWindow(kind, back, now, tzMin, weekDays);
  const w = windowOf(spec.back);
  const coverage = coverageOf(w, i, listed);
  const lists = itemsOf(mine, w, now, current);
  const totals = windowTotals(scope, w, now);

  const islands = spec.island
    ? []
    : THEME_IDS.map((island) => ({
        island,
        ...rowOf(scoped(jobs, island), w, now, current),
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
      ...rowOf(mine, win, now, back === 0),
    });
  }

  const before = windowOf(spec.back + 1);
  const panelOnly = gaps(coverageOf(before, i, listed));
  const compared = panelOnly
    ? mine
        .filter((j) => !j.job.terminal)
        .map((j) => ({ ...j, sessions: j.sessions.filter((s) => s.source !== 'terminal') }))
    : mine;
  const previous = rowOf(compared, before, now, false);
  const change = previous.totals.sessions
    ? { previous, current: rowOf(compared, w, now, current), panelOnly }
    : null;

  return {
    spec,
    window: w,
    label: periodLabel(spec, w, tzMin),
    running: current,
    totals,
    finished: lists.done.length + lists.failed.length,
    waiting: lists.open.filter((x) => x.state === 'approval' || x.state === 'question').length,
    runningJobs: lists.open.filter((x) => x.state === 'running' || x.state === 'queued').length,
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

export const workText = (ms: number): string => (ms < 60_000 ? ST.short : formatRunTime(ms / 1000));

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
  if (!t.sessions && !(r.open + r.finished)) return cover ? [cover] : [];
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
  /** Said under the value: what of it went wrong. */
  note?: string;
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
  const ended = (x: ScopeRow): number => x.done + x.failed;
  // waiting and running are a state of now: the previous period has nothing to compare them with
  const now: Tile[] = r.running
    ? [
        { id: 'waiting', value: String(r.waiting) },
        { id: 'running', value: String(r.runningJobs) },
      ]
    : [{ id: 'open', value: String(r.open) }];
  return [
    ...now,
    {
      ...tile('finished', String(r.finished), (x) => String(ended(x)), ended),
      ...(r.failed ? { note: R.failedOf(r.failed) } : {}),
    },
    tile(
      'work',
      workText(r.totals.workMs),
      (x) => workText(x.totals.workMs),
      (x) => x.totals.workMs,
    ),
    tile('cost', costText(r.totals), (x) => costText(x.totals)),
    tile(
      'steps',
      String(r.totals.sessions),
      (x) => String(x.totals.sessions),
      (x) => x.totals.sessions,
    ),
    tile('turns', turnsText(r.totals), (x) => turnsText(x.totals)),
  ];
}

/** Nothing to show: no step ran in the period and no job waits, runs or ended in it. */
export const reportEmpty = (r: Report): boolean => !r.totals.sessions && !(r.open + r.finished);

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
  if (reportEmpty(r)) return `${[out[0], R.empty, ...notes].join('\n\n')}\n`;
  out.push(
    `## ${M.summary}`,
    reportTiles(r)
      .map((t) => {
        const more = [t.note, t.was].filter(Boolean).map((x) => mdText(x!));
        return `- ${R.tiles[t.id]}: ${mdText(t.value)}${more.length ? ` (${more.join(', ')})` : ''}`;
      })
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
