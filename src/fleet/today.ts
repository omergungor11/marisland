/**
 * TASK-757: what Bugün shows under the waiting jobs: the running and today's finished ones as short
 * rows, and which of the empty pages it is. Pure, no DOM. Numbers are `counts.ts`; what waits is
 * `inbox.ts`.
 */
import { CONTINUE } from '../content/continue.ts';
import { ADMIN } from '../content/fleet.ts';
import { TODAY as T } from '../content/inbox.ts';
import { THEMES } from '../content/themes.ts';
import { countJobs, groupOfJob, type Counts } from './counts.ts';
import { jobActions } from './job-actions.ts';
import { questionText } from './inbox.ts';
import { buildJobs, currentStep, resultText, type Job, type JobStep } from './jobs.ts';
import type { FleetIsland } from './protocol.ts';
import { reasonText } from './reason.ts';
import { workText } from './report.ts';
import { clipWords, tidyPaths } from './report-text.ts';
import { formatDuration, resultBar } from './rows.ts';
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
  /** "Devam et" can: its page says what that does. */
  more: boolean;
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

/** What a step at work does now. */
export function doingOf(step: JobStep | undefined): string {
  const s = step?.session;
  return step?.state === 'queued'
    ? T.queued
    : step?.state === 'handoff'
      ? T.handoff
      : doingText(s?.lastLine, !!s && isTerminal(s));
}

function finishedLine(job: Job): string {
  if (job.paused) return CONTINUE.turns.line;
  // its copy has a row of its own
  if (job.steps.some((x) => x.session?.continued)) return CONTINUE.continuedLine;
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

/** Today's stand under "Bugün bitti": a clock time stands alone. */
const endedText = (at: number, now: number, tzMin: number): string =>
  at >= dayStart(now, tzMin) && now - at >= ADMIN.sessions.ago.minutesUpTo * 60_000
    ? clockTime(at, tzMin)
    : relTime(at, now, tzMin);

/** One job as a row: the same words in Bugün and in İşler (TASK-759). */
export function jobRow(job: Job, now: number, tzMin: number, connected: boolean): TodayRow {
  const row = { id: job.id, title: job.title, cut: false, retry: false, more: false };
  if (job.column === 'waiting') {
    const it = job.waits[0];
    return {
      ...row,
      island:
        it.kind === 'gate'
          ? it.gate.fromIsland
          : it.kind === 'ask'
            ? it.session.island
            : job.steps[0].island,
      line: questionText(it),
      time: formatDuration(now - it.since),
    };
  }
  if (job.column === 'running') {
    const step = currentStep(job);
    return {
      ...row,
      island: (step ?? job.steps[0]).island,
      line: job.idle ? T.turn : doingOf(step),
      time: job.idle ? relTime(job.updatedAt, now, tzMin) : workText(job.totals.workMs),
    };
  }
  const main = jobActions(job, { connected, pinned: false, archived: false }).main;
  return {
    ...row,
    island: job.steps[0].island,
    line: finishedLine(job),
    time: endedText(job.endedAt ?? job.updatedAt, now, tzMin),
    cut: job.failed,
    retry: job.failed && main === 'retry',
    more: main === 'more',
  };
}

/** `archive`: jobs the user put away in İşler; they have no row and are not counted. */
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
  const urgent = (j: Job): number => Number(j.failed || !!j.paused);
  const running = of('running').sort((a, b) => b.startedAt - a.startedAt || tie(a, b));
  const finished = of('finished')
    .filter((j) => !archive.has(j.id))
    .sort((a, b) => urgent(b) - urgent(a) || ended(b) - ended(a) || tie(a, b));
  return {
    link: store.connected ? 'on' : store.ready ? 'lost' : 'none',
    counts: countJobs(jobs, now, tzMin, archive),
    running: running.slice(0, T.rows).map((j) => jobRow(j, now, tzMin, store.connected)),
    finished: finished.slice(0, T.rows).map((j) => jobRow(j, now, tzMin, store.connected)),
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
