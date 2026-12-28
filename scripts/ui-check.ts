/**
 * `pnpm ui:check [--only=ID,ID] [--shots|--folds] [--port=4186]` (TASK-761): opens every view of the panel, the
 * command card, the narrow card, the timeline and the terminal strip at four sizes and fails on text
 * under 13 px, a target under 32 px, things on top of each other, a page wider than the screen, and
 * words a person who sees the panel for the first time cannot know. About a minute; not part of CI.
 * Its page is built in memory and served from it: no server, and `--port` is one nobody listens on
 * ("no bridge"). `--shots` writes a picture of each view to `shots/ui-check/`, `--folds`
 * the same with every fold open.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { build, type Rolldown } from 'vite';
import type { CheckView, Finding } from '../src/debug/ui-check-types.ts';
import { checkViews, EXCEPTIONS, RULES, SIZES } from './ui-check-rules.ts';

const ROOT = resolve(import.meta.dirname, '..');
const opt = (k: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = opt('only')?.split(',');
const FOLDS = process.argv.includes('--folds');
const SHOTS = FOLDS || process.argv.includes('--shots');
const NO_BRIDGE = Number(opt('port') ?? 4186);
const OUT = resolve(ROOT, 'shots/ui-check');
/** Under `.localhost` the page counts as secure (`crypto.randomUUID`). */
const ORIGIN = 'http://ui-check.localhost';
/** The whole run ends after this long, whatever hangs (ms). */
const LIMIT = 240_000;

async function files(): Promise<Map<string, string | Uint8Array>> {
  const r = (await build({
    root: ROOT,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      rolldownOptions: { input: resolve(ROOT, 'src/debug/ui-check-page.ts') },
    },
  })) as Rolldown.RolldownOutput;
  const m = new Map<string, string | Uint8Array>();
  let entry = '';
  for (const f of r.output) {
    m.set(`/${f.fileName}`, f.type === 'chunk' ? f.code : f.source);
    if (f.type === 'chunk' && f.isEntry) entry = f.fileName;
  }
  const css = [...m.keys()].filter((k) => k.endsWith('.css'));
  m.set(
    '/',
    `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css.map((c) => `<link rel="stylesheet" href="${c}">`).join('')}<body><div id="app"></div><script type="module" src="/${entry}"></script></body></html>`,
  );
  return m;
}

const TYPES: Record<string, string> = {
  js: 'text/javascript',
  css: 'text/css',
  woff2: 'font/woff2',
  woff: 'font/woff',
};

type Row = Finding & { view: string; size: string };

async function runSize(
  browser: Browser,
  served: Map<string, string | Uint8Array>,
  [width, height]: readonly [number, number],
  views: readonly CheckView[],
  rows: Row[],
): Promise<void> {
  const size = `${width}x${height}`;
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  let view = '';
  page.on('pageerror', (e) =>
    rows.push({ kind: 'word', where: 'page error', what: e.message, view, size }),
  );
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = served.get(path);
    if (body === undefined) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: path === '/' ? 'text/html' : (TYPES[path.split('.').pop() ?? ''] ?? ''),
      body: typeof body === 'string' ? body : Buffer.from(body),
    });
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction('!!window.__uiCheck', null, { timeout: 20_000 });
  await page.evaluate('window.__uiCheck.ready');
  for (const v of views) {
    view = v.id;
    const args = `${JSON.stringify(v)},${NO_BRIDGE}`;
    const found = (await page.evaluate(
      `window.__uiCheck.run(${args},${JSON.stringify(RULES)})`,
    )) as Finding[];
    rows.push(...found.map((f) => ({ ...f, view, size })));
    if (!SHOTS) continue;
    await page.evaluate(`window.__uiCheck.open(${args})`);
    if (FOLDS) await page.evaluate('window.__uiCheck.unfold()');
    await page.screenshot({ path: resolve(OUT, `${v.id}-${size}.png`) });
  }
  await page.close();
}

const t0 = performance.now();
const timer = setTimeout(() => {
  console.error(`ui:check: not done after ${LIMIT / 1000} s`);
  process.exit(2);
}, LIMIT);
const views = checkViews().filter((v) => !only || only.includes(v.id));
if (!views.length) throw new Error(`no view named ${only?.join(', ')}`);
if (SHOTS) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
}
const served = await files();
const browser = await chromium.launch();
const rows: Row[] = [];
// three pages at a time
const queue = [...SIZES];
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let s = queue.shift(); s; s = queue.shift())
      await runSize(browser, served, s, views, rows);
  }),
);
await browser.close();
clearTimeout(timer);

const groups = new Map<string, Row[]>();
for (const r of rows) {
  const k = `${r.kind.padEnd(8)}${r.where}`;
  groups.set(k, [...(groups.get(k) ?? []), r]);
}
for (const [k, rs] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
  const at = [...new Set(rs.map((r) => r.size))].join(' ');
  const on = [...new Set(rs.map((r) => r.view))];
  console.info(
    `${k}\n    ${rs[0].what}\n    ${at} · ${on.slice(0, 4).join(', ')}${on.length > 4 ? ` +${on.length - 4}` : ''}`,
  );
}
const kinds = ['text', 'target', 'overlap', 'wide', 'word'] as const;
const exceptions = Object.values(EXCEPTIONS).reduce<number>((n, o) => n + Object.keys(o).length, 0);
console.info(
  `ui:check: ${views.length} views × ${SIZES.length} sizes in ${((performance.now() - t0) / 1000).toFixed(0)} s, ${exceptions} exceptions; ${groups.size ? kinds.map((k) => `${k} ${[...groups.values()].filter((g) => g[0].kind === k).length}`).join(', ') : 'nothing found'}`,
);
process.exit(groups.size ? 1 : 0);
