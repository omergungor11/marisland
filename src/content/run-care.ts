/**
 * How the bridge keeps the computer usable while agents work, and how a run ends (TASK-764): the numbers
 * for every `claude` it starts, and what it says about it. Pure data.
 */
export const RUN_CARE = {
  /** Scheduling priority (`nice`, 0 = like every other program, 19 = last); its children inherit it. */
  nice: 15,
  /** Test workers of one run, unless the user's environment has a number (`VITEST_MAX_WORKERS`). */
  testWorkers: 2,
  /** A command runs in the foreground and is ended after this: the most Claude can ask for itself. */
  commandMs: 600_000,
  /** What still runs after a result has this long to end by itself. */
  graceMs: 10_000,
  /** In the log of a session: programs that were still running after it, and were closed. */
  closed: (n: number): string =>
    `Adım cevabını verdikten sonra çalışmaya devam eden ${n} program kapatıldı.`,
} as const;
