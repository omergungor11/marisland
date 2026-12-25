import * as THREE from 'three';
import type { Scope } from '../core/scope.ts';
import { runSteps, type Steps } from '../core/steps.ts';
import type { WorldData } from '../world/types.ts';
import { Zone } from '../world/types.ts';
import type { DirtyRegion } from '../world/edit-types.ts';
import { edtNearest } from '../world/gen/coast.ts';
import { leewardness } from '../world/gen/heightfield.ts';
import { WATER_BANDS } from '../content/palette.ts';
import { WATER_SHADER } from '../content/water.ts';
import { EDIT_RENDER } from '../content/edit.ts';
import { TERRAIN_AO } from '../content/terrain.ts';
import { GROUND_SMOOTH } from '../content/ground.ts';
import { ZONE_COUNT } from '../world/types.ts';
import {
  PALETTE_ROWS,
  PALETTE_TEXELS,
  TOP_REACH,
  albedoGridSteps,
  buildGroundPalette,
  fillAlbedoGrid,
  zoneTexel,
} from './terrain/terrain-colors.ts';
import { createGroundDetailTexture, type MipUploadRenderer } from './terrain/ground-detail.ts';
import {
  DirtyRect,
  rectFromBounds,
  uploadTextureRect,
  type SubImageRenderer,
  type TexRect,
  type UploadKind,
} from './gl-subimage.ts';

/**
 * Leeward ring scale per grid sample (D3), 1 … WATER_BANDS.leewardRingScale: the owning island
 * is the one with the nearest coast (exact feature transform, like the shelf heights), its
 * leewardness is the worldgen shelf's (`leewardness`, so the colour rings follow the seabed
 * shelf), and the field is box-blurred (3 separable passes ≈ gaussian) so where two islands'
 * shelves meet — or across a bay's medial axis — the scale blends instead of jumping.
 *
 * Before, the water shader derived the scale per pixel from the SDF gradient direction, which
 * flips across those seams (Voronoi edges between islands, medial axes of bays) and is piecewise
 * constant per bilinear texel: the band contours (d / scale) jumped by up to 50 % along straight
 * seam lines and stair-stepped along texel edges.
 */
export function ringScaleField(world: WorldData): Float32Array {
  const n = world.height.n;
  return blurRing(ringScaleRaw(world, landMask(world)), n, n, blurRadius(world.height.cellSize));
}

/**
 * Harbour calm mask (M31 TASK-534): the lagoon water on the coast side of a breakwater arm (and the
 * HQ quay's berth strip, `marinaCalm`), a strength 0..255 that pulls the SDF texture's ring channel toward 0
 * (the ring scale is ≥ 1 and the shader clamps it, so the bands don't change). The water shader quiets its shore foam there: the lap lines and bands of
 * both shores of a 6 u lagoon crossed the sunken city as white rings.
 */
export function harbourCalmMask(world: WorldData): Uint8Array {
  const h = world.height;
  const n = h.n;
  const out = new Uint8Array(n * n);
  for (const isl of world.islands) {
    const arm: { x: number; z: number }[] = [];
    for (let k = 0; isl.anchors[`harbourArm${k}`]; k++) arm.push(isl.anchors[`harbourArm${k}`]);
    // (the HQ quay's arm is its light's stub jetty in an open bay: the berth strip calms instead)
    if (arm.length < 3 || isl.anchors.marinaQuay1) continue;
    const R = WATER_SHADER.harbourCalm.reach;
    const xs = arm.map((p) => p.x);
    const zs = arm.map((p) => p.z);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - R - h.originX) / h.cellSize));
    const i1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + R - h.originX) / h.cellSize));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) - R - h.originZ) / h.cellSize));
    const j1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + R - h.originZ) / h.cellSize));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * n + i;
        if (world.zone[c] !== Zone.lagoon) continue;
        const x = h.originX + i * h.cellSize;
        const z = h.originZ + j * h.cellSize;
        let best = 0;
        let bd = Infinity;
        for (let k = 0; k < arm.length; k++) {
          const d = (arm[k].x - x) ** 2 + (arm[k].z - z) ** 2;
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        // past the tip, or on the seaward side (the crest's island side = toward the island centre)
        if (best === 0 || bd > R * R) continue;
        const a = arm[best];
        const q = arm[best - 1];
        const nx = -(a.z - q.z);
        const nz = a.x - q.x;
        const side = (isl.cx - a.x) * nx + (isl.cz - a.z) * nz;
        if (((x - a.x) * nx + (z - a.z) * nz) * side > 0) out[c] = 255;
      }
  }
  marinaCalm(world, out);
  return out;
}

