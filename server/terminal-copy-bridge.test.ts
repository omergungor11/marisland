/**
 * TASK-763 end to end: a job of the terminal goes on in the panel. The real bridge on a temporary copy of
 * the repo's `fleet/`, over synthetic transcripts, with a fake `claude`. PATH holds the fakes and the
 * system directories only, so the real binary cannot be reached.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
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
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { CONTINUE as C } from '../src/content/continue.ts';
import { applyFleetEvent, emptyFleetState, type FleetState } from '../src/fleet/client.ts';
import { outOfTurns, workState } from '../src/fleet/state.ts';
import type { FleetEvent, FleetSession, TerminalAsk } from '../src/fleet/protocol.ts';
import { keyIn, protocols } from './fixtures/bridge-key.ts';
import { fakeClaude } from './fixtures/fake-claude.ts';

const ROOT = resolve(import.meta.dirname, '..');
const SYSTEM = ['/usr/bin', '/bin'];
const PAGE = 'http://localhost:5173';
const sid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Texts that may reach the page that opened the job, and nothing else. */
const QUESTION = 'Mor mu yesil mi olsun';
const ANSWER = 'Kararim yesil olsun';

let dir = '';
let repo = '';
let port = 0;
let bridge: ChildProcess;
let fake: ReturnType<typeof fakeClaude>;
let page: Page;
let other: Page;
let log = '';

interface Page {
  ws: WebSocket;
  state: FleetState;
  events: FleetEvent[];
  raw: string;
}

