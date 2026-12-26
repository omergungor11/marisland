import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateWorld } from '../../world/index.ts';
import { applyEdit } from '../../world/edit.ts';
import type { WorldData } from '../../world/types.ts';
import { heightAt } from '../../world/types.ts';
import { createRng } from '../../core/rng.ts';
import { Scope } from '../../core/scope.ts';
import { SWELL } from '../../content/anim.ts';
import { WATER_BANDS } from '../../content/palette.ts';
import { SEABED_SKIP, WATER_SHADER } from '../../content/water.ts';
import { createWorldTextures } from '../world-textures.ts';
import { WATER_FRAG, waterDefines } from '../water/water.glsl.ts';
import {
  OPAQUE_BAND,
  SEABED_SKIP_GLSL,
  SEABED_SKIP_PARS_GLSL,
  underOpaqueWater,
} from './seabed-skip.ts';

/** Largest swell of any weather (content/weather.ts rain, ×1.4). */
const STORM = SWELL.amplitude * 1.4;

/** The SDF texture as the GPU samples it: bilinear over the half-float texels, clamped edges. */
function sampler(sdf: THREE.DataTexture, world: WorldData): (x: number, z: number) => number[] {
  const d = sdf.image.data as Uint16Array;
  const { n, originX, originZ, cellSize } = world.height;
  const extent = (n - 1) * cellSize;
  const at = (i: number, j: number, c: number): number =>
    THREE.DataUtils.fromHalfFloat(
      d[(Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))) * 2 + c],
    );
  return (x, z) => {
    // marGridUv → texel space
    const u = ((x - originX) / extent) * n - 0.5;
    const v = ((z - originZ) / extent) * n - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    return [0, 1].map(
      (c) =>
        (at(i, j, c) * (1 - a) + at(i + 1, j, c) * a) * (1 - b) +
        (at(i, j + 1, c) * (1 - a) + at(i + 1, j + 1, c) * a) * b,
    );
  };
}

/** The water shader's deep band weight is exactly 1 (its alpha too) for any value of its jitter. */
const waterOpaque = ([sdf, ring]: number[]): boolean =>
  (-sdf - WATER_SHADER.bandJitter) / Math.max(ring, 1) >=
  WATER_BANDS.midMax + 1.6 * WATER_SHADER.bandSoft;

interface Ray {
  /** Seabed point, camera. */
  q: THREE.Vector3;
  cam: THREE.Vector3;
}

/** Where the ray from the seabed to the camera is at height y. */
const rayAt = ({ q, cam }: Ray, y: number): [number, number] => {
  const t = (y - q.y) / (cam.y - q.y);
  return [q.x + (cam.x - q.x) * t, q.z + (cam.z - q.z) * t];
};

function skipped(r: Ray, tex: (x: number, z: number) => number[], swell: number, pixel: number) {
  const [sdf, ring] = tex(...rayAt(r, 0));
  const run = Math.hypot(r.cam.x - r.q.x, r.cam.z - r.q.z) / (r.cam.y - r.q.y);
  return r.q.y < -swell && underOpaqueWater(-sdf, ring, run, swell, pixel);
}

/** Steepest change of the banded shore distance between neighbouring texels, per u. */
function bandSlope(sdf: THREE.DataTexture, n: number, cell: number): number {
  const d = sdf.image.data as Uint16Array;
  const band = new Float32Array(n * n);
  const f = THREE.DataUtils.fromHalfFloat;
  for (let k = 0; k < n * n; k++) band[k] = -f(d[2 * k]) / Math.max(f(d[2 * k + 1]), 1);
  let max = 0;
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i;
      if (band[k] <= 0) continue;
      max = Math.max(max, Math.hypot(band[k + 1] - band[k], band[k + n] - band[k]) / cell);
    }
  return max;
}

/** Random rays over the archipelago: high, low and grazing cameras. */
function rays(world: WorldData, count: number): Ray[] {
  const rng = createRng(735);
  const half = ((world.height.n - 1) * world.height.cellSize) / 2;
  return Array.from({ length: count }, () => {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    const a = rng.range(0, Math.PI * 2);
    const dist = rng.range(0, 500);
    return {
      q: new THREE.Vector3(x, heightAt(world.height, x, z), z),
      cam: new THREE.Vector3(
        x + Math.cos(a) * dist,
        2 + 300 * rng.next() ** 3,
        z + Math.sin(a) * dist,
      ),
    };
  });
}

/** Every skipped ray meets opaque water at any height of the swell and one pixel around it. */
function expectHidden(world: WorldData, list: Ray[], tex: (x: number, z: number) => number[]) {
  let hidden = 0;
  let sea = 0;
  for (const r of list) {
    if (r.q.y >= -STORM) continue;
    sea++;
    for (const pixel of [0, 0.5, 3]) {
      if (!skipped(r, tex, STORM, pixel)) continue;
      if (pixel === 0) hidden++;
      for (const y of [-STORM, 0, STORM]) {
        const [x, z] = rayAt(r, y);
        for (const [dx, dz] of [
          [0, 0],
          [pixel, 0],
          [-pixel, 0],
          [0, pixel],
          [0, -pixel],
        ])
          if (!waterOpaque(tex(x + dx, z + dz)))
            throw new Error(`seed ${world.seed}: skipped seabed shows at ${x + dx}, ${z + dz}`);
      }
    }
  }
  return hidden / sea;
}

