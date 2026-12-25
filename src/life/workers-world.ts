/**
 * Worker world queries and spawn planning (Phase 3, TASK-307). Pure data: no three.js, no clock, no
 * `Math.random` — every choice comes from a label-forked `Rng`, so a seed always yields the same
 * seats, quotas and spawn points. Seats come from `content/offices.ts` WORK_SPOTS through
 * `world/lot-frame.ts`, i.e. exactly where the interior geometry builds its desks.
 */
import {
  ACTIVITY,
  STILT_SPUR,
  TABLEAU,
  tableauMax,
  VILLAGERS,
  WORKERS,
  type ItineraryStep,
  type TableauBotSpec,
} from '../content/life.ts';
import {
  INTERIOR_OF,
  OFFICE_DEFS,
  RAISED_FLOOR,
  WORK_SPOTS,
  floorOf,
  type WorkPose,
} from '../content/offices.ts';
import { THEMES } from '../content/themes.ts';
import type { Rng } from '../core/rng.ts';
import { lotLocalToWorld, lotPivotY } from '../world/lot-frame.ts';
import type { ThemeId, WorldData } from '../world/types.ts';
import type { LifeCtx } from './ctx.ts';
import { allocate, type Mask, type WalkGraph } from './land-world.ts';
import { planMarina, type TownBot } from './marina-world.ts';
import { planLuna } from './luna-world.ts';

export interface Seat {
  /** Index into `world.lots` / `WORK_SPOTS[def]`. */
  lot: number;
  spot: number;
  island: number;
  /** World position of the seat (u); the worker's feet sink by `sit` when seated. */
  x: number;
  z: number;
  /** World heading (xz angle, atan2(dz, dx)) the worker faces at the desk. */
  hd: number;
  pose: WorkPose;
  sit: number;
  /**
   * World y of the floor under the seat: the interior floor the desk is built on (lot pivot +
   * floorOf(def), raised on the stilt lab). NaN = the terrain (shells without an interior, legacy
   * door-side benches).
   */
  floor: number;
  /** Walk-graph node of the lot door. */
  node: number;
  /** Just inside the door (NaN when the seat is outdoors, e.g. a bench). */
  ex: number;
  ez: number;
  /** In front of the door (outpost islands start / end here). */
  dx: number;
  dz: number;
}

/** Every seat of every lot, in lot order then spot order. */
export function seatsOf(world: Pick<WorldData, 'lots' | 'height'>): Seat[] {
  const out: Seat[] = [];
  (world.lots ?? []).forEach((lot, li) => {
    const spots = WORK_SPOTS[lot.defId];
    if (!spots) return;
    const themed = lot.defId in OFFICE_DEFS;
    const floor = INTERIOR_OF[lot.defId] ? lotPivotY(lot, world.height) + floorOf(lot.defId) : NaN;
    const ent = lotLocalToWorld(lot, 0, lot.d / 2 - 0.3);
    const front = lotLocalToWorld(lot, 0, lot.d / 2 + WORKERS.outpost.anchorGap);
    spots.forEach((s, si) => {
      const p = lotLocalToWorld(lot, s.x, s.z);
      const inside = s.z <= lot.d / 2 - 0.2;
      out.push({
        lot: li,
        spot: si,
        island: lot.islandId,
        x: p.x,
        z: p.z,
        // lot-local heading f looks along (sin f, cos f): world heading = rotY - f
        hd: lot.rotY - s.face,
        pose: (themed ? s.pose : WORKERS.legacyPose) as WorkPose,
        sit: s.sit,
        floor,
        node: lot.node,
        ex: inside ? ent.x : NaN,
        ez: inside ? ent.z : NaN,
        dx: front.x,
        dz: front.z,
      });
    });
  });
  return out;
}

/**
 * Deck spurs for raised shells standing in water (the stilt lab, TASK-379). `buildWalkGraph` drops
 * water nodes, so such a door is an isolated node (comp −1) and its seats were unreachable. For
 * each one this adds a chain of deck nodes (`STILT_SPUR.step` apart, feet on `STILT_SPUR.deckY`)
 * from the door to the nearest walkable node within `STILT_SPUR.maxReach`, and marks the door
 * walkable. Spur nodes over walkable ground (≥ `VILLAGERS.minWalkY`) keep their feet on the terrain
 * (deck NaN), only the ones over water stand on the deck. The graph is extended IN PLACE (typed arrays are re-allocated; node ids of existing
 * nodes never change), so every holder of `g` sees it. Doors that are already walkable (a real
 * worldgen spur) are left alone, so this is a fallback that never fights worldgen. Returns the
 * number of spurs added.
 */
