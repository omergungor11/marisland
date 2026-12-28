/**
 * `?fleet=mock` conversations (TASK-739): one of every state a turn can have, all invented, and the
 * panel's commands answered offline with the bridge's refusals. No clock: times are offsets from the
 * `now` passed in; `frozen`: a new message stays `running`, an approved route stays at its first step.
 * Three routes are approved already (TASK-743): one finished, one paused, one running. Their ids are
 * requests of the mock fleet, so "İşler'de aç" has a job to show.
 */
import {
  CHAT,
  RECIPE,
  RECIPE_TURN,
  RECIPE_WHY,
  ROUTE_RESEARCH,
  ROUTE_WHY,
} from '../content/chat.ts';
import { MORNING } from '../content/morning.ts';
import {
  draftTitle,
  type ChatCommand,
  type ChatEvent,
  type ChatState,
  type ChatTurn,
  type FleetChat,
  type FleetEvent,
  type FleetRecipe,
  type ChatRoute,
  type RouteRun,
} from './protocol.ts';
import { MORNING_AGO, MORNING_MOCK_COST } from './schedule-mock.ts';

const MIN = 60_000;
const W = CHAT.why;
const id = (n: number): string => `00000000-0000-4000-8000-0000000007${n}0`;
/** Ids of the sample conversations, for shots and tests. */
export const CHAT_MOCK_IDS = {
  /** Research was added by code. */
  route: id(1),
  question: id(2),
  cut: id(3),
  running: id(4),
  /** A refused proposal, then a route that skips research and says why. */
  skipped: id(5),
  /** Approved routes (TASK-743). */
  done: id(6),
  paused: id(7),
  live: id(8),
  /** Interrupted between two steps (TASK-745). */
  held: id(9),
  /** A brand's agent proposes facts (TASK-747): one is added already. */
  facts: id(0),
  /** Two morning summaries and an answer to one (TASK-751); the last is not read yet. */
  morning: MORNING.id,
} as const;

type Sample = Omit<ChatTurn, 'id' | 'at' | 'endedAt'> & { agoMin: number; tookS?: number };
const MOCK_NOTE_DAYS = 5;
/** Keys are for the look only: nothing checks them here. */
const mockKey = (n: number): string => `${n}`.repeat(64);
interface Conversation extends Pick<FleetChat, 'id' | 'brand' | 'closed' | 'costOpen' | 'unread'> {
  title?: string;
  turns: Sample[];
}

const DESIGN_GIVES = 'İki görsel yön, her biri tek paragraf ve renk listesiyle.';

