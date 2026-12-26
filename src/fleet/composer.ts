/**
 * Prompt box of the session view (TASK-721): drafts per session / island and the state the box is
 * in. Pure, no DOM. A text leaves its draft only when the bridge has taken it (the session runs, or
 * the new one exists): a refusal, a lost bridge or another session on screen never loses it.
 */
import { SESSION_VIEW } from '../content/session-view.ts';
import type { FleetStore } from './client.ts';
import { isLive, type FleetCommand, type FleetIsland, type FleetSession } from './protocol.ts';
import { workState } from './state.ts';

const B = SESSION_VIEW.box;

type Store = Pick<FleetStore, 'sessions' | 'refusals' | 'connected' | 'send'>;

/** Draft key of a session, of a new session on an island. */
export const boxKey = (sessionId: string, island: FleetIsland | null): string =>
  sessionId || `new:${island}`;

interface Sent {
  text: string;
  at: number;
  /** Refusals of that command type before it went out. */
  refusals: number;
  sessionId: string;
  /** `send`: the session's last line then. */
  lastSeq: number;
  /** `start`: the island and the sessions that existed. */
  island: FleetIsland | null;
  known: ReadonlySet<string>;
}

export interface Drafts {
  text(key: string): string;
  set(key: string, text: string): void;
  /** Send the draft (`send`, or `start` with an island); false when it did not go out. */
  submit(
    store: Store,
    sessionId: string,
    island: FleetIsland | null,
    now: number,
    /** `start` only: run as this agent of the island (TASK-734). */
    agent?: string,
    /** `start` only: on this project (TASK-745). */
    project?: string,
  ): boolean;
  stop(store: Store, sessionId: string): boolean;
  /**
   * Match sent prompts with what the store says now; the new session's id per finished `start`.
   * `only`: one session's commands, so that a second view leaves the `start`s to who sent them.
   */
  settle(store: Store, only?: string): Map<string, string>;
  sentAt(key: string): number | null;
  /** Why the last command of this box was not taken ('' none). */
  problem(key: string): string;
}

/** Refusals that name this session, and those that name none (a `start`, an older bridge). */
const count = (store: Store, type: FleetCommand['type'], id = ''): number =>
  (store.refusals.get(type)?.n ?? 0) + (store.refusals.get(`${type}:${id}`)?.n ?? 0);
const messageOf = (store: Store, type: FleetCommand['type'], id = ''): string =>
  (store.refusals.get(`${type}:${id}`) ?? store.refusals.get(type))?.message ?? '';

export function createDrafts(): Drafts {
  const texts = new Map<string, string>();
  const sent = new Map<string, Sent>();
  const stops = new Map<string, number>();
  const problems = new Map<string, string>();
  return {
    text: (key) => texts.get(key) ?? '',
    set(key, text) {
      if (text) texts.set(key, text);
      else texts.delete(key);
      problems.delete(key);
    },
    submit(store, sessionId, island, now, agent, project) {
      const key = boxKey(sessionId, island);
      const text = (texts.get(key) ?? '').trim();
      if (!text) return false;
      problems.delete(key);
      const mark: Sent = {
        text,
        at: now,
        refusals: count(store, island ? 'start' : 'send', sessionId),
        sessionId,
        lastSeq: store.sessions.get(sessionId)?.lastSeq ?? -1,
        island,
        known: new Set(island ? store.sessions.keys() : []),
      };
      // first the mark: the mock answers inside `send`
      sent.set(key, mark);
      const ok = store.send(
        island
          ? {
              type: 'start',
              island,
              prompt: text,
              ...(agent ? { agent } : {}),
              ...(project ? { project } : {}),
            }
          : { type: 'send', sessionId, prompt: text },
      );
      if (!ok) sent.delete(key);
      return ok;
    },
    stop(store, sessionId) {
      problems.delete(sessionId);
      stops.set(sessionId, count(store, 'stop', sessionId));
      const ok = store.send({ type: 'stop', sessionId });
      if (!ok) stops.delete(sessionId);
      return ok;
    },
    settle(store, only) {
      const started = new Map<string, string>();
      for (const [key, m] of sent) {
        if (only !== undefined && key !== only) continue;
        const type = m.island ? 'start' : 'send';
        let id = '';
        if (m.island) {
          // no ack on the wire: the newest session there that the user's prompt can have opened
          let best: FleetSession | null = null;
          for (const s of store.sessions.values())
            if (s.island === m.island && !m.known.has(s.id) && !s.parentId && !s.source)
              if (!best || s.startedAt > best.startedAt) best = s;
          id = best?.id ?? '';
        } else {
          const s = store.sessions.get(m.sessionId);
          if (s && (isLive(s) || (s.lastSeq ?? -1) > m.lastSeq)) id = s.id;
        }
        if (id) {
          sent.delete(key);
          // typed on meanwhile: that text is a new draft
          if ((texts.get(key) ?? '').trim() === m.text) texts.delete(key);
          if (m.island) started.set(key, id);
        } else if (count(store, type, m.sessionId) > m.refusals) {
          sent.delete(key);
          problems.set(key, B.refused(messageOf(store, type, m.sessionId)));
        }
      }
      for (const [id, n] of stops) {
        const s = store.sessions.get(id);
        if (!s || !isLive(s)) stops.delete(id);
        else if (count(store, 'stop', id) > n) {
          stops.delete(id);
          problems.set(id, B.stopRefused(messageOf(store, 'stop', id)));
        }
      }
      return started;
    },
    sentAt: (key) => sent.get(key)?.at ?? null,
    problem: (key) => problems.get(key) ?? '',
  };
}

export interface BoxState {
  placeholder: string;
  /** Line over the box ('' none). */
  note: string;
  warn: boolean;
  /** Enter and the button send. */
  canSend: boolean;
  busy: boolean;
  stop: boolean;
}

/** State of the box; `s` null = a new session. The box itself always takes text. */
export function boxState(
  s: FleetSession | null,
  o: {
    text: string;
    connected: boolean;
    gates: number;
    sentAt: number | null;
    problem: string;
    now: number;
  },
): BoxState {
  const live = !!s && isLive(s);
  const typed = o.text.trim() !== '';
  const out: BoxState = {
    placeholder: !s ? B.fresh : live ? B.running : B.done,
    note: '',
    warn: false,
    canSend: typed && !live && o.connected,
    busy: false,
    stop: live,
  };
  if (!o.connected) return { ...out, note: B.lost, warn: true, stop: false };
  if (o.sentAt !== null) {
    const late = o.now - o.sentAt > SESSION_VIEW.ackMs;
    return {
      ...out,
      note: late ? B.unanswered : B.sending,
      warn: late,
      canSend: late && typed && !live,
      busy: !late,
    };
  }
  if (o.problem) return { ...out, note: o.problem, warn: true };
  if (s && live && typed) {
    const w = workState(s, o.gates);
    if (w in B.held) out.note = B.held[w as keyof typeof B.held];
  }
  return out;
}
