import { describe, expect, it } from 'vitest';
import { REPORT as R } from '../content/report.ts';
import type { FleetGate, FleetSession } from './protocol.ts';
import {
  buildReport,
  costText,
  DEFAULT_SPEC,
  mdText,
  parseReportSpec,
  reportFileName,
  reportMarkdown,
  reportNotes,
  reportWindow,
  type ReportInput,
  type ReportSpec,
} from './report.ts';
import { dayStart, periodWindows, windowTotals } from './stats.ts';

const H = 3_600_000;
const DAY = 24 * H;
const TZ = 180;
/** 2026-12-25 15:00 local (UTC+3). */
const NOW = Date.UTC(2026, 11, 25, 12);
const MIDNIGHT = dayStart(NOW, TZ);

let n = 0;
/** A bridge session with one run of `ms` ending at `end`. */
function session(end: number, ms: number, patch: Partial<FleetSession> = {}): FleetSession {
  const id = patch.id ?? `s${n++}`;
  return {
    id,
    island: 'coding',
    agent: 'default',
    title: `iş ${id}`,
    status: 'done',
    startedAt: end - ms,
    updatedAt: end,
    endedAt: end,
    turns: 3,
    costUsd: 1,
    runs: [{ from: end - ms, to: end, costUsd: 1, turns: 3 }],
    requestId: `r-${id}`,
    cwd: 'x',
    ...patch,
  };
}

const input = (sessions: FleetSession[], patch: Partial<ReportInput> = {}): ReportInput => ({
  sessions,
  gates: [],
  terminal: { windowHours: 24, maxSessions: 40 },
  now: NOW,
  tzMin: TZ,
  weekDays: 7,
  projectName: (id) => `ad:${id}`,
  ...patch,
});
const gate = (from: string): FleetGate => ({
  id: `g-${from}`,
  requestId: `r-${from}`,
  fromSessionId: from,
  fromIsland: 'coding',
  toIsland: 'design',
  prompt: 'bir iş',
  status: 'pending',
  createdAt: NOW,
});
const spec = (patch: Partial<ReportSpec> = {}): ReportSpec => ({ ...DEFAULT_SPEC, ...patch });

describe('report windows', () => {
  it('the current period is the counters’ window', () => {
    const w = periodWindows(NOW, TZ, 7);
    expect(reportWindow('day', 0, NOW, TZ, 7)).toEqual(w.today);
    expect(reportWindow('week', 0, NOW, TZ, 7)).toEqual(w.week);
  });
  it('steps back by local days and by 7 × 24 h', () => {
    expect(reportWindow('day', 1, NOW, TZ, 7)).toEqual({ from: MIDNIGHT - DAY, to: MIDNIGHT });
    expect(reportWindow('week', 1, NOW, TZ, 7)).toEqual({
      from: NOW - 14 * DAY,
      to: NOW - 7 * DAY,
    });
  });
  it('reads the deep link', () => {
    expect(parseReportSpec('@week,2,qa')).toEqual({ kind: 'week', back: 2, island: 'qa' });
    expect(parseReportSpec('@day')).toEqual(DEFAULT_SPEC);
    expect(parseReportSpec('@day,x,nowhere')).toEqual(DEFAULT_SPEC);
    expect(parseReportSpec('island:hq/reports/a.md')).toBeNull();
  });
});

