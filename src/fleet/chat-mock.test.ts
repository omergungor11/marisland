import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT } from '../content/chat.ts';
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
    expect(routes.map((r) => r.research.state)).toEqual(['added', 'skipped']);
    expect(routes.map((r) => r.estimate.ms !== undefined)).toEqual([true, false]);
    for (const r of routes) {
      expect(brands).toContain(r.brand);
      expect(r.steps.every((x) => x.task && x.gives)).toBe(true);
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
