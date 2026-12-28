/**
 * Render-side lighting/atmosphere tuning (ART_BIBLE §3), data only. Bible-facing
 * constants (bloom, vignette, tilt-shift bands, rim, fog curve) live in
 * `palette.ts` → `LIGHTING`; this file holds the derived/tuned numbers the
 * render layer needs on top of them.
 */
import { FLOWERS, LIGHTING } from './palette.ts';
import * as dm from '../core/math/dmath.ts';

/**
 * Fit a FogExp2 density (f = 1 − exp(−(d·x)²)) to the bible's fog curve,
 * least squares on √(−ln(1 − f)) = d·x, weighted by distance. With the bible
 * points (200 u 10 %, 700 u 45 %, 1200 u 75 %) this gives
 * 200 u ≈ 4 %, 700 u ≈ 40 %, 1200 u ≈ 78 % (d ≈ 0.00103), then × 0.78 (D-009: the T0 postcard at
 * 450–650 u was turning grey; 0.0008 keeps deep water blue and far islands pastel) — near views stay crisp, far
 * islands go pastel but never vanish.
 */
export function fitFogExp2(points: readonly (readonly [number, number])[]): number {
  let num = 0;
  let den = 0;
  for (const [x, f] of points) {
    const y = Math.sqrt(-dm.log(1 - f));
    num += x * y;
    den += x * x;
  }
  return num / den;
}

/**
 * Aerial perspective (M17b TASK-392): by day (not at golden hour or night) the fog colour leans
 * toward a deeper sky blue, so the far islands of the low postcard fade into blue haze rather than
 * pale white and the layers separate in depth. Mixed into EnvState.fog (sky band, background,
 * water and land fog stay one colour).
 */
export const AERIAL = { color: '#B4D5EE', mix: 0.45 } as const;

/** Fog density multiplier at T0 map distance (≥ 650 u), lerped from 1 at 300 u (D-009). */
export const FOG_T0_SCALE = 0.45;

export const FOG = {
  /** FogExp2 density; also written to SHARED.uFogDensity for manually fogged shaders. */
  density: fitFogExp2(LIGHTING.fogAt) * 0.78,
} as const;

/** Light rig numbers. */
export const LIGHT_RIG = {
  /** HemisphereLight intensity by day / at night (lerped by EnvState.night). */
  hemiDay: 1.1,
  /** Night hemisphere: high enough that shaded land stays ≥ L 12 % (bible §2 rule);
   * only lit materials see it, so sky and water stay deep blue. */
  hemiNight: 2.8,
  /** Multiplier on EnvState.sunIntensity (keys are authored for this rig). */
  sunScale: 1,
  /** Moon (night) light multiplier on the night key's intensity. */
  moonScale: 1.3,
  /** Golden hour (EnvState.golden): extra sun and sky fill so the low sun reads warm and bright. */
  goldenSun: 1.3,
  goldenHemi: 1.25,
  /** Key light dims by this much at the middle of the sun ↔ moon handover (hides the swing). */
  handoverDip: 0.6,
} as const;

/**
 * Explicit shade tint (lit materials + terrain via SHARED_LIT_GLSL). Measured on
 * 2026-10-03: hemisphere light alone leaves cast shadows grey-brown (sand shade
 * hue 76°, wall shade 42°) → P4 fails, so the tint is on. Mix is 0.40 instead of
 * the bible's 0.35 so shaded sand lands inside the W2 window (hue ≥ 220°).
 */
export const SHADE = {
  enabled: true,
  tintMix: 0.4,
  /** N·L below which a face counts as form shade (smooth ramp from 0). */
  formNdl: 0.35,
} as const;

/** Fitted directional shadow (ARCHITECTURE §3 "Shadows"). */
export const SHADOW = {
  /** World-space slab the receivers/casters live in. */
  slabMinY: -2,
  slabMaxY: 40,
  /** Constant depth bias (shadow-map depth units). */
  bias: -0.0005,
  /** normalBias = clamp(texel × perTexel, min, max) in world units. */
  normalBiasPerTexel: 1.2,
  normalBiasMin: 0.02,
  normalBiasMax: 0.6,
  /** Truncate the view frustum at `focusDist × farK` (clamped) before fitting. */
  farK: 2.2,
  farMin: 80,
  farMax: 1400,
  /** Light-space box side caps per quality (T0 accepts softer shadows). */
  maxSize: { low: 0, medium: 760, high: 900 } as Record<string, number>,
  /** Box side is quantised to this step (u) so it does not breathe while panning. */
  sizeStep: 16,
  /** Extra depth range toward the light for off-screen casters (u, divided by sin(elev)). */
  casterReach: 46,
  /** PCF radius in texels = penumbra / texel, clamped. */
  pcfMin: 1,
  pcfMax: 5,
} as const;

