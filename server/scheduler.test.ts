/** The scheduler over a temporary directory, with a fake clock and a fake start path: no process. */
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FleetSession, ScheduleState } from '../src/fleet/protocol.ts';
import { parseConfig, scheduleConfig } from './config.ts';
import { dueOn } from './schedule.ts';
import {
  createScheduler,
  type MorningRunner,
  type Scheduler,
  type SchedulerOptions,
} from './scheduler.ts';
import { MORNING } from '../src/content/morning.ts';

const TZ = 'Europe/Athens';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (day: string, time: string): number => dueOn(day, time, TZ).at;

let dir = '';
let now = 0;
let sessions: FleetSession[] = [];
let started: { prompt: string; sessionId: string; logged: boolean }[] = [];
let states: ScheduleState[] = [];
let project: ReturnType<SchedulerOptions['project']> = 'ok';
let startFails = '';

const file = (): string => join(dir, 'schedules.json');
const logFile = (): string => join(dir, 'schedule-log.jsonl');

const boot = (p: Partial<SchedulerOptions> = {}): Scheduler =>
  createScheduler({
    dir,
    cfg: { enabled: true, maxPerDay: 3, graceMinutes: 5, maxFailures: 3 },
    now: () => now,
    tz: () => TZ,
    sessions: () => sessions,
    project: () => project,
    async start(cmd, mark) {
      started.push({
        prompt: cmd.prompt,
        sessionId: mark.sessionId,
        logged: readFileSync(logFile(), 'utf8').includes(mark.sessionId),
      });
      if (startFails) throw new Error(startFails);
      sessions.push({
        id: mark.sessionId,
        island: cmd.island,
        status: 'running',
        schedule: mark.schedule,
      } as FleetSession);
    },
    publish: (s) => states.push(s),
    ...p,
  });
