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
  pick: 'Gösterilecek iş',
  pickHead: (n: number): string => (n ? `Süren adımlar · ${n}` : 'Süren adım yok'),
  none: 'Henüz iş yok. Bir adaya iş yazınca ya da terminalde bir iş başlatınca burada görünür.',
  open: 'Panelde aç',
  openHint: 'İşi sağ panelde aç',
  openIn: 'Terminalde aç',
  stop: 'Durdur',
  stopSure: 'Evet, durdur',
  decide: 'Karar ver',
  route: 'Plana git',
  /** TASK-763: to the form in the panel. */
  answer: 'Panelde cevapla',
  send: 'Gönder',
  why: {
    terminal: 'Bu iş şu anda terminalde çalışıyor. Durunca buradan devam ettirebilirsin.',
    answer: 'Bu iş terminalde durdu. Cevabını panelde yaz, iş buradan devam etsin.',
    sub: 'Bu, terminaldeki bir işin yardımcısı. Devam etmek için ana işi aç.',
    route: 'Plan adımı: plan sürerken buradan yazılmaz ve durdurulmaz; ikisi de plan kartında.',
    web: 'Web işi: yazdığın istek yine web profiliyle çalışır, komut ve proje dizini yoktur.',
  },
} as const;
