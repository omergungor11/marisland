import { describe, expect, it } from 'vitest';
import { SCHEDULE } from '../src/content/schedule.ts';
import type { FleetSchedule, ScheduleLogEntry } from '../src/fleet/protocol.ts';
import {
  dayOf,
  decide,
  dueOn,
  failuresInARow,
  nextDue,
  parseSchedule,
  parseScheduleFile,
  parseScheduleLog,
  startsOn,
  type DecideInput,
} from './schedule.ts';

/** Clock changes in 2026: forward 29 March 03:00 → 04:00, back 25 October 04:00 → 03:00. */
const TZ = 'Europe/Athens';
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (day: string, time: string, tz = TZ): number => dueOn(day, time, tz).at;
const MIN = 60_000;

const sched = (n: number, p: Partial<FleetSchedule> = {}): FleetSchedule => ({
  id: id(n),
  island: 'coding',
  prompt: `job ${n}`,
  time: '09:00',
  days: EVERY,
  enabled: true,
  enabledAt: at('2026-12-01', '12:00'),
  createdAt: n,
  ...p,
});
const start = (s: FleetSchedule, day: string, p: Partial<ScheduleLogEntry> = {}) =>
  ({
    at: at(day, s.time),
    id: s.id,
    island: s.island,
    title: s.prompt,
    kind: 'start',
    day,
    time: s.time,
    sessionId: `run-${s.id}-${day}`,
    ...p,
  }) as ScheduleLogEntry;
const input = (p: Partial<DecideInput>): DecideInput => ({
  now: at('2026-12-10', '09:00') + 1000,
  tz: TZ,
  maxPerDay: 3,
  graceMinutes: 5,
  paused: false,
  schedules: [sched(1, { enabledAt: at('2026-12-09', '12:00') })],
  log: [],
  live: new Set(),
  projectOk: () => true,
  ...p,
});
const short = (i: DecideInput): string[] =>
  decide(i).map((d) => `${Number(d.schedule.id.slice(-3))} ${d.day} ${d.skip ?? 'START'}`);

describe('due times', () => {
  it('converts local time, winter and summer', () => {
    expect(at('2026-12-10', '09:00')).toBe(Date.UTC(2026, 11, 10, 7));
    expect(at('2026-07-10', '09:00')).toBe(Date.UTC(2026, 6, 10, 6));
    expect(at('2026-07-10', '00:00', 'America/New_York')).toBe(Date.UTC(2026, 6, 10, 4));
    expect(dayOf(Date.UTC(2026, 11, 9, 22, 30), TZ)).toBe('2026-12-10');
  });

  it('a time dropped by the spring change does not exist, one repeated in autumn is its first', () => {
    expect(dueOn('2026-03-29', '03:30', TZ).exists).toBe(false);
    expect(dueOn('2026-03-29', '04:00', TZ)).toEqual({
      at: Date.UTC(2026, 2, 29, 1),
      exists: true,
    });
    expect(dueOn('2026-10-25', '03:30', TZ)).toEqual({
      at: Date.UTC(2026, 9, 25, 0, 30),
      exists: true,
    });
    // west of Greenwich too: 02:30 on 8 March does not exist in New York, 01:30 on 1 November twice
    expect(dueOn('2026-03-08', '02:30', 'America/New_York').exists).toBe(false);
    expect(at('2026-11-01', '01:30', 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 5, 30));
  });
});

