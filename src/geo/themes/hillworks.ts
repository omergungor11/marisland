/**
 * Hillside works kit (TASK-714, D-239; placed by world/gen/hillworks.ts, numbers in
 * content/hillworks.ts, defs content/props-themes/hillworks.ts).
 * `signalMast`: one island's signal mast (variant = THEME_IDS index), its flag in the island's cut,
 * colour and glyph, facing local +z; the plinth's skirt closes the gap on a slope.
 * `stageDeck`: one pipeline stage (variant = STAGE_DECK.stages index) on long legs: pivot on the
 * deck floor, local +z down the line, a lit gate in the stage colour and the stage's machine.
 * `chute`: 2 u of trough from the pivot climbing along local +z by variant × riseStep; the second
 * half of the variants has no trestle (over a footpath).
 */
import * as THREE from 'three';
import { CHUTE, SIGNAL_MAST, STAGE_DECK } from '../../content/hillworks.ts';
import { THEME_IDS } from '../../world/types.ts';
import { qEuler, type Acc } from '../kit.ts';
import { bevBox, cylB, jitterAcc, put, tubeAlong, V } from '../parts.ts';
import type { BuildOpts, PropGeoDef } from '../types.ts';
import { cutSlab, hangingFlag } from './culture-hq.ts';
import { addGlyph, GLYPH_OF_THEME } from './glyphs.ts';
import { ACCENT_OF_THEME, PENNANT_CUTS } from './signage.ts';

const flat = { aoAmt: 0 } as const;
const lit = { emissive: 1, aoAmt: 0, ao: () => 1 } as const;
const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
/** An upright box without its top and bottom (both lie inside other parts). */
const shaft = (w: number, h: number, d: number): THREE.BoxGeometry => {
  const g = box(w, h, d);
  // BoxGeometry's faces: ±x, ±y, ±z, two triangles each
  const ix = [...g.index!.array];
  g.setIndex([...ix.slice(0, 12), ...ix.slice(24)]);
  return g;
};

/* -------------------------------- signalMast -------------------------------- */

function signalMast({ rng, lod, variant }: BuildOpts): THREE.BufferGeometry {
  const S = SIGNAL_MAST;
  const C = S.colors;
  const hi = lod === 0;
  const acc = jitterAcc(rng, 0.01);
  const theme = THEME_IDS[variant];
  const accent = ACCENT_OF_THEME(theme);
  const cut = PENNANT_CUTS[variant];
  // two stone steps; the lower one reaches down into the slope
  put(
    acc,
    cylB(S.plinth * 0.98, S.plinth * 0.9, S.skirt + 0.42, hi ? 9 : 5),
    [0, -S.skirt, 0],
    C.stone[0],
    {
      aoAmt: 0.2,
    },
  );
  if (hi) put(acc, cylB(0.86, 0.76, 0.34, 9), [0, 0.42, 0], C.stone[1], { aoAmt: 0.1 });
  const top = S.height - 0.45;
  put(acc, cylB(0.18, 0.1, top - 0.4, hi ? 7 : 3), [0, 0.4, 0], C.mast, flat);
  const y = S.yard.y;
  // a star fills less of its box than the other cuts
  const grow = cut === 'star' ? 1.35 : 1;
  const [fw, fh] = [S.flag.w * grow, S.flag.h * grow];
  put(acc, box(S.yard.len, 0.16, 0.16), [0, y, 0.1], C.wood, flat);
  const at = V(0, y - 0.06, 0.16);
  if (!hi) {
    put(acc, cutSlab(cut, fw, fh, false), at, accent, flat);
    put(acc, new THREE.OctahedronGeometry(0.28), [0, top + 0.16, 0], C.lamp, lit);
    return acc.finish(rng, false, true);
  }
  // bands in the island's colour, cap board, yard ends, stays down to the plinth
  for (const [h, by] of [
    [0.42, 1.7],
    [0.26, 2.5],
    [0.26, y + 0.35],
  ])
    put(acc, cylB(0.2, 0.19, h, 7), [0, by, 0], accent, flat);
  for (const s of [-1, 1]) {
    put(acc, bevBox(0.22, 0.26, 0.26, 0.05), [(s * S.yard.len) / 2, y, 0.1], accent, flat);
    put(
      acc,
      tubeAlong([V((s * S.yard.len) / 2, y, 0.1), V(0, top - 0.1, 0)], 0.025),
      [0, 0, 0],
      C.rope,
      flat,
    );
    put(
      acc,
      tubeAlong([V(0, y - 0.3, -0.05), V(s * 0.72, 0.5, -0.62)], 0.025),
      [0, 0, 0],
      C.rope,
      flat,
    );
  }
  hangingFlag(acc, at, cut, accent, fw, fh, true);
  // the glyph on both faces, where the cut is widest
  const gy = y - S.flag.h * (cut === 'kite' ? 0.36 : cut === 'star' ? 0.34 : 0.38);
  const size = cut === 'streamer' ? 0.75 : cut === 'star' ? 0.7 : 0.95;
  for (const s of [1, -1])
    addGlyph(acc, GLYPH_OF_THEME[theme], V(0, gy, at.z + s * 0.08), {
      q: qEuler(0, s > 0 ? 0 : Math.PI, 0),
      size,
      color: C.mast,
      depth: 0.05,
      // sways with the cloth (`hangingFlag`'s weight), a little proud of it: the cloth bends
      windAbs: (p) => 0.12 + 0.88 * Math.min(1, Math.max(0, (at.y - p.y) / fh)),
    });
  // name plate toward the island, lamp in its cage on the mast head
  put(acc, bevBox(0.8, 0.42, 0.12, 0.04), [0, 0.98, 0.72], accent, {
    q: qEuler(-0.5, 0, 0),
    aoAmt: 0,
  });
  put(acc, cylB(0.26, 0.2, 0.12, 6), [0, top - 0.08, 0], C.wood, flat);
  put(acc, new THREE.IcosahedronGeometry(0.25, 0), [0, top + 0.24, 0], C.lamp, lit);
  put(acc, new THREE.ConeGeometry(0.28, 0.2, 6), [0, top + 0.54, 0], accent, flat);
  return acc.finish(rng, false, true);
}

