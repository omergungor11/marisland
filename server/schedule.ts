/**
 * When a schedule may start a session (TASK-733). Pure: no fs, no process, no clock; `now`, the time
 * zone, the schedules, the log and the live sessions come in, decisions go out. Every start spends
 * the user's quota with nobody watching, so whatever is unclear is a skip.
 *
 * A due time is a local calendar day + `HH:MM`, and gets exactly one decision, which the log
 * remembers. Clock changes: a time that the day does not have (spring) is skipped, a time it has
 * twice (autumn) counts at its first occurrence only.
 */
import { MORNING } from '../src/content/morning.ts';
import { SCHEDULE } from '../src/content/schedule.ts';
import type {
  ChatTurnStatus,
  FleetSchedule,
  ScheduleInput,
  ScheduleLogEntry,
  ScheduleSkip,
} from '../src/fleet/protocol.ts';
import { THEME_IDS } from '../src/world/types.ts';

const MIN = 60_000;
const DAY = 86_400_000;

/* ---------------------------------------------------------------- local time */

const formats = new Map<string, Intl.DateTimeFormat>();
function formatOf(tz: string): Intl.DateTimeFormat {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(tz, f);
  }
  return f;
}

/** The wall clock at `t` in `tz`, written as if it were UTC. */
function wall(t: number, tz: string): number {
  const p: Record<string, number> = {};
  for (const x of formatOf(tz).formatToParts(t)) p[x.type] = Number(x.value);
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second);
}

/** Local calendar day at `t`: `YYYY-MM-DD`. */
export const dayOf = (t: number, tz: string): string =>
  new Date(wall(t, tz)).toISOString().slice(0, 10);

const utcOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number): string =>
  new Date(utcOf(day) + n * DAY).toISOString().slice(0, 10);
/** 0 = Sunday. */
export const weekdayOf = (day: string): number => new Date(utcOf(day)).getUTCDay();

/**
 * The instant of `HH:MM` on a local day: its first occurrence. `exists` false: the clock jumped over
 * it that day (`at` is then where it would have been without the jump).
 */
export function dueOn(day: string, time: string, tz: string): { at: number; exists: boolean } {
  const [h, m] = time.split(':').map(Number);
  const want = utcOf(day) + (h! * 60 + m!) * MIN;
  const offset = (t: number): number => wall(t, tz) - t;
  // the offsets on both sides of any change near that day
  const before = want - offset(want - DAY);
  const after = want - offset(want + DAY);
  for (const at of [Math.min(before, after), Math.max(before, after)])
    if (wall(at, tz) === want) return { at, exists: true };
  return { at: before, exists: false };
}

/* ---------------------------------------------------------------- log */

const autoStart = (e: ScheduleLogEntry): boolean => e.kind === 'start' && !e.manual;

/**
 * Automatic starts that count against `day`'s cap. A start from the near future (the clock was set
 * back) counts too: the same hours must not give a second allowance.
 */
export const startsOn = (log: readonly ScheduleLogEntry[], day: string, now: number): number =>
  log.filter((e) => autoStart(e) && (e.day === day || (e.at > now && e.at - now <= DAY))).length;

export type Outcome = 'ok' | 'bad' | 'none';

/**
 * Failed runs in a row, newest first, since the schedule was switched on. `outcome` of a run still
 * at work, or stopped by the user, is `none`: it says nothing.
 */
export function failuresInARow(
  s: FleetSchedule,
  log: readonly ScheduleLogEntry[],
  outcome: (sessionId: string) => Outcome,
): number {
  let n = 0;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!;
    if (e.id !== s.id || e.kind !== 'start') continue;
    if (s.enabledAt === undefined || e.at < s.enabledAt) break;
    const o = outcome(e.sessionId ?? '');
    if (o === 'ok') break;
    if (o === 'bad') n++;
  }
  return n;
}

/* ---------------------------------------------------------------- decisions */

export interface DecideInput {
  now: number;
  /** IANA zone of the bridge machine. */
  tz: string;
  maxPerDay: number;
  graceMinutes: number;
  paused: boolean;
  schedules: readonly FleetSchedule[];
  /** Whole log, oldest first. */
  log: readonly ScheduleLogEntry[];
  /** Schedules with a session that has not ended. */
  live: ReadonlySet<string>;
  /** The project is registered and its directory is there and writable. */
  projectOk(id: string): boolean;
  /** TASK-751: one more reason not to start, asked last, when nothing else speaks against it. */
  refuse?(s: FleetSchedule): ScheduleSkip | undefined;
}

