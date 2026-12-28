/** TASK-741: the runner with a pretended bridge: every order events can come in, and every guard. */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CHAT, ROUTE_RUN, ROUTE_RUN_WHY as W } from '../src/content/chat.ts';
import type {
  ChatRoute,
  FleetGate,
  FleetIsland,
  FleetSession,
  RouteRun,
} from '../src/fleet/protocol.ts';
import { createPrivateHome, type PrivateHome } from './private.ts';
import { routeKey } from './route-rules.ts';
import { runId } from './route-run.ts';
import { createRouteRunner, islandStamp, type RouteRunner } from './route-runner.ts';
import { RESTARTED } from './store.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-route-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const routeOf = (islands: FleetIsland[], more: Partial<ChatRoute> = {}): ChatRoute => {
  const r = {
    title: 'Kış kampanyası',
    steps: islands.map((island) => ({ island, task: `${island} işi`, gives: 'Çıktı' })),
    research: { state: 'planned' as const },
    estimate: { samples: 0 },
    capUsd: islands.length * 2,
    ...more,
  };
  return { ...r, key: routeKey(r) };
};
const TWO = routeOf(['research', 'marketing']);

interface Started {
  id: string;
  prompt: string;
  requestId?: string;
  again?: true;
  budget?: number;
  /** Lets `startSession` go on after its `await`. */
  enter(): void;
  fail(e: Error): void;
}
let n = 0;
let dir = '';
let home: PrivateHome;
let r: RouteRunner;
let sessions: FleetSession[] = [];
let gates: Pick<FleetGate, 'requestId' | 'status'>[] = [];
let starts: Started[] = [];
let events: RouteRun[] = [];
let halted: string[] = [];
/** What `over` was told: id, status, cost. */
let ended: [string, string, number][] = [];
let dropped: string[] = [];
let requests: Record<string, string> = {};
let known = true;
let stamps: Partial<Record<FleetIsland, string>> = {};
let islands: FleetIsland[] = [];
let projects = [{ id: 'site', name: 'Örnek site', dir: '/a', createdAt: 1 }];
let brands = [{ id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site'], createdAt: 1 }];
let usable = true;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const set = (id: string, patch: Partial<FleetSession>): FleetSession => {
  const i = sessions.findIndex((s) => s.id === id);
  sessions[i] = { ...sessions[i], ...patch };
  r.changed(sessions[i]);
  return sessions[i];
};
/** What the bridge does with a start: an `await`, then the budget, then the session. */
const begin = (id: string, prompt: string, requestId?: string): Promise<unknown> =>
  new Promise((ok, no) => {
    const s: Started = {
      id,
      prompt,
      ...(requestId ? { requestId } : { again: true as const }),
      fail: no,
      enter() {
        try {
          const old = sessions.find((x) => x.id === id);
          s.budget = r.grant(requestId ?? old!.requestId, id, 'step');
          if (!old) sessions.push({ id, requestId, status: 'queued', runs: [] } as never);
          set(id, { status: 'running' });
          ok(undefined);
        } catch (e) {
          no(e as Error);
        }
      },
    };
    starts.push(s);
  });
const make = (): RouteRunner =>
  createRouteRunner({
    home,
    now: () => 1000, // stands still: every change has to get a time of its own
    brands: () => brands,
    projects: () => projects,
    usable: () => usable,
    islands: () => islands.map((theme) => ({ theme, name: theme, role: 'iş' })),
    stamp: (i) => stamps[i] ?? 'x',
    sessions: () => sessions,
    gates: () => gates,
    start: (cmd, mark) => begin(mark.sessionId, cmd.prompt, cmd.requestId),
    resume: (id, prompt) => begin(id, prompt),
    known: () => known,
    drop: (id) => void dropped.push(id),
    halt(id) {
      halted.push(id);
      for (const s of sessions)
        if (s.requestId === id && ['queued', 'running', 'waiting'].includes(s.status))
          set(s.id, { status: 'stopped' });
    },
    request: (id, status) => void (requests[id] = status),
    publish: (run) => void events.push(structuredClone(run)),
    over: (run) => void ended.push([run.id, run.status, run.costUsd]),
  });

beforeEach(() => {
  dir = join(tmp, `t${n++}`);
  home = createPrivateHome(dir);
  sessions = [];
  gates = [];
  starts = [];
  events = [];
  halted = [];
  ended = [];
  dropped = [];
  requests = {};
  known = true;
  stamps = {};
  usable = true;
  islands = ['research', 'marketing', 'design'];
  projects = [{ id: 'site', name: 'Örnek site', dir: '/a', createdAt: 1 }];
  brands = [{ id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site'], createdAt: 1 }];
  r = make();
  r.start();
});

const ID = runId('c', 't');
const run = (id = ID): RouteRun => r.list().find((x) => x.id === id)!;
const disk = (id = ID): RouteRun =>
  JSON.parse(readFileSync(join(dir, 'routes', `${id}.json`), 'utf8')) as RouteRun;
const states = (id = ID): string[] => run(id).steps.map((s) => s.state);
/** The step's session ends well: the status first, then the bridge's check. */
const finish = (at: number, report = 'rapor'): void => {
  const s = set(starts[at].id, { status: 'done' });
  r.ended(s, report);
};
/** The bridge died: what is on disk is all there is. */
const reboot = (): void => {
  r = make();
  r.start();
};

describe('an approved route', () => {
  it('runs its steps in order, one request, each with the report before it and what is left', () => {
    r.approve('c', 't', TWO);
    expect(starts).toHaveLength(1);
    // the record names the session before there is one
    expect(sessions).toEqual([]);
    expect(disk().steps[0]).toEqual({ state: 'running', sessionId: starts[0].id });
    starts[0].enter();
    expect(starts[0].budget).toBe(4);
    set(starts[0].id, { costUsd: 0.5 });
    const s = set(starts[0].id, { status: 'done' });
    // done alone is not enough: the process may still write
    expect(starts).toHaveLength(1);
    r.ended(s, 'BULGU');
    expect(starts).toHaveLength(2);
    starts[1].enter();
    expect(starts[1]).toMatchObject({ requestId: ID, budget: 3.5 });
    expect(starts[1].prompt).toContain('BULGU');
    set(starts[1].id, { costUsd: 1 });
    finish(1);
    expect(run()).toMatchObject({ status: 'done', costUsd: 1.5 });
    expect(run().endedAt).toBeDefined();
    expect(states()).toEqual(['done', 'done']);
    expect(requests[ID]).toBe('done');
    expect(halted).toEqual([]);
    expect(disk().status).toBe('done');
    // the clock stood still: the panel still sees every change
    const times = events.map((e) => e.updatedAt);
    expect(new Set(times).size).toBe(times.length);
  });

  it('starts once: also at the same moment, after its end, and when its record is unreadable', () => {
    r.approve('c', 't', TWO);
    expect(() => r.approve('c', 't', TWO)).toThrow(W.twice);
    r.stop(ID);
    expect(() => r.approve('c', 't', TWO)).toThrow(W.twice);
    writeFileSync(join(dir, 'routes', `${ID}.json`), '{');
    reboot();
    expect(r.list()).toEqual([]);
    expect(() => r.approve('c', 't', TWO)).toThrow(W.twice);
    expect(starts).toHaveLength(1);
  });

  it('is one per project and two in all; a paused one counts, one that is over does not', () => {
    const own = routeOf(['design'], { project: 'site', brand: 'ornek-kahve' });
    r.approve('c', 't', own);
    expect(() => r.approve('d', 't', own)).toThrow(W.busy);
    r.approve('d', 'u', TWO);
    expect(() => r.approve('e', 't', TWO)).toThrow(W.many(ROUTE_RUN.routes));
    expect(starts).toHaveLength(2);
    r.stop(ID);
    r.approve('d', 't', own);
    expect(starts).toHaveLength(3);
  });

  it('does not start when its record cannot be written', () => {
    mkdirSync(join(dir, 'routes'), { recursive: true });
    chmodSync(join(dir, 'routes'), 0o500);
    try {
      expect(() => r.approve('c', 't', TWO)).toThrow(W.disk);
      expect(starts).toEqual([]);
      expect(r.list()).toEqual([]);
    } finally {
      chmodSync(join(dir, 'routes'), 0o700);
    }
    r.approve('c', 't', TWO);
    starts[0].enter();
    chmodSync(join(dir, 'routes'), 0o500);
    try {
      finish(0);
      // the next step is not started either
      expect(starts).toHaveLength(1);
      expect(run()).toMatchObject({ status: 'paused', why: W.disk });
    } finally {
      chmodSync(join(dir, 'routes'), 0o700);
    }
    r.go(ID);
    expect(starts).toHaveLength(2);
  });
});

it('only the session its step was given may start or finish it', () => {
  r.approve('c', 't', TWO);
  expect(() => r.grant(ID, 'other', 'step')).toThrow(W.over);
  starts[0].enter();
  // a child's end, and a step that is not done
  sessions.push({ id: 'child', requestId: ID, status: 'done', runs: [] } as never);
  r.ended(sessions[1], 'x');
  r.ended(sessions[0], 'x');
  expect(states()).toEqual(['running', 'planned']);
  expect(starts).toHaveLength(1);
});

describe('stop', () => {
  it('while a step starts: the session is never made', async () => {
    r.approve('c', 't', TWO);
    r.stop(ID);
    starts[0].enter();
    await flush();
    expect(sessions).toEqual([]);
    expect(run()).toMatchObject({ status: 'stopped', why: W.stopped });
    expect(requests[ID]).toBe('stopped');
  });
  it('while it runs, between result and check, and while it is paused', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    r.stop(ID);
    expect(halted).toEqual([ID]);
    expect(states()).toEqual(['stopped', 'planned']);

    r.approve('c', 'u', TWO);
    starts[1].enter();
    const s = set(starts[1].id, { status: 'done' });
    r.stop(runId('c', 'u'));
    r.ended(s, 'x'); // the check was still on its way
    expect(starts).toHaveLength(2);
    expect(states(runId('c', 'u'))).toEqual(['done', 'planned']);

    r.approve('c', 'v', TWO);
    starts[2].enter();
    stamps.marketing = 'new';
    finish(2);
    r.stop(runId('c', 'v'));
    expect(run(runId('c', 'v')).status).toBe('stopped');
    expect(() => r.go(runId('c', 'v'))).toThrow(W.over);
    expect(() => r.stop(runId('c', 'v'))).toThrow(W.over);
  });
  it('a step the user stops, or one that fails, ends the route', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    expect(r.stopStep({ id: 'other', requestId: ID })).toBe(false);
    expect(r.stopStep(sessions[0])).toBe(true);
    expect(run().status).toBe('stopped');

    r.approve('c', 'u', TWO);
    starts[1].enter();
    set(starts[1].id, { status: 'error', reason: 'exit 1' });
    expect(run(runId('c', 'u'))).toMatchObject({ status: 'error', why: W.step(1) });
    expect(starts).toHaveLength(2);
  });
  it('what is written after the result ends it too', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    set(starts[0].id, { status: 'done' });
    const bad = set(starts[0].id, { status: 'error', reason: 'out-of-bounds write: x' });
    r.ended(bad, 'x');
    expect(run().status).toBe('error');
    expect(starts).toHaveLength(1);
  });
});

describe('before every step', () => {
  const own = routeOf(['research', 'marketing'], { project: 'site', brand: 'ornek-kahve' });
  const paused = (why: string): void => {
    expect(run()).toMatchObject({ status: 'paused', why });
    expect(states()).toEqual(['done', 'planned']);
    expect(starts).toHaveLength(1);
  };
  const first = (route = own): void => {
    r.approve('c', 't', route);
    starts[0].enter();
  };
  it('a brand that was removed meanwhile pauses it, again and again', () => {
    first();
    brands = [];
    finish(0);
    paused(W.brand);
    const before = events.length;
    r.go(ID);
    paused(W.brand);
    // the panel waits for an answer to `go`, also when nothing came of it
    expect(events.length).toBeGreaterThan(before);
  });
  it('a project that was removed, given to another brand, or cannot be written to', () => {
    first();
    const all = projects;
    projects = [];
    finish(0);
    paused(W.project);
    projects = all;
    brands = [{ ...brands[0], projects: [] }];
    r.go(ID);
    paused(W.project);
    brands = [{ ...brands[0], projects: ['site'] }];
    usable = false;
    r.go(ID);
    paused(W.project);
    usable = true;
    // the same name, another directory: not what was approved
    projects = [{ ...all[0], dir: '/b' }];
    r.go(ID);
    paused(W.projectChanged);
    r.go(ID);
    expect(starts).toHaveLength(2);
  });
  it('an island that changed since the approval pauses it once, one that is gone for good', () => {
    first(TWO);
    stamps.marketing = 'wider rights';
    finish(0);
    paused(W.islandChanged(2));
    stamps.marketing = 'wider still';
    r.go(ID);
    paused(W.islandChanged(2));
    islands = ['research'];
    r.go(ID);
    paused(W.island(2));
    islands = ['research', 'marketing'];
    r.go(ID);
    expect(starts).toHaveLength(2);
  });
  it('nothing starts at all when it does not hold at the approval', () => {
    brands = [];
    expect(() => r.approve('c', 't', own)).toThrow(W.brand);
    islands = ['research'];
    expect(() => r.approve('c', 't', TWO)).toThrow(W.island(2));
    expect(starts).toEqual([]);
    expect(existsSync(join(dir, 'routes'))).toBe(false);
  });
  it('a step that could not be started pauses it and starts when the user goes on', async () => {
    first(TWO);
    finish(0);
    starts[1].fail(new Error('/private/path'));
    await flush();
    expect(run()).toMatchObject({ status: 'paused', why: W.start(2) });
    expect(states()).toEqual(['done', 'planned']);
    r.go(ID);
    expect(starts).toHaveLength(3);
    expect(starts[2].id).not.toBe(starts[1].id);
  });
});

describe('a hand-off that is not in the route', () => {
  const gate = { requestId: ID, status: 'pending' as FleetGate['status'] };
  const ask = (): void => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    gate.status = 'pending';
    gates = [gate];
    set(starts[0].id, { status: 'waiting' });
  };
  it('pauses it; the answer alone does not continue it', () => {
    ask();
    expect(run()).toMatchObject({ status: 'paused', why: W.gate });
    expect(() => r.go(ID)).toThrow(W.gateOpen);
    gate.status = 'denied';
    expect(r.grant(ID, starts[0].id, 'again')).toBe(4);
    set(starts[0].id, { status: 'running' });
    finish(0);
    expect(run()).toMatchObject({ status: 'paused', why: W.goOn });
    expect(starts).toHaveLength(1);
    r.go(ID);
    expect(starts).toHaveLength(2);
  });
  it('go while the step still works for it: the route goes on when that is over', () => {
    ask();
    gate.status = 'allowed';
    r.go(ID);
    expect(run().status).toBe('running');
    expect(starts).toHaveLength(1);
    // one more question, from the child
    gates.push({ requestId: ID, status: 'pending' });
    sessions.push({ id: 'child', requestId: ID, status: 'waiting', runs: [] } as never);
    r.changed(sessions[1]);
    expect(run().status).toBe('paused');
    gates[1].status = 'denied';
    r.go(ID);
    set(starts[0].id, { status: 'running' });
    finish(0);
    expect(starts).toHaveLength(2);
  });
  it('go between the end of the step and its check starts the next step once', () => {
    ask();
    gate.status = 'denied';
    set(starts[0].id, { status: 'running' });
    const s = set(starts[0].id, { status: 'done' });
    r.go(ID);
    expect(starts).toHaveLength(1);
    r.ended(s, 'x');
    r.ended(s, 'x');
    expect(starts).toHaveLength(2);
  });
  it('stop while the question is open', () => {
    ask();
    expect(r.stopStep(sessions[0])).toBe(true);
    expect(halted).toEqual([ID]);
    expect(run().status).toBe('stopped');
  });
  it('a step that cannot go on after it ends the route', () => {
    ask();
    r.stuck(ID, new Error('x'));
    expect(run()).toMatchObject({ status: 'error', why: W.resume(1) });
    expect(sessions[0].status).toBe('stopped');
  });
  it('survives a restart as a question; a cut one is resumed, not counted as finished', () => {
    ask();
    reboot();
    expect(run()).toMatchObject({ status: 'paused', why: W.gate });
    gate.status = 'allowed';
    sessions[0] = { ...sessions[0], status: 'done' }; // `recoverIndex`
    reboot();
    expect(run().status).toBe('interrupted');
    expect(halted).toContain(ID);
    r.go(ID);
    expect(starts[1]).toMatchObject({ id: starts[0].id, again: true });
    // died before the session went on: still not finished
    reboot();
    expect(states()).toEqual(['stopped', 'planned']);
  });
  it('one to an island that comes later in the route needs no gate', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    expect(r.covered(sessions[0])).toEqual(['marketing']);
    expect(r.covered({ id: 'child', requestId: ID })).toEqual([]);
    finish(0);
    starts[1].enter();
    expect(r.covered(sessions[1])).toEqual([]);
  });
});

