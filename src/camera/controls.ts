import * as THREE from 'three';
import CameraControls from 'camera-controls';
import type { System } from '../core/loop.ts';
import { CAMERA, CAMERA_MOVE } from '../content/tiers.ts';
import { FRAMING, type SafeInsets } from '../content/camera.ts';
import { pitchForDistance, tierForDistance } from '../detail/tier.ts';
import { DEG, clamp } from '../core/math/index.ts';
import type { Emitter, AppEvents } from '../core/events.ts';
import { angleDelta, nearestNorth } from '../ui/hud-math.ts';
import {
  clearOfInsets,
  framePose,
  isHeroIsland,
  islandPose,
  ladderPose,
  overviewPose as fitOverview,
  postcardPose as fitPostcard,
  pitchBand,
  findIsland,
  type CameraWorld,
  type Viewport,
} from './poses.ts';
import { azimuthToward, type Pose, type View } from './framing.ts';
import { createKeyState, velocityFor } from './keys.ts';

CameraControls.install({ THREE });

export type { CameraWorld } from './poses.ts';
export { pitchBand } from './poses.ts';

/** An orbit pose: target, distance (u), pitch (deg from horizontal), azimuth (deg). */
export interface OrbitPose {
  tx: number;
  ty: number;
  tz: number;
  dist: number;
  pitch: number;
  /** camera-controls convention: the camera sits at (sin az, ·, cos az) around the target. */
  az: number;
}

export interface CameraSystem extends System {
  controls: CameraControls;
  camera: THREE.PerspectiveCamera;
  /** Current orbit distance (u). */
  readonly distance: number;
  readonly tier: number;
  readonly reducedMotion: boolean;
  setWorld(world: CameraWorld): void;
  /** Apply a preset instantly (capture) or with a transition. Grammar in ARCHITECTURE §6. */
  applyPreset(preset: string, transition: boolean): void;
  /** Reduced motion: cuts instead of fly-tos (the tour cuts too). */
  setReducedMotion(on: boolean): void;
  /** What the fitted presets fit against right now (the tour resolves its stops with this). */
  fitContext(): { world: CameraWorld; view: View; viewport: Viewport };
  /** The T0 default pose — `applyPreset('overview')`. */
  overviewPose(): OrbitPose;
  /** The low 3/4 postcard look (TASK-392) — `applyPreset('postcard')`, the intro's last key. */
  postcardPose(): OrbitPose;
  /** Fly to an island (fit its sphere, keep the heading). A cut under reduced motion. */
  flyToIsland(name: string): boolean;
  /** Island under a CSS-pixel point of the canvas (terrain ray-march), or null. */
  islandAt(clientX: number, clientY: number): string | null;
  /** Spring the heading back to north, the short way round. */
  resetNorth(): void;
  /** The intro / tour drives the pose: no pitch clamp, no terrain push. */
  setSuspended(on: boolean): void;
  /** Vertical FOV in degrees, clamped to the photo range (photo mode). */
  setFov(deg: number): void;
  /**
   * Screen margins (CSS px) the fitted presets keep their content out of — the HUD dock and
   * label row when the HUD is on (`FRAMING.hudInsets`), else `FRAMING.bareInsets`.
  /**
   * `follow`: a fitted view nobody has moved since (the whole map, the postcard, an island) is
   * fitted again, so a panel that opens over it does not hide it.
   */
  setSafeInsets(insets: SafeInsets, follow?: boolean): void;
}

const _target = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _box = new THREE.Box3();
const _ndc = new THREE.Vector2();
const _ray = new THREE.Raycaster();