/* -------------------------------- stageDeck --------------------------------- */

/** What stands on the deck beside the line: one silhouette per stage. */
function stageMachine(acc: Acc, stage: number, c: string, hi: boolean): void {
  const C = STAGE_DECK.colors;
  const x = 1.68;
  const z = -0.95;
  if (stage === 0) {
    // build: the forge, its mouth glowing at the line, a tall flue
    put(acc, hi ? bevBox(1.3, 1.5, 1.6, 0.12) : box(1.3, 1.5, 1.6), [x, 0.75, z], C.dark, flat);
    put(acc, box(0.12, 0.7, 0.9), [x - 0.64, 0.62, z], c, lit);
    put(acc, cylB(0.34, 0.26, 2.5, hi ? 7 : 4), [x + 0.1, 1.4, z - 0.2], C.machine, flat);
    if (hi) {
      put(acc, cylB(0.36, 0.36, 0.2, 7), [x + 0.1, 3.7, z - 0.2], C.rail, flat);
      put(acc, bevBox(1.45, 0.2, 1.75, 0.06), [x, 1.52, z], C.rail, flat);
      // the anvil across the line
      put(acc, shaft(0.4, 0.45, 0.4), [-1.7, 0.22, z], C.dark, flat);
      put(acc, bevBox(0.5, 0.2, 0.95, 0.05), [-1.7, 0.54, z], C.machine, flat);
    }
  } else if (stage === 1) {
    // test: the check ring on its stand
    put(acc, hi ? bevBox(1.2, 0.8, 1.1, 0.1) : box(1.2, 0.8, 1.1), [x, 0.4, z], C.machine, flat);
    put(
      acc,
      new THREE.TorusGeometry(0.72, 0.13, hi ? 4 : 3, hi ? 11 : 6),
      [x, 1.68, z],
      C.rail,
      flat,
    );
    if (hi) {
      addGlyph(acc, 'check', V(x, 1.68, z - 0.05), { size: 1, color: c, depth: 0.1, emissive: 1 });
      put(acc, box(0.7, 0.3, 0.06), [x, 0.46, z + 0.56], c, lit);
      put(acc, cylB(0.09, 0.07, 1.1, 5, true), [-1.8, 0, z], C.beam, flat);
      put(acc, bevBox(0.5, 0.36, 0.3, 0.05), [-1.8, 1.2, z], C.dark, {
        q: qEuler(-0.3, 0, 0),
        aoAmt: 0,
      });
    } else put(acc, box(0.6, 0.6, 0.1), [x, 1.68, z], c, lit);
  } else if (stage === 2) {
    // staging: a little stage with a curtain and two spots
    put(acc, hi ? bevBox(1.35, 0.4, 1.8, 0.06) : box(1.35, 0.4, 1.8), [x, 0.2, z], C.plank, flat);
    put(acc, box(0.14, 1.9, 1.7), [x + 0.55, 1.3, z], c, flat);
    put(
      acc,
      hi ? bevBox(0.4, 0.3, 1.95, 0.06) : box(0.4, 0.3, 1.95),
      [x + 0.45, 2.35, z],
      C.board,
      flat,
    );
    if (hi) {
      for (let k = 0; k < 4; k++)
        put(acc, cylB(0.13, 0.17, 1.8, 5, true), [x + 0.44, 0.4, z - 0.72 + k * 0.48], c, flat);
      for (const s of [-1, 1]) {
        put(acc, cylB(0.05, 0.05, 1.7, 4), [-1.8, 0, z + s * 0.55], C.beam, flat);
        put(acc, new THREE.IcosahedronGeometry(0.2, 0), [-1.8, 1.8, z + s * 0.55], C.board, lit);
      }
    }
  } else {
    // release: the jib crane with a crate on the hook, over the yard
    put(acc, cylB(0.26, 0.2, 3.9, hi ? 6 : 4), [x, 0, z], C.rail, flat);
    put(acc, box(0.22, 0.24, 3.4), [x, 3.9, z + 1], C.rail, flat);
    put(acc, hi ? bevBox(0.9, 0.7, 1.1, 0.06) : box(0.9, 0.7, 1.1), [x, 2.2, z + 2.3], c, flat);
    if (hi) {
      put(acc, box(0.05, 1.3, 0.05), [x, 3.2, z + 2.3], C.dark, flat);
      put(acc, box(0.92, 0.12, 1.12), [x, 2.2, z + 2.3], C.board, flat);
      put(acc, tubeAlong([V(x, 4.7, z), V(x, 4.0, z + 2.5)], 0.035), [0, 0, 0], C.dark, flat);
      put(acc, cylB(0.1, 0.08, 0.9, 5), [x, 3.9, z], C.rail, flat);
      put(acc, bevBox(0.7, 0.5, 0.6, 0.06), [x, 3.9, z - 0.65], C.dark, flat);
    }
  }
}

