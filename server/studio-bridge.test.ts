/**
 * TASK-734 end to end: the real bridge on a temporary copy of the repo's `fleet/`, with a fake
 * `claude`. PATH holds the fake and the system directories only, so the real binary cannot be reached
 * and nothing is written into this repo.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FleetEvent, FleetSession, StudioPreview } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
const FILE = 'fleet/islands/coding/.claude/agents/coding-reviewer.md';

let dir = '';
let repo = '';
let port = 0;
let log = '';
let bridge: ChildProcess | undefined;

interface Peer {
  ws: WebSocket;
  events: FleetEvent[];
  send(cmd: object): void;
  errors(): string[];
}
let page: Peer;

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
async function connect(origin?: string): Promise<Peer> {
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws`,
    protocols(keyIn(log)),
    origin ? { origin } : {},
  );
  const events: FleetEvent[] = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString()) as FleetEvent));
  await until(() => events.length > 0);
  return {
    ws,
    events,
    send: (cmd) => ws.send(JSON.stringify(cmd)),
    errors: () => events.flatMap((e) => (e.type === 'error' ? [e.message] : [])),
  };
}
async function boot(env: Record<string, string>): Promise<void> {
  log = '';
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PRIVATE_DIR: join(dir, 'private'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '0',
      FLEET_SCHEDULE: '0',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  page = await connect(PAGE);
}
async function down(): Promise<void> {
  page?.ws.close();
  const b = bridge;
  bridge = undefined;
  if (!b || b.exitCode !== null) return;
  const gone = new Promise((ok) => b.once('close', ok));
  b.kill('SIGTERM');
  await gone;
}

/** argv of every `claude` run that was a session (the title jobs have no session). */
const calls = (): string[][] =>
  existsSync(join(dir, 'calls'))
    ? readFileSync(join(dir, 'calls'), 'utf8')
        .split('\n--end--\n')
        .map((c) => c.split('\n'))
        .filter((c) => c.includes('--session-id') || c.includes('--resume'))
    : [];
const after = (argv: string[], flag: string): string | undefined =>
  argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
