/**
 * Hillside works (TASK-714, D-239): the signal ring on HQ's summit hill, the mast on the bank over
 * its harbour, the delivery line down the DevOps volcano and the Star Stair cypresses on Research.
 *
 * Runs after the scatter, on the finished world: every site is searched from terrain, paths and
 * settlement data only (never from the scattered props), then the props standing in the way go and
 * the ones on levelled ground are set down again. The scatter's random streams are untouched, so
 * every other tree stays where it was. No rng; a feature that finds no place is left out whole.
 * Numbers: content/hillworks.ts.
 */
import { CHUTE, HILLWORKS, SIGNAL_MAST, STAGE_DECK } from '../../content/hillworks.ts';
import { PROP_DEFS } from '../../content/props.ts';
import {
  FIXTURE_RADIUS,
  FIXTURE_VARIANT_RADIUS,
  LANDMARKS,
  PATHS,
} from '../../content/settlements.ts';
import * as dm from '../../core/math/dmath.ts';
import { PropFlag, type PropStore } from '../prop-store.ts';
import type { FixtureData, IslandData, ThemeId, WorldData, XZ } from '../types.ts';
import { heightAt, sampleGrid, THEME_IDS } from '../types.ts';
import { cellX, cellZ } from './grid.ts';
import { OCC_PATH, OCC_STRUCTURE } from './occupancy-values.ts';
import { createOccupancy } from './scatter.ts';
import {
  add,
  dirOf,
  discShape,
  dist,
  lotShape,
  rectShape,
  segDist,
  shapeDist,
  shapesOverlap,
  type Shape,
} from './sites.ts';
import { storyKeepOuts } from './story-keepout.ts';

const DEG = Math.PI / 180;
const norm = (a: number): number => dm.atan2(dm.sin(a), dm.cos(a));
const bearing = (a: XZ, b: XZ): number => dm.atan2(b.z - a.z, b.x - a.x);
const perp = (d: XZ): XZ => ({ x: -d.z, z: d.x });

interface Seg {
  a: XZ;
  b: XZ;
  r: number;
}

/** What stands or runs on one island before the hillside works. */
interface Site {
  w: WorldData;
  isl: IslandData;
  /** Buildings, landmarks, fixtures, the plaza, story stages, docks. */
  solid: Shape[];
  /** Fences, pipes, rails, lava, cables, streams, fall sheets. */
  lines: Seg[];
  /** Footpaths (centre lines). */
  walks: Seg[];
}

const polySegs = (pts: readonly XZ[], r: number, closed = false): Seg[] => {
  const out: Seg[] = [];
  for (let k = 0; k + 1 < pts.length; k++) out.push({ a: pts[k], b: pts[k + 1], r });
  if (closed && pts.length > 2) out.push({ a: pts[pts.length - 1], b: pts[0], r });
  return out;
};

/** Obstacles of island `isl`, `skip`ping some fixtures (lanterns that give way). */
export function siteOf(
  w: WorldData,
  isl: IslandData,
  skip: (f: FixtureData) => boolean = () => false,
): Site {
  const id = isl.id;
  const solid: Shape[] = [];
  const lines: Seg[] = [];
  const pylons: FixtureData[] = [];
  for (const f of w.fixtures) {
    if (f.islandId !== id || skip(f)) continue;
    const r = FIXTURE_VARIANT_RADIUS[f.defId]?.[f.variant ?? -1] ?? FIXTURE_RADIUS[f.defId] ?? 0.5;
    // a gate's or a pennant line's poles stand 3 u off its pivot
    solid.push(
      discShape(f.x, f.z, f.defId === 'cultureGate' || f.defId === 'pennantLine' ? 3.4 : r),
    );
    if (f.defId === 'mailLine') pylons.push(f);
  }
  // a cable between two pylons of one line
  for (let k = 0; k + 1 < pylons.length; k++)
    lines.push({ a: pylons[k], b: pylons[k + 1], r: 1.2 });
  for (const l of w.lots) if (l.islandId === id) solid.push(lotShape(l));
  for (const l of w.landmarks) {
    const r = LANDMARKS[l.kind]?.radius ?? 0;
    if (l.islandId === id && r > 0) solid.push(discShape(l.x, l.z, r));
  }
  for (const s of w.settlements)
    if (s.islandId === id && s.plaza) solid.push(discShape(s.plaza.x, s.plaza.z, s.plaza.r));
  for (const sp of w.storySpots) if (sp.islandId === id) solid.push(...storyKeepOuts(sp));
  for (const d of w.docks)
    if (d.islandId === id) lines.push({ a: d, b: add(d, dirOf(d.rotY), d.segments * 2), r: 1 });
  for (const f of w.fences)
    if (f.islandId === id) lines.push(...polySegs(f.points, f.kind === 'lava' ? 3 : 0.6, f.closed));
  for (const s of w.streams ?? []) if (s.islandId === id) lines.push(...polySegs(s.points, 1.2));
  for (const f of w.waterfalls)
    if (f.islandId === id) lines.push({ a: f, b: { x: f.baseX, z: f.baseZ }, r: f.width / 2 });
  const walks: Seg[] = [];
  for (const p of w.paths)
    if (p.islandId === id) walks.push(...polySegs(p.points, PATHS.halfWidth, p.closed));
  return { w, isl, solid, lines, walks };
}

