/**
 * The way ahead of a route on the sea (TASK-749): dots for what is to do, dashes for what is done, a
 * numbered disc at each step's island. Everything is one octagon instanced on the shared creature
 * program (no new program, no texture, one draw call, nothing without a route). The layout comes from
 * `route-map.ts`; the pose is a function of the store, the sim time and the camera, so frozen frames
 * repeat. Not an agent: it is left out of the budget's count, but a click on it is picked.
 */
import * as THREE from 'three';
import { ROUTE_DIGITS, ROUTE_MAP } from '../content/route-map.ts';
import { FIXED_STEP } from '../core/clock.ts';
import type { ChatTurn, RouteRun } from '../fleet/protocol.ts';
import { swellY } from '../shared/fields.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { AgentKind, rotYFor, type AgentKindOpts } from './agents.ts';
import type { Berth, VoyageRoute } from './courier-route.ts';
import type { LifeCtx } from './ctx.ts';
import { makeLifeMaterial } from './life-material.ts';
import {
  discSpot,
  legMarks,
  markSpacing,
  routeOnMap,
  routePlan,
  type LineMark,
  type MapFocus,
  type RoutePlan,
  type StepMark,
} from './route-map.ts';

export interface RouteLineDeps {
  routes: () => readonly RouteRun[];
  focus: () => MapFocus;
  /** Messages of a conversation: a plan in the last one shows before it is approved. */
  turns?: (chat: string) => readonly ChatTurn[] | undefined;
  /** Photo and edit mode show the world only. */
  hidden: () => boolean;
  /** Fleet clock in ms for the engine's sim time (s), as the couriers'. */
  clockMs: (simT: number) => number;
  /** The couriers' voyage between two islands. */
  path: (from: ThemeId, to: ThemeId) => VoyageRoute | null;
  berths: readonly (Berth | null)[];
}

type Opts = Omit<AgentKindOpts, 'name' | 'capacity' | 'geometry' | 'material'>;

/** Flat 8-gon (normal +y, radius 1), pure white so `instanceColor` paints it. */
function octagon(): THREE.BufferGeometry {
  const seg = 8;
  const pos: number[] = [];
  const limb: number[] = [];
  const at = (i: number): [number, number] => {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    return [Math.cos(a), -Math.sin(a)];
  };
  for (let i = 0; i < seg; i++) {
    for (const [x, z] of [[0, 0], at(i), at(i + 1)]) {
      pos.push(x, 0, z);
      limb.push(0, 0, 0, 6);
    }
  }
  const n = pos.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 1, 0]).flat(), 3),
  );
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array<number>(n * 3).fill(1), 3));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(limb, 4));
  return g;
}

