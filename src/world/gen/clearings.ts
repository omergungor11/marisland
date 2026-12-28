/**
 * Empty-land fill (mar-docs/ROADS_AND_LIGHT.md §5): Poisson-spaced clusters in the largest voids.
 * Runs after every other scatter pass on its own fork, so no earlier prop moves; pieces reuse the
 * island's (def, variant) pairs, so no new draw group.
 */
import type { Rng } from '../../core/rng.ts';
import * as dm from '../../core/math/dmath.ts';
import { CLEARINGS as C } from '../../content/clearings.ts';
import { BLOCKED_ZONES } from '../../content/placement.ts';
import { PROP_DEFS } from '../../content/props.ts';
import type { createPropStore } from '../prop-store.ts';
import { GRID_N, heightAt, sampleGrid, Zone, zoneAt, type WorldData, type XZ } from '../types.ts';
import { pushProp } from './biome-scatter.ts';
import { cellX, cellZ } from './grid.ts';
import { slopeAt, type OccupancyGrid } from './scatter.ts';

type Piece = { def: string; variant: number };

export function fillClearings(
  world: WorldData,
  store: ReturnType<typeof createPropStore>,
  occupancy: OccupancyGrid,
  root: Rng,
  counts: Record<string, number>,
): void {
  const h = world.height;
  const paths = world.paths.map((p) => ({ id: p.islandId, points: p.points }));
  for (const isl of world.islands) {
    const rng = root.fork('clearings', isl.id);
    const walk: XZ[] = paths.filter((p) => p.id === isl.id).flatMap((p) => p.points);
    const solid: XZ[] = [
      ...walk,
      ...world.lots.filter((l) => l.islandId === isl.id),
      ...world.landmarks.filter((l) => l.islandId === isl.id),
      ...world.fixtures.filter((f) => f.islandId === isl.id),
    ];
    const drawn = new Map<string, Piece>();
    for (let i = 0; i < store.count; i++) {
      if (store.islandId[i] !== isl.id) continue;
      const def = PROP_DEFS[store.defId[i]];
      if (def.tier <= 1) solid.push({ x: store.x[i], z: store.z[i] });
      drawn.set(`${def.id}:${store.variant[i]}`, { def: def.id, variant: store.variant[i] });
    }
    const of = (list: readonly string[]): Piece[] =>
      [...drawn.values()].filter((p) => list.includes(p.def));
    const big = of(isl.theme === 'devops' ? C.devopsBig : C.big);
    const small = of(C.small);
    if (!big.length) continue;

    const covered = (p: XZ, s: XZ): boolean => Math.hypot(s.x - p.x, s.z - p.z) < C.emptyDist;
    let land = 0;
    let empty: XZ[] = [];
    for (let iz = 0; iz < GRID_N; iz += C.step)
      for (let ix = 0; ix < GRID_N; ix += C.step) {
        const i = iz * GRID_N + ix;
        const p = { x: cellX(ix), z: cellZ(iz) };
        if (world.islandMap[i] !== isl.id + 1) continue;
        if (sampleGrid(h, world.shoreSdf, p.x, p.z, -1) < C.landShore) continue;
        if (world.zone[i] === Zone.cliff || world.zone[i] === Zone.rock) continue;
        land++;
        if (!solid.some((s) => covered(p, s))) empty.push(p);
      }
    const target = land * (C.target[isl.theme] ?? C.target.default);

    const place = (piece: Piece, x: number, z: number, scale: number): boolean => {
      const zone = zoneAt(h, world.zone, x, z);
      const def = PROP_DEFS.find((d) => d.id === piece.def)!;
      const r = def.footprint * scale;
      if (BLOCKED_ZONES.includes(zone) || zone === Zone.field) return false;
      if (heightAt(h, x, z) < 0.4 || slopeAt(h, x, z) > 0.9) return false;
      if (sampleGrid(h, world.shoreSdf, x, z, -1) < C.landShore) return false;
      if (walk.some((q) => Math.hypot(q.x - x, q.z - z) < C.pathGap)) return false;
      if (!occupancy.isFreeDisc(x, z, r)) return false;
      const rot = rng.range(0, Math.PI * 2);
      pushProp(
        store,
        counts,
        piece.def,
        piece.variant,
        x,
        heightAt(h, x, z),
        z,
        rot,
        scale,
        isl.id,
      );
      occupancy.mark(x, z, r);
      return true;
    };

    const centres: XZ[] = [];
    let open = empty.slice();
    while (empty.length > target && open.length && centres.length < C.maxClusters) {
      // the sample with the most empty neighbours first
      let best = open[0];
      let score = -1;
      for (const p of open) {
        const s = empty.reduce((n, q) => n + (covered(p, q) ? 1 : 0), 0);
        if (s > score) [best, score] = [p, s];
      }
      open = open.filter((p) => p !== best);
      if (centres.some((c) => Math.hypot(c.x - best.x, c.z - best.z) < C.spacing)) continue;
      const want = rng.int(C.count[0], C.count[1]);
      const placed: XZ[] = [];
      for (let t = 0; t < C.tries * want && placed.length < want; t++) {
        const first = placed.length === 0;
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(first ? 0 : C.radius[0], C.radius[1]);
        const x = best.x + dm.cos(a) * d;
        const z = best.z + dm.sin(a) * d;
        const list = first || !small.length ? big : small;
        const scale = first ? C.bigScale : C.smallScale;
        if (place(list[rng.int(0, list.length - 1)], x, z, rng.range(scale[0], scale[1])))
          placed.push({ x, z });
      }
      if (!placed.length) continue;
      centres.push(best);
      empty = empty.filter((p) => !placed.some((s) => covered(p, s)));
      open = open.filter((p) => empty.includes(p));
    }
  }
}
