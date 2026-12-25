/**
 * Terrain look tunables (ART_BIBLE §1 faceting, §2 palette). Pure data — the
 * mesher (render/terrain) reads these; hex values come from the palette.
 */
import {
  CLIFF_STRATA,
  EMISSIVE,
  FIELDS,
  FOLIAGE,
  GRASS,
  HAY,
  ROCK,
  SAND,
  WATER,
} from './palette.ts';

export const TERRAIN_COLORS = {
  sandDry: SAND.dry,
  sandWet: SAND.wet,
  sandBlack: SAND.black,
  /** Grass by height band: [beach, mid, hill]; crests lerp toward `tip`. */
  grassBands: [GRASS[3], GRASS[2], GRASS[1]] as const,
  /** The low stop leans cool by this much toward `grassFoot` (plateau foot / lip, ART_BIBLE P4). */
  grassFoot: FOLIAGE.deciduous[2],
  grassFootMix: 0.3,
  grassTip: GRASS[0],
  /** Meadow = grass lerped toward this by `meadowMix` (lighter / yellower). */
  meadowTint: GRASS[0],
  meadowMix: 0.3,
  /** Forest floor = GRASS[3] × this. */
  forest: GRASS[3],
  forestDarken: 0.9,
  field: HAY,
  /** Patchwork hues by world.fieldColor (1 + index); `field` when a cell has none. */
  fields: FIELDS,
  /** Field = grass lerped toward its patch hue by this (strong enough to read at T1). */
  fieldMix: 0.8,
  /** Rock by slope: gentle → steep. */
  rock: [ROCK[0], ROCK[1], ROCK[2]] as const,
  cliffStrata: [CLIFF_STRATA[0], CLIFF_STRATA[1]] as const,
  path: '#D4C3A0',
  plaza: '#CDBFA6',
  crater: '#6A5F6B',
  /** Seabed below the wet-sand ramp; muted blue-grey so the shallow ring reads turquoise. */
  seabed: '#5C7E8E',
  /** Deep seabed (fades in toward −20 u). */
  seabedDeep: '#4D6E80',
  /** Shelf under a wall foot (TASK-616, `GROUND_SHORE`): darker and greener, meets the lagoon water. */
  seabedShelf: '#3E6A66',
} as const;

/** Debug semantic mask colours (VISUAL_QA mask metrics). Output unlit, exact. */
export const TERRAIN_MASK = {
  land: '#50C878',
  wetSand: '#E3BE84',
  rock: '#8A909C',
  seabed: WATER.deep,
} as const;

export const TERRAIN_SHAPE = {
  /**
   * Grass colour ramp position t (TASK-614, G2), relative to the island's own size so a 5–7 u
   * bluff island shows it too: `grassHeightWeight` × smoothstep over [grassBandLowFrac,
   * grassBandHighFrac] of the island peak + `grassInlandWeight` × smoothstep from the lip
   * (`grassInland[0]` u of shore distance) to `grassInland[1]` × the island radius inland. Foot and
   * lip → the dark cool low stop, crests / the plateau heart → the light warm high stop.
   */
  grassBandLowFrac: 0.25,
  grassBandHighFrac: 0.95,
  grassInland: [1.5, 0.42] as const,
  grassHeightWeight: 0.55,
  grassInlandWeight: 0.6,
  /** Underwater ramp: wet sand down to `wetDepth`, seabed below `seabedDepth`, deep seabed at `deepDepth`. */
  wetDepth: 3,
  seabedDepth: 6,
  deepDepth: 20,
  /** Rock colour slope range (gradient magnitude). */
  rockSlope: [0.55, 1.4] as const,
  /** Crest lightening toward grass tip (0..1) at full convexity. */
  crestTip: 0.2,
  crestScale: 1.2,
} as const;