const H = (s: Site, p: XZ): number => heightAt(s.w.height, p.x, p.z);
const shore = (s: Site, p: XZ): number => sampleGrid(s.w.height, s.w.shoreSdf, p.x, p.z, -999);
const owned = (s: Site, p: XZ): boolean => {
  const h = s.w.height;
  const ix = Math.round((p.x - h.originX) / h.cellSize);
  const iz = Math.round((p.z - h.originZ) / h.cellSize);
  return s.w.islandMap[iz * h.n + ix] === s.isl.id + 1;
};
const grad = (s: Site, p: XZ): XZ => ({
  x: (H(s, { x: p.x + 1, z: p.z }) - H(s, { x: p.x - 1, z: p.z })) / 2,
  z: (H(s, { x: p.x, z: p.z + 1 }) - H(s, { x: p.x, z: p.z - 1 })) / 2,
});
const slope = (s: Site, p: XZ): number => {
  const g = grad(s, p);
  return Math.hypot(g.x, g.z);
};
/** `sh` keeps `gap` u off every solid and line. */
const clearOf = (s: Site, sh: Shape, gap: number): boolean =>
  !s.solid.some((o) => shapesOverlap(o, sh, gap)) && !nearSegs(s.lines, sh, gap);
/** A segment band comes within `gap` u of the shape (sampled every 0.5 u). */
function nearSegs(segs: readonly Seg[], sh: Shape, gap: number): boolean {
  const reach = (sh.r > 0 ? sh.r : sh.hw + sh.hd) + gap;
  for (const g of segs) {
    if (segDist(sh, g.a, g.b) > reach + g.r) continue;
    const n = Math.max(1, Math.ceil(dist(g.a, g.b) / 0.5));
    for (let k = 0; k <= n; k++) {
      const x = g.a.x + ((g.b.x - g.a.x) * k) / n;
      const z = g.a.z + ((g.b.z - g.a.z) * k) / n;
      if (shapeDist(sh, x, z) < g.r + gap) return true;
    }
  }
  return false;
}

const fixture = (
  s: Site,
  defId: string,
  p: XZ,
  rotY: number,
  variant: number,
  extra: Partial<FixtureData> = {},
): FixtureData => ({ defId, x: p.x, z: p.z, rotY, islandId: s.isl.id, variant, ...extra });

/** The site's obstacles and paths within `r` u of `c` (a search looks at each of them many times). */
const siteNear = (s: Site, c: XZ, r: number): Site => {
  const by = (g: Seg): boolean => segDist(c, g.a, g.b) - g.r <= r;
  return {
    ...s,
    solid: s.solid.filter((o) => shapeDist(o, c.x, c.z) <= r),
    lines: s.lines.filter(by),
    walks: s.walks.filter(by),
  };
};

/** The mast's skirt closes the gap under its plinth all round. */
const seated = (s: Site, p: XZ): boolean => {
  const y = H(s, p);
  for (let k = 0; k < 8; k++)
    if (y - H(s, add(p, dirOf((k * Math.PI) / 4), SIGNAL_MAST.plinth)) > SIGNAL_MAST.maxDrop)
      return false;
  return true;
};

// ---------------------------------------------------------------------------
// HQ: the signal ring and the bank mast

export interface SignalRing {
  tower: XZ;
  /** Runs of the walk (1–2 u spacing); one closed run when the whole contour holds. */
  runs: { pts: XZ[]; closed: boolean }[];
  pieces: FixtureData[];
}

function planSignalRing(s: Site): SignalRing | null {
  const C = HILLWORKS.signalRing;
  const w = s.w;
  if (w.islands.length < C.minIslands) return null;
  const tower = w.fixtures.find((f) => f.defId === C.tower && f.islandId === s.isl.id);
  if (!tower) return null;
  for (const drop of C.drops) {
    const ring = ringAt(s, tower, drop);
    if (ring) return ring;
  }
  return null;
}

