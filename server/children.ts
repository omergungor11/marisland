/**
 * The `claude` processes of this bridge (TASK-748). Each one spends quota while it runs, so none may
 * outlive the bridge unseen: a bridge that goes down waits for them, and one that was killed leaves their
 * numbers in `pids.json` for the next one. Claude writes over its own argv, so a process is known by its
 * number and the time it began: the number alone may be somebody else's by now.
 */
import { execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** `ps` knows whole seconds. */
const SLACK_MS = 2000;
/** Between SIGTERM and SIGKILL for what was left behind. */
const REAP_MS = 2000;

interface Entry {
  pid: number;
  at: number;
}

export interface Children {
  track(proc: ChildProcess): void;
  alive(): number;
  /** SIGKILL to all of them. */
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

export function createChildren(file: string): Children {
  const own = new Map<ChildProcess, Entry>();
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
    alive: () => own.size,
    kill() {
      for (const p of own.keys()) p.kill('SIGKILL');
    },
    reap() {
      let list: unknown = [];
      try {
        if (existsSync(file)) list = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        console.warn('fleet: pids.json could not be read: a lost claude process may still run');
      }
      const left = (Array.isArray(list) ? list : []).filter(isEntry).filter(isStill);
      for (const e of left) signal(e.pid, 'SIGTERM');
      const nap = new Int32Array(new SharedArrayBuffer(4));
      for (const end = Date.now() + REAP_MS; Date.now() < end && left.some(isStill);)
        Atomics.wait(nap, 0, 0, 100);
      for (const e of left.filter(isStill)) signal(e.pid, 'SIGKILL');
      save();
      return left.length;
    },
  };
}
