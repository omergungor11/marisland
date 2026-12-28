import { describe, expect, it } from 'vitest';
import { CONTINUE } from '../content/continue.ts';
import { JOBS } from '../content/session-view.ts';
import { TODAY } from '../content/inbox.ts';
import { filterWords, jobView, kbPathOf, reportFile } from './job-view.ts';
import { whoOf } from './state.ts';
import { buildJobs, DEFAULT_FILTERS, type Job, type JobFilters } from './jobs.ts';
import type { FleetGate, FleetSession, RouteRun } from './protocol.ts';

const P = JOBS.page;
const MIN = 60_000;
/** 2026-12-26 15:00 at UTC+3. */
const NOW = Date.UTC(2026, 11, 26, 12);
const TZ = 180;

const mk = (id: string, p: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'coding',
  agent: 'default',
  title: `İş ${id}`,
  status: 'done',
  startedAt: NOW - 60 * MIN,
  updatedAt: NOW - 30 * MIN,
  endedAt: NOW - 30 * MIN,
  turns: 5,
  costUsd: 0.5,
  requestId: 'req',
  cwd: '/Users/birisi/repo',
  ...p,
});
const live = (id: string, p: Partial<FleetSession> = {}): FleetSession => {
  const { endedAt: _, ...s } = mk(id, { status: 'running', ...p });
  return s;
};
const gate = (id: string, from: string, p: Partial<FleetGate> = {}): FleetGate => ({
  id,
  requestId: 'req',
  fromSessionId: from,
  fromIsland: 'coding',
  toIsland: 'design',
  prompt: 'Afiş taslağı hazırla',
  status: 'pending',
  createdAt: NOW - 5 * MIN,
  ...p,
});
const run = (p: Partial<RouteRun> = {}): RouteRun =>
  ({
    id: 'req',
    chat: 'c1',
    turn: 't1',
    route: {
      title: 'Plan',
      steps: [
        { island: 'research', task: 'Üç kaynağı oku\nayrıntı', gives: 'not' },
        { island: 'marketing', task: 'Taslağı yaz', gives: 'taslak' },
        { island: 'design', task: 'Görseli çiz', gives: 'görsel' },
      ],
    },
    status: 'running',
    steps: [
      { state: 'done', sessionId: 'a' },
      { state: 'running', sessionId: 'b' },
      { state: 'planned' },
    ],
    at: NOW - 60 * MIN,
    updatedAt: NOW - 10 * MIN,
    costUsd: 1,
    ...p,
  }) as RouteRun;

const job = (sessions: FleetSession[], gates: FleetGate[] = [], routes: RouteRun[] = []): Job =>
  buildJobs(
    {
      sessions: new Map(sessions.map((s) => [s.id, s])),
      gates: new Map(gates.map((g) => [g.id, g])),
      requests: new Map(),
      chat: { routes },
    },
    NOW,
  )[0]!;
const view = (...a: Parameters<typeof job>) => jobView(job(...a), NOW, TZ, (id) => `P:${id}`);

