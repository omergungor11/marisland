/**
 * TASK-759: what the page of one job says, in the order it says it: where it stands, then what
 * matters for that state (the question, what it does now, the result, why it broke off), its files,
 * who did what, and the technical rest. Pure, no DOM. What a state is comes from `jobs.ts`; the words
 * of a question from `inbox.ts`; of a tool call from `today.ts`.
 */
import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { CONTINUE } from '../content/continue.ts';
import { CHAT_VIEW } from '../content/chat.ts';
import { TODAY } from '../content/inbox.ts';
import { JOBS, WORK_STATE, type WorkState } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { questionText } from './inbox.ts';
import {
  currentStep,
  PROJECT_ALL,
  PROJECT_NONE,
  resultText,
  summaryText,
  type Job,
  type JobFilters,
  type JobStep,
  type JobWait,
} from './jobs.ts';
import type { FleetIsland, FleetSession } from './protocol.ts';
import { reasonText } from './reason.ts';
import { costText, turnsText, workText } from './report.ts';
import { clipWords, tidyPaths } from './report-text.ts';
import { formatDuration, sentence, sessionSpan } from './rows.ts';
import { taskLine } from './route-view.ts';
import { relTime } from './sessions.ts';
import { isTerminal, whoOf } from './state.ts';
import { longRunning } from './stats.ts';
import { doingOf } from './today.ts';

const P = JOBS.page;
const N = P.facts;
const LONG = { runMs: ADMIN.stats.longRunMs, openMs: ADMIN.stats.longOpenMs };

export type JobKind = keyof typeof P.state;

export interface JobAsk {
  item: JobWait;
  kind: JobWait['kind'];
  question: string;
  /** What it is about; '' for a terminal job, whose form shows it (`ui/continue.ts`). */
  detail: string;
}

export interface ReportFile {
  /** Without its explanation. */
  path: string;
  name: string;
  note: string;
}

export interface JobFile extends ReportFile {
  /** Who wrote it: a report's path starts at its island. */
  island: FleetIsland;
}

export interface StepLine {
  key: string;
  /** null: a hand-off inside a plan's step, which has the number. */
  n: number | null;
  island: FleetIsland;
  text: string;
  state: WorkState | 'planned';
  stateText: string;
}

type Fact = readonly [string, string];

export interface StepTech {
  /** The session. */
  id: string;
  island: FleetIsland;
  title: string;
  terminal: boolean;
  facts: Fact[];
  /** Its whole summary, when the page shows another step's as the result. */
  summary: string;
  opened: readonly string[];
}

export interface JobView {
  kind: JobKind;
  /** Island · state · how long. */
  head: string;
  asks: JobAsk[];
  now: { text: string; step: string } | null;
  /** Used up its turns: what "Devam et" does. */
  paused: string;
  /** The copy of a terminal job: what the user answered, and that job. */
  mine: { answer: string; from: string; title: string } | null;
  why: string | null;
  result: { head: string; text: string } | null;
  files: JobFile[];
  moreFiles: number;
  next: string;
  /** The terminal session its form is about ('' none): the one that asks, else the main thread. */
  form: string;
  /** Empty for a job of one step. */
  steps: StepLine[];
  /** Of the whole job. */
  total: Fact[];
  tech: StepTech[];
}

const name = (t: FleetIsland): string => THEMES[t].displayName;
const dot = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** Never the bare word "default". */
export const agentText = (s: Pick<FleetSession, 'source' | 'agent' | 'projectName'>): string =>
  !isTerminal(s) && s.agent === 'default' ? P.agent : whoOf(s);

export const kindOf = (job: Job): JobKind =>
  job.column === 'waiting'
    ? 'waiting'
    : job.column === 'running'
      ? job.idle
        ? 'turn'
        : 'running'
      : job.failed
        ? 'cut'
        : job.paused
          ? 'paused'
          : job.stopped
            ? 'stopped'
            : 'done';

/** One line of a report's file list: "path — what it is". */
export function reportFile(line: string): ReportFile {
  const m = /^`?(.+?)`?(?:\s+[—–-]\s+|:\s+)(.+)$/.exec(line.trim());
  const path = (m ? m[1] : line).replace(/^`|`$/g, '').trim();
  return { path, name: path.split('/').filter(Boolean).at(-1) ?? path, note: m?.[2].trim() ?? '' };
}

/**
 * The knowledge base's name (`KbFile.path`) of a file a report names, '' when the panel cannot show
 * it. A session writes in its island's directory, so a plain path is looked up there first.
 */
