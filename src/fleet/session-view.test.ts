import { describe, expect, it } from 'vitest';
import { FLEET } from '../content/fleet.ts';
import { SESSION_VIEW as V, TERMINAL_VIEW, WORK_STATE } from '../content/session-view.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState } from './client.ts';
import { boxKey, boxState, createDrafts } from './composer.ts';
import {
  callText,
  filesWritten,
  lastAnswer,
  logBlocks,
  runSummary,
  runView,
  shortPath,
  tailFrom,
  type ToolsBlock,
} from './log.ts';
import { mockTerminal } from './mock.ts';
import type { FleetCommand, FleetGate, FleetLine, FleetSession, LineKind } from './protocol.ts';
import { panelRows } from './rows.ts';
import { chainLinks, nowView, subagentsOf } from './session-view.ts';
import { askOf, needsUser, whoOf, workState } from './state.ts';

const NOW = FLEET.captureNow;
const MIN = 60_000;

const sess = (id: string, o: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'marketing',
  agent: 'social',
  title: id,
  status: 'running',
  startedAt: NOW - 10 * MIN,
  updatedAt: NOW - 2 * MIN,
  turns: 1,
  requestId: 'req',
  cwd: '',
  ...o,
});
const gate = (id: string, o: Partial<FleetGate> = {}): FleetGate => ({
  id,
  requestId: 'req',
  fromSessionId: 'p',
  fromIsland: 'marketing',
  toIsland: 'design',
  prompt: 'x',
  status: 'pending',
  createdAt: NOW,
  ...o,
});
const term = (o: Partial<FleetSession>): FleetSession => sess('t', { source: 'terminal', ...o });
let seq = 0;
const line = (kind: LineKind, text: string, tool?: string): FleetLine => ({
  sessionId: 'a',
  seq: seq++,
  at: NOW,
  kind,
  text,
  ...(tool ? { tool } : {}),
});
const lines = (...l: [LineKind, string, string?][]): FleetLine[] => {
  seq = 0;
  return l.map((x) => line(...x));
};

describe('work state (TASK-721)', () => {
  it('tells the four kinds of waiting apart; only a gate and a question need the user', () => {
    const w = { status: 'waiting' } as const;
    const t = { ...w, source: 'terminal' } as const;
    expect(workState(w, 1)).toBe('approval');
    expect(workState(w, 0)).toBe('handoff');
    expect(workState({ ...t, lastLine: 'AskUserQuestion' }, 0)).toBe('question');
    expect(workState({ ...t, lastLine: 'ExitPlanMode' }, 0)).toBe('question');
    expect(workState({ ...t, lastLine: 'Bash' }, 0)).toBe('turn');
    expect(workState(t, 0)).toBe('turn');
    expect(workState({ status: 'done' }, 0)).toBe('done');
    // the same tool on a bridge session or a running one asks nothing
    expect(workState({ ...w, lastLine: 'AskUserQuestion' }, 0)).toBe('handoff');
    expect(askOf(term({ lastLine: 'AskUserQuestion' }))).toBeNull();
    expect(askOf(term({ status: 'waiting', lastLine: 'constructor' }))).toBeNull();
    const all = Object.keys(WORK_STATE.head) as (keyof typeof WORK_STATE.head)[];
    expect(all.filter(needsUser)).toEqual(['approval', 'question']);
    // readable without colour: no two states share their words, and no two live ones their glyph
    expect(new Set(all.map((k) => WORK_STATE.label[k])).size).toBe(all.length);
    expect(new Set(all.map((k) => WORK_STATE.glyph[k])).size).toBe(all.length);
  });
  it('a terminal main thread goes by its project, a subagent by its agent', () => {
    expect(whoOf(term({ agent: 'default', projectName: 'ornek' }))).toBe('ornek');
    expect(whoOf(term({ agent: 'default' }))).toBe(TERMINAL_VIEW.name);
    expect(whoOf(term({ agent: 'qa', projectName: 'ornek' }))).toBe('qa');
    expect(whoOf(sess('a', { agent: 'default' }))).toBe('Genel agent');
  });
  it('idle terminal sessions stand behind the working ones', () => {
    const rows = panelRows(
      [
        term({ id: 'idle', status: 'waiting', startedAt: NOW }),
        sess('old', { startedAt: NOW - 90 * MIN }),
      ],
      'marketing',
      9,
    ).rows;
    expect(rows.map((s) => s.id)).toEqual(['old', 'idle']);
  });
});

