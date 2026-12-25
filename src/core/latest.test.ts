import { describe, expect, it } from 'vitest';
import { createLatest } from './latest.ts';

/** A job that finishes when told to, and records what ran, ended and was cut short. */
function rig() {
  const log: string[] = [];
  const open: { req: string; done: () => void; fail: (e: Error) => void }[] = [];
  const latest = createLatest<string>(
    (req, signal) =>
      new Promise((resolve, reject) => {
        log.push(`run ${req}`);
        signal.addEventListener('abort', () => {
          log.push(`cut ${req}`);
          reject(new Error('aborted'));
        });
        open.push({
          req,
          done: () => {
            log.push(`end ${req}`);
            resolve();
          },
          fail: reject,
        });
      }),
  );
  const turn = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return { latest, log, open, turn };
}

describe('createLatest', () => {
  it('the last of overlapping requests wins and settles every caller', async () => {
    const { latest, log, open, turn } = rig();
    const settled: string[] = [];
    const all = ['a', 'b', 'c'].map((r) => latest.request(r).then(() => settled.push(r)));
    await turn();
    expect(log).toEqual(['run a', 'cut a', 'run c']);
    expect(settled).toEqual([]);
    expect(latest.pending).toBe('c');
    open[1].done();
    await Promise.all(all);
    expect(settled).toEqual(['a', 'b', 'c']);
    expect(latest.pending).toBeNull();
  });

  it('runs a request made while the previous one settles', async () => {
    const { latest, log, open, turn } = rig();
    const again = latest.request('a').then(() => latest.request('b'));
    open[0].done();
    await turn();
    open[1].done();
    await again;
    expect(log).toEqual(['run a', 'end a', 'run b', 'end b']);
  });

  it('pause cuts the job; resume runs it again, or a newer request', async () => {
    const { latest, log, open, turn } = rig();
    const p = latest.request('a');
    latest.pause();
    await turn();
    expect(latest.pending).toBe('a');
    latest.resume();
    await turn();
    expect(log).toEqual(['run a', 'cut a', 'run a']);
    latest.pause();
    void latest.request('b');
    latest.resume();
    await turn();
    expect(log.slice(3)).toEqual(['cut a', 'run b']);
    open[2].done();
    await p;
  });

  it('a request made while paused waits for resume', async () => {
    const { latest, log, open, turn } = rig();
    latest.pause();
    const p = latest.request('a');
    await turn();
    expect(log).toEqual([]);
    latest.resume();
    await turn();
    open[0].done();
    await p;
    expect(log).toEqual(['run a', 'end a']);
  });

  it('a failure reaches the caller and does not block the next request', async () => {
    const { latest, open, turn } = rig();
    const p = latest.request('a');
    open[0].fail(new Error('boom'));
    await expect(p).rejects.toThrow('boom');
    const q = latest.request('b');
    await turn();
    open[1].done();
    await q;
  });

  it('dispose cuts the job and lets callers go, also while paused', async () => {
    const one = rig();
    const p = one.latest.request('a');
    one.latest.dispose();
    await p;
    expect(one.log).toEqual(['run a', 'cut a']);
    await one.latest.request('b');
    expect(one.log).toHaveLength(2);

    const two = rig();
    two.latest.pause();
    const q = two.latest.request('a');
    await two.turn();
    two.latest.dispose();
    await q;
    expect(two.log).toEqual([]);
  });
});
