import * as THREE from 'three';
import { GPU_GROUP } from './gpu-memory.ts';
import type { Scope } from '../core/scope.ts';
import type { Steps } from '../core/steps.ts';
import type { System } from '../core/loop.ts';
import type { Quality } from '../core/params.ts';
import { type WorldData, heightAt, sampleGrid, Zone } from '../world/data.ts';
import { worldTextureSteps, type WorldTextures } from './world-textures.ts';
import { buildTerrain, type TerrainView } from './terrain/terrain.ts';
import { createWater, type WaterView } from './water/water.ts';
import { createSky, type SkyView } from './sky/sky.ts';
import { createLightRig, type LightRig } from './lighting.ts';
import { createClouds, type CloudsView } from './clouds/clouds.ts';
import { createLife, type LifeSystem } from '../life/index.ts';
import { createEnvState, nightFar, sampleEnv, type EnvState } from '../env/env-state.ts';
import { SHARED, setWind, writeEnvUniforms, writeWeatherUniforms } from './uniforms.ts';
import { AERIAL, FOG, FOG_T0_SCALE, NIGHT_FAR, POOLS } from '../content/lighting.ts';
import {
  WeatherFsm,
  applyWeather,
  blendFx,
  createWeatherFx,
  type WeatherFx,
  type WeatherName,
} from '../env/weather.ts';
import { createRain, type RainView } from './weather/rain.ts';
import { remap } from '../core/math/index.ts';
import type { CameraWorld } from '../camera/controls.ts';
import { islandFrames } from '../camera/frames.ts';
import type { Counters } from '../capture/api.ts';
import { propBatcherSteps, type PropBatcher } from './props/batcher.ts';
import { createPropMaterials } from './materials/prop-materials.ts';
import { PROP_DEFS, type PropDef } from '../content/props.ts';
import { PropFlag, type PropStore } from '../world/prop-store.ts';
import { appendSettlementProps, fixtureEmitters } from './props/settlement-props.ts';
import { PUFF_CHIMNEY, PUFF_SPRING, PUFF_VENT } from './particles/puffs.ts';
import type { Lod } from '../geo/index.ts';
import { createLanternPools, type LanternPools } from './night/lantern-pools.ts';
import { createBeam } from './night/beam.ts';
import { createBeaconNet } from './night/beacons.ts';
import { createFireworks } from './particles/fireworks.ts';
import { createDrones } from './drones.ts';
import { createMovers } from './movers.ts';
import { createLunaMovers } from './luna-movers.ts';
import { createCultureMovers } from './culture-movers.ts';
import { createTideSub } from './tide-sub.ts';
import { createCoasterMovers } from './coaster-movers.ts';
import { createFoundryMovers, foundryKitGeometry } from './foundry-movers.ts';
import { coasterTrackGeometry } from './coaster-track.ts';
import { LIFE_PLAN } from '../content/life.ts';
import { createWhale, type WhaleView } from './whale.ts';
import { createSkyCraft } from './sky-craft.ts';
import { createWaterfalls } from './waterfalls.ts';
import { createMailCables } from './mail-lines.ts';
import { cableLoops } from '../world/cable-car.ts';
import type { DirtyRegion } from '../world/edit-types.ts';
import type { SubImageRenderer } from './gl-subimage.ts';
import { createPropMirror, type PropMirror } from './props/prop-mirror.ts';
import { createRebuilder, type Rebuilder } from './rebuild.ts';
import { createShadowSkip } from './shadow-skip.ts';
import { NEAR_MERGE } from '../content/budgets.ts';
import { createCultureClock, type CultureClock, type CultureFestival } from './culture-clock.ts';
import { SURFACE_QUALITY } from '../content/materials.ts';

/**
 * Everything seed-derived on the render side (ARCHITECTURE §1 "world scope").
 * Built from WorldData; disposed as a unit on regen.
 */
