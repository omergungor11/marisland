import { describe, expect, it } from 'vitest';
import { adjacentPairs } from './gen/layout.ts';
import { coveness } from './gen/heightfield.ts';
import { ARCHETYPES, KITE_HILL } from '../content/islands.ts';
import {
  generateWorld,
  heightAt,
  openSeaAt,
  reefClearance,
  routeClearance,
  STAGE_HASH_KEYS,
  Zone,
  type IslandData,
  type WorldData,
} from './index.ts';
import { REEFS } from '../content/reefs.ts';
import { HARBOURS } from '../content/harbours.ts';
import { anchorPoints } from './gen/plans/research-anchors.ts';
import { inMarina } from './gen/plans/hq-horseshoe.ts';
import { LUNA_SITE } from '../content/themes/marketing-harbour.ts';
import { lunaDeckDist } from './gen/plans/marketing-luna.ts';
import { perfLimit } from '../test/perf.ts';
import { bitDigest } from '../test/bits.ts';

/** True when (x, z) lies within `r` of the polyline. */
/** TASK-661 / TASK-674: on the HQ harbour quay (grown at plan time like a harbour arm; `inMarina`). */
function marinaNear(isl: IslandData, x: number, z: number) {
  return inMarina(isl, { x, z });
}

function armNear(
  line: readonly { x: number; z: number }[],
  x: number,
  z: number,
  r: number,
): boolean {
  for (let k = 0; k + 1 < line.length; k++) {
    const a = line[k];
    const b = line[k + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const l2 = vx * vx + vz * vz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / l2)) : 0;
    if (Math.hypot(x - a.x - vx * t, z - a.z - vz * t) <= r) return true;
  }
  return false;
}

// Tests measure wall time; generation itself never reads a clock.
// eslint-disable-next-line no-restricted-properties
const now = (): number => performance.now();

const SEEDS = Array.from({ length: 30 }, (_, k) => 1000 + k * 263);

const cache = new Map<number, WorldData>();
const world = (seed: number): WorldData => {
  let w = cache.get(seed);
  if (!w) {
    w = generateWorld(seed, { now });
    cache.set(seed, w);
  }
  return w;
};

const coord = (w: WorldData, i: number): [number, number] => {
  const h = w.height;
  return [h.originX + (i % h.n) * h.cellSize, h.originZ + Math.floor(i / h.n) * h.cellSize];
};

const SAND: number[] = [Zone.sandWet, Zone.sandDry, Zone.sandBlack];
const GREEN: number[] = [Zone.grass, Zone.meadow, Zone.forest, Zone.field];

function zoneCounts(w: WorldData, isl: IslandData): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i < w.zone.length; i++)
    if (w.islandMap[i] === isl.id + 1) m.set(w.zone[i], (m.get(w.zone[i]) ?? 0) + 1);
  return m;
}
const sum = (m: Map<number, number>, zs: number[]): number =>
  zs.reduce((a, z) => a + (m.get(z) ?? 0), 0);

/** Coast cells (land with a 4-neighbour in water) of one island. */
function coastCells(w: WorldData, isl: IslandData): number[] {
  const n = w.height.n;
  const out: number[] = [];
  for (let i = 0; i < w.islandMap.length; i++) {
    if (w.islandMap[i] !== isl.id + 1) continue;
    const x = i % n;
    if (x === 0 || x === n - 1 || i < n || i >= n * (n - 1)) continue;
    if (
      w.height.data[i - 1] <= 0 ||
      w.height.data[i + 1] <= 0 ||
      w.height.data[i - n] <= 0 ||
      w.height.data[i + n] <= 0
    )
      out.push(i);
  }
  return out;
}

/** 8-connected land components of one island. */
function components(w: WorldData, isl: IslandData): number {
  const n = w.height.n;
  const seen = new Uint8Array(w.islandMap.length);
  let count = 0;
  for (let i = 0; i < w.islandMap.length; i++) {
    if (seen[i] || w.islandMap[i] !== isl.id + 1) continue;
    count++;
    const stack = [i];
    seen[i] = 1;
    while (stack.length > 0) {
      const c = stack.pop() as number;
      const cx = c % n;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const j = c + dz * n + dx;
          if (x < 0 || x >= n || j < 0 || j >= seen.length) continue;
          if (seen[j] || w.islandMap[j] !== isl.id + 1) continue;
          seen[j] = 1;
          stack.push(j);
        }
    }
  }
  return count;
}

