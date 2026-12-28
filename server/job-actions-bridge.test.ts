/**
 * TASK-745 end to end: "Durdur" on a session that waits at a gate, and the prompt a session record keeps
 * for "Tekrar dene". The real bridge on a temporary copy of the repo's `fleet/`, with a fake `claude`.
 * PATH holds the fakes and the system directories only, so the real binary cannot be reached.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { applyFleetEvent, emptyFleetState, type FleetState } from '../src/fleet/client.ts';
import { PROMPT_KEEP, type FleetGate, type FleetSession } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude, type FakeNext } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';

let dir = '';
let repo = '';
let port = 0;
let bridge: ChildProcess | undefined;
let fake: ReturnType<typeof fakeClaude>;
let ws: WebSocket;
let state: FleetState;
let log = '';

async function until(what: () => boolean, ms = 25_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error(`timed out: ${what.toString()}\n${log}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const quiet = (ms = 900): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function boot(): Promise<void> {
  log = '';
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '0',
      FLEET_SCHEDULE: '1',
      FLEET_CHAT: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  state = emptyFleetState();
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
    origin: PAGE,
  });
  ws.on('message', (d) => applyFleetEvent(state, JSON.parse(d.toString())));
  await until(() => state.ready);
}
async function down(): Promise<void> {
  ws?.close();
  const b = bridge;
  bridge = undefined;
  if (!b || b.exitCode !== null) return;
  const gone = new Promise((ok) => b.once('close', ok));
  b.kill('SIGTERM');
  await gone;
}
const send = (cmd: object): void => ws.send(JSON.stringify(cmd));
const sessions = (): FleetSession[] => [...state.sessions.values()];
const byPrompt = (text: string): FleetSession | undefined =>
  sessions().find((s) => s.prompt === text || s.title === text);
const gatesOf = (id: string): FleetGate[] =>
  [...state.gates.values()].filter((g) => g.fromSessionId === id);
const report = (body: string): FakeNext => ({
  text: `## Özet\nDurum: bitti\n${body}`,
  cost: 0.02,
});
const handoff = (): FakeNext => ({
  text: '## Özet\nTaslak hazır.\n\n## → design: Bir afiş taslağı çiz',
  cost: 0.02,
});
/** A session that ends its run with one hand-off and waits at its gate. */
async function waiting(prompt: string): Promise<FleetSession> {
  fake.next(handoff());
  send({ type: 'start', island: 'marketing', prompt });
  await until(() => byPrompt(prompt)?.status === 'waiting');
  const s = byPrompt(prompt)!;
  expect(gatesOf(s.id).map((g) => g.status)).toEqual(['pending']);
  return s;
}
async function stopsFor(s: FleetSession): Promise<void> {
  const calls = fake.calls().length;
  fake.next(report('BU ÇALIŞMAMALI'));
  send({ type: 'stop', sessionId: s.id });
  await until(() => state.sessions.get(s.id)?.status === 'stopped');
  await quiet();
  expect(gatesOf(s.id).map((g) => g.status)).toEqual(['denied']);
  expect(state.sessions.get(s.id)?.status).toBe('stopped');
  expect(state.sessions.get(s.id)?.reason).toBe('stopped by user');
  expect(state.requests.get(s.requestId)?.status).toBe('stopped');
  expect(fake.calls()).toHaveLength(calls);
  expect(state.refusals.get('stop')).toBeUndefined();
}

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-actions-bridge-')));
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
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
  await boot();
}, 60_000);
afterAll(async () => {
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('"Durdur" at a gate (TASK-745)', () => {
  it('closes the gate as refused and ends the session, without its next turn', async () => {
    await stopsFor(await waiting('Deneme Berber afişi'));
  }, 40_000);

  it('does the same after a bridge restart', async () => {
    const s = await waiting('Örnek Kahve afişi');
    await down();
    await boot();
    expect(state.sessions.get(s.id)?.status).toBe('waiting');
    await stopsFor(state.sessions.get(s.id)!);
  }, 60_000);
});

describe('the prompt on a session record (TASK-745)', () => {
  it('a start the user typed has it, also after a restart; the hand-off child has not', async () => {
    const prompt = 'Deneme Berber için "açılış" <b>metni</b>\nikinci satır';
    fake.next([handoff(), report('Afiş çizildi.'), report('Kapandı.')]);
    send({ type: 'start', island: 'marketing', prompt });
    await until(() => byPrompt(prompt)?.status === 'waiting');
    const root = byPrompt(prompt)!;
    send({ type: 'gate', gateId: gatesOf(root.id)[0].id, allow: true });
    await until(() => state.sessions.get(root.id)?.status === 'done');
    const child = sessions().find((s) => s.parentId === root.id)!;
    expect(child.prompt).toBeUndefined();
    await down();
    await boot();
    expect(state.sessions.get(root.id)?.prompt).toBe(prompt);
  }, 60_000);

  it('up to the limit; a longer one is left out, never cut', async () => {
    const fits = 'a'.repeat(PROMPT_KEEP);
    const long = 'b'.repeat(PROMPT_KEEP + 1);
    fake.next(report('Tamam.'));
    send({ type: 'start', island: 'qa', prompt: fits });
    await until(() => sessions().some((s) => s.island === 'qa' && s.status === 'done'));
    expect(sessions().find((s) => s.island === 'qa')?.prompt).toBe(fits);
    send({ type: 'start', island: 'devops', prompt: long });
    await until(() => sessions().some((s) => s.island === 'devops' && s.status === 'done'));
    expect(sessions().find((s) => s.island === 'devops')).not.toHaveProperty('prompt');
  }, 40_000);

  it('a scheduled start has not', async () => {
    const id = randomUUID();
    fake.next(report('Tamam.'));
    send({
      type: 'schedule',
      op: 'save',
      schedule: {
        id,
        island: 'research',
        prompt: 'Haftalık bakış',
        time: '03:00',
        days: [0, 1, 2, 3, 4, 5, 6],
      },
    });
    send({ type: 'schedule', op: 'run', id });
    const mine = (): FleetSession | undefined => sessions().find((s) => s.schedule?.id === id);
    await until(() => mine()?.status === 'done');
    expect(mine()).not.toHaveProperty('prompt');
  }, 40_000);

  it('a route step has not', async () => {
    const id = randomUUID();
    const steps = [{ island: 'research', task: 'Araştır', gives: 'Çıktı' }];
    fake.next({
      structured: { reply: 'Öneri', proposal: { title: 'Kış işi', steps } },
      cost: 0.01,
    });
    send({ type: 'chat', op: 'new', id, prompt: 'yap' });
    const turn = () => state.chatTurns.get(id)?.at(-1);
    await until(() => turn()?.route !== undefined);
    fake.next(report('Bulgu.'));
    send({ type: 'chat', op: 'approve', id, turn: turn()!.id, key: turn()!.route!.key });
    const run = () => state.chat?.routes?.find((r) => r.chat === id);
    await until(() => run()?.status === 'done');
    const mine = sessions().filter((s) => s.requestId === run()!.id);
    expect(mine.length).toBeGreaterThan(0);
    for (const s of mine) expect(s).not.toHaveProperty('prompt');
  }, 40_000);
});