/** Sky dome (TASK-171): gradient + sun disc + moon + hashed stars, one draw call. */
export const SKY = {
  radius: 2500,
  /** Sun disc angular diameter (deg) and HDR brightness (> 1 so bloom catches it). */
  sunDiscDeg: 2.5,
  sunDiscIntensity: 2.4,
  /** Near the horizon the disc grows by this factor (eased in below `sunGrowBelow` elevation sin). */
  sunHorizonScale: 1.7,
  sunGrowBelow: 0.3,
  /** Soft-edge width as a fraction of the disc radius. */
  sunEdge: 0.45,
  /** Soft halo around the sun, multiplies sun colour. */
  sunGlow: 0.35,
  sunGlowPower: 24,
  moonDiscDeg: 3.4,
  moonIntensity: 1.7,
  moonColor: '#F4F1FF',
  /** Moon soft limb (fraction of the radius) — never a hard pixel edge. */
  moonEdge: 0.12,
  /** Crescent: shadow-disc offset in moon radii toward the anti-sun side (0 = new, ≥ 2 = full). */
  moonPhase: 0.62,
  /** Unlit part of the disc: fraction of the moon colour (earthshine) — still hides stars. */
  moonEarthshine: 0.06,
  /** Halo: tight glow (strength, power) + wide bluish glow (strength, power). */
  moonHalo: [0.22, 900, 0.1, 60] as const,
  moonHaloColor: '#9FB4FF',
  /** Stars: grid cells per radian, fraction of lit cells. */
  starCells: 70,
  starDensity: 0.06,
  /** Twinkle: relative depth (±) and base rate (rad/s, varied per star). */
  starTwinkle: 0.22,
  starTwinkleRate: 1.6,
  /**
   * Star look per quality (TASK-472 G5). The night wow frames (postcard, Beacon) look down 13°
   * with a 35° FOV: their sky is the 0–4.5° strip above the horizon, so the stars must survive
   * right down into the fog band — `horizonFade` [gone, full] in sin elevation (0.012 ≈ 0.7°,
   * 0.05 ≈ 2.9°). Low has no bloom: brighter, bigger dots; medium / high let bloom add the glow.
   * `size` = max star radius in cells (min = 55 %); ≈ 1.5–2.5 px at 540p, never sub-pixel.
   */
  stars: {
    low: { horizonFade: [0.012, 0.05] as const, brightness: 1.9, size: 0.24 },
    medium: { horizonFade: [0.012, 0.05] as const, brightness: 1.6, size: 0.2 },
    high: { horizonFade: [0.012, 0.05] as const, brightness: 1.6, size: 0.2 },
  },
  /** Elevation (sin) where the fog colour hands over to the horizon colour, and horizon → zenith. */
  fogBand: 0.06,
  horizonBand: 0.45,
} as const;

/**
 * Comet Night (TASK-472 G2; the Star Academy's 22:00 ritual, `CULTURE_RHYTHM.research`
 * `cometNight`, 60 s). A comet rises in the sky dome as a distance field in the dome shader
 * (not a sprite): a soft HDR head plus a fan tail pointing away from the sun (below the horizon
 * at night, so the tail streams up and away). Elevation runs `elevation[0] → [1]` deg over the
 * ritual's phase; `azimuthDeg` is the bearing (0 = +x, 90 = +z). Fades over the first `fadeIn`
 * and last `fadeOut` of the phase. Visible on every quality (one branch, 0 programs).
 */
export const COMET = {
  color: '#CFF4F7',
  /**
   * TASK-531: 160 → 120. At 160 the comet hung over the Coding island as seen from the Star Stair
   * (bearing 151–177 from the dome), so no frame held stair + comet without Coding's draws (> 300
   * calls); 120 is open sea, beside the stair face's view (W-star-stair-night).
   */
  azimuthDeg: 120,
  elevation: [4, 38] as const,
  fadeIn: 0.08,
  fadeOut: 0.12,
  /** Head radius (deg) and HDR intensity (> 1 so bloom catches it on medium / high). */
  headDeg: 0.8,
  headIntensity: 2.6,
  /** Tail length (deg), half width at the head (deg), fan (extra half width per deg of length). */
  tailDeg: 22,
  tailWidthDeg: 0.55,
  tailFan: 0.14,
  tailIntensity: 1.1,
} as const;

/**
 * Shooting stars (TASK-472 G2): on clear nights one every `interval` s (seeded, closed form of
 * the clock), each `seconds` long: a bright head running `lengthDeg` along a random downward
 * slant, the trail fading behind it. Random sky position within `elevation` (deg). Hidden while
 * the overcast veil is above `veilCut` or outside full night (star alpha).
 */
