import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstOutOfBounds, policyChange, policyState, porcelainPaths } from './bounds.ts';
import {
  islandSpawn,
  parseConfig,
  parseConfigText,
  parseManifest,
  studioEnabled,
  validateManifest,
  webEnabled,
} from './config.ts';

const coding: unknown = JSON.parse(
  readFileSync(`${import.meta.dirname}/../fleet/islands/coding/island.json`, 'utf8'),
);

describe('fleet config', () => {
  it('fills defaults and rejects bad input', () => {
    expect(parseConfig({})).toEqual({
      port: 5174,
      titleModel: 'haiku',
      maxTurns: 30,
      maxChildren: 6,
      doneGate: { minTurns: 5, nudgeMaxTurns: 3 },
    });
    expect(parseConfig({ doneGate: { minTurns: 0 } }).doneGate).toEqual({
      minTurns: 0,
      nudgeMaxTurns: 3,
    });
    expect(() => parseConfig({ doneGate: { minTurns: -1 } })).toThrow(/doneGate.minTurns/);
    expect(() => parseConfig({ doneGate: { nudgeMaxTurns: 1.5 } })).toThrow(/nudgeMaxTurns/);
    expect(() => parseConfig({ maxTurns: 0 })).toThrow(/maxTurns/);
    expect(() => parseConfig({ port: 70000 })).toThrow(/port/);
    expect(() => parseConfigText('{')).toThrow(/invalid JSON/);
  });
});

describe('island manifest', () => {
  it('accepts the coding example', () => {
    expect(validateManifest(coding, 'coding')).toEqual([]);
  });

  it('flags every rule', () => {
    const c = coding as Record<string, unknown>;
    expect(validateManifest(c, 'qa')[0]).toMatch(/!= directory/);
    expect(validateManifest({ ...c, model: 'fable' }, 'coding')[0]).toMatch(/never fable/);
    expect(validateManifest({ ...c, extra: 1 }, 'coding')[0]).toMatch(/unknown key/);
    expect(validateManifest({ ...c, maxTurns: 999 }, 'coding')[0]).toMatch(/maxTurns/);
    expect(validateManifest({ ...c, owner: 'bob' }, 'coding')[0]).toMatch(/owner/);
    const { name: _n, ...noName } = c;
    expect(validateManifest(noName, 'coding')[0]).toMatch(/missing required key "name"/);
    expect(validateManifest(null, 'coding')).toHaveLength(1);
  });

  it('childGates: boolean only, defaults to true, set per island', () => {
    const c = coding as Record<string, unknown>;
    expect(validateManifest({ ...c, childGates: false }, 'coding')).toEqual([]);
    expect(validateManifest({ ...c, childGates: 'no' }, 'coding')[0]).toMatch(/childGates/);
    const bare = { ...c };
    delete bare.childGates;
    expect(parseManifest(bare, 'coding', parseConfig({})).childGates).toBe(true);
    expect(parseManifest({ ...c, childGates: false }, 'coding', parseConfig({})).childGates).toBe(
      false,
    );
    const flag = (t: string): unknown =>
      (
        JSON.parse(
          readFileSync(`${import.meta.dirname}/../fleet/islands/${t}/island.json`, 'utf8'),
        ) as { childGates?: boolean }
      ).childGates;
    for (const t of ['design', 'qa', 'devops', 'research']) expect(flag(t)).toBe(false);
    for (const t of ['marketing', 'coding', 'hq']) expect(flag(t)).toBe(true);
  });

  it('TASK-742: web is for research only, and needs FLEET_WEB=1', () => {
    const c = coding as Record<string, unknown>;
    expect(validateManifest({ ...c, web: true }, 'coding')).toEqual([
      'web is for the research island only',
    ]);
    expect(validateManifest({ ...c, web: false }, 'coding')).toEqual([]);
    const research = { ...c, theme: 'research' };
    expect(validateManifest({ ...research, web: true }, 'research')).toEqual([]);
    expect(validateManifest({ ...research, web: 1 }, 'research')).toEqual([
      'web must be a boolean',
    ]);
    expect(
      [{}, { FLEET_WEB: '0' }, { FLEET_WEB: 'true' }, { FLEET_WEB: '1' }].map(webEnabled),
    ).toEqual([false, false, false, true]);
  });

  it('fills maxChildren from the fleet config', () => {
    const c = { ...(coding as Record<string, unknown>) };
    delete c.maxChildren;
    expect(parseManifest(c, 'coding', parseConfig({ maxChildren: 3 })).maxChildren).toBe(3);
    expect(() => parseManifest({}, 'coding', parseConfig({}))).toThrow(/island coding/);
  });

  it('islandSpawn is the single layout point', () => {
    const m = parseManifest(
      { ...(coding as Record<string, unknown>), addDirs: ['src', 'server/'] },
      'coding',
      parseConfig({}),
    );
    const sp = islandSpawn('/r', m, '/r/fleet-private');
    expect(sp.cwd).toBe('/r/fleet/islands/coding');
    expect(sp.args).toEqual(
      expect.arrayContaining(['--max-turns', '30', '--model', 'sonnet', '--add-dir', '/r/src']),
    );
    expect(JSON.parse(sp.args[sp.args.indexOf('--settings') + 1])).toEqual({
      autoMemoryDirectory: '/r/fleet/islands/coding/memory',
      disableSkillShellExecution: true,
      permissions: {
        deny: [
          'Read(//r/fleet-private/**)',
          'Edit(//r/fleet-private/**)',
          'Edit(//r/fleet/runs/**)',
        ],
      },
    });
    expect(sp.args[sp.args.indexOf('--allowedTools') + 1]).toContain('Bash(git diff*)');
    expect(sp.writable).toEqual(['fleet/islands/coding/', 'src/', 'server/']);
  });
});

