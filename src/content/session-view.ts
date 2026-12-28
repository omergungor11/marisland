import type { FleetReport } from '../fleet/protocol.ts';
import type { ThemeId } from '../world/types.ts';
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
    running: 'Sürüyor',
    approval: 'Onayını bekliyor',
    handoff: 'Verdiği işi bekliyor',
    question: 'Terminalde cevabını bekliyor',
    turn: 'Tur bitti, sıra sende',
    done: 'Bitti',
    error: 'Yarıda kaldı',
    stopped: 'Durduruldu',
  } satisfies Record<WorkState, string>,
  /** In running text: tips, chips, aria labels. */
  label: {
    queued: 'sırada',
    running: 'sürüyor',
    approval: 'onayını bekliyor',
    handoff: 'verdiği işi bekliyor',
    question: 'terminalde cevap bekliyor',
    turn: 'sıra sende',
    done: 'bitti',
    error: 'yarıda kaldı',
    stopped: 'durduruldu',
  } satisfies Record<WorkState, string>,
  /** Second line of the "now" card: does it wait for me? */
  wait: {
    queued: 'Senden bir şey beklemiyor.',
    running: 'Senden bir şey beklemiyor.',
    approval: 'İzin verince ya da reddedince devam eder.',
    handoff: 'Senden bir şey beklemiyor.',
    question: 'Buradan cevaplanamaz: işin açık olduğu terminalde cevapla.',
    turn: 'Acil değil: terminalde yeni bir istek yazınca devam eder.',
    done: '',
    error: 'Aşağıdan yazarak devam ettirebilirsin.',
    stopped: 'Aşağıdan yazarak devam ettirebilirsin.',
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

/** `FleetSession.reason` in words (`fleet/reason.ts`); the first match wins. */
export const REASON = {
  known: [
    [/^exit /, 'Claude beklenmedik biçimde kapandı'],
    [/^(stopped by user|durduruldu)$/, 'sen durdurdun'],
    [/^out-of-bounds write/, 'izin verilen klasörün dışına yazdı'],
    [/^bridge restarted$/, 'bridge yeniden başladı'],
    [/max_turns/, 'tur sınırına ulaşıldı'],
    [/max_budget/, 'harcama sınırına ulaşıldı'],
    [/^error_during_execution/, 'çalışırken bir sorun çıktı'],
    [/ENOENT|^spawn /, 'Claude başlatılamadı'],
  ] as readonly (readonly [RegExp, string])[],
  unknown: 'nedeni bilinmiyor',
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
  main: 'ana iş',
  noProject: 'proje adı yok',
  lastTool: (tool: string): string => `Son araç: ${tool}`,
  facts: {
    project: 'Proje',
    agent: 'Agent',
    started: 'Başladı',
  },
  subs: (n: number): string => `Subagent’lar · ${n}`,
  noSubs: 'Bu iş subagent çalıştırmadı.',
  note: 'Bu işi terminalde sen yürütüyorsun; panel yalnız izler. Konuşma metni buraya gelmez, istek ve onay da buradan verilemez.',
} as const;

/** TASK-744: the İşler tab (`fleet/jobs.ts`, `ui/board-jobs.ts`): words and numbers. */
export const JOBS = {
  /** The three groups, under each other; the last counts today's. */
  columns: { waiting: 'Seni bekliyor', running: 'Sürüyor', done: 'Bugün bitti' },
  none: {
    waiting: 'Seni bekleyen iş yok.',
    running: 'Şu an süren iş yok.',
    done: 'Bugün henüz biten iş yok.',
  },
  empty: 'Henüz iş yok',
  emptyHint: 'Bir adaya iş yazınca ya da terminalde bir iş başlatınca burada görünür.',
  /** Finished before today: in the column, not in its number. */
  olderHead: (n: number): string => `Daha eski · ${n}`,
  /** Open terminal sessions whose turn ended: under the working jobs, not counted with them. */
  idleHead: (n: number): string => `Açık terminal, sıra sende · ${n}`,
  decide: 'Cevapla',
  seeAsk: 'Soruyu gör',
  /** TASK-745: the actions of a job (`fleet/job-actions.ts`). */
  act: {
    route: 'Plana git',
    term: 'Terminalde aç',
    reply: 'Devamını iste',
    stop: 'Durdur',
    /** The second press: a card can move under the pointer. */
    stopSure: 'Evet, durdur',
    stopKeep: 'Vazgeç',
    retry: 'Tekrar dene',
    pin: 'Sabitle',
    unpin: 'Sabitlemeyi kaldır',
    archive: 'Arşivle',
    unarchive: 'Arşivden çıkar',
  },
  /** How long "Evet, durdur" stays before it is "Durdur" again. */
  sureMs: 6000,
  more: '…',
  moreLabel: (title: string): string => `Diğer işlemler: ${title}`,
  pinnedTag: 'Sabit',
  routePaused: (why: string): string => (why ? `Plan duraklatıldı: ${why}` : 'Plan duraklatıldı.'),
  routeCut: 'Plan yarıda kaldı; sen devam ettirene kadar bekler.',
  notSent: 'Gönderilemedi: bridge bağlantısı yok.',
  reply: {
    label: (title: string): string => `Devamını iste: ${title}`,
    placeholder: 'Bu işin devamında ne yapılsın?',
    hint: 'Aynı iş, kaldığı yerden sürer ve kota harcar.',
    send: 'Gönder',
    cancel: 'Vazgeç',
    sending: 'Gönderiliyor…',
  },
  redo: {
    head: 'Tekrar dene',
    hint: 'Yeni bir iş açar. “Başlat”a basmadan hiçbir şey çalışmaz, kota harcanmaz.',
    noPrompt: 'İlk metin kayıtlı değil: yeniden yazman gerekiyor.',
    projectGone: 'Projesi artık kayıtlı değil: projesiz başlar ya da başka bir proje seç.',
    agentGone: 'Agent’ı artık yok: adanın kendisiyle başlar ya da başka bir agent seç.',
    island: 'Ada',
    project: 'Proje',
    noProject: 'Projesiz',
    prompt: 'Ne yapılsın?',
    go: 'Başlat',
    sending: 'Başlatılıyor…',
    cancel: 'Vazgeç',
  },
  gate: (island: string, prompt: string): string => `${island} yapsın mı? ${prompt}`,
  ask: (what: string): string => `${what}. Cevabı terminalde ver.`,
  alsoWaits: (n: number): string => `+${n} bekleyen daha`,
  doing: (island: string, what: string): string => `${island}: ${what}`,
  working: 'sürüyor',
  queued: 'sırada',
  handoff: 'verdiği işi bekliyor',
  turn: 'Tur bitti, sıra sende.',
  error: (why: string): string => (why ? `Yarıda kaldı: ${why}` : 'Yarıda kaldı.'),
  stopped: 'Durduruldu.',
  noSummary: 'Özet kaydı yok.',
  terminalNoSummary: 'Terminal işi: özet ve maliyet gelmez.',
  terminal: 'terminal · salt okunur',
  failedTag: 'Yarıda kaldı',
  stoppedTag: 'Durduruldu',
  steps: (done: number, all: number): string => `${done}/${all} adım`,
  files: (n: number): string => `${n} dosya değişti`,
  /** Island chips of a card past this are counted. */
  chips: 5,
  moreChips: (n: number): string => `+${n}`,
  arrow: '→',
  /** A gate's target before it is answered. */
  planned: 'onay bekliyor',
  /** Characters of a card's title and of its sentence: cut between words, never by the layout. */
  titleMax: 90,
  lineMax: 140,
  turns: (n: string): string => `${n} tur`,
  back: 'İşler',
  backLabel: 'İş listesine dön',
  waitsHead: 'Seni bekliyor',
  stepsHead: (n: number): string => `Adımlar · ${n}`,
  stepFiles: 'Değişen dosyalar',
  stepNext: 'Sonraki adım önerisi',
  stepOpened: 'Açılan adresler',
  moreFiles: (n: number): string => `${n} dosya daha`,
  openSession: 'Adımı aç',
  lastTool: (tool: string): string => `Son araç: ${tool}`,
  /** TASK-759: the page of one job (`fleet/job-view.ts`, `ui/job-page.ts`). */
  page: {
    state: {
      waiting: 'Seni bekliyor',
      running: 'Sürüyor',
      turn: 'Sıra sende',
      done: 'Bitti',
      cut: 'Yarıda kaldı',
      stopped: 'Durduruldu',
    },
    /** How long a job that is over took. */
    took: (t: string): string => `${t} sürdü`,
    /** Islands named on the line under the title. */
    islands: 4,
    moreIslands: (n: number): string => `ve ${n} ada daha`,
    /** Other actions, on the page (a row has "…"). */
    more: 'Diğer',
    askTerminal: 'Buradan cevaplanamaz. Cevabı işin açık olduğu terminalde ver.',
    alsoWaits: (n: number): string => `Bu işin ${n} sorusu daha var`,
    now: 'Şu an ne yapıyor',
    nowStep: (at: number, all: number): string => `${at}. adım, toplam ${all}`,
    turn: 'Terminaldeki tur bitti. Yeni bir istek yazınca devam eder.',
    why: 'Neden yarıda kaldı',
    whyAt: (island: string, why: string): string => `${island} adımında: ${why}`,
    whyHint:
      '“Tekrar dene” aynı işin metnini yeniden açar. Sen “Başlat”a basana kadar kota harcanmaz.',
    result: 'Sonuç',
    /** What there is of a job that broke off or was stopped. */
    part: 'Buraya kadar yapılan',
    noResult:
      'İş bitti ama özet yazmadı. Neler yaptığı “Teknik ayrıntılar”daki komut kaydında durur.',
    noResultTerminal: 'Terminal işlerinin özeti panele gelmez.',
    files: (n: number): string => (n === 1 ? 'Hazırlanan dosya' : 'Hazırlanan dosyalar'),
    open: 'Aç',
    openLabel: (name: string): string => `Aç: ${name}`,
    copy: 'Yolu kopyala',
    copyLabel: (name: string): string => `Yolu kopyala: ${name}`,
    copied: 'Kopyalandı',
    /** A file the panel cannot show: it stands in a project, not among the fleet's own. */
    elsewhere: 'Panelde açılmayan dosyalar projenin kendi klasöründedir.',
    fileLoading: 'Dosya açılıyor…',
    fileEmpty: 'Dosya boş.',
    fileGone: 'Bu dosya artık yerinde değil.',
    fileFailed: 'Dosya okunamadı: bridge cevap vermedi. Geri dönüp yeniden dene.',
    backToJob: 'İşe dön',
    steps: 'Adımlar',
    tech: 'Teknik ayrıntılar',
    /** Agent "default": the island itself. */
    agent: 'Genel agent',
    unknown: 'kayıt yok',
    facts: {
      agent: 'Agent',
      model: 'Model',
      time: 'Süre',
      turns: 'Tur',
      cost: 'Maliyet',
      tools: 'Araçlar',
      reason: 'Ham neden',
      last: 'Son satır',
      started: 'Başladı',
      project: 'Proje',
      by: 'Başlatan',
      session: 'Adım kimliği',
      job: 'İş kimliği',
      total: 'Toplam',
    },
    bySchedule: 'Zamanlanmış iş',
    byYou: 'Sen',
    byTerminal: 'Sen, terminalde',
    long: (t: string): string => `Uzun sürüyor (${t})`,
    log: 'Komut kaydı',
    logHide: 'Kaydı gizle',
    logEmpty: 'Bu adımın komut kaydı yok.',
    logLoading: 'Kayıt yükleniyor…',
  },
  /** TASK-759: the search and the one "Süz" button of İşler, and what they say is active. */
  filter: {
    search: 'İşlerde ara',
    button: 'Süz',
    islands: 'Ada',
    project: 'Proje',
    period: 'Zaman',
    show: 'Göster',
    sort: 'Sırala',
    failed: 'Yalnız yarıda kalanlar',
    archived: 'Arşivdekiler',
    active: (parts: string): string => `Süzülüyor: ${parts}`,
    query: (q: string): string => `“${q}” geçenler`,
    islandsOf: (names: string): string => `${names} adası`,
    projectOf: (name: string): string => `${name} projesi`,
    noProject: 'projesi olmayanlar',
    today: 'bugün',
    week: 'son 7 gün',
    failedOnly: 'yalnız yarıda kalanlar',
    archiveOnly: 'arşivdekiler',
    sortedBy: {
      new: '',
      duration: 'en uzun süren üstte',
      cost: 'en pahalı üstte',
      turns: 'en çok tur üstte',
    },
    sorts: {
      new: 'En yeni',
      duration: 'En uzun süren',
      cost: 'En pahalı',
      turns: 'En çok tur',
    },
    clear: 'Temizle',
    nothing: 'Bu süzgece uyan iş yok.',
    nothingHint: 'Süzgeci temizle ya da başka bir kelime dene.',
    archiveEmpty: 'Arşivde iş yok.',
    archiveHint: 'Biten bir işi “…” düğmesinden arşivleyebilirsin.',
  },
} as const;

/** TASK-745: pinned and archived jobs, ids only, in this browser (`<key><fleet mode>`). */
export const JOB_MARKS = { key: 'marisland.jobs.', pins: 100, archive: 500 } as const;

/** `?fleet=mock`: prompts of a few finished sessions, for "Tekrar dene"; the rest have none. */
export const MOCK_PROMPTS: Readonly<Record<string, string>> = {
  'mock-coding-cast0':
    'Zoom kademesi değişirken titreme var.\nÖnce sorunu gösteren bir test yaz, sonra düzelt.',
  'mock-qa-cast3': 'Gece çekimlerinde kontrastı karşılaştır ve sorunlu kareleri listele.',
};

/**
 * `?fleet=mock`: one Research session that read the web (TASK-742), with a report, so the "Açılan
 * adresler" block of an opened job can be seen. Seed 1001 has no finished Research session.
 */
export const MOCK_WEB = {
  session: 'mock-research-2',
  opened: ['https://example.com/paket-kahve', 'https://example.org/kucuk-isletme/satis-sayfasi'],
} as const;

/** `?fleet=mock`: what the report of a finished session says, per island (TASK-744). */
export const MOCK_REPORTS = {
  hq: {
    summary: 'Haftalık plan güncellendi, iki iş adalara dağıtıldı.',
    files: ['reports/2026-W45.md — bu haftanın iki işi'],
  },
  coding: {
    summary: 'Form artık saat dilimini doğru kaydediyor, iki test eklendi.',
    files: ['src/form.ts — saat dilimi düzeltildi', 'src/form.test.ts — iki yeni test'],
    next: 'QA adası formu telefonda bir kez denesin.',
  },
  marketing: {
    summary: 'Üç gönderi taslağı hazır, görseller Design’da.',
    files: ['reports/2026-W45.md — üç gönderi metni', 'drafts/kis-kampanyasi.md — ilk taslak'],
  },
  qa: {
    summary: '14 kare puanlandı, iki uyarı not edildi.',
    files: ['knowledge/puanlama.md — puanlar ve uyarılar'],
    next: 'Gölge uyarısı için Coding adasına küçük bir iş açılabilir.',
  },
  design: {
    summary: 'İki prop varyantı hazır, üçgen bütçesi içinde.',
    files: ['knowledge/prop-silueti.md — ölçüler ve renkler'],
  },
  devops: {
    summary: 'Deploy akışı düzeltildi, CI süresi kısaldı.',
    files: ['.github/workflows/deploy.yml — önbellek adımı'],
  },
  research: {
    summary: 'Üç kaynak karşılaştırıldı, öneri rapora yazıldı.',
    files: ['knowledge/maliyet-30-gun.md — tablo ve öneri'],
    next: 'Marketing adası ikinci kaynaktaki fiyat diliyle bir taslak denesin.',
  },
} satisfies Record<ThemeId, FleetReport>;

/** TASK-744: how much of a final report is kept on a session (`fleet/report-text.ts`). */
export const JOB_REPORT = {
  /** Characters of the report that are read at all. */
  scanMax: 100_000,
  summaryMax: 600,
  nextMax: 400,
  files: 20,
  fileMax: 160,
  /** Segments kept of an absolute path of the machine. */
  pathTail: 2,
} as const;

export const SESSION_VIEW = {
  facts: { time: 'Süre', turns: 'Tur', cost: 'Maliyet' },
  /** Time since the last line of a session at work. */
  lastMove: (ago: string): string => `son hareket ${ago}`,
  gone: 'Bu adım artık listede yok; yukarıdaki son bilinen durum.',
  /** Where it came from. */
  origin: { you: 'sen başlattın', terminal: 'terminalde başlattın' },
  parent: (island: string): string => `${island} verdi`,
  parentHint: (title: string): string => `Ana adımı aç: ${title}`,
  subParent: 'ana adımı aç',
  children: 'Verdiği iş',
  /** Button of the amber card: this session's hand-off in the inbox. */
  decide: 'Karar ver',
  request: (title: string, n: number): string => `İstek: ${title} · ${n} adım`,
  gates: (names: string): string => `Onayını bekliyor: ${names}`,
  waitsFor: (names: string): string => `İşi süren: ${names}`,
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
    label: 'Adım kaydı',
    prompt: 'İstek',
    init: 'başlangıç',
    toolCount: (n: string): string => `${n} araç`,
    tools: (n: number): string => `${n} araç çağrısı`,
    failed: (n: number): string => `${n} başarısız`,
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
    done: 'Devamını yaz…',
    fresh: 'Ne yapılsın?',
    label: 'Yazılacak iş',
    sending: 'Gönderiliyor…',
    held: {
      queued: 'Adım sırada. Taslağın burada durur, iş bitince gönderebilirsin.',
      running: 'Adım sürüyor. Taslağın burada durur, iş bitince gönderebilirsin.',
      handoff: 'Verdiği iş sürüyor. Taslağın burada durur, bitince gönderebilirsin.',
      approval: 'Önce onayını bekliyor. Taslağın burada durur.',
    },
    lost: 'Bridge bağlantısı koptu. Taslağın burada durur, bağlanınca gönderebilirsin.',
    refused: (why: string): string => `Bridge kabul etmedi: ${why}`,
    stopRefused: (why: string): string => `Durdurulamadı: ${why}`,
    unanswered: 'Bridge henüz cevap vermedi. İş başlamadıysa yeniden gönderebilirsin.',
  },
  /** A sent prompt without an answer this long may be sent again (ms). */
  ackMs: 15_000,
} as const;
