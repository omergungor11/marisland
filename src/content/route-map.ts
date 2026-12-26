/**
 * The way ahead of an approved route on the sea (TASK-749): sizes, colours and words. The marks are
 * flat octagons on the water (one instanced mesh, one draw call, no texture): dots for what is still
 * to do, long dashes for what is done, a numbered disc at each step's island.
 */
export const ROUTE_MAP = {
  /** Radius of a number disc, u per u of camera distance, clamped: about 9 px on a 720 px frame. */
  marker: { perDist: 0.0105, min: 1.1, max: 9, currentGrow: 1.25 },
  /** Shares of the disc radius at the mark's own distance. */
  dot: 0.24,
  dash: { half: 0.62, width: 0.17 },
  /** Gap between marks, u: `base` doubles each time the camera height doubles past `height`. */
  spacing: { base: 4, height: 70, dashShare: 0.55 },
  /** The line starts and ends this far from a berth, u. */
  clear: 5,
  /** A disc stands this many of its radii out from the berth, past the moored ship; twins apart by `twin`. */
  out: 1.6,
  outBase: 5,
  twin: 2.2,
  /** Height over the water, u; each layer of a disc adds `layer` radii. */
  lift: 0.22,
  layer: 0.05,
  /** Dots of the way ahead drift towards the next island, u/s (off with reduced motion). */
  drift: 0.9,
  /** Digits are drawn upright to the camera, stretched against the flat view. */
  upright: 1.3,
  stroke: 0.11,
  /** Night colour gain (the marks are lit like the sea; this keeps them readable, nothing glows). */
  nightGain: 1.8,
  /** Pick radius of a mark as a share of the disc radius. */
  pick: 0.7,
  capacity: 1500,
  colors: {
    rest: '#FFF4D8',
    done: '#FFD98A',
    rim: '#2F4A5E',
    fill: '#FFF4D8',
    ink: '#2F4A5E',
    doneFill: '#2F6B6A',
    doneInk: '#FFF4D8',
    nowFill: '#FFD166',
  },
} as const;

/** Strokes of the step numbers in a box x −0.5..0.5 (right), y −1..1 (up): [x0, y0, x1, y1]. */
export const ROUTE_DIGITS: readonly (readonly (readonly [number, number, number, number])[])[] =
  (() => {
    const top = [-0.4, 0.8, 0.4, 0.8] as const;
    const mid = [-0.4, 0, 0.4, 0] as const;
    const bot = [-0.4, -0.8, 0.4, -0.8] as const;
    const ul = [-0.4, 0.8, -0.4, 0] as const;
    const ur = [0.4, 0.8, 0.4, 0] as const;
    const ll = [-0.4, 0, -0.4, -0.8] as const;
    const lr = [0.4, 0, 0.4, -0.8] as const;
    return [
      [top, bot, ul, ur, ll, lr],
      [
        [0.1, 0.8, 0.1, -0.8],
        [0.1, 0.8, -0.3, 0.4],
      ],
      [top, ur, mid, ll, bot],
      [top, ur, mid, lr, bot],
      [ul, ur, mid, lr],
      [top, ul, mid, lr, bot],
      [top, ul, mid, ll, lr, bot],
      [top, [0.4, 0.8, -0.1, -0.8]],
      [top, mid, bot, ul, ur, ll, lr],
      [top, mid, bot, ul, ur, lr],
    ];
  })();

/** The ship's hover tip while it carries a route's report. */
export const ROUTE_SHIP_TIP = {
  kind: 'Rota kuryesi',
  held: 'rota duraklatıldı',
} as const;
