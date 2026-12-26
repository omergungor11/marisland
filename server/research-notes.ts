/**
 * The research notes a route can go by instead of new research (TASK-740): the `.md` files in the
 * Research island's `knowledge/`, through the knowledge base's own listing (no links, nothing outside).
 * A name the model gives is only ever compared with this list, never used as a path.
 */
import type { FleetBrand } from '../src/fleet/protocol.ts';
import { foldSearch } from '../src/fleet/search-fold.ts';
import { kbDoc, kbTree } from './kb.ts';

const DIR = 'island:research/knowledge/';

export interface ResearchNote {
  /** Path below `knowledge/`. */
  file: string;
  title: string;
  /** When it was written: the date it carries (name, title, frontmatter), never later than its mtime. */
  at: number;
  text: string;
}

/**
 * `mtime` alone is not its age: a fresh checkout makes every file new. So the newest date written in
 * the note's name, title or `date` / `updated` counts when it is older; without one it is the mtime.
 */
export function noteTime(mtime: number, texts: readonly (string | undefined)[]): number {
  const written = texts
    .flatMap((t) => t?.match(/\b20\d\d-\d\d-\d\d\b/g) ?? [])
    .map((d) => Date.parse(d))
    .filter((t) => !Number.isNaN(t));
  return written.length ? Math.min(mtime, Math.max(...written)) : mtime;
}

/** Newest first. A file that cannot be read, or goes away meanwhile, is not there. */
export function researchNotes(root: string): ResearchNote[] {
  let files: string[] = [];
  try {
    files = kbTree(root, {}).files.map((f) => f.path);
  } catch {
    // no list: a route then starts with research
  }
  const out: ResearchNote[] = [];
  for (const path of files) {
    if (!path.startsWith(DIR) || !path.endsWith('.md') || path.endsWith('/README.md')) continue;
    try {
      const doc = kbDoc(root, {}, path);
      if (!doc) continue;
      const file = path.slice(DIR.length);
      const { title, mtime } = doc.file;
      const { date, updated } = doc.frontmatter;
      out.push({ file, title, at: noteTime(mtime, [file, title, date, updated]), text: doc.text });
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => b.at - a.at || (a.file < b.file ? -1 : 1));
}

/** Notes the agent of `brand` may hear of: none that names another brand. The general one hears of all. */
export function notesFor(
  notes: readonly ResearchNote[],
  brands: readonly FleetBrand[],
  brand: string | undefined,
): ResearchNote[] {
  if (brand === undefined) return [...notes];
  const others = brands
    .filter((b) => b.id !== brand)
    .flatMap((b) => [b.id, b.name])
    .map(foldSearch);
  return notes.filter((n) => {
    const all = foldSearch(`${n.file}\n${n.title}\n${n.text}`);
    return !others.some((o) => all.includes(o));
  });
}
