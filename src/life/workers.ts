import * as THREE from 'three';
import {
  ACTIVITY,
  LAND,
  LAND_COLORS,
  NAP,
  NIGHT_ITEMS,
  POSES,
  RITUAL_SPEED,
  WORKERS,
  BOT_SHADE_L,
  type ItineraryStep,
  type LifePlan,
} from '../content/life.ts';
import { FLEET_BOTS } from '../content/fleet.ts';
import { BOT_CHASSIS, botLook, type BotLook } from '../content/bot-look.ts';
import { BOT_BEAT, BOT_BEATS, BOT_GAIT, BOT_GATE } from '../content/bot-motion.ts';
import { beatPose, doneHop, restPose, swapScale, type BotPose } from './bot-motion.ts';
import { CARRIED_ITEM_SLOT, THEMES } from '../content/themes.ts';
import { springIn } from '../core/math/spring.ts';
import { wrapAngle } from './agents.ts';
import type { LifeCtx } from './ctx.ts';
import { buildWorker } from './geo/workers.ts';
import { chassisIndex, encodeBotCode, eyesIndex, headIndex, ROLE_ITEM_CODE } from './bot-code.ts';
import { unitHash } from '../core/hash.ts';
import { buildStops, islandComps, type Stop } from './activity-world.ts';
import { MARINA_LIFE } from '../content/life-marina.ts';
import { LUNA_LIFE } from '../content/life-luna.ts';
import { marinaQuayPoints, onShift, strollAt, type StrollPose } from './marina-world.ts';
import { LandKind, nodesByComponent, type LandOpts, type WorldNodes } from './land.ts';
import { lineOk, NodeKind, walkRoute, type Mask, type WalkGraph } from './land-world.ts';
import { SHARED } from '../render/uniforms.ts';
import {
  planAmbient,
  planWorkers,
  type Anchor,
  type TableauBot,
  type Seat,
  type WorkerSpawn,
} from './workers-world.ts';

const TAU = Math.PI * 2;
const _stroll: StrollPose = { x: 0, z: 0, hd: 0, moving: false };
const _tint = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const _bp: BotPose = restPose();
/** Salt of the idle-beat hash stream (a stream of its own: the kind's draw counters stay untouched). */
const BEAT_SALT = 0x5ea7;

/** A one-shot effect the bot-fx system turns into particles (TASK-592): done sparkles, swap poof. */
export interface BotFxEvent {
  kind: 'done' | 'poof';
  x: number;
  y: number;
  z: number;
  /** Height of the bot (u) the burst anchors to. */
  h: number;
  /** The workers' motionScale when raised (done sparkles shrink with the hop; 0 = none). */
  ms: number;
}
const damp = (dt: number, lambda: number): number => 1 - Math.exp(-lambda * dt);

const W_WALK = 0;
const W_PAUSE = 1;
const W_WAVE = 2;
const W_ENTER = 3;
const W_WORK = 4;
const W_EXIT = 5;
const W_LOOP = 6;
/** Straight walk from a node (or the spot an outpost bot stands) to a stop. */
const W_LEG = 7;
/** At a stop: working a spot, waiting in / ordering at a queue, loitering at the hub. */
const W_USE = 8;
/** Walk back from a stop (or a chat) to the node. */
const W_BACK = 9;
const W_CHAT = 10;
/** A fixed tableau bot at a story spot (TASK-432). */
const W_TABLEAU = 11;

// goal kinds (itinerary step in progress)
const G_NONE = 0;
const G_SEAT = 1;
const G_SPOT = 2;
const G_QUEUE = 3;
const G_HUB = 4;
const G_DOCK = 5;

const THEME_ORDER = ['hq', 'coding', 'marketing', 'qa', 'design', 'devops', 'research'];
/** Shader item code = slot - 6 (life-material.ts two-slot decode). */
const ITEM_CODE: Record<string, number> = {
  laptop: CARRIED_ITEM_SLOT.laptop - 6,
  clipboard: CARRIED_ITEM_SLOT.clipboard - 6,
  crate: CARRIED_ITEM_SLOT.crate - 6,
  paintPot: CARRIED_ITEM_SLOT.paintPot - 6,
  satchel: CARRIED_ITEM_SLOT.satchel - 6,
  megaphone: CARRIED_ITEM_SLOT.megaphone - 6,
  blowpipe: CARRIED_ITEM_SLOT.blowpipe - 6,
  books: CARRIED_ITEM_SLOT.books - 6,
  lantern: CARRIED_ITEM_SLOT.lantern - 6,
};
/** Night item code per THEME_ORDER index (0 = none; NIGHT_ITEMS, TASK-480). */
const NIGHT_CODE = THEME_ORDER.map((t) => {
  const it = NIGHT_ITEMS.items[t];
  return it ? ITEM_CODE[it] : 0;
});

const WP = 2; // waypoints per trip inside a lot (entrance, seat / entrance, door)

/**
 * Workers: department bots. They walk the path graph between doors, hub and dock ends (or loop
 * between anchors on an outpost island), pause and look around, wave at a near camera — and go
 * INTO their lot: ENTER (door → entrance → seat) → WORK (seated, typing, a stretch beat every
 * 8–15 s) → EXIT. At most one worker per seat. `deskShare` of them start seated, so a capture at
 * simt = 2 shows typing bots.
 */
export class Workers extends LandKind {
  private readonly na: Int32Array;
  private readonly nb: Int32Array;
  private readonly u: Float32Array;
  private readonly elen: Float32Array;
  private readonly ridx: Int32Array;
  private readonly cool: Float32Array;
  private readonly prev: Uint8Array;
  private readonly look: Float32Array;
  private readonly dur: Float32Array;
  private readonly waveLen: Float32Array;
  private readonly routes: (number[] | null)[];
  /** Walk-graph component per worker (−1 = outpost). */
  readonly compOf: Int32Array;
  readonly islandOf: Int32Array;
  readonly themeOf: Uint8Array;
  /** Seat held by each worker (−1 = none); a seat has at most one holder. */
  readonly seatOf: Int32Array;
  readonly seatOwner: Int32Array;
  private readonly wx: Float32Array;
  private readonly wz: Float32Array;
  private readonly wn: Uint8Array;
  private readonly wi: Uint8Array;
  private readonly sitAmt: Float32Array;
  private readonly typeAmt: Float32Array;
  private readonly typeVel: Float32Array;
  private readonly stretchIn: Float32Array;
  private readonly stretchT: Float32Array;
  private readonly anchorAt: Int32Array;
  private readonly tx: Float32Array;
  private readonly tz: Float32Array;
  private readonly nodes: WorldNodes;
  private readonly seatsByNode = new Map<number, number[]>();
  private hiddenEnds: ReadonlySet<number> = new Set();
  private hiddenLots: ReadonlySet<number> = new Set();

  // ---- M14c living close-up (TASK-383)
  /** Slots `[0, residents)` are the always-on workers, the rest near-focus ambient slots. */
  readonly residents: number;
  /** Carried item code per worker: 0 none, else CARRIED_ITEM_SLOT − 6 (laptop 1 … paintPot 4). */
  readonly item: Uint8Array;
  /** The step's item (what `item` returns to by day) and whether the night items are on. */
  private readonly dayItem: Uint8Array;
  private nightOn = false;
  /** Fleet marker (TASK-564): 1 while the bot holds a live session (the beacon is drawn by life/fleet-beacons.ts), else 0. */
  private readonly beacon: Uint8Array;
  /** Mood a fleet binding set: 0 work (typing), 1 rest (hands still), 2 asks (turned to the camera). */
  private readonly mood: Uint8Array;
  /** A pin changed: run `rebalance` again so a sleeping pinned bot wakes. */
  private pinsChanged = false;
  /** Slots of the department bot the quota left out (TASK-573), appended after the ambient slots. */
  private readonly extraIdx: number[] = [];
  /** The desk a pinned bot walks to (seat index, −1 = any free seat of the lot it reaches). */
  private readonly wantSeat: Int32Array;
  /** A pinned bot sitting indoors although an open-air desk is free: stands up once to go there. */
  private readonly leave: Uint8Array;
  /** Walking speed multiple per THEME_ORDER index while a ritual runs (RITUAL_SPEED), set each step. */
  private readonly rmul = new Float32Array(THEME_ORDER.length).fill(1);
  /** Island whose campus the camera is focused on (−1 = none). */
  focus = -1;
  private readonly accOf: Uint8Array;
  private readonly seedArr: Float32Array;
  // ---- bot look (TASK-590): one InstancedMesh per chassis (scout = `this.mesh`), bots compacted into their own
  /** Meshes by chassis index; the instance buffers below are compact (a bot sits at its rank in its chassis). */
  private readonly chassisMeshes: THREE.InstancedMesh[] = [];
  private readonly seedAttrs: THREE.InstancedBufferAttribute[] = [];
  private readonly gaitAttrs: THREE.InstancedBufferAttribute[] = [];
  /** Slot-indexed matrices written by `update`, copied into the chassis meshes. */
  private readonly slotMat: Float32Array;
  /** Slot-indexed team tint (rgb) before the shade step. */
  private readonly tint: Float32Array;
  /** Slot-indexed tint actually shown (team tint + shade step). */
  private readonly tintShown: Float32Array;
  /** Look each bot shows now (chassis, head, shade, role item, eyes) and the resident look it falls back to. */
  private readonly shown: BotLook[];
  private readonly resident: BotLook[];
  /** Fleet look asked by the binding (null = resident). */
  private readonly asked: (BotLook | null)[];
  /** Bots whose shown look differs from the asked one and have not reached a rest pose yet. */
  private readonly lookPending = new Set<number>();
  // ---- bot motion (TASK-592)
  /** Idle beat running (index into BOT_BEATS, -1 none), its age, the countdown to the next and its hash counter. */
  private readonly beatId: Int8Array;
  private readonly beatT: Float32Array;
  private readonly beatIn: Float32Array;
  private readonly beatN: Uint16Array;
  /** Gate head-tip amount 0..1, done-hop age (s, -1 none), look-swap age (s, -1 none) and whether the swap already happened. */
  private readonly gateAmt: Float32Array;
  private readonly doneT: Float32Array;
  private readonly swapT: Float32Array;
  private readonly swapApplied: Uint8Array;
  /** Effects raised by the sim since the bot-fx system last drained them; only filled once `fxOn` is set. */
  readonly fx: BotFxEvent[] = [];
  fxOn = false;
  /** Role item code (ROLE_ITEM_CODE) a bound bot carries over the itinerary's, 0 = none. */
  private readonly roleCode: Uint8Array;
  private readonly gStep: Int16Array;
  private readonly gKind: Uint8Array;
  private readonly gStop: Int32Array;
  private readonly gLot: Int32Array;
  private readonly byGoal: Uint8Array;
  private readonly rankOf: Uint8Array;
  private readonly wakes: Uint8Array;
  private readonly phaseUse: Uint8Array;
  private readonly useMove: Uint8Array;
  private readonly bx: Float32Array;
  private readonly bz: Float32Array;
  private readonly partner: Int32Array;
  private readonly chatLen: Float32Array;
  private readonly chatSwap: Float32Array;
  private readonly chatCool: Float32Array;
  private readonly stopOwner: Int32Array;
  /** Dock-chain node each worker claimed as its waiting slot (−1 none): TASK-548 spacing on the pier. */
  private readonly dockAt: Int32Array;
  private readonly stopsBy = new Map<string, number[]>();
  private readonly lotSeats = new Map<number, number[]>();
  private readonly lotsBy = new Map<string, number[]>();
  private readonly seatsOfIsland: number[][];
  private readonly hubNode: Int32Array;
  private readonly hubX: Float32Array;
  private readonly hubZ: Float32Array;
  private readonly itins: readonly (readonly ItineraryStep[])[];
  /** Outpost walking mask: the tight work-spot margins (bots may brush props), skip nothing. */
  private readonly tight: Mask;
  private readonly stopMaskFn: (x: number, z: number, skip: number) => boolean;
  // ---- M19 culture poses (TASK-432)
  /** Tableau bot of each slot (undefined = a walker). */
  private readonly tab: (TableauBot | undefined)[];
  /** Latched arm-pose code of the typing amount (0 = typing), its lean (rad) and the lying-down amount 0..1. */
  private readonly poseK: Uint8Array;
  private readonly leanV: Float32Array;
  private readonly napAmt: Float32Array;
  private readonly chatHubs: ReadonlySet<string>;
  // ---- Horseshoe Harbour town (TASK-662)
  /** Slots of the marina town (strollers, diners, vendors), in plan order. */
  private readonly townIdx: number[] = [];
  private readonly isTown: Uint8Array;
  /** Points along the quay (y = ground) the camera focus is measured from; empty = no marina. */
  private readonly townAt: { x: number; y: number; z: number }[];
  /** Camera focus within `MARINA_LIFE.wake` of any sampled quay point (hysteresis to `sleep`). */
  private townNear = false;
  /** The sea-top fun park's deck centre (TASK-672) and its own wake state; null = no park / no visitors. */
  private readonly lunaAt: { x: number; y: number; z: number } | null;
  private lunaNear = false;
  /** Town slots on shift and near the camera now (parallel to `townIdx`), and their bit signature. */
  private readonly townOn: Uint8Array;
  private townSig = -1;