export const METEORS = {
  interval: [40, 90] as const,
  seconds: 0.6,
  lengthDeg: [9, 15] as const,
  elevation: [14, 55] as const,
  /** Half width of the streak (deg), HDR intensity. */
  widthDeg: 0.16,
  intensity: 2.6,
  color: '#F2F6FF',
  veilCut: 0.4,
} as const;

/**
 * Moon path (TASK-171). The moon rises in the east (−x) at `rise`, culminates at the midpoint
 * on the −z side (low sun sits on +z, so the moon is opposite-ish), sets in the west at `set`.
 * Hours wrap past midnight. The sky disc and the water's glitter streak follow it; the night
 * key light is `nightKey`. `yawDeg` is tuned so that at 21:30–22:00 the moon sits ahead of the
 * pinned W3/W4 cameras at ≈ their pitch → the moon glitter streak lands on the harbour water.
 */
export const MOON = {
  rise: 17.5,
  set: 6.5,
  /** 45 (was 50, TASK-472 G5): the moon sits 33–40° high through the relay hours 21:00–22:00. */
  peakDeg: 45,
  /** Azimuth yaw of the whole path (deg, about +y). */
  yawDeg: 45,
  /**
   * Night key light ("moonlight") direction, toward the light. Art-directed rather than the sky
   * moon's exact position: from the camera side so village fronts and cliff faces stay readable
   * (land ≥ L 12 %) while the sky moon sits ahead of the W3/W4 cameras for the glitter streak.
   */
  nightKey: [0.55, 0.78, 0.45] as const,
  /** Key light: sun → night key handover hours at dusk and back at dawn (slerp, smoothstep). */
  keyDusk: [19.0, 20.6] as const,
  keyDawn: [4.4, 5.6] as const,
  /** The key light (sun or moon) never drops below this elevation (sin) — land ≥ L 12 %. */
  keyMinY: 0.12,
} as const;

/**
 * Night lights (TASK-171, ART_BIBLE §2 night, §7 #19/#25). Everything that glows at night is
 * an emissive mask × `lamps` (no point lights). Hours are game hours.
 */
export const NIGHT = {
  /** Windows/lanterns switch on one by one over [on0, on1] and off at dawn over [off0, off1]. */
  lampsOn: [18.75, 19.5] as const,
  lampsOff: [5.75, 6.5] as const,
  /** Fraction of windows that go dark late, switching over [lateOff0, lateOff1]. */
  lateOffFraction: 0.3,
  lateOff: [23.0, 23.4] as const,
  /** Prop geos whose lights never go dark late (street/landmark lights). */
  alwaysOn: [
    'lanternPost',
    'lavaLantern',
    'lighthouse',
    'clocktower',
    'stoneLantern',
    'beaconTower',
    // the HQ marina (TASK-505): finger-end lanterns, the harbour light and the fort's red lamp stay
    // lit all night (the moored boats' mast lights follow the ordinary lamp ramp)
    'marinaPier',
    'starFort',
  ] as readonly string[],
  /**
   * Screen class (TASK-305): vertices with `emissive ≥ 1.5` (monitors, bot eyes; mask = emissive − 1,
   * so 2 → 1) glow by day at `screenDay` × the night glow (× emissiveGain on the albedo: stays
   * under the bloom threshold) and ramp to full glow with `lamps`. All screens switch together
   * (no stagger) and never go dark late.
   */
  screenDay: 0.35,
  /** Screen shimmer (× uMotionScale): a slow per-screen flicker ±`amp` over `period` s plus a soft
   * band ±`scrollAmp` scrolling down the screen at `scrollSpeed` u/s with wavelength `scrollLength` u. */
  screenFlicker: { amp: 0.05, period: 3.5, scrollAmp: 0.08, scrollLength: 1.6, scrollSpeed: 0.5 },
  /** Emissive gain on the mask (> 1 so windows cross the bloom threshold). */
  emissiveGain: 2.6,
  /** Flicker ±amp, periods 0.2–0.5 s (ART_BIBLE §7 #25). */
  flickerAmp: 0.08,
  flickerPeriod: [0.2, 0.5] as const,
  /** Bloom at night: intensity × `bloomBoost`, threshold lowered to `bloomThreshold` (moonlit
   * land stays far below it, so only emissives / moon / beam bloom). Ramp follows `lamps`. */
  bloomBoost: 1.6,
  bloomThreshold: 0.92,
} as const;

/**
 * Channel-buoy lamps (TASK-474 `W:D8`, TASK-475): the light dots that draw the ferry routes at
 * night. `radius` / `y` per LOD (u, buoy-local: LOD1 is the overview dot, bigger so it survives
 * the distance), `gain` multiplies the sea lamp set's glow on top of NIGHT.emissiveGain (more
 * bloom halo per dot; the buoys are few and sparse, so they stay calm, not noisy).
 */
