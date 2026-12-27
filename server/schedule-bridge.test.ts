/**
 * TASK-733 end to end: the real bridge process with a fake `claude` and a fake clock. PATH holds the
 * fake and the system directories only, so the real binary cannot be reached; the runs directory
 * and HOME are temporary.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FleetEvent, FleetSession, ScheduleState } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Istanbul has no clock changes: UTC+3. */
const local = (day: number, h: number, m: number, s = 0): number =>
  Date.UTC(2026, 11, day, h - 3, m, s);

let dir = '';
let port = 0;
let log = '';
let bridge: ChildProcess | undefined;
let ws: WebSocket | undefined;
let events: FleetEvent[] = [];

/** The bridge's clock reads this offset, so it goes on by itself between two calls. */
const setClock = (t: number): void =>
  writeFileSync(join(dir, 'offset'), String(Math.round(t - Date.now())));
const calls = (): string[] =>
  existsSync(join(dir, 'calls'))
    ? readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean)
    : [];

async function until(what: () => boolean, ms = 20_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
const open = (origin?: string): Promise<WebSocket> =>
  new Promise((ok, no) => {
    const c = new WebSocket(
      `ws://127.0.0.1:${port}/ws`,
      protocols(keyIn(log)),
      origin ? { origin } : {},
    );
    c.on('open', () => ok(c));
    c.on('error', no);
  });

async function boot(env: Record<string, string>): Promise<void> {
  log = '';
  bridge = spawn(
    process.execPath,
    ['--import', 'tsx', '--import', pathToFileURL(join(dir, 'clock.mjs')).href, 'server/bridge.ts'],
    {
      cwd: ROOT,
      env: {
        PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
        HOME: dir,
        TZ: 'Europe/Istanbul',
        FLEET_RUNS_DIR: join(dir, 'runs'),
        FLEET_PRIVATE_DIR: join(dir, 'private'),
        FLEET_PORT: String(port),
        FLEET_TERMINAL: '0',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('fleet bridge:'));
  events = [];
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)));
  ws.on('message', (d) => events.push(JSON.parse(d.toString()) as FleetEvent));
  await until(() => events.length > 0);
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
const send = (cmd: object): void => ws!.send(JSON.stringify(cmd));
const sched = (): ScheduleState => {
  for (const e of [...events].reverse())
    if (e.type === 'schedules' || (e.type === 'snapshot' && e.schedules)) return e.schedules!;
  throw new Error('no schedules on the wire');
};
const refusals = (): string[] => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
const sessions = (): FleetSession[] => {
  const by = new Map<string, FleetSession>();
  for (const e of events)
    for (const s of e.type === 'snapshot' ? e.sessions : e.type === 'session' ? [e.session] : [])
      by.set(s.id, s);
  return [...by.values()];
};
const save = (n: number, time: string): void => {
  send({
    type: 'schedule',
    op: 'save',
    schedule: {
      id: id(n),
      island: 'coding',
      prompt: `job ${n}`,
      time,
      days: [0, 1, 2, 3, 4, 5, 6],
    },
  });
  send({ type: 'schedule', op: 'switch', id: id(n), on: true });
};

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = mkdtempSync(join(tmpdir(), 'mar-schedule-'));
  mkdirSync(join(dir, 'bin'));
  const fake = join(dir, 'bin/claude');
  const result = JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 1,
    total_cost_usd: 0.1,
    result: '## Summary',
  });
  writeFileSync(
    fake,
    `#!/bin/sh\nprintf '%s\\n' "$2" >> "${join(dir, 'calls')}"\necho '${result}'\n`,
  );
  chmodSync(fake, 0o755);
  writeFileSync(
    join(dir, 'clock.mjs'),
    `import { readFileSync } from 'node:fs';
const real = Date.now;
Date.now = () => real() + Number(readFileSync(${JSON.stringify(join(dir, 'offset'))}, 'utf8') || 0);
const every = globalThis.setInterval;
globalThis.setInterval = (f, ms, ...a) => every(f, Math.min(ms, 50), ...a);
`,
  );
  setClock(local(10, 8, 0));
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
});
afterAll(async () => {
  await down();
  rmSync(dir, { recursive: true, force: true });
});