export function attachDeckSpurs(ctx: Pick<LifeCtx, 'world' | 'h'>, g: WalkGraph): number {
  const adds: { door: number; to: number; pts: { x: number; z: number }[] }[] = [];
  for (const l of ctx.world.lots ?? []) {
    if (!(RAISED_FLOOR[l.defId] > 0) || l.node < 0 || l.node >= g.n || g.comp[l.node] >= 0)
      continue;
    if (adds.some((a) => a.door === l.node)) continue;
    let to = -1;
    let best: number = STILT_SPUR.maxReach;
    for (let i = 0; i < g.n; i++) {
      if (g.comp[i] < 0) continue;
      const d = Math.hypot(g.x[i] - g.x[l.node], g.z[i] - g.z[l.node]);
      if (d < best) {
        best = d;
        to = i;
      }
    }
    if (to < 0) continue;
    const k = Math.max(0, Math.ceil(best / STILT_SPUR.step) - 1);
    const pts: { x: number; z: number }[] = [];
    for (let j = 1; j <= k; j++) {
      const t = j / (k + 1);
      pts.push({
        x: g.x[l.node] + (g.x[to] - g.x[l.node]) * t,
        z: g.z[l.node] + (g.z[to] - g.z[l.node]) * t,
      });
    }
    adds.push({ door: l.node, to, pts });
  }
  if (adds.length === 0) return 0;
  const n0 = g.n;
  const n1 = n0 + adds.reduce((a, b) => a + b.pts.length, 0);
  const grow = <T extends Float32Array | Int32Array | Uint8Array>(a: T, fill: number): T => {
    const out = new (a.constructor as new (n: number) => T)(n1);
    out.set(a);
    out.fill(fill, n0);
    return out;
  };
  g.x = grow(g.x, 0);
  g.z = grow(g.z, 0);
  g.deckY = grow(g.deckY, STILT_SPUR.deckY);
  g.comp = grow(g.comp, -1);
  g.kind = grow(g.kind, 0);
  g.dockOf = grow(g.dockOf, -1);
  let id = n0;
  for (const a of adds) {
    const c = g.comp[a.to];
    const chain = [a.door];
    for (const p of a.pts) {
      g.x[id] = p.x;
      g.z[id] = p.z;
      if (ctx.h(p.x, p.z) >= VILLAGERS.minWalkY) g.deckY[id] = NaN;
      g.comp[id] = c;
      g.adj.push([]);
      chain.push(id++);
    }
    chain.push(a.to);
    g.comp[a.door] = c;
    g.deckY[a.door] = STILT_SPUR.deckY;
    for (let j = 0; j + 1 < chain.length; j++) {
      g.adj[chain[j]].push(chain[j + 1]);
      g.adj[chain[j + 1]].push(chain[j]);
    }
  }
  g.n = n1;
  return adds.length;
}

/** An outpost stop: in front of a lot door (`lot` ≥ 0), or a fixture / landmark. */
export interface Anchor {
  x: number;
  z: number;
  lot: number;
}

/** Stops of an island without a walk graph (Lonely Palm's field station): doors, fixtures, the palm. */
export function outpostAnchors(ctx: LifeCtx, id: number, mask: Mask): Anchor[] {
  const w = ctx.world;
  const out: Anchor[] = [];
  const add = (a: Anchor): void => {
    if (mask(a.x, a.z)) out.push(a);
  };
  (w.lots ?? []).forEach((l, li) => {
    if (l.islandId !== id) return;
    const p = lotLocalToWorld(l, 0, l.d / 2 + WORKERS.outpost.anchorGap);
    add({ x: p.x, z: p.z, lot: li });
  });
  for (const f of w.fixtures ?? []) {
    if (f.islandId !== id) continue;
    add({
      x: f.x + Math.cos(f.rotY) * 1.2,
      z: f.z + Math.sin(f.rotY) * 1.2,
      lot: -1,
    });
  }
  const isl = w.islands[id];
  for (const m of w.landmarks ?? []) {
    if (m.islandId !== id || m.kind !== 'lonelyPalm') continue;
    // step off towards the island centre so the palm stays a clean silhouette
    const a = Math.atan2(isl.cz - m.z, isl.cx - m.x);
    add({
      x: m.x + Math.cos(a) * WORKERS.outpost.palmGap,
      z: m.z + Math.sin(a) * WORKERS.outpost.palmGap,
      lot: -1,
    });
  }
  return out;
}