export const SEA_LAMP = {
  radius: [0.24, 0.42] as const,
  y: [1.1, 1.0] as const,
  gain: 2.2,
} as const;

/** One pool source: radius (u), intensity, door-side offset (u), hue share toward `uvColor`. */
export interface PoolSourceDef {
  radius: number;
  intensity: number;
  offset: number;
  hue?: number;
}

/**
 * Lantern pools (TASK-171): additive warm light baked into a small world-space texture
 * (soft falloff, wobbly rim so they never read as discs) and added by terrain, props and water
 * at night. `sources` maps prop geo → pool radius (u), intensity and a door-side offset (u);
 * `variants` overrides those per prop variant (TASK-528).
 */
export const POOLS = {
  color: '#FFB347',
  /** Texels per u (0.75 → 1.33 u per texel). */
  texelsPerUnit: 0.75,
  /** Ground gain (× albedo × lamps) and the prop / water gains. */
  gain: 1.15,
  propGain: 0.75,
  waterGain: 0.5,
  /** Props: light fades out between these heights above the pool's ground (u). */
  propFade: [1.2, 4.5] as const,
  /** Rim wobble: ± fraction of the radius, angular frequency. */
  wobble: 0.06,
  wobbleFreq: 5,
  /**
   * Falloff (D14: pools read as flat discs before): `peak` / (1 + (t / core)²) × (1 − t²)^window,
   * t = distance / radius — a small bright core, a long quadratic (inverse-square-like) tail that
   * reaches 0 at the rim; peak < 1 so the lamp itself stays brighter than its pool.
   */
  falloff: { core: 0.24, peak: 0.7, window: 1.5 },
  /** Ground facets: pool × (base + (1 − base) · max(N · toLamp, 0)), lamp `lampHeight` u above
   * the pool's ground — the light sits on the faceted ground instead of a flat sticker. */
  facet: { base: 0.3, lampHeight: 2.2 },
  sources: {
    lanternPost: {
      radius: 5.4,
      intensity: 1,
      offset: 0,
      // Research Star Stair lantern (v3, TASK-528): six-seven posts strung up a narrow stair on the
      // crag; the full street pool washed the flight and the rock face orange (read as lava). A small
      // dim pool, its hue a third of the way to uvColor (soft peach instead of saturated orange).
      variants: { 3: { radius: 2.8, intensity: 0.6, hue: 0.35 } },
    },
    marketStall: {
      radius: 4.2,
      intensity: 0.6,
      offset: 0.6,
      // M31 TASK-533: the harbour waiting shelter (v3 neutral / v4 Research): a small lamp under the roof
      variants: {
        3: { radius: 2.8, intensity: 0.45, offset: 0 },
        4: { radius: 2.8, intensity: 0.45, offset: 0 },
      },
    },
    // M31 TASK-536: the Carnival Pier bulb arches (bunting v5) on the dusk water; no other bunting has a pool
    bunting: {
      radius: 0,
      intensity: 0,
      offset: 0,
      variants: { 5: { radius: 5, intensity: 0.75 } },
    },
    // M53 TASK-671: the sea-top fun park on the dusk water: the neon gate, the three rides' bulb rings
    // (swing canopy, drop tower, carousel fascia), the ticket booth and the string-bulb posts; the
    // stands and the rest of the furniture none
    lunaGate: { radius: 5, intensity: 0.8, offset: 0 },
    lunaRide: {
      radius: 5.5,
      intensity: 0.7,
      offset: 0,
      variants: { 1: { radius: 3.6, intensity: 0.55 } },
    },
    lunaStand: {
      radius: 0,
      intensity: 0,
      offset: 0,
      variants: { 0: { radius: 3, intensity: 0.5, offset: 0.9 } },
    },
    lunaDecor: {
      radius: 0,
      intensity: 0,
      offset: 0,
      variants: { 3: { radius: 3.4, intensity: 0.5 } },
    },
    // M31 TASK-534: the stilt lab's windows and tide tank on the dusk water
    tideLab: { radius: 7.5, intensity: 0.85, offset: 0 },
    // M33 TASK-545: Data Lake blue LEDs and the pavilion on the shore, the Drone Port's rim lamps
    serverPod: { radius: 4.2, intensity: 0.7, offset: 0.9, hue: 1 },
    // TASK-555: the full 6.5 u half-violet pool washed the pale glass walls lavender, brighter than
    // the lamps: a smaller, dimmer, warmer pool (warm lit faces at night, ART_BIBLE §2)
    quantumPavilion: { radius: 4.5, intensity: 0.5, offset: 0, hue: 0.15 },
    dronePad: { radius: 4.6, intensity: 0.6, offset: 0 },
    cottage: { radius: 3.4, intensity: 0.45, offset: 1.9 },
    logCabin: { radius: 3.4, intensity: 0.45, offset: 1.9 },
    towerHouse: { radius: 3.6, intensity: 0.45, offset: 2.1 },
    stiltHut: { radius: 3.2, intensity: 0.4, offset: 1.5 },
    lighthouse: {
      radius: 5.4,
      intensity: 0.5,
      offset: 0,
      // M31 TASK-533: the 6 u harbour light on a breakwater tip (v3 neutral / v4 Research): a small pool
      variants: { 3: { radius: 3, intensity: 0.4 }, 4: { radius: 3, intensity: 0.4 } },
    },
    clocktower: { radius: 4.2, intensity: 0.45, offset: 0 },
    // Phase 3 lamps (TASK-305; geos land in TASK-303 / TASK-341 — unknown geos never match)
    stoneLantern: { radius: 4.2, intensity: 0.7, offset: 0 },
    coffeeKiosk: { radius: 4, intensity: 0.6, offset: 0.7 },
    broadcastStudio: { radius: 3.6, intensity: 0.5, offset: 1.9 },
    // QA night bug hunt (TASK-440): violet pools under the UV lamp posts (`hue` 1 = uvColor);
    // Q17 bug hunt 2.0 (TASK-480): the pools ×1.6 (radius 5 → 8)
    uvLampPost: { radius: 8, intensity: 1, offset: 0, hue: 1 },
    // DevOps lava lanterns (M22 TASK-482): warm pools, so the D12 switchback roads draw an orange
    // zigzag on the dark cone at night from T1 (the lantern props themselves are tier 2)
    lavaLantern: { radius: 5.5, intensity: 1.3, offset: 0 },
    // the delivery line's four gates and the signal ring (TASK-714): each stage lights its slope, the
    // masts only their plinth
    stageDeck: { radius: 5.5, intensity: 0.8, offset: 0.7, variants: { 2: { hue: 0.6 } } },
    signalMast: { radius: 3.2, intensity: 0.45, offset: 0 },
    // Coding fairy-light grove (TASK-479 C13): a soft warm pool under each wreathed quad-end tree
    fairyWreath: { radius: 4.2, intensity: 0.55, offset: 0 },
    // Horseshoe Harbour (M52 TASK-662): a pool in front of every quay house (the lit shop front /
    // restaurant door on the terrace and the water's edge: `offset` = house centre to the promenade),
    // restaurants (v0 seafood, v1 café, v3 gelato) wider and warmer than shops, the tower lamp a small
    // one; terraces and stalls a dim one under their parasols and canopies. Under the island's
    // lanterns and the fair's searchlights these read as one lit ring, not a wash.
    quayHouse: {
      radius: 4.2,
      intensity: 0.45,
      offset: 3.1,
      variants: {
        0: { radius: 5.2, intensity: 0.7 },
        1: { radius: 5.2, intensity: 0.7 },
        3: { radius: 5.2, intensity: 0.7 },
        6: { radius: 4, intensity: 0.5, offset: 0 },
      },
    },
    quayFurnish: {
      radius: 0,
      intensity: 0,
      offset: 0,
      variants: {
        0: { radius: 3.4, intensity: 0.35 },
        1: { radius: 3.6, intensity: 0.35 },
        2: { radius: 3.2, intensity: 0.35 },
        3: { radius: 3, intensity: 0.4 },
        4: { radius: 3, intensity: 0.4 },
        5: { radius: 3, intensity: 0.4 },
      },
    },
  } as Record<string, PoolSourceDef & { variants?: Record<number, Partial<PoolSourceDef>> }>,
  /**
   * Second pool colour (TASK-440): a source's `hue` share blends its pool from `color` toward this
   * (the pool texture's B channel = light-weighted hue share), e.g. the UV lamps' violet.
   */
  uvColor: FLOWERS[3],
} as const;