describe('the page of one job (TASK-759)', () => {
  it('finished: the result and its files, no question and no reason', () => {
    const v = view([
      mk('a', {
        report: {
          summary: 'Form düzeldi.',
          files: ['src/form.ts — saat dilimi', 'reports/x.md'],
          moreFiles: 2,
          next: 'Telefonda dene.',
        },
      }),
    ]);
    expect(v.kind).toBe('done');
    expect(v.head).toBe('Coding · Bitti · 30 dk sürdü · 30 dk önce');
    expect(v.result).toEqual({ head: P.result, text: 'Form düzeldi.' });
    expect(v.files.map((f) => [f.name, f.note, f.path])).toEqual([
      ['form.ts', 'saat dilimi', 'src/form.ts'],
      ['x.md', '', 'reports/x.md'],
    ]);
    expect(v.moreFiles).toBe(2);
    expect(v.next).toBe('Telefonda dene.');
    expect([v.asks, v.now, v.why, v.steps]).toEqual([[], null, null, []]);
  });

  it('finished without a summary says so instead of nothing', () => {
    expect(view([mk('a')]).result).toEqual({ head: P.result, text: P.noResult });
    // its form shows the last thing it wrote
    const t = view([mk('a', { source: 'terminal', requestId: 'a' })]);
    expect([t.result, t.form]).toEqual([null, 'a']);
  });

  it('running: what it does now, no step count for one step', () => {
    const v = view([live('a', { lastLine: 'Bash pnpm test' })]);
    expect(v.kind).toBe('running');
    expect(v.head).toContain('Coding · Sürüyor · ');
    expect(v.now).toEqual({ text: 'Testleri çalıştırıyor', step: '' });
    expect(v.result).toBeNull();
    expect(view([live('a', { status: 'queued' })]).now?.text).toBe(TODAY.queued);
  });

  it('broke off: why in words, never the raw reason; what was done stays', () => {
    const v = view([
      mk('a', { status: 'error', reason: 'exit 1', report: { summary: 'Yarısı oldu.' } }),
    ]);
    expect(v.kind).toBe('cut');
    expect(v.why).toBe('Claude beklenmedik biçimde kapandı.');
    expect(v.result).toEqual({ head: P.part, text: 'Yarısı oldu.' });
    expect(JSON.stringify({ ...v, tech: [] })).not.toContain('exit 1');
    expect(v.tech[0]!.facts).toContainEqual([P.facts.reason, 'exit 1']);
    expect(view([mk('a', { status: 'error' })]).result).toBeNull();
  });

  it('names the step a chain broke off at', () => {
    const v = view([
      mk('a'),
      mk('b', { parentId: 'a', island: 'qa', status: 'error', reason: 'error_max_turns' }),
    ]);
    expect(v.why).toBe('QA adımında: tur sınırına ulaşıldı.');
  });

  it('stopped by the user is not a failure', () => {
    const v = view([mk('a', { status: 'stopped', reason: 'stopped by user' })]);
    expect(v.kind).toBe('stopped');
    expect(v.why).toBe(TODAY.stopped);
  });

  it('waiting: each question as Bugün words it, with what it is about', () => {
    const v = view(
      [live('a', { status: 'waiting' })],
      [gate('g1', 'a'), gate('g2', 'a', { toIsland: 'qa', createdAt: NOW - MIN })],
    );
    expect(v.kind).toBe('waiting');
    expect(v.head).toBe('Coding · Seni bekliyor · 5 dk');
    expect(v.asks.map((a) => [a.kind, a.question, a.detail])).toEqual([
      ['gate', 'Sıradaki adımı Design adası yapsın mı?', 'Afiş taslağı hazırla'],
      ['gate', 'Sıradaki adımı QA adası yapsın mı?', 'Afiş taslağı hazırla'],
    ]);
    const t = view([
      live('a', { source: 'terminal', status: 'waiting', lastLine: 'AskUserQuestion' }),
    ]);
    expect(t.asks[0]).toMatchObject({ kind: 'ask', detail: '' });
    expect(t.form).toBe('a');
  });

  it('a copy of a terminal job: what was answered; out of turns it is no failure', () => {
    const from = { id: 't', title: 'Arşiv' };
    const cut = { from, prompt: 'Yıla göre', status: 'error' as const, reason: 'error_max_turns' };
    const v = view([mk('a', cut)]);
    expect([v.kind, v.why, v.form, v.paused]).toEqual(['paused', null, '', CONTINUE.turns.text]);
    expect(v.mine).toEqual({ answer: 'Yıla göre', from: 't', title: 'Arşiv' });
    expect(v.head).not.toContain(P.state.cut);
    // broken in another way it is one, and an ordinary job has no copy's words
    expect(view([mk('a', { ...cut, reason: 'exit 1' })]).kind).toBe('cut');
    const own = view([mk('a', { ...cut, from: undefined })]);
    expect([own.kind, own.mine]).toEqual(['cut', null]);
  });

  it('a chain: numbered in order, the planned hand-off last', () => {
    const v = view(
      [live('a', { status: 'waiting', title: 'Metin' }), mk('b', { parentId: 'a', island: 'qa' })],
      [gate('g1', 'a')],
    );
    expect(v.steps.map((s) => [s.n, s.island, s.state])).toEqual([
      [1, 'coding', 'approval'],
      [2, 'qa', 'done'],
      [3, 'design', 'planned'],
    ]);
  });

  it('a plan: the numbers of its card, steps to come included, a hand-off without one', () => {
    const v = view(
      [
        mk('a', { island: 'research' }),
        live('b', { island: 'marketing', startedAt: NOW - 20 * MIN }),
        mk('c', { island: 'qa', parentId: 'a', startedAt: NOW - 40 * MIN }),
      ],
      [],
      [run()],
    );
    expect(v.steps.map((s) => [s.n, s.island, s.text, s.state])).toEqual([
      [1, 'research', 'Üç kaynağı oku', 'done'],
      [null, 'qa', 'İş c', 'done'],
      [2, 'marketing', 'Taslağı yaz', 'running'],
      [3, 'design', 'Görseli çiz', 'planned'],
    ]);
    expect(v.now?.step).toBe(P.nowStep(2, 3));
    expect(v.steps[3]!.stateText).toBe('sırada');
  });

  it('technical details: the agent is never "default", an unknown cost is not zero', () => {
    const { costUsd: _, ...s } = mk('a', { model: 'sonnet', project: 'kahve' });
    const [t] = view([s]).tech;
    const facts = Object.fromEntries(t!.facts);
    expect(facts[P.facts.agent]).toBe('Genel agent');
    expect(facts[P.facts.model]).toBe('sonnet');
    expect(facts[P.facts.cost]).toBe(P.unknown);
    expect(facts[P.facts.session]).toBe('a');
    expect(whoOf({ agent: 'engine' })).toBe('engine');
    const all = view([mk('a', { schedule: { id: 's' }, project: 'kahve' })]);
    expect(Object.fromEntries(all.total)[P.facts.project]).toBe('P:kahve');
    expect(Object.fromEntries(all.total)[P.facts.by]).toBe(P.bySchedule);
  });
});

