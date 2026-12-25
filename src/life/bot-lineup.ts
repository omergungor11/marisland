/**
 * Bot line-up (TASK-592 / 677, `?bots=lineup|looks|eyes|muster`, dev shots F-bot-looks / F-bot-eyes / F-bots):
 * QA bots on open gravel SW of the Coding solar panels (`BOT_LINEUP`): the nine looks (3 chassis x 3 heads) in
 * one row, the five eye states on one look, a loose fleet muster, or the full grid (column = look, row = eye
 * state). Heads are hatless where the mode says so.
 * A QA / debug aid: the bots are three extra InstancedMeshes (one per chassis, 15 bots each) on the
 * workers' own life material (same program), posed in closed form from the engine clock: a slow
 * breathing bob, the gate row tips its heads up, the done row hops now and then. No sim, no rng.
 */
import * as THREE from 'three';
import { BOT_CHASSIS, BOT_EYES, BOT_HEADS, botLook, roleItem } from '../content/bot-look.ts';
import { BOT_GATE, BOT_LINEUP, BOT_NO_HAT, type BotLineupMode } from '../content/bot-motion.ts';
import { BOT_FRAMES, LAND } from '../content/life.ts';
import { THEMES } from '../content/themes.ts';
import { unitHash } from '../core/hash.ts';
import type { System } from '../core/loop.ts';
import type { Scope } from '../core/scope.ts';
import { SHARED } from '../render/uniforms.ts';
import { botPortraitSvg } from '../ui/bot-portrait.ts';
import { encodeBotCode, ROLE_ITEM_CODE } from './bot-code.ts';
import { createFleetBeacons, type BeaconHost, type BoundBot } from './fleet-beacons.ts';
import { MARK_STATE, type MarkState } from '../content/fleet.ts';
import { doneHop, restPose } from './bot-motion.ts';
import type { LifeCtx } from './ctx.ts';
import { buildWorker } from './geo/workers.ts';

const TAU = Math.PI * 2;

export interface BotLineup extends System {
  /** World position of the grid centre (the shot camera aims here). */
  readonly centre: { x: number; y: number; z: number };
  readonly count: number;
}

interface Slot {
  chassis: number;
  col: number;
  row: number;
  eyes: number;
  head: number;
  yaw: number;
  x: number;
  y: number;
  z: number;
  phase: number;
}

