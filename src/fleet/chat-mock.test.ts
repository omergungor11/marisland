import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT, RECIPE_WHY } from '../content/chat.ts';
import { FLEET_MOCK_PROJECTS } from '../content/fleet.ts';
import { CHAT_MOCK_IDS } from './chat-mock.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState } from './client.ts';
import type { ChatTurn, FleetChat, FleetEvent } from './protocol.ts';

const NOW = Date.UTC(2026, 11, 26, 12);
const mock = (frozen = true): ReturnType<typeof createFleetClient> =>
  createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen });
const ID = '00000000-0000-4000-8000-000000000001';
afterEach(() => vi.useRealTimers());

describe('conversations in the store (TASK-739)', () => {
  it('sample data: every state of a turn, brands that exist, newest first', () => {
    const c = mock();
    const chats = c.chat!.chats;
    expect(c.chat!.enabled).toBe(true);
    expect(chats.map((x) => x.updatedAt)).toEqual(
      chats.map((x) => x.updatedAt).sort((a, b) => b - a),
    );
    const brands = FLEET_MOCK_PROJECTS.brands.map((b) => b.id as string);
    for (const x of chats) if (x.brand) expect(brands).toContain(x.brand);
    expect(c.chatTurns(CHAT_MOCK_IDS.route)).toBeUndefined();
    const all = Object.values(CHAT_MOCK_IDS).flatMap((id) => {
      c.send({ type: 'chat', op: 'open', id });
      return c.chatTurns(id)!;
    });
    expect(new Set(all.map((t) => t.status))).toEqual(
      new Set(['running', 'done', 'stopped', 'error', 'interrupted']),
    );
    expect(all.some((t) => t.route) && all.some((t) => t.question)).toBe(true);
    expect(all.some((t) => t.plain)).toBe(true);
    // TASK-740: both sides of "research first", an estimate that is known and one that is not
    const routes = all.flatMap((t) => t.route ?? []);
    expect(new Set(routes.map((r) => r.research.state))).toEqual(
      new Set(['planned', 'added', 'skipped']),
    );
    expect(new Set(routes.map((r) => r.estimate.ms !== undefined))).toEqual(new Set([true, false]));
    for (const r of routes) {
      expect(brands).toContain(r.brand);
      expect(r.steps.every((x) => x.task && x.gives)).toBe(true);
      expect(r.capUsd).toBe(r.steps.length * CHAT.limits.stepUsd);
    }
    expect(all.filter((t) => t.routeRefused).every((t) => !t.route)).toBe(true);
    expect(all.some((t) => t.routeRefused)).toBe(true);
    c.dispose();
  });

  it('new, answer, stop, delete and the refusals of the bridge', () => {
    vi.useFakeTimers();
    const c = mock(false);
    const why = (): string | undefined => c.refusals.get('chat')?.message;
    c.send({ type: 'chat', op: 'new', id: ID, brand: 'ornek-kahve', prompt: 'Selam' });
    expect(c.chatTurns(ID)).toMatchObject([{ status: 'running', prompt: 'Selam' }]);
    c.send({ type: 'chat', op: 'send', id: ID, prompt: 'b' });
    expect(why()).toBe(CHAT.why.busy);
    vi.advanceTimersByTime(3000);
    expect(c.chatTurns(ID)).toMatchObject([{ status: 'done', reply: expect.any(String) }]);
    expect(c.chat!.chats[0]).toMatchObject({ id: ID, status: 'done', turns: 1 });
    c.send({ type: 'chat', op: 'send', id: ID, prompt: 'c' });
    c.send({ type: 'chat', op: 'stop', id: ID });
    vi.advanceTimersByTime(3000);
    expect(c.chatTurns(ID)!.map((t) => t.status)).toEqual(['done', 'stopped']);
    c.send({ type: 'chat', op: 'remove', id: ID });
    expect(c.chatTurns(ID)).toBeUndefined();
    expect(c.chat!.chats.some((x) => x.id === ID)).toBe(false);
    c.send({ type: 'chat', op: 'open', id: ID });
    expect(why()).toBe(CHAT.why.unknown);
    c.dispose();
  });

  it('approved routes: one finished, one paused, one running, each with a job to open', () => {
    const c = mock();
    const runs = c.chat!.routes!;
    expect(runs.map((r) => r.status).sort()).toEqual(['done', 'interrupted', 'paused', 'running']);
    for (const r of runs) {
      expect(c.requests.has(r.id)).toBe(true);
      expect(r.steps).toHaveLength(r.route.steps.length);
      for (const s of r.steps) if (s.sessionId) expect(c.sessions.has(s.sessionId)).toBe(true);
      expect(r.costUsd).toBeLessThanOrEqual(r.route.capUsd);
    }
    expect(mock().chat).toEqual(c.chat);
    c.dispose();
  });

  it('approve starts exactly the shown card, once; the run walks its steps', () => {
    vi.useFakeTimers();
    const c = mock(false);
    const chat = CHAT_MOCK_IDS.route;
    c.send({ type: 'chat', op: 'open', id: chat });
    const t = c.chatTurns(chat)!.find((x) => x.route)!;
    const of = () => c.chat!.routes!.filter((r) => r.turn === t.id);
    c.send({ type: 'chat', op: 'approve', id: chat, turn: t.id, key: 'x' });
    expect(of()).toEqual([]);
    expect(c.refusals.get('chat')?.n).toBe(1);
    const approve = {
      type: 'chat',
      op: 'approve',
      id: chat,
      turn: t.id,
      key: t.route!.key,
    } as const;
    c.send(approve);
    c.send(approve);
    expect(of()).toHaveLength(1);
    expect(of()[0].steps.map((s) => s.state)).toEqual(['running', 'planned', 'planned']);
    vi.advanceTimersByTime(3000);
    expect(of()[0].steps.map((s) => s.state)).toEqual(['done', 'running', 'planned']);
    vi.advanceTimersByTime(6000);
    expect(of()[0]).toMatchObject({ status: 'done' });
    c.dispose();
  });

  it('a paused route goes on only when told to; a stopped one stays stopped', () => {
    vi.useFakeTimers();
    const c = mock(false);
    const paused = () => c.chat!.routes!.find((r) => r.id === 'req-chain')!;
    vi.advanceTimersByTime(60_000);
    expect(paused().status).toBe('paused');
    c.send({ type: 'chat', op: 'route-go', run: 'req-chain' });
    expect(paused()).toMatchObject({ status: 'running' });
    expect(paused().why).toBeUndefined();
    expect(paused().steps.map((s) => s.state)).toEqual(['done', 'running']);
    c.send({ type: 'chat', op: 'route-stop', run: 'req-chain' });
    vi.advanceTimersByTime(60_000);
    expect(paused().status).toBe('stopped');
    expect(paused().steps.map((s) => s.state)).toEqual(['done', 'stopped']);
    c.send({ type: 'chat', op: 'route-go', run: 'req-chain' });
    expect(paused().status).toBe('stopped');
    c.dispose();
  });

  it('frozen: a new message stays running', () => {
    vi.useFakeTimers();
    const c = mock();
    c.send({ type: 'chat', op: 'new', id: ID, prompt: 'Selam' });
    vi.advanceTimersByTime(60_000);
    expect(c.chatTurns(ID)).toMatchObject([{ status: 'running' }]);
    c.dispose();
  });

  it('a turn of a conversation that was not opened does not look like all of it', () => {
    const st = emptyFleetState();
    const chat = { id: ID, title: 't', updatedAt: 1, turns: 2, status: 'done' } as FleetChat;
    const turn = { id: 'x', prompt: 'p', status: 'done', at: 1 } as ChatTurn;
    const snapshot = (more: object): FleetEvent =>
      ({ type: 'snapshot', bridge: {}, sessions: [], requests: [], ...more }) as never;
    applyFleetEvent(st, snapshot({ chat: { enabled: true, chats: [] } }));
    applyFleetEvent(st, { type: 'chat', chat, turn });
    expect(st.chat!.chats).toEqual([chat]);
    expect(st.chatTurns.get(ID)).toBeUndefined();
    applyFleetEvent(st, { type: 'chat-turns', id: ID, turns: [turn] });
    // a reconnect may have missed turns: they are asked for again
    applyFleetEvent(st, snapshot({}));
    expect(st.chat).toBeUndefined();
    expect(st.chatTurns.size).toBe(0);
  });
});

