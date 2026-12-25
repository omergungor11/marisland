import { describe, expect, it } from 'vitest';
import type { FleetSession } from './protocol.ts';
import { dayStart, fleetStats, longRunning, periodWindows, windowTotals } from './stats.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TZ = 180;
/** 2026-11-07 12:00 at UTC+3. */
const NOW = Date.UTC(2026, 10, 7, 9);
const MIDNIGHT = dayStart(NOW, TZ);

const session = (p: Partial<FleetSession> & { id: string }): FleetSession => ({
  island: 'coding',
  agent: 'default',
  title: p.id,
  status: 'done',
  startedAt: NOW - HOUR,
  updatedAt: p.endedAt ?? NOW,
  turns: 0,
  requestId: p.id,
  cwd: 'x',
  ...p,
});
const clock = { now: NOW, tzMin: TZ, weekDays: 7 };
const windows = periodWindows(NOW, TZ, 7);
const today = (...list: FleetSession[]) => windowTotals(list, windows.today, NOW);
const week = (...list: FleetSession[]) => windowTotals(list, windows.week, NOW);

describe('periods', () => {
  it('starts today at local midnight and the week 7 × 24 h back', () => {
    expect(MIDNIGHT).toBe(Date.UTC(2026, 10, 6, 21));
    expect(windows.today.from).toBe(MIDNIGHT);
    expect(windows.week.from).toBe(NOW - 7 * DAY);
    expect(dayStart(NOW, -600)).toBe(Date.UTC(2026, 10, 6, 10));
  });
});

describe('windowTotals', () => {
  it('splits the time at midnight and gives cost and turns to the day the run ended', () => {
    const before = session({
      id: 'across',
      runs: [{ from: MIDNIGHT - HOUR, to: MIDNIGHT + 30 * MIN, costUsd: 2, turns: 4 }],
    });
    expect(today(before)).toMatchObject({ workMs: 30 * MIN, costUsd: 2, turns: 4, sessions: 1 });
    expect(week(before).workMs).toBe(90 * MIN);
    const yesterday = session({
      id: 'old',
      runs: [{ from: MIDNIGHT - 2 * HOUR, to: MIDNIGHT - HOUR, costUsd: 3, turns: 2 }],
    });
    expect(today(yesterday)).toMatchObject({ sessions: 0, costUsd: null, longest: null });
    expect(week(yesterday)).toMatchObject({ sessions: 1, costUsd: 3 });
  });

  it('clips at the 7-day edge and leaves out what ended before it', () => {
    const edge = NOW - 7 * DAY;
    const s = session({ id: 'e', runs: [{ from: edge - HOUR, to: edge + HOUR, costUsd: 1 }] });
    expect(week(s)).toMatchObject({ workMs: HOUR, costUsd: 1 });
    const gone = session({ id: 'g', runs: [{ from: edge - 2 * HOUR, to: edge - HOUR }] });
    expect(week(gone).sessions).toBe(0);
  });

  it('does not count the idle time between runs, nor an earlier run’s cost today', () => {
    const s = session({
      id: 'resumed',
      runs: [
        { from: NOW - 2 * DAY, to: NOW - 2 * DAY + 10 * MIN, costUsd: 5, turns: 9 },
        { from: NOW - 20 * MIN, to: NOW - 15 * MIN, costUsd: 1, turns: 2 },
      ],
      costUsd: 6,
      turns: 11,
    });
    expect(today(s)).toMatchObject({ workMs: 5 * MIN, costUsd: 1, turns: 2 });
    expect(week(s)).toMatchObject({ workMs: 15 * MIN, costUsd: 6, turns: 11, sessions: 1 });
  });

  it('marks an open run’s cost as unknown instead of zero', () => {
    const s = session({ id: 'live', status: 'running', runs: [{ from: NOW - 5 * MIN }] });
    expect(today(s)).toMatchObject({
      workMs: 5 * MIN,
      costUsd: null,
      costUnknown: 1,
      turnsAtLeast: true,
    });
    const stopped = session({
      id: 'stopped',
      status: 'stopped',
      runs: [{ from: NOW - 5 * MIN, to: NOW - MIN }],
    });
    expect(today(stopped, s).costUnknown).toBe(2);
    expect(today(stopped)).toMatchObject({ costUsd: null, turnsAtLeast: false });
  });

  it('counts terminal time and turns but no cost', () => {
    const t = session({
      id: 't',
      source: 'terminal',
      status: 'waiting',
      startedAt: NOW - HOUR,
      updatedAt: NOW - 30 * MIN,
      turns: 7,
    });
    expect(today(t)).toMatchObject({
      workMs: 30 * MIN,
      turns: 7,
      turnsAtLeast: true,
      terminal: 1,
      costUsd: null,
      costUnknown: 0,
      estimated: 1,
    });
  });

  it('merges spans of one request and adds separate runs', () => {
    const main = session({ id: 'm', source: 'terminal', endedAt: NOW, startedAt: NOW - HOUR });
    const sub = session({
      id: 'm.a',
      source: 'terminal',
      parentId: 'm',
      requestId: 'm',
      startedAt: NOW - 40 * MIN,
      endedAt: NOW - 10 * MIN,
    });
    expect(today(main, sub)).toMatchObject({ workMs: HOUR, sessions: 2, children: 1 });
    expect(today(main, sub).longest).toEqual({ id: 'm', ms: HOUR });
    // two bridge sessions working at once are two hours of agent time
    const run = [{ from: NOW - HOUR, to: NOW, costUsd: 1 }];
    const a = session({ id: 'a', requestId: 'r', runs: run });
    const b = session({ id: 'b', requestId: 'r', parentId: 'a', runs: run });
    expect(today(a, b)).toMatchObject({ workMs: 2 * HOUR, costUsd: 2 });
  });
});

describe('fleetStats', () => {
  it('splits by island; a subagent on another island can make islands add up to more', () => {
    const main = session({ id: 'm', source: 'terminal', startedAt: NOW - HOUR, endedAt: NOW });
    const sub = session({
      id: 'm.a',
      island: 'qa',
      source: 'terminal',
      parentId: 'm',
      requestId: 'm',
      startedAt: NOW - HOUR,
      endedAt: NOW,
    });
    const old = session({
      id: 'o',
      island: 'hq',
      endedAt: NOW - 30 * DAY,
      startedAt: NOW - 31 * DAY,
    });
    const st = fleetStats([main, sub, old], clock);
    expect([...st.islands.keys()].sort()).toEqual(['coding', 'qa']);
    expect(st.today.workMs).toBe(HOUR);
    expect(st.islands.get('qa')?.today.workMs).toBe(HOUR);
  });
});

describe('longRunning', () => {
  const limits = { runMs: 30 * MIN, openMs: 4 * HOUR };
  it('measures the current run, and a terminal main thread since it opened', () => {
    const s = session({
      id: 'a',
      status: 'running',
      startedAt: NOW - DAY,
      runs: [{ from: NOW - DAY, to: NOW - DAY + MIN }, { from: NOW - 31 * MIN }],
    });
    expect(longRunning(s, NOW, limits)).toBe(31 * MIN);
    expect(longRunning({ ...s, status: 'waiting' }, NOW, limits)).toBeNull();
    const term = session({ id: 't', source: 'terminal', status: 'running', startedAt: NOW - HOUR });
    expect(longRunning(term, NOW, limits)).toBeNull();
    expect(longRunning({ ...term, parentId: 'x' }, NOW, limits)).toBe(HOUR);
  });
});