export function createCameraSystem(
  camera: THREE.PerspectiveCamera,
  dom: HTMLElement,
  events: Emitter<AppEvents>,
  interactive: boolean,
): CameraSystem {
  camera.fov = CAMERA.fov;
  camera.near = 0.5;
  camera.far = 3000;
  camera.updateProjectionMatrix();

  const controls = new CameraControls(camera, interactive ? dom : undefined);
  controls.minDistance = CAMERA.minDist;
  controls.maxDistance = CAMERA.maxDist;
  controls.dollyToCursor = true;
  controls.infinityDolly = false;
  controls.smoothTime = CAMERA.smoothTime;
  controls.draggingSmoothTime = CAMERA.draggingSmoothTime;
  controls.restThreshold = 0.001;
  controls.mouseButtons.left = CameraControls.ACTION.TRUCK;
  controls.mouseButtons.right = CameraControls.ACTION.ROTATE;
  controls.mouseButtons.middle = CameraControls.ACTION.DOLLY;
  controls.mouseButtons.wheel = CameraControls.ACTION.DOLLY;
  // Touch (ARCHITECTURE §6): one finger pans; two fingers pan + pinch-zoom toward the pinch
  // centre + twist-rotate (the twist is ours, camera-controls has none); three fingers orbit/tilt.
  controls.touches.one = CameraControls.ACTION.TOUCH_TRUCK;
  controls.touches.two = CameraControls.ACTION.TOUCH_DOLLY_TRUCK;
  controls.touches.three = CameraControls.ACTION.TOUCH_ROTATE;

  let world: CameraWorld = {
    centerX: 0,
    centerZ: 0,
    radius: 300,
    islands: [],
    heightAt: () => 0,
  };
  let tier = 0;
  let reduced = false;
  let suspended = false;
  let flying = false;
  let insets: SafeInsets = FRAMING.bareInsets;
  /** The fitted view applied last, and where it put the camera (end of its transition). */
  let fitted: { make: () => Pose; pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  const applyFitted = (make: () => Pose, t: boolean): void => {
    apply(make(), t);
    fitted = {
      make,
      pos: controls.getPosition(new THREE.Vector3(), true),
      target: controls.getTarget(new THREE.Vector3(), true),
    };
  };
  const viewport = (): Viewport => {
    const height = dom.clientHeight || window.innerHeight || 1;
    return { width: height * camera.aspect, height, insets };
  };
  const view = (): View => ({ fov: camera.fov, aspect: camera.aspect });
  const apply = (p: Pose, t: boolean): void =>
    lookFromOrbit(controls, p.tx, p.ty, p.tz, p.dist, p.pitch, p.az, t);

  const applyPitchClamp = (): void => {
    const [lo, hi] = pitchBand(controls.distance);
    controls.minPolarAngle = (90 - hi) * DEG;
    controls.maxPolarAngle = (90 - lo) * DEG;
  };

  const applyBounds = (): void => {
    const r = world.radius;
    _box.min.set(world.centerX - r, -5, world.centerZ - r);
    _box.max.set(world.centerX + r, 60, world.centerZ + r);
    controls.setBoundary(_box);
    controls.boundaryFriction = 0.2;
  };

  /** Fly-tos use a slower critically damped smoothTime until the camera rests. */
  const startFly = (): void => {
    flying = true;
    controls.smoothTime = CAMERA_MOVE.flySmoothTime;
  };
  const endFly = (): void => {
    if (!flying) return;
    flying = false;
    controls.smoothTime = CAMERA.smoothTime;
  };
  const keys = createKeyState(CAMERA_MOVE.keys.map);
  /** Held keys → this frame's truck / ground-forward / azimuth, instant (the ramp is the ease). */
  const applyKeys = (dt: number): void => {
    if (!keys.active) return;
    const m = velocityFor(keys, dt, controls.distance, CAMERA_MOVE.keys);
    if (!controls.enabled || (m.truckX === 0 && m.forward === 0 && m.azimuth === 0)) return;
    if (flying) {
      // an instant move would snap the fly-to to its end: stop it where it is now
      controls.getPosition(_pos, false);
      controls.getTarget(_target, false);
      void controls.setLookAt(_pos.x, _pos.y, _pos.z, _target.x, _target.y, _target.z, false);
      endFly();
    }
    // camera-controls `forward` moves along up × right: the ground-plane heading, never a dive
    if (m.truckX !== 0 || m.forward !== 0) {
      void controls.truck(m.truckX, 0, false);
      void controls.forward(m.forward, false);
      // the target rides the ground (sea level over water), so a close-up glides over a hill
      // instead of the orbit pivot sinking into it and the clearance push flattening the view
      controls.getTarget(_target);
      const gy = Math.max(0, world.heightAt(_target.x, _target.z));
      const k = 1 - Math.exp(-CAMERA_MOVE.keys.groundFollow * Math.min(dt, 0.1));
      void controls.moveTo(_target.x, _target.y + (gy - _target.y) * k, _target.z, false);
    }
    if (m.azimuth !== 0) void controls.rotate(m.azimuth, 0, false);
  };
  const cleanups: Array<() => void> = [];
  function listen<K extends keyof WindowEventMap>(
    target: EventTarget,
    type: K,
    fn: (e: WindowEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): void {
    const h = fn as EventListener;
    target.addEventListener(type, h, opts);
    cleanups.push(() => target.removeEventListener(type, h, opts));
  }

  /**
   * The archipelago-fitting T0 pose (D2): every island ring inside the safe area at the overview
   * pitch. A portrait fit can exceed the 800 u zoom-out limit; the limit follows it so the first
   * wheel notch never jumps.
   */
  const overviewPose = (): OrbitPose => {
    const p = fitOverview(world, view(), viewport());
    controls.maxDistance = Math.max(CAMERA.maxDist, p.dist * 1.02);
    return { tx: p.tx, ty: p.ty, tz: p.tz, dist: p.dist, pitch: p.pitch, az: p.az };
  };

  /** The postcard (TASK-392); the zoom-out limit follows it like the overview's. */
  const postcardPose = (): OrbitPose => {
    const p = fitPostcard(world, view(), viewport());
    controls.maxDistance = Math.max(CAMERA.maxDist, p.dist * 1.02);
    return { tx: p.tx, ty: p.ty, tz: p.tz, dist: p.dist, pitch: p.pitch, az: p.az };
  };

  const sys: CameraSystem = {
    name: 'camera',
    controls,
    camera,
    get distance() {
      return controls.distance;
    },
    get tier() {
      return tier;
    },
    get reducedMotion() {
      return reduced;
    },
    setWorld(w) {
      world = w;
      applyBounds();
    },
    applyPreset(preset, transition) {
      const t = transition && !reduced;
      const [kind, arg] = splitPreset(preset);
      switch (kind) {
        case 'overview': {
          applyFitted(overviewPose, t);
          if (t) startFly();
          break;
        }
        case 'postcard': {
          applyFitted(postcardPose, t);
          break;
        }
        case 'island': {
          const isl = findIsland(world, arg);
          if (!isl) {
            sys.applyPreset('overview', transition);
            return;
          }
          // T1: fit the island sphere; tiny islands (Lonely Palm): the low hero framing (D13).
          apply(islandPose(isl, view(), viewport(), undefined, world.islands), t);
          break;
        }
        case 'village':
        case 'dock': {
          // Fit the settlement (lots + plaza + piers) from over the water (D1).
          const isl = findIsland(world, arg) ?? world.islands[0];
          const frame = isl?.frames?.[kind];
          if (frame) {
            apply(framePose(frame, kind, view(), viewport(), world.heightAt(frame.x, frame.z)), t);
            break;
          }
          const a = findAnchor(world, kind, arg);
          const dist = kind === 'village' ? FRAMING.village.minDist : FRAMING.dock.minDist;
          // no settlement: look at the anchor from its water side
          const y = world.heightAt(a.x, a.z);
          const az = azimuthToward(a.rotY);
          lookFromOrbit(controls, a.x, Math.max(0, y), a.z, dist, pitchForDistance(dist), az, t);
          break;
        }
        case 'zoom':
        case 'ladder': {
          // `ladder:<island>:<dist>` (D-031): fixed pitch, the village frame's heading, the frame
          // anchor as target; the tier is re-derived without hysteresis (a fresh view at `dist`).
          // `zoom:<island>:<dist>` (TASK-586): the same target, pitch on the orbit curve.
          const cut = arg.lastIndexOf(':');
          const d = cut < 0 ? NaN : Number(arg.slice(cut + 1));
          const key = cut < 0 ? arg : arg.slice(0, cut);
          const isl = findIsland(world, key) ?? world.islands[0];
          const dist = Number.isFinite(d) && d > 0 ? d : FRAMING.ladder.dists[0];
          controls.maxDistance = Math.max(CAMERA.maxDist, dist);
          apply(
            ladderPose(world, isl, key, dist, kind === 'zoom' ? pitchForDistance(dist) : undefined),
            false,
          );
          endFly();
          controls.update(0);
          const prev = tier;
          tier = tierForDistance(dist, -1);
          if (tier !== prev) events.emit('tierChanged', { tier, prev });
          return;
        }
        case 'shore':
        case 'macro-beach': {
          const dist = kind === 'shore' ? 40 : 18;
          const a = findAnchor(world, 'beach', arg);
          const y = Math.max(0, world.heightAt(a.x, a.z));
          // The beach anchor faces the water. Preferred: the camera stands inland looking out to
          // sea; but inland may be a hill at 18–40 u, so fall back to along-shore, then the water
          // side — the first orbit whose camera and line of sight stay above the terrain.
          const pitch = pitchForDistance(dist);
          const offsets = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
          let az = azimuthToward(a.rotY + Math.PI);
          for (const off of offsets) {
            const cand = azimuthToward(a.rotY + off);
            if (orbitClearsTerrain(world, a.x, y, a.z, dist, pitch, cand)) {
              az = cand;
              break;
            }
          }
          lookFromOrbit(controls, a.x, y, a.z, dist, pitch, az, t);
          break;
        }
        case 'site': {
          // `site:<anchor>:x,y,z,tx,ty,tz` (TASK-541): a raw look-at in an anchor's prop frame, scaled by
          // `<anchor>Size.y`, so a shot framed on a site survives a layout change; no such anchor = overview.
          // `<anchor>@<theme>`: on that theme's island (D-127: every ferry island has the harbour anchors)
          const cut = arg.indexOf(':');
          const [key, theme] = arg.slice(0, cut).split('@');
          const v = arg
            .slice(cut + 1)
            .split(',')
            .map(Number);
          const isl = world.islands.find((i) => i.anchors[key] && (!theme || i.theme === theme));
          const a = isl?.anchors[key];
          if (!isl || !a || v.length !== 6 || !v.every((n) => Number.isFinite(n))) {
            sys.applyPreset('overview', transition);
            return;
          }
          const s = isl.anchors[`${key}Size`]?.y ?? 1;
          const at = (x: number, y: number, z: number): [number, number, number] => [
            a.x + s * (Math.sin(a.rotY) * x + Math.cos(a.rotY) * z),
            (a.y ?? 0) + s * y,
            a.z + s * (-Math.cos(a.rotY) * x + Math.sin(a.rotY) * z),
          ];
          void controls.setLookAt(...at(v[0], v[1], v[2]), ...at(v[3], v[4], v[5]), t);
          break;
        }
        default: {
          const parts = preset.split(',').map(Number);
          if (parts.length === 6 && parts.every((n) => Number.isFinite(n))) {
            void controls.setLookAt(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5], t);
          } else {
            sys.applyPreset('overview', transition);
            return;
          }
        }
      }
      // Transitions take the short way round (the idle orbit accumulates whole turns).
      if (t) {
        controls.normalizeRotations();
        startFly();
      } else {
        endFly();
        controls.update(0);
      }
      applyPitchClamp();
      if (!t) controls.update(0);
      updateTier();
    },
    setReducedMotion(on) {
      reduced = on;
    },
    fitContext() {
      return { world, view: view(), viewport: viewport() };
    },
    overviewPose,
    postcardPose,
    flyToIsland(name) {
      const isl = findIsland(world, name);
      if (!isl) return false;
      const t = !reduced;
      // keep the heading
      const az = controls.azimuthAngle / DEG;
      applyFitted(() => {
        const p = islandPose(isl, view(), viewport(), az);
        // the hero framing keeps clear of the insets itself
        return isHeroIsland(isl) ? p : clearOfInsets(p, view(), viewport());
      }, t);
      controls.normalizeRotations();
      if (t) startFly();
      else controls.update(0);
      applyPitchClamp();
      return true;
    },
    islandAt(clientX, clientY) {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      camera.updateMatrixWorld();
      _ray.setFromCamera(_ndc, camera);
      const o = _ray.ray.origin;
      const d = _ray.ray.direction;
      // March to the first point under the terrain (or the sea plane at y = 0);
      // the step grows with distance (coarse far away, fine near the camera).
      let hit = false;
      for (let s = camera.near; s < camera.far; s += CAMERA_MOVE.pickStep * Math.max(1, s / 400)) {
        _pos.copy(d).multiplyScalar(s).add(o);
        if (_pos.y <= Math.max(0, world.heightAt(_pos.x, _pos.z))) {
          hit = true;
          break;
        }
      }
      if (!hit) return null;
      let best: string | null = null;
      let bestScore = Infinity;
      for (const i of world.islands) {
        // Land scores < 1; a click on the shallows around an island still counts.
        const score = Math.hypot(_pos.x - i.cx, _pos.z - i.cz) / Math.max(1, i.radius);
        if (score < CAMERA_MOVE.pickSlack && score < bestScore) {
          bestScore = score;
          best = i.name;
        }
      }
      return best;
    },
    resetNorth() {
      controls.normalizeRotations();
      void controls.rotateAzimuthTo(nearestNorth(controls.azimuthAngle), !reduced);
    },
    setSuspended(on) {
      suspended = on;
    },
    setSafeInsets(i, follow = false) {
      const same =
        i.left === insets.left &&
        i.right === insets.right &&
        i.top === insets.top &&
        i.bottom === insets.bottom;
      insets = i;
      if (!follow || same || suspended || !fitted) return;
      const moved =
        controls.getPosition(_pos, true).distanceTo(fitted.pos) +
        controls.getTarget(_target, true).distanceTo(fitted.target);
      if (moved > CAMERA_MOVE.followSlack * controls.distance) return void (fitted = null);
      applyFitted(fitted.make, !reduced);
      if (reduced) controls.update(0);
      else startFly();
    },
    setFov(deg) {
      camera.fov = clamp(deg, CAMERA.photoFov[0], CAMERA.photoFov[1]);
      camera.updateProjectionMatrix();
    },
    update(dt) {
      if (suspended) {
        // The intro owns the pose; keep the controls' internal state in sync only.
        controls.update(dt);
        updateTier();
        return;
      }
      applyPitchClamp();
      applyKeys(dt);
      controls.update(dt);
      // Keep the camera above the terrain.
      controls.getPosition(_pos);
      const ground = world.heightAt(_pos.x, _pos.z) + CAMERA.terrainClearance;
      if (_pos.y < ground) {
        controls.getTarget(_target);
        void controls.setLookAt(_pos.x, ground, _pos.z, _target.x, _target.y, _target.z, false);
        controls.update(0);
      }
      updateTier();
    },
    dispose() {
      for (const c of cleanups) c();
      cleanups.length = 0;
      controls.dispose();
    },
  };

  if (interactive) {
    controls.addEventListener('controlstart', endFly);
    controls.addEventListener('rest', endFly);

    // Two-finger twist → azimuth: the map turns with the fingers.
    const touches = new Map<number, { x: number; y: number }>();
    let twist = NaN;
    const twistAngle = (): number => {
      const [a, b] = Array.from(touches.values());
      return Math.atan2(b.y - a.y, b.x - a.x);
    };
    // Tap / double-tap → fly to the island (a click moved < 6 px within < 300 ms).
    let down = { x: 0, y: 0, t: 0, id: -1 };
    let lastTap = { x: 0, y: 0, t: -1e9 };
    listen(dom, 'pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      twist = touches.size === 2 ? twistAngle() : NaN;
    });
    listen(dom, 'pointermove', (e) => {
      if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size !== 2 || !controls.enabled) return;
      const a = twistAngle();
      if (Number.isFinite(twist)) {
        const d = angleDelta(twist, a);
        if (Math.abs(d) > 1e-4) void controls.rotate(d, 0, false);
      }
      twist = a;
    });
    const up = (e: PointerEvent): void => {
      const wasTouch = touches.delete(e.pointerId);
      twist = touches.size === 2 ? twistAngle() : NaN;
      if (e.type !== 'pointerup' || e.pointerId !== down.id || (wasTouch && touches.size > 0))
        return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved >= CAMERA.clickMaxPx || e.timeStamp - down.t >= CAMERA.clickMaxMs) return;
      const isDouble =
        e.timeStamp - lastTap.t < CAMERA.doubleTapMs &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < CAMERA.doubleTapPx;
      if (!isDouble) {
        lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        return;
      }
      lastTap.t = -1e9;
      if (!controls.enabled || suspended) return;
      const name = sys.islandAt(e.clientX, e.clientY);
      if (name) sys.flyToIsland(name);
    };
    listen(dom, 'pointerup', up);
    listen(dom, 'pointercancel', up);

    // Keyboard camera (TASK-565): not while typing or with a modifier (shortcuts belong to the
    // browser; a held Meta also swallows the keyup on macOS, so a modifier releases everything).
    listen(window, 'keydown', (e) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) {
        keys.clear();
        return;
      }
      if (keys.down(e.key)) e.preventDefault();
    });
    listen(window, 'keyup', (e) => keys.up(e.key));
    listen(window, 'blur', () => keys.clear());
  }

  function updateTier(): void {
    const next = tierForDistance(controls.distance, tier);
    if (next !== tier) {
      const prev = tier;
      tier = next;
      events.emit('tierChanged', { tier, prev });
    }
  }

  return sys;
}

