/**
 * Brand knowledge (TASK-738): `brands/<id>/BRAND.md` in the private home. Reading, the card and the
 * one write; the format itself is in `src/fleet/brand-file.ts` (the panel's mock needs it too).
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND } from '../src/content/brand.ts';
import { SECTION_IDS, cardOf, parseBrand } from '../src/fleet/brand-file.ts';
import type { BrandSections, FleetBrand } from '../src/fleet/protocol.ts';
import { stampFile, type PrivateHome } from './private.ts';

export { keyLike, parseBrand, renderBrand, setSection } from '../src/fleet/brand-file.ts';

const W = BRAND.why;
const rel = (id: string): string => `brands/${id}/BRAND.md`;
/** More bytes than a file of the panel can have. */
const FILE_MAX = SECTION_IDS.length * (BRAND.sectionMax + 100) * 4;

/**
 * The brand's own directory; it may not exist yet. Throws when the id is not one the bridge makes, or
 * when a link leads somewhere else: a run would be given that place.
 */
export function brandDir(home: PrivateHome, id: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(W.path);
  for (const d of ['brands', `brands/${id}`]) {
    const dir = join(home.dir, d);
    const s = lstatSync(dir, { throwIfNoEntry: false });
    if (!s) break;
    if (!s.isDirectory() || realpathSync(dir) !== join(realpathSync(home.dir), d))
      throw new Error(W.path);
  }
  return join(home.dir, 'brands', id);
}

export interface BrandFile {
  /** '' = none, or not readable (`why`). */
  text: string;
  stamp: string;
  /** Unset: `why` it is read-only. */
  sections?: BrandSections;
  why?: string;
}

/** Never throws: what is wrong with the file is in `why`. */
export function readBrandFile(home: PrivateHome, id: string): BrandFile {
  let stamp = '';
  const odd = (why: string): BrandFile => ({ text: '', stamp, why });
  let file: string;
  try {
    file = join(brandDir(home, id), 'BRAND.md');
  } catch {
    return odd(W.path);
  }
  stamp = stampFile(file);
  try {
    const s = lstatSync(file, { throwIfNoEntry: false });
    if (!s) return { text: '', stamp, sections: parseBrand('').ok };
    if (s.isSymbolicLink()) return odd(W.link);
    if (!s.isFile()) return odd(W.unreadable);
    if (s.size > FILE_MAX) return odd(W.big);
    const text = readFileSync(file, 'utf8');
    // an empty file is not "no file": nothing says who emptied it
    if (!text) return odd(W.form);
    const d = parseBrand(text);
    return { text, stamp, ...(d.ok ? { sections: d.ok } : { why: d.why }) };
  } catch {
    return odd(W.unreadable);
  }
}

/** Replaces the file; the caller has checked the text and that the file is still the one it saw. */
export function writeBrandFile(home: PrivateHome, id: string, text: string): void {
  brandDir(home, id);
  home.write(rel(id), text);
  if (readBrandFile(home, id).text !== text) throw new Error(W.disk);
}

/** One page about a brand, derived from its file by code, for the general agent. Never throws. */
export function brandCard(home: PrivateHome, brand: FleetBrand): string {
  const f = readBrandFile(home, brand.id);
  return cardOf(brand, f.sections && f.text, rel(brand.id));
}
