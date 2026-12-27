/**
 * TASK-730 end to end: the real bridge over a synthetic transcript directory. Nothing planted may
 * reach a socket, an HTTP answer, the log or the runs directory, and no command may touch a
 * terminal session. A fake `claude` on PATH records any spawn.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FleetEvent } from '../src/fleet/protocol.ts';
import { auth, keyIn, protocols } from './fixtures/bridge-key.ts';

const ROOT = resolve(import.meta.dirname, '..');
const MARK = /planted/i;
const ID = '00000000-0000-4000-8000-000000000001';
const SUB = `${ID}.agent-a1`;
const WIRE_KEYS = [
  'id',
  'source',
  'island',
  'agent',
  'title',
  'status',
  'startedAt',
  'updatedAt',
  'endedAt',
  'turns',
  'requestId',
  'parentId',
  'cwd',
  'projectName',
  'lastLine',
];

/** Account / credential fields, repeated at several depths. */
const secrets = {
  accountUuid: 'PLANTED-account',
  email: 'planted@example.org',
  token: 'PLANTED-token',
  credential: { apiKey: 'PLANTED-key', deeper: [{ password: 'PLANTED-password' }] },
};
const now = (): string => new Date().toISOString();
const common = () => ({
  ...secrets,
  sessionId: ID,
  entrypoint: 'cli',
  cwd: '/srv/PLANTED-client/demo-app',
  gitBranch: 'PLANTED-branch',
  slug: 'PLANTED-slug',
  timestamp: now(),
});
const transcript = (): object[] => [
  { type: 'session-owner', ...secrets, organizationUuid: 'PLANTED-org' },
  { type: 'last-prompt', ...secrets, lastPrompt: 'PLANTED last prompt' },
  { type: 'ai-title', aiTitle: 'mail planted@example.org' },
  { type: 'custom-title', customTitle: 'token: PLANTED-in-title' },
  { type: 'agent-name', agentName: 'demo work' },
  {
    type: 'user',
    ...common(),
    message: { role: 'user', content: 'PLANTED message', meta: secrets },
  },
  {
    type: 'assistant',
    ...common(),
    message: {
      id: 'PLANTED-message-id',
      stop_reason: 'tool_use',
      usage: secrets,
      content: [
        { type: 'text', text: 'PLANTED reply' },
        { type: 'thinking', thinking: 'PLANTED thought' },
        { type: 'tool_use', id: 'PLANTED-call', name: 'Bash', input: { command: 'PLANTED cmd' } },
        { type: 'tool_use', id: 'c2', name: 'mcp__PLANTED_server__search', input: secrets },
        { type: 'tool_use', id: 'c3', name: 'planted@example.org', input: {} },
      ],
    },
  },
  {
    type: 'user',
    ...common(),
    toolUseResult: { stdout: 'PLANTED output', file: { content: 'PLANTED file' } },
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'c2', content: 'PLANTED result' }],
    },
  },
  { type: 'system', ...common(), subtype: 'informational', content: 'PLANTED notice' },
];

let dir = '';
let port = 0;
let bridge: ChildProcess;
let ws: WebSocket;
let log = '';
let wire = '';
const events: FleetEvent[] = [];
let main = '';

const freePort = (): Promise<number> =>
  new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const http = async (path: string, body?: object): Promise<{ status: number; text: string }> => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: auth(keyIn(log)),
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  wire += text;
  return { status: r.status, text };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mar-bridge-'));
  main = join(dir, 'claude/projects/-srv-PLANTED-client-demo-app', `${ID}.jsonl`);
  const put = (f: string, text: string): void => {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
  };
  put(main, [...transcript().map((l) => JSON.stringify(l)), '{PLANTED broken', ''].join('\n'));
  const subs = join(dirname(main), ID, 'subagents');
  put(join(subs, 'agent-a1.jsonl'), `${JSON.stringify({ ...transcript()[6], agentId: 'a1' })}\n`);
  put(
    join(subs, 'agent-a1.meta.json'),
    JSON.stringify({
      ...secrets,
      agentType: 'qa',
      description: 'use sk-ant-PLANTED0000000000',
      worktreePath: '/srv/PLANTED-tree',
      name: 'PLANTED-name',
    }),
  );
  put(
    join(dirname(main), ID, 'custom-title.json'),
    JSON.stringify({ customTitle: 'password: PLANTED-sidecar', by: 'PLANTED', at: now() }),
  );
  const fake = join(dir, 'bin/claude');
  put(fake, `#!/bin/sh\ntouch "${join(dir, 'claude-was-spawned')}"\n`);
  chmodSync(fake, 0o755);
  port = await freePort();
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: ROOT,
    env: {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      HOME: dir,
      CLAUDE_CONFIG_DIR: join(dir, 'claude'),
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PRIVATE_DIR: join(dir, 'private'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('first scan'));
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)));
  ws.on('message', (d) => {
    const text = d.toString();
    wire += text;
    events.push(JSON.parse(text) as FleetEvent);
  });
  await until(() => events.length > 0);
}, 60_000);

afterAll(() => {
  ws?.close();
  bridge?.kill('SIGTERM');
  rmSync(dir, { recursive: true, force: true });
});

