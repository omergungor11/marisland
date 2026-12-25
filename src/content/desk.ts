/**
 * Panel v2, "Harita Masası" (Phase 6 TASK-720, D-203): numbers and Turkish copy of the bottom
 * timeline dock and the right-hand inspector. Geometry in CSS px, times in ms. Pure data.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const DESK = {
  layout: {
    /**
     * Smaller viewports (phones) get no dock: the HUD row stays at the bottom and the inspector is
     * a sheet over the scene, opened from the HUD's Admin button (which carries the waiting count).
     */
    minWidth: 600,
    minHeight: 480,
    /** Viewport margin and the gap between the cards. */
    margin: 12,
    gap: 10,
    /** HUD row while the dock is on screen: top left under the wordmark, wraps when squeezed. */
    bar: { left: 12, top: 54, dial: 48, btn: 40, gap: 6, buttons: 8 },
    /** HUD row at its usual place (no dock): the inspector ends above it. */
    barClear: 92,
    inspector: {
      narrow: 344,
      /** Wide mode: share of the viewport width, clamped. */
      wideShare: 0.62,
      wideMin: 520,
      wideMax: 880,
      /** Less world than this beside the card (px): it takes the full width under the HUD row. */
      minFree: 236,
      /**
       * The inspector stands on the dock while that leaves it this height; on shorter viewports it
       * takes the full height: the dock narrows beside it (narrow mode) or makes room (wide mode).
       * Narrow needs more: a gate card, the session head and its lines stand on top of each other.
       */
      stackMin: { narrow: 560, wide: 440 },
    },
    /** Compass box (`styles.ts`); the HUD row wraps before it. */
    compass: { right: 16, top: 16, size: 64 },
    /** The dock is not squeezed below this width. */
    dockMinWidth: 420,
    /** Sheet (phones): margin, widest box per mode, room for the HUD row under it (two rows on narrow phones). */
    sheet: { margin: 8, narrow: 400, wide: 640, barClear: 84, wrapBelow: 610, wrapClear: 152 },
    /** Dock rows by viewport height (last match): row height, rows shared by the seven lanes. */
    rows: [
      { minH: 0, row: 16, rows: 8 },
      { minH: 640, row: 19, rows: 10 },
      { minH: 880, row: 22, rows: 12 },
    ],
    headH: 30,
    axisH: 14,
    padY: 6,
    padX: 10,
    /** Lane head column: disc, name, "+N", "+". */
    laneHead: 146,
    /** Inspector width under which the wide tabs use their two-column layout. */
    boardNarrow: 640,
  },
  timeline: {
    /** Range chips. */
    spans: [
      [3 * HOUR, '3 sa'],
      [6 * HOUR, '6 sa'],
      [12 * HOUR, '12 sa'],
      [DAY, '1 g'],
      [7 * DAY, '7 g'],
    ] as const satisfies readonly (readonly [number, string])[],
    /**
     * `Oto` (default): the shortest range that shows every live session from its start, at most
     * `autoMax`; an older live session is cut at the left edge.
     */
    auto: 'Oto',
    autoMax: DAY,
    /** Free share of the range left of the oldest live start. */
    autoAir: 0.04,
    /** Px right of the "now" line. */
    nowPad: 8,
    /** The drawn bar is the true duration, never under this (px). */
    minBar: 5,
    /** Click / focus box of a short bar (px). */
    minHit: 24,
    /** Px a short live bar keeps free on its left for its title (finished sessions make room). */
    liveTitle: 110,
    /** Free px kept between two boxes of a row. */
    rowGap: 3,
    /** The title goes inside a bar this wide, beside a shorter one when `outMin` px are free. */
    inMin: 58,
    outMin: 46,
    outMax: 230,
    /** Px per character of the bar label font: reserves room for a title beside its bar. */
    charPx: 6.1,
    /** A terminal session's mark fits a bar this wide. */
    markMin: 22,
    /** Bars this wide also carry the duration. */
    durMin: 118,
    /** Tick steps; the first one at least `tickPx` wide is used. */
    steps: [30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY],
    tickPx: 58,
    /** No tick label this close to the left edge / the "now" label (px). */
    tickEdge: [14, 46] as const,
  },
  /** Store events re-render the cards at most this often (ms); a user action renders at once. */
  renderMs: 250,
  /** Live bars grow on this timer (ms); a range pixel is ≥ 13 s. */
  growMs: 10_000,
  copy: {
    dock: 'Zaman çizelgesi',
    fleet: 'Filo',
    openFleet: 'Filo listesini aç',
    waiting: (n: number): string => `${n} iş seni bekliyor`,
    /** The amber strip's right end: opens the inbox. */
    answer: 'Cevapla',
    older: (n: number): string => `${n} eski`,
    olderHint: 'Bu aralıktan eski session’ları listede aç',
    offline: 'Bridge koptu, son bilinen durum',
    empty: 'Henüz session yok. Bir adanın + düğmesiyle ya da bir bota tıklayarak başlat.',
    spans: 'Zaman aralığı',
    now: 'şimdi',
    hidden: (n: number): string => `+${n}`,
    hiddenHint: (n: number): string => `${n} session daha: ada listesini aç`,
    openIsland: (name: string): string => `${name} listesini aç`,
    laneIdle: 'session yok',
    laneLast: (when: string): string => `son iş ${when}`,
    started: (when: string): string => `başladı ${when}`,
    inspector: 'İnceleme paneli',
    toFleet: 'Filo',
    toFleetHint: 'Dar panele dön',
    toBoardHint: 'Projeler, hafıza, bilgi ve raporlar',
    close: 'Kapat',
    back: 'Geri',
  },
  fonts: {
    bar: "700 11.5px/1 'Nunito',sans-serif",
    name: "600 13px/1 'Fredoka',sans-serif",
  },
  colors: {
    /** Waiting for the user (solid) and for a hand-off only (pale, dashed edge). */
    mine: '#FFD277',
    mineEdge: '#E0A21F',
    handoff: '#FFF0CC',
    track: '#3B3A5A0B',
    grid: '#3B3A5A1A',
    now: '#FF8A65',
    /** Island accent mixed this far toward white: live, finished bars. */
    liveMix: 0.52,
    doneMix: 0.78,
    stopped: '#E4E1EA',
    /** A terminal session whose turn ended (live, nothing runs). */
    turn: '#EDEAF2',
    turnEdge: '#7F7A96',
  },
} as const;

/** Inspector width mode. */
export type InspectorMode = 'closed' | 'narrow' | 'wide';
