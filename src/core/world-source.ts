/**
 * Where a world is generated (TASK-706): in a Web Worker, so the page keeps running, or on the main
 * thread (capture, no Worker, or the worker failed). Both run `generateWorld`; the data is the same.
 * The page loads the main-thread generator only when it needs it (TASK-708).
 *
 * One worker per world: it is terminated with its result, on abort and on `dispose`, so nothing
 * queues, no module state carries over and an idle page holds no second heap.
 */
import type { WorldData } from '../world/types.ts';
import { nextTask } from './steps.ts';

/** The slice of `Worker` used here (tests pass a fake). */
export interface WorldWorker {
  onmessage: ((e: MessageEvent<WorldData>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
  postMessage(seed: number): void;
  terminate(): void;
}

export interface WorldSourceOptions {
  /** Main-thread generation: the fallback, and the only path without `spawn`. */
  generate: (seed: number) => WorldData | Promise<WorldData>;
  /** Start a worker; null = always the main thread. */
  spawn: (() => WorldWorker) | null;
  /** A worker that has not answered by then (killed, silently blocked) is given up, ms. */
  limitMs?: number;
}

export interface WorldSource {
  /** Rejects only when `signal` aborts or generation itself throws. */
  generate(seed: number, signal?: AbortSignal): Promise<WorldData>;
  /** Where the last world came from. */
  readonly last: 'worker' | 'main' | null;
}

/** About 20 × a cold run on the reference machine. */
const LIMIT_MS = 20_000;

export const spawnWorldWorker = (): WorldWorker =>
  new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' });

export function createWorldSource(o: WorldSourceOptions): WorldSource {
  let spawn = o.spawn;
  let last: WorldSource['last'] = null;

  const inWorker = (
    start: () => WorldWorker,
    seed: number,
    signal?: AbortSignal,
  ): Promise<WorldData> =>
    new Promise((resolve, reject) => {
      const worker = start();
      const end = (settle: () => void): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
        settle();
      };
      const fail = (why: string): void => end(() => reject(new Error(why)));
      const onAbort = (): void => fail('aborted');
      const timer = setTimeout(() => fail('no answer'), o.limitMs ?? LIMIT_MS);
      signal?.addEventListener('abort', onAbort);
      worker.onmessage = (e) => {
        const world = e.data;
        end(() => resolve(world));
      };
      worker.onerror = (e) => {
        e.preventDefault?.(); // handled here: keep it from the window's error handler
        fail(e.message || 'the script did not start');
      };
      worker.onmessageerror = () => fail('unreadable answer');
      worker.postMessage(seed);
    });

  return {
    get last() {
      return last;
    },
    async generate(seed, signal) {
      signal?.throwIfAborted();
      if (spawn) {
        try {
          const world = await inWorker(spawn, seed, signal);
          last = 'worker';
          return world;
        } catch (e) {
          signal?.throwIfAborted();
          spawn = null; // it would fail again: later worlds go straight to the main thread
          console.warn(
            `[marisland] world worker failed (${e instanceof Error ? e.message : String(e)}): generating on the main thread`,
          );
        }
      }
      await nextTask(); // the caller's frame goes out first
      signal?.throwIfAborted();
      last = 'main';
      return o.generate(seed);
    },
  };
}
