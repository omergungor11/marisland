import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { WEB } from '../src/content/web.ts';
import type { IslandManifest } from './config.ts';
import { claudeArgs } from './resume.ts';
import { unpublished, webSpawn } from './web-spawn.ts';

const manifest: IslandManifest = {
  theme: 'research',
  name: 'Araştırma',
  role: 'Araştırır.',
  model: 'sonnet',
  maxTurns: 15,
  maxChildren: 6,
  // none of these three reach a run with the web
  allowedTools: ['Read', 'Bash(git log*)', 'mcp__x'],
  addDirs: ['mar-docs', 'src'],
  agents: ['default'],
  owner: 'hq',
  web: true,
};
const ID = 'abcdef01-2345-4678-9abc-def012345678';
const make = (online = true, hidden: string[] = []): ReturnType<typeof webSpawn> =>
  webSpawn({ root: '/r', manifest, home: '/r/fleet-private', session: ID, online, hidden });
const flag = (args: string[], f: string): string => args[args.indexOf(f) + 1];
interface Settings {
  permissions: { allow: string[]; deny: string[] };
  hooks: { PreToolUse: { matcher: string; hooks: Record<string, unknown>[] }[] };
}
const settings = (args: string[]): Settings => JSON.parse(flag(args, '--settings')) as Settings;

describe('a run with the web', () => {
  it('has exactly these flags', () => {
    const { args, cwd, writable } = make();
    expect(cwd).toBe('/r/fleet/islands/research');
    expect(writable).toEqual(['fleet/islands/research/reports/']);
    const all = claudeArgs({
      prompt: 'p',
      sessionId: ID,
      resume: true,
      islandArgs: args,
      locked: true,
    });
    const shown = all.map((a, i) =>
      ['--settings', '--append-system-prompt'].includes(all[i - 1]) ? '…' : a,
    );
    expect(shown).toEqual([
      ...['-p', 'p', '--output-format', 'stream-json', '--verbose', '--resume', ID],
      ...['--permission-mode', 'dontAsk', '--permission-prompts', 'none'],
      ...['--max-turns', '15', '--model', 'sonnet', '--restricted'],
      ...['--tools', 'Read,Glob,Grep,Write,WebSearch,WebFetch'],
      ...['--disallowedTools', 'mcp__*,Bash,Edit,NotebookEdit'],
      ...['--strict-mcp-config', '--disable-slash-commands', '--no-chrome'],
      ...['--append-system-prompt', '…', '--settings', '…', '--add-dir', '/r/mar-docs'],
    ]);
    expect(flag(args, '--append-system-prompt')).toContain('reports/web-abcdef01.md');
  });

  it('has exactly these settings', () => {
    const s = settings(make().args);
    expect(s).toMatchObject({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
      enableArtifact: false,
      includeGitInstructions: false,
      permissions: {
        blockReadsOutsideWorkingDirectories: true,
        blockWritesOutsideWorkingDirectories: true,
        disableBypassPermissionsMode: 'disable',
      },
    });
    expect(s).not.toHaveProperty('disableAllHooks');
    expect(s.permissions.allow).toEqual([
      'WebSearch',
      'WebFetch',
      'Edit(//r/fleet/islands/research/reports/web-abcdef01.md)',
    ]);
    const deny = s.permissions.deny;
    for (const h of ['localhost', '*.local', '127.*.*.*', '10.*.*.*', '192.168.*.*', '172.31.*.*'])
      expect(deny).toContain(`WebFetch(domain:${h})`);
    expect(deny).not.toContain('WebFetch(domain:172.32.*.*)');
    expect(deny).toContain('Agent(web-fetch)');
    expect(deny).toContain('Read(//r/fleet-private/**)');
    const [{ matcher, hooks }] = s.hooks.PreToolUse;
    expect(matcher).toBe('*');
    expect(hooks).toEqual([
      {
        type: 'command',
        command: process.execPath,
        args: [
          '--import',
          expect.stringMatching(/^file:.*tsx/),
          expect.stringMatching(/hook\.ts$/),
        ],
        timeout: WEB.limits.hookSeconds,
        onFailure: 'block',
      },
    ]);
  });

  it('loads no memory, no CLAUDE.md, no git status', () => {
    const { env } = make();
    const { FLEET_WEB_GUARD: guard, ...rest } = env;
    expect(rest).toEqual({
      CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION: String(WEB.limits.searches),
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: undefined,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
      CLAUDE_CODE_DISABLE_ARTIFACT: '1',
      ENABLE_TOOL_SEARCH: 'false',
    });
    expect(JSON.parse(guard!)).toEqual({
      home: '/r/fleet-private',
      dirs: ['/r/fleet/islands/research', '/r/mar-docs'],
      hidden: [],
      note: '/r/fleet/islands/research/reports/web-abcdef01.md',
    });
  });

  it('switched off it stays locked, without the two tools', () => {
    const { args } = make(false);
    expect(flag(args, '--tools')).toBe('Read,Glob,Grep,Write');
    expect(flag(args, '--disallowedTools')).toBe(
      'mcp__*,Bash,Edit,NotebookEdit,WebSearch,WebFetch',
    );
    expect(settings(args).permissions.allow).toHaveLength(1);
    expect(args).toContain('--restricted');
  });

  it('files that are not published are denied, its own note is not', () => {
    const own = 'fleet/islands/research/reports/web-abcdef01.md';
    const { args, env } = make(true, [own, 'mar-docs/taslak [1].md']);
    const deny = settings(args).permissions.deny;
    expect(deny).toContain('Read(//r/mar-docs/taslak \\[1\\].md)');
    expect(deny.some((d) => d.includes('web-abcdef01'))).toBe(false);
    expect((JSON.parse(env.FLEET_WEB_GUARD!) as { hidden: string[] }).hidden).toEqual([
      '/r/mar-docs/taslak [1].md',
    ]);
  });
});

describe('unpublished', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-web-git-')));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const put = (f: string, text = 'x'): void => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  };
  it('changed, new and ignored files of its two directories; an error when git fails', async () => {
    await expect(unpublished(join(dir, 'yok'), manifest)).rejects.toThrow(WEB.git);
    const isle = 'fleet/islands/research';
    for (const f of [`${isle}/a.md`, `${isle}/b.md`, 'mar-docs/c.md', 'src/d.ts']) put(f);
    put('.gitignore', '*.local\ncache/\n');
    const git = (...a: string[]): void =>
      void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], {
        cwd: dir,
        stdio: 'ignore',
      });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'x');
    expect(await unpublished(dir, manifest)).toEqual([]);
    put(`${isle}/b.md`, 'y');
    put('mar-docs/yeni not.md');
    put(`${isle}/x.local`);
    put('mar-docs/cache/1');
    put('src/e.ts');
    expect((await unpublished(dir, manifest)).sort()).toEqual([
      `${isle}/b.md`,
      `${isle}/x.local`,
      'mar-docs/cache',
      'mar-docs/yeni not.md',
    ]);
  });
});
