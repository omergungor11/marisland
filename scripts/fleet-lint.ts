/**
 * `pnpm fleet:lint` (TASK-567): checks the island layout from `mar-plans/FLEET.md` "Dizin yapısı".
 * `lintFleet(root)` returns the problems (empty = clean); the CLI exits 1 on any. The vitest run
 * (`scripts/fleet-lint.test.ts`) calls it on the real repo, so `pnpm test` guards the layout.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateManifest, type IslandManifest } from '../server/config.ts';
import { openAddDirs, PRIVATE_DIR, privateDir } from '../server/private.ts';
import { readEntries } from '../server/studio-files.ts';
import {
  lintEntries,
  modelsUpTo,
  wholeTools,
  type StudioEntry,
  type StudioRules,
} from '../src/fleet/studio-file.ts';
import { THEME_IDS } from '../src/world/types.ts';

const CLAUDE_MD_MAX_LINES = 120;
const REFERENCE_ISLAND = 'coding';

const read = (p: string): string => readFileSync(p, 'utf8');
const isDir = (p: string): boolean => existsSync(p) && statSync(p).isDirectory();

function readSettings(path: string): { deny: string[]; skillShellOff: boolean } | string {
  try {
    const o = JSON.parse(read(path)) as {
      permissions?: { deny?: unknown };
      disableSkillShellExecution?: unknown;
    };
    const d = o.permissions?.deny;
    if (!Array.isArray(d)) return 'permissions.deny is not a list';
    return { deny: d as string[], skillShellOff: o.disableSkillShellExecution === true };
  } catch (e) {
    return `unreadable (${(e as Error).message})`;
  }
}

/**
 * Rules every island needs whatever the reference island says (TASK-734): a session must not write
 * what sets its own rights and prompts, nor another island's agents and skills. `/` anchors at the
 * session's directory; the `**` ones also reach into added directories. `Edit` covers every file tool.
 */
const POLICY_DENY = [
  'Edit(/.claude/**)',
  'Edit(**/.claude/agents/**)',
  'Edit(**/.claude/skills/**)',
  'Edit(**/.claude/commands/**)',
];

/**
 * TASK-737: the private home, from an island's directory. A second layer: it lies outside every
 * `addDirs`, and the bridge denies it by absolute path as well. The Bash rules only match the text of a
 * command; `git diff --no-index` would print any file.
 */
const PRIVATE_DENY = [
  `Read(../../../${PRIVATE_DIR}/**)`,
  `Edit(../../../${PRIVATE_DIR}/**)`,
  `Bash(*${PRIVATE_DIR}*)`,
  'Bash(*--no-index*)',
];

/** Frontmatter keys of a memory file; `type` may sit top-level or under `metadata:`. */
function frontmatterKeys(text: string): Set<string> | undefined {
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!m) return undefined;
  const keys = new Set<string>();
  for (const line of m[1].split('\n')) {
    const k = /^(\s*)([A-Za-z_][\w-]*):/.exec(line);
    if (k) keys.add(k[2]);
  }
  return keys;
}

/** HQ manages the other islands' manifests and settings (FLEET.md "Kontrol (HQ)" 3), so it may write to siblings. */
const HQ_EXEMPT_RULES = ['Edit(../*/**)', 'Write(../*/**)'];

/** What belongs in an island's `.claude`; a `settings.local.json` or `commands/` would bypass HQ. */
const CLAUDE_DIR = ['settings.json', 'agents', 'skills', '.DS_Store'];

const islandsOf = (root: string): string => resolve(root, 'fleet/islands');
const referenceSettings = (root: string): ReturnType<typeof readSettings> =>
  readSettings(resolve(islandsOf(root), REFERENCE_ISLAND, '.claude/settings.json'));

const manifestOf = (root: string, dir: string): { model?: unknown; allowedTools?: unknown } => {
  try {
    const raw: unknown = JSON.parse(read(resolve(islandsOf(root), dir, 'island.json')));
    return validateManifest(raw, dir).length ? {} : (raw as { model: string });
  } catch {
    return {};
  }
};

/** What an agent file of the island may hold (TASK-734); nothing while its manifest is not valid. */
export function studioRules(root: string, island: string): StudioRules {
  const own = manifestOf(root, island);
  const used = THEME_IDS.map((t) => String(manifestOf(root, t).model));
  return {
    island,
    tools: wholeTools((own.allowedTools ?? []) as string[]),
    models: modelsUpTo(String(own.model), used),
  };
}

export function lintFleet(root: string): string[] {
  const problems: string[] = [];
  const islandsDir = islandsOf(root);
  if (!isDir(islandsDir)) return ['fleet/islands/ is missing'];

  const ref = referenceSettings(root);
  if (typeof ref === 'string') problems.push(`${REFERENCE_ISLAND}: settings.json ${ref}`);

  const dirs = readdirSync(islandsDir).filter((d) => isDir(resolve(islandsDir, d)));
  for (const id of THEME_IDS) if (!dirs.includes(id)) problems.push(`island "${id}" is missing`);

  for (const dir of dirs) problems.push(...lintIsland(root, dir));

  for (const f of trackedPrivate(root)) problems.push(`${f}: private data is tracked by git`);
  return problems;
}

