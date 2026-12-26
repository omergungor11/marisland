import { describe, expect, it } from 'vitest';
import { COURIER } from '../content/fleet-ships.ts';
import { FLEET } from '../content/fleet.ts';
import type { FleetGate, FleetSession, RouteRun, RouteRunStatus } from '../fleet/protocol.ts';
import type { ThemeId } from '../world/types.ts';
import { courierState } from './courier-state.ts';

const NOW = FLEET.captureNow;
const S = 1000;
const D = COURIER.voyageS[0] * S;
const U = COURIER.dwell.unload * S;

const sess = (id: string, o: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'design',
  agent: 'a',
  title: id,
  status: 'running',
  startedAt: NOW,
  updatedAt: NOW,
  turns: 0,
  requestId: 'run',
  cwd: 'x',
  ...o,
});
const done = (id: string, endedAt: number): FleetSession => sess(id, { status: 'done', endedAt });
const map = (...l: FleetSession[]) => new Map(l.map((s) => [s.id, s]));

type Step = [ThemeId, RouteRun['steps'][number]['state'], string?];
const run = (status: RouteRunStatus, steps: Step[], id = 'run'): RouteRun => ({
  id,
  chat: `chat-${id}`,
  turn: 't',
  route: {
    title: 'r',
    steps: steps.map(([island]) => ({ island, task: 'x', gives: 'y' })),
    research: { state: 'planned' },
    estimate: { samples: 0 },
    capUsd: 4,
    key: 'k',
  },
  status,
  steps: steps.map(([, state, sessionId]) => ({ state, ...(sessionId ? { sessionId } : {}) })),
  at: NOW - 100 * S,
  updatedAt: NOW,
  costUsd: 0,
});
const gate = (id: string, o: Partial<FleetGate> = {}): FleetGate => ({
  id,
  requestId: 'req',
  fromSessionId: 'p',
  fromIsland: 'marketing',
  toIsland: 'qa',
  prompt: 'x',
  status: 'pending',
  createdAt: NOW,
  ...o,
});

const ship = (
  t: number,
  routes: RouteRun[],
  sessions: ReadonlyMap<string, FleetSession>,
  gates: FleetGate[] = [],
  island: ThemeId = 'marketing',
) => courierState(gates, sessions, NOW + t, { routes }).find((p) => p.island === island)!;

const two = run('running', [
  ['marketing', 'done', 'a'],
  ['design', 'running', 'b'],
]);

describe('courierState · a route', () => {
  it('the first island carries the report, waits for the step and brings the scroll', () => {
    const ss = map(done('a', NOW), sess('b'));
    const out = ship(4000, [two], ss);
    expect(out).toMatchObject({ phase: 'outbound', from: 'marketing', to: 'design' });
    expect(out.crates).toEqual(['design']);
    expect(out.gateId).toBeNull();
    expect(out.route).toEqual({ run: 'run', chat: 'chat-run', to: 'design' });
    expect(ship(D + U + 600_000, [two], ss).phase).toBe('delivered');
    const ended = map(done('a', NOW), done('b', NOW + 100 * S));
    const back = ship(100 * S + 1000, [two], ended);
    expect(back).toMatchObject({ phase: 'returning', from: 'design', to: 'marketing' });
    expect(back.scroll).toBe('ok');
    expect(ship(100 * S + D + U + 1000, [two], ended)).toMatchObject({ phase: 'idle' });
    expect(ship(100 * S + D + U + 1000, [two], ended).route).toBeUndefined();
  });

  it('a failed step brings the red scroll', () => {
    const failed = run('error', [
      ['marketing', 'done', 'a'],
      ['design', 'error', 'b'],
    ]);
    const ss = map(done('a', NOW), sess('b', { status: 'error', endedAt: NOW + 100 * S }));
    expect(ship(100 * S + 1000, [failed], ss).scroll).toBe('fail');
  });

  it('the ship is that of the island before, step by step', () => {
    const three = run('running', [
      ['research', 'done', 'a'],
      ['design', 'done', 'b'],
      ['coding', 'running', 'c'],
    ]);
    const ss = map(
      done('a', NOW),
      done('b', NOW + 200 * S),
      sess('c', { startedAt: NOW + 201 * S }),
    );
    const at = 205 * S;
    expect(ship(at, [three], ss, [], 'design')).toMatchObject({ phase: 'outbound', to: 'coding' });
    expect(ship(at, [three], ss, [], 'research').phase).toBe('returning');
    expect(ship(at, [three], ss, [], 'coding').phase).toBe('idle');
  });

  it('paused or interrupted before a step: the crate waits on deck at the pier', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      const held = run(status, [
        ['marketing', 'done', 'a'],
        ['qa', 'planned'],
      ]);
      const p = ship(30 * S, [held], map(done('a', NOW)));
      expect(p).toMatchObject({ phase: 'loading', from: 'marketing', to: 'qa', t0: NOW });
      expect(p.crates).toEqual(['qa']);
      expect(p.route?.held).toBe(true);
    }
  });

  it('a route that is over, or running between two steps, leaves no crate', () => {
    for (const status of ['running', 'stopped', 'done', 'error'] as const) {
      const r = run(status, [
        ['marketing', 'done', 'a'],
        ['qa', 'planned'],
      ]);
      expect(ship(30 * S, [r], map(done('a', NOW))).crates).toEqual([]);
    }
  });

  it('nothing before the step has started, or without its session', () => {
    const ss = map(done('a', NOW), sess('b', { startedAt: NOW + 50 * S }));
    expect(ship(10 * S, [two], ss).phase).toBe('idle');
    expect(ship(60 * S, [two], ss).phase).toBe('outbound');
    expect(ship(60 * S, [two], map(done('a', NOW))).phase).toBe('idle');
  });

  it('is the same answer for the same input', () => {
    const ss = map(done('a', NOW), sess('b'));
    expect(courierState([], ss, NOW + 9000, { routes: [two] })).toEqual(
      courierState([], ss, NOW + 9000, { routes: [two] }),
    );
  });
});

