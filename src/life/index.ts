import * as THREE from 'three';
import { BUDGETS } from '../content/budgets.ts';
import {
  ACTIVITY,
  CATS,
  CRABS,
  CULTURE_BOATS,
  SAILBOAT,
  GULLS,
  LIFE_PLAN,
  SHEEP,
  VILLAGERS,
  WORKER_ZONES,
} from '../content/life.ts';
import type { System } from '../core/loop.ts';
import { AmbientScheduler } from './ambient.ts';
import {
  ArcKind,
  dolphinArcCfg,
  dolphinGeometry,
  fishArcCfg,
  pickDolphinSpot,
  pickJumpSpot,
} from './arcs.ts';
import type { AgentKind } from './agents.ts';
import {
  islandRing,
  lanternWharfRoute,
  mooringsOf,
  resolveRoutes,
  Rowboats,
  Sailboats,
} from './boats.ts';
import { WakeFoam } from './wake.ts';
import { makeCtx, setMotion, type LifeCtx, type LifeDeps } from './ctx.ts';
import { FishSchools } from './fish.ts';
import { flockCentres, Gulls, type Perch } from './gulls.ts';
import type { Cats, Crabs, Sheep, Villagers } from './land.ts';
import type { Butterflies, Puffins, SpotCritters } from './critters.ts';
import { createCritterKinds, createSpotCritters, type Ducks } from './critters.ts';
import { Fireflies, planBugHunt, planEmbers, planSwarms } from './fireflies.ts';
import { createLandKinds, type LandKind } from './land.ts';
import { buildSolids, buildWalkGraph, makeMask, makeStopMask } from './land-world.ts';
import { createWorkers, type Workers } from './workers.ts';
import { marinaPerches } from './marina-world.ts';

export type { LifeDeps } from './ctx.ts';
export { AmbientScheduler } from './ambient.ts';
export type { AmbientEvent, AmbientType } from './ambient.ts';

export interface LifeSystem extends System {
  readonly group: THREE.Group;
  fixedUpdate(dt: number): void;
  update(dt: number, alpha: number): void;
  onTier(tier: number): void;
  dispose(): void;
  /** Reduced motion: 0.3, normal: 1. */
  setMotionScale(s: number): void;
  /** The shared life context (couriers read its swell / motion scale). */
  readonly ctx: LifeCtx;
  /** Register a kind created outside (fleet couriers): driven and counted like the built-in ones. */
  add(kind: AgentKind): void;
  /** Fish scatter point (world xz) or null. */
  setCursorWorld(x: number | null, z?: number | null): void;
  /**
   * Piers (indices into `world.docks`) hidden by flooding (sweep D1): villagers stop walking out
   * to their ends and gulls stop landing there. Boats keep their moorings (they float anyway).
   */
  setDocksHidden(docks: ReadonlySet<number>): void;
  readonly stats: { agents: number };
  readonly ambient: AmbientScheduler;
  /** Kinds by name, for tests / debug / the reaction layer. */
  readonly kinds: {
    sailboats?: Sailboats;
    /** Culture boats (TASK-434): HQ ferries on the timetable, QA inspection boat, Design lantern boat. */
    ferries?: Sailboats;
    patrol?: Sailboats;
    lanternBoat?: Sailboats;
    rowboats?: Rowboats;
    parked?: Rowboats;
    gulls?: Gulls;
    fish?: FishSchools;
    jumpers?: ArcKind;
    dolphins?: ArcKind;
    /** Land agents (TASK-161): alive from tier 2 (crabs 3); `positions()` feeds picking. */
    villagers?: Villagers;
    cats?: Cats;
    sheep?: Sheep;
    crabs?: Crabs;
    /** Department workers (Phase 3): replace the villagers; alive from tier 2, sit and type at desks. */
    workers?: Workers;
    /** Night fireflies: render-rate particles (not an agent: excluded from `stats.agents`). */
    fireflies?: Fireflies;
    /** Theme creatures (TASK-332): ducks on the Coding pool (agents), day butterflies over Design (particles). */
    ducks?: Ducks;
    butterflies?: Butterflies;
    /** Bug Zoo ladybugs (TASK-433): the butterfly model in red, particles like the butterflies. */
    ladybugs?: Butterflies;
    /** Marketing cliff-ledge puffin colony (TASK-332): particles, not agents. */
    puffins?: Puffins;
    /** Fleet couriers (M51): one ship per island, added by the app when a fleet feed is on. */
    couriers?: AgentKind;
    /** TASK-749: the way ahead of the route on the map (not counted as an agent). */
    route?: AgentKind;
  };
  /** Story-spot animals (TASK-433): instanced per species, not agents (not in `kinds`, never counted or picked). */
  readonly spots?: SpotCritters;
  /** Seaward dock-end / mooring perches used by landing gulls. */
  readonly counts: { coconutDrops: number };
}