/**
 * HQ harbour quay (TASK-664; open crescent TASK-675, D-173): the berth strip along the quay. Every
 * lagoon cell on the water side of the `marinaQuay*` centre line is calm out to `across[0]` u from
 * the water edge (centre + `marinaQuaySize.x / 2`), fading to 0 by `across[1]`, and the strip fades
 * out toward the bay's mouth over `ends[0]` → `ends[1]` u of quay from either end (strength
 * 255 → 0, max with the arm's). The open bay water keeps its shore rings.
 */
function marinaCalm(world: WorldData, out: Uint8Array): void {
  const h = world.height;
  const n = h.n;
  const F = WATER_SHADER.harbourCalm.marinaBerth;
  const ss = (e0: number, e1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (const isl of world.islands) {
    const A = isl.anchors;
    if (!A.marinaQuay1 || !A.marinaQuaySize) continue;
    const q: { x: number; z: number }[] = [];
    for (let k = 0; A[`marinaQuay${k}`]; k++) q.push(A[`marinaQuay${k}`]);
    const cum = [0];
    for (let k = 1; k < q.length; k++)
      cum.push(cum[k - 1] + Math.hypot(q[k].x - q[k - 1].x, q[k].z - q[k - 1].z));
    const total = cum[q.length - 1];
    const W2 = A.marinaQuaySize.x / 2;
    const R = W2 + F.across[1];
    const xs = q.map((p) => p.x);
    const zs = q.map((p) => p.z);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - R - h.originX) / h.cellSize));
    const i1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + R - h.originX) / h.cellSize));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) - R - h.originZ) / h.cellSize));
    const j1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + R - h.originZ) / h.cellSize));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * n + i;
        if (world.zone[c] !== Zone.lagoon) continue;
        const x = h.originX + i * h.cellSize;
        const z = h.originZ + j * h.cellSize;
        // nearest segment of the centre line: offset toward the water (normal = tangent + 90°), arc
        let bd = Infinity;
        let off = 0;
        let s = 0;
        for (let k = 0; k + 1 < q.length; k++) {
          const ax = q[k + 1].x - q[k].x;
          const az = q[k + 1].z - q[k].z;
          const l2 = Math.max(ax * ax + az * az, 1e-9);
          const t = Math.min(1, Math.max(0, ((x - q[k].x) * ax + (z - q[k].z) * az) / l2));
          const dx = x - q[k].x - ax * t;
          const dz = z - q[k].z - az * t;
          const d = dx * dx + dz * dz;
          if (d >= bd) continue;
          bd = d;
          const l = Math.sqrt(l2);
          off = (ax * (z - q[k].z) - az * (x - q[k].x)) / l;
          s = cum[k] + t * l;
        }
        if (off <= W2 || off > R) continue;
        const v =
          (1 - ss(F.across[0], F.across[1], off - W2)) *
          ss(F.ends[0], F.ends[1], Math.min(s, total - s));
        const b = Math.round(255 * v);
        if (b > out[c]) out[c] = b;
      }
  }
}

/** Ring channel value of a sample: the ring scale, pulled to 0 by the calm strength (0..255). */
const calmRing = (ring: number, calm: number): number => ring * (1 - calm / 255);

