/** TASK-750: recipes. The fake `claude` is there to show that it is never started. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECIPE, RECIPE_WHY as W, ROUTE_WHY, CHAT } from '../src/content/chat.ts';
import type {
  ChatRoute,
  ChatTurn,
  FleetBrand,
  FleetEvent,
  FleetProject,
  FleetRecipe,
  RouteRun,
} from '../src/fleet/protocol.ts';
import { createChat, type Chat, type ChatClient } from './chat.ts';
import { fakeClaude } from './fixtures/fake-claude.ts';
import { noRoutes } from './fixtures/no-routes.ts';
import { createPrivateHome, type PrivateHome } from './private.ts';
import { routeKey } from './route-rules.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-recipes-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
let dir = '';
let home: PrivateHome;
let fake: ReturnType<typeof fakeClaude>;
let chat: Chat;
let events: FleetEvent[] = [];
let brands: FleetBrand[] = [];
let projects: FleetProject[] = [];
let islands: { theme: 'research' | 'design' | 'coding'; name: string; role: string }[] = [];
let runs: RouteRun[] = [];
const page: ChatClient = { page: true, reply: (e) => void events.push(structuredClone(e)) };

const open = (): Chat => {
  const c = createChat({
    enabled: true,
    home,
    claude: fake.path,
    claudeDir: join(dir, '.claude'),
    brands: () => brands,
    projects: () => projects,
    cards: () => '',
    islands: () => islands,
    notes: () => [],
    sessions: () => [],
    routes: { ...noRoutes, list: () => runs },
    now: () => Date.now(),
  });
  c.start();
  c.join(page);
  return c;
};

/** A finished route: research that code put in front, then design. */
function run(id = 'run-1', status: RouteRun['status'] = 'done'): RouteRun {
  const route = {
    title: 'Kış afişi',
    brand: 'ornek-kahve',
    project: 'site',
    steps: [
      { island: 'research' as const, task: 'kodun eklediği araştırma', gives: 'Not' },
      { island: 'design' as const, task: 'İki yön öner', gives: 'İki yön' },
    ],
    research: { state: 'added' as const },
    estimate: { samples: 7, ms: 1000, costUsd: 3 },
    capUsd: 4,
  };
  return {
    id,
    chat: randomUUID(),
    turn: 't',
    route: { ...route, key: routeKey(route) },
    status,
    steps: [{ state: 'done' }, { state: 'done' }],
    at: 1,
    updatedAt: 2,
    costUsd: 1.23,
  };
}

beforeEach(() => {
  dir = join(tmp, String(++n));
  mkdirSync(join(dir, 'site'), { recursive: true });
  home = createPrivateHome(join(dir, 'home'));
  fake = fakeClaude(join(dir, 'bin'));
  events = [];
  brands = [{ id: 'ornek-kahve', name: 'Örnek Kahve', projects: ['site'], createdAt: 1 }];
  projects = [{ id: 'site', name: 'Örnek site', dir: join(dir, 'site'), createdAt: 1 }];
  islands = (['research', 'design', 'coding'] as const).map((theme) => ({
    theme,
    name: theme,
    role: 'iş',
  }));
  runs = [run()];
  chat = open();
});

const send = (cmd: object): void => chat.command({ type: 'chat', ...cmd }, page);
const listed = (): FleetRecipe[] => chat.state(page).recipes!;
const file = (): string => join(home.dir, 'recipes.json');
const stored = (): Record<string, unknown>[] =>
  (JSON.parse(readFileSync(file(), 'utf8')) as { recipes: Record<string, unknown>[] }).recipes;
const edit = (change: (r: Record<string, unknown>) => void): void => {
  const list = stored();
  change(list[0]);
  writeFileSync(file(), JSON.stringify({ recipes: list }));
};
const save = (name = 'Afiş', from = 'run-1'): void => send({ op: 'recipe-save', run: from, name });
const koş = (id = randomUUID()): { id: string; turn: () => ChatTurn } => {
  send({ op: 'recipe-run', recipe: listed()[0].id, id });
  return {
    id,
    turn: () => {
      send({ op: 'open', id });
      return (events.at(-1) as Extract<FleetEvent, { type: 'chat-turns' }>).turns[0];
    },
  };
};

