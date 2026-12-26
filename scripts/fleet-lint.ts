/**
 * `pnpm fleet:lint` (TASK-567): checks the island layout from `mar-plans/FLEET.md` "Dizin yapısı".
 * `lintFleet(root)` returns the problems (empty = clean); the CLI exits 1 on any. The vitest run
 * (`scripts/fleet-lint.test.ts`) calls it on the real repo, so `pnpm test` guards the layout.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateManifest } from '../server/config.ts';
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

  const projectsFile = resolve(root, 'fleet/projects.json');
  if (existsSync(projectsFile)) problems.push(...lintProjects(read(projectsFile)));
  return problems;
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
      for (const p of validateManifest(JSON.parse(read(manifest)), dir))
        problems.push(at(`island.json: ${p}`));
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
      for (const rule of new Set([...POLICY_DENY, ...(typeof ref === 'string' ? [] : ref.deny)]))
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

/** `fleet/projects.json` shape (M43): unique slug ids, non-empty names, absolute dirs. */
export function lintProjects(text: string): string[] {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch (e) {
    return [`projects.json: invalid JSON (${(e as Error).message})`];
  }
  const list = (o as { projects?: unknown } | null)?.projects;
  if (!Array.isArray(list)) return ['projects.json: "projects" must be a list'];
  const problems: string[] = [];
  const seen = new Set<string>();
  list.forEach((p: unknown, i) => {
    const q = (p ?? {}) as Record<string, unknown>;
    const at = `projects.json[${i}]`;
    if (typeof q.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(q.id))
      problems.push(`${at}: id must be a slug`);
    else if (seen.has(q.id)) problems.push(`${at}: duplicate id "${q.id}"`);
    else seen.add(q.id);
    if (typeof q.name !== 'string' || !q.name.trim()) problems.push(`${at}: name is empty`);
    if (typeof q.dir !== 'string' || !isAbsolute(q.dir))
      problems.push(`${at}: dir must be an absolute path`);
  });
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = lintFleet(resolve(import.meta.dirname, '..'));
  for (const p of problems) console.error(`fleet-lint: ${p}`);
  if (problems.length) process.exit(1);
  console.info('fleet-lint: ok');
}
