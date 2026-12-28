/**
 * TASK-752: only the page that was opened from the bridge's link talks to it. The real bridge on a
 * temporary copy of the repo's `fleet/`, with a fake `claude`. PATH holds the fakes and the system
 * directories only, so the real binary cannot be reached. The `claude`, `git` and `ps` there write down
 * the whole environment and argv they were started with.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { connect as dial, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MORNING } from '../src/content/morning.ts';
import { applyFleetEvent, emptyFleetState, type FleetState } from '../src/fleet/client.ts';
import { FLEET_REFUSED, type FleetEvent, type FleetSession } from '../src/fleet/protocol.ts';
import { NUDGE_PROMPT } from './done-gate.ts';
import { auth, keyIn, protocols } from './fixtures/bridge-key.ts';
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
let events: FleetEvent[] = [];
/** Everything the bridge ever sent to a page that had the key. */
let wire = '';
let log = '';

async function until(what: () => boolean, ms = 25_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error(`timed out: ${what.toString()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const quiet = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const setClock = (t: number): void =>
  writeFileSync(join(dir, 'offset'), String(Math.round(t - Date.now())));

const launch = (out: 'pipe' | number = 'pipe'): ChildProcess =>
  spawn(
    process.execPath,
    ['--import', 'tsx', '--import', pathToFileURL(join(dir, 'clock.mjs')).href, 'server/bridge.ts'],
    {
      cwd: repo,
      env: {
        PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
        HOME: dir,
        TZ: 'Europe/Istanbul',
        FLEET_RUNS_DIR: join(dir, 'runs'),
        FLEET_PORT: String(port),
        FLEET_TERMINAL: '0',
        FLEET_SCHEDULE: '1',
        FLEET_CHAT: '1',
        FLEET_WEB: '1',
        FLEET_STUDIO: '1',
      },
      stdio: ['ignore', out, 'pipe'],
    },
  );
async function boot(): Promise<void> {
  log = '';
  bridge = launch();
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
}
async function open(): Promise<void> {
  state = emptyFleetState();
  events = [];
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), { origin: PAGE });
  ws.on('message', (d) => {
    wire += d.toString();
    const ev = JSON.parse(d.toString()) as FleetEvent;
    events.push(ev);
    applyFleetEvent(state, ev);
  });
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
const said = (body: string): FakeNext => ({
  text: `## Özet\nDurum: bitti\n${body}`,
  cost: 0.01,
});

/** A client that is not the panel: says its commands as soon as the socket opens. */
async function stranger(
  how: { protocols?: string[]; origin?: string; query?: string },
  cmds: object[] = [],
): Promise<{ got: string[]; code: number }> {
  const got: string[] = [];
  const c = new WebSocket(`ws://127.0.0.1:${port}/ws${how.query ?? ''}`, how.protocols ?? [], {
    ...(how.origin ? { origin: how.origin } : {}),
  });
  c.on('message', (d) => got.push(d.toString()));
  c.on('open', () => cmds.forEach((x) => c.send(JSON.stringify(x))));
  c.on('error', () => {});
  let code = 0;
  c.on('close', (n) => (code = n));
  const stop = Date.now() + 3000;
  while (!code && Date.now() < stop) await quiet(25);
  c.terminate();
  return { got, code };
}
const http = (
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; text: string; allow: string | null }> =>
  fetch(`http://127.0.0.1:${port}${path}`, init).then(async (r) => ({
    status: r.status,
    text: await r.text(),
    allow: r.headers.get('access-control-allow-origin'),
  }));

/** Every start of `name`: environment, then argv. */
const started = (name: string): string[] =>
  readdirSync(join(dir, 'dump'))
    .filter((f) => f.startsWith(`${name}.`))
    .map((f) => readFileSync(join(dir, 'dump', f), 'utf8'));
const files = (at = dir): string[] =>
  readdirSync(at, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(at, e.name)) : e.isFile() ? [join(at, e.name)] : [],
  );
