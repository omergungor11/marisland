/**
 * Fleet beacons (TASK-564 / 571 / 731): one small InstancedMesh, one draw call, one instance per bound bot
 * plus one per session hanging by it without a bot (no bot bound = `visible = false`, no call, no triangles).
 * Each instance follows its bot (same prev -> cur interpolation as the bots, so it does not jitter), takes a
 * department accent through the instance colour and bobs on the shader clock `uTime` (frozen and deterministic
 * under capture, calmer under reduced motion). A panel session wears the spinning gem; a terminal session the
 * terminal window, which faces the camera. Both live in one geometry (`geo/workers.ts` `buildFleetBeacon`),
 * picked per instance through `aSeed` like the bots' accessories: same life material program, one call.
 * `update` allocates nothing.
 */
import * as THREE from 'three';
import { FLEET_BOTS, MARK_STATE, TERMINAL_MARK, type MarkState } from '../content/fleet.ts';
import { BOT_GATE } from '../content/bot-motion.ts';
import type { BotLook } from '../content/bot-look.ts';
import { THEMES } from '../content/themes.ts';
import { THEME_IDS } from '../world/types.ts';
import type { Scope } from '../core/scope.ts';
import type { System } from '../core/loop.ts';
import { SHARED } from '../render/uniforms.ts';
import type { ThemeId } from '../world/types.ts';
import { wrapAngle } from './agents.ts';
import { buildFleetBeacon, BEACON_HEAD_TOP } from './geo/workers.ts';
import { encodeBotCode } from './bot-code.ts';

/** A bot holding a session: its slot in the workers kind and what floats over it. */
export interface BoundBot {
  bot: number;
  /** Accent of the mark: the department; a terminal subagent wears its parent's. */
  island: ThemeId;
  /** Terminal session: the window mark instead of the gem. */
  terminal?: boolean;
  subagent?: boolean;
  /** Glyph of the window (`MARK_STATE`). */
  state?: MarkState;
  /** Waits for the user (`fleet/inbox.ts`): the mark pulses amber. */
  attention?: boolean;
  /** Sessions of this bot's family that have no bot (`TERMINAL_MARK.pip`). */
  pips?: readonly { state: MarkState; attention: boolean; island: ThemeId }[];
}

/** What a mark needs from the bot it follows (`Workers`, or the QA line-up). */
export interface BeaconHost {
  readonly mesh: THREE.InstancedMesh;
  readonly motionScale: number;
  readonly active: ArrayLike<number>;
  readonly scale: ArrayLike<number>;
  readonly pscale: ArrayLike<number>;
  readonly phase: ArrayLike<number>;
  readonly x: ArrayLike<number>;
  readonly y: ArrayLike<number>;
  readonly z: ArrayLike<number>;
  readonly px: ArrayLike<number>;
  readonly py: ArrayLike<number>;
  readonly pz: ArrayLike<number>;
  readonly yaw: ArrayLike<number>;
  readonly pyaw: ArrayLike<number>;
  lookOf?(i: number): BotLook;
}

const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _amber = new THREE.Color(BOT_GATE.gem.color);

/** `aSeed` of the window variant showing glyph `state` (bot-code.ts: head 1, eyes = state); gem = 0. */
const windowSeed = (state: number): number =>
  encodeBotCode({ acc: 0, item: 0, head: 1, eyes: state });

