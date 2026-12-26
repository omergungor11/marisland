/**
 * Recipes (TASK-750): a finished route the user kept, in `recipes.json` in the private home. A record
 * holds what the route asked for, never what it was allowed: no key, estimate, cost or research state.
 *
 * Running one is not a way to start work. `chat.ts` hands the record to `checkProposal` as if the model
 * had proposed it, and the card that comes out waits for the ordinary approval. So the file is not
 * trusted either: somebody could have edited it.
 */
import { randomUUID } from 'node:crypto';
import { RECIPE, RECIPE_WHY as W } from '../src/content/chat.ts';
import { THEMES } from '../src/content/themes.ts';
import type { ChatRoute, FleetIsland, FleetRecipe, RouteRun } from '../src/fleet/protocol.ts';
import { foldSearch } from '../src/fleet/search-fold.ts';
import type { PrivateHome } from './private.ts';
import { isRoute, misleads } from './route-rules.ts';

const FILE = 'recipes.json';

export interface Recipe {
  id: string;
  /** The user's. */
  name: string;
  /** Of the route. */
  title: string;
  brand?: string;
  project?: string;
  /** Without the research step code had put in front. */
  steps: ChatRoute['steps'];
  /** Its research was skipped as "small". Only the claim: whether it holds is checked at each run. */
  small?: true;
  /** The `RouteRun.id` it was taken from: one run is kept once. */
  from: string;
  createdAt: number;
}

/** The shape only. What it says is checked every time it is used (`recipeWhy`, `checkProposal`). */
const isRecipe = (v: unknown): boolean => {
  const r = (v ?? {}) as Record<string, unknown>;
  return (
    [r.id, r.name, r.title, r.from].every((s) => typeof s === 'string') &&
    [r.brand, r.project].every((s) => s === undefined || typeof s === 'string') &&
    (r.small === undefined || r.small === true) &&
    typeof r.createdAt === 'number' &&
    Array.isArray(r.steps) &&
    r.steps.every((s) => typeof s === 'object' && s !== null)
  );
};

/** Throws with a message without the file's path: it goes to the panel. */
export function readRecipes(home: PrivateHome): Recipe[] {
  try {
    return home.list<Recipe>(FILE, 'recipes', isRecipe);
  } catch {
    throw new Error(W.file);
  }
}
const write = (home: PrivateHome, list: readonly Recipe[]): void => {
  try {
    home.save(FILE, 'recipes', list);
  } catch {
    throw new Error(W.disk);
  }
};

const badName = (name: string): boolean =>
  !name.trim() || name.length > RECIPE.name || name.includes('\n') || misleads(name);

/** Keeps the route of a finished run under `name`. Only the run says what is in it. */
export function saveRecipe(
  home: PrivateHome,
  run: RouteRun | undefined,
  name: unknown,
  now: number,
): Recipe {
  if (!run) throw new Error(W.run);
  if (run.status !== 'done' || !isRoute(run.route)) throw new Error(W.notDone);
  if (typeof name !== 'string' || badName(name.trim())) throw new Error(W.name(RECIPE.name));
  const list = readRecipes(home);
  if (list.some((r) => r.from === run.id)) throw new Error(W.kept);
  if (list.some((r) => foldSearch(r.name) === foldSearch(name.trim()))) throw new Error(W.taken);
  if (list.length >= RECIPE.max) throw new Error(W.full(RECIPE.max));
  const { title, brand, project, steps, research } = run.route;
  const recipe: Recipe = {
    id: randomUUID(),
    name: name.trim(),
    title,
    ...(brand !== undefined ? { brand } : {}),
    ...(project !== undefined ? { project } : {}),
    steps: steps
      .slice(research.state === 'added' ? 1 : 0)
      .map(({ island, task, gives }) => ({ island, task, gives })),
    ...(research.state === 'skipped' && research.why === 'small' ? { small: true as const } : {}),
    from: run.id,
    createdAt: now,
  };
  write(home, [...list, recipe]);
  return recipe;
}

export function removeRecipe(home: PrivateHome, id: unknown): void {
  const list = readRecipes(home);
  if (!list.some((r) => r.id === id)) throw new Error(W.unknown);
  write(
    home,
    list.filter((r) => r.id !== id),
  );
}

/**
 * As the model would propose it. Whether research runs is decided anew: of the reasons to skip it only
 * "small" is about the route itself, the others were about that conversation or that day.
 */
export const recipeProposal = (r: Recipe): Record<string, unknown> => ({
  title: r.title,
  ...(r.brand !== undefined ? { brand: r.brand } : {}),
  ...(r.project !== undefined ? { project: r.project } : {}),
  steps: r.steps,
  ...(r.small ? { skip: { why: 'small' } } : {}),
});

/** What a route's refusal would say less clearly about a record that was good when it was kept. */
export function recipeWhy(
  r: Recipe,
  now: {
    brands: readonly string[];
    projects(brand?: string): readonly string[];
    islands: readonly { theme: string }[];
  },
): string | undefined {
  if (badName(r.name)) return W.badName;
  if (r.brand !== undefined && !now.brands.includes(r.brand)) return W.brand;
  if (r.project !== undefined && !now.projects(r.brand).includes(r.project)) return W.project;
  const at = r.steps.findIndex((s) => !now.islands.some((x) => x.theme === s.island));
  return at < 0 ? undefined : W.island(at + 1);
}

export const recipeView = (r: Recipe, why: string | undefined): FleetRecipe => ({
  id: r.id,
  name: r.name.slice(0, RECIPE.name),
  ...(r.brand !== undefined ? { brand: r.brand } : {}),
  islands: r.steps.map((s) => s.island).filter((i): i is FleetIsland => Object.hasOwn(THEMES, i)),
  from: r.from,
  createdAt: r.createdAt,
  ...(why !== undefined ? { why } : {}),
});