export function createLife(deps: LifeDeps): LifeSystem {
  const ctx = makeCtx(deps);
  const plan = { ...LIFE_PLAN[deps.quality], ...deps.plan };
  const group = new THREE.Group();
  group.name = 'life';
  const base = { seed: deps.seed, scope: deps.scope, group, cameraPos: deps.cameraPos };
  const kinds: LifeSystem['kinds'] = {};
  const all: AgentKind[] = [];

  const allRoutes = resolveRoutes(ctx);
  const routes = allRoutes.filter((r) => r.kind !== 'ferry');
  const ferryRoutes = allRoutes.filter((r) => r.kind === 'ferry');
  const P = CULTURE_BOATS.patrol;
  const patrolRing = plan.patrolBoats > 0 ? islandRing(ctx, P.theme, P.margin, P.slalom) : null;
  const LB = CULTURE_BOATS.lantern;
  const lanternWharf = plan.lanternBoats > 0 ? lanternWharfRoute(ctx) : null;
  const lanternRing =
    lanternWharf ?? (plan.lanternBoats > 0 ? islandRing(ctx, LB.theme, LB.margin) : null);
  const sailing = routes.length > 0 && plan.sailboats > 0 ? plan.sailboats : 0;
  const ferrying = ferryRoutes.length > 0 && plan.ferries > 0 ? plan.ferries : 0;
  const patrolling = patrolRing ? plan.patrolBoats : 0;
  const lanterns = lanternRing ? plan.lanternBoats : 0;
  // every boat kind stamps into ONE foam mesh (a mesh per kind cost a draw call each, TASK-435)
  const boatCount = sailing + ferrying + patrolling + lanterns;
  const wake = boatCount > 0 ? new WakeFoam(base, ctx, boatCount) : null;
  let wakeBase = 0;
  const wakeSlot = (n: number): { foam: WakeFoam; base: number } => {
    const slot = { foam: wake as WakeFoam, base: wakeBase };
    wakeBase += n;
    return slot;
  };
  if (sailing > 0) {
    const avoid = allRoutes.flatMap((r) => r.stops);
    kinds.sailboats = new Sailboats(
      base,
      ctx,
      routes,
      sailing,
      { name: 'sailboat', variant: 0, speed: SAILBOAT.speed, avoid },
      wakeSlot(sailing),
    );
    all.push(kinds.sailboats);
  }
  if (ferrying > 0) {
    const F = CULTURE_BOATS.ferry;
    kinds.ferries = new Sailboats(
      base,
      ctx,
      ferryRoutes,
      ferrying,
      { name: 'ferry', variant: F.variant, speed: F.speed, ferry: true },
      wakeSlot(ferrying),
    );
    all.push(kinds.ferries);
  }
  if (patrolRing) {
    kinds.patrol = new Sailboats(
      base,
      ctx,
      [patrolRing],
      patrolling,
      { name: 'patrol', variant: P.variant, speed: P.speed },
      wakeSlot(patrolling),
    );
    all.push(kinds.patrol);
  }
  if (lanternRing) {
    kinds.lanternBoat = new Sailboats(
      base,
      ctx,
      [lanternRing],
      lanterns,
      lanternWharf
        ? {
            name: 'lanternBoat',
            variant: LB.variant,
            speed: LB.speed,
            ferry: true,
            decel: LB.decel,
            startFrac: 0,
          }
        : { name: 'lanternBoat', variant: LB.variant, speed: LB.speed },
      wakeSlot(lanterns),
    );
    all.push(kinds.lanternBoat);
  }
  const moorings = mooringsOf(ctx, 'rowboat', plan.rowboats);
  if (moorings.length > 0) {
    kinds.rowboats = new Rowboats(base, ctx, moorings);
    all.push(kinds.rowboats);
  }
  const parked = mooringsOf(ctx, 'sailboat', plan.parked);
  if (parked.length > 0) {
    kinds.parked = new Rowboats(base, ctx, parked, 'parked');
    all.push(kinds.parked);
  }

  const perches: Perch[] = [];
  for (const d of ctx.world.docks ?? []) {
    const reach = d.segments * 2;
    perches.push({
      x: d.x + Math.cos(d.rotY) * reach,
      y: GULLS.land.perchY,
      z: d.z + Math.sin(d.rotY) * reach,
    });
  }
  for (const l of ctx.world.landmarks ?? []) {
    const top = GULLS.land.landmarkTop[l.kind];
    if (top !== undefined) perches.push({ x: l.x, y: ctx.h(l.x, l.z) + top, z: l.z });
  }
  // TASK-662: the Horseshoe Harbour's tower and quay edge (after the dock perches: `setPerchOff` indexes those first)
  perches.push(...marinaPerches(ctx.world));
  const centres = flockCentres(ctx, ctx.rngFor('flocks'));
  if (centres.length > 0 && plan.flocks > 0) {
    kinds.gulls = new Gulls(base, ctx, deps.quality, centres, perches);
    all.push(kinds.gulls);
  }
  if (plan.schools > 0) {
    kinds.fish = new FishSchools(base, ctx, deps.quality);
    all.push(kinds.fish);
  }
  if (plan.jumpers > 0) {
    kinds.jumpers = new ArcKind(base, ctx, 'jumper', plan.jumpers, fishArcCfg);
    all.push(kinds.jumpers);
  }
  if (plan.dolphins > 0) {
    kinds.dolphins = new ArcKind(
      { ...base, geometry: dolphinGeometry() },
      ctx,
      'dolphin',
      plan.dolphins,
      dolphinArcCfg,
    );
    all.push(kinds.dolphins);
  }

  const solids = buildSolids(ctx);
  const stopSolids = buildSolids(ctx, ACTIVITY.stopMargin);
  const graph = buildWalkGraph(ctx);
  const land = createLandKinds(base, ctx, plan, {
    graph,
    masks: {
      sheep: makeMask(ctx, solids, SHEEP.zones),
      cats: makeMask(ctx, solids, CATS.zones),
      crabs: makeMask(ctx, solids, CRABS.zones, CRABS.maxDepth),
    },
  });
  Object.assign(kinds, land);
  kinds.workers = createWorkers(base, ctx, plan, {
    graph,
    mask: makeMask(ctx, solids, WORKER_ZONES, -VILLAGERS.minWalkY),
    stopMask: makeStopMask(ctx, stopSolids, WORKER_ZONES, -VILLAGERS.minWalkY),
  });
  const critters = createCritterKinds(base, ctx, plan);
  Object.assign(kinds, critters);
  const spots = createSpotCritters(base, ctx);
  const landKinds: LandKind[] = [
    land.villagers,
    kinds.workers,
    land.cats,
    land.sheep,
    land.crabs,
    critters.ducks,
  ].filter((k): k is NonNullable<typeof k> => k !== undefined);
  all.push(...landKinds);

  const swarms = planSwarms(ctx, plan.fireflies, ctx.rngFor('fireflies'));
  const bugs = plan.fireflies > 0 ? planBugHunt(ctx) : [];
  const embers = plan.fireflies > 0 ? planEmbers(ctx) : [];
  if (swarms.length > 0 || bugs.length > 0 || embers.length > 0)
    kinds.fireflies = new Fireflies(base, ctx, swarms, plan.fireflies, bugs, embers);

  const ambient = new AmbientScheduler(deps.seed);
  const spotRng = ctx.rngFor('spots');
  const counts = { coconutDrops: 0 };
  // TASK-557 (D-133): ambient visitors (a fish jump, a dolphin pair) only come while the agent budget has room
  // for them; the plan itself is trimmed so they do (a full pool made the dev set read 62 / 60).
  const room = (n: number): boolean => {
    let live = 0;
    for (const k of all) live += k.liveCount;
    return live + n <= BUDGETS[deps.quality].agents;
  };
  ambient.on('fishJump', (e) => {
    if (!kinds.jumpers || deps.getTier() < 2 || !room(1)) return;
    const s = pickJumpSpot(ctx, spotRng, e.r);
    if (s) kinds.jumpers.trigger(s.x, s.z, s.dx, s.dz);
  });
  ambient.on('gullLand', (e) => {
    kinds.gulls?.land(e.r, e.r2);
  });
  ambient.on('coconutDrop', () => {
    counts.coconutDrops++; // placeholder: the prop layer subscribes to drive the real drop
  });
  ambient.on('dolphins', (e) => {
    if (!kinds.dolphins || deps.getTier() < 1 || !room(2)) return;
    const s = pickDolphinSpot(ctx, spotRng, e.r);
    if (!s) return;
    kinds.dolphins.trigger(s.x, s.z, s.dx, s.dz, 0);
    kinds.dolphins.trigger(s.x - s.dz * 1.6, s.z + s.dx * 1.6, s.dx, s.dz, 0.1);
  });

  const stats = { agents: 0 };
  const recount = (): number => {
    let n = 0;
    for (const k of all) n += k.liveCount;
    stats.agents = n;
    deps.counters.agents = n;
    return n;
  };
  deps.scope.defer(() => group.removeFromParent());
  recount();

  return {
    name: 'life',
    group,
    ctx,
    add(kind) {
      kind.motionScale = ctx.motion.scale;
      all.push(kind);
      recount();
    },
    kinds,
    spots,
    ambient,
    counts,
    stats,
    fixedUpdate(dt) {
      const tier = deps.getTier();
      kinds.fish?.syncTier(tier);
      for (const k of landKinds) k.syncTier(tier);
      ambient.fixedUpdate();
      for (const k of all) k.fixedUpdate(dt);
      wake?.fixedUpdate(dt);
    },
    update(_dt, alpha) {
      for (const k of all) k.update(alpha);
      wake?.update(alpha);
      kinds.fireflies?.update(alpha);
      kinds.butterflies?.update(alpha);
      kinds.ladybugs?.update(alpha);
      kinds.puffins?.update(alpha);
      spots?.update();
      recount();
    },
    onTier(tier) {
      kinds.fish?.syncTier(tier);
      for (const k of landKinds) k.syncTier(tier);
    },
    setMotionScale(s) {
      setMotion(ctx, s);
      for (const k of all) k.motionScale = s;
      if (kinds.fireflies) kinds.fireflies.motionScale = s;
      if (kinds.butterflies) kinds.butterflies.motionScale = s;
      if (kinds.ladybugs) kinds.ladybugs.motionScale = s;
      if (kinds.puffins) kinds.puffins.motionScale = s;
      if (spots) spots.motionScale = s;
    },
    setCursorWorld(x, z = null) {
      kinds.fish?.setRepel(x, z);
    },
    setDocksHidden(docks) {
      kinds.villagers?.setDocksHidden(docks);
      kinds.workers?.setDocksHidden(docks);
      // dock perches come first, one per dock (see `perches` above)
      const nDocks = (ctx.world.docks ?? []).length;
      for (let p = 0; p < nDocks; p++) kinds.gulls?.setPerchOff(p, docks.has(p));
    },
    dispose() {
      group.removeFromParent();
    },
  };
}
