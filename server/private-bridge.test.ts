/**
 * TASK-737 end to end: the real bridge on a temporary copy of the repo's `fleet/`, with a fake
 * `claude`. PATH holds the fake and the system directories only, so the real binary cannot be reached.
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
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FleetBrand, FleetEvent, FleetSession } from '../src/fleet/protocol.ts';
import { auth, keyIn, protocols } from './fixtures/bridge-key.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
type Snapshot = Extract<FleetEvent, { type: 'snapshot' }>;

let dir = '';
let repo = '';
let port = 0;
let log = '';
let bridge: ChildProcess | undefined;
let ws: WebSocket;
let events: FleetEvent[] = [];

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
async function boot(env: Record<string, string> = {}): Promise<string> {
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
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  events = [];
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
    origin: PAGE,
  });
  ws.on('message', (d) => events.push(JSON.parse(d.toString()) as FleetEvent));
  await until(() => events.length > 0);
  return log;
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
/** `fetch` may not set `Origin`. */
const http = (
  method: string,
  path: string,
  body?: unknown,
  origin = PAGE,
): Promise<{ status: number; body: { brands: FleetBrand[]; brand: FleetBrand; error: string } }> =>
  new Promise((ok, no) => {
    const r = request(
      { host: '127.0.0.1', port, method, path, headers: { origin, ...auth(keyIn(log)) } },
      (res) => {
        let text = '';
        res.on('data', (d: Buffer) => (text += d.toString()));
        res.on('end', () =>
          ok({ status: res.statusCode!, body: JSON.parse(text || '{}') as never }),
        );
      },
    );
    r.on('error', no);
    if (body === undefined) return void r.end();
    // cut inside the first letter of two bytes, as a long body is on its way
    const bytes = Buffer.from(JSON.stringify(body));
    const cut = bytes.findIndex((b) => b > 127) + 1;
    if (!cut) return void r.end(bytes);
    r.write(bytes.subarray(0, cut));
    setTimeout(() => r.end(bytes.subarray(cut)), 50);
  });
const sessions = (): FleetSession[] => {
  const by = new Map<string, FleetSession>();
  for (const e of events)
    for (const s of e.type === 'snapshot' ? e.sessions : e.type === 'session' ? [e.session] : [])
      by.set(s.id, s);
  return [...by.values()];
};
async function run(
  prompt: string,
  meanwhile?: () => Promise<unknown>,
  island = 'coding',
): Promise<FleetSession> {
  const known = new Set(sessions().map((s) => s.id));
  const fresh = (): FleetSession | undefined => sessions().find((s) => !known.has(s.id));
  ws.send(JSON.stringify({ type: 'start', island, prompt }));
  if (meanwhile) {
    await until(() => calls().includes(`\n${prompt}\n`));
    await meanwhile();
    writeFileSync(join(dir, 'go'), '');
  }
  await until(() => fresh()?.endedAt !== undefined);
  await new Promise((r) => setTimeout(r, 400));
  rmSync(join(dir, 'go'), { force: true });
  return fresh()!;
}
const calls = (): string =>
  existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8') : '';

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-private-bridge-')));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      // never the user's own: neither the runs nor a project list that was not moved yet
      filter: (f) =>
        !f.startsWith(join(ROOT, 'fleet/runs/')) && f !== join(ROOT, 'fleet/projects.json'),
    });
  cpSync(join(ROOT, 'package.json'), join(repo, 'package.json'));
  cpSync(join(ROOT, '.gitignore'), join(repo, '.gitignore'));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  writeFileSync(join(repo, '.git-exclude'), 'node_modules\n');
  const git = (...a: string[]): void =>
    void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], {
      cwd: repo,
      stdio: 'ignore',
    });
  git('init', '-q');
  git('config', 'core.excludesFile', join(repo, '.git-exclude'));
  git('add', '-A');
  git('commit', '-qm', 'x');
  mkdirSync(join(dir, 'work'));
  const old = [{ id: 'ornek-site', name: 'Örnek Site', dir: join(dir, 'work'), createdAt: 1 }];
  writeFileSync(join(repo, 'fleet/projects.json'), JSON.stringify({ projects: old }));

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
{ echo; printf '%s\\n' "$@"; echo "--end--"; } >> "${join(dir, 'calls')}"
case "$2" in
  slow*) while [ ! -e "${join(dir, 'go')}" ]; do sleep 0.05; done;;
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

