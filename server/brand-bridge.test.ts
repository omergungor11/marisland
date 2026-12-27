/**
 * TASK-738 end to end: the real bridge on a temporary copy of the repo's `fleet/`, with a fake
 * `claude`. PATH holds the fake and the system directories only, so the real binary cannot be reached.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
import type { BrandKnowledge, BrandPreview, FleetEvent } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
const W = BRAND.why;

let dir = '';
let repo = '';
let home = '';
let port = 0;
let log = '';
let bridge: ChildProcess | undefined;
const peers: Peer[] = [];

interface Peer {
  ws: WebSocket;
  events: FleetEvent[];
  send(cmd: object): void;
  errors(): string[];
  known(): BrandKnowledge | undefined;
}
let page: Peer;

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function connect(origin?: string): Promise<Peer> {
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws`,
    protocols(keyIn(log)),
    origin ? { origin } : {},
  );
  const events: FleetEvent[] = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString()) as FleetEvent));
  await until(() => events.length > 0);
  const peer: Peer = {
    ws,
    events,
    send: (cmd) => ws.send(JSON.stringify({ type: 'knowledge', brand: 'ornek-kahve', ...cmd })),
    errors: () => events.flatMap((e) => (e.type === 'error' ? [e.message] : [])),
    known: () => events.flatMap((e) => (e.type === 'knowledge' ? [e.knowledge] : [])).at(-1),
  };
  peers.push(peer);
  return peer;
}
async function boot(env: Record<string, string> = {}): Promise<void> {
  // a test that failed before its end left one
  await down();
  log = '';
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: join(dir, 'user'),
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PRIVATE_DIR: home,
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
  for (const p of peers.splice(0)) p.ws.close();
  const b = bridge;
  bridge = undefined;
  if (!b || b.exitCode !== null) return;
  const gone = new Promise((ok) => b.once('close', ok));
  b.kill('SIGTERM');
  await gone;
}
/** What every `claude` was started with: cwd, argv, stdin. */
const calls = (): { cwd: string; argv: string[]; stdin: string }[] =>
  existsSync(join(dir, 'calls'))
    ? readFileSync(join(dir, 'calls'), 'utf8')
        .split('\n--end--\n')
        .slice(0, -1)
        .map((c) => {
          const [head, stdin] = c.split('\n--stdin--\n');
          const [cwd, ...argv] = head!.split('\n');
          return { cwd: cwd!, argv, stdin: stdin ?? '' };
        })
    : [];
const answer = (output: object, over: object = {}): void =>
  writeFileSync(
    join(dir, 'answer'),
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      total_cost_usd: 0.25,
      structured_output: output,
      ...over,
    }),
  );
