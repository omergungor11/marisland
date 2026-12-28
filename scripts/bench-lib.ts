/**
 * Pure parts of `pnpm bench` (TASK-704): argument parsing, frame statistics, the load guard, the
 * limit verdict and the printed table. No process, browser or clock in here.
 */
import type { SlowFrame } from '../src/capture/api.ts';
import { BUDGETS, FRAME_LIMITS } from '../src/content/budgets.ts';
import { PERF_BUCKETS_MS, PERF_FLIGHTS } from '../src/content/governor.ts';
import { percentile } from '../src/core/governor.ts';

export type Quality = 'low' | 'medium' | 'high';
export type Flight = keyof typeof PERF_FLIGHTS;

const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];
const FLIGHTS = Object.keys(PERF_FLIGHTS) as Flight[];

/** 1-minute load average above this makes a result `unreliable`. */
export const LOAD_LIMIT = 8;

/** What a flight is drawn on, CSS px. `SCREEN`: a browser window on the 14" MacBook Pro (D-242). */
export const FIXED = { width: 1920, height: 1080, dpr: 1 } as const;
export const SCREEN = { width: 1512, height: 860, dpr: 2 } as const;

export interface BenchArgs {
  qualities: Quality[];
  flights: Flight[];
  runs: number;
  assert: boolean;
  /** A visitor's screen (`SCREEN`) with the governor running, instead of a fixed size and DPR 1. */
  screen: boolean;
  build: boolean;
  port: number;
  seed: number;
  tag: string;
}

function list<T extends string>(name: string, value: string, allowed: readonly T[]): T[] {
  const items = value.split(',');
  for (const v of items)
    if (!allowed.includes(v as T)) throw new Error(`unknown ${name} "${v}" (${allowed.join('|')})`);
  return [...new Set(items as T[])];
}

function integer(name: string, value: string, min: number, max: number): number {
  const n = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(n >= min && n <= max))
    throw new Error(`--${name} must be a whole number ${min}..${max}, got "${value}"`);
  return n;
}

export function parseArgs(argv: readonly string[]): BenchArgs {
  const a: BenchArgs = {
    qualities: [...QUALITIES],
    flights: ['day'],
    runs: 1,
    assert: false,
    screen: false,
    build: true,
    port: 4180,
    seed: 1001,
    tag: '',
  };
  let full = false;
  let flight = false;
  for (const arg of argv) {
    // pnpm passes a literal `--` through
    if (arg === '--') continue;
    const eq = arg.indexOf('=');
    const key = eq < 0 ? arg : arg.slice(0, eq);
    const value = eq < 0 ? null : arg.slice(eq + 1);
    if (value === null && key === '--assert') a.assert = true;
    else if (value === null && key === '--screen') a.screen = true;
    else if (value === null && key === '--no-build') a.build = false;
    else if (value === null && key === '--full') full = true;
    else if (value !== null && key === '--quality') a.qualities = list('quality', value, QUALITIES);
    else if (value !== null && key === '--flight') {
      a.flights = list('flight', value, FLIGHTS);
      flight = true;
    } else if (value !== null && key === '--runs') a.runs = integer('runs', value, 1, 20);
    else if (value !== null && key === '--port') a.port = integer('port', value, 1024, 65535);
    else if (value !== null && key === '--seed') a.seed = integer('seed', value, 0, 4294967295);
    else if (value !== null && key === '--tag' && /^[\w-]+$/.test(value)) a.tag = value;
    else throw new Error(`bad argument "${arg}"`);
  }
  if (full && flight) throw new Error('--full and --flight are exclusive');
  if (full) a.flights = [...FLIGHTS];
  return a;
}

export interface FrameStats {
  frames: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  over16: number;
  over33: number;
  over50: number;
}

export function frameStats(frameMs: readonly number[]): FrameStats {
  const sorted = Float64Array.from(frameMs);
  const n = sorted.length;
  const over = (limit: number): number => frameMs.filter((ms) => ms > limit).length;
  return {
    frames: n,
    p50: percentile(sorted, n, 0.5),
    p95: percentile(sorted, n, 0.95),
    p99: percentile(sorted, n, 0.99),
    max: percentile(sorted, n, 1),
    over16: over(PERF_BUCKETS_MS.frame),
    over33: over(PERF_BUCKETS_MS.slow),
    over50: over(PERF_BUCKETS_MS.stall),
  };
}

/** One flight of one quality, one page load. */
export interface RunRecord {
  stats: FrameStats;
  cpuP50: number;
  cpuP95: number;
  /** Null without the timer extension. */
  gpuP50: number | null;
  gpuP95: number | null;
  /**
   * Summed GPU queries / flight duration. With vsync off the queries of frames in flight overlap,
   * so each also counts its neighbours' work: above 1 the GPU columns are not a per-frame cost.
   */
  gpuWall: number | null;
  /**
   * `performance.memory.usedJSHeapSize` right after the flight, the number `jsHeapMB` limits: V8's heap
   * plus the array buffers, with whatever garbage has not been collected yet (TASK-709).
   */
  heapMB: number;
  /** The same after a forced GC: what the page really holds. */
  liveMB: number;
  readyMs: number;
  distMin: number;
  distMax: number;
  slow: SlowFrame[];
}

