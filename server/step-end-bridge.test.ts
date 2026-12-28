/**
 * TASK-764 end to end: where a step of a plan ends. The real bridge on a temporary copy of the repo, with
 * a fake `claude`; PATH holds the fake and the system directories only.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { ROUTE_RUN_WHY as W } from '../src/content/chat.ts';
import { RUN_CARE } from '../src/content/run-care.ts';
import { applyFleetEvent, emptyFleetState, type FleetState } from '../src/fleet/client.ts';
import type { ChatRoute, FleetEvent, FleetSession, RouteRun } from '../src/fleet/protocol.ts';
import { NUDGE_PROMPT } from './done-gate.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude, type FakeCall, type FakeNext } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
const LONG = RUN_CARE.graceMs + 40_000;

let dir = '';
let repo = '';
let port = 0;
let bridge: ChildProcess | undefined;
let fake: ReturnType<typeof fakeClaude>;
let state: FleetState;
let ws: WebSocket;
let log = '';
let n = 0;

async function until(what: () => boolean, ms = 40_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error(`timed out: ${what.toString()}\n${log}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
async function boot(env: NodeJS.ProcessEnv = {}): Promise<void> {
  log = '';
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '0',
      FLEET_SCHEDULE: '0',
      FLEET_CHAT: '1',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), { origin: PAGE });
  state = emptyFleetState();
  ws.on('message', (d) => applyFleetEvent(state, JSON.parse(d.toString()) as FleetEvent));
  await until(() => state.chat !== undefined && state.chat !== null);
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
const session = (id: string | undefined): FleetSession => state.sessions.get(id!)!;
const flag = (c: FakeCall, f: string): string => c.args[c.args.indexOf(f) + 1];

/** Approves a plan of these islands; `plan`: what its sessions do. */
async function go(islands: string[], plan: FakeNext[]): Promise<() => RouteRun> {
  const id = randomUUID();
  const steps = islands.map((island) => ({ island, task: `${island} işi`, gives: 'Çıktı' }));
  const proposal = { title: `Plan ${++n}`, skip: { why: 'small' }, steps };
  fake.next({ structured: { reply: 'Öneri', proposal }, cost: 0.01 });
  send({ type: 'chat', op: 'new', id, prompt: 'yap' });
  const turn = (): { id: string; route?: ChatRoute } | undefined => state.chatTurns.get(id)?.at(-1);
  await until(() => turn()?.route !== undefined);
  fake.next(plan);
  send({ type: 'chat', op: 'approve', id, turn: turn()!.id, key: turn()!.route!.key });
  const run = (): RouteRun => state.chat!.routes!.find((r) => r.chat === id)!;
  await until(() => run() !== undefined);
  return run;
}
const said = (state: string, text = 'Rapor'): FakeNext => ({
  text: `## Özet\nDurum: ${state}\n${text}`,
  cost: 0.1,
});
/** The program a fake left: its number, and when it last wrote. */
const left = (file: string): { pid: number; at: number } => {
  const [pid, at] = readFileSync(file, 'utf8').split(' ').map(Number);
  return { pid, at };
};
const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-step-end-')));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      filter: (f) =>
        !f.startsWith(join(ROOT, 'fleet/runs/')) && f !== join(ROOT, 'fleet/projects.json'),
    });
  for (const f of ['package.json', '.gitignore']) cpSync(join(ROOT, f), join(repo, f));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  // the bridge compares git states
  const git = (...args: string[]): Buffer =>
    execFileSync('/usr/bin/git', args, { cwd: repo, env: { PATH: '/usr/bin:/bin', HOME: dir } });
  git('init', '-q');
  git('add', '-A', '--', 'fleet', 'server', 'scripts', 'src', 'package.json', '.gitignore');
  const who = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.test'];
  git(...who, 'commit', '-qm', 'ilk');
  fake = fakeClaude(join(dir, 'bin'));
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
  await boot();
}, 90_000);
afterAll(async () => {
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('where a step ends (TASK-764)', () => {
  it('nothing runs in the background, at a low priority and with few test workers', async () => {
    const from = fake.calls().length;
    const run = await go(['marketing'], [said('bitti')]);
    await until(() => run().status === 'done');
    const calls = fake.calls().slice(from);
    expect(calls).toHaveLength(2); // the conversation and the step
    for (const c of calls) {
      expect(c.nice).toBe(RUN_CARE.nice);
      expect(c.env).toMatchObject({
        CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
        CLAUDE_CODE_DISABLE_CRON: '1',
        BASH_DEFAULT_TIMEOUT_MS: String(RUN_CARE.commandMs),
        VITEST_MAX_WORKERS: String(RUN_CARE.testWorkers),
      });
    }
    expect(flag(calls[1], '--settings')).toContain('"Monitor"');
  }, 60_000);

  it('the next step starts when nothing of this one runs, and is not blamed for it', async () => {
    const file = join(dir, 'left-1');
    const own = join(repo, 'fleet/islands/coding/memory');
    const from = fake.calls().length + 1;
    const run = await go(
      ['coding', 'qa'],
      [
        // "it runs in the background, I go on when it is done", and no summary
        { text: 'Testler arka planda.', cost: 0.1, leaves: file, lingers: true },
        { ...said('bitti'), writes: { [join(own, 'geç.md')]: 'x\n' } },
        said('bitti'),
      ],
    );
    await until(() => run().status === 'done', LONG);
    const calls = fake.calls().slice(from);
    expect(calls).toHaveLength(3);
    expect(flag(calls[1], '-p')).toBe(NUDGE_PROMPT);
    const { pid, at } = left(file);
    expect(runs(pid)).toBe(false);
    expect(runs(calls[0].pid)).toBe(false);
    expect(at).toBeLessThan(calls[1].at);
    // said in the log of the step
    const raw = readFileSync(join(dir, 'runs', `${run().steps[0].sessionId}.jsonl`), 'utf8');
    expect(raw).toContain(RUN_CARE.closed(2));
    expect(run().steps.map((s) => s.state)).toEqual(['done', 'done']);
  }, 90_000);

  it('a stopped plan leaves no program behind', async () => {
    const file = join(dir, 'left-2');
    const run = await go(['coding'], [{ leaves: file, hangs: true }]);
    await until(() => existsSync(file));
    expect(runs(left(file).pid)).toBe(true);
    send({ type: 'chat', op: 'route-stop', run: run().id });
    await until(() => run().status === 'stopped');
    await until(() => !runs(left(file).pid));
  }, 60_000);

  it('a step that says it is not finished pauses the plan, also over a restart; go resumes it', async () => {
    const from = fake.calls().length + 1;
    let run = await go(
      ['coding', 'qa'],
      [said('eksik — iki test kırmızı', 'Teslim tamam değil.'), said('bitti'), said('bitti')],
    );
    await until(() => run().status === 'paused');
    const { id } = run();
    const step = run().steps[0].sessionId!;
    expect(run().why).toBe(W.unfinished(1, 'iki test kırmızı'));
    expect(session(step)).toMatchObject({
      status: 'done',
      unfinished: 'iki test kırmızı',
      summary: 'Teslim tamam değil.',
    });
    expect(fake.calls()).toHaveLength(from + 1);
    await down();
    await boot({ VITEST_MAX_WORKERS: '5' });
    run = () => state.chat!.routes!.find((r) => r.id === id)!;
    expect(run()).toMatchObject({ status: 'paused', why: W.unfinished(1, 'iki test kırmızı') });
    send({ type: 'chat', op: 'route-go', run: id });
    await until(() => run().status === 'done');
    const again = fake.calls()[from + 1];
    expect(flag(again, '--resume')).toBe(step);
    expect(flag(again, '-p')).toContain('eksik kaldığını yazdın');
    // the user's own number stays
    expect(again.env.VITEST_MAX_WORKERS).toBe('5');
    expect(session(step).unfinished).toBeUndefined();
  }, 90_000);

  it('a step that does not say it is asked once, then the plan pauses', async () => {
    const from = fake.calls().length + 1;
    const silent = { text: '## Özet\nTestler yeşil değil.', cost: 0.1 };
    const run = await go(['coding', 'qa'], [silent, silent]);
    await until(() => run().status === 'paused');
    expect(run().why).toBe(W.unfinished(1, ''));
    expect(
      fake
        .calls()
        .slice(from)
        .map((c) => flag(c, '-p') === NUDGE_PROMPT),
    ).toEqual([false, true]);
    send({ type: 'chat', op: 'route-stop', run: run().id });
    await until(() => run().status === 'stopped');
    expect(run().steps[0].state).toBe('stopped');
  }, 60_000);

  it('two jobs at once: what one writes in its own island does not end the other', async () => {
    const go = join(dir, 'bin/go');
    fake.next([
      { ...said('bitti'), waits: true },
      { ...said('bitti'), writes: { [join(repo, 'fleet/islands/coding/memory/yeni.md')]: 'x\n' } },
    ]);
    const from = fake.calls().length;
    const island = (name: string): FleetSession | undefined =>
      [...state.sessions.values()].filter((s) => s.island === name).at(-1);
    send({ type: 'start', island: 'qa', prompt: 'denetle' });
    await until(() => fake.calls().length > from);
    send({ type: 'start', island: 'coding', prompt: 'yaz' });
    await until(() => fake.calls().length > from + 1);
    await until(() => island('coding')?.status === 'done');
    cpSync(join(repo, 'package.json'), go);
    await until(() => ['done', 'error'].includes(island('qa')!.status));
    rmSync(go);
    expect(island('qa')).toMatchObject({ status: 'done' });
  }, 60_000);
});
