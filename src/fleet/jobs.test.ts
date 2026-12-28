import { describe, expect, it } from 'vitest';
import { JOBS as J } from '../content/session-view.ts';
import {
  boardOf,
  buildJobs,
  DEFAULT_FILTERS,
  filtersActive,
  jobLine,
  PROJECT_NONE,
  stepsDone,
  type Job,
  type JobFilters,
  type JobQuery,
} from './jobs.ts';
import type { FleetGate, FleetRequest, FleetSession } from './protocol.ts';

const MIN = 60_000;
const H = 60 * MIN;
/** 2026-12-26 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 26, 12);

const mk = (id: string, p: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'default',
  title: `İş ${id}`,
  status: 'done',
  startedAt: NOW - H,
  updatedAt: NOW - 30 * MIN,
  endedAt: NOW - 30 * MIN,
  turns: 5,
  costUsd: 0.5,
  requestId: `req-${id}`,
  cwd: '/Users/birisi/repo',
  ...p,
});
const live = (id: string, p: Partial<FleetSession> = {}): FleetSession => {
  const { endedAt: _, ...s } = mk(id, { status: 'running', ...p });
  return s;
};
const gate = (id: string, from: string, p: Partial<FleetGate> = {}): FleetGate => ({
  id,
  requestId: 'req-p',
  fromSessionId: from,
  fromIsland: 'research',
  toIsland: 'design',
  prompt: 'Afiş taslağı hazırla',
  status: 'pending',
  createdAt: NOW - 5 * MIN,
  ...p,
});

const store = (
  sessions: FleetSession[],
  gates: FleetGate[] = [],
  requests: FleetRequest[] = [],
) => ({
  sessions: new Map(sessions.map((s) => [s.id, s])),
  gates: new Map(gates.map((g) => [g.id, g])),
  requests: new Map(requests.map((r) => [r.id, r])),
});
const one = (jobs: Job[]): Job => {
  expect(jobs).toHaveLength(1);
  return jobs[0];
};
const query = (p: Partial<JobFilters> = {}, text = ''): JobQuery => ({
  filters: { ...DEFAULT_FILTERS, ...p },
  query: text,
  now: NOW,
  tzMin: 0,
  islandName: (t) => t,
  projectName: (id) => (id === 'kahve' ? 'Örnek Kahve' : id),
});

describe('buildJobs', () => {
  it('a job is a request with its sessions in chain order and its pending targets', () => {
    const jobs = buildJobs(
      store(
        [
          mk('c', { requestId: 'req-p', parentId: 'p', startedAt: NOW - 20 * MIN }),
          mk('p', {
            requestId: 'req-p',
            island: 'research',
            status: 'waiting',
            project: 'kahve',
            report: { files: ['a.md', 'b.md'] },
          }),
        ],
        [gate('g1', 'p')],
        [
          {
            id: 'req-p',
            title: 'Kış kampanyası',
            island: 'research',
            rootSessionId: 'p',
            createdAt: NOW - H,
            status: 'open',
          },
        ],
      ),
      NOW,
    );
    const j = one(jobs);
    expect(j.title).toBe('Kış kampanyası');
    expect(j.steps.map((x) => [x.key, x.state, x.depth])).toEqual([
      ['p', 'approval', 0],
      ['c', 'done', 1],
      ['g:g1', 'planned', 1],
    ]);
    expect(j.column).toBe('waiting');
    expect(j.project).toBe('kahve');
    expect(j.files).toEqual(['a.md', 'b.md']);
    expect(j.totals.costUsd).toBe(1);
    expect(stepsDone(j)).toBe(1);
    expect(jobLine(j)).toBe(J.gate('Design', 'Afiş taslağı hazırla'));
    expect(j.endedAt).toBeNull();
  });

  it('a gate without its session still waits', () => {
    const j = one(buildJobs(store([], [gate('g1', 'gone')]), NOW));
    expect(j.column).toBe('waiting');
    expect(j.title).toBe('Afiş taslağı hazırla');
    expect(j.steps.map((x) => x.state)).toEqual(['planned']);
  });

  it('an answered gate is no step; a request without anything is no job', () => {
    const s = store(
      [mk('a')],
      [gate('g1', 'a', { requestId: 'req-a', status: 'denied' })],
      [
        {
          id: 'req-empty',
          title: 'boş',
          island: 'hq',
          rootSessionId: 'x',
          createdAt: NOW,
          status: 'open',
        },
      ],
    );
    const j = one(buildJobs(s, NOW));
    expect(j.steps).toHaveLength(1);
    expect(j.column).toBe('done');
  });

  it('sessions whose parents form a ring are not lost', () => {
    const j = one(
      buildJobs(
        store([
          mk('a', { requestId: 'r', parentId: 'b' }),
          mk('b', { requestId: 'r', parentId: 'a' }),
        ]),
        NOW,
      ),
    );
    expect(j.steps).toHaveLength(2);
  });

  it('a finished parent with a running child still runs', () => {
    const j = one(
      buildJobs(store([mk('a'), live('b', { requestId: 'req-a', parentId: 'a' })]), NOW),
    );
    expect(j.column).toBe('running');
    expect(j.idle).toBe(false);
    expect(j.endedAt).toBeNull();
  });

  it('terminal: a question waits, an ended turn is idle, a working subagent is not', () => {
    const term = (id: string, p: Partial<FleetSession> = {}) =>
      live(id, {
        source: 'terminal',
        status: 'waiting',
        requestId: 'main',
        projectName: 'deneme',
        costUsd: undefined,
        ...p,
      });
    const ask = one(buildJobs(store([term('main', { lastLine: 'AskUserQuestion' })]), NOW));
    expect(ask.column).toBe('waiting');
    expect(ask.terminal).toBe(true);
    expect(jobLine(ask)).toBe(J.ask('Soru sordu'));

    const idle = one(buildJobs(store([term('main', { lastLine: 'Read' })]), NOW));
    expect([idle.column, idle.idle]).toEqual(['running', true]);
    expect(jobLine(idle)).toBe(J.turn);
    expect(idle.totals.costUsd).toBeNull();

    const busy = one(
      buildJobs(store([term('main'), term('sub', { status: 'running', parentId: 'main' })]), NOW),
    );
    expect(busy.idle).toBe(false);

    const done = one(buildJobs(store([term('main', { status: 'done' })]), NOW));
    expect(jobLine(done)).toBe(J.terminalNoSummary);
  });

  it('old records without a report look right', () => {
    const j = one(buildJobs(store([mk('a', { summary: 'Tek satır özet.' })]), NOW));
    expect(jobLine(j)).toBe('Tek satır özet.');
    expect(j.files).toEqual([]);
    expect(jobLine(one(buildJobs(store([mk('a')]), NOW)))).toBe(J.noSummary);
  });

  it('an error marks the job, even when the parent ended well; a stop is not an error', () => {
    const bad = one(
      buildJobs(
        store([
          mk('a'),
          mk('b', {
            requestId: 'req-a',
            parentId: 'a',
            island: 'qa',
            status: 'error',
            reason: 'exit 1 at /Users/birisi/repo/x/y.ts',
          }),
        ]),
        NOW,
      ),
    );
    expect([bad.column, bad.failed, bad.stopped]).toEqual(['done', true, false]);
    expect(jobLine(bad)).toBe('Yarıda kaldı: QA: Claude beklenmedik biçimde kapandı');
    const stop = one(buildJobs(store([mk('a', { status: 'stopped' })]), NOW));
    expect([stop.failed, stop.stopped]).toEqual([false, true]);
    expect(jobLine(stop)).toBe(J.stopped);
  });

  it('cuts long titles between words', () => {
    const j = one(buildJobs(store([mk('a', { title: 'kelime '.repeat(40) })]), NOW));
    expect(j.title.length).toBeLessThanOrEqual(J.titleMax);
    expect(j.title.endsWith('kelime…')).toBe(true);
  });
});

describe('boardOf', () => {
  const jobs = (): Job[] =>
    buildJobs(
      store([
        mk('ok', { endedAt: NOW - 10 * MIN, project: 'kahve', summary: 'Latte 145 TL.' }),
        mk('old', { endedAt: NOW - 30 * H, updatedAt: NOW - 30 * H }),
        mk('err', {
          status: 'error',
          island: 'qa',
          endedAt: NOW - 20 * H,
          updatedAt: NOW - 20 * H,
        }),
        live('run', { costUsd: 0.1 }),
        live('idle', { source: 'terminal', status: 'waiting', startedAt: NOW - MIN }),
        live('w2', {
          source: 'terminal',
          status: 'waiting',
          lastLine: 'ExitPlanMode',
          updatedAt: NOW - MIN,
        }),
        live('w1', {
          source: 'terminal',
          status: 'waiting',
          lastLine: 'ExitPlanMode',
          updatedAt: NOW - 9 * MIN,
        }),
      ]),
      NOW,
    );
  const ids = (list: Job[]): string[] => list.map((j) => j.id.replace('req-', ''));

  it('oldest wait first, idle terminals last, errors first', () => {
    const b = boardOf(jobs(), query());
    expect(ids(b.waiting)).toEqual(['w1', 'w2']);
    expect(ids(b.running)).toEqual(['run', 'idle']);
    expect(ids(b.done)).toEqual(['err', 'ok', 'old']);
    expect([b.shown, b.total]).toEqual([7, 7]);
  });

  it('filters by island, project, period, failures and Turkish-folded words', () => {
    const done = (p: Partial<JobFilters>, text = '') => ids(boardOf(jobs(), query(p, text)).done);
    expect(done({ islands: ['qa'] })).toEqual(['err']);
    expect(done({ project: 'kahve' })).toEqual(['ok']);
    expect(done({ project: PROJECT_NONE })).toEqual(['err', 'old']);
    expect(done({ period: 'today' })).toEqual(['ok']);
    expect(done({ period: 'week' })).toEqual(['err', 'ok', 'old']);
    expect(done({ failedOnly: true })).toEqual(['err']);
    expect(done({}, 'ornek latte')).toEqual(['ok']);
    expect(done({}, 'IS err')).toEqual(['err']);
    expect(done({ sort: 'cost' })).toEqual(['err', 'ok', 'old']);
  });

  it('puts only the errors of the last day first, so an old one does not stay on top', () => {
    const at = (ms: number) => ({ startedAt: ms - H, updatedAt: ms, endedAt: ms });
    const all = buildJobs(
      store([
        mk('ok', at(NOW - MIN)),
        mk('fresh', { status: 'error', ...at(NOW - 20 * H) }),
        mk('stale', { status: 'error', ...at(NOW - 30 * H) }),
      ]),
      NOW,
    );
    expect(ids(boardOf(all, query()).done)).toEqual(['fresh', 'ok', 'stale']);
  });
  it('filtersActive ignores the sort', () => {
    expect(filtersActive({ ...DEFAULT_FILTERS, sort: 'cost' })).toBe(false);
    expect(filtersActive({ ...DEFAULT_FILTERS, failedOnly: true })).toBe(true);
  });
});
