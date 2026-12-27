import * as THREE from 'three';
import type { Scope } from '../../core/scope.ts';
import { runSteps, type Steps } from '../../core/steps.ts';
import type { PropStore } from '../../world/prop-store.ts';
import { PropFlag } from '../../world/prop-store.ts';
import { PROP_DEFS, PROP_DEF_INDEX, type PropDef } from '../../content/props.ts';
import { buildProp, type Lod } from '../../geo/index.ts';
import { unitHash } from '../../core/hash.ts';
import { BLOOM_IN } from '../../content/anim.ts';
import type { Counters } from '../../capture/api.ts';
import {
  CHUNK_SIZE,
  CHUNKS_PER_SIDE,
  heightAt,
  type Heightfield,
  type ThemeId,
} from '../../world/types.ts';
import { smoothHeightAt } from '../../shared/terrain-sample.ts';
import { EDIT_RENDER } from '../../content/edit.ts';
import { THEMES } from '../../content/themes/index.ts';
import { FOLIAGE } from '../../content/palette.ts';
import { biomeCanopy } from '../../content/biome-scatter.ts';
import { makeBlobs, writeBlobMatrix } from './contact-blobs.ts';
import {
  CANOPY_KINDS,
  ClusterIndex,
  canopyStats,
  clusterScale,
  isCanopy,
  rampRatio,
  BLOB_MIX_STEPS,
  type CanopyKind,
  type CanopyStats,
  type ClusterCell,
  type Rgb,
  type TreePalette,
} from './clusters.ts';
import { ALWAYS_APPEAR, APPEAR_OUT_SECONDS, HIDDEN_APPEAR, encodeAppearOut } from './appear.ts';
import { createFarMerge, type FarMerge } from './far-merge.ts';
import { bakeCreases } from './creases.ts';
import { freeAfterUpload, hasCpuCopy, releaseArray } from '../free-after-upload.ts';
import { NEAR_MERGE } from '../../content/budgets.ts';
import {
  armTier,
  bandCasts,
  bandReaches,
  fadeAt,
  hasLod1View,
  lod1CastsPast,
  lodArmed,
} from '../../detail/reveal.ts';

/**
 * PropBatcher (ARCHITECTURE §3, D-004): one InstancedMesh per
 * (def, variant, LOD0, island) and per (def, variant, LOD1) across islands (sweep D5) —
 * ground cover per chunk — with per-instance
 * `aSeed` / `aAppear`. Tier changes queue bloom-ins (≤ BLOOM_IN.maxPerFrame per
 * frame, 0–220 ms stagger). T0 shows cluster-proxy blobs instead of trees.
 *
 * TASK-211 `rewrite(indices)`: after an edit, the touched store indices get new matrices
 * (re-grounded / moved), fade out when flagged removed (reverse bloom-in; instant in capture),
 * fade back in when restored, and edit-added indices are appended to their (def, variant,
 * bucket) group — growing the InstancedMesh with headroom (`EDIT_RENDER.batchHeadroom`) or
 * creating the group. Contact blobs mirror their props; ground cover is just another group.
 *
 * TASK-373 (D-031 / D-032, cross-tier consistency):
 * - Every def draws its OWN LOD1 (the shared `def.lod1` proxy of D-027 is no longer used). A def
 *   whose LOD1 geometry is identical across variants (D-032: variants differ only in LOD0 detail)
 *   gets one LOD1 group (variant 0) instead of one per variant.
 * - Large structures (`isLargeStructure`: ≥ STRUCTURE_MIN_SIZE u) show from T0 when
 *   `structuresFromT0` is on (default `STRUCTURES_FROM_T0`): the group's def is an effective copy
 *   with `tier: 0` (so its material has the tier-0 fade too).
 * - T0 tree blobs: one group per colour class across all islands; a class is the cell's canopy
 *   kind mix (clusters.ts) under its island's `treePalette`, the blob geometry recoloured to the
 *   area-weighted canopy colour of those trees.
 * - With `world` given, grounded props whose y is the bilinear `heightAt` are drawn on the smooth
 *   terrain twin (`smoothHeightAt`) where the two differ by > SMOOTH_GROUND_MIN u. Store y stays
 *   bilinear (picking, flood tests and edit re-grounding read it).
 * Interior defs (`def.interior`) have no LOD1 group (tier 2 never shows LOD1) and cast shadows
 * only with `interiorShadows`.
 */

/**
 * Risk 11 (phase-3 M14b): T0 structures add LOD1 draw calls that the per-island far-terrain merge
 * (TASK-371) pays for. Keep this off until that merge lands unless measured calls stay ≤ D-028.
 * Measured 2026-10-05 (main 5eb7570, seed 1001 D-overview, medium/high): off 255, on 263 (the
 * office shells are tier 0 in content already; the flag adds stiltHut / hotSpring / sunkenShip
 * and, on legacy worlds, cottages / barns / cabins). TODO(content): move the flag to src/content.
 */
export const STRUCTURES_FROM_T0 = true;
/** A structure this large (height, or both plan extents, in u) exists from T0 (D-031). */
export const STRUCTURE_MIN_SIZE = 3;
/** Smooth-twin grounding threshold |smooth − bilinear| (u). */
export const SMOOTH_GROUND_MIN = 0.02;
/** Blob shape variant per dominant canopy kind (treeBlob heights 4.4 / 5.0 / 5.8 u). */
const BLOB_SHAPE: Readonly<Record<CanopyKind, number>> = {
  deciduous: 0,
  palm: 1,
  pine: 2,
  blossom: 0,
};
export interface BatcherDeps {
  scope: Scope;
  seed: number;
  counters: Counters;
  /** Material for a def at a LOD; must honour aAppear (bloom-in / dither) or pops count as hard. */
  materialFor: (def: PropDef, lod: Lod, groundCover: boolean) => THREE.Material;
  depthMaterialFor?: (def: PropDef, lod: Lod, groundCover: boolean) => THREE.Material | null;
  /** True when materialFor implements bloom-in/dither from aAppear. */
  softAppear: boolean;
  /** Capture mode: edit removals / additions apply instantly (no fades). */
  instantEdits?: boolean;
  castShadows: boolean;
  /** Interior defs cast shadows too (high quality only; default false). */
  interiorShadows?: boolean;
  /**
   * Bake crease bits for the bevel edge light into LOD0 geometry (TASK-594; default false). Off
   * on low: the edge light is off there, and the float emissive costs ~1 MB of GPU memory.
   */
  creases?: boolean;
  /**
   * TASK-678: vertex colour as 16-bit unsigned normalized too (`compactAttributes`; default
   * false). Low only: −6 MB of prop geometry against its 86 MB budget, step 1.5e-5 per channel.
   */
  compactColor?: boolean;
  /** Ground-cover visibility radius around the focus (u). */
  groundCoverRadius?: number;
  /** Contact-shadow blobs under grounded props (default true). */
  blobs?: boolean;
  /** Large structures from T0 (default `STRUCTURES_FROM_T0`). */
  structuresFromT0?: boolean;
  /**
   * World context: `islands[id].theme` picks the blob `treePalette` (default palette FOLIAGE),
   * `height` enables smooth-twin grounding (off without it).
   */
  world?: BatcherWorld;
  /**
   * TASK-407 far structure merge: merged-mesh twin materials of a def's LOD1 material (prop
   * materials `mergedFor`). Without it the LOD1 groups always draw instanced.
   */
  mergedMaterialFor?: (
    def: PropDef,
    lod: Lod,
  ) => {
    key: string;
    material: THREE.Material;
    depth: THREE.Material | null;
  };
  /**
   * TASK-705: clock (ms) for spreading a near merge over frames, `NEAR_MERGE.sliceMs` each. Without it
   * (capture, tests) an island is merged in the frame that needs it, so a frame never depends on
   * how fast the machine is.
   */
  sliceNow?: () => number;
  /** TASK-476 near merge: max pre-transformed vertices of a LOD0 group (default NEAR_MERGE). */
  nearMergeMaxVerts?: number;
  /**
   * TASK-611: spend merged-copy memory to save draw calls close up — the far merge also builds at
   * T2–T3 (LOD1 stays armed there: ~70 calls, ~10 MB on a close wow shot). Default: `castShadows`
   * (medium / high); low has calls to spare there and an 80 MB budget. The near merge works from
   * T1 (LOD0 is armed from T1) at every quality; without close-up merges (low) a T1 view merges
   * only the island in focus and only its groups armed at T1 (HQ T1: 191 → 161 calls; merging
   * every island in reach cost +7–10 MB).
   */
  closeUpMerges?: boolean;
  /** A def whose geometry comes from the world (TASK-541, the coaster's real track); null = the registry's. */
  geometryOverride?: (id: string, lod: Lod, variant: number) => THREE.BufferGeometry | null;
}

export interface BatcherWorld {
  height: Heightfield;
  islands: readonly { theme: ThemeId }[];
}

