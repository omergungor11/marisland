import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FleetProject } from '../src/fleet/protocol.ts';
import { createPrivateHome, openAddDirs, opensPrivate, type PrivateHome } from './private.ts';
import { addProject, loadProjects, moveProjects } from './projects.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-private-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
interface Repo {
  root: string;
  old: string;
  file: string;
  home: PrivateHome;
}
function repo(): Repo {
  const root = join(tmp, `r${n++}`);
  mkdirSync(join(root, 'fleet'), { recursive: true });
  const dir = join(root, 'fleet-private');
  return {
    root,
    old: join(root, 'fleet/projects.json'),
    file: join(dir, 'projects.json'),
    home: createPrivateHome(dir),
  };
}
const entry = (id: string, dir = join(tmp, id), name = id): FleetProject => ({
  id,
  name,
  dir,
  createdAt: 1,
});
const put = (file: string, projects: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({ projects }));
};
const ids = (r: Repo): string[] => loadProjects(r.home).map((p) => p.id);

describe('moving the projects out of the repo (TASK-737)', () => {
  it('moves every entry as it is, once; the second start does nothing', () => {
    const r = repo();
    const list = [{ ...entry('ornek-kahve'), note: 'not', color: '#AABBCC' }, entry('b')];
    put(r.old, list);
    expect(moveProjects(r.home, r.root)).toBe(2);
    expect(loadProjects(r.home)).toEqual(list);
    expect(existsSync(r.old)).toBe(false);
    expect(statSync(r.file).mode & 0o777).toBe(0o600);
    expect(readdirSync(r.home.dir)).toEqual(['projects.json']);
    const text = readFileSync(r.file, 'utf8');
    expect(moveProjects(r.home, r.root)).toBe(0);
    expect(readFileSync(r.file, 'utf8')).toBe(text);
  });

  it('died before the rename: a torn temporary file is not used', () => {
    const r = repo();
    put(r.old, [entry('a')]);
    mkdirSync(r.home.dir);
    writeFileSync(`${r.file}.1.tmp`, '{"projects": [');
    expect(moveProjects(r.home, r.root)).toBe(1);
    expect(ids(r)).toEqual(['a']);
  });

  it('died before the old file went: nothing twice, a renamed clash included', () => {
    const r = repo();
    const other = entry('a', join(tmp, 'other'), 'A2');
    put(r.file, [entry('a')]);
    put(r.old, [entry('a'), other]);
    expect(moveProjects(r.home, r.root)).toBe(1);
    expect(loadProjects(r.home)).toEqual([entry('a'), { ...other, id: 'a-2' }]);
    put(r.old, [entry('a'), other]);
    expect(moveProjects(r.home, r.root)).toBe(0);
    expect(ids(r)).toEqual(['a', 'a-2']);
    expect(existsSync(r.old)).toBe(false);
  });

  it('both there: the private file wins, what it lacks is added', () => {
    const r = repo();
    const newer = { ...entry('a'), note: 'yeni' };
    put(r.file, [newer, entry('c')]);
    put(r.old, [{ ...entry('a'), note: 'eski' }, entry('b')]);
    expect(moveProjects(r.home, r.root)).toBe(1);
    expect(loadProjects(r.home)).toEqual([newer, entry('c'), entry('b')]);
  });

  it('one of them cannot be read: both stay as they are, and nothing writes over them', () => {
    for (const bad of ['{"projects": [', '{}', '{"projects": [{"id": "x"}]}']) {
      const a = repo();
      writeFileSync(a.old, bad);
      expect(() => moveProjects(a.home, a.root)).toThrow('dokunulmadı');
      expect(readFileSync(a.old, 'utf8')).toBe(bad);
      expect(existsSync(a.file)).toBe(false);

      const b = repo();
      put(b.old, [entry('a')]);
      put(b.file, []);
      writeFileSync(b.file, bad);
      expect(() => moveProjects(b.home, b.root)).toThrow('dokunulmadı');
      expect(existsSync(b.old)).toBe(true);
      expect(loadProjects(b.home)).toEqual([]);
      expect(() => addProject(b.home, { name: 'x', dir: tmp })).toThrow('dokunulmadı');
      expect(readFileSync(b.file, 'utf8')).toBe(bad);
    }
  });

  it('the merge that untracked the file deleted it here: its last text comes from git, once', () => {
    const r = repo();
    const git = (...a: string[]): void =>
      void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], {
        cwd: r.root,
        stdio: 'ignore',
      });
    git('init', '-q', '-b', 'main');
    const here = entry('here', r.root);
    put(r.old, [here, entry('elsewhere', join(tmp, 'not-on-this-machine'))]);
    git('add', '-A');
    git('commit', '-qm', 'x');
    git('switch', '-qc', 'work');
    git('rm', '-q', 'fleet/projects.json');
    git('commit', '-qm', 'gone');
    git('switch', '-q', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'y');
    git('merge', '-q', '--no-ff', '-m', 'm', 'work');
    expect(existsSync(r.old)).toBe(false);
    // the bridge that still runs the old code wrote a new one meanwhile
    put(r.old, [entry('meanwhile')]);
    expect(moveProjects(r.home, r.root)).toBe(2);
    expect(ids(r)).toEqual(['meanwhile', 'here']);
    put(r.file, []);
    expect(moveProjects(r.home, r.root)).toBe(0);
    expect(ids(r)).toEqual([]);
  });

  it('a clone with nothing to move starts empty', () => {
    const r = repo();
    expect(moveProjects(r.home, r.root)).toBe(0);
    expect(ids(r)).toEqual([]);
  });
});

