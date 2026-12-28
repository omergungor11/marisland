/**
 * Fleet config (pure: no fs). `fleet/fleet.config.json` holds fleet-wide values; each island's
 * `island.json` is validated by hand against `fleet/schema/island.schema.json` (no ajv).
 */
import { SCHEDULE } from '../src/content/schedule.ts';
import { TERMINAL } from '../src/content/terminal.ts';
import { THEME_IDS } from '../src/world/types.ts';
import { FLEET_PORT, type FleetIsland } from '../src/fleet/protocol.ts';

/** Hand-offs one final message may open (M42, D-149): 2 for every island, 7 for hq. */
export const FLEET_CHAIN = { maxPerMessage: 2, maxPerMessageHq: 7 } as const;
export const maxPerMessage = (island: FleetIsland): number =>
  island === 'hq' ? FLEET_CHAIN.maxPerMessageHq : FLEET_CHAIN.maxPerMessage;

/** Done gate (TASK-632): `minTurns` = shortest session that gets nudged, `nudgeMaxTurns` = cap of the nudge turn. */
export interface DoneGateConfig {
  minTurns: number;
  nudgeMaxTurns: number;
}

/** Terminal sessions (TASK-730). Off unless `enabled` here or `FLEET_TERMINAL=1`. */
export interface TerminalConfig {
  enabled: boolean;
  windowHours: number;
  maxSessions: number;
  staleMinutes: number;
  /** Project name (last directory segment) → island. */
  projects: Record<string, FleetIsland>;
}

/** Scheduled tasks (TASK-733). Off unless `enabled` here or `FLEET_SCHEDULE=1`. */
export interface ScheduleConfig {
  enabled: boolean;
  /** Automatic starts per day, all schedules together (0 = none). */
  maxPerDay: number;
  graceMinutes: number;
  maxFailures: number;
}

export interface FleetConfig {
  port: number;
  /** Model alias of the title job. */
  titleModel: string;
  /** Defaults used when a manifest omits them. */
  maxTurns: number;
  maxChildren: number;
  /** M43: HQ auto-memory dir served as the `hq-memory` kb source (`~` allowed). */
  hqMemoryDir?: string;
  doneGate: DoneGateConfig;
  terminal?: TerminalConfig;
  schedule?: ScheduleConfig;
  /** Agent and skill studio (TASK-734): editing is off unless `enabled` here or `FLEET_STUDIO=1`. */
  studio?: { enabled: boolean };
}

export interface IslandManifest {
  theme: FleetIsland;
  name: string;
  role: string;
  model: 'haiku' | 'sonnet' | 'opus';
  maxTurns: number;
  maxChildren: number;
  /** false = a child session of this island opens no gates (default true). */
  childGates?: boolean;
  allowedTools: string[];
  addDirs: string[];
  owner: 'hq' | 'user';
  /** TASK-742: its sessions may use the web, once `FLEET_WEB=1` allows it. Research only. */
  web?: boolean;
  agents?: string[];
  panel?: { accent?: string };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `FLEET_PORT` env wins over the file (a second bridge next to the user's own). */
export function withEnvPort(
  cfg: FleetConfig,
  env: Record<string, string | undefined>,
): FleetConfig {
  const n = Number(env.FLEET_PORT);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? { ...cfg, port: n } : cfg;
}

/** `FLEET_TERMINAL=1|0` wins over the file; the other values come from the file or the defaults. */
export function terminalConfig(
  cfg: FleetConfig,
  env: Record<string, string | undefined>,
): TerminalConfig {
  const base = cfg.terminal ?? parseTerminal({});
  const flag = env.FLEET_TERMINAL;
  return flag === '1' || flag === '0' ? { ...base, enabled: flag === '1' } : base;
}

function parseTerminal(raw: unknown): TerminalConfig {
  if (!isObj(raw)) throw new Error('fleet.config: terminal must be an object');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean')
    throw new Error('fleet.config: terminal.enabled must be a boolean');
  const projects = raw.projects ?? {};
  if (
    !isObj(projects) ||
    !Object.values(projects).every((v) => (THEME_IDS as readonly unknown[]).includes(v))
  )
    throw new Error('fleet.config: terminal.projects must map a project name to an island');
  return {
    enabled: raw.enabled === true,
    windowHours: posInt(raw.windowHours, 'terminal.windowHours', TERMINAL.windowHours),
    maxSessions: posInt(raw.maxSessions, 'terminal.maxSessions', TERMINAL.maxSessions),
    staleMinutes: posInt(raw.staleMinutes, 'terminal.staleMinutes', TERMINAL.staleMinutes),
    projects: projects as Record<string, FleetIsland>,
  };
}

/** `FLEET_SCHEDULE=1|0` wins over the file; the limits come from the file or the defaults only. */
export function scheduleConfig(
  cfg: FleetConfig,
  env: Record<string, string | undefined>,
): ScheduleConfig {
  const base = cfg.schedule ?? parseSchedule({});
  const flag = env.FLEET_SCHEDULE;
  return flag === '1' || flag === '0' ? { ...base, enabled: flag === '1' } : base;
}

function parseSchedule(raw: unknown): ScheduleConfig {
  if (!isObj(raw)) throw new Error('fleet.config: schedule must be an object');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean')
    throw new Error('fleet.config: schedule.enabled must be a boolean');
  const upTo = (n: number, max: number, where: string): number => {
    if (n > max) throw new Error(`fleet.config: schedule.${where} must be at most ${max}`);
    return n;
  };
  const S = SCHEDULE;
  return {
    enabled: raw.enabled === true,
    maxPerDay: upTo(
      nonNegInt(raw.maxPerDay, 'schedule.maxPerDay', S.maxPerDay),
      S.maxPerDayMax,
      'maxPerDay',
    ),
    graceMinutes: upTo(
      posInt(raw.graceMinutes, 'schedule.graceMinutes', S.graceMinutes),
      S.graceMinutesMax,
      'graceMinutes',
    ),
    maxFailures: upTo(
      posInt(raw.maxFailures, 'schedule.maxFailures', S.maxFailures),
      S.maxFailuresMax,
      'maxFailures',
    ),
  };
}

/** `FLEET_STUDIO=1|0` wins over the file. */
export function studioEnabled(cfg: FleetConfig, env: Record<string, string | undefined>): boolean {
  const flag = env.FLEET_STUDIO;
  return flag === '1' || flag === '0' ? flag === '1' : cfg.studio?.enabled === true;
}

/** TASK-738: what talks about a brand with Claude (the chat too) starts only with it. Environment only. */
export const chatEnabled = (env: Record<string, string | undefined>): boolean =>
  env.FLEET_CHAT === '1';

/** TASK-742: sessions of an island with `web` get the web profile. Environment only. */
export const webEnabled = (env: Record<string, string | undefined>): boolean =>
  env.FLEET_WEB === '1';

function parseStudio(raw: unknown): { enabled: boolean } {
  if (!isObj(raw)) throw new Error('fleet.config: studio must be an object');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean')
    throw new Error('fleet.config: studio.enabled must be a boolean');
  return { enabled: raw.enabled === true };
}

function posInt(v: unknown, where: string, fallback: number): number {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1)
    throw new Error(`fleet.config: ${where} must be a positive integer`);
  return v;
}

function nonNegInt(v: unknown, where: string, fallback: number): number {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0)
    throw new Error(`fleet.config: ${where} must be an integer >= 0`);
  return v;
}

