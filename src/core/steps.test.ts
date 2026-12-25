import { describe, expect, it } from 'vitest';
import { nextTask, runSliced, runSteps, type Steps } from './steps.ts';

function* count(n: number, log: number[], closed?: () => void): Steps<number> {
  try {
    for (let i = 0; i < n; i++) {
      log.push(i);
      yield;
    }
    return n;
  } finally {
    closed?.();
  }
}

describe('steps', () => {
  it('runs the same steps at once or in slices', async () => {
    const a: number[] = [];
    const b: number[] = [];
    let t = 0;
    let pauses = 0;
    expect(runSteps(count(10, a))).toBe(10);
    const r = await runSliced(count(10, b), {
      now: () => t++, // every step takes 1 ms
      sliceMs: 4,
      pause: async () => void pauses++,
    });
    expect(r).toBe(10);
    expect(b).toEqual(a);
    expect(pauses).toBe(2);
  });

  it('an abort stops at the next pause and closes the generator', async () => {
    const ctl = new AbortController();
    const log: number[] = [];
    let closed = false;
    const run = runSliced(
      count(10, log, () => (closed = true)),
      { now: () => 0, sliceMs: 0, pause: async () => ctl.abort(), signal: ctl.signal },
    );
    await expect(run).rejects.toThrow();
    expect(log).toEqual([0]);
    expect(closed).toBe(true);
  });

  it('nextTask resolves in call order, after the current task', async () => {
    const seen: string[] = [];
    const a = nextTask().then(() => seen.push('a'));
    const b = nextTask().then(() => seen.push('b'));
    await Promise.resolve();
    expect(seen).toEqual([]);
    await Promise.all([a, b]);
    expect(seen).toEqual(['a', 'b']);
  });
});