describe('session log (TASK-721)', () => {
  it('pairs results with their calls, also side by side; a non-tool line ends the run', () => {
    const b = logBlocks(
      lines(
        ['system', 'init'],
        ['user', 'yap'],
        ['tool_use', 'Read a.ts', 'Read'],
        ['tool_use', 'Bash pnpm test', 'Bash'],
        ['tool_result', '12 geçti\nson', 'Bash'],
        ['tool_result', 'error: yok', 'Read'],
        ['assistant', 'Tamam'],
        ['tool_use', 'Bash ls', 'Bash'],
        ['stderr', 'exit 1'],
        ['result', 'done · 1 turns'],
      ),
    );
    expect(b.map((x) => x.kind)).toEqual(['note', 'prompt', 'tools', 'say', 'tools', 'err', 'end']);
    expect(b[2]).toMatchObject({
      key: 2,
      last: 5,
      calls: [
        { tool: 'Read', text: 'a.ts', result: 'yok', fail: true },
        { tool: 'Bash', text: 'pnpm test', result: '12 geçti', fail: false },
      ],
    });
    expect((b[4] as ToolsBlock).calls[0].result).toBeNull();
  });
  it('a result whose call was cut off stands alone', () => {
    const [b] = logBlocks(lines(['tool_result', '3 satır', 'Read']));
    expect((b as ToolsBlock).calls).toEqual([
      { seq: 0, tool: 'Read', text: '', result: '3 satır', fail: false },
    ]);
  });
  it('folds a long run: closed keeps the failures, the one in progress also its last calls', () => {
    const calls = Array.from({ length: 10 }, (_, i) => ({
      seq: i,
      tool: i % 3 ? 'Read' : 'Bash',
      text: '',
      result: '',
      fail: i === 2,
    }));
    const seqs = (r: ReturnType<typeof runView>): number[] => r.shown.map((c) => c.seq);
    expect(runView(calls.slice(0, V.foldAfter), false)).toMatchObject({
      foldable: false,
      hidden: 0,
    });
    expect(seqs(runView(calls, false))).toEqual([2]);
    expect(runView(calls, false).hidden).toBe(9);
    expect(seqs(runView(calls, true))).toEqual([2, 7, 8, 9]);
    expect(runView(calls, false, true)).toMatchObject({ open: true, hidden: 0 });
    expect(runSummary(calls)).toBe('Read ×6, Bash ×4');
  });
  it('shortens long paths of file tools only', () => {
    expect(shortPath('/a/b/c/src/ui/desk.ts')).toBe('…/src/ui/desk.ts');
    expect(shortPath('src/ui/desk.ts')).toBe('src/ui/desk.ts');
    expect(callText({ tool: 'Bash', text: 'cat /a/b/c/d/e' })).toBe('cat /a/b/c/d/e');
    expect(callText({ tool: 'Edit', text: '/a/b/c/d/e' })).toBe('…/c/d/e');
  });
  it('lists written files once, latest first, without the failed ones; reads the summary', () => {
    const b = logBlocks(
      lines(
        ['tool_use', 'Write a.md', 'Write'],
        ['tool_use', 'Read r.md', 'Read'],
        ['tool_use', 'Edit b.md', 'Edit'],
        ['tool_result', 'error: denied', 'Edit'],
        ['assistant', 'Şimdi bitti'],
        ['tool_use', 'Edit c.md', 'Edit'],
        ['tool_use', 'Edit a.md', 'Edit'],
        ['assistant', 'Giriş\n## Özet\n**5 metin** hazır.\n\n## → design: kare görsel'],
      ),
    );
    expect(filesWritten(b)).toEqual(['a.md', 'c.md']);
    expect(lastAnswer(b)).toBe('5 metin hazır.');
    expect(lastAnswer(b.slice(0, 3))).toBe('Şimdi bitti');
    expect(lastAnswer([])).toBe('');
  });
  it('asks for the newest window only, from its first missing line', () => {
    const at = (from: number, to: number): { seq: number }[] =>
      Array.from({ length: to - from + 1 }, (_, i) => ({ seq: from + i }));
    expect(tailFrom([], undefined)).toBe(0);
    expect(tailFrom([], 40)).toBe(0);
    expect(tailFrom(at(0, 40), 40)).toBeNull();
    expect(tailFrom(at(0, 30), 40)).toBe(31);
    expect(tailFrom(at(35, 40), 40)).toBe(0); // joined mid-run
    expect(tailFrom([...at(0, 9), ...at(20, 40)], 40)).toBe(10); // a gap after a lost bridge
    // far more lines than one answer holds: the newest ones
    expect(tailFrom([], 6999)).toBe(7000 - V.tailLines);
    expect(tailFrom(at(7000 - V.tailLines, 6999), 6999)).toBeNull();
    expect(FLEET.linesCap).toBeGreaterThan(V.tailLines);
  });
  it('a replay behind streamed lines merges in one pass', () => {
    const st = emptyFleetState();
    const all = Array.from({ length: 2000 }, (_, i) => ({ ...line('assistant', 'x'), seq: i }));
    for (const l of all.slice(-5)) applyFleetEvent(st, { type: 'line', line: l });
    applyFleetEvent(st, { type: 'lines', sessionId: 'a', lines: all });
    expect(st.lines.get('a')?.map((l) => l.seq)).toEqual(all.map((l) => l.seq));
  });
});