/**
 * Tracked files that must not be public (TASK-737): anything in the private home, the project list's
 * old place, and any file with a project entry (a JSON `dir` that is an absolute path). Outside a git repository: none.
 */
export function trackedPrivate(root: string): string[] {
  const git = (...args: string[]): string[] => {
    try {
      const out = execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 26,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return out.split('\0').filter(Boolean);
    } catch {
      return []; // `git grep` without a match exits 1
    }
  };
  return [
    ...new Set([
      ...git('ls-files', '-z', '--', PRIVATE_DIR, 'fleet/projects.json').filter(
        (f) => f !== `${PRIVATE_DIR}/.gitkeep`,
      ),
      ...git('grep', '-zlE', '"dir"[[:space:]]*:[[:space:]]*"(/|~)'),
    ]),
  ];
}

/**
 * One island. `entries` = its agents and skills, by default those on disk: the studio passes them as
 * they would be after a write (TASK-734).
 */
export function lintIsland(
  root: string,
  dir: string,
  entries: readonly StudioEntry[] = readEntries(root, dir),
): string[] {
  const problems: string[] = [];
  const islandsDir = islandsOf(root);
  const ref = referenceSettings(root);
  const at = (p: string): string => `${dir}: ${p}`;
  const base = resolve(islandsDir, dir);
  if (!(THEME_IDS as readonly string[]).includes(dir)) problems.push(at('not a ThemeId'));

  const manifest = resolve(base, 'island.json');
  if (!existsSync(manifest)) problems.push(at('island.json missing'));
  else {
    try {
      const raw: unknown = JSON.parse(read(manifest));
      const bad = validateManifest(raw, dir);
      for (const p of bad) problems.push(at(`island.json: ${p}`));
      if (!bad.length)
        for (const d of openAddDirs(root, privateDir(root, {}), (raw as IslandManifest).addDirs))
          problems.push(at(`island.json: addDirs "${d}" opens ${PRIVATE_DIR}/`));
    } catch (e) {
      problems.push(at(`island.json: invalid JSON (${(e as Error).message})`));
    }
  }

  const claude = resolve(base, 'CLAUDE.md');
  if (!existsSync(claude)) problems.push(at('CLAUDE.md missing'));
  else {
    const n = read(claude).trimEnd().split('\n').length;
    if (n > CLAUDE_MD_MAX_LINES)
      problems.push(at(`CLAUDE.md has ${n} lines (max ${CLAUDE_MD_MAX_LINES})`));
  }

  const settings = resolve(base, '.claude/settings.json');
  if (!existsSync(settings)) problems.push(at('.claude/settings.json missing'));
  else {
    const own = readSettings(settings);
    if (typeof own === 'string') problems.push(at(`settings.json ${own}`));
    else {
      for (const rule of new Set([
        ...POLICY_DENY,
        ...PRIVATE_DENY,
        ...(typeof ref === 'string' ? [] : ref.deny),
      ]))
        if (dir === 'hq' && HQ_EXEMPT_RULES.includes(rule)) continue;
        else if (!own.deny.includes(rule)) problems.push(at(`settings.json deny lacks "${rule}"`));
      if (!own.skillShellOff)
        problems.push(at('settings.json lacks "disableSkillShellExecution": true'));
    }
  }

  for (const sub of ['knowledge', 'reports', '.claude/skills', '.claude/agents'])
    if (!isDir(resolve(base, sub))) problems.push(at(`${sub}/ missing`));

  const memoryDir = resolve(base, 'memory');
  if (!existsSync(resolve(memoryDir, 'MEMORY.md'))) problems.push(at('memory/MEMORY.md missing'));
  if (isDir(memoryDir))
    for (const f of readdirSync(memoryDir)) {
      if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
      const keys = frontmatterKeys(read(resolve(memoryDir, f)));
      if (!keys) problems.push(at(`memory/${f} has no frontmatter`));
      else
        for (const k of ['name', 'description', 'type'])
          if (!keys.has(k)) problems.push(at(`memory/${f} frontmatter lacks "${k}"`));
    }

  for (const e of entries)
    if (e.kind === 'agent' && !e.name.startsWith(`${dir}-`))
      problems.push(at(`.claude/agents/${e.name}.md must be named ${dir}-*.md`));

  const claudeDir = resolve(base, '.claude');
  if (isDir(claudeDir))
    for (const f of readdirSync(claudeDir))
      if (!CLAUDE_DIR.includes(f)) problems.push(at(`.claude/${f} does not belong there`));
  for (const p of lintEntries(entries, studioRules(root, dir))) problems.push(at(p));
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = lintFleet(resolve(import.meta.dirname, '..'));
  for (const p of problems) console.error(`fleet-lint: ${p}`);
  if (problems.length) process.exit(1);
  console.info('fleet-lint: ok');
}
