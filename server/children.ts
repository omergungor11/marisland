/**
 * The `claude` processes of this bridge (TASK-748). Each one spends quota while it runs, so none may
 * outlive the bridge unseen: a bridge that goes down waits for them, and one that was killed leaves their
 * numbers in `pids.json` for the next one. Claude writes over its own argv, so a process is known by its
 * number and the time it began: the number alone may be somebody else's by now.
 *
 * What a `claude` started itself (a test run, a server) can outlive it, too (TASK-764). `end` knows these
 * programs by their parents, looked up while `claude` is there. One that has cut itself off before
 * (`nohup … &`) is not found: a service of a plugin that all sessions share looks the same.
 */
import { execFile, execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** `ps` knows whole seconds. */
const SLACK_MS = 2000;
/** Between SIGTERM and SIGKILL for what was left behind. */
const REAP_MS = 2000;
/** Between two looks at what a run left behind. */
const LOOK_MS = 250;
/** After SIGKILL: a program the system does not let go of is given up. */
const GIVE_UP_MS = 10_000;

interface Entry {
  pid: number;
  at: number;
}

export interface Children {
  track(proc: ChildProcess): void;
  /** Processes that run, or have left something behind that is being ended. */
  alive(): number;
  /** … of this one. */
  busy(proc: ChildProcess): boolean;
  /**
   * Resolves once `proc` and every program it started are gone; after `waitMs` they are ended. Gives how
   * many had to be. Looks up the programs before it returns: call it before a signal to `proc`.
   */
  end(proc: ChildProcess, waitMs: number): Promise<number>;
  /** SIGKILL to all of them and their programs. */
  kill(): void;
  /** Ends what a killed bridge left behind and waits for it. Only once the port is taken. */
  reap(): number;
}

const isEntry = (v: unknown): v is Entry => {
  const e = v as Partial<Entry> | null;
  return Number.isInteger(e?.pid) && e!.pid! > 1 && typeof e!.at === 'number';
};

/** When the process began; undefined: there is none. */
function startOf(pid: number): number | undefined {
  try {
    const out = execFileSync('ps', ['-p', String(pid), '-o', 'lstart='], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return Date.parse(out.trim());
  } catch {
    return undefined;
  }
}
const isStill = (e: Entry): boolean => Math.abs((startOf(e.pid) ?? NaN) - e.at) <= SLACK_MS;
const signal = (pid: number, s: NodeJS.Signals): void => {
  try {
    process.kill(pid, s);
  } catch {
    // gone meanwhile
  }
};

/** Process number → its parent, and when it began as `ps` says it. */
type Table = Map<number, { ppid: number; at: string }>;
const PS = ['-Ao', 'pid=,ppid=,lstart='];
const psEnv = (): NodeJS.ProcessEnv => ({ ...process.env, LC_ALL: 'C' });
const parse = (out: string): Table => {
  const table: Table = new Map();
  for (const l of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(l);
    if (m) table.set(Number(m[1]), { ppid: Number(m[2]), at: m[3] });
  }
  return table;
};
/** undefined: it could not be read. */
function tableNow(): Table | undefined {
  try {
    const stdio: ['ignore', 'pipe', 'ignore'] = ['ignore', 'pipe', 'ignore'];
    return parse(execFileSync('ps', PS, { encoding: 'utf8', env: psEnv(), stdio }));
  } catch {
    return undefined;
  }
}
const tableSoon = (): Promise<Table | undefined> =>
  new Promise((ok) =>
    execFile('ps', PS, { env: psEnv() }, (e, out) => ok(e ? undefined : parse(out))),
  );
/** Everything below `roots`, without them. */
function below(table: Table, roots: readonly number[]): number[] {
  const kids = new Map<number, number[]>();
  for (const [pid, { ppid }] of table) kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
  const all = new Set(roots);
  for (const pid of all) for (const kid of kids.get(pid) ?? []) all.add(kid);
  for (const pid of roots) all.delete(pid);
  return [...all];
}

export function createChildren(file: string): Children {
  const own = new Map<ChildProcess, Entry>();
  /** Being ended: the programs it started, by number, with when they began. */
  const ending = new Map<ChildProcess, { left: Map<number, string>; done: Promise<number> }>();

  function look(proc: ChildProcess, left: Map<number, string>, table: Table | undefined): void {
    if (!table) return;
    for (const [pid, at] of left) if (table.get(pid)?.at !== at) left.delete(pid);
    const roots = [...left.keys(), ...(own.has(proc) ? [proc.pid!] : [])];
    for (const pid of below(table, roots)) left.set(pid, table.get(pid)!.at);
  }
  async function wait(
    proc: ChildProcess,
    left: Map<number, string>,
    waitMs: number,
  ): Promise<number> {
    const from = Date.now();
    let ended = 0;
    look(proc, left, tableNow());
    for (;;) {
      await new Promise((ok) => setTimeout(ok, LOOK_MS));
      if (!own.has(proc) && !left.size) return ended;
      look(proc, left, await tableSoon());
      const there = [...left.keys(), ...(own.has(proc) ? [proc.pid!] : [])];
      const late = Date.now() - from - waitMs;
      if (!there.length || late < 0) continue;
      if (late > REAP_MS + GIVE_UP_MS) {
        console.warn(`fleet: ${there.length} programs of a run could not be ended`);
        return ended;
      }
      const how = ended && late > REAP_MS ? 'SIGKILL' : 'SIGTERM';
      ended = Math.max(ended, there.length);
      for (const pid of there) signal(pid, how);
    }
  }
  const save = (): void => {
    try {
      writeFileSync(file, JSON.stringify([...own.values()]));
    } catch (e) {
      console.error(
        `fleet: ${(e as NodeJS.ErrnoException).code ?? 'error'}: pids.json not written`,
      );
    }
  };
  return {
    track(proc) {
      if (proc.pid === undefined) return;
      own.set(proc, { pid: proc.pid, at: Date.now() });
      save();
      proc.once('exit', () => {
        own.delete(proc);
        save();
      });
    },
    alive: () => new Set([...own.keys(), ...ending.keys()]).size,
    busy: (proc) => own.has(proc) || ending.has(proc),
    end(proc, waitMs) {
      const going = ending.get(proc);
      if (going) return going.done;
      const left = new Map<number, string>();
      const done = wait(proc, left, waitMs).finally(() => ending.delete(proc));
      ending.set(proc, { left, done });
      return done;
    },
    kill() {
      const table = tableNow();
      for (const p of new Set([...own.keys(), ...ending.keys()])) {
        const left = ending.get(p)?.left ?? new Map<number, string>();
        look(p, left, table);
        if (own.has(p)) p.kill('SIGKILL');
        for (const pid of left.keys()) signal(pid, 'SIGKILL');
      }
    },
    reap() {
      let list: unknown = [];
      try {
        if (existsSync(file)) list = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        console.warn('fleet: pids.json could not be read: a lost claude process may still run');
      }
      const lost = (Array.isArray(list) ? list : []).filter(isEntry).filter(isStill);
      const table = (lost.length ? tableNow() : undefined) ?? (new Map() as Table);
      const kids = below(
        table,
        lost.map((e) => e.pid),
      );
      const left = [...lost, ...kids.map((pid) => ({ pid, at: Date.parse(table.get(pid)!.at) }))];
      for (const e of left) signal(e.pid, 'SIGTERM');
      const nap = new Int32Array(new SharedArrayBuffer(4));
      for (const end = Date.now() + REAP_MS; Date.now() < end && left.some(isStill);)
        Atomics.wait(nap, 0, 0, 100);
      for (const e of left.filter(isStill)) signal(e.pid, 'SIGKILL');
      save();
      return lost.length;
    },
  };
}
