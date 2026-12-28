import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLEET, FLEET_MOCK, FLEET_STATUS, FLEET_TERM } from '../content/fleet.ts';
import { THEME_ACCENTS } from '../content/islands-ui.ts';
import { THEME_IDS } from '../world/types.ts';
import { islandNear, type CameraWorld } from '../camera/poses.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState, fleetModeOf } from './client.ts';
import { createFleetMock, mockFleet, mockHistory } from './mock.ts';
import {
  fleetBlocks,
  fold,
  statusGlyph,
  formatDuration,
  formatRunTime,
  matchesQuery,
  panelRows,
  sessionDuration,
  syncKeyed,
  resultBar,
  termEscape,
} from './rows.ts';
import {
  FLEET_REFUSED,
  type FleetEvent,
  type FleetSession,
  type SessionStatus,
} from './protocol.ts';

const NOW = FLEET.captureNow;
const MIN = 60_000;

const sess = (id: string, o: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'engine',
  title: id,
  status: 'done',
  startedAt: NOW - 10 * MIN,
  updatedAt: NOW - 5 * MIN,
  turns: 1,
  requestId: `r-${id}`,
  cwd: 'fleet/islands/coding',
  ...o,
});

describe('fleet: duration format', () => {
  it('az önce, minutes, hours + minutes, days', () => {
    expect(formatDuration(0)).toBe('az önce');
    expect(formatDuration(59_999)).toBe('az önce');
    expect(formatDuration(-5000)).toBe('az önce');
    expect(formatDuration(3 * MIN)).toBe('3 dk');
    expect(formatDuration(59 * MIN + 59_000)).toBe('59 dk');
    expect(formatDuration(130 * MIN)).toBe('2 sa 10 dk');
    expect(formatDuration(120 * MIN)).toBe('2 sa');
    expect(formatDuration(24 * 60 * MIN)).toBe('1 g');
    expect(formatDuration(50 * 60 * MIN)).toBe('2 g');
  });
  it('counts to now while live, freezes at endedAt', () => {
    const s = sess('a', { status: 'running', startedAt: NOW - 12 * MIN });
    expect(sessionDuration(s, NOW)).toBe('12 dk');
    expect(sessionDuration(s, NOW + MIN)).toBe('13 dk');
    const d = { ...s, status: 'done' as const, endedAt: NOW - 2 * MIN };
    expect(sessionDuration(d, NOW + 60 * MIN)).toBe('10 dk');
  });
});

describe('fleet: panel rows', () => {
  it('live first (newest start on top), then by updatedAt desc, other islands out, capped', () => {
    const all = [
      sess('old', { updatedAt: NOW - 50 * MIN }),
      sess('run1', { status: 'running', startedAt: NOW - 30 * MIN, updatedAt: NOW }),
      sess('new', { updatedAt: NOW - MIN }),
      sess('wait', { status: 'waiting', startedAt: NOW - 3 * MIN, updatedAt: NOW - 20 * MIN }),
      sess('mkt', { island: 'marketing', status: 'running' }),
      sess('mid', { updatedAt: NOW - 10 * MIN }),
    ];
    const r = panelRows(all, 'coding', 12);
    expect(r.rows.map((s) => s.id)).toEqual(['wait', 'run1', 'new', 'mid', 'old']);
    expect(r.live).toBe(2);
    expect(r.more).toBe(0);
    const c = panelRows(all, 'coding', 3);
    expect(c.rows.map((s) => s.id)).toEqual(['wait', 'run1', 'new']);
    expect(c.more).toBe(2);
    expect(panelRows(all, 'qa', 12)).toEqual({ rows: [], live: 0, more: 0 });
  });
});

