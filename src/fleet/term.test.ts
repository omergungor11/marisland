import { describe, expect, it } from 'vitest';
import { DOCK_TERM as D } from '../content/dock-term.ts';
import { FLEET, FLEET_MOCK } from '../content/fleet.ts';
import { applyFleetEvent, emptyFleetState } from './client.ts';
import { askTail, logBlocks, unreadCount } from './log.ts';
import { createFleetMock } from './mock.ts';
import type { FleetLine, FleetSession, RouteRun } from './protocol.ts';
import {
  cleanText,
  factRows,
  liveList,
  parseDockMark,
  promptLine,
  termRows,
  termSession,
  windowOf,
  wrapText,
  type RowCache,
} from './term.ts';

const line = (seq: number, kind: FleetLine['kind'], text: string, tool?: string): FleetLine => ({
  sessionId: 's',
  seq,
  at: seq,
  kind,
  text,
  ...(tool ? { tool } : {}),
});
const session = (id: string, p: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'default',
  title: id,
  status: 'done',
  startedAt: 0,
  updatedAt: 0,
  turns: 1,
  requestId: `req-${id}`,
  cwd: 'fleet/islands/coding',
  ...p,
});

describe('terminal text', () => {
  it('drops escape and control characters, keeps the words and the line breaks', () => {
    expect(cleanText('\x1b[31mkırmızı\x1b[0m\r\nb\tc\x07\x00d')).toBe('kırmızı\nb  cd');
    expect(cleanText('a\x1b]0;başlık\x07b\u202ec\u2066d')).toBe('abcd');
  });

  it('wraps at spaces, cuts a long word, counts wide characters twice', () => {
    expect(wrapText('bir iki üç dört', 8)).toEqual(['bir iki', 'üç dört']);
    expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('a\n\nb', 10)).toEqual(['a', '', 'b']);
    expect(wrapText('漢漢漢', 4)).toEqual(['漢漢', '漢']);
    expect(wrapText('漢', 1)).toEqual(['漢']);
  });

  it('keeps markup as text', () => {
    const [row] = termRows(logBlocks([line(0, 'assistant', '<img src=x onerror=1>')]), 80);
    expect(row.text).toBe('<img src=x onerror=1>');
  });
});

