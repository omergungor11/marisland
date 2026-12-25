import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateWorld } from '../../world/index.ts';
import { CHUNK_CELLS, CHUNKS_PER_SIDE } from '../../world/types.ts';
import { Scope } from '../../core/scope.ts';
import { TERRAIN_FACETS, TERRAIN_FX, TERRAIN_LOD } from '../../content/terrain.ts';
import { sampleSurface } from '../../shared/terrain-sample.ts';
import { createWorldTextures } from '../world-textures.ts';
import { buildTerrain, pickLevel, type TerrainView } from './terrain.ts';
import { createTerrainMaterial } from './terrain-material.ts';
import {
  buildChunkGeometry,
  facetRange,
  forcedSplit,
  freeSplitAnti,
  morphBands,
  morphWeight,
  quadSplits,
} from './terrain-mesh.ts';

const world = generateWorld(1001, { islands: 1 });
const isl = world.islands[0];
const h = world.height;
const SIZE = CHUNK_CELLS * h.cellSize;
const scope = new Scope('test');
const textures = createWorldTextures(world, scope);
const t0 = performance.now();
const terrain = buildTerrain(world, textures, 'medium', scope);
const buildMs = performance.now() - t0;

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const arr = (g: THREE.BufferGeometry, a: string): Float32Array =>
  g.getAttribute(a).array as Float32Array;
/** The chunk under the island centre. */
const home = terrain.chunks.find(
  (c) =>
    c.cx === Math.floor((isl.cx - h.originX) / SIZE) &&
    c.cz === Math.floor((isl.cz - h.originZ) / SIZE),
)!;
const L = TERRAIN_LOD;

/** Height of the indexed mesh `g` at (x, z) (triangle containing the point), morphed by `w`. */
function meshY(g: THREE.BufferGeometry, x: number, z: number, w: number): number {
  const pos = arr(g, 'position');
  const mor = arr(g, 'aMorph');
  const idx = g.index!.array;
  for (let t = 0; t < idx.length; t += 3) {
    const p = [idx[t], idx[t + 1], idx[t + 2]].map((v) => [
      pos[v * 3],
      pos[v * 3 + 1] + w * mor[v * 4],
      pos[v * 3 + 2],
    ]);
    const [a, b, c] = p;
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue; // skirt (vertical)
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }
  throw new Error(`no triangle at ${x},${z}`);
}