describe('bridge with the private home', () => {
  it('a bridge with its own directory leaves the old file alone', async () => {
    await boot({ FLEET_PRIVATE_DIR: join(dir, 'other') });
    expect((events[0] as Snapshot).projects).toEqual([]);
    expect(existsSync(join(repo, 'fleet/projects.json'))).toBe(true);
    expect(existsSync(join(repo, 'fleet-private/projects.json'))).toBe(false);
    await down();
  }, 60_000);

  it('the first start moves the projects, the second has nothing to do', async () => {
    expect(await boot()).toContain('1 projects moved');
    expect((events[0] as Snapshot).projects?.map((p) => p.id)).toEqual(['ornek-site']);
    expect((events[0] as Snapshot).brands).toEqual([]);
    expect(existsSync(join(repo, 'fleet/projects.json'))).toBe(false);
    await down();
    expect(await boot()).not.toContain('moved');
    expect((events[0] as Snapshot).projects?.map((p) => p.id)).toEqual(['ornek-site']);
  }, 60_000);

  it('creates, edits and removes brands for a page on this machine only', async () => {
    expect((await http('POST', '/api/brands', { name: 'x' }, 'https://example.com')).status).toBe(
      403,
    );
    const made = await http('POST', '/api/brands', {
      name: 'Örnek Kahve',
      projects: ['ornek-site'],
    });
    expect(made).toMatchObject({
      status: 201,
      body: { brand: { id: 'ornek-kahve', name: 'Örnek Kahve' } },
    });
    expect(await http('PATCH', '/api/brands/ornek-kahve', { note: 'not' })).toMatchObject({
      status: 200,
      body: { brands: [{ note: 'not', projects: ['ornek-site'] }] },
    });
    expect((await http('PATCH', '/api/brands/yok', {})).status).toBe(404);
    expect((await http('POST', '/api/brands', { name: 'Örnek Kahve' })).status).toBe(400);
    await until(() => events.filter((e) => e.type === 'brands').length === 2);
    // a project that goes leaves its brand first
    expect((await http('DELETE', '/api/projects/ornek-site')).status).toBe(200);
    expect((await http('GET', '/api/brands')).body.brands[0].projects).toEqual([]);
    expect((await http('DELETE', '/api/brands/ornek-kahve')).body.brands).toEqual([]);
    expect((await http('DELETE', '/api/brands/ornek-kahve')).status).toBe(404);
  }, 60_000);

  it('a session is denied the directory; a write there ends it as an error, the bridge’s own does not', async () => {
    // HQ may write below `fleet/`: git would not report this one, nor would its limits
    const bad = await run('plant fleet-private/brands.json', undefined, 'hq');
    expect(bad).toMatchObject({ status: 'error', reason: 'out-of-bounds write: fleet-private/' });
    const argv = calls().split('\n');
    const settings = JSON.parse(argv[argv.indexOf('--settings') + 1]) as {
      permissions: { deny: string[] };
    };
    const home = join(repo, 'fleet-private');
    expect(settings.permissions.deny).toEqual([
      `Read(/${home}/**)`,
      `Edit(/${home}/**)`,
      `Edit(/${repo}/fleet/runs/**)`,
    ]);

    // the planted line made the file unreadable: it is shown as empty and not written over
    expect((await http('POST', '/api/brands', { name: 'x' })).body.error).toContain('dokunulmadı');
    rmSync(join(home, 'brands.json'));

    const ok = await run('slow 1', async () => {
      expect((await http('POST', '/api/brands', { name: 'Deneme Berber' })).status).toBe(201);
    });
    expect(ok.status).toBe('done');
    expect((await run('iş')).status).toBe('done');
  }, 60_000);

  it('an island whose addDirs open the directory does not start', async () => {
    const file = join(repo, 'fleet/islands/research/island.json');
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(text) as object), addDirs: ['.'] }));
    ws.send(JSON.stringify({ type: 'start', island: 'research', prompt: 'açık' }));
    await until(() => events.some((e) => e.type === 'error' && e.message.includes('addDirs')));
    expect(calls()).not.toContain('açık');
    writeFileSync(file, text);
  }, 60_000);
});