describe('archipelago — 30-seed full generation', () => {
  it('stage hashes are locked for seeds 1, 42, 1001 (archipelago mode)', () => {
    const snap = Object.fromEntries([1, 42, 1001].map((s) => [s, world(s).hashes.world]));
    // TASK-615: rim delta, lip knobs and talus change height / zone / props only, re-pinned
    // TASK-661: the Marketing marina town (ring, basin, town, keep-outs), re-pinned
    // TASK-666: the marina town moves to HQ (comb gone), Marketing back to its arm harbour, re-pinned
    // TASK-674 + TASK-671: HQ's open crescent quay and the Marketing sea-top fun park, re-pinned
    // TASK-600: biome scatter (v2 vegetation / rock / boat defs, props stage only), re-pinned
    // TASK-603: coast micro-landscapes (props stage only), re-pinned
    // TASK-682 / 684 / 685: arch siting, ledge shrubs, fall feet, no stream gravel (props only), re-pinned
    // TASK-692: Coding groves, QA / Design palms (props stage only), re-pinned
    // TASK-635: falls ranked on the pre-rim lip, picked on the final terrain (props stage only), re-pinned
    // TASK-695: nothing on a fall sheet, ledge shrubs within 1.8 u of the wall top (props stage only), re-pinned
    // TASK-696: Design palms 5 u apart, Research cypress in the free campus spots (props stage only), re-pinned
    // TASK-714 (D-239): signal ring, delivery line, Star Stair cypresses, grounded flags, QA rim walk, re-pinned
    expect(snap).toMatchInlineSnapshot(`
      {
        "1": "e4a7a7875e927303",
        "1001": "672c287f91410074",
        "42": "06575bef4bd4f5f4",
      }
    `);
  });

  // TASK-552 (D-132): stage hashes quantise floats, so a 1-ulp arm64 / x64 difference only showed
  // when it flipped a decision (seed 1, 2 crates). The raw bits catch every such drift, and the
  // per-stage table says where it starts when CI disagrees with a Mac.
  it('raw bits and every stage hash are locked for seeds 1, 42, 1001 (any platform)', () => {
    const snap = Object.fromEntries(
      [1, 42, 1001].map((s) => {
        const { hashes, timings, ...data } = world(s);
        void timings;
        const stages = STAGE_HASH_KEYS.map((k) => `${k}:${hashes[k]}`).join(' ');
        return [s, `bits:${bitDigest(data)} ${stages}`];
      }),
    );
    // TASK-615: height / zone / props stages (rim delta, lip knobs, talus); sites onward unchanged, re-pinned
    // TASK-661: the Marketing marina town, re-pinned
    // TASK-666: the marina town on HQ, Marketing's arm harbour again, re-pinned
    // TASK-674: HQ's open crescent quay, re-pinned
    // TASK-603: coast micro-landscapes (props + bits only), re-pinned
    // TASK-682 / 684 / 685: coast siting fixes (props + bits only), re-pinned
    // TASK-692: Coding groves, QA / Design palms (props + bits only), re-pinned
    // TASK-635: fall picks on the pre-rim lip (props + bits only), re-pinned
    // TASK-695: fall sheets clear, ledge shrubs at the wall top (props + bits only), re-pinned
    // TASK-696: Design palm spacing, Research cypress (props + bits only), re-pinned
    // TASK-714 (D-239): signal ring, delivery line, Star Stair cypresses, grounded flags, QA rim walk, re-pinned
    expect(snap).toMatchInlineSnapshot(`
      {
        "1": "bits:524095991fba80c1 layout:358ca2668fc3f1cc height:2e3bf801104d942f sdf:b8c34b97557c99da islandMap:9f7e0d86517ac7c5 zone:5a3a3ba815e6d62a fields:fde62d37a0223454 chunks:dc7faad7717da3b9 sites:4eafc17955f7d0f0 routes:bd97bc6524447266 seamarks:c9d059790fa28055 marina:70c1073d7d97e4a2 hillworks:9c9c0adf7c2aac4d props:cfe831ec7ef2d3b1",
        "1001": "bits:9d1d491d938d15fb layout:2747e57b5392567c height:81bed7b2edc77d09 sdf:ab8b4a1da1801c5f islandMap:aac83dd958cec153 zone:f7b6f2d0bde6e83a fields:fde62d37a0223454 chunks:1854ff6405fc1fbe sites:8f6fd70e048d072a routes:beedf704bf1c8fdc seamarks:adfaff5cff52a702 marina:38b0ff7652234c8c hillworks:01e0182dff06f7f6 props:207ec8abe7c94e99",
        "42": "bits:0bd06ebe97364e42 layout:7d862a142513cf36 height:4f64c2bfeebaa3d6 sdf:80a0ab67504b027f islandMap:0dff0816d09fb54d zone:125a8393a49198da fields:fde62d37a0223454 chunks:a7e456a628d4b886 sites:e827e63449c10635 routes:9b422895ce8e32e9 seamarks:7555ca08c54afb6c marina:14e3937f36034b15 hillworks:b42dcaffcaf7b251 props:12ce56e4e8a4659b",
      }
    `);
  });

  it('same seed twice → identical bytes', () => {
    const a = generateWorld(2024);
    const b = generateWorld(2024);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.islands).toEqual(b.islands);
    expect(a.streams).toEqual(b.streams);
  });

  it('every island: beach + green, land inside its disc, no NaN', () => {
    for (const seed of SEEDS) {
      const w = world(seed);
      let nonFinite = 0;
      for (let i = 0; i < w.height.data.length; i++)
        if (!Number.isFinite(w.height.data[i]) || !Number.isFinite(w.shoreSdf[i])) nonFinite++;
      expect(nonFinite).toBe(0);
      for (const isl of w.islands) {
        const ctx = `seed ${seed} ${isl.archetypeName}`;
        const zc = zoneCounts(w, isl);
        const land = [...zc.values()].reduce((a, b) => a + b, 0);
        expect(land, ctx).toBeGreaterThan(0);
        expect(sum(zc, SAND), ctx).toBeGreaterThan(0);
        // Lonely Palm is the Research campus (TASK-402b): green lawns and a cove beach too
        expect(sum(zc, GREEN), ctx).toBeGreaterThan(0);
      }
      const reachFrac = w.islands.map(() => 0);
      // (TASK-532: a harbour breakwater arm is grown after the layout; its land lies within
      // `arm.offset` + its half width of the coast, outside the layout disc — checked by the arm)
      const arms = w.islands.map((isl) => anchorPoints(isl, 'harbourArm'));
      for (let i = 0; i < w.islandMap.length; i++) {
        const id = w.islandMap[i];
        if (id === 0 || id > w.islands.length) continue;
        const isl = w.islands[id - 1];
        const [x, z] = coord(w, i);
        const arm = arms[id - 1];
        // (TASK-661: the harbour quay likewise, checked by plans-hq-horseshoe.test)
        if (marinaNear(isl, x, z)) continue;
        if (arm.length > 1 && armNear(arm, x, z, (isl.anchors.harbourArmSize?.x ?? 0) + 3.5)) {
          const lim = isl.reach + (HARBOURS.research?.arm.offset ?? 0) + 4;
          expect(Math.hypot(x - isl.cx, z - isl.cz), `seed ${seed} harbour arm`).toBeLessThan(lim);
          continue;
        }
        const f = Math.hypot(x - isl.cx, z - isl.cz) / isl.reach;
        if (f > reachFrac[id - 1]) reachFrac[id - 1] = f;
      }
      w.islands.forEach((isl, k) =>
        expect(reachFrac[k], `seed ${seed} ${isl.archetypeName} land outside reach`).toBeLessThan(
          1,
        ),
      );
    }
  });

  it('no land bridges and deep channels between neighbouring islands', () => {
    let worst = -Infinity;
    for (const seed of SEEDS) {
      const w = world(seed);
      const n = w.height.n;
      // no two islands' land touches
      let bridges = 0;
      for (let i = n; i < w.islandMap.length - n; i++) {
        const a = w.islandMap[i];
        if (a === 0) continue;
        const r = w.islandMap[i + 1];
        const d = w.islandMap[i + n];
        if ((r !== 0 && r !== a) || (d !== 0 && d !== a)) bridges++;
      }
      expect(bridges, `seed ${seed} land bridges`).toBe(0);
      const coasts = w.islands.map((isl) => coastCells(w, isl));
      const discs = w.islands.map((i) => ({ x: i.cx, z: i.cz, r: i.reach }));
      for (const [a, b] of adjacentPairs(discs)) {
        let best = Infinity;
        let pa = 0;
        let pb = 0;
        for (const i of coasts[a])
          for (const j of coasts[b]) {
            const [xa, za] = coord(w, i);
            const [xb, zb] = coord(w, j);
            const d = (xa - xb) ** 2 + (za - zb) ** 2;
            if (d < best) {
              best = d;
              pa = i;
              pb = j;
            }
          }
        const [xa, za] = coord(w, pa);
        const [xb, zb] = coord(w, pb);
        const len = Math.sqrt(best);
        let deepest = Infinity;
        for (let t = 4; t <= len - 4; t += 1) {
          const x = xa + ((xb - xa) * t) / len;
          const z = za + ((zb - za) * t) / len;
          // (an islet stands in the channel by design, ISLET_LAYOUT: it is no bridge)
          if (w.islets.some((it) => Math.hypot(it.cx - x, it.cz - z) < it.reach + 4)) continue;
          const y = heightAt(w.height, x, z);
          expect(y, `seed ${seed} channel ${a}-${b} dry at ${t}`).toBeLessThan(0);
          deepest = Math.min(deepest, y);
        }
        worst = Math.max(worst, deepest);
        expect(deepest, `seed ${seed} channel ${a}-${b}`).toBeLessThanOrEqual(-2);
      }
    }
    console.info(`shallowest channel (deepest point) over 30 seeds: ${worst.toFixed(1)} u`);
  });

  it('archetype signatures', () => {
    const seen = new Set<string>();
    const noSolar: number[] = [];
    for (const seed of SEEDS) {
      const w = world(seed);
      for (const isl of w.islands) {
        const ctx = `seed ${seed} ${isl.archetypeName}`;
        const zc = zoneCounts(w, isl);
        const land = [...zc.values()].reduce((a, b) => a + b, 0);
        seen.add(isl.archetype);
        switch (isl.archetype) {
          case 'beaconrock': {
            expect(isl.peakY, ctx).toBeGreaterThan(22);
            expect(sum(zc, [Zone.cliff]), ctx).toBeGreaterThan(10);
            expect(
              Object.keys(isl.anchors).filter((k) => k.startsWith('stack')).length,
            ).toBeGreaterThanOrEqual(2);
            // windward face meets deep water: 5 u off the coast is ≤ −3 u on most
            // upwind rays (a sea stack may sit in the way of a few)
            let deep = 0;
            for (let k = -4; k <= 4; k++) {
              const a = w.windDir + Math.PI + (k * 10 * Math.PI) / 180;
              const ux = Math.cos(a);
              const uz = Math.sin(a);
              let d = 0;
              while (heightAt(w.height, isl.cx + ux * d, isl.cz + uz * d) > 0) d += 0.5;
              if (heightAt(w.height, isl.cx + ux * (d + 5), isl.cz + uz * (d + 5)) < -3) deep++;
            }
            expect(deep, ctx).toBeGreaterThanOrEqual(6);
            break;
          }
          case 'emberpeak':
            expect(isl.peakY, ctx).toBeGreaterThan(30);
            expect(sum(zc, [Zone.crater]), ctx).toBeGreaterThan(0);
            expect(sum(zc, [Zone.sandDry, Zone.sandWet]), ctx).toBe(0);
            expect(sum(zc, [Zone.sandBlack]), ctx).toBeGreaterThan(0);
            expect(isl.anchors.hotspring, ctx).toBeDefined();
            break;
          case 'palmlagoon': {
            // TASK-401 Test Factory: one solid plateau on the bluff (8.6–9.6 u), the yard /
            // tower / harbour anchors, no lagoon or wreck any more
            expect(isl.peakY, ctx).toBeGreaterThanOrEqual(8);
            expect(isl.peakY, ctx).toBeLessThanOrEqual(10);
            expect(components(w, isl), ctx).toBe(1);
            expect(isl.anchors.yard && isl.anchors.tower && isl.anchors.harbour, ctx).toBeTruthy();
            expect(isl.anchors.wreck, ctx).toBeUndefined();
            break;
          }
          case 'millbrook':
            // bluff plateau (TASK-390): 10–12 u peak; 6.5–8 u without the bluff; + the Kite Hill
            // knoll (TASK-497), added in u after the peak normalisation
            expect(isl.peakY, ctx).toBeLessThanOrEqual(
              (ARCHETYPES.millbrook.bluff?.on ? 12.5 : 8.5) + KITE_HILL.height,
            );
            // theme-first Coding (D-029): the patches are solar gravel (`field` zone) wherever the
            // tech park left clean ground: median ≈ 13 % over these 30 seeds. Patch cells are
            // world-aligned, so a layout shift reshuffles them; TASK-402b (seed 8101 moved 21.3 u)
            // left one park with no clean patch at all. TASK-497: with the Kite Hill the farm may be
            // a single small block (1.3-1.9 % of the land): a park without solar has no solar
            // district or no gravel under it
            if (
              !w.districts.some((d) => d.islandId === isl.id && d.kind === 'solar') ||
              sum(zc, [Zone.field]) === 0
            )
              noSolar.push(seed);
            expect(isl.anchors.knoll0 && isl.anchors.knoll1 && isl.anchors.pond, ctx).toBeTruthy();
            break;
          case 'mossgrove': {
            // forest + meadow are the walkable land (the bluff walls are cliff); the Glass
            // Conservatory campus opens the dome round its districts (TASK-467, meadow can win)
            const top = land - sum(zc, [Zone.cliff]);
            const water = new Set<number>([Zone.deep, Zone.mid, Zone.shallow, Zone.lagoon]);
            for (const [z, c] of zc)
              if (z !== Zone.forest && z !== Zone.cliff && z !== Zone.meadow && !water.has(z))
                expect(zc.get(Zone.forest) ?? 0, ctx).toBeGreaterThan(c);
            expect(sum(zc, [Zone.forest, Zone.meadow]), ctx).toBeGreaterThan(top * 0.5);
            expect(sum(zc, [Zone.forest]), ctx).toBeGreaterThan(top * 0.2);
            expect(isl.anchors.giantTree, ctx).toBeDefined();
            expect(
              w.streams?.some((s) => s.islandId === isl.id),
              ctx,
            ).toBe(true);
            break;
          }
          case 'lonelypalm': {
            // TASK-402b terraced campus hill: the summit on the bluff peak range, one body, the
            // campus anchors (summit, quad, garden, glasshouse, spur, headland, harbour)
            // (M28 TASK-524: the summit crag's lift stands on top of the peak range)
            const b = ARCHETYPES.lonelypalm.bluff;
            const lift = ARCHETYPES.lonelypalm.campusHill?.crag?.lift ?? 0;
            expect(isl.peakY, ctx).toBeGreaterThanOrEqual((b?.peak[0] ?? 0) - 0.8);
            expect(isl.peakY, ctx).toBeLessThanOrEqual((b?.peak[1] ?? 0) + lift + 0.5);
            expect(components(w, isl), ctx).toBe(1);
            for (const k of [
              'summit',
              'quad',
              'garden',
              'glasshouse',
              'spur',
              'headland',
              'harbour',
            ])
              expect(isl.anchors[k], `${ctx} ${k}`).toBeDefined();
            break;
          }
          case 'hearthholm':
            expect(isl.anchors.harbour, ctx).toBeDefined();
            break;
        }
      }
    }
    expect(seen.size).toBe(7);
    // TASK-471 re-roll: 3 of 30 (the old layout's seeds had 1; a shifted seed set had 2); TASK-497:
    // the Kite Hill fallback keeps one block on every seed (0 of 30)
    expect(noSolar.length, `Coding parks without solar: ${noSolar.join(', ')}`).toBeLessThanOrEqual(
      3,
    );
  });

  it('full world generation time (warm)', { tags: ['perf'] }, () => {
    generateWorld(7, { now });
    // Best of 2 per seed: the limit is about the code, not about vitest's worker contention.
    const ms = [1001, 2024, 3003, 4004, 5005].map((s) =>
      Math.min(generateWorld(s, { now }).timings.total, generateWorld(s, { now }).timings.total),
    );
    console.info(
      `archipelago gen ms (warm) 1001/2024/3003/4004/5005: ${ms.map((m) => m.toFixed(0)).join(' / ')}`,
    );
    const t = generateWorld(1001, { now }).timings;
    console.info(
      `stages seed 1001: ${JSON.stringify(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v)])))}`,
    );
    for (const m of ms) expect(m).toBeLessThan(perfLimit(600));
  });
});