/**
 * Lighthouse beam (TASK-171, ART_BIBLE §7 #19: 18:30–06:30, 8 s/rev, 40 u cone, opacity 0.35).
 * `lampY` = lamp-room centre above the lighthouse pivot (geo/landmarks.ts: LIGHTHOUSE_H 15.5 + 0.24 + 0.75).
 */
export const BEAM = {
  color: '#FFE3A6',
  secondsPerRev: 8,
  length: 40,
  /** Half-angle of the cone (deg) and its radius at the lamp (u). */
  halfAngleDeg: 7,
  startRadius: 0.45,
  /** Downward tilt (deg) so the beam grazes the fog over the sea. */
  tiltDeg: 3,
  opacity: 0.35,
  /** Second, fainter beam opposite the first (rotating double lamp), × opacity. */
  backOpacity: 0.45,
  /** Soft edges: power on |N·V| (higher → thinner, softer silhouette). */
  edgePower: 1.6,
  /** Along-axis fade-in from the lamp and fade-out toward the tip (fractions of length). */
  fadeIn: 0.04,
  fadeOut: [0.35, 1.0] as const,
  /**
   * Cone fade by apparent radius (rad, world radius / view distance; TASK-453b): a beam swept
   * past the lens (Marketing searchlights) would fill the frame; mid/far beams stay < 0.05.
   */
  nearFade: [0.03, 0.09] as const,
  /** Axis elevation (sin) fade-in [gone, full]; the lighthouse's 3 deg dip never fades. */
  dip: [-2, -1.5] as const,
  /** Lamp flare billboard: radius (u), HDR intensity, extra when the beam faces the camera. */
  flareRadius: 2.6,
  flareIntensity: 2.2,
  flareFacing: 6,
  /** The flare quad is pulled this far toward the camera so the lamp-room glass doesn't clip it. */
  flarePull: 1.6,
  lampY: 16.49,
  /** Visible hours: fades in over [on0, on1], out over [off0, off1]. */
  on: [18.5, 18.9] as const,
  off: [6.1, 6.5] as const,
  radialSegments: 16,
  lengthSegments: 6,
  /**
   * Land fade (TASK-549): a lighthouse / harbour / beacon cone dims where it hangs over land or is
   * seen against it (shore SDF at the fragment, at the view ray's sea-level hit and halfway between):
   * the cone reads over water and in the air instead of washing rock and lawn olive / yellow.
   * strength = share removed on land (0 = off); band = shore distance (u, > 0 inland) over which
   * the fade ramps in.
   */
  land: { strength: 0.92, band: [-1.5, 3] as const },
} as const;