describe('terrain mesher (TASK-371)', () => {
  it('builds level 0 for every chunk with land, one merge per island', () => {
    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++)
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        if (world.chunkFlags[cz * CHUNKS_PER_SIDE + cx] & 1) {
          const c = terrain.chunks.find((k) => k.cx === cx && k.cz === cz);
          expect(c?.levels[0], `chunk ${cx},${cz}`).toBeTruthy();
        }
      }
    expect(terrain.chunks.length).toBeGreaterThan(0);
    expect(terrain.merges).toHaveLength(world.islands.length);
    expect(terrain.group.children.length).toBe(terrain.chunks.length + terrain.merges.length);
    console.info(
      `terrain: ${terrain.chunks.length} chunks, ${(terrain.bytes / 1e6).toFixed(2)} MB at boot, ${buildMs.toFixed(0)} ms`,
    );
  });

  it('geometry: indexed, finite, contract attributes only (no colour / AO: albedo texture)', () => {
    for (let level = 0; level < L.strides.length; level++) {
      const { geometry: g } = buildChunkGeometry(world, home.cx, home.cz, level, 15);
      expect(g.index).not.toBeNull();
      expect(Object.keys(g.attributes).sort()).toEqual(['aMorph', 'normal', 'position']);
      const pos = arr(g, 'position');
      const nor = arr(g, 'normal');
      for (let i = 0; i < pos.length; i++) {
        expect(Number.isFinite(pos[i])).toBe(true);
        expect(Number.isFinite(nor[i])).toBe(true);
      }
      g.dispose();
    }
  });

  it('vertices lie on the Catmull-Rom surface with its analytic normals', () => {
    const s = { y: 0, dydx: 0, dydz: 0 };
    for (let level = 0; level < L.strides.length; level++) {
      const { geometry: g } = buildChunkGeometry(world, home.cx, home.cz, level, 0);
      const pos = arr(g, 'position');
      const nor = arr(g, 'normal');
      for (let v = 0; v < pos.length / 3; v++) {
        sampleSurface(h, pos[v * 3], pos[v * 3 + 2], s);
        expect(pos[v * 3 + 1]).toBe(Math.fround(s.y));
        const l = Math.hypot(s.dydx, 1, s.dydz);
        expect(nor[v * 3 + 1]).toBeCloseTo(1 / l, 5);
        expect(nor[v * 3]).toBeCloseTo(-s.dydx / l, 5);
      }
      g.dispose();
    }
  });

  it('morph endpoints: fully morphed level k equals level k − 1 (positions and normals)', () => {
    for (let level = 1; level < L.strides.length; level++) {
      const { geometry: fine } = buildChunkGeometry(world, home.cx, home.cz, level, 0);
      const { geometry: coarse } = buildChunkGeometry(world, home.cx, home.cz, level - 1, 0);
      const pos = arr(fine, 'position');
      const mor = arr(fine, 'aMorph');
      const side = Math.round(SIZE / L.strides[level]) + 1;
      let maxErr = 0;
      for (let v = 0; v < side * side; v++) {
        const i = v % side;
        const j = Math.floor(v / side);
        expect(mor[v * 4 + 3]).toBe(level);
        if (!(i & 1) && !(j & 1)) expect(mor[v * 4]).toBe(0);
        // sample a subset (the triangle search is linear)
        if ((i * 7 + j * 3) % 11) continue;
        const y = pos[v * 3 + 1] + mor[v * 4];
        maxErr = Math.max(maxErr, Math.abs(y - meshY(coarse, pos[v * 3], pos[v * 3 + 2], 0)));
      }
      expect(maxErr).toBeLessThan(1e-4);
      // morphed normal of an edge-midpoint vertex = normalised mean of its two coarse vertices
      const cn = arr(coarse, 'normal');
      const cside = (side - 1) / 2 + 1;
      const v = 2 * side + 1; // i = 1, j = 2 → between coarse (0, 1) and (1, 1)
      const a = cside;
      const b = cside + 1;
      const n = [0, 1, 2].map((k) => cn[a * 3 + k] + cn[b * 3 + k]);
      const ln = Math.hypot(...n);
      expect(mor[v * 4 + 1]).toBeCloseTo(n[0] / ln, 5);
      expect(mor[v * 4 + 2]).toBeCloseTo(n[2] / ln, 5);
      fine.dispose();
      coarse.dispose();
    }
  });

  it('no cracks: shared edges match between equal levels and between level k and k − 1', () => {
    const right = terrain.chunks.find((c) => c.cx === home.cx + 1 && c.cz === home.cz)!;
    expect(right).toBeDefined();
    const x = h.originX + right.cx * SIZE;
    for (let level = 0; level < L.strides.length; level++) {
      const a = buildChunkGeometry(world, home.cx, home.cz, level, 0).geometry;
      const b = buildChunkGeometry(world, right.cx, right.cz, level, 0).geometry;
      const side = Math.round(SIZE / L.strides[level]) + 1;
      const pa = arr(a, 'position');
      const pb = arr(b, 'position');
      const ma = arr(a, 'aMorph');
      const mb = arr(b, 'aMorph');
      for (let j = 0; j < side; j++) {
        const va = j * side + side - 1;
        const vb = j * side;
        expect(pa[va * 3]).toBe(x);
        for (let k = 0; k < 3; k++) expect(pa[va * 3 + k]).toBe(pb[vb * 3 + k]);
        for (let k = 0; k < 4; k++) expect(ma[va * 4 + k]).toBe(mb[vb * 4 + k]);
      }
      if (level > 0) {
        // a level-(k−1) neighbour only exists once its box is ≥ band × (1 − h) away, where the
        // fine chunk's edge vertices are fully morphed onto the coarse edge
        const b0 = L.bands[level - 1] * (1 - L.hysteresis);
        expect(morphWeight(level, b0)).toBe(1);
        expect(pickLevel(b0 - 1e-3, level - 1, 3)).toBeGreaterThanOrEqual(level);
        const coarse = buildChunkGeometry(world, right.cx, right.cz, level - 1, 0).geometry;
        for (let j = 0; j < side; j++) {
          const va = j * side + side - 1;
          const y = pa[va * 3 + 1] + ma[va * 4];
          expect(Math.abs(y - meshY(coarse, x, pa[va * 3 + 2], 0))).toBeLessThan(1e-4);
        }
        coarse.dispose();
      }
      a.dispose();
      b.dispose();
    }
  });

  it('skirts hang >= 2 u below every skirted edge vertex', () => {
    for (let level = 0; level < L.strides.length; level++) {
      const { geometry: g, stats } = buildChunkGeometry(world, home.cx, home.cz, level, 15);
      const m = Math.round(SIZE / L.strides[level]);
      const side = m + 1;
      expect(stats.triangles).toBe(m * m * 2 + 4 * m * 2);
      const pos = arr(g, 'position');
      const top = [
        (k: number) => k,
        (k: number) => m * side + k,
        (k: number) => k * side,
        (k: number) => k * side + m,
      ];
      for (let e = 0; e < 4; e++)
        for (let k = 0; k < side; k++) {
          const v = top[e](k);
          const s = side * side + e * side + k;
          expect(pos[s * 3]).toBe(pos[v * 3]);
          // (float32 positions: a deck at 1.35 hangs its skirt 2 − 6e-8 u below)
          expect(pos[v * 3 + 1] - pos[s * 3 + 1]).toBeGreaterThanOrEqual(L.skirt - 1e-6);
        }
      expect(stats.minY).toBeLessThanOrEqual(Math.min(...pos.filter((_, i) => i % 3 === 1)));
      g.dispose();
    }
  });

  it('pickLevel: bands without history, hysteresis with it', () => {
    expect(pickLevel(500, -1, 3)).toBe(0);
    expect(pickLevel(299, -1, 3)).toBe(1);
    expect(pickLevel(119, -1, 3)).toBe(2);
    expect(pickLevel(10, -1, 3)).toBe(3);
    expect(pickLevel(10, -1, 2)).toBe(2);
    // within ±10 % of a band the current level holds
    expect(pickLevel(290, 0, 3)).toBe(0);
    expect(pickLevel(265, 0, 3)).toBe(1);
    expect(pickLevel(320, 1, 3)).toBe(1);
    expect(pickLevel(335, 1, 3)).toBe(0);
    expect(pickLevel(5, 0, 3)).toBe(3);
    // morph windows end where the finer level takes over
    morphBands()
      .slice(1)
      .forEach(([a, b], k) => {
        expect(b).toBeCloseTo(L.bands[k] * (1 - L.hysteresis), 6);
        expect(a).toBeLessThan(b);
      });
  });

  it('far camera: every island draws as one merged mesh, chunks hidden', () => {
    terrain.update(0, v3(isl.cx, 900, isl.cz + 600));
    expect(terrain.merges.every((g) => g.shown && g.mesh.visible)).toBe(true);
    expect(terrain.chunks.every((c) => c.shown === -1 && c.levels.every((m) => !m?.visible))).toBe(
      true,
    );
    const drawn = terrain.group.children.filter((o) => o.visible).length;
    expect(drawn).toBe(world.islands.length);
  });
});