/** 1 where `shoreSdf > 0` (the coast mask the ring field's nearest-coast search uses). */
export function landMask(world: WorldData): Uint8Array {
  const n = world.height.n;
  const land = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) land[i] = world.shoreSdf[i] > 0 ? 1 : 0;
  return land;
}

/** Unblurred ring scale: 1 + k · leewardness of the island owning the nearest coast. */
export function ringScaleRaw(world: WorldData, land: Uint8Array): Float32Array {
  const n = world.height.n;
  const near = edtNearest(land, n, n, 1).nearest;
  const out = new Float32Array(n * n).fill(1);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix;
      out[i] = rawAt(world, land[i] === 1 ? i : near[i], ix, iz);
    }
  }
  return out;
}

function rawAt(world: WorldData, owner: number, ix: number, iz: number): number {
  const id = owner >= 0 ? world.islandMap[owner] : 0;
  const isl = id > 0 ? world.islands[id - 1] : undefined;
  if (!isl) return 1;
  const h = world.height;
  return (
    1 +
    (WATER_BANDS.leewardRingScale - 1) *
      leewardness(isl, world.windDir, h.originX + ix * h.cellSize, h.originZ + iz * h.cellSize)
  );
}

/** Box radius in cells of a blur given in u. */
const blurCells = (u: number, cell: number): number => Math.max(1, Math.round(u / cell));
const blurRadius = (cell: number): number => blurCells(WATER_SHADER.ringScaleBlur, cell);

/** 3 × (rows, columns) box blur of a `w`×`h` field (clamped edges); returns a new array. */
function blurRing(raw: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = raw.slice();
  const tmp = new Float32Array(w * h);
  for (let pass = 0; pass < 3; pass++) {
    boxBlur(out, tmp, w, h, r, 1, w); // rows
    boxBlur(tmp, out, h, w, r, w, 1); // columns
  }
  return out;
}

/**
 * 1-D box blur of `count` lines of `len` samples (clamped edges): `step` along a line, `stride`
 * between lines.
 */
function boxBlur(
  src: Float32Array,
  dst: Float32Array,
  len: number,
  count: number,
  r: number,
  step: number,
  stride: number,
): void {
  const w = 1 / (2 * r + 1);
  for (let l = 0; l < count; l++) {
    const base = l * stride;
    let acc = 0;
    for (let t = -r; t <= r; t++) acc += src[base + Math.min(len - 1, Math.max(0, t)) * step];
    for (let t = 0; t < len; t++) {
      dst[base + t * step] = acc * w;
      const add = Math.min(len - 1, t + r + 1);
      const sub = Math.max(0, t - r);
      acc += src[base + add * step] - src[base + sub * step];
    }
  }
}

const sstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Band scale over the texels of `rect` (TASK-711): the ring scale, raised where the mid rings of
 * neighbouring coasts meet so that `distance / scale` (the shader's banded distance) has no crease
 * there (WATER_SHADER.bandSmooth). The shader needs no extra read or program for it. Reads `sdf`
 * and `ring` within `bandPad` cells of the rect, so a local update equals a full one.
 */
export function bandScaleField(
  sdf: Float32Array,
  ring: Float32Array,
  n: number,
  cell: number,
  rect: TexRect,
): Float32Array {
  const S = WATER_SHADER.bandSmooth;
  const C = rectFromBounds(
    rect.x,
    rect.x + rect.w - 1,
    rect.y,
    rect.y + rect.h - 1,
    n,
    bandPad(cell),
  )!;
  const db = new Float32Array(C.w * C.h);
  for (let y = 0; y < C.h; y++)
    for (let x = 0; x < C.w; x++) {
      const k = (C.y + y) * n + C.x + x;
      db[y * C.w + x] = -clampSdf(sdf[k]) / ring[k];
    }
  const soft = blurRing(db, C.w, C.h, blurCells(S.blur, cell));
  const out = new Float32Array(rect.w * rect.h);
  for (let y = 0; y < rect.h; y++)
    for (let x = 0; x < rect.w; x++) {
      const c = (rect.y - C.y + y) * C.w + rect.x - C.x + x;
      const v = db[c];
      const r = ring[(rect.y + y) * n + rect.x + x];
      const over = v - soft[c];
      // convex coasts blur upward (over < 0): the ring keeps its width; and `from` is the floor, so
      // a narrow strait never turns shallow
      const cut = over > 0 ? ((over * over) / (over + S.knee)) * sstep(S.from, S.to, v) : 0;
      out[y * rect.w + x] = cut > 0 ? (r * v) / Math.max(v - cut, S.from) : r;
    }
  return out;
}

/** How far (cells) the band scale of a texel reads the distance / ring fields. */
const bandPad = (cell: number): number => 3 * blurCells(WATER_SHADER.bandSmooth.blur, cell);

/**
 * Reef tint mask (TASK-711): footprint × depth fade, blurred and re-edged so the straight cuts of
 * the boat gaps read as a rounded shoal of about the same size (WATER_SHADER.reef.round).
 */
export function reefMask(world: WorldData): Uint8Array {
  const { n, cellSize, data } = world.height;
  const R = WATER_SHADER.reef;
  const raw = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const w = world.reefWeight[i];
    if (w > 0) raw[i] = (w / 255) * (1 - sstep(R.depth[0], R.depth[1], -data[i]));
  }
  const soft = blurRing(raw, n, n, blurCells(R.round.blur, cellSize));
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++)
    out[i] = Math.round(255 * sstep(R.round.edge[0], R.round.edge[1], soft[i]));
  return out;
}

/** CPU caches behind the ring-scale channel (kept for local updates after edits). */
export interface RingCache {
  land: Uint8Array;
  raw: Float32Array;
  ring: Float32Array;
}

export function createRingCache(world: WorldData): RingCache {
  const n = world.height.n;
  const land = landMask(world);
  const raw = ringScaleRaw(world, land);
  return { land, raw, ring: blurRing(raw, n, n, blurRadius(world.height.cellSize)) };
}

/**
 * Local ring-scale update after an edit (TASK-211). Scans the cells around the dirty bounds for
 * coast-mask flips; with none, the field is unchanged (the owner of the nearest coast is all it
 * depends on). Otherwise the raw scale is re-derived within `ringPad` cells of the flips using a
 * nearest-coast search over a window `ringSearch` cells larger — exact wherever the nearest
 * coast lies inside that window (cells further out keep their value; they are ≥ 64 u from any
 * coast, beyond the visible bands) — and the blur is recomputed exactly over the affected rect
 * (3·r margin each way). Returns the texel rect whose ring value may have changed.
 */
