import * as THREE from 'three';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import { parseParams, type Params } from './core/params.ts';
import {
  loadStoredDpr,
  loadStoredQuality,
  pickQuality,
  QUALITY_PRESETS,
  storeDpr,
  storeQuality,
} from './core/quality.ts';
import { Loop } from './core/loop.ts';
import { Scope } from './core/scope.ts';
import { createLatest } from './core/latest.ts';
import { nextTask, runSliced, runSteps, type Steps } from './core/steps.ts';
import { createWorldSource, spawnWorldWorker, type WorldSource } from './core/world-source.ts';
import { diffData } from './core/diff-data.ts';
import { Emitter, type AppEvents } from './core/events.ts';
import { createBackend, type RendererBackend } from './render/backend.ts';
import { createPostChain, type PostChain } from './render/post/composer.ts';
import { withEverythingDrawn } from './render/prewarm.ts';
import { setLitCoverage } from './render/materials/factory.ts';
import { createLoader } from './ui/loader.ts';
import { injectStyles, preloadFonts } from './ui/styles.ts';
import { createStatsOverlay, readInfo, type StatsOverlay } from './debug/stats.ts';
import type { ShotPreset } from './content/shots.ts';
import type { Counters, MarislandApi, PerfResult, RenderInfo } from './capture/api.ts';
import {
  Governor,
  governorLabel,
  governorLevels,
  startLevel,
  type GovernorAction,
} from './core/governor.ts';
import {
  GOVERNOR,
  GOVERNOR_DPR_FLOOR,
  GOVERNOR_LOW_UPGRADES,
  GOVERNOR_START_DPR,
  PANEL_LOAD,
  PERF_PATH,
} from './content/governor.ts';
import { runPerfPath } from './debug/perf.ts';
import { createGpuTimer, type GpuTimer } from './render/gpu-timer.ts';
import { measureGpuMemory, type GpuMemory } from './render/gpu-memory.ts';
import { orbitPoseOf } from './camera/perf-path.ts';
import { createCameraSystem, lookFromOrbit, type CameraSystem } from './camera/controls.ts';
import { themeOf } from './camera/poses.ts';
import { buildGallery } from './render/gallery-scene.ts';
import { worldViewSteps } from './render/world-view.ts';
import { warmGroundDetail } from './render/terrain/ground-detail.ts';
import { SHARED } from './render/uniforms.ts';
import { createHud, type Hud } from './ui/hud.ts';
import { createCurtain } from './ui/curtain.ts';
import { createIntro, type Intro } from './camera/intro.ts';
import { createTour } from './camera/tour.ts';
import { ISLAND_ACCENTS } from './content/islands-ui.ts';
import { HUD, INTRO } from './content/ui.ts';
import { CAMERA } from './content/tiers.ts';
import { FRAMING } from './content/camera.ts';
import { loadPrefs, storePrefs, type UiPrefs } from './ui/settings.ts';
import { photoFilename } from './ui/hud-math.ts';
import type { WeatherName } from './core/params.ts';
import type { TestScene } from './render/test-scene.ts';
import { createInteraction, type Interaction } from './interact/interaction.ts';
import type { PickHit } from './interact/picking.ts';
// ---- edit mode (TASK-212) imports
import { editHash, heightAt as worldHeightAt, type WorldData } from './world/data.ts';
import type { DirtyRegion } from './world/edit-types.ts';
import { createEditSession, type EditSession } from './edit/session.ts';
import type { HistoryLike, StorageLike, WorldEditApi } from './edit/session-types.ts';
import { createToolState } from './edit/tools.ts';
import { createBrushCursor } from './edit/cursor.ts';
import { createGhost } from './edit/ghost.ts';
import { createEditMode, editCameraOf, EDIT_FALLBACKS, type EditMode } from './edit/edit-mode.ts';
import type { WorldView } from './render/world-view.ts';
import {
  loadWorldEditApi,
  type WorldEditApi as LoadedWorldEditApi,
} from './edit/world-edit-api.ts';
import { SessionHistory } from './edit/session-history.ts';
import { createEditApplier } from './edit/apply.ts';
import { runEditSelftest, testBrush } from './render/rebuild-testing.ts';
import { staticEditBinding } from './ui/edit-panel.ts';
import { EDIT_PANEL } from './content/edit-ui.ts';
import { createFleetClient, fleetModeOf } from './fleet/client.ts';
import { createFleetKey } from './fleet/key.ts';
import { FLEET_PORT, FLEET_WS_PATH, type RouteRun } from './fleet/protocol.ts';
import { inboxItems, waitingJobs } from './fleet/inbox.ts';
import { ChunkError, lazyModule } from './core/lazy.ts';
import { showNotice } from './ui/notice.ts';
import { LAZY_UI } from './content/ui.ts';
import type { Desk } from './ui/desk.ts';
import type * as FleetUiModule from './ui/fleet-ui.ts';
import { deskInsets, deskLayout } from './ui/desk-layout.ts';
import { capturePick } from './capture/pick.ts';
import { createFleetBeacons } from './life/fleet-beacons.ts';
import { createBotFx } from './life/bot-fx.ts';
import { createBotLineup } from './life/bot-lineup.ts';
import { Couriers } from './life/couriers.ts';
import { RouteLine } from './life/route-line.ts';
import type { MapFocus } from './life/route-map.ts';
import { bindFleetToBots, type FleetBots } from './life/fleet-bots.ts';
import { FLEET } from './content/fleet.ts';

/**
 * Composition root (ARCHITECTURE §1). Owns scopes, the loop and the systems.
 * Everything seed-derived lives in `worldScope` and is disposed on regen.
 */
export interface Ctx {
  params: Params;
  appScope: Scope;
  worldScope: Scope;
  loop: Loop;
  events: Emitter<AppEvents>;
  backend: RendererBackend;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  post: PostChain | null;
  cam: CameraSystem;
  quality: 'low' | 'medium' | 'high';
  width: number;
  height: number;
  info: RenderInfo;
  counters: Counters;
  timings: Record<string, number>;
  tier: number;
  seed: number;
  worldHash: string;
}

const now = (): number => performance.now();

// ---- chunks loaded on demand (TASK-708): what a visitor of the public page does not need
/** `generateWorld` on the main thread: capture, no Worker, a failed worker. */
const loadGenerator = lazyModule('generate', () => import('./world/generate.ts'));
/** The `?shot=` presets (QA data). */
const loadShots = lazyModule('shots', () => import('./content/shots.ts'));