export interface Decision {
  schedule: FleetSchedule;
  day: string;
  dueAt: number;
  /** Unset: start it. */
  skip?: ScheduleSkip;
}

/** One decision for every due time that has passed and has none in the log yet, oldest first. */
export function decide(i: DecideInput): Decision[] {
  const today = dayOf(i.now, i.tz);
  const due: (Decision & { exists: boolean })[] = [];
  for (const s of i.schedules) {
    if (!s.enabled || s.enabledAt === undefined) continue;
    for (let back = SCHEDULE.lookbackDays; back >= 0; back--) {
      const day = addDays(today, -back);
      if (!s.days.includes(weekdayOf(day))) continue;
      const { at, exists } = dueOn(day, s.time, i.tz);
      // switched on (or edited) after that moment: it was never this schedule's turn
      if (at > i.now || at <= s.enabledAt) continue;
      if (i.log.some((e) => e.id === s.id && !e.manual && e.day === day && e.time === s.time))
        continue;
      due.push({ schedule: s, day, dueAt: at, exists });
    }
  }
  due.sort(
    (a, b) =>
      a.dueAt - b.dueAt ||
      a.schedule.createdAt - b.schedule.createdAt ||
      (a.schedule.id < b.schedule.id ? -1 : 1),
  );

  /** Given out in this very call: they count like logged ones. */
  const given: Decision[] = [];
  const reason = (d: (typeof due)[number]): ScheduleSkip | undefined => {
    const s = d.schedule;
    if (!d.exists) return 'clock';
    if (!(i.now - d.dueAt <= i.graceMinutes * MIN)) return 'missed';
    if (i.paused) return 'paused';
    if (
      i.log.some((e) => autoStart(e) && e.id === s.id && e.day === d.day) ||
      given.some((g) => g.schedule.id === s.id)
    )
      return 'twice';
    if (i.live.has(s.id)) return 'live';
    if (s.project !== undefined && !i.projectOk(s.project)) return 'project';
    const used = startsOn(i.log, d.day, i.now) + given.filter((g) => g.day === d.day).length;
    if (!(used < i.maxPerDay)) return 'cap';
    return i.refuse?.(s);
  };
  return due.map((d) => {
    const skip = reason(d);
    const out: Decision = { schedule: d.schedule, day: d.day, dueAt: d.dueAt };
    if (skip) return { ...out, skip };
    given.push(out);
    return out;
  });
}

/** The next moment a switched-on schedule is due (null: switched off). */
export function nextDue(
  s: FleetSchedule,
  now: number,
  tz: string,
  log: readonly ScheduleLogEntry[],
): number | null {
  if (!s.enabled || s.enabledAt === undefined) return null;
  const today = dayOf(now, tz);
  // two weeks: a weekly time can fall into the hour a clock change drops
  for (let k = 0; k <= 14; k++) {
    const day = addDays(today, k);
    if (!s.days.includes(weekdayOf(day))) continue;
    const { at, exists } = dueOn(day, s.time, tz);
    if (!exists || at <= now || at <= s.enabledAt) continue;
    if (log.some((e) => autoStart(e) && e.id === s.id && e.day === day)) continue;
    return at;
  }
  return null;
}

/* ---------------------------------------------------------------- input */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = (v: unknown): v is string => typeof v === 'string' && TIME.test(v);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Copies the known fields of a `save`; throws with the message the panel shows. */
export function parseSchedule(v: unknown): ScheduleInput {
  if (!isObj(v)) throw new Error('görev bir nesne olmalı');
  if (typeof v.id !== 'string' || !UUID.test(v.id) || v.id === MORNING.id)
    throw new Error('görev kimliği geçersiz');
  const island = THEME_IDS.find((t) => t === v.island);
  if (!island) throw new Error('ada geçersiz');
  if (
    v.project !== undefined &&
    (typeof v.project !== 'string' || !/^[a-z0-9-]{1,60}$/.test(v.project))
  )
    throw new Error('proje geçersiz');
  const prompt = typeof v.prompt === 'string' ? v.prompt.trim() : '';
  if (!prompt) throw new Error('prompt boş olamaz');
  if (prompt.length > SCHEDULE.promptMax)
    throw new Error(`prompt en çok ${SCHEDULE.promptMax} karakter olabilir`);
  // the prompt is an argument of `claude`: it must not read as one of its flags
  if (prompt.startsWith('-')) throw new Error('prompt "-" ile başlayamaz');
  if (prompt.includes('\0')) throw new Error('prompt geçersiz karakter içeriyor');
  if (!isTime(v.time)) throw new Error('saat SS:DD olmalı');
  const days = v.days;
  if (
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7 ||
    !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  )
    throw new Error('en az bir gün seçilmeli');
  return {
    id: v.id,
    island,
    ...(typeof v.project === 'string' ? { project: v.project } : {}),
    prompt,
    time: v.time,
    days: [...new Set(days as number[])].sort((a, b) => a - b),
  };
}

