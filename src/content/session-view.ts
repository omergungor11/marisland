import type { StatusGlyph } from './fleet.ts';

/**
 * Session view of the inspector (Phase 6 TASK-721): what a session is doing in words, its log, the
 * prompt box, and the read-only view of a terminal session (D-207). Pure data.
 */

/**
 * What a session's status means for the user. `waiting` on the wire is four different things:
 *   approval — a hand-off gate the panel can answer
 *   handoff  — waits for the islands it handed work to
 *   question — a terminal session asked something (answered in the terminal only)
 *   turn     — a terminal session whose turn ended: nothing to answer, it is simply the user's turn
 */
export type WorkState =
  | 'queued'
  | 'running'
  | 'approval'
  | 'handoff'
  | 'question'
  | 'turn'
  | 'done'
  | 'error'
  | 'stopped';

export const WORK_STATE = {
  /** Head of the "now" card. */
  head: {
    queued: 'Sırada',
    running: 'Çalışıyor',
    approval: 'Onayını bekliyor',
    handoff: 'Devrettiği işi bekliyor',
    question: 'Terminalde cevabını bekliyor',
    turn: 'Tur bitti, sıra sende',
    done: 'Bitti',
    error: 'Hata ile durdu',
    stopped: 'Durduruldu',
  } satisfies Record<WorkState, string>,
  /** In running text: tips, chips, aria labels. */
  label: {
    queued: 'sırada',
    running: 'çalışıyor',
    approval: 'onayını bekliyor',
    handoff: 'devrettiği işi bekliyor',
    question: 'terminalde cevap bekliyor',
    turn: 'sıra sende',
    done: 'bitti',
    error: 'hata',
    stopped: 'durduruldu',
  } satisfies Record<WorkState, string>,
  /** Second line of the "now" card: does it wait for me? */
  wait: {
    queued: 'Senden bir şey beklemiyor.',
    running: 'Senden bir şey beklemiyor.',
    approval: 'İzin verince ya da reddedince devam eder.',
    handoff: 'Senden bir şey beklemiyor.',
    question: 'Buradan cevaplanamaz: session’ın açık olduğu terminalde cevapla.',
    turn: 'Acil değil: terminalde yeni prompt yazınca devam eder.',
    done: '',
    error: 'Aşağıdan prompt yazarak devam ettirebilirsin.',
    stopped: 'Aşağıdan prompt yazarak devam ettirebilirsin.',
  } satisfies Record<WorkState, string>,
  glyph: {
    queued: 'dashed',
    running: 'halo',
    approval: 'ring',
    handoff: 'link',
    question: 'ask',
    turn: 'pause',
    done: 'check',
    error: 'cross',
    stopped: 'square',
  } satisfies Record<WorkState, StatusGlyph>,
  /** '' = the island accent. */
  color: {
    queued: '#9A95AE',
    running: '',
    approval: '#B97E0C',
    handoff: '#B97E0C',
    question: '#B97E0C',
    turn: '#7F7A96',
    done: '#4FA35E',
    error: '#D9443A',
    stopped: '#9A95AE',
  } satisfies Record<WorkState, string>,
} as const;

/** Terminal sessions (D-207) in the lists, the dock and the session view. */
export const TERMINAL_VIEW = {
  /** Tools that stop a session until the user answers → what it wants. */
  asking: { AskUserQuestion: 'Soru sordu', ExitPlanMode: 'Plan onayı istiyor' } as Readonly<
    Record<string, string>
  >,
  name: 'terminal',
  badge: 'Terminal · salt okunur',
  /** Main thread label where the agent name would stand. */
  main: 'ana session',
  noProject: 'proje adı yok',
  lastTool: (tool: string): string => `Son araç: ${tool}`,
  facts: {
    project: 'Proje',
    agent: 'Agent',
    started: 'Başladı',
  },
  subs: (n: number): string => `Subagent’lar · ${n}`,
  noSubs: 'Bu session subagent çalıştırmadı.',
  note: 'Bu session’ı terminalde sen çalıştırıyorsun; panel yalnız izler. Konuşma metni buraya gelmez, prompt ve onay da buradan verilemez.',
} as const;