function ringAt(s: Site, tower: XZ, drop: number): SignalRing | null {
  const C = HILLWORKS.signalRing;
  const n = C.bearings;
  const yTop = H(s, tower);
  const level = yTop - drop;
  const at = (k: number, r: number): XZ => add(tower, dirOf((k / n) * 2 * Math.PI), r);
  // the contour under the summit, per bearing (0 = out of range)
  const raw: number[] = [];
  for (let k = 0; k < n; k++) {
    let r: number = 3;
    while (r <= C.radius[1] && H(s, at(k, r)) > level) r += 0.5;
    if (r > C.radius[1]) r = 0;
    else {
      const a = H(s, at(k, r - 0.5));
      const b = H(s, at(k, r));
      r -= 0.5 * (1 - Math.min(1, Math.max(0, (a - level) / Math.max(1e-6, a - b))));
      if (r < C.radius[0]) r = 0;
    }
    raw.push(r);
  }
  let rs = raw;
  for (let q = 0; q < C.smooth; q++)
    rs = rs.map((r, k) => {
      const a = rs[(k + n - 1) % n];
      const b = rs[(k + 1) % n];
      return r > 0 && a > 0 && b > 0 ? (a + 2 * r + b) / 4 : r;
    });
  const pts = rs.map((r, k) => at(k, r));
  const body = s.solid.filter((o) => shapeDist(o, tower.x, tower.z) > 0);
  const ok = rs.map(
    (r, k) =>
      r > 0 &&
      owned(s, pts[k]) &&
      shore(s, pts[k]) >= C.minShore &&
      slope(s, pts[k]) <= C.maxSlope &&
      !body.some((o) => shapeDist(o, pts[k].x, pts[k].z) < C.clear) &&
      !s.lines.some((g) => segDist(pts[k], g.a, g.b) < g.r + C.clear) &&
      !s.w.waterfalls.some(
        (f) => segDist(pts[k], f, { x: f.baseX, z: f.baseZ }) < f.width / 2 + C.fallClear,
      ),
  );
  const joined = (k: number): boolean => {
    const m = (k + 1) % n;
    return ok[k] && ok[m] && Math.abs(rs[k] - rs[m]) <= C.jump;
  };
  const runs: SignalRing['runs'] = [];
  const gap = Array.from({ length: n }, (_, k) => k).find((k) => !joined(k));
  if (gap === undefined) runs.push({ pts, closed: true });
  else {
    let cur: XZ[] = [];
    const flush = (): void => {
      let len = 0;
      for (let k = 0; k + 1 < cur.length; k++) len += dist(cur[k], cur[k + 1]);
      if (len >= C.minRun) runs.push({ pts: cur, closed: false });
      cur = [];
    };
    for (let q = 1; q <= n; q++) {
      const k = (gap + q) % n;
      if (ok[k]) cur.push(pts[k]);
      if (!joined(k)) flush();
    }
    flush();
  }
  const held = runs.reduce((a, r) => a + r.pts.length, 0);
  if (held < C.minShare * n) return null;
  const walk = runs.flatMap((r) => polySegs(r.pts, C.half, r.closed));

  // ---- one mast per island, on its bearing, inside the walk
  const M = C.mast;
  const others = s.w.islands
    .filter((i) => i.id !== s.isl.id)
    .map((i) => ({ k: THEME_IDS.indexOf(i.theme), to: { x: i.cx, z: i.cz } }));
  const hub = s.w.settlements.find((q) => q.islandId === s.isl.id)?.hub;
  // HQ's own mast signals to the harbour town below
  const targets = [
    { k: THEME_IDS.indexOf(s.isl.theme), to: hub ? { x: hub.x, z: hub.z } : null },
    ...others,
  ].filter((t): t is { k: number; to: XZ } => t.to !== null);
  targets.sort((a, b) => bearing(tower, a.to) - bearing(tower, b.to));
  const maxY = yTop + C.towerHeight - C.under - SIGNAL_MAST.height;
  const spot = (a: number, r: number): XZ | null => {
    if (r < M.towerGap) return null;
    const p = add(tower, dirOf(a), r);
    const sh = discShape(p.x, p.z, SIGNAL_MAST.plinth);
    return owned(s, p) &&
      shore(s, p) >= C.minShore &&
      H(s, p) <= maxY &&
      slope(s, p) <= M.maxSlope &&
      seated(s, p) &&
      clearOf(s, sh, M.clear) &&
      !nearSegs(s.walks, sh, M.pathGap - PATHS.halfWidth) &&
      !nearSegs(walk, sh, 0.2)
      ? p
      : null;
  };
  /** Radii to try on bearing `a`: beside the walk, or on the ledge where it breaks off. */
  const radii = (a: number): number[] => {
    const k = ((Math.round((a / (2 * Math.PI)) * n) % n) + n) % n;
    return ok[k] ? M.inset.map((v) => rs[k] - v) : [...M.ledge];
  };
  const masts: { p: XZ; t: (typeof targets)[number] }[] = [];
  for (const t of targets) {
    const a0 = bearing(tower, t.to);
    let best: XZ | null = null;
    for (const turn of M.turns) {
      for (const r of radii(a0 + turn * DEG)) {
        const p = spot(a0 + turn * DEG, r);
        if (p && masts.every((m) => dist(m.p, p) >= M.gap)) {
          best = p;
          break;
        }
      }
      if (best) break;
    }
    if (!best) return null;
    masts.push({ p: best, t });
  }
  const pieces = masts.map((m) => fixture(s, M.def, m.p, bearing(m.p, m.t.to), m.t.k));

  // ---- a bench and a lantern outside the walk below every mast
  const placed: Shape[] = masts.map((m) => discShape(m.p.x, m.p.z, SIGNAL_MAST.plinth));
  for (const m of masts) {
    const a = bearing(tower, m.p);
    const k = ((Math.round((a / (2 * Math.PI)) * n) % n) + n) % n;
    if (!ok[k]) continue;
    const out = dirOf(a);
    const side = perp(out);
    for (const S of [C.seat, C.lamp])
      for (const v of S.side) {
        const p = add(add(tower, out, rs[k] + C.half + S.out), side, v);
        const sh = discShape(p.x, p.z, S.radius);
        if (
          !owned(s, p) ||
          shore(s, p) < C.minShore ||
          slope(s, p) > C.sideMaxSlope ||
          !clearOf(s, sh, C.sideGap) ||
          nearSegs(s.walks, sh, C.sideGap) ||
          nearSegs(walk, sh, C.sideGap) ||
          placed.some((o) => shapesOverlap(o, sh, 0.5))
        )
          continue;
        placed.push(sh);
        pieces.push(fixture(s, S.def, p, a, 0));
        break;
      }
  }
  return { tower: { x: tower.x, z: tower.z }, runs, pieces };
}