describe('keeping a route (TASK-750)', () => {
  it('holds what the route asked for, not what it was allowed or what happened', () => {
    save('  Afiş  ');
    expect(stored()).toEqual([
      {
        id: expect.any(String) as string,
        name: 'Afiş',
        title: 'Kış afişi',
        brand: 'ornek-kahve',
        project: 'site',
        steps: [{ island: 'design', task: 'İki yön öner', gives: 'İki yön' }],
        from: 'run-1',
        createdAt: expect.any(Number) as number,
      },
    ]);
    expect(events.at(-1)).toMatchObject({
      type: 'recipes',
      recipes: [{ name: 'Afiş', islands: ['design'], from: 'run-1' }],
    });
    expect(JSON.stringify(events)).not.toContain('İki yön öner');
    expect(fake.calls()).toEqual([]);
  });

  it('only a finished run that is as it was approved, from a page, once, with a clean name', () => {
    for (const status of ['running', 'paused', 'interrupted', 'stopped', 'error'] as const) {
      runs = [run('run-1', status)];
      expect(() => save()).toThrow(W.notDone);
    }
    const changed = run();
    changed.route.steps[1].task = 'başka';
    runs = [changed];
    expect(() => save()).toThrow(W.notDone);
    runs = [run(), run('run-2')];
    expect(() => save('x', 'nope')).toThrow(W.run);
    for (const bad of ['', '   ', 'a\nb', 'a\u200Bb', 'x'.repeat(RECIPE.name + 1), 5])
      expect(() => send({ op: 'recipe-save', run: 'run-1', name: bad })).toThrow(
        W.name(RECIPE.name),
      );
    const tool: ChatClient = { page: false, reply: () => undefined };
    expect(() =>
      chat.command({ type: 'chat', op: 'recipe-save', run: 'run-1', name: 'x' }, tool),
    ).toThrow(CHAT.why.page);
    expect(chat.state(tool).recipes).toBeUndefined();
    save('Afiş');
    // the second of two presses
    expect(() => save('Başka')).toThrow(W.kept);
    expect(() => save('afiş', 'run-2')).toThrow(W.taken);
    expect(stored()).toHaveLength(1);
  });

  it('keeps at most so many', () => {
    runs = Array.from({ length: RECIPE.max + 1 }, (_, i) => run(`r${i}`));
    for (let i = 0; i < RECIPE.max; i++) save(`t${i}`, `r${i}`);
    expect(() => save('bir fazla', `r${RECIPE.max}`)).toThrow(W.full(RECIPE.max));
  });

  it('a file that cannot be read is not written over', () => {
    mkdirSync(home.dir, { recursive: true });
    writeFileSync(file(), '{"recipes": [{');
    expect(listed()).toEqual([]);
    expect(() => save()).toThrow(W.file);
    expect(() => send({ op: 'recipe-remove', recipe: 'x' })).toThrow(W.file);
    expect(readFileSync(file(), 'utf8')).toBe('{"recipes": [{');
    // TASK-748: and is not told as "no recipe"
    expect(chat.state(page)).toMatchObject({ recipes: [], recipesBroken: true });
    chat.recipesChanged();
    expect(events.at(-1)).toMatchObject({ type: 'recipes', recipes: [], broken: true });
  });

  it('removes one', () => {
    save();
    send({ op: 'recipe-remove', recipe: listed()[0].id });
    expect(listed()).toEqual([]);
    expect(() => send({ op: 'recipe-remove', recipe: 'x' })).toThrow(W.unknown);
  });
});

