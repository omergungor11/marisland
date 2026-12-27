import { describe, expect, it } from 'vitest';
import { FLEET } from '../content/fleet.ts';
import { inboxItems, waitingItems, waitingJobs } from './inbox.ts';
import { buildJobs } from './jobs.ts';
import type { FleetGate, FleetSession, RouteRun } from './protocol.ts';

const NOW = FLEET.captureNow;
const MIN = 60_000;

const sess = (id: string, requestId: string): FleetSession => ({
  id,
  island: 'marketing',
  agent: 'social',
  title: id,
  status: 'done',
  startedAt: NOW - 30 * MIN,
  updatedAt: NOW - 20 * MIN,
  endedAt: NOW - 20 * MIN,
  turns: 1,
  requestId,
  cwd: '',
});
const gate = (id: string): FleetGate => ({
  id,
  requestId: 'req',
  fromSessionId: 'p',
  fromIsland: 'marketing',
  toIsland: 'design',
  prompt: 'x',
  status: 'pending',
  createdAt: NOW,
});
const route = (id: string, status: RouteRun['status']): RouteRun =>
  ({
    id,
    chat: 'c',
    turn: 't',
    status,
    steps: [],
    route: { title: id, steps: [] },
    at: NOW - 10 * MIN,
    updatedAt: NOW - 5 * MIN,
    costUsd: 0,
  }) as unknown as RouteRun;

const store = (routes: RouteRun[]) => ({
  sessions: new Map([sess('p', 'req'), sess('q', 'held')].map((s) => [s.id, s])),
  gates: new Map([gate('g1'), gate('g2')].map((g) => [g.id, g])),
  requests: new Map(),
  chat: { routes },
});

describe('what waits, counted in jobs (TASK-724)', () => {
  it('lists a paused and an interrupted route, which approvals never come from', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      const st = store([route('held', status)]);
      expect(inboxItems(st).map((i) => i.id)).toEqual(['g:g1', 'g:g2', 'r:held']);
      expect(waitingItems(st).map((i) => i.id)).toEqual(['g:g1', 'g:g2']);
    }
  });

  it('counts the same jobs on the button as the board holds', () => {
    const st = store([route('held', 'paused')]);
    const column = buildJobs(st, NOW).filter((j) => j.column === 'waiting');
    expect(waitingJobs(inboxItems(st))).toBe(2);
    expect(column).toHaveLength(2);
  });

  it('adds no route row to a job that already waits, nor one for a route with no job', () => {
    const st = store([route('req', 'paused'), route('gone', 'paused')]);
    expect(inboxItems(st).map((i) => i.id)).toEqual(['g:g1', 'g:g2']);
  });
});
