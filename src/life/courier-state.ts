/**
 * Courier plan (M51, TASK-621, D-164): where each island's ship is and what it carries, as a pure
 * function of the fleet store's gates and sessions and a clock `now` (ms). No mutable state, so a
 * snapshot / reconnect / capture lands on the right phase. Times are the bridge's wall ms.
 *
 * Per island ONE ship serves the gates whose `fromIsland` it is, in answer order (`answeredAt`,
 * then `createdAt`; answer order keeps the plan time-consistent when the user answers out of
 * order). A gate counts only as far as `now` has reached: an answer after `now` is still pending.
 *   pending           crate on deck, ship at its pier (`loading`)
 *   allowed           `outbound` for the voyage, `delivered` (crate hops onto the dock, unload dwell,
 *                     then the ship waits at the target berth) until the child session ends
 *   child ended       `returning` with a scroll (`fail` for an error), then `idle` while the scroll
 *                     is unloaded; the next gate sails after that
 *   denied            the crate lifts off, idle
 *
 * An approved route (TASK-749, D-227) has no gates between its steps: when step i starts, the ship of
 * step i-1's island carries the report there the same way (the step's session is the "child"). A route
 * paused or interrupted before step i leaves that crate on deck.
 * One ship per island, so **a gate wins**: from the moment it exists until its voyage is over the ship
 * is the gate's. A route voyage only uses the time the gates leave; one that a new gate takes the ship
 * from under is sailed again afterwards, and its crate waits on deck meanwhile.
 */
import { COURIER } from '../content/fleet-ships.ts';
import { isLive, type FleetGate, type FleetSession, type RouteRun } from '../fleet/protocol.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';

export type CourierPhase = 'idle' | 'loading' | 'outbound' | 'delivered' | 'returning';

export interface CourierPlan {
  island: ThemeId;
  phase: CourierPhase;
  /** Where the leg starts / ends (islands); equal to `island` when the ship stays home. The idle phase that unloads a scroll keeps the leg it just sailed (target -> home). */
  from: ThemeId;
  to: ThemeId;
  /** The gate this phase belongs to (card, picking); null when idle without history. */
  gateId: string | null;
  /** Phase start / end, ms (`t1` is Infinity while waiting for the user or the child). */
  t0: number;
  t1: number;
  /** Crates on deck now, the TO island of each, oldest gate first. */
  crates: ThemeId[];
  /** A report scroll on deck (returning) or being unloaded (idle right after). */
  scroll?: 'ok' | 'fail';
  /** Time of the latest deck change (crate loaded / unloaded / lifted, scroll loaded / unloaded), ms. */
  hopAt?: number;
  /** Denied crate being lifted off (its TO island). */
  lift?: ThemeId;
  /** The leg is a route's, not a gate's: the run, its conversation and where the report goes. */
  route?: CourierRoute;
}

export interface CourierRoute {
  run: string;
  chat: string;
  to: ThemeId;
  /** The run waits for the user, the crate with it. */
  held?: true;
}

export interface CourierOpts {
  /** Voyage seconds between two islands (route length based); default the clamp minimum. */
  voyageS?: (from: ThemeId, to: ThemeId) => number;
  /** Approved routes (`ChatState.routes`). */
  routes?: Iterable<RouteRun>;
}

const S = 1000;

export function courierState(
  gates: Iterable<FleetGate>,
  sessions: ReadonlyMap<string, FleetSession>,
  now: number,
  opts: CourierOpts = {},
): CourierPlan[] {
  const dur = opts.voyageS ?? ((): number => COURIER.voyageS[0]);
  const all = [...gates].filter((g) => g.createdAt <= now);
  const runs = [...(opts.routes ?? [])].filter((r) => r.at <= now);
  return THEME_IDS.map((island) =>
    plan(island, all, legsOf(island, runs, sessions, now), sessions, now, dur),
  );
}

/** A route's report on its way from `island`: `child` is the next step's session, unset while held. */
interface Leg {
  key: string;
  route: CourierRoute;
  /** When it wants to leave (held: when the report was ready). */
  at: number;
  child?: FleetSession;
}

