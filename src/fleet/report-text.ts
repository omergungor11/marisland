/**
 * TASK-744: the parts of a session's final report the panel shows without the log (`fleet/CLAUDE.md`
 * "Rapor biçimi"). Pure: the bridge parses, the browser tidies. The text is model output: everything
 * stays plain text, cut to size, without the machine's paths.
 */
import { JOB_REPORT as L } from '../content/session-view.ts';
import type { FleetReport } from './protocol.ts';

/** A home or system directory of the machine, up to the first blank or quote. */
const MACHINE_PATH =
  /(?<![\w.:/-])(?:~|[A-Za-z]:\\Users|\/(?:Users|home|private|var|tmp|Volumes|opt|srv|mnt|root))(?=[/\\])[^\s'"`<>()[\]{},;]*/g;

/** `/Users/x/work/repo/src/a.ts` → `…/src/a.ts`; a home directory alone says nothing of its owner. */
export function tidyPaths(text: string): string {
  return text.replace(MACHINE_PATH, (path) => {
    const parts = path.split(/[/\\]+/).filter((p) => p && p !== '~' && !/^[A-Za-z]:$/.test(p));
    // the root and the user's name are never shown (`~` is already gone)
    const skip = path.startsWith('~') ? 0 : /^(Users|home)$/i.test(parts[0] ?? '') ? 2 : 1;
    const rest = parts.slice(skip);
    return rest.length ? `…/${rest.slice(-L.pathTail).join('/')}` : '…';
  });
}

/** At most `max` characters, cut between words. */
export function clipWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
  // one very long word: cut inside it rather than keep almost nothing
  return `${(at > max / 2 ? head.slice(0, at) : head).trimEnd()}…`;
}

/** Markdown marks off, links to their words. */
const plain = (line: string): string =>
  line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .trimEnd();

/** TASK-764, the first line of `## Özet`: `Durum: bitti`, or `Durum: eksik — <ne eksik>`. */
const STATE = /^\s*(?:[-*+]\s+)?[*_`]*durum[*_`]*\s*:[*_`\s]*(bitti|eksik)(?![\p{L}\p{N}])(.*)$/iu;

/** The lines without it. `missing`: it says the work is not finished, and what is left ('' unnamed). */
export function readState(lines: readonly string[]): {
  lines: string[];
  stated: boolean;
  missing?: string;
} {
  const found = lines.flatMap((l) => {
    const m = STATE.exec(l);
    return m ? [{ open: m[1].toLowerCase() === 'eksik', rest: m[2] }] : [];
  });
  const open = found.filter((f) => f.open);
  return {
    lines: lines.filter((l) => !STATE.test(l)),
    stated: found.length > 0,
    ...(open.length
      ? {
          missing: open
            .map((f) => plain(f.rest.replace(/^[\s—–\-:,.*_`]+/, '')).trim())
            .filter(Boolean)
            .join(' '),
        }
      : {}),
  };
}

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;

type Section = 'summary' | 'files' | 'next';

function sectionOf(title: string): Section | null {
  const t = title.toLocaleLowerCase('tr');
  if (/^(özet|ozet|summary)(?![\p{L}])/u.test(t)) return 'summary';
  if (/^(değişen|degisen) dosyalar/.test(t)) return 'files';
  if (/^hq\s*['’]?\s*(ya|ye)? (öneri|oneri)/.test(t)) return 'next';
  return null;
}

/** The lines of each known section; the last one of a name wins. A heading inside a fence is text. */
function sections(text: string): Partial<Record<Section, string[]>> {
  const out: Partial<Record<Section, string[]>> = {};
  let cur: string[] | null = null;
  let level = 0;
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    const h = fenced ? null : HEADING.exec(line);
    if (h) {
      const name = sectionOf(h[2]);
      // a deeper heading stays inside the section
      if (name) {
        cur = out[name] = [];
        level = h[1].length;
      } else if (h[1].length <= level || /^(→|->)/.test(h[2])) cur = null;
      continue;
    }
    cur?.push(line);
  }
  return out;
}

const block = (lines: readonly string[] | undefined, max: number): string | undefined => {
  const text = (lines ?? [])
    .map(plain)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? clipWords(tidyPaths(text), max) : undefined;
};

/** undefined: the report has none of the three headings (or nothing under them). */
export function parseReport(finalText: string): FleetReport | undefined {
  const s = sections(finalText.slice(0, L.scanMax));
  const summary = block(s.summary && readState(s.summary).lines, L.summaryMax);
  const next = block(s.next, L.nextMax);
  const raw = (s.files ?? []).filter((l) => l.trim());
  const items = (raw.some((l) => MARKER.test(l)) ? raw.filter((l) => MARKER.test(l)) : raw)
    .map((l) => tidyPaths(plain(l.replace(MARKER, ''))).trim())
    .filter((l) => l && !/^(yok|—|-)\.?$/i.test(l));
  if (!summary && !next && !items.length) return undefined;
  return {
    ...(summary ? { summary } : {}),
    ...(items.length ? { files: items.slice(0, L.files).map((l) => clipWords(l, L.fileMax)) } : {}),
    ...(items.length > L.files ? { moreFiles: items.length - L.files } : {}),
    ...(next ? { next } : {}),
  };
}