describe('seabed under opaque water (TASK-735)', () => {
  for (const seed of [1001, 42])
    it(`skips only where the water covers it, seed ${seed}`, () => {
      const world = generateWorld(seed);
      const scope = new Scope('t');
      const { sdf } = createWorldTextures(world, scope);
      const { n, cellSize } = world.height;
      expect(bandSlope(sdf, n, cellSize)).toBeLessThan(SEABED_SKIP.slope);
      const share = expectHidden(world, rays(world, 20000), sampler(sdf, world));
      expect(share).toBeGreaterThan(0.2); // the rule is worth having
      scope.dispose();
    });

  it('follows an edit: ground raised out of the deep sea shows, and so does its shelf', () => {
    const world = generateWorld(1001);
    const scope = new Scope('t');
    const textures = createWorldTextures(world, scope);
    const tex = sampler(textures.sdf, world);
    const list = rays(world, 20000);
    // the deepest skipped point well inside the grid
    const above = (r: Ray): Ray => ({ ...r, cam: new THREE.Vector3(r.q.x, 200, r.q.z) });
    const lim = ((world.height.n - 1) * world.height.cellSize) / 2 - 60;
    const spot = list
      .filter((r) => Math.max(Math.abs(r.q.x), Math.abs(r.q.z)) < lim)
      .filter((r) => skipped(above(r), tex, STORM, 0.5))
      .sort((a, b) => a.q.y - b.q.y)[0].q;
    const shelf = new THREE.Vector3(spot.x + 25, 0, spot.z);
    const ray = (x: number, z: number): Ray =>
      above({ q: new THREE.Vector3(x, heightAt(world.height, x, z), z), cam: spot });
    expect(skipped(ray(spot.x, spot.z), tex, STORM, 0.5)).toBe(true);
    expect(skipped(ray(shelf.x, shelf.z), tex, STORM, 0.5)).toBe(true);
    for (let k = 0; k < 40 && heightAt(world.height, spot.x, spot.z) < 2; k++) {
      const r = applyEdit(world, { k: 'raise', x: spot.x, z: spot.z, r: 14, s: 4 });
      expect(r.ok).toBe(true);
      textures.update(r.dirty);
    }
    expect(heightAt(world.height, spot.x, spot.z)).toBeGreaterThan(1);
    // the islet by its height, the seabed beside it by the live shore distance
    expect(skipped(ray(spot.x, spot.z), tex, STORM, 0.5)).toBe(false);
    expect(heightAt(world.height, shelf.x, shelf.z)).toBeLessThan(-STORM);
    expect(skipped(ray(shelf.x, shelf.z), tex, STORM, 0.5)).toBe(false);
    const { n, cellSize } = world.height;
    expect(bandSlope(textures.sdf, n, cellSize)).toBeLessThan(SEABED_SKIP.slope);
    expectHidden(world, rays(world, 20000), tex);
    scope.dispose();
  });

  it('is off for land, for the swell zone and for a camera in the water', () => {
    expect(underOpaqueWater(200, 1, 0, 0, 0)).toBe(true);
    expect(underOpaqueWater(OPAQUE_BAND, 1, 0, 0, 0)).toBe(false); // the jitter's margin
    expect(underOpaqueWater(-5, 1, 0, 0, 0)).toBe(false);
    expect(underOpaqueWater(60, 1, 1000, STORM, 0)).toBe(false); // grazing: the swell moves the crossing
    expect(SEABED_SKIP_PARS_GLSL).toContain(
      'if (p.y + 2.0 * fwidth(p.y) >= -uSwell.x || cameraPosition.y <= uSwell.x) return false;',
    );
    expect(SEABED_SKIP_GLSL).not.toContain('discard'); // the depth stays
  });

  it('matches the water shader: the deep band is what makes it opaque', () => {
    expect(OPAQUE_BAND).toBeCloseTo(WATER_BANDS.midMax + 1.6 * WATER_SHADER.bandSoft, 9);
    expect(WATER_FRAG).toContain(
      's3 = smoothstep(MAR_MID_MAX - MAR_BAND_SOFT * 1.6, MAR_MID_MAX + MAR_BAND_SOFT * 1.6, db);',
    );
    expect(WATER_FRAG).toContain('alpha = mix(alpha, 1.0, s3);');
    // nothing after it lowers the alpha
    const after = WATER_FRAG.slice(WATER_FRAG.indexOf('alpha = mix(alpha, 1.0, s3);') + 30);
    for (const line of after.match(/\balpha = [^;]*;/g) ?? [])
      expect(line).toMatch(/alpha = (mix\(alpha, 1\.0,|max\(alpha,)/);
    expect(waterDefines()).toContain('#define MAR_BAND_JITTER 0.8');
  });
});
