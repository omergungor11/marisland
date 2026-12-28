/**
 * TASK-763: the answer to a terminal job and "Buradan devam et" (`ui/continue.ts`). Pure, no DOM. One
 * model for every place the form stands in: the same answer is there wherever the job is opened.
 */
import { CONTINUE as C } from '../content/continue.ts';
import type { FleetStore } from './client.ts';
import { isLive, type FleetSession, type TerminalAsk } from './protocol.ts';

type Store = Pick<FleetStore, 'sessions' | 'refusals' | 'connected' | 'send' | 'asks' | 'copies'>;

interface Answer {
  text: string;
  /** `stamp` of the question the options belong to. */
  stamp: string;
  /** Options chosen, by question. */
  picks: Set<number>[];
  /** What the options wrote at the start of `text`. */
  fill: string;
  /** One token per copy: pressed again it finds the first one. */
  press: string;
  sentAt: number | null;
  refusals: number;
  problem: string;
}

export interface Continues {
  text(id: string): string;
  /** Typed by the user. Changing what the options wrote takes the options back. */
  set(id: string, text: string): void;
  /** Another question than before: its options are not chosen yet; what the user typed stays. */
  sync(ask: TerminalAsk): void;
  picked(id: string, question: number, option: number): boolean;
  pick(ask: TerminalAsk, question: number, option: number): void;
  /** "Planı onayla". */
  approve(ask: TerminalAsk): void;
  /** Sends the answer; false when it did not go out. */
  submit(store: Store, id: string, now: number): boolean;
  /** Matches what was sent with what the store says now; the copy's id once it is there. */
  settle(store: Store, id: string): string | null;
  sentAt(id: string): number | null;
  problem(id: string): string;
}

/** The options' text in front of what the user typed. */
export function fillAnswer(text: string, old: string, next: string): string {
  const rest = (old && text.startsWith(old) ? text.slice(old.length) : text).trim();
  return next && rest ? `${next}\n${rest}` : next || rest;
}

const written = (ask: TerminalAsk, picks: readonly Set<number>[]): string => {
  const qs = ask.questions ?? [];
  return qs
    .flatMap((q, i) => {
      const labels = [...(picks[i] ?? [])].sort((a, b) => a - b).map((k) => q.options[k]!.label);
      if (!labels.length) return [];
      return [qs.length > 1 && q.text ? `${q.text} ${labels.join(', ')}` : labels.join(', ')];
    })
    .join('\n');
};

const refusals = (store: Store, id: string): number => store.refusals.get(`terminal:${id}`)?.n ?? 0;

export function createContinues(uuid: () => string = () => crypto.randomUUID()): Continues {
  const all = new Map<string, Answer>();
  const of = (id: string): Answer => {
    let a = all.get(id);
    if (!a) {
      a = {
        text: '',
        stamp: '',
        picks: [],
        fill: '',
        press: '',
        sentAt: null,
        refusals: 0,
        problem: '',
      };
      all.set(id, a);
    }
    return a;
  };
  const fill = (a: Answer, next: string): void => {
    a.text = fillAnswer(a.text, a.fill, next);
    a.fill = next;
    a.problem = '';
  };
  return {
    text: (id) => all.get(id)?.text ?? '',
    set(id, text) {
      const a = of(id);
      a.text = text;
      a.problem = '';
      if (text.startsWith(a.fill)) return;
      a.fill = '';
      a.picks = [];
    },
    sync(ask) {
      const a = of(ask.sessionId);
      if (a.stamp === ask.stamp) return;
      if (a.fill) fill(a, '');
      a.stamp = ask.stamp;
      a.picks = [];
    },
    picked: (id, question, option) => all.get(id)?.picks[question]?.has(option) ?? false,
    pick(ask, question, option) {
      const a = of(ask.sessionId);
      const q = ask.questions?.[question];
      if (!q?.options[option]) return;
      const mine = (a.picks[question] ??= new Set());
      const on = mine.has(option);
      if (!q.many) mine.clear();
      if (on) mine.delete(option);
      else mine.add(option);
      fill(a, written(ask, a.picks));
    },
    approve: (ask) => fill(of(ask.sessionId), C.approveText),
    submit(store, id, now) {
      const a = of(id);
      const text = a.text.trim();
      if (!text) return false;
      a.press ||= uuid();
      a.problem = '';
      a.refusals = refusals(store, id);
      // first the mark: the mock answers inside `send`
      a.sentAt = now;
      const ok = store.send({
        type: 'terminal',
        op: 'continue',
        sessionId: id,
        press: a.press,
        stamp: a.stamp,
        text,
      });
      if (!ok) a.sentAt = null;
      return ok;
    },
    settle(store, id) {
      const a = all.get(id);
      if (!a || a.sentAt === null) return null;
      const copy = store.copies.get(a.press);
      if (copy && store.sessions.has(copy)) {
        all.delete(id);
        return copy;
      }
      if (refusals(store, id) > a.refusals) {
        a.sentAt = null;
        a.problem = store.refusals.get(`terminal:${id}`)?.message ?? '';
      }
      return null;
    },
    sentAt: (id) => all.get(id)?.sentAt ?? null,
    problem: (id) => all.get(id)?.problem ?? '',
  };
}

