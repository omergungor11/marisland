/**
 * TASK-745: what a job of the İşler tab offers, by its state. Pure, no DOM. Nothing is offered that
 * the bridge would refuse: no command for a terminal session or for a route that is not over, "reply"
 * and "try again" only once nothing of the job is live.
 */
import type { Job } from './jobs.ts';
import { isLive, type FleetSession, type RouteRun } from './protocol.ts';
import { isTerminal } from './state.ts';

export type JobAct =
  | 'decide'
  | 'ask'
  | 'route'
  | 'term'
  | 'reply'
  | 'stop'
  | 'retry'
  | 'more'
  | 'pin'
  | 'unpin'
  | 'archive'
  | 'unarchive';

export interface JobActions {
  /** The one button of the card. */
  main: JobAct | null;
  /** Behind "…". */
  menu: JobAct[];
}

export const routeOpen = (run: RouteRun | undefined): boolean =>
  run?.status === 'running' || run?.status === 'paused' || run?.status === 'interrupted';

const own = (job: Job): FleetSession[] =>
  job.steps.flatMap((x) => (x.session && !isTerminal(x.session) ? [x.session] : []));

/**
 * What "Durdur" stops, in tree order: a parent before its children, so the report of a stopped child
 * finds nobody to wake.
 */
export const stopTargets = (job: Job): string[] =>
  own(job)
    .filter(isLive)
    .map((s) => s.id);

/** The session a reply goes to: the latest at the top of the tree, the one the card quotes. */
export const replyTarget = (job: Job): FleetSession | null =>
  job.steps.filter((x) => x.depth === 0 && x.session && !isTerminal(x.session)).at(-1)?.session ??
  null;

/**
 * The session "Tekrar dene" copies: the one the user's request started. Not for a route, it has several;
 * not for a copy of a terminal job, which is nothing without that job's conversation.
 */
export function retryTarget(job: Job): FleetSession | null {
  const s = own(job)[0];
  return s && !s.from ? s : null;
}

/** The session "Terminalde aç" shows: the one at work, else the one that waits, else the latest. */
export function termTarget(job: Job): FleetSession | null {
  const all = job.steps.flatMap((x) => (x.session ? [x.session] : []));
  return (
    all.find((s) => s.status === 'running') ??
    all.find((s) => s.status === 'waiting') ??
    replyTarget(job) ??
    all.at(-1) ??
    null
  );
}

export function jobActions(
  job: Job,
  /** `term`: the dock strip is on screen (TASK-746). */
  c: { connected: boolean; pinned: boolean; archived: boolean; term?: boolean },
): JobActions {
  const open = routeOpen(job.route);
  const bridge = c.connected && !job.terminal && !open;
  const done = job.column === 'done';
  const stop = bridge && stopTargets(job).length > 0;
  const reply = bridge && done && replyTarget(job) !== null;
  const retry = bridge && done && !job.route && retryTarget(job) !== null;

  const wait = job.waits[0]?.kind;
  const main: JobAct | null = wait
    ? wait === 'gate'
      ? 'decide'
      : wait
    : open
      ? 'route'
      : stop
        ? 'stop'
        : reply && job.paused
          ? 'more'
          : retry && (job.failed || job.stopped)
            ? 'retry'
            : job.route && (job.failed || job.stopped)
              ? 'route'
              : reply
                ? 'reply'
                : null;
  const list: (JobAct | false)[] = [
    job.route !== undefined && 'route',
    reply && 'reply',
    retry && 'retry',
    stop && 'stop',
    !!c.term && termTarget(job) !== null && 'term',
    c.pinned ? 'unpin' : 'pin',
    done && (c.archived ? 'unarchive' : 'archive'),
  ];
  return { main, menu: list.filter((a): a is JobAct => a !== false && a !== main) };
}
