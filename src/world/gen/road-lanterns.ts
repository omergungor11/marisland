/**
 * Road lanterns (mar-docs/ROADS_AND_LIGHT.md §6): existing pools are counted first, a lantern is
 * added only where a path runs dark. No rng: the same paths give the same lanterns.
 */
import { POOLS } from '../../content/lighting.ts';
import { PROP_DEFS, PROP_DEF_INDEX } from '../../content/props.ts';
import { ROAD_LIGHT as L } from '../../content/road-light.ts';
import { PATHS } from '../../content/settlements.ts';
import { heightAt, type IslandData, type Polyline, type XZ } from '../types.ts';
import { resample } from './paths.ts';
import {
  add,
  ang,
  clear,
  discShape,
  dist,
  onIsland,
  relief,
  sdfAt,
  unit,
  type SiteCtx,
} from './sites.ts';

const sources = POOLS.sources as Readonly<Record<string, { radius: number }>>;
const poolRadius = (defId: string): number => {
  const def = PROP_DEFS[PROP_DEF_INDEX[defId]];
  return def ? (sources[def.geo]?.radius ?? 0) : 0;
};

export function placeDarkRoadLanterns(
  ctx: SiteCtx,
  isl: IslandData,
  paths: readonly Polyline[],
): number {
  const own = paths.filter((p) => p.islandId === isl.id);
  const lines = own.map((p) => resample(p.points, 1, false));
  const axis = lines.flat();
  const lamps: { x: number; z: number; r: number }[] = [];
  const posts: XZ[] = [];
  for (const s of [...ctx.fixtures, ...ctx.lots, ...ctx.landmarks]) {
    if (s.islandId !== isl.id) continue;
    const id = 'defId' in s ? s.defId : s.kind;
    const r = poolRadius(id);
    if (r > 0) lamps.push({ x: s.x, z: s.z, r });
    if (id === 'lanternPost' || id === 'lavaLantern') posts.push({ x: s.x, z: s.z });
  }
  const defId = L.themeDef[isl.theme] ?? L.def;
  const radius = poolRadius(defId);
  const lit = (p: XZ): boolean => lamps.some((l) => dist(l, p) <= l.r * L.litShare);
  const free = (q: XZ): boolean =>
    onIsland(ctx, isl, q.x, q.z) &&
    sdfAt(ctx, q.x, q.z) >= L.minShore &&
    heightAt(ctx.h, q.x, q.z) >= L.minY &&
    posts.every((o) => dist(o, q) >= L.spacing) &&
    axis.every((o) => dist(o, q) >= PATHS.halfWidth + L.pathGap) &&
    relief(ctx, discShape(q.x, q.z, L.radius)) <= L.maxRelief &&
    clear(ctx, isl, discShape(q.x, q.z, L.radius), L.gap);

  let n = 0;
  for (const [pi, P] of lines.entries()) {
    if (own[pi].kind === 'boardwalk') continue;
    for (let i = 0; i < P.length && n < L.maxPerIsland; i++) {
      if (lit(P[i])) continue;
      search: for (const k of L.ahead) {
        const c = P[i + k];
        if (!c) continue;
        const t = unit(P[Math.max(0, i + k - 1)], P[Math.min(P.length - 1, i + k + 1)]);
        const side = { x: -t.z, z: t.x };
        for (const sign of n % 2 ? [-1, 1] : [1, -1]) {
          const q = add(c, side, sign * (PATHS.halfWidth + L.side));
          if (dist(q, P[i]) > radius * L.litShare || !free(q)) continue;
          ctx.fixtures.push({
            defId,
            x: q.x,
            z: q.z,
            rotY: ang(c.x - q.x, c.z - q.z),
            islandId: isl.id,
          });
          lamps.push({ x: q.x, z: q.z, r: radius });
          posts.push(q);
          n++;
          break search;
        }
      }
    }
  }
  return n;
}
