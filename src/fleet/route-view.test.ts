import { describe, expect, it } from 'vitest';
import { CHAT, CHAT_VIEW } from '../content/chat.ts';
import type { ChatRoute, ChatTurn, RouteRun } from './protocol.ts';
import {
  approveLabel,
  cardModel,
  dayText,
  runOf,
  supersededTurns,
  type CardInput,
} from './route-view.ts';

const R = CHAT_VIEW.route;
const route: ChatRoute = {
  title: 'Örnek Kahve sayfası',
  brand: 'ornek-kahve',
  steps: [
    { island: 'research', task: 'a', gives: 'b' },
    { island: 'design', task: 'c', gives: 'd' },
  ],
  research: { state: 'added', refused: 'small' },
  estimate: { samples: 1 },
  capUsd: 4,
  key: 'k'.repeat(64),
};
const input = (more: Partial<CardInput> = {}): CardInput => ({
  chat: 'c',
  turn: 't',
  route,
  superseded: false,
  blocked: '',
  hasJob: false,
  brandName: () => 'Örnek Kahve',
  projectName: () => undefined,
  tzMin: 0,
  ...more,
});
const run = (status: RouteRun['status'], more: Partial<RouteRun> = {}): RouteRun => ({
  id: 'r',
  chat: 'c',
  turn: 't',
  route,
  status,
  steps: [{ state: 'done' }, { state: 'planned' }],
  at: 1,
  updatedAt: 2,
  costUsd: 0.5,
  ...more,
});

describe('the route card (TASK-743)', () => {
  it('shows everything that is approved, and one button that says what it does', () => {
    const m = cardModel(input());
    expect(m.buttons).toEqual(['approve']);
    expect(m.facts).toEqual([
      [R.brand, 'Örnek Kahve'],
      [R.project, R.noProject],
      [R.estimate, R.unknown],
      [R.cap, 'en çok $4'],
    ]);
    expect(m.research).toEqual([R.research.added, R.research.refused(CHAT.skip.small)]);
    expect(m.steps.map((s) => [s.name, s.task, s.gives, s.added])).toEqual([
      ['Research', 'a', 'b', true],
      ['Design', 'c', 'd', false],
    ]);
    expect(approveLabel(m)).toBe(R.approve(2, 4));
    expect(m.ids).toEqual({ chat: 'c', turn: 't', key: route.key, run: '' });
  });

  it('names the note a route skips research for', () => {
    const at = Date.UTC(2026, 11, 20, 23);
    const skipped = cardModel(
      input({
        route: {
          ...route,
          research: { state: 'skipped', why: 'note', note: { file: 'n.md', title: 'N', at } },
          estimate: { samples: 4, ms: 27 * 60_000, costUsd: 1.5 },
        },
        tzMin: 180,
      }),
    );
    expect(skipped.research).toEqual([
      R.research.skipped(CHAT.skip.note),
      R.research.note('N', '21.12.2026'),
    ]);
    expect(dayText(at, 0)).toBe('20.12.2026');
    expect(skipped.facts[2][1]).toBe(`27 dk · $1.50 (${R.samples(4)})`);
  });

  it('changes its signature with anything on it', () => {
    const sig = cardModel(input()).sig;
    expect(cardModel(input()).sig).toBe(sig);
    for (const other of [
      input({ route: { ...route, capUsd: 6 } }),
      input({ route: { ...route, key: 'z' } }),
      input({ route: { ...route, steps: [route.steps[0], { ...route.steps[1], task: 'x' }] } }),
      input({ brandName: () => 'Deneme Berber' }),
      input({ blocked: 'offline' }),
    ])
      expect(cardModel(other).sig).not.toBe(sig);
  });

  it('has the buttons of the run, and no approval once there is one', () => {
    const buttons = (status: RouteRun['status'], hasJob = true) =>
      cardModel(input({ run: run(status), hasJob })).buttons;
    expect(buttons('running')).toEqual(['stop', 'job']);
    expect(buttons('paused')).toEqual(['go', 'stop', 'job']);
    expect(buttons('interrupted', false)).toEqual(['go', 'stop']);
    for (const s of ['done', 'stopped', 'error'] as const) expect(buttons(s)).toEqual(['job']);
    const m = cardModel(input({ run: run('paused', { why: 'neden' }) }));
    expect(m).toMatchObject({ status: R.run.paused, why: 'neden', ids: { run: 'r' } });
    expect(m.steps.map((s) => s.stateText)).toEqual([R.state.done, R.state.planned]);
  });

  it('says when the cost is a minimum (TASK-745)', () => {
    const spent = (more: Partial<RouteRun>) =>
      cardModel(input({ run: run('interrupted', more) })).facts.at(-1);
    expect(spent({})).toEqual([R.spent, '$0.50']);
    expect(spent({ costOpen: true })).toEqual([R.spent, R.atLeast('$0.50')]);
  });

  it('offers no approval for a route that has a newer one', () => {
    expect(cardModel(input({ superseded: true }))).toMatchObject({
      buttons: [],
      note: R.superseded,
    });
    const t = (id: string, more: Partial<ChatTurn> = {}): ChatTurn => ({
      id,
      prompt: 'p',
      status: 'done',
      at: 0,
      ...more,
    });
    const turns = [t('1', { route }), t('2'), t('3', { route }), t('4', { routeRefused: 'x' })];
    expect([...supersededTurns(turns)]).toEqual(['1']);
  });

  it('says why nothing can be sent', () => {
    expect(cardModel(input({ blocked: 'off' })).note).toBe(R.off);
    expect(cardModel(input({ blocked: 'offline' })).note).toBe(R.offline);
  });

  it('finds the newest run of a turn', () => {
    const old = run('stopped');
    const now = run('running', { id: 's', at: 5 });
    expect(runOf([old, now], 'c', 't')).toBe(now);
    expect(runOf([old], 'c', 'u')).toBeUndefined();
    expect(runOf(undefined, 'c', 't')).toBeUndefined();
  });

  it('a finished route can be kept once, where the bridge keeps recipes (TASK-750)', () => {
    const done = { run: run('done'), hasJob: true };
    expect(cardModel(input(done)).buttons).toEqual(['job']);
    expect(cardModel(input({ ...done, recipe: {} })).buttons).toEqual(['save', 'job']);
    const kept = cardModel(input({ ...done, recipe: { name: 'Afiş' } }));
    expect(kept.buttons).toEqual(['job']);
    expect(kept.note).toBe(CHAT_VIEW.recipes.saved('Afiş'));
    expect(cardModel(input({ ...done, recipe: {}, blocked: 'offline' })).buttons).toEqual(['job']);
    for (const status of ['running', 'paused', 'stopped', 'error'] as const)
      expect(cardModel(input({ run: run(status), recipe: {} })).buttons).not.toContain('save');
  });
});
