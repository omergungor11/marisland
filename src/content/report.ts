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
  views: [
    ['ozet', 'Özet'],
    ['dosyalar', 'Dosyalar'],
  ] as const,
  viewsLabel: 'Rapor görünümü',
  kinds: [
    ['day', 'Gün'],
    ['week', 'Hafta'],
  ] as const,
  kindLabel: 'Rapor dönemi',
  fleet: 'Tüm filo',
  scopeLabel: 'Ada',
  prevPeriod: 'Önceki dönem',
  nextPeriod: 'Sonraki dönem',
  today: 'Bugün',
  yesterday: 'Dün',
  lastDays: (n: number): string => `Son ${n} gün`,
  copy: 'Markdown kopyala',
  download: 'İndir (.md)',
  copied: 'Kopyalandı',
  copyFailed: 'Kopyalanamadı, "İndir" kullan',
  heading: (scope: string, period: string): string => `${scope} raporu · ${period}`,
  empty: 'Bu dönemde kayıtlı session yok.',
  running: 'Dönem henüz sürüyor.',
  tiles: {
    done: 'Biten',
    open: 'Süren / bekleyen',
    failed: 'Hata / durdu',
    work: 'Çalışma',
    cost: 'Maliyet',
    sessions: 'Session',
    turns: 'Tur',
  },
  previous: (v: string): string => `önceki: ${v}`,
  /** Both sides without terminal sessions: the tile's own value includes them. */
  previousPanel: (now: string, before: string): string => `panel: ${now}, önceki ${before}`,
  previousNote: {
    day: 'Karşılaştırma önceki günün tamamıyla.',
    week: 'Karşılaştırma önceki 7 günle.',
    panelOnly:
      'Önceki dönemde terminal verisi kısmi: karşılaştırma yalnız panel session’larıyla yapılır.',
  },
  chart: {
    title: 'Günlere göre çalışma süresi',
    meta: (done: number, sessions: number): string => `${done}/${sessions} bitti`,
    metaNone: 'yok',
    part: 'kısmi',
    partNote: 'Kesik çerçeve: o günün verisi kısmi (dönem kenarı ya da terminal penceresi).',
    aria: (day: string, work: string, done: number, sessions: number, part: boolean): string =>
      `${day}: ${work} çalışma, ${sessions} session, ${done} bitti${part ? ', kısmi veri' : ''}`,
  },
  islands: {
    title: 'Adalara göre',
    cols: {
      name: 'Ada',
      work: 'Çalışma',
      done: 'Biten',
      open: 'Süren',
      failed: 'Hata',
      cost: 'Maliyet',
    },
  },
  lists: {
    done: 'Biten işler',
    failed: 'Hata ve durdurulan',
    open: 'Süren ve bekleyen',
    longest: 'En uzun session’lar',
    projects: 'En yoğun projeler',
  },
  none: {
    done: 'Biten iş yok.',
    failed: 'Hata ya da durdurulan iş yok.',
    open: 'Süren ya da bekleyen iş yok.',
  },
  /** State of an open row; the rest of the states come from `content/session-view.ts`. */
  later: 'dönem sonunda sürüyordu',
  idle: (n: number): string => `${n} terminal session açık, turu bitti (listede değil).`,
  statusNote: 'Süren işlerin durumu şu anki durumdur.',
  noSummary: 'özet kaydı yok',
  more: (n: number): string => `${n} daha`,
  less: 'daha az',
  noProject: 'proje yok',
  terminal: 'terminal',
  coverage: {
    title: 'Kapsam',
    off: 'Terminal izleme kapalı: rapor yalnız panelden başlatılan session’ları sayar.',
    partial: (hours: number): string =>
      `Terminal verisi kısmi: bridge yalnız son ${hours} saatin terminal session’larını listeler.`,
    capped: (n: number): string =>
      `Terminal verisi kısmi: bridge en çok ${n} terminal session listeler.`,
    unknown: 'Terminal verisi kısmi olabilir: bridge yalnız son saatleri listeler.',
  },
  file: { prefix: 'marisland-rapor', fleet: 'filo', day: 'gun', week: 'hafta' },
  md: {
    summary: 'Özet',
    previous: 'Önceki dönem',
    days: 'Günler',
    dayCols: ['Gün', 'Çalışma', 'Biten', 'Session'],
    projectCols: ['Proje', 'Çalışma', 'Session', 'Maliyet'],
  },
} as const;
