/** TASK-730. Every fixture here is synthetic. */
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FleetSession } from '../src/fleet/protocol.ts';
import { terminalConfig, parseConfig } from './config.ts';
import { classify, createTerminalWatcher, projectName, terminalIsland } from './terminal.ts';
import { safeToolName, scrubLabel } from './transcript.ts';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const MIN = 60_000;
const at = (minAgo: number): string => new Date(NOW - minAgo * MIN).toISOString();
const sid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOME = '/home/someone';
const base = { entrypoint: 'cli', cwd: `${HOME}/work/demo-app` };

const user = (minAgo: number, extra: object = {}) => ({
  type: 'user',
  ...base,
  timestamp: at(minAgo),
  message: { role: 'user', content: 'hello' },
  ...extra,
});
const reply = (minAgo: number, id = 'm1') => ({
  type: 'assistant',
  ...base,
  timestamp: at(minAgo),
  message: { id, stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] },
});
const call = (minAgo: number, name: string, callId = 't1') => ({
  type: 'assistant',
  ...base,
  timestamp: at(minAgo),
  message: {
    id: callId,
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: callId, name, input: {} }],
  },
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree() {
  const root = mkdtempSync(join(tmpdir(), 'mar-term-'));
  dirs.push(root);
  const put = (rel: string, text: string): string => {
    const f = join(root, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
    utimesSync(f, new Date(NOW), new Date(NOW));
    return f;
  };
  const jsonl = (rel: string, ...lines: (object | string)[]): string =>
    put(rel, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return { root, put, jsonl };
}

function watcher(root: string, over: Partial<Parameters<typeof createTerminalWatcher>[0]> = {}) {
  const seen = new Map<string, FleetSession>();
  const dropped: string[] = [];
  const w = createTerminalWatcher({
    root,
    windowMs: 24 * 60 * MIN,
    maxSessions: 40,
    staleMs: 30 * MIN,
    projects: {},
    banned: [],
    home: HOME,
    isOwn: () => false,
    publish: (s) => seen.set(s.id, s),
    drop: (id) => {
      seen.delete(id);
      dropped.push(id);
    },
    now: () => NOW,
    ...over,
  });
  return { w, seen, dropped };
}

const statusOf = (...lines: (object | string)[]): string | undefined => {
  const t = tree();
  t.jsonl(`p/${sid(1)}.jsonl`, ...lines);
  const { w } = watcher(t.root);
  w.sweep();
  return w.sessions()[0]?.status;
};

describe('state', () => {
  it('running while a prompt or a tool call is open', () => {
    expect(statusOf(user(2))).toBe('running');
    expect(statusOf(user(3), call(2, 'Bash'))).toBe('running');
  });
  it('waiting once the turn ends, or on a question to the user', () => {
    expect(statusOf(user(3), reply(2))).toBe('waiting');
    expect(statusOf(user(3), call(2, 'AskUserQuestion'))).toBe('waiting');
    expect(
      statusOf(user(3), call(2, 'Bash'), {
        type: 'system',
        subtype: 'turn_duration',
        timestamp: at(1),
      }),
    ).toBe('waiting');
  });
  it('done with an end record, or after silence with none (closed terminal)', () => {
    expect(statusOf(user(3), reply(2), { type: 'cost-state' })).toBe('done');
    expect(statusOf(user(45), call(44, 'Bash'))).toBe('done');
    expect(statusOf(user(9), { type: 'cost-state' }, user(2))).toBe('running');
  });
  it('skips unknown and malformed lines', () => {
    expect(statusOf('{broken', 'null', '[1]', { type: 'brand-new', x: 1 }, '', user(1))).toBe(
      'running',
    );
    expect(statusOf('{broken')).toBeUndefined();
  });
});

describe('sessions', () => {
  it('a subagent hangs under its main thread, with its own island and end', () => {
    const t = tree();
    const main = `p/${sid(1)}`;
    t.jsonl(`${main}.jsonl`, user(50), call(49, 'Agent'));
    t.jsonl(`${main}/subagents/agent-a1.jsonl`, user(3), call(1, 'Grep'));
    t.put(`${main}/subagents/agent-a1.meta.json`, '{"agentType":"qa","description":"check it"}');
    t.jsonl(`${main}/subagents/workflows/wf_1/agent-a2.jsonl`, user(5), user(4));
    const meta = t.put(
      `${main}/subagents/workflows/wf_1/agent-a2.meta.json`,
      '{"agentType":"general-purpose","finished":true}',
    );
    utimesSync(meta, new Date(NOW), new Date(NOW));
    const { w } = watcher(t.root);
    w.sweep();
    const [head, ...subs] = w.sessions();
    expect(head).toMatchObject({ id: sid(1), status: 'running', island: 'coding' });
    expect(head!.projectName).toBe('demo-app');
    expect(head!.cwd).toBe('demo-app');
    const byId = new Map(subs.map((s) => [s.id, s]));
    expect(byId.get(`${sid(1)}.agent-a1`)).toMatchObject({
      parentId: sid(1),
      requestId: sid(1),
      agent: 'qa',
      island: 'qa',
      title: 'check it',
      status: 'running',
      lastLine: 'Grep',
    });
    expect(byId.get(`${sid(1)}.agent-a2`)).toMatchObject({ status: 'done', island: 'coding' });
  });

  it('leaves out automation, the bridge’s own sessions and files outside the window', () => {
    const t = tree();
    t.jsonl(`p/${sid(1)}.jsonl`, user(1, { entrypoint: 'sdk-cli' }));
    t.jsonl(`p/${sid(1)}/subagents/agent-a1.jsonl`, user(1));
    t.jsonl(`p/${sid(2)}.jsonl`, user(1));
    const old = t.jsonl(`p/${sid(3)}.jsonl`, user(1));
    utimesSync(old, new Date(NOW - 25 * 60 * MIN), new Date(NOW - 25 * 60 * MIN));
    t.jsonl(`p/${sid(4)}.jsonl`, user(1));
    const { w } = watcher(t.root, { isOwn: (id) => id === sid(2) });
    w.sweep();
    expect(w.sessions().map((s) => s.id)).toEqual([sid(4)]);
    expect(w.has(sid(2))).toBe(false);
  });

  it('reads appended bytes, joins a split line, and drops what disappears', () => {
    const t = tree();
    const rel = `p/${sid(1)}.jsonl`;
    const f = t.jsonl(rel, user(5));
    const { w, seen, dropped } = watcher(t.root);
    w.sweep();
    const next = JSON.stringify(reply(1));
    appendFileSync(f, next.slice(0, 20));
    w.touch([rel]);
    expect(seen.get(sid(1))!.status).toBe('running');
    appendFileSync(f, `${next.slice(20)}\n`);
    w.touch([rel]);
    expect(seen.get(sid(1))!.status).toBe('waiting');
    rmSync(f);
    w.touch([rel]);
    expect(dropped).toEqual([sid(1)]);
  });

  it('reads a big file from its ends only', () => {
    const t = tree();
    const filler = { type: 'attachment', pad: 'x'.repeat(64 * 1024) };
    t.jsonl(
      `p/${sid(1)}.jsonl`,
      user(600),
      { type: 'custom-title', customTitle: 'early name' },
      ...Array.from({ length: 16 }, () => filler),
      call(20, 'Read', 'mid'),
      ...Array.from({ length: 16 }, () => filler),
      reply(2, 'end'),
    );
    const { w } = watcher(t.root);
    w.sweep();
    expect(w.sessions()[0]).toMatchObject({
      title: 'early name',
      status: 'waiting',
      startedAt: NOW - 600 * MIN,
      turns: 1,
    });
  });

  it('caps the list, live first, and never publishes a subagent alone', () => {
    const t = tree();
    t.jsonl(`p/${sid(1)}.jsonl`, user(50), { type: 'cost-state' });
    t.jsonl(`p/${sid(2)}.jsonl`, user(60));
    t.jsonl(`p/${sid(2)}/subagents/agent-a1.jsonl`, user(1));
    t.jsonl(`p/${sid(3)}.jsonl`, user(2));
    const { w } = watcher(t.root, { maxSessions: 2 });
    w.sweep();
    expect(w.sessions().map((s) => s.id)).toEqual([sid(2), `${sid(2)}.agent-a1`]);
  });

  it('follows no symlink and writes nothing', () => {
    const outside = tree();
    outside.jsonl(`p/${sid(7)}.jsonl`, user(1));
    const t = tree();
    t.jsonl(`p/${sid(1)}.jsonl`, user(1));
    symlinkSync(join(outside.root, 'p'), join(t.root, 'linked-dir'));
    symlinkSync(join(outside.root, `p/${sid(7)}.jsonl`), join(t.root, `p/${sid(7)}.jsonl`));
    const state = (): string =>
      readdirSync(t.root, { recursive: true, encoding: 'utf8' })
        .sort()
        .map((f) => {
          const p = join(t.root, f);
          const s = statSync(p);
          return `${f}:${s.mtimeMs}:${s.isFile() ? readFileSync(p, 'utf8') : ''}`;
        })
        .join();
    const before = state();
    const { w } = watcher(t.root);
    w.sweep();
    w.touch([`linked-dir/${sid(7)}.jsonl`, `p/${sid(7)}.jsonl`, `../${sid(7)}.jsonl`]);
    expect(w.sessions().map((s) => s.id)).toEqual([sid(1)]);
    expect(state()).toBe(before);
  });
});

describe('labels and switches', () => {
  it('drops a title that looks like it carries a secret, keeps ordinary ones', () => {
    for (const bad of [
      'mail a.person@example.org',
      'token: abc',
      'password hunter22',
      'key sk-ant-api03-AAAAAAAAAAAA',
      'use ghp_AAAAAAAAAAAAAAAA',
      'Bearer AAAAAAAAAAAA',
      'open https://u:p@host/x',
      'fix /Users/x/secret-client/file',
      'call +90 533 000 00 00',
      'id 00000000-0000-4000-8000-000000000001',
      'hash 0123456789abcdef0123456789abcdef',
    ])
      expect(scrubLabel(bad), bad).toBeUndefined();
    expect(scrubLabel('Fix the token budget of the water shader')).toBeDefined();
    expect(scrubLabel('  Two\n lines\u202e ')).toBe('Two lines');
    expect(scrubLabel('long words '.repeat(20))).toHaveLength(60);
    expect(scrubLabel('notes of someone', ['someone'])).toBeUndefined();
  });

  it('shortens tool names and project names', () => {
    expect(safeToolName('mcp__customer_server__search')).toBe('search');
    expect(safeToolName('rm -rf x')).toBeUndefined();
    expect(projectName(`${HOME}/a/demo/.claude/worktrees/agent-1`, HOME, [])).toBe('demo');
    expect(projectName(HOME, HOME, [])).toBeUndefined();
  });

  it('maps agent, then parent, then project, then the default island', () => {
    const p = { demo: 'marketing' as const };
    expect(terminalIsland('shader', 'demo', p, 'hq')).toBe('design');
    expect(terminalIsland('general-purpose', 'demo', p, 'hq')).toBe('hq');
    expect(terminalIsland('default', 'demo', p)).toBe('marketing');
    expect(terminalIsland('default', 'constructor', p)).toBe('coding');
  });

  it('is off unless switched on', () => {
    expect(terminalConfig(parseConfig({}), {}).enabled).toBe(false);
    expect(terminalConfig(parseConfig({}), { FLEET_TERMINAL: '1' }).enabled).toBe(true);
    const on = parseConfig({ terminal: { enabled: true, windowHours: 2 } });
    expect(terminalConfig(on, {})).toMatchObject({ enabled: true, windowHours: 2 });
    expect(terminalConfig(on, { FLEET_TERMINAL: '0' }).enabled).toBe(false);
    expect(() => parseConfig({ terminal: { projects: { a: 'nowhere' } } })).toThrow();
  });

  it('classifies only the transcript layout', () => {
    expect(classify(`p/${sid(1)}.jsonl`)?.kind).toBe('main');
    expect(classify(`p/${sid(1)}/subagents/agent-a1.meta.json`)?.kind).toBe('meta');
    expect(classify(`p/${sid(1)}/subagents/model-calls/calls.jsonl`)).toBeUndefined();
    expect(classify(`p/${sid(1)}/tool-results/x.jsonl`)).toBeUndefined();
    expect(classify('p/memory/MEMORY.md')).toBeUndefined();
  });
});
