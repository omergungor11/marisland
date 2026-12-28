/**
 * TASK-760: what Dosyalar shows: projects, brands, notes, knowledge and reports as one list, newest
 * first, with the numbers on its filters and what a search found. Pure, no DOM.
 */
import { FILES as T, type FileKind } from '../content/files.ts';
import { THEMES } from '../content/themes.ts';
import type { KbTreeResponse } from './kb.ts';
import type {
  FleetBrand,
  FleetIsland,
  FleetProject,
  FleetSession,
  KbFile,
  KbFileKind,
  KbHit,
} from './protocol.ts';
import { findFolded } from './search-fold.ts';
import { relTime } from './sessions.ts';

export interface FileRow {
  /** `rapor:` (today's computed report), `proje:<id>`, `marka:<id>`, `dosya:<KbFile.path>`. */
  key: string;
  kind: FileKind;
  title: string;
  /** Whose it is, in words; '' = nobody's (a project without a brand). */
  owner: string;
  /** `FileOwner.id`, '' = none. */
  ownerId: string;
  island: FleetIsland | null;
  /** When it changed (a project, a brand: when work last happened in it). */
  at: number;
  when: string;
  /** Matching lines of its text, at most `FILES.search.lines`. */
  lines: KbHit[];
  /** Matching lines that are not in `lines`. */
  moreLines: number;
}

export interface FileOwner {
  id: string;
  name: string;
  group: 'islands' | 'brands' | 'shared';
}

export interface FilesInput extends KbTreeResponse {
  sessions: ReadonlyMap<string, FleetSession>;
  projects: readonly FleetProject[];
  brands: readonly FleetBrand[];
  /** The fleet's state is known: today's report can be computed. */
  report: boolean;
  now: number;
  tzMin: number;
}

export interface FilesQuery {
  kind: 'hepsi' | FileKind;
  /** `FileOwner.id`, '' = everybody's. */
  owner: string;
  /** '' = no search. */
  text: string;
  /** Matching lines of the bridge's search for `text`; null: no answer (only titles count). */
  hits: readonly KbHit[] | null;
}

export interface FilesView {
  rows: FileRow[];
  /** What each kind filter would show, under this owner and this search. */
  counts: Record<'hepsi' | FileKind, number>;
  /** Everybody who owns something, whatever the filters. */
  owners: FileOwner[];
  /** Results of the search without any filter. */
  found: number;
}

export const REPORT_KEY = 'rapor:';

export const fileKindOf = (kind: KbFileKind): FileKind =>
  kind === 'memory' ? 'not' : kind === 'report' ? 'rapor' : 'bilgi';

const SLUG = /^[\p{L}\d]+([-_.][\p{L}\d]+)*$/u;

/** The title as something to read: one that is only the file's name gets its spaces back. */
export function fileTitle(f: Pick<KbFile, 'title' | 'path'>): string {
  const t = f.title.trim();
  const known = T.names[t];
  if (known) return known;
  if (!SLUG.test(t) || t === t.toLocaleUpperCase('tr')) return t;
  // a date keeps its dashes
  const words = t.replace(/(?<=\D)[-_.]|[-_.](?=\D)/g, ' ');
  return words.charAt(0).toLocaleUpperCase('tr') + words.slice(1);
}