/**
 * LOD0 stays under NEAR_MERGE.maxVertsShadowed (666 triangles), so the near merge takes the four
 * stages: past it each one costs two draw calls of its own (colour + shadow).
 */
function stageDeck({ rng, lod, variant }: BuildOpts): THREE.BufferGeometry {
  const D = STAGE_DECK;
  const C = D.colors;
  const G = D.gate;
  const hi = lod === 0;
  const c = D.stages[variant].lamp;
  const acc = jitterAcc(rng, 0.004);
  // floor (its top is the pivot), beams, legs down into the slope
  put(acc, box(D.w, D.slab, D.d), [0, -D.slab / 2, 0], C.floor, flat);
  for (const x of [-D.legX, D.legX])
    for (const z of [-D.legZ, D.legZ])
      put(acc, shaft(0.34, D.leg, 0.34), [x, -D.leg / 2 - 0.02, z], C.leg, flat);
  if (hi) {
    for (let k = 0; k < 4; k++)
      put(acc, new THREE.PlaneGeometry(D.w - 0.1, 0.08), [0, 0.02, -1.5 + k], C.plank, {
        q: qEuler(-Math.PI / 2, 0, 0),
        aoAmt: 0,
      });
    for (const z of [-D.legZ, D.legZ]) {
      put(acc, box(D.w - 0.2, 0.3, 0.24), [0, -D.slab - 0.14, z], C.beam, flat);
      // cross brace under the floor
      for (const s of [-1, 1])
        put(acc, shaft(0.15, 5.4, 0.12), [0, -2.45, z + s * 0.08], C.leg, {
          q: qEuler(0, 0, s * 0.9),
          aoAmt: 0,
        });
    }
    // side rails and the short ones beside the chutes
    for (const s of [-1, 1]) {
      const x = s * (D.w / 2 - 0.12);
      put(acc, box(0.12, 0.12, D.d - 0.1), [x, 1.02, 0], C.rail, flat);
      for (const z of [-1.86, 0, 1.86]) put(acc, shaft(0.12, 1, 0.12), [x, 0.5, z], C.rail, flat);
      for (const z of [-1.86, 1.86]) {
        put(acc, box(1.35, 0.12, 0.12), [s * 1.72, 1.02, z], C.rail, flat);
        put(acc, shaft(0.12, 1, 0.12), [s * 1.05, 0.5, z], C.rail, flat);
      }
    }
  }
  // the line crosses the floor: a roller bed with one load on it
  put(acc, box(1.3, 0.2, D.d), [0, 0.02, 0], CHUTE.colors.floor, flat);
  if (hi) {
    for (const s of [-1, 1])
      put(acc, box(0.14, 0.3, D.d), [s * 0.66, 0.15, 0], CHUTE.colors.side, flat);
    put(acc, box(0.66, 0.42, 0.9), [0, 0.33, -0.7], CHUTE.colors.load, lit);
  }
  // the gate in the stage colour
  for (const s of [-1, 1]) put(acc, shaft(0.42, G.y, 0.5), [s * G.x, G.y / 2, G.z], C.pillar, flat);
  put(
    acc,
    hi ? bevBox(3.5, 0.8, 0.62, 0.1) : box(3.5, 0.8, 0.62),
    [0, G.y + 0.3, G.z],
    C.board,
    flat,
  );
  put(acc, box(2.8, 0.42, 0.74), [0, G.y + 0.3, G.z], c, lit);
  put(acc, new THREE.IcosahedronGeometry(0.4, 0), [0, G.y + 1.05, G.z], c, lit);
  if (hi) {
    put(acc, cylB(0.3, 0.24, 0.16, 7, true), [0, G.y + 0.68, G.z], C.dark, flat);
    // a lit strip down the inside of each pillar
    for (const s of [-1, 1])
      put(acc, box(0.08, G.y - 0.9, 0.2), [s * (G.x - 0.2), G.y / 2 + 0.1, G.z], c, lit);
  }
  stageMachine(acc, variant, c, hi);
  return acc.finish(rng, false, true);
}