  constructor(
    o: LandOpts,
    ctx: LifeCtx,
    readonly graph: WalkGraph,
    readonly seats: Seat[],
    readonly anchors: Anchor[][],
    private readonly mask: Mask,
    spawns: WorkerSpawn[],
    readonly stops: Stop[] = [],
    stopMask?: (x: number, z: number, skip: number) => boolean,
  ) {
    super(
      o,
      ctx,
      'workers',
      spawns.length,
      buildWorker(),
      false,
      LAND.minTier.workers,
      LAND_COLORS.shirts,
      { radius: WORKERS.pickRadius, height: WORKERS.pickHeight, size: LAND.size.workers },
    );
    const n = spawns.length;
    this.na = new Int32Array(n);
    this.nb = new Int32Array(n);
    this.u = new Float32Array(n);
    this.elen = new Float32Array(n);
    this.ridx = new Int32Array(n);
    this.cool = new Float32Array(n);
    this.prev = new Uint8Array(n);
    this.look = new Float32Array(n);
    this.dur = new Float32Array(n);
    this.waveLen = new Float32Array(n).fill(WORKERS.wave.seconds);
    this.compOf = new Int32Array(n);
    this.islandOf = new Int32Array(n);
    this.themeOf = new Uint8Array(n);
    this.seatOf = new Int32Array(n).fill(-1);
    this.seatOwner = new Int32Array(seats.length).fill(-1);
    this.wx = new Float32Array(n * WP);
    this.wz = new Float32Array(n * WP);
    this.wn = new Uint8Array(n);
    this.wi = new Uint8Array(n);
    this.sitAmt = new Float32Array(n);
    this.typeAmt = new Float32Array(n);
    this.typeVel = new Float32Array(n);
    this.stretchIn = new Float32Array(n);
    this.stretchT = new Float32Array(n).fill(-1);
    this.anchorAt = new Int32Array(n).fill(-1);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    this.routes = new Array<number[] | null>(n).fill(null);
    this.nodes = nodesByComponent(graph);
    seats.forEach((s, k) => {
      if (s.node < 0) return;
      const l = this.seatsByNode.get(s.node);
      if (l) l.push(k);
      else this.seatsByNode.set(s.node, [k]);
    });

    this.stopMaskFn = stopMask ?? ((x, z) => mask(x, z));
    this.tight = stopMask ? (x, z) => stopMask(x, z, 0) : mask;
    const firstAmbient = spawns.findIndex((s) => s.ambient);
    this.residents = firstAmbient < 0 ? n : firstAmbient;
    this.item = new Uint8Array(n);
    this.dayItem = new Uint8Array(n);
    this.beacon = new Uint8Array(n);
    this.mood = new Uint8Array(n);
    spawns.forEach((sp, i) => {
      if (sp.extra) this.extraIdx.push(i);
    });
    this.wantSeat = new Int32Array(n).fill(-1);
    this.leave = new Uint8Array(n);
    this.accOf = new Uint8Array(n);
    this.gStep = new Int16Array(n);
    this.gKind = new Uint8Array(n);
    this.gStop = new Int32Array(n).fill(-1);
    this.gLot = new Int32Array(n).fill(-1);
    this.byGoal = new Uint8Array(n);
    this.rankOf = new Uint8Array(n);
    this.wakes = new Uint8Array(n);
    this.beatId = new Int8Array(n).fill(-1);
    this.beatT = new Float32Array(n);
    this.beatN = new Uint16Array(n);
    this.beatIn = new Float32Array(n);
    for (let i = 0; i < n; i++)
      this.beatIn[i] = unitHash(this.seed ^ BEAT_SALT, i, 0) * BOT_BEAT.firstMax;
    this.gateAmt = new Float32Array(n);
    this.doneT = new Float32Array(n).fill(-1);
    this.swapT = new Float32Array(n).fill(-1);
    this.swapApplied = new Uint8Array(n);
    this.tab = spawns.map((sp) => sp.tableau);
    this.isTown = new Uint8Array(n);
    spawns.forEach((sp, i) => {
      if (!sp.tableau?.town) return;
      this.isTown[i] = 1;
      this.townIdx.push(i);
    });
    this.townOn = new Uint8Array(this.townIdx.length);
    this.townAt = [];
    const qa = ctx.world.islands.find((isl) => isl.anchors.marinaQuay0)?.anchors;
    if (qa && this.townIdx.some((i) => spawns[i].tableau?.site !== 'luna')) {
      const pts = marinaQuayPoints(qa);
      pts.forEach((q, k) => {
        if (k % MARINA_LIFE.wakeStep === 0 || k === pts.length - 1)
          this.townAt.push({ x: q.x, y: q.y, z: q.z });
      });
    }
    const deck = ctx.world.islands.find((isl) => isl.anchors.lunaDeck)?.anchors;
    this.lunaAt =
      deck && this.townIdx.some((i) => spawns[i].tableau?.site === 'luna')
        ? { x: deck.lunaDeck.x, y: deck.carnivalDeck?.y ?? 0, z: deck.lunaDeck.z }
        : null;
    this.poseK = new Uint8Array(n);
    this.leanV = new Float32Array(n);
    this.napAmt = new Float32Array(n);
    this.chatHubs = new Set(ACTIVITY.chatHubs);
    {
      const seen = new Map<number, number>();
      for (let i = 0; i < n; i++) {
        const r = seen.get(spawns[i].island) ?? 0;
        this.rankOf[i] = r;
        seen.set(spawns[i].island, r + 1);
      }
    }
    this.phaseUse = new Uint8Array(n);
    this.useMove = new Uint8Array(n);
    this.bx = new Float32Array(n);
    this.bz = new Float32Array(n);
    this.partner = new Int32Array(n).fill(-1);
    this.chatLen = new Float32Array(n);
    this.chatSwap = new Float32Array(n);
    this.chatCool = new Float32Array(n);
    this.stopOwner = new Int32Array(stops.length).fill(-1);
    this.dockAt = new Int32Array(n).fill(-1);
    this.itins = THEME_ORDER.map((t) => ACTIVITY.itinerary[t] ?? []);
    const lots = ctx.world.lots ?? [];
    stops.forEach((st, k) => {
      const key = `${st.island}|${st.def}`;
      const l = this.stopsBy.get(key);
      if (l) l.push(k);
      else this.stopsBy.set(key, [k]);
    });
    seats.forEach((st, k) => {
      const l = this.lotSeats.get(st.lot);
      if (l) l.push(k);
      else this.lotSeats.set(st.lot, [k]);
    });
    for (const lot of this.lotSeats.keys()) {
      const key = `${lots[lot].islandId}|${lots[lot].defId}`;
      const l = this.lotsBy.get(key);
      if (l) l.push(lot);
      else this.lotsBy.set(key, [lot]);
    }
    const comps = islandComps(ctx.world, graph);
    this.seatsOfIsland = ctx.world.islands.map(() => []);
    seats.forEach((st, k) => {
      const c = comps[st.island];
      if (c < 0 ? !Number.isNaN(st.dx) : st.node >= 0 && graph.comp[st.node] === c)
        this.seatsOfIsland[st.island].push(k);
    });
    const ni = ctx.world.islands.length;
    this.hubNode = new Int32Array(ni).fill(-1);
    this.hubX = new Float32Array(ni);
    this.hubZ = new Float32Array(ni);
    ctx.world.islands.forEach((isl, id) => {
      this.hubX[id] = isl.cx;
      this.hubZ[id] = isl.cz;
    });
    for (const st of ctx.world.settlements ?? []) {
      if (st.hub.node >= 0 && st.hub.node < graph.n && graph.comp[st.hub.node] >= 0)
        this.hubNode[st.islandId] = st.hub.node;
      this.hubX[st.islandId] = st.hub.x;
      this.hubZ[st.islandId] = st.hub.z;
    }

    // team tint per theme, accessory = integer part of aSeed (shader mode 8)
    const seed = new Float32Array(n);
    const col = new THREE.Color();
    spawns.forEach((s, i) => {
      const th = THEMES[s.theme];
      this.themeOf[i] = ['hq', 'coding', 'marketing', 'qa', 'design', 'devops', 'research'].indexOf(
        s.theme,
      );
      col.set(
        th.teamTints[Math.floor(this.phase[i] * 7.31 * th.teamTints.length) % th.teamTints.length],
      );
      this.mesh.setColorAt(i, col);
      this.accOf[i] = th.accessory;
      seed[i] = th.accessory + Math.min(this.phase[i], 0.999);
    });
    this.seedArr = seed;
    this.roleCode = new Uint8Array(n);
    this.slotMat = new Float32Array(n * 16);
    this.tint = new Float32Array(n * 3);
    this.tintShown = new Float32Array(n * 3);
    this.shown = [];
    this.resident = [];
    this.asked = new Array<BotLook | null>(n).fill(null);
    const tintSrc = this.mesh.instanceColor!.array;
    spawns.forEach((s, i) => {
      this.tint[i * 3] = tintSrc[i * 3];
      this.tint[i * 3 + 1] = tintSrc[i * 3 + 1];
      this.tint[i * 3 + 2] = tintSrc[i * 3 + 2];
      // resident look: a hash of the island and the bot's rank there (no rng draw, no sequence shifts)
      const look = botLook(`${s.island}:${this.rankOf[i]}`, s.theme);
      this.resident.push(look);
      this.shown.push({ ...look });
      this.paint(i);
    });
    // one mesh per chassis: scout is the base class's mesh, the others share its material (one program)
    this.chassisMeshes.push(this.mesh);
    for (const ch of BOT_CHASSIS.slice(1)) {
      const geo = buildWorker(ch);
      const m = new THREE.InstancedMesh(geo, this.mesh.material, n);
      m.name = `life:workers-${ch}`;
      m.count = 0;
      m.visible = false;
      m.frustumCulled = true;
      m.castShadow = false;
      m.receiveShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, col.set('#FFFFFF'));
      o.group.add(m);
      o.scope.add(geo);
      o.scope.add(m);
      this.chassisMeshes.push(m);
    }
    for (const m of this.chassisMeshes) {
      const sa = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      sa.setUsage(THREE.DynamicDrawUsage);
      const ga = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      ga.setUsage(THREE.DynamicDrawUsage);
      m.geometry.setAttribute('aSeed', sa);
      m.geometry.setAttribute('aGait', ga);
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.seedAttrs.push(sa);
      this.gaitAttrs.push(ga);
    }
    for (let i = 0; i < n; i++) this.writeSeed(i);

