/**
 * Knowledge-base data layer of the admin window (M43, TASK-585): the bridge's read-only KB routes
 * (`protocol.ts`, the `KbSource` comment block) behind one small interface, plus the pure helpers
 * the window uses (tab filter, stale check, `[[link]]` lookup, hit grouping, dir shortening).
 * No three.js, no DOM.
 */
import { ADMIN, type AdminTab } from '../content/fleet.ts';
import type { FleetMode } from './client.ts';
import { createKbMock } from './kb-mock.ts';
import type {
  FleetBrand,
  FleetProject,
  KbDoc,
  KbFile,
  KbFileKind,
  KbHit,
  KbSource,
} from './protocol.ts';

export interface KbTreeResponse {
  sources: KbSource[];
  files: KbFile[];
}
export interface ProjectInput {
  name: string;
  dir: string;
  note?: string;
}
/** TASK-737. `projects` = all projects of the brand; they leave the one they were in. */
export interface BrandInput {
  name?: string;
  projects?: string[];
}
export interface KbApi {
  /** Rejects when the bridge cannot be reached. */
  tree(): Promise<KbTreeResponse>;
  /** null: no such file (404). */
  doc(path: string): Promise<KbDoc | null>;
  search(q: string): Promise<KbHit[]>;
  /** `project` on 201, `error` on 400 (or when the bridge is unreachable). */
  addProject(input: ProjectInput): Promise<{ project?: FleetProject; error?: string }>;
  /** Unregisters a project (its directory stays); `error` when the bridge refused or is gone. */
  removeProject(id: string): Promise<{ error?: string }>;
  /** Creates a brand, or changes the sent fields of brand `id`; `brands` = all of them afterwards. */
  saveBrand(input: BrandInput, id?: string): Promise<{ brands?: FleetBrand[]; error?: string }>;
}

/** `ws://host:port/ws` → `http://host:port` (`wss` → `https`). */
export function httpBaseOf(wsUrl: string): string {
  const u = new URL(wsUrl);
  return `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}`;
}

/** `key`: the bridge's, as this tab has it now (TASK-752). */
export function createKbApi(
  httpBase: string,
  send: typeof fetch = (...a) => fetch(...a),
  key: () => string = () => '',
): KbApi {
  const f = (url: string, init: { method?: string; json?: object } = {}): Promise<Response> => {
    const k = key();
    return send(url, {
      ...(init.method ? { method: init.method } : {}),
      headers: {
        ...(k ? { authorization: `Bearer ${k}` } : {}),
        ...(init.json ? { 'content-type': 'application/json' } : {}),
      },
      ...(init.json ? { body: JSON.stringify(init.json) } : {}),
    });
  };
  const get = async <T>(path: string): Promise<T> => {
    const r = await f(`${httpBase}${path}`);
    if (!r.ok) throw new Error(`kb ${path}: ${r.status}`);
    return (await r.json()) as T;
  };
  return {
    tree: () => get<KbTreeResponse>('/api/kb/tree'),
    async doc(path) {
      const r = await f(`${httpBase}/api/kb/file?path=${encodeURIComponent(path)}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`kb file: ${r.status}`);
      return (await r.json()) as KbDoc;
    },
    search: async (q) =>
      (await get<{ hits: KbHit[] }>(`/api/kb/search?q=${encodeURIComponent(q)}`)).hits,
    async addProject(input) {
      try {
        const r = await f(`${httpBase}/api/projects`, {
          method: 'POST',
          json: input,
        });
        const body = (await r.json().catch(() => ({}))) as {
          project?: FleetProject;
          error?: string;
        };
        if (r.ok && body.project) return { project: body.project };
        return { error: body.error ?? `HTTP ${r.status}` };
      } catch {
        return { error: ADMIN.kb.offline };
      }
    },
    async saveBrand(input, id) {
      try {
        const r = await f(`${httpBase}/api/brands${id ? `/${encodeURIComponent(id)}` : ''}`, {
          method: id ? 'PATCH' : 'POST',
          json: input,
        });
        const body = (await r.json().catch(() => ({}))) as {
          brands?: FleetBrand[];
          error?: string;
        };
        if (r.ok && body.brands) return { brands: body.brands };
        return { error: body.error ?? `HTTP ${r.status}` };
      } catch {
        return { error: ADMIN.kb.offline };
      }
    },
    async removeProject(id) {
      try {
        const r = await f(`${httpBase}/api/projects/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        if (r.ok) return {};
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        return { error: body.error ?? `HTTP ${r.status}` };
      } catch {
        return { error: ADMIN.kb.offline };
      }
    },
  };
}