/**
 * Changes with everything the bridge's answer depends on: the job itself, its subagents, the copies that
 * run, the projects.
 */
export function askSig(store: Pick<FleetStore, 'sessions' | 'projects'>, s: FleetSession): string {
  let subs = 0;
  let copies = 0;
  for (const x of store.sessions.values()) {
    if (!isLive(x)) continue;
    if (x.from) copies++;
    else if (x.requestId === s.id && x.status === 'running') subs++;
  }
  return [s.updatedAt, s.status, s.lastLine, s.turns, subs, copies, store.projects.size].join('|');
}

export interface ContinueState {
  /** Shows the question and the answer's field. */
  form: boolean;
  /** The copy to open instead ('' none). */
  copy: string;
  note: string;
  warn: boolean;
  /** The button starts the copy. */
  can: boolean;
  busy: boolean;
}

/** What the form offers. `readAt`: when the question was asked for. */
export function continueState(
  s: FleetSession,
  ask: TerminalAsk | undefined,
  o: {
    text: string;
    connected: boolean;
    sentAt: number | null;
    problem: string;
    readAt: number;
    now: number;
  },
): ContinueState {
  const out: ContinueState = {
    form: false,
    copy: '',
    note: '',
    warn: false,
    can: false,
    busy: false,
  };
  if (s.continued) return { ...out, copy: s.continued, note: C.continued };
  if (!o.connected) return { ...out, form: !!ask, note: C.offline, warn: true };
  if (!ask) {
    const late = o.now - o.readAt > C.unreadMs;
    return { ...out, note: late ? C.unread : C.loading, warn: late };
  }
  const form = ask.kind !== 'none';
  if (ask.why)
    return { ...out, form, copy: ask.copy ?? '', note: C.why[ask.why], warn: ask.why !== 'copied' };
  const typed = o.text.trim() !== '';
  if (o.sentAt !== null) {
    const late = o.now - o.sentAt > C.lateMs;
    return { ...out, form, note: late ? C.late : '', warn: late, can: late && typed, busy: !late };
  }
  return { ...out, form, note: o.problem, warn: o.problem !== '', can: form && typed };
}

/** A copy that stopped only because it used up the turns of one run. */
export const outOfTurns = (s: Pick<FleetSession, 'from' | 'status' | 'reason'>): boolean =>
  s.from !== undefined && s.status === 'error' && /max_turns/.test(s.reason ?? '');

/** What continues the job in a terminal; a subagent has no conversation of its own. */
export const terminalCommand = (id: string): string => C.terminal.command(id.split('.')[0]!);
