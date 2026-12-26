/**
 * argv, cwd, environment and settings of ONE chat turn (TASK-739). `--resume` restores none of the
 * flags, so all of them are built again for every turn. Starts nothing and writes nothing; what it has
 * to know about the disk comes through `ChatDisk`.
 *
 * Who may read what:
 *   brand agent     `brands/<id>/` (cwd) and that brand's registered project directories
 *   general agent   the registered brands' own directories; its cwd is an empty one
 * The first guard is what is NOT passed: only these directories are working directories, by their
 * resolved path, and `blockReadsOutsideWorkingDirectories` refuses every read elsewhere. A project
 * directory that contains the private home, Claude's own transcripts or a project of another brand is
 * left out (`closed`): a `Read` deny inside a working directory is only best effort for Grep and Glob.
 * The deny rules are the second guard, for links that lead out of a project directory.
 */
import { join } from 'node:path';
import { CHAT, CHAT_PROMPT } from '../src/content/chat.ts';
import type { ChatClosed, FleetBrand, FleetProject } from '../src/fleet/protocol.ts';
import { ANSWER_SCHEMA, BRAND_ANSWER_SCHEMA } from './chat-answer.ts';
import { within } from './private.ts';

export interface ChatDisk {
  /** The path with every link resolved; the part that does not exist stays as it is. */
  real(path: string): string;
  isDir(path: string): boolean;
  /** Names in a directory; a missing one has none. */
  names(dir: string): string[];
  /** Resolved targets of all links below a directory. */
  links(dir: string): string[];
}

export interface ChatSpawnInput {
  /** The private home. */
  home: string;
  /** Claude Code's own directory (`~/.claude`): the transcripts of all conversations are in it. */
  claudeDir: string;
  /** Unset: the general agent. */
  brand?: string;
  brands: readonly FleetBrand[];
  projects: readonly FleetProject[];
  /** Claude session id; `resume`: it exists. */
  session: string;
  resume: boolean;
  disk: ChatDisk;
}

export interface ChatSpawn {
  cwd: string;
  args: string[];
  /** On top of the bridge's own environment; undefined removes a variable. */
  env: Record<string, string | undefined>;
  /** What the agent can read, for its prompt: label and resolved path. */
  open: { name: string; dir: string }[];
  closed: ChatClosed[];
}

/** Files of a project that hold secrets. A project may well have them; the chat never needs them. */
export const SECRET_FILES = [
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '*.p12',
  'id_rsa*',
  'id_ed25519*',
  '.npmrc',
  '.netrc',
];

const overlap = (a: string, b: string): boolean => within(a, b) || within(b, a);

/** Throws with the message the panel shows when the brand is not there or its directory is not safe. */
export function chatSpawn(o: ChatSpawnInput): ChatSpawn {
  const { disk } = o;
  const home = disk.real(o.home);
  const claude = disk.real(o.claudeDir);
  const brandsDir = join(home, 'brands');
  /** Exactly its place in the home, and no link below it leads out. */
  const safe = (id: string): boolean => {
    const dir = join(brandsDir, id);
    return (
      /^[a-z0-9-]+$/.test(id) &&
      disk.real(dir) === dir &&
      disk.links(dir).every((target) => within(dir, target))
    );
  };

  const open: ChatSpawn['open'] = [];
  const closed: ChatClosed[] = [];
  const deny = [claude];
  let cwd: string;
  let mine: string[];
  if (o.brand === undefined) {
    cwd = join(home, 'general');
    if (disk.real(cwd) !== cwd || disk.links(cwd).length) throw new Error(CHAT.why.place);
    const known = o.brands.filter((b) => safe(b.id) && disk.isDir(join(brandsDir, b.id)));
    open.push(...known.map((b) => ({ name: b.name, dir: join(brandsDir, b.id) })));
    mine = known.map((b) => b.id);
  } else {
    const brand = o.brands.find((b) => b.id === o.brand);
    if (!brand) throw new Error(CHAT.why.brand);
    if (!safe(brand.id)) throw new Error(CHAT.why.place);
    cwd = join(brandsDir, brand.id);
    mine = [brand.id];
    const own = new Set(brand.projects);
    const taken = new Set(o.brands.flatMap((b) => (b === brand ? [] : b.projects)));
    const others = o.projects.filter((p) => taken.has(p.id)).map((p) => disk.real(p.dir));
    for (const p of o.projects) {
      if (!own.has(p.id)) continue;
      const dir = disk.real(p.dir);
      const why = !disk.isDir(dir)
        ? 'missing'
        : overlap(dir, home) || overlap(dir, claude)
          ? 'private'
          : others.some((x) => within(dir, x))
            ? 'brand'
            : undefined;
      if (why) closed.push({ project: p.id, why });
      else open.push({ name: p.name, dir });
    }
    // one that contains a directory of this brand cannot be denied without closing that too
    deny.push(...others.filter((x) => !open.some((d) => within(x, d.dir))));
  }
  const keep = o.brand === undefined ? ['brands', 'general'] : ['brands'];
  const rest = (names: string[], kept: string[]): string[] =>
    [...new Set(names)].filter((n) => !kept.includes(n));
  deny.push(
    ...rest(['chats', 'projects.json', 'brands.json', ...disk.names(home)], keep).map((n) =>
      join(home, n),
    ),
    ...rest([...o.brands.map((b) => b.id), ...disk.names(brandsDir)], mine).map((n) =>
      join(brandsDir, n),
    ),
  );

  const L = CHAT.limits;
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    ...(o.resume ? ['--resume', o.session] : ['--session-id', o.session]),
    '--model',
    CHAT.model,
    '--max-turns',
    String(L.steps),
    '--max-budget-usd',
    String(L.budgetUsd),
    // whatever would ask is denied; reads inside the working directories do not ask
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    '--tools',
    'Read,Glob,Grep',
    '--disallowedTools',
    'mcp__*,Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-chrome',
    // no settings of the user, the repo around the home, or a project, and with them no hooks or
    // plugins; the file tools stay inside the working directories
    '--restricted',
    '--append-system-prompt',
    CHAT_PROMPT.system,
    '--json-schema',
    JSON.stringify(o.brand === undefined ? ANSWER_SCHEMA : BRAND_ANSWER_SCHEMA),
    '--settings',
    JSON.stringify({
      autoMemoryEnabled: false,
      disableAllHooks: true,
      disableSkillShellExecution: true,
      permissions: {
        blockReadsOutsideWorkingDirectories: true,
        // `//` = from the filesystem root; a rule also applies to what a link resolves to
        deny: [
          ...deny.flatMap((p) => [`Read(/${p})`, `Read(/${p}/**)`]),
          ...open.flatMap((d) => SECRET_FILES.map((f) => `Read(/${d.dir}/**/${f})`)),
        ],
      },
    }),
    ...open.flatMap((d) => ['--add-dir', d.dir]),
  ];
  const env = {
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: undefined,
    // inherited from a bridge that was started inside Claude Code, it would make the chat look like
    // a terminal session (`terminal.ts`)
    CLAUDE_CODE_ENTRYPOINT: undefined,
  };
  return { cwd, args, env, open, closed };
}
