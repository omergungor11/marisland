/**
 * Cost / time counters (TASK-634). Pure: no DOM, no clock; `now` and the time zone come in, so the
 * panel strip and the reports (TASK-732, Node) count the same way.
 *
 * Rules (a window is `[from, to)`):
 * - time: a session's runs clipped to the window, so midnight splits it. Parallel sessions add up.
 *   A record without `runs` (terminal, older bridge) is timed from its start to its last activity
 *   (to `now` while it runs), idle time included (`estimated`).
 * - such spans of one request are merged, never added: a terminal subagent works inside its main
 *   thread's span, a hand-off child inside its waiting parent's. Island totals merge inside the
 *   island only, so the islands can add up to more than the fleet.
 * - cost and turns have no time of their own: a run's count in the window its end falls in. A
 *   parent's cost does not contain its children's (separate processes), so they add up.
 * - cost is never invented: terminal sessions have none, a run without a `result` has none yet.
 *   Both are counted, so the reader can say what the total leaves out.
 */
import type { FleetIsland, FleetRun, FleetSession } from './protocol.ts';

const DAY = 86_400_000;

/** Start of the local day holding `t` (local = UTC + `tzMin`). */
export const dayStart = (t: number, tzMin: number): number => {
  const off = tzMin * 60_000;
  return Math.floor((t + off) / DAY) * DAY - off;
};

export interface Window {
  from: number;
  to: number;
}

/** Today since local midnight, and the rolling last `weekDays` × 24 h; both hold `now`. */
export const periodWindows = (
  now: number,
  tzMin: number,
  weekDays: number,
): { today: Window; week: Window } => ({
  today: { from: dayStart(now, tzMin), to: now + 1 },
  week: { from: now - weekDays * DAY, to: now + 1 },
});

export interface Totals {
  /** Sessions active in the window (children and subagents count as sessions). */
  sessions: number;
  /** Of those, the ones with a parent. */
  children: number;
  /** The known cost; null when no session's cost is known. */
  costUsd: number | null;
  /** Bridge sessions with a run whose cost is not known (still running, or ended without one). */
  costUnknown: number;
  /** Terminal sessions: never a cost, turns a lower bound. */
  terminal: number;
  turns: number;
  /** `turns` is a lower bound (a terminal session or an open run is in it). */
  turnsAtLeast: boolean;
  workMs: number;
  /** Sessions timed by their span (no `runs`): idle time included. */
  estimated: number;
  /** The session with the most time inside the window. */
  longest: { id: string; ms: number } | null;
}

const busy = (s: FleetSession): boolean => s.status === 'running' || s.status === 'queued';

/** The session's runs, or its whole span as one (cost and turns are the session's totals). */
function runsOf(s: FleetSession, now: number): { from: number; to: number; run: FleetRun }[] {
  const open = busy(s) ? now : s.updatedAt;
  const list: FleetRun[] = s.runs?.length
    ? s.runs
    : [
        {
          from: s.startedAt,
          to: s.endedAt ?? (busy(s) ? undefined : s.updatedAt),
          turns: s.turns,
          ...(s.costUsd !== undefined ? { costUsd: s.costUsd } : {}),
        },
      ];
  return list.map((run) => ({ from: run.from, to: Math.max(run.from, run.to ?? open), run }));
}

/** Length of the union of `spans` (sorted in place). */
function unionMs(spans: [number, number][]): number {
  spans.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = -Infinity;
  for (const [from, to] of spans) {
    if (to <= end) continue;
    total += to - Math.max(from, end);
    end = to;
  }
  return total;
}

export function windowTotals(sessions: Iterable<FleetSession>, w: Window, now: number): Totals {
  const t: Totals = {
    sessions: 0,
    children: 0,
    costUsd: null,
    costUnknown: 0,
    terminal: 0,
    turns: 0,
    turnsAtLeast: false,
    workMs: 0,
    estimated: 0,
    longest: null,
  };
  const groups = new Map<string, [number, number][]>();
  for (const s of sessions) {
    const runs = runsOf(s, now).filter((r) => r.from < w.to && r.to >= w.from);
    if (!runs.length) continue;
    const term = s.source === 'terminal';
    t.sessions++;
    if (s.parentId) t.children++;
    if (term) t.terminal++;
    if (!s.runs?.length) t.estimated++;

    let own = 0;
    let unknown = false;
    const key = s.runs?.length ? `s:${s.id}` : `r:${s.requestId}`;
    const spans = groups.get(key) ?? [];
    groups.set(key, spans);
    for (const r of runs) {
      const span: [number, number] = [Math.max(r.from, w.from), Math.min(r.to, w.to)];
      spans.push(span);
      own += span[1] - span[0];
      // cost and turns belong to the window the run ends in
      if (r.to >= w.to) continue;
      t.turns += r.run.turns ?? 0;
      if (term) continue;
      if (r.run.costUsd === undefined) unknown = true;
      else t.costUsd = (t.costUsd ?? 0) + r.run.costUsd;
      if (r.run.to === undefined && busy(s)) t.turnsAtLeast = true;
    }
    if (unknown) t.costUnknown++;
    if (!t.longest || own > t.longest.ms) t.longest = { id: s.id, ms: own };
  }
  for (const spans of groups.values()) t.workMs += unionMs(spans);
  t.turnsAtLeast ||= t.terminal > 0;
  return t;
}

export interface PeriodTotals {
  today: Totals;
  week: Totals;
}

export interface FleetStats extends PeriodTotals {
  /** Islands with a session in the last `weekDays`. */
  islands: Map<FleetIsland, PeriodTotals>;
}

export interface StatsClock {
  now: number;
  /** Minutes east of UTC. */
  tzMin: number;
  weekDays: number;
}

export function fleetStats(sessions: Iterable<FleetSession>, c: StatsClock): FleetStats {
  const w = periodWindows(c.now, c.tzMin, c.weekDays);
  const of = (list: readonly FleetSession[]): PeriodTotals => ({
    today: windowTotals(list, w.today, c.now),
    week: windowTotals(list, w.week, c.now),
  });
  const all = [...sessions];
  const by = new Map<FleetIsland, FleetSession[]>();
  for (const s of all) {
    const list = by.get(s.island) ?? [];
    by.set(s.island, list);
    list.push(s);
  }
  const islands = new Map<FleetIsland, PeriodTotals>();
  for (const [island, list] of by) {
    const totals = of(list);
    if (totals.week.sessions) islands.set(island, totals);
  }
  return { ...of(all), islands };
}

export interface LongLimits {
  /** A run of a bridge session or of a terminal subagent (ms). */
  runMs: number;
  /** A terminal main thread, which stays open between prompts (ms since it opened). */
  openMs: number;
}

/** How long a working session has gone on when that is past its limit, else null. */
export function longRunning(s: FleetSession, now: number, limits: LongLimits): number | null {
  if (!busy(s)) return null;
  const last = s.runs?.[s.runs.length - 1];
  const ms = now - (last ? last.from : s.startedAt);
  const limit = s.source === 'terminal' && !s.parentId ? limits.openMs : limits.runMs;
  return ms > limit ? ms : null;
}