describe('a step that is not finished (TASK-764)', () => {
  const half = (unfinished: string): void => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    r.ended(set(starts[0].id, { status: 'done', unfinished }), 'yarım');
  };
  it('pauses the route with what is missing; go resumes the same step, then the next one runs', () => {
    half('testler kırmızı');
    expect(starts).toHaveLength(1);
    expect(run()).toMatchObject({ status: 'paused', why: W.unfinished(1, 'testler kırmızı') });
    r.go(ID);
    expect(starts[1]).toMatchObject({ id: starts[0].id, again: true });
    expect(starts[1].prompt).toContain('eksik kaldığını yazdın');
    starts[1].enter();
    set(starts[0].id, { unfinished: undefined });
    finish(1);
    expect(states()).toEqual(['done', 'running']);
  });
  it('is not counted as finished by a restart or a stop', () => {
    half('');
    expect(run().why).toBe(W.unfinished(1, ''));
    const paused = run();
    reboot();
    expect(run()).toMatchObject({ status: 'paused', why: paused.why });
    r.stop(ID);
    expect(states()).toEqual(['stopped', 'planned']);
  });
  it('the bridge died before the record knew: paused at the next start', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    sessions[0] = { ...sessions[0], status: 'done', unfinished: 'x' };
    reboot();
    expect(run()).toMatchObject({ status: 'paused', why: W.unfinished(1, 'x') });
  });
});

