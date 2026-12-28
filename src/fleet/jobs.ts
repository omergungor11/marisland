/**
 * TASK-744 (D-221): the İşler tab counts in jobs, not sessions. A job is one request with all its
 * sessions and hand-off gates (a terminal job: the main thread with its subagents). Pure, no DOM.
 *
 * Nothing is decided twice: what waits for the user is `inbox.ts`, a step's state `state.ts`, time,
 * cost and turns `stats.ts`, the tree order `rows.ts`.
 */
import { CONTINUE } from '../content/continue.ts';
import { ADMIN, FLEET_PANEL } from '../content/fleet.ts';
import { JOBS as J, TERMINAL_VIEW, type WorkState } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { inboxItems, jobOf, type InboxItem } from './inbox.ts';
import {
  isLive,
  type FleetGate,
  type FleetIsland,
  type FleetRequest,
  type FleetSession,
  type RouteRun,
} from './protocol.ts';
import { reasonText } from './reason.ts';
import { clipWords, tidyPaths } from './report-text.ts';
import { fold, requestTree, resultBar } from './rows.ts';
import { byItself, isTerminal, outOfTurns, workState } from './state.ts';
import { dayStart, windowTotals, type Totals } from './stats.ts';

const DAY = 86_400_000;

type Store = {
  readonly sessions: ReadonlyMap<string, FleetSession>;
  readonly requests: ReadonlyMap<string, FleetRequest>;
  readonly gates: ReadonlyMap<string, FleetGate>;
  /** TASK-745: approved routes; unset: an older bridge. */
  readonly chat?: { readonly routes?: readonly RouteRun[] };
};

export type JobColumn = 'waiting' | 'running' | 'done';

export interface JobStep {
  /** Session id, or `g:<gate id>`. */
  key: string;
  island: FleetIsland;
  /** null: the target of a pending hand-off, no session yet. */
  session: FleetSession | null;
  gate: FleetGate | null;
  state: WorkState | 'planned';
  /** Hand-off depth inside the job. */
  depth: number;
}

/** What a job waits for: its items of the inbox. */
export type JobWait = InboxItem;

export interface Job {
  /** The request's id (terminal: the main thread's). */
  id: string;
  title: string;
  /** In tree order, pending hand-off targets last. */
  steps: JobStep[];
  column: JobColumn;
  /** In the running column, but only open terminals whose turn ended: nothing runs. */
  idle: boolean;
  /** A step ended in an error. */
  failed: boolean;
  /** TASK-763: over, but this step only used up its turns: one press goes on ('' none). */
  paused: string;
  /** A step was stopped and none failed. */
  stopped: boolean;
  /** Its items of the inbox, oldest first; without any, its held route. */
  waits: JobWait[];
  /** The approved route this job is, over or not (TASK-745). */
  route?: RouteRun;
  /** A terminal session's job: view only. */
  terminal: boolean;
  scheduled: boolean;
  /** `FleetProject.id`. */
  project?: string;
  /** Terminal jobs: the last segment of the working directory. */
  projectName?: string;
  startedAt: number;
  updatedAt: number;
  /** null while anything of it is live. */
  endedAt: number | null;
  totals: Totals;
  /** Changed files of all steps, each once. */
  files: string[];
  moreFiles: number;
}

/** A session's `## Özet`: the report's, else the one line kept before TASK-744. */
export const summaryText = (s: FleetSession): string =>
  tidyPaths(s.report?.summary ?? s.summary ?? '');

