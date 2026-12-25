/**
 * Fleet <-> life binding (TASK-564, `mar-plans/FLEET.md`): every live session (queued / running /
 * waiting) of an island claims one of its department bots; the bot walks to a desk, sits there and
 * wears the island's accent beacon (life/workers.ts `pin`). When the session is done / failed /
 * stopped the bot is released after `FLEET_BOTS.releaseDelayS` of SIM time and goes back to its
 * routine. The mapping is `fleet-bots-map.ts`. Store events only mark the binding dirty; the work
 * happens in `update(simTime)`, so a capture's `simt` fixes the result (no wall clock here).
 * TASK-590: a bound bot also takes the session's look (`botLook(sessionId, island, agent, eyesFor(status,
 * pending gate))`): the chassis / head / role item swap at the desk, the eye state follows the status.
 * TASK-731, when an island has more sessions than bots: a session that waits for the user comes first, then
 * one at work, then one whose turn ended, then finished ones (main thread before subagent in each). A bot
 * keeps its session while that one works or asks; only a resting or finished holder gives way. Terminal
 * sessions left without a bot hang as little windows by their parent's bot (else by the island's first).
 * "Waits for the user" is the inbox's own answer (`fleet/inbox.ts`), so a turn that merely ended is calm.
 */
import { botLook, eyesFor, type BotLook, type BotSessionStatus } from '../content/bot-look.ts';
import { FLEET_BOTS, MARK_STATE, TERMINAL_MARK, type MarkState } from '../content/fleet.ts';
import type { FleetStore } from '../fleet/client.ts';
import { waitingItems, waitingSessions } from '../fleet/inbox.ts';
import { isLive, type FleetGate, type FleetSession } from '../fleet/protocol.ts';
import { isTerminal, workState } from '../fleet/state.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoundBot } from './fleet-beacons.ts';
import {
  assignBots,
  BOT_CLASS,
  botRank,
  type BotClass,
  type BotSession,
} from './fleet-bots-map.ts';

/** How a bound bot holds itself: typing away, sitting calm, or turned to the user. */
export type BotMood = 'work' | 'rest' | 'ask';

/** What the binding needs from the workers kind (`Workers` implements it). */
export interface BotHost {
  /** Always-on workers of the department at THEME_IDS index `theme`, in slot order. */
  residentsOf(theme: number): readonly number[];
  pin(i: number): void;
  unpin(i: number): void;
  /** Look of the bot holding a session (null = its resident look again); the host swaps chassis at rest. */
  setLook?(i: number, look: BotLook | null): void;
  setMood?(i: number, mood: BotMood): void;
}

export interface FleetBots {
  /** Apply store changes and expire releases; `simTime` = the workers' sim clock (s). */
  update(simTime: number): void;
  /** The session worker `i` holds (hover tip), null when it holds none. */
  sessionOf(i: number): FleetSession | null;
  /** The department whose resident pool worker `i` is in (bot click without a session, M41). */
  islandOf(i: number): ThemeId | null;
  /** Bots currently pinned (tests / reports). */
  readonly bound: number;
  /** The bound bots and their departments (the beacons follow them); a new array only when the set changes. */
  boundBots(): readonly BoundBot[];
  dispose(): void;
}

interface Binding {
  id: string;
  island: string;
  slot: number;
  bot: number;
  /** Sim time the bot is released at; −1 while the session is live. */
  releaseAt: number;
  rank: number;
}

const NO_GATES: ReadonlyMap<string, FleetGate> = new Map();

