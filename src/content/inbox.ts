/**
 * "Seni bekliyor" inbox (Phase 6 TASK-722): everything that cannot go on without the user, oldest
 * first. The panel answers hand-off gates; a terminal session's question it can only point to.
 * Pure data, times in ms.
 */
export const INBOX = {
  title: 'Seni bekliyor',
  sub: (n: number, oldest: string): string => `${n} iş · en eskisi ${oldest}`,
  subEmpty: 'bekleyen iş yok',
  empty: 'Seni bekleyen iş yok.',
  emptyHint:
    'Bir ada başka adaya iş vermek istediğinde ya da terminaldeki bir iş soru sorduğunda burada görünür.',
  /** One-line row of a job that asks more than once, before its first question. */
  several: (n: number, first: string): string => `${n} soru: ${first}`,
  /** Breakdown of the count (tips). */
  gates: (n: number): string => `${n} onay sorusu`,
  asks: (n: number): string => `${n} terminal sorusu`,
  routes: (n: number): string => `${n} duran plan`,
  since: (t: string): string => `${t} bekliyor`,
  sinceNow: 'yeni geldi',
  gate: {
    wants: (to: string): string => `Sıradaki adımı ${to} adası yapsın mı?`,
    /** What each answer does; an approval spends quota. */
    effect: (to: string, from: string): string =>
      `İzin verirsen ${to} adasında yeni bir adım başlar ve kota harcar. Reddedersen ${from} işi kendisi tamamlar.`,
    /** Lines of the request before "devamı". */
    lines: 6,
  },
  ask: {
    /** `what`: `TERMINAL_VIEW.asking`. */
    said: (what: string): string => `${what}, cevabını terminalde bekliyor.`,
    elsewhere: 'Buradan cevaplanamaz. Cevabı işin açık olduğu terminalde ver.',
    open: 'İşe bak',
  },
  route: {
    paused: 'Plan duraklatıldı. Devam etsin mi?',
    cut: 'Plan yarıda kaldı. Devam etsin mi?',
    why: (text: string): string => `Neden: ${text}`,
    elsewhere: 'Plan kartından sürdürülür. Sen devam ettirmeden sonraki adım başlamaz.',
  },
  /** Fold with the agent, time, turns and cost of the step that asks. */
  facts: 'Ayrıntı',
  agent: (name: string): string => `Agent: ${name}`,
  sending: 'Gönderiliyor…',
  offline: 'Bridge bağlı değil, cevap gitmedi.',
  refused: (why: string): string => `Bridge kabul etmedi: ${why}`,
  /** Why a press on "İzin ver" / "Reddet" did nothing. */
  held: {
    early: 'Kart yeni açıldı ya da yer değiştirdi. Okuyup yeniden bas.',
    repeat: 'Tuşu bırakıp yeniden bas.',
    double: 'Çift tıklama sayılmaz. Bir kez tıkla.',
    other: 'Liste değişti. Okuyup yeniden bas.',
  },
  /** Terminal sessions whose turn merely ended: listed apart, never counted. */
  idle: {
    head: (n: number): string => `${n} açık terminalde sıra sende`,
    hint: 'Onay beklemiyorlar, bu yüzden bekleyen iş sayılmazlar.',
  },
  answered: 'Az önce cevapladıkların',
  /**
   * An answer counts only on a card that has stood still, unchanged, at least this long when the
   * button goes down.
   */
  armMs: 700,
  /** Movement (px) that still counts as standing still. */
  stillPx: 3,
  /** The courier card follows its ship; a move this long (px) is a jump to another place. */
  jumpPx: 24,
} as const;

/**
 * Bugün (TASK-757): the first page of the panel. Its title is the answer to "what do I have to do
 * now"; under the waiting jobs stand what runs and what finished today.
 */
export const TODAY = {
  waiting: (n: number): string => (n ? `${n} iş seni bekliyor` : 'Seni bekleyen iş yok'),
  /** Nothing waits, something runs. */
  calm: 'Şu an yapman gereken bir şey yok. Süren işler bitince sonucu burada görürsün.',
  running: (n: number): string => `Sürüyor · ${n}`,
  finished: (n: number): string => `Bugün bitti · ${n}`,
  /** Rows of each column. */
  rows: 5,
  all: 'Hepsini gör',
  allLabel: { running: 'Süren işlerin hepsini gör', finished: 'Biten işlerin hepsini gör' },
  noRunning: 'Şu an süren iş yok. Ne yapılmasını istediğini yaz, iş başlasın.',
  noFinished: 'Bugün henüz biten iş yok. Eski işler İşler bölümünde durur.',
  older: 'Eski işlere bak',
  give: 'Yeni iş ver',
  first: {
    title: 'İlk işini ver',
    text: 'Ne yapılmasını istediğini kendi cümlenle yaz. İş sürerken burada izler, sana soru çıkarsa burada cevaplarsın.',
  },
  link: {
    noneTitle: 'Bridge bağlı değil',
    none: 'İşler bilgisayarındaki bridge üzerinden gelir. Terminalde `pnpm bridge` ile başlat, sonra orada yazan bağlantıyı aç.',
    lostTitle: 'Bağlantı koptu',
    lost: 'Aşağıdakiler en son görülenler, cevapların şimdi gitmez. Bridge geri gelince sayfa kendiliğinden yenilenir.',
  },
  retry: 'Tekrar dene',
  retryLabel: (title: string): string => `Tekrar dene: ${title}`,
  /** The job page opened from here. */
  back: 'Bugün',
  backLabel: 'Bugün sayfasına dön',
  /** Characters of a row's sentence. */
  lineMax: 110,
  cut: (why: string): string => (why ? `Yarıda kaldı: ${why}` : 'Yarıda kaldı.'),
  cutAt: (island: string, why: string): string => `${island} adımında yarıda kaldı: ${why}`,
  stopped: 'Sen durdurdun.',
  noResult: 'Bitti, özeti yok.',
  queued: 'Sırasını bekliyor',
  handoff: 'Verdiği işin bitmesini bekliyor',
  /** An open terminal whose turn ended. */
  turn: 'Tur bitti, sıra sende',
  starting: 'Başlıyor',
  working: 'Çalışıyor',
  stepEnded: 'Bir adımı bitirdi',
  /** What a tool call means, by the session's last line ("Edit src/…", a terminal: "Edit"). */
  doing: [
    [/^(Read|NotebookRead)(\s|$)/, 'Dosyaları okuyor'],
    [/^(Grep|Glob|LS|ToolSearch)(\s|$)/, 'Dosyalarda arıyor'],
    [/^(Edit|Write|MultiEdit|NotebookEdit)(\s|$)/, 'Dosyaları düzenliyor'],
    [/^Bash\s.*\b(test|tests|vitest|jest|pytest)\b/, 'Testleri çalıştırıyor'],
    [/^(Bash|BashOutput|KillShell)(\s|$)/, 'Komut çalıştırıyor'],
    [/^(WebSearch|WebFetch)(\s|$)/, 'Web’de araştırıyor'],
    [/^(Task|Agent)(\s|$)/, 'Yardımcı bir agent çalıştırıyor'],
    [/^(TodoWrite|TaskCreate|TaskUpdate)(\s|$)/, 'Adımlarını planlıyor'],
    [/^(Skill)(\s|$)/, 'Bir skill kullanıyor'],
    [/^mcp__/, 'Bir araç kullanıyor'],
  ] as readonly (readonly [RegExp, string])[],
} as const;
