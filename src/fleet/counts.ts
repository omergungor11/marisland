/**
 * TASK-755: the one count every screen shows, in **jobs** (`jobs.ts`), never in sessions or steps.
 * Pure, no DOM.
 *
 * A job is in at most one group:
 *   waiting  — something of it needs the user (`inbox.ts`); wins over running
 *   running  — a session of it is live (queued and waiting-for-a-hand-off included), none asks
 *   finished — nothing is live and it ended since local midnight; failed and stopped ones are in
 *              here and counted once more on their own
 *
 * A terminal job whose turn merely ended is in **none**: it is open, nothing runs and nothing is
 * asked. İşler lists it apart ("Açık terminal, sıra sende"), the report says how many there are.
 * A job that ended before today is in none either, and so is one the user archived: it has no row
 * (TASK-761). The report still counts it, it tells what was done.
 */
import { buildJobs, isArchived, type Board, type Job } from './jobs.ts';
import { isLive, type FleetIsland } from './protocol.ts';
import { dayStart } from './stats.ts';

export type JobGroup = 'waiting' | 'running' | 'finished';

export interface Counts {
  waiting: number;
  running: number;
  finished: number;
  /** Of `finished`: a step ended in an error. */
  failed: number;
  /** Of `finished`: stopped, none failed. */
  stopped: number;
}

/** `from`: the earliest end that still counts as finished. */
export function groupOfJob(job: Job, from: number): JobGroup | null {
  if (job.column === 'waiting') return 'waiting';
  if (job.column === 'running') return job.idle ? null : 'running';
  return (job.endedAt ?? job.updatedAt) >= from ? 'finished' : null;
}

/** `archive`: jobs the user put away in İşler. */
export function countJobs(
  jobs: readonly Job[],
  now: number,
  tzMin: number,
  archive?: ReadonlySet<string>,
): Counts {
  const from = dayStart(now, tzMin);
  const c: Counts = { waiting: 0, running: 0, finished: 0, failed: 0, stopped: 0 };
  for (const j of jobs) {
    const g = groupOfJob(j, from);
    if (!g || isArchived(j, archive)) continue;
    c[g]++;
    if (g !== 'finished') continue;
    if (j.failed) c.failed++;
    else if (j.stopped) c.stopped++;
  }
  return c;
}

export const storeCounts = (
  store: Parameters<typeof buildJobs>[0],
  now: number,
  tzMin: number,
  archive?: ReadonlySet<string>,
): Counts => countJobs(buildJobs(store, now), now, tzMin, archive);

/** İşler: the three columns as their heads count them (the board's filters already applied). */
export const boardCounts = (board: Board, now: number, tzMin: number): Counts =>
  countJobs([...board.waiting, ...board.running, ...board.done], now, tzMin);

/** Jobs with work going on on that island right now. */
export const runningOn = (jobs: readonly Job[], island: FleetIsland): number =>
  jobs.filter(
    (j) =>
      groupOfJob(j, 0) === 'running' &&
      j.steps.some((x) => x.island === island && x.session !== null && isLive(x.session)),
  ).length;
