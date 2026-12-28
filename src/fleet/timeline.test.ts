import { describe, expect, it } from 'vitest';
import { DESK } from '../content/desk.ts';
import type { FleetIsland, FleetSession } from './protocol.ts';
import {
  autoSpan,
  barNeighbour,
  barState,
  layoutLanes,
  nowX,
  ticks,
  timeX,
  type Lane,
  type LaneOptions,
} from './timeline.ts';

const T = DESK.timeline;
const MIN = 60_000;
const H = 60 * MIN;
const NOW = Date.UTC(2026, 11, 25, 12, 0);
const W = 900;
const LANES: FleetIsland[] = ['coding', 'design', 'qa'];

let n = 0;
const sess = (o: Partial<FleetSession> & { ago: number; ran?: number }): FleetSession => {
  const { ago, ran, ...rest } = o;
  const startedAt = NOW - ago;
  const endedAt = ran === undefined ? null : startedAt + ran;
  return {
    id: `s${n++}`,
    island: 'coding',
    title: 'Bir iş başlığı',
    status: endedAt === null ? 'running' : 'done',
    startedAt,
    updatedAt: endedAt ?? NOW,
    endedAt,
    ...rest,
  } as FleetSession;
};
const opts = (o: Partial<LaneOptions> = {}): LaneOptions => ({
  now: NOW,
  span: 6 * H,
  width: W,
  lanes: LANES,
  gates: new Map(),
  rows: 3,
  row: 20,
  ...o,
});
const lane = (l: Lane[], i: FleetIsland): Lane => l.find((x) => x.island === i) as Lane;