const add = (s: Scheduler, n: number, p: object = {}, on = true): void => {
  s.command({
    op: 'save',
    schedule: {
      id: id(n),
      island: 'coding',
      prompt: `job ${n}`,
      time: '09:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      ...p,
    },
  });
  if (on) s.command({ op: 'switch', id: id(n), on: true });
};
const settle = (): Promise<void> => new Promise((ok) => setImmediate(ok));
const end = (status: FleetSession['status']): void => {
  sessions = sessions.map((s) => (s.status === 'running' ? { ...s, status } : s));
};
const lastLog = (s: Scheduler): string => {
  const e = s.state().log[0]!;
  return e.skip ?? e.kind;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mar-sched-'));
  now = at('2026-12-09', '12:00');
  sessions = [];
  started = [];
  states = [];
  project = 'ok';
  startFails = '';
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('config', () => {
  it('off by default, the env switches it but never the limits', () => {
    const base = { enabled: false, maxPerDay: 3, graceMinutes: 5, maxFailures: 3 };
    expect(scheduleConfig(parseConfig({}), {})).toEqual(base);
    expect(scheduleConfig(parseConfig({}), { FLEET_SCHEDULE: 'yes' }).enabled).toBe(false);
    expect(scheduleConfig(parseConfig({}), { FLEET_SCHEDULE: '1' })).toEqual({
      ...base,
      enabled: true,
    });
    const on = parseConfig({ schedule: { enabled: true, maxPerDay: 1 } });
    expect(scheduleConfig(on, {})).toMatchObject({ enabled: true, maxPerDay: 1 });
    expect(scheduleConfig(on, { FLEET_SCHEDULE: '0' }).enabled).toBe(false);
    for (const bad of [
      { enabled: 'yes' },
      { maxPerDay: 21 },
      { maxPerDay: -1 },
      { graceMinutes: 31 },
      { graceMinutes: 0 },
      { maxFailures: 0 },
    ])
      expect(() => parseConfig({ schedule: bad })).toThrow(/schedule/);
  });

  it('the repository ships it switched off', () => {
    const text = readFileSync(join(import.meta.dirname, '../fleet/fleet.config.json'), 'utf8');
    expect(scheduleConfig(parseConfig(JSON.parse(text)), {}).enabled).toBe(false);
  });
});

describe('scheduler', () => {
  it('a saved schedule is off; switched on it starts at its time, once, logged before the start', async () => {
    const s = boot();
    add(s, 1, {}, false);
    now = at('2026-12-10', '09:00');
    s.tick();
    expect(started).toEqual([]);
    s.command({ op: 'switch', id: id(1), on: true });
    s.tick(); // due at the very moment it was switched on: not its turn
    expect(started).toEqual([]);
    now = at('2026-12-11', '09:00');
    s.tick();
    s.tick();
    await settle();
    now += 60_000;
    s.tick();
    expect(started).toEqual([expect.objectContaining({ prompt: 'job 1', logged: true })]);
    expect(sessions[0]!.schedule).toEqual({ id: id(1) });
    expect(s.state()).toMatchObject({ startsToday: 1 });
  });

  it('a restart after the entry was written does not start again; the cap survives it', async () => {
    const s = boot({ start: () => new Promise(() => {}) }); // the bridge dies in the start
    for (const n of [1, 2]) add(s, n);
    now = at('2026-12-10', '09:00');
    s.tick();
    const again = boot();
    again.tick();
    await settle();
    expect(started).toEqual([]);
    expect(again.state().startsToday).toBe(2);
    for (const n of [3, 4]) add(again, n, { time: '10:00' });
    now = at('2026-12-10', '10:00');
    again.tick();
    expect(started.map((x) => x.prompt)).toEqual(['job 3']);
    expect(lastLog(again)).toBe('cap');
    expect(boot({ cfg: { ...cfgOf(), maxPerDay: 2 } }).state().startsToday).toBe(3);
  });

  it('off or asleep at the due time: skipped, not started late', () => {
    add(boot(), 1);
    now = at('2026-12-12', '09:06');
    const s = boot();
    s.tick();
    expect(started).toEqual([]);
    expect(s.state().log.map((e) => e.skip)).toEqual(['missed', 'missed', 'missed']);
  });

  it('the previous run still at work or waiting at a gate: skipped', async () => {
    const s = boot();
    add(s, 1);
    now = at('2026-12-10', '09:00');
    s.tick();
    await settle();
    end('waiting');
    now = at('2026-12-11', '09:00');
    s.tick();
    expect(started).toHaveLength(1);
    expect(lastLog(s)).toBe('live');
  });

  it('project gone, paused: skipped; resuming does not start what came due meanwhile', () => {
    const s = boot();
    add(s, 1, { project: 'demo' });
    project = 'known';
    now = at('2026-12-10', '09:00');
    s.tick();
    expect(lastLog(s)).toBe('project');
    project = 'ok';
    s.command({ op: 'pause', paused: true });
    now = at('2026-12-11', '09:01');
    s.command({ op: 'pause', paused: false });
    s.tick();
    expect(lastLog(s)).toBe('paused');
    expect(started).toEqual([]);
    s.command({ op: 'pause', paused: true });
    expect(boot().state().paused).toBe(true);
  });

  it('switches itself off after three failures in a row, a refused start included', async () => {
    const s = boot();
    add(s, 1);
    for (const [k, day] of ['2026-12-10', '2026-12-11', '2026-12-12'].entries()) {
      startFails = k === 2 ? 'no such project' : '';
      now = at(day, '09:00');
      s.tick();
      await settle();
      end('error');
    }
    now += 60_000;
    s.tick();
    expect(s.state().items[0]).toMatchObject({ enabled: false, failedOff: 3, nextAt: null });
    expect(s.state().log[0]).toMatchObject({ kind: 'off', reason: '3' });
    now = at('2026-12-13', '09:00');
    s.tick();
    expect(started).toHaveLength(3);
    expect(boot().state().items[0]).toMatchObject({ enabled: false, failedOff: 3 });
    // switched on again it has a clean record
    startFails = '';
    s.command({ op: 'switch', id: id(1), on: true });
    now = at('2026-12-14', '09:00');
    s.tick();
    expect(started).toHaveLength(4);
  });

  it('"Şimdi çalıştır": manual, outside the cap, one at a time', async () => {
    const s = boot({ cfg: { ...cfgOf(), maxPerDay: 1 } });
    add(s, 1, {}, false);
    s.command({ op: 'pause', paused: true });
    s.command({ op: 'run', id: id(1) });
    expect(() => s.command({ op: 'run', id: id(1) })).toThrow(/sürüyor/);
    await settle();
    expect(() => s.command({ op: 'run', id: id(1) })).toThrow(/sürüyor/);
    expect(started).toHaveLength(1);
    expect(sessions[0]!.schedule).toEqual({ id: id(1), manual: true });
    expect(s.state()).toMatchObject({ startsToday: 0 });
    expect(s.state().log[0]).toMatchObject({ kind: 'start', manual: true });
  });

  it('an edit switches it off; ids, count and project are checked', () => {
    const s = boot();
    add(s, 1);
    expect(s.state().items[0]!.nextAt).toBe(at('2026-12-10', '09:00'));
    add(s, 1, { time: '10:00' }, false);
    expect(s.state().items).toHaveLength(1);
    expect(s.state().items[0]).toMatchObject({ enabled: false, time: '10:00', nextAt: null });
    expect(() => s.command({ op: 'switch', id: id(7), on: true })).toThrow(/bulunamadı/);
    expect(() => s.command({ op: 'raise-cap', maxPerDay: 99 })).toThrow();
    project = 'unknown';
    expect(() => add(s, 2, { project: 'demo' })).toThrow(/kayıtlı/);
    project = 'ok';
    for (let n = 2; n <= 20; n++) add(s, n, {}, false);
    expect(() => add(s, 21)).toThrow(/en çok/);
    s.command({ op: 'remove', id: id(1) });
    expect(s.state().items).toHaveLength(19);
  });

  it('a damaged or lost file stops everything and is not overwritten', () => {
    const s = boot();
    add(s, 1);
    add(s, 2);
    now = at('2026-12-10', '09:00');

    // the log loses its lines under a running bridge
    s.tick();
    expect(started).toHaveLength(2);
    writeFileSync(logFile(), '');
    now = at('2026-12-11', '09:00');
    s.tick();
    expect(s.state().problem).toBe('log');
    expect(states.at(-1)!.problem).toBe('log');
    expect(started).toHaveLength(2);

    writeFileSync(logFile(), 'not json\n');
    for (const broken of [boot(), (unlinkSync(logFile()), boot())]) {
      broken.tick();
      expect(broken.state().problem).toBe('log');
      expect(() => broken.command({ op: 'run', id: id(1) })).toThrow(/durdu/);
    }
    writeFileSync(file(), '{"paused":false,"items":[{"prompt":"keep me"}]}');
    const bad = boot();
    bad.tick();
    expect(bad.state()).toMatchObject({ problem: 'schedules', items: [] });
    expect(() => bad.command({ op: 'pause', paused: true })).toThrow(/durdu/);
    expect(readFileSync(file(), 'utf8')).toContain('keep me');
    expect(started).toHaveLength(2);
    // a private file is not quoted on the console
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/keep me|not json/);
  });

  it('cannot write the log: no start', () => {
    const s = boot({ dir });
    add(s, 1);
    now = at('2026-12-10', '09:00');
    rmSync(dir, { recursive: true, force: true });
    s.tick();
    expect(started).toEqual([]);
    expect(s.state().problem).toBeDefined();
  });

  it('a last line cut off by a crash is repaired', () => {
    add(boot(), 1);
    appendFileSync(logFile(), '{"at":1,"id":"x","ki');
    now = at('2026-12-10', '09:00');
    const s = boot();
    s.tick();
    expect(s.state().problem).toBeUndefined();
    expect(started).toHaveLength(1);
    expect(boot().state().startsToday).toBe(1);
  });

  it('writes its files only from the first schedule on', () => {
    const s = boot();
    s.tick();
    expect(existsSync(file()) || existsSync(logFile())).toBe(false);
  });
});