export function updateRingRegion(
  world: WorldData,
  cache: RingCache,
  i0: number,
  i1: number,
  j0: number,
  j1: number,
): TexRect | null {
  const h = world.height;
  const n = h.n;
  // 1. coast-mask flips
  const flips = new DirtyRect();
  for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++)
    for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const k = j * n + i;
      flips.set(cache.land, k, world.shoreSdf[k] > 0 ? 1 : 0, i, j);
    }
  const f = flips.rect;
  if (!f) return null;
  // 2. raw scale within W = flips + ringPad from a nearest-coast search over W' = W + ringSearch
  const W = rectFromBounds(f.x, f.x + f.w - 1, f.y, f.y + f.h - 1, n, EDIT_RENDER.ringPad)!;
  const S = rectFromBounds(W.x, W.x + W.w - 1, W.y, W.y + W.h - 1, n, EDIT_RENDER.ringSearch)!;
  const sub = new Uint8Array(S.w * S.h);
  for (let y = 0; y < S.h; y++)
    sub.set(cache.land.subarray((S.y + y) * n + S.x, (S.y + y) * n + S.x + S.w), y * S.w);
  const { dist, nearest } = edtNearest(sub, S.w, S.h, 1);
  // distance (cells) from a W cell to each window side that is not the grid edge
  const left = S.x > 0 ? S.x : -Infinity;
  const top = S.y > 0 ? S.y : -Infinity;
  const right = S.x + S.w - 1 < n - 1 ? S.x + S.w - 1 : Infinity;
  const bottom = S.y + S.h - 1 < n - 1 ? S.y + S.h - 1 : Infinity;
  for (let j = W.y; j < W.y + W.h; j++) {
    for (let i = W.x; i < W.x + W.w; i++) {
      const k = j * n + i;
      const sk = (j - S.y) * S.w + (i - S.x);
      let owner: number;
      if (cache.land[k] === 1) owner = k;
      else {
        const near = nearest[sk];
        const reach = Math.min(i - left, right - i, j - top, bottom - j);
        if (near < 0 || dist[sk] > reach) continue; // nearest coast may lie outside: keep
        owner = (S.y + Math.floor(near / S.w)) * n + S.x + (near % S.w);
      }
      cache.raw[k] = rawAt(world, owner, i, j);
    }
  }
  // 3. exact blur over B = W + 3r, computed on B + 3r (clamped like the full field at grid edges)
  const r3 = 3 * blurRadius(h.cellSize);
  const B = rectFromBounds(W.x, W.x + W.w - 1, W.y, W.y + W.h - 1, n, r3)!;
  const C = rectFromBounds(B.x, B.x + B.w - 1, B.y, B.y + B.h - 1, n, r3)!;
  const win = new Float32Array(C.w * C.h);
  for (let y = 0; y < C.h; y++)
    win.set(cache.raw.subarray((C.y + y) * n + C.x, (C.y + y) * n + C.x + C.w), y * C.w);
  const blurred = blurRing(win, C.w, C.h, blurRadius(h.cellSize));
  for (let j = B.y; j < B.y + B.h; j++)
    for (let i = B.x; i < B.x + B.w; i++)
      cache.ring[j * n + i] = blurred[(j - C.y) * C.w + (i - C.x)];
  return B;
}

/**
 * GPU copies of the world grids (ARCHITECTURE §3): height as R16F, shore SDF as RG16F
 * (R = signed shore distance, G = band scale, `bandScaleField`; filterable in WebGL2
 * core, works under SwiftShader), zones as R8. Shared by
 * terrain (caustics/wet sand), water (depth ramp, foam) and clouds (shadow mask).
 * UV mapping: u = (x − originX) / (n − 1) / cellSize, v likewise for z.
 */
export interface WorldTextures {
  height: THREE.DataTexture;
  /** R = signed shore distance (u), G = band scale (water bands). */
  sdf: THREE.DataTexture;
  zone: THREE.DataTexture;
  /**
   * Reef mask (TASK-488): R8 per sample, `reefMask` (how far a reef shoal / sill raised the
   * seabed, corners rounded). Static: the water shader fades it by the live depth, so an edit
   * that digs a reef out loses the tint. Optional only so older test fakes still type-check.
   */
  reef?: THREE.DataTexture;
  /**
   * Terrain albedo (TASK-372; `albedo` / `palette` / `groundDetail` are always set by
   * `createWorldTextures` — optional only so older test fakes still type-check; the terrain
   * material requires them): RGBA8 sRGB per sample, linear filtering; A = island id
   * (`terrain-colors.ts` `buildAlbedoGrid`). Refreshed over `colorRect` after edits.
   */
  albedo?: THREE.DataTexture;
  /** Ground palette: 16 zones × 4 texels wide, 8 rows (island id); `buildGroundPalette`. */
  palette?: THREE.DataTexture;
  /**
   * Ground detail layers (`ground-detail.ts`), created on first call (medium / high terrain only)
   * and owned by the world scope; the CPU bytes are shared by every world.
   */
  groundDetail?(): THREE.DataArrayTexture;
  /** Uniform-ready mapping: xy = origin, z = 1 / world extent (n−1)·cellSize. */
  uGridMap: { value: THREE.Vector3 };
  /**
   * Re-upload after a Phase 2 edit (TASK-211). With a region: only texels that changed inside
   * the dirty bounds (+ `sdfScanPad` for SDF / zones when `region.sdf`) are rewritten and sent
   * with `texSubImage2D` (fallback: full upload). Without: everything, full upload.
   */
  update(region?: DirtyRegion): TextureUpdateStats;
  /**
   * TASK-213 first-edit prewarm: run the ring-scale re-derivation (coast flip → nearest-coast
   * EDT window → blur) around sample (i, j) on scratch copies of the CPU caches. Nothing the
   * textures or later edits read is written.
   */
  prewarm(i: number, j: number): void;
}