export const TERRAIN_AO = {
  /** Max darkening (fraction of lightness). ART_BIBLE: −15…−25 %. */
  max: 0.25,
  /** Concavity (u) giving full crease term. */
  creaseFull: 0.35,
  creaseWeight: 0.7,
  /** Horizon term: 8 directions × `steps` samples of `stepCells` grid cells. */
  steps: 3,
  stepCells: 1,
  horizonWeight: 0.8,
  /** Mean horizon elevation slope (rise/run) giving full horizon term. */
  horizonFull: 0.4,
  /** Shade leans cool: at full occlusion r −x, b +x (fraction of the darkening). */
  coolShift: 0.3,
  /** Sand takes only this fraction of the crease term (open beaches stay bright). */
  sandScale: 0.35,
  /**
   * Sand's horizon term (TASK-617): a beach at a bluff foot sees the wall rise beside it and takes
   * this fraction of it (open beaches have no horizon, so they stay bright).
   */
  sandHorizonScale: 1,
  /**
   * Rock takes this fraction of the occlusion (TASK-617): the horizon term reads a planar cone
   * slope as occluded, which doubled the hemisphere's own darkening and sank the Emberpeak shade
   * side to near-black at golden hour.
   */
  rockScale: 0.5,
} as const;

/**
 * Cliff facets (M14b risk #1, TASK-371): on steep ground the shading normal blends to the flat
 * normal of the 2 u grid triangle under the fragment (independent of the mesh level, so no LOD
 * pop), keeping cliffs carved while hills stay smooth. `ny` = facet normal y: smooth above
 * ny[1], fully faceted below ny[0] (M14b polish: only near-vertical, tall walls).
 */
export const TERRAIN_FACETS = {
  ny: [0.3, 0.5] as const,
  /**
   * Relief gate (u): height range of the 6 u neighbourhood (corners ±2–3 cells) below which no
   * facets show, so low ridges (atoll ring, 3 u) and terrace walls stay smooth; the sea stack's
   * walls (18–30 u) keep a carved facet. Facets show on rock / cliff / crater ground only.
   */
  relief: [9, 15] as const,
  /** Max blend toward the flat facet normal (strata / cracks carry the rest of the carving). */
  strength: 0.65,
  /**
   * The 4 u far mesh level shades with the height texture's slope over this span (u, central
   * difference) instead of its own laid-back normal (TASK-486 ladder far drift on cliff islands).
   */
  slopeSpan: 2,
} as const;

/**
 * Distance LOD (M14b D-030, TASK-371). Chunks pick a mesh level by camera distance (u, to the
 * chunk's bounding box), not by tier. The world grid stays 2 u; every level samples the smooth
 * Catmull-Rom surface (shared/terrain-sample.ts).
 */
export const TERRAIN_LOD = {
  /** Mesh stride per level in u, coarse → fine. */
  strides: [4, 2, 1, 0.5] as const,
  /** bands[k]: distance below which level k + 1 replaces level k (4 u ≥ 300, 2 u ≥ 120, 1 u ≥ 40). */
  bands: [300, 120, 40] as const,
  /** Switch finer below band × (1 − h), coarser above band × (1 + h). */
  hysteresis: 0.1,
  /**
   * Geomorph: odd vertices of level k blend to level k − 1 over this fraction of the band's
   * length, ending at band × (1 − h), so a level switch never moves a vertex.
   */
  morph: 0.2,
  /** Finest level per quality: low 2 u, medium 1 u, high 0.5 u. */
  finest: { low: 1, medium: 2, high: 3 } as const,
  /** At most this many chunks at 0.5 u (the nearest win). */
  finestMaxChunks: 9,
  /** Interactive: a level is built ahead once the chunk is within band × (1 + prefetch). */
  prefetch: 0.35,
  /**
   * Cached chunk meshes per level (LRU; levels 0–1 are never evicted, nor a level drawn or wanted
   * this frame). 0.5 u: a 64 u chunk box within 36 u of the camera → at most 4 drawn.
   */
  cache: [Infinity, Infinity, 20, 6] as const,
  /** Interactive level builds per frame (capture builds synchronously). */
  buildsPerFrame: 2,
  /** Merge rule: an island's chunks draw as ONE mesh of this level while all of them are at it. */
  mergeLevel: 0,
  /** Skirt depth below the edge vertex, u (+ half the larger height step along the edge). */
  skirt: 2,
  /**
   * TASK-694 quad split: a free quad takes the anti diagonal (x1,z0)–(x0,z1) only when its height
   * difference is this much (u) smaller than the main one's, so flat ground keeps the old split and
   * near ties can't flip between the CPU mesh and the shader's half-float facet twin.
   */
  splitBias: 0.1,
  /** Chunks whose every sample is below this are skipped (deep sea). */
  skipBelow: -35,
} as const;

