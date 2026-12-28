/**
 * What the review of TASK-748 broke, end to end: the real bridge on a temporary copy of the repo's
 * `fleet/`, with a fake `claude`. PATH holds the fakes and the system directories only, so the real binary
 * cannot be reached. The `git` there waits as long as the file `hold` is beside it.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { applyFleetEvent, emptyFleetState, type FleetState } from '../src/fleet/client.ts';
import type { FleetSession } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude, type FakeNext } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];

let dir = '';
let repo = '';
let port = 0;
let bridge: ChildProcess | undefined;
let fake: ReturnType<typeof fakeClaude>;
let ws: WebSocket;
let state: FleetState;
let log = '';

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error(`timed out: ${what.toString()}\n${log}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const quiet = (ms = 900): Promise<void> => new Promise((r) => setTimeout(r, ms));
const launch = (): ChildProcess =>
  spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '0',
      FLEET_SCHEDULE: '0',
      FLEET_CHAT: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
async function boot(): Promise<void> {
  log = '';
  bridge = launch();
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  state = emptyFleetState();
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
    origin: 'http://localhost:5173',
  });
  ws.on('message', (d) => applyFleetEvent(state, JSON.parse(d.toString())));
  await until(() => state.ready);
}
async function down(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  const b = bridge;
  bridge = undefined;
  if (b && b.exitCode === null) {
    const gone = new Promise((ok) => b.once('close', ok));
    b.kill(signal);
    await gone;
  }
  ws?.close();
}
const send = (cmd: object): void => ws.send(JSON.stringify(cmd));
const report = (body: string): FakeNext => ({
  text: `## Özet\nDurum: bitti\n${body}`,
  cost: 0.02,
});
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const now = (s: FleetSession): FleetSession => state.sessions.get(s.id)!;
/** Starts a session and returns its record as soon as it is there. */
async function start(prompt: string, next: FakeNext | FakeNext[]): Promise<FleetSession> {
  const known = new Set(state.sessions.keys());
  fake.next(next);
  send({ type: 'start', island: 'marketing', prompt });
  const mine = (): FleetSession | undefined =>
    [...state.sessions.values()].find((s) => !known.has(s.id) && !s.parentId);
  await until(() => mine() !== undefined);
  return mine()!;
}
const switchFile = (name: string, on: boolean): void =>
  on ? writeFileSync(join(dir, 'bin', name), '') : rmSync(join(dir, 'bin', name), { force: true });

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-hardening-')));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      filter: (f) =>
        !f.startsWith(join(ROOT, 'fleet/runs/')) && f !== join(ROOT, 'fleet/projects.json'),
    });
  cpSync(join(ROOT, 'package.json'), join(repo, 'package.json'));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  fake = fakeClaude(join(dir, 'bin'));
  const git = join(dir, 'bin', 'git');
  writeFileSync(
    git,
    `#!/bin/sh\nwhile [ -f "${dir}/bin/hold" ]; do sleep 0.05; done\nexec /usr/bin/git "$@"\n`,
  );
  chmodSync(git, 0o755);
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
}, 60_000);
beforeEach(async () => {
  if (!bridge) await boot();
}, 30_000);
afterAll(async () => {
  switchFile('hold', false);
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('a bridge that goes down', () => {
  it('starts nothing any more: a parent is not resumed because its child was ended', async () => {
    const s = await start('Afiş', [
      { text: '## Özet\nTaslak.\n\n## → design: Bir afiş çiz', cost: 0.01 },
      { hangs: true, cost: 0.01 },
      report('BU ÇALIŞMAMALI'),
    ]);
    await until(() => now(s).status === 'waiting');
    const gate = [...state.gates.values()].find((g) => g.fromSessionId === s.id)!;
    const calls = fake.calls().length;
    send({ type: 'gate', gateId: gate.id, allow: true });
    await until(() => fake.calls().length === calls + 1);
    await down();
    await quiet();
    expect(fake.calls()).toHaveLength(calls + 1);
  }, 60_000);

  it('takes a session with it that does not listen', async () => {
    const calls = fake.calls().length;
    await start('Metin', { deaf: true, survives: true });
    await until(() => fake.calls().length > calls);
    const { pid } = fake.calls().at(-1)!;
    await quiet(300);
    await down();
    expect(alive(pid)).toBe(false);
  }, 60_000);

  it('killed: the next one ends what it left behind, and nobody else’s process', async () => {
    const other = spawn('/bin/sleep', ['60']);
    const calls = fake.calls().length;
    await start('Slogan', { deaf: true, survives: true });
    await until(() => fake.calls().length > calls);
    const { pid } = fake.calls().at(-1)!;
    await quiet(300);
    await down('SIGKILL');
    expect(alive(pid)).toBe(true);
    const file = join(dir, 'runs/pids.json');
    const left = JSON.parse(readFileSync(file, 'utf8')) as object[];
    // a number that was given to somebody else since
    writeFileSync(file, JSON.stringify([...left, { pid: other.pid, at: Date.now() - 3_600_000 }]));
    await boot();
    expect(alive(pid)).toBe(false);
    expect(alive(other.pid!)).toBe(true);
    other.kill();
  }, 60_000);
});

describe('a second bridge', () => {
  it('that finds the port taken changes nothing on disk', async () => {
    const calls = fake.calls().length;
    const s = await start('Broşür', { hangs: true });
    await until(() => fake.calls().length > calls && now(s).status === 'running');
    const file = join(dir, 'runs/index.json');
    await until(() => readFileSync(file, 'utf8').includes('"running"'));
    const before = readFileSync(file, 'utf8');
    const second = launch();
    await new Promise((ok) => second.once('close', ok));
    expect(readFileSync(file, 'utf8')).toBe(before);
    send({ type: 'stop', sessionId: s.id });
    await until(() => now(s).status === 'stopped');
  }, 40_000);
});

describe('a damaged index.json', () => {
  it('is kept beside the new one: the bridge writes over it at once', async () => {
    await down();
    const runs = join(dir, 'runs');
    const half = '{"sessions":[{"id":"a","title":"Örnek Kahve"';
    writeFileSync(join(runs, 'index.json'), half);
    await boot();
    const kept = readdirSync(runs).filter((f) => f.startsWith('index.json.unreadable-'));
    expect(kept.map((f) => readFileSync(join(runs, f), 'utf8'))).toEqual([half]);
    expect(log).toContain('index.json');
    await down();
    await boot();
    expect(readdirSync(runs).filter((f) => f.startsWith('index.json.'))).toEqual(kept);
  }, 60_000);
});

describe('a session', () => {
  it('stopped after its process has gone and before its result is settled is stopped', async () => {
    const calls = fake.calls().length;
    const s = await start('Broşür', { ...report('Bitti.'), waits: true });
    await until(() => fake.calls().length > calls && now(s).status === 'running');
    const { pid } = fake.calls().at(-1)!;
    switchFile('hold', true);
    switchFile('go', true);
    await until(() => !alive(pid));
    await quiet(300);
    send({ type: 'stop', sessionId: s.id });
    await quiet(300);
    switchFile('hold', false);
    switchFile('go', false);
    await until(() => now(s).status === 'stopped', 4000);
    expect(state.requests.get(s.requestId)?.status).toBe('stopped');
  }, 40_000);

  it('is named in the refusal of a send and a stop', async () => {
    send({ type: 'stop', sessionId: 'yok-1' });
    send({ type: 'send', sessionId: 'yok-2', prompt: 'devam' });
    await until(() => state.refusals.has('stop:yok-1') && state.refusals.has('send:yok-2'));
  }, 20_000);

  it('gets a prompt that begins like a flag as text', async () => {
    const calls = fake.calls().length;
    const s = await start('--model=opus', report('Bitti.'));
    await until(() => now(s).status === 'done');
    const list = await start('- logo\n- renk', report('Bitti.'));
    await until(() => now(list).status === 'done');
    send({ type: 'send', sessionId: list.id, prompt: '-p' });
    await until(() => fake.calls().length === calls + 3);
    const said = fake.calls().slice(calls);
    expect(said.map((c) => c.args[1].trim())).toEqual(['--model=opus', '- logo\n- renk', '-p']);
    for (const c of said) expect(c.args[1]).not.toMatch(/^-/);
  }, 40_000);

  it('whose prompt the system does not take ends as an error, first or later', async () => {
    const s = await start('Afiş\0', report('Bitti.'));
    await until(() => now(s).status === 'error', 4000);
    expect(now(s).reason).not.toContain('Afiş');
    const ok = await start('Katalog', report('Bitti.'));
    await until(() => now(ok).status === 'done');
    send({ type: 'send', sessionId: ok.id, prompt: 'x\0' });
    await until(() => now(ok).status === 'error', 4000);
    // the request follows in an event of its own
    await until(() => state.requests.get(ok.requestId)?.status === 'error', 4000);
  }, 40_000);
});