const sessions = (p: Peer): FleetSession[] => {
  const by = new Map<string, FleetSession>();
  for (const e of p.events)
    for (const s of e.type === 'snapshot' ? e.sessions : e.type === 'session' ? [e.session] : [])
      by.set(s.id, s);
  return [...by.values()];
};
/** Starts a session and waits for its end and its process. */
async function run(cmd: object): Promise<FleetSession> {
  const known = new Set(sessions(page).map((s) => s.id));
  page.send({ type: 'start', island: 'coding', prompt: 'iş', ...cmd });
  const fresh = (): FleetSession | undefined => sessions(page).find((s) => !known.has(s.id));
  await until(() => fresh()?.endedAt !== undefined);
  await new Promise((r) => setTimeout(r, 400));
  return fresh()!;
}
const input = {
  kind: 'agent',
  island: 'coding',
  name: 'coding-reviewer',
  description: 'Okur',
  tools: ['Read'],
  model: 'sonnet',
  body: 'Metin',
};
const preview = async (p: Peer, cmd: object): Promise<StudioPreview> => {
  const n = p.events.length;
  p.send({ type: 'studio', ...cmd });
  let got: StudioPreview | undefined;
  await until(() => {
    for (const e of p.events.slice(n)) if (e.type === 'studio-preview') got = e.preview;
    return got !== undefined;
  });
  return got!;
};

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-studio-bridge-')));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      filter: (f) => !f.startsWith(join(ROOT, 'fleet/runs/')),
    });
  cpSync(join(ROOT, 'package.json'), join(repo, 'package.json'));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  writeFileSync(join(repo, '.gitignore'), 'node_modules\nfleet/runs/*\n');
  const git = (...a: string[]): void =>
    void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], {
      cwd: repo,
      stdio: 'ignore',
    });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'x');

  mkdirSync(join(dir, 'bin'));
  const result = JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 1,
    result: '## Özet\nbitti',
  });
  // `slow`: runs until the file `go` is there; `plant <path>`: writes into the repo by itself
  writeFileSync(
    join(dir, 'bin/claude'),
    `#!/bin/sh
{ printf '%s\\n' "$@"; echo "--end--"; } >> "${join(dir, 'calls')}"
case "$2" in
  slow) while [ ! -e "${join(dir, 'go')}" ]; do sleep 0.05; done;;
  plant*) echo x >> "${repo}/\${2#plant }";;
esac
printf '%s\\n' '${result}'
`,
  );
  chmodSync(join(dir, 'bin/claude'), 0o755);
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
}, 60_000);
afterAll(async () => {
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('bridge with the studio', () => {
  it('off unless asked for: lists, writes nothing', async () => {
    await boot({});
    const snap = page.events[0] as Extract<FleetEvent, { type: 'snapshot' }>;
    expect(snap.studio).toMatchObject({ enabled: false });
    expect(snap.studio!.islands).toHaveLength(7);
    page.send({ type: 'studio', op: 'save', edit: false, input });
    page.send({ type: 'studio', op: 'apply', preview: 'x' });
    await until(() => page.errors().length === 2);
    expect(page.errors().every((m) => m.includes('kapalı'))).toBe(true);
    await down();
  }, 60_000);

  it('writes what the user approved, not while a session runs, and for nobody else', async () => {
    await boot({ FLEET_STUDIO: '1' });
    const p = await preview(page, { op: 'save', edit: false, input });
    const tool = await connect();
    const other = await connect(PAGE);
    tool.send({ type: 'studio', op: 'save', edit: false, input });
    for (const x of [tool, other]) x.send({ type: 'studio', op: 'apply', preview: p.id });
    page.send({ type: 'start', island: 'coding', prompt: 'x', op: 'apply', preview: p.id });
    await until(() => tool.errors().length === 2 && other.errors().length === 1);
    expect(existsSync(join(repo, FILE))).toBe(false);
    await until(() => sessions(page).some((s) => s.endedAt !== undefined));
    await new Promise((r) => setTimeout(r, 400));

    page.send({ type: 'start', island: 'qa', prompt: 'slow' });
    await until(() => calls().some((c) => c.includes('slow')));
    page.send({ type: 'studio', op: 'apply', preview: p.id });
    await until(() => page.errors().some((m) => m.includes('session çalışıyor')));
    expect(existsSync(join(repo, FILE))).toBe(false);
    writeFileSync(join(dir, 'go'), '');
    await until(() => sessions(page).every((s) => s.endedAt !== undefined));
    await new Promise((r) => setTimeout(r, 400));
    page.send({ type: 'studio', op: 'apply', preview: p.id });
    await until(() => page.events.some((e) => e.type === 'studio-done'));
    expect(readFileSync(join(repo, FILE), 'utf8')).toBe(p.text);
    // everybody gets the new list, only the asker the preview
    await until(() => other.events.some((e) => e.type === 'studio'));
    expect(other.events.some((e) => e.type === 'studio-preview')).toBe(false);
    for (const x of [tool, other]) x.ws.close();
  }, 60_000);

  it('a session runs as the agent, on resume too; unknown ones start nothing', async () => {
    const s = await run({ agent: 'coding-reviewer' });
    expect(s).toMatchObject({ agent: 'coding-reviewer', model: 'sonnet', status: 'done' });
    // TASK-744: the parts of the report travel with the session
    expect(s).toMatchObject({ summary: 'bitti', report: { summary: 'bitti' } });
    const first = calls().at(-1)!;
    expect(after(first, '--agent')).toBe('coding-reviewer');
    expect(first.filter((a) => a === '--model')).toHaveLength(1);
    expect(JSON.parse(after(first, '--settings')!)).toMatchObject({
      disableSkillShellExecution: true,
    });
    const n = calls().length;
    page.send({ type: 'send', sessionId: s.id, prompt: 'devam' });
    await until(() => calls().length === n + 1);
    expect(after(calls().at(-1)!, '--resume')).toBe(s.id);
    expect(after(calls().at(-1)!, '--agent')).toBe('coding-reviewer');
    await until(() => sessions(page).find((x) => x.id === s.id)!.status === 'done');

    const known = sessions(page).length;
    const errors = page.errors().length;
    for (const cmd of [
      { island: 'coding', agent: 'coding-yok' },
      { island: 'qa', agent: 'coding-reviewer' },
      { island: 'coding', agent: '--dangerously-skip-permissions' },
      { island: 'coding', agent: ['coding-reviewer'] },
    ])
      page.send({ type: 'start', prompt: 'x', ...cmd });
    await until(() => page.errors().length === errors + 4);
    const plain = await run({});
    expect(plain.agent).toBe('default');
    expect(calls().at(-1)).not.toContain('--agent');
    expect(sessions(page)).toHaveLength(known + 1);
    expect(calls()).toHaveLength(n + 2);
  }, 60_000);

  it('a session that changes a definition ends as an error, its own island and dirty files included', async () => {
    // the studio's file is not committed: `git status` alone would not see this
    const own = await run({ prompt: `plant ${FILE}` });
    expect(own).toMatchObject({ status: 'error', reason: `out-of-bounds write: ${FILE}` });
    const added = 'src/.claude-note.md';
    expect((await run({ prompt: `plant ${added}` })).status).toBe('done');
    const planted = 'fleet/islands/coding/.claude/agents/coding-planted.md';
    expect((await run({ prompt: `plant ${planted}` })).reason).toContain(planted);
    // not in the studio's form: no session runs as it
    const errors = page.errors().length;
    page.send({ type: 'start', island: 'coding', prompt: 'x', agent: 'coding-planted' });
    await until(() => page.errors().length > errors);
    expect(page.errors().at(-1)).toContain('kullanılamaz');
  }, 60_000);
});