// ---- edit mode (TASK-212) injection points: the orchestrator maps these onto TASK-201
// (`world/edit.ts`: applyEdit, canPlace, encodeLog, decodeLog) and TASK-211 (`edit/history.ts`)
// after merge. Until then the fallbacks reject every edit and keep no history.
let loadedEditApi: LoadedWorldEditApi | null = null;
const worldEditApi = (): WorldEditApi<WorldData> | null => {
  const api = loadedEditApi;
  if (!api) return null;
  return {
    applyEdit: api.applyEdit,
    encodeLog: api.encodeLog,
    decodeLog: api.decodeLog,
    canPlace: (w, cmd) => {
      const r = api.canPlace?.(w, cmd);
      return r === undefined ? { ok: true } : typeof r === 'boolean' ? { ok: r } : r;
    },
  };
};
const createEditHistory = (): HistoryLike => new SessionHistory();
const editStorage = (): StorageLike | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export async function boot(): Promise<void> {
  // first of all: the bridge's secret leaves the address bar
  const fleetKey = createFleetKey(window);
  fleetKey.take();
  const root = document.getElementById('app');
  if (!root) throw new Error('#app missing');
  injectStyles();
  const t0 = now();
  const params = parseParams(location.search);
  const loader = createLoader(root, !params.freeze);
  const api = installApi();
  // TASK-706: interactive worlds are generated in a worker and built in slices, so the page keeps
  // running; capture does the same work on the main thread in one go (`selftest=worker`: live)
  const sliced = !params.freeze || params.selftest === 'worker';
  const source = createWorldSource({
    generate: async (seed) => (await loadGenerator()).generateWorld(seed, { now }),
    spawn: sliced ? spawnWorldWorker : null,
  });
  const drive = <T>(steps: Steps<T>, signal?: AbortSignal): Promise<T> =>
    sliced
      ? runSliced(steps, { now, pause: nextTask, signal })
      : Promise.resolve().then(() => runSteps(steps));

  try {
    const shot = params.shot ? await shotPreset(params) : undefined;
    applyShotPreset(params, shot);
    // on a fleet page the panel is asked for now, next to the first world
    const fleetUiWanted =
      params.hud &&
      !params.gallery &&
      fleetModeOf(params.fleet, params.freeze, location.hostname) !== 'off';
    const loadFleetUi = fleetUiWanted
      ? lazyModule('fleet-ui', () => import('./ui/fleet-ui.ts'))
      : null;
    loadFleetUi?.().catch(() => {}); // reported where the panel is mounted
    // the first world grows while the fonts load and the renderer starts
    const firstWorld = params.gallery ? null : source.generate(params.seed);
    firstWorld?.catch(() => {}); // reported where it is awaited
    await preloadFonts();
    await document.fonts.ready;
    loader.setProgress(0.1);

    const canvas = document.createElement('canvas');
    canvas.className = 'mar-canvas';
    root.insertBefore(canvas, loader.el);

    // Quality: probe a throwaway context for the renderer string? No — the backend
    // reads it; pick a provisional quality, then correct for software renderers.
    const stored = loadStoredQuality();
    let quality = pickQuality(
      {
        rendererString: '',
        deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4,
        cores: navigator.hardwareConcurrency ?? 4,
        touch: navigator.maxTouchPoints > 0,
        screenWidth: screen.width,
      },
      params.quality || stored,
    );
    const useComposerProvisional = QUALITY_PRESETS[quality].composer;
    const backend = createBackend({
      canvas,
      quality,
      capture: params.freeze,
      dprOverride: params.dpr,
      useComposer: useComposerProvisional,
    });
    if (!params.quality && !stored && backend.isSoftware) quality = 'low';
    const preset = QUALITY_PRESETS[quality];
    // TASK-687: MSAA (high) fades lit materials by alpha-to-coverage, before any is built
    setLitCoverage(preset.msaa > 0);
    // If the provisional composer choice disagrees with the final preset, fix tone mapping.
    backend.renderer.toneMapping = preset.composer ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    api.renderer = backend.rendererString;
    api.quality = quality;
    api.seed = params.seed;
    loader.setProgress(0.2);

    const appScope = new Scope('app');
    const worldScope = new Scope('world');
    appScope.add({ dispose: () => backend.dispose() });
    /** The app is gone: a chunk that arrives now is dropped. */
    let gone = false;
    appScope.defer(() => (gone = true));
    const events = new Emitter<AppEvents>();
    // ---- fleet (TASK-563): bridge socket or the deterministic mock; app-scoped (outlives regen).
    // Wall clock for "since 12 min": fixed under capture so shots reproduce.
    const wallNow = params.freeze ? (): number => FLEET.captureNow : (): number => Date.now();
    const fleetUrl = `ws://localhost:${Number.isNaN(params.bridge) ? FLEET_PORT : params.bridge}${FLEET_WS_PATH}`;
    const fleet = createFleetClient({
      mode: fleetModeOf(params.fleet, params.freeze, location.hostname),
      seed: params.seed,
      now: wallNow(),
      frozen: params.freeze || params.simt > 0,
      chain: shot?.fleetChain ?? 'pending',
      url: fleetUrl,
      key: () => fleetKey.get(),
    });
    appScope.defer(() => fleet.dispose());
    // TASK-752: a newer link of the bridge, opened in this tab, changes the fragment only
    const onKey = (): void => {
      if (fleetKey.take()) fleet.reconnect();
    };
    window.addEventListener('hashchange', onKey);
    appScope.defer(() => window.removeEventListener('hashchange', onKey));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 3000);
    camera.position.set(0, 200, 300);
    camera.lookAt(0, 0, 0);

    const ctx: Ctx = {
      params,
      appScope,
      worldScope,
      loop: null as unknown as Loop,
      events,
      backend,
      scene,
      camera,
      post: null,
      cam: null as unknown as CameraSystem,
      quality,
      width: 1,
      height: 1,
      info: {
        calls: 0,
        triangles: 0,
        points: 0,
        lines: 0,
        programs: 0,
        geometries: 0,
        textures: 0,
      },
      counters: {
        hardPops: 0,
        instances: 0,
        groundCover: 0,
        agents: 0,
        particles: 0,
        gpuMemoryMB: 0,
        rebuilds: 0,
      },
      timings: {},
      tier: 0,
      seed: params.seed,
      worldHash: '',
    };

    if (preset.composer)
      ctx.post = createPostChain(backend.renderer, scene, camera, preset.msaa, appScope);

    /** What the scene is drawn at. With a composer the canvas stays at `backend.dpr` (D-242). */
    let sceneDpr = backend.dpr;
    const resize = (): void => {
      const w = Math.max(1, root.clientWidth);
      const h = Math.max(1, root.clientHeight);
      ctx.width = w;
      ctx.height = h;
      backend.resize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      ctx.post?.setSize(w, h, sceneDpr);
      events.emit('resized', { width: w, height: h, dpr: backend.dpr });
    };
    resize();
    window.addEventListener('resize', resize);
    appScope.defer(() => window.removeEventListener('resize', resize));

    SHARED.uDebugMask.value = params.debug === 'mask' ? 1 : 0;
    let stats: StatsOverlay | null = null;
    if (params.debug === 'stats') stats = createStatsOverlay(root, quality);

    /** GPU timer queries around each frame while a `perf` run is active. */
    let gpuTimer: GpuTimer | null = null;
    // GPU memory (D-022): summed from the allocations when read (harness snapshot, stats), at
    // most once per rendered frame — no per-frame cost
    let gpuMem: GpuMemory | null = null;
    let gpuMemFrame = -1;
    const gpuMemory = (): GpuMemory => {
      const r = backend.renderer;
      if (!gpuMem || r.info.render.frame !== gpuMemFrame) {
        gpuMemFrame = r.info.render.frame;
        const t = now();
        gpuMem = measureGpuMemory(r, scene, ctx.post?.composer ?? null);
        ctx.timings.gpuMemoryMs = now() - t;
      }
      return gpuMem;
    };
    Object.defineProperty(ctx.counters, 'gpuMemoryMB', {
      enumerable: true,
      get: () => Math.round(gpuMemory().total),
    });
    Object.defineProperty(ctx.counters, 'gpuMemoryDetail', {
      enumerable: true,
      get: () => {
        const out: Record<string, number> = {};
        for (const [k, v] of Object.entries(gpuMemory().detail)) out[k] = Math.round(v * 10) / 10;
        return out;
      },
    });
    const gpuParts: [string, (g: GpuMemory) => number][] = [
      ['gpuGeometryMB', (g) => g.geometry],
      ['gpuTextureMB', (g) => g.textures],
      ['gpuTargetMB', (g) => g.targets],
      ['gpuShadowMB', (g) => g.shadow],
      ['gpuCanvasMB', (g) => g.canvas],
    ];
    for (const [key, part] of gpuParts)
      Object.defineProperty(ctx.timings, key, {
        enumerable: true,
        get: () => Math.round(part(gpuMemory()) * 10) / 10,
      });
    const dofFocus = new THREE.Vector3();
    let statsMem = '';
    /** From the old world's teardown to the new one's first frame: nothing to draw. */
    let swapping = false;
    /** The loop may run: set at the end of `boot`. */
    let booted = false;
    const render = (): void => {
      if (swapping) return;
      const r = backend.renderer;
      r.info.reset();
      gpuTimer?.begin();
      // debug=mask skips the post chain: its tone mapping (−0.04 linear offset), bloom, tilt-shift
      // and DOF moved the flat mask colours off the ladder's classes on medium / high (TASK-463)
      if (ctx.post && SHARED.uDebugMask.value < 0.5) {
        // DOF focus (high, T3) on the orbit target: the composer's fallback, the screen-centre ray
        // ∩ sea plane, lies 15–25 u past an elevated campus and blurred it whole (TASK-463)
        if (ctx.cam) ctx.post.setFocus(ctx.cam.controls.getTarget(dofFocus));
        ctx.post.render(1 / 60);
      } else r.render(scene, camera);
      gpuTimer?.end();
      readInfo(r, ctx.info);
      const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      if (mem) ctx.timings.jsHeapMB = Math.round(mem.usedJSHeapSize / 1048576);
      if (stats) {
        // the memory split re-measured twice a second at 60 fps (debug overlay only)
        if (r.info.render.frame % 30 === 1) {
          const g = gpuMemory();
          statsMem = `mem ${Math.round(g.total)} MB  ${Object.entries(g.detail)
            .map(([k, v]) => `${k} ${v.toFixed(1)}`)
            .join('  ')}`;
        }
        stats.update(
          1000 / Math.max(frameMs, 1),
          loop.cpuMs,
          ctx.info,
          ctx.tier,
          ctx.counters,
          `${governorLabel(governor.state)}\n${statsMem}`,
        );
      }
    };
    let frameMs = 16.7;
    let lastT = now();
    const loop = new Loop({
      manual: params.freeze,
      render,
      now,
      minFrameMs: () => (panelOpen && !cam.controls.active ? 1000 / PANEL_LOAD.fps : 0),
    });
    ctx.loop = loop;

    // ---- quality governor (TASK-191, ARCHITECTURE §8): DPR first, then the detail-tier cap.
    // Off in capture (determinism), under `perf=1` (measure the quality as configured) and while
    // photo mode is frozen. An explicit `?dpr=` pins the pixel ratio (tier steps only). A first visit
    // starts in the middle and works its way up; the ratio that held is remembered (D-242).
    const dprFloor = Number.isFinite(params.dpr)
      ? backend.dpr
      : Math.min(backend.dpr, GOVERNOR_DPR_FLOOR[quality]);
    const dprLevels = governorLevels(backend.dpr, dprFloor, GOVERNOR);
    /** The quality as configured: nothing to look for, nothing to remember. */
    const measured = params.freeze || params.perf || params.gallery || Number.isFinite(params.dpr);
    const storedDpr = measured ? 0 : loadStoredDpr(quality);
    const governor = new Governor(
      dprLevels,
      ctx.post ? GOVERNOR : { ...GOVERNOR, maxUpgrades: GOVERNOR_LOW_UPGRADES },
      now() / 1000,
      measured ? 0 : startLevel(dprLevels, storedDpr || GOVERNOR_START_DPR[quality]),
      storedDpr > 0,
    );
    const setSceneDpr = (dpr: number): void => {
      if (dpr === sceneDpr) return;
      sceneDpr = dpr;
      if (ctx.post) ctx.post.setSize(ctx.width, ctx.height, dpr);
      else {
        backend.setPixelRatio(dpr);
        resize();
      }
    };
    setSceneDpr(governor.current.dpr);
    if (params.freeze) governor.setDisabled('capture', true, 0);
    if (params.perf) governor.setDisabled('perf', true, 0);
    if (params.gallery) governor.setDisabled('gallery', true, 0);
    events.on('photoMode', ({ frozen }) => governor.setDisabled('photo', frozen, now() / 1000));
    /** Highest detail tier the world renders (the governor's last resort lowers it). */
    let tierCap = 3;
    // Edit mode (TASK-221): the governor holds its level and the tier cap is lifted, so the
    // detail under the brush never steps while editing (placed props stay visible).
    let editing = false;
    events.on('editModeChanged', ({ active }) => {
      editing = active;
      governor.setDisabled('edit', active, now() / 1000);
    });
    let provenAt = Infinity;
    const applyGovernor = (a: GovernorAction): void => {
      setSceneDpr(a.to.dpr);
      // a level that was just gone up to is remembered once it has held
      provenAt = a.kind === 'up' ? a.t + GOVERNOR.trialSeconds : Infinity;
      if (a.kind === 'down' && !measured) storeDpr(quality, a.to.dpr);
      tierCap = a.to.tierCap;
      ctx.timings.govLevel = a.level;
      ctx.timings.govDpr = a.to.dpr;
      ctx.timings.govTierCap = a.to.tierCap;
      events.emit('governorChanged', {
        level: a.level,
        dpr: a.to.dpr,
        tierCap: a.to.tierCap,
        p90: a.p90,
      });
      console.info(
        `[marisland] governor ${a.kind}: p90 ${a.p90.toFixed(1)} ms → dpr ${a.to.dpr}, tier cap ${a.to.tierCap}`,
      );
    };
    loop.add({
      name: 'frame-timer',
      update: () => {
        const t = now();
        frameMs = t - lastT;
        lastT = t;
        if (!governor.enabled) return;
        const a = governor.sample(frameMs, t / 1000);
        if (a) applyGovernor(a);
        else if (t / 1000 > provenAt) {
          provenAt = Infinity;
          if (!measured) storeDpr(quality, governor.current.dpr);
        }
      },
    });
    // TASK-754: beside the open panel the map is a backdrop. The governor holds meanwhile: 30 fps by
    // choice says nothing about the device.
    let panelOpen = false;
    events.on('panelOpen', ({ open }) => {
      if (open === panelOpen || measured) return;
      panelOpen = open;
      governor.setDisabled('panel', open, now() / 1000);
      const { dpr } = governor.current;
      if (ctx.post) setSceneDpr(open ? Math.min(dpr, PANEL_LOAD.dpr) : dpr);
    });
    if (!Number.isNaN(params.time)) loop.clock.dayTime = params.time;
    if (params.freeze) loop.clock.daySpeed = 0;

    const cam = createCameraSystem(camera, canvas, events, !params.freeze);
    ctx.cam = cam;
    loop.add(cam);
    // Reduced motion: `rm=1` forces it; otherwise the persisted HUD choice, else the OS setting.
    // Capture ignores stored prefs (same URL → same pixels on any machine).
    const prefs: UiPrefs = params.freeze ? { reducedMotion: null, compass: true } : loadPrefs();
    const reduced =
      params.rm || (prefs.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches);
    cam.setReducedMotion(reduced);
    appScope.defer(() => cam.dispose?.());
    /** The live world's life system (motion scale follows reduced motion; null in the gallery). */
    let worldLife: { setMotionScale(s: number): void } | null = null;
    /** The live world's pointer interaction (picking, hover, reactions); null in the gallery. */
    let interaction: Interaction | null = null;
    /** Fleet session <-> bot binding of the live world (TASK-564) and its hover tip (set with the HUD). */
    let fleetBots: FleetBots | null = null;
    let botTip: (hit: PickHit | null, x: number, y: number) => void = () => {};
    /** M51 courier ships of the live world (TASK-622 card / picking); null without a fleet feed. */
    let courierKind: Couriers | null = null;
    /** TASK-749: what the panel and the HUD say about the route on the map (set once they exist). */
    let mapView: { focus(): MapFocus; hidden(): boolean } | null = null;
    let routeLine: RouteLine | null = null;
    /** The live world's editor (TASK-212); null in capture / the gallery. */
    let editMode: EditMode | null = null;
    let editSession: EditSession | null = null;
    // Weather (TASK-172): `?weather=` holds a state; otherwise the world's seeded FSM cycles.
    // The HUD button (weatherChanged) switches it; auto changes sync the HUD icon.
    let worldWeather: { set(w: WeatherName): void } | null = null;
    let currentWeather: WeatherName = params.weather || 'clear';
    events.on('weatherChanged', ({ weather: w }) => {
      currentWeather = w;
      worldWeather?.set(w);
    });
    const motionScale = (): number => (cam.reducedMotion ? HUD.reducedMotionScale : 1);
    const detailTier = (): number => (editing ? cam.tier : Math.min(cam.tier, tierCap));
    loop.add({
      name: 'tier-sync',
      update: () => {
        ctx.tier = detailTier();
      },
    });

    // ---- Phase 2 edits (TASK-211): the edit model loads lazily (null when world/edit.ts is not
    // in the build); `?edit=` is replayed right after generateWorld, before the first build.
    loadedEditApi = params.gallery ? null : await loadWorldEditApi();
    const edits = createEditApplier(loadedEditApi, {
      seed: params.seed,
      encoded: params.edit,
    });
    /** The live world view (edit target, test brush); null in the gallery / while torn down. */
    let liveWorld: WorldView | null = null;

    // ---- world
    /** Build and wire the view of `world`; null = the asset gallery. */
    function* buildWorld(world: WorldData | null): Steps<TestScene> {
      if (!world) return buildGallery(worldScope);
      const { seed } = world;
      const startWeather = currentWeather;
      const wv = yield* worldViewSteps(world, {
        scene,
        camera,
        quality,
        scope: worldScope,
        getHour: () => loop.clock.dayTime,
        getTime: () => loop.clock.time,
        getTier: detailTier,
        counters: ctx.counters,
        now,
        weather: {
          initial: currentWeather,
          forced: !!params.weather,
          instant: params.freeze,
          onChange: (w) => {
            currentWeather = w;
            hud?.setState({ weather: w });
          },
        },
        renderer: backend.renderer,
        instantEdits: params.freeze,
        beforeBuild: (w) => edits.beforeBuild(w),
        getCameraTarget: (o) => void cam.controls.getTarget(o),
        skyCraft: params.craft,
        birds: params.birds,
        fog: params.fog,
      });
      liveWorld = wv;
      edits.attach({ world: wv.world, rebuildDirty: (r) => wv.rebuildDirty(r) });
      // rebuild timings / counters land in the world's timings object: mirror them each frame
      const timings = wv.timings;
      Object.assign(ctx.timings, wv.timings);
      worldLife = wv.life;
      if (fleet.mode !== 'off') {
        const fb = (fleetBots = bindFleetToBots(fleet, wv.life));
        const fbs = {
          name: 'fleet-bots',
          fixedUpdate: () => fb.update(wv.life.kinds.workers?.simT ?? 0),
        };
        loop.add(fbs);
        worldScope.defer(() => (loop.remove(fbs), fb.dispose()));
        const wk = wv.life.kinds.workers;
        if (wk) {
          const fbb = createFleetBeacons(
            wv.life.group,
            worldScope,
            wk,
            () => fb.boundBots(),
            camera,
          );
          loop.add(fbb);
          worldScope.defer(() => loop.remove(fbb));
        }
        // M51 courier ships: one per island, driven by the gates (frozen: capture clock + sim time)
        const lifeOpts = {
          seed,
          scope: worldScope,
          group: wv.life.group,
          cameraPos: camera.position,
        };
        const clockMs = (t: number): number =>
          params.freeze ? FLEET.captureNow + t * 1000 : Date.now();
        const routes = (): readonly RouteRun[] => fleet.chat?.routes ?? [];
        const cour = new Couriers(lifeOpts, wv.life.ctx, wv.world, {
          gates: () => fleet.gates.values(),
          sessions: () => fleet.sessions,
          clockMs,
          routes,
        });
        wv.life.add(cour);
        wv.life.kinds.couriers = cour;
        courierKind = cour;
        worldScope.defer(() => (courierKind = null));
        // TASK-749: the way ahead of the route on the map
        const line = new RouteLine(lifeOpts, wv.life.ctx, {
          routes,
          focus: () => mapView?.focus() ?? null,
          turns: (chat) => fleet.chatTurns(chat),
          hidden: () => mapView?.hidden() ?? false,
          clockMs,
          path: (from, to) => cour.path(from, to),
          berths: cour.berths,
        });
        wv.life.add(line);
        wv.life.kinds.route = line;
        routeLine = line;
        worldScope.defer(() => (routeLine = null));
      }
      {
        // TASK-592: bot particles (done sparkles, swap poof) and the `?bots=lineup` QA grid
        const wkr = wv.life.kinds.workers;
        if (wkr) {
          const bfx = createBotFx(
            wv.life.group,
            worldScope,
            quality,
            seed,
            wkr,
            camera,
            () => loop.clock.time,
          );
          loop.add(bfx);
          worldScope.defer(() => loop.remove(bfx));
          if (params.bots) {
            const lu = createBotLineup(
              wv.life.group,
              worldScope,
              wv.life.ctx,
              wkr.mesh.material as THREE.Material,
              () => loop.clock.time,
              params.bots,
              camera,
            );
            if (lu) {
              loop.add(lu);
              worldScope.defer(() => loop.remove(lu));
            }
          }
        }
      }
      worldWeather = wv.weather;
      if (currentWeather !== startWeather) wv.weather.set(currentWeather); // picked meanwhile
      if (cam.reducedMotion) wv.life.setMotionScale(motionScale());
      // picking / hover / reactions run right after the world view (agent matrices are final)
      const ia = createInteraction({
        wv,
        camera,
        dom: canvas,
        events,
        scope: worldScope,
        seed,
        quality,
        counters: ctx.counters,
        getTime: () => loop.clock.time,
        reduced: cam.reducedMotion,
        motionScale: motionScale(),
        listen: !params.freeze,
        onHover: (hit, x, y) => botTip(hit, x, y),
      });
      interaction = ia;

      // ---- edit mode (TASK-212) ----------------------------------------------------------
      // Per world: session (applyEdit → rebuildDirty → log → autosave), tools, brush cursor,
      // prop ghost, input routing. Not in capture (`freeze=1`: no cursor, deterministic frames).
      // `?edit=` is replayed before the build by TASK-211 (then `session.adopt(log)`); otherwise
      // the autosave for this seed is restored here.
      if (!params.freeze) {
        const we = worldEditApi();
        const rebuildable = wv as typeof wv & { rebuildDirty?: (r: DirtyRegion) => void };
        const session = createEditSession({
          seed,
          apply: we ? (cmd) => we.applyEdit(wv.world, cmd) : EDIT_FALLBACKS.apply,
          rebuild: (r) => rebuildable.rebuildDirty?.(r),
          history: createEditHistory(),
          encode: we ? we.encodeLog : EDIT_FALLBACKS.encode,
          decode: we ? we.decodeLog : EDIT_FALLBACKS.decode,
          storage: editStorage(),
          timer: {
            set: (fn, ms) => window.setTimeout(fn, ms),
            clear: (h) => window.clearTimeout(h as number),
          },
          now: () => Date.now(),
          resetWorld: () => void rebuildWorld(seed, 'keep'),
        });
        const ground = (x: number, z: number): number => worldHeightAt(wv.world.height, x, z);
        const mode = createEditMode({
          session,
          tools: createToolState(seed),
          cursor: createBrushCursor({
            terrainAt: ia.terrainAt,
            heightAt: ground,
            reduced: () => cam.reducedMotion,
          }),
          ghost: createGhost({ scope: worldScope, parent: wv.group, seed, camera }),
          interaction: ia,
          cam: editCameraOf(cam),
          events,
          dom: canvas,
          canPlace: we ? (cmd) => we.canPlace(wv.world, cmd) : EDIT_FALLBACKS.canPlace,
          heightAt: ground,
          propRotY: (id) => wv.scatter.props.rotY[id] ?? 0,
          reduced: () => cam.reducedMotion,
          listen: true,
        });
        editSession = session;
        editMode = mode;
        loop.add(mode.system);
        const bootLog = edits.log();
        if (bootLog.cmds.length) session.adopt(bootLog);
        else if (!new URLSearchParams(location.search).has('edit')) session.restore();
        const flush = (): void => session.flush();
        window.addEventListener('pagehide', flush);
        // entering edit mode ends the opening sequence (the intro owns the camera)
        const offEdit = events.on('editModeChanged', ({ active }) => {
          if (active) intro?.skip();
        });
        worldScope.defer(() => {
          offEdit();
          window.removeEventListener('pagehide', flush);
          loop.remove(mode.system);
          mode.dispose();
          session.dispose();
          if (editMode === mode) editMode = null;
          if (editSession === session) editSession = null;
        });
      }
      // ---- end edit mode (TASK-212) ------------------------------------------------------
      const system = {
        name: wv.system.name,
        fixedUpdate: (dt: number) => wv.system.fixedUpdate?.(dt),
        update: (dt: number, alpha: number) => {
          wv.system.update?.(dt, alpha);
          ia.system.update?.(dt, alpha);
          if (timings.rebuildMs !== undefined) {
            ctx.timings.rebuildMs = timings.rebuildMs;
            ctx.timings.rebuildMaxMs = timings.rebuildMaxMs;
            ctx.timings.rebuildAvgMs = timings.rebuildAvgMs;
            ctx.timings.rebuildTexMs = timings.rebuildTexMs;
            ctx.timings.rebuildUploadMs = timings.rebuildUploadMs;
            ctx.timings.rebuildPropsMs = timings.rebuildPropsMs;
          }
        },
      };
      return { group: wv.group, system, hash: wv.hash, cameraWorld: wv.cameraWorld };
    }
    const tGen = now();
    // seed-independent, so it fits in the wait for the first world (low has no detail layers)
    if (firstWorld && quality !== 'low') await drive(warmGroundDetail());
    const bootWorld = await firstWorld;
    ctx.timings.genWait = now() - tGen;
    loader.setProgress(0.4);
    let testScene = await drive(buildWorld(bootWorld));
    scene.add(testScene.group);
    worldScope.defer(() => scene.remove(testScene.group));
    loop.add(testScene.system);
    ctx.worldHash = testScene.hash;
    ctx.timings.total = now() - tGen;
    cam.setWorld(testScene.cameraWorld);
    // Fitted presets keep clear of the HUD dock + label row when the HUD is on (D2).
    cam.setSafeInsets(params.hud && !params.gallery ? FRAMING.hudInsets : FRAMING.bareInsets);
    // … and of the panel v2 cards (TASK-720): the fleet dock (a live one arrives with the first
    // snapshot, after this pose), a preset's open inspector
    if (params.hud && !params.gallery && fleet.mode !== 'off') {
      const mode =
        params.panel === 'admin'
          ? 'wide'
          : shot?.fleetOpen || shot?.fleetList
            ? 'narrow'
            : 'closed';
      const [vw, vh] = [window.innerWidth, window.innerHeight];
      const l = deskLayout(vw, vh, mode, true, !!shot?.fleetTerm);
      cam.setSafeInsets(deskInsets(l, vw, vh, FRAMING.hudInsets));
    }
    cam.applyPreset(params.cam || 'overview', false);

    // `introt` (capture) renders the intro at a fixed time, curtain included.
    const introCapture = params.freeze && Number.isFinite(params.introt) && !params.gallery;
    const curtain = params.freeze && !introCapture ? null : createCurtain(root, reduced);
    if (curtain) appScope.defer(() => curtain.dispose());
    // Prewarm against the composer's target when post is on: program keys include the
    // output colour space / tone mapping of the current target, so compiling for the canvas
    // would compile every program twice (once more on the first composer frame).
    const prewarm = async (): Promise<void> => {
      const r = backend.renderer;
      if (ctx.post) r.setRenderTarget(ctx.post.sceneTarget);
      try {
        const world = r.compileAsync(scene, camera);
        r.setRenderTarget(null);
        await Promise.all([world, ctx.post?.compile()]);
      } finally {
        r.setRenderTarget(null);
      }
    };
    /**
     * TASK-705, after the first frame of a world: draw everything once, whatever the camera sees and
     * the zoom has switched on, so no upload, render pipeline or lazy post pass is left for the first
     * zoom-in. It leaves a garbled canvas and shadow map: a normal frame has to follow.
     */
    const firstUse = (): void => {
      const t = now();
      const post = SHARED.uDebugMask.value < 0.5 ? ctx.post : null;
      withEverythingDrawn(scene, () => {
        if (post) post.renderAll();
        else backend.renderer.render(scene, camera);
      });
      ctx.timings.firstUse = now() - t;
    };

    /** The replaced world's materials, kept until the new programs are linked. */
    let oldMaterials: Scope | null = null;
    const freeOldMaterials = (): void => {
      oldMaterials?.dispose();
      oldMaterials = null;
    };
    /** Let go of the live world: no edit, pick or weather change reaches it any more. */
    const detachWorld = (): void => {
      swapping = true;
      if (!params.freeze) hud?.bindEdit(null); // (capture keeps its static panel binding)
      edits.attach(null);
      liveWorld = null;
      worldWeather = null;
      worldLife = null;
      interaction = null;
      fleetBots = null;
      loop.remove(testScene.system);
    };
    /** Free the world's GPU resources and stop its system (idempotent; also a half-built one). */
    const teardownWorld = (): void => {
      // the session owns the interactive log: hand it to the applier so a `keep` rebuild
      // (context restore) replays the same edits before the new build
      if (editSession) edits.adoptLog(editSession.log);
      detachWorld();
      worldScope.dispose();
      freeOldMaterials();
    };
    interface Swap {
      seed: number;
      /** Camera afterwards: the `overview` preset, or the current orbit pose. */
      pose: 'overview' | 'keep';
      /** The old world stays on screen until this settles (the curtain is closed). */
      covered?: Promise<void>;
    }
    /** The edit mode was on when its world went: the next finished world resumes it. */
    let resumeEditing = false;
    /**
     * Replace the world (new seed, `api.regen`, context restore). The old one keeps running and stays
     * editable while the new one is generated: nothing is shared with the worker. It has to go before
     * the build: both on the GPU would double the memory peak, and the views write the same `SHARED`
     * uniforms. From there to the settled first frame the loop is stopped (a frame mid-`compileAsync`
     * would compile synchronously), so no program compiles and no bloom-in queue is left on the first
     * visible frame. Aborted (newer request, context loss), it leaves at the next pause; the next run
     * frees whatever was built.
     */
    const swapWorld = async (s: Swap, signal: AbortSignal): Promise<void> => {
      const t0 = now();
      const [world] = await Promise.all([
        params.gallery ? null : source.generate(s.seed, signal),
        s.covered,
      ]);
      signal.throwIfAborted();
      const tSwap = now();
      ctx.timings.genWait = tSwap - t0;
      // the old world's edit mode ends with it; the new world's resumes editing (reset, new seed)
      resumeEditing ||= editMode?.active ?? false;
      tour.stop();
      loop.stop();
      const kept = s.pose === 'keep' ? orbitPoseOf(cam.controls) : null;
      detachWorld();
      // Old materials outlive the old world until the new one has compiled: three frees a
      // program when its last material is disposed, so disposing them first relinks every
      // program of the new world (≈ 0.4 s per regen under SwiftShader, TASK-191).
      // (after an aborted swap they are here already, and what it built goes entirely)
      const keep = oldMaterials ? (): boolean => false : isMaterial;
      oldMaterials ??= new Scope('world-materials');
      await drive(worldScope.disposeSteps(keep, oldMaterials));
      signal.throwIfAborted();
      testScene = await drive(buildWorld(world), signal);
      scene.add(testScene.group);
      worldScope.defer(() => scene.remove(testScene.group));
      loop.add(testScene.system);
      ctx.seed = s.seed;
      ctx.worldHash = testScene.hash;
      api.seed = s.seed;
      cam.setWorld(testScene.cameraWorld);
      hud?.setWorld(testScene.cameraWorld, ISLAND_ACCENTS);
      if (!params.freeze) hud?.bindEdit(editMode);
      if (resumeEditing) editMode?.setActive(true);
      resumeEditing = false;
      tour.stop(); // started meanwhile, on the old islands
      if (kept) {
        lookFromOrbit(
          cam.controls,
          kept.tx,
          kept.ty,
          kept.tz,
          kept.dist,
          kept.pitch,
          kept.az,
          false,
        );
        cam.controls.update(0);
      } else cam.applyPreset('overview', false);
      const tBuilt = now();
      ctx.timings.regenBuild = tBuilt - tSwap;
      await prewarm();
      signal.throwIfAborted();
      freeOldMaterials();
      const tCompiled = now();
      ctx.timings.regenCompile = tCompiled - tBuilt;
      swapping = false;
      loop.step(1 / 30, 1);
      if (sliced) await nextTask();
      if (swapping) signal.throwIfAborted(); // the context went; for a newer request, finish first
      firstUse();
      render(); // in the same task: the page never shows what `firstUse` drew
      ctx.timings.regenMs = now() - t0;
      governor.reset(now() / 1000);
      events.emit('seedChanged', { seed: s.seed });
      if (booted) loop.start();
    };
    const swaps = createLatest(swapWorld);
    appScope.defer(() => swaps.dispose());
    const rebuildWorld = (seed: number, pose: Swap['pose']): Promise<void> =>
      swaps.request({ seed, pose });

    /** New-seed calls whose world is not up yet: the last one opens the curtain. */
    let newSeeds = 0;
    const newSeed = async (seed: number): Promise<void> => {
      newSeeds++;
      try {
        await swaps.request({ seed, pose: 'overview', covered: curtain?.close() });
      } catch (e) {
        // the generator did not load (TASK-708): the old world is still there, the button works
        if (!(e instanceof ChunkError)) throw e;
        console.warn('[marisland]', e);
        showNotice(root, LAZY_UI.worldFailed);
      } finally {
        newSeeds--;
      }
      if (newSeeds === 0) void curtain?.open();
    };

    // ---- HUD (TASK-182). Other systems hook in through `events`: weatherChanged,
    // reducedMotionChanged, photoMode (+ the existing qualityChanged).
    let intro: Intro | null = null;
    let weather: WeatherName = params.weather || 'clear';
    let photoFrozen = false;
    let daySpeedBeforeFreeze = loop.clock.daySpeed;
    const setReduced = (on: boolean): void => {
      cam.setReducedMotion(on);
      worldLife?.setMotionScale(motionScale());
      if (on) intro?.skip();
      events.emit('reducedMotionChanged', { reduced: on, motionScale: motionScale() });
    };
    const setFrozen = (on: boolean): void => {
      if (on === photoFrozen) return;
      photoFrozen = on;
      if (on) {
        intro?.skip();
        daySpeedBeforeFreeze = loop.clock.daySpeed;
        loop.clock.daySpeed = 0;
      } else {
        loop.clock.daySpeed = daySpeedBeforeFreeze;
      }
      events.emit('photoMode', { active: hud?.photoMode ?? false, frozen: on });
    };
    let hud: Hud | null = null;
    /** Panel v2 (with a fleet, TASK-720): timeline dock + inspector. */
    let desk: Desk | null = null;
    let syncFleet = (): void => {};
    /** Load and mount it (a failure is reported; the next call tries again). Null: no fleet. */
    let openFleetUi: (() => Promise<void>) | null = null;
    mapView = {
      focus: () => desk?.inspector.mapFocus() ?? null,
      hidden: () => !!hud && (hud.photoMode || hud.editing),
    };
    /** The Admin button was pressed before the panel was there. */
    let wantBoard = false;
    if (params.hud && !params.gallery) {
      hud = createHud(
        root,
        {
          onNewSeed: () => void newSeed((Math.random() * 1e9) >>> 0),
          onHour: (h) => {
            loop.clock.dayTime = h;
          },
          onWeather: (w) => {
            weather = w;
            events.emit('weatherChanged', { weather });
          },
          onSound: () => {},
          onTour: (on) => {
            if (on) tour.start();
            else tour.stop();
            hud?.setState({ tour: tour.active }); // a refused start (intro) stays unlit
          },
          onCompass: () => cam.resetNorth(),
          onWhole: () => cam.applyPreset('overview', true),
          onLabel: (name) => {
            void cam.flyToIsland(name);
            // with a fleet the island's list card opens beside it (TASK-756)
            const isl = testScene.cameraWorld.islands.find((i) => i.name === name);
            const theme = isl && themeOf(isl);
            if (theme && !hud?.editing) desk?.openIsland(theme);
          },
          onQuality: (q) => {
            // Quality picks the renderer path (composer, MSAA, shadows): apply on reload.
            storeQuality(q);
            events.emit('qualityChanged', { quality: q });
            const u = new URL(location.href);
            u.searchParams.delete('quality');
            location.replace(u.toString());
          },
          onReducedMotion: (on) => {
            prefs.reducedMotion = on;
            storePrefs(prefs);
            setReduced(on);
          },
          onCompassVisible: (on) => {
            prefs.compass = on;
            storePrefs(prefs);
          },
          onPhotoMode: (active) => {
            if (!active) cam.setFov(CAMERA.fov);
            events.emit('photoMode', { active, frozen: photoFrozen });
          },
          onEditPanel: (open) => editMode?.setActive(open),
          onFov: (deg) => cam.setFov(deg),
          onAdmin: (open) => {
            if (desk) return desk.setBoardOpen(open);
            wantBoard = true;
            void openFleetUi?.();
          },
          onFreeze: setFrozen,
          onShutter: () =>
            new Promise((resolve) => {
              if (swapping) return resolve(null); // no world to photograph
              // preserveDrawingBuffer is off outside capture: render and grab in the same task.
              render();
              canvas.toBlob(
                (blob) =>
                  resolve(
                    blob ? { blob, filename: photoFilename(api.seed, loop.clock.dayTime) } : null,
                  ),
                'image/png',
              );
            }),
        },
        {
          quality,
          reducedMotion: reduced,
          compass: prefs.compass,
          weather,
          fov: camera.fov,
          frozen: false,
          tour: false,
        },
        params.freeze,
      );
      hud.setWorld(testScene.cameraWorld, ISLAND_ACCENTS);
      appScope.defer(() => hud?.dispose());
      hud.setAway(cam.tier > 0);
      appScope.defer(events.on('tierChanged', ({ tier }) => hud?.setAway(tier > 0)));
      // ---- edit panel (TASK-221): drives the live world's edit mode; `E` / Esc / the brush
      // button / Done / photo mode all meet in `editModeChanged` ↔ `openPanel`. Capture has no
      // edit mode: `panel=edit[:tool]` shows a static panel (fixed tool, the log's change count).
      const liveEdit = editMode as EditMode | null;
      if (liveEdit) hud.bindEdit(liveEdit);
      else if (params.panel === 'edit')
        hud.bindEdit(
          staticEditBinding(
            createToolState(params.seed, { tool: params.panelTool || EDIT_PANEL.captureTool }),
            edits.log().cmds.length,
          ),
        );
      events.on('editModeChanged', ({ active }) => {
        if (active && !hud?.editing) hud?.openPanel('edit');
        else if (!active && hud?.editing) hud.openPanel('');
      });
      // ---- panel v2 (TASK-720): timeline dock + inspector, a chunk of its own (TASK-708): the
      // public page (no fleet) never fetches it
      if (loadFleetUi) {
        const h = hud;
        /** Without the panel the Admin button still shows what waits, and a click tries again. */
        let offWaiting: (() => void) | null = null;
        const fallback = (e: unknown): void => {
          if (params.freeze) throw e; // never shoot a frame that lacks its panel
          console.warn('[marisland]', e);
          showNotice(root, LAZY_UI.panelFailed);
          const count = (): void => h.setState({ waiting: waitingJobs(inboxItems(fleet)) });
          h.setState({ admin: 'closed' });
          offWaiting ??= fleet.subscribe(count);
          count();
        };
        appScope.defer(() => offWaiting?.());
        const mount = (m: typeof FleetUiModule): void => {
          if (desk || gone) return;
          offWaiting?.();
          const ui = m.createFleetUi({
            hud: h,
            fleet,
            fleetUrl,
            fleetKey: () => fleetKey.get(),
            seed: params.seed,
            capture: params.freeze,
            now: wallNow,
            preset: shot,
            cam,
            camera,
            canvas,
            events,
            scope: appScope,
            world: () => testScene.cameraWorld,
            bots: () => fleetBots,
            couriers: () => courierKind,
            routeChat: () => routeLine?.chat ?? null,
          });
          desk = ui.desk;
          syncFleet = ui.sync;
          botTip = ui.botTip;
          // later than boot: what boot would have done with it
          if (!booted) return;
          syncFleet();
          if (params.panel === 'admin' || wantBoard) desk.setBoardOpen(true);
          if (params.panel === 'admin' && params.admin) desk.inspector.showBoard(params.admin);
        };
        openFleetUi = () => loadFleetUi().then(mount, fallback);
      }
      loop.add({
        name: 'hud',
        update: () => {
          hud?.update(
            camera,
            cam.controls.azimuthAngle,
            cam.tier,
            loop.clock.dayTime,
            ctx.width,
            ctx.height,
          );
          syncFleet();
        },
      });
    }
    if (reduced) events.emit('reducedMotionChanged', { reduced, motionScale: motionScale() });
    loader.setProgress(0.6);

    // ---- tour (TASK-473): the wow chain the idle camera flies (replaces the idle orbit); the
    // HUD toggle / `tour=1` start it, any input hands the camera back. In capture it starts
    // before the warm-up, so the pose at `simt` is a pure function of time.
    const tour = createTour({
      cam,
      clock: loop.clock,
      events,
      listen: !params.freeze,
      // its button stands in "Harita araçları": opening the list must not stop the tour first
      ignoreInput: (t) =>
        t instanceof Element && t.closest('[data-action="tour"],[data-action="tools"]') !== null,
      onActive: (on) => hud?.setState({ tour: on }),
    });
    loop.add(tour);
    appScope.defer(() => tour.dispose());
    tour.setIdleStart(params.tour === 'idle' && !params.freeze && !params.perf && !params.gallery);
    if (params.freeze && params.tour === 'now' && !params.gallery) tour.start();

    // after the tour: its HUD button can be pressed during this wait
    if (openFleetUi) {
      const mounted = openFleetUi();
      // capture waits for it however long; a live page goes on and takes it when it comes
      await (params.freeze
        ? mounted
        : Promise.race([mounted, new Promise((r) => setTimeout(r, LAZY_UI.panelWaitMs))]));
    }

    if (params.debug === 'wire') {
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && 'wireframe' in m) (m as THREE.MeshLambertMaterial).wireframe = true;
      });
    }

    // ---- prewarm + warm-up
    const tCompile = now();
    await prewarm();
    ctx.timings.compile = now() - tCompile;
    loader.setProgress(0.8);
    if (params.simt > 0) loop.warmUp(params.simt);
    // 3 settle frames
    const turn = (): Promise<void> | undefined => (sliced ? nextTask() : undefined);
    loop.step(1 / 30, 1);
    await turn();
    firstUse();
    await turn();
    loop.step(1 / 30, 2);
    ctx.timings.boot = now() - t0;
    loader.setProgress(1);

    // ---- api
    api.step = (dt = 1 / 30, n = 1) => loop.step(dt, n);
    api.setCamera = (preset: string) => {
      cam.applyPreset(preset, false);
      loop.step(1 / 30, 1);
    };
    api.setTime = (hour: number) => {
      loop.clock.dayTime = ((hour % 24) + 24) % 24;
      loop.step(1 / 30, 1);
    };
    api.dolly = (fromDist: number, seconds: number) => {
      const c = cam.controls;
      const to = c.distance;
      const n = Math.max(1, Math.round(seconds * 30));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        void c.dollyTo(fromDist + (to - fromDist) * (t * t * (3 - 2 * t)), false);
        loop.step(1 / 30, 1);
      }
    };
    const asResult = (h: PickHit | null): ReturnType<MarislandApi['pick']> =>
      h
        ? {
            kind: h.kind,
            id: h.id,
            name: h.name,
            instanceIndex: h.instanceIndex,
            x: h.x,
            y: h.y,
            z: h.z,
          }
        : null;
    api.pick = (x, y) => asResult(interaction?.pickAt(x, y) ?? null);
    api.hover = (x, y) => asResult(interaction?.hoverAt(x, y) ?? null);
    api.click = (x, y) => asResult(interaction?.clickAt(x, y) ?? null);
    // `?perf=1` / api.perf(): one run at a time; a second call joins the running one.
    let perfRun: Promise<PerfResult> | null = null;
    api.perf = (flight) => {
      if (perfRun) return perfRun;
      tour.setBlocked('perf', true);
      // measure the quality as configured: no DPR / tier steps during the flight
      if (!flight?.adapt) governor.setDisabled('perf', true, now() / 1000);
      const gl = backend.renderer.getContext() as WebGL2RenderingContext;
      gpuTimer = params.freeze ? null : createGpuTimer(gl);
      const run = runPerfPath({
        cam,
        loop,
        now,
        manual: params.freeze,
        gl,
        gpuTimer,
        presets: flight?.presets ?? PERF_PATH.presets,
        probe: () => ({
          programs: ctx.info.programs,
          geometries: ctx.info.geometries,
          textures: ctx.info.textures,
          heapMB: ctx.timings.jsHeapMB ?? 0,
        }),
        seconds: PERF_PATH.seconds,
        manualFps: PERF_PATH.manualFps,
      }).then((r) => {
        gpuTimer?.dispose();
        gpuTimer = null;
        perfRun = null;
        tour.setBlocked('perf', false);
        if (!params.perf) governor.setDisabled('perf', false, now() / 1000);
        ctx.timings.perfP50 = r.p50;
        ctx.timings.perfP95 = r.p95;
        ctx.timings.perfFrames = r.frames;
        if (r.cpuP50 !== undefined) ctx.timings.perfCpuP50 = r.cpuP50;
        if (r.cpuP95 !== undefined) ctx.timings.perfCpuP95 = r.cpuP95;
        if (r.gpuP50 !== undefined) ctx.timings.perfGpuP50 = r.gpuP50;
        if (r.gpuP95 !== undefined) ctx.timings.perfGpuP95 = r.gpuP95;
        const gpu = r.gpuP50 !== undefined ? ` · gpu p50 ${r.gpuP50} / p95 ${r.gpuP95} ms` : '';
        console.info(
          `[marisland] perf ${PERF_PATH.seconds} s path · quality ${quality} · ${r.frames} frames · ` +
            `frame p50 ${r.p50} / p95 ${r.p95} ms · cpu p50 ${r.cpuP50} / p95 ${r.cpuP95} ms${gpu}`,
        );
        return r;
      });
      perfRun = run;
      return run;
    };
    api.regen = (seed: number) => rebuildWorld(seed, 'keep');
    // Phase 2 (TASK-211): capture mode renders the edited frame right away
    const afterEdit = (): void => {
      if (params.freeze) loop.step(1 / 30, 1);
    };
    api.edit = (cmd) => {
      const r = editSession ? editSession.apply(cmd) : edits.apply(cmd);
      if (r.ok) afterEdit();
      return r.reason === undefined ? { ok: r.ok } : { ok: r.ok, reason: r.reason };
    };
    api.undo = () => {
      const ok = editSession ? editSession.undo() : edits.undo();
      if (ok) afterEdit();
      return ok;
    };
    api.redo = () => {
      const ok = editSession ? editSession.redo() : edits.redo();
      if (ok) afterEdit();
      return ok;
    };
    api.editLog = () => (editSession ? editSession.log : edits.available ? edits.log() : null);
    api.testBrush = (x, z, r, delta) => {
      const wv = liveWorld as WorldView | null;
      if (!wv) return null;
      const res = testBrush(wv.world, x, z, r, delta);
      wv.rebuildDirty(res.dirty);
      afterEdit();
      return {
        chunks: res.dirty.chunks.length,
        props: res.dirty.props.length,
        sdf: res.dirty.sdf,
        pending: wv.rebuild.pending,
      };
    };
    api.memory = () => ({
      geometries: backend.renderer.info.memory.geometries,
      textures: backend.renderer.info.memory.textures,
    });
    Object.defineProperties(api, {
      info: { get: () => ctx.info },
      counters: { get: () => ctx.counters },
      timings: { get: () => ctx.timings },
      tier: { get: () => ctx.tier },
      // generated-world hash, `:<editHash>` appended while edits are applied (sweep item 6):
      // an edited frame is told apart in the manifest, an unedited one keeps its old hash
      worldHash: {
        get: () => {
          const wv = liveWorld as WorldView | null;
          const log = api.editLog();
          return wv && log && log.cmds.length > 0
            ? `${ctx.worldHash}:${editHash(wv.world)}`
            : ctx.worldHash;
        },
      },
    });

    // ---- WebGL context loss (TASK-191, ARCHITECTURE §1): three re-inits its GL state on
    // restore; we rebuild the world from the current seed (fresh uploads + prewarm) with the
    // camera pose kept. api.ready is false between loss and the rebuilt first frame.
    let gpuReady = true;
    const restoreWaiters: Array<(err: unknown) => void> = [];
    const onLost = (e: Event): void => {
      e.preventDefault(); // without this the browser never restores the context
      gpuReady = false;
      if (booted) api.ready = false;
      loop.stop();
      swaps.pause();
      // Free the world now: GL deletes on a lost context are silent no-ops, while after the
      // restore they would hit objects of the old context (INVALID_OPERATION spam).
      teardownWorld();
      ctx.timings.contextLosses = (ctx.timings.contextLosses ?? 0) + 1;
      events.emit('contextLost', { lost: true });
      console.warn('[marisland] WebGL context lost');
    };
    const onRestored = (): void => {
      const t = now();
      // a swap the loss cut short starts over; its data may already exist, its GPU half is gone
      const again = swaps.request(swaps.pending ?? { seed: api.seed, pose: 'keep' });
      swaps.resume();
      again
        .then(() => {
          ctx.timings.contextRestoreMs = now() - t;
          gpuReady = true;
          if (booted) api.ready = true;
          events.emit('contextLost', { lost: false });
          console.info(
            `[marisland] WebGL context restored, world rebuilt in ${(now() - t).toFixed(0)} ms`,
          );
          for (const w of restoreWaiters.splice(0)) w(null);
        })
        .catch((err: unknown) => {
          api.error = `context restore failed: ${String(err)}`;
          for (const w of restoreWaiters.splice(0)) w(err);
        });
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    appScope.defer(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    });

    /**
     * Leak checks compare `renderer.info.memory`, which counts a geometry from its first draw:
     * a life mesh that is hidden (`count 0`) or frustum-culled at one measurement and drawn at
     * the other (a sailboat entering the view, the wake starting) read as ±1 (sweep D4). Before
     * each measurement every object of the scene is uploaded once — all forced visible and
     * unculled for one render into the composer target (selftest pages only) — so the count is
     * every live geometry, whatever the camera sees.
     */
    const memoryAll = (): { geometries: number; textures: number } => {
      const r = backend.renderer;
      if (ctx.post) r.setRenderTarget(ctx.post.sceneTarget);
      try {
        withEverythingDrawn(scene, () => r.render(scene, camera));
      } finally {
        r.setRenderTarget(null);
      }
      // low has no buffer: that draw went to the canvas the harness screenshots
      const m = api.memory();
      render();
      return m;
    };
    if (params.selftest === 'regen') await selftestRegen(api, params.seed, ctx, memoryAll);
    if (params.selftest === 'edit' && liveWorld) {
      const wv: WorldView = liveWorld;
      const r = runEditSelftest(
        {
          world: wv.world,
          rebuildDirty: (region) => wv.rebuildDirty(region),
          flush: () => wv.rebuild.flush(),
          step: () => loop.step(1 / 30, 1),
          memory: memoryAll,
          calls: () => ctx.info.calls,
          now,
        },
        params.seed,
      );
      ctx.timings.selftestEditGeoDelta = r.geoDelta;
      ctx.timings.selftestEditTexDelta = r.texDelta;
      ctx.timings.selftestEditMs = r.ms;
      ctx.timings.selftestEditCalls = r.calls;
    }
    const ctxLoss = (): Promise<void> =>
      selftestContextLoss(backend.renderer, ctx, {
        isReady: () => gpuReady,
        whenRestored: () =>
          new Promise<void>((resolve, reject) =>
            restoreWaiters.push((err) => (err ? reject(err as Error) : resolve())),
          ),
        step: () => loop.step(1 / 30, 1),
      });
    if (params.selftest === 'worker')
      await selftestWorker(api, params.seed, {
        source,
        memory: memoryAll,
        building: () => swapping,
        loseContext: ctxLoss,
      });
    if (params.selftest === 'prewarm')
      await selftestPrewarm(backend.renderer, api, params.seed, ctxLoss);
    if (params.selftest === 'ctxloss') await ctxLoss();

    // ---- intro (ART_BIBLE §8): off for intro=0, capture, reduced motion, the gallery.
    const runIntro =
      !params.freeze && params.intro && !params.perf && !reduced && !params.gallery && curtain;
    let hudShownByIntro = false;
    if ((runIntro || introCapture) && curtain) {
      const cw = testScene.cameraWorld;
      const hero =
        cw.islands.find((i) => (i.archetypeName ?? i.name) === 'Hearthholm') ?? cw.islands[0];
      hud?.setLabelsHidden(true);
      const it = createIntro({
        cam,
        heroX: hero?.cx ?? cw.centerX,
        heroZ: hero?.cz ?? cw.centerZ,
        onCurtainOpen: () => {
          hud?.dockWordmark();
          if (!introCapture) void curtain.open();
        },
        onLabels: () => hud?.setLabelsHidden(false),
        onHud: () => {
          hudShownByIntro = true;
          hud?.show();
        },
        onDone: () => {
          loop.remove(it);
          intro = null;
          tour.setBlocked('intro', false);
          if (params.tour === 'now') tour.start();
          for (const [type, fn] of skipListeners) window.removeEventListener(type, fn);
        },
      });
      intro = it;
      tour.setBlocked('intro', true);
      const skip = (): void => it.skip();
      const skipListeners: Array<[string, () => void]> = [
        ['pointerdown', skip],
        ['keydown', skip],
        ['wheel', skip],
        ['touchstart', skip],
      ];
      if (introCapture) {
        // Deterministic still of the sequence at `introt` seconds (TASK-181 timing review).
        const t = params.introt;
        it.seek(t);
        curtain.setProgress((t - INTRO.curtainAt) / INTRO.curtainSeconds);
        if (t >= INTRO.duration) {
          it.dispose();
          intro = null;
          cam.applyPreset('postcard', false);
        }
        loop.step(1 / 30, 1);
      } else {
        curtain.setClosed();
        loop.add(it);
        for (const [type, fn] of skipListeners)
          window.addEventListener(type, fn, { passive: true });
      }
    }
    await loader.finish();
    booted = true;
    governor.reset(now() / 1000);
    if (!params.freeze) loop.start();
    if (!params.freeze && !runIntro && params.tour === 'now') tour.start();
    if (!runIntro && !introCapture) hud?.show();
    else if (!hudShownByIntro) hud?.showWordmark();
    syncFleet(); // capture renders no further HUD frame after the HUD popped in
    // (`editMode` is assigned inside buildWorld: widen the narrowed `null`)
    const bootEdit = editMode as EditMode | null;
    const bootDesk = desk as Desk | null;
    if (params.panel === 'edit' && params.panelTool) bootEdit?.setTool(params.panelTool);
    if (params.panel) hud?.openPanel(params.panel);
    if (params.panel === 'admin' && params.admin) bootDesk?.inspector.showBoard(params.admin);
    // capture: the edit panel's thumbnails (the wide mode's KB loads) must be done before the screenshot
    if (params.panel && hud) await Promise.all([hud.settled(), bootDesk?.inspector.settled()]);
    // TASK-749: the panel opened after the last settle frame; the route on the map follows it
    if (params.freeze && params.panel === 'admin' && (routeLine as RouteLine | null)) loop.step(0);
    // TASK-650: `?pick=` (capture only) clicks through the real pick path; (assigned inside buildWorld: widen)
    const pickIa = interaction as Interaction | null;
    if (params.pick && pickIa) {
      capturePick(params.pick, pickIa.clickAt, courierKind as Couriers | null, camera, canvas);
      syncFleet();
    }
    api.ready = gpuReady;
    // ---- TASK-213: first-edit prewarm (interactive only, idle time after ready) ----------
    // Runs the rebuild path once on unchanged data (JIT + texSubImage2D hot); capture skips it.
    if (!params.freeze && !params.gallery) {
      // one step per idle period (no long task); a page that is never idle still gets there
      const idle = (timeout = 500): Promise<void> =>
        new Promise((resolve) => {
          if (typeof window.requestIdleCallback === 'function')
            window.requestIdleCallback(() => resolve(), { timeout });
          else window.setTimeout(resolve, 100);
        });
      const wv = liveWorld as WorldView | null;
      void idle(2000)
        .then(() => wv?.prewarmEdits(() => idle()))
        .then(() => {
          // total + per-step times (`api.timings.editPrewarm*`)
          for (const [k, v] of Object.entries(wv?.timings ?? {}))
            if (k.startsWith('editPrewarm')) ctx.timings[k] = v;
        });
    }
    // ---- end TASK-213 ----------------------------------------------------------------------
    governor.reset(now() / 1000);
    if (params.perf) void api.perf();
    console.info(
      `[marisland] ready in ${ctx.timings.boot.toFixed(0)} ms · ${backend.rendererString} · quality ${quality}`,
    );
  } catch (e) {
    const msg = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
    api.error = msg;
    loader.fail(`Marisland failed to start:\n${msg}`);
    console.error(e);
  }
}

