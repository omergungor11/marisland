/**
 * Performance budgets (ARCHITECTURE §8), enforced as counts by `pnpm shots --assert`.
 * Worst case across tiers.
 */
export interface Budget {
  drawCalls: number;
  triangles: number;
  instances: number;
  groundCover: number;
  agents: number;
  particles: number;
  programs: number;
  /**
   * GPU memory, MB (`render/gpu-memory.ts`: geometry + textures + render targets + shadow map +
   * drawing buffer), at the reference capture size, DPR 1 (targets and the drawing buffer scale
   * with the pixel count). D-022 (amends D-010). Medium / high: 1920×1080 (wow set).
   * Low: 960×540 (dev / ladder / edit sets; the D-090 … D-128 rungs were read there). Low has no
   * composer, so the only size-dependent part is the 4× MSAA drawing buffer (36 B / px): 17.8 MB
   * at 960×540, 7.9 MB at 640×360 (ci set), 31.6 MB at 1280×720. TASK-551, L-coding 170 u rung
   * (seed 1001, everything else 61.2 MB): 69 MB at 640×360, 79 MB at 960×540, 93 MB at 1280×720 —
   * a ci frame sits ~10 MB under its dev twin, and a low frame shot at 1280×720 is ~14 MB over.
   */
  gpuMemoryMB: number;
  /** Max JS heap, MB. */
  jsHeapMB: number;
  /** New seed gen + build, ms (real GPU; headless multiplies by `headlessFactor`). */
  newSeedMs: number;
}

