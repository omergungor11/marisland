/**
 * A `claude` for the chat tests (TASK-739). It writes down how it was called and does what `next.json`
 * beside it says. Never the real one: it is a file in a temporary directory, started by its path or by
 * a PATH that holds nothing else but the system.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface FakeCall {
  args: string[];
  cwd: string;
  input: string;
  env: Record<string, string>;
  pid: number;
}
/** What the next run does; unset: it reports its session, answers `structured` and ends. */
export interface FakeNext {
  structured?: unknown;
  /** `result` and the last assistant text. */
  text?: string;
  subtype?: string;
  /** `num_turns`, 1 when unset. */
  turns?: number;
  /** `total_cost_usd`. */
  cost?: number;
  tool?: string;
  /**
   * Tool calls, one after the other. One the run was not given (`--tools`) fails; before the others the
   * `PreToolUse` hooks of `--settings` are asked for real, unless `trust` is set.
   */
  uses?: { tool: string; input: object; trust?: boolean }[];
  /** Ends with this on stderr, before it reports a session. */
  dies?: string;
  /** Waits for a signal: SIGINT makes it write an error result with `cost`. */
  hangs?: boolean;
  /** Takes no notice of SIGINT and SIGTERM. */
  deaf?: boolean;
  /** `hangs`, `deaf`, `lingers`: does not end with the bridge either, for a minute at most. */
  survives?: boolean;
  /** Does not end after its result. */
  lingers?: boolean;
  /** Answers only once the file `go` is beside it. */
  waits?: boolean;
  /** Writes this file (absolute) half a second after its result. */
  plants?: string;
}

const SCRIPT = `
const fs = require('fs'), path = require('path');
const dir = __dirname, args = process.argv.slice(2);
// the bridge's title run comes at any time beside a session: it takes no answer of the plan and is not counted
if (args[args.indexOf('--output-format') + 1] === 'json') process.exit();
const plan = path.join(dir, 'next.json');
const list = [JSON.parse(fs.readFileSync(plan, 'utf8'))].flat();
const next = list[0];
if (list.length > 1) fs.writeFileSync(plan, JSON.stringify(list.slice(1)));
const input = fs.readFileSync(0, 'utf8');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('CLAUDE')));
fs.appendFileSync(path.join(dir, 'calls'), JSON.stringify({ args, cwd: process.cwd(), input, env, pid: process.pid }) + '\\n');
if (next.dies) { console.error(next.dies); process.exit(1); }
const say = (o) => fs.writeSync(1, JSON.stringify(o) + '\\n');
const flag = (f) => args.includes(f) ? args[args.indexOf(f) + 1] : undefined;
const session_id = flag('--session-id') || flag('--resume');
const result = (o) => say({ type: 'result', subtype: 'success', is_error: false, num_turns: next.turns || 1, session_id, result: next.text || '', ...o });
const stay = () => {
  setTimeout(() => process.exit(), 60000);
  if (!next.survives) setInterval(() => process.ppid === 1 && process.exit(), 50);
};
if (next.deaf) for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => {});
else if (next.hangs) process.on('SIGINT', () => {
  result({ subtype: 'error_during_execution', is_error: true, total_cost_usd: next.cost });
  process.exit(0);
});
say({ type: 'system', subtype: 'init', session_id, model: 'x', cwd: process.cwd(), tools: [] });
const content = [], denials = [];
if (next.tool) content.push({ type: 'tool_use', id: 't', name: next.tool, input: {} });
if (next.text) content.push({ type: 'text', text: next.text });
for (const [i, u] of (next.uses || []).entries()) {
  const id = 'u' + i;
  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: u.tool, input: u.input }] } });
  let no = (flag('--tools') || '').split(',').includes(u.tool) ? '' : 'No such tool available';
  const hooks = no || u.trust ? [] : JSON.parse(flag('--settings')).hooks.PreToolUse.flatMap((h) => h.hooks);
  for (const h of hooks) {
    const p = require('child_process').spawnSync(h.command, h.args, {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: u.tool, tool_input: u.input }),
      encoding: 'utf8',
    });
    const said = p.stdout && JSON.parse(p.stdout).hookSpecificOutput;
    if (p.status !== 0) no = no || 'hook failed: ' + p.stderr;
    else if (said && said.permissionDecision === 'deny') no = no || said.permissionDecisionReason;
  }
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!no, content: no || 'ok' }] } });
  if (no) denials.push({ tool_name: u.tool, tool_use_id: id, tool_input: u.input });
}
if (content.length) say({ type: 'assistant', message: { content } });
const nap = new Int32Array(new SharedArrayBuffer(4));
while (next.waits && !fs.existsSync(path.join(dir, 'go'))) {
  if (process.ppid === 1) process.exit();
  Atomics.wait(nap, 0, 0, 20);
}
if (next.hangs || next.deaf) stay();
else {
  const subtype = next.subtype || 'success';
  result({ subtype, is_error: subtype !== 'success', total_cost_usd: next.cost, structured_output: next.structured, permission_denials: denials });
  if (next.plants) { Atomics.wait(nap, 0, 0, 500); fs.writeFileSync(next.plants, 'x'); }
  if (next.lingers) stay();
}
`;

export function fakeClaude(dir: string): {
  path: string;
  /** A list: one after the other, the last one for every run after it. */
  next(n: FakeNext | FakeNext[]): void;
  calls(): FakeCall[];
} {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'claude');
  writeFileSync(path, `#!${process.execPath}\n${SCRIPT}`);
  chmodSync(path, 0o755);
  const next = (n: FakeNext | FakeNext[]): void => writeFileSync(join(dir, 'next.json'), JSON.stringify(n));
  next({ structured: { reply: 'tamam' }, cost: 0.01 });
  return {
    path,
    next,
    calls: () =>
      existsSync(join(dir, 'calls'))
        ? readFileSync(join(dir, 'calls'), 'utf8')
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l) as FakeCall)
        : [],
  };
}
