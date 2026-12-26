/**
 * Runs the schedules (TASK-733): keeps `schedules.json` and `schedule-log.jsonl` in the runs
 * directory (git-ignored: prompts are private), asks `schedule.ts` what is due on every tick, and
 * hands a start to the bridge's own start path. Exists only while the feature is switched on.
 *
 * It fails closed: a file it cannot read or write sets `problem`, and nothing starts by itself until
 * the bridge is restarted. A start is on disk before the session is created.
 */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { SCHEDULE } from '../src/content/schedule.ts';
import {
  draftTitle,
  isLive,
  type FleetIsland,
  type FleetSchedule,
  type FleetSession,
  type ScheduleLogEntry,
  type ScheduleProblem,
  type ScheduleState,
} from '../src/fleet/protocol.ts';
import type { ScheduleConfig } from './config.ts';
import {
  dayOf,
  decide,
  failuresInARow,
  nextDue,
  parseSchedule,
  parseScheduleFile,
  parseScheduleLog,
  startsOn,
  type Outcome,
  type ScheduleFile,
} from './schedule.ts';

export interface SchedulerOptions {
  dir: string;
  cfg: ScheduleConfig;
  now(): number;
  /** IANA zone of this machine. */
  tz(): string;
  sessions(): readonly FleetSession[];
  /** `known`: registered; `ok`: and its directory is there and writable. */
  project(id: string): 'unknown' | 'known' | 'ok';
  /** The bridge's start path; rejects when the session could not be created. */
  start(
    cmd: { island: FleetIsland; prompt: string; project?: string },
    mark: { sessionId: string; schedule: NonNullable<FleetSession['schedule']> },
  ): Promise<unknown>;
  publish(state: ScheduleState): void;
}

export interface Scheduler {
  state(): ScheduleState;
  /** A `schedule` command, not validated yet; throws with the message the panel shows. */
  command(v: Record<string, unknown>): void;
  tick(): void;
  start(): void;
  stop(): void;
}

/** What the panel gets while the feature is off: the files are not even read. */
export const offState = (cfg: ScheduleConfig): ScheduleState => ({
  enabled: false,
  maxPerDay: cfg.maxPerDay,
  graceMinutes: cfg.graceMinutes,
  maxFailures: cfg.maxFailures,
  paused: false,
  startsToday: 0,
  items: [],
  log: [],
});