describe('decide', () => {
  it('starts once, inside the grace window only', () => {
    const due = at('2026-12-10', '09:00');
    expect(short(input({ now: due - 1 }))).toEqual([]);
    expect(short(input({ now: due }))).toEqual(['1 2026-12-10 START']);
    expect(short(input({ now: due + 5 * MIN }))).toEqual(['1 2026-12-10 START']);
    expect(short(input({ now: due + 5 * MIN + 1 }))).toEqual(['1 2026-12-10 missed']);
    const s = sched(1);
    expect(
      short(
        input({
          schedules: [{ ...s, enabledAt: at('2026-12-09', '12:00') }],
          log: [start(s, '2026-12-10')],
        }),
      ),
    ).toEqual([]);
  });

  it('nothing for a schedule that is off, was switched on later, or has another weekday', () => {
    const s = input({}).schedules[0]!;
    expect(short(input({ schedules: [{ ...s, enabled: false }] }))).toEqual([]);
    expect(short(input({ schedules: [{ ...s, enabledAt: undefined }] }))).toEqual([]);
    expect(short(input({ schedules: [{ ...s, enabledAt: at('2026-12-10', '09:00') }] }))).toEqual(
      [],
    );
    // 10 December 2026 is a Thursday
    expect(short(input({ schedules: [{ ...s, days: [1, 2, 3, 5] }] }))).toEqual([]);
    expect(short(input({ schedules: [{ ...s, days: [4] }] }))).toEqual(['1 2026-12-10 START']);
  });

  it('never catches up: days slept through are logged as missed, a week back at most', () => {
    const got = short(
      input({
        now: at('2026-12-20', '09:02'),
        schedules: [sched(1, { enabledAt: at('2026-12-02', '12:00') })],
      }),
    );
    expect(got).toHaveLength(SCHEDULE.lookbackDays + 1);
    expect(got.filter((x) => x.endsWith('START'))).toEqual(['1 2026-12-20 START']);
    expect(got.filter((x) => x.endsWith('missed'))).toHaveLength(SCHEDULE.lookbackDays);
  });

  it('holds the cap when several are due in the same minute, and over the log', () => {
    const on = { enabledAt: at('2026-12-09', '12:00') };
    const five = [1, 2, 3, 4, 5].map((n) => sched(n, on));
    expect(short(input({ schedules: five }))).toEqual([
      '1 2026-12-10 START',
      '2 2026-12-10 START',
      '3 2026-12-10 START',
      '4 2026-12-10 cap',
      '5 2026-12-10 cap',
    ]);
    // starts of deleted schedules count, manual ones and yesterday's do not
    const gone = sched(9);
    const log = [
      start(gone, '2026-12-09'),
      start(gone, '2026-12-10'),
      start(gone, '2026-12-10', { manual: true, day: undefined }),
    ];
    expect(short(input({ schedules: five, log })).filter((x) => x.endsWith('START'))).toHaveLength(
      2,
    );
    expect(short(input({ maxPerDay: 0 }))).toEqual(['1 2026-12-10 cap']);
    expect(short(input({ maxPerDay: NaN }))).toEqual(['1 2026-12-10 cap']);
  });

  it('names what stops it', () => {
    const s = { ...input({}).schedules[0]!, project: 'demo' };
    const one = (p: Partial<DecideInput>): string =>
      short(input({ schedules: [s], ...p }))[0]!.split(' ')[2]!;
    expect(one({ paused: true })).toBe('paused');
    expect(one({ live: new Set([s.id]) })).toBe('live');
    expect(one({ projectOk: (p) => p !== 'demo' })).toBe('project');
    expect(one({})).toBe('START');
    // the time was moved after today's run: one start a day
    expect(one({ log: [start({ ...s, time: '08:00' }, '2026-12-10')] })).toBe('twice');
  });

  it('spring: the missing hour is skipped once; autumn: the repeated hour starts once', () => {
    const night = (enabled: string): FleetSchedule =>
      sched(1, { time: '03:30', enabledAt: at(enabled, '12:00') });
    const spring = input({ schedules: [night('2026-03-28')], now: Date.UTC(2026, 2, 29, 0, 59) });
    expect(short(spring)).toEqual([]);
    const jumped = { ...spring, now: Date.UTC(2026, 2, 29, 1, 31) };
    expect(short(jumped)).toEqual(['1 2026-03-29 clock']);

    const s = night('2026-10-24');
    const first = input({ schedules: [s], now: Date.UTC(2026, 9, 25, 0, 30) });
    expect(short(first)).toEqual(['1 2026-10-25 START']);
    const second = { ...first, now: Date.UTC(2026, 9, 25, 1, 30) };
    expect(short({ ...second, log: [start(s, '2026-10-25')] })).toEqual([]);
    // asleep at the first 03:30: the second one is not a due time either
    expect(short(second)).toEqual(['1 2026-10-25 missed']);
  });

  it('a clock set back gives neither a second start nor a second allowance', () => {
    const s = input({}).schedules[0]!;
    const log = [start(s, '2026-12-10')];
    expect(short(input({ log, now: at('2026-12-10', '09:00') }))).toEqual([]);
    // back to the day before: the starts of "tomorrow" still count
    expect(startsOn(log, '2026-12-09', at('2026-12-09', '23:00'))).toBe(1);
    expect(startsOn(log, '2026-12-10', at('2026-12-10', '08:00'))).toBe(1);
    expect(startsOn(log, '2026-12-11', at('2026-12-11', '08:00'))).toBe(0);
  });
});

