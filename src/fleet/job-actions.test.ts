import { describe, expect, it } from 'vitest';
import {
  jobActions,
  replyTarget,
  retryTarget,
  stopTargets,
  termTarget,
  type JobAct,
} from './job-actions.ts';
import { createMarkStore, parseMarks, pruneMarks, setMark, NO_MARKS } from './job-marks.ts';
import { boardOf, buildJobs, DEFAULT_FILTERS, jobLine, type Job } from './jobs.ts';
import type { FleetGate, FleetSession, RouteRun } from './protocol.ts';
import { JOB_MARKS, JOBS as J } from '../content/session-view.ts';

const NOW = Date.UTC(2026, 11, 26, 12);
const mk = (id: string, p: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'default',
  title: `İş ${id}`,
  status: 'done',
  startedAt: NOW - 60_000,
  updatedAt: NOW - 30_000,
  turns: 1,
  requestId: 'r',
  cwd: 'x',
  ...p,
});
const gate = (from: string): FleetGate => ({
  id: 'g',
  requestId: 'r',
  fromSessionId: from,
  fromIsland: 'coding',
  toIsland: 'design',
  prompt: 'Afiş',
  status: 'pending',
  createdAt: NOW,
});
const route = (status: RouteRun['status'], id = 'r'): RouteRun => ({
  id,
  chat: 'c',
  turn: 't',
  route: {
    title: 'Deneme Berber',
    steps: [{ island: 'coding', task: 'a', gives: 'b' }],
    research: { state: 'planned' },
    estimate: { samples: 0 },
    capUsd: 2,
    key: 'k',
  },
  status,
  steps: [{ state: 'done' }],
  at: NOW,
  updatedAt: NOW - 1000,
  costUsd: 0.1,
});
const jobsOf = (sessions: FleetSession[], gates: FleetGate[] = [], routes: RouteRun[] = []) =>
  buildJobs(
    {
      sessions: new Map(sessions.map((s) => [s.id, s])),
      requests: new Map(),
      gates: new Map(gates.map((g) => [g.id, g])),
      chat: { routes },
    },
    NOW,
  );
const job = (...a: Parameters<typeof jobsOf>): Job => jobsOf(...a)[0];
const act = (j: Job, p: Partial<Parameters<typeof jobActions>[1]> = {}) =>
  jobActions(j, { connected: true, pinned: false, archived: false, ...p });
const offers = (main: JobAct | null, menu: JobAct[]) => ({ main, menu });

describe('what a job offers (TASK-745)', () => {
  it('finished: reply first, or "try again" when it failed or was stopped', () => {
    expect(act(job([mk('a')]))).toEqual(offers('reply', ['retry', 'pin', 'archive']));
    for (const status of ['error', 'stopped'] as const)
      expect(act(job([mk('a', { status })]))).toEqual(offers('retry', ['reply', 'pin', 'archive']));
    expect(act(job([mk('a')]), { pinned: true, archived: true }).menu).toEqual([
      'retry',
      'unpin',
      'unarchive',
    ]);
  });

  it('running: stop, never reply or a second start', () => {
    expect(act(job([mk('a', { status: 'running' })]))).toEqual(offers('stop', ['pin']));
  });

  it('at a gate: the decision, with stop behind "…"', () => {
    const j = job([mk('a', { status: 'waiting' })], [gate('a')]);
    expect(act(j)).toEqual(offers('decide', ['stop', 'pin']));
    expect(stopTargets(j)).toEqual(['a']);
  });

  it('offers the terminal only while the strip is on screen, for the session at work', () => {
    const j = job([
      mk('a', { status: 'done' }),
      mk('b', { status: 'running', parentId: 'a', requestId: 'r' }),
    ]);
    expect(act(j).menu).not.toContain('term');
    expect(act(j, { term: true }).menu).toContain('term');
    expect(termTarget(j)?.id).toBe('b');
  });

  it('stops a parent before its children, and replies to the latest at the top', () => {
    const chain = job([
      mk('child', { status: 'running', parentId: 'root' }),
      mk('root', { status: 'waiting', startedAt: NOW - 90_000 }),
    ]);
    expect(stopTargets(chain)).toEqual(['root', 'child']);
    const two = job([mk('first', { startedAt: NOW - 90_000 }), mk('second')]);
    expect(replyTarget(two)?.id).toBe('second');
    expect(retryTarget(two)?.id).toBe('first');
  });

  it('a copy of a terminal job goes on; it has no "try again"', () => {
    const from = { id: 't', title: 'x' };
    expect(act(job([mk('a', { from })]))).toEqual(offers('reply', ['pin', 'archive']));
    const cut = job([mk('a', { from, status: 'error', reason: 'error_max_turns' })]);
    expect([cut.failed, cut.paused]).toEqual([false, 'a']);
    expect(act(cut)).toEqual(offers('more', ['reply', 'pin', 'archive']));
    expect(act(cut, { connected: false }).main).toBeNull();
    const bad = job([mk('a', { from, status: 'error', reason: 'exit 1' })]);
    expect([bad.failed, bad.paused]).toEqual([true, '']);
    expect(act(bad).main).toBe('reply');
  });

  it('a terminal job gets no command: its question, pin and archive', () => {
    const t = { source: 'terminal' as const };
    expect(act(job([mk('a', t)]))).toEqual(offers(null, ['pin', 'archive']));
    const asks = job([mk('a', { ...t, status: 'waiting', lastLine: 'AskUserQuestion' })]);
    expect(act(asks)).toEqual(offers('ask', ['pin']));
  });

  it('a route that is not over offers its conversation and nothing the bridge would refuse', () => {
    for (const status of ['running', 'paused', 'interrupted'] as const) {
      const j = job(
        [mk('a', { status: status === 'running' ? 'running' : 'done' })],
        [],
        [route(status)],
      );
      expect(act(j)).toEqual(offers('route', ['pin']));
    }
    const over = job([mk('a')], [], [route('done')]);
    // "try again" would copy its first step only
    expect(act(over)).toEqual(offers('reply', ['route', 'pin', 'archive']));
    const bad = job([mk('a', { status: 'error' })], [], [route('error')]);
    expect(act(bad)).toEqual(offers('route', ['reply', 'pin', 'archive']));
    const held = job([mk('a', { status: 'waiting' })], [gate('a')], [route('paused')]);
    expect(act(held)).toEqual(offers('decide', ['route', 'pin']));
  });

  it('without a bridge only what stays in this browser', () => {
    expect(act(job([mk('a')]), { connected: false })).toEqual(offers(null, ['pin', 'archive']));
  });
});

