/** TASK-764: a run is over when the programs it started are, too. Real processes, all of them its own. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, expect, it } from 'vitest';
import { createChildren } from './children.ts';

const dir = mkdtempSync(join(tmpdir(), 'mar-children-'));
const children = createChildren(join(dir, 'pids.json'));
const made: number[] = [];
let n = 0;

const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (what: () => boolean): Promise<void> => {
  for (const end = Date.now() + 20_000; !what(); await new Promise((r) => setTimeout(r, 20)))
    if (Date.now() > end) throw new Error(`timed out: ${what.toString()}`);
};
/** A process with a program of its own that takes no notice of SIGTERM; `ends`: it ends itself. */
async function family(ends: boolean): Promise<{ proc: ChildProcess; kid: number }> {
  const file = join(dir, `kid-${n++}`);
  const kid = `process.on('SIGTERM',()=>{});require('fs').writeFileSync(${JSON.stringify(file)},''+process.pid);setTimeout(()=>{},60000)`;
  const code = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(kid)}],{detached:true,stdio:'ignore'}).unref();process.stdin.resume();process.stdin.on('end',()=>process.exit());setTimeout(()=>{},60000)`;
  const proc = spawn(process.execPath, ['-e', code], { stdio: ['pipe', 'ignore', 'ignore'] });
  children.track(proc);
  await until(() => existsSync(file) && readFileSync(file, 'utf8') !== '');
  const pid = Number(readFileSync(file, 'utf8'));
  made.push(proc.pid!, pid);
  if (ends) setTimeout(() => proc.stdin!.end(), 100);
  return { proc, kid: pid };
}
afterEach(() => {
  for (const pid of made.splice(0)) if (runs(pid)) process.kill(pid, 'SIGKILL');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('waits for the programs, ends what is left and says how many', async () => {
  const { proc, kid } = await family(true);
  const done = children.end(proc, 800);
  expect(children.end(proc, 1)).toBe(done);
  await until(() => proc.exitCode !== null);
  expect(children.busy(proc)).toBe(true);
  expect(children.alive()).toBe(1);
  expect(runs(kid)).toBe(true);
  expect(await done).toBe(1);
  expect([runs(kid), children.busy(proc)]).toEqual([false, false]);
}, 30_000);

it('a process that stays is ended with them', async () => {
  const { proc, kid } = await family(false);
  expect(await children.end(proc, 300)).toBe(2);
  expect([runs(proc.pid!), runs(kid)]).toEqual([false, false]);
}, 30_000);

it('nothing left: nothing is ended', async () => {
  const proc = spawn('/bin/sleep', ['0.2']);
  children.track(proc);
  expect(await children.end(proc, 10_000)).toBe(0);
});

it('a bridge that goes down now, or was killed, leaves none', async () => {
  const a = await family(false);
  children.kill();
  await until(() => !runs(a.proc.pid!) && !runs(a.kid));
  const b = await family(false);
  expect(createChildren(join(dir, 'pids.json')).reap()).toBe(1);
  await until(() => !runs(b.proc.pid!) && !runs(b.kid));
}, 30_000);