/** Null when the world has no Coding plaza. */
export function createBotLineup(
  group: THREE.Object3D,
  scope: Scope,
  ctx: LifeCtx,
  material: THREE.Material,
  time: () => number,
  mode: BotLineupMode,
  camera?: THREE.Camera,
): BotLineup | null {
  const L = BOT_LINEUP;
  const M = L.modes[mode];
  const isl = ctx.world.islands.find((i) => i.theme === L.island);
  const set = ctx.world.settlements?.find((s) => s.islandId === isl?.id);
  if (!isl || !set) return null;
  const cx = (set.plaza?.x ?? set.hub.x) + L.offset.x;
  const cz = (set.plaza?.z ?? set.hub.z) + L.offset.z;
  const theme = THEMES[L.island];
  const { cols, rows } = M;
  const slots: Slot[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const k = row * cols + col;
      // jittered modes (muster) stagger the rows and scatter each bot by hash; no rng draw
      const jx = M.jitter ? (unitHash(ctx.seed, k, 0x5ca1) - 0.5) * 2 * M.jitter : 0;
      const jz = M.jitter ? (unitHash(ctx.seed, k, 0x5ca2) - 0.5) * 2 * M.jitter : 0;
      const stagger = M.jitter && row % 2 === 1 ? M.gapX / 2 : 0;
      const x = cx + (col - (cols - 1) / 2) * M.gapX + stagger + jx;
      const z = cz + (row - (rows - 1) / 2) * M.gapZ + jz;
      // look + eye state per mode: looks = column, eyes = one look x column, muster = hashed, lineup = grid
      let look = col % (BOT_CHASSIS.length * BOT_HEADS.length);
      let eyes = mode === 'lineup' ? row : 0;
      if (mode === 'eyes') {
        look = L.eyesLook.chassis * BOT_HEADS.length + L.eyesLook.head;
        eyes = col;
      } else if (mode === 'pair') {
        look = L.pairLooks[col % L.pairLooks.length];
      } else if (mode === 'terminal') {
        eyes = L.terminal.eyes[col];
      } else if (mode === 'muster') {
        look = Math.floor(unitHash(ctx.seed, k, 0x100c) * 9) % 9;
        eyes = k % BOT_EYES.length;
      }
      slots.push({
        chassis: Math.floor(look / BOT_HEADS.length),
        col: look,
        row,
        eyes,
        head: look % BOT_HEADS.length,
        yaw: M.jitter ? (unitHash(ctx.seed, k, 0x5ca3) - 0.5) * 0.7 : 0,
        x,
        y: ctx.h(x, z) + LAND.footLift,
        z,
        phase: unitHash(ctx.seed, k, 0x1ea5),
      });
    }
  const meshes: THREE.InstancedMesh[] = [];
  const members: Slot[][] = [];
  const col = new THREE.Color();
  BOT_CHASSIS.forEach((ch, c) => {
    const mine = slots.filter((s) => s.chassis === c);
    const geo = buildWorker(ch);
    const n = mine.length;
    const seedA = new Float32Array(n);
    const gaitA = new Float32Array(n * 3);
    mine.forEach((s, k) => {
      const item = ROLE_ITEM_CODE[roleItem(L.roles[s.col % L.roles.length])];
      const acc = M.hatless ? BOT_NO_HAT : theme.accessory;
      seedA[k] = encodeBotCode({ acc, item, head: s.head, eyes: s.eyes }) + s.phase * 0.999;
      gaitA[k * 3 + 2] = s.phase * TAU;
    });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedA, 1));
    geo.setAttribute('aGait', new THREE.InstancedBufferAttribute(gaitA, 3));
    const m = new THREE.InstancedMesh(geo, material, n);
    m.name = `life:lineup-${ch}`;
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mine.forEach((s, k) => {
      col.set(theme.teamTints[(s.col + s.row + s.eyes) % theme.teamTints.length]);
      m.setColorAt(k, col);
    });
    group.add(m);
    scope.add(geo);
    scope.add(m);
    meshes.push(m);
    members.push(mine);
  });

  // pair mode: each bot's panel portrait (the same BotLook through ui/bot-portrait) as a DOM chip right of it,
  // sized from the bot's projected height, so 3D and 2D chassis can be compared in one frame
  const chips: { el: HTMLElement; slot: Slot; size: number }[] = [];
  if (mode === 'pair' && camera && typeof document !== 'undefined') {
    const host = document.createElement('div');
    host.className = 'mar-pair';
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;';
    for (const s of slots) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;left:0;top:0;line-height:0;';
      host.appendChild(el);
      chips.push({ el, slot: s, size: 0 });
    }
    document.body.appendChild(host);
    scope.defer(() => host.remove());
  }
  const pv = new THREE.Vector3();
  const place = (): void => {
    if (!camera || !chips.length) return;
    camera.updateMatrixWorld();
    const rect = document.body.getBoundingClientRect();
    const proj = (x: number, y: number, z: number): { x: number; y: number } => {
      pv.set(x, y, z).project(camera as THREE.PerspectiveCamera);
      return { x: ((pv.x + 1) / 2) * rect.width, y: ((1 - pv.y) / 2) * rect.height };
    };
    const hBot = BOT_FRAMES.scout.headY * LAND.size.workers + 0.25;
    for (const c of chips) {
      const s = c.slot;
      const foot = proj(s.x, s.y, s.z);
      const top = proj(s.x, s.y + hBot, s.z);
      const size = Math.round(Math.max(16, (foot.y - top.y) * L.pairPortrait.scale));
      const mid = proj(s.x + L.pairPortrait.dx, s.y + hBot * 0.5, s.z);
      if (size !== c.size) {
        const rl = botLook(`pair:${s.col}`, L.island, L.roles[s.col], 'idle');
        c.el.innerHTML = botPortraitSvg(
          {
            ...rl,
            chassis: BOT_CHASSIS[s.chassis],
            head: BOT_HEADS[s.head],
            shade: 1,
            item: roleItem(L.roles[s.col]),
          },
          size,
        );
        c.size = size;
      }
      c.el.style.transform = `translate(${Math.round(mid.x - size / 2)}px,${Math.round(mid.y - size / 2)}px)`;
    }
  };

  // terminal mode: the real head marks (life/fleet-beacons.ts) over the standing bots
  let marks: System | null = null;
  if (mode === 'terminal' && camera) {
    const n = slots.length;
    const zero = new Array<number>(n).fill(0);
    const host: BeaconHost = {
      mesh: meshes[0],
      get motionScale() {
        return SHARED.uMotionScale.value as number;
      },
      active: new Array<number>(n).fill(1),
      scale: new Array<number>(n).fill(LAND.size.workers),
      pscale: new Array<number>(n).fill(LAND.size.workers),
      phase: slots.map((s) => s.phase),
      x: slots.map((s) => s.x),
      y: slots.map((s) => s.y),
      z: slots.map((s) => s.z),
      px: slots.map((s) => s.x),
      py: slots.map((s) => s.y),
      pz: slots.map((s) => s.z),
      yaw: zero,
      pyaw: zero,
    };
    const list: BoundBot[] = slots.map((_slot, i) => {
      const state = L.terminal.mark[i] as MarkState;
      const sub = i === slots.length - 1;
      return {
        bot: i,
        island: L.island,
        terminal: true,
        subagent: sub,
        state,
        attention: state === MARK_STATE.ask,
        pips: sub
          ? [
              { state: MARK_STATE.work, attention: false, island: L.island },
              { state: MARK_STATE.ask, attention: true, island: L.island },
            ]
          : undefined,
      };
    });
    marks = createFleetBeacons(group, scope, host, () => list, camera);
  }

  const bp = restPose();
  const e = new THREE.Euler(0, 0, 0, 'YZX');
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  // facing +z (toward a camera south of the grid): the model's +x forward turns by atan2(-dz, dx)
  const yaw = Math.atan2(-1, 0);
  const S = LAND.size.workers;
  return {
    name: 'bot-lineup',
    centre: { x: cx, y: ctx.h(cx, cz), z: cz },
    count: slots.length,
    update(dt, alpha) {
      marks?.update?.(dt, alpha);
      const t = time();
      const ms = SHARED.uMotionScale.value as number;
      meshes.forEach((m, c) => {
        members[c].forEach((s, k) => {
          bp.pitch = bp.y = 0;
          bp.sy = 1;
          const eyes = BOT_EYES[s.eyes];
          bp.y = L.bob.y * Math.sin((t / L.bob.period + s.phase) * TAU) * ms;
          if (eyes === 'gate') bp.pitch = BOT_GATE.lookPitch * ms;
          if (eyes === 'done') {
            const tt = (t + s.phase * L.doneHopEvery) % L.doneHopEvery;
            bp.sy = 1;
            const hop = restPose();
            if (doneHop(tt, hop)) {
              bp.y += hop.y * ms;
              bp.sy = 1 + (hop.sy - 1) * ms;
            }
          }
          p.set(s.x, s.y + bp.y, s.z);
          e.set(0, yaw + s.yaw, bp.pitch, 'YZX');
          q.setFromEuler(e);
          const sy = S * bp.sy;
          const sxz = S / Math.sqrt(bp.sy);
          sc.set(sxz, sy, sxz);
          mat.compose(p, q, sc);
          m.setMatrixAt(k, mat);
        });
        m.instanceMatrix.needsUpdate = true;
      });
      place();
    },
  };
}
