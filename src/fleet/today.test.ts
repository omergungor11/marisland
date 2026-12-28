import { describe, expect, it } from 'vitest';
import { CONTINUE } from '../content/continue.ts';
import { FLEET } from '../content/fleet.ts';
import { INBOX, TODAY as T } from '../content/inbox.ts';
import { createFleetClient } from './client.ts';
import { storeCounts } from './counts.ts';
import { inboxItems, questionText } from './inbox.ts';
import type { FleetGate, FleetSession } from './protocol.ts';
import { buildToday, doingText, todayTitle } from './today.ts';

const NOW = FLEET.captureNow;
const TZ = 180;
const MIN = 60_000;

const sess = (id: string, o: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'default',
  title: id,
  status: 'done',
  startedAt: NOW - 30 * MIN,
  updatedAt: NOW - 20 * MIN,
  ...(o.status && o.status !== 'done' && o.status !== 'error' && o.status !== 'stopped'
    ? {}
    : { endedAt: NOW - 20 * MIN }),
  turns: 1,
  requestId: `req-${id}`,
  cwd: '',
  ...o,
});
const store = (sessions: FleetSession[], o: { ready?: boolean; connected?: boolean } = {}) => ({
  sessions: new Map(sessions.map((s) => [s.id, s])),
  requests: new Map(),
  gates: new Map<string, FleetGate>(),
  ready: true,
  connected: true,
  ...o,
});
const today = (sessions: FleetSession[], o: { ready?: boolean; connected?: boolean } = {}) =>
  buildToday(store(sessions, o), NOW, TZ);

