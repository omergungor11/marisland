/* eslint-disable no-console */
/**
 * Frame times on the real GPU: `pnpm bench [--full] [--assert] [--runs=N] [--quality=low,medium,high]
 * [--flight=day,night,close] [--screen] [--port=4180] [--seed=1001] [--tag=name] [--no-build]` (TASK-704).
 * Builds into dist-bench[-tag]/, serves it on a strict port, opens the installed Chrome (Metal
 * ANGLE, vsync and frame limit off) at 1920×1080 DPR 1 and flies `api.perf()` once per quality and
 * flight, each on a fresh page. `--screen`: a MacBook window at DPR 2 with the governor running, as a
 * first visit has it (TASK-754). Writes shots/bench[-tag]/bench.json and prints the table.
 * Exit: 0 ok, 1 error or over a limit (`--assert`), 2 `--assert` on a loaded machine (not judged),
 * 130 interrupted. The preview server, the build and the browser are stopped on every path.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { resolve } from 'node:path';
import { chromium, type Browser } from 'playwright';
import type { PerfFlight, PerfResult } from '../src/capture/api.ts';
import { FRAME_LIMITS } from '../src/content/budgets.ts';
import { PERF_FLIGHTS } from '../src/content/governor.ts';
import {
  aggregate,
  FIXED,
  exitCode,
  formatTable,
  frameStats,
  isSoftwareRenderer,
  judge,
  loadGuard,
  parseArgs,
  SCREEN,
  type Flight,
  type Quality,
  type RunRecord,
} from './bench-lib.ts';

const ROOT = resolve(import.meta.dirname, '..');
const VITE = resolve(ROOT, 'node_modules/.bin/vite');
const CHROME_ARGS = [
  '--use-angle=metal',
  '--ignore-gpu-blocklist',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
  '--enable-precise-memory-info',
];
const READY_TIMEOUT_MS = 120_000;
const FLIGHT_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------- owned processes
const children = new Set<ChildProcess>();
let browser: Browser | undefined;
let interrupted = false;

/** Spawn in its own process group, so the whole tree can be stopped by the group id. */
function start(args: string[], stdio: 'ignore' | 'inherit'): ChildProcess {
  const child = spawn(VITE, args, {
    cwd: ROOT,
    stdio,
    detached: true,
    env: { ...process.env, VITE_BASE: '/' },
  });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

function killChildren(): void {
  for (const child of children) {
    if (!child.pid) continue;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
  children.clear();
}

async function cleanup(): Promise<void> {
  const b = browser;
  browser = undefined;
  killChildren();
  await b?.close().catch(() => {});
}

// Playwright kills a browser it launched when node exits, so a signal during launch is covered
process.on('exit', killChildren);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(sig, () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.error(`\nbench: ${sig}, stopping`);
    setTimeout(() => process.exit(130), 5000).unref();
    void cleanup().finally(() => process.exit(130));
  });

// ---------------------------------------------------------------- build and serve
async function build(outDir: string): Promise<void> {
  const child = start(['build', '--outDir', outDir, '--logLevel', 'warn'], 'inherit');
  const code = await new Promise((done) => child.on('exit', done));
  if (code !== 0) throw new Error('vite build failed');
}

const up = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

async function serve(outDir: string, port: number): Promise<string> {
  const base = `http://localhost:${port}/`;
  // never measure someone else's server: it may serve another build
  if (await up(base)) throw new Error(`port ${port} is already served; pick another with --port=`);
  const server = start(
    ['preview', '--port', String(port), '--strictPort', '--outDir', outDir],
    'ignore',
  );
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    if (await up(base)) return base;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`vite preview did not come up on port ${port}`);
}

// ---------------------------------------------------------------- one flight
let renderer = '';