describe('courierState · a gate against a route', () => {
  const ss = map(done('a', NOW), sess('b'), sess('c', { island: 'qa' }));

  it('a pending gate takes the ship home; the report waits on deck behind its crate', () => {
    const p = ship(8 * S, [two], ss, [gate('g', { createdAt: NOW + 5 * S })]);
    expect(p).toMatchObject({ phase: 'loading', gateId: 'g', to: 'qa' });
    expect(p.route).toBeUndefined();
    expect(p.crates).toEqual(['qa', 'design']);
  });

  it('the gate sails first; the report goes when the gate is through', () => {
    const g = gate('g', {
      createdAt: NOW + 5 * S,
      status: 'allowed',
      answeredAt: NOW + 10 * S,
      childId: 'c',
    });
    const sailing = ship(12 * S, [two], ss, [g]);
    expect(sailing).toMatchObject({ phase: 'outbound', gateId: 'g', to: 'qa' });
    expect(sailing.crates).toEqual(['qa', 'design']);
    // the gate's child still runs: the ship waits there, the report on the pier side of the queue
    expect(ship(600 * S, [two], ss, [g])).toMatchObject({ phase: 'delivered', gateId: 'g' });
    const ended = map(done('a', NOW), sess('b'), done('c', NOW + 100 * S));
    const home = 100 * S + D + U;
    expect(ship(home - 1, [two], ended, [g])).toMatchObject({ phase: 'idle', gateId: 'g' });
    const then = ship(home + 1000, [two], ended, [g]);
    expect(then).toMatchObject({ phase: 'outbound', to: 'design' });
    expect(then.t0).toBe(NOW + home);
    expect(then.route?.run).toBe('run');
  });

  it('a voyage that was over before the gate appeared is not touched', () => {
    const ended = map(done('a', NOW), done('b', NOW + 30 * S));
    const late = gate('g', { createdAt: NOW + 500 * S });
    expect(ship(2000, [two], ended, [late]).phase).toBe('outbound');
    expect(ship(501 * S, [two], ended, [late]).crates).toEqual(['qa']);
  });

  it('a denied gate holds the report only while its crate is lifted off', () => {
    const g = gate('g', { createdAt: NOW + 5 * S, status: 'denied', answeredAt: NOW + 9 * S });
    const p = ship(20 * S, [two], ss, [g]);
    expect(p.phase).toBe('outbound');
    expect(p.route?.run).toBe('run');
  });

  it('never two places: one plan per ship, and a gate phase whenever a gate is open', () => {
    const g = gate('g', {
      createdAt: NOW + 5 * S,
      status: 'allowed',
      answeredAt: NOW + 40 * S,
      childId: 'c',
    });
    const ended = map(done('a', NOW), done('b', NOW + 30 * S), done('c', NOW + 90 * S));
    const home = 90 * S + D + U;
    for (let t = 5 * S + 1; t < home; t += 997) {
      const plans = courierState([g], ended, NOW + t, { routes: [two] });
      expect(plans.filter((p) => p.island === 'marketing')).toHaveLength(1);
      expect(ship(t, [two], ended, [g]).route).toBeUndefined();
    }
  });
});