const C = ROUTE_MAP.colors;
const COLORS = Object.fromEntries(
  Object.entries(C).map(([k, v]) => [k, new THREE.Color(v)]),
) as Record<keyof typeof C, THREE.Color>;
const DISC: Record<StepMark, [rim: THREE.Color, fill: THREE.Color, ink: THREE.Color]> = {
  done: [COLORS.doneInk, COLORS.doneFill, COLORS.doneInk],
  now: [COLORS.rim, COLORS.nowFill, COLORS.ink],
  planned: [COLORS.rim, COLORS.fill, COLORS.ink],
};

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export class RouteLine extends AgentKind {
  /** The route on the map, null: nothing drawn. */
  shown: RoutePlan | null = null;
  private marks: LineMark[] = [];
  private key = '';
  private n = 0;
  private gain = 1;
  private dark = 0;
  private t = 0;
  private readonly radius: Float32Array;

  constructor(
    o: Opts,
    private readonly ctx: LifeCtx,
    private readonly deps: RouteLineDeps,
  ) {
    super({
      ...o,
      name: 'route',
      capacity: ROUTE_MAP.capacity,
      geometry: octagon(),
      material: makeLifeMaterial('life:route', false),
    });
    this.radius = new Float32Array(this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < this.capacity; i++) this.mesh.setColorAt(i, white);
  }

  /** Scenery: no simulated agent. */
  override get liveCount(): number {
    return 0;
  }

  /** The conversation of the route on the map (a click on the line opens it). */
  get chat(): string | null {
    return this.shown?.run.chat ?? null;
  }

  override positions(out: Float32Array, ids?: Uint16Array): number {
    const room = Math.floor(out.length / 4);
    const n = Math.min(this.n, room);
    for (let i = 0; i < n; i++) {
      out[i * 4] = this.x[i];
      out[i * 4 + 1] = this.y[i];
      out[i * 4 + 2] = this.z[i];
      out[i * 4 + 3] = this.radius[i];
      if (ids) ids[i] = i;
    }
    return n;
  }

  protected stepAgent(): void {}

  override update(alpha: number): void {
    const a = Math.min(Math.max(alpha, 0), 1);
    this.t = this.simT - (1 - a) * FIXED_STEP;
    const run = this.deps.hidden()
      ? null
      : routeOnMap(
          this.deps.routes(),
          this.deps.focus(),
          this.deps.clockMs(this.t),
          this.deps.turns,
        );
    this.n = 0;
    if (!run) {
      this.shown = null;
      this.key = '';
    } else {
      this.layout(run);
      this.draw();
    }
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      (this.mesh.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }

  /** The plan and, for a resting line, the done marks; the drifting ones are laid every frame. */
  private layout(run: RouteRun): void {
    const plan = routePlan(run);
    const gap = markSpacing(this.ctx.cameraPos.y);
    const calm = this.ctx.motion.scale < 1;
    const shift = calm ? 0 : this.t * ROUTE_MAP.drift;
    this.shown = plan;
    const key = `${plan.sig} ${gap} ${calm ? 'calm' : shift.toFixed(3)}`;
    if (key === this.key) return;
    this.key = key;
    this.marks = [];
    // done legs last: where two legs share the water, the dashes win
    for (const leg of [...plan.legs].sort((a, b) => Number(a.done) - Number(b.done))) {
      const path = this.deps.path(leg.from, leg.to);
      if (path) legMarks(path, leg.done, gap, shift, this.marks);
    }
  }

  private night(): number {
    const h = this.ctx.hour();
    const ramp = (x: number, lo: number, hi: number): number => {
      const u = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
      return u * u * (3 - 2 * u);
    };
    return Math.max(ramp(h, 17.5, 20.5), 1 - ramp(h, 4.5, 7));
  }

  /** Disc radius at a point of the sea: the same size on screen at any distance, clamped. */
  private sizeAt(x: number, z: number): number {
    const M = ROUTE_MAP.marker;
    const cam = this.ctx.cameraPos;
    const d = Math.hypot(x - cam.x, cam.y, z - cam.z);
    return Math.min(M.max, Math.max(M.min, d * M.perDist));
  }

  /** One octagon: centre, heading of its local x, half sizes, layer above the water. */
  private put(
    x: number,
    z: number,
    yaw: number,
    hx: number,
    hz: number,
    lift: number,
    color: THREE.Color,
    pick: number,
  ): void {
    const i = this.n;
    if (i >= this.capacity) return;
    const y = swellY(x, z, this.t, this.ctx.swell) + ROUTE_MAP.lift + lift;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.radius[i] = pick;
    _q.setFromAxisAngle(UP, yaw);
    this.mesh.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q, _s.set(hx, 1, hz)));
    this.mesh.setColorAt(i, _c.copy(color).multiplyScalar(this.gain));
    this.n = i + 1;
  }

  private draw(): void {
    const plan = this.shown as RoutePlan;
    this.dark = this.night();
    this.gain = 1 + (ROUTE_MAP.nightGain - 1) * this.dark;
    const P = ROUTE_MAP.pick;
    for (const m of this.marks) {
      const r = this.sizeAt(m.x, m.z);
      const yaw = rotYFor(m.dx, m.dz);
      // a dot, or a dash along the way, each with its edge underneath
      const hx = r * (m.done ? ROUTE_MAP.dash.half : ROUTE_MAP.dot);
      const hz = r * (m.done ? ROUTE_MAP.dash.width : ROUTE_MAP.dot);
      const e = r * ROUTE_MAP.edge;
      this.put(m.x, m.z, yaw, hx + e, hz + e, 0, COLORS.rim, r * P);
      this.put(
        m.x,
        m.z,
        yaw,
        hx,
        hz,
        r * ROUTE_MAP.layer,
        m.done ? COLORS.done : COLORS.rest,
        r * P,
      );
    }
    for (const s of plan.steps) this.disc(s.island, s.n, s.mark, s.twin);
  }

  private disc(island: ThemeId, n: number, mark: StepMark, twin: number): void {
    const berth = this.deps.berths[THEME_IDS.indexOf(island)];
    if (!berth) return;
    const grow = mark === 'now' ? ROUTE_MAP.marker.currentGrow : 1;
    const r = this.sizeAt(berth.x, berth.z) * grow;
    const { x, z } = discSpot(berth, r, twin);
    // the number stands upright for the camera: `f` away from it, `rt` to its right
    const cam = this.ctx.cameraPos;
    const len = Math.hypot(x - cam.x, z - cam.z) || 1;
    const fx = (x - cam.x) / len;
    const fz = (z - cam.z) / len;
    const rtx = -fz;
    const rtz = fx;
    const up = ROUTE_MAP.upright;
    const yaw = rotYFor(rtx, rtz);
    const L = ROUTE_MAP.layer * r;
    const base = ROUTE_MAP.discLift;
    const [rim, fill, ink] = DISC[mark];
    this.put(x, z, yaw, r, r * up, base + L, rim, r);
    const gain = this.gain;
    if (mark === 'now') this.gain *= 1 + (ROUTE_MAP.nightNow - 1) * this.dark;
    this.put(x, z, yaw, r * 0.82, r * up * 0.82, base + L * 2, fill, r);
    this.gain = gain;
    const w = ROUTE_MAP.stroke * r;
    const half = r * 0.66;
    for (const [x0, y0, x1, y1] of ROUTE_DIGITS[n % ROUTE_DIGITS.length]) {
      const ax = x + rtx * x0 * half + fx * y0 * half * up;
      const az = z + rtz * x0 * half + fz * y0 * half * up;
      const bx = x + rtx * x1 * half + fx * y1 * half * up;
      const bz = z + rtz * x1 * half + fz * y1 * half * up;
      const l = Math.hypot(bx - ax, bz - az);
      this.put(
        (ax + bx) / 2,
        (az + bz) / 2,
        rotYFor((bx - ax) / l, (bz - az) / l),
        l / 2 + w,
        w,
        base + L * 3,
        ink,
        r,
      );
    }
  }
}
