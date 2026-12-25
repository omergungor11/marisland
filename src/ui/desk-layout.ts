/**
 * Panel v2 layout maths (TASK-720): where the dock, the inspector and the HUD row go for a
 * viewport. Pure, no DOM: `ui/desk.ts` applies the boxes, the island labels, the courier card and
 * the camera's safe insets read the same numbers, so nothing is measured per frame.
 */
import { DESK, type InspectorMode } from '../content/desk.ts';
import type { SafeInsets } from '../content/camera.ts';

const L = DESK.layout;

/** Box in viewport px (left, top, right, bottom). */
export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

export interface DeskLayout {
  /** `sheet`: a small viewport, no dock (see `DESK.layout.minWidth`). */
  mode: 'desk' | 'sheet';
  /** null: no dock (small viewport, no fleet yet, or the wide inspector took its place). */
  dock: Box | null;
  /** Dock row height (px) and the rows its lanes share. */
  row: number;
  rows: number;
  /** null while closed. */
  inspector: Box | null;
  /** HUD row under the wordmark; null = its usual place at the bottom centre. */
  bar: Box | null;
  /** Px the compass moves left so that it stays beside the inspector, and its box then (dock on). */
  compassShift: number;
  compass: Box | null;
}

/** Box of the HUD row (time dial + buttons) wrapped into `width` px. */
export function barBox(width: number): Box {
  const { left, top, dial, btn, gap, buttons } = L.bar;
  let x: number = dial;
  let right: number = dial;
  let h: number = dial;
  for (let i = 0; i < buttons; i++) {
    if (x + gap + btn > width) {
      h += gap + btn;
      x = btn;
    } else x += gap + btn;
    right = Math.max(right, x);
  }
  return { l: left, t: top, r: left + right, b: top + h };
}

/** `dock`: a fleet is there to show (the first snapshot arrived). */
export function deskLayout(
  vw: number,
  vh: number,
  inspector: InspectorMode,
  dock: boolean,
): DeskLayout {
  const { margin: m, gap, inspector: I } = L;
  const rowsOf = L.rows.filter((r) => vh >= r.minH).at(-1) ?? L.rows[0];
  const out: DeskLayout = {
    mode: 'desk',
    dock: null,
    row: rowsOf.row,
    rows: rowsOf.rows,
    inspector: null,
    bar: null,
    compassShift: 0,
    compass: null,
  };
  const open = inspector !== 'closed';
  const wide = inspector === 'wide';

  if (vw < L.minWidth || vh < L.minHeight) {
    out.mode = 'sheet';
    if (open) {
      const S = L.sheet;
      const w = Math.min(vw - 2 * S.margin, wide ? S.wide : S.narrow);
      out.inspector = {
        l: vw - S.margin - w,
        t: S.margin,
        r: vw - S.margin,
        b: vh - (vw < S.wrapBelow ? S.wrapClear : S.barClear),
      };
    }
    return out;
  }

  const w = wide
    ? Math.min(I.wideMax, Math.max(I.wideMin, Math.round(vw * I.wideShare)))
    : I.narrow;
  /** World left of the inspector. */
  const free = open ? vw - 2 * m - gap - w : vw - 2 * m;
  const box = { l: vw - m - w, t: m, r: vw - m };

  if (!dock) {
    if (!open) return out;
    const b = vh - L.barClear;
    if (free < I.minFree) out.inspector = { l: m, t: L.bar.top + L.bar.dial + gap, r: vw - m, b };
    else {
      out.inspector = { ...box, b };
      out.compassShift = vw - box.l;
    }
    return out;
  }

  const dockH = L.headH + L.axisH + rowsOf.rows * rowsOf.row + L.padY;
  out.dock = { l: m, t: vh - m - dockH, r: vw - m, b: vh - m };
  const compassAt = (right: number): Box => {
    const K = L.compass;
    const r = right - K.right;
    return { l: r - K.size, t: K.top, r, b: K.top + K.size };
  };
  out.compass = compassAt(vw);
  out.bar = barBox(out.compass.l - gap - m);
  if (!open) return out;

  if (free < I.minFree) {
    // no room beside it: the full width under the HUD row, over the dock
    out.dock = null;
    out.inspector = { l: m, t: out.bar.b + gap, r: vw - m, b: vh - m };
    return out;
  }
  out.compass = compassAt(box.l);
  out.bar = barBox(out.compass.l - gap - m);
  const onDock = out.dock.t - gap;
  if (onDock - m >= I.stackMin[wide ? 'wide' : 'narrow'] || (!wide && free < L.dockMinWidth))
    out.inspector = { ...box, b: onDock };
  else {
    out.inspector = { ...box, b: vh - m };
    out.dock = wide ? null : { ...out.dock, r: m + free };
  }
  out.compassShift = vw - out.inspector.l;
  return out;
}

/** Boxes the island labels and the courier card keep clear of. */
export const coveredBoxes = (d: DeskLayout): Box[] =>
  [d.bar, d.compass, d.dock, d.inspector].filter((b): b is Box => b !== null);

/** Camera framing margins: the fitted poses centre an island in the part of the world on screen. */
export function deskInsets(d: DeskLayout, vw: number, vh: number, base: SafeInsets): SafeInsets {
  const beside = d.mode === 'desk' && d.inspector && d.inspector.l > L.margin;
  return {
    ...base,
    bottom: d.dock ? vh - d.dock.t + L.gap : base.bottom,
    right: beside && d.inspector ? vw - d.inspector.l + L.gap : base.right,
  };
}