describe('session head (TASK-721)', () => {
  const store = (sessions: FleetSession[], gates: FleetGate[] = []) => ({
    sessions: new Map(sessions.map((s) => [s.id, s])),
    gates: new Map(gates.map((g) => [g.id, g])),
    requests: new Map(),
  });
  const view = (st: ReturnType<typeof store>, id: string, l: FleetLine[] = []) =>
    nowView(st.sessions.get(id) as FleetSession, chainLinks(st, id), logBlocks(l), NOW);

  it('chain: parent, children in start order, pending hand-offs; none for a lone session', () => {
    const st = store(
      [
        sess('p', { status: 'waiting' }),
        sess('c', { parentId: 'p', island: 'design' }),
        sess('g', { parentId: 'c', island: 'qa' }),
        sess('solo', { requestId: 'r2' }),
      ],
      [gate('g1', { toIsland: 'coding' })],
    );
    expect(chainLinks(st, 'c')).toMatchObject({
      request: { count: 3 },
      parent: { id: 'p' },
      children: [{ session: { id: 'g' } }],
    });
    expect(chainLinks(st, 'p').children.map((c) => c.session?.id ?? c.gate?.id)).toEqual([
      'c',
      'g1',
    ]);
    expect(chainLinks(st, 'solo')).toEqual({ request: null, parent: null, children: [] });
    expect(chainLinks(st, 'nobody').children).toEqual([]);
  });
  it('says what runs now: the open call, else the last one, else the last answer', () => {
    const st = store([sess('p')]);
    expect(
      view(st, 'p', lines(['tool_use', 'Bash pnpm test', 'Bash'], ['tool_use', 'Read a', 'Read'])),
    ).toMatchObject({ state: 'running', tool: 'Read', text: 'a', needs: false });
    expect(view(st, 'p', lines(['assistant', 'Bakıyorum'])).text).toBe('Bakıyorum');
    expect(view(st, 'p').when).toBe(V.lastMove('2 dk önce'));
  });
  it('waiting: names the hand-offs to answer, or the island at work', () => {
    const p = sess('p', { status: 'waiting' });
    const c = sess('c', { parentId: 'p', island: 'qa' });
    expect(view(store([p], [gate('g1')]), 'p')).toMatchObject({
      state: 'approval',
      needs: true,
      text: V.gates('Design'),
    });
    expect(view(store([p, c]), 'p')).toMatchObject({
      state: 'handoff',
      needs: false,
      text: V.waitsFor('QA'),
    });
  });
  it('ended: the result or the reason', () => {
    const st = store([
      sess('d', { status: 'done', endedAt: NOW - 5 * MIN }),
      sess('e', { status: 'error', reason: 'exit 1', requestId: 'r2' }),
    ]);
    expect(view(st, 'd', lines(['assistant', '## Özet\nHazır']))).toMatchObject({
      text: 'Hazır',
      when: '5 dk önce',
    });
    expect(view(st, 'e').text).toBe('exit 1');
  });
  it('terminal: question, ended turn and subagents, from the deterministic mock', () => {
    const list = mockTerminal(NOW);
    expect(mockTerminal(NOW)).toEqual(list);
    const st = store(list);
    const states = list.map((s) => workState(s, 0));
    expect(states).toEqual(['running', 'done', 'running', 'question', 'question', 'turn', 'done']);
    const main = list[0];
    expect(subagentsOf(st, main).map((s) => s.agent)).toEqual(['Explore', 'test-runner']);
    expect(chainLinks(st, list[1].id).parent?.id).toBe(main.id);
    expect(view(st, list[3].id)).toMatchObject({ needs: true, text: 'Soru sordu' });
    expect(view(st, list[5].id)).toMatchObject({ needs: false, head: WORK_STATE.head.turn });
    // the wire shape of the bridge: view-only, no lines, no cost
    for (const s of list) {
      expect(s.source).toBe('terminal');
      expect(s.costUsd).toBeUndefined();
    }
    const c = createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
    expect(c.send({ type: 'send', sessionId: main.id, prompt: 'x' })).toBe(false);
    expect(c.send({ type: 'stop', sessionId: main.id })).toBe(false);
    c.dispose();
  });
});

