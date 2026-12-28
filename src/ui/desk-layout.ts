/**
 * Layout maths of the fleet panel (TASK-756, D-243): where the command card, the panel, the terminal
 * strip and the HUD row go for a viewport. Pure, no DOM: `ui/desk.ts` applies the boxes, the island
 * labels, the courier card and the camera's safe insets read the same numbers, so nothing is
 * measured per frame.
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

/** Size of a drawn timeline and the rows its lanes share. */
export interface LineSize {
  w: number;
  h: number;
  row: number;
  rows: number;
}

/**
 * HUD row (time dial, "Harita araçları"): `bottom` = its place without a fleet, `top` = beside the
 * compass, `under` = below the wordmark, `low` = bottom left beside the full panel, `off` = covered.
 */
export type BarPlace = 'bottom' | 'top' | 'under' | 'low' | 'off';

export interface DeskLayout {
  /** `sheet`: a small viewport, the panel covers it (see `DESK.layout.minWidth`). */
  mode: 'desk' | 'sheet';
  /** Counts and text box; null while there is no room or no fleet. */
  command: Box | null;
  /** The low command card: text box and button in one row, no example. */
  commandShort: boolean;
  /** It has something to read (TASK-758): `command` is the most it takes, its bottom stays. */
  commandHigh: boolean;
  /** The terminal at the bottom; null: closed, or no room for it. */
  strip: Box | null;
  /** null while closed. */
  inspector: Box | null;
  /** The timeline inside the full panel; null in the other modes. */
  line: LineSize | null;
  barAt: BarPlace;
  /** null at `bottom` and `off`. */
  bar: Box | null;
  /** Px the compass moves left so that it stays beside the panel, and its box then. */
  compassShift: number;
  compass: Box | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const BAR_W = L.bar.dial + L.bar.gap + L.bar.tools;

const barBox = (l: number, t: number): Box => ({ l, t, r: l + BAR_W, b: t + L.bar.h });

/** `phone`: the menu stands under the screens, the paddings are smaller. */
function lineSize(p: Box, phone = false): LineSize {
  const { chrome } = L.inspector;
  const { row, min, max } = L.line;
  const head = L.headH + L.axisH + L.padY;
  const room = p.b - p.t - chrome.top - chrome.bottom - head - (phone ? L.menu.row : 0);
  const rows = clamp(Math.floor(room / row), min, max);
  return {
    w: p.r - p.l - (phone ? chrome.phoneX : L.menu.width + chrome.x),
    h: head + rows * row,
    row,
    rows,
  };
}

/** Width of the full panel: its screens get `wideRoom` while the map keeps `minFree`. */
function wideWidth(vw: number): number {
  const I = L.inspector;
  const want = clamp(Math.round(vw * I.wideShare), I.wideRoom, I.wideMax);
  return Math.min(want, vw - 2 * L.margin - L.gap - I.minFree.wide);
}

/**
 * `fleet`: there is one to show (the first snapshot arrived). `strip`: the terminal is open. `high`:
 * the command card is at a step that has to be read.
 */
export function deskLayout(
  vw: number,
  vh: number,
  inspector: InspectorMode,
  fleet: boolean,
  strip = false,
  high = false,
): DeskLayout {
  const { margin: m, gap, inspector: I, command: C, compass: K } = L;
  const out: DeskLayout = {
    mode: 'desk',
    command: null,
    commandShort: vh < C.tallFrom,
    commandHigh: high,
    strip: null,
    inspector: null,
    line: null,
    barAt: 'bottom',
    bar: null,
    compassShift: 0,
    compass: null,
  };
  const open = inspector !== 'closed';
  const wide = inspector === 'wide';
  /** Height of the command card over `b`, under a HUD row that ends at `top`. */
  const cmdH = (b: number, top: number, most: number): number =>
    high ? Math.max(C.highMin, Math.min(most, b - top - gap)) : out.commandShort ? C.short : C.tall;

  if (vw < L.minWidth || vh < L.minHeight) {
    out.mode = 'sheet';
    if (open) {
      const S = L.sheet;
      const w = Math.min(vw - 2 * S.margin, wide ? S.wide : S.narrow);
      const box = { l: vw - S.margin - w, t: S.margin, r: vw - S.margin, b: vh - S.margin };
      out.inspector = box;
      out.barAt = 'off';
      if (wide) out.line = lineSize(box, true);
    } else if (fleet) {
      out.commandShort = true;
      const b = vh - C.phoneMargin;
      out.barAt = 'under';
      out.bar = barBox(m, L.bar.under);
      const h = cmdH(b, out.bar.b, Math.round(vh * C.high.phoneShare));
      out.command = { l: C.phoneMargin, t: b - h, r: vw - C.phoneMargin, b };
    }
    return out;
  }

  const w = wide ? wideWidth(vw) : clamp(Math.round(vw * I.narrowShare), I.narrowMin, I.narrowMax);
  /** Map left of the card. */
  const free = open ? vw - 2 * m - gap - w : vw - 2 * m;
  const beside = wide ? w >= I.wideMin : free >= I.minFree.narrow;
  const box: Box = { l: vw - m - w, t: m, r: vw - m, b: vh - m };
  if (open) out.inspector = beside ? box : { ...box, l: m };

  if (!fleet) {
    if (out.inspector) {
      out.inspector.b = vh - L.barClear;
      if (beside) out.compassShift = vw - box.l;
      if (wide) out.line = lineSize(out.inspector);
    }
    return out;
  }

  if (strip && beside) {
    const rowsOf = L.rows.filter((r) => vh >= r.minH).at(-1) ?? L.rows[0];
    const h = L.headH + rowsOf.rows * rowsOf.row + L.padY;
    const full: Box = { l: m, t: vh - m - h, r: vw - m, b: vh - m };
    const over = full.t - gap;
    if (!open) out.strip = full;
    else if (
      over - m >= I.stackMin[wide ? 'wide' : 'narrow'] ||
      (!wide && free < L.stripMinWidth)
    ) {
      out.strip = full;
      box.b = over;
    } else if (!wide) out.strip = { ...full, r: m + free };
  }

  if (open && !beside) {
    out.barAt = 'off';
    if (wide) out.line = lineSize(out.inspector as Box);
    return out;
  }

  const right = open ? box.l : vw;
  if (open) out.compassShift = vw - box.l;
  out.compass = { l: right - K.right - K.size, t: K.top, r: right - K.right, b: K.top + K.size };
  if (wide) {
    out.line = lineSize(box);
    out.barAt = 'low';
    out.bar = barBox(m, (out.strip ? out.strip.t - gap : vh - m) - L.bar.h);
    return out;
  }
  const at = out.compass.l - gap - BAR_W;
  out.barAt = at >= L.bar.wordmark ? 'top' : 'under';
  out.bar = out.barAt === 'top' ? barBox(at, L.bar.top) : barBox(m, L.bar.under);

  // the command card: in the middle of the map that is left
  const room = (open ? box.l - gap : vw - m) - m;
  if (!out.strip && room >= C.min) {
    const cw = Math.min(C.width, room);
    const l = Math.round(m + (room - cw) / 2);
    const b = vh - (out.commandShort ? m : C.bottom);
    const most = out.commandShort ? C.high.short : C.high.tall;
    out.command = { l, t: b - cmdH(b, out.bar.b, most), r: l + cw, b };
  }
  return out;
}

/** Boxes the island labels and the courier card keep clear of. */
export const coveredBoxes = (d: DeskLayout): Box[] =>
  [d.bar, d.compass, d.command, d.strip, d.inspector].filter((b): b is Box => b !== null);

/** Camera framing margins: the fitted poses centre an island in the part of the world on screen. */
export function deskInsets(d: DeskLayout, vw: number, vh: number, base: SafeInsets): SafeInsets {
  const beside = d.mode === 'desk' && d.inspector && d.inspector.l > L.margin;
  const low = d.strip ?? d.command;
  return {
    ...base,
    bottom: low ? vh - low.t + L.gap : d.barAt === 'low' ? L.margin : base.bottom,
    right: beside && d.inspector ? vw - d.inspector.l + L.gap : base.right,
  };
}