describe('reef shoals + shared-shelf sills (TASK-488, W:D1 / W:K3), 30 seeds', () => {
  const axisLen = (r: { x0: number; z0: number; x1: number; z1: number }): number =>
    Math.hypot(r.x1 - r.x0, r.z1 - r.z0);

  it('3–6 shoals and ≤ 3 sills per seed; sills join neighbouring islands', () => {
    let withSill = 0;
    for (const seed of SEEDS) {
      const w = world(seed);
      const shoals = w.reefs.filter((r) => r.kind === 'shoal');
      const sills = w.reefs.filter((r) => r.kind === 'sill');
      expect(shoals.length, `seed ${seed} shoals`).toBeGreaterThanOrEqual(REEFS.shoal.count[0]);
      expect(shoals.length, `seed ${seed} shoals`).toBeLessThanOrEqual(REEFS.shoal.count[1]);
      expect(sills.length, `seed ${seed} sills`).toBeLessThanOrEqual(REEFS.sill.maxCount);
      if (sills.length > 0) withSill++;
      for (const s of sills) {
        expect(s.islands).toHaveLength(2);
        expect(axisLen(s)).toBeLessThanOrEqual(REEFS.sill.maxLength);
      }
    }
    expect(withSill, 'seeds with at least one sill').toBeGreaterThanOrEqual(25);
  });

  it('reefs stay under water: no reef cell dries, sill + shoal crests ≤ −2 u off the shelf', () => {
    for (const seed of SEEDS) {
      const w = world(seed);
      let wet = 0;
      let crest = -Infinity;
      // (TASK-532: a harbour breakwater arm may be built over a shoal's edge: its land is the arm's)
      const arms = w.islands.map((isl) => anchorPoints(isl, 'harbourArm'));
      for (let i = 0; i < w.reefWeight.length; i++) {
        if (w.reefWeight[i] === 0) continue;
        const id = w.islandMap[i];
        if (id > 0 && id <= w.islands.length && marinaNear(w.islands[id - 1], ...coord(w, i)))
          continue;
        if (id > 0 && id <= w.islands.length && arms[id - 1].length > 1) {
          const [x, z] = coord(w, i);
          if (armNear(arms[id - 1], x, z, (w.islands[id - 1].anchors.harbourArmSize?.x ?? 0) + 3.5))
            continue;
        }
        expect(w.height.data[i], `seed ${seed} reef cell ${i} above water`).toBeLessThan(0);
        // off the islands' own shelf (natural −0.1…−1.5 u out to ≈ 24 u on leeward coasts; TASK-671:
        // not the fun park's shoal, filled to LUNA_SITE.shoal.y under the platform)
        const [cx, cz] = coord(w, i);
        const shoal = LUNA_SITE.shoal.edge + LUNA_SITE.shoal.fall;
        const underPark = w.islands.some((isl) => lunaDeckDist(isl, { x: cx, z: cz }) < shoal);
        if (w.shoreSdf[i] < -30 && !underPark) crest = Math.max(crest, w.height.data[i]);
        wet++;
      }
      expect(wet, `seed ${seed} reef cells`).toBeGreaterThan(0);
      expect(crest, `seed ${seed} shallowest reef cell off the shelf`).toBeLessThanOrEqual(-2);
      // the sill crest itself, sampled along the middle of its axis
      for (const s of w.reefs.filter((r) => r.kind === 'sill')) {
        const L = axisLen(s);
        for (let t = 0.3; t <= 0.7; t += 0.05) {
          const x = s.x0 + (s.x1 - s.x0) * t;
          const z = s.z0 + (s.z1 - s.z0) * t;
          // (TASK-661: the harbour quay may stand on a sill's shoulder, checked by its own test)
          if (w.islands.some((isl) => marinaNear(isl, x, z))) continue;
          // (TASK-671: and the fun park's shoal, filled to LUNA_SITE.shoal.y under the platform)
          const shoal = LUNA_SITE.shoal.edge + LUNA_SITE.shoal.fall;
          if (w.islands.some((isl) => lunaDeckDist(isl, { x, z }) < shoal)) continue;
          const y = heightAt(w.height, x, z);
          expect(
            y,
            `seed ${seed} sill ${s.islands.join('-')} (${L.toFixed(0)} u) at ${t}`,
          ).toBeLessThanOrEqual(REEFS.sill.maxY + 1e-4);
        }
      }
    }
  });

  it('boat and ferry routes cross a reef only through a deep gap', () => {
    // the same seeds without reefs: the natural seabed (reefs run after the shelf pass and
    // fork their own rng, so nothing before them changes)
    const sh = REEFS.shoal as { count: readonly [number, number] };
    const si = REEFS.sill as { maxCount: number };
    const saved = { count: sh.count, maxCount: si.maxCount };
    const seeds = SEEDS.slice(0, 12);
    const natural = new Map<number, WorldData>();
    try {
      sh.count = [0, 0];
      si.maxCount = 0;
      for (const seed of seeds) natural.set(seed, generateWorld(seed));
    } finally {
      sh.count = saved.count;
      si.maxCount = saved.maxCount;
    }
    let crossings = 0;
    for (const seed of seeds) {
      const w = world(seed);
      const w0 = natural.get(seed) as WorldData;
      expect(w0.reefs).toHaveLength(0);
      for (const route of w.boatRoutes)
        for (const p of route.points) {
          const y = heightAt(w.height, p.x, p.z);
          const y0 = heightAt(w0.height, p.x, p.z);
          if (y <= y0 + 0.25) continue; // the reef did not lift the seabed here
          crossings++;
          expect(
            y,
            `seed ${seed} ${route.kind} over a raised reef at (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`,
          ).toBeLessThanOrEqual(
            // TASK-503: where the natural seabed already lies above the gap floor the carve cannot
            // deepen it; a corner lifted to the floor may add < 0.5 u (seed 3630: a ferry by a
            // shelf, natural −6.67, sample −6.41)
            y0 > -REEFS.gap.depth
              ? Math.max(y0 + 0.5, -(REEFS.gap.depth - 0.5))
              : -(REEFS.gap.depth - 0.5),
          );
        }
    }
    console.info(`route samples over raised seabed (all in deep gaps), 12 seeds: ${crossings}`);
    expect(crossings).toBeGreaterThan(0);
  });

  it('open-sea query (TASK-489 whale hook): off reefs, deep, ≥ 20 u from every route', () => {
    const w = world(SEEDS[0]);
    for (const r of w.reefs) {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      expect(reefClearance(w.reefs, cx, cz)).toBeLessThan(0);
      expect(openSeaAt(w, cx, cz)).toBe(false);
    }
    const p = w.boatRoutes[0].points[0];
    expect(routeClearance(w.boatRoutes, p.x, p.z)).toBeLessThan(1e-6);
    expect(openSeaAt(w, p.x, p.z)).toBe(false);
    // the open sea well outside the archipelago
    const far = Math.max(...w.islands.map((i) => Math.hypot(i.cx, i.cz) + i.reach)) + 40;
    expect(openSeaAt(w, far, 0) || openSeaAt(w, -far, 0) || openSeaAt(w, 0, far)).toBe(true);
  });
});