describe('bridge with terminal sessions', () => {
  it('publishes the allowlisted fields only, live and over HTTP', async () => {
    const snap = events[0] as Extract<FleetEvent, { type: 'snapshot' }>;
    expect(snap.sessions.map((s) => s.id).sort()).toEqual([ID, SUB]);
    const before = events.length;
    appendFileSync(main, `${JSON.stringify({ ...transcript()[6], timestamp: now() })}\n`);
    await until(() => events.slice(before).some((e) => e.type === 'session'));
    const listed = JSON.parse((await http('/api/sessions')).text) as { sessions: object[] };
    expect(listed.sessions).toHaveLength(2);
    const all = [
      ...snap.sessions,
      ...events.flatMap((e) => (e.type === 'session' ? [e.session] : [])),
      ...listed.sessions,
    ];
    for (const s of all) for (const k of Object.keys(s)) expect(WIRE_KEYS).toContain(k);
    expect(snap.sessions.find((s) => s.id === ID)).toMatchObject({
      source: 'terminal',
      title: 'demo work',
      cwd: 'demo-app',
    });
    expect(snap.sessions.find((s) => s.id === SUB)).toMatchObject({ title: 'qa', agent: 'qa' });
  }, 30_000);

  it('refuses every command for a terminal session', async () => {
    const errors = () => events.filter((e) => e.type === 'error');
    const commands = [
      ...[ID, SUB].flatMap((sessionId) => [
        { type: 'send', sessionId, prompt: 'x' },
        { type: 'stop', sessionId },
      ]),
      { type: 'gate', gateId: ID, allow: true },
      { type: 'start', island: 'coding', prompt: 'x', parentId: ID },
      { type: 'start', island: 'coding', prompt: 'x', requestId: ID },
    ];
    const before = errors().length;
    for (const c of commands) ws.send(JSON.stringify(c));
    await until(() => errors().length >= before + commands.length);
    for (const e of errors().slice(before))
      expect((e as { message: string }).message).toContain('view-only');
    const send = await http(`/api/sessions/${ID}/send`, { prompt: 'x' });
    expect(send).toMatchObject({ status: 400 });
    expect(send.text).toContain('view-only');
    const start = await http('/api/start', { island: 'coding', prompt: 'x', parentId: SUB });
    expect(start.text).toContain('view-only');
    ws.send(JSON.stringify({ type: 'tail', sessionId: ID, from: 0 }));
    await until(() => events.some((e) => e.type === 'lines'));
    expect((await http(`/api/sessions/${ID}/lines`)).text).toBe('{"lines":[]}');
    expect(existsSync(join(dir, 'claude-was-spawned'))).toBe(false);
  }, 30_000);

  it('leaks nothing planted to the wire, the log or the runs directory', async () => {
    await http('/api/gates');
    expect(wire).toContain(ID);
    expect(wire).not.toMatch(MARK);
    expect(log).not.toMatch(MARK);
    for (const f of readdirSync(join(dir, 'runs'))) {
      const text = readFileSync(join(dir, 'runs', f), 'utf8');
      expect(text).not.toMatch(MARK);
      expect(text).not.toContain(ID);
    }
  });

  it('answers no other web site: foreign Origin or Host is refused, a local page is served', async () => {
    const call = (
      path: string,
      headers: Record<string, string>,
      method = 'GET',
      body = '',
    ): Promise<{ status: number; allow: unknown; text: string }> =>
      new Promise((ok, fail) => {
        const all = { ...auth(keyIn(log)), ...headers };
        const r = request({ host: '127.0.0.1', port, path, method, headers: all }, (res) => {
          let text = '';
          res.on('data', (d: Buffer) => (text += d.toString()));
          res.on('end', () =>
            ok({
              status: res.statusCode ?? 0,
              allow: res.headers['access-control-allow-origin'],
              text,
            }),
          );
        });
        r.on('error', fail);
        r.end(body);
      });
    const start = JSON.stringify({ island: 'coding', prompt: 'x' });
    for (const bad of [
      { origin: 'https://evil.example' },
      { origin: 'http://localhost.evil.example' },
      { origin: 'null' },
      { host: 'evil.example' },
    ] as Record<string, string>[]) {
      for (const [path, method, body] of [
        ['/api/sessions', 'GET', ''],
        ['/api/kb/tree', 'GET', ''],
        ['/api/start', 'OPTIONS', ''],
        ['/api/start', 'POST', start],
        ['/api/projects/x', 'OPTIONS', ''],
        ['/api/projects/x', 'DELETE', ''],
      ] as const) {
        const r = await call(path, bad, method, body);
        expect([r.status, r.allow, r.text.includes(ID)]).toEqual([403, undefined, false]);
      }
      const { origin, host } = bad;
      const opened = await new Promise<boolean>((ok) => {
        const c = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
          ...(origin ? { origin } : {}),
          ...(host ? { headers: { host } } : {}),
        });
        c.on('open', () => (c.close(), ok(true)));
        c.on('error', () => ok(false));
      });
      expect(opened).toBe(false);
    }
    expect(existsSync(join(dir, 'claude-was-spawned'))).toBe(false);
    const page = 'http://localhost:5173';
    expect(await call('/api/sessions', { origin: page })).toMatchObject({
      status: 200,
      allow: page,
    });
    // DELETE is preflighted: the methods the bridge has, no more. An unknown id writes nothing.
    const pre = await fetch(`http://127.0.0.1:${port}/api/projects/x`, {
      method: 'OPTIONS',
      headers: { origin: page },
    });
    expect(pre.headers.get('access-control-allow-methods')).toBe(
      'GET, POST, PATCH, DELETE, OPTIONS',
    );
    expect(await call('/api/projects/no-such-project', { origin: page }, 'DELETE')).toMatchObject({
      status: 404,
      allow: page,
    });
    const local = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
      origin: page,
    });
    await new Promise((ok, fail) => (local.on('open', ok), local.on('error', fail)));
    local.close();
  }, 30_000);

  it('listens on loopback only', async () => {
    const outer = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal);
    if (!outer) return;
    await expect(
      fetch(`http://${outer.address}:${port}/api/sessions`, { signal: AbortSignal.timeout(3000) }),
    ).rejects.toThrow();
  });
});
