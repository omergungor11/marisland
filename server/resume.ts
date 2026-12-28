/** Pure helpers of the M41 resume / tail path (no fs, no process): argv, tail source, accumulation. */
import type { FleetRequest, FleetRun, FleetSession } from '../src/fleet/protocol.ts';
import type { ResultInfo } from './stream.ts';

/** Flags shared by the first run and every resumed run; only the session flag differs. */
export function claudeArgs(o: {
  prompt: string;
  sessionId: string;
  resume: boolean;
  islandArgs: string[];
  /** TASK-742: only what the profile names is allowed, and the log gets whole messages only. */
  locked?: boolean;
  /** TASK-763: the first run goes on from a copy of this conversation, under `sessionId`. */
  copyOf?: string;
}): string[] {
  return [
    '-p',
    // it must not read as one of the flags
    o.prompt.startsWith('-') ? `\n${o.prompt}` : o.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    ...(o.locked ? [] : ['--include-partial-messages']),
    ...(o.copyOf ? ['--resume', o.copyOf, '--fork-session'] : []),
    ...(o.resume ? ['--resume', o.sessionId] : ['--session-id', o.sessionId]),
    '--permission-mode',
    o.locked ? 'dontAsk' : 'acceptEdits',
    '--permission-prompts',
    'none',
    // --settings / --add-dir / --allowedTools ... are NOT restored by --resume: always repeat them
    ...o.islandArgs,
  ];
}

/**
 * TASK-734: the island's args for a session that runs as an agent file. `--agent` is repeated on every
 * run like the rest; `--model` says the same as the file, so it does not matter which of the two wins.
 */
export function withAgent(args: string[], agent: { name: string; model: string }): string[] {
  const out = [...args];
  const i = out.indexOf('--model');
  if (i >= 0) out[i + 1] = agent.model;
  else out.push('--model', agent.model);
  return [...out, '--agent', agent.name];
}

/** Max lines in one `lines` answer / HTTP tail; a client that needs more asks again from `last + 1`. */
export const TAIL_MAX = 2000;

/** `memFirstSeq`: first seq in the run's cache (undefined = no cache entry; null = cache empty). */
export function tailSource(
  memFirstSeq: number | null | undefined,
  from: number,
): 'memory' | 'disk' {
  if (memFirstSeq === undefined) return 'disk';
  return memFirstSeq === null || memFirstSeq <= from ? 'memory' : 'disk';
}

/**
 * A `result` after `--resume` counts the turns of its own run, but its `total_cost_usd` is the total of
 * the whole conversation: turns are added up, the cost replaces what was known.
 */
export function accumulate(
  base: { turns: number; costUsd: number },
  r: Pick<ResultInfo, 'turns' | 'costUsd'>,
): { turns: number; costUsd?: number } {
  return {
    turns: base.turns + r.turns,
    ...(r.costUsd !== undefined ? { costUsd: r.costUsd } : {}),
  };
}

/**
 * A failed run can report less than the conversation had cost before it, or a zero: then its cost is
 * not known, and the total that is known stays.
 */
export const knownCost = <T extends Pick<ResultInfo, 'ok' | 'costUsd'>>(base: number, r: T): T =>
  r.ok || (r.costUsd && r.costUsd >= base) ? r : { ...r, costUsd: undefined };

/**
 * The run's own numbers for `closeRun`: its cost is what it added to `base`, the total before it. A
 * lower total means `base` was summed twice by an older bridge: the run's share is unknown.
 */
export function ownCost(
  base: number,
  r: Pick<ResultInfo, 'turns' | 'costUsd'>,
): Pick<ResultInfo, 'turns' | 'costUsd'> {
  return {
    turns: r.turns,
    ...(r.costUsd !== undefined && r.costUsd >= base ? { costUsd: r.costUsd - base } : {}),
  };
}

/** Synthetic jsonl record: the prompt of a resumed turn (disk replay keeps the same seq). */
export const userRecord = (prompt: string, at: number): string =>
  JSON.stringify({ type: 'bridge_user', at, text: prompt });

/** Request carrying the root session's title, or undefined when `s` is not a root / nothing changes. */
export function requestWithTitle(
  requests: FleetRequest[],
  s: Pick<FleetSession, 'id' | 'requestId'>,
  title: string,
): FleetRequest | undefined {
  const req = requests.find((x) => x.id === s.requestId);
  return req && req.rootSessionId === s.id && req.title !== title ? { ...req, title } : undefined;
}

/**
 * TASK-634: the runs after a new one started at `at`. A record from before `runs` existed gets its
 * past as one run first (its totals so far), so nothing of it is lost.
 */
export function openRun(s: FleetSession, at: number): FleetRun[] {
  const past: FleetRun[] =
    s.runs ??
    (s.turns > 0 || s.costUsd !== undefined || s.endedAt !== undefined
      ? [
          {
            from: s.startedAt,
            to: s.endedAt ?? s.updatedAt,
            turns: s.turns,
            ...(s.costUsd !== undefined ? { costUsd: s.costUsd } : {}),
          },
        ]
      : []);
  return [...past, { from: at }];
}

/** Ends the open run at `at` with what its `result` said; unchanged when none is open. */
export function closeRun(
  runs: readonly FleetRun[] | undefined,
  at: number,
  r?: Pick<ResultInfo, 'turns' | 'costUsd'>,
): FleetRun[] | undefined {
  const last = runs?.[runs.length - 1];
  if (!runs || !last || last.to !== undefined) return runs as FleetRun[] | undefined;
  return [
    ...runs.slice(0, -1),
    {
      ...last,
      to: at,
      ...(r ? { turns: r.turns } : {}),
      ...(r?.costUsd !== undefined ? { costUsd: r.costUsd } : {}),
    },
  ];
}

/**
 * Stale-process guard (QA 570 FAIL): a `send` right after `done` replaces `run.proc`; the old
 * process's late `close` / `error` / buffered output must not touch the record (it flipped the
 * resumed session to `error` and let a second `send` run concurrently). Call handlers through this.
 */
export function onlyCurrent<T extends unknown[]>(
  run: { proc?: unknown },
  proc: unknown,
  fn: (...a: T) => void,
): (...a: T) => void {
  return (...a: T) => {
    if (run.proc === proc) fn(...a);
  };
}
