/**
 * `?fleet=mock` conversations (TASK-739): one of every state a turn can have, all invented, and the
 * panel's commands answered offline with the bridge's refusals. No clock: times are offsets from the
 * `now` passed in; `frozen`: a new message stays `running`.
 */
import { CHAT } from '../content/chat.ts';
import {
  draftTitle,
  type ChatCommand,
  type ChatEvent,
  type ChatState,
  type ChatTurn,
  type FleetChat,
  type FleetEvent,
} from './protocol.ts';

const MIN = 60_000;
const W = CHAT.why;
const id = (n: number): string => `00000000-0000-4000-8000-0000000007${n}0`;
/** Ids of the sample conversations, for shots and tests. */
export const CHAT_MOCK_IDS = { route: id(1), question: id(2), cut: id(3), running: id(4) } as const;

type Sample = Omit<ChatTurn, 'id' | 'at' | 'endedAt'> & { agoMin: number; tookS?: number };
interface Conversation extends Pick<FleetChat, 'id' | 'brand' | 'closed' | 'costOpen'> {
  turns: Sample[];
}

const SAMPLES: Conversation[] = [
  {
    id: CHAT_MOCK_IDS.route,
    turns: [
      {
        agoMin: 34,
        tookS: 21,
        status: 'done',
        prompt: 'Bu hafta hangi markayla ilgilenmeliyim?',
        reply:
          'Örnek Kahve’nin kış menüsü iki haftadır bekliyor; Deneme Berber’de açık iş yok. Önce Örnek Kahve derim.',
        costUsd: 0.06,
      },
      {
        agoMin: 31,
        tookS: 38,
        status: 'done',
        prompt: 'Tamam, Örnek Kahve için kış kampanyası hazırlansın.',
        reply:
          'Önce benzer kampanyalara bakılsın, sonra görsel yön çıksın, en son metinler yazılsın.',
        route: {
          title: 'Örnek Kahve kış kampanyası',
          steps: [
            {
              island: 'research',
              task: 'Küçük kahve dükkânlarının kış kampanyalarından beş örnek bul, neyin işe yaradığını yaz.',
            },
            {
              island: 'design',
              task: 'Araştırmaya göre iki görsel yön öner: renk, fotoğraf dili, afiş düzeni.',
            },
            {
              island: 'marketing',
              task: 'Seçilen yöne göre üç sosyal medya metni ve bir vitrin yazısı yaz.',
            },
          ],
        },
        costUsd: 0.09,
      },
    ],
  },
  {
    id: CHAT_MOCK_IDS.question,
    brand: 'ornek-kahve',
    turns: [
      {
        agoMin: 125,
        tookS: 17,
        status: 'done',
        prompt: 'Menü sayfasına kış içeceklerini ekleyelim.',
        reply: 'Menü sayfası içecekleri tek listeden okuyor, eklemek kolay. Bir şeyi bilmem gerek.',
        question: {
          text: 'Kış içecekleri ayrı bir bölüm mü olsun, sıcak içeceklerin içinde mi dursun?',
          options: ['Ayrı bölüm', 'Sıcak içeceklerin içinde'],
        },
        costUsd: 0.05,
      },
    ],
  },
  {
    id: CHAT_MOCK_IDS.cut,
    brand: 'deneme-berber',
    closed: [{ project: 'berber-randevu', why: 'missing' }],
    costOpen: true,
    turns: [
      {
        agoMin: 1500,
        tookS: 12,
        status: 'done',
        prompt: 'Bu marka hakkında ne biliyorsun?',
        reply: 'Randevuyla çalışan bir mahalle berberi. Ton: samimi, kısa cümleler.',
        plain: true,
        costUsd: 0.03,
      },
      {
        agoMin: 1490,
        tookS: 6,
        status: 'stopped',
        prompt: 'Rakiplerini de sayar mısın?',
      },
      {
        agoMin: 1480,
        tookS: 300,
        status: 'error',
        reason: 'time',
        prompt: 'Bütün proje dosyalarını tek tek özetle.',
        reply: 'Önce randevu takvimine baktım: ',
      },
      {
        agoMin: 1440,
        tookS: 40,
        status: 'interrupted',
        prompt: 'Sadece ana sayfayı özetle.',
      },
    ],
  },
  {
    id: CHAT_MOCK_IDS.running,
    brand: 'ornek-kahve',
    turns: [
      {
        agoMin: 0.4,
        status: 'running',
        prompt: 'Şubeler sayfasında çalışma saatleri nerede yazıyor?',
        doing: 'Grep',
      },
    ],
  },
];