export function parseConfig(raw: unknown): FleetConfig {
  if (!isObj(raw)) throw new Error('fleet.config: root must be an object');
  const port = posInt(raw.port, 'port', FLEET_PORT);
  if (port > 65535) throw new Error('fleet.config: port out of range');
  if (raw.titleModel !== undefined && (typeof raw.titleModel !== 'string' || !raw.titleModel))
    throw new Error('fleet.config: titleModel must be a non-empty string');
  const dg = raw.doneGate;
  if (dg !== undefined && !isObj(dg)) throw new Error('fleet.config: doneGate must be an object');
  return {
    port,
    titleModel: (raw.titleModel as string | undefined) ?? 'haiku',
    maxTurns: posInt(raw.maxTurns, 'maxTurns', 30),
    maxChildren: posInt(raw.maxChildren, 'maxChildren', 6),
    doneGate: {
      minTurns: nonNegInt(dg?.minTurns, 'doneGate.minTurns', 5),
      nudgeMaxTurns: nonNegInt(dg?.nudgeMaxTurns, 'doneGate.nudgeMaxTurns', 3),
    },
    ...(raw.terminal !== undefined ? { terminal: parseTerminal(raw.terminal) } : {}),
    ...(raw.schedule !== undefined ? { schedule: parseSchedule(raw.schedule) } : {}),
    ...(raw.studio !== undefined ? { studio: parseStudio(raw.studio) } : {}),
    ...(typeof raw.hqMemoryDir === 'string' && raw.hqMemoryDir
      ? { hqMemoryDir: raw.hqMemoryDir }
      : {}),
  };
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${what}: invalid JSON (${(e as Error).message})`, { cause: e });
  }
}

export const parseConfigText = (text: string): FleetConfig =>
  parseConfig(parseJson(text, 'fleet.config'));

const MODELS = ['haiku', 'sonnet', 'opus'];
const KEYS = [
  'theme',
  'name',
  'role',
  'model',
  'maxTurns',
  'maxChildren',
  'childGates',
  'allowedTools',
  'addDirs',
  'owner',
  'web',
  'agents',
  'panel',
];
const REQUIRED = ['theme', 'name', 'role', 'model', 'maxTurns', 'allowedTools', 'addDirs', 'owner'];

const strArr = (v: unknown, minLen: number): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length >= minLen);

/** Problems with an island manifest (empty = valid). `dirName` must equal `theme`. */
export function validateManifest(raw: unknown, dirName: string): string[] {
  if (!isObj(raw)) return ['island.json: root must be an object'];
  const p: string[] = [];
  for (const k of REQUIRED) if (raw[k] === undefined) p.push(`missing required key "${k}"`);
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) p.push(`unknown key "${k}"`);
  const { theme, name, role, model, maxTurns, maxChildren, owner } = raw;
  if (theme !== undefined) {
    if (!(THEME_IDS as readonly string[]).includes(theme as string))
      p.push(`theme "${String(theme)}" is not a ThemeId`);
    if (theme !== dirName) p.push(`theme "${String(theme)}" != directory "${dirName}"`);
  }
  const str = (v: unknown, k: string, min: number, max: number): void => {
    if (v !== undefined && (typeof v !== 'string' || v.length < min || v.length > max))
      p.push(`${k} must be a string of ${min}-${max} chars`);
  };
  str(name, 'name', 2, 40);
  str(role, 'role', 10, 200);
  if (model !== undefined && !MODELS.includes(model as string))
    p.push(`model "${String(model)}" must be one of ${MODELS.join('|')} (never fable)`);
  const int = (v: unknown, k: string, min: number, max: number): void => {
    if (v !== undefined && (!Number.isInteger(v) || (v as number) < min || (v as number) > max))
      p.push(`${k} must be an integer ${min}-${max}`);
  };
  int(maxTurns, 'maxTurns', 1, 200);
  int(maxChildren, 'maxChildren', 0, 20);
  if (raw.childGates !== undefined && typeof raw.childGates !== 'boolean')
    p.push('childGates must be a boolean');
  if (raw.allowedTools !== undefined && !strArr(raw.allowedTools, 1))
    p.push('allowedTools must be a list of non-empty strings');
  if (raw.addDirs !== undefined && !strArr(raw.addDirs, 1))
    p.push('addDirs must be a list of non-empty strings');
  if (owner !== undefined && owner !== 'hq' && owner !== 'user') p.push('owner must be hq|user');
  if (raw.web !== undefined && typeof raw.web !== 'boolean') p.push('web must be a boolean');
  if (raw.web === true && dirName !== 'research') p.push('web is for the research island only');
  if (raw.agents !== undefined && !strArr(raw.agents, 0))
    p.push('agents must be a list of strings');
  if (raw.panel !== undefined) {
    const a = isObj(raw.panel) ? raw.panel.accent : undefined;
    if (!isObj(raw.panel) || (a !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(a))))
      p.push('panel.accent must be #rrggbb');
  }
  return p;
}

/** Validate + fill the `maxChildren` default. Throws with every problem listed. */
export function parseManifest(raw: unknown, dirName: string, fleet: FleetConfig): IslandManifest {
  const problems = validateManifest(raw, dirName);
  if (problems.length) throw new Error(`island ${dirName}: ${problems.join('; ')}`);
  const m = raw as IslandManifest;
  return {
    ...m,
    maxChildren: m.maxChildren ?? fleet.maxChildren,
    childGates: m.childGates ?? true,
  };
}

export const parseManifestText = (
  text: string,
  dirName: string,
  fleet: FleetConfig,
): IslandManifest => parseManifest(parseJson(text, `island ${dirName}`), dirName, fleet);

export interface IslandSpawn {
  /** Working directory of the session. */
  cwd: string;
  /** Manifest-derived claude flags (tools, turns, model, add-dir, settings). */
  args: string[];
  /** Repo-relative prefixes (trailing slash) the session may write to. */
  writable: string[];
}

/**
 * The one place the island folder layout is applied (FLEET.md "Dizin yapısı"): cwd is the island
 * dir, the rest comes from its manifest. Auto-memory lands in `<island>/memory/` through
 * `autoMemoryDirectory`. `privateDir` is denied by absolute path (TASK-737): a session on a project
 * whose directory contains it has it among its working directories.
 */
export function islandSpawn(root: string, m: IslandManifest, privateDir: string): IslandSpawn {
  const cwd = `${root}/fleet/islands/${m.theme}`;
  const args = [
    '--allowedTools',
    m.allowedTools.join(','),
    '--max-turns',
    String(m.maxTurns),
    '--model',
    m.model,
    ...m.addDirs.flatMap((d) => ['--add-dir', `${root}/${d}`]),
    '--settings',
    // the island's settings.json says the second one too: an edit there must not switch it off
    JSON.stringify({
      autoMemoryDirectory: `${cwd}/memory`,
      disableSkillShellExecution: true,
      // `//` = from the filesystem root; `Read` is also tried on Grep and Glob, `Edit` covers Write
      // the schedules are in `runs`: one written there would start by itself after a restart
      permissions: {
        deny: [
          `Read(/${privateDir}/**)`,
          `Edit(/${privateDir}/**)`,
          `Edit(/${root}/fleet/runs/**)`,
          // it works in the background, which `runEnv` switches off for the other tools
          'Monitor',
        ],
      },
    }),
  ];
  const writable = [
    `fleet/islands/${m.theme}/`,
    ...m.addDirs.map((d) => `${d.replace(/\/+$/, '')}/`),
  ];
  return { cwd, args, writable };
}
