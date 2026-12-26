/** Post-run bounds check (FLEET.md "Kontrol (HQ)" 2). Pure: `git status --porcelain` text in, verdict out. */
import { THEME_IDS } from '../src/world/types.ts';

/** Paths from `git status --porcelain` (v1). Renames yield both sides; quoted paths are unquoted. */
export function porcelainPaths(out: string): string[] {
  const unq = (s: string): string =>
    s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s;
  const paths: string[] = [];
  for (const line of out.split('\n')) {
    if (line.length < 4) continue;
    const rest = line.slice(3);
    for (const part of rest.split(' -> ')) paths.push(unq(part));
  }
  return paths;
}

/**
 * First path that changed since `before` (the status when the session started) and is not under
 * one of the `allowed` prefixes (trailing slash). `fleet/runs/` is always allowed. A path counts
 * as changed when its porcelain line is new; edits to an already-dirty file are not detected.
 */
export function firstOutOfBounds(
  before: string,
  after: string,
  allowed: readonly string[],
): string | undefined {
  const old = new Set(before.split('\n'));
  const fresh = after.split('\n').filter((l) => l && !old.has(l));
  const ok = [...allowed, 'fleet/runs/'];
  for (const p of porcelainPaths(fresh.join('\n')))
    if (!ok.some((a) => p.startsWith(a) || `${p}/` === a)) return p;
  return undefined;
}

/**
 * TASK-734: what decides a session's rights and prompts lives in `.claude` directories (settings,
 * agents, skills, commands; also those of the added directories). No session may change one, its own
 * island's included, and an edit to a file that was already dirty counts. The one exception: HQ
 * manages the other islands' `settings.json` and `island.json`.
 *
 * TASK-748: an island's manifest names its tools and directories, and an `.mcp.json` its servers: code
 * that an allowed command runs could give the next session more than the user did.
 */
export type PolicyState = ReadonlyMap<string, string>;

const isPolicy = (path: string): boolean =>
  path.split('/').includes('.claude') || /(?:^|\/)\.mcp\.json$/.test(path);
const HQ_MAY = /^fleet\/islands\/(?!hq\/)[^/]+\/(?:\.claude\/settings|island)\.json$/;

/** Always looked at: `git status` is usually silent about the first (the user's global git config). */
const FIXED_POLICY = THEME_IDS.flatMap((t) =>
  ['.claude/settings.local.json', 'island.json', '.mcp.json'].map((f) => `fleet/islands/${t}/${f}`),
);

/**
 * Dirty policy files of a `git status` plus the fixed ones, each with `stamp` of its
 * content (a missing file has one too).
 */
export const policyState = (porcelain: string, stamp: (path: string) => string): PolicyState =>
  new Map(
    [...porcelainPaths(porcelain).filter(isPolicy), ...FIXED_POLICY].map((p) => [p, stamp(p)]),
  );

/** First policy file whose content is not what it was at `before` (`hq`: an HQ session runs too). */
export function policyChange(
  before: PolicyState,
  porcelain: string,
  stamp: (path: string) => string,
  hq: boolean,
): string | undefined {
  const now = policyState(porcelain, stamp);
  for (const [p, s] of now) if (before.get(p) !== s && !(hq && HQ_MAY.test(p))) return p;
  // no longer dirty: committed as it was, or put back / deleted
  for (const [p, s] of before)
    if (!now.has(p) && stamp(p) !== s && !(hq && HQ_MAY.test(p))) return p;
  return undefined;
}