const isMaterial = (it: unknown): boolean => (it as { isMaterial?: boolean }).isMaterial === true;

/** The `?shot=` preset. A capture without it would be the wrong frame, so there it is an error. */
async function shotPreset(p: Params): Promise<ShotPreset | undefined> {
  try {
    return (await loadShots()).findShot(p.shot);
  } catch (e) {
    if (p.freeze) throw e;
    console.warn('[marisland]', e);
    return undefined;
  }
}

/** `?shot=W1` fills seed/cam/time/weather/simt unless given explicitly. */
function applyShotPreset(p: Params, s: ShotPreset | undefined): void {
  if (!s) return;
  const q = new URLSearchParams(location.search);
  if (!q.has('seed')) p.seed = s.seed;
  if (!q.has('cam')) p.cam = s.cam;
  if (!q.has('time')) p.time = s.time;
  if (!q.has('weather') && s.weather) p.weather = s.weather;
  if (!q.has('simt') && s.simt !== undefined) p.simt = s.simt;
  if (!q.has('quality') && s.quality) p.quality = s.quality;
  if (!q.has('edit') && s.edit) p.edit = s.edit;
  if (!q.has('fleet') && s.fleet) p.fleet = s.fleet;
  if (!q.has('bots') && s.bots) p.bots = s.bots;
  if (!q.has('admin') && s.admin) p.admin = s.admin;
}

