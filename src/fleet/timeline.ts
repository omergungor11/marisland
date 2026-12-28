/**
 * Timeline maths of the panel v2 dock (TASK-720): range, ticks, bars, rows. Pure: no DOM, no wall
 * clock (`now` is passed in), so a capture draws the same bars every time.
 *
 * The axis is linear and ends at "now". A bar's drawn width is the true duration; what is too short
 * to hit gets a wider click box around it (`DESK.timeline.minHit`), and rows are packed by those
 * boxes, so two bars never share a click target.
 */
import { DESK } from '../content/desk.ts';
import { ADMIN } from '../content/fleet.ts';
import type { WorkState } from '../content/session-view.ts';
import { workState } from './state.ts';
import { isLive, type FleetIsland, type FleetSession } from './protocol.ts';

const T = DESK.timeline;
const DAY = 86_400_000;

/** `mine`: cannot go on without the user (a gate, a terminal session's question). */
export type BarState = 'mine' | Exclude<WorkState, 'approval' | 'question'>;

export function barState(s: Parameters<typeof workState>[0], gates: number): BarState {
  const w = workState(s, gates);
  return w === 'approval' || w === 'question' ? 'mine' : w;
}

/** `Oto`: the shortest range that shows every live session from its start (at most `autoMax`). */
export function autoSpan(
  sessions: Iterable<Pick<FleetSession, 'status' | 'startedAt'>>,
  now: number,
): number {
  let age = 0;
  for (const s of sessions) if (isLive(s)) age = Math.max(age, now - s.startedAt);
  for (const [span] of T.spans)
    if (span >= T.autoMax || age <= span * (1 - T.autoAir)) return Math.min(span, T.autoMax);
  return T.autoMax;
}

/** Px of the "now" line in a track of `width` px. */
export const nowX = (width: number): number => Math.max(1, width - T.nowPad);

/** Track px of a time (left of 0 before the range). */
export const timeX = (at: number, now: number, span: number, width: number): number =>
  nowX(width) * (1 - (now - at) / span);

