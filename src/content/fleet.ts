import type { ThemeId } from '../world/types.ts';
import type { LineKind, SessionStatus } from '../fleet/protocol.ts';

/**
 * Fleet layer (Faz 4, `mar-plans/FLEET.md`): the island panel's look and the client's timings.
 * Times in ms unless noted.
 */
export const FLEET = {
  /** Reconnect backoff: first wait, cap; a never-connected client gives up after `giveUpAfter` failures. */
  reconnect: { firstMs: 1000, maxMs: 30_000, giveUpAfter: 3 },
  /** Lines kept per session in the store (oldest dropped); above `SESSION_VIEW.tailLines`. */
  linesCap: 3000,
  /** Wall clock under capture (`freeze=1`): 2026-11-07 12:00 UTC, so durations are reproducible. */
  captureNow: 1_794_052_800_000,
  /** The live default only on these hosts (a public page probing localhost asks for permission). */
  liveHosts: ['localhost', '127.0.0.1', '[::1]'] as readonly string[],
  /** The panel's island follows the orbit target once it moved this far (u) since the last pick. */
  focusMoveU: 6,
  /** Islands farther than `reach × focusReach` from the orbit target are not "focused". */
  focusReach: 1.6,
} as const;

export const FLEET_PANEL = {
  /** Rows shown; the rest collapse into the "+N" footer. */
  rowCap: 12,
  /** Running glyph halo pulse (s); off under capture (`.mar-hud-instant`). */
  pulseSeconds: 1.6,
  fonts: { header: "600 18px/1.1 'Fredoka',sans-serif", row: "700 13px/1.3 'Nunito',sans-serif" },
  statusLabel: {
    queued: 'sırada',
    running: 'sürüyor',
    waiting: 'onay bekliyor',
    done: 'bitti',
    error: 'yarıda kaldı',
    stopped: 'durduruldu',
  } satisfies Record<SessionStatus, string>,
  /** Jobs with work going on (`fleet/counts.ts`). */
  runningCount: (n: number): string => `${n} iş sürüyor`,
  /** Under the list: sessions past `rowCap` (opens the İşler tab). */
  more: (n: number): string => `+${n} daha`,
  empty: 'Bu adada iş yok · + ile başlat',
  /** TASK-583: the "+" button of the header / an island block opens the new-session prompt box. */
  newSession: 'Yeni iş',
  /** The whole fleet (M41): title and the search box. */
  fleetTitle: 'Ekip',
  fleetIslands: (n: number): string => `${n} ada`,
  searchPlaceholder: 'Ara: başlık, agent, ada, durum',
  searchEmpty: 'Eşleşen iş yok',
} as const;

/**
 * Status glyphs (TASK-572): readable without colour (several island accents sit close to the status
 * hues) and without the pulse (off under capture). `color: ''` = the island accent. SVG, 12×12 box.
 *   halo   — filled dot with a ring around it (running)
 *   ring   — hollow ring with a centre dot (waiting for a gate)
 *   check  — check mark (done)
 *   cross  — × (error)
 *   square — rounded square (stopped)
 *   dashed — dashed hollow ring (queued)
 * and, for the finer states of `content/session-view.ts`:
 *   ask    — question mark (a terminal session asks), pause — two bars (its turn ended),
 *   link   — two linked rings (waits for its hand-offs)
 */
export type StatusGlyph =
  'halo' | 'ring' | 'check' | 'cross' | 'square' | 'dashed' | 'ask' | 'pause' | 'link';
export const FLEET_STATUS = {
  glyph: {
    queued: 'dashed',
    running: 'halo',
    waiting: 'ring',
    done: 'check',
    error: 'cross',
    stopped: 'square',
  } satisfies Record<SessionStatus, StatusGlyph>,
  color: {
    queued: '#9A95AE',
    running: '',
    waiting: '#E0A21F',
    done: '#4FA35E',
    error: '#D9443A',
    stopped: '#9A95AE',
  } satisfies Record<SessionStatus, string>,
  /** Glyph box (px) in the rows and the terminal header. */
  sizePx: 12,
  /** Stroke width (glyph units of the 12-unit box). */
  stroke: 2.2,
} as const;

/** Money as the panel writes it, everywhere ("$0.31"). */
export const money = (usd: number): string => `$${usd.toFixed(2)}`;

/** TASK-752: there is a bridge, but it does not know this page. Stands in the panel's place. */
export const FLEET_KEY_CARD = {
  title: 'Panel için bağlantı gerekli',
  lines: [
    'Bridge çalışıyor ama bu sayfada anahtarı yok ya da anahtar eski.',
    'Bridge’i başlattığın terminalde yazan bağlantıyı aç. Bridge her başladığında yeni bir bağlantı yazar.',
  ],
} as const;

