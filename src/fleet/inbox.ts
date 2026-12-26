/** What waits for the user (TASK-722): order, count, the open item. Pure, no DOM. */
import { FLEET_GATE as G } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { isLive, type FleetGate, type FleetSession, type RouteRun } from './protocol.ts';
import { formatDuration, gateLineShown, pendingGates } from './rows.ts';
import { askOf, workState } from './state.ts';

type Store = {
  readonly sessions: ReadonlyMap<string, FleetSession>;
  readonly gates: ReadonlyMap<string, FleetGate>;
};

export type InboxItem = {
  /** `g:<gate id>` or `t:<session id>`. */
  id: string;
  /** Waiting since (ms). */
  since: number;
} & (
  | { kind: 'gate'; gate: FleetGate; session: FleetSession | null }
  /** A terminal session's question: `what` it wants. Answered in the terminal only. */
  | { kind: 'ask'; session: FleetSession; what: string }
);

/**
 * Everything the work cannot go on without, oldest first. A terminal session counts only while it
 * asks something; one whose turn merely ended is in `idleTerminals`.
 */
export function waitingItems(store: Store): InboxItem[] {
  const out: InboxItem[] = pendingGates(store).map((gate) => ({
    id: `g:${gate.id}`,
    kind: 'gate',
    gate,
    session: store.sessions.get(gate.fromSessionId) ?? null,
    since: gate.createdAt,
  }));
  for (const s of store.sessions.values()) {
    const what = askOf(s);
    if (what !== null)
      out.push({ id: `t:${s.id}`, kind: 'ask', session: s, what, since: s.updatedAt });
  }
  return out.sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1));
}

/**
 * Routes that stand between two steps until the user continues them (TASK-745): `paused` or
 * `interrupted`, with no session of theirs live. `RouteRun.id` is the request id of their sessions.
 * They are answered in their conversation, so the inbox has no card for them and does not count them.
 */
export function heldRoutes(store: {
  readonly sessions: ReadonlyMap<string, FleetSession>;
  readonly chat?: { readonly routes?: readonly RouteRun[] };
}): RouteRun[] {
  const held = (store.chat?.routes ?? []).filter(
    (r) => r.status === 'paused' || r.status === 'interrupted',
  );
  if (!held.length) return [];
  const live = new Set([...store.sessions.values()].filter(isLive).map((s) => s.requestId));
  return held.filter((r) => !live.has(r.id));
}

/** Terminal sessions whose turn ended, the latest first. */
export const idleTerminals = (store: Store): FleetSession[] =>
  [...store.sessions.values()]
    .filter((s) => workState(s, 0) === 'turn')
    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));

/** Session id → waiting since (its oldest item): the rows pinned to the top of the lists. */
export function waitingSessions(items: readonly InboxItem[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    const id = it.kind === 'gate' ? it.gate.fromSessionId : it.session.id;
    if (!out.has(id)) out.set(id, it.since);
  }
  return out;
}

/** "2 devir onayı · 1 terminal sorusu". */
export function waitingSummary(items: readonly InboxItem[]): string {
  const gates = items.filter((i) => i.kind === 'gate').length;
  const asks = items.length - gates;
  return [...(gates ? [INBOX.gates(gates)] : []), ...(asks ? [INBOX.asks(asks)] : [])].join(' · ');
}

export const sinceText = (since: number, now: number): string =>
  now - since < 60_000 ? INBOX.sinceNow : INBOX.since(formatDuration(now - since));

/**
 * The item shown open: the one that is, while it waits; once it is gone the next one after it in
 * the order the user saw (`before`), else the oldest.
 */
export function openItem(
  before: readonly string[],
  now: readonly string[],
  open: string | null,
): string | null {
  if (open !== null && now.includes(open)) return open;
  const at = open === null ? -1 : before.indexOf(open);
  if (at >= 0) for (const id of before.slice(at + 1)) if (now.includes(id)) return id;
  return now[0] ?? null;
}

/** The item after `open` (wraps): "Sonraki". */
export const nextItem = (ids: readonly string[], open: string | null): string | null =>
  ids.length ? ids[(ids.indexOf(open ?? '') + 1) % ids.length] : null;

/** Answered hand-offs that still show their line, the latest first ("izin verildi · 2 dk"). */
export function answeredLines(
  store: Store,
  answeredAt: ReadonlyMap<string, number>,
  now: number,
): { gate: FleetGate; text: string }[] {
  const out: { gate: FleetGate; text: string; at: number }[] = [];
  for (const gate of store.gates.values()) {
    if (gate.status === 'pending') continue;
    const at = answeredAt.get(gate.id) ?? -Infinity;
    if (!gateLineShown(at, store.sessions.get(gate.fromSessionId), now)) continue;
    out.push({ gate, text: `${G.answered[gate.status]} · ${formatDuration(now - at)}`, at });
  }
  return out.sort((a, b) => b.at - a.at || (a.gate.id < b.gate.id ? -1 : 1));
}