describe('a route between two steps (TASK-745)', () => {
  it('waits for the user while nothing of it is live', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      const j = job([mk('a')], [], [route(status)]);
      expect(j.column).toBe('waiting');
      expect(j.waits.map((w) => w.kind)).toEqual(['route']);
    }
    expect(jobLine(job([mk('a')], [], [route('interrupted')]))).toBe(J.routeCut);
    expect(job([mk('a', { status: 'running' })], [], [route('paused')]).column).toBe('running');
    expect(job([mk('a')], [], [route('done')]).column).toBe('done');
    expect(job([mk('a')], [], [route('paused', 'other')]).column).toBe('done');
  });
});

describe('pins and the archive (TASK-745)', () => {
  const three = jobsOf([
    mk('a', { requestId: 'a', endedAt: NOW - 3000 }),
    mk('b', { requestId: 'b', endedAt: NOW - 2000 }),
    mk('c', { requestId: 'c', endedAt: NOW - 1000 }),
  ]);
  const board = (archived: boolean) =>
    boardOf(three, {
      filters: { ...DEFAULT_FILTERS, archived },
      query: '',
      now: NOW,
      tzMin: 0,
      islandName: (t) => t,
      projectName: (p) => p,
      pins: new Set(['a']),
      archive: new Set(['b']),
    }).done.map((j) => j.id);

  it('pinned stand first, archived are found with the filter only', () => {
    expect(board(false)).toEqual(['a', 'c']);
    expect(board(true)).toEqual(['b']);
  });

  it('is bounded, unpins what is archived and survives junk', () => {
    let m = NO_MARKS;
    for (let i = 0; i <= JOB_MARKS.pins; i++) m = setMark(m, 'pins', `j${i}`, true);
    expect(m.pins).toHaveLength(JOB_MARKS.pins);
    expect(m.pins[0]).toBe('j1');
    expect(setMark(m, 'archive', 'j2', true).pins).not.toContain('j2');
    expect(setMark(m, 'pins', 'j2', false).pins).not.toContain('j2');
    for (const bad of [null, '', '{', 'null', '{"pins":3,"archive":[4]}'])
      expect(parseMarks(bad)).toEqual(NO_MARKS);
  });

  it('drops ids that are gone and the archive mark of a job that runs again', () => {
    const jobs = jobsOf([
      mk('a', { requestId: 'a' }),
      mk('b', { requestId: 'b', status: 'running' }),
    ]);
    const m = { pins: ['a', 'gone'], archive: ['a', 'b'] };
    expect(pruneMarks(m, jobs)).toEqual({ pins: ['a'], archive: ['a'] });
    expect(pruneMarks(m, [])).toBe(m);
    const kept = { pins: ['a'], archive: [] };
    expect(pruneMarks(kept, jobs)).toBe(kept);
  });

  it('keeps one list per fleet mode, and works without a storage', () => {
    const saved = new Map<string, string>();
    const box = {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
    };
    createMarkStore(box, 'live').put({ pins: ['a'], archive: [] });
    expect(createMarkStore(box, 'live').get().pins).toEqual(['a']);
    expect(createMarkStore(box, 'mock').get().pins).toEqual([]);
    const memory = createMarkStore(null, 'live');
    memory.put({ pins: ['b'], archive: [] });
    expect(memory.get().pins).toEqual(['b']);
  });
});