function steps(sessions: FleetSession[], gates: FleetGate[], requestId: string): JobStep[] {
  const gated = new Set(gates.map((g) => g.fromSessionId));
  const tree = requestTree({ sessions: new Map(sessions.map((s) => [s.id, s])) }, requestId);
  // a broken record whose parents form a ring has no root: it is still part of the job
  const seen = new Set(tree.map((r) => r.session.id));
  const all = [
    ...tree,
    ...sessions.filter((s) => !seen.has(s.id)).map((session) => ({ session, depth: 0 })),
  ];
  const out: JobStep[] = all.map(({ session: s, depth }) => ({
    key: s.id,
    island: s.island,
    session: s,
    gate: null,
    state: workState(s, gated.has(s.id) ? 1 : 0),
    depth,
  }));
  for (const g of [...gates].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))) {
    const parent = out.find((x) => x.key === g.fromSessionId);
    out.push({
      key: `g:${g.id}`,
      island: g.toIsland,
      session: null,
      gate: g,
      state: 'planned',
      depth: parent ? parent.depth + 1 : 0,
    });
  }
  return out;
}

const group = <T>(items: Iterable<T>, key: (x: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const x of items) {
    const list = out.get(key(x));
    if (list) list.push(x);
    else out.set(key(x), [x]);
  }
  return out;
};

/** Every job of the store, unordered. A request without a session or a pending gate has none. */
export function buildJobs(store: Store, now: number): Job[] {
  const sessions = group(store.sessions.values(), (s) => s.requestId);
  const gates = group(
    [...store.gates.values()].filter((g) => g.status === 'pending'),
    (g) => g.requestId,
  );
  const waits = group(inboxItems(store), jobOf);
  const routes = new Map((store.chat?.routes ?? []).map((r) => [r.id, r]));
  const ids = new Set([...sessions.keys(), ...gates.keys()]);
  return [...ids].map((id) => {
    const mine = sessions.get(id) ?? [];
    const pending = gates.get(id) ?? [];
    const list = steps(mine, pending, id);
    const root = list.find((x) => x.session)?.session ?? null;
    const route = routes.get(id);
    const waiting: JobWait[] = waits.get(id) ?? [];
    const live = mine.filter(isLive);
    const column: JobColumn = waiting.length ? 'waiting' : live.length ? 'running' : 'done';
    const failed = mine.some((s) => s.status === 'error' && !outOfTurns(s));
    const paused = failed || column !== 'done' ? undefined : mine.find(outOfTurns);
    const project = root?.project ?? mine.find((s) => s.project)?.project;
    const projectName = root?.projectName ?? mine.find((s) => s.projectName)?.projectName;
    const files = [...new Set(mine.flatMap((s) => s.report?.files ?? []))];
    const title =
      store.requests.get(id)?.title ?? root?.title ?? pending[0]?.prompt.split('\n')[0] ?? id;
    return {
      id,
      title: clipWords(tidyPaths(title), J.titleMax),
      steps: list,
      column,
      idle: column === 'running' && live.every((s) => workState(s, 0) === 'turn'),
      failed,
      paused: paused?.id ?? '',
      stopped: !failed && mine.some((s) => s.status === 'stopped'),
      waits: waiting,
      ...(route ? { route } : {}),
      terminal: root ? isTerminal(root) : false,
      scheduled: mine.some(byItself),
      ...(project ? { project } : {}),
      ...(projectName ? { projectName } : {}),
      startedAt: Math.min(...mine.map((s) => s.startedAt), ...pending.map((g) => g.createdAt)),
      updatedAt: Math.max(...mine.map((s) => s.updatedAt), ...pending.map((g) => g.createdAt)),
      endedAt:
        live.length || !mine.length ? null : Math.max(...mine.map((s) => s.endedAt ?? s.updatedAt)),
      totals: windowTotals(mine, { from: 0, to: now + 1 }, now),
      files,
      moreFiles: mine.reduce((n, s) => n + (s.report?.moreFiles ?? 0), 0),
    };
  });
}

const island = (t: FleetIsland): string => THEMES[t].displayName;
const one = (text: string): string =>
  clipWords(tidyPaths(text).replace(/\s+/g, ' ').trim(), J.lineMax);

