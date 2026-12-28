import { describe, expect, it } from 'vitest';
import { CHAT, CHAT_VIEW as V } from '../content/chat.ts';
import { SHOT_PRESETS } from '../content/shots.ts';
import { CHAT_MOCK_IDS } from './chat-mock.ts';
import { atEnd, chatAvail, composerKey, messageError, turnView } from './chat-view.ts';
import type { ChatTurn } from './protocol.ts';

const turn = (more: Partial<ChatTurn>): ChatTurn => ({
  id: 't',
  prompt: 'p',
  status: 'done',
  at: 0,
  ...more,
});
const key = (more: object) => ({
  key: 'Enter',
  shiftKey: false,
  isComposing: false,
  keyCode: 13,
  repeat: false,
  ...more,
});

describe('the Sohbet tab (TASK-743)', () => {
  it('says why it cannot be used: offline, an older bridge, switched off', () => {
    const chat = { enabled: true, chats: [] };
    expect(chatAvail({ mode: 'mock', connected: true, chat })).toBe('ok');
    expect(chatAvail({ mode: 'live', connected: false, chat })).toBe('offline');
    expect(chatAvail({ mode: 'off', connected: false })).toBe('offline');
    expect(chatAvail({ mode: 'live', connected: true })).toBe('old');
    expect(chatAvail({ mode: 'live', connected: true, chat: { ...chat, enabled: false } })).toBe(
      'off',
    );
  });

  it('has words for every state of a turn', () => {
    expect(turnView(turn({ status: 'running', doing: 'Grep' })).state).toBe(V.doing.Grep);
    expect(turnView(turn({ status: 'running' })).state).toBe(V.busy);
    expect(turnView(turn({})).state).toBe('');
    expect(turnView(turn({ status: 'stopped' })).state).toBe(CHAT.stopped);
    expect(turnView(turn({ status: 'interrupted' })).state).toBe(CHAT.interrupted);
    const failed = turnView(turn({ status: 'error', reason: 'budget', detail: 'd' }));
    expect(failed).toMatchObject({ bad: true, detail: 'd' });
    expect(failed.state).toContain(CHAT.reasons.budget);
    expect(turnView(turn({ plain: true, routeRefused: 'x' }))).toMatchObject({
      plain: CHAT.plain,
      refused: 'x',
    });
  });

  it('Enter sends; Shift+Enter, IME composition and a held key do not', () => {
    expect(composerKey(key({}))).toBe('send');
    expect(composerKey(key({ shiftKey: true }))).toBe('none');
    expect(composerKey(key({ isComposing: true }))).toBe('none');
    expect(composerKey(key({ keyCode: 229 }))).toBe('none');
    expect(composerKey(key({ repeat: true }))).toBe('eat');
    expect(composerKey(key({ key: 'a' }))).toBe('none');
  });

  it('refuses an empty and a too long message', () => {
    expect(messageError('  \n')).toBe(CHAT.why.empty);
    expect(messageError('a'.repeat(CHAT.limits.prompt + 1))).toBe(
      CHAT.why.long(CHAT.limits.prompt),
    );
    expect(messageError('selam')).toBe('');
  });

  it('follows new text only from the end', () => {
    expect(atEnd({ scrollHeight: 500, scrollTop: 290, clientHeight: 200 })).toBe(true);
    expect(atEnd({ scrollHeight: 500, scrollTop: 100, clientHeight: 200 })).toBe(false);
  });

  it('shot presets name conversations of the mock', () => {
    const ids: string[] = Object.values(CHAT_MOCK_IDS);
    const args = SHOT_PRESETS.filter((s) => s.admin?.startsWith('sohbet:')).map((s) =>
      s.admin!.slice(7),
    );
    expect(args).toHaveLength(20);
    // TASK-758: the command card's steps, too (any other text is sent, in the mock only)
    const gives = SHOT_PRESETS.flatMap(
      (s) => s.fleetGive ?? s.admin?.match(/^yeni:(.+)/)?.[1] ?? [],
    );
    for (const g of gives.filter((x) => x.startsWith('0000'))) expect(ids).toContain(g);
    expect(gives.length).toBeGreaterThan(9);
    for (const a of args) if (!a.startsWith('@')) expect(ids).toContain(a);
    for (const a of args) if (a.startsWith('@ad,')) expect(ids).toContain(a.slice(4));
  });
});