export interface TextureUpdateStats {
  height: UploadKind;
  sdf: UploadKind;
  zone: UploadKind;
  /** Albedo texels re-derived over `colorRect` (optional for fakes that predate TASK-372). */
  albedo?: UploadKind;
  /** Texel rects written (null = unchanged). `sdfRect` covers both channels. */
  heightRect: TexRect | null;
  sdfRect: TexRect | null;
  zoneRect: TexRect | null;
  /** Time spent in the GL sub-image calls (the rest of `update` is CPU work). */
  uploadMs: number;
  /** Samples whose float height changed (a change below half-float precision still moves the mesh). */
  geometryRect: TexRect | null;
  /**
   * Grid samples whose terrain colour inputs changed (TASK-211): heights ± the AO / slope
   * reach, zones, and shore distance on wet sand (the only zone whose colour reads the SDF).
   */
  colorRect: TexRect | null;
}

/** Samples away from a height change whose terrain colour can change (AO horizon, crease). */
export const COLOR_REACH = TERRAIN_AO.steps * TERRAIN_AO.stepCells;

const clampSdf = (v: number): number => Math.max(-200, Math.min(200, v));

export const createWorldTextures = (
  world: WorldData,
  scope: Scope,
  renderer: SubImageRenderer | null = null,
): WorldTextures => runSteps(worldTextureSteps(world, scope, renderer));

