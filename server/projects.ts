/** Registered projects the fleet may work on (M43): `projects.json` in the private home (TASK-737). */
import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import type { FleetProject } from '../src/fleet/protocol.ts';
import { freeId, slug, type PrivateHome } from './private.ts';

const FILE = 'projects.json';
/** Where they were until TASK-737, tracked by git. */
const OLD_FILE = 'fleet/projects.json';

export const expandHome = (p: string): string =>
  p === '~' ? homedir() : p.startsWith('~/') ? resolve(homedir(), p.slice(2)) : p;

const isProject = (v: unknown): boolean => {
  const p = (v ?? {}) as Record<string, unknown>;
  return [p.id, p.name, p.dir].every((x) => typeof x === 'string' && x !== '');
};
const read = (home: PrivateHome): FleetProject[] => home.list(FILE, 'projects', isProject);
const save = (home: PrivateHome, projects: readonly FleetProject[]): void =>
  home.save(FILE, 'projects', projects);

/** For display: a file that cannot be read shows as empty. Every change refuses to touch it. */
export function loadProjects(home: PrivateHome): FleetProject[] {
  try {
    return read(home);
  } catch {
    return [];
  }
}

const parseOld = (text: string): FleetProject[] => {
  const list = (JSON.parse(text) as { projects?: unknown } | null)?.projects;
  if (!Array.isArray(list) || !list.every(isProject)) throw new Error('unexpected shape');
  return list as FleetProject[];
};

/**
 * The commit that took the old file out of git also deletes it from the checkout it is merged into,
 * before the new bridge starts there for the first time. Its last tracked text is still in the history.
 * Only projects whose directory is on this machine: somebody else's clone has the history too.
 */
function fromHistory(root: string): FleetProject[] {
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  try {
    if (git('ls-tree', '--name-only', 'HEAD', OLD_FILE).trim()) return [];
    const gone = git('log', '-1', '--diff-filter=D', '--format=%H', '--', OLD_FILE).trim();
    if (!gone) return [];
    return parseOld(git('show', `${gone}^:${OLD_FILE}`)).filter((p) => existsSync(p.dir));
  } catch {
    return [];
  }
}

/**
 * Moves the projects of the old, tracked file into the private home. Runs at every start and may die at
 * any point: the private file is replaced in one step, and the old one goes only after every entry was
 * read back. Both there: the private file wins, entries it lacks are added. Throws, with both files as
 * they were, when one cannot be read. Returns the number of projects added.
 */
export function moveProjects(home: PrivateHome, root: string): number {
  const old = resolve(root, OLD_FILE);
  const first = !home.has(FILE);
  if (!existsSync(old) && !first) return 0;
  let incoming: FleetProject[] = [];
  if (existsSync(old))
    try {
      incoming = parseOld(readFileSync(old, 'utf8'));
    } catch {
      throw new Error(`okunamıyor, dokunulmadı: ${old}`);
    }
  if (first) incoming = [...incoming, ...fromHistory(root)];

  const same = (a: FleetProject, b: FleetProject): boolean => a.dir === b.dir && a.name === b.name;
  const projects = read(home);
  const before = projects.length;
  for (const p of incoming)
    if (!projects.some((x) => same(x, p)))
      projects.push({ ...p, id: freeId(p.id, (id) => projects.some((x) => x.id === id)) });
  if (first || projects.length > before) save(home, projects);
  const kept = read(home);
  if (!incoming.every((p) => kept.some((x) => same(x, p))))
    throw new Error(`taşınan projeler geri okunamadı, dokunulmadı: ${old}`);
  rmSync(old, { force: true });
  return projects.length - before;
}

/**
 * TASK-619: a session may write into a project dir, which the repo's `git status` cannot see. Asks
 * the OS only (`access`): no file is created or touched.
 */
export function writableDir(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false;
    accessSync(dir, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Unregisters only: `dir` and everything in it stay as they are. Undefined: no such project. */
export function removeProject(home: PrivateHome, id: string): FleetProject | undefined {
  const projects = read(home);
  const gone = projects.find((p) => p.id === id);
  if (gone)
    save(
      home,
      projects.filter((p) => p !== gone),
    );
  return gone;
}

/** Validates and appends a project; throws an Error with the user-facing message on bad input. */
export function addProject(home: PrivateHome, input: unknown): FleetProject {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw new Error('body must be an object');
  const o = input as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (name.length < 1 || name.length > 60) throw new Error('name must be 1-60 characters');
  if (typeof o.dir !== 'string' || !o.dir.trim()) throw new Error('dir is required');
  const dir = expandHome(o.dir.trim());
  if (!isAbsolute(dir)) throw new Error('dir must be an absolute path');
  if (!existsSync(dir) || !statSync(dir).isDirectory())
    throw new Error(`dir is not an existing directory: ${dir}`);
  if (!writableDir(dir)) throw new Error(`dir is not writable: ${dir}`);
  if (o.note !== undefined && (typeof o.note !== 'string' || o.note.length > 200))
    throw new Error('note must be a string of at most 200 characters');
  if (o.color !== undefined && (typeof o.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(o.color)))
    throw new Error('color must be #RRGGBB');

  const projects = read(home);
  const project: FleetProject = {
    id: freeId(slug(name, 'proje'), (id) => projects.some((p) => p.id === id)),
    name,
    dir: resolve(dir),
    ...(typeof o.note === 'string' && o.note ? { note: o.note } : {}),
    ...(typeof o.color === 'string' ? { color: o.color } : {}),
    createdAt: Date.now(),
  };
  save(home, [...projects, project]);
  return project;
}
