import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lintFleet, lintIsland, lintProjects } from './fleet-lint.ts';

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

describe('lintProjects', () => {
  it('accepts a good file and flags shape problems', () => {
    const ok = { id: 'a-b', name: 'A', dir: '/x' };
    expect(lintProjects(JSON.stringify({ projects: [ok] }))).toEqual([]);
    const bad = lintProjects(
      JSON.stringify({ projects: [ok, ok, { id: 'Bad Id', name: ' ', dir: 'rel' }] }),
    ).join('\n');
    expect(bad).toMatch(/duplicate id "a-b"/);
    expect(bad).toMatch(/id must be a slug/);
    expect(bad).toMatch(/name is empty/);
    expect(bad).toMatch(/absolute/);
    expect(lintProjects('{')).toHaveLength(1);
  });
});
