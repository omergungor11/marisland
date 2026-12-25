/**
 * One async job at a time, for the newest request (TASK-706: new seed, `api.regen`, context restore).
 * A newer request aborts the running job and the job starts over with it; every caller's promise
 * settles together, once the newest request is done. Requests between are never run.
 */
export interface Latest<T> {
  request(req: T): Promise<void>;
  /** The newest request that is not done yet. */
  readonly pending: T | null;
  /** Abort the running job and hold; its request (or a newer one) runs after `resume`. */
  pause(): void;
  resume(): void;
  /** Abort and forget everything; open promises resolve. */
  dispose(): void;
}

export function createLatest<T>(job: (req: T, signal: AbortSignal) => Promise<void>): Latest<T> {
  let wanted: { req: T } | null = null;
  let abort: AbortController | null = null;
  let running: Promise<void> | null = null;
  let paused = false;
  let disposed = false;
  let wake: () => void = () => {};

  const drain = async (): Promise<void> => {
    try {
      while (wanted) {
        if (paused) {
          await new Promise<void>((resolve) => (wake = resolve));
          continue;
        }
        const box: { req: T } = wanted;
        const ctl = (abort = new AbortController());
        try {
          await job(box.req, ctl.signal);
        } catch (e) {
          if (!ctl.signal.aborted) {
            wanted = null;
            throw e;
          }
        }
        if (!ctl.signal.aborted && wanted === box) wanted = null;
      }
    } finally {
      // in the same turn as the loop's exit: a request right after it starts a new drain
      running = null;
      abort = null;
    }
  };

  return {
    request(req) {
      if (disposed) return Promise.resolve();
      wanted = { req };
      abort?.abort();
      return (running ??= drain());
    },
    get pending() {
      return wanted ? wanted.req : null;
    },
    pause() {
      paused = true;
      abort?.abort();
    },
    resume() {
      paused = false;
      wake();
    },
    dispose() {
      disposed = true;
      wanted = null;
      abort?.abort();
      wake();
    },
  };
}