/**
 * D-028 (TASK-309, Phase 3 M14): raised only where the measured worst case (ci/dev/edit sets) passed
 * the old budget, to measured + ~10 %: calls low 157 (E-meadow; T3 views see ~47 terrain chunks and
 * the LOD0 groups of 3–4 islands of the 7-island layout) → 170, medium 232 → 255; gpuMemoryMB low
 * 63 (E-panel at 1280×720) → 70. Programs stay 9 / 17 / 24 (= pre-Phase-3 baseline).
 * D-046 (TASK-402b): medium 255 → 300. The Research campus (≈ 20 instanced LOD1 groups: observatory,
 * library, halls, tower, parterres, terrariums, dishes, pods, sculptures, each + its shadow pass) sits
 * in the W11 postcard foreground: 216 → 289 calls measured (seed 1001); everything else stays ≤ 237.
 * TASK-466 (D-057 Seven Gates): HQ's seven culture gates / goods stalls / pennant cuts are one
 * instanced LOD0 group per culture (+ shadow pass); W16 (Harbour Guild, seed 1001) 291 → 328
 * calls, W2 / W3 202 / 206 → 243 / 241. Medium 300 → 340. The new kit geometry adds 1–2 MB on
 * every frame and W4 already stood at the 170 MB line: medium gpuMemoryMB 170 → 176.
 * TASK-467 (Design Glass Conservatory): conservatory / glasshouse / prism-arch / glass-bridge buffers
 * add ≈ 2.5 MB (W4 172 MB alone). D-061: TASK-476 wins the calls back.
 * TASK-476 (D-061): the near structure merge (NEAR_MERGE below) draws an island's small LOD0 groups
 * as one mesh per material class at T2–T3: W16 331 → 269 calls, W2 / W3 239 → 176 / 175, every
 * wow shot ≤ 269. Medium calls 340 → 300. The merged copies cost +1–5 MB on close shots (max 172);
 * the memory peak is still W4 (173 MB, a T1 view the merge never touches), so medium
 * gpuMemoryMB stays 176 (170 needs W4's Beacon / Design buffers trimmed first).
 * TASK-478 (D-061): prop LOD geometries keep normals as 16-bit normalized and the emissive / ao /
 * wind weights as 16-bit unsigned normalized (batcher `compactAttributes`; same floats in the
 * shader): prop geometry −5.3 to −8 MB per frame, W4 174 → 166 MB. Medium gpuMemoryMB 176 → 170.
 * TASK-495 (D-073), budgets unchanged, headroom won back: the culture movers draw one instanced
 * mesh per part kind (an instance drew all 970 part triangles before), low ladder tier-2 rungs
 * Design 120 u 358k → 303k, Research 131.6 u 351k → 305k tris; the composer's ping-pong output
 * buffer has no depth renderbuffer (−7.9 MB on every medium frame at 1920×1080): W27 169 → 162 MB.
 * D-090 (TASK-502 / 510 QA): the M24 / M25 / M29 / M30 kits put every low ladder rung at 71–74 MB:
 * low gpuMemoryMB 70 → 76.
 * TASK-511 (D-090): the ×1.11 HQ sits behind the devops ladder; L-devops / L-pairs-devops low
 * 351–355k tris: low triangles 350k → 366k.
 * D-100 (TASK-519 QA): W27 171 MB = W4's geometry + 0.1 MB texture rounding, W4 / W27 sit on the
 * line: medium gpuMemoryMB 170 → 172.
 * D-123 (user 2026-11-01): W27 173 MB after M31 Research, M32 and the Millbrook growth, with the M31 harbours
 * and M33 kit still to land (~176–177 MB, inferred): medium gpuMemoryMB 172 → 180. L-qa 78, L-coding 77: low 76 → 78.
 * D-128 (user 2026-11-02): with the Carnival Pier, Colour Wharf and the placed M33 kit, L-coding / L-qa / L-marketing /
 * L-design / L-pairs-design read 79 MB at the 170–240 u rungs: low gpuMemoryMB 78 → 80.
 * D-156 (user 2026-11-09, Phase 5 visual upgrade): medium was at the wall before any new detail (W5 789,739 tris,
 * W-cable-dusk 294 calls, W27 175 MB). Building / vegetation LOD0 variants, per-chassis bot meshes and cloud
 * archetypes land on medium: triangles 800k → 950k, drawCalls 300 → 330, gpuMemoryMB 180 → 200. High gains the
 * SSAO / soft shadow / god ray passes: programs 24 → 30. Low unchanged (nothing of M45–M49 ships on low).
 * D-161 (TASK-611): the earlier prop reveal (tier 2 band 200–260, LOD hand-over with LOD1 kept behind
 * LOD0 until 175–200) draws LOD1 + LOD0 together at T2 on every quality. Low ladder measured: HQ T1
 * 81 MB, Marketing pair 175 calls, DevOps / Research T2 371–387k tris; ΔE passes everywhere. Low
 * drawCalls 170 → 176, triangles 366k → 390k, gpuMemoryMB 80 → 82 (measured + ~1 %, not + 10 %: low
 * is the fallback tier, the headroom stays with medium).
 * TASK-651 (user 2026-11-10): land life and workers appear on the tier-2 band (200–260 u) and the M52 / M53
 * kits landed after D-165: W15e 340 calls (335 before the land life), low L-pairs-hq / -marketing 83–84 MB.
 * Medium drawCalls 330 → 350, low gpuMemoryMB 82 → 86 (measured + ~3 %).
 * TASK-678 (D-181), budgets unchanged (user 2026-11-15: low memory stays 86): a prop group draws only
 * while one of its instances is inside its dither band, and a group with no shadow to cast only while
 * one is inside the view frustum (its island-wide bounding sphere met both). Pixel-identical; low
 * L-pairs-marketing 265 u 178 → 146 calls, W-carnival-noon / -dusk / -arrival 281 / 302 / 228 →
 * 262 / 280 / 198. Low also stores prop vertex colour as 16-bit normalized (batcher `compactColor`,
 * max channel delta 1): every low frame −6 MB, L-pairs-hq 148.4 u 87 → 81 MB after TASK-600.
 * TASK-681 (user 2026-11-16): medium and high store it 16-bit too, so the high night frames
 * (W-ember-lane-night 485, W-fairy-night 486 > 480) fit without raising the budget.
 * TASK-691 (user 2026-11-16, budgets unchanged): the post chain's ping-pong output buffer drops the
 * MSAA ×4 copy and the unread OutputDepth texture (high 118.7 → 15.8 MB at 1920×1080, pixel-identical):
 * W-fairy-night 480.2 → 377.3 MB, W-ember-lane-night 479.5 → 376.7, W8 474.4 → 371.6. Medium / low
 * never had either.
 * TASK-637 (budgets unchanged): medium programs are 15 beyond 420 u (W1, W11, W15, W15b) and 17
 * inside it (G-*-t0 at 380 u, most wow frames). The two are the tilt-shift blur's
 * `KawaseBlurMaterial` + `CopyMaterial` (POST_ZOOM, TASK-586: blur 0 px at 420 u, 2 px at 380 u),
 * +4 full-screen calls (3 Kawase + 1 copy). Not a T0 mesh: same program list as T1 / T2.
 */
export const BUDGETS: Record<'low' | 'medium' | 'high', Budget> = {
  low: {
    drawCalls: 176,
    triangles: 390_000,
    instances: 6_000,
    groundCover: 3_000,
    agents: 25,
    particles: 2_000,
    programs: 12,
    gpuMemoryMB: 86,
    jsHeapMB: 120,
    newSeedMs: 1500,
  },
  medium: {
    drawCalls: 350,
    triangles: 950_000,
    instances: 15_000,
    groundCover: 12_000,
    agents: 60,
    particles: 6_000,
    programs: 20,
    gpuMemoryMB: 200,
    jsHeapMB: 180,
    newSeedMs: 800,
  },
  high: {
    drawCalls: 350,
    triangles: 1_600_000,
    instances: 30_000,
    groundCover: 30_000,
    agents: 110,
    particles: 12_000,
    programs: 30,
    gpuMemoryMB: 480,
    jsHeapMB: 250,
    newSeedMs: 500,
  },
};

/**
 * Frame-time limits on the reference machine's real GPU (`pnpm bench --assert`, TASK-704):
 * 1920×1080, DPR 1, vsync off, on the median of the runs. Low has none.
 */