const samples = (now: number): Conversation[] => [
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
          brand: 'ornek-kahve',
          project: 'kahve-sitesi',
          steps: [
            {
              island: 'research',
              task: ROUTE_RESEARCH.task('Örnek Kahve kış kampanyası', DESIGN_GIVES),
              gives: ROUTE_RESEARCH.gives,
            },
            {
              island: 'design',
              task: 'Araştırmaya göre iki görsel yön öner: renk, fotoğraf dili, afiş düzeni.',
              gives: DESIGN_GIVES,
            },
            {
              island: 'marketing',
              task: 'Önerilen yönlere göre üç sosyal medya metni ve bir vitrin yazısı yaz.',
              gives: 'Yayına hazır üç metin ve bir vitrin yazısı.',
            },
          ],
          research: { state: 'added' },
          estimate: { samples: 4, ms: 27 * MIN, costUsd: 1.85 },
          capUsd: 6,
          key: mockKey(1),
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
  {
    id: CHAT_MOCK_IDS.skipped,
    brand: 'ornek-kahve',
    turns: [
      {
        agoMin: 66,
        tookS: 24,
        status: 'done',
        prompt: 'Sadakat kartı için bir şeyler yapalım.',
        reply: 'Kart sayfasını ve tanıtım metnini kapsayan bir plan önerdim.',
        routeRefused: ROUTE_WHY.gives(2, CHAT.limits.gives),
        costUsd: 0.07,
      },
      {
        agoMin: 62,
        tookS: 29,
        status: 'done',
        prompt: 'Yeniden dene, geçen haftaki notu kullan.',
        reply: 'Sadakat kartları geçen hafta araştırılmıştı, o nota göre iki adım yeter.',
        route: {
          title: 'Örnek Kahve sadakat kartı',
          brand: 'ornek-kahve',
          project: 'kahve-sitesi',
          steps: [
            {
              island: 'coding',
              task: 'Menü sayfasına sadakat kartını anlatan kısa bir bölüm ekle: on kahvede bir kahve hediye.',
              gives: 'Testleri geçen bölüm ve değişen dosyaların listesi.',
            },
            {
              island: 'marketing',
              task: 'Kart için kasada duracak kısa bir yazı ve bir sosyal medya metni yaz.',
              gives: 'Bir kasa yazısı ve bir gönderi metni.',
            },
          ],
          research: {
            state: 'skipped',
            why: 'note',
            note: {
              file: 'sadakat-kartlari.md',
              title: 'Küçük dükkânlarda sadakat kartları',
              at: now - MOCK_NOTE_DAYS * 24 * 60 * MIN,
            },
          },
          // fewer sessions than an estimate needs
          estimate: { samples: 2 },
          capUsd: 4,
          key: mockKey(2),
        },
        costUsd: 0.08,
      },
    ],
  },
];

/** TASK-747. */
const factSamples = (): Conversation[] => [
  {
    id: CHAT_MOCK_IDS.facts,
    brand: 'ornek-kahve',
    turns: [
      {
        agoMin: 45,
        tookS: 19,
        status: 'done',
        prompt:
          'Bundan sonra müşteriye “siz” diye hitap edelim. Fotoğraflarda da stok görsel istemiyorum.',
        reply: 'Anladım. İkisi de kalıcı görünüyor; istersen marka bilgisine ekleyeyim.',
        facts: [
          { section: 'tone', text: 'Müşteriye “siz” diye hitap eder.', state: 'added' },
          { section: 'dont', text: 'Stok fotoğraf kullanma.' },
          { section: 'decisions', text: 'Görseller dükkânda çekilen fotoğraflardan seçilir.' },
        ],
        factsDropped: 1,
        costUsd: 0.05,
      },
    ],
  },
];

/** TASK-751. */
const morningSamples = (): Conversation[] => [
  {
    id: CHAT_MOCK_IDS.morning,
    title: MORNING.title,
    unread: true,
    turns: [
      {
        agoMin: 2 * 24 * 60 + MORNING_AGO,
        tookS: 7,
        status: 'done',
        auto: true,
        prompt: MORNING.title,
        reply:
          'Seni bekleyen bir şey yok.\n\nDün Örnek Kahve’nin iletişim sayfası düzeltildi ($0.42). Hata veren iş olmadı.\n\nToplam maliyet $0.42.',
        costUsd: 0.02,
      },
      {
        agoMin: MORNING_AGO,
        tookS: 9,
        status: 'done',
        auto: true,
        prompt: MORNING.title,
        reply:
          'Seni bekleyen iki şey var:\n- Deneme Berber açılış haftası planı duraklatıldı: ilk adım planda olmayan bir iş istedi.\n- Marketing’den Design’a verilecek iş onayını bekliyor.\n\nBir iş yarıda kaldı: Marisland’da zoom kademesi titremesi araması.\n\nÖrnek Kahve’nin şubeler sayfasına yol tarifi düğmesi eklendi ve telefonda denetlendi.\n\nMaliyet: Örnek Kahve $0.82, Deneme Berber $0.31, markasız işler en az $0.40.',
        costUsd: MORNING_MOCK_COST,
      },
    ],
  },
];

/* ---------------------------------------------------------------- approved routes (TASK-743) */

