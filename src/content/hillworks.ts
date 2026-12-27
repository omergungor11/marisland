/**
 * Hillside works (TASK-714, D-239): what stands on the slopes that were empty. HQ's east hill gets a
 * ring walk with one signal mast per island (`signalMast`, variant = THEME_IDS index) and a single
 * mast on the bank over the harbour; the DevOps volcano a delivery line from the summit down to the
 * container yard (`stageDeck` × 4 stages, `chute` between them); Research's Star Stair cypress pairs
 * in place of some lanterns (D-201 b). Placement: world/gen/hillworks.ts, geometry:
 * geo/themes/hillworks.ts. Lengths in u, angles in degrees.
 */
import { Zone } from '../world/types.ts';

/** Rise of one chute piece = variant × `riseStep` over its 2 u run (× the instance scale). */
export const CHUTE = {
  run: 2,
  riseStep: 0.25,
  variants: 19,
  /** Trough half width, floor thickness; its floor lies this far over the deck floors it joins. */
  half: 0.66,
  floor: 0.16,
  lift: 0.12,
  /**
   * The trestle under a piece reaches this far below its pivot. A piece over a footpath takes the
   * same rise without a trestle: variant = rise + `variants`.
   */
  leg: 8.5,
  colors: { floor: '#6F7685', side: '#FF9F43', rib: '#D97F2E', leg: '#5C566E', load: '#FFC46B' },
} as const;

/** Pipeline stage deck: pivot = the top of the deck floor, local +z = down the line. */
export const STAGE_DECK = {
  /** Across × along the line. */
  w: 5,
  d: 4,
  /** Floor slab thickness (under the pivot). */
  slab: 0.4,
  /** Leg centres from the deck centre, and how far under the pivot the legs reach. */
  legX: 2.1,
  legZ: 1.6,
  leg: 7,
  /** Stages down the line: build orange, test green, staging purple, release blue. */
  stages: [
    { name: 'build', lamp: '#FFB347' },
    { name: 'test', lamp: '#5BE08A' },
    { name: 'staging', lamp: '#C79BFF' },
    { name: 'release', lamp: '#58D3FF' },
  ],
  /** The gate over the line: its middle (z), pillar centres (±x), beam height over the floor. */
  gate: { z: 0.7, x: 1.3, y: 3.5 },
  colors: {
    floor: '#A8744C',
    plank: '#8F5F3D',
    beam: '#6F7685',
    leg: '#5C566E',
    rail: '#FF9F43',
    pillar: '#8A90A0',
    board: '#FFF4E0',
    machine: '#9AA0AE',
    dark: '#4F4A5E',
  },
} as const;

/** Signal mast: pivot on the ground, local +z = the island it signals to. */
export const SIGNAL_MAST = {
  /** Plinth radius, and the skirt under the pivot that closes the gap on a slope. */
  plinth: 1.3,
  skirt: 2,
  /** Largest drop from the pivot to the plinth's rim when placed (the walk's levelling adds some). */
  maxDrop: 1.3,
  /** Ball centre and overall height over the pivot. */
  height: 8.6,
  /** Yard (cross bar) height and length; the flag hanging from it (w × h). */
  yard: { y: 7.2, len: 3.1 },
  flag: { w: 2.3, h: 2.9 },
  colors: {
    stone: ['#C9BFA8', '#D6CDB8', '#B8AC94'],
    mast: '#FFF4E0',
    wood: '#8A5A3C',
    lamp: '#FFE3A0',
    rope: '#D9C3A0',
  },
} as const;

