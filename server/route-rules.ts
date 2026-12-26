/**
 * From the agent's proposal to a route the user can approve (TASK-740, D-221). The proposal is model
 * output and not trusted: what is checked here holds, whatever the model was told
 * (`CHAT_PROMPT.route` says the same rules from the same values). Pure.
 *
 * A task is text for the user and the island, nothing in it is read: islands come from the manifests,
 * permissions and limits of a step are not part of a route at all.
 */
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { ROUTE_RESEARCH, ROUTE_WHY, type CHAT } from '../src/content/chat.ts';
import type {
  ChatRoute,
  FleetBrand,
  FleetIsland,
  FleetProject,
  FleetSession,
  RouteEstimate,
  RouteResearch,
  RouteStep,
} from '../src/fleet/protocol.ts';
import { windowTotals } from '../src/fleet/stats.ts';
import { HIDDEN } from '../src/fleet/studio-file.ts';
import { fold } from './chain.ts';
import { isObj, SKIPS } from './chat-answer.ts';
import type { IslandManifest } from './config.ts';
import type { ResearchNote } from './research-notes.ts';

const DAY = 86_400_000;

export type RouteIsland = Pick<IslandManifest, 'theme' | 'name' | 'role'>;

/**
 * The islands a route can use, with what each is for. Not one that may write below `fleet/` (HQ): it
 * can change the manifests, and with them what the other steps are allowed to do.
 */
export const routeIslands = (manifests: readonly IslandManifest[]): RouteIsland[] =>
  manifests
    .filter((m) => !m.addDirs.some((d) => /^(\.|\.\.|fleet)(\/|$)/.test(posix.normalize(d))))
    .map(({ theme, name, role }) => ({ theme, name, role }));

/** Registered projects of a brand, or the ones that belong to none. */
export const brandProjects = (
  brands: readonly FleetBrand[],
  projects: readonly FleetProject[],
  brand?: string,
): string[] =>
  projects
    .map((p) => p.id)
    .filter((id) =>
      brand === undefined
        ? !brands.some((b) => b.projects.includes(id))
        : brands.some((b) => b.id === brand && b.projects.includes(id)),
    );

/* ---------------------------------------------------------------- text */

/**
 * On top of the studio's `HIDDEN`: other characters without a glyph (fillers, variation selectors but
 * the one that belongs to an emoji), marks piled up over other text, and gaps that push text out of
 * sight.
 */
