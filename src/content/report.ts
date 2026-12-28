/**
 * Reports tab (TASK-732): numbers and Turkish copy of the daily / weekly report. Counting rules are
 * not here: they are `fleet/stats.ts` (D-213). Pure data.
 */
export const REPORT = {
  /** Rows of a list before "N daha". */
  listCap: 5,
  topLongest: 5,
  topProjects: 5,
  summaryMax: 160,
  /** Days of the chart under a day report (the shown day is the last). */
  chartDays: 7,
  /** How long the export button says what happened (ms). */
  noticeMs: 2500,
  /** Assumed terminal window when an older bridge does not say (h). */
  assumedTerminalHours: 24,
  /** The page's title: the days with a name, else the kind; the period stands beside the arrows. */
  title: {
    today: 'Bugünün raporu',
    yesterday: 'Dünün raporu',
    day: 'Günün raporu',
    week: 'Haftanın raporu',
  },
  kinds: [
    ['day', 'Gün'],
    ['week', 'Hafta'],
  ] as const,
  kindLabel: 'Rapor dönemi',
  fleet: 'Tüm ekip',
  scopeLabel: 'Ada',
  prevPeriod: 'Önceki dönem',
  nextPeriod: 'Sonraki dönem',
  today: 'Bugün',
  yesterday: 'Dün',
  lastDays: (n: number): string => `Son ${n} gün`,
  copy: 'Kopyala',
  copyHint: 'Raporu Markdown olarak kopyala',
  download: 'İndir',
  downloadHint: 'Raporu Markdown dosyası (.md) olarak indir',
  copied: 'Kopyalandı',
  copyFailed: 'Kopyalanamadı, "İndir" kullan',
  heading: (scope: string, period: string): string => `${scope} raporu · ${period}`,
  empty: 'Bu dönemde kayıtlı iş yok.',
  running: 'Dönem henüz sürüyor.',
  tiles: {
    waiting: 'Seni bekleyen iş',
    running: 'Süren iş',
    open: 'Dönem sonunda süren iş',
    finished: 'Biten iş',
    work: 'Çalışma',
    cost: 'Maliyet',
    steps: 'Adım',
    turns: 'Tur',
  },
  failedOf: (n: number): string => `${n} tanesi yarıda kaldı ya da durdu`,
  previous: (v: string): string => `önceki: ${v}`,
  /** Both sides without terminal sessions: the tile's own value includes them. */
  previousPanel: (now: string, before: string): string => `panel: ${now}, önceki ${before}`,
  previousNote: {
    day: 'Karşılaştırma önceki günün tamamıyla.',
    week: 'Karşılaştırma önceki 7 günle.',
    panelOnly:
      'Önceki dönemde terminal verisi kısmi: karşılaştırma yalnız panelden verilen işlerle yapılır.',
  },
  chart: {
    title: 'Başka bir güne bak',
    meta: (finished: number): string => `${finished} iş bitti`,
    metaNone: 'yok',
    part: 'kısmi',
    partNote: 'Kesik çerçeve: o günün verisi kısmi (dönem kenarı ya da terminal penceresi).',
    aria: (day: string, work: string, finished: number, part: boolean): string =>
      `${day}: ${work} çalışma, ${finished} iş bitti${part ? ', kısmi veri' : ''}`,
  },
  islands: {
    title: 'Adalara göre iş',
    hint: 'Birkaç adada adımı olan iş her birinde sayılır.',
    cols: {
      name: 'Ada',
      work: 'Çalışma',
      done: 'Biten',
      open: 'Açık',
      failed: 'Yarıda',
      cost: 'Maliyet',
    },
  },
  lists: {
    done: 'Sorunsuz biten işler',
    failed: 'Yarıda kalan ve durdurulan',
    open: 'Süren ve seni bekleyen',
    longest: 'En uzun süren işler',
    projects: 'En yoğun projeler',
  },
  none: {
    done: 'Biten iş yok.',
    failed: 'Yarıda kalan ya da durdurulan iş yok.',
    open: 'Süren ya da bekleyen iş yok.',
  },
  /** State of an open row; the rest of the states come from `content/session-view.ts`. */
  later: 'dönem sonunda sürüyordu',
  idle: (n: number): string => `${n} açık terminalde sıra sende (sayılara girmez).`,
  statusNote: 'Süren işlerin durumu şu anki durumdur.',
  noSummary: 'özet kaydı yok',
  more: (n: number): string => `${n} tane daha göster`,
  less: 'Daha az göster',
  noProject: 'proje yok',
  terminal: 'terminal',
  coverage: {
    title: 'Kapsam',
    off: 'Terminal izleme kapalı: rapor yalnız panelden verilen işleri sayar.',
    partial: (hours: number): string =>
      `Terminal verisi kısmi: bridge yalnız son ${hours} saatin terminal işlerini listeler.`,
    capped: (n: number): string =>
      `Terminal verisi kısmi: bridge en çok ${n} terminal işi listeler.`,
    unknown: 'Terminal verisi kısmi olabilir: bridge yalnız son saatleri listeler.',
  },
  file: { prefix: 'marisland-rapor', fleet: 'filo', day: 'gun', week: 'hafta' },
  md: {
    summary: 'Özet',
    previous: 'Önceki dönem',
    days: 'Günler',
    dayCols: ['Gün', 'Çalışma', 'Biten iş', 'Adım'],
    projectCols: ['Proje', 'Çalışma', 'Adım', 'Maliyet'],
  },
} as const;