function installApi(): MarislandApi {
  const api: MarislandApi = {
    ready: false,
    error: null,
    renderer: '',
    quality: 'low',
    seed: 0,
    worldHash: '',
    tier: 0,
    info: { calls: 0, triangles: 0, points: 0, lines: 0, programs: 0, geometries: 0, textures: 0 },
    timings: {},
    counters: {
      hardPops: 0,
      instances: 0,
      groundCover: 0,
      agents: 0,
      particles: 0,
      gpuMemoryMB: 0,
      rebuilds: 0,
    },
    step: () => {},
    setCamera: () => {},
    setTime: () => {},
    dolly: () => {},
    pick: () => null,
    hover: () => null,
    click: () => null,
    perf: async () => ({ p50: 0, p95: 0, frames: 0 }),
    regen: async () => {},
    memory: () => ({ geometries: 0, textures: 0 }),
    edit: () => ({ ok: false, reason: 'not ready' }),
    undo: () => false,
    redo: () => false,
    editLog: () => null,
    testBrush: () => null,
  };
  window.__marisland = api;
  window.addEventListener('error', (ev) => {
    if (!api.ready && !api.error) api.error = ev.message;
  });
  window.addEventListener('unhandledrejection', (ev) => {
    if (!api.error) api.error = String(ev.reason);
  });
  return api;
}