/** Level the walk across its width and paint it (never over paths, paving, cliffs or structures). */
function paintRing(s: Site, ring: SignalRing): number[] {
  const C = HILLWORKS.signalRing;
  const { height: h, zone } = s.w;
  const sites = createOccupancy(s.w.genAux.siteOccupancy);
  const over: readonly number[] = C.paintOver;
  const near = new Map<number, [d: number, y: number]>();
  for (const r of ring.runs) {
    const m = r.pts.length;
    // the walk's own line, its bumps smoothed along the way
    let ys = r.pts.map((p) => H(s, p));
    for (let q = 0; q < C.smooth; q++)
      ys = ys.map((y, k) => {
        const a = ys[r.closed ? (k + m - 1) % m : Math.max(0, k - 1)];
        const b = ys[r.closed ? (k + 1) % m : Math.min(m - 1, k + 1)];
        return (a + 2 * y + b) / 4;
      });
    for (let k = 0; k < (r.closed ? m : m - 1); k++) {
      const [a, b] = [r.pts[k], r.pts[(k + 1) % m]];
      const R = C.half + C.fall;
      const c = h.cellSize;
      const x0 = Math.ceil((Math.min(a.x, b.x) - R - h.originX) / c);
      const x1 = Math.floor((Math.max(a.x, b.x) + R - h.originX) / c);
      const z0 = Math.ceil((Math.min(a.z, b.z) - R - h.originZ) / c);
      const z1 = Math.floor((Math.max(a.z, b.z) + R - h.originZ) / c);
      const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
      for (let iz = z0; iz <= z1; iz++)
        for (let ix = x0; ix <= x1; ix++) {
          const p = { x: cellX(ix), z: cellZ(iz) };
          const d = segDist(p, a, b);
          const i = iz * h.n + ix;
          const o = near.get(i);
          if (d > R || (o && o[0] <= d)) continue;
          const t = Math.max(
            0,
            Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2),
          );
          near.set(i, [d, ys[k] + (ys[(k + 1) % m] - ys[k]) * t]);
        }
    }
  }
  const moved: number[] = [];
  for (const [i, [d, y]] of near) {
    const x = cellX(i % h.n);
    const z = cellZ(Math.floor(i / h.n));
    if (s.w.islandMap[i] !== s.isl.id + 1 || !over.includes(zone[i])) continue;
    if (!sites.isFreeDisc(x, z, 1.5, OCC_STRUCTURE) || sites.valueAt(x, z) !== 0) continue;
    if (d <= C.half) zone[i] = C.zone;
    const k = d <= C.half ? 1 : 1 - (d - C.half) / C.fall;
    h.data[i] += (y - h.data[i]) * k;
    moved.push(i);
  }
  return moved;
}