/** What a waiting job asks, in one sentence. */
export const waitText = (it: JobWait): string =>
  it.kind === 'gate'
    ? one(J.gate(island(it.gate.toIsland), tidyPaths(it.gate.prompt)))
    : it.kind === 'ask'
      ? J.ask(it.what)
      : one(it.run.status === 'paused' ? J.routePaused(it.run.why ?? '') : J.routeCut);

/** What a live step does right now. */
function doing(step: JobStep): string {
  const s = step.session as FleetSession;
  if (step.state === 'queued') return J.queued;
  if (step.state === 'handoff') return J.handoff;
  if (!s.lastLine) return J.working;
  return isTerminal(s) ? TERMINAL_VIEW.lastTool(s.lastLine) : resultBar(s.lastLine);
}

/** What a job came to: the report that closes it, else the latest one that has any; else ''. */
export function resultText(job: Job): string {
  const real = job.steps.filter((x): x is JobStep & { session: FleetSession } => !!x.session);
  // the root's report closes a chain, that of its last step a route
  const top = real.filter((x) => x.depth === 0).at(-1);
  return (
    (top && summaryText(top.session)) ||
    ([...real]
      .reverse()
      .map((x) => summaryText(x.session))
      .find(Boolean) ??
      '')
  );
}

/** The step a running job is at: the one that works, else the next one to. */
export function currentStep(job: Job): JobStep | undefined {
  const real = job.steps.filter((x) => x.session);
  const by = (w: WorkState): JobStep | undefined => real.filter((x) => x.state === w).at(-1);
  return by('running') ?? by('queued') ?? by('handoff') ?? real.at(-1);
}

/** The card's sentence: the question while it waits, what runs while it does, then the result. */
export function jobLine(job: Job): string {
  if (job.column === 'waiting') return waitText(job.waits[0]);
  const real = job.steps.filter((x): x is JobStep & { session: FleetSession } => !!x.session);
  if (job.column === 'running') {
    if (job.idle) return J.turn;
    const step = currentStep(job);
    return step ? one(J.doing(island(step.island), doing(step))) : J.working;
  }
  if (job.failed) {
    const bad = real.find((x) => x.session.status === 'error') as (typeof real)[number];
    const why = reasonText(bad.session.reason);
    return one(J.error(real.length > 1 ? J.doing(island(bad.island), why) : why));
  }
  if (job.paused) return CONTINUE.turns.line;
  const text = resultText(job);
  if (job.stopped) return text ? one(`${J.stopped} ${text}`) : J.stopped;
  if (text) return one(text);
  return job.terminal ? J.terminalNoSummary : J.noSummary;
}

export type JobSort = (typeof ADMIN.sessions.sort)[number][0];
export type JobPeriod = (typeof ADMIN.sessions.period)[number][0];

/** `project`: `PROJECT_ALL`, `PROJECT_NONE` (jobs without one) or a `FleetProject.id`. */
export const PROJECT_ALL = '*';
export const PROJECT_NONE = '';

export interface JobFilters {
  /** Empty: every island. A job matches when any of its steps is on one. */
  islands: readonly FleetIsland[];
  project: string;
  period: JobPeriod;
  failedOnly: boolean;
  /** Only the archived ones (TASK-745). */
  archived: boolean;
  sort: JobSort;
}

export const DEFAULT_FILTERS: JobFilters = {
  islands: [],
  project: PROJECT_ALL,
  period: 'all',
  failedOnly: false,
  archived: false,
  sort: 'new',
};

/** Whether anything besides the sort narrows the board. */
export const filtersActive = (f: JobFilters): boolean =>
  f.islands.length > 0 ||
  f.project !== PROJECT_ALL ||
  f.period !== 'all' ||
  f.failedOnly ||
  f.archived;

export interface JobQuery {
  filters: JobFilters;
  query: string;
  now: number;
  /** Minutes east of UTC, for the "Bugün" boundary. */
  tzMin: number;
  /** Island and project names as the caller shows them. */
  islandName(t: FleetIsland): string;
  projectName(id: string): string;
  /** TASK-745: this browser's marks (`job-marks.ts`). */
  pins?: ReadonlySet<string>;
  archive?: ReadonlySet<string>;
}

