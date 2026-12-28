/**
 * The fleet panel: sizes of its frame (TASK-756, D-243) and copy of its first cards (TASK-720): the
 * timeline and the right-hand inspector. The frame's own words: `content/frame.ts`. Geometry in CSS px, times in ms. Pure data.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const DESK = {
  layout: {
    /**
     * Smaller viewports (phones): the panel is a sheet over the whole screen, its menu a row at the
     * bottom, and there is no terminal strip.
     */
    minWidth: 600,
    minHeight: 480,
    /** Viewport margin and the gap between the cards. */
    margin: 12,
    gap: 10,
    /**
     * Time dial and "Harita araçları" with a fleet: beside the compass while the panel is closed, at
     * the bottom left beside the full panel. `under`: its top where the wordmark leaves no room.
     */
    bar: { dial: 48, gap: 8, tools: 168, h: 48, top: 24, under: 60, wordmark: 190 },
    /** The HUD row at the bottom centre (no fleet yet): the panel ends above it. */
    barClear: 92,
    /** Card with the three counts and the text box, by height; `phone`: full width, one-word counts. */
    command: {
      width: 800,
      min: 440,
      tall: 194,
      short: 146,
      /**
       * With something to read (TASK-758: a plan, a question): the most it takes, by the same two
       * heights; on a phone this share of the screen; never less than `highMin`.
       */
      high: { tall: 392, short: 330, phoneShare: 0.5 },
      highMin: 260,
      /** Viewport height from which the tall one fits. */
      tallFrom: 800,
      bottom: 28,
      phoneMargin: 8,
    },
    /** Menu of the full panel: column width, row height on a phone. */
    menu: { width: 172, row: 64 },
    inspector: {
      /** Narrow card: share of the viewport width, clamped. */
      narrowShare: 0.28,
      narrowMin: 344,
      narrowMax: 440,
      /** Full panel: the same; it takes `wideRoom` first where that leaves `minFree`. */
      wideShare: 0.615,
      wideMin: 680,
      wideRoom: 856,
      wideMax: 1080,
      /** Less map than this beside the card (px): it takes the whole width. */
      minFree: { narrow: 320, wide: 236 },
      /** Height the card needs to stand on the terminal strip; else the strip narrows or goes. */
      stackMin: { narrow: 560, wide: 440 },
      /** Header and tool rows of the full panel over the timeline, and its padding (px). */
      chrome: { top: 128, x: 40, phoneX: 18, bottom: 20 },
    },
    /** Compass box (`styles.ts`). */
    compass: { right: 16, top: 16, size: 64 },
    /** The terminal strip is not squeezed below this width. */
    stripMinWidth: 420,
    /** Sheet (phones): margin and widest box per mode. */
    sheet: { margin: 8, narrow: 440, wide: 760 },
    /** Strip height by viewport height (last match), in rows. */
    rows: [
      { minH: 0, row: 16, rows: 8 },
      { minH: 640, row: 19, rows: 10 },
      { minH: 880, row: 22, rows: 12 },
    ],
    /** Timeline inside the panel: row height, rows, width under which its head drops words. */
    line: { row: 30, max: 22, min: 8, tightW: 560 },
    headH: 38,
    axisH: 20,
    padY: 6,
    padX: 10,
    /** Lane head column: disc, name, "+N", "+". */
    laneHead: 162,
    /** Content width under which the screens use their two-column layout. */
    boardNarrow: 620,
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
    outMin: 60,
    outMax: 340,
    /** Px per character of the bar label font: reserves room for a title beside its bar. */
    charPx: 6.7,
    /** Beside the title inside a bar: its glyphs and air; and what the duration takes. */
    inPad: 34,
    durPx: 74,
    /** A terminal session's mark fits a bar this wide. */
    markMin: 22,
    /** Bars this wide also carry the duration. */
    durMin: 118,
    /** Tick steps; the first one at least `tickPx` wide is used. */
    steps: [30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY],
    tickPx: 66,
    /** No tick label this close to the left edge / the "now" label (px). */
    tickEdge: [14, 46] as const,
  },
  /** Store events re-render the cards at most this often (ms); a user action renders at once. */
  renderMs: 250,
  /** Live bars grow on this timer (ms); a range pixel is ≥ 13 s. */
  growMs: 10_000,
  copy: {
    dock: 'Zaman çizelgesi',
    fleet: 'Ekip',
    openFleet: 'Ekip listesini aç',
    older: (n: number): string => `${n} eski adım`,
    olderHint: 'Bu aralıktan eski adımları listede aç',
    offline: 'Bridge koptu, son bilinen durum',
    empty: 'Henüz iş yok. Bir adanın + düğmesiyle ya da bir bota tıklayarak başlat.',
    spans: 'Zaman aralığı',
    now: 'şimdi',
    hidden: (n: number): string => `+${n}`,
    hiddenHint: (n: number): string => `${n} adım daha: ada listesini aç`,
    openIsland: (name: string): string => `${name} listesini aç`,
    laneIdle: 'iş yok',
    laneLast: (when: string): string => `son iş ${when}`,
    started: (when: string): string => `başladı ${when}`,
    inspector: 'İnceleme paneli',
    close: 'Kapat',
    back: 'Geri',
  },
  fonts: {
    bar: "700 13px/1 'Nunito',sans-serif",
    name: "600 14px/1 'Fredoka',sans-serif",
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
