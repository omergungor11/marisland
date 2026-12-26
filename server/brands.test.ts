import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { leaveBrand, loadBrands, removeBrand, saveBrand } from './brands.ts';
import { createPrivateHome, type PrivateHome } from './private.ts';
import { addProject } from './projects.ts';

const tmp = mkdtempSync(join(tmpdir(), 'mar-brands-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** A home with the projects a, b and c. */
function fixture(): PrivateHome {
  const home = createPrivateHome(join(tmp, `h${n++}`));
  for (const name of ['a', 'b', 'c']) addProject(home, { name, dir: tmp });
  return home;
}
const owners = (home: PrivateHome): Record<string, string[]> =>
  Object.fromEntries(loadBrands(home).map((b) => [b.id, b.projects]));

describe('brands (TASK-737)', () => {
  it('creates and edits; what is not sent stays, the id never changes', () => {
    const home = fixture();
    const b = saveBrand(home, { name: ' Örnek Kahve ', color: '#AABBCC', projects: ['a', 'a'] })!;
    expect(b).toMatchObject({ id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['a'] });
    expect(saveBrand(home, { note: 'x' }, b.id)).toEqual({ ...b, note: 'x' });
    const { color: _c, ...plain } = b;
    expect(saveBrand(home, { name: 'Yeni Ad', note: '', color: '' }, b.id)).toEqual({
      ...plain,
      name: 'Yeni Ad',
    });
    expect(loadBrands(home)).toEqual([{ ...plain, name: 'Yeni Ad' }]);
    expect(saveBrand(home, { name: 'x' }, 'yok')).toBeUndefined();
  });

  it('a project is in at most one brand: naming it moves it', () => {
    const home = fixture();
    saveBrand(home, { name: 'Bir', projects: ['a', 'b'] });
    saveBrand(home, { name: 'Iki', projects: ['b'] });
    expect(owners(home)).toEqual({ bir: ['a'], iki: ['b'] });
    saveBrand(home, { projects: ['b', 'a', 'c'] }, 'bir');
    expect(owners(home)).toEqual({ bir: ['b', 'a', 'c'], iki: [] });
    expect(leaveBrand(home, 'a')).toBe(true);
    expect(leaveBrand(home, 'a')).toBe(false);
    expect(owners(home)).toEqual({ bir: ['b', 'c'], iki: [] });
  });

  it('refuses bad input and writes nothing', () => {
    const home = fixture();
    saveBrand(home, { name: 'Deneme Berber' });
    const text = readFileSync(join(home.dir, 'brands.json'), 'utf8');
    for (const [input, why] of [
      [null, /nesne/],
      [[], /nesne/],
      [{}, /ad /],
      [{ name: ' ' }, /ad /],
      [{ name: 'a'.repeat(61) }, /ad /],
      [{ name: 1 }, /ad /],
      [{ name: 'DENEME BERBER' }, /zaten/],
      [{ name: 'x', note: 'n'.repeat(201) }, /not /],
      [{ name: 'x', color: 'red' }, /renk/],
      [{ name: 'x', projects: 'a' }, /liste/],
      [{ name: 'x', projects: ['yok'] }, /proje/],
      [{ name: 'x', projects: [1] }, /proje/],
    ] as const)
      expect(() => saveBrand(home, input)).toThrow(why);
    expect(readFileSync(join(home.dir, 'brands.json'), 'utf8')).toBe(text);
  });

  it('removing unregisters: the directory stays, and no new brand gets its id', () => {
    const home = fixture();
    const b = saveBrand(home, { name: 'Örnek Kahve', projects: ['a'] })!;
    mkdirSync(join(home.dir, 'brands', b.id), { recursive: true });
    writeFileSync(join(home.dir, 'brands', b.id, 'BRAND.md'), 'x');
    expect(removeBrand(home, b.id)).toEqual(b);
    expect(removeBrand(home, b.id)).toBeUndefined();
    expect(readFileSync(join(home.dir, 'brands', b.id, 'BRAND.md'), 'utf8')).toBe('x');
    expect(saveBrand(home, { name: 'Örnek Kahve' })!.id).toBe('ornek-kahve-2');
  });

  it('a file that cannot be read shows as empty and is never written over', () => {
    const home = fixture();
    const file = join(home.dir, 'brands.json');
    for (const bad of ['{', '{"brands": [{"id": "x", "name": "X"}]}']) {
      writeFileSync(file, bad);
      expect(loadBrands(home)).toEqual([]);
      for (const f of [
        () => saveBrand(home, { name: 'x' }),
        () => removeBrand(home, 'x'),
        () => leaveBrand(home, 'a'),
      ])
        expect(f).toThrow('dokunulmadı');
      expect(readFileSync(file, 'utf8')).toBe(bad);
    }
  });
});
