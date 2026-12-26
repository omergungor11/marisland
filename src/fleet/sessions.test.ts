import { describe, expect, it } from 'vitest';
import { ADMIN } from '../content/fleet.ts';
import { pageOf, relTime } from './sessions.ts';

const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;
/** 2026-11-07 12:00 UTC = 15:00 at UTC+3. */
const NOW = Date.UTC(2026, 10, 7, 12);
const TZ = 180;

describe('pageOf', () => {
  it('pages of ADMIN.sessions.pageSize, or of the size asked for', () => {
    const n = ADMIN.sessions.pageSize;
    const rows = Array.from({ length: n * 2 + 5 }, (_, i) => i);
    expect(pageOf(rows, 1)).toEqual({ rows: rows.slice(0, n), more: n + 5 });
    expect(pageOf(rows, 2).more).toBe(5);
    expect(pageOf(rows, 3)).toEqual({ rows, more: 0 });
    expect(pageOf(rows, 0).rows).toHaveLength(n);
    expect(pageOf(rows, 1, 2)).toEqual({ rows: [0, 1], more: rows.length - 2 });
  });
});

describe('relTime (TASK-630)', () => {
  const r = (ago: number, tz = TZ): string => relTime(NOW - ago, NOW, tz);
  it('minutes, then the local clock with today / yesterday / weekday / date', () => {
    expect(r(20_000)).toBe('az önce');
    expect(r(3 * MIN)).toBe('3 dk önce');
    expect(r(59 * MIN)).toBe('59 dk önce');
    // NOW = Saturday 15:00 local
    expect(r(H + 40 * MIN)).toBe('bugün 13:20');
    expect(r(15 * H)).toBe('bugün 00:00');
    expect(r(15 * H + MIN)).toBe('dün 23:59');
    expect(r(D + 40 * MIN)).toBe('dün 14:20');
    expect(r(3 * D)).toBe('Çar 15:00');
    expect(r(6 * D)).toBe('Paz 15:00');
    expect(r(7 * D)).toBe('31 Eki');
    expect(r(400 * D)).toBe('3 Eki 2025');
    expect(r(H, 0)).toBe('bugün 11:00');
    expect(r(-5000)).toBe('az önce'); // clock skew: a start "in the future"
  });
});
