/**
 * "Markayı tanı" (TASK-738): what one read-only `claude` run over a brand's project directories is
 * started with, and what is taken from its answer. No process here (`brand-desk.ts`).
 *
 * The directories are untrusted text. What holds is not the prompt but the flags: three reading tools,
 * reads only below cwd and the added directories, no MCP, hooks, plugins, skills or memory files. The
 * answer is a proposal; every file it names is looked up here.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { BRAND } from '../src/content/brand.ts';
import { SECTION_IDS, factLine } from '../src/fleet/brand-file.ts';
import type { BrandSectionId, FleetBrand, FleetProject } from '../src/fleet/protocol.ts';
import { HIDDEN } from '../src/fleet/studio-file.ts';
import { SECRET_FILES } from './chat-spawn.ts';
import { opensPrivate, realPath, within } from './private.ts';

const W = BRAND.why;
const R = BRAND.run;
/** Never read, wherever they are. */
const SECRETS = [...SECRET_FILES, '.npmrc', '.netrc'];

/** A project the run may read, with every link in its path resolved. */
export interface LearnDir {
  id: string;
  dir: string;
}

/**
 * The brand's directories, or an Error with the message for the panel: nothing is left out silently.
 * Refused is one that holds the private home, Claude's own directory (`claudeDir`: every transcript),
 * or a project of another brand.
 */
export function learnDirs(o: {
  brand: FleetBrand;
  brands: readonly FleetBrand[];
  projects: readonly FleetProject[];
  home: string;
  claudeDir: string;
}): LearnDir[] {
  const { brand, projects } = o;
  const mine = projects.filter((p) => brand.projects.includes(p.id));
  const others = projects.filter((p) =>
    o.brands.some((b) => b.id !== brand.id && b.projects.includes(p.id)),
  );
  if (!mine.length) throw new Error(W.noProject);
  return mine.map((p) => {
    if (!existsSync(p.dir) || !statSync(p.dir).isDirectory())
      throw new Error(W.projectGone(p.name));
    const dir = realpathSync(p.dir);
    if (opensPrivate(dir, o.home) || opensPrivate(dir, o.claudeDir))
      throw new Error(W.projectOpens(p.name));
    if (others.some((x) => within(dir, realPath(x.dir)))) throw new Error(W.projectOther(p.name));
    return { id: p.id, dir };
  });
}

/** Rules, headings and limits are data (`content/brand.ts`); the names and paths go on stdin. */
export const learnPrompt = (name: string, dirs: readonly LearnDir[]): string =>
  R.prompt({
    name,
    projects: dirs.map((d) => [d.id, d.dir]),
    sections: SECTION_IDS.map(
      (id) => `- ${id} (${BRAND.sections[id].heading}): ${BRAND.sections[id].ask}`,
    ).join('\n'),
    facts: BRAND.factsMax,
    chars: BRAND.factMax,
  });

/** No length limits in it: not every validator takes them, and `readFacts` has the last word. */
export const LEARN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: SECTION_IDS,
  properties: Object.fromEntries(
    SECTION_IDS.map((id) => [
      id,
      {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'source'],
          properties: { text: { type: 'string' }, source: { type: 'string' } },
        },
      },
    ]),
  ),
};

/**
 * The whole argv. `home`: the private home, of which only cwd (`brands/<id>/`) is readable. The
 * prompt goes to stdin: some flags take a list and would swallow it.
 */
export function learnArgs(home: string, dirs: readonly LearnDir[]): string[] {
  const settings = {
    autoMemoryEnabled: false,
    disableAllHooks: true,
    includeGitInstructions: false,
    permissions: {
      // cwd and the --add-dir ones are the working directories
      blockReadsOutsideWorkingDirectories: true,
      deny: [`Read(/${home}/*.json)`, ...SECRETS.map((f) => `Read(//**/${f})`)],
    },
  };
  return [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(LEARN_SCHEMA),
    // leaves out user, project and local settings, and with them their plugins and hooks
    '--restricted',
    '--tools',
    'Read,Glob,Grep',
    '--strict-mcp-config',
    // the second half says again what `--tools` says
    '--disallowedTools',
    'mcp__*,Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch',
    '--disable-slash-commands',
    '--no-chrome',
    // no --allowedTools: a read inside the working directories needs none, one outside gets no answer
    '--permission-mode',
    'default',
    '--permission-prompts',
    'none',
    // no transcript: it would hold private text, and the terminal list would show it as a session
    '--no-session-persistence',
    '--model',
    R.model,
    '--max-turns',
    String(R.maxTurns),
    '--max-budget-usd',
    String(R.budgetUsd),
    '--append-system-prompt',
    R.rules,
    '--settings',
    JSON.stringify(settings),
    ...dirs.flatMap((d) => ['--add-dir', d.dir]),
  ];
}

/** CLAUDE.md files (the brand directory lies in this repo) and memory are not instructions here. */
export function learnEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: _, ...rest } = env;
  return {
    ...rest,
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface LearnAnswer {
  /** The structured output; unset: `why` there is none. */
  output?: Record<string, unknown>;
  why?: string;
  costUsd?: number;
}

/** stdout of the run: one `result` object, or the list of all messages (verbose). */
export function readAnswer(stdout: string): LearnAnswer {
  let v: unknown;
  try {
    v = JSON.parse(stdout);
  } catch {
    return { why: W.answer };
  }
  const r: unknown = Array.isArray(v) ? v.filter((x) => isObj(x) && x.type === 'result').at(-1) : v;
  if (!isObj(r)) return { why: W.answer };
  const c = r.total_cost_usd;
  const cost = typeof c === 'number' && c >= 0 ? { costUsd: c } : {};
  if (r.subtype === 'error_max_budget_usd') return { why: W.budget, ...cost };
  if (r.subtype === 'error_max_turns') return { why: W.turns, ...cost };
  if (r.subtype !== 'success' || r.is_error === true || !isObj(r.structured_output))
    return { why: W.answer, ...cost };
  return { output: r.structured_output, ...cost };
}

/** `<project id>/<path>` of a file that is there, inside one of the directories; else undefined. */
export function checkedSource(source: unknown, dirs: readonly LearnDir[]): string | undefined {
  if (typeof source !== 'string' || source.length > 200 || HIDDEN.test(source)) return undefined;
  const s = source.trim();
  for (const d of dirs) {
    const path = s.startsWith(`${d.id}/`)
      ? s.slice(d.id.length + 1)
      : s.startsWith(d.dir + sep)
        ? s.slice(d.dir.length + 1)
        : '';
    if (!path) continue;
    const file = resolve(d.dir, path);
    try {
      const real = realpathSync(file);
      if (!real.startsWith(d.dir + sep) || !statSync(real).isFile()) continue;
    } catch {
      continue;
    }
    const named = join(d.id, relative(d.dir, file)).split(sep).join('/');
    // it goes between brackets
    return /[()]/.test(named) ? undefined : named;
  }
  return undefined;
}

/** The facts as lines for `BRAND.md`: with a file that exists, or marked as a guess. */
export function readFacts(
  output: Record<string, unknown>,
  dirs: readonly LearnDir[],
): Partial<Record<BrandSectionId, string[]>> {
  const out: Partial<Record<BrandSectionId, string[]>> = {};
  for (const id of SECTION_IDS) {
    const list = output[id];
    if (!Array.isArray(list)) continue;
    out[id] = list
      .slice(0, BRAND.factsMax)
      .flatMap((f) =>
        isObj(f) && typeof f.text === 'string'
          ? [factLine(f.text, checkedSource(f.source, dirs))]
          : [],
      )
      .filter(Boolean);
  }
  return out;
}
