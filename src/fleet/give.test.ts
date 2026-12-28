import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT, CHAT_VIEW, ROUTE_WHY } from '../content/chat.ts';
import { GIVE as G } from '../content/frame.ts';
import { CHAT_MOCK_IDS, GIVE_MOCK_TEXTS as TEXTS } from './chat-mock.ts';
import { createFleetClient, type FleetStore } from './client.ts';
import { storeCounts } from './counts.ts';
import {
  giveIsHigh,
  givePlan,
  giveSays,
  giveStep,
  parseGiveMark,
  type GiveInput,
  type GiveStep,
} from './give.ts';

const NOW = Date.UTC(2026, 11, 28, 12);
const ID = '00000000-0000-4000-8000-000000000001';
const client = (frozen = false): FleetStore =>
  createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen });
/** The step a store shows for a conversation, as the card asks for it. */
const step = (s: FleetStore, chat: string, more: Partial<GiveInput> = {}): GiveStep =>
  giveStep({
    avail: 'ok',
    chat,
    sending: false,
    turns: s.chatTurns(chat),
    routes: s.chat?.routes,
    view: '',
    ...more,
  });
const sample = (chat: string): GiveStep => {
  const s = client(true);
  s.send({ type: 'chat', op: 'open', id: chat });
  return step(s, chat);
};
/** Sends an invented text and waits for the mock's answer. */
const answered = (text: string): [FleetStore, GiveStep] => {
  vi.useFakeTimers();
  const s = client();
  s.send({ type: 'chat', op: 'new', id: ID, prompt: text });
  vi.advanceTimersByTime(3000);
  return [s, step(s, ID)];
};
afterEach(() => vi.useRealTimers());

