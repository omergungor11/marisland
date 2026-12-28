/**
 * Giving a job from the map (TASK-758): which step the card shows, read off one general conversation
 * of the store. Pure, no DOM; `ui/give.ts` draws it and holds the one conversation it is about.
 *
 *   write → think → plan → started
 *                 ↘ ask · answer · refused · failed   (what else an answer can be)
 *
 * The last message decides. An earlier plan of the same conversation that nobody approved stays
 * reachable (`plan: true`), because the bridge would still take it: the newest route counts.
 */
import { CHAT_VIEW as V } from '../content/chat.ts';
import { GIVE as G } from '../content/frame.ts';
import { chatAvail, turnView, type ChatAvail } from './chat-view.ts';
import type { FleetStore } from './client.ts';
import type { ChatTurn, RouteRun } from './protocol.ts';
import { cardModel, runOf, supersededTurns, type CardModel } from './route-view.ts';

/** What the user chose over the last answer: a message to the conversation, or its plan. */
export type GiveView = '' | 'edit' | 'plan';

export interface GiveInput {
  avail: ChatAvail;
  /** The conversation the card is about, '' none. */
  chat: string;
  /** A message is on its way: the store does not have it yet. */
  sending: boolean;
  /** Unset: not here yet (`open` was not answered). */
  turns: readonly ChatTurn[] | undefined;
  routes: readonly RouteRun[] | undefined;
  view: GiveView;
}

export type GiveStep =
  | { kind: 'write' }
  | { kind: 'blocked'; avail: Exclude<ChatAvail, 'ok'> }
  | { kind: 'load' }
  /** `doing`: what it reads now, '' not known; `sent`: the user's message. */
  | { kind: 'think'; doing: string; sent: string }
  /** `asks`: a question that came with the plan. */
  | { kind: 'plan'; turn: string; title: string; asks: string }
  | { kind: 'edit'; plan: boolean }
  | { kind: 'ask'; lead: string; text: string; options: readonly string[]; plan: boolean }
  | { kind: 'answer'; text: string; plan: boolean }
  | { kind: 'refused'; why: string; sent: string; plan: boolean }
  | { kind: 'failed'; why: string; sent: string; plan: boolean }
  | { kind: 'started'; run: string; title: string };

export function giveStep(i: GiveInput): GiveStep {
  if (i.sending) return { kind: 'think', doing: '', sent: '' };
  if (!i.chat) return i.avail === 'ok' ? { kind: 'write' } : { kind: 'blocked', avail: i.avail };
  const last = i.turns?.at(-1);
  if (!last) return i.avail === 'ok' ? { kind: 'load' } : { kind: 'blocked', avail: i.avail };
  if (last.status === 'running') {
    const doing = last.doing === undefined ? '' : (V.doing[last.doing] ?? '');
    return { kind: 'think', doing, sent: last.prompt };
  }
  const routed = i.turns?.filter((t) => t.route).at(-1);
  const run = routed && runOf(i.routes, i.chat, routed.id);
  if (run) return { kind: 'started', run: run.id, title: run.route.title };
  const plan = !!routed;
  if (i.view === 'edit') return { kind: 'edit', plan };
  if (routed?.route && (routed === last || i.view === 'plan'))
    return {
      kind: 'plan',
      turn: routed.id,
      title: routed.route.title,
      asks: routed.question?.text ?? '',
    };
  if (last.status !== 'done') {
    const why = turnView(last).state.replace(`${V.errorHead} `, '');
    return { kind: 'failed', why, sent: last.prompt, plan };
  }
  if (last.routeRefused)
    return { kind: 'refused', why: last.routeRefused, sent: last.prompt, plan };
  if (last.question)
    return {
      kind: 'ask',
      lead: last.reply ?? '',
      text: last.question.text,
      options: last.question.options ?? [],
      plan,
    };
  return { kind: 'answer', text: last.reply ?? '', plan };
}

/**
 * The card needs its tall box: there is something to read before the next press. Without chat the way
 * out ("İşi bir adaya kendin ver") stands under the sentence.
 */
export const giveIsHigh = (s: GiveStep): boolean =>
  s.kind === 'blocked'
    ? s.avail !== 'offline'
    : !['write', 'load', 'think', 'started'].includes(s.kind);

/** What a screen reader is told when the step comes up; '' nothing. `sample`: the data is invented. */
export function giveSays(s: GiveStep, sample = false): string {
  switch (s.kind) {
    case 'think':
      return G.think.head;
    case 'plan':
      return G.plan.says(s.title);
    case 'ask':
      return `${G.ask.head}: ${s.text}`;
    case 'answer':
      return G.answer.says;
    case 'refused':
    case 'failed':
      return `${G[s.kind].head}. ${s.why}`;
    case 'started':
      return sample ? G.started.sampleSays(s.title) : G.started.says(s.title);
    default:
      return '';
  }
}

/** The plan card of that turn, as the store has it now; null: no plan there. */
export function givePlan(
  store: FleetStore,
  chat: string,
  turn: string,
  tzMin: number,
): CardModel | null {
  const turns = store.chatTurns(chat);
  const route = turns?.find((t) => t.id === turn)?.route;
  if (!turns || !route) return null;
  const run = runOf(store.chat?.routes, chat, turn);
  const a = chatAvail(store);
  return cardModel({
    chat,
    turn,
    route,
    ...(run ? { run } : {}),
    superseded: supersededTurns(turns).has(turn),
    blocked: a === 'ok' ? '' : a === 'offline' ? 'offline' : 'off',
    hasJob: !!run && jobOfRun(store, run) !== '',
    brandName: (id) => store.brands?.find((b) => b.id === id)?.name,
    projectName: (id) => store.projects.get(id)?.name,
    tzMin,
  });
}

/** The job of a run once İşler can show it, else ''. */
export const jobOfRun = (store: FleetStore, run: RouteRun): string =>
  store.requests.has(run.id) ||
  run.steps.some((s) => s.sessionId !== undefined && store.sessions.has(s.sessionId))
    ? run.id
    : '';

/** What this tab remembers over a reload. */
export interface GiveMark {
  chat: string;
  view: GiveView;
  /** The field. */
  text: string;
}

export function parseGiveMark(raw: string | null): GiveMark {
  let v: Partial<Record<keyof GiveMark, unknown>> = {};
  try {
    v = (JSON.parse(raw ?? '{}') ?? {}) as typeof v;
  } catch {
    // not ours: as if nothing was kept
  }
  const str = (x: unknown): string => (typeof x === 'string' ? x : '');
  return {
    chat: str(v.chat),
    view: v.view === 'edit' || v.view === 'plan' ? v.view : '',
    text: str(v.text),
  };
}
