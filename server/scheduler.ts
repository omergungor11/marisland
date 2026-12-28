/**
 * Runs the schedules (TASK-733): keeps `schedules.json` and `schedule-log.jsonl` in the runs
 * directory (git-ignored: prompts are private), asks `schedule.ts` what is due on every tick, and
 * hands a start to the bridge's own start path. Exists only while the feature is switched on.
 *
 * The morning summary (TASK-751) is one more task here: same clock, same decision, same log, same cap.
 * It differs in what a start is (a turn of a conversation instead of an island session) and in a few
 * more reasons not to start (`refuse`).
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
import { MORNING } from '../src/content/morning.ts';
import { PROGRAM } from '../src/content/program.ts';
import { SCHEDULE } from '../src/content/schedule.ts';
import {
  draftTitle,
  isLive,
  type ChatTurn,
  type ChatTurnStatus,
  type FleetIsland,
  type FleetSchedule,
  type FleetSession,
  type MorningState,
  type ScheduleLogEntry,
  type ScheduleProblem,
  type ScheduleSkip,
  type ScheduleState,
} from '../src/fleet/protocol.ts';
import type { ScheduleConfig } from './config.ts';
import {
  dayOf,
  decide,
  failuresInARow,
  isTime,
  nextDue,
  parseSchedule,
  parseScheduleFile,
  parseScheduleLog,
  startsOn,
  type MorningTask,
  type Outcome,
  type ScheduleFile,
} from './schedule.ts';

/** What the scheduler needs of the conversations for the morning summary (TASK-751). */
export interface MorningRunner {
  /** `FLEET_CHAT`. */
  enabled: boolean;
  /** Its conversation is answering, or as many answers as are allowed are on their way. */
  busy(): boolean;
  /** What the model gets: everything new since then (unset: the first one). '' = nothing is new. */
  input(since: number | undefined): string;
  /** Starts the one process; throws when it does not. `over` is not called when the bridge goes down. */
  run(
    turn: ChatTurn['id'],
    input: string,
    capUsd: number,
    over: (end: { status: ChatTurnStatus; costUsd?: number }) => void,
  ): void;
  /** Undefined: there is no such turn (any more). */
  status(turn: ChatTurn['id']): ChatTurnStatus | undefined;
}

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
  morning?: MorningRunner;
}

export interface Scheduler {
  state(): ScheduleState;
  /** A `schedule` command, not validated yet; throws with the message the panel shows. */
  command(v: Record<string, unknown>, page?: boolean): void;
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