export interface WorldView {
  world: WorldData;
  textures: WorldTextures;
  group: THREE.Group;
  terrain: TerrainView;
  water: WaterView;
  sky: SkyView;
  lights: LightRig;
  clouds: CloudsView;
  life: LifeSystem;
  props: PropBatcher;
  scatter: { props: PropStore; counts: Record<string, number> };
  env: EnvState;
  /** Weather (TASK-172): FSM, the blended look of the last frame, rain streaks. */
  weather: WorldWeather;
  system: System;
  cameraWorld: CameraWorld;
  hash: string;
  timings: Record<string, number>;
  /**
   * TASK-211: rebuild what an edit touched — textures and props now, terrain chunks queued
   * (≤ 2 per frame; capture mode: all before returning).
   */
  rebuildDirty(region: DirtyRegion): void;
  rebuild: Rebuilder;
  /** Render-store ↔ edit-model prop ids (TASK-213: picking returns edit ids). */
  mirror: PropMirror;
  /** Night lantern pools (re-splatted after prop edits, TASK-213). */
  pools: LanternPools;
  /** Culture clock (TASK-430): island lamp sets, Launch Day Relay, rituals, time gates. */
  culture: CultureClock;
  /** The archipelago's whale (M23 TASK-489); null when the world has no open-sea loop. */
  whale: WhaleView | null;
  /**
   * TASK-213: run the edit rebuild path once on unchanged data (chunk under the camera focus)
   * so the first live edit is warm. Interactive mode only; `between` waits between the steps
   * (idle callbacks). Stops when the world is torn down. Resolves to the time spent (ms).
   */
  prewarmEdits(between?: () => Promise<void>): Promise<number>;
}

export interface WorldWeather {
  fsm: WeatherFsm;
  fx: WeatherFx;
  rain: RainView;
  /** HUD: switch to `w` (cross-fades unless capture; holds one dwell, then auto cycles). */
  set(w: WeatherName): void;
}

/** Weather wiring from the app (TASK-172). */
export interface WorldWeatherOptions {
  /** Starting state (applied instantly). */
  initial: WeatherName;
  /** `?weather=` given: hold the state, no auto cycle. */
  forced: boolean;
  /** Capture (`freeze=1`): every change applies instantly. */
  instant: boolean;
  /** The auto cycle changed the state (HUD icon sync). */
  onChange?: (w: WeatherName) => void;
}

export interface WorldViewDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  quality: Quality;
  scope: Scope;
  getHour: () => number;
  getTime: () => number;
  getTier: () => number;
  counters: Counters;
  now: () => number;
  /** Prop material provider (factory from TASK-104); falls back to a plain Lambert. */
  propMaterial?: (def: PropDef, lod: Lod, groundCover: boolean) => THREE.Material;
  propDepthMaterial?: (def: PropDef, lod: Lod, groundCover: boolean) => THREE.Material | null;
  softAppear?: boolean;
  weather?: WorldWeatherOptions;
  /** Sub-rect texture uploads after edits (`texSubImage2D`); null → full re-uploads. */
  renderer?: SubImageRenderer | null;
  /** Capture (`freeze=1`): edits rebuild synchronously and props appear / vanish instantly. */
  instantEdits?: boolean;
  /** On the generated world, before anything is built: the `?edit=` log replay. */
  beforeBuild?: (world: WorldData) => void;
  /** Orbit target (writes `out`): life wakes the campus being looked at (M14c). */
  getCameraTarget?: (out: THREE.Vector3) => void;
  /** Capture `craft=0`: no sky craft (default true). */
  skyCraft?: boolean;
  /** Capture `birds=0`: no gull flocks (default true). */
  birds?: boolean;
  /** Capture `fog=0`: no distance fog (default true). */
  fog?: boolean;
}

const _focus = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _view = new THREE.Frustum();
const _viewPV = new THREE.Matrix4();
const _aerial = new THREE.Color(AERIAL.color);
const _pool = new THREE.Color(POOLS.color);
const _haze = new THREE.Color(NIGHT_FAR.haze.color);

/**
 * The view of a generated `world` (which it owns from here on), built in steps (TASK-706). Nothing may
 * render or step the loop between them. Stopped half way, `d.scope.dispose()` frees what was made.
 */