function splitPreset(preset: string): [string, string] {
  const i = preset.indexOf(':');
  if (i < 0) return [preset.trim(), ''];
  return [preset.slice(0, i).trim(), preset.slice(i + 1).trim()];
}

function findAnchor(
  world: CameraWorld,
  anchor: string,
  islandName: string,
): { x: number; z: number; rotY: number } {
  const isl = findIsland(world, islandName) ?? world.islands[0];
  if (!isl) return { x: world.centerX, z: world.centerZ, rotY: 0 };
  const a = isl.anchors[anchor] ?? isl.anchors.beach ?? isl.anchors.peak;
  if (a) return a;
  return { x: isl.cx, z: isl.cz + isl.radius * 0.7, rotY: 0 };
}

/** Place the camera on an orbit: target, distance, pitch (deg from horizontal), azimuth (deg). */
/** True when the camera and the segment camera → target stay ≥ `clearance` above the terrain. */
export function orbitClearsTerrain(
  world: CameraWorld,
  tx: number,
  ty: number,
  tz: number,
  dist: number,
  pitchDeg: number,
  azimuthDeg: number,
  clearance = 2,
): boolean {
  const pitch = pitchDeg * DEG;
  const az = azimuthDeg * DEG;
  const px = tx + Math.sin(az) * Math.cos(pitch) * dist;
  const pz = tz + Math.cos(az) * Math.cos(pitch) * dist;
  const py = ty + Math.sin(pitch) * dist;
  for (let i = 1; i <= 8; i++) {
    const f = i / 8;
    const x = tx + (px - tx) * f;
    const z = tz + (pz - tz) * f;
    const yy = ty + (py - ty) * f;
    if (world.heightAt(x, z) > yy - clearance * f) return false;
  }
  return true;
}

export function lookFromOrbit(
  controls: CameraControls,
  tx: number,
  ty: number,
  tz: number,
  dist: number,
  pitchDeg: number,
  azimuthDeg: number,
  transition: boolean,
): void {
  const pitch = pitchDeg * DEG;
  const az = azimuthDeg * DEG;
  const px = tx + Math.sin(az) * Math.cos(pitch) * dist;
  const pz = tz + Math.cos(az) * Math.cos(pitch) * dist;
  const py = ty + Math.sin(pitch) * dist;
  void controls.setLookAt(px, py, pz, tx, ty, tz, transition);
}

export { CAMERA_MOVE };