/** A line of a file as one reads it: without its markdown. */
export const plainLine = (text: string): string =>
  text
    .replace(/^\s*(#{1,6}\s+|>\s?|[-*]\s+|\d+[.)]\s+)/, '')
    .replace(
      /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
      (_, name: string, label?: string) => label ?? name,
    )
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1$2')
    .trim();

function ownerOf(f: KbFile, i: FilesInput): FileOwner {
  const s = i.sources.find((x) => x.id === f.source);
  const island = f.island ?? s?.island;
  return island
    ? { id: f.source, name: THEMES[island].displayName, group: 'islands' }
    : { id: f.source, name: T.owner.names[f.source] ?? s?.label ?? f.source, group: 'shared' };
}

type Entry = FileRow & { from: FileOwner | null; also: string };

function entries(i: FilesInput): Entry[] {
  const last = new Map<string, number>();
  for (const s of i.sessions.values())
    if (s.project) last.set(s.project, Math.max(last.get(s.project) ?? 0, s.updatedAt));
  const row = (
    r: Pick<FileRow, 'key' | 'kind' | 'title' | 'at'> & { island?: FleetIsland },
    from: FileOwner | null,
    also = '',
  ): Entry => ({
    ...r,
    island: r.island ?? null,
    owner: from?.name ?? '',
    ownerId: from?.id ?? '',
    when: relTime(r.at, i.now, i.tzMin),
    lines: [],
    moreLines: 0,
    from,
    also,
  });
  const brandOwner = (b: FleetBrand): FileOwner => ({
    id: `marka:${b.id}`,
    name: b.name,
    group: 'brands',
  });
  const out: Entry[] = [];
  if (i.report)
    out.push({
      ...row({ key: REPORT_KEY, kind: 'rapor', title: T.today, at: i.now }, null),
      owner: T.todayOwner,
    });
  for (const p of i.projects) {
    const b = i.brands.find((x) => x.projects.includes(p.id));
    const at = last.get(p.id) ?? p.createdAt;
    out.push(
      row(
        { key: `proje:${p.id}`, kind: 'proje', title: p.name, at },
        b ? brandOwner(b) : null,
        `${p.note ?? ''}\n${p.dir}`,
      ),
    );
  }
  for (const b of i.brands) {
    const at = Math.max(b.createdAt, ...b.projects.map((p) => last.get(p) ?? 0));
    out.push(
      row({ key: `marka:${b.id}`, kind: 'marka', title: b.name, at }, brandOwner(b), b.note),
    );
  }
  for (const f of i.files) {
    const from = ownerOf(f, i);
    out.push(
      row(
        {
          key: `dosya:${f.path}`,
          kind: fileKindOf(f.kind),
          title: fileTitle(f),
          at: f.mtime,
          ...(f.island ? { island: f.island } : {}),
        },
        from,
        `${f.title}\n${f.description ?? ''}`,
      ),
    );
  }
  return out;
}

export function buildFiles(i: FilesInput, q: FilesQuery): FilesView {
  const all = entries(i);
  const owners = new Map<string, FileOwner>();
  for (const e of all) if (e.from) owners.set(e.from.id, e.from);
  const order = { islands: 0, brands: 1, shared: 2 };

  const text = q.text.trim();
  const inTitle = new Set<string>();
  let found = all;
  if (text) {
    const hits = new Map<string, KbHit[]>();
    for (const h of q.hits ?? []) {
      const list = hits.get(h.path);
      if (list) list.push(h);
      else hits.set(h.path, [h]);
    }
    found = all.flatMap((e) => {
      const mine = e.key.startsWith('dosya:') ? hits.get(e.key.slice('dosya:'.length)) : undefined;
      const title = findFolded(e.title, text) !== null;
      if (title) inTitle.add(e.key);
      else if (!mine && !findFolded(e.also, text)) return [];
      // line 0 is the file's head: it is not part of the text one reads
      const body = (mine ?? [])
        .filter((h) => h.line > 0)
        .map((h) => ({ ...h, text: plainLine(h.text) }))
        .filter((h) => h.text !== e.title);
      const lines = body.slice(0, T.search.lines);
      return [{ ...e, lines, moreLines: body.length - lines.length }];
    });
  }
  const owned = q.owner ? found.filter((e) => e.ownerId === q.owner) : found;
  const counts = { hepsi: owned.length, proje: 0, marka: 0, not: 0, bilgi: 0, rapor: 0 };
  for (const e of owned) counts[e.kind]++;
  const rank = (e: Entry): number =>
    text ? (inTitle.has(e.key) ? 0 : 1) : e.key === REPORT_KEY ? 0 : 1;
  const rows = owned
    .filter((e) => q.kind === 'hepsi' || e.kind === q.kind)
    .sort((a, b) => rank(a) - rank(b) || b.at - a.at || (a.key < b.key ? -1 : 1))
    .map(({ from: _from, also: _also, ...r }) => r);
  return {
    rows,
    counts,
    owners: [...owners.values()].sort(
      (a, b) => order[a.group] - order[b.group] || a.name.localeCompare(b.name, 'tr'),
    ),
    found: text ? found.length : 0,
  };
}