export interface Group {
  mesh: THREE.InstancedMesh;
  defIndex: number;
  /** The def (shared LOD1 group: its first member's def; members may be other defs). */
  def: PropDef;
  /** Geometry variant (shared LOD1 group: the proxy's `lod1.variant`). */
  variant: number;
  lod: Lod;
  /** islandId (LOD0), chunkId (ground cover) or `ALL_ISLANDS` (LOD1). */
  bucket: number;
  groundCover: boolean;
  /** Store indices (or −1 for synthetic blobs); length = live instance count. */
  members: Int32Array;
  /** Allocated instances (≥ members.length; edits append into the spare slots). */
  capacity: number;
  /** Next `show` is instant (group created by an edit in capture mode). */
  instantShow: boolean;
  appear: THREE.InstancedBufferAttribute;
  blobs: THREE.InstancedMesh | null;
  visible: boolean;
  /** Casts map shadows at all (quality, def flags); `update(cam)` drops it per frame by distance. */
  casts: boolean;
  /**
   * Last `update(cam)`: the group's bounding sphere reaches its material's dither band (TASK-611);
   * gates its contact blobs. The draw itself also needs an instance in the band (TASK-678).
   */
  inReach: boolean;
  cx: number;
  cz: number;
}

export interface PropBatcher {
  group: THREE.Group;
  readonly stats: {
    instances: number;
    groundCover: number;
    groups: number;
    visibleInstances: number;
  };
  /** Tier change: swap LODs, show/hide defs, queue bloom-ins at `time`. */
  setTier(tier: number, time: number): void;
  /**
   * Per frame: drain the pop queue and gate ground-cover chunks around the focus. With `cam`
   * (TASK-405), a visible group (LOD0 per island or LOD1) whose bounding sphere lies wholly past
   * its material's dither fade-out distance skips its draw (every instance is dithered away
   * already, colour and shadow alike); its contact blobs and visibility state are untouched.
   * With `view` (the camera frustum, TASK-678), a group that casts no shadow this frame and has
   * no instance inside the frustum skips its draw too (its island-wide sphere still met it).
   */
  update(
    time: number,
    focusX: number,
    focusZ: number,
    cam?: THREE.Vector3,
    view?: THREE.Frustum,
  ): void;
  /** Groups for picking / debugging. */
  readonly groups: readonly Group[];
  /**
   * TASK-211: re-sync the instances of store indices `indices` (matrices, removed flag) and
   * append indices that have no instance yet; `time` = engine time (fade starts).
   */
  rewrite(indices: readonly number[], time: number): RewriteStats;
  /**
   * TASK-213: instance slots of store index `i` (one per LOD group; current meshes — a group may
   * have been reallocated by an edit). Undefined when the index has no instance.
   */
  slotsOf(i: number): readonly { g: Group; k: number }[] | undefined;
  /** TASK-213: T0 cluster cells (tests / debugging). */
  readonly clusters: ClusterIndex;
  /** TASK-407: per-island merged LOD1 meshes (null without `mergedMaterialFor`). */
  readonly farMerge: FarMerge | null;
  /** TASK-476: per-island merged small LOD0 groups at tiers 2–3 (null without `mergedMaterialFor`). */
  readonly nearMerge: FarMerge | null;
}

export interface RewriteStats {
  updated: number;
  appended: number;
  removed: number;
  restored: number;
  /** Groups reallocated for capacity. */
  grown: number;
  /** Groups created for a new (def, variant, bucket). */
  created: number;
  /** T0 cluster cells re-derived (TASK-213). */
  clusters: number;
}

/**
 * TASK-407: seconds after a bloom-in start until it is over (`marSpringIn` is exactly 1 after
 * 2 s; the reduced-motion dither takes BLOOM_IN.ditherMs) — the far merge waits for it.
 */
const SETTLE_SECONDS = 2.05;
/** TASK-407: quiet time after an outside write (click reaction) before the far merge returns. */
const OUTSIDE_GRACE_SECONDS = 0.1;

