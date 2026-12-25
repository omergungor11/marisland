/**
 * Session -> bot slot mapping (TASK-564, TASK-731). Pure: no three.js, no clock. A session claims the
 * slot `hash(id) mod n` among its island's workers, probing linearly (+1, wrapping) while that slot is
 * taken. Sessions already holding a slot (`keep`) keep it; the others are placed in (rank, id) order,
 * so the same set of sessions always lights the same bots. On a full island a newcomer may take the
 * slot of a holder that is at rest (turn ended or finished) and ranks in a worse class; a working or
 * asking holder is never moved.
 */
import { hashString, unitHash } from '../core/hash.ts';

export interface BotSession {
  id: string;
  island: string;
  /** `botRank` of the session; absent = 0 (all equal, id order, nobody is moved). */
  rank?: number;
}

/** Who gets a bot first: asks the user, at work, turn ended, finished. */
export const BOT_CLASS = { ask: 0, work: 1, rest: 2, over: 3 } as const;
export type BotClass = (typeof BOT_CLASS)[keyof typeof BOT_CLASS];

/** Sort key, lower first: class, then main before subagent, then panel session before terminal. */
export const botRank = (cls: BotClass, subagent: boolean, terminal: boolean): number =>
  cls * 4 + (subagent ? 2 : 0) + (terminal ? 1 : 0);

export const classOfRank = (rank: number): number => rank >> 2;

/** `counts[island]` = workers of that island; returns session id -> slot (0..count-1). */
export function assignBots(
  sessions: readonly BotSession[],
  counts: Readonly<Record<string, number>>,
  keep: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
  const out = new Map<string, number>();
  const taken = new Map<string, Set<number>>();
  const slots = (island: string): Set<number> => {
    let s = taken.get(island);
    if (!s) taken.set(island, (s = new Set()));
    return s;
  };
  const room = (s: BotSession): number => Math.floor(counts[s.island] ?? 0);
  for (const s of sessions) {
    const slot = keep.get(s.id);
    if (slot === undefined || slot >= room(s) || slots(s.island).has(slot)) continue;
    slots(s.island).add(slot);
    out.set(s.id, slot);
  }
  const rank = (s: BotSession): number => s.rank ?? 0;
  const rest = sessions
    .filter((s) => !out.has(s.id))
    .sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
  for (const s of rest) {
    const n = room(s);
    const used = slots(s.island);
    if (n <= 0) continue;
    if (used.size >= n) {
      // full: take over from the holder that needs its bot least, if it is at rest
      let victim: BotSession | null = null;
      for (const h of sessions) {
        if (h.island !== s.island || !out.has(h.id) || keep.get(h.id) !== out.get(h.id)) continue;
        const c = classOfRank(rank(h));
        if (c < BOT_CLASS.rest || c <= classOfRank(rank(s))) continue;
        if (!victim || rank(h) > rank(victim) || (rank(h) === rank(victim) && h.id > victim.id))
          victim = h;
      }
      if (victim) {
        out.set(s.id, out.get(victim.id)!);
        out.delete(victim.id);
      }
      continue;
    }
    let slot = Math.floor(unitHash(0, hashString(s.id)) * n);
    while (used.has(slot)) slot = (slot + 1) % n;
    used.add(slot);
    out.set(s.id, slot);
  }
  return out;
}
