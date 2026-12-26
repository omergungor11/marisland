/**
 * What the Zamanlanmış view says (TASK-733): pure, no DOM, no clock; `now` and the time zone come
 * in. The decisions themselves are the bridge's (`server/schedule.ts`).
 */
import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { MORNING as M } from '../content/morning.ts';
import { SCHEDULE as S } from '../content/schedule.ts';
import { WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import {
  isLive,
  type FleetIsland,
  type FleetSession,
  type MorningState,
  type ScheduleLogEntry,
  type ScheduleState,
} from './protocol.ts';
import { workState } from './state.ts';
import { dayStart, windowTotals } from './stats.ts';

const DAY = 86_400_000;
const AGO = ADMIN.sessions.ago;
type Item = ScheduleState['items'][number];

/** "Her gün", "Hafta içi", "Pzt, Çar". */
export function daysText(days: readonly number[]): string {
  const key = [...days].sort((a, b) => a - b).join('');
  if (key === '0123456') return S.days.every;
  if (key === '12345') return S.days.weekdays;
  if (key === '06') return S.days.weekend;
  return S.days.order
    .filter((d) => days.includes(d))
    .map((d) => AGO.weekdays[d])
    .join(', ');
}

/** `tzAt`: minutes east of UTC at an instant (a clock change may lie before the next run). */
export function nextText(
  s: Pick<Item, 'enabled' | 'nextAt' | 'time'>,
  paused: boolean,
  now: number,
  tzAt: (t: number) => number,
): string {
  if (!s.enabled) return S.nextOff;
  if (paused) return S.nextPaused;
  if (s.nextAt === null) return S.nextNone;
  const local = (t: number): number => t + tzAt(t) * 60_000;
  const days = Math.round((dayStart(local(s.nextAt), 0) - dayStart(local(now), 0)) / DAY);
  const d = new Date(local(s.nextAt));
  const day =
    days <= 0
      ? AGO.today
      : days === 1
        ? S.tomorrow
        : days < 7
          ? AGO.weekdays[d.getUTCDay()]
          : `${d.getUTCDate()} ${AGO.months[d.getUTCMonth()]}`;
  return `${day} ${s.time}`;
}

/** "9:05", "9.05", "0905" → "09:05"; null: not a time. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1]!.padStart(2, '0')}:${m[2]}`;
}

export interface PastCost {
  known: number;
  total: number;
  max: number;
  unknown: number;
}

/**
 * Recorded cost of the island's finished panel sessions (D-213: a cost that is not known, in whole
 * or in part, is counted and never taken as $0; terminal sessions have none and are left out).
 */
export function pastCost(
  sessions: Iterable<FleetSession>,
  island: FleetIsland,
  now: number,
): PastCost {
  const c: PastCost = { known: 0, total: 0, max: 0, unknown: 0 };
  const w = { from: now - S.costDays * DAY, to: now + 1 };
  for (const s of sessions) {
    if (s.island !== island || s.source === 'terminal' || isLive(s)) continue;
    const t = windowTotals([s], w, now);
    if (!t.sessions) continue;
    if (t.costUsd === null || t.costUnknown) c.unknown++;
    else {
      c.known++;
      c.total += t.costUsd;
      c.max = Math.max(c.max, t.costUsd);
    }
  }
  return c;
}

export function costText(c: PastCost, island: FleetIsland): string {
  const name = THEMES[island].displayName;
  const usd = FLEET_TERM.cost;
  const first = c.known
    ? S.cost.known(name, S.costDays, c.known, usd(c.total), usd(c.total / c.known), usd(c.max))
    : S.cost.none(name, S.costDays);
  return c.unknown ? `${first} ${S.cost.unknown(c.unknown)}` : first;
}

/** What became of a log entry. `session`: the one it started, when the store has it. */
export function logText(e: ScheduleLogEntry, session: FleetSession | undefined): string {
  if (e.kind === 'skip') return S.log.skipped(e.skip ? S.skip[e.skip] : '?');
  if (e.kind === 'fail') return S.log.failed(e.reason ?? '?');
  if (e.kind === 'off') return S.offNotice(Number(e.reason) || 0);
  const how = e.manual ? S.log.manual : S.log.auto;
  return `${how} → ${session ? WORK_STATE.label[workState(session, 0)] : S.log.noSession}`;
}

/* ---- the morning summary (TASK-751) ---- */

/** "yazıldı · $0.02"; its last run, whatever became of it. */
export function morningRun(l: NonNullable<MorningState['last']>): string {
  if (l.status === undefined) return M.costUnknown;
  if (l.status === 'running') return M.status.running;
  const cost = l.costUsd === undefined ? M.costUnknown : M.cost(l.costUsd);
  return `${M.status[l.status]} · ${cost}`;
}

/** Why the bridge switched it off; '' = it did not. */
export function morningOff(m: MorningState): string {
  if (m.overCap !== undefined) return M.off.cap(m.overCap, m.capUsd);
  return m.failedOff !== undefined ? M.off.failed(m.failedOff) : '';
}

/** A line of the log that is the summary's; its starts are turns, no sessions. */
export function morningLog(e: ScheduleLogEntry, m: MorningState | undefined): string {
  if (e.kind === 'off' && e.reason === 'cap') return M.offLog;
  if (e.kind !== 'start') return logText(e, undefined);
  const last = m?.last?.turn === e.sessionId ? m?.last : undefined;
  return last?.status ? `${S.log.auto} → ${morningRun(last)}` : S.log.auto;
}

/** A schedule the bridge switched off, or a stopped scheduler: the tab shows a mark. */
export const needsLook = (s: ScheduleState | undefined): boolean =>
  !!s &&
  (s.problem !== undefined ||
    s.items.some((x) => x.failedOff !== undefined) ||
    (s.morning !== undefined && morningOff(s.morning) !== ''));