/** `?selftest=regen`: 5 regen cycles; memory must return to baseline (ARCHITECTURE §1). */
async function selftestRegen(
  api: MarislandApi,
  seed: number,
  ctx: Ctx,
  memory: () => { geometries: number; textures: number },
): Promise<void> {
  const base = memory();
  for (let i = 1; i <= 5; i++) await api.regen(seed + i);
  await api.regen(seed);
  const after = memory();
  ctx.timings.selftestGeoDelta = after.geometries - base.geometries;
  ctx.timings.selftestTexDelta = after.textures - base.textures;
  if (after.geometries !== base.geometries || after.textures !== base.textures) {
    throw new Error(
      `selftest=regen leak: geometries ${base.geometries}→${after.geometries}, textures ${base.textures}→${after.textures}`,
    );
  }
}

/**
 * `?selftest=worker` (TASK-706), with the interactive paths on: the built worker answers with the
 * main thread's data; of overlapping requests the last one is the world that stays, whether they meet
 * during the generation or during the build, and nothing is left of the others; a context loss during
 * the build does not lose the request.
 */
async function selftestWorker(
  api: MarislandApi,
  seed: number,
  h: {
    source: WorldSource;
    memory(): { geometries: number; textures: number };
    building(): boolean;
    loseContext(): Promise<void>;
  },
): Promise<void> {
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`selftest=worker: ${what}`);
  };
  const crossed = await h.source.generate(seed);
  check(h.source.last === 'worker', 'the world was generated on the main thread');
  const { generateWorld } = await loadGenerator();
  const diff = diffData(crossed, { ...generateWorld(seed), timings: crossed.timings });
  check(diff === null, `worker and main thread differ at ${diff}`);

  const start = api.worldHash;
  const base = h.memory();
  const builds = async (): Promise<void> => {
    while (!h.building()) await nextTask();
  };
  const early = api.regen(seed + 1);
  const mid = api.regen(seed + 2);
  await builds();
  await nextTask();
  await Promise.all([early, mid, api.regen(seed)]);
  check(api.seed === seed && api.worldHash === start, `the last request lost (seed ${api.seed})`);
  const after = h.memory();
  check(
    after.geometries === base.geometries && after.textures === base.textures,
    `leak: geometries ${base.geometries}→${after.geometries}, textures ${base.textures}→${after.textures}`,
  );

  void api.regen(seed + 1);
  await builds();
  await h.loseContext();
  check(api.seed === seed + 1, 'a context loss during the build dropped the request');
}