/** Session view (M41, `ui/fleet-term.ts`): buttons, result bar; its states and copy are in `content/session-view.ts`. */
export const FLEET_TERM = {
  newTitle: 'Bu adada yeni iş',
  send: 'Gönder',
  start: 'Başlat',
  stop: 'Durdur',
  noLines: 'Henüz satır yok',
  newHint:
    'İlk yazdığın işi başlatır; ilk satırı başlık olur. Enter gönderir, Shift+Enter yeni satır açar.',
  offline: 'Bridge bağlı değil, komut gitmedi',
  turns: (n: number): string => `${n} tur`,
  cost: (usd: number): string => money(usd),
  /** Prompt box height (px): min, max (it grows with the text up to max). */
  promptPx: [38, 120] as const,
  /**
   * Result bar copy (TASK-579): the bridge writes "done · 13 turns · $0.4100 · 3551.0 s", the
   * terminal shows "tamamlandı · 13 tur · $0.41 · 59 dk". Status words by prefix (`error_max_turns`
   * reads as `error`); the run time in `sec` under a minute, else `FLEET_DURATION` minutes / hours.
   */
  resultStatus: { done: 'tamamlandı', error: 'yarıda kaldı', stopped: 'durduruldu' } as Readonly<
    Record<string, string>
  >,
  sec: 'sn',
  colors: { stderr: '#C2413A', resultBg: '#6CC07A26', failBg: '#E2574C1F' },
  /** Gönder / Başlat label colour on the island accent: ink on the light accents (contrast ≥ 2.8, tested). */
  onAccent: {
    hq: '#FFFFFF',
    coding: '#FFFFFF',
    marketing: '#FFFFFF',
    qa: '#3B3A5A',
    design: '#FFFFFF',
    devops: '#3B3A5A',
    research: '#3B3A5A',
  } satisfies Record<ThemeId, string>,
} as const;

/**
 * Session <-> bot binding (TASK-564, `life/fleet-bots.ts`): a live session seats one department bot
 * at a desk and floats an accent diamond over its head (its own InstancedMesh, life/fleet-beacons.ts).
 */
export const FLEET_BOTS = {
  /** Sim seconds a bot keeps its desk and marker after its session ended (done / error / stopped). */
  releaseDelayS: 8,
  /** The marker gem (u, bot space): centre height above the head top, half height, half width; the stalk below it. */
  beacon: {
    lift: 1.3,
    ry: 0.36,
    rx: 0.23,
    stalkFrom: 0.26,
    stalk: 0.02,
    /** Cream ring radius (x gem half width) and the gem's lit top (accent mixed toward cream). */
    ring: 1.5,
    shine: '#FFF6E0',
    shineMix: 0.25,
  },
  /** Capacity of the beacon InstancedMesh (one instance per bound bot; count 0 = no draw call). */
  maxBeacons: 64,
  /** Beacon motion on sim time (scaled by the motion scale): bob height (u, bot space) and period (s), spin (rad/s). */
  beaconMotion: { bob: 0.12, period: 2.4, spin: 0.9 },
  /**
   * Open-air stops (content/offices WORK_SPOTS defs, all in ACTIVITY itineraries) a department's bot prefers: they
   * read from outside, so the beacon is not hidden under a roof. First free stop of the list wins.
   */
  openDesks: {
    hq: ['bellPost', 'timetableBoard'],
    coding: ['pergolaDesk'],
    marketing: ['megaphoneStand', 'marqueeSign'],
    qa: ['stampDesk', 'clipboardWall'],
    design: ['hotShop', 'stainedScreen'],
    devops: ['anvil', 'incidentSign'],
    research: ['chalkboard', 'orrery'],
  } as Readonly<Partial<Record<string, readonly string[]>>>,
  /** Hover title: pointer offset (px) and max width (px); text = agent (small caps) + title. */
  tip: { dx: 14, dy: 18, maxWidth: 260 },
} as const;

/**
 * The head mark of a terminal session's bot (TASK-731): the panel's terminal mark (a prompt in a
 * window) as a small bubble over the head that faces the camera, its glyph telling the state. Sizes in
 * bot-space u (the bot's instance scale applies), colours of the window and the five glyphs.
 */
export const TERMINAL_MARK = {
  /** Window half width / height, corner radius, accent rim width, tail height. */
  hw: 0.36,
  hh: 0.29,
  corner: 0.11,
  rim: 0.065,
  tail: 0.13,
  /** Glyph stroke. */
  stroke: 0.075,
  /** Window centre above the head top. */
  lift: 0.8,
  window: '#34324F',
  /** Glyph per state (`MARK_STATE`). */
  ink: ['#FFF8EC', '#FFC23D', '#BDB8D6', '#8BE39B', '#FF9A8A'],
  /** Screen-size floor (the panel gem too): beyond `refDist` u the mark grows with the distance, at most `maxGrow` x. */
  refDist: 55,
  maxGrow: 2.2,
  /** A subagent's mark (x the main thread's). */
  subScale: 0.74,
  /** Share of amber in the rim of a window that waits for the user: from .. to over the pulse. */
  askMix: [0.8, 1] as const,
  /** Sessions of an island without a bot: small windows hanging by the holder's mark. */
  pip: { max: 5, scale: 0.46, gap: 0.3, drop: 0.56 },
} as const;

/** Glyph of the terminal mark: at work, asks the user, turn ended, finished, failed or stopped. */
export const MARK_STATE = { work: 0, ask: 1, rest: 2, done: 3, fail: 4 } as const;
export type MarkState = (typeof MARK_STATE)[keyof typeof MARK_STATE];