export function createFleetBeacons(
  group: THREE.Object3D,
  scope: Scope,
  workers: BeaconHost,
  bound: () => readonly BoundBot[],
  camera: { readonly position: THREE.Vector3 },
): System {
  const cap = FLEET_BOTS.maxBeacons;
  const geo = buildFleetBeacon();
  const seeds = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  seeds.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSeed', seeds);
  // the bots' own material (owned by the workers kind): same program, no extra compile
  const mat = workers.mesh.material as THREE.Material;
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = 'life:fleet-beacons';
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // the instance colour exists from the start: the program key (USE_INSTANCING_COLOR) is the bots' own
  mesh.setColorAt(0, _c.set('#FFFFFF'));
  group.add(mesh);
  scope.add(geo);
  scope.add(mesh);
  const accents = {} as Record<ThemeId, THREE.Color>;
  for (const t of THEME_IDS) accents[t] = new THREE.Color(THEMES[t].accent);
  const M = FLEET_BOTS.beaconMotion;
  const T = TERMINAL_MARK;
  const P = T.pip;

  let n = 0;
  let t = 0;
  /** Write instance `n` from the composed `_m`, its variant and its (pulsing) accent. */
  const push = (seed: number, island: ThemeId, pulse: number, attention: boolean): void => {
    mesh.setMatrixAt(n, _m);
    seeds.array[n] = seed;
    _c.copy(accents[island]);
    if (attention) {
      // the window turns amber outright (a half mix with the blue accents reads grey)
      const [lo, hi] = T.askMix;
      _c.lerp(_amber, seed ? lo + (hi - lo) * pulse : BOT_GATE.gem.mix * (0.35 + 0.65 * pulse));
    }
    mesh.setColorAt(n, _c);
    n++;
  };

  return {
    name: 'fleet-beacons',
    update(_dt, alpha) {
      const list = bound();
      const a = Math.min(Math.max(alpha, 0), 1);
      t = SHARED.uTime.value as number;
      const ms = workers.motionScale;
      const cam = camera.position;
      n = 0;
      for (let k = 0; k < list.length && n < cap; k++) {
        const b = list[k];
        const i = b.bot;
        if (!workers.active[i] || workers.scale[i] <= 0) continue;
        const sc = workers.pscale[i] + (workers.scale[i] - workers.pscale[i]) * a;
        const ph = workers.phase[i];
        // waiting for the user (or a pending gate on the bot's eyes): amber pulse and a touch of swell
        const ask = b.attention === true || workers.lookOf?.(i).eyes === 'gate';
        const pulse = ask ? 0.5 + 0.5 * Math.sin((t / BOT_GATE.gem.period + ph) * Math.PI * 2) : 0;
        const bob = Math.sin((t / M.period + ph) * Math.PI * 2) * M.bob * ms * sc;
        _p.set(
          workers.px[i] + (workers.x[i] - workers.px[i]) * a,
          workers.py[i] + (workers.y[i] - workers.py[i]) * a + bob,
          workers.pz[i] + (workers.z[i] - workers.pz[i]) * a,
        );
        const swell = 1 + BOT_GATE.gem.scale * pulse * ms;
        const pips = b.pips;
        // both marks keep their size at `refDist` when seen from farther away
        const far = _v.copy(cam).sub(_p).length() / T.refDist;
        const grow = Math.min(Math.max(far, 1), T.maxGrow);
        if (!b.terminal) {
          const yaw = workers.pyaw[i] + wrapAngle(workers.yaw[i] - workers.pyaw[i]) * a;
          _e.set(0, yaw + (t * M.spin + ph * Math.PI * 2) * ms, 0, 'YZX');
          _q.setFromEuler(_e);
          // the gem is built above the head: it grows from there, not from the feet
          _v.copy(_p);
          _v.y -= BEACON_HEAD_TOP * sc * (grow - 1);
          _s.setScalar(sc * grow * swell);
          _m.compose(_v, _q, _s);
          push(0, b.island, pulse, ask);
          if (!pips) continue;
        }
        // camera-facing frame at the mark: over the head, never smaller than its size at `refDist`
        _p.y += (BEACON_HEAD_TOP + T.lift) * sc;
        const dx = cam.x - _p.x;
        const dy = cam.y - _p.y;
        const dz = cam.z - _p.z;
        const flat = Math.hypot(dx, dz);
        const size = sc * grow * (b.subagent ? T.subScale : 1);
        const yaw = Math.atan2(-dz, dx);
        _e.set(0, yaw, Math.atan2(dy, flat), 'YZX');
        _q.setFromEuler(_e);
        if (b.terminal) {
          // the bubble grows upward, its tail stays by the head
          _p.y += (T.hh + T.tail) * (size * swell - sc);
          _s.setScalar(size * swell);
          _m.compose(_p, _q, _s);
          push(windowSeed(b.state ?? MARK_STATE.work), b.island, pulse, ask);
        }
        if (!pips) continue;
        // a row of little windows under the mark (screen right = (sin yaw, cos yaw) on the ground),
        // a hair toward the camera so it lies over the tail
        const step = (2 * T.hw * P.scale + P.gap * P.scale) * size;
        const near = (0.05 * size) / (flat || 1);
        for (let q = 0; q < pips.length && n < cap; q++) {
          const pip = pips[q];
          const side = (q - (pips.length - 1) / 2) * step;
          const beat = pip.attention
            ? 0.5 + 0.5 * Math.sin((t / BOT_GATE.gem.period + ph) * Math.PI * 2)
            : 0;
          _v.set(
            _p.x + Math.sin(yaw) * side + dx * near,
            _p.y - P.drop * size,
            _p.z + Math.cos(yaw) * side + dz * near,
          );
          _s.setScalar(size * P.scale * (1 + BOT_GATE.gem.scale * beat * ms));
          _m.compose(_v, _q, _s);
          push(windowSeed(pip.state), pip.island, beat, pip.attention);
        }
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
        seeds.needsUpdate = true;
      }
    },
  };
}