describe('prompt box (TASK-721)', () => {
  const st = emptyFleetState();
  const out: FleetCommand[] = [];
  const store = {
    ...st,
    connected: true,
    send(c: FleetCommand) {
      out.push(c);
      return store.connected;
    },
  };
  const put = (s: FleetSession): void => applyFleetEvent(st, { type: 'session', session: s });
  const base = { connected: true, gates: 0, sentAt: null, problem: '', now: NOW };

  it('keeps a draft per session and island; a sent text goes only when the session took it', () => {
    const d = createDrafts();
    put(sess('a', { status: 'done', lastSeq: 4 }));
    d.set('a', 'devam et');
    d.set(boxKey('', 'qa'), 'yeni iş');
    expect(d.text('b')).toBe('');
    expect(d.submit(store, 'a', null, NOW)).toBe(true);
    expect(out.at(-1)).toEqual({ type: 'send', sessionId: 'a', prompt: 'devam et' });
    d.settle(store);
    expect(d.text('a')).toBe('devam et');
    expect(d.sentAt('a')).toBe(NOW);
    put(sess('a', { status: 'running', lastSeq: 5 }));
    d.settle(store);
    expect([d.text('a'), d.sentAt('a')]).toEqual(['', null]);
    expect(d.text('new:qa')).toBe('yeni iş');
  });
  it('a refusal and a lost bridge keep the text', () => {
    const d = createDrafts();
    put(sess('a', { status: 'done', lastSeq: 4 }));
    d.set('a', 'devam');
    d.submit(store, 'a', null, NOW);
    applyFleetEvent(st, { type: 'error', message: 'send: busy', command: 'send' });
    d.settle(store);
    expect(d.text('a')).toBe('devam');
    expect(d.problem('a')).toBe(V.box.refused('send: busy'));
    expect(
      boxState(sess('a', { status: 'done' }), { ...base, text: 'devam', problem: 'x' }),
    ).toMatchObject({
      note: 'x',
      warn: true,
      canSend: true,
    });
    store.connected = false;
    expect(d.submit(store, 'a', null, NOW)).toBe(false);
    expect([d.text('a'), d.sentAt('a')]).toEqual(['devam', null]);
    store.connected = true;
  });
  it('a start finds its own session: not a terminal one, not a hand-off, not another island', () => {
    const d = createDrafts();
    const key = boxKey('', 'qa');
    d.set(key, 'test yaz');
    d.submit(store, '', 'qa', NOW);
    put(term({ id: 't9', island: 'qa' }));
    put(sess('kid', { island: 'qa', parentId: 'a' }));
    put(sess('far', { island: 'hq' }));
    expect(d.settle(store).size).toBe(0);
    put(sess('mine', { island: 'qa' }));
    // the strip's terminal settles its own session only: the `start` stays for who sent it
    expect(d.settle(store, 'a').size).toBe(0);
    expect(d.settle(store).get(key)).toBe('mine');
    expect(d.text(key)).toBe('');
  });
  it('a refused stop is said on that session', () => {
    const d = createDrafts();
    put(sess('r'));
    d.stop(store, 'r');
    applyFleetEvent(st, { type: 'error', message: 'yok', command: 'stop' });
    d.settle(store);
    expect(d.problem('r')).toBe(V.box.stopRefused('yok'));
  });
  it('a refusal that names another session is not said on this one (TASK-748)', () => {
    const d = createDrafts();
    put(sess('r1'));
    put(sess('r2', { status: 'done', lastSeq: 4 }));
    d.stop(store, 'r1');
    d.set('r2', 'devam');
    d.submit(store, 'r2', null, NOW);
    const no = (command: 'stop' | 'send', sessionId: string): void =>
      applyFleetEvent(st, { type: 'error', message: `yok ${sessionId}`, command, sessionId });
    no('stop', 'r2');
    no('send', 'r1');
    d.settle(store);
    expect([d.problem('r1'), d.problem('r2')]).toEqual(['', '']);
    expect(d.sentAt('r2')).toBe(NOW);
    no('stop', 'r1');
    no('send', 'r2');
    d.settle(store);
    expect(d.problem('r1')).toBe(V.box.stopRefused('yok r1'));
    expect(d.problem('r2')).toBe(V.box.refused('yok r2'));
  });
  it('states: running holds the draft, waiting, finished, lost, sending, no answer', () => {
    const run = sess('a');
    const done = sess('a', { status: 'done' });
    const wait = sess('a', { status: 'waiting' });
    expect(boxState(run, { ...base, text: '' })).toMatchObject({ note: '', stop: true });
    expect(boxState(run, { ...base, text: 'x' })).toMatchObject({
      note: V.box.held.running,
      canSend: false,
    });
    expect(boxState(wait, { ...base, text: 'x' }).note).toBe(V.box.held.handoff);
    expect(boxState(wait, { ...base, text: 'x', gates: 1 }).note).toBe(V.box.held.approval);
    expect(boxState(done, { ...base, text: ' ' }).canSend).toBe(false);
    expect(boxState(done, { ...base, text: 'x' })).toMatchObject({ canSend: true, stop: false });
    expect(boxState(done, { ...base, text: 'x', connected: false })).toMatchObject({
      note: V.box.lost,
      canSend: false,
    });
    expect(boxState(null, { ...base, text: 'x', sentAt: NOW })).toMatchObject({
      note: V.box.sending,
      busy: true,
      canSend: false,
    });
    expect(boxState(null, { ...base, text: 'x', sentAt: NOW - V.ackMs - 1 })).toMatchObject({
      note: V.box.unanswered,
      busy: false,
      canSend: true,
    });
  });
});