/** "ne zamandır" format: under `justNowS` → "az önce", then minutes, hours + minutes, days. */
export const FLEET_DURATION = {
  justNowS: 60,
  justNow: 'az önce',
  min: 'dk',
  hour: 'sa',
  day: 'g',
  /** The work of a job, apart from a session's span, which may hold hours of waiting. */
  worked: (t: string): string => `${t} çalışma`,
  withWait: (t: string): string => `${t} (bekleme dahil)`,
} as const;

/** Deterministic `?fleet=mock` feed (label 'fleet-mock', seeded by `seed`). */
export const FLEET_MOCK = {
  perIsland: [2, 5] as const,
  /** startedAt offsets before `now` (s): 3 min … 6 h. */
  startedAgoS: [180, 21_600] as const,
  /** Finished sessions ran this long (s). */
  ranS: [120, 3600] as const,
  /** Summary line of a finished session, per island (TASK-732, the reports tab). */
  summaries: {
    hq: 'Haftalık plan güncellendi, iki iş adalara dağıtıldı.',
    coding: 'Hata giderildi, testler yeşil.',
    marketing: 'Üç gönderi taslağı hazır, görseller Design’da.',
    qa: '14 kare puanlandı, iki uyarı not edildi.',
    design: 'İki prop varyantı hazır, üçgen bütçesi içinde.',
    devops: 'Deploy akışı düzeltildi, CI süresi kısaldı.',
    research: 'Üç kaynak karşılaştırıldı, öneri rapora yazıldı.',
  } satisfies Record<ThemeId, string>,
  /** Line feed interval (s). */
  feedEveryS: [2, 4] as const,
  /** TASK-746: one running session with a history this long, to measure the views with. */
  long: { id: 'mock-devops-0', lines: 6000 },
  /** Status weights of the non-first sessions (the first of each island runs). */
  statusWeights: [
    ['running', 3],
    ['done', 4],
    ['waiting', 1],
    ['queued', 1],
    ['error', 1],
    ['stopped', 0.5],
  ] as const satisfies readonly (readonly [SessionStatus, number])[],
  agents: {
    hq: ['default', 'planner', 'reviewer'],
    coding: ['engine', 'shader', 'worldgen', 'default'],
    marketing: ['copywriter', 'social', 'default'],
    qa: ['qa', 'visual-qa', 'default'],
    design: ['props', 'art-director', 'default'],
    devops: ['devops', 'release', 'default'],
    research: ['researcher', 'analyst', 'default'],
  } satisfies Record<ThemeId, readonly string[]>,
  titles: {
    hq: [
      'Haftalık rapor taslağı',
      'Faz 4 yol haritası gözden geçirme',
      'Ada bütçe tavanlarını ayarla',
      'Karar defterine D-142 ekle',
      'Agent izin listesini denetle',
      'Aylık ekip özeti hazırla',
    ],
    coding: [
      'Liman iskelesi gölge acne düzeltmesi',
      'WASD kamera hareketini ekle',
      'Su shader’ında köpük bandı titremesi',
      'Prop batcher bellek sızıntısı',
      'Zoom kademe geçişinde pop hatası',
      'Worker hareket testlerini hızlandır',
    ],
    marketing: [
      '5 sosyal medya gönderisi yaz',
      'Demo sayfası için kısa tanıtım metni',
      'Lansman e-postası taslağı',
      'Instagram hikâye serisi planı',
      'Basın bülteni İngilizce çevirisi',
      'Haftalık bülten başlıkları',
    ],
    qa: [
      'M40 ekran görüntülerini puanla',
      'Gece karelerinde siyah gölge kontrolü',
      'Panel metni okunabilirlik testi',
      'Determinizm regresyonu: seed 4004',
      'Mobil dokunmatik akış kontrolü',
    ],
    design: [
      'Fener kulesi için yeni çatı modeli',
      'Ada paneli ikon seti',
      'Gün batımı paleti ince ayarı',
      'Atölye ağacı yaprak yoğunluğu',
      'Pazar tezgâhı renk varyantları',
    ],
    devops: [
      'Pages deploy süresini kısalt',
      'CI’da shots önbelleği',
      'Bridge için systemd servis dosyası',
      'pnpm bağımlılık güncellemesi',
      'Sürüm notlarını otomatik üret',
    ],
    research: [
      'Stilize su render teknikleri taraması',
      'Prosedürel bulut yöntemleri karşılaştırma',
      'Rakip diorama oyunları analizi',
      'Agent maliyet raporu: son 30 gün',
      'Kullanıcı görüşmesi notlarını özetle',
    ],
  } satisfies Record<ThemeId, readonly string[]>,
  /** Feed / last lines: tool calls and short assistant notes. */
  lines: [
    'Read src/render/water/water.ts',
    'Edit src/content/fleet.ts',
    'Bash pnpm test',
    'Grep "shadowBias" src/',
    'Testler geçti, şimdi ekran görüntülerine bakıyorum',
    'Bash pnpm typecheck',
    'Write mar-docs/DECISIONS.md',
    'Taslağı kısalttım, iki başlık önerisi hazır',
    'Glob src/ui/*.ts',
    'Bash pnpm shots dev --only=F-panel',
    'Kontrast düşük kalmış, rengi koyulaştırıyorum',
    'Read mar-docs/ART_BIBLE.md',
  ] as readonly string[],
  /**
   * Department feed / last lines (D-143 Open): an island listed here draws from its own pool instead of
   * `lines` (same draw count, so the RNG order is unchanged); its first (running) session shows the
   * pool's first line. Coding keeps the dev tool lines.
   */
  islandLines: {
    hq: [
      'Haftalık rapor derlendi',
      'Read reports/2026-W45.md',
      'Ada bütçeleri tabloya işlendi',
      'Write memory/karar-ozeti.md',
      'Üç ada liderine özet gitti',
      'Grep "D-14" mar-docs/DECISIONS.md',
      'Maliyet tavanı aşılmamış, devam',
      'Read fleet/islands/qa/reports/son.md',
    ],
    marketing: [
      'Instagram carousel taslağı 3/5',
      'Write drafts/lansman-epostasi.md',
      'Başlık önerileri: 4 hazır, 2 elendi',
      'Read knowledge/marka-sesi.md',
      'Hashtag listesi kısaltıldı',
      'Write drafts/bulten-w46.md',
      'Görsel altyazıları Türkçe ve İngilizce hazır',
      'Glob drafts/*.md',
    ],
    qa: [
      'W27 contact sheet puanlandı',
      'Read shots/dev-t566/manifest.json',
      'F-panel PASS, F-bot WARN notu düştüm',
      'Bash pnpm shots ci --assert',
      'Gece karelerinde 2 siyah gölge buldum',
      'Write reports/m40-qa.md',
      'Seed 4004 iki koşuda aynı piksel',
      'Glob shots/dev-t566/*.png',
    ],
    design: [
      'Palet önerisi: kum + turkuaz',
      'Write knowledge/ikon-seti.md',
      'Çatı varyantı B daha sıcak duruyor',
      'Read mar-docs/ART_BIBLE.md',
      'Kontrast düşük kalmış, rengi koyulaştırıyorum',
      'Edit knowledge/palet.md',
      'Üç tezgâh rengi seçildi',
      'Glob knowledge/*.md',
    ],
    devops: [
      'Pages deploy 1 dk 12 s',
      'Bash pnpm build',
      'CI önbelleği ısındı, shots 38 s',
      'Read .github/workflows/pages.yml',
      'pnpm audit: 0 kritik',
      'Edit .github/workflows/ci.yml',
      'Bridge servisi yeniden başladı',
      'Grep "cache" .github/',
    ],
    research: [
      '3 kaynak özetlendi',
      'Read knowledge/su-render-notlari.md',
      'Karşılaştırma tablosu hazır',
      'Write reports/bulut-yontemleri.md',
      'İki makale elendi, eski sürüm',
      'Grep "toon" knowledge/',
      'Maliyet: son 30 günde $41,20',
      'Glob knowledge/*.md',
    ],
  } as Readonly<Partial<Record<ThemeId, readonly string[]>>>,
  /** Replayed history of a snapshot session (`tail`): this many steps after the prompt. */
  historySteps: [4, 9] as const,
  /** Spend per mock turn (USD), for the header and the result bar. */
  costPerTurn: [0.01, 0.09] as const,
  /** tool_result first lines per tool. */
  results: {
    Read: ['218 satır', '96 satır', '412 satır'],
    Edit: ['Dosya güncellendi'],
    Write: ['Dosya yazıldı'],
    Bash: ['Tests  3615 passed (162 files)', 'tsc: 0 hata', 'Done in 41.2s'],
    Grep: ['3 eşleşme', '11 eşleşme'],
    Glob: ['14 dosya'],
  } as Readonly<Record<string, readonly string[]>>,
  /** stderr line of a failed mock session. */
  errorLine: 'exit 1: komut başarısız oldu',
  /**
   * `start` / `send` offline (M41): the prompt as a `user` line, then these steps (`afterS` after the
   * previous one), then the result line and `done` after `doneAfterS`; ≈ 10 s in all.
   */
  script: [
    { afterS: 1.2, kind: 'assistant', text: 'Görevi okudum, ilgili dosyalara bakıyorum' },
    { afterS: 1.6, kind: 'tool_use', tool: 'Read', text: 'Read src/content/fleet.ts' },
    { afterS: 1.0, kind: 'tool_result', tool: 'Read', text: '218 satır' },
    { afterS: 2.2, kind: 'tool_use', tool: 'Bash', text: 'Bash pnpm test' },
    { afterS: 2.4, kind: 'tool_result', tool: 'Bash', text: 'Tests  3615 passed (162 files)' },
    { afterS: 1.4, kind: 'assistant', text: 'Tamam, değişiklik hazır ve testler yeşil' },
  ] as readonly { afterS: number; kind: LineKind; text: string; tool?: string }[],
  doneAfterS: 0.8,
  scriptCostUsd: 0.04,
  /**
   * Terminal sessions (TASK-721, D-207), appended last without a draw: two at work (one with
   * subagents), one that asks, two whose turn ended, one finished. Invented names only. `agoS` =
   * started, `movedS` = last activity, both before `now`; `of` = index of the main thread.
   */
  terminal: [
    {
      project: 'ornek-dukkan',
      island: 'coding',
      agent: 'default',
      title: 'Sepet toplamı yuvarlama hatası',
      status: 'running',
      tool: 'Edit',
      agoS: 2520,
      movedS: 8,
      turns: 31,
    },
    {
      project: 'ornek-dukkan',
      island: 'research',
      agent: 'Explore',
      title: 'Fiyat hesaplayan dosyaları bul',
      status: 'done',
      tool: 'Grep',
      agoS: 2280,
      movedS: 2040,
      turns: 12,
      of: 0,
    },
    {
      project: 'ornek-dukkan',
      island: 'qa',
      agent: 'test-runner',
      title: 'Sepet testlerini koştur',
      status: 'running',
      tool: 'Bash',
      agoS: 190,
      movedS: 15,
      turns: 4,
      of: 0,
    },
    {
      project: 'deneme-blog',
      island: 'coding',
      agent: 'default',
      title: 'Yazı arşivi sayfası',
      status: 'waiting',
      tool: 'AskUserQuestion',
      agoS: 3300,
      movedS: 90,
      turns: 18,
    },
    {
      project: 'deneme-blog',
      island: 'coding',
      agent: 'default',
      title: 'README düzeni',
      status: 'waiting',
      tool: 'Write',
      agoS: 1500,
      movedS: 660,
      turns: 7,
    },
    {
      project: 'ornek-notlar',
      island: 'coding',
      agent: 'default',
      title: 'Not içe aktarma denemesi',
      status: 'waiting',
      tool: 'Bash',
      agoS: 5400,
      movedS: 1380,
      turns: 22,
    },
    {
      project: 'ornek-notlar',
      island: 'coding',
      agent: 'default',
      title: 'Etiket filtresi',
      status: 'done',
      tool: 'Bash',
      agoS: 9000,
      movedS: 6600,
      turns: 40,
    },
  ] as readonly {
    project: string;
    island: ThemeId;
    agent: string;
    title: string;
    status: SessionStatus;
    tool: string;
    agoS: number;
    movedS: number;
    turns: number;
    of?: number;
  }[],
  /**
   * Scripted request chain (M42, D-149): appended after the drawn sessions (no RNG, so those stay as
   * they were). The Marketing parent's run ended with two hand-off sections: one round (the parent
   * waits until both are answered and the allowed children are done, then resumes once with all
   * reports). Variant `pending`: both gates wait. Variant `allowed`: the Design gate was allowed and
   * its child runs, the Coding gate still waits. Ago times in s before `now`.
   */
  chain: {
    requestId: 'req-chain',
    parentId: 'mock-marketing-chain',
    title: 'Lansman haftası için 5 sosyal medya gönderisi',
    parentAgent: 'social',
    from: 'marketing' as ThemeId,
    parentAgoS: 840,
    /** The parent's first run ended (and the gates opened) this long ago. */
    gateAgoS: 150,
    /** `allowed`: the first gate's answer and its child's start. */
    childAgoS: 10,
    /** `leaving` (TASK-650 deck close-up): the gate was allowed this long ago, the ship is casting off. */
    leaveAgoS: 1,
    /**
     * `returned`: the gate was allowed this long ago and the child ended `returnedAgoS` s before the capture clock
     * (negative = after it; F-courier-deck-return runs simt 14 and so lands 5 s into the return leg, the ship clear of the Design barge at the same berth).
     */
    returnedChildAgoS: 120,
    returnedAgoS: -9,
    turns: 6,
    costUsd: 0.31,
    parentLines: [
      { kind: 'tool_use', tool: 'Read', text: 'Read knowledge/marka-sesi.md' },
      { kind: 'tool_result', tool: 'Read', text: '96 satır' },
      { kind: 'assistant', text: 'Lansman haftası için 5 gönderi: 2 duyuru, 3 ada tanıtımı' },
      { kind: 'tool_use', tool: 'Write', text: 'Write drafts/sosyal-5.md' },
      { kind: 'tool_result', tool: 'Write', text: 'Dosya yazıldı' },
      {
        kind: 'assistant',
        text: '## Özet\n5 gönderi metni drafts/sosyal-5.md içinde, Türkçe ve İngilizce.\n\n## → design: 5 gönderi için kare görsel önerisi\n\n## → coding: demo sayfasına gönderi önizleme kartları',
      },
    ] as readonly { kind: LineKind; text: string; tool?: string }[],
    /** The parent row's last line while the gates wait. */
    parentLast: '2 iş onay bekliyor: design, coding',
    /** One gate per hand-off section; `handoff` = the gate prompt (the section's text). */
    gates: [
      {
        id: 'gate-chain-design',
        to: 'design' as ThemeId,
        childId: 'mock-design-chain',
        childAgent: 'art-director',
        handoff:
          '5 gönderi için kare görsel önerisi. Her biri 1080×1080, marka paleti (kum + turkuaz); gönderi metinleri drafts/sosyal-5.md içinde, ilk ikisi lansman duyurusu, son üçü ada tanıtımı.',
        childLines: [
          { kind: 'tool_use', tool: 'Read', text: 'Read drafts/sosyal-5.md' },
          { kind: 'tool_result', tool: 'Read', text: '64 satır' },
          { kind: 'assistant', text: 'Palet: kum + turkuaz, 5 kare için kompozisyon çiziyorum' },
          { kind: 'tool_use', tool: 'Write', text: 'Write knowledge/sosyal-kareler.md' },
        ] as readonly { kind: LineKind; text: string; tool?: string }[],
        report: '5 kare görsel önerisi knowledge/sosyal-kareler.md içinde.',
      },
      {
        id: 'gate-chain-coding',
        to: 'coding' as ThemeId,
        childId: 'mock-coding-chain',
        childAgent: 'engine',
        handoff:
          'Demo sayfasına gönderi önizleme kartları: 5 kart, metin + kare görsel yeri, mobilde tek sütun.',
        childLines: [
          { kind: 'tool_use', tool: 'Glob', text: 'Glob src/ui/*.ts' },
          { kind: 'tool_result', tool: 'Glob', text: '14 dosya' },
        ] as readonly { kind: LineKind; text: string; tool?: string }[],
        report: 'Önizleme kartları demo sayfasında, testler yeşil.',
      },
    ],
    /** Child prompt = context header + hand-off (the bridge's `childPrompt`, short). */
    childPrompt: (title: string, from: string, handoff: string): string =>
      `İstek: ${title}\n${from} adasından gelen iş.\n\n${handoff}`,
    /** The parent's resume after the round: one block per gate. */
    report: (island: string, text: string): string => `${island} adasından rapor:\n${text}`,
    denied: (island: string): string => `${island} adasına verilen iş reddedildi`,
  },
} as const;