describe('the private home', () => {
  it('sees what somebody else changed, not what the bridge wrote', () => {
    const { home } = repo();
    home.save('brands.json', 'brands', []);
    mkdirSync(join(home.dir, 'brands/x'), { recursive: true });
    const note = join(home.dir, 'brands/x/BRAND.md');
    writeFileSync(note, '1');
    let before = home.state();
    expect(home.changed(before)).toBeUndefined();
    home.save('brands.json', 'brands', [1]);
    home.save('projects.json', 'projects', []);
    expect(home.changed(before)).toBeUndefined();
    writeFileSync(note, '2');
    expect(home.changed(before)).toBe('brands/x/BRAND.md');
    before = home.state();
    rmSync(note);
    expect(home.changed(before)).toBe('brands/x/BRAND.md');
    before = home.state();
    symlinkSync('/etc/hosts', join(home.dir, 'link'));
    expect(home.changed(before)).toBe('link');
    before = home.state();
    writeFileSync(join(home.dir, 'brands.json'), '{}');
    expect(home.changed(before)).toBe('brands.json');
  });

  it('writes and removes a file of a brand as its own, and nothing outside the home', () => {
    const { root, home } = repo();
    const note = 'brands/x/BRAND.md';
    const before = home.state();
    home.write(note, 'bir');
    home.write(note, 'iki');
    expect(readFileSync(join(home.dir, note), 'utf8')).toBe('iki');
    expect(statSync(join(home.dir, note)).mode & 0o777).toBe(0o600);
    expect([...home.state().keys()]).toEqual([note]);
    expect(home.changed(before)).toBeUndefined();
    const full = home.state();
    home.remove(note);
    home.remove(note);
    expect(home.changed(full)).toBeUndefined();
    writeFileSync(join(home.dir, note), 'yabancı');
    expect(home.changed(full)).toBe(note);

    symlinkSync(root, join(home.dir, 'brands/out'));
    for (const bad of ['', '.', '../x', 'brands/../../x', join(root, 'x'), 'brands/out/x']) {
      expect(() => home.write(bad, 'x')).toThrow('outside');
      expect(() => home.remove(bad)).toThrow('outside');
    }
    expect(existsSync(join(root, 'x'))).toBe(false);
  });

  it('sweeps away what a killed bridge left half written, and only that', () => {
    const { home } = repo();
    home.write('chats/a.json', '{}');
    home.write('brands/x/BRAND.md', 'bir');
    for (const f of ['chats/b.json.4711.tmp', 'brands/x/BRAND.md.12.tmp', 'not.tmp'])
      writeFileSync(join(home.dir, f), 'yarım');
    home.sweep();
    expect([...home.state().keys()].sort()).toEqual([
      'brands/x/BRAND.md',
      'chats/a.json',
      'not.tmp',
    ]);
  });

  it('no directory of an island may contain it or lie in it', () => {
    const { root, home } = repo();
    mkdirSync(join(root, 'src'));
    const at = (...dirs: string[]): string[] => openAddDirs(root, home.dir, dirs);
    const bad = ['.', '..', './', 'fleet-private', 'fleet-private/brands/x', 'src/..'];
    // before the directory exists, and after
    expect(at(...bad, 'src', 'fleet', 'fleet-private-2')).toEqual(bad);
    mkdirSync(join(home.dir, 'brands'), { recursive: true });
    expect(at(...bad, 'src', 'fleet', 'fleet-private-2')).toEqual(bad);
    symlinkSync(root, join(root, 'src/up'));
    symlinkSync(join(home.dir, 'brands'), join(root, 'src/in'));
    expect(at('src/up', 'src/in', 'src')).toEqual(['src/up', 'src/in']);
    expect(opensPrivate('/', home.dir)).toBe(true);
    // the home itself reached through a link
    symlinkSync(home.dir, join(tmp, 'alias'));
    expect(opensPrivate(home.dir, join(tmp, 'alias'))).toBe(true);
  });
});