/** True where quad (i, j) of a chunk geometry splits on the anti diagonal (x1,z0)–(x0,z1). */
function isAnti(g: THREE.BufferGeometry, m: number, i: number, j: number): boolean {
  const idx = g.index!.array;
  const q = (j * m + i) * 6;
  return idx[q + 2] === j * (m + 1) + i + 1; // third corner of the first triangle = b
}

/** Height of a chunk's surface grid at (x, z) through its own split, unmorphed (fast meshY). */
function gridY(
  g: THREE.BufferGeometry,
  level: number,
  x0: number,
  z0: number,
  x: number,
  z: number,
) {
  const s = L.strides[level];
  const m = Math.round(SIZE / s);
  const pos = arr(g, 'position');
  const i = Math.min(m - 1, Math.floor((x - x0) / s));
  const j = Math.min(m - 1, Math.floor((z - z0) / s));
  const fx = (x - x0) / s - i;
  const fz = (z - z0) / s - j;
  const y = (di: number, dj: number): number => pos[((j + dj) * (m + 1) + i + di) * 3 + 1];
  if (isAnti(g, m, i, j))
    return fx + fz <= 1
      ? y(0, 0) + fx * (y(1, 0) - y(0, 0)) + fz * (y(0, 1) - y(0, 0))
      : y(1, 1) + (1 - fx) * (y(0, 1) - y(1, 1)) + (1 - fz) * (y(1, 0) - y(1, 1));
  return fx >= fz
    ? y(0, 0) + fx * (y(1, 0) - y(0, 0)) + fz * (y(1, 1) - y(1, 0))
    : y(0, 0) + fz * (y(0, 1) - y(0, 0)) + fx * (y(1, 1) - y(0, 1));
}

