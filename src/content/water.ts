/**
 * Water tunables (TASK-103). Colours and band distances live in palette.ts
 * (WATER, WATER_BANDS); this file holds the shader's shape/motion numbers.
 * Pure data — the render layer turns these into GLSL #defines.
 */
export const WATER_SHADER = {
  /** Radial grid centred on the camera (ARCHITECTURE §3 "Water"). */
  grid: { rings: 48, segments: 64, innerRadius: 1, outerRadius: 3000, snap: 2 },
  /** ± soft edge of the colour bands in u. */
  bandSoft: 1.5,
  /** Smooth noise added to the shore distance before banding (± u) — hides SDF cell steps. */
  bandJitter: 0.8,
  /** Box-blur radius (u, 3 passes) of the leeward ring-scale field (D3: seams between islands'
   *  shelves and across bays blend over ≈ 2× this instead of cutting). */
  ringScaleBlur: 10,
  /**
   * Open-sea band smoothing (TASK-711). The shore distance is a hard minimum over all coasts, so
   * where the mid rings of neighbours meet it has a crease and the deep band showed pointed star
   * and wedge patches. Past the shallow ring (banded distance `from` → `to`) a crease is melted
   * toward a box blur of the field (radius `blur` u, 3 passes); `knee` u keeps the join smooth.
   * It only ever lowers the distance, so a ring that meets no other keeps its ART_BIBLE width.
   */
  bandSmooth: { blur: 20, from: 15, to: 24, knee: 2 },
  /**
   * Sheltered harbour water (M31 TASK-534, `harbourCalmMask`): lagoon cells on the coast side of a
   * breakwater arm within `reach` u of it; `foam` = the share taken off the lap and contact line.
   * HQ harbour quay (TASK-664; open crescent bay TASK-675, D-173): only the berth strip along the
   * quay, full out to `marinaBerth.across[0]` u from the water edge and gone by `[1]` (the boats
   * moor stern-to inside it), fading out toward the mouth over `ends[0]` → `[1]` u of quay from
   * either end; the open bay keeps its shore rings and foam.
   */
  harbourCalm: {
    reach: 14,
    foam: 0.65,
    marinaBerth: { across: [9, 14] as const, ends: [3, 16] as const },
  },
  /** Alpha per band: sand shows through near the beach. */
  alpha: { lagoon: 0.55, shallow: 0.8, deep: 0.97 },
  /** Seabed depth (u) range over which a steep drop forces deep alpha. */
  alphaDepth: [6, 16] as const,
  /**
   * Horizontal run (u) of the view ray under water before it meets the seabed, over which the
   * water turns opaque (TASK-453b). A low camera looking past a shelf drop sees nothing below
   * (deep chunks are skipped, TERRAIN_LOD.skipBelow) except the odd meshed chunk — a straight-edged
   * dark wedge in the shallow ring. Probed at the doubling steps below; no hit = beyond the last.
   */
  alphaRun: [24, 56] as const,
  /** Darkening (× colour) of near-shore bands where the seabed is actually deep. */
  depthDarken: { amount: 0.14, from: 4, to: 20 },
  /** Swell is 0 for shore distance < flatUntil and ramps to full by fullAt. */
  swellShore: { flatUntil: 2, fullAt: 12 },
  /** Shading-only exaggeration of the swell slope (the 0.15 u swell is nearly flat). */
  normalScale: 4,
  /** Scrolling ripple normals (shading + glints). */
  ripple: { scale: 0.35, strength: 0.18, speed: [0.21, 0.13] as const, fadeFrom: 60, fadeTo: 320 },
  /** Fresnel sky reflection: base + grazing weight. */
  fresnel: { base: 0.03, grazing: 0.25, max: 0.2, zenith: 0.35 },
  /** Light on the water: sun colour tint by day; how much of the hemisphere hue survives at night. */
  light: { sunTint: 0.2, nightTint: 0.3 },
  /** View-angle haze exponent: pow(1 − |viewDir.y|, k) toward the fog colour. */
  viewHazePow: 16,
  /**
   * Low-sun (golden/dusk) warm glitter path: active below sun y[1], full below y[0] (and with the
   * golden-hour ramp). Same model as the moon path (`glitter` below); `dayGlintFade` = how much of
   * the scattered high-sun glints the path replaces at full low sun / golden (D7: no confetti).
   */
  lowSun: {
    y: [0.15, 0.35] as const,
    lobe: { across: 520, along: 30 },
    sparkle: { density: 1.0, fraction: 0.5, radius: 0.13, rate: 0.55, gain: 3 },
    glow: 0.18,
    farGlow: 0.45,
    dayGlintFade: 0.9,
  },
  foam: {
    /** Shore lap (ART_BIBLE §7 #2): foam advances 0.8 u, 4.5 s, ease-out in / ease-in out. */
    lapPeriod: 4.5,
    lapAdvance: 0.8,
    lapInFraction: 0.4,
    /** Minimum on-screen width of the contact line in pixels (keeps the ring readable at T0). */
    minLinePx: 1.6,
    /** Travelling bands toward the shore. */
    bandSpacing: 3,
    bandPeriod: 4.5,
    bandFadeStart: 4,
    bandFadeEnd: 8,
    bandThreshold: 0.8,
    /** Crest dots in the shallow band: cells per u, fraction of cells lit, dot radius (cell units). */
    dotDensity: 1.2,
    dotFraction: 0.3,
    dotRadius: 0.14,
    /** Wave phase speed for riding the crests (= 28 u / 7 s). */
    dotDrift: 4,
    /**
     * Second foam band (TASK-596): a thinner broken ring outside the contact line, `gap` u from
     * the shore at full lap plus `advance` u at full retreat, trailing the first line's lap by
     * `lag` s; `width` u (± noise to `width[1]`), broken where the noise (`noiseScale` per u) is
     * under `breakUp`, `gain` of full foam. Gone in calm berths; fades out while the shore
     * distance per pixel goes `pxFade` (no aliased thin ring at T1 / T0).
     */
    second: {
      gap: 1.9,
      advance: 0.5,
      lag: 0.6,
      width: [0.22, 0.42] as const,
      noiseScale: 0.55,
      breakUp: [0.3, 0.5] as const,
      gain: 0.85,
      pxFade: [0.12, 0.35] as const,
    },
  },
  glint: {
    exponent: 300,
    strength: 2.5,
    goldenBoost: 1.8,
    /** Higher-frequency normal jitter that breaks the sun lobe into sparkles. */
    jitterScale: 1.4,
    jitter: 0.24,
    maskScale: 1.9,
    maskThreshold: [0.67, 0.77] as const,
    /**
     * TASK-679: near the camera a finer noise (`scale` per u, kept above `threshold`) cuts each
     * mask blob into a few sharp fragments, so inside the sun's mirror lobe the glints read as
     * glitter, not soft white flakes; fades out with the same footprint term as the jitter.
     */
    breakup: { scale: 6.5, threshold: [0.5, 0.62] as const },
  },
  /**
   * Moon glitter path (D6; ART_BIBLE §2 night "moon glitter streak"). A pixel can glint when the
   * facet normal needed to mirror the moon into the eye (the moon/view half vector) is close to
   * the swell normal: gaussian lobe on the half vector's tilt, `across` the path (sharp) and
   * `along` it (long) → a narrow streak toward the moon. Inside the lobe, sparse twinkling
   * sparkle cells (`density` cells per u, `fraction` lit at the lobe centre, `radius` in cell
   * units, `rate` twinkles/s, `gain` HDR) over a faint `glow`; once cells shrink below ~2 px the
   * sparkles fold into `farGlow`. `far` = distance fade (u) so the far sea stays calm.
   */
  moon: {
    /** How much of the swell / ripple normal tilts the path (low → a straight streak). */
    normal: [0.35, 0.1] as const,
    /**
     * Pixel footprint (u / px) over which the swell share fades out (TASK-453b): far away the
     * sharp `across` lobe traced the swell normal's contours — looped chalk streaks (W15).
     */
    swellFade: [0.17, 0.4] as const,
    lobe: { across: 900, along: 40 },
    sparkle: { density: 1.3, fraction: 0.6, radius: 0.11, rate: 0.6, gain: 2.4 },
    glow: 0.06,
    farGlow: 0.25,
    far: [160, 520] as const,
  },
  /**
   * Deep-sea texture (TASK-472 K5): two octaves of static value noise (base wavelength
   * `wavelength` u ≥ 60, second octave × `octave`) over the deep band only. Where the noise is
   * high an "abyss" darkens the band by `abyss.darken` of L; where it is low a "sand channel"
   * lifts it by `channel.lighten` and leans the hue toward the shallow blue-green (`channel.tint`
   * toward uShallow, luminance kept by the lift). L delta stays ≤ 8 % so it never reads as marble.
   */
  deepTexture: {
    wavelength: 95,
    octave: 2.3,
    abyss: { from: 0.56, to: 0.76, darken: 0.08 },
    channel: { from: 0.42, to: 0.26, lighten: 0.06, tint: 0.22 },
  },
  /**
   * High-sun glitter on the open sea (TASK-472 K5, the TASK-353 sun-glint debt): the same glitter
   * model as the moon path with a wide, short lobe, so by day the deep water carries a loose field
   * of sparkles toward the sun that folds into a faint sheen at map scale. Medium / high only
   * (`MAR_DETAIL`); fades out as the low-sun path takes over. TASK-596: the field also covers the
   * shallow and mid rings (`shallow` = lit-cell share there vs the deep band, `shallowLobe` = lobe
   * sharpness there, < 1 wider; sparkles only, no sheen; the lagoon over sand stays clear so
   * sparkles never read as foam).
   */
  daySun: {
    lobe: { across: 28, along: 14 },
    sparkle: { density: 0.9, fraction: 0.22, radius: 0.12, rate: 0.7, gain: 2.2 },
    shallow: 1.0,
    shallowLobe: 0.35,
    glow: 0.05,
    farGlow: 0.09,
  },
  /**
   * Reef shoals + sills (TASK-488, `W:D1` / `W:K3`): over seabed a reef raised (`world.reefWeight`,
   * the R8 reef texture), the band colour leans toward WATER.reef by `gain`, full while the seabed
   * is shallower than `depth[0]` u, gone by `depth[1]`. TASK-711: that product is baked into the
   * reef texture and rounded (`round`: box blur of `blur` u, 3 passes, then re-edged over `edge`),
   * because the boat gaps cut a shoal along straight route lines (a turquoise quad in W5). The live
   * depth only takes the tint off a reef an edit dug out (`dugDepth`, u). Kept
   * off the lagoon ring (fades in over banded shore distance lagoonMax → shallowMax). Crests
   * shallower than `foam.depth` carry a slow foam pulse: `foam.period` s breathing, phase drifting
   * over `foam.phaseScale` u, broken by noise above `foam.threshold`; it folds into a faint
   * `foam.farLift` brightening once the pixel footprint passes `foam.fade` u/px (no shimmer at T0).
   */
  reef: {
    gain: 0.66,
    depth: [3.2, 9] as const,
    round: { blur: 4, edge: [0.25, 0.65] as const },
    dugDepth: [9, 24] as const,
    foam: {
      depth: [2.3, 3.3] as const,
      period: 6,
      phaseScale: 40,
      noiseScale: 0.7,
      threshold: 0.55,
      gain: 0.85,
      fade: [0.35, 1.2] as const,
      farLift: 0.18,
    },
  },
  /**
   * Foam trail (TASK-472 B4): RG8 texture over the archipelago — R = stamp profile (1 − r²/R²),
   * G = age 0..1 of the stamp's own life. Boats stamp their track into it on every tier (the
   * foam-dot V-wake is the close-up); each stamp lingers `life` s (per splat), the visible disc
   * growing from `freshFraction` of the stamp radius to the whole of it (threshold widening) while
   * `gain` × (1 − age)^`fadePow` fades it out, so the ferry routes "draw themselves" at T0 as thin
   * white arcs that widen into soft bands. Old stamps are broken up by the shore-foam noise
   * (`breakUp`). `minPx` = minimum half width in pixels (sub-pixel arcs alias into dashes), judged
   * against `refRadius` u (the ferry's stamp). 512 texels over 768 u = 1.5 u per texel: stamps
   * closer than a texel (`SAILBOAT.trail.spacing`) keep the fresh line continuous.
   */
  trail: {
    size: 512,
    extent: 384,
    stepSec: 1 / 30,
    /** Stamp life (s) when the splat gives none. */
    defaultLife: 3,
    freshFraction: 0.4,
    gain: 0.75,
    fadePow: 1.4,
    breakUp: 0.5,
    minPx: 0.75,
    refRadius: 1.6,
    /** Aged stamps fade out close up (pixel footprint u/px [gone, full]): at T2–T3 the 1.5 u
     *  texels would bead a thin old trail; the foam-dot V-wake is the close-up wake there. */
    nearFade: [0.03, 0.1] as const,
  },
} as const;

/**
 * Seabed under opaque water is not shaded (render/terrain/seabed-skip.ts). `slope`: upper bound of
 * the change of the banded shore distance (distance / ring scale) per u, checked by a test on the
 * worlds' SDF textures (measured 2.24 over seeds 1001, 42, 3003, 2024).
 */
export const SEABED_SKIP = { slope: 2.5 } as const;
