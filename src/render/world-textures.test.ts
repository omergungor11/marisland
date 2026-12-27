import { describe, expect, it } from 'vitest';
import { generateWorld } from '../world/index.ts';
import { WATER_BANDS } from '../content/palette.ts';
import { ZONE_COUNT } from '../world/types.ts';
import * as THREE from 'three';
import { Scope } from '../core/scope.ts';
import { bandScaleField, createWorldTextures, reefMask, ringScaleField } from './world-textures.ts';
import { buildAlbedoGrid, PALETTE_TEXELS } from './terrain/terrain-colors.ts';

describe('leeward ring-scale field (D3)', () => {
  const world = generateWorld(1001);
  const n = world.height.n;
  const ring = ringScaleField(world);

  it('stays within 1 … leewardRingScale', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of ring) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(hi).toBeLessThanOrEqual(WATER_BANDS.leewardRingScale + 1e-6);
    expect(hi - lo).toBeGreaterThan(0.2); // leeward rings really are wider
  });

  it('is smooth over the water: no seam jumps between neighbouring samples', () => {
    // an unblurred seam steps by up to leewardRingScale − 1 = 0.5 between samples; the blurred
    // field only turns gently (around small islets ≈ 0.03 per 2 u: the contour d / scale moves
    // < 0.5 u at the shallow edge — under the ±1.5 u band softness). Land is never banded.
    let maxStep = 0;
    for (let z = 0; z < n - 1; z++)
      for (let x = 0; x < n - 1; x++) {
        const i = z * n + x;
        if (world.shoreSdf[i] > 0 || world.shoreSdf[i] < -80) continue;
        maxStep = Math.max(
          maxStep,
          Math.abs(ring[i + 1] - ring[i]),
          Math.abs(ring[i + n] - ring[i]),
        );
      }
    expect(maxStep).toBeLessThan(0.05);
  });

  it('is deterministic', () => {
    expect(ringScaleField(world)).toEqual(ring);
  });
});

describe('open-sea band scale (TASK-711)', () => {
  const n = 129;
  const cell = 2;
  const whole = { x: 0, y: 0, w: n, h: n };
  const ring = new Float32Array(n * n).fill(1);
  /** Signed distance (u, land > 0) to the union of discs given in cells: a hard minimum. */
  const discs = (list: readonly (readonly [number, number, number])[]): Float32Array => {
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        out[j * n + i] = cell * Math.max(...list.map(([x, y, r]) => r - Math.hypot(i - x, j - y)));
    return out;
  };
  /** Banded distance (what the shader thresholds) from a scale field. */
  const banded = (sdf: Float32Array, scale: Float32Array): Float32Array =>
    sdf.map((v, i) => -v / scale[i]);
  /** Largest second difference along x or y where the banded distance is near the deep edge. */
  const crease = (db: Float32Array): number => {
    let m = 0;
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const k = j * n + i;
        if (Math.abs(db[k] - WATER_BANDS.midMax) > 6) continue;
        m = Math.max(
          m,
          Math.abs(db[k - 1] + db[k + 1] - 2 * db[k]),
          Math.abs(db[k - n] + db[k + n] - 2 * db[k]),
        );
      }
    return m;
  };

  it('keeps the rings of a coast that meets no other', () => {
    const sdf = discs([[64, 64, 25]]);
    const db = banded(sdf, bandScaleField(sdf, ring, n, cell, whole));
    for (let i = 0; i < n * n; i++)
      if (-sdf[i] < WATER_BANDS.midMax + 3) expect(Math.abs(db[i] + sdf[i])).toBeLessThan(0.05);
  });

  it('melts the crease where three mid rings meet, and leaves the shallow ring alone', () => {
    const sdf = discs([
      [34, 40, 20],
      [96, 40, 20],
      [65, 94, 20],
    ]);
    const scale = bandScaleField(sdf, ring, n, cell, whole);
    expect(crease(banded(sdf, ring))).toBeGreaterThan(1.5);
    expect(crease(banded(sdf, scale))).toBeLessThan(0.4);
    for (let i = 0; i < n * n; i++) {
      expect(scale[i]).toBeGreaterThanOrEqual(1);
      if (-sdf[i] < WATER_BANDS.shallowMax + 2) expect(scale[i]).toBe(1);
    }
  });

  it('a local rect equals the full field', () => {
    const sdf = discs([
      [34, 40, 20],
      [96, 40, 20],
    ]);
    const full = bandScaleField(sdf, ring, n, cell, whole);
    const r = { x: 50, y: 20, w: 30, h: 40 };
    const part = bandScaleField(sdf, ring, n, cell, r);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++)
        expect(part[y * r.w + x]).toBeCloseTo(full[(r.y + y) * n + r.x + x], 4);
  });
});

describe('reef tint mask (TASK-711)', () => {
  it('rounds a shoal the boat gaps cut square, keeping its middle and its size', () => {
    const world = generateWorld(1001, { islands: 1 });
    const n = world.height.n;
    world.reefWeight = new Uint8Array(n * n);
    // a 24 × 24 u square of raised seabed in a grid corner
    const [a, b] = [20, 31];
    for (let j = a; j <= b; j++)
      for (let i = a; i <= b; i++) {
        world.reefWeight[j * n + i] = 255;
        world.height.data[j * n + i] = -3;
      }
    const m = reefMask(world);
    const mid = (a + b + 1) >> 1;
    expect(m[mid * n + mid]).toBe(255);
    expect(m[mid * n + a]).toBeGreaterThan(110); // the edge stays about where it was …
    expect(m[mid * n + a - 3]).toBeLessThan(40);
    expect(m[a * n + a]).toBeLessThan(40); // … the corner is gone
  });
});

describe('terrain albedo / palette textures (TASK-372)', () => {
  it('builds albedo (sRGB) + palette and refreshes the albedo over colorRect after an edit', () => {
    const world = generateWorld(1001);
    const n = world.height.n;
    const scope = new Scope('test');
    const t = createWorldTextures(world, scope, null);
    expect(t.albedo!.colorSpace).toBe(THREE.SRGBColorSpace);
    // ZONE_COUNT zones × PALETTE_TEXELS (TASK-391 wall colour, TASK-613 4 strata tones, TASK-716 pad edge; 23 zones since
    // the TASK-466 street zones)
    expect(t.palette!.image.width).toBe(ZONE_COUNT * PALETTE_TEXELS);
    // raise a land patch: heights (and so AO / ramps) change around it
    let hit = -1;
    for (let k = 0; k < n * n && hit < 0; k++) if (world.height.data[k] > 2) hit = k;
    const ci = hit % n;
    const cj = Math.floor(hit / n);
    for (let j = cj - 2; j <= cj + 2; j++)
      for (let i = ci - 2; i <= ci + 2; i++) world.height.data[j * n + i] += 1.5;
    const stats = t.update({
      chunks: [],
      minI: ci - 2,
      maxI: ci + 2,
      minJ: cj - 2,
      maxJ: cj + 2,
      props: [],
      sdf: false,
    });
    expect(stats.albedo).toBe('full'); // no renderer: falls back to a full upload
    expect(stats.colorRect).not.toBeNull();
    // the texture data now equals a fresh build of the edited world
    expect(t.albedo!.image.data).toEqual(buildAlbedoGrid(world).rgba);
    scope.dispose();
  });
});
