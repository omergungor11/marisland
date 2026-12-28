/** What every `claude` the bridge starts has in common (TASK-764): its environment and its priority. */
import type { ChildProcess } from 'node:child_process';
import { setPriority } from 'node:os';
import { RUN_CARE } from '../src/content/run-care.ts';

/**
 * A run may leave nothing behind for later: its `result` is taken as its end, so work in the background
 * would go on beside the next step, and nobody would read how it ended. The first two keep a number the
 * user has set.
 */
export const runEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  VITEST_MAX_WORKERS: String(RUN_CARE.testWorkers),
  BASH_DEFAULT_TIMEOUT_MS: String(RUN_CARE.commandMs),
  ...env,
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
  CLAUDE_CODE_DISABLE_CRON: '1',
});

let warned = false;
/** Right after the spawn: whatever it starts itself inherits the priority. */
export function calm<T extends ChildProcess>(proc: T): T {
  if (proc.pid === undefined) return proc;
  try {
    setPriority(proc.pid, RUN_CARE.nice);
  } catch (e) {
    if (!warned) console.warn(`fleet: a run keeps its priority (${(e as Error).message})`);
    warned = true;
  }
  return proc;
}