/** Files below the test's own directory (home, repo, runs, private home, dumps) that hold `text`. */
const holding = (text: string): string[] =>
  files().filter((f) => readFileSync(f, 'latin1').includes(text));
async function start(cmd: object, plan: FakeNext | FakeNext[]): Promise<FleetSession> {
  const known = new Set(state.sessions.keys());
  fake.next(plan);
  send({ type: 'start', prompt: 'Afiş', ...cmd });
  const mine = (): FleetSession | undefined =>
    [...state.sessions.values()].find((s) => !known.has(s.id) && !s.parentId);
  await until(() => mine() !== undefined);
  return mine()!;
}
const status = (id: string): string | undefined => state.sessions.get(id)?.status;

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-key-')));
  repo = join(dir, 'repo');
  mkdirSync(join(repo, 'mar-docs'), { recursive: true });
  writeFileSync(join(repo, 'mar-docs/a.md'), 'x');
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      filter: (f) =>
        !f.startsWith(join(ROOT, 'fleet/runs/')) && f !== join(ROOT, 'fleet/projects.json'),
    });
  for (const f of ['package.json', '.gitignore']) cpSync(join(ROOT, f), join(repo, f));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  for (const a of [
    ['init', '-q'],
    ['add', '-A'],
    ['commit', '-qm', 'x'],
  ])
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], {
      cwd: repo,
      stdio: 'ignore',
    });
  fake = fakeClaude(join(dir, 'fake'));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'dump'));
  for (const [name, real] of [
    ['claude', fake.path],
    ['git', '/usr/bin/git'],
    ['ps', '/bin/ps'],
  ]) {
    const file = join(dir, 'bin', name);
    // a file each, there only when whole: two that start at once would mix in one
    writeFileSync(
      file,
      `#!/bin/sh\nT="${join(dir, 'dump')}/.$$"\n{ env; echo '-- argv'; printf '%s\\n' "$@"; } > "$T"\nmv "$T" "${join(dir, 'dump', name)}.$$"\nexec "${real}" "$@"\n`,
    );
    chmodSync(file, 0o755);
  }
  mkdirSync(join(dir, 'site'));
  mkdirSync(join(repo, 'fleet-private'));
  const save = (f: string, v: object): void =>
    writeFileSync(join(repo, 'fleet-private', f), JSON.stringify(v));
  save('projects.json', {
    projects: [{ id: 'site', name: 'Örnek site', dir: join(dir, 'site'), createdAt: 1 }],
  });
  save('brands.json', {
    brands: [{ id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site'], createdAt: 1 }],
  });
  setClock(Date.UTC(2026, 11, 10, 5, 0));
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
  await boot();
}, 60_000);
afterAll(async () => {
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('without the key of this start', () => {
  const START = { type: 'start', island: 'coding', prompt: 'x' };

  it('a socket gets nothing, starts nothing and is closed, whoever opens it', async () => {
    const key = keyIn(log);
    const wrong = 'A'.repeat(key.length);
    for (const how of [
      {},
      { origin: PAGE },
      { origin: PAGE, protocols: ['marisland'] },
      { origin: PAGE, protocols: protocols(wrong) },
      { origin: PAGE, protocols: protocols(`${key}x`) },
      { origin: PAGE, protocols: protocols(key.slice(0, -1) || 'x') },
      // an address is written into logs: there it does not count
      { origin: PAGE, protocols: ['marisland'], query: `?fleet=${key}` },
    ]) {
      const r = await stranger(how, [START, { type: 'chat', op: 'list' }]);
      expect(r, JSON.stringify(how)).toEqual({ got: [], code: FLEET_REFUSED });
    }
    expect(started('claude')).toEqual([]);
  }, 60_000);

  it('no HTTP route answers or does anything, reads included', async () => {
    const key = keyIn(log);
    const body = JSON.stringify({ name: 'Deneme Berber', dir, island: 'coding', prompt: 'x' });
    for (const headers of [{}, auth('A'.repeat(43)), { authorization: key }] as Record<
      string,
      string
    >[])
      for (const [method, path] of [
        ['GET', '/api/sessions'],
        ['GET', '/api/sessions/x/lines'],
        ['GET', '/api/gates'],
        ['GET', '/api/kb/tree'],
        ['GET', '/api/kb/file?path=fleet/CLAUDE.md'],
        ['GET', '/api/kb/search?q=ada'],
        ['GET', '/api/projects'],
        ['GET', '/api/brands'],
        ['GET', `/api/sessions?fleet=${key}`],
        ['GET', '/yok'],
        ['HEAD', '/api/sessions'],
        ['POST', '/api/start'],
        ['POST', '/api/projects'],
        ['POST', '/api/brands'],
        ['POST', '/api/sessions/x/send'],
        ['PATCH', '/api/brands/ornek-kahve'],
        ['DELETE', '/api/brands/ornek-kahve'],
        ['DELETE', '/api/projects/site'],
      ]) {
        const r = await http(path, {
          method,
          headers: { origin: PAGE, ...headers },
          ...(/POST|PATCH/.test(method) ? { body } : {}),
        });
        expect([method, path, r]).toEqual([method, path, { status: 401, text: '', allow: PAGE }]);
      }
    expect(started('claude')).toEqual([]);
    const now = readFileSync(join(repo, 'fleet-private/brands.json'), 'utf8');
    expect(now).toContain('ornek-kahve');
    expect(now).not.toContain('Deneme');
  }, 60_000);

  it('the preflight of a local page lets the header through; the key opens the route', async () => {
    const pre = await fetch(`http://127.0.0.1:${port}/api/brands`, {
      method: 'OPTIONS',
      headers: { origin: PAGE, 'access-control-request-headers': 'authorization,content-type' },
    });
    expect([pre.status, await pre.text()]).toEqual([204, '']);
    const allowed = pre.headers.get('access-control-allow-headers')!.split(/,\s*/);
    expect(allowed).toEqual(expect.arrayContaining(['authorization', 'content-type']));
    const headers = { origin: PAGE, ...auth(keyIn(log)) };
    expect(await http('/api/brands', { headers })).toMatchObject({ status: 200, allow: PAGE });
    // the other checks stay on top of it
    const evil = { ...headers, origin: 'https://evil.example' };
    expect(await http('/api/brands', { headers: evil })).toMatchObject({ status: 403, text: '' });
    const far = await stranger({ protocols: protocols(keyIn(log)), origin: evil.origin });
    expect(far.got).toEqual([]);
    expect(far.code).not.toBe(FLEET_REFUSED);
  });

  it('sockets that do not answer the close are cut, and few of them stay for that long', async () => {
    const all: Socket[] = [];
    let ended = 0;
    for (let i = 0; i < 60; i++) {
      const s = dial(port, '127.0.0.1');
      s.on('error', () => {});
      // reads, and never says anything
      s.on('data', () => {});
      s.on('close', () => ended++);
      s.write(
        `GET /ws HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
      );
      all.push(s);
    }
    await quiet(600);
    expect(ended).toBeGreaterThanOrEqual(40);
    await until(() => ended === 60, 4000);
    all.forEach((s) => s.destroy());
    await open();
    ws.close();
  }, 20_000);

  it('code that an island runs cannot approve its own gate', async () => {
    await open();
    const s = await start({ island: 'marketing' }, [
      { text: '## Özet\nTaslak.\n\n## → design: Bir afiş çiz', cost: 0.01 },
      said('Bitti.'),
    ]);
    await until(() => status(s.id) === 'waiting');
    const gate = [...state.gates.values()].find((g) => g.fromSessionId === s.id)!;
    const cmd = { type: 'gate', gateId: gate.id, allow: true };
    for (const how of [{}, { origin: PAGE }]) await stranger(how, [cmd]);
    await quiet(300);
    expect(state.gates.get(gate.id)!.status).toBe('pending');
    send({ type: 'stop', sessionId: s.id });
    await until(() => status(s.id) === 'stopped');
    ws.close();
  }, 60_000);
});

describe('the key', () => {
  it('reaches no process that the bridge starts, no file, no event; the output has it once', async () => {
    const key = keyIn(log);
    expect(key.length).toBeGreaterThanOrEqual(22);
    await open();
    const ran: Record<string, number> = {};
    const step = async (name: string, act: () => Promise<unknown> | void): Promise<void> => {
      const n = started('claude').length;
      await act();
      await until(() => started('claude').length > n);
      ran[name] = started('claude').length - n;
    };
    const over = (id: string): Promise<void> => until(() => status(id) === 'done');

    send({ type: 'schedule', op: 'morning', on: true, time: '08:30', capUsd: MORNING.capUsd });
    let s!: FleetSession;
    // the session and its title
    await step('session', async () => over((s = await start({ island: 'coding' }, said('a'))).id));
    await until(() => started('claude').some((b) => /--output-format\njson\n/.test(b)));
    await step('project', async () =>
      over((await start({ island: 'coding', project: 'site' }, said('a'))).id),
    );
    await step('resume', async () => {
      send({ type: 'send', sessionId: s.id, prompt: 'Sürdür' });
      await until(() => (state.sessions.get(s.id)?.runs?.length ?? 0) > 1);
      await over(s.id);
    });
    await step('nudge', async () =>
      over((await start({ island: 'coding' }, [{ text: 'özetsiz', turns: 6 }, said('a')])).id),
    );
    await step('gate', async () => {
      const p = await start({ island: 'marketing' }, [
        { text: '## Özet\nTaslak.\n\n## → design: Bir afiş çiz', cost: 0.01 },
        said('Afiş hazır.'),
      ]);
      await until(() => status(p.id) === 'waiting');
      const gate = [...state.gates.values()].find((g) => g.fromSessionId === p.id)!;
      send({ type: 'gate', gateId: gate.id, allow: true });
      await over(p.id);
    });
    await step('web', async () => {
      const uses = [{ tool: 'WebSearch', input: { query: 'menü tasarımı' } }];
      const w = await start({ island: 'research' }, { ...said('a'), uses });
      expect(w.web).toBeDefined();
      await over(w.id);
    });
    const id = randomUUID();
    const turn = (chat: string) => state.chatTurns.get(chat)?.at(-1);
    await step('chat', async () => {
      const steps = [{ island: 'research', task: 'Araştır', gives: 'Not' }];
      const proposal = { title: 'Kış kampanyası', steps };
      fake.next({ structured: { reply: 'Öneri', proposal }, cost: 0.01 });
      send({ type: 'chat', op: 'new', id, prompt: 'yap', brand: 'ornek-kahve' });
      await until(() => turn(id)?.route !== undefined);
    });
    const route = () => state.chat?.routes?.find((r) => r.chat === id);
    await step('route', async () => {
      fake.next(said('Not hazır.'));
      const { id: t, route: r } = turn(id)!;
      send({ type: 'chat', op: 'approve', id, turn: t, key: r!.key });
      await until(() => route()?.status === 'done');
    });
    // a recipe starts no process by itself
    send({ type: 'chat', op: 'recipe-save', run: route()!.id, name: 'Kampanya' });
    await until(() => state.chat?.recipes?.length === 1);
    const copy = randomUUID();
    const before = started('claude').length;
    send({ type: 'chat', op: 'recipe-run', recipe: state.chat!.recipes![0].id, id: copy });
    await until(() => turn(copy) !== undefined);
    expect(started('claude')).toHaveLength(before);
    await step('general chat', async () => {
      const g = randomUUID();
      fake.next({ structured: { reply: 'tamam' }, cost: 0.01 });
      send({ type: 'chat', op: 'new', id: g, prompt: 'merhaba' });
      await until(() => turn(g)?.status === 'done');
    });
    await step('learn', () => send({ type: 'knowledge', op: 'learn', brand: 'ornek-kahve' }));
    await step('schedule', async () => {
      fake.next(said('a'));
      const job = randomUUID();
      const schedule = { id: job, island: 'coding', prompt: 'Rapor', time: '23:00', days: [1] };
      send({ type: 'schedule', op: 'save', schedule });
      send({ type: 'schedule', op: 'run', id: job });
      await until(() =>
        [...state.sessions.values()].some((x) => x.schedule && x.status === 'done'),
      );
    });
    await step('morning', async () => {
      fake.next({ text: 'Günaydın.', cost: 0.01 });
      setClock(Date.UTC(2026, 11, 10, 5, 30, 1));
      await until(() => state.schedules?.morning?.last?.status === 'done');
    });
    await down();

    expect(Object.keys(ran)).toHaveLength(12);
    expect(started('claude').some((b) => b.includes(NUDGE_PROMPT))).toBe(true);
    // the guard's hook ran below the web run and got what that has
    expect(started('claude').some((b) => b.includes('FLEET_WEB_GUARD='))).toBe(true);
    expect(started('git').length).toBeGreaterThan(0);
    // the dumps are what they say: a value of the bridge's own environment is in them
    for (const b of [...started('claude'), ...started('git')]) expect(b).toContain('FLEET_WEB=1');
    expect(holding(key).map((f) => f.slice(dir.length))).toEqual([]);
    expect(wire).not.toContain(key);
    expect(log.split(key)).toHaveLength(2);
    expect(log).toContain(`http://localhost:4173/?bridge=${port}#fleet=${key}`);
  }, 120_000);

  it('is another one after a restart, and the old one is refused', async () => {
    const old = keyIn(log);
    await down();
    // left by a killed bridge, and somebody else's by now: `ps` is asked about it
    writeFileSync(join(dir, 'runs/pids.json'), JSON.stringify([{ pid: process.pid, at: 1 }]));
    await boot();
    expect(keyIn(log)).not.toBe(old);
    await until(() => started('ps').length > 0);
    expect(started('ps')[0]).toContain('FLEET_WEB=1');
    expect([...holding(old), ...holding(keyIn(log))]).toEqual([]);
    expect(await stranger({ origin: PAGE, protocols: protocols(old) })).toEqual({
      got: [],
      code: FLEET_REFUSED,
    });
    expect((await http('/api/sessions', { headers: auth(old) })).status).toBe(401);
  }, 60_000);

  it('pasted into a text goes no further', async () => {
    const key = keyIn(log);
    const text = `Bunu aç: http://localhost:4173/#fleet=${key}`;
    await open();
    const calls = started('claude').length;
    const refusals = (): FleetEvent[] => events.filter((e) => e.type === 'error');
    send({ type: 'start', island: 'coding', prompt: text });
    send({ type: 'chat', op: 'new', id: randomUUID(), prompt: text });
    await until(() => refusals().length === 2);
    expect(refusals().map((e) => (e.type === 'error' ? e.command : ''))).toEqual(['start', 'chat']);
    const r = await http('/api/start', {
      method: 'POST',
      headers: auth(key),
      body: JSON.stringify({ island: 'coding', prompt: text }),
    });
    expect(r.status).toBe(400);
    expect(JSON.stringify(refusals()) + r.text).not.toContain(key);
    expect(started('claude')).toHaveLength(calls);
    expect(holding(key)).toEqual([]);
  }, 30_000);

  it('cannot be fetched with a debugger that another program switches on', async () => {
    bridge!.kill('SIGUSR1');
    await quiet(500);
    expect(log).not.toContain('Debugger listening');
    expect(bridge!.exitCode).toBeNull();
  });

  it('is not written when the output goes into a file: the islands could read that one', async () => {
    await down();
    const file = join(dir, 'bridge.log');
    const fd = openSync(file, 'w');
    bridge = launch(fd);
    closeSync(fd);
    await until(() => readFileSync(file, 'utf8').includes('fleet bridge:'));
    await quiet(200);
    const text = readFileSync(file, 'utf8');
    expect(keyIn(text)).toBe('');
    expect(text).toContain('pnpm bridge');
  }, 30_000);
});
