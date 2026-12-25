/** TASK-731: who gets a bot when an island has more sessions than bots, and what hangs by it. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLEET_BOTS, MARK_STATE, TERMINAL_MARK } from '../content/fleet.ts';
import { waitingItems, waitingSessions } from '../fleet/inbox.ts';
import { mockTerminal } from '../fleet/mock.ts';
import type { FleetGate, FleetSession, SessionStatus } from '../fleet/protocol.ts';
import { Scope } from '../core/scope.ts';
import { perfLimit } from '../test/perf.ts';
import { createFleetBeacons, type BeaconHost, type BoundBot } from './fleet-beacons.ts';
import { bindFleetToBots, type BotHost, type BotMood } from './fleet-bots.ts';
import { decodeBotCode, visibleVariants } from './bot-code.ts';
import { buildFleetBeacon } from './geo/workers.ts';
import type { BotLook } from '../content/bot-look.ts';

const term = (
  id: string,
  status: SessionStatus = 'running',
  extra: Partial<FleetSession> = {},
): FleetSession =>
  ({
    id,
    island: 'coding',
    source: 'terminal',
    status,
    title: id,
    agent: 'default',
    lastLine: status === 'waiting' ? 'Write' : 'Edit',
    updatedAt: 0,
    ...extra,
  }) as FleetSession;
const asking = (id: string): FleetSession => term(id, 'waiting', { lastLine: 'AskUserQuestion' });

/** Coding = bots 10, 11; research = 20. */
const rig = () => {
  const sessions = new Map<string, FleetSession>();
  const gates = new Map<string, FleetGate>();
  const subs = new Set<() => void>();
  const store = {
    sessions,
    gates,
    subscribe: (cb: () => void) => (subs.add(cb), () => subs.delete(cb)),
  };
  const pinned = new Set<number>();
  const pins: number[] = [];
  const moods = new Map<number, BotMood>();
  const looks = new Map<number, BotLook | null>();
  const host: BotHost = {
    residentsOf: (k) => (k === 1 ? [10, 11] : k === 6 ? [20] : []),
    pin: (i) => (pins.push(i), pinned.add(i)),
    unpin: (i) => pinned.delete(i),
    setMood: (i, m) => moods.set(i, m),
    setLook: (i, l) => looks.set(i, l),
  };
  const fb = bindFleetToBots(store, { kinds: { workers: host } }, { releaseDelayS: 5 });
  const emit = (): void => subs.forEach((cb) => cb());
  const put = (...list: FleetSession[]): void => {
    for (const s of list) sessions.set(s.id, s);
    emit();
  };
  const drop = (id: string): void => {
    sessions.delete(id);
    emit();
  };
  const who = (): string[] =>
    [10, 11, 20].map((i) => fb.sessionOf(i)?.id ?? '-').filter((x) => x !== '-');
  return { fb, store, put, drop, who, pinned, pins, moods, looks, gates, emit };
};

describe('terminal sessions on the bots (TASK-731)', () => {
  it('gives the bots to who asks, then who works, main before subagent, resting last', () => {
    const r = rig();
    r.put(
      term('a-rest', 'waiting'),
      term('b-sub', 'running', { parentId: 'c-main' }),
      term('c-main'),
      asking('d-ask'),
    );
    r.fb.update(1);
    expect(r.who().sort()).toEqual(['c-main', 'd-ask']);
  });

  it('never moves a bot that works or asks; a resting one gives way', () => {
    const r = rig();
    r.put(term('m'), term('n'));
    r.fb.update(1);
    const first = [10, 11].map((i) => r.fb.sessionOf(i)!.id);
    r.put(asking('ask'), term('a-first'));
    r.fb.update(2);
    expect([10, 11].map((i) => r.fb.sessionOf(i)!.id)).toEqual(first);
    // one turn ends: the asking session takes that bot, which stays pinned (no second pin)
    r.put(term('n', 'waiting'));
    const bot = [10, 11].find((i) => r.fb.sessionOf(i)!.id === 'n')!;
    r.fb.update(3);
    expect(r.fb.sessionOf(bot)!.id).toBe('ask');
    expect(r.pinned.size).toBe(2);
    expect(r.pins).toHaveLength(2);
    expect(r.moods.get(bot)).toBe('ask');
  });

  it('releases the bot of a dropped session after the delay, calm at once', () => {
    const r = rig();
    r.put(asking('q'));
    r.fb.update(1);
    const bot = [10, 11].find((i) => r.fb.sessionOf(i))!;
    expect(r.moods.get(bot)).toBe('ask');
    r.drop('q');
    r.fb.update(2);
    expect(r.moods.get(bot)).toBe('rest');
    expect(r.looks.get(bot)?.eyes).toBe('idle');
    expect(r.fb.boundBots()[0].attention).toBe(false);
    r.fb.update(6.9);
    expect(r.pinned.has(bot)).toBe(true);
    r.fb.update(7.1);
    expect(r.pinned.size).toBe(0);
    expect(r.fb.boundBots()).toEqual([]);
  });

  it('asks for attention exactly where the inbox lists the session', () => {
    const r = rig();
    for (const s of mockTerminal(1_000_000)) r.store.sessions.set(s.id, s);
    r.emit();
    r.fb.update(1);
    const waiting = waitingSessions(waitingItems(r.store));
    let asked = 0;
    for (const i of [10, 11, 20]) {
      const s = r.fb.sessionOf(i);
      if (!s) continue;
      const entry = r.fb.boundBots().find((b) => b.bot === i)!;
      expect(entry.attention).toBe(waiting.has(s.id));
      expect(entry.terminal).toBe(true);
      if (entry.attention) asked++;
    }
    expect(asked).toBe(1);
  });

  it('hangs botless sessions by their parent, else by the island lead, capped', () => {
    const r = rig();
    r.put(
      term('a'),
      term('b'),
      term('a-kid', 'running', { parentId: 'a', island: 'research' }),
      term('a-kid2', 'running', { parentId: 'a', island: 'research' }),
      ...Array.from({ length: 12 }, (_, k) => term(`z${k}`)),
    );
    r.fb.update(1);
    const list = r.fb.boundBots();
    const kidBot = list.find((b) => b.subagent)!;
    // the one research bot takes the first subagent, the other hangs by the parent
    expect(kidBot.island).toBe('coding');
    const parent = [10, 11].find((i) => r.fb.sessionOf(i)!.id === 'a')!;
    expect(list.find((b) => b.bot === parent)!.pips!.length).toBeGreaterThan(0);
    for (const b of list) expect(b.pips?.length ?? 0).toBeLessThanOrEqual(TERMINAL_MARK.pip.max);
  });
});