/**
 * `?selftest=prewarm` (TASK-705): nothing may link a shader program once the app is ready, a new seed
 * is up or a lost context is back. Flies the zoom range (tilt-shift, then depth of field), a low sun in view (god
 * rays) and the night; run it on high, the preset with every pass.
 */
async function selftestPrewarm(
  renderer: THREE.WebGLRenderer,
  api: MarislandApi,
  seed: number,
  loseContext: () => Promise<void>,
): Promise<void> {
  const { findShot } = await loadShots();
  const dusk = findShot('W-sky-dusk');
  const sweep = (when: string): void => {
    const known = new Set(renderer.info.programs);
    const check = (where: string): void => {
      const late = (renderer.info.programs ?? []).filter((p) => !known.has(p));
      if (late.length)
        throw new Error(
          `selftest=prewarm: ${late.length} programs linked after ${when}, at ${where}: ${late.map((p) => p.name).join(', ')}`,
        );
    };
    for (const cam of ['overview', 'village', 'macro-beach']) {
      api.setCamera(cam);
      check(cam);
    }
    if (dusk) {
      api.setTime(dusk.time);
      api.setCamera(dusk.cam);
      check('dusk');
    }
    api.setTime(22);
    check('night');
  };
  sweep('boot');
  await api.regen(seed + 1);
  sweep('a new seed');
  await loseContext();
  sweep('a context restore');
}