export interface WorkerSpawn {
  island: number;
  theme: ThemeId;
  /** Walk-graph component, −1 = outpost island. */
  comp: number;
  /** Graph node to start on (the lot door when seated); outposts: unused (−1). */
  node: number;
  /** Seat index the worker starts seated at, −1 = standing. */
  seat: number;
  /** Outpost anchor index to start at. */
  anchor: number;
  /** Near-focus ambient slot (M14c): asleep until the camera focuses its island. */
  ambient?: boolean;
  /** A story-spot tableau bot (TASK-432): an ambient slot that stands (or lies) at its spot. */
  tableau?: TableauBot;
  /** The department bot the quota left out (TASK-573), see `WorkerPlan.extra`. */
  extra?: boolean;
}

/** One fixed bot of a story-spot tableau, in world space. */
export interface TableauBot {
  kind: string;
  island: number;
  x: number;
  z: number;
  /** World y of the feet, NaN = on the terrain. */
  y: number;
  /** World heading (xz angle, atan2(dz, dx)). */
  hd: number;
  pose: string;
  item?: ItineraryStep['item'];
  pace?: { reach: number; speed: number; pause: number };
  ritual?: { id: string; pose: string };
  beats?: TableauBotSpec['beats'];
  /** Bots sharing a story spot: `group` is the spot, `k` the bot's rank in it (chat partners alternate). */
  group: number;
  k: number;
  /** A marina town bot (TASK-662): works a shift, may walk a closed-form route (marina-world.ts). */
  town?: TownBot;
  /** Which town a town bot belongs to (unset: the marina; 'luna': the sea-top fun park, TASK-672). */
  site?: 'luna';
}

/**
 * The fixed bots of the world's story spots (`TABLEAU` by `kind`), at most `max` per
 * island (`max`), in story order. Pure data: offsets map through the spot frame (lot-frame), `look` resolves
 * to the nearest fixture of that def within 6 u.
 */
export function planTableaus(
  world: Pick<WorldData, 'storySpots' | 'fixtures'> & { islands?: readonly { theme: string }[] },
  max: number | ((theme: string) => number),
): TableauBot[] {
  const out: TableauBot[] = [];
  const per = new Map<number, number>();
  (world.storySpots ?? []).forEach((sp, group) => {
    const bots = TABLEAU[sp.kind];
    if (!bots) return;
    const have = per.get(sp.islandId) ?? 0;
    const cap = typeof max === 'number' ? max : max(world.islands?.[sp.islandId]?.theme ?? '');
    if (have + bots.length > cap) return;
    per.set(sp.islandId, have + bots.length);
    bots.forEach((b, k) => {
      const p = lotLocalToWorld({ x: sp.pos.x, z: sp.pos.z, rotY: sp.rotY }, b.dx, b.dz);
      let hd = sp.rotY + (b.turn ?? 0);
      if (b.look) {
        let best = 36;
        for (const f of world.fixtures ?? []) {
          if (f.defId !== b.look || f.islandId !== sp.islandId) continue;
          const d = (f.x - p.x) ** 2 + (f.z - p.z) ** 2;
          if (d < best) {
            best = d;
            hd = Math.atan2(f.z - p.z, f.x - p.x);
          }
        }
      }
      out.push({
        kind: sp.kind,
        island: sp.islandId,
        x: p.x,
        z: p.z,
        y: b.atSpot ? sp.pos.y + (b.dy ?? 0) : NaN,
        hd,
        pose: b.pose,
        item: b.item,
        pace: b.pace,
        ritual: b.ritual,
        beats: b.beats,
        group,
        k,
      });
    });
  });
  return out;
}

