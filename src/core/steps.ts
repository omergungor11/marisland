/**
 * Long main-thread work as a generator that yields between its steps (TASK-706). The steps and their
 * order are the same however it is driven: `runSteps` runs them at once (capture, tests), `runSliced`
 * gives the page a turn whenever a slice is used up (interactive).
 */
export type Steps<T> = Generator<void, T, void>;

/** Work per turn, ms: leaves room for the loader / HUD frame at 60 fps. One step may run longer. */
export const SLICE_MS = 8;

export function runSteps<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

export interface SliceOptions {
  now: () => number;
  /** Give the page a turn; `nextTask` in the app. */
  pause: () => Promise<void>;
  sliceMs?: number;
  /** Aborted: stop at the next pause and throw. What the steps made so far is the caller's to free. */
  signal?: AbortSignal;
}

export async function runSliced<T>(steps: Steps<T>, o: SliceOptions): Promise<T> {
  const ms = o.sliceMs ?? SLICE_MS;
  try {
    for (;;) {
      const end = o.now() + ms;
      do {
        const r = steps.next();
        if (r.done) return r.value;
      } while (o.now() < end);
      await o.pause();
      o.signal?.throwIfAborted();
    }
  } finally {
    steps.return(undefined as never);
  }
}

let channel: MessageChannel | null = null;
const waiting: (() => void)[] = [];

/** Resolves in a new task. Not `setTimeout`: that is clamped to 4 ms, and to 1 s in a hidden tab. */
export function nextTask(): Promise<void> {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  const { port2 } = channel;
  return new Promise((resolve) => {
    waiting.push(resolve);
    port2.postMessage(null);
  });
}