describe('giving a job from the map (TASK-758)', () => {
  it('write, thinking, plan, started: one conversation of the store', () => {
    vi.useFakeTimers();
    const s = client();
    expect(step(s, '')).toEqual({ kind: 'write' });
    expect(step(s, '', { sending: true })).toEqual({ kind: 'think', doing: '', sent: '' });
    s.send({ type: 'chat', op: 'new', id: ID, prompt: TEXTS.plan });
    expect(step(s, ID)).toEqual({ kind: 'think', doing: '', sent: TEXTS.plan });
    vi.advanceTimersByTime(1000);
    expect(step(s, ID)).toMatchObject({ kind: 'think', doing: CHAT_VIEW.doing.Read });
    vi.advanceTimersByTime(2000);
    const plan = step(s, ID);
    if (plan.kind !== 'plan') throw new Error(plan.kind);
    const before = storeCounts(s, NOW, 0).running;
    const m = givePlan(s, ID, plan.turn, 0)!;
    s.send({ type: 'chat', op: 'approve', id: ID, turn: m.ids.turn, key: m.ids.key });
    expect(step(s, ID)).toMatchObject({ kind: 'started', title: m.title });
    // the running count goes up by itself, and there is a job to open
    expect(storeCounts(s, NOW, 0).running).toBe(before + 1);
    expect(givePlan(s, ID, plan.turn, 0)!.buttons).toContain('job');
    s.dispose();
  });

  it('the plan names the key of exactly the route in the store', () => {
    const [s, plan] = answered(TEXTS.plan);
    if (plan.kind !== 'plan') throw new Error(plan.kind);
    const route = s.chatTurns(ID)!.at(-1)!.route!;
    const m = givePlan(s, ID, plan.turn, 0)!;
    expect(m.ids).toMatchObject({ chat: ID, turn: plan.turn, key: route.key });
    expect(m.buttons).toEqual(['approve']);
    expect(givePlan(s, ID, 'nope', 0)).toBeNull();
    // a change asked for: a new plan with a key of its own, the old one is not offered
    s.send({ type: 'chat', op: 'send', id: ID, prompt: 'Görsel istemiyorum' });
    vi.advanceTimersByTime(3000);
    const next = step(s, ID);
    if (next.kind !== 'plan') throw new Error(next.kind);
    expect(next.turn).not.toBe(plan.turn);
    expect(givePlan(s, ID, next.turn, 0)!.ids.key).not.toBe(route.key);
    s.dispose();
  });

  it('every other kind of answer', () => {
    expect(answered(TEXTS.ask)[1]).toMatchObject({
      kind: 'ask',
      text: expect.any(String),
      options: [expect.any(String), expect.any(String)],
      plan: false,
    });
    expect(answered(TEXTS.askOpen)[1]).toMatchObject({ kind: 'ask', options: [] });
    expect(answered(TEXTS.answer)[1]).toMatchObject({ kind: 'answer', text: expect.any(String) });
    expect(answered(TEXTS.refused)[1]).toMatchObject({
      kind: 'refused',
      why: ROUTE_WHY.project,
      sent: TEXTS.refused,
    });
    expect(answered(TEXTS.time)[1]).toMatchObject({
      kind: 'failed',
      why: CHAT.reasons.time,
      sent: TEXTS.time,
    });
    expect(answered(TEXTS.budget)[1]).toMatchObject({ kind: 'failed', why: CHAT.reasons.budget });
    expect(sample(CHAT_MOCK_IDS.cut)).toMatchObject({ kind: 'failed', why: CHAT.interrupted });
  });

  it('a message without a plan keeps the way back to the plan before it', () => {
    const [s, plan] = answered(TEXTS.plan);
    if (plan.kind !== 'plan') throw new Error(plan.kind);
    expect(step(s, ID, { view: 'edit' })).toEqual({ kind: 'edit', plan: true });
    s.send({ type: 'chat', op: 'send', id: ID, prompt: TEXTS.answer });
    // what was asked for last is what counts while it runs
    expect(step(s, ID, { view: 'plan' }).kind).toBe('think');
    vi.advanceTimersByTime(3000);
    expect(step(s, ID)).toMatchObject({ kind: 'answer', plan: true });
    expect(step(s, ID, { view: 'plan' })).toMatchObject({ kind: 'plan', turn: plan.turn });
    s.dispose();
  });

  it('says what is missing before anything is typed; a step on screen outlives it', () => {
    const s = client(true);
    for (const avail of ['off', 'old', 'offline'] as const) {
      expect(step(s, '', { avail })).toEqual({ kind: 'blocked', avail });
      expect(G.blocked[avail]).toMatch(/\.$/);
    }
    s.send({ type: 'chat', op: 'open', id: CHAT_MOCK_IDS.route });
    expect(step(s, CHAT_MOCK_IDS.route, { avail: 'offline' }).kind).toBe('plan');
    // its turns were not asked for yet (a reload)
    expect(step(s, CHAT_MOCK_IDS.question)).toEqual({ kind: 'load' });
    // and cannot be while the bridge is gone
    expect(step(s, CHAT_MOCK_IDS.question, { avail: 'offline' }).kind).toBe('blocked');
  });

  it('a question that comes with a plan is said with it', () => {
    const turns = [
      { ...client(true).chat!.routes![0], id: 't', prompt: 'p', status: 'done', at: 1 },
    ] as never;
    expect(
      giveStep({
        avail: 'ok',
        chat: 'c',
        sending: false,
        turns: [{ ...(turns[0] as object), question: { text: 'Hangi dil?' } }] as never,
        routes: [],
        view: '',
      }),
    ).toMatchObject({ kind: 'plan', asks: 'Hangi dil?' });
  });

  it('two sizes only: the box stays low while nothing has to be read', () => {
    const kinds = [
      { kind: 'write' },
      { kind: 'load' },
      { kind: 'think', doing: '', sent: '' },
      { kind: 'started', run: 'r', title: 't' },
    ] as const;
    for (const k of kinds) expect(giveIsHigh(k)).toBe(false);
    expect(giveIsHigh({ kind: 'plan', turn: 't', title: 'x', asks: '' })).toBe(true);
    // "Nasıl açılır?" and the way out stand under the sentence
    for (const avail of ['offline', 'old', 'off'] as const)
      expect(giveIsHigh({ kind: 'blocked', avail })).toBe(true);
    expect(giveIsHigh({ kind: 'failed', why: 'w', sent: '', plan: false })).toBe(true);
    // one sentence per step for a screen reader
    expect(giveSays({ kind: 'plan', turn: 't', title: 'x', asks: '' })).toContain('x');
    expect(giveSays({ kind: 'write' })).toBe('');
    const started = { kind: 'started', run: 'r', title: 'x' } as const;
    expect(giveSays(started)).toBe('İş başladı: x');
    // invented data never claims that a job started
    expect(giveSays(started, true)).toMatch(/^Örnek iş/);
  });

  it('what this tab remembers is read with care', () => {
    expect(parseGiveMark(null)).toEqual({ chat: '', view: '', text: '' });
    expect(parseGiveMark('{')).toEqual({ chat: '', view: '', text: '' });
    expect(parseGiveMark('{"chat":5,"view":"x","text":[]}')).toEqual({
      chat: '',
      view: '',
      text: '',
    });
    const mark = { chat: ID, view: 'edit', text: 'a' } as const;
    expect(parseGiveMark(JSON.stringify(mark))).toEqual(mark);
  });
});