describe('quad split (TASK-694)', () => {
  it('facetRange: no triangle of a quad within it is steep enough to facet (TASK-712)', () => {
    const r = facetRange();
    const ny = (dx: number, dz: number): number => 1 / Math.hypot(dx, 1, dz);
    // the steepest triangle a corner range r allows has both axis slopes at ± r
    expect(ny(r, r)).toBeGreaterThanOrEqual(TERRAIN_FACETS.ny[1]);
    expect(ny(r + 2e-4, r + 2e-4)).toBeLessThan(TERRAIN_FACETS.ny[1]); // and no slack
  });

  it('free split: the diagonal with the smaller height difference, main on ties / flat', () => {
    expect(freeSplitAnti(0, 0, 0, 0)).toBe(false);
    // crease along b–c: a low, e high → anti
    expect(freeSplitAnti(0, 5, 5, 10)).toBe(true);
    expect(freeSplitAnti(5, 0, 10, 5)).toBe(false);
    // within the bias the main diagonal holds
    expect(freeSplitAnti(0, 0, L.splitBias * 0.5, L.splitBias)).toBe(false);
  });

  it('forced split: fine quads on the parent diagonal follow it, the other two are free', () => {
    expect(forcedSplit(false, 0, 0)).toBe(false);
    expect(forcedSplit(false, 1, 1)).toBe(false);
    expect(forcedSplit(false, 1, 0)).toBeNull();
    expect(forcedSplit(true, 1, 0)).toBe(true);
    expect(forcedSplit(true, 0, 1)).toBe(true);
    expect(forcedSplit(true, 0, 0)).toBeNull();
  });

  it('an anti-diagonal wall foot splits along the wall at every level (synthetic)', () => {
    // a step wall along x + z = 16 (in level-2 cells), 9 × 9 grid (level 2 of a 8-quad chunk)
    const side = 17;
    const y = new Float64Array(side * side);
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) y[j * side + i] = i + j >= 16 ? 12 : 0;
    const sp = quadSplits(y, side, 2);
    expect(sp.map((s) => s.length)).toEqual([16, 64, 256]);
    // every quad the wall crosses (corners on both sides) takes the anti diagonal
    for (let l = 0; l <= 2; l++) {
      const st = 1 << (2 - l);
      const ml = 16 / st;
      for (let qj = 0; qj < ml; qj++)
        for (let qi = 0; qi < ml; qi++) {
          const v = (di: number, dj: number): number => y[(qj + dj) * st * side + (qi + di) * st];
          if (v(0, 0) !== v(1, 1)) expect(sp[l][qj * ml + qi], `l${l} ${qi},${qj}`).toBe(1);
        }
    }
  });

  it('seed 1001 cliffs use both splits; every level nests in the coarser one (whole chunk)', () => {
    // the home chunk and the most rugged chunk of the island (largest height range)
    const rugged = terrain.chunks
      .filter((c) => c.levels[0])
      .map((c) => {
        const { stats, geometry } = buildChunkGeometry(world, c.cx, c.cz, 1, 0);
        geometry.dispose();
        return { c, r: stats.maxY - stats.minY };
      })
      .sort((p, q) => q.r - p.r)[0].c;
    let antis = 0;
    for (const c of [home, rugged]) {
      const x0 = h.originX + c.cx * SIZE;
      const z0 = h.originZ + c.cz * SIZE;
      for (let level = 1; level < L.strides.length; level++) {
        const fine = buildChunkGeometry(world, c.cx, c.cz, level, 0).geometry;
        const coarse = buildChunkGeometry(world, c.cx, c.cz, level - 1, 0).geometry;
        const pos = arr(fine, 'position');
        const mor = arr(fine, 'aMorph');
        const idx = fine.index!.array;
        const m = Math.round(SIZE / L.strides[level]);
        for (let j = 0; j < m; j++)
          for (let i = 0; i < m; i++) antis += isAnti(fine, m, i, j) ? 1 : 0;
        // fully morphed, every fine triangle's vertices and centroid lie on the coarse mesh
        let maxErr = 0;
        for (let t = 0; t < idx.length; t += 3) {
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (let k = 0; k < 3; k++) {
            const v = idx[t + k];
            const x = pos[v * 3];
            const y = pos[v * 3 + 1] + mor[v * 4];
            const z = pos[v * 3 + 2];
            maxErr = Math.max(maxErr, Math.abs(y - gridY(coarse, level - 1, x0, z0, x, z)));
            cx += x / 3;
            cy += y / 3;
            cz += z / 3;
          }
          maxErr = Math.max(maxErr, Math.abs(cy - gridY(coarse, level - 1, x0, z0, cx, cz)));
        }
        expect(maxErr, `chunk ${c.cx},${c.cz} level ${level}`).toBeLessThan(1e-3);
        fine.dispose();
        coarse.dispose();
      }
    }
    expect(antis).toBeGreaterThan(0);
  });
});

