/**
 * TASK-748: `pnpm dev` serves the files of the repo root to every page on this machine, and with `--host` to the
 * network. The private home and the session logs lie below that root. The real config on an invented root.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import config from '../vite.config.ts';

let dir = '';
let dev: ViteDevServer;

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-dev-')));
  for (const [file, text] of [
    ['open.json', '{"a":"herkese açık"}'],
    ['fleet-private/projects.json', '{"projects":["Örnek Kahve"]}'],
    ['fleet-private/brands/ornek/BRAND.md', 'Örnek Kahve'],
    ['fleet/runs/index.json', '{"prompt":"Örnek Kahve"}'],
    ['.env', 'KEY=Örnek Kahve'],
  ]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  dev = await createServer({
    configFile: false,
    root: dir,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: { ...config.server, host: '127.0.0.1', port: 0, watch: null, hmr: false, ws: false },
  });
  await dev.listen();
}, 30_000);
afterAll(async () => {
  await dev?.close();
  rmSync(dir, { recursive: true, force: true });
});

it('does not hand out the private home, the session logs or .env', async () => {
  const { port } = dev.httpServer!.address() as { port: number };
  const get = async (path: string): Promise<string> =>
    (await fetch(`http://127.0.0.1:${port}${path}`)).text();
  expect(await get('/open.json')).toContain('herkese açık');
  for (const path of [
    '/fleet-private/projects.json',
    '/fleet-private/projects.json?import',
    '/fleet-private/projects.json?raw',
    '/Fleet-Private/projects.json',
    '/%66leet-private/projects.json',
    '/fleet-private/brands/ornek/BRAND.md',
    `/@fs${dir}/fleet-private/projects.json`,
    '/fleet/runs/index.json',
    '/.env',
  ])
    expect(await get(path), path).not.toContain('Örnek');
}, 30_000);