describe('terminal rows', () => {
  const lines = [
    line(0, 'user', 'testleri koş'),
    line(1, 'tool_use', 'Bash pnpm test', 'Bash'),
    line(2, 'tool_result', 'error: 1 test kaldı', 'Bash'),
    line(3, 'stderr', 'exit 1'),
    line(4, 'result', 'error · 3 turns · $0.1000 · 12.0 s'),
  ];

  it('tells prompts, tool calls and errors apart without colour', () => {
    const rows = termRows(logBlocks(lines), 80);
    expect(rows.map((r) => r.mark)).toEqual(['❯', '●', '✕', '✕', '✕']);
    expect(rows[2].text).toBe('HATA: 1 test kaldı');
    expect(rows[3].text).toBe('HATA: exit 1');
  });

  it('gives each row an id that stays when lines come before and after it', () => {
    const cache: RowCache = new Map();
    const before = termRows(logBlocks(lines.slice(1)), 80, cache).map((r) => r.id);
    const after = termRows(logBlocks([...lines, line(5, 'user', 'yine')]), 80, cache);
    const ids = after.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(before.filter((id) => !id.startsWith('cut'))));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('adds a result to its running call and redoes the rows on a new width', () => {
    const cache: RowCache = new Map();
    const open = termRows(logBlocks(lines.slice(0, 2)), 80, cache);
    expect(open.map((r) => r.kind)).toEqual(['prompt', 'call']);
    expect(termRows(logBlocks(lines.slice(0, 3)), 80, cache).map((r) => r.kind)).toEqual([
      'prompt',
      'call',
      'fail',
    ]);
    expect(termRows(logBlocks(lines.slice(0, 2)), 8, cache).length).toBeGreaterThan(open.length);
  });

  it('says how many lines are missing before the first one', () => {
    const [first] = termRows(logBlocks([line(40, 'assistant', 'devam')]), 80);
    expect(first.text).toContain('40');
  });

  it('counts the lines after the last one seen, calls of a run one by one', () => {
    const blocks = logBlocks(lines);
    expect(unreadCount(blocks, 4)).toBe(0);
    expect(unreadCount(blocks, 0)).toBe(3);
  });

  it('has only the rows near the view', () => {
    expect(windowOf(5000, 0, 170, 17, 8)).toEqual([0, 18]);
    expect(windowOf(5000, 17_000, 170, 17, 8)).toEqual([992, 1018]);
    expect(windowOf(3, 9000, 170, 17, 8)).toEqual([3, 3]);
  });

  it('the long mock session: thousands of rows, a handful in the view', () => {
    const st = emptyFleetState();
    const mock = createFleetMock({ seed: 1001, now: 1e9, frozen: true }, (e) =>
      applyFleetEvent(st, e),
    );
    askTail(
      {
        sessions: st.sessions,
        linesOf: (id) => st.lines.get(id) ?? [],
        send: (c) => mock.command(c),
      },
      FLEET_MOCK.long.id,
    );
    const lines = st.lines.get(FLEET_MOCK.long.id) ?? [];
    expect(st.sessions.get(FLEET_MOCK.long.id)?.lastSeq).toBeGreaterThanOrEqual(
      FLEET_MOCK.long.lines - 1,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2000);
    expect(lines.length).toBeLessThanOrEqual(FLEET.linesCap);
    const rows = termRows(logBlocks(lines), 100);
    expect(rows.length).toBeGreaterThan(1500);
    const [from, to] = windowOf(rows.length, (rows.length * D.rowPx) / 2, 300);
    expect(to - from).toBeLessThan(40);
  });
});

describe('what the strip offers', () => {
  const run = (status: RouteRun['status']): RouteRun =>
    ({ id: 'req-a', chat: 'c1', status }) as RouteRun;

  it('a panel session gets a prompt, and a stop while it lives', () => {
    expect(promptLine(session('a'), undefined)).toMatchObject({
      input: true,
      stop: false,
      why: '',
    });
    expect(promptLine(session('a', { status: 'running' }), undefined).stop).toBe(true);
  });

  it('a terminal job is answered in the panel once it stands still (TASK-763)', () => {
    const of = (over: Partial<FleetSession>) =>
      promptLine(session('a', { source: 'terminal', ...over }), undefined);
    const none = { input: false, stop: false };
    expect(of({ status: 'running' })).toMatchObject({
      ...none,
      answer: false,
      why: D.why.terminal,
    });
    expect(of({ status: 'waiting' })).toMatchObject({ ...none, answer: true, why: D.why.answer });
    expect(of({ status: 'waiting', parentId: 'm' })).toMatchObject({
      answer: false,
      why: D.why.sub,
    });
  });

  it('a step of an open route points to the route; once it is over it is a session again', () => {
    for (const status of ['running', 'paused', 'interrupted'] as const)
      expect(promptLine(session('a', { status: 'running' }), run(status))).toMatchObject({
        input: false,
        stop: false,
        chat: 'c1',
      });
    expect(promptLine(session('a'), run('done')).input).toBe(true);
  });

  it('a web run says what its prompt does', () => {
    expect(promptLine(session('a', { web: { opened: [] } }), undefined).why).toBe(D.why.web);
  });

  it('a terminal session shows its facts and subagents', () => {
    const main = session('a', { source: 'terminal', projectName: 'ornek', lastLine: 'Edit' });
    const rows = factRows(main, [session('b', { parentId: 'a', title: 'alt iş' })], 80);
    const all = rows.map((r) => r.text).join('\n');
    expect(all).toContain('ornek');
    expect(all).toContain('Edit');
    expect(all).toContain('alt iş');
  });

  it('opens the last session by itself, else a live one that waits, else the latest', () => {
    const all = new Map(
      [
        session('old', { updatedAt: 1 }),
        session('new', { updatedAt: 9 }),
        session('run', { status: 'running', updatedAt: 3 }),
        session('gate', { status: 'waiting', updatedAt: 2 }),
      ].map((s) => [s.id, s]),
    );
    expect(termSession(all, 'old')).toBe('old');
    expect(termSession(all, 'gone', new Set(['gate']))).toBe('gate');
    expect(liveList(all.values()).map((s) => s.id)).toEqual(['run', 'gate']);
    all.delete('run');
    all.delete('gate');
    expect(termSession(all, '')).toBe('new');
    expect(termSession(new Map(), '')).toBe('');
  });

  it('reads the stored choice and takes nothing else from it', () => {
    expect(parseDockMark('{"face":"terminal","session":"a"}')).toEqual({
      face: 'terminal',
      session: 'a',
    });
    for (const bad of [null, '', 'x', '[1]', '{"face":"x","session":5}'])
      expect(parseDockMark(bad)).toEqual({ face: 'timeline', session: '' });
  });
});
