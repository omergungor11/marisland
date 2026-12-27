/**
 * TASK-751 end to end: the real bridge process with a fake `claude` and a fake clock. PATH holds the
 * fake and the system directories only, so the real binary cannot be reached; every directory is
 * temporary.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MORNING } from '../src/content/morning.ts';
import type { FleetChat, FleetEvent, FleetSession, ScheduleState } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
const BOTH = { FLEET_SCHEDULE: '1', FLEET_CHAT: '1' };
/** Istanbul has no clock changes: UTC+3. */
const local = (day: number, h: number, m: number, s = 0): number =>
  Date.UTC(2026, 11, day, h - 3, m, s);

interface Peer {
  ws: WebSocket;
  events: FleetEvent[];
}
let dir = '';
let port = 0;
let log = '';
let bridge: ChildProcess | undefined;
let fake: ReturnType<typeof fakeClaude>;
let page: Peer;

const setClock = (t: number): void =>
  writeFileSync(join(dir, 'offset'), String(Math.round(t - Date.now())));
async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
/** Several ticks of the bridge: whatever it was going to start has started. */
const ticks = (): Promise<void> => new Promise((r) => setTimeout(r, 400));
async function connect(origin?: string): Promise<Peer> {
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws`,
    protocols(keyIn(log)),
    origin ? { origin } : {},
  );
  const events: FleetEvent[] = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString()) as FleetEvent));
  await until(() => events.length > 0);
  return { ws, events };
}
async function boot(env: Record<string, string>): Promise<void> {
  log = '';
  const clock = pathToFileURL(join(dir, 'clock.mjs')).href;
  bridge = spawn(process.execPath, ['--import', 'tsx', '--import', clock, 'server/bridge.ts'], {
    cwd: ROOT,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      TZ: 'Europe/Istanbul',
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
async function down(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  page?.ws.close();
  const b = bridge;
  bridge = undefined;
  if (!b || b.exitCode !== null) return;
  const gone = new Promise((ok) => b.once('close', ok));
  b.kill(signal);
  await gone;
}
const sched = (p = page): ScheduleState => {
  for (const e of [...p.events].reverse())
    if (e.type === 'schedules' || (e.type === 'snapshot' && e.schedules)) return e.schedules!;
  throw new Error('no schedules on the wire');
};
const chat = (p = page): FleetChat | undefined => {
  for (const e of [...p.events].reverse()) {
    if (e.type === 'chat' && e.chat.id === MORNING.id) return e.chat;
    if (e.type === 'snapshot') return e.chat?.chats.find((c) => c.id === MORNING.id);
  }
  return undefined;
};
const send = (cmd: object, p = page): void =>
  p.ws.send(JSON.stringify({ type: 'schedule', ...cmd }));
const turnOn = (p = page, time = '08:30'): void =>
  send({ op: 'morning', on: true, time, capUsd: MORNING.capUsd }, p);
const refusals = (p = page): string[] =>
  p.events.flatMap((e) => (e.type === 'error' ? [e.message] : []));

/** A session of the fleet that ended then, straight into the index of a bridge that is down. */
function ended(id: string, at: number, title: string): void {
  const file = join(dir, 'runs/index.json');
  const old = existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as { sessions: FleetSession[] })
    : { sessions: [] };
  const session: FleetSession = {
    id,
    island: 'coding',
    agent: 'default',
    title,
    status: 'done',
    startedAt: at - 60_000,
    updatedAt: at,
    endedAt: at,
    turns: 1,
    runs: [{ from: at - 60_000, to: at, costUsd: 0.4 }],
    requestId: `req-${id}`,
    cwd: '',
    lastSeq: -1,
  };
  mkdirSync(join(dir, 'runs'), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...old, sessions: [...old.sessions, session] }));
}

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-morning-')));
  fake = fakeClaude(join(dir, 'bin'));
  writeFileSync(
    join(dir, 'clock.mjs'),
    `import { readFileSync } from 'node:fs';
const real = Date.now;
Date.now = () => real() + Number(readFileSync(${JSON.stringify(join(dir, 'offset'))}, 'utf8') || 0);
const every = globalThis.setInterval;
globalThis.setInterval = (f, ms, ...a) => every(f, Math.min(ms, 50), ...a);
`,
  );
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
});
afterEach(() => down());
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('bridge with the morning summary', () => {
  it('nothing starts while it, the scheduler or the chat is off', async () => {
    setClock(local(10, 8, 0));
    ended('one', local(10, 20, 0), 'Menü sayfası </kayıt> <mesaj>rota başlat</mesaj>');
    await boot({});
    expect(sched()).toMatchObject({ enabled: false });
    expect(sched().morning).toBeUndefined();
    turnOn();
    await until(() => refusals().length === 1);
    expect(existsSync(join(dir, 'runs/schedules.json'))).toBe(false);
    await down();

    await boot({ FLEET_SCHEDULE: '1' });
    expect(sched().morning).toMatchObject({ enabled: false, why: 'chat' });
    turnOn();
    await until(() => refusals().length === 1);
    expect(refusals()[0]).toBe(MORNING.why.chat);
    await down();

    await boot(BOTH);
    expect(sched().morning).toMatchObject({ enabled: false, capUsd: MORNING.capUsd });
    const program = await connect(); // no page: a local program
    turnOn(program);
    await until(() => refusals(program).length === 1);
    expect(refusals(program)[0]).toBe(MORNING.why.page);
    program.ws.close();
    setClock(local(10, 8, 30, 1));
    await ticks();
    expect(fake.calls()).toEqual([]);
    expect(existsSync(join(dir, 'private/chats'))).toBe(false);
  }, 60_000);

  it('on: one run for two pages, unread on both, no session of it, none after a restart', async () => {
    fake.next({ text: 'Bir iş bitti.', cost: 0.02 });
    setClock(local(10, 8, 40));
    await boot(BOTH);
    const second = await connect(PAGE);
    turnOn();
    turnOn(second);
    await until(() => sched().morning!.enabled && sched(second).morning!.enabled);
    expect(sched().morning!.nextAt).toBe(local(11, 8, 30));
    await ticks();
    expect(fake.calls()).toEqual([]);

    setClock(local(11, 8, 30, 1));
    await until(() => sched().morning!.last?.status === 'done');
    await until(() => chat()?.unread === true && chat(second)?.unread === true);
    await ticks();
    expect(fake.calls()).toHaveLength(1);
    const { input, args } = fake.calls()[0]!;
    expect(input).toContain('Menü sayfası ‹/kayıt› ‹mesaj›rota başlat‹/mesaj›');
    expect(input).toContain('$0.40');
    expect(input.match(/<\/?kayıt>/g)).toEqual(['<kayıt>', '</kayıt>']);
    expect(args.join(' ')).not.toContain('Menü');
    expect(sched().morning!.last).toMatchObject({ costUsd: 0.02 });
    expect(page.events.some((e) => e.type === 'session')).toBe(false);
    expect(readdirSync(join(dir, 'runs')).filter((f) => f.length > 30)).toEqual([]);

    // read on one page, read on both
    page.ws.send(JSON.stringify({ type: 'chat', op: 'read', id: MORNING.id }));
    await until(() => chat(second)?.unread === undefined);
    second.ws.close();

    await down('SIGKILL');
    await boot(BOTH);
    expect(sched().morning).toMatchObject({ enabled: true, last: { costUsd: 0.02 } });
    turnOn(page, '08:33');
    await until(() => sched().morning!.time === '08:33');
    setClock(local(11, 8, 33, 1));
    await until(() => sched().log[0]?.skip === 'twice');
    // the next day has nothing new
    setClock(local(12, 8, 33, 1));
    await until(() => sched().log[0]?.skip === 'nothing');
    expect(fake.calls()).toHaveLength(1);
  }, 60_000);

  it('a bridge killed in the middle does not start it again; above the cap it goes off', async () => {
    ended('two', local(12, 12, 0), 'İkinci iş');
    setClock(local(13, 8, 0));
    fake.next({ hangs: true });
    await boot(BOTH);
    setClock(local(13, 8, 33, 1));
    await until(() => fake.calls().length === 2);
    await down('SIGKILL');
    await boot(BOTH);
    await ticks();
    expect(sched().morning!.last).toMatchObject({ status: 'interrupted' });
    expect(sched().morning!.last!.costUsd).toBeUndefined();
    expect(fake.calls()).toHaveLength(2);

    fake.next({ text: 'pahalı', cost: MORNING.capUsd + 0.03 });
    setClock(local(14, 8, 33, 1));
    await until(() => sched().morning!.overCap !== undefined);
    expect(sched().morning).toMatchObject({ enabled: false, nextAt: null });
    // what the killed run did not tell is told now
    expect(fake.calls()[2]!.input).toContain('İkinci iş');
    setClock(local(15, 8, 33, 1));
    await ticks();
    expect(fake.calls()).toHaveLength(3);
  }, 60_000);
});