describe('bluff coasts (TASK-390), 30 seeds', () => {
  const BLUFFED = (Object.keys(ARCHETYPES) as (keyof typeof ARCHETYPES)[]).filter(
    (a) => ARCHETYPES[a].bluff?.on,
  );

  /** Coast samples (shore SDF ≤ 1 u) with ground ≥ 4 u within 2 samples and 5 u of the shore. */
  function bluffShare(w: WorldData, isl: IslandData): number {
    const n = w.height.n;
    let coast = 0;
    let bluff = 0;
    // (a harbour's breakwater arm is new low coast, not the plateau's: TASK-537)
    const arm: { x: number; z: number }[] = [];
    for (let k = 0; isl.anchors[`harbourArm${k}`]; k++) arm.push(isl.anchors[`harbourArm${k}`]);
    for (let i = 2 * n; i < n * n - 2 * n; i++) {
      if (w.islandMap[i] !== isl.id + 1 || w.shoreSdf[i] > 1.01) continue;
      const x = w.height.originX + (i % n) * w.height.cellSize;
      const z = w.height.originZ + Math.floor(i / n) * w.height.cellSize;
      if (arm.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
      // (and the HQ harbour quay and its stubs: TASK-666 / TASK-674)
      if (marinaNear(isl, x, z)) continue;
      coast++;
      let top = 0;
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const j = i + dz * n + dx;
          if (w.shoreSdf[j] <= 5) top = Math.max(top, w.height.data[j]);
        }
      if (top >= 4) bluff++;
    }
    return bluff / coast;
  }

  it('hero and medium plateaus: ≥ 60 % bluff coast on average, faces ≤ ~65°, Zone.cliff', () => {
    expect(BLUFFED).toEqual([
      'hearthholm',
      'millbrook',
      'emberpeak',
      'palmlagoon',
      'mossgrove',
      'lonelypalm',
    ]);
    const share: Record<string, number[]> = {};
    for (const seed of SEEDS) {
      const w = world(seed);
      const n = w.height.n;
      for (const isl of w.islands) {
        if (!ARCHETYPES[isl.archetype].bluff?.on) continue;
        const ctx = `seed ${seed} ${isl.archetype}`;
        const s = bluffShare(w, isl);
        (share[isl.archetype] ??= []).push(s);
        expect(s, ctx).toBeGreaterThanOrEqual(0.5);
        // the face: grid slope of the first 6 u inland (central differences over 4 u)
        const slopes: number[] = [];
        let steep = 0;
        let cliff = 0;
        const d = w.height.data;
        for (let i = n; i < n * n - n; i++) {
          if (w.islandMap[i] !== isl.id + 1 || w.shoreSdf[i] > 6) continue;
          const g = Math.hypot(d[i + 1] - d[i - 1], d[i + n] - d[i - n]) / 4;
          slopes.push(g);
          const x = w.height.originX + (i % n) * w.height.cellSize;
          const z = w.height.originZ + Math.floor(i / n) * w.height.cellSize;
          if (g > 0.6 && d[i] > 1.5 && coveness(isl, w.windDir, x, z) < 0.5) {
            steep++;
            if (w.zone[i] === Zone.cliff) cliff++;
          }
        }
        slopes.sort((a, b) => a - b);
        const deg = (q: number): number =>
          Math.atan(slopes[Math.floor(slopes.length * q)]) * (180 / Math.PI);
        // the wall itself stays ≤ ~65°; the steepest 1 % are rim pads (lots, turbines) that the
        // planners flatten right up to the edge
        expect(deg(0.95), `${ctx} face p95 °`).toBeLessThanOrEqual(68);
        expect(deg(0.99), `${ctx} face p99 °`).toBeLessThanOrEqual(78);
        expect(cliff / steep, `${ctx} steep bluff faces that are Zone.cliff`).toBeGreaterThan(0.85);
        // docks stand on the cove's low ground, never on a wall top (TASK-511: 2.5 → 3; the grown
        // HQ's later pads raise the ferry pier root to 2.99 on seed 7312, walls are ≥ 5 u; TASK-674:
        // 3 → 3.5, the plaza beside the quay's pier root there relaxes the root to 3.26)
        for (const dk of w.docks.filter((x) => x.islandId === isl.id))
          expect(heightAt(w.height, dk.x, dk.z), `${ctx} dock root`).toBeLessThanOrEqual(3.5);
      }
    }
    for (const [a, v] of Object.entries(share)) {
      const mean = v.reduce((x, y) => x + y, 0) / v.length;
      console.info(
        `bluff coast ${a}: mean ${(mean * 100).toFixed(0)} %, min ${(Math.min(...v) * 100).toFixed(0)} %`,
      );
      expect(mean, a).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('peaks: Hearthholm 18–20 u, Millbrook 10–12 u, Mossgrove ≥ 21.5 u (was 19–21); QA plateau ≤ 10 u; Research summit ≥ 10 u', () => {
    for (const seed of SEEDS) {
      for (const isl of world(seed).islands) {
        const ctx = `seed ${seed} ${isl.archetype}`;
        if (isl.archetype === 'hearthholm') {
          expect(isl.peakY, ctx).toBeGreaterThanOrEqual(17);
          expect(isl.peakY, ctx).toBeLessThanOrEqual(20.5);
        }
        if (isl.archetype === 'millbrook') expect(isl.peakY, ctx).toBeGreaterThanOrEqual(9.5);
        if (isl.archetype === 'mossgrove') expect(isl.peakY, ctx).toBeGreaterThanOrEqual(21.5);
        if (isl.archetype === 'palmlagoon') expect(isl.peakY, ctx).toBeLessThanOrEqual(10);
        // TASK-402b: the Research summit plateau (bluff 4.2–4.8 u + the terraced hill)
        if (isl.archetype === 'lonelypalm') expect(isl.peakY, ctx).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('the content flag switches an island back: the TASK-390 bluffs off = the pre-M17b world', () => {
    // the Research campus hill (TASK-402b) keeps its bluff: it is the island's shape, not a coast option
    const saved = BLUFFED.filter((a) => a !== 'lonelypalm').map(
      (a) => ARCHETYPES[a].bluff as { on: boolean },
    );
    try {
      for (const b of saved) b.on = false;
      // hashes.world: the pre-TASK-390 world with the TASK-401 QA plateau profile, the
      // TASK-402b Research campus hill (seed 1001 layout moved 16.5 u), the TASK-403 Media Rock
      // and the TASK-405 Emberpeak shelves + Ember Works plan, the TASK-421 Coding Wind Gardens,
      // TASK-420 Harbour Guild, TASK-422 DevOps Ember Smiths and TASK-423 Marketing Carnival
      // placements, TASK-424 QA Inspectors, TASK-426 Research Star Academy and TASK-425 Design
      // Glass & Light, TASK-453c Marketing path-spares-slopes + Emberpeak steam-main slope cap,
      // TASK-461 snapped pipe legs + Star Academy fallbacks, re-pinned
      // TASK-471 (D-058): hub layout + islets, re-pinned; TASK-474 seamarks stage hash, re-pinned;
      // TASK-466 HQ Seven Gates + TASK-467 Design Glass Conservatory, re-pinned; TASK-480 QA quick
      // wins (slalom buoys, grandstand, palm rim rule; the rim walk needs a bluff), re-pinned;
      // TASK-482 DevOps quick wins (watch tower, pools, columns, switchback roads), re-pinned;
      // TASK-479 Coding quick wins, TASK-481 Marketing, TASK-483 Research quick wins, re-pinned;
      // TASK-484 Coding C18 rim boardwalk + benches, re-pinned; TASK-485 story-spot keep-out,
      // Beacon Rock stair flights, HQ streets to the waterline, bigger slalom buoys, re-pinned;
      // TASK-488 reef shoals + sills (routes detour, deep gaps, buoys off crossings), re-pinned;
      // TASK-490 skerry beacon towers (scatter), re-pinned; TASK-499 QA Proving Grounds (stunt yard + kit), TASK-501 crash track fixture + pad, re-pinned;
      // TASK-505 HQ yacht marina stage + fort keep-out + gate-reserved seamarks, re-pinned;
      // TASK-497 Coding Kite Hill (profile lift, hill kites, tunnel pad, fallbacks), re-pinned;
      // TASK-503 Emberpeak apron ring + growth anchors, re-pinned;
      // TASK-508 QA customs port (quay, arch, pontoons, dredged ship lane), re-pinned;
      // TASK-498 Coding wind tunnel + fan fixtures, re-pinned;
      // TASK-507 DevOps M25 placement (funicular + earthworks, cableway, lane, onsen town, geysers), re-pinned
      // TASK-511 HQ growth × 1.11 (Lonely Palm steps out 4,4 on 1001), re-pinned
      // TASK-509c DevOps M26 (lava bed + bridge, deck, kiln, obsidian, breakwater + route keep-out), re-pinned
      // TASK-516 Beacon Rock M27 anchors (reserved stack tops / station / spans, pool route keep-out), re-pinned
      // TASK-518 Beacon Rock M27 kit placed (two-track line, real footprints, M22 stack masts dropped), re-pinned
      // TASK-513 Emberpeak obsidian black-sand cove (notch carved + repainted, decor re-seated), re-pinned
      // TASK-524 Research summit crag + Star Stair / meridian / rim deck anchors, dish to the headland, re-pinned
      // TASK-526 Research M28 kit on the anchors (stair path + flights, lanterns, dial, decks, dish tiers), re-pinned
      // TASK-529 Research crag face lawn → cliff on the final ground, re-pinned
      // TASK-532 harbour skeleton + Research Tide-Lab / sunken-city anchors, re-pinned
      // TASK-534 Research harbour kit + sunken city placed, kiosk pads, sub path, re-pinned
      // TASK-544 Coding sites, TASK-545 the M33 kit on them, TASK-536 Marketing harbour + Carnival Pier, TASK-537 Colour Wharf, re-pinned
      // TASK-556 Carnival deck arch dropped, party pontoon further off and inshore, re-pinned
      // TASK-550 (D-139) arm rock to the waterline + armoured spur corner, wider sunken-city plaza, re-pinned
      // TASK-615 the Research campus keeps its bluff: its rim delta, lip knobs and wall-foot talus, re-pinned
      // TASK-661 the Marketing marina town, re-pinned
      // TASK-666 the marina town on HQ, Marketing's arm harbour again, re-pinned
      // TASK-674 + TASK-671: HQ's open crescent quay and the Marketing sea-top fun park, re-pinned
      // TASK-600 biome scatter (v2 vegetation / rock / boat defs), re-pinned
      // TASK-603 coast micro-landscapes (props stage only), re-pinned
      // TASK-682 / 684 / 685 coast siting fixes (props stage only), re-pinned
      // TASK-692 Coding groves, QA / Design palms (props stage only), re-pinned
      // TASK-695 fall sheets clear, ledge shrubs at the wall top (props stage only), re-pinned
      // TASK-696 Design palm spacing, Research cypress (props stage only), re-pinned
      // TASK-714 the hillside works and QA's smooth rim walk, re-pinned
      expect(generateWorld(1001).hashes.world).toBe('424166550a6872b2');
      expect(generateWorld(1).hashes.world).toBe('f9a43284af2c2547');
    } finally {
      for (const b of saved) b.on = true;
    }
  });
});