export function* worldViewSteps(world: WorldData, d: WorldViewDeps): Steps<WorldView> {
  const { seed } = world;
  const timings: Record<string, number> = {};
  const t0 = d.now();
  // the generated ground decides what can flood (D1): a `?edit=` log replayed below may already
  // have sunk a village, which must then start hidden, not be taken for a seabed village
  const pristine = d.beforeBuild ? { ...world.height, data: world.height.data.slice() } : null;
  d.beforeBuild?.(world);
  // the generator's own clock (it may have run in a worker) + the replay
  timings.gen = world.timings.total + d.now() - t0;
  yield;

  const t1 = d.now();
  const textures = yield* worldTextureSteps(world, d.scope, d.renderer ?? null);
  const group = new THREE.Group();
  group.name = 'world';
  const terrain = buildTerrain(world, textures, d.quality, d.scope);
  group.add(terrain.group);
  yield;
  const water = createWater(world, textures, d.quality, d.scope);
  group.add(water.mesh);
  yield;
  const sky = createSky(d.scene, d.scope, d.quality, seed, world.islands);
  if (sky.mesh) group.add(sky.mesh);
  const lights = createLightRig(d.quality, d.scope);
  group.add(lights.group);
  const settlement = appendSettlementProps(world);
  // `editBase`: a `?edit=` log replayed before the build may have appended props already. The
  // mirror flags flooded settlement props before the pools / batcher / chimneys read the store.
  const mirror = createPropMirror(
    settlement.props,
    world.props.count,
    world.height,
    world.props.editBase ?? world.props.count,
    {
      lots: world.lots.map((l, i) => ({ x: l.x, z: l.z, members: settlement.groups.lots[i] })),
      docks: world.docks.map((k, i) => ({ x: k.x, z: k.z, members: settlement.groups.docks[i] })),
    },
    pristine ?? undefined,
  );
  yield;
  // night lights (TASK-171): lantern-pool texture → SHARED, lighthouse beam mesh
  const pools = createLanternPools(settlement.props, d.scope, d.renderer ?? null);
  // TASK-549: the turning cones fade over land (shore SDF), they light the sea and the air
  const beamLand = { sdf: textures.sdf, gridMap: textures.uGridMap };
  const beam = createBeam(settlement.props, d.scope, beamLand);
  if (beam.mesh) group.add(beam.mesh);
  // M23 TASK-490: the skerry beacons join the lighthouse on one turn with a route-order lag; the
  // 22:01 fireworks over the HQ harbour
  const beacons = createBeaconNet(settlement.props, world, beam, d.scope, beamLand);
  group.add(beacons.group);
  const fireworks = createFireworks(d.scope, d.quality, world);
  if (fireworks.mesh) group.add(fireworks.mesh);
  yield;
  // drone couriers between HQ and the docks (TASK-384)
  const drones = createDrones(world, d.quality, d.scope, seed);
  if (drones.mesh) group.add(drones.mesh);
  // QA Test Factory crates on the conveyor bridges + the loop-track test cart (TASK-401)
  // + the DevOps ore trains and cargo ships (TASK-405)
  const movers = createMovers(settlement.props, d.quality, d.scope, world);
  if (movers.mesh) group.add(movers.mesh);
  if (movers.wheels) group.add(movers.wheels);
  if (movers.ships) group.add(movers.ships);
  if (movers.tugs) group.add(movers.tugs);
  if (movers.lines) group.add(movers.lines.group);
  if (movers.beacon) group.add(movers.beacon.group);
  yield;
  // M53 TASK-672: the sea-top fun park's swing / drop / carousel tops, coaster train and bumper boats
  const luna = createLunaMovers(world, d.scope);
  if (luna) group.add(luna.group);
  const cultureMovers = createCultureMovers(
    settlement.props,
    world,
    d.scope,
    LIFE_PLAN[d.quality].ferries,
    d.quality,
    beamLand,
  );
  group.add(cultureMovers.group);
  yield;
  const tideSub = createTideSub(world, d.scope);
  if (tideSub) group.add(tideSub.mesh);
  yield;
  const coaster = createCoasterMovers(world, d.quality, d.scope);
  if (coaster) group.add(coaster.group);
  const foundry = createFoundryMovers(world, d.quality, d.scope);
  if (foundry) group.add(foundry.group);
  const coasterGeometry = coasterTrackGeometry(world, d.quality);
  const foundryGeometry = foundryKitGeometry(world, d.quality);
  yield;
  const whale = createWhale(world, seed, d.scope);
  if (whale) group.add(whale.mesh);
  yield;
  // hot-air balloons + airship over the archipelago (TASK-335)
  const skyCraft =
    d.skyCraft === false
      ? { meshes: [], update: () => undefined }
      : createSkyCraft(world, d.quality, d.scope, seed);
  for (const m of skyCraft.meshes) group.add(m);
  yield;
  const clouds = createClouds(world, d.quality, d.scope);
  group.add(clouds.group);
  /** Owner render index (house or single prop) → its chimney / vent emitters (follow re-grounding, off while flooded / removed). */
  const chimneys = new Map<number, { e: number; x: number; z: number; dy: number }[]>();
  const addChimney = (
    c: { x: number; y: number; z: number; preset: 'chimney' | 'vent' | 'spring' },
    house: number | undefined,
  ): void => {
    const e = clouds.puffs.addEmitter(
      c.x,
      c.y,
      c.z,
      c.preset === 'vent' ? PUFF_VENT : c.preset === 'spring' ? PUFF_SPRING : PUFF_CHIMNEY,
    );
    if (house === undefined) return;
    let list = chimneys.get(house);
    if (!list) chimneys.set(house, (list = []));
    list.push({ e, x: c.x, z: c.z, dy: c.y - settlement.props.y[house] });
    if (settlement.props.flags[house] & PropFlag.removed)
      clouds.puffs.setEmitter(e, c.x, c.y, c.z, false);
  };
  for (const c of settlement.emitters.chimneys)
    addChimney(c, c.prop ?? settlement.groups.lots[c.lot]?.[0]);
  yield;
  // waterfalls off the bluff lips + mist puffs at their feet, after the chimneys (TASK-395)
  const falls = createWaterfalls(world, d.quality, d.scope, clouds.puffs);
  if (falls.mesh) group.add(falls.mesh);
  // culture scenes with soft steam (the Research test firing, TASK-486)
  cultureMovers.bindPuffs(clouds.puffs);
  whale?.bindPuffs(clouds.puffs);
  clouds.puffs.finalize();
  yield;
  const life = createLife({
    world,
    scope: d.scope,
    seed,
    quality: d.quality,
    water,
    counters: d.counters,
    getTier: d.getTier,
    cameraPos: _camPos,
    cameraTarget: d.getCameraTarget ? _camTarget : undefined,
    // the running ritual of an island (bell hour: the campus bots hurry; cap toss: the students cheer)
    festival: (theme) => (culture.state.festival as Record<string, CultureFestival | null>)[theme],
    hour: d.getHour,
    plan: d.birds === false ? { flocks: 0 } : undefined,
  });
  group.add(life.group);
  d.scope.add(life);
  if (mirror.floodedDocks.size) life.setDocksHidden(mirror.floodedDocks);
  setWind(world.windDir, 1);

  yield;
  const tScatter = d.now();
  const scatter = { props: settlement.props, counts: {} as Record<string, number> };
  timings.scatter = d.now() - tScatter;
  const pm = createPropMaterials(d.scope);
  // HQ mail line cables (TASK-466): one static merged mesh on the props' merged-twin material
  const cables = d.propMaterial
    ? { mesh: null, beacon: null }
    : createMailCables(settlement.props, seed, d.scope, pm, cableLoops(world.islands));
  if (cables.mesh) group.add(cables.mesh);
  if (cables.beacon) group.add(cables.beacon);
  const props = yield* propBatcherSteps(scatter.props, {
    scope: d.scope,
    seed,
    counters: d.counters,
    materialFor: d.propMaterial ?? pm.materialFor,
    depthMaterialFor: d.propDepthMaterial ?? pm.depthMaterialFor,
    // TASK-407 far structure merge (its twins must match the props' own materials)
    mergedMaterialFor: d.propMaterial ? undefined : pm.mergedFor,
    softAppear: d.softAppear ?? true,
    castShadows: d.quality !== 'low',
    nearMergeMaxVerts: d.quality === 'low' ? NEAR_MERGE.maxVerts : NEAR_MERGE.maxVertsShadowed,
    interiorShadows: d.quality === 'high',
    creases: SURFACE_QUALITY[d.quality][0] > 0,
    // TASK-681 (user 2026-11-16): every tier keeps prop colour 16-bit (max channel delta 1)
    compactColor: true,
    instantEdits: d.instantEdits ?? false,
    sliceNow: d.instantEdits ? undefined : d.now,
    world: { height: world.height, islands: world.islands },
    geometryOverride: (id, lod, variant) =>
      coasterGeometry(id, lod) ?? foundryGeometry(id, lod, variant),
  });
  group.add(props.group);
  yield;
  const rebuild = createRebuilder({
    world,
    terrain,
    textures,
    props,
    mirror,
    instant: d.instantEdits ?? false,
    getTime: d.getTime,
    now: d.now,
    counters: d.counters,
    timings,
    renderer: d.renderer ?? null,
  });
  let alive = true;
  d.scope.defer(() => (alive = false));
  // lantern pools follow added / removed / moved / re-grounded pool props (TASK-213); chimney
  // smoke follows its house (re-grounded, off while flooded) and life avoids flooded piers (D1)
  const dockMembers = new Set(settlement.groups.docks.flat());
  d.scope.defer(
    rebuild.onProps({
      after: (ids) => {
        pools.update(ids);
        const store = settlement.props;
        let docks = false;
        let added = false;
        for (const i of ids) {
          if (dockMembers.has(i)) docks = true;
          const list = chimneys.get(i);
          if (!list) {
            // a fixture added in edit mode (steam vent …) gets its emitters now
            if (store.flags[i] & PropFlag.removed) continue;
            for (const c of fixtureEmitters(store, i, PROP_DEFS[store.defId[i]]?.id ?? '')) {
              addChimney(c, i);
              added = true;
            }
            continue;
          }
          const on = (store.flags[i] & PropFlag.removed) === 0;
          for (const c of list) clouds.puffs.setEmitter(c.e, c.x, store.y[i] + c.dy, c.z, on);
        }
        if (added) clouds.puffs.finalize();
        if (docks) life.setDocksHidden(mirror.floodedDocks);
      },
    }),
  );
  timings.build = d.now() - t1;

  const env = createEnvState();
  const hazed = [env.fog, env.horizon];
  const shadowSkip = createShadowSkip([props.group, terrain.group]);
  let lastTier = -1;
  const culture = createCultureClock(world.islands, d.getHour(), d.getTime());
  d.scope.defer(() => culture.dispose());

  // weather (TASK-172): seeded FSM → blended look → EnvState deltas + uniforms + rain
  const wo = d.weather;
  const fsm = new WeatherFsm({
    seed,
    t0: d.getTime(),
    forced: wo?.forced ? wo.initial : null,
    initial: wo?.initial,
    instant: wo?.instant,
    onChange: wo?.onChange,
  });
  const fx = createWeatherFx();
  // rain streaks draw with the puff material (shared program, no compile when rain starts)
  const rain = createRain(
    seed,
    d.quality,
    d.scope,
    clouds.puffs.mesh.material as THREE.ShaderMaterial,
  );
  group.add(rain.mesh);
  // GPU memory owners (`GpuMemory.detail`, TASK-551): the rest of the world group (harbour / culture
  // movers, coaster, foundry, sky craft, beams) counts as `movers`
  const owners: [THREE.Object3D | null | undefined, string][] = [
    [group, 'movers'],
    [terrain.group, 'terrain'],
    [water.mesh, 'water'],
    [falls.mesh, 'water'],
    [sky.mesh, 'sky'],
    [props.group, 'props'],
    [cables.mesh, 'props'],
    [life.group, 'agents'],
    [clouds.group, 'clouds'],
    [clouds.puffs.mesh, 'particles'],
    [rain.mesh, 'particles'],
    [fireworks.mesh, 'particles'],
  ];
  for (const [o, name] of owners) if (o) o.userData[GPU_GROUP] = name;
  // the shared weather uniforms outlive this world: reset them with it
  d.scope.defer(() => {
    writeWeatherUniforms(blendFx({ clear: 1, cloudy: 0, rain: 0, fog: 0 }, fx), env, 0, 0);
    setWind(world.windDir, 1);
  });
  const weather: WorldWeather = {
    fsm,
    fx,
    rain,
    set: (w) => fsm.set(w, d.getTime()),
  };

  const update = (dt: number, alpha: number): void => {
    shadowSkip.restore();
    rebuild.update();
    sampleEnv(d.getHour(), env);
    const time = d.getTime();
    blendFx(fsm.update(time), fx);
    applyWeather(env, fx);
    // aerial perspective (TASK-392): the day fog leans toward a deeper blue (off at golden hour / night)
    const ak = AERIAL.mix * (1 - env.night) * (1 - env.golden);
    env.fog.r += (_aerial.r - env.fog.r) * ak;
    env.fog.g += (_aerial.g - env.fog.g) * ak;
    env.fog.b += (_aerial.b - env.fog.b) * ak;
    d.camera.getWorldPosition(_camPos);
    d.getCameraTarget?.(_camTarget);
    // focus = point on the sea plane the camera looks at (approximate: project forward)
    _focus.set(0, 0, -1).applyQuaternion(d.camera.quaternion);
    const t = _focus.y < -1e-3 ? -_camPos.y / _focus.y : 300;
    _focus.multiplyScalar(Math.min(t, 1500)).add(_camPos);
    // far night look (TASK-715): the moonlit haze separates sea and sky from far
    const far = nightFar(env.night, _camPos.distanceTo(d.getCameraTarget ? _camTarget : _focus));
    SHARED.uNightFar.value = far;
    SHARED.uPoolColor.value.copy(_pool).multiplyScalar(1 + (NIGHT_FAR.pools - 1) * far);
    const hk = NIGHT_FAR.haze.mix * far * (1 - fx.veil);
    for (const c of hazed) {
      c.r += (_haze.r - c.r) * hk;
      c.g += (_haze.g - c.g) * hk;
      c.b += (_haze.b - c.b) * hk;
    }
    const tier = d.getTier();
    writeEnvUniforms(env, time, _camPos, tier);
    writeWeatherUniforms(fx, env, world.windDir, time);
    culture.update(d.getHour(), time, fx.rain);
    setWind(world.windDir, fx.gust);
    // T0 postcard: the fog curve is fitted for island/village views; at map distance it would
    // wash the whole archipelago out, so scale density down with camera distance (D-009).
    const camDist = _camPos.distanceTo(_focus);
    const density =
      d.fog === false ? 0 : FOG.density * remap(camDist, 300, 650, 1, FOG_T0_SCALE) * fx.fog;
    sky.fog.density = density;
    SHARED.uFogDensity.value = density;
    lights.update(env, d.camera, _focus);
    sky.update(env, _camPos, time, culture.state, fx.veil);
    beam.update();
    beacons.update(_camPos);
    drones.update(time);
    movers.update(time, _camPos);
    luna?.update(time, _camPos);
    cultureMovers.update(time, env.hour, env, _camPos, culture.state);
    whale?.update(culture.state.day, time, _camPos);
    tideSub?.update(culture.state.day, time, _camPos);
    coaster?.update(culture.state.day, time, _camPos);
    foundry?.update(time, _camPos, 1 - culture.state.lamps.coding);
    skyCraft.update(time, culture.state, _camPos);
    water.update(_camPos, d.getTime());
    terrain.update(d.getTime());
    clouds.update(d.getTime(), env, _camPos, tier, fx);
    d.camera.getWorldDirection(_camDir);
    rain.update(fx.rain, env, _camPos, _camDir, camDist, world.windDir, fx.gust);
    d.counters.particles =
      clouds.puffs.stats().used +
      rain.count() +
      fireworks.update(time, culture.state.day, fx.rain, d.camera);
    if (tier !== lastTier) {
      lastTier = tier;
      terrain.onTier(tier);
      props.setTier(tier, d.getTime());
      life.onTier(tier);
    }
    _view.setFromProjectionMatrix(
      _viewPV.multiplyMatrices(d.camera.projectionMatrix, d.camera.matrixWorldInverse),
    );
    props.update(d.getTime(), _focus.x, _focus.z, _camPos, _view);
    shadowSkip.skip(d.camera, env.sunDir);
    life.update(dt, alpha);
  };
  // No eager update here: the first update runs after the camera preset is applied so the
  // initial tier is set instantly (no bloom-in queue, no hard pops before the first frame).

  const islands = world.islands.map((i) => {
    // village / dock framing from the settlement pipeline (lots, plaza, piers, moorings): the
    // anchors are the settlement centroid / pier middle, facing the water (D1)
    const frames = islandFrames(world, i.id);
    const anchors = withDefaults(i.anchors, i, world);
    for (const k of ['village', 'dock'] as const) {
      const f = frames[k];
      if (f) anchors[k] = { x: f.x, z: f.z, rotY: f.facing };
    }
    // the island's first waterfall lip, facing downstream (the tour's `waterfall` stop, TASK-473)
    const wf = world.waterfalls.find((w) => w.islandId === i.id);
    if (wf) anchors.waterfall = { x: wf.x, z: wf.z, rotY: wf.rotY };
    return {
      name: i.name,
      archetypeName: i.archetypeName,
      theme: i.theme,
      cx: i.cx,
      cz: i.cz,
      radius: i.radius,
      reach: i.reach,
      peakX: i.peakX,
      peakY: i.peakY,
      peakZ: i.peakZ,
      anchors,
      frames,
    };
  });
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const i of world.islands) {
    minX = Math.min(minX, i.minX);
    maxX = Math.max(maxX, i.maxX);
    minZ = Math.min(minZ, i.minZ);
    maxZ = Math.max(maxZ, i.maxZ);
  }
  if (!Number.isFinite(minX)) {
    minX = maxX = minZ = maxZ = 0;
  }
  const cameraWorld: CameraWorld = {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    radius: Math.max(120, Math.hypot(maxX - minX, maxZ - minZ) / 2 + 60),
    islands,
    heightAt: (x, z) => heightAt(world.height, x, z),
  };

  return {
    world,
    textures,
    group,
    terrain,
    water,
    sky,
    lights,
    clouds,
    life,
    props,
    scatter,
    env,
    weather,
    system: {
      name: 'world-view',
      update,
      fixedUpdate: (dt) => {
        // Warm-up runs fixed steps before the first render: keep the life camera current.
        d.camera.getWorldPosition(_camPos);
        d.getCameraTarget?.(_camTarget);
        life.fixedUpdate(dt);
      },
    },
    cameraWorld,
    hash: world.hashes.world ?? '',
    timings,
    rebuildDirty: (region) => rebuild.rebuildDirty(region),
    rebuild,
    mirror,
    pools,
    culture,
    whale,
    prewarmEdits: (between) =>
      rebuild.prewarm(_focus.x, _focus.z, async () => {
        await between?.();
        return alive;
      }),
  };
}