const fact = (text: string, source = ''): object => ({ text, source });
const file = (): string => join(home, 'brands/ornek-kahve/BRAND.md');
const preview = async (p: Peer, cmd: object): Promise<BrandPreview> => {
  const seen = p.events.length;
  p.send({ op: 'preview', ...cmd });
  let got: BrandPreview | undefined;
  await until(() => {
    for (const e of p.events.slice(seen)) if (e.type === 'knowledge-preview') got = e.preview;
    return got !== undefined;
  });
  return got!;
};
/** The next refusal after `cmd`. */
const refused = async (p: Peer, cmd: object): Promise<string> => {
  const seen = p.errors().length;
  p.send(cmd);
  await until(() => p.errors().length > seen);
  return p.errors().at(-1)!;
};

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-brand-bridge-')));
  repo = join(dir, 'repo');
  home = join(dir, 'private');
  for (const d of ['repo', 'bin', 'user', 'site', 'other', 'private/brands/deneme-berber'])
    mkdirSync(join(dir, d), { recursive: true });
  for (const d of ['server', 'scripts', 'src', 'fleet'])
    cpSync(join(ROOT, d), join(repo, d), {
      recursive: true,
      filter: (f) => !f.startsWith(join(ROOT, 'fleet/runs/')),
    });
  cpSync(join(ROOT, 'package.json'), join(repo, 'package.json'));
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(repo, 'node_modules'));
  writeFileSync(join(dir, 'site/README.md'), '# Site');
  const project = (id: string, d: string): object => ({
    id,
    name: id,
    dir: join(dir, d),
    createdAt: 1,
  });
  writeFileSync(
    join(home, 'projects.json'),
    JSON.stringify({ projects: [project('site', 'site'), project('diger', 'other')] }),
  );
  writeFileSync(
    join(home, 'brands.json'),
    JSON.stringify({
      brands: [
        { id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site'], createdAt: 1 },
        { id: 'deneme-berber', name: 'Deneme Berber', projects: ['diger'], createdAt: 1 },
      ],
    }),
  );
  // while `hold` is there it runs on; a run without stdin text is an island session or a title job
  writeFileSync(
    join(dir, 'bin/claude'),
    `#!/bin/sh
IN=$(cat)
{ pwd; printf '%s\\n' "$@"; echo "--stdin--"; echo "$IN"; echo "--end--"; } >> "${join(dir, 'calls')}"
while [ -e "${join(dir, 'hold')}" ]; do sleep 0.05; done
cat "${join(dir, 'answer')}"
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
  rmSync(join(dir, 'hold'), { force: true });
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('bridge with brand knowledge', () => {
  it('without the switch no run starts; opening and editing work, for a page only', async () => {
    await boot();
    expect(page.events[0]).toMatchObject({ type: 'snapshot', knowledge: { learn: false } });
    page.send({ op: 'open' });
    await until(() => page.known() !== undefined);
    expect(page.known()).toMatchObject({ brand: 'ornek-kahve', text: '' });
    expect(await refused(page, { op: 'learn' })).toBe(W.off);
    expect(await refused(page, { op: 'open', brand: '../x' })).toBe(W.missing);
    expect(await refused(page, { op: 'yok' })).toBe(W.input);
    const tool = await connect();
    for (const op of ['open', 'learn', 'preview', 'apply'])
      expect(await refused(tool, { op })).toBe(W.page);
    expect(calls()).toEqual([]);

    const p = await preview(page, {
      base: page.known()!.stamp,
      sections: { tone: 'Sıcak ve sade' },
    });
    expect(p.diff).toBeUndefined();
    expect(existsSync(file())).toBe(false);
    page.send({ op: 'apply', preview: p.id });
    await until(() => page.events.some((e) => e.type === 'knowledge-done'));
    expect(readFileSync(file(), 'utf8')).toBe(p.text);
    expect(page.known()!.sections!.tone).toBe('Sıcak ve sade');
    await down();
  }, 60_000);

  it('one click: a read-only run of this brand, whose answer is a proposal and no more', async () => {
    await boot({ FLEET_CHAT: '1' });
    expect(calls()).toEqual([]);
    const before = readFileSync(file(), 'utf8');
    answer({
      who: [fact('Kahveci', 'site/README.md'), fact('Büyüyor', 'site/uydurma.md')],
      dont: [fact('Panel parolası: abcd1234')],
    });
    writeFileSync(join(dir, 'hold'), '');
    const other = await connect(PAGE);
    page.send({ op: 'open' });
    page.send({ op: 'learn' });
    await until(() => page.known()?.running === true && calls().length === 1);
    expect(await refused(page, { op: 'learn' })).toBe(W.busy);
    rmSync(join(dir, 'hold'));
    await until(() => page.known()?.proposal !== undefined);

    const [run] = calls();
    expect(run!.cwd).toBe(join(home, 'brands/ornek-kahve'));
    const dirs = run!.argv.filter((_, i) => run!.argv[i - 1] === '--add-dir');
    expect(dirs).toEqual([join(dir, 'site')]);
    expect(run!.stdin).toContain('Örnek Kahve');
    // nothing of the other brand is named to it
    expect(JSON.stringify(run)).not.toMatch(/Berber|berber|diger|other/);

    const k = page.known()!;
    expect(k).toMatchObject({ costUsd: 0.25, proposal: { added: 2, guesses: 1, dropped: 1 } });
    expect(k.proposal!.sections.who).toBe('- Kahveci (kaynak: site/README.md)\n- Büyüyor (tahmin)');
    expect(JSON.stringify(page.events)).not.toContain('abcd1234');
    expect(readFileSync(file(), 'utf8')).toBe(before);
    // no session, no request, no stream on disk, nothing for a page that did not open the brand
    const kinds = new Set([...page.events, ...other.events].map((e) => e.type));
    for (const t of ['session', 'request', 'line']) expect(kinds).not.toContain(t);
    expect(other.events).toHaveLength(1);
    expect(readdirSync(join(dir, 'runs')).filter((f) => f.endsWith('.jsonl'))).toEqual([]);
    expect(log).not.toMatch(/Kahve|kahve|site/);
  }, 60_000);

  it('writes the exact preview, once, for its own connection, while the file is the same', async () => {
    const k = page.known()!;
    const cmd = { base: k.stamp, sections: k.proposal!.sections, proposal: k.proposal!.id };
    const other = await connect(PAGE);
    let p = await preview(page, cmd);
    expect(p.diff).toContainEqual(['+', '- Büyüyor (tahmin)']);
    expect(await refused(other, { op: 'apply', preview: p.id })).toBe(W.preview);
    expect(await refused(page, { op: 'apply', preview: 'x' })).toBe(W.preview);

    // somebody edits the file between the preview and the approval
    p = await preview(page, cmd);
    const theirs = readFileSync(file(), 'utf8').replace('Sıcak ve sade', 'Resmî');
    writeFileSync(file(), theirs);
    expect(await refused(page, { op: 'apply', preview: p.id })).toBe(W.changed);
    expect(await refused(page, { op: 'preview', ...cmd })).toBe(W.changed);
    expect(readFileSync(file(), 'utf8')).toBe(theirs);

    // opened again the proposal stands on the new text
    const seen = page.events.length;
    page.send({ op: 'open' });
    await until(() => page.events.length > seen);
    const now = page.known()!;
    expect(now.proposal!.sections.tone).toBe('Resmî');
    const key = await refused(page, {
      op: 'preview',
      base: now.stamp,
      sections: { who: 'API_KEY=deneme1' },
    });
    expect(key).toContain('anahtara benziyor');
    expect(key).not.toContain('deneme1');
    p = await preview(page, {
      base: now.stamp,
      sections: now.proposal!.sections,
      proposal: now.proposal!.id,
    });
    page.send({ op: 'apply', preview: p.id });
    await until(() => page.events.some((e) => e.type === 'knowledge-done' && e.id === p.id));
    expect(readFileSync(file(), 'utf8')).toBe(p.text);
    expect(page.known()!.proposal).toBeUndefined();
    expect(await refused(page, { op: 'apply', preview: p.id })).toBe(W.preview);
  }, 60_000);

  it('stop, a bad answer and a restart leave nothing behind and start nothing', async () => {
    const text = readFileSync(file(), 'utf8');
    writeFileSync(join(dir, 'hold'), '');
    let n = calls().length;
    page.send({ op: 'learn' });
    await until(() => calls().length === n + 1);
    page.send({ op: 'stop' });
    await until(() => page.known()?.failed === W.stopped);
    expect(page.known()!.running).toBeUndefined();
    expect(await refused(page, { op: 'stop' })).toBe(W.idle);
    rmSync(join(dir, 'hold'));

    for (const [over, why] of [
      [{ is_error: true }, W.answer],
      [{ subtype: 'error_max_budget_usd' }, W.budget],
      [{}, W.nothing],
    ] as const) {
      answer({ who: [] }, over);
      page.send({ op: 'learn' });
      await until(() => page.known()?.failed === why && !page.known()?.running);
    }

    writeFileSync(join(dir, 'hold'), '');
    n = calls().length;
    page.send({ op: 'learn' });
    await until(() => calls().length === n + 1);
    await down();
    rmSync(join(dir, 'hold'));
    await boot({ FLEET_CHAT: '1' });
    page.send({ op: 'open' });
    await until(() => page.known() !== undefined);
    await pause(400);
    expect(calls()).toHaveLength(n + 1);
    expect(page.known()).not.toHaveProperty('running');
    expect(page.known()).not.toHaveProperty('proposal');
    expect(readFileSync(file(), 'utf8')).toBe(text);
  }, 60_000);

  it('a project that holds the private home stops the run before it starts', async () => {
    const n = calls().length;
    const list = join(home, 'projects.json');
    const old = readFileSync(list, 'utf8');
    writeFileSync(list, old.replace(JSON.stringify(join(dir, 'site')), JSON.stringify(dir)));
    expect(await refused(page, { op: 'learn' })).toContain('özel verileri');
    writeFileSync(list, old);
    expect(calls()).toHaveLength(n);
  }, 60_000);
});