describe('fleet timeline (TASK-720)', () => {
  it('maps time linearly, "now" at the right end', () => {
    expect(timeX(NOW, NOW, 6 * H, W)).toBe(nowX(W));
    expect(timeX(NOW - 3 * H, NOW, 6 * H, W)).toBeCloseTo(nowX(W) / 2);
    expect(timeX(NOW - 6 * H, NOW, 6 * H, W)).toBe(0);
  });

  it('bar length is the duration: 5 h is five times 1 h', () => {
    const a = sess({ ago: 5 * H, ran: 5 * H });
    const b = sess({ ago: 5 * H, ran: H, island: 'design' });
    const l = layoutLanes([a, b], opts());
    expect(lane(l, 'coding').bars[0].w).toBeCloseTo(5 * lane(l, 'design').bars[0].w, 5);
  });

  it('a 60 s session keeps a visible bar, a hit box and a title', () => {
    const [b] = lane(layoutLanes([sess({ ago: 3 * H, ran: MIN })], opts()), 'coding').bars;
    expect(b.w).toBe(T.minBar);
    expect(b.hitW).toBeGreaterThanOrEqual(T.minHit);
    expect(b.label).toBe('right');
  });

  it('a live bar grows with the clock and stays on the now line', () => {
    const s = sess({ ago: H });
    const [a] = lane(layoutLanes([s], opts()), 'coding').bars;
    const [b] = lane(layoutLanes([s], opts({ now: NOW + 30 * MIN })), 'coding').bars;
    expect(a.x + a.w).toBeCloseTo(nowX(W));
    expect(b.x + b.w).toBeCloseTo(nowX(W));
    expect(b.w).toBeGreaterThan(a.w);
  });

  it('cuts a bar that started before the range', () => {
    const [b] = lane(layoutLanes([sess({ ago: 9 * H })], opts()), 'coding').bars;
    expect(b).toMatchObject({ cut: true, x: 0 });
  });

  it('stacks overlapping sessions, spare rows go where they are needed', () => {
    const all = [sess({ ago: H }), sess({ ago: 2 * H }), sess({ ago: 3 * H })];
    const l = layoutLanes(all, opts({ rows: 5 }));
    expect(lane(l, 'coding')).toMatchObject({ rows: 3, hidden: 0 });
    expect(new Set(lane(l, 'coding').bars.map((b) => b.row)).size).toBe(3);
    expect(lane(l, 'design').rows).toBe(1);
  });

  it('never lets two hit boxes of one row overlap', () => {
    const many = Array.from({ length: 40 }, (_, i) => sess({ ago: (i * 7 + 2) * MIN, ran: MIN }));
    const { bars, hidden } = lane(layoutLanes(many, opts({ rows: 6 })), 'coding');
    expect(bars.length + hidden).toBe(40);
    for (const a of bars)
      for (const b of bars)
        if (a !== b && a.row === b.row)
          expect(a.hitX + a.hitW <= b.hitX || b.hitX + b.hitW <= a.hitX).toBe(true);
  });

  it('hides the least important and says how many', () => {
    const mine = sess({ ago: 5 * H, status: 'waiting' });
    const live = [sess({ ago: H }), sess({ ago: 2 * H })];
    const l = layoutLanes([...live, mine], opts({ gates: new Map([[mine.id, 1]]) }));
    expect(lane(l, 'coding').bars.map((b) => b.id)).toEqual([mine.id]);
    expect(lane(l, 'coding').hidden).toBe(2);
  });

  it('a short waiting session keeps its title, a finished one beside it makes room', () => {
    const mine = sess({ ago: 10 * MIN, status: 'waiting' });
    const done = sess({ ago: 60 * MIN, ran: 20 * MIN });
    const o = { gates: new Map([[mine.id, 1]]) };
    const one = lane(layoutLanes([mine, done], opts(o)), 'coding');
    expect(one).toMatchObject({ hidden: 1 });
    expect(one.bars[0]).toMatchObject({ id: mine.id, label: 'left' });
    expect(lane(layoutLanes([mine, done], opts({ ...o, rows: 4 })), 'coding').hidden).toBe(0);
  });

  it('a live session keeps its whole title: what ended just before it goes to another row', () => {
    const title = 'Sepet toplamı yuvarlama hatası';
    const live = sess({ ago: 10 * MIN, title });
    const done = sess({ ago: 80 * MIN, ran: 20 * MIN });
    const l = lane(layoutLanes([live, done], opts({ rows: 4 })), 'coding');
    const b = l.bars.find((x) => x.id === live.id) as Lane['bars'][number];
    expect(l).toMatchObject({ rows: 2, hidden: 0 });
    expect(b.label).toBe('left');
    expect(b.hitW - b.w).toBeGreaterThanOrEqual(title.length * T.charPx);
  });

  it('a title that does not fit in its bar stands beside it, and takes the room of the duration', () => {
    const long = sess({ ago: H, title: 'Ada paneli için yeni ikon seti ve boş durum metni' });
    const short = sess({ ago: 3 * H, title: 'Kısa iş' });
    const { bars } = lane(layoutLanes([long, short], opts({ rows: 4 })), 'coding');
    expect(bars.find((x) => x.id === long.id)).toMatchObject({ label: 'left', dur: false });
    expect(bars.find((x) => x.id === short.id)).toMatchObject({ label: 'in', dur: true });
  });

  it('a finished one in the same row leaves the live one the room for its title', () => {
    const live = sess({ ago: 20 * MIN, title: 'Yazı arşivi sayfası' });
    // ends just left of the live title, with a title of its own that would like that room
    const done = sess({
      ago: 100 * MIN,
      ran: 10 * MIN,
      title: 'Su shader’ında köpük bandı titremesi',
    });
    const { bars, rows } = lane(layoutLanes([live, done], opts({ rows: 4 })), 'coding');
    expect(rows).toBe(1);
    const b = bars.find((x) => x.id === live.id) as Lane['bars'][number];
    expect(b.label).toBe('left');
    expect(b.hitW - b.w).toBeGreaterThanOrEqual(live.title.length * T.charPx);
    expect(bars.find((x) => x.id === done.id)?.label).toBe('left');
  });

  it('counts what ended before the range', () => {
    const l = layoutLanes([sess({ ago: 30 * H, ran: H })], opts());
    expect(lane(l, 'coding')).toMatchObject({ older: 1, lastEnd: NOW - 29 * H, bars: [] });
  });

  it('fills the same height whatever the load', () => {
    const height = (l: Lane[]): number => l[l.length - 1].y + l[l.length - 1].h;
    const busy = [sess({ ago: H }), sess({ ago: H }), sess({ ago: H }), sess({ ago: H })];
    expect(height(layoutLanes([], opts({ rows: 6 })))).toBe(120);
    expect(height(layoutLanes(busy, opts({ rows: 6 })))).toBe(120);
  });

  it('tells "waits for me" from "waits for its hand-off"', () => {
    expect(barState({ status: 'waiting' }, 1)).toBe('mine');
    expect(barState({ status: 'waiting' }, 0)).toBe('handoff');
    expect(barState({ status: 'running' }, 0)).toBe('running');
  });

  it('auto range: the shortest that shows every live start', () => {
    const [first] = T.spans[0];
    expect(autoSpan([], NOW)).toBe(first);
    expect(autoSpan([sess({ ago: 5 * H })], NOW)).toBe(6 * H);
    expect(autoSpan([sess({ ago: 50 * H, ran: H })], NOW)).toBe(first); // ended: no pull
    expect(autoSpan([sess({ ago: 90 * H })], NOW)).toBe(T.autoMax);
  });

  it('ticks stand on whole local hours', () => {
    const t = ticks(NOW + 17 * MIN, 6 * H, W, 180).filter((x) => x.label);
    expect(t.length).toBeGreaterThan(2);
    for (const x of t) expect(x.label).toMatch(/^\d\d:(00|30)$/);
  });

  it('arrow keys walk the bars', () => {
    const a = sess({ ago: 5 * H, ran: H });
    const b = sess({ ago: H });
    const c = sess({ ago: H, island: 'qa' });
    const l = layoutLanes([a, b, c], opts());
    expect(barNeighbour(l, a.id, 'ArrowRight')).toBe(b.id);
    expect(barNeighbour(l, b.id, 'ArrowRight')).toBe(b.id);
    expect(barNeighbour(l, b.id, 'ArrowDown')).toBe(c.id); // skips the empty lane
    expect(barNeighbour(l, b.id, 'Home')).toBe(a.id);
  });
});