/**
 * Island hand-off gates and request chains (M42, D-149): words and colours of a hand-off in the
 * inbox (`content/inbox.ts`, `ui/inbox.ts`) and on the courier card, the fleet view's request groups.
 */
export const FLEET_GATE = {
  /** Card head: "Marketing → Design". */
  arrow: '→',
  allow: 'İzin ver',
  deny: 'Reddet',
  /** Prompt toggle under the clamp (TASK-580): the full request, then back to the clamp. */
  more: 'devamı',
  less: 'daha az',
  /**
   * An answered card collapses to one muted line ("izin verildi · 2 dk"). The line stays while the
   * parent session is live (capped at `liveCapS` since the answer); once the parent ended it lasts
   * this many seconds (from the later of the answer and the parent's end), then disappears.
   * `answeredAt` comes from the bridge, else when the panel saw the answer; gates already answered
   * when first seen without it are not shown (TASK-580).
   */
  collapseS: 300,
  liveCapS: 24 * 3600,
  answered: { allowed: 'izin verildi', denied: 'reddedildi' } as const,
  /** Fleet view group label over the sessions of a multi-session request. */
  group: (title: string): string => `İstek · ${title}`,
  /** Fleet view: indent (px) per hand-off depth. */
  indentPx: 16,
  colors: {
    /** Card tint and its left bar (the waiting amber of FLEET_STATUS). */
    cardBg: '#FFF3D9',
    bar: '#E0A21F',
    allowBg: '#3E9A57',
    allowInk: '#FFFFFF',
    denyBg: '#3B3A5A14',
  },
} as const;

