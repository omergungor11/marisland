import { describe, expect, it } from 'vitest';
import { FLEET } from '../content/fleet.ts';
import { applyFleetEvent, createFleetClient } from './client.ts';
import { boardCounts, countJobs, runningOn, storeCounts } from './counts.ts';
import { groupByJob, inboxItems, waitingJobs } from './inbox.ts';
import { boardOf, buildJobs, DEFAULT_FILTERS } from './jobs.ts';
import { reasonText } from './reason.ts';
import { buildReport, DEFAULT_SPEC } from './report.ts';
import { THEME_IDS } from '../world/types.ts';

const NOW = FLEET.captureNow;
const TZ = 180;
/** The store the panel draws with `?fleet=mock`. */
const mock = (): ReturnType<typeof createFleetClient> =>
  createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });

describe('one count of jobs (TASK-755)', () => {
  const store = mock();
  const all = storeCounts(store, NOW, TZ);
  const jobs = buildJobs(store, NOW);

  it('the mock has all three', () => {
    expect(all.waiting).toBe(4);
    expect(all.running).toBe(15);
    expect(all.finished).toBeGreaterThan(0);
  });

  it('the waiting list has as many entries as the number says, with every question', () => {
    const items = inboxItems(store);
    const entries = groupByJob(items);
    expect(entries).toHaveLength(all.waiting);
    expect(waitingJobs(items)).toBe(all.waiting);
    expect(entries.flatMap((e) => e.items)).toHaveLength(items.length);
    expect(items.length).toBeGreaterThan(entries.length);
  });

  it('İşler counts the same', () => {
    const board = boardOf(jobs, {
      filters: DEFAULT_FILTERS,
      query: '',
      now: NOW,
      tzMin: TZ,
      islandName: String,
      projectName: String,
    });
    expect(boardCounts(board, NOW, TZ)).toEqual(all);
    expect(board.waiting).toHaveLength(all.waiting);
    expect(board.running.filter((j) => !j.idle)).toHaveLength(all.running);
  });

  it('Raporlar counts the same today', () => {
    const r = buildReport(DEFAULT_SPEC, {
      sessions: store.sessions.values(),
      gates: store.gates.values(),
      requests: store.requests,
      routes: store.chat?.routes,
      terminal: store.bridge?.terminal,
      now: NOW,
      tzMin: TZ,
      weekDays: 7,
      projectName: String,
    });
    expect([r.waiting, r.runningJobs, r.finished, r.failed]).toEqual([
      all.waiting,
      all.running,
      all.finished,
      all.failed + all.stopped,
    ]);
    expect(r.items.open).toHaveLength(all.waiting + all.running);
    expect(r.items.done.length + r.items.failed.length).toBe(all.finished);
  });

  it('the project cards add up to it', () => {
    const projects = [...new Set(jobs.map((j) => j.project))];
    const per = projects.map((p) =>
      countJobs(
        jobs.filter((j) => j.project === p),
        NOW,
        TZ,
      ),
    );
    for (const k of ['waiting', 'running', 'finished'] as const)
      expect(per.reduce((n, c) => n + c[k], 0)).toBe(all[k]);
  });

  it('an island counts jobs with work on it, never more than there are', () => {
    for (const t of THEME_IDS) expect(runningOn(jobs, t)).toBeLessThanOrEqual(all.running);
  });

  it('a terminal whose turn ended is in no group; a job from before today is not finished', () => {
    const idle = jobs.filter((j) => j.idle);
    expect(idle.length).toBeGreaterThan(0);
    expect(countJobs(idle, NOW, TZ)).toMatchObject({ waiting: 0, running: 0, finished: 0 });
    const later = NOW + 3 * 86_400_000;
    expect(countJobs(jobs, later, TZ).finished).toBe(0);
  });

  it('answering one question of a job leaves the other waiting', () => {
    const s = mock();
    const entry = groupByJob(inboxItems(s)).find((e) => e.items.length > 1)!;
    const first = entry.items.find((i) => i.kind === 'gate')!;
    if (first.kind !== 'gate') throw new Error('no gate');
    applyFleetEvent(s as never, { type: 'gate', gate: { ...first.gate, status: 'denied' } });
    const after = groupByJob(inboxItems(s)).find((e) => e.job === entry.job);
    expect(after?.items).toHaveLength(entry.items.length - 1);
    expect(storeCounts(s, NOW, TZ).waiting).toBe(all.waiting);
  });
});

describe('why a step ended, in words', () => {
  it('names the known reasons and never shows the raw text', () => {
    expect(reasonText('exit 1')).toBe('Claude beklenmedik biçimde kapandı');
    expect(reasonText('error_max_turns')).toBe('tur sınırına ulaşıldı');
    expect(reasonText('zzz')).toBe('nedeni bilinmiyor');
    expect(reasonText(undefined)).toBe('');
  });
});