export interface WorkerPlan {
  spawns: WorkerSpawn[];
  seats: Seat[];
  /** Outpost anchors per island (empty for graph islands). */
  anchors: Anchor[][];
  /**
   * The bot of a department the quota left empty (`GUARANTEED_BOT`, TASK-573). Appended after the
   * ambient slots, so no other bot's slot (and hash stream) moves; like them it sleeps until the camera
   * focuses its island or it holds a session, and then takes one of the pool's places.
   */
  extra: WorkerSpawn[];
}

/** The department that always has one bot, so its fleet sessions have someone to sit (TASK-573). */
const GUARANTEED_BOT: ThemeId = 'research';

/**
 * Allocate `total` workers over the islands by `THEMES[theme].workers.weight` (D'Hondt), capped by
 * the theme cap and what the island can host (seats + a couple of walkers; outposts take 2). The
 * share `deskShare` of an island's workers start seated.
 */
export function planWorkers(
  ctx: LifeCtx,
  g: WalkGraph,
  mask: Mask,
  total: number,
  rng: Rng,
): WorkerPlan {
  const w = ctx.world;
  attachDeckSpurs(ctx, g);
  const seats = seatsOf(w);
  const compSize = new Map<number, number>();
  for (let i = 0; i < g.n; i++)
    if (g.comp[i] >= 0) compSize.set(g.comp[i], (compSize.get(g.comp[i]) ?? 0) + 1);

  const info = w.islands.map((isl, id) => {
    let comp = -1;
    for (const s of w.settlements ?? []) {
      if (s.islandId !== id || s.hub.node < 0 || s.hub.node >= g.n) continue;
      const c = g.comp[s.hub.node];
      if (c >= 0 && (compSize.get(c) ?? 0) >= 3) {
        comp = c;
        break;
      }
    }
    const mine = seats.map((_s, k) => k).filter((k) => seats[k].island === id);
    const reach =
      comp >= 0 ? mine.filter((k) => seats[k].node >= 0 && g.comp[seats[k].node] === comp) : mine;
    const anchors = comp < 0 ? outpostAnchors(ctx, id, mask) : [];
    const T = THEMES[isl.theme].workers;
    const cap =
      comp >= 0
        ? Math.min(
            T.cap,
            reach.length > 0 ? reach.length + 2 : Math.floor((compSize.get(comp) ?? 0) / 3),
          )
        : anchors.length >= 2
          ? Math.min(T.cap, 2)
          : 0;
    return { id, theme: isl.theme, comp, reach, anchors, weight: cap > 0 ? T.weight : 0, cap, T };
  });
  const quota = allocate(
    total,
    info.map((i) => ({ weight: i.weight, cap: i.cap })),
  );

  const spawns: WorkerSpawn[] = [];
  const extra: WorkerSpawn[] = [];
  const anchors: Anchor[][] = info.map((i) => i.anchors);
  info.forEach((it, k) => {
    const q = quota[k];
    if (q <= 0) {
      if (it.cap > 0 && it.theme === GUARANTEED_BOT)
        extra.push({
          island: it.id,
          theme: it.theme,
          comp: it.comp,
          node: -1,
          seat: -1,
          anchor: -1,
          extra: true,
        });
      return;
    }
    const r = rng.fork('workers', it.id);
    // seated at t = 0: prefer seats that type (visible work), the rest in shuffled order
    const order = r.shuffle(it.reach.slice());
    const typing = (s: number): number => (WORKERS.typeAmount[seats[s].pose] > 0 ? 0 : 1);
    // a deck lab (stilt) is only visited on purpose: its typing seats go to the front of the queue
    const remote = (s: number): number =>
      RAISED_FLOOR[w.lots[seats[s].lot].defId] > 0 && typing(s) === 0 ? 0 : 1;
    order.sort((a, b) => remote(a) - remote(b) || typing(a) - typing(b));
    const seated = Math.min(order.length, Math.ceil(q * it.T.deskShare));
    for (let s = 0; s < seated; s++) {
      const seat = order[s];
      spawns.push({
        island: it.id,
        theme: it.theme,
        comp: it.comp,
        node: seats[seat].node,
        seat,
        anchor:
          it.comp < 0
            ? Math.max(
                0,
                it.anchors.findIndex((a) => a.lot === seats[seat].lot),
              )
            : -1,
      });
    }
    const rest = q - seated;
    if (rest <= 0) return;
    if (it.comp < 0) {
      for (let s = 0; s < rest; s++)
        spawns.push({
          island: it.id,
          theme: it.theme,
          comp: -1,
          node: -1,
          seat: -1,
          anchor: (seated + s + 1) % it.anchors.length,
        });
      return;
    }
    const cand: number[] = [];
    for (let n = 0; n < g.n; n++) if (g.comp[n] === it.comp) cand.push(n);
    r.shuffle(cand);
    const chosen: number[] = [];
    for (const minSep of [8, 3, 0]) {
      for (const c of cand) {
        if (chosen.length >= rest) break;
        if (chosen.includes(c)) continue;
        if (
          spawns.every(
            (o) =>
              o.island !== it.id ||
              o.node < 0 ||
              Math.hypot(g.x[o.node] - g.x[c], g.z[o.node] - g.z[c]) >= minSep,
          ) &&
          chosen.every((o) => Math.hypot(g.x[o] - g.x[c], g.z[o] - g.z[c]) >= minSep)
        )
          chosen.push(c);
      }
    }
    for (const node of chosen)
      spawns.push({ island: it.id, theme: it.theme, comp: it.comp, node, seat: -1, anchor: -1 });
  });
  return { spawns, seats, anchors, extra };
}

