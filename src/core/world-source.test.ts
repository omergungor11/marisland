import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import { applyEdit, generateWorld, replay, type EditLog, type WorldData } from '../world/index.ts';
import { diffData } from './diff-data.ts';
import { transferList } from './transfer.ts';
import { createWorldSource, type WorldWorker } from './world-source.ts';

/** `world` through a real port with its transfer list: what `world.worker.ts` does. */
async function cross(world: WorldData): Promise<WorldData> {
  const { port1, port2 } = new MessageChannel();
  const got = new Promise<WorldData>((resolve) => port2.once('message', resolve));
  port1.postMessage(world, transferList(world) as never);
  const w = await got;
  port1.close();
  return w;
}

const brushes = (w: WorldData): EditLog => {
  const [a, b] = w.islands;
  return {
    v: 1,
    seed: w.seed,
    cmds: [
      { k: 'raise', x: a.cx + a.radius * 0.5, z: a.cz, r: 12, s: 3 },
      { k: 'lower', x: a.cx, z: a.cz + a.radius * 0.8, r: 14, s: 4 },
      { k: 'paint', x: b.cx, z: b.cz, r: 10, zone: 'forest' },
      { k: 'propRemove', id: 3 },
    ],
  };
};

describe('a world that crossed the worker boundary', () => {
  it.each([1001, 42, 3003, 1])('seed %i: every field equals a direct call', async (seed) => {
    const sent = generateWorld(seed);
    const world = await cross(sent);
    expect(diffData(world, generateWorld(seed))).toBeNull();
    // moved, not copied: the sender's arrays are gone, so nothing module-level may be among them
    expect(sent.height.data.length).toBe(0);
    expect(sent.props.x.length).toBe(0);
  });

  it('takes an edit log like a direct world, before and after', async () => {
    const direct = generateWorld(1001);
    const log = brushes(direct);
    const crossed = await cross(generateWorld(1001));
    const dirty = replay(direct, structuredClone(log));
    expect(replay(crossed, structuredClone(log))).toEqual(dirty);
    expect(dirty.chunks.length).toBeGreaterThan(0);
    expect(diffData(crossed, direct)).toBeNull();
    // an edited world crosses as well, and is still editable the same way
    const back = await cross(crossed);
    expect(diffData(back, direct)).toBeNull();
    const more = {
      k: 'smooth',
      x: log.cmds[0].k === 'raise' ? log.cmds[0].x : 0,
      z: 0,
      r: 9,
      s: 1,
    };
    applyEdit(back, { ...more } as never);
    applyEdit(direct, { ...more } as never);
    expect(diffData(back, direct)).toBeNull();
  });
});

describe('diffData', () => {
  const buf = new Float32Array([1, 2]);
  it.each<[string, unknown, unknown]>([
    ['value', { a: [1, 2] }, { a: [1, 3] }],
    ['negative zero', { a: 0 }, { a: -0 }],
    ['undefined key', { a: undefined }, {}],
    ['typed array byte', { a: new Uint8Array([1]) }, { a: new Uint8Array([2]) }],
    ['typed array type', { a: new Uint8Array(1) }, { a: new Int8Array(1) }],
    ['sharing', { a: buf, b: buf }, { a: buf.slice(), b: buf.slice() }],
    ['function', { a: Math.abs }, { a: Math.abs }],
  ])('sees a different %s', (_n, a, b) => expect(diffData(a, b)).not.toBeNull());
  it('accepts an equal graph', () =>
    expect(
      diffData(
        { a: buf, b: buf, c: { n: NaN } },
        { ...structuredClone({ a: buf, b: buf, c: { n: NaN } }) },
      ),
    ).toBeNull());
});

describe('createWorldSource', () => {
  afterEach(() => vi.restoreAllMocks());
  const world = (seed: number): WorldData => ({ seed }) as WorldData;

  function fake() {
    const made: (WorldWorker & { seed?: number; terminated: number })[] = [];
    const spawn = (): WorldWorker => {
      const w = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        terminated: 0,
        postMessage(seed: number) {
          (this as { seed?: number }).seed = seed;
        },
        terminate() {
          this.terminated++;
        },
      } as (typeof made)[number];
      made.push(w);
      return w;
    };
    const direct = vi.fn(world);
    return { made, spawn, direct };
  }
  const answer = (w: WorldWorker, seed: number): void =>
    w.onmessage?.({ data: world(seed) } as MessageEvent<WorldData>);

  it('uses a fresh worker per world and ends it', async () => {
    const { made, spawn, direct } = fake();
    const s = createWorldSource({ generate: direct, spawn });
    for (const seed of [7, 8]) {
      const p = s.generate(seed);
      const w = made[made.length - 1];
      expect(w.seed).toBe(seed);
      answer(w, seed);
      expect((await p).seed).toBe(seed);
      expect(w.terminated).toBe(1);
    }
    expect(s.last).toBe('worker');
    expect(made).toHaveLength(2);
    expect(direct).not.toHaveBeenCalled();
  });

  it('an abort ends the worker at once; a late answer is ignored', async () => {
    const { made, spawn, direct } = fake();
    const s = createWorldSource({ generate: direct, spawn });
    const ctl = new AbortController();
    const p = s.generate(7, ctl.signal);
    ctl.abort();
    await expect(p).rejects.toThrow();
    expect(made[0].terminated).toBe(1);
    expect(made[0].onmessage).toBeNull();
    expect(direct).not.toHaveBeenCalled();
    // an abort is no failure: the next world uses a worker again
    const q = s.generate(8);
    answer(made[1], 8);
    expect((await q).seed).toBe(8);
  });

  it.each<[string, (w: WorldWorker) => void]>([
    ['its script fails', (w) => w.onerror?.({ message: '', preventDefault() {} } as ErrorEvent)],
    ['the answer is unreadable', (w) => w.onmessageerror?.({} as MessageEvent)],
    ['it never answers', () => {}],
  ])('falls back to the main thread when %s, and stays there', async (_n, broken) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { made, spawn, direct } = fake();
    const s = createWorldSource({ generate: direct, spawn, limitMs: 20 });
    const p = s.generate(7);
    broken(made[0]);
    expect((await p).seed).toBe(7);
    expect(s.last).toBe('main');
    expect(made[0].terminated).toBe(1);
    expect((await s.generate(8)).seed).toBe(8);
    expect(made).toHaveLength(1);
    expect(direct).toHaveBeenCalledTimes(2);
  });

  it('falls back when no Worker can be constructed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = createWorldSource({
      generate: world,
      spawn: () => {
        throw new Error('blocked');
      },
    });
    expect((await s.generate(7)).seed).toBe(7);
    expect(s.last).toBe('main');
  });
});