const ANSWER = { reply: 'Bu örnek bir cevap: mock modunda hiçbir agent çalışmaz.', costUsd: 0.04 };
const ANSWER_MS = 2500;

export interface ChatMock {
  state(): ChatState;
  command(
    c: ChatCommand,
    emit: (ev: FleetEvent) => void,
    clock: { now(): number; later(ms: number, fn: () => void): unknown },
  ): void;
}

export function createChatMock(now: number, frozen: boolean): ChatMock {
  const chats = new Map<string, { chat: FleetChat; turns: ChatTurn[] }>();
  for (const { turns: samples, ...s } of SAMPLES) {
    const turns = samples.map(({ agoMin, tookS, ...t }, i): ChatTurn => {
      const at = now - agoMin * MIN;
      return {
        ...t,
        id: `${s.id}-${i}`,
        at,
        ...(tookS !== undefined ? { endedAt: at + tookS * 1000 } : {}),
      };
    });
    const last = turns[turns.length - 1];
    chats.set(s.id, {
      chat: {
        ...s,
        title: draftTitle(turns[0].prompt),
        createdAt: turns[0].at,
        updatedAt: last.endedAt ?? last.at,
        turns: turns.length,
        status: last.status,
        costUsd: Math.round(turns.reduce((n, t) => n + (t.costUsd ?? 0), 0) * 100) / 100,
      },
      turns,
    });
  }
  const state = (): ChatState => ({
    enabled: true,
    chats: [...chats.values()].map((c) => c.chat).sort((a, b) => b.updatedAt - a.updatedAt),
  });
  let n = 0;

  return {
    state,
    command(c, emit, clock) {
      /** Sets the last turn of a conversation, or adds one, and says so. */
      const put = (key: string, turn: ChatTurn): void => {
        const x = chats.get(key);
        if (!x) return;
        const same = x.turns.some((t) => t.id === turn.id);
        x.turns = same ? x.turns.map((t) => (t.id === turn.id ? turn : t)) : [...x.turns, turn];
        x.chat = {
          ...x.chat,
          turns: x.turns.length,
          status: turn.status,
          updatedAt: clock.now(),
          costUsd: Math.round((x.chat.costUsd + (turn.costUsd ?? 0)) * 100) / 100,
        };
        emit({ type: 'chat', chat: x.chat, turn } satisfies ChatEvent);
      };
      const ask = (key: string, prompt: string): void => {
        const turn: ChatTurn = {
          id: `mock-turn-${n++}`,
          prompt: prompt.trim(),
          status: 'running',
          at: clock.now(),
        };
        put(key, turn);
        if (frozen) return;
        clock.later(ANSWER_MS, () => {
          if (chats.get(key)?.turns.at(-1)?.id === turn.id && busy(key))
            put(key, { ...turn, ...ANSWER, status: 'done', endedAt: clock.now() });
        });
      };
      const busy = (key: string): boolean => chats.get(key)?.chat.status === 'running';
      const text = (prompt: string): void => {
        if (!prompt.trim()) throw new Error(W.empty);
        if (prompt.length > CHAT.limits.prompt) throw new Error(W.long(CHAT.limits.prompt));
      };
      try {
        if (c.op === 'list') return emit({ type: 'chats', chat: state() });
        if (c.op === 'new') {
          text(c.prompt);
          if (chats.has(c.id)) throw new Error(W.exists);
          const at = clock.now();
          chats.set(c.id, {
            chat: {
              id: c.id,
              ...(c.brand !== undefined ? { brand: c.brand } : {}),
              title: draftTitle(c.prompt),
              createdAt: at,
              updatedAt: at,
              turns: 0,
              status: 'running',
              costUsd: 0,
            },
            turns: [],
          });
          return ask(c.id, c.prompt);
        }
        const x = chats.get(c.id);
        if (!x) throw new Error(W.unknown);
        if (c.op === 'open') return emit({ type: 'chat-turns', id: c.id, turns: x.turns });
        if (c.op === 'stop') {
          if (!busy(c.id)) throw new Error(W.idle);
          const { doing: _d, ...turn } = x.turns[x.turns.length - 1];
          return put(c.id, { ...turn, status: 'stopped', endedAt: clock.now() });
        }
        if (busy(c.id)) throw new Error(W.busy);
        if (c.op === 'send') {
          text(c.prompt);
          return ask(c.id, c.prompt);
        }
        chats.delete(c.id);
        emit({ type: 'chat-gone', id: c.id });
      } catch (e) {
        emit({ type: 'error', message: (e as Error).message, command: 'chat' });
      }
    },
  };
}