/**
 * Near-focus ambient slots (TASK-383): `round(ACTIVITY.slots[theme] × scale)` per island that hosts
 * workers (a walk graph, or an outpost with an anchor: its work spots carry it; outposts take at most
 * `ACTIVITY.outpostSlots`). They carry no start position: a slot is placed when it wakes.
 */
export function planAmbient(
  ctx: Pick<LifeCtx, 'world'>,
  base: WorkerPlan,
  comps: readonly number[],
  scale: number,
): WorkerSpawn[] {
  const out: WorkerSpawn[] = [];
  if (!(scale > 0)) return out;
  const tableaus = planTableaus(ctx.world, (th) => tableauMax(scale, th));
  ctx.world.islands.forEach((isl, id) => {
    const comp = comps[id] ?? -1;
    if (comp < 0 && (base.anchors[id]?.length ?? 0) < 1) return;
    const want = ACTIVITY.slots[isl.theme] ?? 0;
    const room = Math.min(want, comp < 0 ? ACTIVITY.outpostSlots : want);
    // at least 4 where the island can host them: a thin campus is still a campus at low quality
    const n = Math.max(Math.round(room * scale), Math.min(room, 4));
    // tableau bots first (they wake before the walkers when the campus is short of awake slots)
    for (const t of tableaus.filter((o) => o.island === id))
      out.push({
        island: id,
        theme: isl.theme,
        comp,
        node: -1,
        seat: -1,
        anchor: -1,
        ambient: true,
        tableau: t,
      });
    for (let k = 0; k < n; k++)
      out.push({
        island: id,
        theme: isl.theme,
        comp,
        node: -1,
        seat: -1,
        anchor: -1,
        ambient: true,
      });
  });
  // TASK-662: the Horseshoe Harbour town, last (the slots before keep their ranks and looks)
  const town = planMarina(ctx.world, scale);
  if (town)
    for (const bot of town.bots)
      out.push({
        island: town.island,
        theme: ctx.world.islands[town.island].theme,
        comp: comps[town.island] ?? -1,
        node: -1,
        seat: -1,
        anchor: -1,
        ambient: true,
        tableau: bot,
      });
  // TASK-672: the sea-top fun park's visitors, after the marina (the slots before keep their ranks)
  const park = planLuna(ctx.world, scale);
  if (park)
    for (const bot of park.bots)
      out.push({
        island: park.island,
        theme: ctx.world.islands[park.island].theme,
        comp: comps[park.island] ?? -1,
        node: -1,
        seat: -1,
        anchor: -1,
        ambient: true,
        tableau: bot,
      });
  return out;
}
