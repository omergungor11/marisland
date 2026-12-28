/**
 * TASK-757: what Bugün shows under the waiting jobs: the running and today's finished ones as short
 * rows, and which of the empty pages it is. Pure, no DOM. Numbers are `counts.ts`; what waits is
 * `inbox.ts`.
 */
import { ADMIN } from '../content/fleet.ts';
import { TODAY as T } from '../content/inbox.ts';
import { THEMES } from '../content/themes.ts';
import { countJobs, groupOfJob, type Counts } from './counts.ts';
import { jobActions } from './job-actions.ts';
import { buildJobs, currentStep, resultText, type Job } from './jobs.ts';
import type { FleetIsland } from './protocol.ts';
import { reasonText } from './reason.ts';
import { workText } from './report.ts';
import { clipWords, tidyPaths } from './report-text.ts';
import { resultBar } from './rows.ts';
import { clockTime, relTime } from './sessions.ts';
import { isTerminal } from './state.ts';
import { dayStart } from './stats.ts';

export interface TodayRow {
  /** The job's id. */
  id: string;
  island: FleetIsland;
  title: string;
  /** Running: what it does now. Finished: what came of it, or why it broke off. */
  line: string;
  /** Running: how long it has worked. Finished: when it ended. */
  time: string;
  /** A step of it ended in an error. */
  cut: boolean;
  /** "Tekrar dene" can be offered. */
  retry: boolean;
}

export interface Today {
  /** `none`: no bridge yet; `lost`: it was there, this is what it said last. */
  link: 'on' | 'lost' | 'none';
  counts: Counts;
  running: TodayRow[];
  finished: TodayRow[];
  /** There has never been a job. */
  first: boolean;
}

type Store = Parameters<typeof buildJobs>[0] & {
  readonly ready: boolean;
  readonly connected: boolean;
};

const line = (text: string): string =>
  clipWords(tidyPaths(text).replace(/\s+/g, ' ').trim(), T.lineMax);

/** A session's last line as something it does; its own sentence stays. `terminal`: a tool's name. */
export function doingText(last: string | undefined, terminal = false): string {
  if (!last) return T.starting;
  const known = T.doing.find(([re]) => re.test(last))?.[1];
  if (known) return known;
  if (terminal) return T.working;
  if (resultBar(last) !== last) return T.stepEnded;
  return line(last.replace(/[*`#]/g, '')) || T.working;
}

function runningRow(job: Job): Pick<TodayRow, 'island' | 'line' | 'time'> {
  const step = currentStep(job);
  const s = step?.session;
  return {
    island: (step ?? job.steps[0]).island,
    line:
      step?.state === 'queued'
        ? T.queued
        : step?.state === 'handoff'
          ? T.handoff
          : doingText(s?.lastLine, !!s && isTerminal(s)),
    time: workText(job.totals.workMs),
  };
}

function finishedLine(job: Job): string {
  if (job.failed) {
    const bad = job.steps.find((x) => x.session?.status === 'error');
    const why = reasonText(bad?.session?.reason);
    return line(
      bad && why && job.steps.length > 1
        ? T.cutAt(THEMES[bad.island].displayName, why)
        : T.cut(why),
    );
  }
  const text = resultText(job);
  if (job.stopped) return line(text ? `${T.stopped} ${text}` : T.stopped);
  return line(text) || T.noResult;
}

/** The column says "bugün": a clock time stands alone. */
const endedText = (at: number, now: number, tzMin: number): string =>
  now - at < ADMIN.sessions.ago.minutesUpTo * 60_000
    ? relTime(at, now, tzMin)
    : clockTime(at, tzMin);

/** `archive`: jobs the user put away in İşler; they have no row here. */
export function buildToday(
  store: Store,
  now: number,
  tzMin: number,
  archive: ReadonlySet<string> = new Set(),
): Today {
  const jobs = buildJobs(store, now);
  const from = dayStart(now, tzMin);
  const of = (g: 'running' | 'finished'): Job[] => jobs.filter((j) => groupOfJob(j, from) === g);
  const ended = (j: Job): number => j.endedAt ?? j.updatedAt;
  const tie = (a: Job, b: Job): number => (a.id < b.id ? -1 : 1);
  const running = of('running').sort((a, b) => b.startedAt - a.startedAt || tie(a, b));
  const finished = of('finished')
    .filter((j) => !archive.has(j.id))
    .sort((a, b) => Number(b.failed) - Number(a.failed) || ended(b) - ended(a) || tie(a, b));
  return {
    link: store.connected ? 'on' : store.ready ? 'lost' : 'none',
    counts: countJobs(jobs, now, tzMin),
    running: running.slice(0, T.rows).map((j) => ({
      id: j.id,
      title: j.title,
      ...runningRow(j),
      cut: false,
      retry: false,
    })),
    finished: finished.slice(0, T.rows).map((j) => ({
      id: j.id,
      island: j.steps[0].island,
      title: j.title,
      line: finishedLine(j),
      time: endedText(ended(j), now, tzMin),
      cut: j.failed,
      retry:
        j.failed &&
        jobActions(j, { connected: store.connected, pinned: false, archived: false }).main ===
          'retry',
    })),
    first: jobs.length === 0,
  };
}

/** The page's title: the answer to "what do I have to do now". */
export const todayTitle = (t: Pick<Today, 'link' | 'counts'>): string =>
  t.link === 'none'
    ? T.link.noneTitle
    : t.link === 'lost'
      ? T.link.lostTitle
      : T.waiting(t.counts.waiting);
