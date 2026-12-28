/**
 * What the Sohbet tab says (TASK-743): whether it can be used, what a turn is, what a key does in
 * the message field. Pure, no DOM.
 */
import { CHAT, CHAT_VIEW as V } from '../content/chat.ts';
import type { HowTo } from '../content/program.ts';
import type { FleetMode } from './client.ts';
import type { ChatState, ChatTurn } from './protocol.ts';

export type ChatAvail = 'ok' | 'offline' | 'old' | 'off';

export function chatAvail(s: { mode: FleetMode; connected: boolean; chat?: ChatState }): ChatAvail {
  if (s.mode === 'off' || (s.mode === 'live' && !s.connected)) return 'offline';
  if (!s.chat) return 'old';
  return s.chat.enabled ? 'ok' : 'off';
}

export const availText: Record<Exclude<ChatAvail, 'ok'>, string> = {
  offline: V.offline,
  old: V.old,
  off: V.off,
};
/** Which "Nasıl açılır?" stands under it. */
export const availHow = { offline: 'program', old: 'old', off: 'chat' } as const satisfies Record<
  Exclude<ChatAvail, 'ok'>,
  HowTo
>;

/** The lines of a turn under its answer; every text is plain, the caller escapes it. */
export interface TurnView {
  /** What it is doing, how it ended when not with an answer. */
  state: string;
  /** Claude's own message, for the panel only. */
  detail: string;
  bad: boolean;
  /** The answer was not in the agreed form. */
  plain: string;
  refused: string;
}

export function turnView(t: ChatTurn): TurnView {
  const state =
    t.status === 'running'
      ? ((t.doing !== undefined ? V.doing[t.doing] : undefined) ?? V.busy)
      : t.status === 'stopped'
        ? CHAT.stopped
        : t.status === 'interrupted'
          ? CHAT.interrupted
          : t.status === 'error'
            ? `${V.errorHead} ${CHAT.reasons[t.reason ?? 'failed']}`
            : '';
  return {
    state,
    detail: t.status === 'error' ? (t.detail ?? '') : '',
    bad: t.status === 'error',
    plain: t.plain ? CHAT.plain : '',
    refused: t.routeRefused ?? '',
  };
}

/** A conversation has something no page has shown yet (TASK-751): the tab shows a mark. */
export const hasUnread = (s: ChatState | undefined): boolean => !!s?.chats.some((c) => c.unread);

export type KeyAct = 'send' | 'none' | 'eat';

/**
 * A key in the message field. `send`: Enter. `eat`: a held Enter, nothing happens. `none`: the
 * field keeps the key (Shift+Enter breaks the line; Enter that ends an IME composition is not ours;
 * Safari reports that one only as key code 229).
 */
export function composerKey(e: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
  repeat: boolean;
}): KeyAct {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return 'none';
  return e.repeat ? 'eat' : 'send';
}

/** The message as it can be sent, or why not. */
export function messageError(text: string): string {
  if (!text.trim()) return CHAT.why.empty;
  return text.length > CHAT.limits.prompt ? CHAT.why.long(CHAT.limits.prompt) : '';
}

/** Scrolled to the end, or close enough that new text should stay in view. */
export const atEnd = (b: { scrollHeight: number; scrollTop: number; clientHeight: number }) =>
  b.scrollHeight - b.scrollTop - b.clientHeight < 24;
