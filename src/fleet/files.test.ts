import { beforeAll, describe, expect, it } from 'vitest';
import { FILES as T } from '../content/files.ts';
import { FLEET } from '../content/fleet.ts';
import { createFleetClient, type FleetStore } from './client.ts';
import {
  buildFiles,
  fileKindOf,
  fileTitle,
  plainLine,
  type FilesInput,
  type FilesQuery,
} from './files.ts';
import type { KbTreeResponse } from './kb.ts';
import { createKbMock } from './kb-mock.ts';
import type { KbFile } from './protocol.ts';

const NOW = FLEET.captureNow;
const kb = createKbMock(1001, NOW);
let store: FleetStore;
let tree: KbTreeResponse;

const input = (o: Partial<FilesInput> = {}): FilesInput => ({
  sessions: store.sessions,
  projects: [...store.projects.values()],
  brands: store.brands ?? [],
  files: tree.files,
  sources: tree.sources,
  report: true,
  now: NOW,
  tzMin: 180,
  ...o,
});
const ask = (o: Partial<FilesQuery> = {}): FilesQuery => ({
  kind: 'hepsi',
  owner: '',
  text: '',
  hits: null,
  ...o,
});

beforeAll(async () => {
  store = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
  tree = await kb.tree();
});

describe('Dosyalar (TASK-760)', () => {
  it('one list: everything once, today’s report first, then the newest', () => {
    const f = buildFiles(input(), ask());
    const n = tree.files.length + store.projects.size + (store.brands?.length ?? 0) + 1;
    expect(f.rows).toHaveLength(n);
    expect(new Set(f.rows.map((r) => r.key)).size).toBe(n);
    expect(f.rows[0]).toMatchObject({ key: 'rapor:', kind: 'rapor', title: T.today });
    const at = f.rows.slice(1).map((r) => r.at);
    expect([...at].sort((a, b) => b - a)).toEqual(at);
  });

  it('the filters count what they would show', () => {
    const f = buildFiles(input(), ask());
    expect(f.counts.hepsi).toBe(f.rows.length);
    for (const [kind] of T.kinds) {
      const only = buildFiles(input(), ask({ kind }));
      expect(only.rows).toHaveLength(f.counts[kind]);
      // choosing a kind does not change the numbers on the others
      expect(only.counts).toEqual(f.counts);
    }
    expect(f.counts.proje + f.counts.marka + f.counts.not + f.counts.bilgi + f.counts.rapor).toBe(
      f.counts.hepsi,
    );
  });

  it('a row says what it is, whose and when: no path, no size, no English tag', () => {
    for (const r of buildFiles(input(), ask()).rows) {
      expect(T.kind[r.kind]).toBeTruthy();
      const said = `${r.title} ${r.owner} ${r.when}`;
      expect(said).not.toMatch(/\.(md|json)\b|\/|\bKB\b|\b(feedback|reference|user|project)\b/);
      expect(r.title).not.toMatch(/^[a-z0-9]+(-[a-z0-9]+)+$/);
    }
  });

  it('whose it is: an island, a brand (its project too), or shared', () => {
    const all = buildFiles(input(), ask());
    const names = all.owners.map((o) => o.name);
    expect(names).toContain('Coding');
    expect(names).toContain('Örnek Kahve');
    expect(names).toContain(T.owner.names.fleet);
    const coding = all.owners.find((o) => o.name === 'Coding')!;
    const mine = buildFiles(input(), ask({ owner: coding.id }));
    expect(mine.rows.length).toBeGreaterThan(2);
    expect(mine.rows.every((r) => r.owner === 'Coding')).toBe(true);
    expect(mine.counts.hepsi).toBe(mine.rows.length);
    // the list of owners stays whole, so another one can be picked
    expect(mine.owners).toEqual(all.owners);
    const brand = all.owners.find((o) => o.name === 'Örnek Kahve')!;
    expect(
      buildFiles(input(), ask({ owner: brand.id }))
        .rows.map((r) => r.key)
        .sort(),
    ).toEqual(['marka:ornek-kahve', 'proje:kahve-sitesi']);
  });

  it('a search finds titles and content; titles first, the lines under their file', async () => {
    const text = 'gölge';
    const f = buildFiles(input(), ask({ text, hits: await kb.search(text) }));
    expect(f.rows[0].title).toBe('Gölge acne: iskele');
    expect(f.rows.length).toBeGreaterThan(1);
    const night = f.rows.find((r) => r.title === 'Gece kareleri')!;
    expect(night.lines.length).toBeGreaterThan(0);
    expect(night.lines.length).toBeLessThanOrEqual(T.search.lines);
    expect(night.lines.every((l) => l.line > 0)).toBe(true);
    expect(f.found).toBe(f.rows.length);
  });

  it('a search finds projects, brands and the report by their names, without the bridge', () => {
    const keys = (text: string) =>
      buildFiles(input(), ask({ text, hits: [] })).rows.map((r) => r.key);
    expect(keys('KAHVE')).toEqual(
      expect.arrayContaining(['proje:kahve-sitesi', 'marka:ornek-kahve']),
    );
    expect(keys('bugünün')).toEqual(['rapor:']);
    // a title that reads as words is found by those words
    expect(keys('ikon seti')).toEqual(['dosya:island:design/memory/ikon-seti.md']);
  });

  it('nothing found under the filter says how much there is outside it', async () => {
    const hits = await kb.search('kahve');
    const f = buildFiles(input(), ask({ kind: 'rapor', text: 'kahve', hits }));
    expect(f.rows).toHaveLength(0);
    expect(f.found).toBeGreaterThan(0);
  });

  it('a project changed when work last happened in it', () => {
    const f = buildFiles(input(), ask({ kind: 'proje' }));
    const last = Math.max(
      ...[...store.sessions.values()]
        .filter((s) => s.project === 'marisland')
        .map((s) => s.updatedAt),
    );
    expect(f.rows.find((r) => r.key === 'proje:marisland')!.at).toBe(last);
    const quiet = buildFiles(input({ sessions: new Map() }), ask({ kind: 'proje' }));
    const p = store.projects.get('marisland')!;
    expect(quiet.rows.find((r) => r.key === 'proje:marisland')!.at).toBe(p.createdAt);
  });

  it('a matching line reads as text, and is not the title again', async () => {
    expect(plainLine('- [[golge-acne]] — **çizgili** gölge, `shadow.bias` ve *normalBias*')).toBe(
      'golge-acne — çizgili gölge, shadow.bias ve normalBias',
    );
    expect(plainLine('## Düzeltme')).toBe('Düzeltme');
    expect(plainLine('> [belge](docs/a.md) | 3 * 4')).toBe('belge | 3 * 4');
    const text = 'gölge';
    const f = buildFiles(input(), ask({ text, hits: await kb.search(text) }));
    const note = f.rows.find((r) => r.title === 'Gölge acne: iskele')!;
    expect(note.lines.map((l) => l.text)).not.toContain(note.title);
    expect(f.rows.flatMap((r) => r.lines).every((l) => !/\*\*|\[\[|`/.test(l.text))).toBe(true);
  });

  it('a title that is only a file name reads as words', () => {
    const file = (path: string, title: string): KbFile => ({
      path,
      source: 'fleet',
      kind: 'memory',
      title,
      mtime: 0,
      size: 1,
    });
    expect(fileTitle(file('a/haftalik-rapor-akisi.md', 'haftalik-rapor-akisi'))).toBe(
      'Haftalik rapor akisi',
    );
    expect(fileTitle(file('a/ikon_seti.md', 'ikon_seti'))).toBe('İkon seti');
    expect(fileTitle(file('a/2026-12-21-gece.md', '2026-12-21-gece'))).toBe('2026-12-21 gece');
    expect(fileTitle(file('a/MEMORY.md', 'MEMORY'))).toBe(T.names.MEMORY);
    expect(fileTitle(file('a/x.md', 'Gölge acne: iskele'))).toBe('Gölge acne: iskele');
    expect(fileTitle(file('a/x.md', 'Pages-deploy ayarı'))).toBe('Pages-deploy ayarı');
  });

  it('kinds in the user’s words', () => {
    expect(fileKindOf('memory')).toBe('not');
    expect(fileKindOf('report')).toBe('rapor');
    for (const k of ['knowledge', 'claude', 'config', 'doc', 'other'] as const)
      expect(fileKindOf(k)).toBe('bilgi');
  });

  it('no bridge yet: no files, no report, no zeros that look like an answer', () => {
    const f = buildFiles(
      input({ files: [], sources: [], projects: [], brands: [], report: false }),
      ask(),
    );
    expect(f.rows).toHaveLength(0);
    expect(f.owners).toHaveLength(0);
  });
});