export const SESSION_VIEW = {
  facts: { time: 'Süre', turns: 'Tur', cost: 'Maliyet' },
  /** Time since the last line of a session at work. */
  lastMove: (ago: string): string => `son hareket ${ago}`,
  gone: 'Bu session artık listede yok; yukarıdaki son bilinen durum.',
  /** Where it came from. */
  origin: { you: 'sen başlattın', terminal: 'terminalde başlattın' },
  parent: (island: string): string => `${island} devretti`,
  parentHint: (title: string): string => `Ana session’ı aç: ${title}`,
  subParent: 'ana session’ı aç',
  children: 'Devir',
  /** Button of the amber card: this session's hand-off in the inbox. */
  decide: 'Karar ver',
  request: (title: string, n: number): string => `İstek: ${title} · ${n} session`,
  gates: (names: string): string => `Devir onayı: ${names}`,
  waitsFor: (names: string): string => `${names} çalışıyor`,
  /** What it produced. */
  output: {
    files: (n: number): string => `${n} dosya yazdı`,
    none: 'Henüz dosya yazmadı',
    noneEnded: 'Dosya yazmadı',
    hint: 'Yazdığı dosyaları göster',
  },
  /** Tools whose text is a path; the first two sets shorten it, `writes` count as output. */
  fileTools: ['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as readonly string[],
  writes: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as readonly string[],
  /** Path segments shown of a long path. */
  pathTail: 3,
  /** Report section shown as the result of a finished session (`fleet/CLAUDE.md`). */
  summaryHead: /^#{1,3}\s*Özet\s*$/im,
  /** Characters of the "now" text. */
  nowMax: 220,
  log: {
    label: 'Session kaydı',
    prompt: 'Prompt',
    tools: (n: number): string => `${n} araç çağrısı`,
    failed: (n: number): string => `${n} hata`,
    earlier: (n: number): string => `önceki ${n} araç çağrısı`,
    unfold: 'Göster',
    fold: 'Gizle',
    more: 'devamı',
    less: 'daha az',
    older: (n: number): string => `${n} eski adımı göster`,
    /** Lines before the window the panel asks for. */
    cut: (n: number): string => `İlk ${n} satır burada yok, bridge’in kaydında duruyor.`,
    toEnd: 'Sona git',
    unread: (n: number): string => `${n} yeni satır`,
  },
  /** A run of more tool calls than this folds; the run in progress keeps its last `tail` calls. */
  foldAfter: 4,
  tail: 3,
  /** A prompt longer than this (characters, lines) is clamped. */
  promptMax: 320,
  promptLines: 6,
  /** Blocks in the DOM at first and per "older" click. */
  pageBlocks: 80,
  /** Within this many px of the end the log follows the feed. */
  stickPx: 24,
  /** Newest lines asked from the bridge when a session opens (its answers hold at most 2000). */
  tailLines: 2000,
  box: {
    running: 'Sonrası için yaz…',
    done: 'Devam prompt’u yaz…',
    fresh: 'Ne yapılsın?',
    label: 'Prompt',
    sending: 'Gönderiliyor…',
    held: {
      queued: 'Session sırada. Taslağın burada durur, iş bitince gönderebilirsin.',
      running: 'Session çalışıyor. Taslağın burada durur, iş bitince gönderebilirsin.',
      handoff: 'Devrettiği iş sürüyor. Taslağın burada durur, bitince gönderebilirsin.',
      approval: 'Önce onayını bekliyor. Taslağın burada durur.',
    },
    lost: 'Bridge bağlantısı koptu. Taslağın burada durur, bağlanınca gönderebilirsin.',
    refused: (why: string): string => `Bridge kabul etmedi: ${why}`,
    stopRefused: (why: string): string => `Durdurulamadı: ${why}`,
    unanswered: 'Bridge henüz cevap vermedi. Session başlamadıysa yeniden gönderebilirsin.',
  },
  /** A sent prompt without an answer this long may be sent again (ms). */
  ackMs: 15_000,
} as const;