/** Post-processing (pmndrs) numbers beyond the bible ones in LIGHTING. */
export const POST = {
  goldenColor: '#FFB866',
  /** Night grade: darks/mids shift toward this hue (luminance kept) by night × mix;
   * bright pixels (emissives, moon) are spared so windows stay warm. */
  nightTint: '#7484E0',
  nightMix: 0.5,
  /** Screen spare (TASK-305): luminance ramp [l0, l1] × chroma ramp [c0, c1] with chroma =
   * 1 − r / max(g, b); cyan/blue screens above it keep their hue under the night shift. */
  nightScreenSpare: [0.3, 0.6, 0.6, 0.85] as const,
  /** Night shift ramps in over night ∈ [nightFrom, 1] so dusk keeps its colours. */
  nightFrom: 0.5,
  /** Extra linear lift for the darkest pixels at night (× night tint), keeps land ≥ L 12 %. */
  nightLift: 0.016,
  /** Golden-hour midtone exposure lift (× golden). */
  goldenLift: 0.18,
  /** Linear lift added to blacks (lifted blacks, bible §3 "Grade"). */
  lift: 0.004,
  /**
   * Day grade (M17b TASK-392): midtone saturation added to the bible's +4 %, and a warm overlay
   * toward `goldenColor` (luminance kept) that is on all day and fades out with the night grade.
   */
  saturation: 0.06,
  dayWarm: 0.04,
  /** Kawase SMALL kernel at half res ≈ this many full-res px of blur per unit scale. */
  tiltPxPerScale: 4.4,
  /** Feather (in the effect's −1..1 vertical units) between sharp centre and blurred band. */
  tiltFeather: 0.25,
  /** DOF (high quality): minimum focus range in u (the tier fallback's fixed range). */
  dofFocusRange: 18,
  /** Bloom threshold actually used: bible 0.9 is measured on tone-mapped output; in linear
   * HDR sunlit sand reaches ≈ 0.95, so we gate at 1.0 to keep land out of bloom. */
  bloomThreshold: Math.max(LIGHTING.bloom.threshold, 1.0),
  bloomSmoothing: 0.08,
} as const;

/**
 * Far night look (TASK-715). Seen from the map or the postcard, moonlit land, sea and sky fell
 * into one navy tone: the lamps are specks there, and the night grade (blue at kept luminance)
 * took every island's own hue. From far the moon does what the lamps do close up, so these values
 * blend in with the camera → orbit target distance (`dist` u, smoothstep) and with the night grade
 * ramp (POST.nightFrom): close views, day and the dusk / dawn keys keep their look exactly.
 */
export const NIGHT_FAR = {
  dist: [80, 300] as const,
  /** Grade: hue shift toward POST.nightTint (near: nightMix) and blue lift (near: nightLift). */
  gradeMix: 0.2,
  gradeLift: 0.004,
  /** Whole-frame saturation added in the grade. */
  saturation: 0.2,
  /** Light rig: × moon key, × hemisphere fill (land and props only; the water has its own gains). */
  moon: 1.6,
  hemi: 1.35,
  /** Moon rim on coast and cliff edges: share of the day's sun rim (GROUND_LIGHT.rim). */
  rim: 0.2,
  /** × lantern-pool light on ground, props and water: the warm quarters carry to the map view. */
  pools: 1.4,
  /** Moonlit haze: horizon and distance fog lean to this colour (less under an overcast veil). */
  haze: { color: '#3F5590', mix: 0.3 },
  /** × water light per band: shallow ring (and its foam), mid, deep sea. */
  water: { ring: 1.3, mid: 0.95, deep: 0.85 },
} as const;

