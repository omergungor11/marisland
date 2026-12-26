/** Lists of the panel: pages and start times. Pure, tested without a DOM. */
import { ADMIN } from '../content/fleet.ts';
import { dayStart } from './stats.ts';

const S = ADMIN.sessions;
const DAY = 86_400_000;

/** The first `pages` pages of `rows` and how many are left. */
export function pageOf<T>(
  rows: readonly T[],
  pages: number,
  size: number = S.pageSize,
): { rows: T[]; more: number } {
  const n = Math.max(1, pages) * size;
  return { rows: rows.slice(0, n), more: Math.max(0, rows.length - n) };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** "14:20" at a local offset (minutes east of UTC). */
export function clockTime(at: number, tzMin: number): string {
  const d = new Date(at + tzMin * 60_000);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/**
 * Relative Turkish start time (`ADMIN.sessions.ago`): "az önce", "3 dk önce", "bugün 14:20",
 * "dün 14:20", "Pzt 14:20" within the week, else "12 Eki" ("12 Eki 2025" in another year).
 */
export function relTime(at: number, now: number, tzMin: number): string {
  const A = S.ago;
  const ago = now - at;
  if (ago < A.justNowS * 1000) return A.justNow;
  if (ago < A.minutesUpTo * 60_000) return A.minutes(Math.floor(ago / 60_000));
  const local = new Date(at + tzMin * 60_000);
  const hm = clockTime(at, tzMin);
  const days = Math.round((dayStart(now, tzMin) - dayStart(at, tzMin)) / DAY);
  if (days <= 0) return `${A.today} ${hm}`;
  if (days === 1) return `${A.yesterday} ${hm}`;
  if (days < S.weekDays) return `${A.weekdays[local.getUTCDay()]} ${hm}`;
  const dm = `${local.getUTCDate()} ${A.months[local.getUTCMonth()]}`;
  const year = local.getUTCFullYear();
  return year === new Date(now + tzMin * 60_000).getUTCFullYear() ? dm : `${dm} ${year}`;
}