export type Metrics = FrameStats &
  Pick<
    RunRecord,
    'cpuP50' | 'cpuP95' | 'gpuP50' | 'gpuP95' | 'gpuWall' | 'heapMB' | 'liveMB' | 'readyMs'
  >;

export interface Result {
  quality: Quality;
  flight: Flight;
  median: Metrics;
  min: Metrics;
  max: Metrics;
  runs: RunRecord[];
}

export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Median and spread (min / max per metric) over the runs of one quality and flight. */
export function aggregate(quality: Quality, flight: Flight, runs: RunRecord[]): Result {
  const flat: Metrics[] = runs.map(({ stats, slow: _slow, distMin: _a, distMax: _b, ...rest }) => ({
    ...stats,
    ...rest,
  }));
  const pick = (f: (v: number[]) => number): Metrics => {
    const out = {} as Record<keyof Metrics, number | null>;
    for (const key of Object.keys(flat[0]) as (keyof Metrics)[]) {
      const v = flat.map((m) => m[key]).filter((x): x is number => x !== null);
      out[key] = v.length ? f(v) : null;
    }
    return out as Metrics;
  };
  return {
    quality,
    flight,
    median: pick(median),
    min: pick((v) => Math.min(...v)),
    max: pick((v) => Math.max(...v)),
    runs,
  };
}

export interface Load {
  before: number;
  after: number;
  limit: number;
  unreliable: boolean;
}

export function loadGuard(before: number, after: number, limit = LOAD_LIMIT): Load {
  return { before, after, limit, unreliable: before > limit || after > limit };
}

export const isSoftwareRenderer = (renderer: string): boolean =>
  renderer === '' || /swiftshader|llvmpipe|software/i.test(renderer);

export interface Verdict {
  status: 'pass' | 'fail' | 'unreliable';
  failures: string[];
}

/** Limits are judged on the median run. A loaded machine gets no verdict either way. */
export function judge(results: readonly Result[], load: Load): Verdict {
  if (load.unreliable) return { status: 'unreliable', failures: [] };
  const failures: string[] = [];
  for (const r of results) {
    const at = `${r.quality} ${r.flight}`;
    const { jsHeapMB } = BUDGETS[r.quality];
    if (r.median.heapMB > jsHeapMB)
      failures.push(`${at}: JS heap ${fmt(r.median.heapMB)} MB > ${jsHeapMB} MB`);
    const limit = FRAME_LIMITS[r.quality];
    if (!limit) continue;
    if (r.median.p95 > limit.p95Ms)
      failures.push(`${at}: p95 ${fmt(r.median.p95)} ms > ${limit.p95Ms} ms`);
    if (r.median.max > limit.maxMs)
      failures.push(`${at}: slowest frame ${fmt(r.median.max)} ms > ${limit.maxMs} ms`);
  }
  return { status: failures.length ? 'fail' : 'pass', failures };
}

/** 0 passed (or nothing asserted), 1 over a limit, 2 asserted but the machine was too loaded. */
export function exitCode(assert: boolean, verdict: Verdict): number {
  if (!assert || verdict.status === 'pass') return 0;
  return verdict.status === 'fail' ? 1 : 2;
}

const fmt = (v: number | null): string =>
  v === null ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(1);

/** Printed under the table when the GPU queries provably overlapped. */
export const GPU_OVERLAP_NOTE =
  '* gpu/wall > 1: the timer queries overlapped (vsync off), so gpu50 / gpu95 read high; no limit is judged on them';

const COLUMNS: readonly [string, keyof Metrics][] = [
  ['frames', 'frames'],
  ['p50', 'p50'],
  ['p95', 'p95'],
  ['p99', 'p99'],
  ['max', 'max'],
  ['>16.7', 'over16'],
  ['>33', 'over33'],
  ['>50', 'over50'],
  ['cpu50', 'cpuP50'],
  ['cpu95', 'cpuP95'],
  ['gpu50', 'gpuP50'],
  ['gpu95', 'gpuP95'],
  ['gpu/wall', 'gpuWall'],
  ['heapMB', 'heapMB'],
  ['liveMB', 'liveMB'],
  ['readyMs', 'readyMs'],
];

/** Median rows; with more than one run, `min` / `max` rows under each. */
export function formatTable(results: readonly Result[]): string {
  const rows: string[][] = [['quality', 'flight', ...COLUMNS.map(([h]) => h)]];
  const row = (a: string, b: string, m: Metrics): void => {
    const overlap = (m.gpuWall ?? 0) > 1;
    rows.push([
      a,
      b,
      ...COLUMNS.map(([, k]) =>
        overlap && (k === 'gpuP50' || k === 'gpuP95') ? `${fmt(m[k])}*` : fmt(m[k]),
      ),
    ]);
  };
  for (const r of results) {
    row(r.quality, r.flight, r.median);
    if (r.runs.length > 1) {
      row('', 'min', r.min);
      row('', 'max', r.max);
    }
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((c) => c[i].length)));
  const table = rows
    .map((c) => c.map((v, i) => (i < 2 ? v.padEnd(width[i]) : v.padStart(width[i]))).join('  '))
    .join('\n');
  return results.some((r) => (r.max.gpuWall ?? 0) > 1) ? `${table}\n${GPU_OVERLAP_NOTE}` : table;
}