describe('what the agent learns (TASK-747)', () => {
  it('“Ekle” and “Geç” decide a proposed fact once', () => {
    const c = mock();
    const id = CHAT_MOCK_IDS.facts;
    c.send({ type: 'chat', op: 'open', id });
    const turn = (): ChatTurn => c.chatTurns(id)![0]!;
    const press = (n: number, add: boolean): void =>
      void c.send({ type: 'chat', op: 'fact', id, turn: turn().id, n, add });
    press(1, true);
    press(2, false);
    expect(turn().facts!.map((f) => f.state)).toEqual(['added', 'added', 'skipped']);
    press(2, true);
    expect(c.refusals.get('chat')?.message).toBe(CHAT.why.fact.decided.skipped);
    c.dispose();
  });

  it('a brand’s page lists its finished jobs; the done route leads to its conversation', () => {
    const c = mock();
    c.send({ type: 'knowledge', op: 'open', brand: 'ornek-kahve' });
    const jobs = c.knowledge!.open!.history!;
    expect(jobs.map((j) => j.at)).toEqual(jobs.map((j) => j.at).sort((a, b) => b - a));
    const linked = jobs.map((j) => c.chat!.routes!.find((r) => r.id === j.run)?.chat);
    expect(linked).toEqual([CHAT_MOCK_IDS.done, undefined]);
    c.dispose();
  });

  it('recipes: keep the finished run, run it without starting anything, remove', () => {
    const c = mock();
    const why = (): string | undefined => c.refusals.get('chat')?.message;
    const list = () => c.chat!.recipes!;
    expect(list().map((r) => !!r.why)).toEqual([false, false, true]);
    const kept = list()[0];
    c.send({ type: 'chat', op: 'recipe-save', run: kept.from, name: 'x' });
    expect(why()).toBe(RECIPE_WHY.kept);
    c.send({ type: 'chat', op: 'recipe-remove', recipe: kept.id });
    expect(list()).toHaveLength(2);
    c.send({ type: 'chat', op: 'recipe-save', run: kept.from, name: 'Yol' });
    expect(list()[0]).toMatchObject({ name: 'Yol', from: kept.from, islands: ['coding', 'qa'] });
    const runs = c.chat!.routes!.length;
    c.send({ type: 'chat', op: 'recipe-run', recipe: list()[0].id, id: ID });
    expect(c.chatTurns(ID)![0].route).toMatchObject({ research: { state: 'added' } });
    expect(c.chat!.routes).toHaveLength(runs);
    c.send({ type: 'chat', op: 'recipe-run', recipe: list().at(-1)!.id, id: 'y' });
    expect(why()).toBe(RECIPE_WHY.brand);
    c.dispose();
  });
});
