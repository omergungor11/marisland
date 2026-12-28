import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ROUTE_DIGITS, ROUTE_MAP } from '../content/route-map.ts';
import { CHAT } from '../content/chat.ts';
import { FLEET } from '../content/fleet.ts';
import { Scope } from '../core/scope.ts';
import { createChatMock } from '../fleet/chat-mock.ts';
import type { RouteRun } from '../fleet/protocol.ts';
import { generateWorld } from '../world/index.ts';
import { THEME_IDS } from '../world/types.ts';
import { berthOf, voyageRoute } from './courier-route.ts';
import type { LifeCtx } from './ctx.ts';
import { RouteLine, type RouteLineDeps } from './route-line.ts';
import {
  discSpot,
  legMarks,
  markSpacing,
  routeOnMap,
  routePlan,
  type LineMark,
} from './route-map.ts';

const NOW = FLEET.captureNow;
const world = generateWorld(1001);
const routes = createChatMock(NOW, true).state().routes!;
const byStatus = (s: RouteRun['status']): RouteRun => routes.find((r) => r.status === s)!;

describe('routeOnMap', () => {
  const running = byStatus('running');
  const paused = byStatus('paused');
  const over = byStatus('done');

  it('the route of the open conversation, else the only one that runs', () => {
    expect(routeOnMap(routes, paused.chat, NOW)).toBe(paused);
    expect(routeOnMap(routes, null, NOW)).toBe(running);
    expect(routeOnMap(routes, 'a-chat-without-a-route', NOW)).toBe(running);
  });

  it('nothing for another tab, a route that is over, or two that run', () => {
    expect(routeOnMap(routes, '', NOW)).toBeNull();
    expect(routeOnMap(routes, over.chat, NOW)).toBeNull();
    expect(routeOnMap([running, { ...running, id: 'x', chat: 'y' }], null, NOW)).toBeNull();
    expect(routeOnMap([paused], null, NOW)).toBeNull();
  });

  it('a plan nobody approved yet is on the map while its conversation is, not another job (TASK-758)', () => {
    const asked = { id: 't1', prompt: 'x', status: 'done' as const, at: NOW, route: paused.route };
    const turns = (id: string) => (id === 'mine' ? [asked] : undefined);
    const plan = routeOnMap([running], 'mine', NOW, turns)!;
    expect(plan.route).toBe(paused.route);
    expect(plan.steps.map((s) => s.state)).toEqual(paused.route.steps.map(() => 'planned'));
    // read every frame: the same object each time
    expect(routeOnMap([running], 'mine', NOW, turns)).toBe(plan);
    // started: its run; over: nothing; another conversation: as before
    const run = { ...paused, chat: 'mine', turn: 't1' };
    expect(routeOnMap([run], 'mine', NOW, turns)).toBe(run);
    expect(routeOnMap([{ ...run, status: 'done' }], 'mine', NOW, turns)).toBeNull();
    expect(routeOnMap([running], 'other', NOW, turns)).toBe(running);
  });
});

describe('routePlan', () => {
  it('the leg into a step that has started is behind', () => {
    const r = byStatus('running');
    expect(routePlan(r).legs.map((l) => l.done)).toEqual([false]);
    const second = { ...r, steps: [{ state: 'done' as const }, { state: 'running' as const }] };
    expect(routePlan(second).legs.map((l) => l.done)).toEqual([true]);
  });

  it('numbers the steps, marks what is done and tells twins apart', () => {
    const r = byStatus('paused');
    const plan = routePlan({
      ...r,
      route: {
        ...r.route,
        steps: [...r.route.steps, { island: 'marketing', task: 't', gives: 'g' }],
      },
      steps: [{ state: 'done' }, { state: 'done' }, { state: 'planned' }],
    });
    expect(plan.steps.map((s) => [s.n, s.mark, s.twin])).toEqual([
      [1, 'done', 0],
      [2, 'done', 0],
      [3, 'now', 1],
    ]);
    expect(plan.legs.map((l) => l.done)).toEqual([true, false]);
    expect(ROUTE_DIGITS.length).toBeGreaterThan(CHAT.limits.routeSteps);
  });
});

describe('marks', () => {
  const path = voyageRoute(world, 'marketing', 'qa')!;

  it('dots keep clear of both berths; dashes of a done leg lie closer', () => {
    const dots: LineMark[] = [];
    const dashes: LineMark[] = [];
    legMarks(path, false, 8, 0, dots);
    legMarks(path, true, 8, 0, dashes);
    expect(dashes.length).toBeGreaterThan(dots.length);
    const a = berthOf(world, 'marketing')!;
    for (const m of dots) {
      expect(Math.hypot(m.x - a.x, m.z - a.z)).toBeGreaterThan(ROUTE_MAP.clear - 0.5);
      expect(Math.hypot(m.dx, m.dz)).toBeCloseTo(1, 5);
    }
  });

  it('the gap doubles with the camera height, and twin discs stand apart', () => {
    expect(markSpacing(30)).toBe(ROUTE_MAP.spacing.base);
    expect(markSpacing(300)).toBeGreaterThan(markSpacing(100));
    const b = berthOf(world, 'qa')!;
    const p = discSpot(b, 4, 0);
    const q = discSpot(b, 4, 1);
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeCloseTo(4 * ROUTE_MAP.twin, 5);
  });
});

describe('RouteLine', () => {
  const build = (o: Partial<RouteLineDeps> = {}, motion = 1) => {
    const ctx = {
      cameraPos: new THREE.Vector3(0, 500, 500),
      swell: () => ({ amp: 0, speed: 0 }),
      motion: { scale: motion },
      hour: () => 12,
    } as unknown as LifeCtx;
    const line = new RouteLine(
      { seed: 1001, scope: new Scope('test'), group: new THREE.Group(), cameraPos: ctx.cameraPos },
      ctx,
      {
        routes: () => routes,
        focus: () => null,
        hidden: () => false,
        clockMs: (t) => NOW + t * 1000,
        path: (a, b) => voyageRoute(world, a, b),
        berths: THEME_IDS.map((t) => berthOf(world, t)),
        ...o,
      },
    );
    const at = (simT: number): number[] => {
      line.simT = simT;
      line.update(1);
      return Array.from(
        (line.mesh.instanceMatrix.array as Float32Array).slice(0, line.mesh.count * 16),
      );
    };
    return { line, at };
  };

  it('draws the running route, is no agent, and draws nothing without one', () => {
    const { line, at } = build();
    expect(at(2).length).toBeGreaterThan(0);
    expect(line.mesh.visible).toBe(true);
    expect(line.liveCount).toBe(0);
    expect(line.chat).toBe(byStatus('running').chat);
    for (const o of [{ routes: () => [] }, { hidden: () => true }, { focus: () => '' }]) {
      const none = build(o);
      expect(none.at(2)).toEqual([]);
      expect(none.line.mesh.visible).toBe(false);
      expect(none.line.chat).toBeNull();
    }
  });

  it('the same time gives the same frame; the dots drift, not with reduced motion', () => {
    const { at } = build();
    expect(at(2)).toEqual(at(2));
    expect(at(3)).not.toEqual(at(2));
    const calm = build({}, 0.3);
    expect(calm.at(3)).toEqual(calm.at(2));
  });

  it('gives the picker every mark', () => {
    const { line, at } = build();
    at(2);
    const out = new Float32Array(line.capacity * 4);
    expect(line.positions(out)).toBe(line.mesh.count);
    expect(out[3]).toBeGreaterThan(0);
  });
});