describe('running a recipe (TASK-750)', () => {
  beforeEach(() => save());

  it('opens a conversation with a freshly built card and starts nothing', () => {
    const c = koş();
    const turn = c.turn();
    expect(turn).toMatchObject({ status: 'done', prompt: 'Hazır işi çalıştır: Afiş' });
    expect(turn.costUsd).toBeUndefined();
    const route = turn.route as ChatRoute;
    expect(route).toMatchObject({
      brand: 'ornek-kahve',
      project: 'site',
      steps: [{ island: 'research' }, { island: 'design', task: 'İki yön öner' }],
      research: { state: 'added' },
      estimate: { samples: 0 },
      capUsd: 4,
    });
    expect(route.steps[0].task).not.toContain('kodun eklediği');
    expect(route.key).toBe(routeKey(route));
    expect(route.key).not.toBe(runs[0].route.key);
    expect(chat.state(page).chats).toMatchObject([
      { id: c.id, brand: 'ornek-kahve', title: 'Afiş', turns: 1, costUsd: 0 },
    ]);
    expect(fake.calls()).toEqual([]);
  });

  it('a small route stays without research, as long as it is small', () => {
    const small = run('run-2');
    small.route.steps = [small.route.steps[1]];
    small.route.research = { state: 'skipped', why: 'small' };
    small.route.key = routeKey(small.route);
    runs = [small];
    send({ op: 'recipe-remove', recipe: listed()[0].id });
    save('Küçük', 'run-2');
    expect(koş().turn().route).toMatchObject({
      steps: [{ island: 'design' }],
      research: { state: 'skipped', why: 'small' },
    });
    // the file says "small" of a route that is not
    edit((r) => {
      const s = (i: string): object => ({ island: i, task: 'iş', gives: 'çıktı' });
      r.steps = [s('design'), s('coding'), s('design')];
    });
    expect(koş().turn().route).toMatchObject({
      research: { state: 'added', refused: 'small' },
      steps: [{ island: 'research' }, {}, {}, {}],
    });
  });

  it('the first message after it tells the agent what is on the card', async () => {
    const c = koş();
    fake.next({ structured: { reply: 'Tamam.' }, cost: 0.01 });
    send({ op: 'send', id: c.id, prompt: 'ikinci adımı değiştir' });
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), 10_000);
    const { input } = fake.calls()[0];
    expect(input).toContain('Karttaki rota: Kış afişi');
    expect(input).toContain('2. design: İki yön öner (teslim: İki yön)');
    await vi.waitFor(() => expect(chat.state(page).chats[0].turns).toBe(2), 10_000);
    chat.close();
  });

  it('the second of two presses of one "Koş" makes nothing', () => {
    const id = randomUUID();
    koş(id);
    expect(() => koş(id)).toThrow(CHAT.why.exists);
    expect(chat.state(page).chats).toHaveLength(1);
  });

  it('brand, project or island gone: listed with the reason, and does not run', () => {
    const cases: [() => void, string][] = [
      [() => (brands = []), W.brand],
      [() => (projects = []), W.project],
      [() => (brands = [{ ...brands[0], projects: [] }]), W.project],
      [() => (islands = islands.filter((i) => i.theme !== 'design')), W.island(1)],
      [() => (islands = islands.filter((i) => i.theme !== 'research')), ROUTE_WHY.research],
    ];
    const was = [brands, projects, islands] as const;
    for (const [change, why] of cases) {
      [brands, projects, islands] = was;
      change();
      expect(listed()).toMatchObject([{ name: 'Afiş', why }]);
      expect(() => koş()).toThrow(why);
    }
    expect(chat.state(page).chats).toEqual([]);
    expect(fake.calls()).toEqual([]);
  });

  it('a file somebody edited is checked like a proposal', () => {
    const good = stored();
    const step = (s: object): void => edit((r) => Object.assign((r.steps as object[])[0], s));
    const cases: [() => void, string][] = [
      [() => step({ task: 'gizli\u202Eharf' }), ROUTE_WHY.hidden(1)],
      [() => step({ task: 'x'.repeat(CHAT.limits.task + 1) }), ROUTE_WHY.task(1, CHAT.limits.task)],
      [() => step({ island: 'hq' }), W.island(1)],
      [() => step({ allow: ['Bash'] }), ROUTE_WHY.shape],
      [() => edit((r) => (r.steps = [])), ROUTE_WHY.none],
      [() => edit((r) => (r.title = 'a\nb')), ROUTE_WHY.title(CHAT.limits.routeTitle)],
      [() => edit((r) => (r.name = 'a\u200Bb')), W.badName],
      [() => edit((r) => (r.project = 'baska')), W.project],
    ];
    for (const [change, why] of cases) {
      writeFileSync(file(), JSON.stringify({ recipes: good }));
      change();
      expect(listed()[0].why).toBe(why);
      expect(() => koş()).toThrow(why);
    }
    // a key or a cap written into the file means nothing
    writeFileSync(file(), JSON.stringify({ recipes: [{ ...good[0], capUsd: 999, key: 'x' }] }));
    expect(koş().turn().route).toMatchObject({ capUsd: 4 });
    expect(fake.calls()).toEqual([]);
  });

  it('an unknown recipe or a bad id is refused', () => {
    expect(() => send({ op: 'recipe-run', recipe: 'x', id: randomUUID() })).toThrow(W.unknown);
    expect(() => send({ op: 'recipe-run', recipe: listed()[0].id, id: '../x' })).toThrow(
      CHAT.why.input,
    );
  });
});
