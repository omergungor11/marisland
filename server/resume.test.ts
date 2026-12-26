import { describe, expect, it } from 'vitest';
import type { FleetRequest, FleetSession } from '../src/fleet/protocol.ts';
import { withEnvPort, parseConfig } from './config.ts';
import {
  accumulate,
  claudeArgs,
  closeRun,
  onlyCurrent,
  openRun,
  ownCost,
  requestWithTitle,
  tailSource,
  userRecord,
  withAgent,
} from './resume.ts';
import { reduceJsonl } from './stream.ts';

const islandArgs = ['--allowedTools', 'Read', '--settings', '{}', '--add-dir', '/x'];

describe('claudeArgs', () => {
  it('resume = start flags with --resume instead of --session-id', () => {
    const start = claudeArgs({ prompt: 'p', sessionId: 'abc', resume: false, islandArgs });
    const resume = claudeArgs({ prompt: 'q', sessionId: 'abc', resume: true, islandArgs });
    expect(start).toContain('--session-id');
    expect(resume).not.toContain('--session-id');
    const i = resume.indexOf('--resume');
    expect(resume.slice(i, i + 2)).toEqual(['--resume', 'abc']);
    expect(resume.slice(-islandArgs.length)).toEqual(islandArgs);
    const common = (a: string[]): string[] =>
      a.filter((x) => !['p', 'q', 'abc', '--session-id', '--resume'].includes(x));
    expect(common(resume)).toEqual(common(start));
  });
});

describe('tailSource', () => {
  it('memory when from is inside the window or the cache is empty, disk otherwise', () => {
    expect(tailSource(10, 10)).toBe('memory');
    expect(tailSource(10, 50)).toBe('memory');
    expect(tailSource(10, 3)).toBe('disk');
    expect(tailSource(null, 0)).toBe('memory');
    expect(tailSource(undefined, 0)).toBe('disk');
  });
});

describe('accumulate', () => {
  it('adds the turns of each run; the cost is already the total of the conversation', () => {
    // numbers of a real resumed session (claude 2.1.319)
    const first = accumulate({ turns: 0, costUsd: 0 }, { turns: 30, costUsd: 0.6119 });
    expect(first).toEqual({ turns: 30, costUsd: 0.6119 });
    const second = accumulate({ turns: 30, costUsd: 0.6119 }, { turns: 8, costUsd: 0.7536 });
    expect(second).toEqual({ turns: 38, costUsd: 0.7536 });
    expect(accumulate({ turns: 1, costUsd: 0.02 }, { turns: 2 })).toEqual({ turns: 3 });
  });
});

describe('ownCost', () => {
  it('is what this run added to the total', () => {
    expect(ownCost(0, { turns: 30, costUsd: 0.6119 }).costUsd).toBe(0.6119);
    expect(ownCost(0.6119, { turns: 8, costUsd: 0.7536 }).costUsd).toBeCloseTo(0.1417, 6);
    expect(ownCost(0.5, { turns: 2 })).toEqual({ turns: 2 });
  });
  it('is unknown when the earlier sum was too high (records from before the fix)', () => {
    expect(ownCost(1.3655, { turns: 2, costUsd: 0.9 })).toEqual({ turns: 2 });
  });
});

describe('requestWithTitle', () => {
  const req: FleetRequest = {
    id: 'r1',
    title: 'draft',
    island: 'coding',
    rootSessionId: 's1',
    createdAt: 0,
    status: 'open',
  };
  it('titles the request only from its root session', () => {
    expect(requestWithTitle([req], { id: 's1', requestId: 'r1' }, 'Yeni')?.title).toBe('Yeni');
    expect(requestWithTitle([req], { id: 's2', requestId: 'r1' }, 'Yeni')).toBeUndefined();
    expect(requestWithTitle([req], { id: 's1', requestId: 'zz' }, 'Yeni')).toBeUndefined();
    expect(requestWithTitle([req], { id: 's1', requestId: 'r1' }, 'draft')).toBeUndefined();
  });
});

describe('user line', () => {
  it('replays from disk as a user line and keeps seq dense across runs', () => {
    const first = JSON.stringify({ type: 'result', subtype: 'success', num_turns: 1 });
    const jsonl = `${first}\n${userRecord('devam et', 5)}\n${first}\n`;
    const lines = reduceJsonl(jsonl, 's', 0);
    expect(lines.map((l) => [l.seq, l.kind])).toEqual([
      [0, 'result'],
      [1, 'user'],
      [2, 'result'],
    ]);
    expect(lines[1]).toMatchObject({ text: 'devam et', at: 5 });
  });
});

describe('withEnvPort', () => {
  it('FLEET_PORT overrides, junk is ignored', () => {
    const c = parseConfig({});
    expect(withEnvPort(c, { FLEET_PORT: '5175' }).port).toBe(5175);
    expect(withEnvPort(c, { FLEET_PORT: 'x' }).port).toBe(c.port);
    expect(withEnvPort(c, {}).port).toBe(c.port);
  });
});

describe('onlyCurrent', () => {
  it("drops events from a process that is no longer the run's", () => {
    const a = {};
    const b = {};
    const run = { proc: a as unknown };
    const seen: string[] = [];
    const onClose = onlyCurrent(run, a, (tag: string) => seen.push(tag));
    onClose('first');
    run.proc = b; // a send replaced the process
    onClose('stale');
    expect(seen).toEqual(['first']);
  });
});

describe('runs (TASK-634)', () => {
  const s = { id: 's', startedAt: 10, updatedAt: 50, turns: 0 } as FleetSession;
  it('opens and closes a run with what its result said', () => {
    const open = openRun(s, 10);
    expect(open).toEqual([{ from: 10 }]);
    const closed = closeRun(open, 20, { turns: 3, costUsd: 0.5 });
    expect(closed).toEqual([{ from: 10, to: 20, turns: 3, costUsd: 0.5 }]);
    expect(closeRun(closed, 30)).toBe(closed);
    expect(closeRun(undefined, 30)).toBeUndefined();
  });
  it('keeps the past of a record from before runs existed', () => {
    const old = { ...s, endedAt: 40, turns: 4, costUsd: 1 };
    expect(openRun(old, 90)).toEqual([{ from: 10, to: 40, turns: 4, costUsd: 1 }, { from: 90 }]);
  });
});

it('withAgent (TASK-734) names the agent once and swaps the model', () => {
  const base = ['--model', 'opus', '--settings', '{}'];
  const out = withAgent(base, { name: 'hq-x', model: 'sonnet' });
  expect(out).toEqual(['--model', 'sonnet', '--settings', '{}', '--agent', 'hq-x']);
  expect(base[1]).toBe('opus');
});