export function bindFleetToBots(
  store: Pick<FleetStore, 'sessions' | 'subscribe'> & Partial<Pick<FleetStore, 'gates'>>,
  life: { kinds: { workers?: BotHost } },
  opts: { releaseDelayS?: number } = {},
): FleetBots {
  const host = life.kinds.workers;
  const delay = opts.releaseDelayS ?? FLEET_BOTS.releaseDelayS;
  const bindings = new Map<string, Binding>();
  const byBot = new Map<number, string>();
  const pools: Record<string, readonly number[]> = {};
  const counts: Record<string, number> = {};
  THEME_IDS.forEach((t, k) => {
    pools[t] = host ? host.residentsOf(k) : [];
    counts[t] = pools[t].length;
  });
  let dirty = true;
  let list: BoundBot[] = [];
  /** The bindings as an array: the per-step release check walks it without allocating. */
  let held: Binding[] = [];
  /** Session ids that wait for the user, as the inbox counts them (rebuilt with the binding). */
  let waiting: ReadonlyMap<string, number> = new Map();

  const classOf = (s: FleetSession): BotClass => {
    if (!isLive(s)) return BOT_CLASS.over;
    if (waiting.has(s.id)) return BOT_CLASS.ask;
    return workState(s, 0) === 'turn' ? BOT_CLASS.rest : BOT_CLASS.work;
  };
  const rankOf = (s: FleetSession): number => botRank(classOf(s), !!s.parentId, isTerminal(s));
  /** Glyph and mood of a session; `undefined` = gone from the store (`drop`). */
  const markOf = (s: FleetSession | undefined): MarkState => {
    if (!s) return MARK_STATE.rest;
    if (waiting.has(s.id)) return MARK_STATE.ask;
    if (s.status === 'done') return MARK_STATE.done;
    if (s.status === 'error' || s.status === 'stopped') return MARK_STATE.fail;
    return workState(s, 0) === 'turn' ? MARK_STATE.rest : MARK_STATE.work;
  };

  /** Hand every binding its session's look, mood and mark, and hang the botless terminal sessions. */
  const refresh = (): void => {
    held = [...bindings.values()];
    const byId = new Map<string, BoundBot>();
    list = held.map((b) => {
      const s = store.sessions.get(b.id);
      const state = markOf(s);
      const attention = state === MARK_STATE.ask;
      host?.setMood?.(b.bot, attention ? 'ask' : state === MARK_STATE.work ? 'work' : 'rest');
      if (s)
        host?.setLook?.(
          b.bot,
          botLook(
            b.id,
            b.island as ThemeId,
            (s.agent ?? '').toLowerCase(),
            eyesFor(s.status as BotSessionStatus, attention),
          ),
        );
      else {
        // vanished: stop asking at once, keep the desk for the release delay
        const look = botLook(b.id, b.island as ThemeId);
        host?.setLook?.(b.bot, look);
      }
      const parent = s?.parentId ? store.sessions.get(s.parentId) : undefined;
      const terminal = s ? isTerminal(s) : false;
      const entry: BoundBot = {
        bot: b.bot,
        island: (terminal && parent ? parent.island : b.island) as ThemeId,
        terminal,
        subagent: !!s?.parentId,
        state,
        attention,
      };
      byId.set(b.id, entry);
      return entry;
    });
    // terminal sessions that found no bot, the most urgent first
    const rest: FleetSession[] = [];
    for (const s of store.sessions.values())
      if (isTerminal(s) && isLive(s) && !bindings.has(s.id)) rest.push(s);
    if (!rest.length) return;
    rest.sort((x, y) => rankOf(x) - rankOf(y) || (x.id < y.id ? -1 : 1));
    // an island's first holder, a terminal one when there is one
    const lead = [...held].sort(
      (x, y) =>
        Number(byId.get(y.id)!.terminal) - Number(byId.get(x.id)!.terminal) ||
        x.rank - y.rank ||
        (x.id < y.id ? -1 : 1),
    );
    const pips = new Map<BoundBot, NonNullable<BoundBot['pips']>[number][]>();
    for (const s of rest) {
      const home =
        (s.parentId ? byId.get(s.parentId) : undefined) ??
        byId.get(lead.find((b) => b.island === s.island)?.id ?? '');
      if (!home) continue;
      let row = pips.get(home);
      if (!row) pips.set(home, (row = []));
      if (row.length >= TERMINAL_MARK.pip.max) continue;
      const parent = s.parentId ? store.sessions.get(s.parentId) : undefined;
      row.push({
        state: markOf(s),
        attention: waiting.has(s.id),
        island: parent?.island ?? s.island,
      });
    }
    for (const [home, row] of pips) home.pips = row;
  };
  const unsub = store.subscribe(() => (dirty = true));

  const release = (b: Binding): void => {
    host?.unpin(b.bot);
    host?.setMood?.(b.bot, 'work');
    host?.setLook?.(b.bot, null);
    byBot.delete(b.bot);
    bindings.delete(b.id);
  };

  const reconcile = (now: number): void => {
    dirty = false;
    waiting = waitingSessions(
      waitingItems({ sessions: store.sessions, gates: store.gates ?? NO_GATES }),
    );
    // live sessions plus the bound ones still in their release delay occupy a slot
    const occupying: BotSession[] = [];
    for (const s of store.sessions.values()) {
      const b = bindings.get(s.id);
      if (isLive(s)) {
        if (b) b.releaseAt = -1;
      } else if (b) {
        if (b.releaseAt < 0) b.releaseAt = now + delay;
      } else continue;
      const rank = rankOf(s);
      if (b) b.rank = rank;
      occupying.push({ id: s.id, island: b?.island ?? s.island, rank });
    }
    // a bound session the store dropped is released like an ended one
    for (const [id, b] of bindings)
      if (!store.sessions.has(id)) {
        if (b.releaseAt < 0) b.releaseAt = now + delay;
        b.rank = botRank(BOT_CLASS.over, false, false);
        occupying.push({ id, island: b.island, rank: b.rank });
      }
    const keep = new Map<string, number>();
    for (const [id, b] of bindings) keep.set(id, b.slot);
    const slots = assignBots(occupying, counts, keep);
    // holders that gave way: their bot stays pinned and goes to the newcomer below
    const freed = new Set<number>();
    for (const [id, b] of bindings)
      if (!slots.has(id)) {
        freed.add(b.bot);
        byBot.delete(b.bot);
        bindings.delete(id);
      }
    for (const s of occupying) {
      const slot = slots.get(s.id);
      if (slot === undefined || bindings.has(s.id)) continue;
      const bot = pools[s.island][slot];
      if (!freed.delete(bot)) host?.pin(bot);
      byBot.set(bot, s.id);
      bindings.set(s.id, {
        id: s.id,
        island: s.island,
        slot,
        bot,
        releaseAt: -1,
        rank: s.rank ?? 0,
      });
    }
    for (const bot of freed) {
      host?.unpin(bot);
      host?.setLook?.(bot, null);
    }
    refresh();
  };

  return {
    update(simTime) {
      if (!host) return;
      if (dirty) reconcile(simTime);
      let released = false;
      for (let k = 0; k < held.length; k++) {
        const b = held[k];
        if (b.releaseAt < 0 || simTime < b.releaseAt) continue;
        release(b);
        // the freed bot may belong to a waiting session that found the island full
        released = dirty = true;
      }
      if (released) refresh();
    },
    sessionOf(i) {
      const id = byBot.get(i);
      return id ? (store.sessions.get(id) ?? null) : null;
    },
    islandOf(i) {
      return THEME_IDS.find((t) => pools[t].includes(i)) ?? null;
    },
    get bound() {
      return bindings.size;
    },
    boundBots() {
      return list;
    },
    dispose() {
      unsub();
      for (const b of [...bindings.values()]) release(b);
      held = [];
      list = [];
    },
  };
}