interface Approved {
  chat: string;
  brand: string;
  agoMin: number;
  prompt: string;
  reply: string;
  route: Omit<ChatRoute, 'brand' | 'key' | 'capUsd'>;
  run: Pick<RouteRun, 'id' | 'status' | 'steps' | 'costUsd' | 'why' | 'costOpen'>;
}

const approved: Approved[] = [
  {
    chat: CHAT_MOCK_IDS.done,
    brand: 'ornek-kahve',
    agoMin: 190,
    prompt: 'Şubeler sayfasına yol tarifi düğmesi ekleyelim.',
    reply: 'Küçük bir iş: önce ekleyip sonra telefonda denetleyelim.',
    route: {
      title: 'Şubeler sayfasına yol tarifi düğmesi',
      project: 'kahve-sitesi',
      steps: [
        {
          island: 'coding',
          task: 'Her şubenin altına haritada yol tarifi açan bir düğme ekle.',
          gives: 'Değişen dosyaların listesi ve geçen testler.',
        },
        {
          island: 'qa',
          task: 'Düğmeyi telefon genişliğinde denetle.',
          gives: 'Bulunan sorunların kısa listesi.',
        },
      ],
      research: { state: 'skipped', why: 'small' },
      estimate: { samples: 6, ms: 14 * MIN, costUsd: 0.9 },
    },
    run: {
      id: 'req-coding-cast1',
      status: 'done',
      steps: [
        { state: 'done', sessionId: 'mock-coding-cast1' },
        { state: 'done', sessionId: 'mock-qa-cast3' },
      ],
      costUsd: 0.82,
    },
  },
  {
    chat: CHAT_MOCK_IDS.paused,
    brand: 'deneme-berber',
    agoMin: 14,
    prompt: 'Açılış haftası için gönderiler hazırla, araştırma yapma.',
    reply: 'Araştırmasız, doğrudan metinlerle başlayan bir plan önerdim.',
    route: {
      title: 'Deneme Berber açılış haftası',
      steps: [
        {
          island: 'marketing',
          task: 'Açılış haftası için beş kısa gönderi metni yaz.',
          gives: 'Beş gönderi metni.',
        },
        {
          island: 'qa',
          task: 'Metinlerde yazım ve tarih hatası ara.',
          gives: 'Düzeltilmiş metinler.',
        },
      ],
      research: { state: 'skipped', why: 'asked' },
      estimate: { samples: 3, ms: 9 * MIN, costUsd: 0.6 },
    },
    run: {
      id: 'req-chain',
      status: 'paused',
      steps: [{ state: 'done', sessionId: 'mock-marketing-chain' }, { state: 'planned' }],
      costUsd: 0.31,
      why: 'İlk adım planda olmayan bir iş istedi (Design). Soru bekleyenler listesinde; plan sen devam ettirene kadar bekler.',
    },
  },
  {
    chat: CHAT_MOCK_IDS.live,
    brand: 'ornek-kahve',
    agoMin: 6,
    prompt: 'Paket kahve satışı için bir sayfa düşünelim.',
    reply: 'Önce benzer sayfalara bakılsın, sonra görsel yön çıksın.',
    route: {
      title: 'Örnek Kahve paket satış sayfası',
      project: 'kahve-sitesi',
      steps: [
        {
          island: 'research',
          task: 'Küçük kahvecilerin paket satış sayfalarını incele.',
          gives: ROUTE_RESEARCH.gives,
        },
        {
          island: 'design',
          task: 'Araştırmaya göre sayfa düzeni öner.',
          gives: 'Bir sayfa taslağı.',
        },
      ],
      research: { state: 'planned' },
      estimate: { samples: 1 },
    },
    run: {
      id: 'req-research-0',
      status: 'running',
      steps: [{ state: 'running', sessionId: 'mock-research-0' }, { state: 'planned' }],
      costUsd: 0.24,
    },
  },
  {
    chat: CHAT_MOCK_IDS.held,
    brand: 'deneme-berber',
    agoMin: 240,
    prompt: 'Vitrin fotoğraflarını gözden geçirip yeni bir düzen önerelim.',
    reply: 'Önce kareler denetlensin, sonra düzen önerilsin.',
    route: {
      title: 'Deneme Berber vitrin düzeni',
      steps: [
        { island: 'qa', task: 'Vitrin karelerini karşılaştır.', gives: 'Sorunlu kareler.' },
        { island: 'design', task: 'Yeni bir vitrin düzeni öner.', gives: 'Bir taslak.' },
      ],
      research: { state: 'skipped', why: 'small' },
      estimate: { samples: 2, ms: 8 * MIN, costUsd: 0.5 },
    },
    run: {
      id: 'req-qa-cast3',
      status: 'interrupted',
      steps: [{ state: 'done', sessionId: 'mock-qa-cast3' }, { state: 'planned' }],
      costUsd: 0.12,
      costOpen: true,
    },
  },
];