const UNSEEN =
  /(?!\uFE0F)\p{Default_Ignorable_Code_Point}|(?<![\p{Extended_Pictographic}\d#*])\uFE0F|\u2800|\p{M}{3}|\s{10}/u;
/** What is shown would not be all there is. `lines`: line breaks and tabs are fine. */
export const misleads = (s: string, lines = false): boolean =>
  HIDDEN.test(lines ? s.replace(/[\n\t]/g, ' ') : s) || UNSEEN.test(s);

/* ---------------------------------------------------------------- research first */

/** Not in the future either, but for a clock or a time zone that is a little off. */
export const isYoung = (at: number, now: number, days: number): boolean =>
  now - at < days * DAY && at - now < DAY;

const NO_RESEARCH = [
  /\b(arastirma|research)\w*(\W+\w+){0,2}?\W+(yapma|yapmayin|yapmayalim|yapilmasin|yapmadan|olmadan|olmasin|istemiyorum|istemem|gereksiz|gerekmez|gerekmiyor|atla|atlayin|atlayalim|gerek\W+yok)\b(?!\W+(mu|is|isi|isini|adimi|asamasi)\b)/,
  /\barastirmasiz\b/,
  /\barastirmadan\W+(dogrudan|direkt|basla|yap|gec|ilerle)\b/,
];
/** "Araştırma yapmadan başlama" wants research. */
const DOUBLE_NO = /\b(yapmadan|olmadan|arastirmasiz|arastirmadan)\b.*\w(ma|me|mayin|meyin)\b/;
/**
 * The user said there should be no research: their newest message that speaks of it decides. When in
 * doubt, no: then the route starts with research, and the card says so.
 */
export function saidNoResearch(prompts: readonly string[]): boolean {
  for (const p of [...prompts].reverse()) {
    const text = fold(p.normalize('NFC'));
    if (!/arastir|research/.test(text)) continue;
    return text
      .split(/[.!?;\n]+/)
      .some((s) => NO_RESEARCH.some((r) => r.test(s)) && !DOUBLE_NO.test(s));
  }
  return false;
}

/* ---------------------------------------------------------------- estimate and key */

const median = (list: number[]): number => {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * One sample = a finished bridge session whose working time and cost are both known; a failed or
 * stopped one says nothing about a whole step. One island with fewer than `min`: no numbers at all.
 */
export function routeEstimate(
  steps: readonly Pick<RouteStep, 'island'>[],
  sessions: readonly FleetSession[],
  now: number,
  min: number,
): RouteEstimate {
  const all = { from: -Infinity, to: Infinity };
  let samples = Infinity;
  let ms = 0;
  let costUsd = 0;
  for (const { island } of steps) {
    const own = sessions
      .filter((s) => s.island === island && s.status === 'done' && s.source !== 'terminal')
      .map((s) => windowTotals([s], all, now))
      .filter((t) => !t.estimated && !t.costUnknown && t.costUsd !== null);
    samples = Math.min(samples, own.length);
    if (samples < min) continue;
    ms += median(own.map((t) => t.workMs));
    costUsd += median(own.map((t) => t.costUsd ?? 0));
  }
  return samples < min
    ? { samples }
    : { samples, ms: Math.round(ms), costUsd: Math.round(costUsd * 1e4) / 1e4 };
}

/** JSON with sorted keys: the same content is the same text, wherever it was stored. */
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join()}]`;
  if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? 'null';
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).filter((k) => o[k] !== undefined);
  return `{${keys
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join()}}`;
};
/** Over everything but `key` itself, fields added later included. */
export function routeKey(route: Omit<ChatRoute, 'key'>): string {
  const { key: _key, ...rest } = route as ChatRoute;
  return createHash('sha256')
    .update(`route 1\n${canonical(rest)}`)
    .digest('hex');
}
/** A stored route as this code wrote it: not an older shape, nothing changed since. */
export const isRoute = (v: unknown): v is ChatRoute => {
  const key = (v as Partial<ChatRoute> | null)?.key;
  return typeof key === 'string' && key === routeKey(v as ChatRoute);
};

/* ---------------------------------------------------------------- the check */

export interface RouteContext {
  islands: readonly RouteIsland[];
  /** The conversation's brand; unset: the general agent, which may name one of `brands`. */
  brand?: string;
  brands: readonly string[];
  /** Registered projects of a brand; without one: those that belong to no brand. */
  projects(brand?: string): readonly string[];
  /** The brand's knowledge file (`BRAND.md`) says something in at least one section. */
  known(brand: string): boolean;
  /** Only those this conversation may hear of. */
  notes: readonly ResearchNote[];
  /** The user's messages, oldest first. */
  said: readonly string[];
  sessions: readonly FleetSession[];
  now: number;
  limits: Record<keyof typeof CHAT.limits, number>;
}

export type RouteResult =
  { route: ChatRoute; why?: undefined } | { route?: undefined; why: string };

export function checkProposal(v: unknown, c: RouteContext): RouteResult {
  const L = c.limits;
  const W = ROUTE_WHY;
  const no = (why: string): RouteResult => ({ why });
  if (!isObj(v, ['title', 'brand', 'project', 'steps', 'skip']) || !Array.isArray(v.steps))
    return no(W.shape);
  if (typeof v.title !== 'string') return no(W.shape);
  const title = v.title.trim();
  if (!title || title.length > L.routeTitle || title.includes('\n'))
    return no(W.title(L.routeTitle));
  if (misleads(title)) return no(W.hidden(0));

  const steps: RouteStep[] = [];
  for (const [i, s] of (v.steps as unknown[]).entries()) {
    const n = i + 1;
    if (!isObj(s, ['island', 'task', 'gives'])) return no(W.shape);
    if (typeof s.task !== 'string' || (s.gives !== undefined && typeof s.gives !== 'string'))
      return no(W.shape);
    const island = c.islands.find((x) => x.theme === s.island)?.theme;
    if (!island) return no(W.island(n));
    let task = s.task.trim();
    let gives = (s.gives ?? '').trim();
    if (!task) return no(W.task(n, L.task));
    if (!gives || gives.includes('\n')) return no(W.gives(n, L.gives));
    if (misleads(task, true) || misleads(gives)) return no(W.hidden(n));
    const last = steps.at(-1);
    if (last?.island === island) {
      task = `${last.task}\n\n${task}`;
      gives = `${last.gives} ${gives}`;
      steps.pop();
    }
    if (task.length > L.task) return no(W.task(n, L.task));
    if (gives.length > L.gives) return no(W.gives(n, L.gives));
    steps.push({ island, task, gives });
  }
  if (!steps.length) return no(W.none);

  if (v.brand !== undefined && typeof v.brand !== 'string') return no(W.shape);
  const brand = c.brand ?? v.brand;
  if (brand !== undefined && (!c.brands.includes(brand) || (v.brand ?? brand) !== brand))
    return no(W.brand);
  if (v.project !== undefined && typeof v.project !== 'string') return no(W.shape);
  const usable = c.projects(brand);
  // the only one of a brand is meant without being named; with several the card says that none is
  const project = v.project ?? (brand !== undefined && usable.length === 1 ? usable[0] : undefined);
  if (project !== undefined && !usable.includes(project)) return no(W.project);

  const research = researchOf(v.skip, steps, brand, c);
  if (!research) return no(W.shape);
  if (research.state === 'added') {
    if (!c.islands.some((x) => x.theme === 'research')) return no(W.research);
    steps.unshift({
      island: 'research' satisfies FleetIsland,
      task: ROUTE_RESEARCH.task(title, steps[0].gives),
      gives: ROUTE_RESEARCH.gives,
    });
  }
  if (steps.length > L.routeSteps) return no(W.many(L.routeSteps));

  const route = {
    title,
    ...(brand !== undefined ? { brand } : {}),
    ...(project !== undefined ? { project } : {}),
    steps,
    research,
    estimate: routeEstimate(steps, c.sessions, c.now, L.samples),
    capUsd: steps.length * L.stepUsd,
  };
  return { route: { ...route, key: routeKey(route) } };
}

/** Undefined: `skip` is not as described. */
function researchOf(
  skip: unknown,
  steps: readonly RouteStep[],
  brand: string | undefined,
  c: RouteContext,
): RouteResearch | undefined {
  if (skip !== undefined && !isObj(skip, ['why', 'file'])) return undefined;
  const why = SKIPS.find((x) => x === skip?.why);
  if (skip && !why) return undefined;
  if (steps[0].island === 'research') return { state: 'planned' };
  if (!why) return { state: 'added' };
  const refused: RouteResearch = { state: 'added', refused: why };
  if (why === 'note') {
    const n = c.notes.find((x) => x.file === skip?.file);
    if (!n || !isYoung(n.at, c.now, c.limits.noteDays) || misleads(n.file)) return refused;
    const title = misleads(n.title) || n.title.length > c.limits.routeTitle ? n.file : n.title;
    return { state: 'skipped', why, note: { file: n.file, title, at: n.at } };
  }
  const holds = {
    small: () => steps.length <= c.limits.smallSteps,
    known: () => brand !== undefined && c.known(brand),
    asked: () => saidNoResearch(c.said),
  }[why];
  return holds() ? { state: 'skipped', why } : refused;
}