/** The morning summary in `schedules.json` (TASK-751); absent until it is turned on once. */
export interface MorningTask {
  time: string;
  enabled: boolean;
  enabledAt?: number;
  createdAt: number;
  /** What the user agreed to; a higher `MORNING.capUsd` of a later version waits for a new yes. */
  capUsd: number;
  /** Log lines there were when it was turned on: a start after them that lies in the future blocks. */
  from: number;
  failedOff?: number;
  overCap?: number;
  /** Until when the last finished summary looked. */
  upTo?: number;
  /** Kept here, so that the cost outlives the conversation. */
  last?: { turn: string; status: ChatTurnStatus; costUsd?: number };
}

export interface ScheduleFile {
  paused: boolean;
  items: FleetSchedule[];
  morning?: MorningTask;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isMaybeNum = (x: unknown): boolean => x === undefined || isNum(x);

function parseMorning(v: unknown): MorningTask {
  if (
    !isObj(v) ||
    !isTime(v.time) ||
    typeof v.enabled !== 'boolean' ||
    ![v.createdAt, v.capUsd, v.from].every(isNum) ||
    ![v.enabledAt, v.failedOff, v.overCap, v.upTo].every(isMaybeNum) ||
    (v.enabled && !isNum(v.enabledAt)) ||
    !(v.last === undefined || (isObj(v.last) && typeof v.last.turn === 'string'))
  )
    throw new Error('schedules.json: unexpected shape');
  return v as unknown as MorningTask;
}

/** Strict: throws on anything unexpected, so a damaged file starts nothing. */
export function parseScheduleFile(text: string): ScheduleFile {
  const o: unknown = JSON.parse(text);
  if (!isObj(o) || typeof o.paused !== 'boolean' || !Array.isArray(o.items))
    throw new Error('schedules.json: unexpected shape');
  const items = o.items.map((v: unknown): FleetSchedule => {
    const input = parseSchedule(v);
    const s = v as Record<string, unknown>;
    const time = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);
    if (typeof s.enabled !== 'boolean' || !time(s.createdAt))
      throw new Error('schedules.json: unexpected shape');
    if (s.enabled && !time(s.enabledAt)) throw new Error('schedules.json: enabledAt is missing');
    return {
      ...input,
      enabled: s.enabled,
      ...(time(s.enabledAt) ? { enabledAt: s.enabledAt as number } : {}),
      createdAt: s.createdAt as number,
      ...(time(s.failedOff) ? { failedOff: s.failedOff as number } : {}),
    };
  });
  if (new Set(items.map((s) => s.id)).size !== items.length)
    throw new Error('schedules.json: duplicate id');
  return {
    paused: o.paused,
    items,
    ...(o.morning !== undefined ? { morning: parseMorning(o.morning) } : {}),
  };
}

const KINDS: readonly unknown[] = ['start', 'skip', 'fail', 'off'];

/**
 * Strict too: the daily cap is counted from here. Only a last line without its newline is dropped:
 * its write was cut off, and a start is written before anything runs.
 */
export function parseScheduleLog(text: string): { entries: ScheduleLogEntry[]; torn: boolean } {
  const lines = text.split('\n');
  const torn = lines.pop() !== '';
  const entries = lines.map((l): ScheduleLogEntry => {
    const o: unknown = JSON.parse(l);
    if (
      !isObj(o) ||
      typeof o.at !== 'number' ||
      typeof o.id !== 'string' ||
      !KINDS.includes(o.kind) ||
      (o.kind === 'start' && o.manual !== true && typeof o.day !== 'string')
    )
      throw new Error('schedule-log.jsonl: unexpected line');
    return o as unknown as ScheduleLogEntry;
  });
  return { entries, torn };
}