describe('failures and the next run', () => {
  it('counts failed runs in a row since the switch', () => {
    const s = sched(1, { enabledAt: at('2026-12-02', '12:00') });
    const log = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) => start(s, d));
    expect(failuresInARow(s, log, () => 'bad')).toBe(3);
    expect(failuresInARow(s, log, (x) => (x.endsWith('04') ? 'ok' : 'bad'))).toBe(1);
    expect(failuresInARow(s, log, (x) => (x.endsWith('05') ? 'none' : 'bad'))).toBe(2);
    expect(failuresInARow({ ...s, id: id(2) }, log, () => 'bad')).toBe(0);
  });

  it('next run: today, tomorrow once it ran, over the missing hour, never when off', () => {
    const s = input({}).schedules[0]!;
    const now = at('2026-12-10', '08:00');
    expect(nextDue(s, now, TZ, [])).toBe(at('2026-12-10', '09:00'));
    expect(nextDue(s, now, TZ, [start(s, '2026-12-10')])).toBe(at('2026-12-11', '09:00'));
    expect(nextDue({ ...s, enabled: false }, now, TZ, [])).toBeNull();
    const sunday = sched(1, { time: '03:30', days: [0], enabledAt: at('2026-03-23', '12:00') });
    expect(nextDue(sunday, at('2026-03-24', '08:00'), TZ, [])).toBe(at('2026-04-05', '03:30'));
  });
});

describe('input and files', () => {
  const good = {
    id: id(1),
    island: 'coding',
    prompt: '  look around ',
    time: '09:00',
    days: [5, 1, 1],
  };

  it('keeps the known fields only', () => {
    expect(parseSchedule({ ...good, enabled: true, enabledAt: 1, args: ['x'] })).toEqual({
      id: id(1),
      island: 'coding',
      prompt: 'look around',
      time: '09:00',
      days: [1, 5],
    });
  });

  it('refuses bad and oversized input', () => {
    for (const bad of [
      null,
      { ...good, id: 'x' },
      { ...good, id: `${id(1)}/..` },
      { ...good, island: 'nowhere' },
      { ...good, project: '../x' },
      { ...good, project: 5 },
      { ...good, prompt: ' ' },
      { ...good, prompt: 'x'.repeat(SCHEDULE.promptMax + 1) },
      { ...good, prompt: '--permission-mode bypassPermissions' },
      { ...good, prompt: 'a\0b' },
      { ...good, time: '24:00' },
      { ...good, time: '9:00' },
      { ...good, time: '* * * * *' },
      { ...good, days: [] },
      { ...good, days: [7] },
      { ...good, days: [1.5] },
      { ...good, days: 'all' },
      { ...good, days: Array(8).fill(1) },
    ])
      expect(() => parseSchedule(bad)).toThrow();
  });

  it('a damaged file is an error, not an empty list', () => {
    const file = (items: unknown[], paused: unknown = false): string =>
      JSON.stringify({ paused, items });
    const item = { ...good, enabled: true, enabledAt: 5, createdAt: 1 };
    expect(parseScheduleFile(file([item])).items[0]).toMatchObject({ enabled: true, enabledAt: 5 });
    for (const bad of [
      '',
      '[]',
      file([item], 'no'),
      file([{ ...item, enabledAt: undefined }]),
      file([{ ...item, enabled: 1 }]),
      file([item, item]),
    ])
      expect(() => parseScheduleFile(bad)).toThrow();
  });

  it('the log: a cut last line is dropped, a damaged one is an error', () => {
    const line = JSON.stringify(start(sched(1), '2026-12-10'));
    expect(parseScheduleLog('')).toEqual({ entries: [], torn: false });
    expect(parseScheduleLog(`${line}\n`).entries).toHaveLength(1);
    expect(parseScheduleLog(`${line}\n{"at":1,"id"`)).toMatchObject({ torn: true });
    expect(() => parseScheduleLog(`{"at":1\n${line}\n`)).toThrow();
    expect(() => parseScheduleLog(`{"at":1,"id":"x","kind":"start"}\n`)).toThrow();
  });
});