export function* worldTextureSteps(
  world: WorldData,
  scope: Scope,
  renderer: SubImageRenderer | null,
): Steps<WorldTextures> {
  const n = world.height.n;
  const heightHalf = new Uint16Array(n * n);
  const sdfHalf = new Uint16Array(n * n * 2);
  const zoneCopy = world.zone.slice();
  // float copies: change detection for geometry / colours (finer than the half-float texels)
  const heightF = world.height.data.slice();
  const sdfF = world.shoreSdf.slice();
  let ring!: RingCache; // set by `fill`
  const calm = harbourCalmMask(world);
  const whole: TexRect = { x: 0, y: 0, w: n, h: n };
  const fill = (): void => {
    ring = createRingCache(world);
    heightF.set(world.height.data);
    sdfF.set(world.shoreSdf);
    const band = bandScaleField(sdfF, ring.ring, n, world.height.cellSize, whole);
    for (let i = 0; i < n * n; i++) {
      heightHalf[i] = THREE.DataUtils.toHalfFloat(world.height.data[i]);
      sdfHalf[i * 2] = THREE.DataUtils.toHalfFloat(clampSdf(world.shoreSdf[i]));
      sdfHalf[i * 2 + 1] = THREE.DataUtils.toHalfFloat(calmRing(band[i], calm[i]));
    }
    zoneCopy.set(world.zone);
    // G5 lip texels (TASK-616): the material sees plateau-lip cliff samples as their vegetation,
    // and the water samples at the coast as the ground beside them (TASK-713)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        if (world.zone[j * n + i] === Zone.cliff || world.height.data[j * n + i] <= 0)
          zoneCopy[j * n + i] = zoneTexel(world, i, j);
  };
  fill();
  yield;
  const mk = (
    data: Uint16Array | Uint8Array,
    type: THREE.TextureDataType,
    filter: THREE.MagnificationTextureFilter,
    format: THREE.PixelFormat = THREE.RedFormat,
  ): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, n, n, format, type);
    t.colorSpace = THREE.NoColorSpace;
    t.magFilter = filter;
    t.minFilter = filter;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.flipY = false;
    t.needsUpdate = true;
    scope.add(t);
    return t;
  };
  const height = mk(heightHalf, THREE.HalfFloatType, THREE.LinearFilter);
  const sdf = mk(sdfHalf, THREE.HalfFloatType, THREE.LinearFilter, THREE.RGFormat);
  // zones as an R8 copy (the world array may be replaced or edited in place)
  const zone = mk(zoneCopy, THREE.UnsignedByteType, THREE.NearestFilter);
  const reef = mk(reefMask(world), THREE.UnsignedByteType, THREE.LinearFilter);
  reef.unpackAlignment = 1;
  // albedo: sRGB8_ALPHA8 (hardware decode before filtering), island id in the linear alpha
  const albedoGrid = yield* albedoGridSteps(world);
  const albedo = mk(albedoGrid.rgba, THREE.UnsignedByteType, THREE.LinearFilter, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.unpackAlignment = 1;
  const palData = buildGroundPalette(world);
  const palette = new THREE.DataTexture(
    palData,
    ZONE_COUNT * PALETTE_TEXELS,
    PALETTE_ROWS,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  palette.colorSpace = THREE.NoColorSpace;
  palette.magFilter = palette.minFilter = THREE.NearestFilter;
  palette.generateMipmaps = false;
  palette.needsUpdate = true;
  scope.add(palette);
  let detail: THREE.DataArrayTexture | null = null;
  const extent = (n - 1) * world.height.cellSize;
  const hRect = new DirtyRect();
  const sRect = new DirtyRect();
  const zRect = new DirtyRect();
  const bRect = new DirtyRect();
  const cRect = new DirtyRect();
  const gRect = new DirtyRect();
  return {
    height,
    sdf,
    zone,
    reef,
    albedo,
    palette,
    groundDetail() {
      detail ??= scope.add(createGroundDetailTexture(renderer as MipUploadRenderer | null));
      return detail;
    },
    uGridMap: { value: new THREE.Vector3(world.height.originX, world.height.originZ, 1 / extent) },
    prewarm(i, j) {
      const scratch: RingCache = {
        land: ring.land.slice(),
        raw: ring.raw.slice(),
        ring: ring.ring.slice(),
      };
      const k = Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i));
      scratch.land[k] ^= 1; // a fake coast flip: the full update path runs on the scratch copy
      updateRingRegion(world, scratch, i, i, j, j);
    },
    update(region) {
      if (!region) {
        fill();
        height.needsUpdate = true;
        sdf.needsUpdate = true;
        zone.needsUpdate = true;
        fillAlbedoGrid(world, albedoGrid, 0, n - 1, 0, n - 1);
        albedo.needsUpdate = true;
        const all = { x: 0, y: 0, w: n, h: n };
        return {
          height: 'full',
          sdf: 'full',
          zone: 'full',
          albedo: 'full',
          heightRect: all,
          sdfRect: all,
          zoneRect: all,
          geometryRect: all,
          colorRect: all,
          uploadMs: 0,
        };
      }
      hRect.clear();
      sRect.clear();
      zRect.clear();
      bRect.clear();
      cRect.clear();
      gRect.clear();
      const hb = rectFromBounds(region.minI, region.maxI, region.minJ, region.maxJ, n, 1);
      if (hb) {
        const d = world.height.data;
        for (let j = hb.y; j < hb.y + hb.h; j++)
          for (let i = hb.x; i < hb.x + hb.w; i++) {
            const k = j * n + i;
            if (gRect.set(heightF, k, d[k], i, j))
              hRect.set(heightHalf, k, THREE.DataUtils.toHalfFloat(d[k]), i, j);
          }
      }
      // SDF / zones may change beyond the brush (local EDT, zone re-derivation): scan a margin
      const pad = region.sdf ? EDIT_RENDER.sdfScanPad : 1;
      const sb = rectFromBounds(region.minI, region.maxI, region.minJ, region.maxJ, n, pad);
      if (sb) {
        for (let j = sb.y; j < sb.y + sb.h; j++)
          for (let i = sb.x; i < sb.x + sb.w; i++) {
            const k = j * n + i;
            if (zRect.set(zoneCopy, k, zoneTexel(world, i, j), i, j)) cRect.mark(i, j);
            if (!region.sdf || sdfF[k] === world.shoreSdf[k]) continue;
            sdfF[k] = world.shoreSdf[k];
            bRect.mark(i, j);
            sRect.set(sdfHalf, k * 2, THREE.DataUtils.toHalfFloat(clampSdf(sdfF[k])), i, j);
            // wet sand dries with it; grass ramps by distance in from the lip (TASK-614)
            if (world.zone[k] === Zone.sandWet || world.shoreSdf[k] > 0) cRect.mark(i, j);
          }
        if (region.sdf) {
          const rr = updateRingRegion(world, ring, sb.x, sb.x + sb.w - 1, sb.y, sb.y + sb.h - 1);
          if (rr) {
            bRect.mark(rr.x, rr.y);
            bRect.mark(rr.x + rr.w - 1, rr.y + rr.h - 1);
          }
          // the band scale blurs both fields: it can change `bandPad` cells around them
          const b = bRect.rect;
          if (b) {
            const cell = world.height.cellSize;
            const br = rectFromBounds(b.x, b.x + b.w - 1, b.y, b.y + b.h - 1, n, bandPad(cell))!;
            const band = bandScaleField(sdfF, ring.ring, n, cell, br);
            for (let j = br.y; j < br.y + br.h; j++)
              for (let i = br.x; i < br.x + br.w; i++) {
                const k = j * n + i;
                const v = calmRing(band[(j - br.y) * br.w + (i - br.x)], calm[k]);
                sRect.set(sdfHalf, k * 2 + 1, THREE.DataUtils.toHalfFloat(v), i, j);
              }
          }
        }
      }
      const heightRect = hRect.rect;
      const sdfRect = sRect.rect;
      const zoneRect = zRect.rect;
      const geometryRect = gRect.rect;
      if (geometryRect) {
        const g = geometryRect;
        const r = rectFromBounds(g.x, g.x + g.w - 1, g.y, g.y + g.h - 1, n, COLOR_REACH)!;
        cRect.mark(r.x, r.y);
        cRect.mark(r.x + r.w - 1, r.y + r.h - 1);
      }
      // albedo smoothing spreads a changed sample over its blur radius, top variation over its
      // neighbour reach (TASK-614)
      const cr = cRect.rect;
      const colorRect = cr
        ? rectFromBounds(
            cr.x,
            cr.x + cr.w - 1,
            cr.y,
            cr.y + cr.h - 1,
            n,
            GROUND_SMOOTH.radius + TOP_REACH,
          )
        : null;
      if (colorRect) {
        const c = colorRect;
        fillAlbedoGrid(world, albedoGrid, c.x, c.x + c.w - 1, c.y, c.y + c.h - 1);
      }
      const tGl = performance.now();
      const up = {
        height: uploadTextureRect(renderer, height, heightRect),
        sdf: uploadTextureRect(renderer, sdf, sdfRect),
        zone: uploadTextureRect(renderer, zone, zoneRect),
        albedo: uploadTextureRect(renderer, albedo, colorRect),
      };
      return {
        ...up,
        uploadMs: performance.now() - tGl,
        heightRect,
        sdfRect,
        zoneRect,
        geometryRect,
        colorRect,
      };
    },
  };
}

/** GLSL helper: sample a world grid texture at world xz. Expects `uniform vec3 uGridMap;`. */
export const GRID_SAMPLE_GLSL = /* glsl */ `
vec2 marGridUv(vec2 xz) { return (xz - uGridMap.xy) * uGridMap.z; }
float marSampleGrid(sampler2D t, vec2 xz) { return texture2D(t, marGridUv(xz)).r; }
`;