export function createScheduler(o: SchedulerOptions): Scheduler {
  const file = join(o.dir, 'schedules.json');
  const logFile = join(o.dir, 'schedule-log.jsonl');
  let data: ScheduleFile = { paused: false, items: [] };
  let log: ScheduleLogEntry[] = [];
  let problem: ScheduleProblem | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let sent = '';
  /** Schedule id → session id of a start whose session is not in the index yet. */
  const starting = new Map<string, string>();

  const fail = (p: ScheduleProblem, e: unknown): void => {
    problem ??= p;
    // a parse error quotes the file, and that is private: only its kind is printed
    const why = p === 'internal' ? (e as Error).stack : (e as NodeJS.ErrnoException).code;
    console.error(`fleet schedule: stopped (${p})${why ? `: ${why}` : ''}`);
  };
  /** Runs `f`; on an error nothing starts by itself any more. */
  const guarded = (p: ScheduleProblem, f: () => void): boolean => {
    try {
      f();
      return true;
    } catch (e) {
      fail(p, e);
      return false;
    }
  };

  const replace = (path: string, text: string): void => {
    writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  };
  const saveData = (): boolean =>
    guarded('write', () => {
      // the log exists from the first schedule on: later its absence means that it was lost
      if (!existsSync(logFile)) {
        if (log.length) throw new Error('schedule-log.jsonl is gone');
        writeFileSync(logFile, '', { mode: 0o600 });
      }
      replace(file, `${JSON.stringify(data, null, 2)}\n`);
    });
  const readLog = (): void => {
    if (!existsSync(logFile)) {
      if (existsSync(file)) throw new Error('schedule-log.jsonl is gone');
      return;
    }
    const { entries, torn } = parseScheduleLog(readFileSync(logFile, 'utf8'));
    if (entries.length < log.length) throw new Error('schedule-log.jsonl lost lines');
    log = entries;
    if (torn) replace(logFile, entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
  };
  /** On disk (fsync) when this returns true. */
  const append = (e: ScheduleLogEntry): boolean =>
    guarded('write', () => {
      const fd = openSync(logFile, 'a', 0o600);
      try {
        const line = Buffer.from(`${JSON.stringify(e)}\n`);
        if (writeSync(fd, line) !== line.length) throw new Error('short write');
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      log.push(e);
    });
  const entry = (
    s: FleetSchedule,
    kind: ScheduleLogEntry['kind'],
    more: Partial<ScheduleLogEntry> = {},
  ): ScheduleLogEntry => ({
    at: o.now(),
    id: s.id,
    island: s.island,
    title: draftTitle(s.prompt),
    kind,
    ...more,
  });

  const outcome = (sessionId: string): Outcome => {
    if ([...starting.values()].includes(sessionId)) return 'none';
    const s = o.sessions().find((x) => x.id === sessionId);
    if (!s || s.status === 'error') return 'bad';
    return s.status === 'done' ? 'ok' : 'none';
  };
  const liveIds = (): Set<string> => {
    const live = new Set(starting.keys());
    for (const s of o.sessions()) if (s.schedule && isLive(s)) live.add(s.schedule.id);
    return live;
  };

  function state(): ScheduleState {
    const now = o.now();
    const tz = o.tz();
    return {
      ...offState(o.cfg),
      enabled: true,
      paused: data.paused,
      startsToday: startsOn(log, dayOf(now, tz), now),
      items: data.items.map((s) => ({ ...s, nextAt: nextDue(s, now, tz, log) })),
      log: log.slice(-SCHEDULE.logSent).reverse(),
      ...(problem ? { problem } : {}),
    };
  }
  const publish = (force = false): void => {
    const s = state();
    const key = JSON.stringify(s);
    if (key === sent && !force) return;
    sent = key;
    o.publish(s);
  };

  /** The entry is written first: a crash in between leaves a start that never ran, not a second one. */
  function launch(s: FleetSchedule, more: Partial<ScheduleLogEntry>): void {
    const sessionId = randomUUID();
    if (!append(entry(s, 'start', { ...more, sessionId }))) return;
    starting.set(s.id, sessionId);
    const manual = more.manual ? { manual: true as const } : {};
    void (async () => {
      try {
        await o.start(
          { island: s.island, prompt: s.prompt, ...(s.project ? { project: s.project } : {}) },
          { sessionId, schedule: { id: s.id, ...manual } },
        );
      } catch (e) {
        append(
          entry(s, 'fail', { sessionId, reason: (e as Error).message.slice(0, 200), ...manual }),
        );
      }
      starting.delete(s.id);
      publish();
    })();
  }

  /** Repeated failures switch a schedule off. */
  function switchOffFailing(): void {
    for (const s of data.items) {
      if (!s.enabled) continue;
      const n = failuresInARow(s, log, outcome);
      if (n < o.cfg.maxFailures) continue;
      const off: FleetSchedule = { ...s, enabled: false, failedOff: n };
      data = { ...data, items: data.items.map((x) => (x.id === s.id ? off : x)) };
      if (!saveData()) return;
      append(entry(s, 'off', { reason: String(n) }));
      console.warn(`fleet schedule: ${s.id} switched off after ${n} failed runs`);
    }
  }

  function tick(): void {
    if (!problem) {
      if (guarded('log', readLog)) guarded('internal', step);
      publish();
    }
  }
  function step(): void {
    switchOffFailing();
    if (problem) return;
    const due = decide({
      now: o.now(),
      tz: o.tz(),
      maxPerDay: o.cfg.maxPerDay,
      graceMinutes: o.cfg.graceMinutes,
      paused: data.paused,
      schedules: data.items,
      log,
      live: liveIds(),
      projectOk: (id) => o.project(id) === 'ok',
    });
    for (const d of due) {
      const at = { day: d.day, time: d.schedule.time, dueAt: d.dueAt };
      if (d.skip) append(entry(d.schedule, 'skip', { ...at, skip: d.skip }));
      else launch(d.schedule, at);
      if (problem) return;
    }
  }

  const find = (id: unknown): FleetSchedule => {
    const s = data.items.find((x) => x.id === id);
    if (!s) throw new Error('görev bulunamadı');
    return s;
  };
  const put = (items: FleetSchedule[], paused = data.paused): void => {
    data = { paused, items };
    if (!saveData()) throw new Error('kaydedilemedi: zamanlayıcı durdu');
  };

  function command(v: Record<string, unknown>): void {
    // stopped: nothing starts by itself, and a file that could not be read is not overwritten
    if (problem) throw new Error('zamanlayıcı durdu, bridge’i yeniden başlat');
    try {
      run(v);
    } catch (e) {
      publish();
      throw e;
    }
    publish(true);
  }
  function run(v: Record<string, unknown>): void {
    switch (v.op) {
      case 'save': {
        const input = parseSchedule(v.schedule);
        const old = data.items.find((x) => x.id === input.id);
        if (!old && data.items.length >= SCHEDULE.maxItems)
          throw new Error(`en çok ${SCHEDULE.maxItems} görev kaydedilebilir`);
        if (input.project !== undefined && o.project(input.project) === 'unknown')
          throw new Error('proje kayıtlı değil');
        // what the user agreed to has changed: off until it is switched on again
        const next: FleetSchedule = {
          ...input,
          enabled: false,
          createdAt: old?.createdAt ?? o.now(),
        };
        put(old ? data.items.map((x) => (x === old ? next : x)) : [...data.items, next]);
        break;
      }
      case 'switch': {
        const s = find(v.id);
        if (typeof v.on !== 'boolean') throw new Error('on gerekli');
        const { failedOff: _f, enabledAt: _e, ...rest } = s;
        const next: FleetSchedule = v.on
          ? { ...rest, enabled: true, enabledAt: s.enabled ? (s.enabledAt ?? o.now()) : o.now() }
          : { ...rest, enabled: false };
        put(data.items.map((x) => (x === s ? next : x)));
        break;
      }
      case 'remove': {
        const s = find(v.id);
        put(data.items.filter((x) => x !== s));
        break;
      }
      case 'pause':
        if (typeof v.paused !== 'boolean') throw new Error('paused gerekli');
        // what came due during the pause is decided under the pause, not started late
        if (!v.paused && data.paused) tick();
        put(data.items, v.paused);
        break;
      case 'run': {
        const s = find(v.id);
        if (liveIds().has(s.id)) throw new Error('önceki çalışması hâlâ sürüyor');
        launch(s, { manual: true });
        if (problem) throw new Error('kayıt yazılamadı, başlatılmadı');
        break;
      }
      default:
        throw new Error('bilinmeyen işlem');
    }
  }

  if (
    guarded('schedules', () => {
      if (existsSync(file)) data = parseScheduleFile(readFileSync(file, 'utf8'));
    })
  )
    guarded('log', readLog);

  return {
    state,
    command,
    tick,
    start() {
      if (timer) return;
      tick();
      timer = setInterval(tick, SCHEDULE.tickMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