describe('the cost cap', () => {
  const start = (): void => {
    r.approve('c', 't', TWO);
    starts[0].enter();
  };
  it('stops the route before a step that has nothing left', () => {
    start();
    set(starts[0].id, { costUsd: 3.97 });
    finish(0);
    expect(run()).toMatchObject({ status: 'stopped', why: W.cap(4), costUsd: 3.97 });
    expect(starts).toHaveLength(1);
  });
  it('a run that hit its budget is the cap, not a failure', () => {
    start();
    set(starts[0].id, { status: 'error', reason: 'error_max_budget_usd', costUsd: 4 });
    expect(run()).toMatchObject({ status: 'stopped', why: W.cap(4) });
  });
  it('a step that ran out of turns waits for the user, who goes on in the same session', () => {
    start();
    set(starts[0].id, { status: 'error', reason: 'error_max_turns', costUsd: 1.2 });
    // the bill that comes after the end changes nothing
    set(starts[0].id, { costUsd: 1.25 });
    expect(run()).toMatchObject({ status: 'paused', why: W.turns(1), costUsd: 1.25 });
    expect(starts).toHaveLength(1);
    r.go(run().id);
    expect(starts[1]).toMatchObject({ id: starts[0].id, again: true });
    starts[1].enter();
    expect(starts[1].budget).toBeCloseTo(2.75);
    expect(run().status).toBe('running');
    finish(1);
    expect(run().steps[0].state).toBe('done');
    expect(starts).toHaveLength(3);
  });
  it('two hand-offs at once cannot have it twice', () => {
    start();
    set(starts[0].id, { costUsd: 1, status: 'waiting' });
    const child = (id: string): number | undefined => {
      const usd = r.grant(ID, id, 'child');
      sessions.push({ id, requestId: ID, status: 'running', runs: [] } as never);
      return usd;
    };
    expect(child('a')).toBe(CHAT.limits.stepUsd);
    expect(child('b')).toBe(1);
    expect(() => child('d')).toThrow(W.cap(4));
    // the parent could not go on with what is left either: that is the cap, and the end
    let e: unknown;
    try {
      r.grant(ID, starts[0].id, 'again');
    } catch (x) {
      e = x;
    }
    r.stuck(ID, e);
    expect(run()).toMatchObject({ status: 'stopped', why: W.cap(4) });
  });
  it('counts what was spent before a restart, even when the index lost it', () => {
    start();
    set(starts[0].id, { costUsd: 1.5 });
    sessions = [];
    reboot();
    r.go(ID);
    starts[1].enter();
    expect(starts[1].budget).toBe(2.5);
  });
  it('a job that is over has no cap: the user talks to a session as before', () => {
    start();
    r.stop(ID);
    expect(r.grant(ID, starts[0].id, 'again')).toBeUndefined();
    expect(r.grant('another request', 'x', 'child')).toBeUndefined();
  });
});