describe('the morning summary (TASK-751)', () => {
  type End = Parameters<Parameters<MorningRunner['run']>[3]>[0];
  let runs: { turn: string; input: string; cap: number; logged: boolean }[] = [];
  let since: (number | undefined)[] = [];
  /** How the next run ends; undefined: not yet. */
  let end: End | undefined;
  let finish: ((e: End) => void) | undefined;
  let statuses: Record<string, End['status']> = {};
  let news = 'something';
  let m: MorningRunner;

  beforeEach(() => {
    runs = [];
    since = [];
    end = { status: 'done', costUsd: 0.02 };
    finish = undefined;
    statuses = {};
    news = 'something';
    m = {
      enabled: true,
      busy: () => false,
      input: (s) => (since.push(s), news),
      run(turn, input, cap, over) {
        const logged = readFileSync(logFile(), 'utf8').includes(turn);
        runs.push({ turn, input, cap, logged });
        if (startFails) throw new Error(startFails);
        statuses[turn] = end?.status ?? 'running';
        if (end) over(end);
        else finish = over;
      },
      status: (turn) => statuses[turn],
    };
  });
  const open = (p: Partial<SchedulerOptions> = {}): Scheduler => boot({ morning: m, ...p });
  const turnOn = (s: Scheduler, time = '08:30'): void =>
    s.command({ op: 'morning', on: true, time, capUsd: MORNING.capUsd }, true);
  const tickAt = (s: Scheduler, day: string, time: string): void => {
    now = at(day, time);
    s.tick();
  };
  const morning = (s: Scheduler) => s.state().morning!;

  it('is off until a page turns it on, with the time and the cost it was shown', () => {
    const s = open();
    expect(morning(s)).toEqual({
      enabled: false,
      time: MORNING.time,
      capUsd: MORNING.capUsd,
      nextAt: null,
    });
    for (const day of ['10', '11', '12']) tickAt(s, `2026-12-${day}`, '08:30');
    expect(existsSync(file())).toBe(false);
    const yes = { op: 'morning', on: true, time: '08:30', capUsd: MORNING.capUsd };
    expect(() => s.command(yes)).toThrow(MORNING.why.page);
    expect(() => s.command({ ...yes, capUsd: 5 }, true)).toThrow(MORNING.why.cap);
    expect(() => s.command({ ...yes, capUsd: undefined }, true)).toThrow(MORNING.why.cap);
    expect(() => s.command({ ...yes, time: '8' }, true)).toThrow(/SS:DD/);
    expect(() => s.command({ ...yes, on: 'yes' }, true)).toThrow();
    expect(morning(s).enabled).toBe(false);
    m.enabled = false;
    expect(() => turnOn(s)).toThrow(MORNING.why.chat);
    expect(morning(s)).toMatchObject({ enabled: false, why: 'chat' });
    expect(runs).toEqual([]);
    expect(boot().state().morning).toBeUndefined();
  });

  it('runs once a day, logged before the start; the next one looks at what came after it', () => {
    const s = open();
    turnOn(s);
    expect(morning(s).nextAt).toBe(at('2026-12-10', '08:30'));
    tickAt(s, '2026-12-10', '08:29');
    expect(runs).toEqual([]);
    tickAt(s, '2026-12-10', '08:31');
    now += 15_000;
    s.tick();
    turnOn(s); // the second page
    tickAt(s, '2026-12-10', '12:00');
    expect(runs).toEqual([
      { turn: expect.any(String), input: 'something', cap: MORNING.capUsd, logged: true },
    ]);
    expect(morning(s)).toMatchObject({
      enabled: true,
      last: { turn: runs[0]!.turn, at: at('2026-12-10', '08:31'), status: 'done', costUsd: 0.02 },
    });
    expect(s.state().startsToday).toBe(1);
    tickAt(s, '2026-12-11', '08:30');
    expect(runs).toHaveLength(2);
    expect(since).toEqual([undefined, at('2026-12-10', '08:31')]);
  });

  it('another time on the same day, off and on, a restart: still one', () => {
    const s = open();
    turnOn(s);
    tickAt(s, '2026-12-10', '08:30');
    s.command({ op: 'morning', on: false });
    turnOn(s, '10:00');
    expect(morning(s).nextAt).toBe(at('2026-12-11', '10:00'));
    tickAt(s, '2026-12-10', '10:00');
    expect(lastLog(s)).toBe('twice');
    const again = open();
    turnOn(again, '11:00');
    tickAt(again, '2026-12-10', '11:00');
    expect(runs).toHaveLength(1);
    expect(morning(again).last).toMatchObject({ status: 'done', costUsd: 0.02 });
  });

  it('nothing new: no run, no start that counts, asked again tomorrow', () => {
    const s = open();
    turnOn(s);
    news = '';
    tickAt(s, '2026-12-10', '08:30');
    news = 'late news';
    tickAt(s, '2026-12-10', '08:32');
    expect(runs).toEqual([]);
    expect(lastLog(s)).toBe('nothing');
    expect(s.state().startsToday).toBe(0);
    tickAt(s, '2026-12-11', '08:30');
    expect(runs).toHaveLength(1);
  });

  it('asleep, paused, cap full, busy, chat off, unreadable data: skipped and said', () => {
    const s = open();
    turnOn(s);
    tickAt(s, '2026-12-10', '08:36');
    expect(lastLog(s)).toBe('missed');
    s.command({ op: 'pause', paused: true });
    tickAt(s, '2026-12-11', '08:30');
    expect(lastLog(s)).toBe('paused');
    s.command({ op: 'pause', paused: false });
    const none = open({ cfg: { ...cfgOf(), maxPerDay: 0 } });
    tickAt(none, '2026-12-12', '08:30');
    expect(lastLog(none)).toBe('cap');
    const next = open();
    m.busy = () => true;
    tickAt(next, '2026-12-13', '08:30');
    expect(lastLog(next)).toBe('busy');
    m.busy = () => false;
    m.input = () => {
      throw new Error('Örnek Kahve');
    };
    tickAt(next, '2026-12-14', '08:30');
    expect(lastLog(next)).toBe('data');
    expect(next.state().problem).toBeUndefined();
    expect(readFileSync(logFile(), 'utf8')).not.toContain('Kahve');
    m.enabled = false;
    tickAt(next, '2026-12-15', '08:30');
    expect(lastLog(next)).toBe('chat');
    expect(runs).toEqual([]);
  });

  it('counts against the cap of all tasks together', () => {
    const s = open({ cfg: { ...cfgOf(), maxPerDay: 1 } });
    turnOn(s);
    add(s, 1, { time: '09:00' });
    tickAt(s, '2026-12-10', '08:30');
    tickAt(s, '2026-12-10', '09:00');
    expect(runs).toHaveLength(1);
    expect(started).toEqual([]);
    expect(lastLog(s)).toBe('cap');
  });

  it('a clock set back does not give the same days again, until the user turns it on anew', () => {
    const s = open();
    turnOn(s);
    tickAt(s, '2027-06-20', '08:30'); // the clock is wrong
    expect(runs).toHaveLength(1);
    for (const day of ['13', '14', '15']) {
      tickAt(s, `2026-12-${day}`, '08:30');
      expect(lastLog(s)).toBe('back');
    }
    tickAt(open(), '2026-12-16', '08:30');
    expect(runs).toHaveLength(1);
    now = at('2026-12-16', '12:00');
    const again = open();
    again.command({ op: 'morning', on: false });
    turnOn(again);
    tickAt(again, '2026-12-17', '08:30');
    expect(runs).toHaveLength(2);
    // a jump forward: the days in between are missed, not caught up
    tickAt(again, '2026-12-25', '08:31');
    expect(runs).toHaveLength(3);
    tickAt(again, '2026-12-20', '08:30');
    expect(runs).toHaveLength(3);
  });

  it('a failed run is not tried again that day, and covers its days the next time', () => {
    const s = open();
    turnOn(s);
    end = { status: 'error', costUsd: 0.01 };
    tickAt(s, '2026-12-10', '08:30');
    for (const t of ['08:31', '08:34', '09:00']) tickAt(s, '2026-12-10', t);
    turnOn(s, '09:30');
    tickAt(s, '2026-12-10', '09:30');
    expect(runs).toHaveLength(1);
    expect(morning(s).last).toMatchObject({ status: 'error', costUsd: 0.01 });
    tickAt(s, '2026-12-11', '09:30');
    expect(since).toEqual([undefined, undefined]);
  });

  it('three failures in a row switch it off, a refused start and a dead bridge among them', () => {
    const s = open();
    turnOn(s);
    end = { status: 'error' };
    tickAt(s, '2026-12-10', '08:30');
    startFails = 'disk';
    tickAt(s, '2026-12-11', '08:30');
    expect(s.state().log[0]).toMatchObject({ kind: 'fail', reason: 'disk' });
    expect(morning(s).last).toMatchObject({ status: 'error' });
    startFails = '';
    end = undefined; // the bridge dies in the middle
    tickAt(s, '2026-12-12', '08:30');
    expect(morning(s).last).toMatchObject({ status: 'running' });
    statuses[runs.at(-1)!.turn] = 'interrupted';
    const again = open();
    now += 60_000;
    again.tick();
    expect(morning(again)).toMatchObject({ enabled: false, failedOff: 3, nextAt: null });
    tickAt(again, '2026-12-13', '08:30');
    expect(runs).toHaveLength(3);
    turnOn(again);
    expect(morning(again).failedOff).toBeUndefined();
  });

  it('a run above the cap switches it off for good; a lower cap that was agreed to stays', () => {
    const s = open();
    turnOn(s);
    end = undefined;
    tickAt(s, '2026-12-10', '08:30');
    finish!({ status: 'done', costUsd: MORNING.capUsd + 0.0001 });
    expect(morning(s)).toMatchObject({ enabled: false, overCap: MORNING.capUsd + 0.0001 });
    expect(s.state().log[0]).toMatchObject({ kind: 'off', reason: 'cap' });
    const again = open();
    tickAt(again, '2026-12-11', '08:30');
    expect(runs).toHaveLength(1);

    turnOn(again);
    const old = JSON.parse(readFileSync(file(), 'utf8')) as { morning: { capUsd: number } };
    expect(old.morning).not.toHaveProperty('overCap');
    for (const [agreed, cap] of [
      [0.04, 0.04],
      [9, MORNING.capUsd],
    ] as const) {
      old.morning.capUsd = agreed;
      writeFileSync(file(), JSON.stringify(old));
      const n = runs.length;
      end = { status: 'done' };
      tickAt(open(), `2026-12-${12 + n}`, '08:30');
      expect(runs[n]!.cap).toBe(cap);
    }
  });

  it('its id is taken, it has no "run now", and a broken record stops everything', () => {
    const s = open();
    turnOn(s);
    add(s, 1, {}, false);
    expect(morning(s).enabled).toBe(true); // an edit of another task leaves it alone
    expect(() => add(s, 2, { id: MORNING.id })).toThrow(/kimliği/);
    for (const op of ['run', 'remove', 'switch'])
      expect(() => s.command({ op, id: MORNING.id, on: true }, true)).toThrow(/bulunamadı/);
    const good = JSON.parse(readFileSync(file(), 'utf8')) as { morning: object };
    for (const bad of [{ time: '25:00' }, { capUsd: '1' }, { enabledAt: null }, { from: null }]) {
      writeFileSync(file(), JSON.stringify({ ...good, morning: { ...good.morning, ...bad } }));
      const b = open();
      tickAt(b, '2026-12-10', '08:30');
      expect(b.state().problem).toBe('schedules');
    }
    expect(runs).toEqual([]);
  });
});

function cfgOf(): SchedulerOptions['cfg'] {
  return { enabled: true, maxPerDay: 3, graceMinutes: 5, maxFailures: 3 };
}