/** The mast on the bank over the harbour town: open, gentle, high ground the harbour looks up at. */
function planBank(s: Site, ring: SignalRing | null): FixtureData[] {
  const B = HILLWORKS.bank;
  const basin = s.isl.anchors.harbourBasin;
  if (!ring || !basin) return [];
  const seen = (p: XZ): boolean => {
    const y = H(s, p) + 0.5;
    for (let k = 1; k < 24; k++) {
      const t = k / 24;
      const q = { x: basin.x + (p.x - basin.x) * t, z: basin.z + (p.z - basin.z) * t };
      if (H(s, q) > B.eyeY + (y - B.eyeY) * t) return false;
    }
    return true;
  };
  const pylon = s.w.fixtures.find(
    (f) => f.defId === B.near.def && f.variant === B.near.variant && f.islandId === s.isl.id,
  );
  const hub = s.w.settlements.find((q) => q.islandId === s.isl.id)?.hub;
  if (!hub) return [];
  const toTown = bearing(basin, hub);
  let best: { p: XZ; score: number } | null = null;
  const R = B.harbour[1];
  for (let z = basin.z - R; z <= basin.z + R; z += B.step)
    for (let x = basin.x - R; x <= basin.x + R; x += B.step) {
      const p = { x, z };
      const d = dist(p, basin);
      if (d < B.harbour[0] || d > R || dist(p, ring.tower) < B.towerGap) continue;
      if (!owned(s, p) || shore(s, p) < B.minShore) continue;
      const y = H(s, p);
      if (y < B.height[0] || y > B.height[1] || slope(s, p) > B.maxSlope || !seated(s, p)) continue;
      const sh = discShape(x, z, SIGNAL_MAST.plinth);
      if (!clearOf(s, sh, B.clear) || nearSegs(s.walks, sh, B.pathGap) || !seen(p)) continue;
      let open: number = B.open;
      for (const o of s.solid) open = Math.min(open, shapeDist(o, x, z));
      const dp = pylon ? dist(p, pylon) : Infinity;
      const by = dp >= B.near.range[0] && dp <= B.near.range[1] ? B.near.bonus : 0;
      // (behind the town as seen from the basin, not off to its side)
      const off = Math.abs(norm(bearing(basin, p) - toTown)) / DEG;
      const score = open + B.cost.high * y + by - B.cost.off * off;
      if (!best || score > best.score + 1e-9) best = { p, score };
    }
  if (!best) return [];
  const p = best.p;
  const a = bearing(p, basin);
  const out = [fixture(s, B.def, p, a, THEME_IDS.indexOf(s.isl.theme))];
  for (const v of B.seatAt.side) {
    const q = add(add(p, dirOf(a), B.seatAt.back), perp(dirOf(a)), v);
    const sh = discShape(q.x, q.z, B.seatAt.radius);
    if (!owned(s, q) || !clearOf(s, sh, 0.3) || nearSegs(s.walks, sh, 0.3)) continue;
    if (slope(s, q) > HILLWORKS.signalRing.sideMaxSlope) continue;
    out.push(fixture(s, B.seat, q, a, 0));
    break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// DevOps: the delivery line

export interface DeliveryLine {
  /** Deck centres down the line with their floor heights. */
  decks: { p: XZ; y: number }[];
  /** Chutes, top one first: `n` pieces of rise variant `v` at `scale`. */
  runs: { n: number; scale: number; v: number }[];
  /** Heading down the line. */
  rotY: number;
  pieces: FixtureData[];
}

function planDeliveryLine(all: Site): DeliveryLine | null {
  const C = HILLWORKS.deliveryLine;
  const D = STAGE_DECK;
  const yard = all.w.fixtures.find((f) => f.defId === C.yard && f.islandId === all.isl.id);
  const crater = all.isl.anchors[C.crater];
  if (!yard || !crater) return null;
  const s = siteNear(all, yard, C.end.to + (D.stages.length - 1) * C.span.to + D.w + D.d);
  const nDecks = D.stages.length;
  const up = bearing(yard, crater);
  // Distance to the nearest obstacle edge and to the nearest footpath's edge on a half-u raster: the
  // search reads these, the winner is tested on the exact shapes. No test asks for more than `far`,
  // so a cell only looks at the obstacles its 8 u tile can have that near.
  const far = Math.max(D.d / 2, CHUTE.half * 1.5) + Math.max(C.clear, C.pathGap) + 0.01;
  const span = Math.ceil((C.end.to + (D.stages.length - 1) * C.span.to + D.w + D.d) * 2);
  const cx = Math.round(yard.x * 2) - span;
  const cz = Math.round(yard.z * 2) - span;
  const side = 2 * span + 1;
  const solidAt = new Float64Array(side * side).fill(NaN);
  const walkAt = new Float64Array(side * side);
  const tiles = new Map<number, Pick<Site, 'solid' | 'lines' | 'walks'>>();
  /** Raster cell of a point, measured on first use. */
  const cellOf = (x: number, z: number): number => {
    const ix = Math.min(side - 1, Math.max(0, Math.round(x * 2) - cx));
    const iz = Math.min(side - 1, Math.max(0, Math.round(z * 2) - cz));
    const i = iz * side + ix;
    if (!Number.isNaN(solidAt[i])) return i;
    const q = { x: (ix + cx) / 2, z: (iz + cz) / 2 };
    const tile = (iz >> 4) * side + (ix >> 4);
    let t = tiles.get(tile);
    if (!t) {
      const mid = { x: ((ix | 15) - 7 + cx) / 2, z: ((iz | 15) - 7 + cz) / 2 };
      tiles.set(tile, (t = siteNear(s, mid, far + 6)));
    }
    let a = 99;
    let b = 99;
    for (const o of t.solid) a = Math.min(a, shapeDist(o, q.x, q.z));
    for (const g of t.lines) a = Math.min(a, segDist(q, g.a, g.b) - g.r);
    for (const g of t.walks) b = Math.min(b, segDist(q, g.a, g.b) - g.r);
    solidAt[i] = a;
    walkAt[i] = b;
    return i;
  };
  const room = (p: XZ): { solid: number; walk: number } => {
    const i = cellOf(p.x, p.z);
    return { solid: solidAt[i], walk: walkAt[i] };
  };
  /** Probe points of a deck (along, across) and the radius of the slab round each. */
  const probes = [
    [0, 0, D.d / 2],
    [0, D.w / 2 - 1, 1],
    [0, 1 - D.w / 2, 1],
    ...[-1, 1].flatMap((u) => [-1, 0, 1].map((v) => [(u * D.d) / 2, (v * D.w) / 2, 0])),
  ];
  const okDeck = (p: XZ, d: XZ): boolean => {
    if (!owned(s, p) || shore(s, p) < C.minShore) return false;
    for (const [u, v, r] of probes) {
      const i = cellOf(p.x + d.x * u - d.z * v, p.z + d.z * u + d.x * v);
      if (solidAt[i] < r + C.clear || walkAt[i] < r + C.pathGap) return false;
    }
    return true;
  };
  const exact = (stops: readonly Stop[], rotY: number, d: XZ): boolean =>
    stops.every((q, k) => {
      const sh = rectShape(q.p.x, q.p.z, rotY, D.w, D.d);
      if (!clearOf(s, sh, C.clear - 0.1) || nearSegs(s.walks, sh, C.pathGap - 0.1)) return false;
      if (k === 0) return true;
      const run = q.u - stops[k - 1].u - D.d;
      const m = add(stops[k - 1].p, d, -(D.d + run) / 2);
      return clearOf(s, rectShape(m.x, m.z, rotY, CHUTE.half * 2, run), C.clear - 0.1);
    });
  /** Ground under a deck: the highest point under its slab, the lowest at its four feet. */
  const ground = (p: XZ, d: XZ): { need: number; feet: number } => {
    const n = perp(d);
    let hi = -Infinity;
    for (let u = -D.d / 2; u <= D.d / 2; u += 0.5)
      for (let v = -D.w / 2; v <= D.w / 2; v += 0.5)
        hi = Math.max(hi, H(s, add(add(p, d, u), n, v)));
    let feet = Infinity;
    for (const u of [-D.legZ, D.legZ])
      for (const v of [-D.legX, D.legX]) feet = Math.min(feet, H(s, add(add(p, d, u), n, v)));
    return { need: hi + D.slab + C.over, feet };
  };
  interface Stop {
    p: XZ;
    /** Distance up the line from the last deck. */
    u: number;
    need: number;
    feet: number;
  }
  /** Pieces, scale and floor of a chute from `lo` (floor `y`) up to `hi`; null = no fit. */
  const join = (
    lo: Stop,
    y: number,
    hi: Stop,
    d: XZ,
  ): (DeliveryLine['runs'][number] & { y: number }) | null => {
    const run = hi.u - lo.u - D.d;
    const n = Math.max(1, Math.round(run / CHUTE.run));
    const scale = run / n / CHUTE.run;
    const step = n * CHUTE.riseStep * scale;
    const from = add(lo.p, d, -D.d / 2);
    for (let v = Math.max(1, Math.ceil((hi.need - y) / step - 1e-9)); v < CHUTE.variants; v++) {
      const top = y + v * step;
      if (top - hi.feet > D.leg - C.bury) return null;
      // (a hump under the chute lifts the upper deck)
      if (chuteClear(s, room, from, d, run, y, v * step, scale)) return { n, scale, v, y: top };
    }
    return null;
  };
  const W = C.cost;
  interface Plan {
    score: number;
    d: XZ;
    rotY: number;
    stops: Stop[];
    ys: number[];
    runs: DeliveryLine['runs'];
  }
  // (an array: the compiler does not see the assignment inside `walkUp`)
  const found: Plan[] = [];
  const E = C.end;
  const nSpan = Math.round((C.span.to - C.span.from) / C.span.step) + 1;
  for (let er: number = E.from; er <= E.to; er += E.step)
    for (let et = -E.turn; et <= E.turn; et += E.turnStep) {
      const end = add(yard, dirOf(up + et * DEG), er);
      if (!owned(s, end) || H(s, end) > C.maxEnd) continue;
      const toRim = bearing(end, crater);
      for (let at = -C.aim.turn; at <= C.aim.turn; at += C.aim.turnStep) {
        const rotY = norm(toRim + at * DEG + Math.PI);
        const d = dirOf(rotY);
        if (!okDeck(end, d)) continue;
        // the highest ground a top deck can reach on this heading bounds its score
        let high = -Infinity;
        for (let u = (nDecks - 1) * C.span.from; u <= (nDecks - 1) * C.span.to; u += 0.5)
          high = Math.max(high, H(s, add(end, d, -u)) + 0.5);
        const floor = W.yard * er - W.top * high;
        if (high - H(s, end) < C.minDrop || (found[0] && floor >= found[0].score)) continue;
        // every place a deck fits, by its distance up the line
        const stops = new Map<number, Stop | null>();
        const stop = (u: number): Stop | null => {
          let q = stops.get(u);
          if (q === undefined) {
            const p = add(end, d, -u);
            q = okDeck(p, d) ? { p, u, ...ground(p, d) } : null;
            stops.set(u, q);
          }
          return q;
        };
        const walkUp = (
          chain: Stop[],
          ys: number[],
          runs: DeliveryLine['runs'],
          cost: number,
        ): void => {
          const lo = chain[chain.length - 1];
          if (found[0] && cost + floor >= found[0].score) return;
          if (chain.length === nDecks) {
            if (H(s, lo.p) - H(s, end) < C.minDrop) return;
            const spans = chain.slice(1).map((q, k) => q.u - chain[k].u);
            const uneven = Math.max(...spans) - Math.min(...spans);
            const score = cost + W.yard * er + W.uneven * uneven - W.top * H(s, lo.p);
            if ((!found[0] || score < found[0].score - 1e-9) && exact(chain, rotY, d))
              found[0] = { score, d, rotY, stops: [...chain], ys: [...ys], runs: [...runs] };
            return;
          }
          for (let k = 0; k < nSpan; k++) {
            const hi = stop(lo.u + C.span.from + k * C.span.step);
            // (every stage stands nearer the yard than the one above it)
            if (!hi || dist(hi.p, yard) <= dist(lo.p, yard)) continue;
            const j = join(lo, ys[ys.length - 1], hi, d);
            if (!j) continue;
            walkUp([...chain, hi], [...ys, j.y], [...runs, j], cost + W.legs * (j.y - hi.need));
          }
        };
        const base = stop(0);
        if (base && base.need - base.feet <= D.leg - C.bury) walkUp([base], [base.need], [], 0);
      }
    }
  const best = found[0];
  if (!best) return null;
  const { d, rotY } = best;
  // top deck first: stage k = build, test, staging, release
  const decks = best.stops.map((q, k) => ({ p: q.p, y: best.ys[k] })).reverse();
  const runs = [...best.runs].reverse();
  const pieces = decks.map((q, k) => fixture(s, C.deck, q.p, rotY, k, { y: q.y }));
  runs.forEach((r, k) => {
    const lo = add(decks[k + 1].p, d, -D.d / 2);
    // local +z climbs: the pieces look back up the line
    for (let j = 0; j < r.n; j++) {
      const p = add(lo, d, -j * CHUTE.run * r.scale);
      // no trestle on a footpath
      const m = add(p, d, (-CHUTE.run / 2) * r.scale);
      const bare = nearSegs(s.walks, discShape(m.x, m.z, CHUTE.half * r.scale), C.legGap);
      pieces.push(
        fixture(s, C.chute, p, norm(rotY + Math.PI), r.v + (bare ? CHUTE.variants : 0), {
          y: decks[k + 1].y + j * r.v * CHUTE.riseStep * r.scale,
          scale: r.scale,
        }),
      );
    }
  });
  const own = decks.map((q) => rectShape(q.p.x, q.p.z, rotY, D.w, D.d));
  const L = C.lamp;
  for (const k of L.decks)
    for (const v of k % 2 ? [1, -1] : [-1, 1]) {
      const p = add(decks[k].p, perp(d), v * L.out);
      const sh = discShape(p.x, p.z, 0.4);
      if (!owned(s, p) || !clearOf(s, sh, L.clear) || nearSegs(s.walks, sh, 0.3)) continue;
      if (own.some((o) => shapesOverlap(o, sh, 0.3))) continue;
      pieces.push(fixture(s, L.def, p, rotY, 0));
      break;
    }
  return { decks, runs, rotY, pieces };
}

/** The trough from `lo` (floor `y0`) up the line over `run` u keeps off the ground and off heads. */
function chuteClear(
  s: Site,
  room: (p: XZ) => { solid: number; walk: number },
  lo: XZ,
  d: XZ,
  run: number,
  y0: number,
  rise: number,
  scale: number,
): boolean {
  const C = HILLWORKS.deliveryLine;
  const n = perp(d);
  const half = CHUTE.half * scale;
  // the sloped trough hangs this far under its line
  const under = CHUTE.floor * scale * Math.sqrt(1 + (rise / run) ** 2);
  const m = Math.ceil(run / 0.5);
  for (let k = 0; k <= m; k++) {
    const u = (run * k) / m;
    const y = y0 + CHUTE.lift * scale + (rise * u) / run - under;
    const c = add(lo, d, -u);
    const q = room(c);
    if (q.solid < half + C.clear) return false;
    for (const v of [-half, 0, half]) if (y - H(s, add(c, n, v)) < C.chuteOver) return false;
    if (q.walk < half && y - H(s, c) < C.headroom) return false;
    // the trestles reach the ground
    if (y - H(s, c) > CHUTE.leg * scale - C.bury - 0.6) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Research: cypress pairs on the Star Stair

export interface StairCypresses {
  trees: FixtureData[];
  /** Lanterns that give way (members of `world.fixtures`). */
  gone: FixtureData[];
}

function planStairCypress(w: WorldData, isl: IslandData): StairCypresses | null {
  const C = HILLWORKS.stairCypress;
  const stair: XZ[] = [];
  for (let k = 0; isl.anchors[`starStair${k}`]; k++) stair.push(isl.anchors[`starStair${k}`]);
  if (stair.length < 4) return null;
  const isLamp = (f: FixtureData): boolean =>
    f.islandId === isl.id && f.defId === C.lamp.def && f.variant === C.lamp.variant;
  const lamps = w.fixtures.filter(isLamp);
  if (lamps.length < C.lamps) return null;
  // the lanterns at the switchback and the landing go first, then the most crowded ones
  const gone: FixtureData[] = [];
  let left = [...lamps];
  const drop = (f: FixtureData): void => {
    gone.push(f);
    left = left.filter((q) => q !== f);
  };
  for (const p of C.pairs) {
    if (p.at === 0 || left.length <= C.lamps) continue;
    const v = stair[p.at];
    drop(left.reduce((a, b) => (dist(b, v) < dist(a, v) ? b : a)));
  }
  while (left.length > C.lamps) {
    const room = (f: FixtureData): number =>
      Math.min(...left.filter((q) => q !== f).map((q) => dist(q, f)));
    drop(left.reduce((a, b) => (room(b) < room(a) - 1e-9 ? b : a)));
  }
  const s = siteOf(w, isl, (f) => gone.includes(f));
  // the flights stand on the stair's own line, which the trees keep off by `stairGap`
  const legs = polySegs(stair, 0);
  const quad = w.settlements.find((q) => q.islandId === isl.id)?.plaza ?? null;
  s.solid = s.solid.filter(
    (o) =>
      !legs.some((g) => segDist(o, g.a, g.b) < 0.1) &&
      !(quad && o.x === quad.x && o.z === quad.z && o.r === quad.r),
  );
  const trees: FixtureData[] = [];
  const free = (p: XZ): boolean => {
    const sh = discShape(p.x, p.z, 0.3);
    return (
      owned(s, p) &&
      shore(s, p) >= C.minShore &&
      slope(s, p) <= C.maxSlope &&
      legs.every((g) => segDist(p, g.a, g.b) >= C.stairGap) &&
      s.walks.every((g) => segDist(p, g.a, g.b) >= C.pathGap) &&
      clearOf(s, sh, C.clear) &&
      (!quad || dist(p, quad) >= quad.r - C.plazaIn) &&
      trees.every((t) => dist(t, p) >= 1.8)
    );
  };
  for (const P of C.pairs) {
    const v = stair[P.at];
    const spots: { p: XZ; r: number; paved: number }[] = [];
    for (let r: number = C.ring.from; r <= C.ring.to; r += C.ring.step)
      for (let a = 0; a < 360; a += C.ring.turnStep) {
        const p = add(v, dirOf(a * DEG), r);
        if (free(p)) spots.push({ p, r, paved: quad && dist(p, quad) < quad.r + 0.3 ? 1 : 0 });
      }
    let best: { score: number; pair: [XZ, XZ] } | null = null;
    const K = C.cost;
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]];
        const w2 = dist(a.p, b.p);
        if (w2 < C.minApart) continue;
        const score =
          K.uneven * Math.abs(a.r - b.r) +
          K.apart * Math.abs(w2 - P.apart) +
          (K.far * (a.r + b.r)) / 2 +
          K.paved * (a.paved + b.paved);
        if (!best || score < best.score - 1e-9) best = { score, pair: [a.p, b.p] };
      }
    if (!best) return null;
    best.pair.forEach((q, j) =>
      trees.push(fixture(s, C.def, q, norm(P.at + j * 2), C.variant, { scale: P.scale })),
    );
  }
  return { trees, gone };
}

// ---------------------------------------------------------------------------

export interface Hillworks {
  ring: SignalRing | null;
  bank: FixtureData[];
  line: DeliveryLine | null;
  cypress: StairCypresses | null;
}

/** Search every site (reads the world, changes nothing). */
export function planHillworks(w: WorldData): Hillworks {
  const of = (t: ThemeId): IslandData | undefined => w.islands.find((i) => i.theme === t);
  const hq = of('hq');
  const devops = of('devops');
  const research = of('research');
  const site = hq && siteOf(w, hq);
  const ring = site ? planSignalRing(site) : null;
  return {
    ring,
    bank: site ? planBank(site, ring) : [],
    line: devops ? planDeliveryLine(siteOf(w, devops)) : null,
    cypress: research ? planStairCypress(w, research) : null,
  };
}

/** The ground a piece needs free of scattered props. */
function keepOut(f: FixtureData): Shape {
  const C = HILLWORKS;
  if (f.defId === C.deliveryLine.deck)
    return rectShape(f.x, f.z, f.rotY, STAGE_DECK.w, STAGE_DECK.d);
  if (f.defId === C.deliveryLine.chute) {
    const run = CHUTE.run * (f.scale ?? 1);
    const m = add(f, dirOf(f.rotY), run / 2);
    return rectShape(m.x, m.z, f.rotY, CHUTE.half * 2, run);
  }
  if (f.defId === C.signalRing.mast.def) return discShape(f.x, f.z, SIGNAL_MAST.plinth);
  return discShape(f.x, f.z, FIXTURE_RADIUS[f.defId] ?? 0.5);
}

/**
 * Build the hillside works into the world: ring walk (heights, zones), the new pieces
 * (`world.hillworks`), the cypresses that take a lantern's slot in `world.fixtures` (one slot each,
 * so the island's decor rolls stay in step), the cleared props and the site occupancy for edits.
 */
export function applyHillworks(w: WorldData): void {
  const plan = planHillworks(w);
  const out: FixtureData[] = [];
  const clear: Shape[] = [];
  const walks: Seg[] = [];
  let moved: number[] = [];
  const hq = w.islands.find((i) => i.theme === 'hq');
  if (plan.ring && hq) {
    moved = paintRing(siteOf(w, hq), plan.ring);
    out.push(...plan.ring.pieces);
    for (const r of plan.ring.runs)
      walks.push(...polySegs(r.pts, HILLWORKS.signalRing.half, r.closed));
  }
  out.push(...plan.bank);
  if (plan.line) out.push(...plan.line.pieces);
  for (const f of out) clear.push(keepOut(f));
  if (plan.cypress) {
    const rest = [...plan.cypress.trees];
    for (const t of rest) clear.push(keepOut(t));
    for (const g of plan.cypress.gone) w.fixtures[w.fixtures.indexOf(g)] = rest.shift()!;
    out.push(...rest);
  }
  w.hillworks = out;
  clearProps(w, clear, walks, new Set(moved));
  const occ = createOccupancy(w.genAux.siteOccupancy);
  for (const g of walks) {
    const n = Math.max(1, Math.ceil(dist(g.a, g.b)));
    for (let k = 0; k <= n; k++)
      markDisc(
        occ,
        discShape(g.a.x + ((g.b.x - g.a.x) * k) / n, g.a.z + ((g.b.z - g.a.z) * k) / n, g.r),
        OCC_PATH,
      );
  }
  for (const sh of clear) markDisc(occ, sh, OCC_STRUCTURE);
}

/** Mark the occupancy cells whose centre lies in the shape (never lowering a value). */
function markDisc(occ: ReturnType<typeof createOccupancy>, sh: Shape, value: number): void {
  const R = sh.r > 0 ? sh.r : sh.hw + sh.hd;
  const c = occ.cell;
  for (let iz = Math.floor((sh.z - R - occ.originZ) / c); iz <= (sh.z + R - occ.originZ) / c; iz++)
    for (
      let ix = Math.floor((sh.x - R - occ.originX) / c);
      ix <= (sh.x + R - occ.originX) / c;
      ix++
    ) {
      if (ix < 0 || iz < 0 || ix >= occ.n || iz >= occ.n) continue;
      const i = iz * occ.n + ix;
      if (
        occ.data[i] < value &&
        shapeDist(sh, occ.originX + (ix + 0.5) * c, occ.originZ + (iz + 0.5) * c) <= 0
      )
        occ.data[i] = value;
    }
}

/** No prop, piece or levelled strip reaches further than this (u). */
const CLEAR_REACH = 12;

/** Drop the scattered props standing in a new piece or on the walk; reset the ones on moved ground. */
function clearProps(
  w: WorldData,
  clear: readonly Shape[],
  walks: readonly Seg[],
  moved: ReadonlySet<number>,
): void {
  const p = w.props;
  const h = w.height;
  // everything lies in these boxes: most props are out of all of them
  const boxes = w.islands.map((isl) => {
    const near = (q: XZ): boolean =>
      q.x >= isl.minX && q.x <= isl.maxX && q.z >= isl.minZ && q.z <= isl.maxZ;
    const at = [...clear, ...walks.map((g) => g.a)].filter(near);
    return {
      x0: Math.min(...at.map((q) => q.x)) - CLEAR_REACH,
      x1: Math.max(...at.map((q) => q.x)) + CLEAR_REACH,
      z0: Math.min(...at.map((q) => q.z)) - CLEAR_REACH,
      z1: Math.max(...at.map((q) => q.z)) + CLEAR_REACH,
    };
  });
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    const def = PROP_DEFS[p.defId[i]];
    const q = { x: p.x[i], z: p.z[i] };
    const small = (p.flags[i] & PropFlag.groundCover) !== 0;
    const r = small ? 0.1 : def.footprint * p.scale[i];
    const out = !boxes.some((b) => q.x >= b.x0 && q.x <= b.x1 && q.z >= b.z0 && q.z <= b.z1);
    if (out) {
      if (n !== i) copySlot(p, i, n);
      n++;
      continue;
    }
    const hit =
      clear.some((sh) => shapeDist(sh, q.x, q.z) < r + (small ? 0 : 0.3)) ||
      walks.some((g) => segDist(q, g.a, g.b) < g.r + r * 0.5);
    if (hit) continue;
    // the walk's zone reaches as far as its samples do
    const near =
      Math.round((q.z - h.originZ) / h.cellSize) * h.n + Math.round((q.x - h.originX) / h.cellSize);
    if (moved.has(near) && w.zone[near] === HILLWORKS.signalRing.zone) continue;
    // on levelled ground: down (or up) with it
    const ix = Math.floor((q.x - h.originX) / h.cellSize);
    const iz = Math.floor((q.z - h.originZ) / h.cellSize);
    const c = iz * h.n + ix;
    if (moved.size && [c, c + 1, c + h.n, c + h.n + 1].some((k) => moved.has(k)))
      p.y[i] = heightAt(h, q.x, q.z);
    if (n !== i) copySlot(p, i, n);
    n++;
  }
  p.count = n;
}

function copySlot(p: PropStore, from: number, to: number): void {
  p.defId[to] = p.defId[from];
  p.variant[to] = p.variant[from];
  p.x[to] = p.x[from];
  p.y[to] = p.y[from];
  p.z[to] = p.z[from];
  p.rotY[to] = p.rotY[from];
  p.scale[to] = p.scale[from];
  p.islandId[to] = p.islandId[from];
  p.chunkId[to] = p.chunkId[from];
  p.flags[to] = p.flags[from];
}