describe('files of a report', () => {
  it('splits a line into its path and what it says', () => {
    expect(reportFile('src/a b.ts — iki – üç')).toMatchObject({
      path: 'src/a b.ts',
      name: 'a b.ts',
      note: 'iki – üç',
    });
    expect(reportFile('`docs/x.md`: not').path).toBe('docs/x.md');
    expect(reportFile('README.md')).toMatchObject({ path: 'README.md', note: '' });
  });

  it('finds the file among those the panel can show, as the island that wrote it says it', () => {
    const known = new Set([
      'island:qa/reports/x.md',
      'island:hq/reports/x.md',
      'fleet/kb/a.md',
      'mar-docs/MEMORY.md',
    ]);
    const of = (p: string) => kbPathOf(p, 'qa', known);
    expect(of('reports/x.md')).toBe('island:qa/reports/x.md');
    expect(of('./reports/x.md')).toBe('island:qa/reports/x.md');
    expect(of('fleet/islands/hq/reports/x.md')).toBe('island:hq/reports/x.md');
    expect(of('fleet/kb/a.md')).toBe('fleet/kb/a.md');
    expect(of('…/mar-docs/MEMORY.md')).toBe('mar-docs/MEMORY.md');
    expect(of('src/form.ts')).toBe('');
    // the same name on another island is another file
    expect(kbPathOf('reports/x.md', 'design', known)).toBe('');
  });
});

describe('what the filter says', () => {
  const words = (f: Partial<JobFilters>, q = ''): string =>
    filterWords({ ...DEFAULT_FILTERS, ...f }, q, (id) => `P:${id}`);
  it('is empty when nothing narrows or sorts', () => {
    expect(words({})).toBe('');
    expect(words({}, '  ')).toBe('');
  });
  it('names everything that is active', () => {
    expect(words({ islands: ['coding', 'qa'] }, 'kahve')).toBe(
      '“kahve” geçenler, Coding ve QA adası',
    );
    expect(words({ project: '', period: 'week', failedOnly: true })).toBe(
      'projesi olmayanlar, son 7 gün, yalnız yarıda kalanlar',
    );
    expect(words({ project: 'x', archived: true, sort: 'cost' })).toBe(
      'P:x projesi, arşivdekiler, en pahalı üstte',
    );
  });
});