/** Make sure the camera presets always find beach/village/dock anchors. */
function withDefaults(
  anchors: Record<string, { x: number; z: number; rotY: number }>,
  isl: WorldData['islands'][number],
  world: WorldData,
): Record<string, { x: number; z: number; rotY: number }> {
  const out = { ...anchors };
  const wind = world.windDir;
  // Beach: nearest dry-sand cell (2–4 u inland) to the harbour / lee point, facing the water.
  const seedPt = out.harbour ??
    out.landing ?? {
      x: isl.cx + Math.cos(wind) * isl.radius * 0.8,
      z: isl.cz + Math.sin(wind) * isl.radius * 0.8,
      rotY: wind,
    };
  if (!out.beach) {
    const h = world.height;
    let best: { x: number; z: number; d: number } | null = null;
    const r = Math.ceil((isl.radius + 20) / h.cellSize);
    const ci = Math.round((isl.cx - h.originX) / h.cellSize);
    const cj = Math.round((isl.cz - h.originZ) / h.cellSize);
    for (let j = Math.max(1, cj - r); j < Math.min(h.n - 1, cj + r); j++) {
      for (let i = Math.max(1, ci - r); i < Math.min(h.n - 1, ci + r); i++) {
        const k = j * h.n + i;
        if (world.zone[k] !== Zone.sandDry && world.zone[k] !== Zone.sandBlack) continue;
        const sdf = world.shoreSdf[k];
        if (sdf < 1.5 || sdf > 5) continue;
        const x = h.originX + i * h.cellSize;
        const z = h.originZ + j * h.cellSize;
        const d = Math.hypot(x - seedPt.x, z - seedPt.z);
        if (!best || d < best.d) best = { x, z, d };
      }
    }
    if (best) {
      // face the water: along the SDF gradient toward decreasing distance
      const gx =
        sampleGrid(h, world.shoreSdf, best.x + 2, best.z, 0) -
        sampleGrid(h, world.shoreSdf, best.x - 2, best.z, 0);
      const gz =
        sampleGrid(h, world.shoreSdf, best.x, best.z + 2, 0) -
        sampleGrid(h, world.shoreSdf, best.x, best.z - 2, 0);
      out.beach = { x: best.x, z: best.z, rotY: Math.atan2(-gz, -gx) };
    }
  }
  // leeward side of the island = downwind
  const lee = {
    x: isl.cx + Math.cos(wind) * isl.radius * 0.8,
    z: isl.cz + Math.sin(wind) * isl.radius * 0.8,
    rotY: wind + Math.PI,
  };
  if (!out.beach) out.beach = out.harbour ? { ...out.harbour } : lee;
  if (!out.village)
    out.village = out.harbour
      ? { x: (out.harbour.x + isl.cx) / 2, z: (out.harbour.z + isl.cz) / 2, rotY: out.harbour.rotY }
      : { x: isl.cx, z: isl.cz, rotY: wind };
  if (!out.dock) out.dock = out.harbour ? { ...out.harbour } : lee;
  if (!out.peak) out.peak = { x: isl.peakX, z: isl.peakZ, rotY: 0 };
  return out;
}

export { SHARED };