/**
 * Zoom blur (TASK-586): the tilt-shift band / blur and the DOF bokeh follow the orbit distance
 * (camera → orbit target, u), linear between the knots, so no tier flip jumps and the hysteresis
 * cannot make a blur stick. The blur only weakens as you zoom in (detail sharpens smoothly);
 * 380–140 u keeps the T1 row of `LIGHTING.tiltShift` (postcard, W4), T0 is off beyond 420 u.
 * Knots, far → near: [dist, band, blur px (medium), blur px (high), DOF bokehScale (high)].
 *   dist    ≥420  380   140   70    24    12    ≤8
 *   band    .15   .15   .15   .12   .09   .07   .07    (sharp where |y − offset| < 1 − 2·band)
 *   medium  0     2     2     1.5   1     .75   .75 px
 *   high    0     2     2     1.5   1     0     0 px   (tilt hands over to DOF 24 → 12 u)
 *   bokeh   0     0     0     0     0     1     2      (DOF pass off while 0)
 * The sharp band is centred on the orbit target's screen height (|offset| ≤ maxOffset). DOF focuses
 * on the orbit target with focus range max(POST.dofFocusRange, dofRangeScale × dist): at 20 u the
 * island is sharp, only the far background softens at 12 u; a shallow plane only below ~8 u.
 */
export const POST_ZOOM = {
  knots: [
    [420, 0.15, 0, 0, 0],
    [380, 0.15, 2, 2, 0],
    [140, 0.15, 2, 2, 0],
    [70, 0.12, 1.5, 1.5, 0],
    [24, 0.09, 1, 1, 0],
    [12, 0.07, 0.75, 0, 1],
    [8, 0.07, 0.75, 0, 2],
  ] as readonly (readonly [number, number, number, number, number])[],
  dofRangeScale: 3,
  maxOffset: 0.6,
} as const;

/**
 * High-tier soft shadows (TASK-606, D-182): high only; medium keeps `LIGHTING.shadowPenumbra` /
 * `SHADOW.pcfMax` and three's 5-tap PCF. On high the penumbra is wider and three's PCF chunk is
 * swapped for a `taps`-sample Vogel disk (same IGN rotation, deterministic), so the wider radius
 * stays smooth instead of grainy. Radius in texels = penumbra / texel, clamped to [SHADOW.pcfMin, pcfMax].
 */
export const SOFT_SHADOW = {
  penumbra: 0.5,
  pcfMax: 9,
  taps: 12,
} as const;

/**
 * High-tier screen-space AO (TASK-606, D-182, render/post/ao-effect.ts): depth only (normals rebuilt
 * from depth, no extra scene pass), half resolution, `samples` spiral taps rotated by interleaved
 * gradient noise (+ `seed`), bilateral blur, depth-aware upsample. Stylized contact shade, not grime:
 * world radius = view distance × `radiusPerU` clamped to `radius` [min, max] u, so T1 views get a
 * readable contact shade, not a 2 px line (taps further than it, e.g. a prop in front, count nothing: no halo),
 * occlusion capped at `maxOcclusion`, darkening toward the warm `tint` (the multiplier at full
 * occlusion), faded out over `fade` u of view distance (the T0 postcard keeps its baked AO only),
 * spared on HDR emissives (luminance ramp `spare`), × `night` at night.
 */
export const AO = {
  radius: [2, 8] as const,
  radiusPerU: 0.08,
  intensity: 8,
  /** Cosine bias: flat or gently faceted ground does not occlude itself. */
  bias: 0.2,
  /** Flat receivers with |world y| below this (sea surface + swell) take no AO. */
  seaBand: 0.35,
  maxOcclusion: 0.55,
  tint: '#B48C78',
  fade: [200, 600] as const,
  /** Max screen radius in half-res px (very close views). */
  maxPx: 40,
  samples: 12,
  seed: 0.37,
  /** Bilateral blur: depth tolerance as a fraction of the view distance. */
  blurDepth: 0.04,
  spare: [1.0, 2.0] as const,
  night: 0.6,
} as const;