describe('bridge with scheduled tasks', () => {
  it('off unless asked for: refuses every command, reads and writes no file', async () => {
    await boot({});
    expect(sched()).toMatchObject({ enabled: false, items: [], log: [] });
    save(1, '09:00');
    send({ type: 'schedule', op: 'run', id: id(1) });
    await until(() => refusals().length === 3);
    expect(refusals().every((m) => m.includes('kapalı'))).toBe(true);
    expect(existsSync(join(dir, 'runs/schedules.json'))).toBe(false);
    await down();
  }, 60_000);

  it('starts at the due time through the usual path, marked, up to the cap; a restart adds none', async () => {
    await boot({ FLEET_SCHEDULE: '1' });
    for (const n of [1, 2, 3, 4, 5]) save(n, '09:00');
    await until(() => sched().items.filter((s) => s.enabled).length === 5);
    expect(sched().items[0]!.nextAt).toBe(local(10, 9, 0));
    await new Promise((r) => setTimeout(r, 300));
    expect(calls()).toEqual([]);

    setClock(local(10, 9, 0, 1));
    const max = sched().maxPerDay;
    await until(() => sessions().filter((s) => s.status === 'done').length === max);
    await until(() => sched().log.filter((e) => e.skip === 'cap').length === 5 - max);
    // three starts at once: their sessions appear in any order
    expect(
      sessions()
        .map((s) => JSON.stringify(s.schedule))
        .sort(),
    ).toEqual([1, 2, 3].map((n) => JSON.stringify({ id: id(n) })));
    expect(calls().sort()).toEqual(['job 1', 'job 2', 'job 3']);
    expect(sched().startsToday).toBe(max);

    await down();
    await boot({ FLEET_SCHEDULE: '1' });
    setClock(local(10, 9, 2));
    save(6, '09:03');
    await until(() => sched().items.some((x) => x.id === id(6) && x.enabled));
    setClock(local(10, 9, 3, 1));
    await until(() => sched().log[0]?.id === id(6));
    expect(sched().log[0]!.skip).toBe('cap');
    expect(calls()).toHaveLength(max);
  }, 60_000);

  it('a client cannot mark a session, raise the cap, or come from another site', async () => {
    const before = sessions().length;
    send({ type: 'start', island: 'coding', prompt: 'by hand', schedule: { id: id(1) } });
    await until(() => sessions().length > before);
    expect(sessions().at(-1)!.schedule).toBeUndefined();
    send({ type: 'schedule', op: 'pause', paused: false, maxPerDay: 99 });
    send({ type: 'schedule', op: 'run', id: id(4) });
    await until(() => sessions().some((s) => s.schedule?.manual));
    expect(sched()).toMatchObject({ maxPerDay: 3, startsToday: 3 });
    await expect(open('https://evil.example')).rejects.toThrow();
    await expect(open('null')).rejects.toThrow();
  }, 30_000);

  it('an oversized message ends its connection, not the bridge', async () => {
    const c = await open('http://localhost:5173');
    const closed = new Promise<number>((ok) => c.on('close', ok));
    c.send(JSON.stringify({ type: 'schedule', op: 'save', pad: 'x'.repeat(1_100_000) }));
    expect(await closed).toBe(1009);
    expect(bridge!.exitCode).toBeNull();
    (await open('http://localhost:5173')).close();
  }, 30_000);

  it('its files are ignored by git in the default runs directory', () => {
    const files = ['schedules.json', 'schedules.json.tmp', 'schedule-log.jsonl'].map(
      (f) => `fleet/runs/${f}`,
    );
    const out = execFileSync('git', ['check-ignore', ...files], { cwd: ROOT }).toString();
    expect(out.trim().split('\n')).toEqual(files);
  });
});
