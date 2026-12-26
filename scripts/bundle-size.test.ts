import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { BUNDLE } from '../src/content/budgets.ts';

/** TASK-708: what only some visitors need stays out of the first download. */
const ON_DEMAND = [
  'src/ui/fleet-ui.ts',
  'src/ui/desk.ts',
  'src/ui/inspector.ts',
  'src/ui/board.ts',
  'src/world/generate.ts',
  'src/world/gen/settlements.ts',
  'src/content/shots.ts',
];

describe('bundle', () => {
  it('keeps the on-demand modules out of the first download, and that under its budget', async () => {
    const out = await build({
      configFile: resolve('vite.config.ts'),
      logLevel: 'silent',
      build: { write: false },
    });
    const output = [out].flat().flatMap((o) => ('output' in o ? o.output : []));
    const chunks = new Map(
      output.flatMap((c) => (c.type === 'chunk' ? [[c.fileName, c] as const] : [])),
    );
    const initial = new Set([...chunks.values()].filter((c) => c.isEntry).map((c) => c.fileName));
    for (const name of initial) for (const i of chunks.get(name)!.imports) initial.add(i);
    expect(initial.size).toBeGreaterThan(0);

    let gzip = 0;
    const modules: string[] = [];
    for (const name of initial) {
      const chunk = chunks.get(name)!;
      gzip += gzipSync(chunk.code).length;
      modules.push(...chunk.moduleIds.map((id) => id.replaceAll('\\', '/')));
    }
    const all = [...chunks.values()].flatMap((c) =>
      c.moduleIds.map((id) => id.replaceAll('\\', '/')),
    );
    for (const path of ON_DEMAND) {
      expect(
        all.some((id) => id.endsWith(path)),
        `${path} is not in the build`,
      ).toBe(true);
      expect(
        modules.some((id) => id.endsWith(path)),
        `${path} is in the first download`,
      ).toBe(false);
    }
    expect(gzip / 1000).toBeLessThan(BUNDLE.initialGzipKB);
  });
});
