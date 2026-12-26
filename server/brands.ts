/**
 * Brands (TASK-737): `brands.json` in the private home. A brand groups registered projects, a project
 * belongs to at most one. `brands/<id>/` beside it is the brand's own directory (later tasks).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { FleetBrand } from '../src/fleet/protocol.ts';
import { foldSearch } from '../src/fleet/search-fold.ts';
import { freeId, slug, type PrivateHome } from './private.ts';
import { loadProjects } from './projects.ts';

const FILE = 'brands.json';

const isBrand = (v: unknown): boolean => {
  const b = (v ?? {}) as Record<string, unknown>;
  return (
    typeof b.id === 'string' &&
    typeof b.name === 'string' &&
    Array.isArray(b.projects) &&
    b.projects.every((p) => typeof p === 'string')
  );
};
const read = (home: PrivateHome): FleetBrand[] => home.list(FILE, 'brands', isBrand);
const save = (home: PrivateHome, brands: readonly FleetBrand[]): void =>
  home.save(FILE, 'brands', brands);

/** For display: a file that cannot be read shows as empty. Every change refuses to touch it. */
export function loadBrands(home: PrivateHome): FleetBrand[] {
  try {
    return read(home);
  } catch {
    return [];
  }
}

/**
 * Creates a brand, or edits `id` (a field that is not sent stays, '' clears note and color). Projects
 * named here leave the brand they were in. Throws an Error with the message the panel shows;
 * undefined: no brand `id`.
 */
export function saveBrand(home: PrivateHome, input: unknown, id?: string): FleetBrand | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw new Error('istek bir nesne olmalı');
  const o = input as Record<string, unknown>;
  const brands = read(home);
  const old = id === undefined ? undefined : brands.find((b) => b.id === id);
  if (id !== undefined && !old) return undefined;

  const name = o.name === undefined ? (old?.name ?? '') : o.name;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60)
    throw new Error('ad 1-60 karakter olmalı');
  if (brands.some((b) => b !== old && foldSearch(b.name) === foldSearch(name.trim())))
    throw new Error('bu adla bir marka zaten var');
  const note = o.note ?? old?.note ?? '';
  if (typeof note !== 'string' || note.length > 200)
    throw new Error('not en çok 200 karakter olabilir');
  const color = o.color ?? old?.color ?? '';
  if (typeof color !== 'string' || (color && !/^#[0-9a-f]{6}$/i.test(color)))
    throw new Error('renk #RRGGBB olmalı');
  const projects = o.projects ?? old?.projects ?? [];
  if (!Array.isArray(projects)) throw new Error('projects bir liste olmalı');
  const known = new Set(loadProjects(home).map((p) => p.id));
  if (o.projects !== undefined && !projects.every((p) => typeof p === 'string' && known.has(p)))
    throw new Error('proje bulunamadı');

  const brand: FleetBrand = {
    // the directory of a removed brand is still there: its id must not lead a new brand into it
    id:
      old?.id ??
      freeId(
        slug(name, 'marka'),
        (x) => brands.some((b) => b.id === x) || existsSync(join(home.dir, 'brands', x)),
      ),
    name: name.trim(),
    ...(color ? { color } : {}),
    ...(note ? { note } : {}),
    projects: [...new Set(projects as string[])],
    createdAt: old?.createdAt ?? Date.now(),
  };
  const next = brands.map((b) =>
    b === old ? brand : { ...b, projects: b.projects.filter((p) => !brand.projects.includes(p)) },
  );
  save(home, old ? next : [...next, brand]);
  return brand;
}

/** Unregisters only: its projects and its directory stay. Undefined: no such brand. */
export function removeBrand(home: PrivateHome, id: string): FleetBrand | undefined {
  const brands = read(home);
  const gone = brands.find((b) => b.id === id);
  if (gone)
    save(
      home,
      brands.filter((b) => b !== gone),
    );
  return gone;
}

/**
 * Takes a project out of its brand; true when it was in one. Called before the project itself goes: the
 * other order could leave its id behind for the next project of that name.
 */
export function leaveBrand(home: PrivateHome, project: string): boolean {
  const brands = read(home);
  if (!brands.some((b) => b.projects.includes(project))) return false;
  save(
    home,
    brands.map((b) => ({ ...b, projects: b.projects.filter((p) => p !== project) })),
  );
  return true;
}
