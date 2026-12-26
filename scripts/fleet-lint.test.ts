import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lintFleet, lintIsland, trackedPrivate } from './fleet-lint.ts';

const ROOT = resolve(import.meta.dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'fleet-lint-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('fleet-lint', () => {
  it('the real repo is clean', () => {
    expect(lintFleet(ROOT)).toEqual([]);
  });

  it('catches layout breakage on a copy', () => {
    cpSync(resolve(ROOT, 'fleet/islands'), join(tmp, 'fleet/islands'), { recursive: true });
    const qa = join(tmp, 'fleet/islands/qa');
    writeFileSync(join(qa, 'island.json'), '{"theme":"design"}');
    writeFileSync(join(qa, 'CLAUDE.md'), 'x\n'.repeat(130));
    writeFileSync(join(qa, 'memory/bad.md'), '---\nname: bad\n---\nbody');
    writeFileSync(join(qa, '.claude/agents/other.md'), 'x');
    writeFileSync(join(qa, '.claude/settings.json'), '{"permissions":{"deny":[]}}');
    const out = lintFleet(tmp).join('\n');
    expect(out).toMatch(/qa: island\.json: missing required key/);
    expect(out).toMatch(/qa: island\.json: theme "design" != directory "qa"/);
    expect(out).toMatch(/qa: CLAUDE\.md has 130 lines/);
    expect(out).toMatch(/qa: memory\/bad\.md frontmatter lacks "description"/);
    expect(out).toMatch(/qa: \.claude\/agents\/other\.md must be named qa-\*\.md/);
    expect(out).toMatch(/qa: settings\.json deny lacks "Bash\(git push\*\)"/);
    expect(out).toMatch(/qa: settings\.json lacks "disableSkillShellExecution": true/);
    expect(out).not.toMatch(/coding:/);
  });

  it('TASK-734: no island may lose the rules that keep a session off its own definitions', () => {
    cpSync(resolve(ROOT, 'fleet/islands'), join(tmp, 'fleet/islands'), { recursive: true });
    for (const isle of ['coding', 'hq']) {
      const file = join(tmp, 'fleet/islands', isle, '.claude/settings.json');
      const text = readFileSync(file, 'utf8');
      for (const line of [
        '      "Edit(/.claude/**)",\n',
        '      "Edit(**/.claude/agents/**)",\n',
        '      "Edit(**/.claude/skills/**)",\n',
        '      "Edit(**/.claude/commands/**)",\n',
        '  "disableSkillShellExecution": true,\n',
      ]) {
        expect(text).toContain(line);
        writeFileSync(file, text.replace(line, ''));
        expect(lintIsland(tmp, isle)).toHaveLength(1);
      }
      writeFileSync(file, text);
      expect(lintIsland(tmp, isle)).toEqual([]);
    }
  });

  it('TASK-734: definitions the studio would not write are problems', () => {
    cpSync(resolve(ROOT, 'fleet/islands'), join(tmp, 'fleet/islands'), { recursive: true });
    const claude = join(tmp, 'fleet/islands/design/.claude');
    writeFileSync(
      join(claude, 'agents/design-x.md'),
      '---\nname: design-x\ndescription: d\nhooks: {}\n---\nx',
    );
    mkdirSync(join(claude, 'skills/a/scripts'), { recursive: true });
    writeFileSync(join(claude, 'skills/a/SKILL.md'), 'x');
    writeFileSync(join(claude, 'settings.local.json'), '{}');
    const out = lintIsland(tmp, 'design').join('\n');
    expect(out).toMatch(/design-x\.md: .*hooks/);
    expect(out).toMatch(/skills\/a: /);
    expect(out).toMatch(/settings\.local\.json does not belong/);
  });
});

describe('private data (TASK-737)', () => {
  it('git tracks nothing of it: no file in the private home, no project entry anywhere', () => {
    expect(trackedPrivate(ROOT)).toEqual([]);
    // git answers here: an empty list above means none, not "no repository"
    const ask = (...a: string[]): string =>
      execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
    expect(ask('ls-files', 'fleet-private')).toBe('fleet-private/.gitkeep');
    for (const f of ['projects.json', 'brands.json', 'brands/x/BRAND.md'])
      expect(ask('check-ignore', `fleet-private/${f}`)).toBe(`fleet-private/${f}`);
    expect(ask('check-ignore', 'fleet/projects.json')).toBe('fleet/projects.json');
  });

  it('finds each of them when it is tracked', () => {
    const root = join(tmp, 'tracked');
    mkdirSync(join(root, 'fleet-private/brands/x'), { recursive: true });
    mkdirSync(join(root, 'fleet'));
    const list = JSON.stringify({ projects: [{ id: 'a', dir: '/x' }] }, null, 2);
    writeFileSync(join(root, 'fleet-private/.gitkeep'), '');
    writeFileSync(join(root, 'fleet-private/brands/x/BRAND.md'), 'x');
    writeFileSync(join(root, 'fleet/projects.json'), '{"projects":[]}');
    writeFileSync(join(root, 'notes.md'), list);
    writeFileSync(join(root, 'ok.json'), '{"dir": "relative"}');
    expect(trackedPrivate(root)).toEqual([]);
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });
    expect(trackedPrivate(root).sort()).toEqual([
      'fleet-private/brands/x/BRAND.md',
      'fleet/projects.json',
      'notes.md',
    ]);
    expect(lintFleet(root)).toEqual(['fleet/islands/ is missing']);
  });

  it('no island may lose its rules or get the directory', () => {
    cpSync(resolve(ROOT, 'fleet/islands'), join(tmp, 'fleet/islands'), { recursive: true });
    for (const isle of ['coding', 'hq']) {
      const file = join(tmp, 'fleet/islands', isle, '.claude/settings.json');
      const text = readFileSync(file, 'utf8');
      for (const rule of [
        'Read(../../../fleet-private/**)',
        'Edit(../../../fleet-private/**)',
        'Bash(*fleet-private*)',
        'Bash(*--no-index*)',
      ]) {
        expect(text).toContain(`      "${rule}",\n`);
        writeFileSync(file, text.replace(`      "${rule}",\n`, ''));
        expect(lintIsland(tmp, isle)).toHaveLength(1);
      }
      writeFileSync(file, text);
    }
    const manifest = join(tmp, 'fleet/islands/research/island.json');
    const own = JSON.parse(readFileSync(manifest, 'utf8')) as object;
    for (const dir of ['.', '..', 'fleet-private', 'src/../fleet-private/brands']) {
      writeFileSync(manifest, JSON.stringify({ ...own, addDirs: ['src', dir] }));
      expect(lintIsland(tmp, 'research')).toEqual([
        `research: island.json: addDirs "${dir}" opens fleet-private/`,
      ]);
    }
    writeFileSync(manifest, JSON.stringify({ ...own, addDirs: ['fleet'] }));
    expect(lintIsland(tmp, 'research')).toEqual([]);
  });
});
