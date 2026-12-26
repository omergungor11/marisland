/** The parts of the desk that need a clock (TASK-738); the flow itself is in `brand-bridge.test.ts`. */
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/content/brand.ts';
import type { FleetEvent } from '../src/fleet/protocol.ts';
import { createBrandDesk } from './brand-desk.ts';
import { saveBrand } from './brands.ts';
import { createPrivateHome } from './private.ts';
import { addProject } from './projects.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-desk-')));
afterEach(() => void vi.useRealTimers());
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
mkdirSync(join(tmp, 'site'));
mkdirSync(join(tmp, 'bin'));
// asked to end, it does not: only SIGKILL ends it
writeFileSync(join(tmp, 'bin/claude'), "#!/bin/sh\ntrap '' TERM\nwhile :; do sleep 0.05; done\n");
chmodSync(join(tmp, 'bin/claude'), 0o755);

const home = createPrivateHome(join(tmp, 'home'));
const site = addProject(home, { name: 'site', dir: join(tmp, 'site') });
const { id: brand } = saveBrand(home, { name: 'Örnek Kahve', projects: [site.id] })!;
function desk(now: () => number = () => 0) {
  const events: FleetEvent[] = [];
  const d = createBrandDesk({ home, learn: true, now, env: { PATH: `${tmp}/bin:/usr/bin:/bin` } });
  const client = { page: true, reply: (ev: FleetEvent) => void events.push(ev) };
  const known = () => events.flatMap((e) => (e.type === 'knowledge' ? [e.knowledge] : [])).at(-1)!;
  return { d, client, events, known };
}

describe('brand desk (TASK-738)', () => {
  it('a run that goes on too long is ended, one that does not listen is killed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { d, client, known } = desk();
    d.command({ op: 'open', brand }, client);
    d.command({ op: 'learn', brand }, client);
    vi.advanceTimersByTime(BRAND.run.timeoutMs - 1);
    expect(known().running).toBe(true);
    vi.advanceTimersByTime(1 + BRAND.run.killMs);
    await vi.waitFor(() => expect(known().failed).toBe(BRAND.why.timeout), 10_000);
    expect(known().running).toBeUndefined();
  }, 20_000);

  it('a preview runs out, and goes with its connection', () => {
    let now = 0;
    const { d, client, events, known } = desk(() => now);
    d.command({ op: 'open', brand }, client);
    const ask = (): string => {
      d.command(
        { op: 'preview', brand, base: known().stamp, sections: { who: 'Kahveci' } },
        client,
      );
      const e = events.at(-1)!;
      return e.type === 'knowledge-preview' ? e.preview.id : '';
    };
    let preview = ask();
    now = BRAND.previewMs + 1;
    expect(() => d.command({ op: 'apply', preview }, client)).toThrow(BRAND.why.preview);
    preview = ask();
    d.leave(client);
    expect(() => d.command({ op: 'apply', preview }, client)).toThrow(BRAND.why.preview);
    preview = ask();
    // any other command ends it too
    d.command({ op: 'open', brand }, client);
    expect(() => d.command({ op: 'apply', preview }, client)).toThrow(BRAND.why.preview);
    expect(known().text).toBe('');
  });
});