/** Instances to allocate so `needed` fit with edit headroom. */
export function grownCapacity(needed: number): number {
  return Math.ceil(needed * (1 + EDIT_RENDER.batchHeadroom)) + EDIT_RENDER.batchMinSpare;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _axis = new THREE.Vector3(0, 1, 0);
/** `Group.bucket` of the LOD1 groups, which hold the instances of every island (D5). */
export const ALL_ISLANDS = -1;

/**
 * True for a def drawn from T0 by size (D-031): not a tree / ground cover / interior / blob, and
 * `size` (LOD0 bounds, u) at least STRUCTURE_MIN_SIZE tall or in both plan extents.
 */
export function isLargeStructure(def: PropDef, size: { x: number; y: number; z: number }): boolean {
  if (def.interior || def.id === 'treeBlob') return false;
  if ((def.flags & (PropFlag.clusterable | PropFlag.groundCover)) !== 0) return false;
  return size.y >= STRUCTURE_MIN_SIZE || Math.min(size.x, size.z) >= STRUCTURE_MIN_SIZE;
}

export const createPropBatcher = (store: PropStore, d: BatcherDeps): PropBatcher =>
  runSteps(propBatcherSteps(store, d));

/** `createPropBatcher`, one instance group (and its geometries) per step. */
export function* propBatcherSteps(store: PropStore, d: BatcherDeps): Steps<PropBatcher> {
  const root = new THREE.Group();
  root.name = 'props';
  const geoCache = new Map<string, THREE.BufferGeometry>();
  const nearMaxVerts = d.nearMergeMaxVerts ?? NEAR_MERGE.maxVerts;
  /**
   * TASK-709: may a geometry's CPU copy go once it is on the GPU? Its readers are the merges: the far one
   * takes every LOD1, the near one LOD0 groups of at most `nearMaxVerts` vertices that are no trees
   * (`nearCandidate`; one instance alone must fit). Tree colours (`treeStats`) are cached and built
   * again if need be. A world geometry (`geometryOverride`) may serve both LODs.
   */
  const gpuOnly = (def: PropDef, lod: Lod, g: THREE.BufferGeometry): boolean =>
    lod === 0 &&
    def.id !== 'treeBlob' && // recoloured per class, also after edits
    ((def.flags & PropFlag.clusterable) !== 0 || vertexCount(g) > nearMaxVerts);
  const geometryFor = (def: PropDef, variant: number, lod: Lod): THREE.BufferGeometry => {
    const key = `${def.geo}:${variant}:${lod}`;
    let g = geoCache.get(key);
    if (!g) {
      const own = d.geometryOverride?.(def.id, lod, variant);
      g = own ?? buildProp(def.geo, d.seed, variant, lod);
      // bevel edge light (TASK-594): near geometry only, never ground cover (LOD1 is drawn beyond
      // the edge-light ramp, the far merge keeps its compact emissive)
      if (d.creases && lod === 0 && (def.flags & PropFlag.groundCover) === 0) g = bakeCreases(g);
      g = compactAttributes(g, d.compactColor ?? false);
      if (!own && gpuOnly(def, lod, g)) freeAfterUpload(g);
      d.scope.add(g);
      geoCache.set(key, g);
    }
    return g;
  };

  // ---- effective defs (T0 structures) and LOD1 variant collapse
  const fromT0 = d.structuresFromT0 ?? STRUCTURES_FROM_T0;
  const effCache = new Map<number, PropDef>();
  /** The def a group draws with: large structures get `tier: 0` when `fromT0`. */
  const effDef = (defIndex: number, variant: number): PropDef => {
    let e = effCache.get(defIndex);
    if (!e) {
      const def = PROP_DEFS[defIndex];
      e = def;
      if (fromT0 && def.tier > 0 && def.fromT0) e = { ...def, tier: 0 };
      else if (fromT0 && def.tier > 0) {
        const g = geometryFor(def, variant, 0);
        if (!g.boundingBox) g.computeBoundingBox();
        const size = (g.boundingBox as THREE.Box3).getSize(new THREE.Vector3());
        if (isLargeStructure(def, size)) e = { ...def, tier: 0 };
      }
      effCache.set(defIndex, e);
    }
    return e;
  };
  const lod1Cache = new Map<number, boolean>();
  /** LOD1 variant of (def, variant): 0 when every variant's LOD1 is the same geometry (D-032). */
  const lod1Variant = (defIndex: number, variant: number): number => {
    const def = PROP_DEFS[defIndex];
    if (def.variants < 2) return variant;
    let same = lod1Cache.get(defIndex);
    if (same === undefined) {
      same = false;
      // only structures are expected to collapse (trees keep their LOD1 variants)
      if (effDef(defIndex, variant).tier === 0 && (def.flags & PropFlag.clusterable) === 0) {
        const g0 = geometryFor(def, 0, 1);
        same = true;
        for (let v = 1; v < def.variants && same; v++)
          same = sameGeometry(g0, geometryFor(def, v, 1));
      }
      lod1Cache.set(defIndex, same);
    }
    return same ? 0 : variant;
  };

  // ---- smooth-twin grounding (D-030): render y only, store y stays bilinear
  const hf = d.world?.height ?? null;
  /** Drawn y of store index `i`. */
  const groundY = (i: number): number => {
    const y = store.y[i];
    if (!hf) return y;
    const x = store.x[i];
    const z = store.z[i];
    const b = heightAt(hf, x, z);
    if (Math.abs(y - b) >= 1e-3) return y; // not ground-following (docks, buoys, pads, decks)
    const s = smoothHeightAt(hf, x, z);
    return Math.abs(s - b) > SMOOTH_GROUND_MIN ? s : y;
  };

  // ---- blob colour classes (clusters.ts): kind mix × island tree palette
  const statsCache = new Map<string, CanopyStats>();
  /** Canopy stats of a def's LOD0 geometry at `variant`. */
  const treeStats = (def: PropDef, variant: number): CanopyStats => {
    const key = `${def.geo}:${variant}`;
    let st = statsCache.get(key);
    if (!st) {
      let g = geometryFor(def, variant, 0);
      // drawn before an edit asked for its colour: build it once more
      if (!hasCpuCopy(g.getAttribute('position')))
        g = compactAttributes(buildProp(def.geo, d.seed, variant, 0), d.compactColor ?? false);
      statsCache.set(key, (st = geoStats(g)));
    }
    return st;
  };
  const createBlobColors = (blobDef: PropDef) => {
    /** Reference tree per kind: its LOD0 canopy (area-weighted over variants) is the kind colour. */
    const REF: Readonly<Record<CanopyKind, string>> = {
      deciduous: 'roundTree',
      pine: 'pine',
      palm: 'palm',
      blossom: 'blossomTree',
    };
    const kindBase = new Map<CanopyKind, Rgb>();
    const biomeBase = new Map<string, Rgb>();
    const kindColor = (pal: TreePalette, k: CanopyKind, theme?: ThemeId): Rgb => {
      // TASK-600 (D-179): a kind drawn by a v2 def on this island takes that geometry's canopy
      // (area-weighted over the island's variant picks); the palette ramp ratio would miss its dots
      const src = theme ? biomeCanopy(theme, k) : null;
      if (theme && src) {
        let b = biomeBase.get(`${theme}:${k}`);
        if (!b) {
          b = [0, 0, 0];
          const def = PROP_DEFS[PROP_DEF_INDEX[src.def]];
          let a = 0;
          for (const v of src.variants) {
            const st = treeStats(def, v);
            for (let c = 0; c < 3; c++) b[c] += st.rgb[c] * st.area;
            a += st.area;
          }
          if (a > 0) for (let c = 0; c < 3; c++) b[c] /= a;
          biomeBase.set(`${theme}:${k}`, b);
        }
        return b;
      }
      let base = kindBase.get(k);
      if (!base) {
        base = [0, 0, 0];
        const def = PROP_DEFS[PROP_DEF_INDEX[REF[k]]];
        let a = 0;
        for (let v = 0; def && v < def.variants; v++) {
          const st = treeStats(def, v);
          for (let c = 0; c < 3; c++) base[c] += st.rgb[c] * st.area;
          a += st.area;
        }
        if (a > 0) for (let c = 0; c < 3; c++) base[c] /= a;
        kindBase.set(k, base);
      }
      if (k === 'blossom') return base;
      const r = rampRatio(pal[k], FOLIAGE[k]);
      return [base[0] * r[0], base[1] * r[1], base[2] * r[2]];
    };
    const palettes: TreePalette[] = [];
    const paletteSig: string[] = [];
    const classes = new Map<string, { pal: TreePalette; counts: number[]; theme?: ThemeId }>();
    const geos = new Map<string, THREE.BufferGeometry>();
    return {
      /** Colour class of a non-empty cell: `${palette}:${lattice counts}`. */
      classOf(c: ClusterCell): string {
        const theme = d.world?.islands[c.island]?.theme;
        const pal: TreePalette = theme ? THEMES[theme].treePalette : FOLIAGE;
        // only the cell's own species ramp matters: palettes that agree on it share one class
        const v2 = theme && biomeCanopy(theme, c.kind) ? theme : undefined;
        const sig = c.kind === 'blossom' ? 'blossom' : v2 ? `${v2}:v2` : pal[c.kind].join(',');
        let pi = paletteSig.indexOf(sig);
        if (pi < 0) {
          pi = paletteSig.push(sig) - 1;
          palettes.push(pal);
        }
        // one species per cell (clusters.ts): a pure lattice class
        const counts = CANOPY_KINDS.map((k) => (k === c.kind ? BLOB_MIX_STEPS : 0));
        const key = `${pi}:${counts.join(',')}`;
        if (!classes.has(key)) classes.set(key, { pal: palettes[pi], counts, theme: v2 });
        return key;
      },
      /** Shape variant: the dominant kind's (ties → first kind). */
      shapeOf(cls: string): number {
        const { counts } = classes.get(cls)!;
        let best = 0;
        for (let k = 1; k < counts.length; k++) if (counts[k] > counts[best]) best = k;
        return Math.min(blobDef.variants - 1, BLOB_SHAPE[CANOPY_KINDS[best]]);
      },
      /** Blob geometry recoloured so its canopy mean is the class colour (trunk untouched). */
      geometryOf(cls: string): THREE.BufferGeometry {
        let g = geos.get(cls);
        if (g) return g;
        const { pal, counts, theme } = classes.get(cls)!;
        const target: Rgb = [0, 0, 0];
        CANOPY_KINDS.forEach((k, ki) => {
          if (!counts[ki]) return;
          const kc = kindColor(pal, k, theme);
          for (let c = 0; c < 3; c++) target[c] += (kc[c] * counts[ki]) / BLOB_MIX_STEPS;
        });
        const base = geometryFor(blobDef, this.shapeOf(cls), 0);
        const own = geoStats(base).rgb;
        const col = base.getAttribute('color') as THREE.BufferAttribute;
        const arr = Float32Array.from(floatArray(col));
        for (let v = 0; v < col.count; v++) {
          if (!isCanopy(arr[v * 3], arr[v * 3 + 1], arr[v * 3 + 2])) continue;
          for (let c = 0; c < 3; c++) arr[v * 3 + c] *= own[c] > 0 ? target[c] / own[c] : 1;
        }
        g = new THREE.BufferGeometry();
        for (const name of Object.keys(base.attributes))
          g.setAttribute(
            name,
            name === 'color' ? new THREE.BufferAttribute(arr, 3) : base.attributes[name],
          );
        if (base.index) g.setIndex(base.index);
        g.boundingBox = base.boundingBox?.clone() ?? null;
        g.boundingSphere = base.boundingSphere?.clone() ?? null;
        d.scope.add(g);
        geos.set(cls, g);
        return g;
      },
    };
  };

  // ---- bucket instances
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < store.count; i++) {
    const def = PROP_DEFS[store.defId[i]];
    if (!def) continue;
    if (store.flags[i] & PropFlag.removed) continue; // removed by a replayed edit log
    const gc = (store.flags[i] & PropFlag.groundCover) !== 0;
    const bucket = gc ? store.chunkId[i] : store.islandId[i];
    const key = `${store.defId[i]}:${store.variant[i]}:${gc ? 'c' : 'i'}${bucket}`;
    let arr = buckets.get(key);
    if (!arr) {
      arr = [];
      buckets.set(key, arr);
    }
    arr.push(i);
  }

  const groups: Group[] = [];
  let instances = 0;
  let groundCover = 0;

  const makeGroup = (
    def: PropDef,
    defIndex: number,
    variant: number,
    lod: Lod,
    bucket: number,
    gc: boolean,
    members: Int32Array,
    place: (
      k: number,
      out: { x: number; y: number; z: number; rotY: number; scale: number },
    ) => void,
    capacity = members.length,
    baseGeo?: THREE.BufferGeometry,
  ): Group => {
    const base = baseGeo ?? geometryFor(def, variant, lod);
    const geo = new THREE.InstancedBufferGeometry();
    for (const name of Object.keys(base.attributes)) geo.setAttribute(name, base.attributes[name]);
    geo.boundingSphere = base.boundingSphere?.clone() ?? null;
    geo.boundingBox = base.boundingBox?.clone() ?? null;
    const n = members.length;
    const seeds = new Float32Array(capacity);
    const appear = new Float32Array(capacity).fill(HIDDEN_APPEAR);
    const mat = d.materialFor(def, lod, gc);
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.count = n;
    const depth = d.depthMaterialFor?.(def, lod, gc);
    if (depth) mesh.customDepthMaterial = depth;
    mesh.castShadow =
      d.castShadows &&
      !gc &&
      (def.flags & PropFlag.noShadow) === 0 &&
      (!def.interior || (d.interiorShadows ?? false));
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    const tmp = { x: 0, y: 0, z: 0, rotY: 0, scale: 1 };
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < n; k++) {
      place(k, tmp);
      _p.set(tmp.x, tmp.y, tmp.z);
      _q.setFromAxisAngle(_axis, tmp.rotY);
      const i = members[k];
      _s.setScalar(tmp.scale);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(k, _m);
      seeds[k] =
        i >= 0 ? unitHash(d.seed, i, store.defId[i]) : unitHash(d.seed, k + 100000, defIndex);
      cx += tmp.x;
      cz += tmp.z;
    }
    mesh.instanceMatrix.needsUpdate = true;
    const aSeed = new THREE.InstancedBufferAttribute(seeds, 1);
    const aAppear = new THREE.InstancedBufferAttribute(appear, 1);
    aAppear.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSeed', aSeed);
    geo.setAttribute('aAppear', aAppear);
    mesh.computeBoundingSphere();
    mesh.visible = false;
    mesh.name = `${def.id}:${variant}:L${lod}:${gc ? 'c' : 'i'}${bucket}`;
    root.add(mesh);
    let blobs: THREE.InstancedMesh | null = null;
    if ((d.blobs ?? true) && !gc && (def.flags & PropFlag.grounded) !== 0) {
      const radii = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        place(k, tmp);
        radii[k] = blobRadius(members[k] >= 0 ? defOf(members[k]) : def, tmp.scale);
      }
      blobs = makeBlobs(mesh, radii, aAppear, capacity, blobSquash(def));
      blobs.visible = false;
      // contact blobs draw through one merged mesh per LOD (see blobMerge)
    }
    const g: Group = {
      mesh,
      defIndex,
      def,
      variant,
      lod,
      bucket,
      groundCover: gc,
      members,
      capacity,
      instantShow: false,
      appear: aAppear,
      blobs,
      visible: false,
      casts: mesh.castShadow,
      inReach: true,
      cx: n ? cx / n : 0,
      cz: n ? cz / n : 0,
    };
    // the group's meshes may be reallocated by an edit (`grow`): free whatever is current.
    // InstancedMesh.dispose() frees the instance matrix only: the per-group
    // InstancedBufferGeometry is ours too (it leaked one geometry per shown blob group).
    d.scope.defer(() => {
      g.mesh.dispose();
      g.mesh.geometry.dispose();
      g.blobs?.dispose();
      g.blobs?.geometry.dispose();
    });
    groups.push(g);
    return g;
  };

  const placeFrom =
    (members: Int32Array) =>
    (k: number, o: { x: number; y: number; z: number; rotY: number; scale: number }): void => {
      const i = members[k];
      o.x = store.x[i];
      o.y = groundY(i);
      o.z = store.z[i];
      o.rotY = store.rotY[i];
      o.scale = store.scale[i];
    };
  /** Def of store index `i`. */
  const defOf = (i: number): PropDef => PROP_DEFS[store.defId[i]];
  /** `${defIndex}:${lod1 variant}` → store indices of every island, for the merged LOD1 group. */
  const farMembers = new Map<
    string,
    { def: PropDef; defIndex: number; variant: number; arr: number[] }
  >();
  for (const [key, arr] of buckets) {
    const [defIdStr, variantStr] = key.split(':');
    const defIndex = Number(defIdStr);
    const variant = Number(variantStr);
    const def = effDef(defIndex, variant);
    const gc = key.includes(':c');
    const bucket = Number(key.slice(key.indexOf(gc ? ':c' : ':i') + 2));
    const members = Int32Array.from(arr);
    makeGroup(def, defIndex, variant, 0, bucket, gc, members, placeFrom(members));
    yield;
    if (gc) {
      groundCover += members.length;
      continue;
    }
    instances += members.length;
    if (def.interior) continue; // tier 2: LOD1 never shows
    const v1 = lod1Variant(defIndex, variant);
    const fk = `${defIndex}:${v1}`;
    const far = farMembers.get(fk);
    if (far) far.arr.push(...arr);
    else farMembers.set(fk, { def, defIndex, variant: v1, arr: arr.slice() });
  }
  // LOD1 (tiers 0–1: overview and island views, most islands in frame) is one group per
  // (def, LOD1 variant) across all islands — per-island groups cost a draw call (+ blobs,
  // + depth) each for little culling (sweep D5). LOD0 (village / close views) stays per island.
  for (const { def, defIndex, variant, arr } of farMembers.values()) {
    const members = Int32Array.from(arr);
    makeGroup(def, defIndex, variant, 1, ALL_ISLANDS, false, members, placeFrom(members));
    yield;
  }

  // ---- T0 cluster proxies from clusterable trees: one blob per 8 u cell with ≥ 1 tree,
  // grouped by colour class across islands
  const blobDef = PROP_DEFS[PROP_DEF_INDEX.treeBlob];
  const clusters = new ClusterIndex(store);
  /** Cell key → its blob instance and colour class (TASK-213: edits move / hide / append cells). */
  const cellSlot = new Map<number, { g: Group; k: number; rotY: number; cls: string }>();
  /** Colour class → the blob group its cells append to. */
  const blobGroups = new Map<string, Group>();
  const blobColors = blobDef ? createBlobColors(blobDef) : null;
  const cellRotY = (c: ClusterCell): number => unitHash(d.seed, c.key, 77) * Math.PI * 2;
  if (blobDef && blobColors) {
    const byClass = new Map<string, ClusterCell[]>();
    for (const c of clusters.cells.values()) {
      const cls = blobColors.classOf(c);
      let a = byClass.get(cls);
      if (!a) byClass.set(cls, (a = []));
      a.push(c);
    }
    for (const [cls, mine] of byClass) {
      const members = new Int32Array(mine.length).fill(-1);
      const shape = blobColors.shapeOf(cls);
      const g = makeGroup(
        blobDef,
        PROP_DEF_INDEX.treeBlob,
        shape,
        0,
        ALL_ISLANDS,
        false,
        members,
        (k, o) => {
          const c = mine[k];
          o.x = c.x;
          o.y = c.y;
          o.z = c.z;
          o.rotY = cellRotY(c);
          o.scale = clusterScale(c.n, c.kind);
        },
        members.length,
        blobColors.geometryOf(cls),
      );
      mine.forEach((c, k) => cellSlot.set(c.key, { g, k, rotY: cellRotY(c), cls }));
      blobGroups.set(cls, g);
      instances += mine.length;
      yield;
    }
  }

  // ---- visibility + pop queue
  /** Set by the edit section below: zero-scale the group's finished removal fades. */
  let finishRemovals: (g: Group) => void = () => {};
  let tier = -1;
  let firstUpdate = true;
  /** Engine time after which every bloom-in / restore started so far is over (TASK-407). */
  let settleAt = -Infinity;
  const popQueue: { g: Group; k: number }[] = [];
  const stats = { instances, groundCover, groups: groups.length, visibleInstances: 0 };
  const gcRadius = d.groundCoverRadius ?? 60;
  /** Camera of the last `update(cam)`; null before the first one. */
  let lastCam: THREE.Vector3 | null = null;
  const _band: [number, number] = [0, 0];
  /** The dither band of a group's material (null: no distance fade); valid until the next call. */
  const bandOf = (g: Group): readonly [number, number] | null => {
    const f = (
      g.mesh.material as { fade?: { uFadeNear: { value: number }; uFadeFar: { value: number } } }
    ).fade;
    if (!f) return null;
    _band[0] = f.uFadeNear.value;
    _band[1] = f.uFadeFar.value;
    return _band;
  };
  /**
   * TASK-678: camera distance of a group's nearest / farthest live instance origin (the point the
   * dither ramp measures, factory.ts `marOrigin`). The bounding sphere spans the whole island, so a
   * group whose every instance lies past its band still passed the sphere test and cost a call
   * (low ladder Marketing 265 u: 13 such groups). Zero-scale slots (removed) are skipped.
   */
  const instanceRange = (g: Group, cam: THREE.Vector3, out: [number, number]): void => {
    const e = g.mesh.instanceMatrix.array as Float32Array;
    const w = g.mesh.matrixWorld.elements;
    let lo = Infinity;
    let hi = 0;
    // squares, not Math.hypot: that call boxes every number, 60 KB a frame here (TASK-709)
    for (let i = 0, o = 0; i < g.mesh.count; i++, o += 16) {
      if (e[o] === 0 && e[o + 1] === 0 && e[o + 2] === 0) continue;
      const x = e[o + 12];
      const y = e[o + 13];
      const z = e[o + 14];
      const dx = w[0] * x + w[4] * y + w[8] * z + w[12] - cam.x;
      const dy = w[1] * x + w[5] * y + w[9] * z + w[13] - cam.y;
      const dz = w[2] * x + w[6] * y + w[10] * z + w[14] - cam.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < lo) lo = d2;
      if (d2 > hi) hi = d2;
    }
    out[0] = Math.sqrt(lo);
    out[1] = Math.sqrt(hi);
  };
  const range: [number, number] = [0, 0];
  const _c = new THREE.Vector3();
  /**
   * TASK-678: some instance's bounding sphere (geometry sphere through its instance matrix,
   * + 10 % + 0.5 u for wind sway / squash) meets the frustum.
   */
  const instanceInView = (g: Group, view: THREE.Frustum): boolean => {
    const geo = g.mesh.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const bs = geo.boundingSphere!;
    const e = g.mesh.instanceMatrix.array as Float32Array;
    const w = g.mesh.matrixWorld;
    const ws = w.getMaxScaleOnAxis();
    for (let i = 0, o = 0; i < g.mesh.count; i++, o += 16) {
      const s2 = Math.max(
        e[o] * e[o] + e[o + 1] * e[o + 1] + e[o + 2] * e[o + 2],
        e[o + 4] * e[o + 4] + e[o + 5] * e[o + 5] + e[o + 6] * e[o + 6],
        e[o + 8] * e[o + 8] + e[o + 9] * e[o + 9] + e[o + 10] * e[o + 10],
      );
      if (s2 === 0) continue;
      const { x, y, z } = bs.center;
      _c.set(
        e[o] * x + e[o + 4] * y + e[o + 8] * z + e[o + 12],
        e[o + 1] * x + e[o + 5] * y + e[o + 9] * z + e[o + 13],
        e[o + 2] * x + e[o + 6] * y + e[o + 10] * z + e[o + 14],
      ).applyMatrix4(w);
      const r = (bs.radius * Math.sqrt(s2) * 1.1 + 0.5) * ws;
      let inside = true;
      for (const p of view.planes)
        if (p.distanceToPoint(_c) < -r) {
          inside = false;
          break;
        }
      if (inside) return true;
    }
    return false;
  };
  const _groupSph = new THREE.Sphere();

  const show = (g: Group, time: number, instantIn: boolean): void => {
    if (g.visible) return;
    finishRemovals(g);
    const instant = instantIn || g.instantShow;
    g.instantShow = false;
    g.visible = true;
    g.mesh.visible = true;
    if (g.blobs) g.blobs.visible = true;
    const arr = g.appear.array as Float32Array;
    const n = g.mesh.count;
    if (instant || !d.softAppear) {
      arr.fill(ALWAYS_APPEAR);
      g.appear.needsUpdate = true;
      if (!instant && !d.softAppear) d.counters.hardPops += n;
      return;
    }
    // TASK-611: a group is armed ahead of its dither band, so most of its instances are still
    // dithered away when it shows — they appear through the band as the camera comes in, without
    // a spring. Only instances already inside the band (a jump or a fast fly-to) bloom in.
    const band = bandOf(g);
    const m = g.mesh.instanceMatrix.array as Float32Array;
    for (let k = 0; k < n; k++) {
      if (band && lastCam) {
        const o = k * 16;
        const dist = Math.hypot(
          m[o + 12] - lastCam.x,
          m[o + 13] - lastCam.y,
          m[o + 14] - lastCam.z,
        );
        if (fadeAt(dist, band) <= 0) {
          arr[k] = ALWAYS_APPEAR;
          continue;
        }
      }
      arr[k] = HIDDEN_APPEAR;
      popQueue.push({ g, k });
    }
    g.appear.needsUpdate = true;
    void time;
  };
  const hide = (g: Group): void => {
    if (!g.visible) return;
    finishRemovals(g);
    g.visible = false;
    g.mesh.visible = false;
    if (g.blobs) g.blobs.visible = false;
  };

  // TASK-611 (detail/reveal.ts): the tier arms groups (LOD1 of far-view defs from their tier, LOD0
  // from T1, tier 2–3 defs one tier ahead); the per-instance dither band decides what is seen
  const wantsVisible = (g: Group, t: number): boolean => lodArmed(g.def, g.lod, g.groundCover, t);

  // ---- edits (TASK-211)
  const instantEdits = d.instantEdits ?? false;
  /** Removal fades in flight: the instance is zero-scaled once its fade is over. */
  let pending: { g: Group; k: number; i: number; at: number }[] = [];
  /** Store indices currently hidden by an edit (`PropFlag.removed`). */
  const removedIdx = new Set<number>();
  // store index → instance slots, and (def, variant, bucket) → LOD groups; built on first edit
  let slotMap: Map<number, { g: Group; k: number }[]> | null = null;
  let keyMap: Map<string, Group> | null = null;
  /** `variant`: the group's (LOD1: collapsed) geometry variant. */
  const groupKey = (
    defIndex: number,
    variant: number,
    gc: boolean,
    bucket: number,
    lod: Lod,
  ): string => `${defIndex}:${variant}:${gc ? 'c' : 'i'}${bucket}:L${lod}`;
  const maps = (): {
    slots: Map<number, { g: Group; k: number }[]>;
    keys: Map<string, Group>;
  } => {
    if (!slotMap || !keyMap) {
      slotMap = new Map();
      keyMap = new Map();
      for (const g of groups) {
        if (g.members.length && g.members[0] < 0) continue; // T0 cluster proxies
        keyMap.set(groupKey(g.defIndex, g.variant, g.groundCover, g.bucket, g.lod), g);
        for (let k = 0; k < g.members.length; k++) {
          const i = g.members[k];
          let sl = slotMap.get(i);
          if (!sl) slotMap.set(i, (sl = []));
          sl.push({ g, k });
        }
      }
    }
    return { slots: slotMap, keys: keyMap };
  };
  const touched = new Set<Group>();
  /** Instance matrix of store index `i` into slot `k` (zero scale = hidden), blob following. */
  const writeSlot = (g: Group, k: number, i: number, zero: boolean): void => {
    const y = groundY(i);
    _p.set(store.x[i], y, store.z[i]);
    _q.setFromAxisAngle(_axis, store.rotY[i]);
    _s.setScalar(zero ? 0 : store.scale[i]);
    _m.compose(_p, _q, _s);
    g.mesh.setMatrixAt(k, _m);
    // ranges, not a full upload: click reactions add their own ranges in the same frame
    g.mesh.instanceMatrix.addUpdateRange(k * 16, 16);
    g.mesh.instanceMatrix.needsUpdate = true;
    if (g.blobs)
      writeBlobMatrix(
        g.blobs,
        k,
        store.x[i],
        y,
        store.z[i],
        store.rotY[i],
        zero ? 0 : blobRadius(defOf(i), store.scale[i]),
        blobSquash(defOf(i)),
      );
    touched.add(g);
  };
  const setAppear = (g: Group, k: number, v: number): void => {
    (g.appear.array as Float32Array)[k] = v;
    g.appear.needsUpdate = true;
    if (v >= 0 && v < HIDDEN_APPEAR) settleAt = Math.max(settleAt, v + SETTLE_SECONDS);
  };
  /** Appear value for an instance (re)appearing through an edit at `time`. */
  const appearNow = (g: Group, time: number): number => {
    if (!g.visible) return HIDDEN_APPEAR; // `show` fills the group when it turns visible
    if (instantEdits || !d.softAppear) {
      if (!instantEdits) d.counters.hardPops++;
      return ALWAYS_APPEAR;
    }
    return time;
  };
  const cancelPending = (g: Group, k: number): void => {
    if (pending.length) pending = pending.filter((p) => p.g !== g || p.k !== k);
  };
  const flushTouched = (): void => {
    for (const g of touched) {
      g.mesh.computeBoundingSphere();
      g.blobs?.computeBoundingSphere();
    }
    touched.clear();
  };
  finishRemovals = (g: Group): void => {
    if (!pending.length) return;
    const keep: typeof pending = [];
    for (const p of pending) {
      if (p.g === g) writeSlot(p.g, p.k, p.i, true);
      else keep.push(p);
    }
    pending = keep;
    flushTouched();
  };

  /** Reallocate `g` for `cap` instances (new mesh + geometry; old ones disposed). */
  const grow = (g: Group, cap: number): void => {
    const old = g.mesh;
    const oldGeo = old.geometry as THREE.InstancedBufferGeometry;
    const geo = new THREE.InstancedBufferGeometry();
    for (const name of Object.keys(oldGeo.attributes))
      if (name !== 'aSeed' && name !== 'aAppear') geo.setAttribute(name, oldGeo.attributes[name]);
    geo.boundingSphere = oldGeo.boundingSphere?.clone() ?? null;
    geo.boundingBox = oldGeo.boundingBox?.clone() ?? null;
    const seeds = new Float32Array(cap);
    seeds.set(oldGeo.getAttribute('aSeed').array as Float32Array);
    const appear = new Float32Array(cap).fill(HIDDEN_APPEAR);
    appear.set(g.appear.array as Float32Array);
    const aAppear = new THREE.InstancedBufferAttribute(appear, 1);
    aAppear.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.setAttribute('aAppear', aAppear);
    const mesh = new THREE.InstancedMesh(geo, old.material, cap);
    (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    mesh.count = old.count;
    mesh.customDepthMaterial = old.customDepthMaterial;
    mesh.castShadow = old.castShadow;
    mesh.receiveShadow = old.receiveShadow;
    mesh.frustumCulled = old.frustumCulled;
    mesh.visible = old.visible;
    mesh.renderOrder = old.renderOrder;
    mesh.name = old.name;
    root.remove(old);
    root.add(mesh);
    old.dispose();
    // the prop's own attributes live on in the new geometry (and in other groups): disposing them
    // here would delete their buffers, and their CPU copy may be gone (TASK-709)
    for (const name of Object.keys(oldGeo.attributes))
      if (geo.getAttribute(name) === oldGeo.getAttribute(name)) oldGeo.deleteAttribute(name);
    oldGeo.dispose();
    g.mesh = mesh;
    g.appear = aAppear;
    g.capacity = cap;
    if (g.blobs) {
      const oldBlobs = g.blobs;
      const blobs = makeBlobs(mesh, new Float32Array(mesh.count), aAppear, cap);
      const oldArr = oldBlobs.instanceMatrix.array as Float32Array;
      const newArr = blobs.instanceMatrix.array as Float32Array;
      for (let k = 0; k < g.members.length; k++) {
        const i = g.members[k];
        if (i < 0) {
          // synthetic (cluster blob): keep its current matrix
          newArr.set(oldArr.subarray(k * 16, k * 16 + 16), k * 16);
          continue;
        }
        writeBlobMatrix(
          blobs,
          k,
          store.x[i],
          groundY(i),
          store.z[i],
          store.rotY[i],
          removedIdx.has(i) ? 0 : blobRadius(defOf(i), store.scale[i]),
          blobSquash(defOf(i)),
        );
      }
      blobs.visible = oldBlobs.visible;
      oldBlobs.dispose();
      oldBlobs.geometry.dispose();
      g.blobs = blobs;
    }
    touched.add(g);
  };

  /** Append store index `i` (no instance yet) to its group(s), creating them when missing. */
  const append = (i: number, time: number, st: RewriteStats): void => {
    const { slots, keys } = maps();
    const defIndex = store.defId[i];
    const def = effDef(defIndex, store.variant[i]);
    const gc = (store.flags[i] & PropFlag.groundCover) !== 0;
    const sl: { g: Group; k: number }[] = [];
    for (const lod of (gc || def.interior ? [0] : [0, 1]) as Lod[]) {
      // ground cover per chunk; LOD0 per island; LOD1 merged across islands
      const bucket = gc ? store.chunkId[i] : lod === 1 ? ALL_ISLANDS : store.islandId[i];
      const variant = lod === 1 ? lod1Variant(defIndex, store.variant[i]) : store.variant[i];
      const key = groupKey(defIndex, variant, gc, bucket, lod);
      const g = keys.get(key);
      if (!g) {
        const members = Int32Array.of(i);
        const made = makeGroup(
          def,
          defIndex,
          variant,
          lod,
          bucket,
          gc,
          members,
          placeFrom(members),
          grownCapacity(1),
        );
        made.instantShow = instantEdits;
        sl.push({ g: made, k: 0 });
        // ground cover is gated by `update`; the rest follows the current tier now
        if (!gc && tier >= 0) {
          if (wantsVisible(made, tier)) show(made, time, instantEdits);
          else hide(made);
        }
        keys.set(key, made);
        st.created++;
        stats.groups = groups.length;
      } else {
        const k = g.mesh.count;
        if (k >= g.capacity) {
          grow(g, grownCapacity(k + 1));
          st.grown++;
        }
        const m = new Int32Array(k + 1);
        m.set(g.members);
        m[k] = i;
        g.members = m;
        g.mesh.count = k + 1;
        if (g.blobs) g.blobs.count = k + 1;
        const aSeed = g.mesh.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
        (aSeed.array as Float32Array)[k] = unitHash(d.seed, i, defIndex);
        aSeed.needsUpdate = true;
        writeSlot(g, k, i, false);
        setAppear(g, k, appearNow(g, time));
        sl.push({ g, k });
      }
    }
    slots.set(i, sl);
    if (gc) stats.groundCover++;
    else stats.instances++;
    st.appended++;
  };

  /** Cluster cells currently hidden because they lost their last tree. */
  const emptyCells = new Set<number>();
  /** Blob instance of cluster cell `c` (zero scale when the cell lost its last tree). */
  const writeCell = (g: Group, k: number, c: ClusterCell, rotY: number, time: number): void => {
    _p.set(c.x, c.y, c.z);
    _q.setFromAxisAngle(_axis, rotY);
    const scale = c.n ? clusterScale(c.n, c.kind) : 0;
    _s.setScalar(scale);
    _m.compose(_p, _q, _s);
    g.mesh.setMatrixAt(k, _m);
    g.mesh.instanceMatrix.addUpdateRange(k * 16, 16);
    g.mesh.instanceMatrix.needsUpdate = true;
    if (g.blobs) writeBlobMatrix(g.blobs, k, c.x, c.y, c.z, rotY, blobRadius(g.def, scale));
    touched.add(g);
    if (!c.n) emptyCells.add(c.key);
    else if (emptyCells.delete(c.key)) setAppear(g, k, appearNow(g, time));
  };
  /** Hide blob slot `k` for good (its cell moved to another colour class). */
  const zeroSlot = (g: Group, k: number): void => {
    g.mesh.getMatrixAt(k, _m);
    _m.decompose(_p, _q, _s);
    _m.compose(_p, _q, _s.setScalar(0));
    g.mesh.setMatrixAt(k, _m);
    g.mesh.instanceMatrix.addUpdateRange(k * 16, 16);
    g.mesh.instanceMatrix.needsUpdate = true;
    touched.add(g);
  };
  /** Re-derive the T0 cluster blobs of the touched clusterable store indices (TASK-213). */
  const rewriteClusters = (indices: readonly number[], time: number): number => {
    if (!blobDef) return 0;
    const idx = indices.filter(
      (i) => i >= 0 && i < store.count && (store.flags[i] & PropFlag.clusterable) !== 0,
    );
    if (!idx.length) return 0;
    const cells = clusters.update(store, idx);
    for (const c of cells) {
      const sl = cellSlot.get(c.key);
      const cls = c.n && blobColors ? blobColors.classOf(c) : (sl?.cls ?? '');
      if (sl && sl.cls === cls) {
        writeCell(sl.g, sl.k, c, sl.rotY, time);
        continue;
      }
      if (!c.n || !blobColors) continue;
      // new cell, or its kind mix moved to another colour class: the old slot stays hidden
      if (sl) zeroSlot(sl.g, sl.k);
      const rotY = cellRotY(c);
      const g = blobGroups.get(cls);
      if (!g) {
        const made = makeGroup(
          blobDef,
          PROP_DEF_INDEX.treeBlob,
          blobColors.shapeOf(cls),
          0,
          ALL_ISLANDS,
          false,
          Int32Array.of(-1),
          (_k, o) => {
            o.x = c.x;
            o.y = c.y;
            o.z = c.z;
            o.rotY = rotY;
            o.scale = clusterScale(c.n, c.kind);
          },
          grownCapacity(1),
          blobColors.geometryOf(cls),
        );
        made.instantShow = instantEdits;
        if (tier >= 0) {
          if (wantsVisible(made, tier)) show(made, time, instantEdits);
          else hide(made);
        }
        blobGroups.set(cls, made);
        cellSlot.set(c.key, { g: made, k: 0, rotY, cls });
        emptyCells.delete(c.key);
        stats.groups = groups.length;
      } else {
        const k = g.mesh.count;
        if (k >= g.capacity) grow(g, grownCapacity(k + 1));
        const m = new Int32Array(k + 1).fill(-1);
        m.set(g.members);
        g.members = m;
        g.mesh.count = k + 1;
        if (g.blobs) g.blobs.count = k + 1;
        writeCell(g, k, c, rotY, time);
        setAppear(g, k, appearNow(g, time));
        cellSlot.set(c.key, { g, k, rotY, cls });
      }
      if (!sl) stats.instances++;
    }
    return cells.length;
  };

  // ---- merged contact blobs (TASK-373 / TASK-406 draw-call budget): every group keeps its own
  // blob InstancedMesh as CPU state (matrices + shared aAppear, written by every path above), but
  // only one merged mesh per LOD draws them: the visible groups' blobs concatenated, re-copied when
  // a group's visibility, count, matrices or appear values changed (attribute versions). LOD0 used
  // to draw one call per (def, variant, island) group; that was ~35 of the ~340 calls of a close
  // sky-craft frame.
  // TASK-611: LOD1 stays armed under LOD0, so a far-view def's blobs come from its LOD1 group only;
  // a LOD0-only group (tier 2–3, interiors) adds its blobs while some instance is in its band.
  const blobDraws = (g: Group, lod: Lod): boolean =>
    g.lod === lod && !!g.blobs && g.visible && (lod === 1 || (!hasLod1View(g.def) && g.inReach));
  const blobMerge = (lod: Lod) => {
    let mesh: THREE.InstancedMesh | null = null;
    let appear: THREE.InstancedBufferAttribute | null = null;
    let lastSig = -1;
    const dispose = (): void => {
      if (!mesh) return;
      root.remove(mesh);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh = null;
    };
    d.scope.defer(dispose);
    const sync = (): void => {
      let sig = 0;
      let total = 0;
      let src: THREE.InstancedMesh | null = null;
      for (const g of groups) {
        const b = g.blobs;
        if (!b || !blobDraws(g, lod)) continue;
        src = b;
        sig = (Math.imul(sig, 31) + b.id) | 0;
        sig = (Math.imul(sig, 31) + b.count) | 0;
        sig = (Math.imul(sig, 31) + b.instanceMatrix.version) | 0;
        sig = (Math.imul(sig, 31) + g.appear.version) | 0;
        total += b.count;
      }
      sig = (Math.imul(sig, 31) + total) | 0;
      if (sig === lastSig) return;
      lastSig = sig;
      if (!src || !total) {
        if (mesh) mesh.visible = false;
        return;
      }
      if (!mesh || mesh.instanceMatrix.count < total) {
        dispose();
        const cap = grownCapacity(total);
        const geo = new THREE.InstancedBufferGeometry();
        const base = src.geometry;
        geo.setAttribute('position', base.getAttribute('position'));
        geo.setAttribute('uv', base.getAttribute('uv'));
        geo.setIndex(base.index);
        appear = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
        appear.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aAppear', appear);
        mesh = new THREE.InstancedMesh(geo, src.material, cap);
        mesh.renderOrder = src.renderOrder;
        mesh.frustumCulled = true;
        mesh.name = `props:L${lod}:blobs`;
        root.add(mesh);
      }
      const mat = mesh.instanceMatrix.array as Float32Array;
      const app = appear!.array as Float32Array;
      let off = 0;
      for (const g of groups) {
        const b = g.blobs;
        if (!b || !blobDraws(g, lod)) continue;
        mat.set((b.instanceMatrix.array as Float32Array).subarray(0, b.count * 16), off * 16);
        app.set((g.appear.array as Float32Array).subarray(0, b.count), off);
        off += b.count;
      }
      mesh.count = total;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      appear!.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    return sync;
  };
  const syncNearBlobs = blobMerge(0);
  const syncFarBlobs = blobMerge(1);

  // ---- far structure merge (TASK-407, far-merge.ts): at tiers 0–1 one pre-transformed mesh per
  // (island, material class, tier class) replaces the LOD1 groups, but only while every instance
  // is settled — bloom-ins, removal fades and click reactions (instance matrices written from
  // outside) draw through the groups, so the swap itself is pixel-neutral.
  const closeUp = d.closeUpMerges ?? d.castShadows;
  const nearFrom = 1;
  /** Bit t: the group is armed at tier t (t ≥ `from`). */
  const tierBits = (g: Group, from: number): number => {
    let bits = 0;
    for (let t = from; t <= 3; t++) if (wantsVisible(g, t)) bits |= 1 << t;
    return bits;
  };
  const far = d.mergedMaterialFor
    ? createFarMerge({
        scope: d.scope,
        root,
        store,
        castShadows: d.castShadows,
        materialsFor: (def) => d.mergedMaterialFor!(def, 1),
        // TASK-611: LOD1 is armed at every tier (behind LOD0 close up), so the merge serves all four
        tierMask: (g) => tierBits(g as Group, 0),
        tiers: 0b1111,
        // close up the LOD1 left over is far past the shadow box (the view-fitted map, shadows.ts)
        shadowTiers: 0b0011,
      })
    : null;
  if (far) for (let i = 0; i < store.count; i++) far.markDirty(store.islandId[i]);
  // ---- near structure merge (TASK-476, D-061): the same pre-transformed merge at tiers 2–3 over
  // the SMALL LOD0 groups of an island (HQ's culture gates / stalls / pennant cuts / crates,
  // Design's kit, benches, lanterns, …): one mesh per (island, material class, tier class)
  // instead of one InstancedMesh (+ shadow pass) per (def, variant). Same settled rule as the far
  // merge, per island: an island is built once the camera comes within NEAR_MERGE.reach of its
  // groups (close views see one or two islands; the rest keep their groups and cost no memory).
  const near = d.mergedMaterialFor
    ? createFarMerge({
        scope: d.scope,
        root,
        store,
        castShadows: d.castShadows,
        materialsFor: (def) => d.mergedMaterialFor!(def, 0),
        tierMask: (g) => tierBits(g as Group, nearFrom),
        tiers: 0b1110,
        name: 'near',
        islandOf: (g) => (g as Group).bucket,
      })
    : null;
  if (near) for (let i = 0; i < store.count; i++) near.markDirty(store.islandId[i]);
  /**
   * A LOD0 group the near merge may take: per island, not ground cover / cluster proxy / tree,
   * casting like the merged mesh, at most `nearMaxVerts` pre-transformed vertices, and windy
   * only at unit scale (merged wind sway measures the pivot height in world units).
   */
  const nearCandidate = (g: Group): boolean => {
    if (g.lod !== 0 || g.groundCover || g.bucket === ALL_ISLANDS) return false;
    if ((g.members.length && g.members[0] < 0) || g.casts !== d.castShadows) return false;
    if ((g.def.flags & PropFlag.clusterable) !== 0) return false;
    if (g.members.length * vertexCount(g.mesh.geometry) > nearMaxVerts) return false;
    if ((g.def.flags & PropFlag.windy) !== 0)
      for (const i of g.members) if (store.scale[i] !== 1) return false;
    return true;
  };
  let nearList: Group[] = [];
  let nearListLen = -1;
  const nearGroups = (): Group[] => {
    if (nearListLen !== groups.length) {
      nearListLen = groups.length;
      nearList = near ? groups.filter(nearCandidate) : [];
    }
    return nearList;
  };
  /**
   * Dirty islands with a near-merge group within reach of the camera: its material's fade-out
   * distance, at most NEAR_MERGE.reach (tier-0 structures never fade; without the cap every
   * island in view would be built).
   */
  const nearIslands = (list: readonly Group[], cam: THREE.Vector3): Set<number> => {
    const out = new Set<number>();
    for (const g of list) {
      if (out.has(g.bucket) || !near?.dirty.has(g.bucket)) continue;
      const sph = g.mesh.boundingSphere;
      const mat = g.mesh.material as { fade?: { uFadeFar: { value: number } } };
      const reach = Math.min(mat.fade?.uFadeFar.value ?? Infinity, NEAR_MERGE.reach);
      if (!sph || cam.distanceTo(sph.center) - sph.radius < reach) out.add(g.bucket);
    }
    return out;
  };
  let farList: Group[] = [];
  let farListLen = -1;
  /** LOD1 groups across islands (the merge candidates). */
  const farGroups = (): Group[] => {
    if (farListLen !== groups.length) {
      farListLen = groups.length;
      farList = groups.filter(
        (g) =>
          g.lod === 1 &&
          !g.groundCover &&
          g.bucket === ALL_ISLANDS &&
          !(g.members.length && g.members[0] < 0),
      );
    }
    return farList;
  };
  /** Attribute versions of the LOD1 groups after the batcher's own writes. */
  const seen = new Map<Group, { mesh: THREE.InstancedMesh; m: number; a: number }>();
  const note = (list: readonly Group[]): void => {
    for (const g of list) {
      const m = g.mesh.instanceMatrix.version;
      const a = g.appear.version;
      const s = seen.get(g);
      if (!s) seen.set(g, { mesh: g.mesh, m, a });
      else {
        s.mesh = g.mesh;
        s.m = m;
        s.a = a;
      }
    }
  };
  const snapshot = (): void => {
    if (far) note(farGroups());
    note(nearGroups());
  };
  /** True when someone else (click reactions) wrote a group of `list` since `snapshot`. */
  const touchedOutside = (list: readonly Group[]): boolean => {
    for (const g of list) {
      const s = seen.get(g);
      if (
        !s ||
        s.mesh !== g.mesh ||
        s.m !== g.mesh.instanceMatrix.version ||
        s.a !== g.appear.version
      )
        return true;
    }
    return false;
  };
  const markEdited = (i: number): void => {
    far?.markIndex(i, store.islandId[i]);
    near?.markIndex(i, store.islandId[i]);
  };
  /**
   * TASK-611: the LOD1 materials carry the hand-over polygon offset (prop-materials); it is on only
   * while LOD0 is armed (T1+), so T0 draws at exactly its old depth.
   */
  const lod1Behind = (): void => {
    const on = tier >= 1;
    const set = (m: THREE.Material | THREE.Material[]): void => {
      for (const x of Array.isArray(m) ? m : [m])
        if (x.polygonOffsetFactor || x.polygonOffsetUnits) x.polygonOffset = on;
    };
    for (const g of groups) if (g.lod === 1) set(g.mesh.material);
    if (far) for (const m of far.meshes) set(m.mesh.material);
  };
  const syncFar = (time: number, cam?: THREE.Vector3): void => {
    if (!far) return;
    const fg = farGroups();
    if (touchedOutside(fg)) settleAt = Math.max(settleAt, time + OUTSIDE_GRACE_SECONDS);
    const settled = tier >= 0 && !popQueue.length && !pending.length && time >= settleAt;
    // a fresh close-up view builds the far merge only with `closeUpMerges` (its memory)
    if (settled && far.dirty.size && (tier <= 1 || closeUp)) {
      far.rebuild(fg);
      lod1Behind();
    }
    // without the camera skip pass nothing else restores a group mesh hidden by the merge
    if (!cam) for (const g of fg) g.mesh.visible = g.visible;
    far.sync(fg, tier, settled, cam);
  };
  /** Island of the near-merge group whose centroid is nearest the orbit focus (−1: none). */
  const focusIsland = (list: readonly Group[], fx: number, fz: number): number => {
    let best = -1;
    let bd = Infinity;
    for (const g of list) {
      const dd = (g.cx - fx) ** 2 + (g.cz - fz) ** 2;
      if (dd < bd) [bd, best] = [dd, g.bucket];
    }
    return best;
  };
  /** Islands merged at T1 from their T1-armed groups only (low): rebuilt in full from T2. */
  const partial = new Set<number>();
  const syncNear = (time: number, fx: number, fz: number, cam?: THREE.Vector3): void => {
    if (!near) return;
    const ng = nearGroups();
    if (touchedOutside(ng)) settleAt = Math.max(settleAt, time + OUTSIDE_GRACE_SECONDS);
    const settled = tier >= nearFrom && !popQueue.length && !pending.length && time >= settleAt;
    if (!settled) near.cancel();
    else if (near.dirty.size) {
      const want = cam ? nearIslands(ng, cam) : null;
      const accepts = want ? (island: number): boolean => want.has(island) : undefined;
      let list: readonly Group[] = ng;
      if (want && tier === 1 && !closeUp) {
        // low T1 (see `closeUpMerges`): the island in focus, its T1-armed groups
        const f = focusIsland(ng, fx, fz);
        for (const island of [...want]) if (island !== f) want.delete(island);
        if (want.size) {
          partial.add(f);
          list = ng.filter((g) => wantsVisible(g, 1));
        }
      }
      const clock = d.sliceNow;
      if (clock) {
        const end = clock() + NEAR_MERGE.sliceMs;
        near.rebuildSlice(list, accepts, () => clock() < end);
      } else near.rebuild(list, accepts);
    }
    if (!cam) for (const g of ng) g.mesh.visible = g.visible;
    near.sync(ng, tier, settled, cam);
  };

  const batcher: PropBatcher = {
    group: root,
    stats,
    groups,
    setTier(t, time) {
      const first = tier < 0;
      tier = t;
      for (const g of groups) {
        if (g.groundCover) continue; // gated by update()
        if (wantsVisible(g, t)) show(g, time, first);
        else hide(g);
      }
      if (t >= 2 && near) {
        for (const island of partial) near.markDirty(island);
        partial.clear();
      }
      lod1Behind();
      snapshot();
    },
    update(time, fx, fz, cam, view) {
      if (cam) (lastCam ??= new THREE.Vector3()).copy(cam);
      // ground cover: only chunks near the focus, from its arm tier (T2; the band opens at T2)
      if (tier >= 0) {
        for (const g of groups) {
          if (!g.groundCover) continue;
          if (tier < armTier(g.def)) {
            hide(g);
            continue;
          }
          const ccx =
            (g.bucket % CHUNKS_PER_SIDE) * CHUNK_SIZE -
            (CHUNKS_PER_SIDE * CHUNK_SIZE) / 2 +
            CHUNK_SIZE / 2;
          const ccz =
            Math.floor(g.bucket / CHUNKS_PER_SIDE) * CHUNK_SIZE -
            (CHUNKS_PER_SIDE * CHUNK_SIZE) / 2 +
            CHUNK_SIZE / 2;
          const dist = Math.hypot(ccx - fx, ccz - fz);
          if (dist < gcRadius + CHUNK_SIZE * 0.71) show(g, time, firstUpdate);
          else hide(g);
        }
      }
      firstUpdate = false;
      if (cam)
        for (const g of groups) {
          if (!g.visible) continue;
          // the dither band the group's material actually fades with (no fade → always drawn);
          // both ramp directions (TASK-611: LOD1's inverted hand-over ramp)
          const band = bandOf(g);
          const sph = g.mesh.boundingSphere;
          const c = sph ? cam.distanceTo(sph.center) : 0;
          const r = sph ? sph.radius : Infinity;
          range[0] = c - r;
          range[1] = c + r;
          // the sphere straddles a band edge: measure the instances (TASK-678)
          if (
            band &&
            sph &&
            c - r < Math.max(band[0], band[1]) &&
            c + r > Math.min(band[0], band[1])
          )
            instanceRange(g, cam, range);
          const nearest = range[0];
          const farthest = range[1];
          // `inReach` keeps the sphere test: it gates the group's contact blobs (merged, not
          // faded), which TASK-678 leaves as they were
          g.inReach = !band || bandReaches(c - r, c + r, band);
          g.mesh.visible = !band || bandReaches(nearest, farthest, band);
          // the depth material cuts at half fade (vFade < 0.5): past that every caster fragment is
          // discarded, so the shadow pass would only cost a draw call (TASK-435)
          // LOD1 casts at T0–T1 only: close up what is left of it (past the hand-over band, or
          // tree LOD1 inside its LOD0 canopy) lies beyond the view-fitted shadow box or under
          // LOD0's own shadow, and its all-islands groups would cost a shadow pass each (TASK-611)
          // T0–T1: a LOD0 group wholly past the LOD1 cast cut leaves its shadow to LOD1 (TASK-652)
          g.mesh.castShadow =
            g.casts &&
            (g.lod === 0 || tier <= 1) &&
            (!band || bandCasts(nearest, farthest, band)) &&
            !(g.lod === 0 && tier <= 1 && lod1CastsPast(g.def, nearest));
          // no shadow to cast: the main pass alone decides, by the instances in view (TASK-678)
          if (g.mesh.visible && view && sph && !g.mesh.castShadow && g.mesh.frustumCulled) {
            _groupSph.copy(sph).applyMatrix4(g.mesh.matrixWorld);
            if (view.intersectsSphere(_groupSph) && !instanceInView(g, view))
              g.mesh.visible = false;
          }
        }
      // removal fades that are over → zero-scaled instances (TASK-211)
      if (pending.length) {
        const keep: typeof pending = [];
        for (const p of pending) {
          if (time >= p.at) writeSlot(p.g, p.k, p.i, true);
          else keep.push(p);
        }
        pending = keep;
        flushTouched();
      }
      // drain pops
      let n = 0;
      while (popQueue.length && n < BLOOM_IN.maxPerFrame) {
        const { g, k } = popQueue.shift()!;
        const arr = g.appear.array as Float32Array;
        if (arr[k] >= HIDDEN_APPEAR) {
          const stagger = unitHash(d.seed, k, 31) * (BLOOM_IN.staggerMs / 1000);
          arr[k] = time + stagger;
          g.appear.needsUpdate = true;
          settleAt = Math.max(settleAt, arr[k] + SETTLE_SECONDS);
        }
        n++;
      }
      let vis = 0;
      for (const g of groups) if (g.visible) vis += g.mesh.count;
      stats.visibleInstances = vis;
      d.counters.instances = vis;
      d.counters.groundCover =
        tier >= 3
          ? groups.reduce((a, g) => a + (g.groundCover && g.visible ? g.mesh.count : 0), 0)
          : 0;
      syncNearBlobs();
      syncFarBlobs();
      syncFar(time, cam);
      syncNear(time, fx, fz, cam);
      snapshot();
    },
    slotsOf(i) {
      return maps().slots.get(i);
    },
    clusters,
    farMerge: far,
    nearMerge: near,
    rewrite(indices, time) {
      const st: RewriteStats = {
        updated: 0,
        appended: 0,
        removed: 0,
        restored: 0,
        grown: 0,
        created: 0,
        clusters: 0,
      };
      const { slots } = maps();
      for (const i of indices) {
        if (i < 0 || i >= store.count) continue;
        const def = PROP_DEFS[store.defId[i]];
        if (!def) continue;
        markEdited(i);
        const removed = (store.flags[i] & PropFlag.removed) !== 0;
        const sl = slots.get(i);
        if (!sl) {
          if (!removed) append(i, time, st);
          continue;
        }
        const wasRemoved = removedIdx.has(i);
        if (removed) {
          if (wasRemoved) continue; // already hidden (or fading)
          for (const { g, k } of sl) {
            if (g.visible && d.softAppear && !instantEdits) {
              // reverse bloom-in; zero-scaled by `update` when the fade is over
              writeSlot(g, k, i, false);
              setAppear(g, k, encodeAppearOut(time));
              pending.push({ g, k, i, at: time + APPEAR_OUT_SECONDS });
            } else writeSlot(g, k, i, true);
          }
          removedIdx.add(i);
          st.removed++;
          continue;
        }
        for (const { g, k } of sl) {
          if (wasRemoved) {
            cancelPending(g, k);
            setAppear(g, k, appearNow(g, time));
          }
          writeSlot(g, k, i, false);
        }
        if (wasRemoved) {
          removedIdx.delete(i);
          st.restored++;
        } else st.updated++;
      }
      st.clusters = rewriteClusters(indices, time);
      flushTouched();
      syncNearBlobs();
      syncFarBlobs();
      snapshot();
      return st;
    },
  };
  return batcher;
}

/** Vertices drawn per instance. */
const vertexCount = (g: THREE.BufferGeometry): number =>
  (g.index ?? g.getAttribute('position')).count;

/** Canopy stats of a built prop geometry (clusters.ts `canopyStats`). */
export function geoStats(g: THREE.BufferGeometry): CanopyStats {
  const ao = g.getAttribute('ao');
  return canopyStats(
    g.getAttribute('position').array,
    floatArray(g.getAttribute('color')),
    ao ? floatArray(ao) : null,
    g.index ? g.index.array : null,
  );
}

/**
 * Smaller GPU buffers for a prop LOD geometry (TASK-478, D-061): `normal` as 16-bit normalized
 * (the far merge's precision, < 0.002°) and the scalar weights `emissive` / `ao` / `wind` as
 * 16-bit unsigned normalized when they lie in [0, 1] (step 1.5e-5). Shaders read the same floats;
 * CPU readers go through `getX` / `fromBufferAttribute` (de-normalized) or `floatArray`. Position
 * stays float32; colour too unless `color` (TASK-678, low: 16-bit unsigned normalized when every
 * channel lies in [0, 1]; `sameGeometry` compares like with like, `geoStats` reads `floatArray`).
 */
export function compactAttributes(g: THREE.BufferGeometry, color = false): THREE.BufferGeometry {
  const n = g.getAttribute('normal');
  if (n instanceof THREE.BufferAttribute && n.array instanceof Float32Array) {
    const src = n.array;
    const dst = new Int16Array(src.length);
    for (let k = 0; k < src.length; k++)
      dst[k] = Math.round(Math.max(-1, Math.min(1, src[k])) * 32767);
    g.setAttribute('normal', new THREE.BufferAttribute(dst, n.itemSize, true));
    releaseArray(src);
  }
  for (const name of color ? ['emissive', 'ao', 'wind', 'color'] : ['emissive', 'ao', 'wind']) {
    const a = g.getAttribute(name);
    if (!(a instanceof THREE.BufferAttribute) || !(a.array instanceof Float32Array)) continue;
    const src = a.array;
    let ok = true;
    for (let k = 0; k < src.length && ok; k++) ok = src[k] >= 0 && src[k] <= 1;
    if (!ok) continue;
    const dst = new Uint16Array(src.length);
    for (let k = 0; k < src.length; k++) dst[k] = Math.round(src[k] * 65535);
    g.setAttribute(name, new THREE.BufferAttribute(dst, a.itemSize, true));
    releaseArray(src);
  }
  return g;
}

/** The float values of a (possibly normalized) attribute. */
function floatArray(
  a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): ArrayLike<number> {
  if (!a.normalized) return a.array;
  const out = new Float32Array(a.count * a.itemSize);
  for (let k = 0; k < a.count; k++)
    for (let c = 0; c < a.itemSize; c++) out[k * a.itemSize + c] = a.getComponent(k, c);
  return out;
}

/** Same vertex data (position + colour, same index) — a def's LOD1 variants that never differ. */
function sameGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  if (a === b) return true;
  if ((a.index?.count ?? -1) !== (b.index?.count ?? -1)) return false;
  for (const name of ['position', 'color']) {
    const x = a.getAttribute(name)?.array;
    const y = b.getAttribute(name)?.array;
    if (!x || !y || x.length !== y.length) return false;
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return false;
  }
  return true;
}

/** Contact-blob radius under a prop (ART_BIBLE §1: 0.6 × footprint, ×1.6 for the soft edge). */
function blobRadius(def: PropDef, scale: number): number {
  return (def.contact ? def.contact[0] : def.footprint * 0.6 * 1.6) * scale;
}
const blobSquash = (def: PropDef): number => (def.contact ? def.contact[1] / def.contact[0] : 1);