    for (let i = 0; i < n; i++) {
      this.gStep[i] =
        Math.floor(this.phase[i] * 97) % Math.max(1, this.itins[this.themeOf[i]].length);
      if (!spawns[i].ambient && !spawns[i].extra) this.spawn(i, spawns[i]);
      else {
        this.compOf[i] = spawns[i].comp;
        this.islandOf[i] = spawns[i].island;
        this.na[i] = this.nb[i] = Math.max(0, this.hubNode[spawns[i].island]);
      }
    }
  }

  private spawn(i: number, s: WorkerSpawn): void {
    const g = this.graph;
    this.compOf[i] = s.comp;
    this.islandOf[i] = s.island;
    this.cool[i] = this.range(i, 0, WORKERS.wave.cooldown[1]);
    if (s.seat >= 0) {
      // seated at t = 0, typing already, with a hashed time left
      const seat = this.seats[s.seat];
      this.seatOf[i] = s.seat;
      this.seatOwner[s.seat] = i;
      this.na[i] = this.nb[i] = Math.max(0, seat.node);
      this.anchorAt[i] = s.anchor;
      this.x[i] = seat.x;
      this.z[i] = seat.z;
      this.hd[i] = seat.hd;
      this.sitAmt[i] = 1;
      this.typeAmt[i] = WORKERS.typeAmount[seat.pose] ?? 0;
      this.state[i] = W_WORK;
      this.timer[i] = 0;
      this.dur[i] = this.range(i, 8, WORKERS.desk[1]);
      this.stretchIn[i] = this.range(i, WORKERS.stretch[0], WORKERS.stretch[1]);
      this.y[i] = this.floorY(s.seat) - seat.sit;
    } else if (s.comp >= 0) {
      this.na[i] = this.nb[i] = s.node;
      this.x[i] = g.x[s.node];
      this.z[i] = g.z[s.node];
      this.y[i] = this.nodeY(s.node);
      const nb = g.adj[s.node];
      this.hd[i] =
        nb.length > 0
          ? Math.atan2(g.z[nb[0]] - g.z[s.node], g.x[nb[0]] - g.x[s.node])
          : this.draw(i) * TAU;
      this.state[i] = W_PAUSE;
      this.dur[i] = this.range(i, 0.2, WORKERS.pauseNode[1]);
      this.timer[i] = this.draw(i) * this.dur[i];
    } else {
      const a = this.anchors[s.island][s.anchor];
      this.anchorAt[i] = s.anchor;
      this.x[i] = a.x;
      this.z[i] = a.z;
      this.y[i] = this.ground(a.x, a.z);
      this.hd[i] = this.draw(i) * TAU;
      this.state[i] = W_PAUSE;
      this.dur[i] = this.range(i, WORKERS.outpost.pause[0], WORKERS.outpost.pause[1]);
      this.timer[i] = this.draw(i) * this.dur[i];
    }
    this.yaw[i] = -this.hd[i];
    this.look[i] = this.hd[i];
    this.spawned[i] = 1;
    this.gPose[i] = this.typeAmt[i] > 0 ? 2 + this.typeAmt[i] : 0;
    this.setGait(i);
    this.snap(i);
  }

  /** Feet y at seat `k` when standing: the shell floor, or the terrain for legacy benches. */
  private floorY(k: number): number {
    const seat = this.seats[k];
    return Number.isNaN(seat.floor) ? this.ground(seat.x, seat.z) : seat.floor + LAND.footLift;
  }

  private nodeY(node: number): number {
    const d = this.graph.deckY[node];
    return (
      (Number.isNaN(d) ? this.ctx.h(this.graph.x[node], this.graph.z[node]) : d) + LAND.footLift
    );
  }

  /** Click emote: turn to the camera and wave (also while seated), then carry on. */
  wave(i: number): boolean {
    if (!(i >= 0 && i < this.capacity) || this.vis[i] !== 1) return false;
    const s = this.state[i];
    if (s === W_ENTER || s === W_EXIT) return false;
    const V = WORKERS.wave;
    if (s !== W_WAVE) {
      this.prev[i] = s;
      this.state[i] = W_WAVE;
    }
    this.timer[i] = 0;
    this.waveLen[i] = V.emoteSeconds;
    this.cool[i] = Math.max(this.cool[i], V.cooldown[0]);
    return true;
  }

  /** Camera within the wave radius (3-D). */
  private near(i: number): boolean {
    const c = this.ctx.cameraPos;
    const dx = c.x - this.x[i];
    const dy = c.y - this.y[i];
    const dz = c.z - this.z[i];
    const r = WORKERS.wave.radius;
    return dx * dx + dy * dy + dz * dz < r * r;
  }

  /** Piers hidden by flooding: their ends stop being trip targets. */
  setDocksHidden(docks: ReadonlySet<number>): void {
    const ends = new Set<number>();
    if (docks.size)
      for (let k = 0; k < this.graph.n; k++)
        if (this.graph.dockOf[k] >= 0 && docks.has(this.graph.dockOf[k])) ends.add(k);
    this.hiddenEnds = ends;
  }

  /** Lots (indices into `world.lots`) hidden by flooding: nobody sits down in them (TASK-333 hook). */
  setLotsHidden(lots: ReadonlySet<number>): void {
    this.hiddenLots = lots;
  }

  /** Seated (WORK) workers, for tests / QA. */
  get seated(): number {
    let c = 0;
    for (let i = 0; i < this.capacity; i++) if (this.active[i] && this.state[i] === W_WORK) c++;
    return c;
  }

  stateOf(i: number): number {
    return this.state[i];
  }

  // -------------------------------------------------------------------------

  private freeSeat(i: number, list: readonly number[] | undefined): number {
    if (!list) return -1;
    const free = list.filter(
      (k) => this.seatOwner[k] < 0 && !this.hiddenLots.has(this.seats[k].lot),
    );
    if (free.length === 0) return -1;
    return free[Math.floor(this.draw(i) * free.length) % free.length];
  }

  /** Start ENTER: door → (entrance) → seat. `fromX/Z` is where the worker stands now. */
  private beginEnter(i: number, k: number): void {
    const s = this.seats[k];
    this.seatOwner[k] = i;
    this.seatOf[i] = k;
    let n = 0;
    if (!Number.isNaN(s.ex)) {
      this.wx[i * WP + n] = s.ex;
      this.wz[i * WP + n] = s.ez;
      n++;
    }
    this.wx[i * WP + n] = s.x;
    this.wz[i * WP + n] = s.z;
    n++;
    this.wn[i] = n;
    this.wi[i] = 0;
    this.state[i] = W_ENTER;
    this.timer[i] = 0;
  }

  /** Stand up, then walk back out through the entrance to the door. */
  private beginExit(i: number): void {
    const s = this.seats[this.seatOf[i]];
    let n = 0;
    if (!Number.isNaN(s.ex)) {
      this.wx[i * WP + n] = s.ex;
      this.wz[i * WP + n] = s.ez;
      n++;
    }
    const outpost = this.compOf[i] < 0;
    this.wx[i * WP + n] = outpost ? s.dx : this.graph.x[s.node];
    this.wz[i * WP + n] = outpost ? s.dz : this.graph.z[s.node];
    n++;
    this.wn[i] = n;
    this.wi[i] = 0;
    this.state[i] = W_EXIT;
    this.timer[i] = 0;
  }

  /** Choose the next destination (a door / hub, sometimes a dock end) and a route to it. */
  private planTrip(i: number): boolean {
    const c = this.compOf[i];
    const here = this.na[i];
    const all = this.nodes.docks[c];
    const hidden = this.hiddenEnds;
    const docks = hidden.size ? all.filter((k) => !hidden.has(k)) : all;
    const doors = this.nodes.targets[c];
    const pool =
      docks.length > 0 && (doors.length === 0 || this.draw(i) < WORKERS.dockChance)
        ? docks
        : doors.length > 0
          ? doors
          : this.nodes.all[c];
    this.dockAt[i] = -1;
    for (let t = 0; t < 4; t++) {
      let to = pool[Math.floor(this.draw(i) * pool.length) % pool.length];
      if (pool === docks) to = this.dockSlot(i, to);
      if (to === here) continue;
      const r = walkRoute(this.graph, here, to);
      if (r && r.length > 1) {
        this.routes[i] = r;
        this.ridx[i] = 1;
        this.nb[i] = r[1];
        this.u[i] = 0;
        this.elen[i] = Math.hypot(
          this.graph.x[r[1]] - this.graph.x[here],
          this.graph.z[r[1]] - this.graph.z[here],
        );
        return true;
      }
    }
    return false;
  }

  /** Outpost: next anchor with a clear straight line (round robin, then any). */
  private planLoop(i: number): boolean {
    const list = this.anchors[this.islandOf[i]];
    const at = this.anchorAt[i];
    for (let t = 1; t < list.length; t++) {
      const k = (at + t) % list.length;
      if (!lineOk(this.tight, this.x[i], this.z[i], list[k].x, list[k].z)) continue;
      this.tx[i] = list[k].x;
      this.tz[i] = list[k].z;
      this.anchorAt[i] = k;
      return true;
    }
    // a lone anchor (or no clear line between them): potter about nearby
    for (let t = 0; t < 6; t++) {
      const a = this.draw(i) * TAU;
      const d = this.range(i, 1.5, 3.5);
      const nx = this.x[i] + Math.cos(a) * d;
      const nz = this.z[i] + Math.sin(a) * d;
      if (!this.tight(nx, nz) || !lineOk(this.tight, this.x[i], this.z[i], nx, nz)) continue;
      this.tx[i] = nx;
      this.tz[i] = nz;
      return true;
    }
    return false;
  }

  private pauseFor(i: number): number {
    if (this.compOf[i] < 0)
      return this.range(i, WORKERS.outpost.pause[0], WORKERS.outpost.pause[1]);
    const k = this.graph.kind[this.na[i]];
    const [lo, hi] =
      k === NodeKind.dockEnd
        ? WORKERS.pauseDock
        : k === NodeKind.door || k === NodeKind.hub
          ? WORKERS.pauseDoor
          : WORKERS.pauseNode;
    return this.range(i, lo, hi);
  }

  /** Seats on offer at the worker's current stop. */
  private seatsHere(i: number): readonly number[] | undefined {
    if (this.compOf[i] >= 0) return this.seatsByNode.get(this.na[i]);
    const a = this.anchors[this.islandOf[i]][this.anchorAt[i]];
    if (!a || a.lot < 0) return undefined;
    const out: number[] = [];
    this.seats.forEach((s, k) => {
      if (s.lot === a.lot) out.push(k);
    });
    return out;
  }

  private endPause(i: number): void {
    // an errand in progress: at its node now, start it (seat / stop / hub ring); a dock stay is over
    if (this.gKind[i] !== G_NONE && this.startGoal(i)) return;
    // a live fleet session: go and sit down at a desk of this island
    if (this.beacon[i] && this.seekDesk(i)) return;
    // the itinerary (desk -> kiosk queue -> meeting -> rack -> dock ...)
    if (this.planGoal(i)) return;
    // a free seat at this door? go in and sit down
    const list = this.seatsHere(i);
    if (list && list.length > 0 && this.draw(i) < WORKERS.enterChance) {
      const k = this.freeSeat(i, list);
      if (k >= 0) {
        this.beginEnter(i, k);
        return;
      }
    }
    if (this.compOf[i] >= 0) {
      if (this.planTrip(i)) {
        this.state[i] = W_WALK;
        this.timer[i] = 0;
        return;
      }
    } else if (this.planLoop(i)) {
      this.state[i] = W_LOOP;
      this.timer[i] = 0;
      return;
    }
    this.timer[i] = 0;
    this.dur[i] = this.pauseFor(i);
  }

  protected stepAgent(i: number, dt: number, _t: number): void {
    const V = WORKERS;
    const A = ACTIVITY;
    const g = this.graph;
    const m = this.motionScale;
    this.cool[i] -= dt;
    let s = this.state[i];
    const idle =
      s === W_WALK ||
      s === W_PAUSE ||
      s === W_LOOP ||
      s === W_WORK ||
      s === W_USE ||
      (s === W_TABLEAU &&
        this.napAmt[i] < 0.3 &&
        this.leanV[i] >= 0 &&
        // a marina stroller keeps its closed-form walk (a wave would freeze it, then jump)
        !this.tab[i]?.town?.route);
    if (idle && this.cool[i] <= 0 && this.tier >= V.wave.minTier && this.near(i)) {
      this.prev[i] = s;
      this.state[i] = s = W_WAVE;
      this.timer[i] = 0;
      this.waveLen[i] = V.wave.seconds;
      this.cool[i] = this.range(i, V.wave.cooldown[0], V.wave.cooldown[1]) + V.wave.seconds;
    }
    let moving = 0;
    let want = this.hd[i];
    let wave = 0;
    let typeTarget = 0;
    let sitTarget = 0;
    let stretch = 0;
    let turn: number = V.turnRate;
    let talkWave = 0;
    let talkSq = 0;
    let talkNod = 0;
    // culture pose of this step (arm code, lean, lie), see POSES
    let poseCode = 0;
    let lean = 0;
    let lie = 0;

    if (s === W_WAVE) {
      this.timer[i] += dt;
      const t = this.timer[i];
      const len = this.waveLen[i];
      const down = len - V.wave.lower;
      wave =
        t < down ? springIn(t, V.wave.k, V.wave.c) : Math.max(0, 1 - (t - down) / V.wave.lower);
      const c = this.ctx.cameraPos;
      want = Math.atan2(c.z - this.z[i], c.x - this.x[i]);
      const back = this.prev[i];
      if (back === W_WORK) sitTarget = 1;
      if (t >= len) {
        this.state[i] = back;
        if (back === W_PAUSE) this.timer[i] = this.dur[i] * 0.5;
        this.look[i] = this.hd[i];
      }
    } else if (s === W_PAUSE) {
      this.timer[i] += dt;
      const sweep = Math.sin((this.timer[i] / 1.5) * TAU);
      const dock = this.compOf[i] >= 0 && g.kind[this.na[i]] === NodeKind.dockEnd;
      want = this.look[i] + (dock ? 0.25 : V.lookYaw) * sweep;
      if (this.timer[i] >= this.dur[i]) this.endPause(i);
    } else if (s === W_WORK) {
      const k = this.seatOf[i];
      const seat = this.seats[k];
      sitTarget = 1;
      want = seat.hd;
      turn = 14;
      this.timer[i] += dt;
      this.x[i] = seat.x;
      this.z[i] = seat.z;
      typeTarget = V.typeAmount[seat.pose] ?? 0;
      // stretch beat: lean back, one arm up, then back to typing
      if (this.stretchT[i] >= 0) {
        this.stretchT[i] += dt;
        const u = this.stretchT[i] / V.stretchSeconds;
        if (u >= 1) {
          this.stretchT[i] = -1;
          this.stretchIn[i] = this.range(i, V.stretch[0], V.stretch[1]);
        } else {
          stretch = Math.sin(Math.PI * u);
          typeTarget = 0;
        }
      } else {
        this.stretchIn[i] -= dt;
        if (this.stretchIn[i] <= 0) this.stretchT[i] = 0;
      }
      if (
        this.timer[i] >= this.dur[i] &&
        this.stretchT[i] < 0 &&
        (!this.beacon[i] || this.leave[i])
      )
        this.beginExit(i);
    } else if (s === W_ENTER || s === W_EXIT) {
      this.timer[i] += dt;
      if (s === W_EXIT && this.timer[i] < V.standSeconds) {
        // stand up first
        sitTarget = 0;
        want = this.seats[this.seatOf[i]].hd;
      } else {
        moving = 1;
        const wi = this.wi[i];
        const px = this.wx[i * WP + wi];
        const pz = this.wz[i * WP + wi];
        const dx = px - this.x[i];
        const dz = pz - this.z[i];
        const dist = Math.hypot(dx, dz);
        const step = V.seatSpeed * dt;
        want = dist > 1e-4 ? Math.atan2(dz, dx) : this.hd[i];
        if (step >= dist) {
          this.x[i] = px;
          this.z[i] = pz;
          this.wi[i]++;
          if (this.wi[i] >= this.wn[i]) this.finishLeg(i, s);
        } else {
          this.x[i] += (dx / dist) * step;
          this.z[i] += (dz / dist) * step;
        }
        if (this.state[i] === W_WORK) {
          moving = 0;
          want = this.seats[this.seatOf[i]].hd;
        }
      }
    } else if (s === W_LOOP) {
      moving = 1;
      const dx = this.tx[i] - this.x[i];
      const dz = this.tz[i] - this.z[i];
      const dist = Math.hypot(dx, dz);
      const step = V.outpost.speed * dt;
      want = Math.atan2(dz, dx);
      const nx = dist > 1e-4 ? this.x[i] + (dx / dist) * Math.min(step, dist) : this.x[i];
      const nz = dist > 1e-4 ? this.z[i] + (dz / dist) * Math.min(step, dist) : this.z[i];
      if (!this.tight(nx, nz)) {
        // blocked: give up this leg here
        this.state[i] = W_PAUSE;
        this.timer[i] = 0;
        this.dur[i] = this.pauseFor(i);
        moving = 0;
      } else {
        this.x[i] = nx;
        this.z[i] = nz;
        if (step >= dist) {
          this.state[i] = W_PAUSE;
          this.timer[i] = 0;
          this.dur[i] = this.pauseFor(i);
          this.look[i] = this.hd[i];
          moving = 0;
        }
      }
    } else if (s === W_WALK) {
      moving = 1;
      let step = V.speed * dt * this.rmul[this.themeOf[i]];
      const r = this.routes[i] as number[];
      let arrived = false;
      while (step > 0) {
        const left = this.elen[i] * (1 - this.u[i]);
        if (step < left) {
          this.u[i] += step / Math.max(this.elen[i], 1e-4);
          step = 0;
        } else {
          step -= left;
          this.na[i] = this.nb[i];
          const next = this.ridx[i] + 1;
          if (next >= r.length) {
            this.u[i] = 0;
            this.elen[i] = 0;
            arrived = true;
            break;
          }
          this.ridx[i] = next;
          this.nb[i] = r[next];
          this.u[i] = 0;
          this.elen[i] = Math.hypot(
            g.x[this.nb[i]] - g.x[this.na[i]],
            g.z[this.nb[i]] - g.z[this.na[i]],
          );
        }
      }
      const a = this.na[i];
      const b = this.nb[i];
      if (arrived) {
        this.x[i] = g.x[a];
        this.z[i] = g.z[a];
        this.state[i] = W_PAUSE;
        this.timer[i] = 0;
        const gk = this.gKind[i];
        // an errand starts right away; a dock or a free wander gets its usual pause
        this.dur[i] = gk !== G_NONE && gk !== G_DOCK ? this.range(i, 0.15, 0.4) : this.pauseFor(i);
        this.look[i] = this.hd[i];
        moving = 0;
        if (gk === G_NONE) this.tryChat(i);
      } else {
        this.x[i] = g.x[a] + (g.x[b] - g.x[a]) * this.u[i];
        this.z[i] = g.z[a] + (g.z[b] - g.z[a]) * this.u[i];
        want = Math.atan2(g.z[b] - g.z[a], g.x[b] - g.x[a]);
      }
    } else if (s === W_LEG || s === W_BACK) {
      // straight walk to the stop (LEG) or back to the node / the spot we left (BACK)
      moving = 1;
      const px = s === W_LEG ? this.wx[i * WP] : this.bx[i];
      const pz = s === W_LEG ? this.wz[i * WP] : this.bz[i];
      const dx = px - this.x[i];
      const dz = pz - this.z[i];
      const dist = Math.hypot(dx, dz);
      const step = A.legSpeed * dt;
      want = dist > 1e-4 ? Math.atan2(dz, dx) : this.hd[i];
      if (step >= dist) {
        this.x[i] = px;
        this.z[i] = pz;
        moving = 0;
        if (s === W_LEG) this.arriveStop(i);
        else this.arriveBack(i);
      } else {
        this.x[i] += (dx / dist) * step;
        this.z[i] += (dz / dist) * step;
      }
    } else if (s === W_USE) {
      this.timer[i] += dt;
      const st = this.gStop[i] >= 0 ? this.stops[this.gStop[i]] : undefined;
      const pose = st ? st.pose : 'stand';
      want = st ? st.hd : this.look[i];
      typeTarget = V.typeAmount[pose] ?? 0;
      const ps = POSES[pose];
      if (ps) {
        typeTarget = 1;
        poseCode = ps.code;
        lean = ps.lean ?? 0;
        lie = ps.lie ?? 0;
        if (lie > 0 && st) this.restAt(i, st.x, st.z, want);
      }
      if (pose === 'look' || pose === 'inspect' || pose === 'rack')
        want += A.scan.yaw * Math.sin(TAU * (A.scan.hz * this.timer[i] + this.phase[i]));
      if (st && st.slot >= 0) {
        moving = this.stepQueue(i, st, dt);
        want = this.queueFacing(i, st, want);
      } else if (this.timer[i] >= this.dur[i] && !this.beacon[i]) this.beginBack(i);
      if (this.gKind[i] === G_HUB) {
        // loiterers drift around slowly and look about
        want = this.look[i] + 0.9 * Math.sin(TAU * (0.11 * this.timer[i] + this.phase[i]));
      }
      if (this.state[i] === W_USE && st && st.slot >= 0) {
        const t = this.timer[i];
        const talking = this.queueTalk(i, st);
        if (talking > 0) {
          talkSq = this.talkSquash(t, talking > 1);
          talkWave = talking > 1 ? this.talkGesture(t, i) : 0;
          talkNod = talking > 1 ? 0 : this.talkNodding(t);
        }
      }
    } else if (s === W_CHAT) {
      const p = this.partner[i];
      if (p < 0 || this.state[p] !== W_CHAT || this.partner[p] !== i) this.endChat(i);
      else {
        const C = A.chat;
        this.timer[i] += dt;
        const t = this.timer[i];
        const dx = this.x[p] - this.x[i];
        const dz = this.z[p] - this.z[i];
        const d = Math.hypot(dx, dz);
        want = Math.atan2(dz, dx);
        turn = 8;
        if (d > C.gap + 0.05) {
          const step = Math.min(C.approachSpeed * dt, (d - C.gap) * 0.5 + 1e-3);
          const nx = this.x[i] + (dx / d) * step;
          const nz = this.z[i] + (dz / d) * step;
          if (this.mask(nx, nz)) {
            this.x[i] = nx;
            this.z[i] = nz;
            moving = 1;
          }
        } else {
          const speaker = (Math.floor(t / this.chatSwap[i]) + (i < p ? 0 : 1)) % 2 === 0;
          talkSq = this.talkSquash(t, speaker);
          if (speaker) talkWave = this.talkGesture(t, i);
          else talkNod = this.talkNodding(t);
        }
        if (t >= this.chatLen[i]) this.endChat(i);
      }
    } else if (s === W_TABLEAU) {
      const tb = this.tab[i] as TableauBot;
      // a ritual pose (M22 R16: the lecture students cheer while the caps fly)
      const rit =
        tb.ritual && this.ctx.festival(THEME_ORDER[this.themeOf[i]])?.id === tb.ritual.id
          ? tb.ritual
          : null;
      this.timer[i] += dt;
      // marina town bots (TASK-662) run on the sim clock plus their own phase: asleep / awake never restarts them
      const t = tb.town ? this.simT + tb.town.offset : this.timer[i];
      // idle beats (TASK-515): the step of the cycle picks the pose and a yaw toward the partner
      let beatYaw = 0;
      let beatPose = tb.pose;
      if (tb.beats) {
        const c = t % tb.beats.cycle;
        const st =
          tb.beats.steps.find((o) => c < o.to) ?? tb.beats.steps[tb.beats.steps.length - 1];
        beatPose = st.pose;
        beatYaw = st.yaw ?? 0;
      }
      const pose = rit ? rit.pose : beatPose;
      const ps = POSES[pose];
      want = tb.hd + beatYaw;
      if (tb.town?.route) {
        // the promenade walk: closed form in the clock, heading follows the lane / the stop's gaze
        const p = strollAt(tb.town.route, t, _stroll);
        this.x[i] = p.x;
        this.z[i] = p.z;
        want = p.hd;
        moving = p.moving ? 1 : 0;
      }
      if (tb.pace) {
        // M22 R12: back and forth along the spot's +z axis, a pause at each end (closed form in `t`)
        const P = tb.pace;
        const leg = (2 * P.reach) / P.speed;
        const c =
          (((t + this.phase[i] * 7) % (2 * (leg + P.pause))) + 2 * (leg + P.pause)) %
          (2 * (leg + P.pause));
        let k: number;
        let fwd = true;
        if (c < leg) {
          k = -1 + (2 * c) / leg;
          moving = 1;
        } else if (c < leg + P.pause) k = 1;
        else if (c < 2 * leg + P.pause) {
          k = 1 - (2 * (c - leg - P.pause)) / leg;
          fwd = false;
          moving = 1;
        } else {
          k = -1;
          fwd = false;
        }
        this.x[i] = tb.x + Math.cos(tb.hd) * P.reach * k;
        this.z[i] = tb.z + Math.sin(tb.hd) * P.reach * k;
        want = tb.hd + (fwd ? 0 : Math.PI);
      }
      if (ps) {
        typeTarget = 1;
        poseCode = ps.code;
        lean = ps.lean ?? 0;
        lie = ps.lie ?? 0;
      } else if (pose === 'wave') {
        typeTarget = 1;
        wave = clamp(this.typeAmt[i], 0, 1.15);
      } else if (pose === 'chat' || pose === 'speak') {
        const swap = 1.7 + 0.2 * (tb.group % 3);
        const speaker = pose === 'speak' || (Math.floor(t / swap) + tb.k) % 2 === 0;
        talkSq = this.talkSquash(t, speaker);
        if (speaker) talkWave = this.talkGesture(t, i);
        else talkNod = this.talkNodding(t);
        turn = 8;
      }
      if ((pose === 'stand' || pose === 'gaze' || pose === 'peer') && !moving)
        want += A.scan.yaw * 0.6 * Math.sin(TAU * (A.scan.hz * t + this.phase[i]));
      if (lie > 0) this.restAt(i, tb.x, tb.z, tb.hd);
    }

    // fleet mood (TASK-731): hands still when the turn ended or the work is over; a bot that asks also
    // turns to the camera (the head tip is the gate pose below)
    const mood = this.mood[i];
    if (mood !== 0 && (s === W_WORK || s === W_USE || s === W_PAUSE)) {
      typeTarget = 0;
      if (mood === 2) {
        const c = this.ctx.cameraPos;
        want = Math.atan2(c.z - this.z[i], c.x - this.x[i]);
        turn = V.turnRate;
      }
    }

    // sit / stand easing and the typing spring (substeps keep k = 160 stable at the far-LOD step)
    this.sitAmt[i] += (sitTarget - this.sitAmt[i]) * damp(dt, V.sitLambda);
    if (Math.abs(this.sitAmt[i] - sitTarget) < 1e-3) this.sitAmt[i] = sitTarget;
    if (this.state[i] === W_WORK && this.sitAmt[i] < 0.6) typeTarget = 0;
    const sub = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / sub;
    for (let k = 0; k < sub; k++) {
      this.typeVel[i] +=
        (-V.typeK * (this.typeAmt[i] - typeTarget) - V.typeC * this.typeVel[i]) * h;
      this.typeAmt[i] += this.typeVel[i] * h;
    }
    if (typeTarget === 0 && Math.abs(this.typeAmt[i]) < 5e-3 && Math.abs(this.typeVel[i]) < 5e-2) {
      this.typeAmt[i] = 0;
      this.typeVel[i] = 0;
      this.poseK[i] = 0;
      this.leanV[i] = 0;
    }
    // culture pose latches while its amount springs in and back out (typing reuses the spring)
    if (typeTarget > 0) {
      this.poseK[i] = poseCode;
      this.leanV[i] = lean;
    }
    this.napAmt[i] += (lie - this.napAmt[i]) * damp(dt, NAP.lambda);
    if (Math.abs(this.napAmt[i] - lie) < 1e-3) this.napAmt[i] = lie;

    // feet
    const seated = this.seatOf[i] >= 0 && this.sitAmt[i] > 0;
    const a = this.na[i];
    const b = this.nb[i];
    const held = this.seatOf[i];
    const tbl = this.tab[i];
    if (tbl) {
      this.y[i] = Number.isNaN(tbl.y) ? this.ground(this.x[i], this.z[i]) : tbl.y;
    } else if (held >= 0 && (s === W_ENTER || s === W_EXIT || s === W_WORK || s === W_WAVE)) {
      // at / walking to a desk: on the shell's floor (raised on the stilt lab), ramped at the door
      const seat = this.seats[held];
      const floor = this.floorY(held);
      const hasEx = !Number.isNaN(seat.ex);
      const outside =
        (s === W_ENTER && this.wi[i] === 0) ||
        (s === W_EXIT && this.wi[i] === this.wn[i] - 1 && this.timer[i] >= V.standSeconds);
      if (outside && !Number.isNaN(seat.floor)) {
        const rx = hasEx ? seat.ex : seat.x;
        const rz = hasEx ? seat.ez : seat.z;
        const t = clamp(Math.hypot(this.x[i] - rx, this.z[i] - rz) / V.floorRamp, 0, 1);
        this.y[i] = floor + (this.ground(this.x[i], this.z[i]) - floor) * t;
      } else this.y[i] = floor;
    } else if (s === W_ENTER || s === W_EXIT || s === W_WORK || this.compOf[i] < 0) {
      this.y[i] = this.ground(this.x[i], this.z[i]);
    } else {
      const da = g.deckY[a];
      const db = g.deckY[b];
      if (Number.isNaN(da) && Number.isNaN(db)) this.y[i] = this.ground(this.x[i], this.z[i]);
      else if (Number.isNaN(da) || Number.isNaN(db)) {
        // deck ↔ land edge: on the deck until the ground (sampled here, not lerped between the
        // nodes) rises above it, so feet neither float over convex ground nor sink into a bank
        this.y[i] = Math.max(
          this.nodeY(Number.isNaN(da) ? b : a),
          this.ground(this.x[i], this.z[i]),
        );
      } else {
        const ya = this.nodeY(a);
        const yb = this.nodeY(b);
        this.y[i] = ya + (yb - ya) * (this.elen[i] > 0 ? this.u[i] : 0);
      }
    }
    if (seated) this.y[i] -= this.seats[this.seatOf[i]].sit * this.sitAmt[i];
    this.y[i] += NAP.lift * this.napAmt[i];

    // bot motion (TASK-592): idle beat, gate head-tip, done hop, look-swap squash, all additive on one pose
    const bp = _bp;
    bp.yaw = bp.pitch = bp.roll = bp.y = bp.arm = 0;
    bp.sy = 1;
    const G = BOT_GAIT[this.shown[i].chassis];
    this.stepBeat(i, dt, bp);
    const gateTo = this.shown[i].eyes === 'gate' ? 1 : 0;
    this.gateAmt[i] += (gateTo - this.gateAmt[i]) * damp(dt, BOT_GATE.lambda);
    if (this.doneT[i] >= 0) {
      this.doneT[i] += dt;
      if (!doneHop(this.doneT[i], bp)) this.doneT[i] = -1;
    }
    if (this.swapT[i] >= 0) {
      this.swapT[i] += dt;
      const sw = swapScale(this.swapT[i]);
      if (sw.swapped && !this.swapApplied[i]) {
        this.swapApplied[i] = 1;
        this.applyLook(i);
        this.emitFx(i, 'poof');
      }
      bp.sy *= sw.sy;
      if (sw.done) this.swapT[i] = -1;
    }

    // turn, gait, hop
    this.hd[i] += wrapAngle(want + bp.yaw * m - this.hd[i]) * damp(dt, turn);
    this.yaw[i] = -this.hd[i];
    this.gMove[i] += (moving - this.gMove[i]) * damp(dt, 8);
    const poseWave = wave > 0 ? wave : Math.max(stretch * 0.7, talkWave, bp.arm * m);
    const poseType = this.typeAmt[i] > 1e-3 && wave <= 0 ? this.typeAmt[i] : 0;
    // typing 2 + amount; culture arm poses 4 * code + amount (life-material.ts mode 7)
    const pk = this.poseK[i];
    this.gPose[i] =
      poseWave > 0 ? poseWave : poseType > 0 ? (pk > 0 ? 4 * pk : 2) + clamp(poseType, 0, 1.4) : 0;
    this.gPhase[i] += ((Math.PI * 2) / (2 * G.stepPeriod)) * dt * this.gMove[i];
    const sn = Math.sin(this.gPhase[i]);
    const hop = G.glide ? sn * sn : Math.abs(sn);
    const k = this.gMove[i] * m;
    this.y[i] += G.hop * hop * k + bp.y * m;
    const sq =
      (1 - G.squash * Math.pow(1 - hop, 4) * k + 0.05 * stretch * m + talkSq * m) *
      (1 + (bp.sy - 1) * m);
    this.sy[i] = sq;
    this.sx[i] = this.sz[i] = 1 / Math.sqrt(sq);
    this.roll[i] = G.roll * sn * k + bp.roll * m;
    this.pitch[i] =
      0.14 * stretch * m +
      (bp.pitch + BOT_GATE.lookPitch * this.gateAmt[i] - G.lean * this.gMove[i]) * m +
      talkNod * m +
      this.leanV[i] * clamp(this.typeAmt[i], 0, 1) +
      NAP.pitch * this.napAmt[i];
    this.setGait(i);
  }

  /** Lying on a hammock / roof: the feet pivot slides ahead along the heading so the body rests on the spot. */
  private restAt(i: number, x: number, z: number, hd: number): void {
    const a = this.napAmt[i] * NAP.shift;
    this.x[i] = x + Math.cos(hd) * a;
    this.z[i] = z + Math.sin(hd) * a;
  }

  /** End of the ENTER / EXIT waypoints. */
  private finishLeg(i: number, s: number): void {
    const V = WORKERS;
    if (s === W_ENTER) {
      this.state[i] = W_WORK;
      this.timer[i] = 0;
      this.dur[i] = this.byGoal[i]
        ? this.range(i, ACTIVITY.desk[0], ACTIVITY.desk[1])
        : this.range(i, V.desk[0], V.desk[1]);
      this.stretchIn[i] = this.range(i, V.stretch[0], V.stretch[1]);
      this.stretchT[i] = -1;
      return;
    }
    // back at the door: free the seat and rejoin the graph / loop
    const k = this.seatOf[i];
    const seat = this.seats[k];
    this.seatOwner[k] = -1;
    this.seatOf[i] = -1;
    this.sitAmt[i] = 0;
    this.state[i] = W_PAUSE;
    this.timer[i] = 0;
    if (this.compOf[i] >= 0) {
      this.na[i] = this.nb[i] = seat.node;
      this.u[i] = 0;
      this.elen[i] = 0;
    } else {
      const at = this.anchors[this.islandOf[i]].findIndex((a) => a.lot === seat.lot);
      if (at >= 0) this.anchorAt[i] = at;
    }
    this.dur[i] = this.pauseFor(i);
    this.look[i] = this.hd[i];
  }

  // =========================================================================
  // Living close-up (M14c, TASK-383): itinerary, stops, chat, focus.

  private setItem(i: number, want: number): void {
    this.dayItem[i] = want;
    // Q17 lantern bots: at night the theme's night item replaces the step's (TASK-480)
    const code =
      this.roleCode[i] ||
      (this.nightOn && NIGHT_CODE[this.themeOf[i]] ? NIGHT_CODE[this.themeOf[i]] : want);
    if (this.item[i] === code) return;
    this.item[i] = code;
    this.writeSeed(i);
  }

  /** `aSeed` of bot `i`: accessory + item + head / eyes code (bot-code.ts) + its phase. */
  private writeSeed(i: number): void {
    const l = this.shown[i];
    this.seedArr[i] =
      encodeBotCode({
        acc: this.accOf[i],
        item: this.item[i],
        head: headIndex(l.head),
        eyes: eyesIndex(l.eyes),
      }) + Math.min(this.phase[i], 0.999);
  }

  /** Team tint + the look's shade step into the slot tint. */
  private paint(i: number): void {
    const c = _tint.setRGB(this.tint[i * 3], this.tint[i * 3 + 1], this.tint[i * 3 + 2]);
    const step = BOT_SHADE_L[this.shown[i].shade];
    if (step !== 0) {
      c.getHSL(_hsl);
      c.setHSL(_hsl.h, _hsl.s, clamp(_hsl.l + step, 0, 1));
    }
    this.tintShown[i * 3] = c.r;
    this.tintShown[i * 3 + 1] = c.g;
    this.tintShown[i * 3 + 2] = c.b;
  }

  /** The `aSeed` value of bot `i` (accessory + item + look code + phase, bot-code.ts). */
  seedOf(i: number): number {
    return this.seedArr[i];
  }

  /** Tint bot `i` is drawn with (team tint + shade step). */
  tintOf(i: number, out: THREE.Color): THREE.Color {
    return out.setRGB(this.tintShown[i * 3], this.tintShown[i * 3 + 1], this.tintShown[i * 3 + 2]);
  }

  /** Mesh index (chassis) bot `i` is drawn in. */
  chassisOf(i: number): number {
    return chassisIndex(this.shown[i].chassis);
  }

  /** The look bot `i` shows right now (tests, hover tip). */
  lookOf(i: number): BotLook {
    return this.shown[i];
  }

  /**
   * Ask for a fleet look (null = back to the resident one). Eyes follow at once; chassis, head, shade and
   * the role item swap when the bot is at rest (seated, paused, at a stop), never mid-walk.
   */
  setLook(i: number, look: BotLook | null): void {
    if (!(i >= 0 && i < this.capacity)) return;
    this.asked[i] = look;
    this.lookPending.add(i);
  }

  private static atRest(state: number): boolean {
    return (
      state !== W_WALK &&
      state !== W_LOOP &&
      state !== W_LEG &&
      state !== W_BACK &&
      state !== W_ENTER &&
      state !== W_EXIT
    );
  }

  /** Copy the wanted chassis / head / shade / item into the shown look (the swap instant). */
  private applyLook(i: number): void {
    const want = this.asked[i] ?? this.resident[i];
    const cur = this.shown[i];
    cur.chassis = want.chassis;
    cur.head = want.head;
    cur.shade = want.shade;
    cur.item = want.item;
    cur.role = want.role;
    this.paint(i);
    this.roleCode[i] = this.asked[i] ? ROLE_ITEM_CODE[want.item] : 0;
    this.setItem(i, this.dayItem[i]);
    this.writeSeed(i);
  }

  /** Queue an effect for the bot-fx system (nothing is stored while no system listens). */
  private emitFx(i: number, kind: BotFxEvent['kind']): void {
    if (!this.fxOn) return;
    this.fx.push({
      kind,
      x: this.x[i],
      y: this.y[i],
      z: this.z[i],
      h: 1.1 * this.scale[i],
      ms: this.motionScale,
    });
  }

  private syncLooks(): void {
    for (const i of this.lookPending) {
      const want = this.asked[i] ?? this.resident[i];
      const cur = this.shown[i];
      let dirty = false;
      if (cur.eyes !== want.eyes) {
        cur.eyes = want.eyes;
        dirty = true;
        // a finished session: one hop and sparkles (hidden bots skip the show)
        if (want.eyes === 'done' && this.active[i] && this.vis[i] === 1) {
          this.doneT[i] = 0;
          this.emitFx(i, 'done');
        }
      }
      const same =
        cur.chassis === want.chassis &&
        cur.head === want.head &&
        cur.shade === want.shade &&
        cur.item === want.item;
      if (!same && this.swapT[i] < 0 && Workers.atRest(this.state[i])) {
        if (!this.active[i] || this.vis[i] !== 1 || this.motionScale < 1) this.applyLook(i);
        else {
          // squash, swap under a poof, pop back (advanced by stepAgent)
          this.swapT[i] = 0;
          this.swapApplied[i] = 0;
        }
      }
      if (dirty) this.writeSeed(i);
      if (
        cur.chassis === want.chassis &&
        cur.head === want.head &&
        cur.shade === want.shade &&
        cur.item === want.item &&
        cur.eyes === want.eyes &&
        this.swapT[i] < 0
      )
        this.lookPending.delete(i);
    }
  }

  /**
   * Idle beats (stretch, look around, foot tap, wrist check) on a hash(id) schedule, written into `bp`.
   * They run at a node pause (room for the whole beat left) and the head-turn one also at a desk.
   */
  private stepBeat(i: number, dt: number, bp: BotPose): void {
    const s = this.state[i];
    const B = BOT_BEAT;
    const room =
      s === W_PAUSE
        ? this.dur[i] - this.timer[i]
        : s === W_WORK && this.sitAmt[i] > 0.95 && this.stretchT[i] < 0
          ? 1e9
          : -1;
    if (this.beatId[i] >= 0) {
      const beat = BOT_BEATS[this.beatId[i]];
      this.beatT[i] += dt;
      const u = this.beatT[i] / B.len[beat];
      if (u < 1 && room >= 0) {
        beatPose(beat, u, bp);
        return;
      }
      this.beatId[i] = -1;
      this.beatIn[i] = B.every[0] + (B.every[1] - B.every[0]) * this.beatRoll(i);
      return;
    }
    if (room < 0 || this.tab[i]) return;
    this.beatIn[i] -= dt;
    if (this.beatIn[i] > 0) return;
    const k = Math.floor(this.beatRoll(i) * BOT_BEATS.length) % BOT_BEATS.length;
    const beat = BOT_BEATS[k];
    // seated: only the head-turn; at a pause the whole beat must fit before the bot walks on
    if (s === W_WORK ? beat !== 'look' : room < B.len[beat] + 0.3) {
      this.beatIn[i] = 1.5;
      return;
    }
    this.beatId[i] = k;
    this.beatT[i] = 0;
  }

  private beatRoll(i: number): number {
    return unitHash(this.seed ^ BEAT_SALT, i, ++this.beatN[i]);
  }

  override update(alpha: number): void {
    const night = (SHARED.uNight.value as number) >= NIGHT_ITEMS.from;
    if (night !== this.nightOn) {
      this.nightOn = night;
      for (let i = 0; i < this.item.length; i++)
        if (NIGHT_CODE[this.themeOf[i]]) this.setItem(i, this.dayItem[i]);
    }
    this.syncLooks();
    super.update(alpha);
  }

  protected override matrixOut(): Float32Array {
    return this.slotMat;
  }

  /** Deal the slot-indexed matrices, seeds, gait and tint out to the chassis meshes (compact, active bots only). */
  protected override finishUpdate(_top: number): void {
    const counts = [0, 0, 0];
    const mat = this.slotMat;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i] || !this.drawn(i)) continue;
      const c = chassisIndex(this.shown[i].chassis);
      const k = counts[c]++;
      const m = this.chassisMeshes[c];
      const ma = m.instanceMatrix.array as Float32Array;
      for (let j = 0; j < 16; j++) ma[k * 16 + j] = mat[i * 16 + j];
      this.seedAttrs[c].array[k] = this.seedArr[i];
      const ga = this.gaitAttrs[c].array;
      ga[k * 3] = this.gait[i * 3];
      ga[k * 3 + 1] = this.gait[i * 3 + 1];
      ga[k * 3 + 2] = this.gait[i * 3 + 2];
      const ca = m.instanceColor!.array;
      ca[k * 3] = this.tintShown[i * 3];
      ca[k * 3 + 1] = this.tintShown[i * 3 + 1];
      ca[k * 3 + 2] = this.tintShown[i * 3 + 2];
    }
    this.chassisMeshes.forEach((m, c) => {
      const n = counts[c];
      m.count = n;
      m.visible = n > 0;
      if (n === 0) return;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
      this.seedAttrs[c].needsUpdate = true;
      this.gaitAttrs[c].needsUpdate = true;
      m.computeBoundingSphere();
    });
  }

  // ---- fleet binding (TASK-564)

  /** Always-on workers of a department (THEME_IDS index), in slot order. */
  residentsOf(theme: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.residents; i++) if (this.themeOf[i] === theme) out.push(i);
    for (const i of this.extraIdx) if (this.themeOf[i] === theme) out.push(i);
    return out;
  }

  /** Hold worker `i` at a desk with the island's beacon over its head until `unpin`. */
  pin(i: number): void {
    this.beacon[i] = 1;
    this.pinsChanged = true;
    this.leave[i] =
      this.state[i] === W_WORK && FLEET_BOTS.openDesks[THEME_ORDER[this.themeOf[i]]] ? 1 : 0;
    if (this.leave[i]) this.dur[i] = 0;
  }

  /** Back to the normal routine: the bot finishes its stretch beat, stands up and carries on. */
  unpin(i: number): void {
    this.beacon[i] = 0;
    this.mood[i] = 0;
    this.wantSeat[i] = -1;
  }

  setMood(i: number, mood: 'work' | 'rest' | 'ask'): void {
    if (i >= 0 && i < this.capacity) this.mood[i] = mood === 'ask' ? 2 : mood === 'rest' ? 1 : 0;
  }

  /**
   * At a pause: walk to an open-air desk of the island when it has one (it reads from outside), else
   * to the nearest free typing desk indoors (any desk when none types).
   */
  private seekDesk(i: number): boolean {
    if (this.seatOf[i] >= 0 && this.state[i] !== W_PAUSE) return false;
    this.leave[i] = 0;
    const open = FLEET_BOTS.openDesks[THEME_ORDER[this.themeOf[i]]];
    if (open && this.tryGoal(i, { goal: { kind: 'spot', defs: open } })) return true;
    const free = this.seatsOfIsland[this.islandOf[i]].filter(
      (k) => this.seatOwner[k] < 0 && !this.hiddenLots.has(this.seats[k].lot),
    );
    if (free.length === 0) return false;
    const typing = free.filter((k) => (WORKERS.typeAmount[this.seats[k].pose] ?? 0) > 0);
    const pool = typing.length > 0 ? typing : free;
    let best = pool[0];
    let bd = Infinity;
    for (const k of pool) {
      const d = Math.hypot(this.seats[k].x - this.x[i], this.seats[k].z - this.z[i]);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    if (this.compOf[i] < 0) {
      this.beginEnter(i, best);
      return true;
    }
    this.wantSeat[i] = best;
    return this.routeTo(i, this.seats[best].node, G_SEAT, -1, this.seats[best].lot);
  }

  private releaseGoal(i: number): void {
    const st = this.gStop[i];
    if (st >= 0 && this.stopOwner[st] === i) this.stopOwner[st] = -1;
    this.gKind[i] = G_NONE;
    this.gStop[i] = -1;
    this.gLot[i] = -1;
  }

  /** Free stop of a spot / queue goal (queue: the lowest free slot of a random line), or −1. */
  private pickStop(i: number, goal: ItineraryStep['goal'], check: boolean): number {
    const isl = this.islandOf[i];
    const c = this.compOf[i];
    const cands: number[] = [];
    if (goal.kind === 'spot') {
      for (const d of goal.defs)
        for (const k of this.stopsBy.get(`${isl}|${d}`) ?? []) {
          const st = this.stops[k];
          if (this.stopOwner[k] >= 0 || st.comp !== c) continue;
          if (
            c < 0 &&
            check &&
            !lineOk((x, z) => this.stopMaskFn(x, z, st.tag), this.x[i], this.z[i], st.x, st.z)
          )
            continue;
          cands.push(k);
        }
    } else if (goal.kind === 'queue') {
      for (const k of this.stopsBy.get(`${isl}|${goal.def}`) ?? []) {
        const st = this.stops[k];
        if (st.slot !== 0 || st.comp !== c) continue;
        for (let q = 0; q < ACTIVITY.queue.length; q++) {
          const at = k + q;
          if (at >= this.stops.length || this.stops[at].head !== k) break;
          if (this.stopOwner[at] < 0) {
            cands.push(at);
            break;
          }
        }
      }
    }
    if (cands.length === 0) return -1;
    return check
      ? this.nearest(i, cands, (k) => this.stops[k])
      : cands[Math.floor(this.draw(i) * cands.length) % cands.length];
  }

  /** One of the (up to) three candidates nearest to worker `i`: errands stay local, not cross-island. */
  private nearest(i: number, cands: number[], at: (k: number) => { x: number; z: number }): number {
    if (cands.length <= 1) return cands[0];
    const x = this.x[i];
    const z = this.z[i];
    const scored = cands
      .map((k) => ({ k, d: Math.hypot(at(k).x - x, at(k).z - z) }))
      .sort((a, b) => a.d - b.d || a.k - b.k);
    const n = Math.min(3, scored.length);
    return scored[Math.floor(this.draw(i) * n) % n].k;
  }

  /**
   * Waiting slot on a dock chain: the end node (the boarding spot) first, then the chain nodes
   * back along the pier, `WORKERS.dockSlotGap` u apart; the lowest slot nobody else claimed, so
   * bots never stack on one deck node. The chain is the run of consecutive node ids the land
   * graph builds behind a dock end (land-world.ts); a node off that line is never taken.
   */
  private dockSlot(i: number, end: number): number {
    const g = this.graph;
    const every = Math.max(1, Math.round(WORKERS.dockSlotGap));
    for (let s = 0; s < WORKERS.dockSlots; s++) {
      const k = end - s * every;
      if (k < 0) break;
      if (s > 0 && Math.hypot(g.x[k] - g.x[end], g.z[k] - g.z[end]) < s * every * 0.9) break;
      let taken = false;
      for (let j = 0; j < this.dockAt.length; j++) {
        if (j !== i && this.dockAt[j] === k) {
          taken = true;
          break;
        }
      }
      if (!taken) {
        this.dockAt[i] = k;
        return k;
      }
    }
    this.dockAt[i] = end;
    return end;
  }

  /** Walk to graph node `to` (or just pause when already there) and remember the errand. */
  private routeTo(i: number, to: number, kind: number, stop: number, lot: number): boolean {
    const here = this.na[i];
    if (to !== here) {
      const r = walkRoute(this.graph, here, to);
      if (!r || r.length < 2) return false;
      this.routes[i] = r;
      this.ridx[i] = 1;
      this.nb[i] = r[1];
      this.u[i] = 0;
      this.elen[i] = Math.hypot(
        this.graph.x[r[1]] - this.graph.x[here],
        this.graph.z[r[1]] - this.graph.z[here],
      );
      this.state[i] = W_WALK;
    } else {
      this.state[i] = W_PAUSE;
      this.dur[i] = this.range(i, 0.1, 0.3);
    }
    this.timer[i] = 0;
    this.gKind[i] = kind;
    this.gStop[i] = stop;
    this.gLot[i] = lot;
    if (stop >= 0) this.stopOwner[stop] = i;
    return true;
  }

  private tryGoal(i: number, step: ItineraryStep): boolean {
    const goal = step.goal;
    const c = this.compOf[i];
    const isl = this.islandOf[i];
    if (goal.kind === 'dock') {
      if (c < 0) return false;
      const all = this.nodes.docks[c];
      const docks = this.hiddenEnds.size ? all.filter((k) => !this.hiddenEnds.has(k)) : all;
      if (docks.length === 0) return false;
      this.dockAt[i] = -1;
      const to = this.dockSlot(i, docks[Math.floor(this.draw(i) * docks.length) % docks.length]);
      return to !== this.na[i] && this.routeTo(i, to, G_DOCK, -1, -1);
    }
    if (goal.kind === 'hub') {
      const to = c < 0 ? -1 : this.hubNode[isl];
      return to >= 0 && this.routeTo(i, to, G_HUB, -1, -1);
    }
    if (goal.kind === 'seat') {
      if (c < 0) return false;
      const lots: number[] = [];
      for (const d of goal.defs)
        for (const lot of this.lotsBy.get(`${isl}|${d}`) ?? []) {
          const list = this.lotSeats.get(lot) as number[];
          const node = this.seats[list[0]].node;
          if (this.hiddenLots.has(lot) || node < 0 || this.graph.comp[node] !== c) continue;
          if (list.some((k) => this.seatOwner[k] < 0)) lots.push(lot);
        }
      if (lots.length === 0) return false;
      const lot = this.nearest(i, lots, (l) => this.ctx.world.lots[l]);
      const node = this.seats[(this.lotSeats.get(lot) as number[])[0]].node;
      return this.routeTo(i, node, G_SEAT, -1, lot);
    }
    const k = this.pickStop(i, goal, true);
    if (k < 0) return false;
    const queue = this.stops[k].slot >= 0;
    if (c < 0) {
      // outpost: straight line from where we stand
      this.stopOwner[k] = i;
      this.gKind[i] = G_SPOT;
      this.gStop[i] = k;
      this.beginLeg(i, this.stops[k].x, this.stops[k].z);
      return true;
    }
    return this.routeTo(i, this.stops[k].node, queue ? G_QUEUE : G_SPOT, k, -1);
  }

  /** Next itinerary step the island can serve; the carried item follows the step. */
  private planGoal(i: number, preferItem = false): boolean {
    const steps = this.itins[this.themeOf[i]];
    const n = steps.length;
    for (let k = 0; k < (preferItem ? 2 * n : n); k++) {
      const si = (this.gStep[i] + k) % n;
      // first sweep: only steps that carry something (a walker that starts with a laptop / clipboard)
      if (preferItem && k < n && !steps[si].item) continue;
      if (!this.tryGoal(i, steps[si])) continue;
      this.gStep[i] = (si + 1) % n;
      const it = steps[si].item;
      this.setItem(i, it ? ITEM_CODE[it] : 0);
      return true;
    }
    return false;
  }

  /** At the goal's node after the arrival pause: go in, walk to the stop, take a hub ring spot. */
  private startGoal(i: number): boolean {
    const gk = this.gKind[i];
    if (gk === G_SEAT) {
      const list = this.lotSeats.get(this.gLot[i]);
      const want = this.wantSeat[i];
      this.wantSeat[i] = -1;
      const k = want >= 0 && this.seatOwner[want] < 0 ? want : this.freeSeat(i, list);
      this.releaseGoal(i);
      if (k < 0) return false;
      this.byGoal[i] = 1;
      this.beginEnter(i, k);
      return true;
    }
    if (gk === G_SPOT || gk === G_QUEUE) {
      const st = this.stops[this.gStop[i]];
      this.beginLeg(i, st.x, st.z);
      return true;
    }
    if (gk === G_HUB) {
      const node = this.na[i];
      const hx = this.graph.x[node];
      const hz = this.graph.z[node];
      const a = (this.phase[i] * 7 + this.draw(i)) * TAU;
      let tx = hx + Math.cos(a) * ACTIVITY.ring;
      let tz = hz + Math.sin(a) * ACTIVITY.ring;
      if (!this.mask(tx, tz) || !lineOk(this.mask, hx, hz, tx, tz)) {
        tx = hx;
        tz = hz;
      }
      this.look[i] = Math.atan2(hz - tz, hx - tx);
      this.beginLeg(i, tx, tz);
      return true;
    }
    this.releaseGoal(i);
    return false;
  }

  private beginLeg(i: number, x: number, z: number): void {
    this.wx[i * WP] = x;
    this.wz[i * WP] = z;
    if (this.compOf[i] >= 0) {
      const n = this.na[i];
      this.bx[i] = this.graph.x[n];
      this.bz[i] = this.graph.z[n];
      this.nb[i] = n;
      this.u[i] = 0;
      this.elen[i] = 0;
    } else {
      this.bx[i] = this.x[i];
      this.bz[i] = this.z[i];
    }
    this.state[i] = W_LEG;
    this.timer[i] = 0;
  }

  private arriveStop(i: number): void {
    this.state[i] = W_USE;
    this.timer[i] = 0;
    this.phaseUse[i] = 0;
    this.useMove[i] = 0;
    if (this.gKind[i] === G_HUB) {
      this.dur[i] = this.range(i, ACTIVITY.loiter[0], ACTIVITY.loiter[1]);
      this.tryChat(i);
      return;
    }
    const st = this.stops[this.gStop[i]];
    if (st.slot >= 0) {
      if (st.slot === 0) this.startOrder(i);
    } else {
      const [lo, hi] = ACTIVITY.use[st.pose] ?? ACTIVITY.use.stand;
      this.dur[i] = this.range(i, lo, hi);
      // the gathering places (gather ring, lecture steps, coffee cart): linger and talk
      if (this.chatHubs.has(st.def)) this.tryChat(i);
    }
  }

  /** Is `j` standing at one of the culture gathering places? */
  private atChatHub(j: number): boolean {
    const k = this.gStop[j];
    return this.gKind[j] === G_SPOT && k >= 0 && this.chatHubs.has(this.stops[k].def);
  }

  private startOrder(i: number): void {
    this.phaseUse[i] = 1;
    this.timer[i] = 0;
    this.dur[i] = this.range(i, ACTIVITY.order[0], ACTIVITY.order[1]);
  }

  /** Queue behaviour: shuffle forward when the slot ahead frees, order at the front. Returns 1 while moving. */
  private stepQueue(i: number, st: Stop, dt: number): number {
    if (this.useMove[i]) {
      const dx = st.x - this.x[i];
      const dz = st.z - this.z[i];
      const dist = Math.hypot(dx, dz);
      const step = 0.8 * dt;
      if (step >= dist) {
        this.x[i] = st.x;
        this.z[i] = st.z;
        this.useMove[i] = 0;
        if (st.slot === 0) this.startOrder(i);
      } else {
        this.x[i] += (dx / dist) * step;
        this.z[i] += (dz / dist) * step;
      }
      return 1;
    }
    if (this.phaseUse[i] === 0) {
      const k = this.gStop[i];
      if (st.slot > 0 && this.stopOwner[k - 1] < 0) {
        this.stopOwner[k] = -1;
        this.stopOwner[k - 1] = i;
        this.gStop[i] = k - 1;
        this.useMove[i] = 1;
      } else if (this.timer[i] > 45) this.beginBack(i);
    } else if (this.timer[i] >= this.dur[i]) this.beginBack(i);
    return 0;
  }

  /** Who a queue member talks to: 0 none, 1 listener, 2 speaker (pairs of slots 1-2, 3-4 ...). */
  private queueTalk(i: number, st: Stop): number {
    if (st.slot < 1 || this.useMove[i] || this.phaseUse[i] !== 0) return 0;
    const q = st.slot % 2 === 1 ? st.slot + 1 : st.slot - 1;
    const at = st.head + q;
    if (at >= this.stops.length || this.stops[at].head !== st.head) return 0;
    const j = this.stopOwner[at];
    if (j < 0 || this.state[j] !== W_USE || this.useMove[j] || this.phaseUse[j] !== 0) return 0;
    const pair = (Math.min(st.slot, q) - 1) >> 1;
    const win = Math.floor((this.simT + 5 * unitHash(this.seed, st.head, pair)) / 3.1);
    if (unitHash(this.seed ^ 0x5a17, st.head * 7 + pair, win) > 0.62) return 0;
    const speaker = (Math.floor(this.simT / 1.6) + st.slot) % 2 === 0;
    return speaker ? 2 : 1;
  }

  /** Heading of a queue member: to the kiosk, or to the neighbour it is chatting with. */
  private queueFacing(i: number, st: Stop, front: number): number {
    if (this.queueTalk(i, st) > 0) {
      const q = st.slot % 2 === 1 ? st.slot + 1 : st.slot - 1;
      const o = this.stops[st.head + q];
      return Math.atan2(o.z - this.z[i], o.x - this.x[i]);
    }
    return front;
  }

  private talkSquash(t: number, speaker: boolean): number {
    const B = ACTIVITY.chat.bob;
    return speaker ? -B.squash * Math.abs(Math.sin(Math.PI * B.hz * t)) : 0;
  }

  private talkGesture(t: number, i: number): number {
    return ACTIVITY.chat.gesture * Math.max(0, Math.sin(TAU * (0.55 * t + this.phase[i])));
  }

  private talkNodding(t: number): number {
    const N = ACTIVITY.chat.nod;
    return N.pitch * Math.sin(TAU * N.hz * t);
  }

  private beginBack(i: number): void {
    this.releaseGoal(i);
    this.state[i] = W_BACK;
    this.timer[i] = 0;
    this.useMove[i] = 0;
  }

  private arriveBack(i: number): void {
    this.state[i] = W_PAUSE;
    this.timer[i] = 0;
    this.dur[i] = this.range(i, 0.3, 0.9);
    this.look[i] = this.hd[i];
    if (this.compOf[i] >= 0) this.nb[i] = this.na[i];
  }

  /** Can `j` be pulled into a chat started by `i` right now? */
  private chatty(i: number, j: number): boolean {
    if (j === i || !this.active[j] || this.vis[j] !== 1 || this.islandOf[j] !== this.islandOf[i])
      return false;
    if (this.partner[j] >= 0 || this.chatCool[j] > 0) return false;
    const s = this.state[j];
    const gk = this.gKind[j];
    const free =
      (s === W_PAUSE && this.timer[j] < this.dur[j] - 0.8 && (gk === G_NONE || gk === G_DOCK)) ||
      (s === W_USE && (gk === G_HUB || this.atChatHub(j)));
    if (!free) return false;
    if (this.compOf[j] >= 0 && !Number.isNaN(this.graph.deckY[this.na[j]])) return false;
    return Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]) < ACTIVITY.chat.range;
  }

  /** `i` just stopped: if a mate nearby is idle too, the two walk up to each other and talk. */
  private tryChat(i: number): void {
    if (this.chatCool[i] > 0 || this.partner[i] >= 0) return;
    if (this.compOf[i] >= 0 && !Number.isNaN(this.graph.deckY[this.na[i]])) return;
    if (this.draw(i) >= ACTIVITY.chat.chance) return;
    for (let j = 0; j < this.capacity; j++) {
      if (!this.chatty(i, j)) continue;
      this.beginChat(i, j);
      return;
    }
  }

  private beginChat(a: number, b: number): void {
    const C = ACTIVITY.chat;
    const len = this.range(a, C.seconds[0], C.seconds[1]);
    const swap = this.range(a, C.swap[0], C.swap[1]);
    for (const [me, other] of [
      [a, b],
      [b, a],
    ]) {
      this.partner[me] = other;
      this.state[me] = W_CHAT;
      this.timer[me] = 0;
      this.chatLen[me] = len;
      this.chatSwap[me] = swap;
      if (this.compOf[me] >= 0) {
        this.bx[me] = this.graph.x[this.na[me]];
        this.bz[me] = this.graph.z[this.na[me]];
      } else {
        this.bx[me] = this.x[me];
        this.bz[me] = this.z[me];
      }
      this.releaseGoal(me);
    }
  }

  private endChat(i: number): void {
    this.partner[i] = -1;
    this.chatCool[i] = this.range(i, ACTIVITY.chat.cooldown[0], ACTIVITY.chat.cooldown[1]);
    this.state[i] = W_BACK;
    this.timer[i] = 0;
  }

  // ---- focus: wake the ambient slots of the island the camera looks at

  private islDist: Float32Array = new Float32Array(0);

  /** Island hosting workers nearest the orbit target (hysteresis), re-evaluated every few steps. */
  private updateFocus(): void {
    const F = ACTIVITY.focus;
    if (this.tier < F.minTier) return;
    if (this.step !== 1 && this.step % F.every !== 0) return;
    const c = this.ctx.focusPos;
    const ni = this.hubX.length;
    const dist = new Float32Array(ni).fill(Infinity);
    for (let i = 0; i < this.capacity; i++) {
      const k = this.islandOf[i];
      if (dist[k] !== Infinity) continue;
      dist[k] = Math.hypot(
        c.x - this.hubX[k],
        c.y - this.ctx.h(this.hubX[k], this.hubZ[k]),
        c.z - this.hubZ[k],
      );
    }
    let best = -1;
    let bd: number = F.radius;
    for (let k = 0; k < ni; k++)
      if (dist[k] < bd) {
        bd = dist[k];
        best = k;
      }
    const cur = this.focus;
    if (cur >= 0 && best !== cur && dist[cur] <= F.radius && bd > dist[cur] * F.switchRatio)
      best = cur;
    this.islDist = dist;
    let changed = best !== cur || this.step === 1 || this.pinsChanged;
    this.pinsChanged = false;
    if (this.townAt.length > 0 || this.lunaAt) {
      const sig = this.updateTown();
      if (sig !== this.townSig) {
        this.townSig = sig;
        changed = true;
      }
    }
    if (changed) {
      this.focus = best;
      this.rebalance();
    }
  }

  /**
   * The marina town (TASK-662): near the camera focus, which of its bots are on shift now. Returns a
   * bit signature (near, then one bit per slot) so `rebalance` runs only when it changes.
   */
  private updateTown(): number {
    const c = this.ctx.focusPos;
    const within = (at: { x: number; y: number; z: number }, r: number): boolean =>
      Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) < r;
    const rTown = this.townNear ? MARINA_LIFE.sleep : MARINA_LIFE.wake;
    this.townNear = this.townAt.some((q) => within(q, rTown));
    if (this.lunaAt && within(this.lunaAt, this.lunaNear ? LUNA_LIFE.sleep : LUNA_LIFE.wake))
      this.lunaNear = true;
    else this.lunaNear = false;
    const hour = this.ctx.hour();
    let sig = (this.townNear ? 1 : 0) + (this.lunaNear ? 2 : 0);
    this.townIdx.forEach((i, k) => {
      const tb = this.tab[i] as TableauBot;
      const here = tb.site === 'luna' ? this.lunaNear : this.townNear;
      const on = here && onShift(tb.town!.shift, hour) ? 1 : 0;
      this.townOn[k] = on;
      sig = sig * 2 + on;
    });
    return sig;
  }

  /**
   * Awake workers never exceed the resident count (= LIFE_PLAN.workers): the focused island gets all
   * its slots first, then the nearest islands' residents fill what is left.
   */
  private rebalance(): void {
    const n = this.capacity;
    const R = this.residents;
    const want = new Uint8Array(n);
    let used = 0;
    // bots that hold a fleet session stay up wherever the camera looks
    for (let i = 0; i < R; i++)
      if (this.beacon[i]) {
        want[i] = 1;
        used++;
      }
    // Research's own bot (TASK-573): up with a session or on its island, inside the pool (budget)
    for (const i of this.extraIdx)
      if (this.beacon[i] || this.islandOf[i] === this.focus) {
        want[i] = 1;
        used++;
      }
    // the harbour town first while the camera is at the quay (they take pool slots: the agent count holds)
    this.townIdx.forEach((i, k) => {
      const reserve = this.tab[i]?.site === 'luna' ? LUNA_LIFE.reserve : MARINA_LIFE.reserve;
      if (this.townOn[k] && used < R - reserve) {
        want[i] = 1;
        used++;
      }
    });
    if (this.focus >= 0)
      for (let i = 0; i < n && used < R; i++)
        if (this.islandOf[i] === this.focus && !this.isTown[i] && !want[i]) {
          want[i] = 1;
          used++;
        }
    const order = Array.from(this.islDist.keys())
      .filter((k) => this.islDist[k] !== Infinity)
      .sort((a, b) => this.islDist[a] - this.islDist[b] || a - b);
    for (const k of order)
      for (let i = 0; i < R && used < R; i++)
        if (this.islandOf[i] === k && !want[i]) {
          want[i] = 1;
          used++;
        }
    for (let i = 0; i < n; i++) {
      const awake = this.spawned[i] === 1;
      if (want[i] && !awake) this.wake(i);
      else if (!want[i] && awake) this.sleep(i);
    }
  }

  private wake(i: number): void {
    this.place(i);
    if (!this.armed) return;
    this.active[i] = 1; // simulates now; `beginStep` shows it once the camera is within its reveal distance
    if (this.vis[i] === 0) this.scale[i] = 0;
    this.snap(i);
  }

  private sleep(i: number): void {
    const p = this.partner[i];
    if (p >= 0 && this.partner[p] === i) this.partner[p] = -1;
    this.partner[i] = -1;
    this.releaseGoal(i);
    const k = this.seatOf[i];
    if (k >= 0) {
      this.seatOwner[k] = -1;
      this.seatOf[i] = -1;
    }
    this.setItem(i, 0);
    this.sitAmt[i] = 0;
    this.state[i] = W_PAUSE;
    this.timer[i] = 0;
    this.dur[i] = 1e9;
    this.spawned[i] = 0;
    if (this.vis[i] === 1 && this.step > 1) {
      this.vis[i] = 2;
      this.leaveT[i] = this.simT;
    } else {
      this.vis[i] = 0;
      this.active[i] = 0;
      this.scale[i] = 0;
    }
  }

  /** Sit worker `i` at seat `k` right now (spawn, wake). */
  private seatNow(i: number, k: number): void {
    const seat = this.seats[k];
    this.seatOf[i] = k;
    this.seatOwner[k] = i;
    this.na[i] = this.nb[i] = Math.max(0, seat.node);
    if (this.compOf[i] < 0) {
      const at = this.anchors[this.islandOf[i]].findIndex((a) => a.lot === seat.lot);
      this.anchorAt[i] = Math.max(0, at);
    }
    this.x[i] = seat.x;
    this.z[i] = seat.z;
    this.hd[i] = seat.hd;
    this.sitAmt[i] = 1;
    this.typeAmt[i] = WORKERS.typeAmount[seat.pose] ?? 0;
    this.state[i] = W_WORK;
    this.timer[i] = 0;
    this.stretchIn[i] = this.range(i, WORKERS.stretch[0], WORKERS.stretch[1]);
    this.stretchT[i] = -1;
    this.y[i] = this.floorY(k) - seat.sit;
  }

  /** (Re)place a slot that wakes: seated, busy at a stop, or walking an errand; hashed per bot. */
  /** A tableau bot (a story spot's person): fixed at its spot, posed, never leaves. */
  private placeTableau(i: number, t: TableauBot): void {
    this.spawned[i] = 1;
    this.releaseGoal(i);
    this.setItem(i, t.item ? ITEM_CODE[t.item] : 0);
    this.partner[i] = -1;
    this.chatCool[i] = 1e9;
    this.cool[i] = this.range(i, 0, WORKERS.wave.cooldown[1]);
    this.seatOf[i] = -1;
    this.sitAmt[i] = this.typeAmt[i] = this.typeVel[i] = 0;
    this.stretchT[i] = -1;
    this.byGoal[i] = 1;
    this.useMove[i] = this.phaseUse[i] = 0;
    this.gMove[i] = 0;
    this.poseK[i] = 0;
    this.leanV[i] = 0;
    this.napAmt[i] = POSES[t.pose]?.lie ? 1 : 0;
    this.x[i] = t.x;
    this.z[i] = t.z;
    this.hd[i] = t.hd;
    this.y[i] = Number.isNaN(t.y) ? this.ground(t.x, t.z) : t.y;
    this.yaw[i] = -this.hd[i];
    this.look[i] = this.hd[i];
    this.state[i] = W_TABLEAU;
    this.timer[i] = this.draw(i) * 2;
    this.dur[i] = 1e9;
    this.gPose[i] = 0;
    this.setGait(i);
  }

  private place(i: number): void {
    const tb = this.tab[i];
    if (tb) {
      this.placeTableau(i, tb);
      return;
    }
    const isl = this.islandOf[i];
    const c = this.compOf[i];
    this.spawned[i] = 1;
    this.releaseGoal(i);
    this.setItem(i, 0);
    this.partner[i] = -1;
    this.chatCool[i] = this.range(i, 0, 6);
    this.cool[i] = this.range(i, 0, WORKERS.wave.cooldown[1]);
    this.seatOf[i] = -1;
    this.sitAmt[i] = this.typeAmt[i] = this.typeVel[i] = 0;
    this.stretchT[i] = -1;
    this.byGoal[i] = 0;
    this.poseK[i] = 0;
    this.leanV[i] = 0;
    this.napAmt[i] = 0;
    this.useMove[i] = 0;
    this.phaseUse[i] = 0;
    this.gMove[i] = 0;
    // first wake: a fixed mix by slot rank (a campus never starts with everybody seated or in a
    // line), later wakes: hashed
    const mode =
      ACTIVITY.startMix[
        (this.rankOf[i] + (this.wakes[i]++ > 0 ? Math.floor(this.draw(i) * 7) : 0)) %
          ACTIVITY.startMix.length
      ];
    let done = false;
    if (mode === 'S') done = this.placeSeated(i);
    else if (mode === 'B') done = this.placeBusy(i);
    if (!done) {
      if (c >= 0) this.placeWalking(i);
      else {
        const list = this.anchors[isl];
        const at = Math.floor(this.draw(i) * list.length) % list.length;
        this.anchorAt[i] = at;
        this.x[i] = list[at].x;
        this.z[i] = list[at].z;
        this.y[i] = this.ground(this.x[i], this.z[i]);
        this.hd[i] = this.draw(i) * TAU;
        this.state[i] = W_PAUSE;
        this.timer[i] = 0;
        this.dur[i] = this.range(i, 0.05, 0.6);
        this.planGoal(i, true);
      }
    }
    this.byGoal[i] = 1;
    this.yaw[i] = -this.hd[i];
    this.look[i] = this.hd[i];
    this.gPose[i] = this.typeAmt[i] > 0 ? 2 + this.typeAmt[i] : 0;
    this.setGait(i);
  }

  private placeSeated(i: number): boolean {
    const list = this.seatsOfIsland[this.islandOf[i]];
    const free = list.filter(
      (k) => this.seatOwner[k] < 0 && !this.hiddenLots.has(this.seats[k].lot),
    );
    if (free.length === 0) return false;
    this.seatNow(i, free[Math.floor(this.draw(i) * free.length) % free.length]);
    this.dur[i] = this.range(i, ACTIVITY.desk[0], ACTIVITY.desk[1]);
    this.timer[i] = this.draw(i) * this.dur[i] * 0.7;
    this.gPose[i] = 2 + this.typeAmt[i];
    // a laptop on the knees at a themed desk reads as work in progress
    const steps = this.itins[this.themeOf[i]];
    if (steps.some((s) => s.goal.kind === 'seat' && s.item === 'laptop') && this.draw(i) < 0.5)
      this.setItem(i, ITEM_CODE.laptop);
    return true;
  }

  /** Start in the middle of an errand: working a spot or waiting in a line. */
  private placeBusy(i: number): boolean {
    const steps = this.itins[this.themeOf[i]];
    const n = steps.length;
    for (let k = 0; k < n; k++) {
      const si = (this.gStep[i] + k) % n;
      const g = steps[si].goal;
      if (g.kind !== 'spot' && g.kind !== 'queue') continue;
      const stop = this.pickStop(i, g, false);
      if (stop < 0) continue;
      const st = this.stops[stop];
      // a line that already stands is not joined by the whole shift at once
      if (st.slot > ACTIVITY.queue.startMax - 1) continue;
      this.stopOwner[stop] = i;
      this.gStop[i] = stop;
      this.gKind[i] = st.slot >= 0 ? G_QUEUE : G_SPOT;
      this.gStep[i] = (si + 1) % n;
      const it = steps[si].item;
      this.setItem(i, it ? ITEM_CODE[it] : 0);
      this.x[i] = st.x;
      this.z[i] = st.z;
      this.y[i] = this.ground(st.x, st.z);
      this.hd[i] = st.hd;
      if (this.compOf[i] >= 0) {
        this.na[i] = this.nb[i] = st.node;
        this.bx[i] = this.graph.x[st.node];
        this.bz[i] = this.graph.z[st.node];
      } else {
        this.bx[i] = st.x;
        this.bz[i] = st.z;
      }
      this.state[i] = W_USE;
      this.u[i] = 0;
      this.elen[i] = 0;
      this.timer[i] = 0;
      if (st.slot === 0) this.startOrder(i);
      else if (st.slot < 0) {
        const [lo, hi] = ACTIVITY.use[st.pose] ?? ACTIVITY.use.stand;
        this.dur[i] = this.range(i, lo, hi);
        this.timer[i] = this.draw(i) * this.dur[i] * 0.6;
      }
      return true;
    }
    return false;
  }

  private placeWalking(i: number): void {
    const list = this.nodes.all[this.compOf[i]].filter((k) => Number.isNaN(this.graph.deckY[k]));
    let node = list[0];
    for (let t = 0; t < 8; t++) {
      const cand = list[Math.floor(this.draw(i) * list.length) % list.length];
      node = cand;
      let ok = true;
      for (let j = 0; j < this.capacity && ok; j++)
        if (j !== i && this.spawned[j] && this.islandOf[j] === this.islandOf[i])
          ok = Math.hypot(this.x[j] - this.graph.x[cand], this.z[j] - this.graph.z[cand]) > 2.5;
      if (ok) break;
    }
    this.na[i] = this.nb[i] = node;
    this.u[i] = 0;
    this.elen[i] = 0;
    this.x[i] = this.graph.x[node];
    this.z[i] = this.graph.z[node];
    this.y[i] = this.ground(this.x[i], this.z[i]);
    this.hd[i] = this.draw(i) * TAU;
    this.state[i] = W_PAUSE;
    this.timer[i] = 0;
    this.dur[i] = 0.05;
    if (!this.planGoal(i, true)) this.dur[i] = this.range(i, 0.2, 1.5);
  }

  protected override beginStep(dt: number, t: number): void {
    this.updateFocus();
    // ritual walking speed (M22 R17), read once per step so the sim stays a function of the clock
    for (let k = 0; k < THEME_ORDER.length; k++) {
      const th = THEME_ORDER[k];
      const fest = RITUAL_SPEED[th] ? this.ctx.festival(th) : null;
      this.rmul[k] = (fest && RITUAL_SPEED[th][fest.id]) || 1;
    }
    for (let i = 0; i < this.capacity; i++) if (this.chatCool[i] > 0) this.chatCool[i] -= dt;
    super.beginStep(dt, t);
  }

  /** Awake workers (alive slots), for tests / QA. */
  get awake(): number {
    let c = 0;
    for (let i = 0; i < this.capacity; i++) c += this.spawned[i];
    return c;
  }

  /** What the visible workers are doing, for tests / QA (the acceptance counters). */
  activity(island = -1): {
    awake: number;
    seated: number;
    transit: number;
    carrying: number;
    chatting: number;
    queueing: number;
    atStop: number;
  } {
    const o = { awake: 0, seated: 0, transit: 0, carrying: 0, chatting: 0, queueing: 0, atStop: 0 };
    for (let i = 0; i < this.capacity; i++) {
      if (!this.spawned[i] || this.vis[i] !== 1) continue;
      if (island >= 0 && this.islandOf[i] !== island) continue;
      o.awake++;
      const s = this.state[i];
      if (s === W_WORK) o.seated++;
      if (
        s === W_WALK ||
        s === W_LOOP ||
        s === W_LEG ||
        s === W_BACK ||
        s === W_ENTER ||
        s === W_EXIT
      )
        o.transit++;
      if (this.item[i] > 0) o.carrying++;
      if (s === W_CHAT) o.chatting++;
      if (s === W_USE) {
        o.atStop++;
        if (this.gKind[i] === G_QUEUE) o.queueing++;
      }
    }
    return o;
  }

  itemOf(i: number): number {
    return this.item[i];
  }
}

/** Walk graph plus the mask outpost loops are checked against. */
export interface WorkerBuild {
  graph: WalkGraph;
  mask: Mask;
  /** `mask` that ignores one fixture's own footprint (work spots beside a structure). */
  stopMask?: (x: number, z: number, skip: number) => boolean;
}

/** Spawn the workers the world supports, within the quality's count; undefined when none fit. */
export function createWorkers(
  o: LandOpts,
  ctx: LifeCtx,
  plan: LifePlan,
  b: WorkerBuild,
): Workers | undefined {
  if (plan.workers <= 0) return undefined;
  const wp = planWorkers(ctx, b.graph, b.mask, plan.workers, ctx.rngFor('workers'));
  if (wp.spawns.length === 0) return undefined;
  const comps = islandComps(ctx.world, b.graph);
  const ambient = planAmbient(ctx, wp, comps, plan.ambientScale);
  const stops = buildStops(ctx.world, b.graph, b.mask, b.stopMask);
  return new Workers(
    o,
    ctx,
    b.graph,
    wp.seats,
    wp.anchors,
    b.mask,
    [...wp.spawns, ...ambient, ...wp.extra],
    stops,
    b.stopMask,
  );
}