/* ---------------------------------- chute ----------------------------------- */

function chute({ rng, lod, variant }: BuildOpts): THREE.BufferGeometry {
  const C = CHUTE.colors;
  const bare = variant >= CHUTE.variants;
  const rise = (variant % CHUTE.variants) * CHUTE.riseStep;
  const run = CHUTE.run;
  const len = Math.hypot(run, rise);
  const q = qEuler(-Math.atan2(rise, run), 0, 0);
  // pieces join end to end: a hair of scale jitter only
  const acc = jitterAcc(rng, 0.002);
  /** A bar along the trough's middle, `up` off its floor line along the trough's own normal. */
  const bar = (
    x: number,
    up: number,
    w: number,
    h: number,
    l: number,
    color: string,
    o = {},
  ): void => {
    const off = V(x, up, 0).applyQuaternion(q);
    put(acc, box(w, h, l), [off.x, rise / 2 + CHUTE.lift + off.y, run / 2 + off.z], color, {
      q,
      ...flat,
      ...o,
    });
  };
  const F = CHUTE.floor;
  if (lod !== 0) {
    bar(0, 0.06, CHUTE.half * 2, F + 0.3, len, C.side);
    bar(0, 0.24, 0.6, 0.12, len * 0.9, C.load, lit);
    if (!bare)
      put(acc, box(0.7, CHUTE.leg, 0.2), [0, rise / 2 - CHUTE.leg / 2, run / 2], C.leg, flat);
    return acc.finish(rng, false, true);
  }
  bar(0, -F / 2, CHUTE.half * 2, F, len + 0.03, C.floor);
  for (const s of [-1, 1]) {
    bar(s * (CHUTE.half - 0.07), 0.12, 0.14, 0.42, len + 0.03, C.side);
    bar(s * (CHUTE.half + 0.02), 0.1, 0.1, 0.5, 0.16, C.rib);
  }
  // the load riding down
  const at = V(0, 0.19, 0).applyQuaternion(q);
  put(
    acc,
    bevBox(0.6, 0.36, 0.86, 0.06),
    [0, rise / 2 + CHUTE.lift + at.y, run / 2 + at.z],
    C.load,
    { q, ...lit },
  );
  bar(0, 0.19, 0.64, 0.12, 0.2, C.rib);
  if (!bare) {
    // trestle: two legs, a cap beam, one brace
    const y = rise / 2;
    for (const s of [-1, 1])
      put(acc, box(0.17, CHUTE.leg, 0.17), [s * 0.5, y - CHUTE.leg / 2, run / 2], C.leg, flat);
    put(acc, box(1.3, 0.18, 0.22), [0, y - 0.2 * Math.max(1, len / run), run / 2], C.leg, flat);
    put(acc, box(0.1, 2.1, 0.08), [0, y - 1.4, run / 2], C.leg, { q: qEuler(0, 0, 0.5), aoAmt: 0 });
  }
  return acc.finish(rng, false, true);
}

export const HILLWORKS_GEO: readonly PropGeoDef[] = [
  {
    id: 'signalMast',
    variants: THEME_IDS.length,
    build: signalMast,
    footprint: SIGNAL_MAST.plinth,
    height: SIGNAL_MAST.height,
    windy: false,
  },
  {
    id: 'stageDeck',
    variants: STAGE_DECK.stages.length,
    build: stageDeck,
    footprint: 2.6,
    height: STAGE_DECK.gate.y + 1.5,
    windy: false,
  },
  {
    id: 'chute',
    variants: CHUTE.variants * 2,
    build: chute,
    footprint: 1,
    height: 1,
    // per variant: the rise plus the trough's side
    heights: Array.from(
      { length: CHUTE.variants * 2 },
      (_, v) => (v % CHUTE.variants) * CHUTE.riseStep + 0.5,
    ),
    windy: false,
  },
];
