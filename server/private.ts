/**
 * The private home (TASK-737, D-221): what must never reach the public repository. `fleet-private/` at
 * the repo root, ignored by git and outside every island's working directories; `FLEET_PRIVATE_DIR`
 * moves it for a test bridge.
 *
 *   projects.json    { "projects": FleetProject[] }
 *   brands.json      { "brands": FleetBrand[] }
 *   brands/<id>/     everything about ONE brand (knowledge, chats: later tasks), so that an agent
 *                    can be given this directory and nothing beside it
 *
 * Only the bridge writes here. A file is replaced by rename, so a reader or a crash sees the old text
 * or the new one, and a file that cannot be read is never written over. `git status` is silent about
 * ignored files, so the home answers itself whether somebody else changed something (`changed`).
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

export const PRIVATE_DIR = 'fleet-private';

export const privateDir = (root: string, env: Record<string, string | undefined>): string =>
  resolve(root, env.FLEET_PRIVATE_DIR ?? PRIVATE_DIR);

/** The path with every link resolved and the letter case on disk; the part that is not there stays. */
export function realPath(p: string): string {
  if (existsSync(p)) return realpathSync.native(p);
  return dirname(p) === p ? p : join(realPath(dirname(p)), basename(p));
}
export const within = (outer: string, inner: string): boolean =>
  inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);

/** Giving a session `dir` would give it the private home, or a part of it. */
export function opensPrivate(dir: string, home: string): boolean {
  const [d, h] = [realPath(resolve(dir)), realPath(resolve(home))];
  return within(d, h) || within(h, d);
}

/** The `addDirs` of an island manifest that would do so. */
export const openAddDirs = (root: string, home: string, addDirs: readonly string[]): string[] =>
  addDirs.filter((d) => opensPrivate(join(root, d), home));

/** Content of a file as a short text that changes with it; a missing one has one too. */
export function stampFile(file: string): string {
  try {
    if (lstatSync(file).isSymbolicLink()) return `link ${readlinkSync(file)}`;
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code ?? 'unreadable';
  }
}

/** Every file below the home (relative path) with its stamp. */
export type PrivateState = ReadonlyMap<string, string>;

export interface PrivateHome {
  readonly dir: string;
  has(name: string): boolean;
  /** The list under `key` in a file (no file: empty). Throws when the file does not hold a valid one. */
  list<T>(name: string, key: string, valid: (v: unknown) => boolean): T[];
  save(name: string, key: string, items: readonly unknown[]): void;
  /** Replaces one file below the home (`brands/<id>/BRAND.md`) in one step. Throws for a path outside it. */
  write(rel: string, text: string): void;
  /** Removes one file below the home; a missing one is fine. */
  remove(rel: string): void;
  /**
   * Removes what a bridge that was killed while it wrote left behind: half a file, with private text in
   * it. Only once the port is taken, so that no other bridge is writing.
   */
  sweep(): void;
  state(): PrivateState;
  /** First file that is not as it was at `before`, unless it holds what the bridge itself wrote last. */
  changed(before: PrivateState): string | undefined;
}

export function createPrivateHome(dir: string): PrivateHome {
  /** What this process wrote last, per file; undefined: it removed the file. */
  const own = new Map<string, string | undefined>();

  const state = (): PrivateState => {
    const out = new Map<string, string>();
    const walk = (sub: string): void => {
      for (const e of readdirSync(join(dir, sub), { withFileTypes: true })) {
        const rel = sub ? `${sub}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.name !== '.DS_Store') out.set(rel, stampFile(join(dir, rel)));
      }
    };
    if (existsSync(dir)) walk('');
    return out;
  };

  /** The file and its key, spelled as `state` spells it. A link on the way must not lead out of the home. */
  const place = (rel: string): [file: string, key: string] => {
    const file = resolve(dir, rel);
    if (file === resolve(dir) || !within(realPath(resolve(dir)), realPath(file)))
      throw new Error('path outside the private home');
    return [file, relative(dir, file).split(sep).join('/')];
  };
  const write = (rel: string, text: string): void => {
    const [file, key] = place(rel);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      const fd = openSync(tmp, 'w', 0o600);
      try {
        writeFileSync(fd, text);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    own.set(key, stampFile(file));
  };
  const remove = (rel: string): void => {
    const [file, key] = place(rel);
    rmSync(file, { force: true });
    own.set(key, undefined);
  };

  return {
    dir,
    write,
    remove,
    has: (name) => existsSync(join(dir, name)),
    list<T>(name: string, key: string, valid: (v: unknown) => boolean): T[] {
      const file = join(dir, name);
      if (!existsSync(file)) return [];
      let items: unknown;
      try {
        items = (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> | null)?.[key];
      } catch {
        // the parser's message quotes the file, and that is private
      }
      if (!Array.isArray(items) || !items.every(valid))
        throw new Error(`${name} okunamıyor, dokunulmadı: ${file}`);
      return items as T[];
    },
    save: (name, key, items) => write(name, `${JSON.stringify({ [key]: items }, null, 2)}\n`),
    sweep() {
      for (const p of state().keys()) if (/\.\d+\.tmp$/.test(p)) remove(p);
    },
    state,
    changed(before) {
      const now = state();
      for (const p of new Set([...before.keys(), ...now.keys()])) {
        const s = now.get(p);
        if (s !== before.get(p) && !(own.has(p) && own.get(p) === s)) return p;
      }
      return undefined;
    },
  };
}

export const slug = (name: string, fallback: string): string =>
  name
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '') || fallback;

/** `base`, or `base-2`, `base-3`… when that is taken. */
export function freeId(base: string, taken: (id: string) => boolean): string {
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}
