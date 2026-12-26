import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPrivateHome, type PrivateHome } from './private.ts';
import { addProject, loadProjects, removeProject, writableDir } from './projects.ts';

function fixture(): { home: PrivateHome; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'proj-'));
  const dir = join(root, 'work');
  mkdirSync(dir);
  return { home: createPrivateHome(join(root, 'private')), dir };
}

describe('projects', () => {
  it('missing file gives []', () => {
    expect(loadProjects(fixture().home)).toEqual([]);
  });

  it('adds with slug id, suffixes clashes, writes pretty JSON', () => {
    const { home, dir } = fixture();
    const a = addProject(home, { name: 'Piton Studios', dir, note: 'x', color: '#AABBCC' });
    expect(a.id).toBe('piton-studios');
    expect(addProject(home, { name: 'Piton Studios', dir }).id).toBe('piton-studios-2');
    const text = readFileSync(join(home.dir, 'projects.json'), 'utf8');
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "projects": [');
    expect(loadProjects(home)).toHaveLength(2);
  });

  it('validates input', () => {
    const { home, dir } = fixture();
    writeFileSync(join(dir, 'f.txt'), '');
    expect(() => addProject(home, { name: '', dir })).toThrow(/name/);
    expect(() => addProject(home, { name: 'a'.repeat(61), dir })).toThrow(/name/);
    expect(() => addProject(home, { name: 'a', dir: 'rel/x' })).toThrow(/absolute/);
    expect(() => addProject(home, { name: 'a', dir: join(dir, 'none') })).toThrow(/directory/);
    expect(() => addProject(home, { name: 'a', dir: join(dir, 'f.txt') })).toThrow(/directory/);
    expect(() => addProject(home, { name: 'a', dir, note: 'n'.repeat(201) })).toThrow(/note/);
    expect(() => addProject(home, { name: 'a', dir, color: 'red' })).toThrow(/color/);
    expect(() => addProject(home, null)).toThrow(/object/);
  });

  it('removing unregisters only: the directory and its files stay (TASK-619)', () => {
    const { home, dir } = fixture();
    writeFileSync(join(dir, 'keep.txt'), 'x');
    const a = addProject(home, { name: 'A', dir });
    addProject(home, { name: 'B', dir });
    expect(removeProject(home, a.id)?.id).toBe('a');
    expect(loadProjects(home).map((p) => p.id)).toEqual(['b']);
    expect(readdirSync(dir)).toEqual(['keep.txt']);
    expect(removeProject(home, 'a')).toBeUndefined();
  });

  it('asks whether a dir is writable without leaving anything there', () => {
    const { home, dir } = fixture();
    expect(writableDir(dir)).toBe(true);
    expect(writableDir(join(dir, 'none'))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    // root passes every access check
    if (process.getuid?.() === 0) return;
    chmodSync(dir, 0o500);
    try {
      expect(writableDir(dir)).toBe(false);
      expect(() => addProject(home, { name: 'ro', dir })).toThrow(/writable/);
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});