export interface Tick {
  x: number;
  /** '' = grid line only (too close to an edge or to the "now" label). */
  label: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Grid lines on whole local hours / days (`tzMin` = minutes east of UTC). */
export function ticks(now: number, span: number, width: number, tzMin: number): Tick[] {
  const end = nowX(width);
  const px = end / span;
  const step = T.steps.find((s) => s * px >= T.tickPx) ?? T.steps[T.steps.length - 1];
  const off = tzMin * 60_000;
  const out: Tick[] = [];
  for (let t = Math.ceil((now - span + off) / step) * step; t < now + off; t += step) {
    const x = end - (now + off - t) * px;
    const d = new Date(t);
    const label =
      x < T.tickEdge[0] || x > end - T.tickEdge[1]
        ? ''
        : step >= DAY
          ? `${ADMIN.sessions.ago.weekdays[d.getUTCDay()]} ${d.getUTCDate()}`
          : `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
    out.push({ x, label });
  }
  return out;
}

export interface Bar {
  id: string;
  state: BarState;
  live: boolean;
  /** Gates of this session that wait for the user. */
  gates: number;
  row: number;
  /** Drawn bar (true duration, ≥ `minBar`). */
  x: number;
  w: number;
  /** Started before the range: the left edge is cut. */
  cut: boolean;
  /** Click / focus box: the bar, widened to `minHit`, plus the title beside it. */
  hitX: number;
  hitW: number;
  /** Where the title goes: inside the bar, beside it, or only in the tip. */
  label: 'in' | 'left' | 'right' | 'none';
  /** The bar also carries the duration. */
  dur: boolean;
}

export interface Lane {
  island: FleetIsland;
  y: number;
  h: number;
  rows: number;
  bars: Bar[];
  /** Sessions of the range that got no row. */
  hidden: number;
  /** Sessions that ended before the range. */
  older: number;
  /** Latest end among those (ms); null without one. */
  lastEnd: number | null;
  live: number;
}

export interface LaneOptions {
  now: number;
  span: number;
  /** Track width (px). */
  width: number;
  lanes: readonly FleetIsland[];
  /** Session id → gates waiting for the user. */
  gates: ReadonlyMap<string, number>;
  /** Rows all lanes share (each gets one, the rest goes where sessions would be hidden). */
  rows: number;
  /** Row height (px). */
  row: number;
}

const RANK: Readonly<Record<BarState, number>> = {
  mine: 0,
  running: 1,
  handoff: 1,
  queued: 1,
  turn: 2,
  error: 3,
  done: 3,
  stopped: 3,
};
/** What a hidden bar of each rank weighs when the spare rows are given out. */
const HIDDEN = [1000, 30, 4, 1];

function barOf(s: FleetSession, o: LaneOptions): Bar {
  const gates = o.gates.get(s.id) ?? 0;
  const live = isLive(s);
  const end = nowX(o.width);
  const x1 = live ? end : Math.min(end, timeX(s.endedAt ?? s.updatedAt, o.now, o.span, o.width));
  const x0 = timeX(s.startedAt, o.now, o.span, o.width);
  // a very short run keeps its end, so a live one stays on the "now" line
  const x = Math.max(0, Math.min(x0, x1 - T.minBar));
  const w = Math.max(T.minBar, x1 - x);
  const hitW = Math.min(o.width, Math.max(w, T.minHit));
  const hitX = Math.max(0, Math.min(o.width - hitW, x + (w - hitW) / 2));
  return {
    id: s.id,
    state: barState(s, gates),
    live,
    gates,
    row: 0,
    x,
    w,
    cut: x0 < 0,
    hitX,
    hitW,
    label: 'none',
    dur: false,
  };
}

/** Px a title takes beside its bar, and what a bar must be wide to hold it. */
const besideW = (chars: number): number =>
  Math.min(T.outMax, Math.ceil(chars * T.charPx) + T.outPad);
const insideW = (chars: number): number => Math.ceil(chars * T.charPx) + T.inPad;

/** Where a bar begins with the room a live one keeps for its title. */
const titleFrom = (b: Bar, titleOf: (id: string) => number): number =>
  b.hitX - (b.live && b.w < insideW(titleOf(b.id)) ? besideW(titleOf(b.id)) : 0);

/**
 * Give each bar the first row where its box is free (a live one with room for its title), at most
 * `rows`; `bars` come most important first, so what is left over (returned) is the least important.
 */
function pack(
  bars: readonly Bar[],
  rows: number,
  titleOf: (id: string) => number,
): { placed: Bar[]; left: Bar[] } {
  const used: Bar[][] = [];
  const left: Bar[] = [];
  const from = (b: Bar): number => titleFrom(b, titleOf);
  for (const b of bars) {
    let r = 0;
    while (
      r < used.length &&
      used[r].some(
        (o) => from(b) < o.hitX + o.hitW + T.rowGap && from(o) < b.hitX + b.hitW + T.rowGap,
      )
    )
      r++;
    if (r >= rows) {
      left.push(b);
      continue;
    }
    if (r === used.length) used.push([]);
    used[r].push(b);
    b.row = r;
  }
  return { placed: used.flat(), left };
}

/**
 * Titles: inside a bar that holds all of it (or as much as the free px beside it would), else beside
 * it (left first on the "now" line). The duration only where it takes nothing from the title.
 */
function placeLabels(row: Bar[], width: number, titleOf: (id: string) => number): void {
  row.sort((a, b) => a.hitX - b.hitX);
  let from = 0;
  row.forEach((b, i) => {
    const next = i + 1 < row.length ? titleFrom(row[i + 1], titleOf) : width;
    const roomL = b.hitX - from;
    const roomR = next - T.rowGap - (b.hitX + b.hitW);
    const need = insideW(titleOf(b.id));
    b.dur = b.w >= Math.max(T.durMin, need + T.durPx);
    if (
      b.w >= T.inMin &&
      (b.w >= need || b.w >= Math.min(need, T.outMax, Math.max(roomL, roomR)))
    ) {
      b.label = 'in';
      from = b.hitX + b.hitW + T.rowGap;
      return;
    }
    const side = roomR >= T.outMin && !(b.live && roomL >= T.outMin) ? 'right' : 'left';
    const room = side === 'right' ? roomR : roomL;
    if (room >= T.outMin) {
      const w = Math.min(room, besideW(titleOf(b.id)));
      b.label = side;
      if (side === 'left') b.hitX -= w;
      b.hitW += w;
    }
    from = b.hitX + b.hitW + T.rowGap;
  });
}

/** One lane per island: bars in packed rows, heights, what is hidden and what is older. */
export function layoutLanes(sessions: Iterable<FleetSession>, o: LaneOptions): Lane[] {
  const byId = new Map<string, FleetSession>();
  const lanes: Lane[] = o.lanes.map((island) => ({
    island,
    y: 0,
    h: 0,
    rows: 1,
    bars: [],
    hidden: 0,
    older: 0,
    lastEnd: null,
    live: 0,
  }));
  const queue: Bar[][] = lanes.map(() => []);
  const start = o.now - o.span;
  for (const s of sessions) {
    const i = o.lanes.indexOf(s.island);
    if (i < 0) continue;
    const lane = lanes[i];
    if (isLive(s)) lane.live++;
    else {
      const end = s.endedAt ?? s.updatedAt;
      if (end <= start) {
        lane.older++;
        lane.lastEnd = Math.max(lane.lastEnd ?? -Infinity, end);
        continue;
      }
    }
    byId.set(s.id, s);
    queue[i].push(barOf(s, o));
  }
  const titleOf = (id: string): number => byId.get(id)?.title.length ?? 0;
  const at = (b: Bar): number => (byId.get(b.id) as FleetSession).startedAt;
  for (const q of queue)
    q.sort((a, b) => RANK[a.state] - RANK[b.state] || at(b) - at(a) || (a.id < b.id ? -1 : 1));

  // one row each, then the spare rows go one by one to the lane that hides the most
  const packed = queue.map((q) => pack(q, 1, titleOf));
  let used = lanes.length;
  const weight = (left: readonly Bar[]): number =>
    left.reduce((n, b) => n + HIDDEN[RANK[b.state]], 0);
  while (used < o.rows) {
    let best = -1;
    let top = 0;
    packed.forEach((p, i) => {
      const w = weight(p.left);
      if (w > top) {
        top = w;
        best = i;
      }
    });
    if (best < 0) break;
    lanes[best].rows++;
    packed[best] = pack(queue[best], lanes[best].rows, titleOf);
    used++;
  }

  // rows nobody needs become air between the lanes
  const air = Math.floor((Math.max(0, o.rows - used) * o.row) / lanes.length);
  let y = 0;
  lanes.forEach((lane, i) => {
    const { placed, left } = packed[i];
    for (let r = 0; r < lane.rows; r++)
      placeLabels(
        placed.filter((b) => b.row === r),
        o.width,
        titleOf,
      );
    lane.bars = placed.sort((a, b) => a.x - b.x || a.row - b.row);
    lane.hidden = left.length;
    lane.y = y;
    lane.h = lane.rows * o.row + air;
    y += lane.h;
  });
  return lanes;
}

/** Arrow keys on a bar: the neighbour in time (same lane), or the nearest one in the next lane with bars. */
export function barNeighbour(
  lanes: readonly Lane[],
  id: string,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End',
): string {
  const li = lanes.findIndex((l) => l.bars.some((b) => b.id === id));
  if (li < 0) return id;
  const bars = lanes[li].bars;
  const bi = bars.findIndex((b) => b.id === id);
  const last = bars.length - 1;
  if (key === 'Home') return bars[0].id;
  if (key === 'End') return bars[last].id;
  if (key === 'ArrowLeft') return bars[Math.max(0, bi - 1)].id;
  if (key === 'ArrowRight') return bars[Math.min(last, bi + 1)].id;
  const dir = key === 'ArrowUp' ? -1 : 1;
  const mid = bars[bi].x + bars[bi].w / 2;
  for (let i = li + dir; i >= 0 && i < lanes.length; i += dir) {
    let best = '';
    let dist = Infinity;
    for (const b of lanes[i].bars) {
      const d = Math.abs(b.x + b.w / 2 - mid);
      if (d < dist) {
        dist = d;
        best = b.id;
      }
    }
    if (best) return best;
  }
  return id;
}