/**
 * Cloud look v2 (TASK-608, D-183; medium + high, low keeps the TASK-153 gradient). Two-tone: the
 * wrap light + height term is stepped (soft, `step` [lo, hi]) between the lit tone (`CLOUD.top` ×
 * the day light) and the cool shade tone (`CLOUD.shade`, then `CLOUD.belly` lower down). Rim: a
 * fresnel edge (`rimPower`) in `CLOUD.rim` × sun colour, `rim` by day, × `rimBack` when the sun
 * is behind the cloud (golden / dusk backlight) and × `rimGolden` at golden hour, plus a silver
 * lining (`lining`, sharpness `liningPower`) on edges right in front of the sun; `afterFog` of the
 * rim is added after the fog so far backlit clouds keep their edge. A low sun warms the shade tone
 * (`warmBelly` toward the sun colour). At night the rim follows the sky moon instead
 * (`rimNight` × `CLOUD.rimNight` × moon visibility).
 */
export const CLOUD_LOOK = {
  step: [0.4, 0.56] as const,
  /** Shade tone weight of the height term vs the wrap light (0 = light only). */
  heightWeight: 0.45,
  rim: 0.22,
  rimBack: 4.5,
  rimGolden: 1.4,
  rimPower: 3.5,
  lining: 1.6,
  liningPower: 10,
  afterFog: 0.6,
  warmBelly: 0.35,
  rimNight: 0.55,
} as const;

/**
 * High-tier sky (TASK-608, D-183): a `MAR_SKY_HQ` define on the sky / beam program (still one
 * program, 0 extra); medium and low compile without it (pixel-identical).
 * - Sun: a tight corona (`corona` strength, power) and a wide warm halo (`halo`) round the disc,
 *   plus a screen-aligned lens glint: `glintRays` spikes, `glintLength` rad, `glintStrength` HDR,
 *   fading with the overcast veil and the night.
 * - Moon phases: lit side toward the sun, terminator ellipse c ∈ [-1 full … 1 new]. c follows a
 *   cosine cycle of `cycleDays` game days (`dayLength` s each, on the render clock) from a seeded
 *   start, kept inside `range` (never new: the W3 glitter streak and the cozy moon stay readable).
 * - Stars by altitude: density × `densityHorizon` at the horizon → × `densityZenith` from
 *   `zenithAt` (sin elevation) up; plus a faint fine layer (`fineCells` per rad, `fineDensity`,
 *   `fineBrightness`) above `fineFrom` (sin elevation).
 */
export const SKY_HQ = {
  corona: [0.45, 260] as const,
  halo: [0.16, 5] as const,
  haloColor: '#FFD9A8',
  glintRays: 6,
  glintLength: 0.09,
  glintWidth: 0.0045,
  glintStrength: 0.9,
  moon: {
    cycleDays: 8,
    dayLength: 600,
    range: [-1, 0.55] as const,
  },
  stars: {
    densityHorizon: 0.85,
    densityZenith: 2.1,
    zenithAt: 0.7,
    fineCells: 150,
    fineDensity: 0.05,
    fineBrightness: 0.55,
    fineFrom: 0.12,
  },
} as const;

/**
 * Dusk / dawn god rays (TASK-608, D-183; fan TASK-689, D-189): high tier only — the effect is never
 * built on medium / low. A half-res R8 march of `samples` taps from each pixel toward the sun's
 * screen position, over the last `reach` (uv of the height) of the way only: open sky (depth = far)
 * inside `sourceRadius` of the sun is the light, and every occluded tap between that light and the
 * pixel (clouds, island silhouettes) takes `absorb` of what is left (`seaAbsorb` under the
 * horizon) — so the gaps between clouds pour shafts and the clouds cast shadow lanes: a fan, not a
 * glow. `weight` per lit tap. The
 * composite adds `intensity` × sun colour × `tint` × exp(−`falloff` × distance to the sun) to the
 * scene before bloom. Active while the sun's sin elevation is inside `elevation` [in0, in1, out0,
 * out1], fading with the overcast veil and as the sun leaves the screen by `edge` (uv). The march
 * is skipped (0 calls) while inactive.
 */
export const RAYS = {
  samples: 40,
  /** Only this screen distance round the sun (uv of the height) is marched (light + occluders). */
  reach: 0.32,
  /** Light source: open sky within this screen radius (uv of the height) of the sun. */
  sourceRadius: 0.09,
  /** Share of the light an occluded tap above the horizon takes away (clouds, silhouettes). */
  absorb: 0.35,
  /** The same for a tap under the horizon (sea, low land): shafts fade over the water. */
  seaAbsorb: 0.07,
  weight: 0.11,
  intensity: 1.2,
  /** Composite falloff with the distance from the sun (per uv of the height). */
  falloff: 1.2,
  tint: '#FFC9A0',
  elevation: [-0.05, 0.0, 0.2, 0.34] as const,
  edge: 0.35,
  /** Jitter of the march start (IGN with a fixed seed: same URL, same pixels). */
  seed: 0.61,
} as const;