/** Fresh terrain for one quality; `instant` mimics capture. */
function fresh(q: 'low' | 'medium' | 'high'): { t: TerrainView; s: Scope } {
  const s = new Scope(`t-${q}`);
  return { t: buildTerrain(world, createWorldTextures(world, s), q, s), s };
}

describe('distance LOD (TASK-371)', () => {
  const near = v3(isl.cx + 6, isl.peakY + 12, isl.cz + 10);

  it('picks the finest level near the camera per quality, ≤ 9 chunks at 0.5 u', () => {
    for (const [q, finest] of [
      ['low', 1],
      ['medium', 2],
      ['high', 3],
    ] as const) {
      const { t, s } = fresh(q);
      t.update(0, near);
      const shown = t.chunks.filter((c) => c.shown >= 0);
      expect(Math.max(...shown.map((c) => c.shown))).toBe(finest);
      expect(t.chunks.filter((c) => c.shown === 3).length).toBeLessThanOrEqual(L.finestMaxChunks);
      // first update is synchronous: every chunk draws the level it picked
      for (const c of t.chunks) if (c.shown >= 0) expect(c.shown).toBe(c.level);
      console.info(`${q} near: ${t.triangles} tris, ${(t.bytes / 1e6).toFixed(2)} MB`);
      s.dispose();
    }
  });

  it('interactive: ≤ 2 builds per frame, coarser cached level shown meanwhile; instant builds all', () => {
    const { t, s } = fresh('high');
    t.update(0, v3(isl.cx, 900, isl.cz + 600));
    const count = (): number => t.chunks.reduce((n, c) => n + c.levels.filter((m) => m).length, 0);
    let before = count();
    t.update(0, near);
    expect(count() - before).toBeLessThanOrEqual(L.buildsPerFrame);
    for (const c of t.chunks) if (c.shown >= 0) expect(c.shown).toBeLessThanOrEqual(c.level);
    let frames = 1;
    while (t.pending > 0 && frames < 500) {
      before = count();
      t.update(0, near);
      expect(count() - before).toBeLessThanOrEqual(L.buildsPerFrame);
      frames++;
    }
    expect(t.pending).toBe(0);
    for (const c of t.chunks) if (c.shown >= 0) expect(c.shown).toBe(c.level);
    s.dispose();
    const b = fresh('high');
    b.t.instant = true;
    b.t.update(0, v3(isl.cx, 900, isl.cz + 600));
    b.t.update(0, near);
    for (const c of b.t.chunks) if (c.shown >= 0) expect(c.shown).toBe(c.level);
    b.s.dispose();
  });

  it('LRU keeps fine levels within the cache caps; memory ≤ 25 MB on high over a fly-through', () => {
    const { t, s } = fresh('high');
    let maxBytes = 0;
    let maxTris = 0;
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      const r = isl.radius * 1.4;
      const cam = v3(isl.cx + r * Math.cos(a), 14, isl.cz + r * Math.sin(a));
      for (let f = 0; f < 6; f++) t.update(0, cam);
      for (let lv = 2; lv < L.strides.length; lv++)
        expect(t.chunks.filter((c) => c.levels[lv]).length).toBeLessThanOrEqual(L.cache[lv]);
      maxBytes = Math.max(maxBytes, t.bytes);
      maxTris = Math.max(maxTris, t.triangles);
    }
    console.info(`fly-through: max ${(maxBytes / 1e6).toFixed(2)} MB, max ${maxTris} tris`);
    expect(maxBytes).toBeLessThanOrEqual(25e6);
    expect(maxTris).toBeLessThanOrEqual(600_000);
    s.dispose();
  });

  it('TASK-705: a camera at rest stops building (prefetch never evicts and rebuilds in turn)', () => {
    for (const q of ['medium', 'high'] as const) {
      const { t, s } = fresh(q);
      t.update(0, v3(isl.cx, 900, isl.cz + 600));
      for (const cam of [
        v3(isl.cx, 40, isl.cz + 60),
        v3(isl.cx, 90, isl.cz + 160),
        v3(isl.cx + 40, 20, isl.cz),
      ]) {
        for (let f = 0; f < 60; f++) t.update(0, cam);
        const ids = (): number[] =>
          t.chunks.flatMap((c) => c.levels.map((m) => m?.geometry.id ?? 0));
        const before = ids();
        for (let f = 0; f < 5; f++) t.update(0, cam);
        expect(ids()).toEqual(before);
        expect(t.pending).toBe(0);
      }
      s.dispose();
    }
  });

  it('is deterministic: same camera → byte-identical buffers', () => {
    const a = fresh('high');
    const b = fresh('high');
    a.t.update(0, near);
    b.t.update(0, near);
    for (let k = 0; k < a.t.chunks.length; k++) {
      const ca = a.t.chunks[k];
      const cb = b.t.chunks[k];
      expect(cb.level).toBe(ca.level);
      ca.levels.forEach((m, lv) => {
        if (!m) return expect(cb.levels[lv]).toBeNull();
        for (const name of Object.keys(m.geometry.attributes))
          expect(Buffer.from(arr(cb.levels[lv]!.geometry, name).buffer)).toEqual(
            Buffer.from(arr(m.geometry, name).buffer),
          );
      });
    }
    a.s.dispose();
    b.s.dispose();
  }, 90_000); // two full high-quality builds: ~23 s on 2-core CI runners
});

