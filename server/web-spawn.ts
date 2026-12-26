/**
 * Flags, settings and environment of a Research run with the web (TASK-742, D-221). Such a run reads
 * text written by strangers and can send something out, so it is given nothing private: its own island
 * and `mar-docs`, as far as they are committed, no project directory, no command, no MCP server, no
 * settings, memory or CLAUDE.md of the user (`--restricted`: this repo's parents hold private ones).
 *
 * `--resume` restores none of it: built again for every run. A session that began with the web never
 * gets the island's ordinary profile afterwards, its conversation holds text of strangers; with the
 * switch off it goes on without the two web tools.
 */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WEB, WEB_PROMPT } from '../src/content/web.ts';
import { porcelainPaths } from './bounds.ts';
import type { IslandManifest, IslandSpawn } from './config.ts';
import { noteFile } from './web-guard.ts';

const DOCS = 'mar-docs';
const isle = (m: Pick<IslandManifest, 'theme'>): string => `fleet/islands/${m.theme}`;

/** What the hook needs, as JSON in `FLEET_WEB_GUARD`. */
export interface WebGuardEnv {
  /** The private home, for the names that must not go out. */
  home: string;
  dirs: string[];
  hidden: string[];
  note: string;
}

export interface WebSpawn extends IslandSpawn {
  /** On top of the bridge's own environment; undefined removes a variable. */
  env: Record<string, string | undefined>;
}

/**
 * Files in the run's directories that are not in the last commit as they are, ignored ones too: they
 * are not public yet. Throws when git does not answer.
 */
export function unpublished(root: string, m: Pick<IslandManifest, 'theme'>): Promise<string[]> {
  const args = ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'];
  return new Promise((ok, no) =>
    execFile(
      'git',
      [...args, '--ignored=matching', '--', isle(m), DOCS],
      { cwd: root, maxBuffer: 1 << 26 },
      (e, out) =>
        e
          ? no(new Error('git status failed'))
          : ok(porcelainPaths(out).map((p) => p.replace(/\/$/, ''))),
    ),
  );
}

/**
 * Hosts denied by rule: names of this machine and its network, and the private IPv4 blocks (`*` stands
 * for one part of the name). A rule sees the name only; where a name leads, and IPv6, is up to the hook.
 */
const DENIED_HOSTS = [
  ...['localhost', '*.localhost', '*.local', '*.internal', '*.lan', '*.home.arpa'],
  ...['0', '10', '127'].map((n) => `${n}.*.*.*`),
  ...['169.254', '192.168', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}`)].map(
    (n) => `${n}.*.*`,
  ),
];

/** A path as a rule: from the root of the disk (`//`), its own special characters taken literally. */
const rule = (path: string): string => `/${path.replace(/[\\*?[\]!#]/g, '\\$&')}`;

export function webSpawn(o: {
  root: string;
  manifest: IslandManifest;
  /** The private home. */
  home: string;
  session: string;
  /** The switch is on and the island still asks for the web. */
  online: boolean;
  /** `unpublished`, relative to the root. */
  hidden: readonly string[];
}): WebSpawn {
  const { root, manifest: m } = o;
  const cwd = join(root, isle(m));
  const docs = join(root, DOCS);
  const note = join(cwd, noteFile(o.session));
  // the session reads its own note again
  const hidden = o.hidden.map((p) => join(root, p)).filter((p) => p !== note);
  const web = ['WebSearch', 'WebFetch'];
  const guard: WebGuardEnv = { home: o.home, dirs: [cwd, docs], hidden, note };
  const settings = {
    autoMemoryEnabled: false,
    disableSkillShellExecution: true,
    enableArtifact: false,
    includeGitInstructions: false,
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      disableBypassPermissionsMode: 'disable',
      // `Edit` rules are the ones Write is checked against
      allow: [...(o.online ? web : []), `Edit(${rule(note)})`],
      deny: [
        // without the built-in subagent the run calls WebFetch itself, and needs no Agent tool
        'Agent(web-fetch)',
        ...DENIED_HOSTS.map((h) => `WebFetch(domain:${h})`),
        ...[`${rule(o.home)}/**`, ...hidden.flatMap((p) => [rule(p), `${rule(p)}/**`])].map(
          (p) => `Read(${p})`,
        ),
      ],
    },
    hooks: {
      PreToolUse: [
        {
          matcher: '*',
          hooks: [
            {
              type: 'command',
              command: process.execPath,
              args: [
                '--import',
                pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
                join(import.meta.dirname, 'web-guard-hook.ts'),
              ],
              timeout: WEB.limits.hookSeconds,
              onFailure: 'block',
            },
          ],
        },
      ],
    },
  };
  return {
    cwd,
    args: [
      '--max-turns',
      String(m.maxTurns),
      '--model',
      m.model,
      // only `--settings` below counts; WebFetch stays because `--tools` names it
      '--restricted',
      '--tools',
      ['Read', 'Glob', 'Grep', 'Write', ...(o.online ? web : [])].join(','),
      '--disallowedTools',
      ['mcp__*', 'Bash', 'Edit', 'NotebookEdit', ...(o.online ? [] : web)].join(','),
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-chrome',
      '--append-system-prompt',
      WEB_PROMPT.system({
        name: m.name,
        role: m.role,
        note: noteFile(o.session),
        online: o.online,
      }),
      '--settings',
      JSON.stringify(settings),
      '--add-dir',
      docs,
    ],
    writable: [`${isle(m)}/reports/`],
    env: {
      FLEET_WEB_GUARD: JSON.stringify(guard),
      CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION: String(WEB.limits.searches),
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: undefined,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
      CLAUDE_CODE_DISABLE_ARTIFACT: '1',
      // no tool is left to be searched for: ToolSearch is not in `--tools`
      ENABLE_TOOL_SEARCH: 'false',
    },
  };
}
