# Code review of the 2026-11-17 night run (`b219c95..fba313b`)

Date: 2026-12-25. Scope: `src/`, `scripts/` in the diff (61 files, +2653 / −224; the diff touches no `server/` file).
Read against CLAUDE.md, D-188 … D-202 and `mar-tasks/night-plan-2026-11-17.md`.

**Verdict.** No correctness bug, determinism break or GPU leak was found. The one finding that matters is a
performance one: the TASK-694 quad split roughly triples the CPU cost of every terrain chunk build, and those
builds run inside frames. Everything else is low severity.

How things were checked: code reading for every file; three throwaway scripts run with `tsx` outside the repo
(chunk build timing, a 30-seed worldgen sweep, puffin waddle paths). No test suite, shots or build was run
(machine load ≈ 50). Timings below are minimums over 80 runs, because medians on this machine were 2–4× higher.

> **Orchestrator check, same day (TASK-717).** Finding 1 is fixed: heights are rounded once per vertex; splits are
> bit-identical on 64 chunks × 2 levels × seeds 1001 and 42. The absolute timings below did **not** reproduce: the old
> code built a level 3 chunk in 1.3–1.9 ms at best (median 3–4 ms), not 10.1 ms, and the split pass alone took 0.3 ms,
> not 5.6 ms. The gain is in the tail: p95 per build 13–16 → 6–7 ms (level 2) and 9–10 → 5–6 ms (level 3), 80 builds,
> loaded machine. First builds stay slow on a cold JIT. So this is one contributor to hitches at most; TASK-705 decides.

## Findings, by severity

### 1. MEDIUM, confirmed by measurement: `quadSplits` triples the in-frame terrain chunk build (TASK-694)

- **Where.** `src/render/terrain/terrain-mesh.ts:61-107` (`half`, `freeSplitAnti`, `quadSplits`), called from
  `buildChunkGeometry` at `:274`. In-frame callers: `src/render/terrain/terrain.ts:332` (2 builds per frame,
  `TERRAIN_LOD.buildsPerFrame`) and `rebuildChunk` at `:368-401` (every cached level of an edited chunk, synchronously).
- **What.** Every free quad calls `half()` on its four corners, and `half()` is
  `THREE.DataUtils.fromHalfFloat(toHalfFloat(y))`: 8 table-lookup calls per quad, for every level from 0 to the
  chunk's own level, on every build.