export const FRAME_LIMITS: Partial<
  Record<'low' | 'medium' | 'high', { p95Ms: number; maxMs: number }>
> = {
  medium: { p95Ms: 16.7, maxMs: 50 },
  high: { p95Ms: 16.7, maxMs: 50 },
};

/** M19 (TASK-408): max new prop defs one island culture may add (content/cultures). */
export const cultureDefsPerIsland = 10;

/** M20 remade islands (D-057): their own def cap and tier-1 cap instead of the shared ones. */
export const cultureCapOverride: Readonly<Record<string, { defs: number; tier1: number }>> = {
  // M29 (TASK-505, D-085): 12 + the marina pier and the star fort (the tier-1 slot)
  // M24 TASK-498 (D-088): Wind Gardens 10 -> 12 (windTunnel = the second tier-1 slot, tunnelFan)
  // M33 TASK-543 (D-117): 12 + the Bot Foundry, Drone Port, test track and Data Lake kit (10 new defs, no tier-1)
  coding: { defs: 22, tier1: 2 },
  hq: { defs: 14, tier1: 1 },
  design: { defs: 15, tier1: 2 },
  // TASK-506 (D-086): +3 for the Customs Port (scannerArch, customsYard, quarantinePontoon), all tier 2
  // TASK-540 (D-120): +2 for the Thrill Test Park (coasterTrack = the second tier-1 slot, coasterStation); the cars, riders and bumper cars are geo-only movers, the TESTED board and the cotton-candy cart variants
  qa: { defs: 17, tier1: 2 },
  // M25 TASK-504 (D-084): the Ember Smiths ledger 10 -> 14 (funicularRail / Car, geyserCone, oreBucket)
  // TASK-509b (D-092): +5 for the lava pack (emberBridge, craterDeck, glassKiln, obsidianShard, devopsBreakwater)
  devops: { defs: 19, tier1: 1 },
  // M27 TASK-517 (D-096): the Beacon Rock ledger 10 -> 11 (diveTower; the cable car, sea signs and guyed mast are variants)
  marketing: { defs: 11, tier1: 1 },
  // M28 TASK-525 (D-106): the Star Academy ledger 10 -> 11 (sundial; the rim telescope deck and the stair lantern are variants)
  // M31 TASK-533 (D-114): the Star Academy ledger 11 -> 14 (tideLab = the tier-1 slot, tideGauge, sunkenCity; the harbour light / shelter / booth / board / bollard are variants, the submersible a geo-only mover)
  research: { defs: 14, tier1: 1 },
};

/** SwiftShader is ~20–50× slower; time budgets are scaled by this when headless. */
export const HEADLESS_TIME_FACTOR = 40;

/**
 * TASK-476 (D-061) near structure merge (render/props/batcher.ts): at tiers 2–3 the LOD0 groups
 * of an island with at most `maxVerts` pre-transformed vertices (instances × geometry vertices)
 * draw as one merged mesh per (island, material class, tier class) — HQ's seven culture gates /
 * stalls / pennant cuts / crates, Design's kit, benches, lanterns, … instead of one instanced
 * group (+ shadow pass) per (def, variant). An island is merged once the camera is within
 * `reach` u of such a group (= the T2 fade-out, TIER_FADE[2]). The merged copy is memory
 * (≈ 60 B per vertex): sweep 2026-10-23 (W16 / W3, seed 1001, medium) maxVerts 1200 → 284 / 185
 * calls at 170 / 169 MB, 1600 → 269 / 175 at 172 / 170, 2500 → 252 / 160 at 176 / 175.
 * TASK-611 (D-161): TIER_FADE[2] moved to 200–260, so `reach` follows to 260 (W16 −7 calls,
 * +2 MB medium / +4 MB on a low T2 view).
 * TASK-652: medium / high merge up to `maxVertsShadowed` (each merged group also drops its shadow
 * pass; the 611 reveal arms the tier-2 groups of every island within 260 u): W16 331 → 320 calls,
 * memory peak 185 → 188 MB. Low keeps `maxVerts` (its 82 MB budget is measured + 1 %).
 * TASK-705: outside capture an island is merged over several frames, `sliceMs` of CPU each (one piece
 * took 30–100 ms and 7–9 MB of upload in a single frame); its groups draw meanwhile.
 */
export const NEAR_MERGE = {
  maxVerts: 1600,
  maxVertsShadowed: 2000,
  reach: 260,
  sliceMs: 2,
} as const;

/**
 * TASK-652 (render/shadow-skip.ts): a prop / terrain mesh skips its shadow pass when its bounding
 * sphere (+ `margin` u for the PCF kernel), swept away from the sun down to `floorY` (the lowest
 * receiver: sea, shallow seabed), lies outside the view frustum — its shadow lands off screen.
 */
export const SHADOW_CULL = { floorY: -6, margin: 2 } as const;

/**
 * What a first visit to the public page downloads in JavaScript (TASK-708), gzip KB: the entry and
 * the chunks it imports, without the world worker. 976 when the bundle was split.
 */
export const BUNDLE = { initialGzipKB: 1050 } as const;
