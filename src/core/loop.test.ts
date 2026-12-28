import { afterEach, describe, expect, it, vi } from 'vitest';
import { Loop } from './loop.ts';

/** Run the live loop on a screen of `hz` for one second; returns the frame deltas the systems saw. */
function second(hz: number, minFrameMs?: () => number): number[] {
  const queue: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => queue.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const loop = new Loop({ manual: false, render: () => {}, minFrameMs });
  const dts: number[] = [];
  loop.add({ name: 'probe', update: (dt) => void dts.push(dt) });
  loop.start();
  for (let i = 0; i <= hz; i++) queue.shift()?.((i * 1000) / hz);
  loop.stop();
  return dts.slice(1);
}

describe('Loop frame rate limit', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws every frame without a limit', () => {
    expect(second(60)).toHaveLength(60);
    expect(second(120, () => 0)).toHaveLength(120);
  });

  it('draws 30 frames a second on 60 and 120 Hz, and no time is lost', () => {
    for (const hz of [60, 120]) {
      const dts = second(hz, () => 1000 / 30);
      expect(dts).toHaveLength(30);
      expect(dts.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    }
  });
});
