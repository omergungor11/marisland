/** TASK-714 (D-239): signal ring, bank mast, delivery line and Star Stair cypresses on every seed. */
import { describe, expect, it } from 'vitest';
import { CHUTE, HILLWORKS, SIGNAL_MAST, STAGE_DECK } from '../content/hillworks.ts';
import { FIXTURE_RADIUS, LANDMARKS, PATHS } from '../content/settlements.ts';
import { PROP_DEFS } from '../content/props.ts';
import { PropFlag } from './prop-store.ts';
import {
  discShape,
  lotShape,
  rectShape,
  shapeDist,
  shapesOverlap,
  type Shape,
} from './gen/sites.ts';
import {
  generateWorld,
  heightAt,
  THEME_IDS,
  Zone,
  type FixtureData,
  type WorldData,
  type XZ,
} from './index.ts';

const SEEDS = [1001, 1, 42, ...Array.from({ length: 30 }, (_, k) => 1000 + k * 263)];
const cache = new Map<number, WorldData>();
const world = (seed: number): WorldData => {
  let w = cache.get(seed);
  if (!w) cache.set(seed, (w = generateWorld(seed)));
  return w;
};
const R = HILLWORKS.signalRing;
const L = HILLWORKS.deliveryLine;
const dist = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);
const along = (f: XZ & { rotY: number }, u: number, v = 0): XZ => ({
  x: f.x + Math.cos(f.rotY) * u - Math.sin(f.rotY) * v,
  z: f.z + Math.sin(f.rotY) * u + Math.cos(f.rotY) * v,
});
const of = (w: WorldData, def: string): FixtureData[] => w.hillworks.filter((f) => f.defId === def);
const themeOf = (w: WorldData, f: FixtureData): string => w.islands[f.islandId].theme;
/** HQ masts that stand round the tower (the bank mast is the far one). */
const ringMasts = (
  w: WorldData,
): { tower: FixtureData; masts: FixtureData[]; bank: FixtureData[] } => {
  const tower = w.fixtures.find((f) => f.defId === R.tower)!;
  const all = of(w, R.mast.def);
  return {
    tower,
    masts: all.filter((m) => dist(m, tower) < HILLWORKS.bank.towerGap),
    bank: all.filter((m) => dist(m, tower) >= HILLWORKS.bank.towerGap),
  };
};
const shapeOf = (f: FixtureData): Shape => {
  if (f.defId === L.deck) return rectShape(f.x, f.z, f.rotY, STAGE_DECK.w, STAGE_DECK.d);
  if (f.defId === L.chute) {
    const run = CHUTE.run * f.scale!;
    const m = along(f, run / 2);
    return rectShape(m.x, m.z, f.rotY, CHUTE.half * 2, run);
  }
  return discShape(f.x, f.z, FIXTURE_RADIUS[f.defId] ?? 0.3);
};
/** Smallest distance from the shape to a path centre line of its island (every 0.25 u). */
const pathGap = (w: WorldData, id: number, sh: Shape): number => {
  let best = Infinity;
  for (const p of w.paths) {
    if (p.islandId !== id) continue;
    const pts = p.closed ? [...p.points, p.points[0]] : p.points;
    for (let k = 0; k + 1 < pts.length; k++) {
      const n = Math.max(1, Math.ceil(dist(pts[k], pts[k + 1]) / 0.25));
      for (let j = 0; j <= n; j++)
        best = Math.min(
          best,
          shapeDist(
            sh,
            pts[k].x + ((pts[k + 1].x - pts[k].x) * j) / n,
            pts[k].z + ((pts[k + 1].z - pts[k].z) * j) / n,
          ),
        );
    }
  }
  return best;
};