- **Measured** (seed 1001, HQ centre chunk, skirts on):

  | Level | Whole build | of which `quadSplits` | Build without it (derived) |
  |---|---|---|---|
  | 2 (1 u, medium's finest, 65² vertices) | 1.87 ms | 1.33 ms (71 %) | ≈ 0.54 ms |
  | 3 (0.5 u, high's finest, 129² vertices) | 10.1 ms | 5.58 ms (55 %) | ≈ 4.5 ms |

  Under the load of this machine the medians were 4.5 ms and 37 ms per build.
- **Trigger.** Any camera move that crosses a LOD band, or pans back over chunks the LRU dropped
  (`TERRAIN_LOD.cache` keeps 20 chunks at level 2 and 6 at level 3). Two builds per frame is now ≈ 3.7 ms on
  medium and ≈ 20 ms on high on an idle core, more under load. A Phase 2 edit pays it for every cached level of
  every touched chunk in one frame.
- **Consequence.** Frame-time spikes while the camera moves, and slower edit strokes. It fits the shape of the
  real-GPU reading (p50 10 ms, p95 67 ms on medium), but this review did not attribute that p95 to it; a
  profile of a camera dolly would settle it. D-198 says "tris / calls / programs unchanged" and lists only the
  shader cost; the CPU cost is not mentioned.
- **Fix.** Round each vertex height to half-float once into a `Float32Array`, then compare plain numbers. A
  copy of `quadSplits` written that way gave bit-identical splits on both levels and ran in 0.32 ms (level 2)
  and 1.25 ms (level 3): about 4× faster, which brings the build back to ≈ 0.9 ms and ≈ 5.8 ms. Optional second
  step: cache a chunk's coarse-level splits, since each level build recomputes levels 0 … k − 1.

### 2. LOW, confirmed by reading: puffins pose, upload and draw every frame at tier ≥ 2 wherever the camera is (TASK-332)

- **Where.** `src/life/critters.ts:632-634` (`update`), `:621` (`frustumCulled = false`), `:776-802` (`render`).
- **Trigger.** Medium or high, zoom tier 2 or 3 over any island, for example a close-up of Coding with
  Marketing 400 u away.
- **Consequence.** Per frame: 4–8 pose evaluations (one closure each, `ctx.h` lookups), two dynamic buffer
  uploads (`instanceMatrix`, `aGait`), a `computeBoundingSphere` whose result is never used because culling is
  off, and one draw call that can never be culled. Small, and constant rather than a spike. D-195 admits the
  draw call but not that it is unconditional.
- **Fix.** Skip `render` when the camera is farther from the colony centre than the tier-2 view distance
  (`ctx.cameraPos` is already on the ctx), and turn frustum culling on with the sphere padded by the flight reach.

### 3. LOW, confirmed by arithmetic and a path trace: a waddling puffin walks into its neighbour (TASK-332)

- **Where.** `src/life/critters.ts:727` (`dist = min(reach, raw · (0.4 + 0.2·r))`), with the separation test at
  `:521` done before the ±0.3 u jitter.
- **Trigger.** Any waddle between two birds less than about 2 u apart. Seed 1001: neighbours at 1.22 u and
  1.61 u leave a centre gap of 0.49–0.97 u at the far end. The model reaches 0.61 u ahead of its centre (beak)
  and the neighbour is 0.27 u wide from its centre, so anything under ≈ 0.9 u touches. Seed 6006 (high) has a
  pair 0.90 u apart, under the 1.1 u `separation`, with a 0.36 u gap.
- **Consequence.** Cosmetic, visible only in a tier-3 close-up: beak inside the neighbour for the 2.5 s pause.
- **Fix.** `dist = min(W.reach, raw − 0.9)` (skip the waddle when that is ≤ 0.2), and test `separation` after the jitter.
- Checked on the same trace and sound: the ground along every waddle path is flat (max height change 0.05 u on
  seeds 1001, 1, 42, 6006), so no bird slides off its shelf.

### 4. LOW, measured: the foundry builds all six pools in the frame a LOD is first reached (TASK-693)

- **Where.** `src/render/foundry-movers.ts:139-142`.
- **Trigger.** The camera first enters the foundry's range, or first crosses into another mover LOD.
- **Consequence.** One frame builds six prop geometries instead of the two or three on show: 4.5 ms warm,
  15 ms on a cold JIT at LOD 0; under 3 ms at LOD 1 and 2. It happens once per LOD per world. D-192 lists the
  memory cost only.
- **Fix, if it shows in a profile.** Build the pools at `createFoundryMovers` time for the LODs the quality can
  reach (world build, behind the loader), or one pool per frame.

### 5. LOW, tests that would still pass with the feature broken

- `src/life/couriers-scroll.test.ts:36-41`: the title says the scroll has "its own spot, beside a waiting
  crate", but the test only counts one scroll instance. Reverting `slot(free)` to `slot(0)`
  (`src/life/couriers.ts:479-491`) keeps it green. Fix: assert the scroll's instance position differs from the
  crate's by a deck-slot spacing.
- `src/world/gen/waterfalls.test.ts:24-31`: "is deterministic" now compares `placeWaterfalls(a)` with a second
  `placeWaterfalls(a)`. That wrapper is no longer what `generateWorld` runs (it uses `planWaterfalls` with the
  rim pass between rank and pick) and has no other caller. The world hashes still cover determinism, so nothing
  is unguarded, but this test checks dead code. Fix: plan on a pre-rim world and compare with `world.waterfalls`, or drop the wrapper.
- `FACET_NORMAL` (`src/render/terrain/terrain-mesh.ts:156-169`) is a hand-written GLSL twin of `quadSplits`
  with no test tying the two together. They agree today (see below), but an edit to either side would shade wall
  facets with the wrong triangle and no test would notice. Fix: generate the GLSL condition and the CPU rule
  from one description, or add a CPU port of the shader rule and compare it with `quadSplits` on seed 1001.
- Puffin continuity (`src/life/critters.test.ts`, "no teleport at a cycle edge") runs only at motion scale 1.
  At the reduced-motion scale of 0.3 the longest waddle ends 0.3 s before the shortest cycle wraps
  (8 + 8.78 + 2.5 + 0.4 = 19.68 s of 20 s). Any slower `waddle.speed`, longer `reach` or `pause`, or a smaller
  `HUD.reducedMotionScale` cuts the waddle at the wrap and the bird jumps up to 1.4 u. Fix: run the same loop at 0.3.

### 6. NOTE: unconditional shader work D-198 does admit

`FACET_NORMAL` fetches the four parent texels on every terrain fragment (`terrain-mesh.ts:159-162`), although
the split only matters where the facet weight is above zero. If the real-GPU p50 needs headroom, skip those four
fetches when the cell's four corner heights span less than the facet threshold allows. Constant cost, not a spike.

## Empty categories

- **Correctness bugs:** none confirmed.
- **Determinism:** none. No `Math.random` / `Date.now` in the diff. `world/` uses `dm.sin / cos / atan2`
  throughout; the `Math.sin / cos / atan2` calls in `planPuffinLedges` and the puffin poses are in `src/life/`,
  outside the D-132 lint scope, like the rest of the life code, and puffins are not part of any world hash.
- **GPU resources without an owner:** none. The puffin geometry, material and mesh go through `AgentKind` into
  the world scope; the foundry pools are scope-owned; the pair-mode DOM host is removed by `scope.defer`.

## Checked and found sound

- **Quad split, mesh side.** `forcedSplit` and the centre-vertex morph target match the nesting argument;
  rebuilds after edits go through `buildChunkGeometry`, so splits never go stale.
- **Quad split, mesh vs shader.** Level 0 is the 4 u level and always free, level 1 is the 2 u level the shader
  models; chunk origins sit on even texels; `sampleSurface` returns grid samples exactly and both sides round
  with the same `toHalfFloat`; the 0.1 u bias cannot tie on half-float differences.
- **Waterfalls (D-194).** The rng draw order is unchanged (jitters, count, then width and seed per pick); the
  picker re-traces the drop on the final terrain and rejects a lip the rim raised. A 30-seed sweep gave 1–3
  falls on every bluff island.
- **Fall sheets (D-200).** The same 30 seeds have no prop within 1.2 u of any ribbon centre line, so the
  seed-1001 test is not hiding other seeds. The sheet test sits at placement, so candidate sets and forks stay.
- **`pocketScan` / `openClear` (D-191).** Deterministic (fixed lattice, shuffle on the rule's fork). The new
  palm rules carry `first: true`, so they do run before older rules; the re-pinned hashes account for that.
- **Alpha-to-coverage (D-188).** The prototype accessor works with three 0.186's constructor assignment; a
  quality switch reloads the page, so the boot-time flag cannot go stale; the thumbnail renderer disables the
  fade, so it writes alpha 1; the pinned `alphaTest` on the depth material matches three's shadow-map rule.
- **God rays, clouds.** No allocation in `MarRaysEffect.update`; off-screen taps are ignored; the belly squash
  has no division by zero and its normal scaling is the correct inverse slope.
- **Couriers and wake.** `slot(free)` wraps by `spec.crates.length`, so a full deck cannot index out of range;
  wake rate and trail life handle slow hulls; `liveCount` only feeds the agent counter and the ambient `room()` test.
- **Puffins.** Poses are finite at flight start and end, flights land exactly on the home spot, the colony is
  never counted or picked (`active` stays 0), and reduced motion reaches it.
- **`?pick=`, bot pair mode, shots glob, gallery cell.** Capture-only paths; nothing runs in a normal session.