  /** The summary as the task it is for `schedule.ts`. */
  const morningTask = (): FleetSchedule | undefined =>
    data.morning && {
      id: MORNING.id,
      island: 'hq',
      prompt: MORNING.title,
      days: SCHEDULE.days.order.slice(),
      time: data.morning.time,
      enabled: data.morning.enabled,
      enabledAt: data.morning.enabledAt,
      createdAt: data.morning.createdAt,
    };
  const tasks = (): FleetSchedule[] => [...data.items, ...[morningTask() ?? []].flat()];
  /** How a turn of the summary ended, as far as anybody knows. */
  const turnStatus = (turn: string): ChatTurnStatus | undefined =>
    data.morning?.last?.turn === turn
      ? data.morning.last.status
      : log.some((e) => e.kind === 'fail' && e.sessionId === turn)
        ? 'error'
        : o.morning?.status(turn);
  const turnOutcome = (turn: string): Outcome => {
    const s = turnStatus(turn);
    if (s === 'done') return 'ok';
    return s === 'error' || s === 'interrupted' ? 'bad' : 'none';
  };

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
      ...(o.morning ? { morning: morningState(o.morning, now, tz) } : {}),
      ...(problem ? { problem } : {}),
    };
  }
  function morningState(r: MorningRunner, now: number, tz: string): MorningState {
    const m = data.morning;
    const task = morningTask();
    const start = log.filter((e) => e.id === MORNING.id && e.kind === 'start').at(-1);
    const turn = start?.sessionId ?? '';
    const status = turnStatus(turn);
    const cost = m?.last?.turn === turn ? m.last.costUsd : undefined;
    return {
      enabled: m?.enabled ?? false,
      time: m?.time ?? MORNING.time,
      capUsd: m?.enabled ? capOf(m) : MORNING.capUsd,
      nextAt: task ? nextDue(task, now, tz, log) : null,
      ...(r.enabled ? {} : { why: 'chat' as const }),
      ...(m?.failedOff !== undefined ? { failedOff: m.failedOff } : {}),
      ...(m?.overCap !== undefined ? { overCap: m.overCap } : {}),
      ...(start
        ? {
            last: {
              turn,
              at: start.at,
              ...(status ? { status } : {}),
              ...(cost !== undefined ? { costUsd: cost } : {}),
            },
          }
        : {}),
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

  /** Never above what the user agreed to, nor above what this version allows. */
  const capOf = (m: MorningTask): number => Math.min(m.capUsd, MORNING.capUsd);
  /** What the next summary would be about; filled by `refuse`, used by the start right after it. */
  let morningInput = '';
  function refuse(s: FleetSchedule): ScheduleSkip | undefined {
    const m = data.morning;
    if (s.id !== MORNING.id || !m) return undefined;
    if (!o.morning?.enabled) return 'chat';
    const now = o.now();
    // the clock was set back past a run: the days until then have had theirs
    if (log.some((e, i) => i >= m.from && e.id === s.id && e.kind === 'start' && e.at > now))
      return 'back';
    if (o.morning.busy()) return 'busy';
    try {
      morningInput = o.morning.input(m.upTo);
    } catch {
      return 'data'; // the message may quote a private file
    }
    return morningInput ? undefined : 'nothing';
  }
  /** As `launch`: the entry is on disk before the process exists. */
  function launchMorning(s: FleetSchedule, at: Partial<ScheduleLogEntry>): void {
    const turn = randomUUID();
    const upTo = o.now();
    if (!append(entry(s, 'start', { ...at, sessionId: turn }))) return;
    const cap = capOf(data.morning!);
    try {
      o.morning!.run(turn, morningInput, cap, ({ status, costUsd }) => {
        if (problem || !data.morning) return;
        const over = costUsd !== undefined && costUsd > cap;
        data = {
          ...data,
          morning: {
            ...data.morning,
            last: { turn, status, ...(costUsd !== undefined ? { costUsd } : {}) },
            ...(status === 'done' ? { upTo } : {}),
            ...(over ? { enabled: false, overCap: costUsd } : {}),
          },
        };
        if (saveData() && over) append(entry(s, 'off', { reason: 'cap' }));
        publish();
      });
    } catch (e) {
      append(entry(s, 'fail', { sessionId: turn, reason: (e as Error).message.slice(0, 200) }));
    }
  }

  /** Repeated failures switch a schedule off. */
  function switchOffFailing(): void {
    for (const s of tasks()) {
      if (!s.enabled) continue;
      const mine = s.id === MORNING.id;
      const n = failuresInARow(s, log, mine ? turnOutcome : outcome);
      if (n < o.cfg.maxFailures) continue;
      const off: FleetSchedule = { ...s, enabled: false, failedOff: n };
      data = mine
        ? { ...data, morning: { ...data.morning!, enabled: false, failedOff: n } }
        : { ...data, items: data.items.map((x) => (x.id === s.id ? off : x)) };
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
      schedules: tasks(),
      log,
      live: liveIds(),
      projectOk: (id) => o.project(id) === 'ok',
      refuse,
    });
    for (const d of due) {
      const at = { day: d.day, time: d.schedule.time, dueAt: d.dueAt };
      if (d.skip) append(entry(d.schedule, 'skip', { ...at, skip: d.skip }));
      else if (d.schedule.id === MORNING.id) launchMorning(d.schedule, at);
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
    save({ ...data, paused, items });
  };
  const save = (next: ScheduleFile): void => {
    data = next;
    if (!saveData()) throw new Error('kaydedilemedi: zamanlayıcı durdu');
  };
  /** The user's yes covers a run a day, at this time, up to this cost; anything else asks again. */
  function switchMorning(v: Record<string, unknown>, page: boolean): void {
    const old = data.morning;
    if (typeof v.on !== 'boolean') throw new Error('on gerekli');
    if (!v.on) {
      if (!old) return;
      const { failedOff: _f, overCap: _o, enabledAt: _e, ...rest } = old;
      return save({ ...data, morning: { ...rest, enabled: false } });
    }
    if (!page) throw new Error(MORNING.why.page);
    if (!o.morning?.enabled) throw new Error(MORNING.why.chat);
    if (!isTime(v.time)) throw new Error('saat SS:DD olmalı');
    if (v.capUsd !== MORNING.capUsd) throw new Error(MORNING.why.cap);
    // a second page that says the same changes nothing
    if (old?.enabled && old.time === v.time && old.capUsd === v.capUsd) return;
    const now = o.now();
    save({
      ...data,
      morning: {
        time: v.time,
        enabled: true,
        enabledAt: now,
        createdAt: old?.createdAt ?? now,
        capUsd: v.capUsd,
        from: log.length,
        ...(old?.upTo !== undefined ? { upTo: old.upTo } : {}),
        ...(old?.last ? { last: old.last } : {}),
      },
    });
  }

  function command(v: Record<string, unknown>, page = false): void {
    // stopped: nothing starts by itself, and a file that could not be read is not overwritten
    if (problem) throw new Error(`zamanlayıcı durdu, ${PROGRAM.restart}`);
    try {
      run(v, page);
    } catch (e) {
      publish();
      throw e;
    }
    publish(true);
  }
  function run(v: Record<string, unknown>, page: boolean): void {
    switch (v.op) {
      case 'morning':
        return switchMorning(v, page);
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