describe('hillside works (TASK-714) — 33 seeds', { timeout: 300_000 }, () => {
  it('each feature is whole or left out, and most seeds have it', () => {
    let rings = 0;
    let lines = 0;
    let stairs = 0;
    for (const seed of SEEDS) {
      const w = world(seed);
      const { masts, bank } = ringMasts(w);
      if (masts.length) {
        rings++;
        expect(masts.map((m) => m.variant).sort(), `seed ${seed} one mast per island`).toEqual([
          0, 1, 2, 3, 4, 5, 6,
        ]);
      }
      expect(bank.length, `seed ${seed} bank mast`).toBeLessThanOrEqual(masts.length ? 1 : 0);
      const decks = of(w, L.deck);
      if (decks.length) {
        lines++;
        expect(
          decks.map((d) => d.variant),
          `seed ${seed} stages`,
        ).toEqual([0, 1, 2, 3]);
        expect(of(w, L.chute).length, `seed ${seed} chutes`).toBeGreaterThanOrEqual(3);
      } else expect(of(w, L.chute).length, `seed ${seed} no stray chute`).toBe(0);
      const trees = [...w.fixtures, ...w.hillworks].filter((f) => f.defId === 'canopyTree').length;
      expect([0, 6], `seed ${seed} cypresses`).toContain(trees);
      if (trees) stairs++;
    }
    expect(rings).toBeGreaterThanOrEqual(30);
    expect(lines).toBeGreaterThanOrEqual(24);
    expect(stairs).toBeGreaterThanOrEqual(22);
    // seed 1001 (the default view) has all of it
    const w = world(1001);
    expect(ringMasts(w).masts.length + ringMasts(w).bank.length).toBe(8);
    expect(of(w, L.deck).length).toBe(4);
  });

  it('masts: lower than the tower, on dry ground, facing their island; benches and lamps by the walk', () => {
    for (const seed of SEEDS) {
      const w = world(seed);
      const { tower, masts, bank } = ringMasts(w);
      const H = (p: XZ): number => heightAt(w.height, p.x, p.z);
      const hq = w.islands.find((i) => i.theme === 'hq')!;
      for (const m of [...masts, ...bank]) {
        const ctx = `seed ${seed} mast ${m.variant}`;
        expect(H(m) + SIGNAL_MAST.height, `${ctx} under the tower`).toBeLessThanOrEqual(
          H(tower) + R.towerHeight - R.under + 1e-6,
        );
        const theme = THEME_IDS[m.variant!];
        const to = w.islands.find((i) => i.theme === theme)!;
        const goal = bank.includes(m)
          ? hq.anchors.harbourBasin
          : theme === 'hq'
            ? w.settlements.find((s) => s.islandId === hq.id)!.hub
            : { x: to.cx, z: to.cz };
        const off = Math.atan2(goal.z - m.z, goal.x - m.x) - m.rotY;
        expect(Math.cos(off), `${ctx} faces its island`).toBeGreaterThan(0.9999);
        // the skirt closes the gap under the plinth on the slope
        for (let k = 0; k < 8; k++) {
          const e = along({ ...m, rotY: (k * Math.PI) / 4 }, SIGNAL_MAST.plinth * 0.95);
          expect(H(m) - H(e), `${ctx} plinth in the ground`).toBeLessThan(SIGNAL_MAST.skirt);
        }
      }
      if (!masts.length) continue;
      const seats = of(w, R.seat.def).length + of(w, R.lamp.def).length;
      expect(seats, `seed ${seed} benches and lanterns`).toBeGreaterThanOrEqual(3);
      // the painted walk is there and in one piece per run: no sample without a side neighbour
      const n = w.height.n;
      let walk = 0;
      for (let i = 0; i < w.zone.length; i++) {
        if (w.zone[i] !== Zone.path || w.islandMap[i] !== hq.id + 1) continue;
        const p = {
          x: w.height.originX + (i % n) * w.height.cellSize,
          z: w.height.originZ + Math.floor(i / n) * w.height.cellSize,
        };
        if (dist(p, tower) < R.radius[1] + 2) walk++;
      }
      expect(walk, `seed ${seed} walk painted`).toBeGreaterThan(20);
    }
  });

  it('nothing stands in a building, a fixture, on a path or in another piece', () => {
    for (const seed of SEEDS) {
      const w = world(seed);
      const mine = w.hillworks;
      const cypress = w.fixtures.filter((f) => f.defId === 'canopyTree');
      const others = w.fixtures.filter(
        (f) => f.defId !== 'canopyTree' && f.defId !== 'stairFlight',
      );
      mine.forEach((f, i) => {
        const ctx = `seed ${seed} ${f.defId} ${f.variant} at ${f.x.toFixed(1)},${f.z.toFixed(1)}`;
        const sh = shapeOf(f);
        for (const l of w.lots)
          if (l.islandId === f.islandId)
            expect(shapesOverlap(lotShape(l), sh, 0), `${ctx} lot`).toBe(false);
        for (const l of w.landmarks)
          if (l.islandId === f.islandId && (LANDMARKS[l.kind]?.radius ?? 0) > 0)
            expect(shapeDist(sh, l.x, l.z), `${ctx} ${l.kind}`).toBeGreaterThan(
              LANDMARKS[l.kind].radius!,
            );
        // (the Star Stair cypresses stand on the stair's edge, checked with it)
        if (f.defId === 'canopyTree') return;
        for (const o of [...others, ...cypress])
          if (o.islandId === f.islandId)
            expect(shapeDist(sh, o.x, o.z), `${ctx} ${o.defId}`).toBeGreaterThan(
              FIXTURE_RADIUS[o.defId] ?? 0.3,
            );
        const chute = f.defId === L.chute;
        const gap = pathGap(w, f.islandId, sh);
        if (chute) {
          // a chute may cross a footpath over a bot's head (below), but with no trestle on it
          const m = along(f, (CHUTE.run * f.scale!) / 2);
          if (f.variant! < CHUTE.variants)
            expect(
              pathGap(w, f.islandId, discShape(m.x, m.z, CHUTE.half * f.scale!)),
              `${ctx} trestle off the path`,
            ).toBeGreaterThanOrEqual(PATHS.halfWidth);
        } else expect(gap, `${ctx} path`).toBeGreaterThanOrEqual(PATHS.halfWidth - 0.05);
        for (let j = i + 1; j < mine.length; j++) {
          const g = mine[j];
          if (g.islandId !== f.islandId || (chute && g.defId === L.chute)) continue;
          // decks and chutes join end to end
          const joint = [L.deck, L.chute] as readonly string[];
          if (joint.includes(f.defId) && joint.includes(g.defId) && f.defId !== g.defId) continue;
          expect(shapesOverlap(sh, shapeOf(g), 0), `${ctx} × ${g.defId}`).toBe(false);
        }
      });
      // and no scattered tree or bush grew into them
      const P = w.props;
      for (let i = 0; i < P.count; i++) {
        if (P.flags[i] & PropFlag.groundCover) continue;
        for (const f of mine)
          if (f.islandId === P.islandId[i])
            expect(
              shapeDist(shapeOf(f), P.x[i], P.z[i]),
              `seed ${seed} ${PROP_DEFS[P.defId[i]].id} in ${f.defId}`,
            ).toBeGreaterThan(0);
      }
    }
  });

  it('the delivery line: decks over the ground on buried feet, chutes that meet the floors', () => {
    for (const seed of SEEDS) {
      const w = world(seed);
      const H = (p: XZ): number => heightAt(w.height, p.x, p.z);
      const decks = of(w, L.deck);
      const chutes = of(w, L.chute);
      const yard = w.fixtures.find((f) => f.defId === L.yard);
      decks.forEach((d, k) => {
        const ctx = `seed ${seed} deck ${k}`;
        expect(themeOf(w, d), ctx).toBe('devops');
        for (let u = -2; u <= 2; u += 0.5)
          for (let v = -2.5; v <= 2.5; v += 0.5)
            expect(
              d.y! - STAGE_DECK.slab - H(along(d, u, v)),
              `${ctx} floor clear`,
            ).toBeGreaterThan(0);
        for (const u of [-STAGE_DECK.legZ, STAGE_DECK.legZ])
          for (const v of [-STAGE_DECK.legX, STAGE_DECK.legX])
            expect(H(along(d, u, v)) - (d.y! - STAGE_DECK.leg), `${ctx} foot`).toBeGreaterThan(0);
        if (k) {
          expect(decks[k - 1].y! - d.y!, `${ctx} lower than the last`).toBeGreaterThan(0);
          expect(dist(d, yard!), `${ctx} nearer the yard`).toBeLessThan(dist(decks[k - 1], yard!));
        }
      });
      if (decks.length)
        expect(H(decks[0]) - H(decks[3]), `seed ${seed} a real slope`).toBeGreaterThanOrEqual(
          L.minDrop - 1e-6,
        );
      const ends = (c: FixtureData): { lo: XZ & { y: number }; hi: XZ & { y: number } } => {
        const rise = (c.variant! % CHUTE.variants) * CHUTE.riseStep * c.scale!;
        return {
          lo: { x: c.x, z: c.z, y: c.y! },
          hi: { ...along(c, CHUTE.run * c.scale!), y: c.y! + rise },
        };
      };
      const near = (a: XZ & { y: number }, b: XZ & { y: number }): boolean =>
        dist(a, b) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
      for (const c of chutes) {
        const ctx = `seed ${seed} chute at ${c.x.toFixed(1)},${c.z.toFixed(1)}`;
        const e = ends(c);
        const ups = decks.map((d) => ({ ...along(d, -STAGE_DECK.d / 2), y: d.y! }));
        const downs = decks.map((d) => ({ ...along(d, STAGE_DECK.d / 2), y: d.y! }));
        const rest = chutes.filter((q) => q !== c).map(ends);
        expect(
          ups.some((q) => near(q, e.lo)) || rest.some((q) => near(q.hi, e.lo)),
          `${ctx} lower end`,
        ).toBe(true);
        expect(
          downs.some((q) => near(q, e.hi)) || rest.some((q) => near(q.lo, e.hi)),
          `${ctx} upper end`,
        ).toBe(true);
        const mid = along(c, (CHUTE.run * c.scale!) / 2);
        const y = (e.lo.y + e.hi.y) / 2;
        expect(y - H(mid), `${ctx} over the ground`).toBeGreaterThan(0);
        if (c.variant! < CHUTE.variants)
          expect(y - CHUTE.leg * c.scale!, `${ctx} trestle reaches`).toBeLessThan(H(mid));
        // over a footpath: a bot walks under it
        const under = pathGap(w, c.islandId, discShape(mid.x, mid.z, 0.05));
        if (under < PATHS.halfWidth - 0.3)
          expect(y - H(mid), `${ctx} headroom`).toBeGreaterThanOrEqual(L.headroom);
      }
    }
  });

  it('is deterministic and hashed', () => {
    const a = generateWorld(1001);
    expect(a.hillworks).toEqual(world(1001).hillworks);
    expect(a.hashes).toEqual(world(1001).hashes);
    expect(a.hashes.hillworks).toBeDefined();
  });

  it('a world with one island has no one to signal to: nothing is placed', () => {
    const w = generateWorld(1001, { islands: 1 } as never);
    expect(w.islands.length).toBeLessThan(R.minIslands);
    expect(w.hillworks.filter((f) => f.defId === R.mast.def)).toEqual([]);
  });
});