describe('what is told when a route is over (TASK-747)', () => {
  it('once at its end, again when the bill changes, and for each record after a restart', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    expect(ended).toEqual([]);
    r.stop(ID);
    expect(ended).toEqual([[ID, 'stopped', 0]]);
    // the stopped process says what it cost after the route is over
    set(starts[0].id, { costUsd: 0.4 });
    expect(ended.at(-1)).toEqual([ID, 'stopped', 0.4]);
    ended = [];
    reboot();
    expect(ended).toEqual([[ID, 'stopped', 0.4]]);
  });
});

describe('after a restart', () => {
  const cut = (status: FleetSession['status'] = 'error'): void => {
    sessions = sessions.map((s) => ({ ...s, status, reason: RESTARTED }));
    reboot();
  };
  it('nothing starts by itself; go continues the step that did not finish, in its session', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    cut();
    expect(run().status).toBe('interrupted');
    expect(starts).toHaveLength(1);
    // nor does anything else start for it
    expect(() => r.grant(ID, starts[0].id, 'again')).toThrow();
    r.go(ID);
    expect(() => r.go(ID)).toThrow(W.goes);
    expect(starts[1]).toMatchObject({ id: starts[0].id, again: true });
    starts[1].enter();
    finish(1);
    expect(starts).toHaveLength(3);
    expect(starts[2].again).toBeUndefined();
  });
  it('died between the record and the session: go starts that step, once', () => {
    r.approve('c', 't', TWO);
    reboot();
    expect(run()).toMatchObject({ status: 'interrupted', steps: [{ state: 'planned' }, {}] });
    expect(() => r.approve('c', 't', TWO)).toThrow(W.twice);
    r.go(ID);
    expect(starts).toHaveLength(2);
  });
  it('died after the session ended and before the record said so: that step is not run again', () => {
    home.write('chats/c.json', '{}');
    r.approve('c', 't', TWO);
    starts[0].enter();
    cut('done');
    expect(states()).toEqual(['done', 'planned']);
    r.go(ID);
    starts[1].enter();
    expect(starts[1].requestId).toBe(ID);
    cut('done');
    // it was the last one: nothing is left to go on with
    expect(run().status).toBe('done');
    expect(requests[ID]).toBe('done');
    expect(() => r.go(ID)).toThrow(W.over);
  });
  it('a session that never began is replaced, and leaves the job', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    cut();
    known = false;
    r.go(ID);
    expect(starts[1].again).toBeUndefined();
    expect(starts[1].id).not.toBe(starts[0].id);
    expect(dropped).toEqual([starts[0].id]);
  });
  it('a bridge that goes down in order: interrupted, not stopped, and nothing starts any more', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    r.close();
    const s = set(starts[0].id, { status: 'stopped' }); // the bridge ends its sessions
    r.ended({ ...s, status: 'done' }, 'x');
    expect(disk().status).toBe('interrupted');
    expect(starts).toHaveLength(1);
    reboot();
    expect(run().status).toBe('interrupted');
    r.go(ID);
    expect(starts[1]).toMatchObject({ id: starts[0].id, again: true });
  });
  it('one that went down while a step started makes no session', async () => {
    r.approve('c', 't', TWO);
    r.close();
    starts[0].enter();
    await flush();
    expect(sessions).toEqual([]);
    expect(disk().status).toBe('interrupted');
  });
  it('a record somebody edited is not run', () => {
    r.approve('c', 't', TWO);
    const file = join(dir, 'routes', `${ID}.json`);
    const text = readFileSync(file, 'utf8').replace('marketing işi', 'her şeyi sil');
    writeFileSync(file, text);
    reboot();
    expect(r.list()).toEqual([]);
    expect(() => r.go(ID)).toThrow(W.unknown);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });
});