describe('fleet: store events', () => {
  it('snapshot, then session upsert, then lines (deduped by seq, ordered)', () => {
    const st = emptyFleetState();
    expect(st.ready).toBe(false);
    const ev = (e: FleetEvent): void => applyFleetEvent(st, e);
    ev({
      type: 'snapshot',
      bridge: { version: 1, root: '/', startedAt: NOW },
      sessions: [sess('a'), sess('b')],
      requests: [],
      gates: [],
    });
    expect(st.ready).toBe(true);
    expect([...st.sessions.keys()]).toEqual(['a', 'b']);
    ev({ type: 'session', session: sess('a', { status: 'running', title: 'yeni' }) });
    ev({ type: 'session', session: sess('c') });
    expect(st.sessions.get('a')?.title).toBe('yeni');
    expect(st.sessions.size).toBe(3);
    const line = (seq: number) => ({
      sessionId: 'a',
      seq,
      at: NOW,
      kind: 'assistant' as const,
      text: `l${seq}`,
    });
    ev({ type: 'line', line: line(0) });
    ev({ type: 'line', line: line(2) });
    ev({ type: 'lines', sessionId: 'a', lines: [line(0), line(1), line(2), line(3)] });
    expect(st.lines.get('a')?.map((l) => l.seq)).toEqual([0, 1, 2, 3]);
    // a new snapshot replaces the session list (bridge restart)
    ev({
      type: 'snapshot',
      bridge: { version: 1, root: '/', startedAt: NOW },
      sessions: [sess('z')],
      requests: [],
      gates: [],
    });
    expect([...st.sessions.keys()]).toEqual(['z']);
  });
});

describe('fleet: mock', () => {
  it('same seed + now → same sessions; another seed differs', () => {
    expect(mockFleet(1001, NOW)).toEqual(mockFleet(1001, NOW));
    expect(mockFleet(1001, NOW)).not.toEqual(mockFleet(1002, NOW));
  });
  it('2–5 sessions on every island, one running each, started 3 min … 6 h ago', () => {
    const { sessions, requests } = mockFleet(1001, NOW);
    expect(requests.length).toBe(sessions.length);
    for (const t of THEME_IDS) {
      const mine = sessions.filter((s) => s.island === t);
      expect(mine.length).toBeGreaterThanOrEqual(FLEET_MOCK.perIsland[0]);
      expect(mine.length).toBeLessThanOrEqual(FLEET_MOCK.perIsland[1]);
      expect(mine.some((s) => s.status === 'running')).toBe(true);
    }
    for (const s of sessions) {
      expect(NOW - s.startedAt).toBeGreaterThanOrEqual(FLEET_MOCK.startedAgoS[0] * 1000);
      expect(NOW - s.startedAt).toBeLessThanOrEqual(FLEET_MOCK.startedAgoS[1] * 1000);
      if (s.endedAt !== undefined) expect(s.endedAt).toBeGreaterThanOrEqual(s.startedAt);
    }
  });
  afterEach(() => vi.useRealTimers());
  it('frozen: snapshot only; live: a line every 2–4 s on a running session', () => {
    vi.useFakeTimers();
    const frozen: FleetEvent[] = [];
    createFleetMock({ seed: 1001, now: NOW, frozen: true }, (e) => frozen.push(e));
    vi.advanceTimersByTime(60_000);
    expect(frozen.map((e) => e.type)).toEqual(['snapshot']);
    const evs: FleetEvent[] = [];
    const mock = createFleetMock({ seed: 1001, now: NOW, frozen: false }, (e) => evs.push(e));
    vi.advanceTimersByTime(20_000);
    const lines = evs.filter((e) => e.type === 'line');
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(lines.length).toBeLessThanOrEqual(10);
    mock.stop();
    const n = evs.length;
    vi.advanceTimersByTime(20_000);
    expect(evs.length).toBe(n);
  });
});

