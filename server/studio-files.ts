/**
 * The files behind the agent and skill studio (TASK-734): lists an island's `.claude/agents` and
 * `.claude/skills`, replaces one file, removes one file. Every step refuses a symbolic link on the way
 * and checks that the real path lies inside that island. No decisions about content here.
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { STUDIO } from '../src/content/studio.ts';
import { entryPath, isSlug, type StudioEntry } from '../src/fleet/studio-file.ts';
import type { StudioKind } from '../src/fleet/protocol.ts';

const W = STUDIO.why;
/** Kept in git / made by Finder; Claude Code reads neither. */
const IGNORED = new Set(['.gitkeep', '.DS_Store']);
const SKILL_FILE = 'SKILL.md';

const kindDir = (kind: StudioKind): string => `.claude/${kind}s`;
const stat = (p: string): ReturnType<typeof lstatSync> | undefined =>
  lstatSync(p, { throwIfNoEntry: false });

/** The island directory's real path when `rel` under it is reached through real directories only. */
function realDir(root: string, island: string, rel: string): string {
  let dir = resolve(realpathSync(root), 'fleet/islands', island);
  for (const part of ['', ...rel.split('/')]) {
    dir = resolve(dir, part);
    if (!stat(dir)?.isDirectory()) throw new Error(W.path);
  }
  const base = resolve(realpathSync(root), 'fleet/islands', island) + sep;
  if (!(realpathSync(dir) + sep).startsWith(base) || realpathSync(dir) !== dir)
    throw new Error(W.path);
  return dir;
}

function readFile(path: string): Pick<StudioEntry, 'text' | 'odd'> {
  const s = stat(path);
  if (!s) return { text: null, odd: W.unreadable };
  if (s.isSymbolicLink()) return { text: null, odd: W.link };
  if (!s.isFile()) return { text: null, odd: W.entry };
  if (Number(s.size) > STUDIO.fileMax * 4) return { text: null, odd: W.big };
  try {
    return { text: readFileSync(path, 'utf8') };
  } catch {
    return { text: null, odd: W.unreadable };
  }
}

function readSkill(dir: string): Pick<StudioEntry, 'text' | 'odd'> {
  const s = stat(dir);
  if (s?.isSymbolicLink()) return { text: null, odd: W.link };
  if (!s?.isDirectory()) return { text: null, odd: W.entry };
  // a skill directory can carry scripts and even a plugin of its own
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f !== '.DS_Store');
  } catch {
    return { text: null, odd: W.unreadable };
  }
  const own = readFile(resolve(dir, SKILL_FILE));
  return files.some((f) => f !== SKILL_FILE) ? { text: own.text, odd: W.extra } : own;
}

/** Everything in the two directories, sorted; a missing directory is empty, a linked one is an entry. */
export function readEntries(root: string, island: string): StudioEntry[] {
  const out: StudioEntry[] = [];
  for (const kind of ['agent', 'skill'] as const) {
    const dir = resolve(root, 'fleet/islands', island, kindDir(kind));
    if (!stat(dir)) continue;
    let names: string[];
    try {
      names = readdirSync(realDir(root, island, kindDir(kind))).sort();
    } catch {
      out.push({ kind, name: '', text: null, odd: W.path });
      continue;
    }
    for (const f of names) {
      if (IGNORED.has(f)) continue;
      if (kind === 'skill') out.push({ kind, name: f, ...readSkill(resolve(dir, f)) });
      else if (f.endsWith('.md'))
        out.push({ kind, name: f.slice(0, -3), ...readFile(resolve(dir, f)) });
      else out.push({ kind, name: f, text: null, odd: W.entry });
    }
  }
  return out;
}

/** Absolute path of a definition; its parent directories exist, are real and inside the island. */
function target(root: string, island: string, kind: StudioKind, name: string): string {
  if (!isSlug(name) || !isSlug(island)) throw new Error(W.path);
  const dir = realDir(root, island, kindDir(kind));
  const path = resolve(realpathSync(root), 'fleet/islands', island, entryPath({ kind, name }));
  if (!path.startsWith(dir + sep)) throw new Error(W.path);
  return path;
}

/** Writes beside the target, then renames over it: a reader sees the old file or the new one. */
export function writeEntry(
  root: string,
  island: string,
  kind: StudioKind,
  name: string,
  text: string,
): void {
  const path = target(root, island, kind, name);
  const dir = dirname(path);
  const made = kind === 'skill' && !stat(dir);
  if (made) mkdirSync(dir);
  else if (!stat(dir)?.isDirectory()) throw new Error(W.path);
  const old = stat(path);
  if (old && !old.isFile()) throw new Error(W.path);
  const tmp = `${path}.tmp`;
  try {
    const fd = openSync(tmp, 'wx', 0o644);
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);
  } catch (e) {
    // `wx` failed on a file that is not ours: leave it
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') rmSync(tmp, { force: true });
    if (made && existsSync(dir) && !readdirSync(dir).length) rmdirSync(dir);
    throw e;
  }
}

/** Removes the one file, and a skill's directory once it is empty. */
export function removeEntry(root: string, island: string, kind: StudioKind, name: string): void {
  const path = target(root, island, kind, name);
  if (!stat(dirname(path))?.isDirectory() || !stat(path)?.isFile()) throw new Error(W.path);
  unlinkSync(path);
  if (kind === 'skill') {
    rmSync(resolve(dirname(path), '.DS_Store'), { force: true });
    rmdirSync(dirname(path));
  }
}