export const TERRAIN_FX = {
  /** Fresnel rim strength × horizon colour (ART_BIBLE §3). */
  rim: 0.15,
  rimPower: 3,
  /**
   * Shallow caustics (TASK-596, terrain underwater term, medium / high): two octaves of animated
   * voronoi edges (F2 − F1 < `width` cells) on the seabed; octave 2 is `octave` × finer, `second`
   * strong and drifts the other way. `cell` u per octave-1 cell, `speed` = cell-point orbit rad/s.
   * Depth window (u below 0): fades in over `depth[0]`, full to `depth[1]`, gone by `depth[2]`.
   * Day-gated: × (1 − uNight) × smoothstep(`sunY`) on the key light height, so golden hour and
   * night carry none. Folds into a flat `farLift` × gain once the octave cells per pixel pass
   * `fade` (no shimmer at T1 / T0). `gain` = albedo brightening
   * (× (1 + gain · c)); the 0.55 lagoon alpha shows about half of it.
   * TASK-679 (the even "cracked glass" net on the HQ bay from above): `warp` bends the cell lattice
   * by value noise (`scale` u wavelength, `amount` cells) so cells grow and shrink across the bay;
   * `patch` scales the web by a slow noise field (`scale` u, drifting `drift` u/s) between
   * `range[0]` and `range[1]` (folds to its mean with the far lift); `bright` takes `bright.amount`
   * of the gain off where the seabed albedo luminance (linear) runs `bright.lum[0]` → `[1]`, so the
   * lines over pale sand stop going yellow-white.
   * TASK-686 (the net still read at island scale): `view` folds the web to its far lift by the
   * pixel's seabed footprint (geometric mean, cells per pixel) — W-sunken-noon ≈ 0.009, W16 ≈ 0.015,
   * HQ bay from 85 u ≈ 0.023, island overview at 105 u ≈ 0.04; `edge` gives every voronoi edge its
   * own width (`width` × range by edge hash), drops the weakest (`drop` hash ramp), swells lines
   * toward the junctions (`taper`, mid-edge → junction), `norm` restores the mean, `minPx` = the
   * thinnest line in pixels before it dims.
   */
  caustic: {
    gain: 0.6,
    cell: 2.6,
    octave: 1.9,
    second: 0.6,
    width: 0.16,
    speed: 0.85,
    depth: [0.08, 1.4, 3] as const,
    sunY: [0.5, 0.75] as const,
    fade: [0.05, 0.16] as const,
    farLift: 0.12,
    warp: { scale: 12, amount: 0.7 },
    patch: { scale: 9, drift: 0.06, range: [0.5, 1.5] as const },
    bright: { lum: [0.4, 0.75] as const, amount: 0.3 },
    view: [0.012, 0.028] as const,
    edge: {
      width: [0.45, 1.5] as const,
      drop: [0.12, 0.35] as const,
      taper: [0.6, 1.3] as const,
      norm: 1.15,
      minPx: 1.5,
    },
  },
  /** Shore lap: period s, advance u, SDF band u. */
  lapPeriod: 4.5,
  lapAdvance: 0.8,
  lapBand: 1.2,
  /** Inner edge of the lap: ramp from this far (u) before the reach to this far past it. */
  lapSoft: [0.5, 0.15] as const,
  /**
   * Wet sand = the sand's own colour × this (linear; TASK-713). It was a mix toward the default
   * wet-sand hex, which painted over the ground's shade and stood out as orange patches.
   */
  lapTint: [0.82, 0.76, 0.68] as const,
  /** Bilinear share of the sand zones over which the lap comes in at a rock / paving border. */
  lapShare: [0.35, 0.65] as const,
  /**
   * Detail / carving normal tilts: fraction of |n + t| given back to the albedo so a zero-mean
   * tilt does not darken the mean (1 = exact for the sun term; the hemisphere's constant part
   * does not need it).
   */
  tiltCompensation: 0.8,
  /** Land never darker than this HSL lightness (ART_BIBLE §2, plus margin). */
  minLandL: 0.14,
} as const;

/**
 * Emberpeak crater glow (D5, ART_BIBLE §7 #22 "lava glow 3 s, emissive 0.7–1.0, lights the crater
 * rim at night"): an emissive term on the crater walls in the terrain shader (no light). Strongest
 * on the crater floor, 0 at the rim (`radius` u around the crater anchor); `day` + `night` × night.
 */
export const CRATER_GLOW = {
  color: EMISSIVE.lava,
  radius: 9,
  day: 0.05,
  night: 0.5,
  pulse: [0.7, 1.0] as const,
  period: 3,
} as const;