describe('Bugün (TASK-757)', () => {
  it('the mock: the one count, at most five rows a column, the cut ones first', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
    const t = buildToday(c, NOW, TZ);
    expect(t.counts).toEqual(storeCounts(c, NOW, TZ));
    expect(todayTitle(t)).toBe('4 iş seni bekliyor');
    expect(t.running).toHaveLength(T.rows);
    expect(t.finished).toHaveLength(T.rows);
    expect(t.finished[0]).toMatchObject({ cut: true, retry: true });
    const cut = t.finished.map((r) => r.cut);
    expect([...cut].sort((a, b) => Number(b) - Number(a))).toEqual(cut);
    // nothing technical in a row: no tool call, no exit code
    for (const r of [...t.running, ...t.finished])
      expect(r.line).not.toMatch(/^(Read|Edit|Write|Bash|Grep|Glob)\b|exit \d|\btools?\b/);
    c.dispose();
  });

  it('what a session does, in words', () => {
    expect(doingText('Read src/a.ts')).toBe('Dosyaları okuyor');
    expect(doingText('Bash pnpm test')).toBe('Testleri çalıştırıyor');
    expect(doingText('Bash git status')).toBe('Komut çalıştırıyor');
    expect(doingText('Edit')).toBe('Dosyaları düzenliyor');
    expect(doingText('mcp__x__y {}')).toBe('Bir araç kullanıyor');
    expect(doingText('Taslağı **kısalttım**, `a.md` hazır')).toBe('Taslağı kısalttım, a.md hazır');
    expect(doingText('done · 5 turns · $0.1200 · 9.0 s')).toBe(T.stepEnded);
    expect(doingText(undefined)).toBe(T.starting);
    // a terminal sends the tool's name alone: an unknown one is not a sentence
    expect(doingText('CronCreate', true)).toBe(T.working);
  });

  it('a running job shows the island at work, the newest first', () => {
    const t = today([
      sess('a', { status: 'running', startedAt: NOW - 9 * MIN, lastLine: 'Bash ls' }),
      sess('b', { status: 'waiting', startedAt: NOW - 5 * MIN, requestId: 'r' }),
      sess('b2', {
        island: 'qa',
        status: 'running',
        parentId: 'b',
        requestId: 'r',
        startedAt: NOW - 2 * MIN,
        lastLine: 'Grep x',
      }),
      sess('q', { status: 'queued', startedAt: NOW - 20 * MIN }),
    ]);
    expect(t.running.map((r) => [r.id, r.island, r.line])).toEqual([
      ['r', 'qa', 'Dosyalarda arıyor'],
      ['req-a', 'coding', 'Komut çalıştırıyor'],
      ['req-q', 'coding', T.queued],
    ]);
  });

  it('a copy that used up its turns says so, on top and not in red', () => {
    const t = today([
      sess('ok', { summary: 'Üç taslak hazır.', endedAt: NOW - 2 * MIN }),
      sess('cut', {
        from: { id: 't', title: 'x' },
        status: 'error',
        reason: 'error_max_turns',
        endedAt: NOW - 9 * MIN,
      }),
      sess('t', { source: 'terminal', continued: 'cut', endedAt: NOW - 10 * MIN }),
    ]);
    expect(t.finished.map((r) => [r.id, r.line, r.cut, r.retry, r.more])).toEqual([
      ['req-cut', CONTINUE.turns.line, false, false, true],
      ['req-ok', 'Üç taslak hazır.', false, false, false],
      ['req-t', CONTINUE.continuedLine, false, false, false],
    ]);
  });

  it('finished: result, own stop, missing summary, reason in words', () => {
    const t = today([
      sess('ok', { summary: 'Üç taslak hazır.', endedAt: NOW - 2 * MIN }),
      sess('none', { endedAt: NOW - 3 * MIN }),
      sess('mine', { status: 'stopped', reason: 'stopped by user', endedAt: NOW - 4 * MIN }),
      sess('bad', { status: 'error', reason: 'exit 1', endedAt: NOW - 200 * MIN }),
      sess('old', { endedAt: NOW - 3 * 86_400_000, updatedAt: NOW - 3 * 86_400_000 }),
    ]);
    expect(t.finished.map((r) => [r.id, r.line, r.cut, r.retry])).toEqual([
      ['req-bad', 'Yarıda kaldı: Claude beklenmedik biçimde kapandı', true, true],
      ['req-ok', 'Üç taslak hazır.', false, false],
      ['req-none', T.noResult, false, false],
      ['req-mine', T.stopped, false, false],
    ]);
    expect(t.finished[1]!.time).toBe('2 dk önce');
    // the column says "bugün" already
    expect(t.finished[0]!.time).toMatch(/^\d\d:\d\d$/);
    expect(t.counts.finished).toBe(4);
  });

  it('an archived job has no row and is not counted, on the command card either', () => {
    const s = store([sess('bad', { status: 'error' }), sess('ok')]);
    const t = buildToday(s, NOW, TZ, new Set(['req-bad']));
    expect(t.finished.map((r) => r.id)).toEqual(['req-ok']);
    expect(t.counts).toMatchObject({ finished: 1, failed: 0 });
    expect(storeCounts(s, NOW, TZ, new Set(['req-bad']))).toEqual(t.counts);
  });

  it('empty days and a missing bridge are told apart', () => {
    expect(today([])).toMatchObject({ link: 'on', first: true });
    expect(todayTitle(today([]))).toBe('Seni bekleyen iş yok');
    // yesterday's job only: not the first day
    const old = { endedAt: NOW - 3 * 86_400_000, updatedAt: NOW - 3 * 86_400_000 };
    expect(today([sess('old', old)])).toMatchObject({ first: false, counts: { finished: 0 } });
    const none = today([], { ready: false, connected: false });
    expect([none.link, todayTitle(none)]).toEqual(['none', T.link.noneTitle]);
    const lost = today([sess('a')], { connected: false });
    expect([lost.link, todayTitle(lost)]).toEqual(['lost', T.link.lostTitle]);
    // nothing can be sent now
    expect(today([sess('a', { status: 'error' })], { connected: false }).finished[0]!.retry).toBe(
      false,
    );
  });
});

describe('a question in words (TASK-757)', () => {
  it('a hand-off, a terminal question and a held plan', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
    const by = (kind: string) => questionText(inboxItems(c).find((i) => i.kind === kind)!);
    expect(by('gate')).toBe('Sıradaki adımı Design adası yapsın mı?');
    expect(by('ask')).toBe(INBOX.ask.said('Plan onayı istiyor'));
    expect(by('route')).toBe('Plan yarıda kaldı. Devam etsin mi?');
    c.dispose();
  });
});

describe('the mock on a quiet day (TASK-757)', () => {
  const of = (chain: 'calm' | 'empty') => {
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true, chain });
    const t = buildToday(c, NOW, TZ);
    const waits = inboxItems(c).length;
    c.dispose();
    return { t, waits };
  };
  it('calm: only finished work; empty: not one job', () => {
    const calm = of('calm');
    expect(calm.waits).toBe(0);
    expect(calm.t).toMatchObject({ first: false, counts: { waiting: 0, running: 0 } });
    expect(calm.t.finished.length).toBeGreaterThan(0);
    const empty = of('empty');
    expect(empty.waits).toBe(0);
    expect(empty.t.first).toBe(true);
  });
});
