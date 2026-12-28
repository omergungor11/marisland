/**
 * The way ahead of an approved route on the sea (TASK-749): sizes, colours and words. The marks are
 * flat octagons on the water (one instanced mesh, one draw call, no texture): dots for what is still
 * to do, long dashes for what is done, a numbered disc at each step's island.
 */
export const ROUTE_MAP = {
  /** Radius of a number disc, u per u of camera distance, clamped: about 9 px on a 720 px frame. */
  marker: { perDist: 0.0105, min: 1.1, max: 22, currentGrow: 1.25 },
  /** Shares of the disc radius at the mark's own distance. */
  dot: 0.34,
  dash: { half: 0.8, width: 0.18 },
  /** A dark edge round dots and dashes, u per u of disc radius: they read on shallow and deep water. */
  edge: 0.13,
  /** Gap between marks, u: `base` doubles each time the camera height doubles past `height`. */
  spacing: { base: 4, height: 130, dashShare: 0.55 },
  /** The line starts and ends this far from a berth, u. */
  clear: 5,
  /** A disc stands this many of its radii out from the berth, past the moored ship; twins apart by `twin`. */
  out: 1.6,
  outBase: 5,
  twin: 2.2,
  /** Height over the water, u; each layer of a disc adds `layer` radii. */
  lift: 0.22,
  /** A disc stands higher, over the buoys and the like near a berth. */
  discLift: 1.6,
  layer: 0.05,
  /** Dots of the way ahead drift towards the next island, u/s (off with reduced motion). */
  drift: 0.9,
  /** Digits are drawn upright to the camera, stretched against the flat view. */
  upright: 1.3,
  stroke: 0.1,
  /** Night colour gain (the marks are lit like the sea; this keeps them readable, nothing glows). */
  nightGain: 2.6,
  /** On top of it for the disc of the step at work: amber goes brown in blue light. */
  nightNow: 1.7,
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

type Point = readonly [number, number];
/** The step numbers as pen lines in a box x −0.5..0.5 (right), y −1..1 (up); index = the digit. */
const PENS: readonly (readonly (readonly Point[])[])[] = [
  [
    [
      [-0.4, 0.5],
      [-0.15, 0.8],
      [0.15, 0.8],
      [0.4, 0.5],
      [0.4, -0.5],
      [0.15, -0.8],
      [-0.15, -0.8],
      [-0.4, -0.5],
      [-0.4, 0.5],
    ],
  ],
  [
    [
      [-0.35, 0.4],
      [0.1, 0.8],
      [0.1, -0.8],
    ],
  ],
  [
    [
      [-0.4, 0.5],
      [-0.15, 0.8],
      [0.2, 0.8],
      [0.4, 0.55],
      [0.4, 0.3],
      [-0.4, -0.8],
      [0.45, -0.8],
    ],
  ],
  [
    [
      [-0.4, 0.8],
      [0.4, 0.8],
      [-0.05, 0.1],
      [0.4, -0.2],
      [0.4, -0.55],
      [0.15, -0.8],
      [-0.4, -0.65],
    ],
  ],
  [
    [
      [0.2, -0.8],
      [0.2, 0.8],
      [-0.45, -0.3],
      [0.45, -0.3],
    ],
  ],
  [
    [
      [0.4, 0.8],
      [-0.3, 0.8],
      [-0.35, 0.05],
      [0.15, 0.15],
      [0.4, -0.15],
      [0.4, -0.55],
      [0.15, -0.8],
      [-0.4, -0.7],
    ],
  ],
  [
    [
      [0.3, 0.8],
      [-0.15, 0.5],
      [-0.4, -0.1],
      [-0.4, -0.55],
      [-0.15, -0.8],
      [0.15, -0.8],
      [0.4, -0.55],
      [0.4, -0.2],
      [0.15, 0],
      [-0.4, -0.2],
    ],
  ],
  [
    [
      [-0.4, 0.8],
      [0.4, 0.8],
      [-0.1, -0.8],
    ],
  ],
  [
    [
      [-0.15, 0.05],
      [-0.35, 0.3],
      [-0.35, 0.6],
      [-0.15, 0.8],
      [0.15, 0.8],
      [0.35, 0.6],
      [0.35, 0.3],
      [0.15, 0.05],
      [-0.15, 0.05],
    ],
    [
      [-0.15, 0.05],
      [-0.4, -0.2],
      [-0.4, -0.55],
      [-0.15, -0.8],
      [0.15, -0.8],
      [0.4, -0.55],
      [0.4, -0.2],
      [0.15, 0.05],
    ],
  ],
  [
    [
      [-0.3, -0.8],
      [0.15, -0.5],
      [0.4, 0.1],
      [0.4, 0.55],
      [0.15, 0.8],
      [-0.15, 0.8],
      [-0.4, 0.55],
      [-0.4, 0.2],
      [-0.15, 0],
      [0.4, 0.2],
    ],
  ],
];

/** The same as single strokes: [x0, y0, x1, y1]. */
export const ROUTE_DIGITS = PENS.map((lines) =>
  lines.flatMap((pts) => pts.slice(1).map((b, i) => [pts[i][0], pts[i][1], b[0], b[1]] as const)),
);

/** The ship's hover tip while it carries a route's report. */
export const ROUTE_SHIP_TIP = {
  kind: 'Plan kuryesi',
  held: 'plan duraklatıldı',
} as const;