async function fly(
  base: string,
  quality: Quality,
  flight: Flight,
  seed: number,
  screen: boolean,
): Promise<RunRecord> {
  if (!browser) throw new Error('no browser');
  const { presets, time } = PERF_FLIGHTS[flight];
  const q = new URLSearchParams({
    seed: String(seed),
    quality,
    intro: '0',
    fleet: '0',
    tour: '0',
    weather: 'clear',
  });
  const size = screen ? SCREEN : FIXED;
  if (!screen) q.set('dpr', '1');
  if (time !== null) q.set('time', String(time));
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.dpr,
  });
  try {
    const page = await context.newPage();
    await page.goto(`${base}?${q.toString()}`);
    await page.waitForFunction(
      '(() => { const m = window.__marisland; return !!(m && (m.ready || m.error)); })()',
      undefined,
      { timeout: READY_TIMEOUT_MS },
    );
    const boot = await page.evaluate<{ error: string | null; renderer: string; readyMs: number }>(
      '({ error: window.__marisland.error, renderer: window.__marisland.renderer, readyMs: performance.now() })',
    );
    if (boot.error) throw new Error(`app failed to start: ${boot.error}`);
    renderer = boot.renderer;
    if (isSoftwareRenderer(renderer))
      throw new Error(`software renderer "${renderer}": bench needs the real GPU`);
    const arg: PerfFlight = { presets, adapt: screen };
    let timer: NodeJS.Timeout | undefined;
    const r = await Promise.race([
      page.evaluate<PerfResult>(`window.__marisland.perf(${JSON.stringify(arg)})`),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('flight timed out')), FLIGHT_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));
    const heap = (): Promise<number> =>
      page.evaluate<number>('Math.round(performance.memory.usedJSHeapSize / 1048576)');
    const heapMB = await heap();
    const cdp = await context.newCDPSession(page);
    // twice: what the first one finalizes is freed by the second
    for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
    const liveMB = await heap();
    const frameMs = r.frameMs ?? [];
    const flownMs = frameMs.reduce((a, b) => a + b, 0);
    return {
      stats: frameStats(frameMs),
      cpuP50: r.cpuP50 ?? NaN,
      cpuP95: r.cpuP95 ?? NaN,
      gpuP50: r.gpuP50 ?? null,
      gpuP95: r.gpuP95 ?? null,
      gpuWall:
        r.gpuTotalMs === undefined || !flownMs
          ? null
          : Math.round((r.gpuTotalMs / flownMs) * 100) / 100,
      heapMB,
      liveMB,
      readyMs: Math.round(boot.readyMs),
      distMin: r.distMin ?? NaN,
      distMax: r.distMax ?? NaN,
      slow: r.slow ?? [],
    };
  } finally {
    await context.close().catch(() => {});
  }
}

// ---------------------------------------------------------------- main
async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const suffix = args.tag ? `-${args.tag}` : '';
  const outDir = `dist-bench${suffix}`;
  const out = resolve(ROOT, 'shots', `bench${suffix}`);
  // read before the build, which raises the load itself
  const before = loadavg()[0];

  if (args.build) await build(outDir);
  const base = await serve(outDir, args.port);
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: CHROME_ARGS,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  const chrome = browser.version();

  const records = new Map<string, RunRecord[]>();
  for (let run = 0; run < args.runs; run++)
    for (const quality of args.qualities)
      for (const flight of args.flights) {
        console.log(`bench: run ${run + 1}/${args.runs} · ${quality} · ${flight}`);
        const key = `${quality} ${flight}`;
        records.set(key, [
          ...(records.get(key) ?? []),
          await fly(base, quality, flight, args.seed, args.screen),
        ]);
      }
  const results = args.qualities.flatMap((quality) =>
    args.flights.map((flight) =>
      aggregate(quality, flight, records.get(`${quality} ${flight}`) ?? []),
    ),
  );
  const load = loadGuard(before, loadavg()[0]);
  const verdict = judge(results, load);

  mkdirSync(out, { recursive: true });
  const file = resolve(out, 'bench.json');
  writeFileSync(
    file,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        cpu: cpus()[0]?.model,
        renderer,
        chrome,
        seed: args.seed,
        screen: args.screen,
        load,
        limits: FRAME_LIMITS,
        verdict,
        results,
      },
      null,
      2,
    ),
  );

  const size = args.screen ? SCREEN : FIXED;
  console.log(
    `\n${renderer} · Chrome ${chrome} · ${size.width}×${size.height} @${size.dpr} · vsync off · times in ms`,
  );
  console.log(formatTable(results));
  console.log(
    `load (1 min) ${load.before.toFixed(1)} before, ${load.after.toFixed(1)} after` +
      (load.unreliable ? ` -> UNRELIABLE (above ${load.limit})` : ''),
  );
  if (verdict.status === 'unreliable')
    console.log(args.assert ? 'assert: not judged (unreliable)' : 'limits: not judged');
  else
    console.log(
      verdict.failures.length
        ? `over the limits:\n  ${verdict.failures.join('\n  ')}`
        : 'limits: ok',
    );
  console.log(file);
  return exitCode(args.assert, verdict);
}

main()
  .then(async (code) => {
    await cleanup();
    process.exitCode = code;
  })
  .catch(async (e: unknown) => {
    // a signal closes the browser under main(): the handler exits, nothing to report
    if (interrupted) return;
    console.error(`bench: ${e instanceof Error ? e.message : String(e)}`);
    await cleanup();
    process.exitCode = 1;
  });