/**
 * `?selftest=ctxloss` (TASK-191): lose the WebGL context via `WEBGL_lose_context`, restore it,
 * wait for the world rebuild, render a frame and assert the app is ready and drawing again.
 */
async function selftestContextLoss(
  renderer: THREE.WebGLRenderer,
  ctx: Ctx,
  h: { isReady(): boolean; whenRestored(): Promise<void>; step(): void },
): Promise<void> {
  const canvas = renderer.domElement;
  const ext = renderer.getContext().getExtension('WEBGL_lose_context');
  if (!ext) throw new Error('selftest=ctxloss: WEBGL_lose_context unavailable');
  const lost = new Promise<void>((resolve) =>
    canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }),
  );
  ext.loseContext();
  await lost;
  // the promise resumes inside the event dispatch (microtask checkpoint after our listener);
  // Chromium only allows restoreContext once the dispatch has seen preventDefault()
  await new Promise((r) => setTimeout(r, 0));
  if (h.isReady()) throw new Error('selftest=ctxloss: still ready after context loss');
  const restored = h.whenRestored();
  ext.restoreContext();
  await restored;
  h.step();
  ctx.timings.selftestCtxCalls = ctx.info.calls;
  if (!h.isReady() || ctx.info.calls <= 0) {
    throw new Error(
      `selftest=ctxloss: ready ${String(h.isReady())}, draw calls ${ctx.info.calls} after restore`,
    );
  }
}