it('studio (TASK-734): off by default, the env wins, anything odd throws', () => {
  const at = (raw: unknown, env = {}): boolean => studioEnabled(parseConfig(raw), env);
  expect(at({})).toBe(false);
  expect(at({ studio: {} })).toBe(false);
  expect(at({ studio: { enabled: true } })).toBe(true);
  expect(at({ studio: { enabled: true } }, { FLEET_STUDIO: '0' })).toBe(false);
  expect(at({}, { FLEET_STUDIO: '1' })).toBe(true);
  expect(at({}, { FLEET_STUDIO: 'true' })).toBe(false);
  for (const studio of [true, null, { enabled: 'true' }])
    expect(() => parseConfig({ studio })).toThrow('studio');
});

describe('bounds check', () => {
  const allowed = ['fleet/islands/coding/', 'src/'];
  it('parses porcelain paths incl. renames and quotes', () => {
    expect(porcelainPaths(' M a.ts\n?? "b c.ts"\nR  x.ts -> y.ts\n')).toEqual([
      'a.ts',
      'b c.ts',
      'x.ts',
      'y.ts',
    ]);
  });

  it('passes in-bounds and pre-existing dirt, flags the first new stray path', () => {
    const before = ' M README.md\n';
    expect(
      firstOutOfBounds(
        before,
        ' M README.md\n M src/a.ts\n?? fleet/islands/coding/memory/x.md\n?? fleet/runs/s.jsonl\n',
        allowed,
      ),
    ).toBeUndefined();
    expect(
      firstOutOfBounds(
        before,
        ' M README.md\n M src/a.ts\n M scripts/shots.ts\n?? zz.txt\n',
        allowed,
      ),
    ).toBe('scripts/shots.ts');
    expect(firstOutOfBounds('', '?? fleet/islands/qa/\n', allowed)).toBe('fleet/islands/qa/');
    expect(firstOutOfBounds('', '?? fleet/islands/coding/\n', allowed)).toBeUndefined();
  });

  it('TASK-734: a changed definition counts wherever it lies, also when it was dirty before', () => {
    const own = 'fleet/islands/coding/.claude/agents/coding-a.md';
    const files: Record<string, string> = { [own]: '1' };
    const stamp = (p: string): string => files[p] ?? 'gone';
    const at = (out: string): string | undefined =>
      policyChange(policyState(`?? ${own}\n M src/a.ts\n`, stamp), out, stamp, false);
    expect(at(`?? ${own}\n M src/b.ts\n`)).toBeUndefined();
    expect(at('')).toBeUndefined(); // committed meanwhile
    for (const p of [
      'fleet/islands/coding/.claude/settings.json',
      'src/.claude/skills/x/SKILL.md',
      'fleet/.claude/agents/x.md',
    ])
      expect(at(`?? ${own}\n?? ${p}\n`)).toBe(p);
    const before = policyState(`?? ${own}\n`, stamp);
    files[own] = '2';
    expect(policyChange(before, `?? ${own}\n`, stamp, false)).toBe(own);
    delete files[own];
    expect(policyChange(before, '', stamp, false)).toBe(own);
  });

  it('TASK-734: a settings.local.json that git ignores is seen, new or changed', () => {
    const local = 'fleet/islands/coding/.claude/settings.local.json';
    let text = 'ENOENT';
    const stamp = (p: string): string => (p === local ? text : 'ENOENT');
    const before = policyState('', stamp);
    expect(policyChange(before, '', stamp, false)).toBeUndefined();
    text = 'planted';
    expect(policyChange(before, '', stamp, false)).toBe(local);
    expect(policyChange(before, '', stamp, true)).toBe(local);
    expect(policyChange(policyState('', stamp), '', stamp, false)).toBeUndefined();
  });

  it('TASK-734: only HQ, and only another island’s settings.json', () => {
    const qa = (f: string): string => `fleet/islands/qa/.claude/${f}`;
    const run = (p: string, hq: boolean): string | undefined =>
      policyChange(
        policyState('', () => 'x'),
        ` M ${p}\n`,
        () => 'x',
        hq,
      );
    expect(run(qa('settings.json'), true)).toBeUndefined();
    expect(run(qa('settings.json'), false)).toBe(qa('settings.json'));
    for (const p of [qa('agents/qa-x.md'), 'fleet/islands/hq/.claude/settings.json'])
      expect(run(p, true)).toBe(p);
  });

  it('TASK-748: a manifest or an MCP list that changes during a session is seen; HQ writes the others’', () => {
    for (const p of ['fleet/islands/coding/island.json', 'fleet/islands/coding/.mcp.json']) {
      let text = '1';
      const stamp = (f: string): string => (f === p ? text : 'ENOENT');
      const before = policyState('', stamp);
      text = '2';
      expect(policyChange(before, ` M ${p}\n`, stamp, false), p).toBe(p);
      const byHq = p.endsWith('island.json') ? undefined : p;
      expect(policyChange(before, ` M ${p}\n`, stamp, true), p).toBe(byHq);
    }
    const own = 'fleet/islands/hq/island.json';
    let n = 0;
    const stamp = (f: string): string => (f === own ? String(n) : '');
    const before = policyState('', stamp);
    n = 1;
    expect(policyChange(before, '', stamp, true)).toBe(own);
  });
});
