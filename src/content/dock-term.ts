/**
 * TASK-746: the terminal in the dock strip (`ui/dock-term.ts`, `ui/term-log.ts`, `fleet/term.ts`):
 * words and numbers. Pure data.
 */
export const DOCK_TERM = {
  /** `<key><fleet mode>` in this browser: which face the strip shows and the last session. */
  key: 'marisland.dock.',
  /** The strip's switch. */
  switchLabel: 'Alt şeridin görünümü',
  timeline: 'Zaman çizelgesi',
  terminal: 'Terminal',
  /** Under this strip width (px) the head drops words that are said elsewhere. */
  tightW: 760,
  /** Row height (px), also the line height of the text; rows drawn past each edge of the view. */
  rowPx: 17,
  overscan: 8,
  /** Within this many px of the end the terminal follows the feed. */
  stickPx: 20,
  /** Columns when the view is not measured yet, and the fewest a row is wrapped to. */
  cols: { unmeasured: 100, min: 20 },
  /** Gutter marks: what a row is, told apart without colour. */
  mark: {
    prompt: '❯',
    say: '',
    call: '●',
    result: '└',
    fail: '✕',
    end: '✓',
    endfail: '✕',
    err: '✕',
    note: '·',
  },
  /** Said before the text of a failed result and of a stderr line. */
  failWord: 'HATA',
  label: 'Terminal çıktısı',
  pick: 'Gösterilecek session',
  pickHead: (n: number): string => (n ? `Canlı session’lar · ${n}` : 'Canlı session yok'),
  none: 'Henüz session yok. Bir adaya prompt yazınca ya da terminalde bir session açınca burada görünür.',
  open: 'Panelde aç',
  openHint: 'Session görünümünü sağ panelde aç',
  openIn: 'Terminalde aç',
  stop: 'Durdur',
  stopSure: 'Evet, durdur',
  decide: 'Karar ver',
  route: 'Rotaya git',
  send: 'Gönder',
  why: {
    terminal:
      'Salt okunur: bu session’ı terminalde sen çalıştırıyorsun. Konuşma metni buraya gelmez.',
    route: 'Rota adımı: rota sürerken buradan yazılmaz ve durdurulmaz; ikisi de rota kartında.',
    web: 'Web session’ı: yazdığın prompt yine web profiliyle çalışır, komut ve proje dizini yoktur.',
  },
} as const;