async function until(what: () => boolean, ms = 25_000): Promise<void> {
  const stop = Date.now() + ms;
  while (!what()) {
    if (Date.now() > stop) throw new Error(`timed out: ${what.toString()}\n${log}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const quiet = (ms = 700): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function open(origin?: string): Promise<Page> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols(keyIn(log)), {
    ...(origin ? { origin } : {}),
  });
  const p: Page = { ws, state: emptyFleetState(), events: [], raw: '' };
  ws.on('message', (d) => {
    p.raw += d.toString();
    const ev = JSON.parse(d.toString()) as FleetEvent;
    p.events.push(ev);
    applyFleetEvent(p.state, ev);
  });
  await until(() => p.state.ready);
  return p;
}

const now = (): string => new Date().toISOString();
const line = (o: object): string =>
  `${JSON.stringify({ entrypoint: 'cli', timestamp: now(), ...o })}\n`;
const user = (cwd: string, content: unknown = 'basla'): string =>
  line({ type: 'user', cwd, message: { content } });
const says = (id: string, content: object[], stop: string): string =>
  line({ type: 'assistant', message: { id, stop_reason: stop, content } });
const asks = (question = QUESTION): string =>
  says(
    'm1',
    [
      {
        type: 'tool_use',
        id: 'q1',
        name: 'AskUserQuestion',
        input: { questions: [{ question, options: [{ label: 'Mor' }, { label: 'Yesil' }] }] },
      },
    ],
    'tool_use',
  );
const fileOf = (n: number): string => join(dir, 'claude/projects/demo', `${sid(n)}.jsonl`);
const job = (n: number, ...lines: string[]): void => {
  mkdirSync(dirname(fileOf(n)), { recursive: true });
  writeFileSync(fileOf(n), lines.join(''));
};
const site = (...p: string[]): string => join(dir, 'site', ...p);

const send = (o: object, p = page): void => p.ws.send(JSON.stringify({ type: 'terminal', ...o }));
async function ask(n: number, p = page): Promise<TerminalAsk> {
  p.state.asks.delete(sid(n));
  send({ op: 'ask', sessionId: sid(n) }, p);
  await until(() => p.state.asks.has(sid(n)));
  return p.state.asks.get(sid(n))!;
}
const refusals = (p = page): string[] =>
  p.events.flatMap((e) => (e.type === 'error' && e.command === 'terminal' ? [e.message] : []));
async function refused(o: object, p = page): Promise<string> {
  const n = refusals(p).length;
  const calls = fake.calls().length;
  send(o, p);
  await until(() => refusals(p).length > n);
  expect(fake.calls()).toHaveLength(calls);
  return refusals(p).at(-1)!;
}
const go = async (n: number, text = ANSWER): Promise<object> => ({
  op: 'continue',
  sessionId: sid(n),
  press: randomUUID(),
  stamp: (await ask(n)).stamp,
  text,
});
const of = (id: string): FleetSession | undefined => page.state.sessions.get(id);
async function started(cmd: object): Promise<string> {
  send(cmd);
  const { press } = cmd as { press: string };
  await until(() => page.state.copies.has(press));
  return page.state.copies.get(press)!;
}

beforeAll(async () => {
  for (const p of SYSTEM)
    if (existsSync(join(p, 'claude'))) throw new Error(`a real claude in ${p}: test refused`);
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-copy-bridge-')));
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
  mkdirSync(site('src'), { recursive: true });
  mkdirSync(join(dir, 'kayitsiz'));
  mkdirSync(join(dir, 'private'));
  writeFileSync(
    join(dir, 'private/projects.json'),
    JSON.stringify({ projects: [{ id: 'site', name: 'Site', dir: site(), createdAt: 1 }] }),
  );
  fake = fakeClaude(join(dir, 'bin'));
  for (const n of [1, 2, 3, 4]) job(n, user(site('src')), asks());
  job(5, user(join(dir, 'kayitsiz')), asks());
  job(6, user(site('silinmis')), asks());
  job(7, user(site()));
  job(8, user(site()), asks());
  const sub = join(dir, 'claude/projects/demo', sid(8), 'subagents/agent-a1.jsonl');
  mkdirSync(dirname(sub), { recursive: true });
  writeFileSync(sub, user(site()));
  port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
  bridge = spawn(process.execPath, ['--import', 'tsx', 'server/bridge.ts'], {
    cwd: repo,
    env: {
      PATH: [join(dir, 'bin'), ...SYSTEM].join(':'),
      HOME: dir,
      CLAUDE_CONFIG_DIR: join(dir, 'claude'),
      FLEET_RUNS_DIR: join(dir, 'runs'),
      FLEET_PRIVATE_DIR: join(dir, 'private'),
      FLEET_PORT: String(port),
      FLEET_TERMINAL: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  bridge.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  await until(() => log.includes('first scan'));
  page = await open(PAGE);
  other = await open(PAGE);
}, 60_000);

afterAll(async () => {
  page?.ws.close();
  other?.ws.close();
  if (bridge && bridge.exitCode === null) {
    const gone = new Promise((ok) => bridge.once('close', ok));
    bridge.kill('SIGTERM');
    await gone;
  }
  rmSync(dir, { recursive: true, force: true });
});

describe('a terminal job goes on in the panel (TASK-763)', () => {
  it('tells what it asks to the page that opened it, only', async () => {
    expect(await ask(1)).toEqual({
      sessionId: sid(1),
      stamp: expect.any(String) as string,
      kind: 'question',
      questions: [{ text: QUESTION, options: [{ label: 'Mor' }, { label: 'Yesil' }] }],
    });
    await quiet(200);
    expect(other.raw).not.toContain(QUESTION);
  });

  it('starts one copy per press, in the job’s directory, with the exact arguments', async () => {
    const before = readFileSync(fileOf(1), 'utf8');
    fake.next({ text: 'Yapildi', cost: 0.01, waits: true });
    const cmd = await go(1);
    send(cmd); // a double press
    const id = await started(cmd);
    await until(() => fake.calls().length > 0);
    await quiet();
    expect(fake.calls()).toHaveLength(1);
    const call = fake.calls()[0]!;
    expect(call.cwd).toBe(site('src'));
    const { args } = call;
    expect(args[0]).toBe('-p');
    expect(args[1]).toBe(
      [C.prompt.question, QUESTION, C.prompt.answer, ANSWER, C.prompt.rules].join('\n\n'),
    );
    expect(args.slice(2, 16)).toEqual([
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--resume',
      sid(1),
      '--fork-session',
      '--session-id',
      id,
      '--permission-mode',
      'acceptEdits',
      '--permission-prompts',
      'none',
      '--allowedTools',
    ]);
    expect(args.slice(-3)).toEqual(['--setting-sources', 'user', '--strict-mcp-config']);
    expect(args).toContain('--max-turns');
    expect(args).not.toContain('--add-dir');
    expect(of(id)).toMatchObject({ project: 'site', status: 'running', from: { id: sid(1) } });
    // its page can say what was answered; the question stays out
    expect(of(id)?.prompt).toBe(ANSWER);
    page.ws.send(JSON.stringify({ type: 'tail', sessionId: id, from: 0 }));
    await until(() => page.state.lines.get(id)?.[0]?.text === ANSWER);
    expect(page.state.lines.get(id)![0]!.kind).toBe('user');
    // the terminal's own conversation was only read, and it waits no more
    expect(readFileSync(fileOf(1), 'utf8')).toBe(before);
    await until(() => of(sid(1))?.continued === id);
    expect(workState(of(sid(1))!, 0)).toBe('done');
    // another press while the copy runs
    expect(await ask(1)).toMatchObject({ why: 'copied', copy: id });
    expect(await refused({ ...cmd, press: randomUUID() })).toBe(C.why.copied);
    writeFileSync(join(dir, 'bin/go'), '');
    await until(() => of(id)?.status === 'done');
    rmSync(join(dir, 'bin/go'));
  }, 40_000);

  it('goes on after the copy ended: a reply resumes the copy, never the terminal', async () => {
    const id = of(sid(1))!.continued!;
    const n = fake.calls().length;
    fake.next({ text: 'Tamam', cost: 0.02 });
    page.ws.send(JSON.stringify({ type: 'send', sessionId: id, prompt: 'bir de bunu yap' }));
    await until(() => fake.calls().length > n);
    const { args, cwd } = fake.calls().at(-1)!;
    expect(cwd).toBe(site('src'));
    expect(args.slice(args.indexOf('--resume'), args.indexOf('--resume') + 2)).toEqual([
      '--resume',
      id,
    ]);
    expect(args).not.toContain('--fork-session');
    expect(args).toContain('--setting-sources');
    await until(() => of(id)?.status === 'done');
  }, 40_000);

  it('out of turns: keeps the limits of its island, and a reply goes on in the same copy', async () => {
    const id = of(sid(1))!.continued!;
    const say = (prompt: string): void =>
      page.ws.send(JSON.stringify({ type: 'send', sessionId: id, prompt }));
    const first = fake.calls()[0]!.args;
    const turns = (args: string[]): string => args[args.indexOf('--max-turns') + 1]!;
    fake.next({ text: 'yarim', cost: 0.02, subtype: 'error_max_turns' });
    say('uzun is');
    await until(() => of(id)?.status === 'error');
    expect(of(id)?.reason).toBe('error_max_turns');
    expect(outOfTurns(of(id)!)).toBe(true);
    // the terminal's job stays with its copy
    expect(of(sid(1))?.continued).toBe(id);
    const n = fake.calls().length;
    fake.next({ text: 'Tamam', cost: 0.02 });
    say(C.turns.prompt);
    await until(() => fake.calls().length > n && of(id)?.status === 'done');
    expect(turns(fake.calls().at(-1)!.args)).toBe(turns(first));
  }, 40_000);

  it('the terminal moved on: it waits again, and an answer to the old question is refused', async () => {
    const old = await go(1);
    appendFileSync(fileOf(1), asks('Peki kac tane'));
    await until(() => of(sid(1))?.status === 'waiting' && !of(sid(1))?.continued);
    expect(await refused(old)).toBe(C.refused.moved);
    expect(page.state.asks.get(sid(1))?.questions?.[0]?.text).toBe('Peki kac tane');
    // at work again: its copy must not write beside it
    const copy = [...page.state.sessions.values()].find((s) => s.from?.id === sid(1))!;
    appendFileSync(fileOf(1), user(site('src')));
    const n = fake.calls().length;
    page.ws.send(JSON.stringify({ type: 'send', sessionId: copy.id, prompt: 'devam' }));
    await until(() => page.state.refusals.has(`send:${copy.id}`));
    expect(page.state.refusals.get(`send:${copy.id}`)?.message).toBe(C.why.working);
    expect(fake.calls()).toHaveLength(n);
  }, 40_000);

  it('says why not', async () => {
    const cases: [number, keyof typeof C.why][] = [
      [5, 'project'],
      [6, 'gone'],
      [7, 'working'],
      [8, 'working'], // a subagent of it works
    ];
    for (const [n, why] of cases) {
      expect(await ask(n)).toMatchObject({ why });
      expect(await refused(await go(n))).toBe(C.why[why]);
    }
    expect(await ask(7)).not.toHaveProperty('questions');
    const sub = `${sid(8)}.agent-a1`;
    send({ op: 'ask', sessionId: sub });
    await until(() => page.state.asks.has(sub));
    expect(page.state.asks.get(sub)).toEqual({
      sessionId: sub,
      stamp: '',
      kind: 'none',
      why: 'subagent',
    });
    const ok = await go(2);
    expect(await refused({ ...ok, text: '  ' })).toBe(C.refused.text);
    expect(await refused({ ...ok, text: 'x'.repeat(9000) })).toBe(C.refused.long);
    expect(await refused({ ...ok, press: '../x' })).toBe(C.refused.form);
    expect(await refused({ ...ok, sessionId: sid(99) })).toBe(C.refused.left);
    expect(await refused({ ...ok, sessionId: '../../etc' })).toBe(C.refused.left);
    // a program with the key, but no page
    const script = await open();
    expect(await refused(ok, script)).toBe(C.refused.page);
    expect(await refused({ op: 'ask', sessionId: sid(2) }, script)).toBe(C.refused.page);
    expect(script.raw).not.toContain(QUESTION);
    script.ws.close();
  }, 40_000);

  it('at most two at once; a copy that never worked leaves the question where it is', async () => {
    fake.next({ text: 'x', cost: 0.01, hangs: true });
    const [a, b] = [await started(await go(2)), await started(await go(3))];
    expect(await ask(4)).toMatchObject({ why: 'limit', kind: 'question' });
    expect(await refused(await go(4))).toBe(C.why.limit);
    for (const sessionId of [a, b]) page.ws.send(JSON.stringify({ type: 'stop', sessionId }));
    await until(() => [a, b].every((id) => of(id)?.status === 'stopped'));
    fake.next({ dies: 'No conversation found' });
    const id = await started(await go(4));
    await until(() => of(id)?.status === 'error');
    await until(() => !of(sid(4))?.continued && of(sid(4))?.status === 'waiting');
  }, 40_000);

  it('keeps the question out of the snapshot, the log and every file', async () => {
    const fresh = await open(PAGE);
    expect(fresh.raw).toContain(sid(1));
    for (const text of [QUESTION, 'Peki kac tane'])
      for (const place of [fresh.raw, log, other.raw]) expect(place).not.toContain(text);
    fresh.ws.close();
    expect(log).not.toContain(ANSWER);
    for (const f of readdirSync(join(dir, 'runs'), { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const text = readFileSync(join(f.parentPath, f.name), 'utf8');
      expect(text).not.toContain(QUESTION);
    }
  });
});