const routeOf = (a: Approved, i: number): ChatRoute => ({
  ...a.route,
  brand: a.brand,
  capUsd: a.route.steps.length * CHAT.limits.stepUsd,
  key: mockKey(3 + i),
});

const approvedSamples = (): Conversation[] =>
  approved.map((a, i) => ({
    id: a.chat,
    brand: a.brand,
    turns: [
      {
        agoMin: a.agoMin,
        tookS: 26,
        status: 'done',
        prompt: a.prompt,
        reply: a.reply,
        route: routeOf(a, i),
        costUsd: 0.07,
      },
    ],
  }));

const approvedRuns = (now: number): RouteRun[] =>
  approved
    .map((a, i): RouteRun => {
      const at = now - (a.agoMin - 1) * MIN;
      const updatedAt = a.run.status === 'running' ? now - 20_000 : at + 4 * MIN;
      return {
        ...a.run,
        chat: a.chat,
        turn: `${a.chat}-0`,
        route: routeOf(a, i),
        at,
        updatedAt,
        ...(a.run.status === 'done' ? { endedAt: updatedAt } : {}),
      };
    })
    .sort((a, b) => b.at - a.at);

/* ---------------------------------------------------------------- recipes (TASK-750) */

type MockRecipe = FleetRecipe & Pick<ChatRoute, 'title' | 'project' | 'steps'>;

/** One kept from the finished run, one without a brand, one whose brand is gone. */
const recipeSamples = (now: number): MockRecipe[] =>
  (
    [
      ['r-yol', 'Şubeye yol tarifi', 'ornek-kahve', 'req-coding-cast1', ['coding', 'qa'], 180],
      ['r-duyuru', 'Açılış duyurusu', undefined, 'req-eski-1', ['marketing', 'qa'], 2900],
      ['r-menu', 'Mevsim menüsü', 'deneme-firin', 'req-eski-2', ['design', 'marketing'], 9000],
    ] as const
  ).map(([rid, name, brand, from, islands, agoMin]) => ({
    id: rid,
    name,
    title: name,
    ...(brand !== undefined ? { brand } : {}),
    ...(rid === 'r-yol' ? { project: 'kahve-sitesi' } : {}),
    from,
    createdAt: now - agoMin * MIN,
    islands: [...islands],
    steps: islands.map((island) => ({ island, task: `${name}: bu adımın işi.`, gives: 'Çıktı.' })),
    ...(rid === 'r-menu' ? { why: RECIPE_WHY.brand } : {}),
  }));