export const HILLWORKS = {
  signalRing: {
    /** The feature needs a real archipelago (the one-island test world has no one to signal to). */
    minIslands: 5,
    tower: 'semaphoreTower',
    /** The tower's height (geo/themes/culture-m20-hq.ts): every mast top stays `under` u below its top. */
    towerHeight: 8.8,
    under: 1,
    /**
     * The walk follows the hill's contour this far under the summit; the first drop whose ring holds
     * `minShare` of the full turn and a mast for every island wins.
     */
    drops: [3.9, 3.4, 4.4, 2.9, 4.9, 2.4],
    minShare: 0.45,
    /** Contour search: bearings, radius range from the tower; a step wider than `jump` u is a cliff. */
    bearings: 120,
    radius: [8.5, 25],
    jump: 1.8,
    smooth: 4,
    minRun: 10,
    /** Painted and levelled ± `half` round the line (≥ half a cell diagonal: no gaps on the 2 u grid). */
    half: 1.45,
    fall: 2,
    /** The shore, a building or fixture and a waterfall stay this far off the line. */
    minShore: 4,
    clear: 1.9,
    fallClear: 4,
    zone: Zone.path,
    paintOver: [Zone.grass, Zone.meadow, Zone.forest, Zone.field, Zone.sandDry, Zone.rock],
    maxSlope: 0.95,
    mast: {
      def: 'signalMast',
      /**
       * Inside the walk by one of these (u; negative = just outside it), on the island's bearing
       * turned by one of `turns`; where the walk breaks off at a bluff, `ledge` u from the tower.
       */
      inset: [3.1, 3.8, 4.6, 5.4, -3.2],
      ledge: [6, 9, 10.5, 12, 14],
      turns: [0, 4, -4, 8, -8, 12, -12, 16, -16, 20, -20, 25, -25, 30, -30, 36, -36, 42, -42],
      /** From the tower, between two masts, from footpaths and from everything else. */
      towerGap: 5,
      gap: 3.6,
      pathGap: 1,
      clear: 0.7,
      maxSlope: 0.75,
    },
    /** Outside the walk below every mast: a bench looking out and a lantern, each side by side. */
    seat: { def: 'bench', out: 1.15, side: [1.7, -1.7, 2.8, -2.8, 0], radius: 0.8 },
    lamp: { def: 'lanternPost', out: 0.9, side: [-1.6, 1.6, -2.7, 2.7, 3.8, -3.8], radius: 0.3 },
    /** Both keep off the walks (their own included) and other pieces by this. */
    sideGap: 0.35,
    sideMaxSlope: 0.8,
  },
  /** One more mast (the harbour's own colour) and a bench on the bare bank over the harbour town. */
  bank: {
    def: 'signalMast',
    seat: 'bench',
    /** Distance from the harbour basin, from the ring's tower, height over the sea. */
    harbour: [48, 72],
    towerGap: 30,
    height: [5, 16],
    maxSlope: 0.45,
    minShore: 6,
    /** Open ground round it: from buildings and fixtures at least `clear`; more counts up to `open`. */
    clear: 2.6,
    open: 8,
    pathGap: 1.2,
    /** The post yard's high pylon (its cable is kept clear): a spot this far off it wins first. */
    near: { def: 'mailLine', variant: 0, range: [5, 13], bonus: 20 },
    /** Score per u of height, and per degree off the basin → town heading. */
    cost: { high: 0.25, off: 0.4 },
    /** The eye out on the harbour basin that must see the mast's foot. */
    eyeY: 10,
    step: 2,
    seatAt: { back: 0, side: [2.9, -2.9], radius: 0.8 },
  },
  deliveryLine: {
    yard: 'containerYard',
    crater: 'crater',
    deck: 'stageDeck',
    chute: 'chute',
    /** The last deck's centre from the yard centre (u) and its bearing off yard → crater (deg). */
    end: { from: 10, to: 20, step: 1.25, turn: 78, turnStep: 6 },
    /** The line's heading off end → crater (deg). */
    aim: { turn: 45, turnStep: 5 },
    /** Deck centre to deck centre (u), in `step`s up the line; even spans win. */
    span: { from: 6.5, to: 11, step: 0.75 },
    /** The ground drops at least this much along the line (else there is no slope to dress). */
    minDrop: 15,
    /** The last deck stands low, by the yard. */
    maxEnd: 9,
    /** Floors: at least `over` u over the highest ground under the slab, legs as short as that allows. */
    over: 0.12,
    /** The leg feet go at least this deep. */
    bury: 0.25,
    /** A chute's trough stays this far over the ground; over a footpath a bot fits under it. */
    chuteOver: 0.15,
    headroom: 2.4,
    /** Trestle legs keep this far off a footpath's edge (else the piece has none). */
    legGap: 0.3,
    minShore: 2.5,
    clear: 0.4,
    pathGap: 0.25,
    /** Score weights: leg length, distance to the yard, uneven spans, height of the top deck. */
    cost: { legs: 1, yard: 0.25, uneven: 0.6, top: 0.5 },
    lamp: { def: 'lavaLantern', out: 3.7, clear: 0.6, decks: [1, 2] },
  },
  stairCypress: {
    def: 'canopyTree',
    /** The Research cypress of the biome set (content/biomes.ts). */
    variant: 21,
    /** Lanterns kept on the stair. */
    lamps: 4,
    lamp: { def: 'lanternPost', variant: 3 },
    /** Pairs at the foot, the first switchback and the top landing (stair vertex 0, 1, 3). */
    pairs: [
      { at: 0, scale: 0.6, apart: 3.6 },
      { at: 1, scale: 0.62, apart: 3.1 },
      { at: 3, scale: 0.5, apart: 4.4 },
    ],
    /**
     * Spots tried round a vertex: distance range and step (u), bearing step (deg). The pair that
     * wins flanks the vertex evenly (`uneven` per u of difference), about `apart` from each other
     * (`apart` per u off, never under `minApart`), close to it (`far`), off the quad's paving (`paved`).
     */
    ring: { from: 1.5, to: 5.4, step: 0.3, turnStep: 9 },
    cost: { uneven: 1, apart: 0.8, far: 0.7, paved: 1.5 },
    minApart: 2.2,
    /** A trunk may stand this far (u) onto the quad's rim. */
    plazaIn: 1.4,
    /** Trunk clearances: the stair's centre line, footpaths, everything else. */
    stairGap: 1.55,
    pathGap: 1.45,
    clear: 0.45,
    maxSlope: 1.2,
    minShore: 1.5,
  },
} as const;