export function kbPathOf(
  path: string,
  island: FleetIsland,
  known: { has(path: string): boolean },
): string {
  const p = path.replace(/^(…|\.)\//, '');
  const other = /^(?:fleet\/)?islands\/([^/]+)\/(.+)$/.exec(p);
  const tries = [other ? `island:${other[1]}/${other[2]}` : '', `island:${island}/${p}`, p];
  return tries.find((t) => known.has(t)) ?? '';
}

function filesOf(job: Job): JobFile[] {
  const out = new Map<string, JobFile>();
  for (const { session: s } of job.steps)
    for (const line of s?.report?.files ?? []) {
      const f = reportFile(line);
      const key = `${s!.island}:${f.path}`;
      if (!out.has(key)) out.set(key, { ...f, island: s!.island });
    }
  return [...out.values()];
}

const stateText = (w: WorkState | 'planned'): string =>
  w === 'planned' ? JOBS.planned : WORK_STATE.label[w];

const lineOf = (x: JobStep, n: number | null): StepLine => ({
  key: x.key,
  n,
  island: x.island,
  text: clipWords(
    taskLine(tidyPaths(x.session ? x.session.title : (x.gate?.prompt ?? ''))),
    JOBS.titleMax,
  ),
  state: x.state,
  stateText: stateText(x.state),
});

/** Who does what. A plan keeps the numbers of its card, with the steps still to come. */
function stepsOf(job: Job): StepLine[] {
  const run = job.route;
  if (!run) return job.steps.length > 1 ? job.steps.map((x, i) => lineOf(x, i + 1)) : [];
  const at = new Map(run.steps.map((s, i) => [s.sessionId, i]));
  const of = new Map<string, number>();
  const under: JobStep[][] = run.route.steps.map(() => []);
  // tree order: a parent comes before its children
  for (const x of job.steps) {
    const parent = x.session?.parentId ?? x.gate?.fromSessionId ?? '';
    const own = at.get(x.key);
    const i = own ?? of.get(parent) ?? under.length - 1;
    of.set(x.key, i);
    if (own === undefined) under[i]?.push(x);
  }
  return run.route.steps.flatMap((s, i) => {
    const r = run.steps[i];
    const session = job.steps.find((x) => x.key === r?.sessionId);
    const plan = r?.state ?? 'planned';
    const live = session && plan === 'running' ? session.state : plan;
    return [
      {
        key: `r:${i}`,
        n: i + 1,
        island: s.island,
        text: clipWords(taskLine(s.task), JOBS.titleMax),
        state: live,
        stateText: live === 'planned' ? CHAT_VIEW.route.state.planned : stateText(live),
      },
      ...(under[i] ?? []).map((x) => lineOf(x, null)),
    ];
  });
}

function whyOf(job: Job): string | null {
  if (job.column !== 'done') return null;
  if (job.stopped) return TODAY.stopped;
  if (!job.failed) return null;
  const bad = job.steps.find((x) => x.session?.status === 'error');
  const why = reasonText(bad?.session?.reason) || reasonText('?');
  return dot(job.steps.length > 1 && bad ? P.whyAt(name(bad.island), why) : sentence(why));
}

function resultOf(job: Job): JobView['result'] {
  if (job.column !== 'done') return null;
  const text = resultText(job);
  if (job.failed || job.stopped || job.paused) return text ? { head: P.part, text } : null;
  // its form shows the last thing it wrote
  if (job.terminal) return null;
  return { head: P.result, text: text || P.noResult };
}

function headOf(job: Job, kind: JobKind, now: number, tzMin: number): string {
  const all = [...new Set(job.steps.map((x) => (x.session ? x.island : null)))].filter(
    (t): t is FleetIsland => t !== null,
  );
  const shown = all.slice(0, P.islands).map(name).join(', ');
  const more = all.length - P.islands;
  const ended = relTime(job.endedAt ?? job.updatedAt, now, tzMin);
  return [
    more > 0 ? `${shown} ${P.moreIslands(more)}` : shown,
    P.state[kind],
    ...(kind === 'waiting'
      ? [formatDuration(now - job.waits[0].since)]
      : kind === 'running'
        ? [workText(job.totals.workMs)]
        : kind === 'turn'
          ? [relTime(job.updatedAt, now, tzMin)]
          : [P.took(workText(job.totals.workMs)), ended]),
  ]
    .filter(Boolean)
    .join(' · ');
}

const detailOf = (it: JobWait): string =>
  it.kind === 'gate'
    ? clipWords(tidyPaths(it.gate.prompt), ADMIN.sessions.promptMax)
    : it.kind === 'ask'
      ? ''
      : it.run.status === 'paused' && it.run.why
        ? sentence(dot(tidyPaths(it.run.why)))
        : '';

function techOf(s: FleetSession, now: number, tzMin: number, single: boolean): StepTech {
  const long = longRunning(s, now, LONG);
  const facts: Fact[] = [
    [N.agent, agentText(s)],
    ...(s.model ? [[N.model, s.model] as const] : []),
    [N.time, long === null ? sessionSpan(s, now) : P.long(sessionSpan(s, now))],
    ...(isTerminal(s)
      ? []
      : [
          [N.turns, FLEET_TERM.turns(s.turns)] as const,
          [N.cost, s.costUsd === undefined ? P.unknown : FLEET_TERM.cost(s.costUsd)] as const,
        ]),
    [N.started, relTime(s.startedAt, now, tzMin)],
    ...(s.reason ? [[N.reason, tidyPaths(s.reason)] as const] : []),
    ...(s.lastLine ? [[N.last, clipWords(tidyPaths(s.lastLine), JOBS.lineMax)] as const] : []),
    [N.session, s.id],
  ];
  return {
    id: s.id,
    island: s.island,
    title: tidyPaths(s.title),
    terminal: isTerminal(s),
    facts,
    summary: single ? '' : summaryText(s),
    opened: s.web?.opened ?? [],
  };
}

export function jobView(
  job: Job,
  now: number,
  tzMin: number,
  projectName: (id: string) => string,
): JobView {
  const kind = kindOf(job);
  const steps = stepsOf(job);
  const real = job.steps.flatMap((x) => (x.session ? [x.session] : []));
  const cur = currentStep(job);
  const numbered = steps.filter((x) => x.n !== null);
  const at = job.route
    ? job.route.steps.findIndex((s) => s.state === 'running')
    : job.steps.findIndex((x) => x === cur);
  const from = real[0]?.from;
  const ask = job.waits.find((x) => x.kind === 'ask');
  const project = job.project ? projectName(job.project) : (job.projectName ?? '');
  return {
    kind,
    head: headOf(job, kind, now, tzMin),
    asks: job.waits.map((item) => ({
      item,
      kind: item.kind,
      question: questionText(item),
      detail: detailOf(item),
    })),
    now:
      kind === 'running'
        ? {
            text: doingOf(cur),
            step: numbered.length > 1 && at >= 0 ? P.nowStep(at + 1, numbered.length) : '',
          }
        : kind === 'turn'
          ? { text: P.turn, step: '' }
          : null,
    paused: kind === 'paused' ? CONTINUE.turns.text : '',
    mine: from ? { answer: real[0]!.prompt ?? '', from: from.id, title: from.title } : null,
    form: job.terminal ? (ask?.session.id ?? job.id) : '',
    why: whyOf(job),
    result: resultOf(job),
    files: filesOf(job),
    moreFiles: job.moreFiles,
    next: tidyPaths(
      [...real]
        .reverse()
        .map((s) => s.report?.next ?? '')
        .find(Boolean) ?? '',
    ),
    steps,
    total: [
      ...(real.length > 1
        ? [
            [
              N.total,
              [
                workText(job.totals.workMs),
                job.terminal ? '' : JOBS.turns(turnsText(job.totals)),
                job.totals.costUsd === null ? '' : costText(job.totals),
              ]
                .filter(Boolean)
                .join(' · '),
            ] as const,
          ]
        : []),
      ...(project ? [[N.project, project] as const] : []),
      [N.by, job.scheduled ? P.bySchedule : job.terminal ? P.byTerminal : P.byYou],
      [N.job, job.id],
    ],
    tech: real.map((s) => techOf(s, now, tzMin, real.length === 1)),
  };
}

const W = JOBS.filter;
const list = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ve ${names.at(-1)}`;

/** What narrows or sorts İşler, in words; '' nothing. */
export function filterWords(
  f: JobFilters,
  query: string,
  projectName: (id: string) => string,
): string {
  const q = query.trim();
  return [
    q ? W.query(q) : '',
    f.islands.length ? W.islandsOf(list(f.islands.map(name))) : '',
    f.project === PROJECT_ALL
      ? ''
      : f.project === PROJECT_NONE
        ? W.noProject
        : W.projectOf(projectName(f.project)),
    f.period === 'today' ? W.today : f.period === 'week' ? W.week : '',
    f.failedOnly ? W.failedOnly : '',
    f.archived ? W.archiveOnly : '',
    W.sortedBy[f.sort],
  ]
    .filter(Boolean)
    .join(', ');
}