describe('fleet: client', () => {
  it('mode from the URL value, capture and host', () => {
    expect(fleetModeOf('mock', true, 'x.github.io')).toBe('mock');
    expect(fleetModeOf('off', false, 'localhost')).toBe('off');
    expect(fleetModeOf('live', true, 'x.github.io')).toBe('live');
    expect(fleetModeOf('', false, 'localhost')).toBe('live');
    expect(fleetModeOf('', true, 'localhost')).toBe('off');
    expect(fleetModeOf('', false, 'omergungor11.github.io')).toBe('off');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  type Closed = { code?: number };
  /** Fake socket: every instance fails unless `opens` says otherwise ('refused': opens, then no key). */
  const stubSocket = (
    opens: (n: number) => boolean | 'refused',
  ): {
    count: () => number;
    all: Array<{ onclose: ((e: Closed) => void) | null; protocols: string[] }>;
  } => {
    let n = 0;
    const all: Array<{ onclose: ((e: Closed) => void) | null; protocols: string[] }> = [];
    class FakeSocket {
      static OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onclose: ((e: Closed) => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor(
        _url: string,
        readonly protocols: string[],
      ) {
        const k = n++;
        all.push(this);
        setTimeout(() => {
          const how = opens(k);
          if (!how) return this.onclose?.({ code: 1006 });
          this.readyState = 1;
          this.onopen?.();
          if (how === 'refused') this.onclose?.({ code: FLEET_REFUSED });
          else this.onmessage?.({ data: '{"type":"error","message":""}' });
        }, 0);
      }
      send() {}
      close() {}
    }
    vi.stubGlobal('WebSocket', FakeSocket);
    return { count: () => n, all };
  };

  it('never connected: gives up after 3 failures with one console line', () => {
    vi.useFakeTimers();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const ws = stubSocket(() => false);
    const c = createFleetClient({ mode: 'live', seed: 1, now: NOW });
    vi.advanceTimersByTime(120_000);
    expect(ws.count()).toBe(3);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith('fleet: bridge yok');
    expect(c.connected).toBe(false);
    expect(c.ready).toBe(false);
    c.dispose();
  });

  it('was connected: keeps retrying with backoff', () => {
    vi.useFakeTimers();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const ws = stubSocket((k) => k === 0);
    const c = createFleetClient({ mode: 'live', seed: 1, now: NOW });
    vi.advanceTimersByTime(1);
    expect(c.connected).toBe(true);
    // the bridge goes away: retries after 1, 2, 4, 8, 16, 30, 30 … s (61 s → 5 more sockets)
    ws.all[0].onclose?.({ code: 1006 });
    expect(c.connected).toBe(false);
    vi.advanceTimersByTime(61_000);
    expect(ws.count()).toBe(1 + 5);
    vi.advanceTimersByTime(60_000);
    expect(ws.count()).toBe(1 + 7);
    expect(info).not.toHaveBeenCalled();
    c.dispose();
    vi.advanceTimersByTime(120_000);
    expect(ws.count()).toBe(1 + 7);
  });
});

describe('fleet: a bridge that does not know the page (TASK-752)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  /** Takes the sockets that offer `right`; notes what each one offered. */
  const bridge = (right: () => string): string[][] => {
    const offered: string[][] = [];
    class FakeSocket {
      static OPEN = 1;
      readyState = 0;
      onclose: ((e: { code: number }) => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor(_url: string, protocols: string[]) {
        offered.push(protocols);
        setTimeout(() => {
          this.readyState = 1;
          if (protocols[1] === right()) this.onmessage?.({ data: '{"type":"brands","brands":[]}' });
          else this.onclose?.({ code: FLEET_REFUSED });
        }, 0);
      }
      send() {}
      close() {}
    }
    vi.stubGlobal('WebSocket', FakeSocket);
    return offered;
  };

  it('says so, is never connected, tries once, and goes on with a new key', () => {
    vi.useFakeTimers();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    let mine = '';
    const offered = bridge(() => 'yeni');
    const c = createFleetClient({ mode: 'live', seed: 1, now: NOW, key: () => mine });
    const seen: boolean[] = [];
    c.subscribe(() => seen.push(c.connected));
    vi.advanceTimersByTime(600_000);
    expect(offered).toEqual([['marisland']]);
    expect([c.refused, c.connected, c.ready]).toEqual([true, false, false]);
    expect(seen).toEqual([false]);
    expect(c.sessions.size + c.projects.size).toBe(0);
    expect(c.send({ type: 'stop', sessionId: 'a' })).toBe(false);
    expect(info).not.toHaveBeenCalled(); // it is not "bridge yok"
    mine = 'yeni';
    c.reconnect();
    vi.advanceTimersByTime(1);
    expect(offered.at(-1)).toEqual(['marisland', 'yeni']);
    expect([c.refused, c.connected]).toEqual([false, true]);
    c.dispose();
  });

  it('a bridge that started anew refuses the key it does not know any more', () => {
    vi.useFakeTimers();
    let right = 'a';
    const all = bridge(() => right);
    const live: { onclose: ((e: { code: number }) => void) | null }[] = [];
    const Base = WebSocket as unknown as new (u: string, p: string[]) => (typeof live)[number];
    vi.stubGlobal(
      'WebSocket',
      class extends Base {
        constructor(u: string, p: string[]) {
          super(u, p);
          live.push(this);
        }
      },
    );
    const c = createFleetClient({ mode: 'live', seed: 1, now: NOW, key: () => 'a' });
    vi.advanceTimersByTime(1);
    expect(c.connected).toBe(true);
    right = 'b';
    live[0].onclose?.({ code: 1006 });
    vi.advanceTimersByTime(600_000);
    expect(all).toHaveLength(2);
    expect([c.refused, c.connected]).toEqual([true, false]);
    c.dispose();
  });

  it('the mock needs no key and opens no socket', () => {
    const offered = bridge(() => 'x');
    const c = createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
    c.reconnect();
    expect([c.refused, c.connected, offered.length]).toEqual([false, true, 0]);
    c.dispose();
  });
});

describe('fleet: island focus', () => {
  const world: CameraWorld = {
    centerX: 0,
    centerZ: 0,
    radius: 300,
    heightAt: () => 0,
    islands: [
      { name: 'A', cx: 0, cz: 0, radius: 50, reach: 60, peakY: 10, anchors: {} },
      { name: 'B', cx: 200, cz: 0, radius: 30, reach: 40, peakY: 10, anchors: {} },
    ],
  };
  it('nearest in reach units, null over open sea', () => {
    expect(islandNear(world, 10, 0, 1.6)?.name).toBe('A');
    expect(islandNear(world, 140, 0, 1.6)?.name).toBe('B'); // 140/60 = 2.3 vs 60/40 = 1.5
    expect(islandNear(world, 0, 500, 1.6)).toBeNull();
  });
});

describe('fleet: search (M41)', () => {
  it('folds case and Turkish letters', () => {
    expect(fold('İŞ ÇIĞ Üzüm Ödev hikâye')).toBe('is cig uzum odev hikaye');
    expect(fold('ışık')).toBe(fold('ISIK'));
  });
  it('matches every word in title / agent / island / status', () => {
    const s = sess('a', { title: 'Su shader’ında köpük', agent: 'engine', status: 'running' });
    const isle = 'Kodlama Sunny Cove';
    expect(matchesQuery(s, isle, 'SHADER')).toBe(true);
    expect(matchesQuery(s, isle, 'kopuk suruyor')).toBe(true); // title + status label
    expect(matchesQuery(s, isle, 'ENGİNE coding')).toBe(true);
    expect(matchesQuery(s, isle, 'sunny')).toBe(true);
    expect(matchesQuery(s, isle, 'shader bitti')).toBe(false);
    expect(matchesQuery(s, isle, '  ')).toBe(true);
  });
  it('fleet blocks: island order, matching rows, live count of the whole island', () => {
    const all = [
      sess('m1', { island: 'marketing', status: 'running', title: 'post' }),
      sess('c1', { status: 'running', title: 'shader fix' }),
      sess('c2', { status: 'running', title: 'other' }),
      sess('q1', { island: 'qa', title: 'other' }),
    ];
    const b = fleetBlocks(
      all,
      ['hq', 'coding', 'marketing', 'qa'],
      12,
      (s) => s.title.includes('shader') || s.island === 'marketing',
    );
    expect(b.map((x) => [x.island, x.rows.map((s) => s.id), x.live])).toEqual([
      ['coding', ['c1'], 2],
      ['marketing', ['m1'], 1],
    ]);
  });
});

describe('fleet: terminal lines (M41)', () => {
  it('result bar reads Turkish with a humanised run time (TASK-579)', () => {
    expect(resultBar('done · 13 turns · $0.4100 · 3551.0 s')).toBe(
      'tamamlandı · 13 tur · $0.41 · 59 dk',
    );
    expect(resultBar('done · 1 turns · $0.1311 · 4.2 s')).toBe('tamamlandı · 1 tur · $0.13 · 4 sn');
    expect(resultBar('error_max_turns · 9 turns · $1.2000 · 3900.0 s · ran out')).toBe(
      'tur sınırına geldi · 9 tur · $1.20 · 1 sa 5 dk · ran out',
    );
    expect(resultBar('stopped · 2 turns')).toBe('durduruldu · 2 tur');
    expect(resultBar('Bir şey oldu')).toBe('Bir şey oldu');
    expect(formatRunTime(59.9)).toBe('59 sn');
    expect(formatRunTime(60)).toBe('1 dk');
    expect(formatRunTime(7200)).toBe('2 sa');
  });
  it('panel rows map the bridge result lastLine through the result bar (TASK-580)', () => {
    // `lastLine` is the result text clipped to 120 chars by the bridge; other lines stay as they are
    expect(resultBar('done · 13 turns · $0.41 · 3551.0 s')).toBe(
      'tamamlandı · 13 tur · $0.41 · 59 dk',
    );
    expect(
      resultBar('error_during_execution · 4 turns · $0.2000 · 61.0 s · Bağlantı koptu, yeni…'),
    ).toBe('yarıda kaldı · 4 tur · $0.20 · 1 dk · Bağlantı koptu, yeni…');
    expect(resultBar('Edit src/content/fleet.ts')).toBe('Edit src/content/fleet.ts');
    expect(resultBar('')).toBe('');
  });
  it('Esc in the terminal: the focused prompt blurs, the next Esc closes (TASK-579)', () => {
    expect(termEscape(true)).toBe('blur');
    expect(termEscape(false)).toBe('close');
  });
});

describe('fleet: keyed rows (M41)', () => {
  /** A fake list: nodes are objects, the "DOM" is an array, so identity and moves are observable. */
  const fake = (): {
    dom: Array<{ k: string }>;
    nodes: Map<string, { k: string }>;
    made: string[];
    sync(order: string[], keys: string[]): string[];
  } => {
    const dom: Array<{ k: string }> = [];
    const nodes = new Map<string, { k: string }>();
    const made: string[] = [];
    return {
      dom,
      nodes,
      made,
      sync: (order, keys) =>
        syncKeyed(nodes, order, keys, {
          make: (k) => (made.push(k), { k }),
          insert: (n, ref) => {
            const i = dom.indexOf(n);
            if (i >= 0) dom.splice(i, 1);
            dom.splice(ref ? dom.indexOf(ref) : dom.length, 0, n);
          },
          drop: (n) => dom.splice(dom.indexOf(n), 1),
        }),
    };
  };
  it('keeps a node across updates, moves and drops by key', () => {
    const f = fake();
    let order = f.sync([], ['a', 'b', 'c']);
    const b = f.nodes.get('b');
    order = f.sync(order, ['a', 'b', 'c']); // a feed line: nothing made, nothing moved
    expect(f.made).toEqual(['a', 'b', 'c']);
    order = f.sync(order, ['c', 'a', 'd', 'b']);
    expect(f.dom.map((n) => n.k)).toEqual(['c', 'a', 'd', 'b']);
    expect(f.nodes.get('b')).toBe(b);
    order = f.sync(order, ['d', 'b']);
    expect(f.dom.map((n) => n.k)).toEqual(['d', 'b']);
    expect(f.nodes.has('a')).toBe(false);
    expect(f.made).toEqual(['a', 'b', 'c', 'd']);
    expect(order).toEqual(['d', 'b']);
  });
});

describe('fleet: mock commands (M41)', () => {
  afterEach(() => vi.useRealTimers());
  const run = (frozen: boolean): FleetEvent[] => {
    const evs: FleetEvent[] = [];
    const m = createFleetMock({ seed: 1001, now: NOW, frozen }, (e) => evs.push(e));
    expect(
      m.command({ type: 'start', island: 'qa', prompt: 'Gece karelerini kontrol et\nayrıntı' }),
    ).toBe(true);
    vi.advanceTimersByTime(15_000);
    m.stop();
    return evs;
  };
  it('tail replays a deterministic history; lastSeq matches', () => {
    const { sessions } = mockFleet(1001, NOW);
    const s = sessions.find((x) => x.status === 'done') as FleetSession;
    const h = mockHistory(1001, s);
    expect(h).toEqual(mockHistory(1001, s));
    expect(h.map((l) => l.seq)).toEqual(h.map((_, i) => i));
    expect(h[1]).toMatchObject({ kind: 'user', text: s.title });
    expect(h.at(-1)?.kind).toBe('result');
    const evs: FleetEvent[] = [];
    const m = createFleetMock({ seed: 1001, now: NOW, frozen: true }, (e) => evs.push(e));
    const snap = evs[0].type === 'snapshot' ? evs[0].sessions.find((x) => x.id === s.id) : null;
    expect(snap?.lastSeq).toBe(h.length - 1);
    expect(m.command({ type: 'tail', sessionId: s.id, from: 2 })).toBe(true);
    const ev = evs.at(-1);
    expect(ev?.type === 'lines' && ev.lines.map((l) => l.seq)).toEqual(
      h.slice(2).map((l) => l.seq),
    );
    expect(m.command({ type: 'tail', sessionId: 'nope', from: 0 })).toBe(false);
  });
  it('start: draft title, prompt + 6 scripted lines over ~10 s, then done; deterministic', () => {
    vi.useFakeTimers();
    const evs = run(false);
    vi.useRealTimers();
    vi.useFakeTimers();
    expect(run(false)).toEqual(evs);
    const mine = evs.filter((e) => e.type === 'line' && e.line.sessionId === 'mock-qa-new0');
    const kinds = mine.map((e) => (e.type === 'line' ? e.line.kind : ''));
    expect(kinds).toEqual(['user', ...FLEET_MOCK.script.map((x) => x.kind), 'result']);
    const last = mine.at(-1);
    const span = last?.type === 'line' ? last.line.at - NOW : 0;
    expect(span).toBeGreaterThanOrEqual(8000);
    expect(span).toBeLessThanOrEqual(12_000);
    const sessions = evs.flatMap((e) =>
      e.type === 'session' && e.session.id === 'mock-qa-new0' ? [e.session] : [],
    );
    expect(sessions[0]).toMatchObject({ title: 'Gece karelerini kontrol et', status: 'running' });
    expect(sessions.at(-1)).toMatchObject({ status: 'done', turns: 1 });
  });
  it('frozen start: the session and its prompt only, no timers', () => {
    vi.useFakeTimers();
    const evs = run(true);
    const lines = evs.filter((e) => e.type === 'line');
    expect(lines.map((e) => (e.type === 'line' ? e.line.kind : ''))).toEqual(['user']);
  });
  it('send re-runs the script on a finished session and bumps turns; stop ends a live one', () => {
    vi.useFakeTimers();
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW });
    const done = [...c.sessions.values()].find((s) => s.status === 'done') as FleetSession;
    expect(c.send({ type: 'tail', sessionId: done.id, from: 0 })).toBe(true);
    const n = c.linesOf(done.id).length;
    expect(c.send({ type: 'send', sessionId: done.id, prompt: 'bir tur daha' })).toBe(true);
    expect(c.sessions.get(done.id)?.status).toBe('running');
    expect(c.send({ type: 'send', sessionId: done.id, prompt: 'yine' })).toBe(false); // live
    vi.advanceTimersByTime(12_000);
    expect(c.sessions.get(done.id)).toMatchObject({ status: 'done', turns: done.turns + 1 });
    expect(c.linesOf(done.id).length).toBe(n + 1 + FLEET_MOCK.script.length + 1);
    expect(c.linesOf(done.id)[n]).toMatchObject({ kind: 'user', text: 'bir tur daha', seq: n });
    const live = [...c.sessions.values()].find((s) => s.status === 'running') as FleetSession;
    expect(c.send({ type: 'stop', sessionId: live.id })).toBe(true);
    expect(c.sessions.get(live.id)?.status).toBe('stopped');
    c.dispose();
  });
});

describe('fleet: panel polish (TASK-572)', () => {
  const STATUSES: SessionStatus[] = ['queued', 'running', 'waiting', 'done', 'error', 'stopped'];
  it('gives every status its own glyph (readable without colour or pulse)', () => {
    const glyphs = STATUSES.map((st) => statusGlyph(st).glyph);
    expect(new Set(glyphs).size).toBe(STATUSES.length);
    expect(statusGlyph('running')).toMatchObject({ glyph: 'halo', color: 'var(--acc)' });
    expect(statusGlyph('waiting').glyph).toBe('ring');
    expect(statusGlyph('done').glyph).toBe('check');
    expect(statusGlyph('error').glyph).toBe('cross');
    expect(statusGlyph('stopped').glyph).toBe('square');
    for (const st of STATUSES) {
      const g = statusGlyph(st);
      expect(g.svg).toContain(`width="${FLEET_STATUS.sizePx}"`);
      expect(g.svg).toMatch(/^<svg [^>]*viewBox="0 0 12 12"/);
      if (st !== 'running') expect(g.color).toMatch(/^#[0-9A-F]{6}$/i);
    }
    // only running carries the pulsing halo
    expect(STATUSES.filter((st) => statusGlyph(st).svg.includes('mar-fhalo'))).toEqual(['running']);
  });

  it('labels the send button with a readable colour on every accent', () => {
    const lum = (h: string): number => {
      const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      const l = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    };
    const contrast = (a: string, b: string): number => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    for (const t of THEME_IDS)
      expect(contrast(THEME_ACCENTS[t], FLEET_TERM.onAccent[t])).toBeGreaterThanOrEqual(2.8);
    expect(FLEET_TERM.onAccent.qa).not.toBe('#FFFFFF');
    expect(FLEET_TERM.onAccent.devops).not.toBe('#FFFFFF');
  });

  it('draws department last lines without moving the mock RNG', () => {
    const { sessions } = mockFleet(1001, NOW);
    for (const s of sessions) {
      if (s.lastLine === undefined) continue;
      const pool = FLEET_MOCK.islandLines[s.island] ?? FLEET_MOCK.lines;
      expect(pool).toContain(s.lastLine);
    }
    expect(FLEET_MOCK.islandLines.coding).toBeUndefined();
    const first = (t: string): string | undefined =>
      sessions.find((s) => s.id === `mock-${t}-0`)?.lastLine;
    expect(first('marketing')).toBe('Instagram carousel taslağı 3/5');
    expect(first('devops')).toBe('Pages deploy 1 dk 12 s');
    for (const t of THEME_IDS) {
      if (!FLEET_MOCK.islandLines[t]) continue;
      const mine = sessions.filter((s) => s.island === t && s.lastLine).map((s) => s.lastLine);
      expect(new Set(mine).size).toBe(mine.length); // no repeated line on one island
    }
    // the same snapshot with the generic pool everywhere: only last lines differ
    const m = FLEET_MOCK as { islandLines: unknown };
    const saved = m.islandLines;
    m.islandLines = {};
    let generic: FleetSession[];
    try {
      generic = mockFleet(1001, NOW).sessions;
    } finally {
      m.islandLines = saved;
    }
    const strip = (s: FleetSession): Omit<FleetSession, 'lastLine'> => {
      const { lastLine: _l, ...rest } = s;
      return rest;
    };
    expect(sessions.map(strip)).toEqual(generic.map(strip));
    expect(sessions.filter((s) => s.island === 'coding')).toEqual(
      generic.filter((s) => s.island === 'coding'),
    );
  });
});

describe('drop (TASK-730)', () => {
  it('forgets a session and its lines', () => {
    const st = emptyFleetState();
    st.sessions.set('a', { id: 'a' } as never);
    st.lines.set('a', []);
    applyFleetEvent(st, { type: 'drop', sessionId: 'a' });
    expect(st.sessions.size + st.lines.size).toBe(0);
  });
});