/**
 * Wide mode of the inspector (the admin window of M43, TASK-585; `ui/board.ts` since TASK-720): the
 * fleet's projects, sessions and the knowledge base (read-only, searchable).
 */
export type AdminTab = 'sohbet' | 'projeler' | 'sessionlar' | 'hafiza' | 'bilgi' | 'raporlar';
export const ADMIN = {
  title: 'Admin',
  /** Tab ids (URL `admin=<tab>:<path>`) and labels, in bar order. */
  tabs: [
    ['sohbet', 'Sohbet'],
    ['projeler', 'Projeler'],
    ['sessionlar', 'İşler'],
    ['hafiza', 'Hafıza'],
    ['bilgi', 'Bilgi'],
    ['raporlar', 'Raporlar'],
  ] as const satisfies readonly (readonly [AdminTab, string])[],
  /** A file older than this (days, from `mtime`) gets the "eski" badge. */
  staleDays: 30,
  stale: 'eski',
  search: {
    placeholder: 'Ara: hafıza, bilgi, rapor',
    minChars: 2,
    debounceMs: 250,
    /** Matching lines shown per file. */
    linesPerFile: 3,
    empty: 'Eşleşen satır yok',
    /** A hit in the frontmatter (the document header), which has no line number. */
    header: 'üst',
    count: (hits: number, files: number): string => `${hits} satır · ${files} dosya`,
  },
  /** Projeler tab. */
  projects: {
    /** Jobs (`fleet/counts.ts`); the card's head is narrow: what is zero is left out. */
    counts: (waiting: number, running: number, finished: number): string =>
      [
        waiting ? `${waiting} bekliyor` : '',
        running ? `${running} sürüyor` : '',
        finished ? `${finished} bitti` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'iş yok',
    countsTip: (waiting: number, running: number, finished: number): string =>
      `${waiting} iş seni bekliyor · ${running} iş sürüyor · ${finished} iş bugün bitti`,
    noAgents: 'Henüz agent yok',
    start: 'Bu projede başlat',
    startGo: 'Başlat',
    cancel: 'Vazgeç',
    promptPlaceholder: 'Ne yapılsın? Proje dizini işe eklenir.',
    add: '+ proje',
    addHint: 'Ekibin çalışabileceği bir dizin kaydet',
    fields: { name: 'Ad', dir: 'Dizin (mutlak yol)', note: 'Not' },
    addGo: 'Kaydet',
    remove: 'Kaldır',
    removeHint: 'Projeyi listeden kaldır',
    removeAsk: 'Listeden kaldırılsın mı? Dizine ve dosyalara dokunulmaz.',
    removeGo: 'Listeden kaldır',
    empty: 'Kayıtlı proje yok',
    /** TASK-737: the brand choice on a project's card. */
    brand: {
      label: 'Marka',
      none: 'Marka yok',
      add: '+ yeni marka…',
      name: 'Marka adı',
      nameMax: 60,
      go: 'Ekle',
    },
    /** Accent bar when a project has no `color` (by index). */
    palette: [
      '#4FC3C9',
      '#FF8A65',
      '#9C7BD8',
      '#6CC07A',
      '#F2B740',
      '#E86A92',
    ] as readonly string[],
  },
  /** İşler tab (TASK-744; the Session'lar tab of TASK-630): jobs on a board, filtered and sorted. */
  sessions: {
    /** Title-bar search placeholder while this tab is active. */
    placeholder: 'Ara: iş, agent, ada, proje, id',
    /** Tab label count: all jobs, or shown / all once a filter or the search narrows the board. */
    tabCount: (shown: number, total: number, filtered: boolean): string =>
      filtered ? `${shown}/${total} iş` : `${total} iş`,
    /** Cards of a column rendered at once; the "N daha" button adds another page. */
    pageSize: 30,
    /** Characters of a planned step's prompt in the job view (the inbox shows all of it). */
    promptMax: 400,
    more: (n: number): string => `${n} daha`,
    islandsAll: 'hepsi',
    islandsLabel: 'Ada',
    project: { all: 'Tüm projeler', none: 'proje yok', label: 'Proje' },
    periodLabel: 'Dönem',
    period: [
      ['all', 'Her zaman'],
      ['today', 'Bugün'],
      ['week', '7 gün'],
    ] as const,
    /** Days "7 gün" reaches back (from `now`). */
    weekDays: 7,
    /** The fold with the rest of the filters. */
    filter: (on: number): string => (on ? `Filtre · ${on}` : 'Filtre'),
    failedOnly: 'yalnız yarıda · durmuş',
    sort: [
      ['new', 'Yeni'],
      ['duration', 'Süre'],
      ['cost', 'Maliyet'],
      ['turns', 'Tur'],
    ] as const,
    sortLabel: 'Sırala',
    empty: 'Eşleşen iş yok',
    clear: 'filtreleri temizle',
    /**
     * Relative start time: "az önce", "3 dk önce", "bugün 14:20", "dün 14:20", "Pzt 14:20",
     * "12 Eki". Day boundaries in local time; capture formats at `captureTzMin` (UTC+3) so the
     * same URL gives the same text on any machine.
     */
    ago: {
      justNowS: 60,
      justNow: 'az önce',
      minutes: (m: number): string => `${m} dk önce`,
      /** Below this many minutes the minutes form wins over "bugün HH:MM". */
      minutesUpTo: 60,
      today: 'bugün',
      yesterday: 'dün',
      weekdays: ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as readonly string[],
      months: [
        'Oca',
        'Şub',
        'Mar',
        'Nis',
        'May',
        'Haz',
        'Tem',
        'Ağu',
        'Eyl',
        'Eki',
        'Kas',
        'Ara',
      ] as readonly string[],
    },
    captureTzMin: 180,
  },
  /** Long runs and how a total says what it leaves out (TASK-634; the report tab, `fleet/report.ts`). */
  stats: {
    /** A live run past this is flagged "uzun"; a terminal main thread past `longOpenMs` since it opened. */
    longRunMs: 30 * 60_000,
    longOpenMs: 4 * 3_600_000,
    /** A total under a minute; from there "5 sa 49 dk", never days (`formatRunTime`). */
    short: '<1 dk',
    none: '—',
    atLeast: '≥ ',
    long: 'uzun',
    longHint: (dur: string): string => `${dur} süredir sürüyor`,
    noteTerminal: (n: number): string =>
      `Terminal (${n}): maliyet yok, tur alt sınır, süre boş beklemeyi de sayar; yalnız son saatler listelenir.`,
    noteUnknown: (n: number): string => `${n} adımın maliyeti henüz belli değil.`,
    noteEstimated: (n: number): string =>
      `${n} adımda çalışma kaydı yok: süre açılıştan son harekete.`,
  },
  /** The mock bridge's 400 texts for `POST /api/projects`. */
  mockErrors: {
    name: 'ad gerekli',
    dir: 'dizin mutlak bir yol olmalı',
    taken: 'bu adla bir proje zaten var',
    missing: 'proje bulunamadı',
    brandName: 'ad 1-60 karakter olmalı',
    brandTaken: 'bu adla bir marka zaten var',
    brandMissing: 'marka bulunamadı',
  },
  /** KB tabs. */
  kb: {
    loading: 'Yükleniyor…',
    offline: 'Bridge bağlı değil',
    offlineHint:
      'Bilgi tabanı bridge üzerinden okunur: `pnpm bridge` ile başlat, yazdığı bağlantıyı aç.',
    noFiles: 'Bu kaynakta dosya yok',
    pick: 'Soldan bir dosya seç',
    allSources: 'Tümü',
    unresolved: 'hafıza bulunamadı',
    kind: {
      memory: 'hafıza',
      knowledge: 'bilgi',
      report: 'rapor',
      claude: 'CLAUDE.md',
      doc: 'belge',
      config: 'config',
      other: 'diğer',
    },
    /** Disc colour of the non-island sources (fleet, mar-docs, hq-memory). */
    neutralDisc: '#9A95AE',
    size: (bytes: number): string =>
      bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`,
  },
  fonts: {
    title: "600 18px/1.1 'Fredoka',sans-serif",
    body: "600 13.5px/1.5 'Nunito',sans-serif",
    small: "800 11px/1.2 'Nunito',sans-serif",
  },
} as const;

/**
 * `?fleet=mock` projects (M43): the snapshot's `projects` and the sessions that work on them
 * (by mock session id; no RNG, so the drawn sessions stay as they were). `createdAgoD` in days.
 */
export const FLEET_MOCK_PROJECTS = {
  projects: [
    {
      id: 'marisland',
      name: 'Marisland',
      dir: '/Users/ornek/Projeler/marisland',
      note: 'three.js takımada dioraması, ekibin kendi evi',
      color: '#4FC3C9',
      createdAgoD: 40,
    },
    {
      id: 'kahve-sitesi',
      name: 'Kahve sitesi',
      dir: '/Users/ornek/Projeler/ornek-kahve-sitesi',
      note: 'Kahve dükkânının sitesi: Next.js + TS, menü ve şubeler',
      color: '#FF8A65',
      createdAgoD: 12,
    },
    {
      id: 'berber-randevu',
      name: 'Berber randevu',
      dir: '/Users/ornek/Projeler/berber-randevu',
      note: 'Randevu takvimi ve hatırlatma mesajları',
      createdAgoD: 3,
    },
  ],
  /** TASK-737, invented. */
  brands: [
    { id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['kahve-sitesi'], createdAgoD: 9 },
    { id: 'deneme-berber', name: 'Deneme Berber', projects: ['berber-randevu'], createdAgoD: 2 },
  ],
  sessions: {
    'mock-coding-0': 'marisland',
    'mock-coding-1': 'marisland',
    'mock-design-0': 'marisland',
    'mock-qa-0': 'marisland',
    'mock-qa-1': 'marisland',
    'mock-marketing-0': 'kahve-sitesi',
    'mock-marketing-1': 'kahve-sitesi',
    'mock-research-0': 'kahve-sitesi',
    'mock-devops-1': 'berber-randevu',
  } as Readonly<Record<string, string>>,
} as const;

/**
 * Courier ship card (M51, TASK-622, `ui/courier-card.ts`): click a courier ship → a card in the
 * fleet panel's look, anchored to the ship's screen position (follows it while it sails). Hover →
 * a one-line tip ("Kurye · Marketing → Design · yolda"). Geometry in px; times on the couriers' clock.
 */
export const FLEET_CARD = {
  width: 288,
  /** Card offset from the ship's projected deck point (px): right of / above it, flipped near the edges. */
  dx: 26,
  dy: 18,
  /** Free margin to the viewport edges (px); the top keeps `top`, the bottom `bottomClear` (the HUD row there). */
  margin: 12,
  top: 64,
  bottomClear: 104,
  /** Gap kept to the panel v2 cards (px). */
  avoidPad: 10,
  /** The ship's anchor point is projected this high above its waterline (u). */
  anchorLift: 1.2,
  /** Prompt clamp (lines), expanded by the "devamı" toggle like the gate card. */
  promptLines: 3,
  /** Pick sphere: radius = `lengthShare` × hull length, centre at the deck (`hullH − draft`) + `lift` (u). */
  pick: { lengthShare: 0.5, lift: 0.3 },
  kind: 'Kurye',
  status: {
    pending: 'bekliyor',
    sailing: 'yolda',
    delivered: 'teslim edildi',
    returning: 'rapor dönüyor',
    idle: 'boşta',
  },
  /** More pending gates of this island behind the shown one. */
  more: (n: number): string => `+${n} onay daha`,
  openChild: 'Alt adımı aç',
  openParent: 'Ana adımı aç',
  /** Idle ship: the island's last voyage ("Son sefer → Design · tamamlandı · 12 dk önce"). */
  last: (to: string, status: string, ago: string): string =>
    `Son sefer → ${to} · ${status} · ${ago}${ago === FLEET_DURATION.justNow ? '' : ' önce'}`,
  lastNone: 'Henüz sefer yok',
  /** Last voyage status when the gate was denied / the child is still running. */
  lastDenied: 'reddedildi',
  lastRunning: 'sürüyor',
  colors: {
    /** Progress track under the status line while sailing (the fill is the from island's accent). */
    track: '#3B3A5A14',
  },
} as const;