const STEP_MS = 3000;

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
  for (const { turns: list, ...s } of [
    ...samples(now),
    ...approvedSamples(),
    ...factSamples(),
    ...morningSamples(),
  ]) {
    const turns = list.map(({ agoMin, tookS, ...t }, i): ChatTurn => {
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
        title: s.title ?? draftTitle(turns[0].prompt),
        createdAt: turns[0].at,
        updatedAt: last.endedAt ?? last.at,
        turns: turns.length,
        status: last.status,
        costUsd: Math.round(turns.reduce((n, t) => n + (t.costUsd ?? 0), 0) * 100) / 100,
      },
      turns,
    });
  }
  let runs = approvedRuns(now);
  let recipes = recipeSamples(now);
  const listed = (): FleetRecipe[] =>
    recipes.map(({ title: _t, project: _p, steps: _s, ...r }) => r);
  const state = (): ChatState => ({
    enabled: true,
    chats: [...chats.values()].map((c) => c.chat).sort((a, b) => b.updatedAt - a.updatedAt),
    routes: runs,
    recipes: listed(),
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
      const putRun = (run: RouteRun): void => {
        runs = [run, ...runs.filter((r) => r.id !== run.id)].sort((a, b) => b.at - a.at);
        emit({ type: 'route', run } satisfies ChatEvent);
      };
      /** One step a tick, while it is the same start of the same run. */
      const walk = (run: RouteRun): void => {
        if (frozen) return;
        clock.later(STEP_MS, () => {
          if (runs.find((r) => r.id === run.id) !== run) return;
          const i = run.steps.findIndex((s) => s.state === 'running');
          if (i < 0) return;
          const at = clock.now();
          const last = i === run.steps.length - 1;
          const steps = run.steps.map((s, k): RouteRun['steps'][number] =>
            k === i ? { ...s, state: 'done' } : k === i + 1 ? { ...s, state: 'running' } : s,
          );
          const next: RouteRun = {
            ...run,
            steps,
            updatedAt: at,
            costUsd: Math.round((run.costUsd + 0.4) * 100) / 100,
            ...(last ? { status: 'done', endedAt: at } : {}),
          };
          putRun(next);
          walk(next);
        });
      };
      /** The run goes on at its first step that is not done. */
      const resume = (run: RouteRun): void => {
        const i = run.steps.findIndex((s) => s.state !== 'done');
        const { why: _w, endedAt: _e, ...rest } = run;
        const next: RouteRun = {
          ...rest,
          status: 'running',
          steps: run.steps.map((s, k) => (k === i ? { ...s, state: 'running' } : s)),
          updatedAt: clock.now(),
        };
        putRun(next);
        walk(next);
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
        if (c.op === 'route-stop' || c.op === 'route-go') {
          const run = runs.find((r) => r.id === c.run);
          const held = run?.status === 'paused' || run?.status === 'interrupted';
          if (!run || !(held || (c.op === 'route-stop' && run.status === 'running')))
            throw new Error(W.input);
          if (c.op === 'route-go') return resume(run);
          const at = clock.now();
          return putRun({
            ...run,
            status: 'stopped',
            steps: run.steps.map((s) => (s.state === 'running' ? { ...s, state: 'stopped' } : s)),
            updatedAt: at,
            endedAt: at,
            why: CHAT.stopped,
          });
        }
        if (c.op === 'recipe-save') {
          const run = runs.find((r) => r.id === c.run);
          const name = c.name.trim();
          if (!run) throw new Error(RECIPE_WHY.run);
          if (run.status !== 'done') throw new Error(RECIPE_WHY.notDone);
          if (!name || name.length > RECIPE.name) throw new Error(RECIPE_WHY.name(RECIPE.name));
          if (recipes.some((r) => r.from === run.id)) throw new Error(RECIPE_WHY.kept);
          if (recipes.some((r) => r.name === name)) throw new Error(RECIPE_WHY.taken);
          const { title, brand, project, research } = run.route;
          const steps = run.route.steps.slice(research.state === 'added' ? 1 : 0);
          recipes = [
            {
              id: `mock-recipe-${n++}`,
              name,
              title,
              ...(brand !== undefined ? { brand } : {}),
              ...(project !== undefined ? { project } : {}),
              steps,
              islands: steps.map((s) => s.island),
              from: run.id,
              createdAt: clock.now(),
            },
            ...recipes,
          ];
          return emit({ type: 'recipes', recipes: listed() } satisfies ChatEvent);
        }
        if (c.op === 'recipe-remove' || c.op === 'recipe-run') {
          const r = recipes.find((x) => x.id === c.recipe);
          if (!r) throw new Error(RECIPE_WHY.unknown);
          if (c.op === 'recipe-remove') {
            recipes = recipes.filter((x) => x !== r);
            return emit({ type: 'recipes', recipes: listed() } satisfies ChatEvent);
          }
          if (r.why) throw new Error(r.why);
          if (chats.has(c.id)) throw new Error(W.exists);
          const at = clock.now();
          const added = r.steps[0].island !== 'research';
          const steps = added
            ? [
                {
                  island: 'research' as const,
                  task: ROUTE_RESEARCH.task(r.title, r.steps[0].gives),
                  gives: ROUTE_RESEARCH.gives,
                },
                ...r.steps,
              ]
            : r.steps;
          const turn: ChatTurn = {
            id: `mock-turn-${n++}`,
            prompt: RECIPE_TURN.prompt(r.name),
            status: 'done',
            at,
            endedAt: at,
            reply: RECIPE_TURN.reply,
            route: {
              title: r.title,
              ...(r.brand !== undefined ? { brand: r.brand } : {}),
              ...(r.project !== undefined ? { project: r.project } : {}),
              steps,
              research: { state: added ? 'added' : 'planned' },
              estimate: { samples: 0 },
              capUsd: steps.length * CHAT.limits.stepUsd,
              key: mockKey(9),
            },
          };
          chats.set(c.id, {
            chat: {
              id: c.id,
              ...(r.brand !== undefined ? { brand: r.brand } : {}),
              title: draftTitle(r.name),
              createdAt: at,
              updatedAt: at,
              turns: 0,
              status: 'done',
              costUsd: 0,
            },
            turns: [],
          });
          return put(c.id, turn);
        }
        const x = chats.get(c.id);
        if (!x) throw new Error(W.unknown);
        if (c.op === 'read') {
          if (!x.chat.unread) return;
          const { unread: _u, ...read } = x.chat;
          x.chat = read;
          return emit({ type: 'chat', chat: x.chat } satisfies ChatEvent);
        }
        if (c.op === 'open') return emit({ type: 'chat-turns', id: c.id, turns: x.turns });
        if (c.op === 'fact') {
          const turn = x.turns.find((t) => t.id === c.turn);
          const fact = turn?.facts?.[c.n];
          if (!turn || !fact) throw new Error(W.fact.unknown);
          if (fact.state) throw new Error(W.fact.decided[fact.state]);
          const state = c.add ? ('added' as const) : ('skipped' as const);
          const facts = turn.facts!.map((f, k) => (k === c.n ? { ...f, state } : f));
          const next = { ...turn, facts };
          x.turns = x.turns.map((t) => (t === turn ? next : t));
          return emit({ type: 'chat', chat: x.chat, turn: next } satisfies ChatEvent);
        }
        if (c.op === 'approve') {
          const route = x.turns.find((t) => t.id === c.turn)?.route;
          // once, and only for exactly the card that was shown
          if (!route || route.key !== c.key || runs.some((r) => r.turn === c.turn))
            throw new Error(W.input);
          const at = clock.now();
          const run: RouteRun = {
            id: `mock-route-${n++}`,
            chat: c.id,
            turn: c.turn,
            route,
            status: 'running',
            steps: route.steps.map((_, i) => ({ state: i === 0 ? 'running' : 'planned' })),
            at,
            updatedAt: at,
            costUsd: 0,
          };
          putRun(run);
          return walk(run);
        }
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