describe('buildReport', () => {
  const sessions = [
    session(NOW - H, 30 * 60_000, { id: 'a', summary: 'bitti işte', project: 'p1' }),
    session(NOW - 2 * H, 2 * H, {
      id: 'b',
      island: 'qa',
      status: 'error',
      reason: 'exit 1',
      project: 'p1',
    }),
    session(NOW, H, {
      id: 'c',
      status: 'waiting',
      endedAt: undefined,
      runs: [{ from: NOW - H, to: NOW, costUsd: 2, turns: 1 }],
    }),
    session(MIDNIGHT - H, H, { id: 'old', summary: 'dünkü' }),
  ];

  it('splits finished, failed and open, per island and per project', () => {
    const r = buildReport(spec(), input(sessions, { gates: [gate('c')] }));
    expect(r.items.done.map((x) => [x.id, x.summary])).toEqual([['a', 'bitti işte']]);
    expect(r.items.failed.map((x) => [x.id, x.state, x.reason])).toEqual([
      ['b', 'error', 'Claude beklenmedik biçimde kapandı'],
    ]);
    expect(r.items.open.map((x) => [x.id, x.state])).toEqual([['c', 'approval']]);
    expect(r.longest.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(r.islands.map((x) => [x.island, x.done, x.failed, x.open])).toEqual([
      ['qa', 0, 1, 0],
      ['coding', 1, 0, 1],
    ]);
    expect(r.projects.map((p) => p.name)).toEqual(['ad:p1', R.noProject]);
    // the numbers are the counters' own
    expect(r.totals).toEqual(windowTotals(sessions, periodWindows(NOW, TZ, 7).today, NOW));
  });

  it('one island takes only its sessions and has no island table', () => {
    const r = buildReport(spec({ island: 'qa' }), input(sessions));
    expect(r.totals.sessions).toBe(1);
    expect(r.islands).toEqual([]);
  });

  it('compares with the previous period only when it has data', () => {
    const r = buildReport(spec(), input(sessions));
    expect(r.change?.previous.done).toBe(1);
    // yesterday starts before the 24 h the bridge lists terminal sessions for
    expect(r.change?.panelOnly).toBe(true);
    expect(buildReport(spec(), input(sessions, { terminal: null })).change?.panelOnly).toBe(false);
    expect(buildReport(spec({ back: 1 }), input(sessions)).change).toBeNull();
  });

  it('a session that ended after the day was still open in it', () => {
    const long = session(MIDNIGHT + H, 3 * H, { id: 'x' });
    const r = buildReport(spec({ back: 1 }), input([long]));
    expect(r.items.open.map((x) => [x.id, x.state])).toEqual([['x', 'later']]);
    expect(r.items.done).toEqual([]);
    expect(r.totals.costUsd).toBeNull();
  });

  it('draws 7 days under a day and the calendar days of a week', () => {
    const day = buildReport(spec(), input(sessions));
    expect(day.days.map((d) => d.back)).toEqual([6, 5, 4, 3, 2, 1, 0]);
    expect(day.days[6]!.totals.sessions).toBe(3);
    const week = buildReport(spec({ kind: 'week' }), input(sessions));
    expect(week.days.map((d) => d.back)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(week.days[0]!.part).toBe(true);
  });

  it('says what an empty day and a partly covered period miss', () => {
    const empty = buildReport(spec({ back: 3 }), input(sessions));
    expect(empty.totals.sessions).toBe(0);
    expect(reportNotes(empty)).toEqual([R.coverage.partial(24)]);
    expect(buildReport(spec(), input(sessions)).coverage.state).toBe('full');
    expect(buildReport(spec(), input(sessions, { terminal: null })).coverage.state).toBe('off');
    expect(
      buildReport(spec({ kind: 'week' }), input(sessions, { terminal: undefined })).coverage.state,
    ).toBe('unknown');
  });

  it('keeps terminal sessions out of a comparison they cannot be compared in', () => {
    const term = session(NOW - H, H, { id: 't', source: 'terminal', runs: undefined });
    delete term.costUsd;
    const r = buildReport(spec({ kind: 'week' }), input([term, session(NOW - 8 * DAY, H)]));
    expect(r.change?.panelOnly).toBe(true);
    expect(r.change?.current.totals.sessions).toBe(0);
    expect(r.totals.sessions).toBe(1);
    // D-213: no cost is not $0
    expect(costText(r.totals)).toBe('—');
  });

  it('counts an idle terminal session without listing it', () => {
    const term = session(NOW - H, H, {
      id: 't',
      source: 'terminal',
      status: 'waiting',
      endedAt: undefined,
      runs: undefined,
      lastLine: 'Edit',
    });
    const r = buildReport(spec(), input([term]));
    expect(r.idle).toBe(1);
    expect(r.items.open).toEqual([]);
  });
});

describe('report export', () => {
  it('names the work a schedule started, not what the user started from it', () => {
    const md = reportMarkdown(
      buildReport(
        spec(),
        input([
          session(NOW - H, H, { title: 'own', schedule: { id: 'x' } }),
          session(NOW - H, H, { title: 'hand', schedule: { id: 'x', manual: true } }),
        ]),
      ),
    );
    expect(md).toMatch(/zamanlı\\\] own/);
    expect(md).not.toMatch(/zamanlı\\\] hand/);
  });

  it('escapes every text that comes from a session', () => {
    const nasty = session(NOW - H, H, {
      title: '<img src=x> | **a** [b](c)\n# d',
      summary: '`x` <script>',
    });
    const md = reportMarkdown(buildReport(spec(), input([nasty])));
    expect(md).not.toContain('<img');
    expect(md).not.toContain('<script>');
    expect(md).not.toContain('\n# d');
    expect(md).toContain('\\*\\*a\\*\\*');
    expect(mdText('a | b')).toBe('a \\| b');
  });
  it('says an empty period in one line and names the file by its last day', () => {
    const r = buildReport(spec({ back: 1, island: 'qa' }), input([]));
    expect(reportMarkdown(r)).toContain(R.empty);
    expect(reportFileName(r, TZ)).toBe('marisland-rapor-qa-gun-2026-12-24.md');
  });
});