/** The KB the window reads: the bridge (live), the deterministic mock (mock), null (off). */
export function createKb(
  mode: FleetMode,
  o: { httpBase: string; seed: number; now: number; key?: () => string },
): KbApi | null {
  if (mode === 'mock') return createKbMock(o.seed, o.now);
  if (mode === 'live') return createKbApi(o.httpBase, undefined, o.key);
  return null;
}

// ---- pure helpers ----------------------------------------------------------------------------

const KB_TABS: Readonly<
  Record<Exclude<AdminTab, 'sohbet' | 'projeler' | 'sessionlar'>, readonly KbFileKind[]>
> = {
  hafiza: ['memory'],
  bilgi: ['knowledge', 'claude', 'config', 'doc', 'other'],
  raporlar: ['report'],
};

/**
 * The tab's files (optionally one source): grouped by source in `sourceOrder` (the tree's order),
 * then by path; reports newest first (dated names).
 */
export function tabFiles(
  files: readonly KbFile[],
  tab: Exclude<AdminTab, 'sohbet' | 'projeler' | 'sessionlar'>,
  source = '',
  sourceOrder: readonly string[] = [],
): KbFile[] {
  const kinds = KB_TABS[tab];
  const rank = (f: KbFile): number => {
    const i = sourceOrder.indexOf(f.source);
    return i < 0 ? sourceOrder.length : i;
  };
  const out = files.filter((f) => kinds.includes(f.kind) && (!source || f.source === source));
  return out.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (tab === 'raporlar' ? b.path.localeCompare(a.path) : a.path.localeCompare(b.path)),
  );
}

export const kbTabOf = (
  kind: KbFileKind,
): Exclude<AdminTab, 'sohbet' | 'projeler' | 'sessionlar'> =>
  kind === 'memory' ? 'hafiza' : kind === 'report' ? 'raporlar' : 'bilgi';

export const isStale = (f: Pick<KbFile, 'mtime'>, now: number, days = ADMIN.staleDays): boolean =>
  now - f.mtime > days * 86_400_000;

const baseName = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/** `[[name]]` → the file whose title or file name (with / without extension) is `name`, same source first. */
export function resolveLink(
  files: readonly KbFile[],
  name: string,
  fromSource: string,
): KbFile | undefined {
  const n = name.trim().toLowerCase();
  const hit = (f: KbFile): boolean =>
    f.title.toLowerCase() === n ||
    baseName(f.path).toLowerCase() === n ||
    f.path.slice(f.path.lastIndexOf('/') + 1).toLowerCase() === n;
  return files.find((f) => f.source === fromSource && hit(f)) ?? files.find(hit);
}

export interface HitGroup {
  path: string;
  hits: KbHit[];
  total: number;
}
/** Hits grouped by file in first-seen order, `cap` lines kept per file. */
export function groupHits(hits: readonly KbHit[], cap = ADMIN.search.linesPerFile): HitGroup[] {
  const by = new Map<string, HitGroup>();
  for (const h of hits) {
    let g = by.get(h.path);
    if (!g) by.set(h.path, (g = { path: h.path, hits: [], total: 0 }));
    g.total++;
    if (g.hits.length < cap) g.hits.push(h);
  }
  return [...by.values()];
}

/** `/Users/<x>/…` or `/home/<x>/…` → `~/…` (the browser cannot read the real home). */
export const shortDir = (dir: string): string =>
  dir.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~');