function legsOf(
  island: ThemeId,
  runs: readonly RouteRun[],
  sessions: ReadonlyMap<string, FleetSession>,
  now: number,
): Leg[] {
  const out: Leg[] = [];
  for (const run of runs) {
    const steps = run.route.steps;
    for (let i = 1; i < steps.length; i++) {
      const from = steps[i - 1].island;
      const to = steps[i].island;
      if (from !== island || from === to) continue;
      const step = run.steps[i];
      const route = { run: run.id, chat: run.chat, to };
      const key = `${run.id}:${i}`;
      const child = step?.sessionId ? sessions.get(step.sessionId) : undefined;
      if (child) {
        if (child.startedAt <= now) out.push({ key, route, at: child.startedAt, child });
      } else if (
        !step?.sessionId &&
        (run.status === 'paused' || run.status === 'interrupted') &&
        run.steps[i - 1]?.state === 'done'
      ) {
        const prev = sessions.get(run.steps[i - 1].sessionId ?? '');
        const at = Math.min(now, prev?.endedAt ?? run.updatedAt);
        out.push({ key, route: { ...route, held: true }, at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
}

interface Seg {
  /** Where to; the gate or the route it sails for. */
  to: ThemeId;
  g?: FleetGate;
  route?: CourierRoute;
  depart: number;
  arrive: number;
  unloadEnd: number;
  returnStart: number;
  returnEnd: number;
  homeEnd: number;
  scroll: 'ok' | 'fail';
}

function plan(
  island: ThemeId,
  all: FleetGate[],
  legs: readonly Leg[],
  sessions: ReadonlyMap<string, FleetSession>,
  now: number,
  dur: (from: ThemeId, to: ThemeId) => number,
): CourierPlan {
  const mine = all
    .filter((g) => g.fromIsland === island)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const answered = (g: FleetGate): number =>
    g.status === 'pending' ? Infinity : (g.answeredAt ?? g.createdAt);
  const eff = (g: FleetGate): 'pending' | 'allowed' | 'denied' =>
    answered(g) > now ? 'pending' : g.status;

  const voyage = (
    to: ThemeId,
    depart: number,
    child: FleetSession | undefined,
  ): Omit<Seg, 'g' | 'route'> => {
    const arrive = depart + dur(island, to) * S;
    const unloadEnd = arrive + COURIER.dwell.unload * S;
    const ended =
      child && !isLive(child) && child.endedAt !== undefined && child.endedAt <= now
        ? child.endedAt
        : undefined;
    const returnStart = ended !== undefined ? Math.max(ended, unloadEnd) : Infinity;
    const returnEnd = returnStart + dur(to, island) * S;
    return {
      to,
      depart,
      arrive,
      unloadEnd,
      returnStart,
      returnEnd,
      homeEnd: returnEnd + COURIER.dwell.unload * S,
      scroll: child?.status === 'error' ? 'fail' : 'ok',
    };
  };

  const served = mine
    .filter((g) => eff(g) === 'allowed')
    .sort((a, b) => answered(a) - answered(b) || a.createdAt - b.createdAt);
  const segs: Seg[] = [];
  let free = -Infinity;
  for (const g of served) {
    const depart = Math.max(answered(g), free);
    const seg = { g, ...voyage(g.toIsland, depart, sessions.get(g.childId ?? '')) };
    segs.push(seg);
    free = seg.homeEnd;
  }

  // route voyages go into what the gates leave: a gate has the ship from the moment it exists
  const taken: [number, number][] = mine
    .map((g): [number, number] => [
      g.createdAt,
      eff(g) === 'pending'
        ? Infinity
        : eff(g) === 'denied'
          ? answered(g) + COURIER.crateHop.seconds * S
          : (segs.find((s) => s.g === g)?.homeEnd ?? Infinity),
    ])
    .sort((a, b) => a[0] - b[0]);
  /** Route crates on deck: held by the user, or waiting for the ship. */
  const waiting: Leg[] = [];
  let routeFree = -Infinity;
  for (const leg of legs) {
    if (!leg.child) {
      waiting.push(leg);
      continue;
    }
    let depart = Math.max(leg.at, routeFree);
    let v = voyage(leg.route.to, depart, leg.child);
    for (const [from, until] of taken) {
      if (from >= v.homeEnd || until <= depart) continue;
      depart = until;
      v = voyage(leg.route.to, depart, leg.child);
    }
    routeFree = v.homeEnd;
    if (depart > now) waiting.push(leg);
    if (depart < Infinity) segs.push({ route: leg.route, ...v });
  }
  segs.sort((a, b) => a.depart - b.depart);

  // crates on deck: pending gates, allowed ones not yet delivered (queued or sailing)
  const deck = mine
    .filter(
      (g) =>
        eff(g) === 'pending' ||
        (eff(g) === 'allowed' && now < (segs.find((s) => s.g === g)?.arrive ?? Infinity)),
    )
    .map((g) => ({ to: g.toIsland, at: g.createdAt, id: g.id }));
  const aboard = segs.filter((s) => s.route && now >= s.depart && now < s.arrive);
  const crates = [
    ...deck.map((d) => d.to),
    ...aboard.map((s) => s.to),
    ...waiting.map((l) => l.route.to),
  ];

  for (const s of segs) {
    const base = { island, crates, ...(s.route ? { route: s.route } : {}) };
    const gateId = s.g?.id ?? null;
    if (now < s.depart) break;
    if (now < s.arrive)
      return {
        ...base,
        phase: 'outbound',
        from: island,
        to: s.to,
        gateId,
        t0: s.depart,
        t1: s.arrive,
        hopAt: s.depart,
      };
    if (now < s.returnStart)
      return {
        ...base,
        phase: 'delivered',
        from: island,
        to: s.to,
        gateId,
        t0: s.arrive,
        t1: s.returnStart,
        hopAt: s.arrive,
      };
    if (now < s.returnEnd)
      return {
        ...base,
        phase: 'returning',
        from: s.to,
        to: island,
        gateId,
        t0: s.returnStart,
        t1: s.returnEnd,
        scroll: s.scroll,
        hopAt: s.returnStart,
      };
    if (now < s.homeEnd)
      return {
        ...base,
        phase: 'idle',
        from: s.to,
        to: island,
        gateId,
        t0: s.returnEnd,
        t1: s.homeEnd,
        scroll: s.scroll,
        hopAt: s.returnEnd,
      };
  }

  // at home
  const lastSeg =
    segs.length > 0 && now >= segs[segs.length - 1].homeEnd ? segs[segs.length - 1] : null;
  const base = { island, crates };
  if (deck.length > 0) {
    const first = deck[0];
    const pop = Math.max(...deck.map((d) => d.at));
    const t0 = Math.max(pop, lastSeg?.homeEnd ?? -Infinity);
    return {
      ...base,
      phase: 'loading',
      from: island,
      to: first.to,
      gateId: first.id,
      t0,
      t1: Infinity,
      hopAt: pop,
    };
  }
  if (waiting.length > 0) {
    const first = waiting[0];
    const pop = Math.max(...waiting.map((l) => l.at));
    return {
      ...base,
      route: first.route,
      phase: 'loading',
      from: island,
      to: first.route.to,
      gateId: null,
      t0: Math.max(pop, lastSeg?.homeEnd ?? -Infinity),
      t1: Infinity,
      hopAt: pop,
    };
  }
  const denied = mine
    .filter((g) => eff(g) === 'denied')
    .sort((a, b) => answered(a) - answered(b))
    .pop();
  const out: CourierPlan = {
    ...base,
    phase: 'idle',
    from: island,
    to: island,
    gateId: lastSeg?.g?.id ?? denied?.id ?? null,
    t0: lastSeg?.homeEnd ?? (denied ? answered(denied) : -Infinity),
    t1: Infinity,
  };
  if (denied && now - answered(denied) < COURIER.crateHop.seconds * S) {
    out.lift = denied.toIsland;
    out.hopAt = answered(denied);
  }
  return out;
}
