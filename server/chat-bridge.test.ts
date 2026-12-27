/**
 * TASK-739 end to end: the real bridge on a temporary copy of the repo's `fleet/`, with a fake `claude`.
 * PATH holds the fake and the system directories only, so the real binary cannot be reached.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { BRAND } from '../src/content/brand.ts';
import { CHAT } from '../src/content/chat.ts';
import type { ChatTurn, FleetEvent } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
type Snapshot = Extract<FleetEvent, { type: 'snapshot' }>;
interface Peer {
  ws: WebSocket;
  events: FleetEvent[];
  send(cmd: object): void;
}

let dir = '';
let repo = '';
let port = 0;
let bridge: ChildProcess | undefined;
let fake: ReturnType<typeof fakeClaude>;
let page: Peer;
let log = '';
const home = (): string => join(repo, 'fleet-private');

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
  return { ws, events, send: (cmd) => ws.send(JSON.stringify({ type: 'chat', ...cmd })) };
}
async function boot(env: Record<string, string> = { FLEET_CHAT: '1' }): Promise<void> {
  log = '';
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '1',
      FLEET_SCHEDULE: '0',
      CLAUDE_CODE_ENTRYPOINT: 'cli',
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
const snap = (p: Peer): Snapshot => p.events[0] as Snapshot;
const last = (id: string): ChatTurn | undefined =>
  page.events
    .flatMap((e) => (e.type === 'chat' && e.chat.id === id && e.turn ? [e.turn] : []))
    .at(-1);
const refusal = async (p: Peer, cmd: object): Promise<string> => {
  const from = p.events.length;
  let got: string | undefined;
  p.send(cmd);
  await until(() => {
    for (const e of p.events.slice(from))
      if (e.type === 'error' && e.command === 'chat') got = e.message;
    return got !== undefined;
  });
  return got!;
};

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-chat-bridge-')));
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

  // the repo itself is a registered project: its directory contains the private home
  mkdirSync(join(dir, 'site'));
  // there before the bridge: it watches this directory from its start
  mkdirSync(join(dir, '.claude/projects/x'), { recursive: true });
  mkdirSync(home());
  const at = { createdAt: 1 };
  writeFileSync(
    join(home(), 'projects.json'),
    JSON.stringify({
      projects: [
        { id: 'site', name: 'Örnek site', dir: join(dir, 'site'), ...at },
        { id: 'ada', name: 'Ada', dir: repo, ...at },
      ],
    }),
  );
  writeFileSync(
    join(home(), 'brands.json'),
    JSON.stringify({
      brands: [
        { id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site', 'ada'], ...at },
        { id: 'deneme-berber', name: 'Deneme Berber', projects: [], ...at },
      ],
    }),
  );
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

describe('chat over the bridge (TASK-739)', () => {
  it('is off by itself: the snapshot says so and nothing starts', async () => {
    await boot({});
    expect(snap(page).chat).toEqual({ enabled: false, chats: [] });
    const cmd = { op: 'new', id: randomUUID(), prompt: 'a' };
    expect(await refusal(page, cmd)).toBe(CHAT.why.off);
    expect(existsSync(join(home(), 'chats'))).toBe(false);
    expect(fake.calls()).toEqual([]);
    await down();
  }, 60_000);

  it('answers a page; the job side of the bridge never hears of it', async () => {
    await boot();
    expect(snap(page).chat).toEqual({ enabled: true, chats: [], recipes: [] });
    const id = randomUUID();
    const proposal = {
      title: 'Yazı',
      steps: [{ island: 'marketing', task: 'Yaz', gives: 'Metin' }],
    };
    fake.next({ structured: { reply: 'Merhaba', proposal }, cost: 0.02 });
    page.send({ op: 'new', id, brand: 'ornek-kahve', prompt: 'çok gizli soru' });
    await until(() => last(id)?.status === 'done');
    expect(last(id)).toMatchObject({ reply: 'Merhaba', costUsd: 0.02 });

    // TASK-740: checked by the bridge, with the islands of its own repo
    expect(last(id)!.route).toMatchObject({
      brand: 'ornek-kahve',
      steps: [{ island: 'research' }, { island: 'marketing', task: 'Yaz' }],
      research: { state: 'added' },
      estimate: { samples: 0 },
      key: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    });
    expect(JSON.stringify(page.events)).not.toContain('proposal');

    const [call] = fake.calls();
    expect(call.input).toMatch(/<rota>[^]*- marketing \(Pazarlama\)/);
    expect(call.input).not.toContain('- hq ');
    expect(call.cwd).toBe(join(home(), 'brands/ornek-kahve'));
    const dirs = call.args.filter((_, i) => call.args[i - 1] === '--add-dir');
    expect(dirs).toEqual([join(dir, 'site')]);
    const chat = page.events.find((e) => e.type === 'chat');
    expect(chat).toMatchObject({ chat: { closed: [{ project: 'ada', why: 'private' }] } });
    expect(call.env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();

    // Claude's own transcript, even one that looks like a terminal's: still not a session
    const session = call.args[call.args.indexOf('--session-id') + 1];
    const other = randomUUID();
    const folder = join(dir, '.claude/projects/x');
    for (const s of [session, other])
      writeFileSync(
        join(folder, `${s}.jsonl`),
        `${JSON.stringify({ type: 'user', sessionId: s, entrypoint: 'cli', cwd: join(dir, 'site'), timestamp: new Date().toISOString(), message: { role: 'user', content: 'selam' } })}\n`,
      );
    await until(() => page.events.some((e) => e.type === 'session' && e.session.id === other));
    const kinds = new Set(page.events.map((e) => e.type));
    for (const k of ['request', 'line', 'gate'] as const) expect(kinds).not.toContain(k);
    expect(page.events.some((e) => e.type === 'session' && e.session.source !== 'terminal')).toBe(
      false,
    );
    expect(JSON.stringify(page.events)).not.toContain(session);
    const runs = readdirSync(join(dir, 'runs')).map((f) =>
      readFileSync(join(dir, 'runs', f), 'utf8'),
    );
    expect(runs.join('')).not.toMatch(/gizli|Merhaba/);
    expect(log).not.toMatch(/gizli|kahve|Kahve/);
  }, 60_000);

  it('only for a page of this machine, with today’s limits on a message', async () => {
    await expect(
      new Promise((ok, no) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://example.com' });
        ws.on('open', ok).on('error', no);
      }),
    ).rejects.toThrow('401');
    const tool = await connect();
    expect(snap(tool).chat).toEqual({ enabled: true, chats: [] });
    expect(await refusal(tool, { op: 'list' })).toBe(CHAT.why.page);
    tool.ws.close();
    const prompt = 'x'.repeat(CHAT.limits.prompt + 1);
    expect(await refusal(page, { op: 'new', id: randomUUID(), prompt })).toBe(
      CHAT.why.long(CHAT.limits.prompt),
    );
    const big = await connect(PAGE);
    const closed = new Promise((ok) => big.ws.once('close', ok));
    big.send({ op: 'new', id: randomUUID(), prompt: 'x'.repeat(1_100_000) });
    await closed;
    expect(fake.calls()).toHaveLength(1);
  }, 60_000);

  it('a bridge that was killed: interrupted, not started again, continued when asked', async () => {
    const id = snap(await connect(PAGE)).chat!.chats[0].id;
    fake.next({ hangs: true });
    page.send({ op: 'send', id, prompt: 'yarım kalacak' });
    await until(() => fake.calls().length === 2);
    await down('SIGKILL');
    // it may have died while it wrote: here it always did
    writeFileSync(join(home(), `chats/${id}.json.4711.tmp`), '{"id":');
    await boot();
    expect(snap(page).chat!.chats).toMatchObject([
      { id, status: 'interrupted', turns: 2, costUsd: 0.02, costOpen: true },
    ]);
    page.send({ op: 'open', id });
    await until(() => page.events.some((e) => e.type === 'chat-turns'));
    expect(fake.calls()).toHaveLength(2);
    fake.next({ structured: { reply: 'Devam' }, cost: 0.05 });
    page.send({ op: 'send', id, prompt: 'sürdür' });
    await until(() => last(id)?.status === 'done');
    expect(fake.calls()[2].args).toContain('--resume');
    page.send({ op: 'remove', id });
    await until(() => page.events.some((e) => e.type === 'chat-gone'));
    expect(readdirSync(join(home(), 'chats'))).toEqual([]);
  }, 60_000);

  it('the general agent is given the card of every brand, a brand agent none', async () => {
    const before = fake.calls().length;
    const id = randomUUID();
    page.send({ op: 'new', id, prompt: 'hangi markalar var' });
    await until(() => last(id)?.status === 'done');
    const other = randomUUID();
    page.send({ op: 'new', id: other, brand: 'ornek-kahve', prompt: 'selam' });
    await until(() => last(other)?.status === 'done');
    const [general, own] = fake.calls().slice(before);
    expect(general.cwd).toBe(join(home(), 'general'));
    for (const name of ['Örnek Kahve', 'Deneme Berber'])
      expect(general.input).toContain(`# ${name}\n${BRAND.card.none}`);
    expect(own.input).not.toContain('Deneme Berber');
  }, 60_000);
});