describe('terrain shallow caustics (TASK-596)', () => {
  it('patch the underwater term: voronoi, 0–3 u deep, day-gated, compiled out on low', () => {
    const C = TERRAIN_FX.caustic;
    expect(C.depth[2]).toBeLessThanOrEqual(3);
    expect(C.depth[0]).toBeLessThan(C.depth[1]);
    const patch = (q: 'low' | 'medium'): THREE.WebGLProgramParametersWithUniforms => {
      const material = createTerrainMaterial(world, textures, q).material;
      const shader = {
        uniforms: {},
        defines: {},
        vertexShader: THREE.ShaderLib.lambert.vertexShader,
        fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
      } as unknown as THREE.WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      material.dispose();
      return shader;
    };
    const med = patch('medium');
    expect(med.fragmentShader).toContain('marVoroEdge(');
    expect(med.fragmentShader).toMatch(/marCk = [^;]*\(1\.0 - uNight\)/);
    expect(med.defines).toHaveProperty('MAR_CAUSTICS');
    // TASK-679: uneven cells + patch field, the patch folds to its mean with the far lift
    expect(med.fragmentShader).toMatch(/marCp = [^;]*marVNoise\(marCw\)/);
    expect(med.fragmentShader).toMatch(/marCpa = mix\(marCpa, [^;]*marCpx\)/);
    // TASK-686: the web folds to its mean by view footprint; per-edge width from the edge hash
    expect(C.view[0]).toBeLessThan(C.view[1]);
    expect(med.fragmentShader).toMatch(/marCst = mix\(marCst, [^;]*marCv\)/);
    expect(med.fragmentShader).toMatch(/vec3 e = marVoroEdge\(/);
    expect(patch('low').defines).not.toHaveProperty('MAR_CAUSTICS');
  });
});