describe('its conversation', () => {
  it('was deleted by hand while the route runs: the route has its own copy and goes on', () => {
    r.approve('c', 't', TWO);
    starts[0].enter();
    expect(r.busy('c')).toBe(true);
    r.forget('c');
    expect(run().status).toBe('running');
    finish(0);
    starts[1].enter();
    finish(1);
    expect(r.busy('c')).toBe(false);
    r.forget('c');
    expect(readdirSync(join(dir, 'routes'))).toEqual([]);
  });
  it('is gone at the start: the record of a route that is over goes too', () => {
    home.write('chats/c.json', '{}');
    r.approve('c', 't', TWO);
    r.stop(ID);
    reboot();
    expect(r.list()).toHaveLength(1);
    home.remove('chats/c.json');
    reboot();
    expect(r.list()).toEqual([]);
    expect(readdirSync(join(dir, 'routes'))).toEqual([]);
  });
});

it('the stamp of an island changes with its manifest, its CLAUDE.md and everything in .claude', () => {
  const at = join(dir, 'fleet/islands/design');
  mkdirSync(join(at, '.claude/agents'), { recursive: true });
  mkdirSync(join(at, 'memory'));
  const seen = new Set([islandStamp(dir, 'design')]);
  for (const f of ['island.json', 'CLAUDE.md', '.claude/settings.json', '.claude/agents/a.md']) {
    writeFileSync(join(at, f), 'x');
    seen.add(islandStamp(dir, 'design'));
    writeFileSync(join(at, f), 'y');
    seen.add(islandStamp(dir, 'design'));
  }
  expect(seen.size).toBe(9);
  const before = islandStamp(dir, 'design');
  writeFileSync(join(at, 'memory/MEMORY.md'), 'x'); // an island's own work
  expect(islandStamp(dir, 'design')).toBe(before);
  rmSync(join(at, '.claude/agents/a.md'));
  expect(islandStamp(dir, 'design')).not.toBe(before);
});