describe('the terminal mark', () => {
  const geo = buildFleetBeacon();
  const variants = new Set<number>();
  const limb = geo.getAttribute('limb');
  for (let v = 0; v < limb.count; v++) variants.add(limb.getX(v));

  it('shows the gem at aSeed 0 and one window + one glyph per state', () => {
    expect([...variants].sort((a, b) => a - b)).toEqual([30, 31, 45, 46, 47, 48, 49]);
    const shown = (seed: number): number[] => visibleVariants(seed).filter((v) => variants.has(v));
    expect(shown(0)).toEqual([30]);
    for (const state of Object.values(MARK_STATE)) {
      const seed = 2000 * (1 + 3 * state);
      expect(decodeBotCode(seed).eyes).toBe(state);
      expect(shown(seed)).toEqual([31, 45 + state]);
    }
  });

  it('[perf] draws 40 sessions in one instanced mesh', () => {
    const n = 40;
    const zero = new Array<number>(n).fill(0);
    const one = new Array<number>(n).fill(1.7);
    const host = {
      mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1),
      motionScale: 1,
      active: new Array<number>(n).fill(1),
      scale: one,
      pscale: one,
      phase: zero,
      x: zero,
      y: zero,
      z: zero,
      px: zero,
      py: zero,
      pz: zero,
      yaw: zero,
      pyaw: zero,
    } satisfies BeaconHost;
    const list: BoundBot[] = Array.from({ length: n }, (_, bot) => ({
      bot,
      island: 'coding',
      terminal: true,
      state: MARK_STATE.ask,
      attention: true,
    }));
    const group = new THREE.Group();
    const scope = new Scope('t731');
    const sys = createFleetBeacons(group, scope, host, () => list, {
      position: new THREE.Vector3(30, 40, 30),
    });
    const mesh = group.children[0] as THREE.InstancedMesh;
    for (let k = 0; k < 2000; k++) sys.update!(1 / 60, 0.5);
    // eslint-disable-next-line no-restricted-properties
    const t0 = performance.now();
    for (let k = 0; k < 2000; k++) sys.update!(1 / 60, 0.5);
    // eslint-disable-next-line no-restricted-properties
    const ms = (performance.now() - t0) / 2000;
    process.stdout.write(`fleet-beacons, 40 marks: ${ms.toFixed(4)} ms/frame\n`);
    expect(mesh.count).toBe(40);
    expect(FLEET_BOTS.maxBeacons).toBeGreaterThanOrEqual(40);
    expect(ms).toBeLessThan(perfLimit(0.5));
    scope.dispose();
  });

  it('[perf] binds 40 sessions: per store event and per idle step', () => {
    const r = rig();
    r.put(
      ...Array.from({ length: 40 }, (_, k) =>
        term(`s${k}`, k % 3 ? 'running' : 'waiting', k > 9 ? { parentId: `s${k % 10}` } : {}),
      ),
    );
    r.fb.update(1);
    const time = (times: number, f: () => void): number => {
      // eslint-disable-next-line no-restricted-properties
      const t0 = performance.now();
      for (let k = 0; k < times; k++) f();
      // eslint-disable-next-line no-restricted-properties
      return (performance.now() - t0) / times;
    };
    const event = time(500, () => (r.emit(), r.fb.update(2)));
    const idle = time(5000, () => r.fb.update(3));
    process.stdout.write(
      `fleet-bots, 40 sessions: ${event.toFixed(4)} ms/event, ${idle.toFixed(5)} ms/idle step\n`,
    );
    expect(event).toBeLessThan(perfLimit(2));
  });
});
