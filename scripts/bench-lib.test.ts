import { describe, expect, it } from 'vitest';
import {
  aggregate,
  exitCode,
  formatTable,
  frameStats,
  isSoftwareRenderer,
  judge,
  loadGuard,
  median,
  parseArgs,
  type Quality,
  type RunRecord,
} from './bench-lib.ts';

const run = (frameMs: number[]): RunRecord => ({
  stats: frameStats(frameMs),
  cpuP50: 2,
  cpuP95: 3,
  gpuP50: null,
  gpuP95: null,
  gpuWall: null,
  heapMB: 110,
  liveMB: 90,
  readyMs: 1000,
  distMin: 20,
  distMax: 800,
  slow: [],
});
const flat = (ms: number): number[] => Array<number>(100).fill(ms);
const result = (quality: Quality, ...runs: number[][]) => aggregate(quality, 'day', runs.map(run));
const quiet = loadGuard(1, 2);

describe('frameStats', () => {
  it('takes nearest-rank percentiles and counts frames over each bucket', () => {
    const ms = [...Array.from({ length: 96 }, (_, i) => 1 + i / 10), 16.7, 20, 40, 80];
    const s = frameStats(ms);
    expect(s.frames).toBe(100);
    expect(s.p50).toBeCloseTo(5.9);
    expect(s.p95).toBeCloseTo(10.4);
    expect(s.p99).toBe(40);
    expect(s.max).toBe(80);
    // 16.7 itself is not over 16.7
    expect([s.over16, s.over33, s.over50]).toEqual([3, 2, 1]);
  });

  it('does not reorder the trace', () => {
    const ms = [30, 10, 20];
    frameStats(ms);
    expect(ms).toEqual([30, 10, 20]);
  });
});

describe('runs', () => {
  it('medians odd and even counts', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('reports the median and the spread, keeping a missing GPU timer as null', () => {
    const r = result('medium', flat(10), flat(30), flat(12));
    expect([r.min.p95, r.median.p95, r.max.p95]).toEqual([10, 12, 30]);
    expect(r.median.gpuP95).toBeNull();
    expect(formatTable([r]).split('\n')).toHaveLength(4);
    expect(formatTable([result('low', flat(10))]).split('\n')).toHaveLength(2);
  });
});

describe('GPU columns', () => {
  it('are marked when the queries overlapped', () => {
    const gpu = (gpuWall: number) =>
      formatTable([
        aggregate('medium', 'day', [{ ...run(flat(9)), gpuP50: 22, gpuP95: 40, gpuWall }]),
      ]);
    expect(gpu(2.1)).toMatch(/22\*.*40\*.*\n\* gpu\/wall > 1/s);
    expect(gpu(0.9)).not.toContain('*');
  });
});

describe('load guard', () => {
  it('is unreliable when either reading is above the limit', () => {
    expect(loadGuard(8, 8).unreliable).toBe(false);
    expect(loadGuard(8.1, 1).unreliable).toBe(true);
    expect(loadGuard(1, 50).unreliable).toBe(true);
  });

  it('gives no verdict on a loaded machine, and --assert does not exit 0', () => {
    for (const ms of [5, 200]) {
      const v = judge([result('medium', flat(ms))], loadGuard(60, 60));
      expect(v).toEqual({ status: 'unreliable', failures: [] });
      expect(exitCode(true, v)).toBe(2);
      expect(exitCode(false, v)).toBe(0);
    }
  });
});

describe('limits', () => {
  it('passes under them', () => {
    const v = judge([result('medium', flat(16)), result('high', flat(16.7))], quiet);
    expect(v.status).toBe('pass');
    expect(exitCode(true, v)).toBe(0);
  });

  it('fails on p95 and on one frame over 50 ms', () => {
    const v = judge([result('medium', flat(20)), result('high', [...flat(5), 51])], quiet);
    expect(v.failures).toEqual([
      'medium day: p95 20 ms > 16.7 ms',
      'high day: slowest frame 51 ms > 50 ms',
    ]);
    expect(exitCode(true, v)).toBe(1);
    expect(exitCode(false, v)).toBe(0);
  });

  it('fails on a JS heap over the budget, low included', () => {
    const heavy = (q: Quality, heapMB: number) =>
      aggregate(q, 'day', [{ ...run(flat(5)), heapMB }]);
    expect(judge([heavy('low', 120), heavy('medium', 180)], quiet).status).toBe('pass');
    expect(judge([heavy('low', 121), heavy('medium', 181)], quiet).failures).toEqual([
      'low day: JS heap 121 MB > 120 MB',
      'medium day: JS heap 181 MB > 180 MB',
    ]);
  });

  it('judges the median run, and low has no frame-time limit', () => {
    expect(judge([result('medium', flat(10), flat(90), flat(11))], quiet).status).toBe('pass');
    expect(judge([result('low', flat(90))], quiet).status).toBe('pass');
  });
});

describe('isSoftwareRenderer', () => {
  it('rejects SwiftShader and an unknown renderer', () => {
    expect(isSoftwareRenderer('ANGLE (Google, Vulkan (SwiftShader Device), SwiftShader)')).toBe(
      true,
    );
    expect(isSoftwareRenderer('')).toBe(true);
    expect(isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M5)')).toBe(false);
  });
});

describe('parseArgs', () => {
  it('takes --screen, off by default', () => {
    expect(parseArgs([]).screen).toBe(false);
    expect(parseArgs(['--screen']).screen).toBe(true);
  });

  it('defaults to three qualities and the day flight', () => {
    expect(parseArgs([])).toMatchObject({
      qualities: ['low', 'medium', 'high'],
      flights: ['day'],
      runs: 1,
      assert: false,
      build: true,
      port: 4180,
    });
  });

  it('reads every option', () => {
    const a = parseArgs([
      '--',
      '--full',
      '--screen',
      '--assert',
      '--no-build',
      '--runs=3',
      '--port=4181',
      '--seed=42',
      '--tag=t704',
      '--quality=high,medium,high',
    ]);
    expect(a).toEqual({
      qualities: ['high', 'medium'],
      flights: ['day', 'night', 'close'],
      runs: 3,
      assert: true,
      screen: true,
      build: false,
      port: 4181,
      seed: 42,
      tag: 't704',
    });
    expect(parseArgs(['--flight=close,night']).flights).toEqual(['close', 'night']);
  });

  it.each([
    '--quality=ultra',
    '--flight=',
    '--runs=0',
    '--runs=2.5',
    '--runs',
    '--port=80',
    '--tag=../x',
    '--assert=1',
    '--gpu',
    'full',
  ])('rejects %s', (arg) => {
    expect(() => parseArgs([arg])).toThrow();
  });

  it('rejects --full with --flight', () => {
    expect(() => parseArgs(['--full', '--flight=day'])).toThrow(/exclusive/);
  });
});