/** Archived is a finished job's state: one that runs or waits again shows as any other. */
export const isArchived = (job: Job, archive: ReadonlySet<string> | undefined): boolean =>
  job.column === 'done' && (archive?.has(job.id) ?? false);

/** Every word of the query (Turkish-folded) somewhere in the job: titles, agents, islands, results. */
function matches(job: Job, c: JobQuery): boolean {
  const words = fold(c.query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(
    [
      job.title,
      job.id,
      job.project ? c.projectName(job.project) : '',
      job.projectName ?? '',
      job.terminal ? 'terminal' : '',
      ...job.steps.flatMap((x) => {
        const s = x.session;
        return [
          x.island,
          island(x.island),
          c.islandName(x.island),
          ...(s
            ? [s.id, s.title, s.agent, s.status, FLEET_PANEL.statusLabel[s.status]]
            : [x.gate?.prompt ?? '']),
          s?.lastLine ?? '',
          s ? summaryText(s) : '',
        ];
      }),
    ].join(' '),
  );
  return words.every((w) => hay.includes(w));
}

function keep(job: Job, c: JobQuery): boolean {
  const f = c.filters;
  if (isArchived(job, c.archive) !== f.archived) return false;
  if (f.islands.length && !job.steps.some((x) => f.islands.includes(x.island))) return false;
  if (f.project !== PROJECT_ALL && (job.project ?? PROJECT_NONE) !== f.project) return false;
  // by the last move: a job from yesterday that ran on today is today's
  if (f.period === 'today' && job.updatedAt < dayStart(c.now, c.tzMin)) return false;
  if (f.period === 'week' && job.updatedAt < c.now - ADMIN.sessions.weekDays * DAY) return false;
  if (f.failedOnly && !job.failed && !job.stopped) return false;
  return matches(job, c);
}

const sortKey = (sort: JobSort, j: Job): number =>
  sort === 'duration'
    ? j.totals.workMs
    : sort === 'cost'
      ? (j.totals.costUsd ?? 0)
      : sort === 'turns'
        ? j.totals.turns
        : j.column === 'done'
          ? (j.endedAt ?? j.updatedAt)
          : j.startedAt;

export interface Board {
  /** Pinned ones first in every column. Oldest wait first, as the inbox. */
  waiting: Job[];
  /** The working ones, then the open terminals that wait for nothing (`idle`). */
  running: Job[];
  /** Errors of the last 24 hours first. */
  done: Job[];
  shown: number;
  total: number;
}

export function boardOf(jobs: readonly Job[], c: JobQuery): Board {
  const out: Board = { waiting: [], running: [], done: [], shown: 0, total: jobs.length };
  for (const j of jobs)
    if (keep(j, c)) {
      out[j.column].push(j);
      out.shown++;
    }
  const pin = (a: Job, b: Job): number =>
    Number(c.pins?.has(b.id) ?? false) - Number(c.pins?.has(a.id) ?? false);
  const by = (a: Job, b: Job): number =>
    sortKey(c.filters.sort, b) - sortKey(c.filters.sort, a) || (a.id < b.id ? -1 : 1);
  out.waiting.sort(
    (a, b) => pin(a, b) || a.waits[0].since - b.waits[0].since || (a.id < b.id ? -1 : 1),
  );
  out.running.sort((a, b) => Number(a.idle) - Number(b.idle) || pin(a, b) || by(a, b));
  const fresh = (j: Job): number =>
    Number((j.failed || !!j.paused) && (j.endedAt ?? j.updatedAt) > c.now - DAY);
  out.done.sort((a, b) => pin(a, b) || fresh(b) - fresh(a) || by(a, b));
  return out;
}

/** Steps that ended well, of all of them ("2/3 adım"). */
export const stepsDone = (job: Job): number => job.steps.filter((x) => x.state === 'done').length;
