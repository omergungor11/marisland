import { describe, expect, it } from 'vitest';
import { MORNING } from '../content/morning.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState } from './client.ts';
import type { FleetSession, ScheduleLogEntry } from './protocol.ts';
import {
  costText,
  daysText,
  logText,
  morningLog,
  morningOff,
  morningRun,
  needsLook,
  nextText,
  parseTime,
  pastCost,
} from './schedule-view.ts';

const NOW = Date.UTC(2026, 11, 25, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ses = (p: Partial<FleetSession>): FleetSession => ({
  id: 'a',
  island: 'coding',
  agent: 'default',
  title: 't',
  status: 'done',
  startedAt: NOW - 2 * HOUR,
  updatedAt: NOW - HOUR,
  endedAt: NOW - HOUR,
  turns: 1,
  requestId: 'r',
  cwd: '',
  ...p,
});

describe('schedule texts', () => {
  it('days', () => {
    expect(daysText([0, 1, 2, 3, 4, 5, 6])).toBe('Her gün');
    expect(daysText([1, 2, 3, 4, 5])).toBe('Hafta içi');
    expect(daysText([0, 6])).toBe('Hafta sonu');
    expect(daysText([0, 1, 3])).toBe('Pzt, Çar, Paz');
  });

  it('next run, over a clock change too', () => {
    const tz = (): number => 180;
    const on = { enabled: true, time: '09:00' };
    const text = (nextAt: number | null): string => nextText({ ...on, nextAt }, false, NOW, tz);
    expect(text(NOW + HOUR)).toBe('bugün 09:00');
    expect(text(NOW + 18 * HOUR)).toBe('yarın 09:00');
    expect(text(NOW + 3 * DAY)).toBe('Pzt 09:00');
    expect(text(NOW + 7 * DAY)).toBe('1 Oca 09:00');
    expect(text(null)).toBe('yok');
    expect(nextText({ ...on, nextAt: NOW }, true, NOW, tz)).toBe('duraklatıldı');
    expect(nextText({ ...on, enabled: false, nextAt: null }, false, NOW, tz)).toBe('kapalı');
    // 23:30 UTC is still today before the change (+0) and tomorrow after it (+60)
    const late = Date.UTC(2026, 2, 29, 23, 30);
    const change = (t: number): number => (t < Date.UTC(2026, 2, 29, 1) ? 0 : 60);
    expect(nextText({ ...on, nextAt: late }, false, Date.UTC(2026, 2, 29, 0, 30), change)).toBe(
      'yarın 09:00',
    );
  });

  it('reads a typed time', () => {
    expect(['9:05', '09:05', '9.05', '0905', ' 23:59 '].map(parseTime)).toEqual([
      '09:05',
      '09:05',
      '09:05',
      '09:05',
      '23:59',
    ]);
    expect(['24:00', '9:60', '9', 'x', '', '09:00:00'].map(parseTime)).toEqual(Array(6).fill(null));
  });

  it('past cost: known only, the unknown counted, never $0', () => {
    const run = { from: NOW - 2 * HOUR, to: NOW - HOUR };
    const c = pastCost(
      [
        ses({ costUsd: 0.4 }),
        ses({ runs: [{ ...run, costUsd: 0.2 }] }),
        ses({ runs: [{ ...run, costUsd: 0.2 }, run] }),
        ses({}),
        ses({ costUsd: 9, status: 'running' }),
        ses({ costUsd: 9, island: 'qa' }),
        ses({ source: 'terminal' }),
        ses({ costUsd: 9, startedAt: NOW - 40 * DAY, updatedAt: 0, endedAt: NOW - 39 * DAY }),
      ],
      'coding',
      NOW,
    );
    expect(c).toMatchObject({ known: 2, unknown: 2, max: 0.4 });
    expect(c.total).toBeCloseTo(0.6);
    expect(costText(c, 'coding')).toMatch(/2 panel session.*0[.,]60.*0[.,]30.*0[.,]40.*2 session/);
    const none = costText(pastCost([ses({})], 'coding', NOW), 'coding');
    expect(none).toMatch(/bilinmiyor/);
    expect(none).not.toContain('$');
  });

  it('log lines', () => {
    const e = { at: NOW, id: 'x', island: 'coding', title: 't' } as const;
    const line = (p: Partial<ScheduleLogEntry>, s?: FleetSession): string =>
      logText({ ...e, kind: 'start', ...p }, s);
    expect(line({}, ses({}))).toBe('kendiliğinden başladı → bitti');
    expect(line({ manual: true })).toBe('elle başlatıldı → session kaydı yok');
    expect(line({ kind: 'skip', skip: 'cap' })).toContain('sınırı doldu');
    expect(line({ kind: 'fail', reason: 'x' })).toBe('başlatılamadı: x');
    expect(line({ kind: 'off', reason: '3' })).toContain('3 çalışma');
  });
});

describe('the morning summary (TASK-751)', () => {
  const m = { enabled: true, time: '08:30', capUsd: 0.1, nextAt: null };

  it('its last run: how it ended and what it cost, never an unknown cost as nothing', () => {
    const last = { turn: 't', at: NOW };
    expect(morningRun({ ...last, status: 'done', costUsd: 0.021 })).toBe('yazıldı · $0.02');
    expect(morningRun({ ...last, status: 'done', costUsd: 0.0012 })).toBe('yazıldı · $0.01’den az');
    expect(morningRun({ ...last, status: 'interrupted' })).toBe(
      'yarıda kaldı · maliyeti bilinmiyor',
    );
    expect(morningRun({ ...last, status: 'running' })).toBe('yazılıyor');
    expect(morningRun(last)).toBe('maliyeti bilinmiyor');
  });

  it('switched off by the bridge: says why, and the tab shows a mark', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
    const s = { ...c.schedules!, items: [] };
    c.dispose();
    expect(needsLook({ ...s, morning: m })).toBe(false);
    expect(needsLook({ ...s, morning: { ...m, failedOff: 3 } })).toBe(true);
    expect(morningOff({ ...m, failedOff: 3 })).toContain('3 çalışma');
    expect(morningOff({ ...m, overCap: 0.14 })).toMatch(/\$0\.14.*\$0\.10/);
  });

  it('log lines: a start is no session; a day without news is told', () => {
    const e = { at: NOW, id: MORNING.id, island: 'hq', title: MORNING.title } as const;
    const last = { turn: 't', at: NOW, status: 'done' as const, costUsd: 0.02 };
    const start = { ...e, kind: 'start' as const, sessionId: 't' };
    expect(morningLog(start, { ...m, last })).toBe('kendiliğinden başladı → yazıldı · $0.02');
    expect(morningLog({ ...start, sessionId: 'old' }, { ...m, last })).toBe(
      'kendiliğinden başladı',
    );
    expect(morningLog({ ...e, kind: 'skip', skip: 'nothing' }, m)).toMatch(/atlandı.*harcama yok/);
    expect(morningLog({ ...e, kind: 'off', reason: 'cap' }, m)).toBe(MORNING.offLog);
  });

  it('mock: on with a last run; off and on again; its conversation is unread until it is read', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
    expect(c.schedules!.morning).toMatchObject({ enabled: true, last: { status: 'done' } });
    c.send({ type: 'schedule', op: 'morning', on: false });
    expect(c.schedules!.morning).toMatchObject({ enabled: false, nextAt: null });
    c.send({ type: 'schedule', op: 'morning', on: true, time: '07:15', capUsd: 0.1 });
    expect(c.schedules!.morning).toMatchObject({ enabled: true, time: '07:15' });
    const chat = () => c.chat!.chats.find((x) => x.id === MORNING.id)!;
    expect(chat()).toMatchObject({ title: MORNING.title, unread: true });
    expect(chat().brand).toBeUndefined();
    const at = chat().updatedAt;
    c.send({ type: 'chat', op: 'read', id: MORNING.id });
    expect(chat().unread).toBeUndefined();
    expect(chat().updatedAt).toBe(at);
    c.dispose();
  });
});

describe('store and mock', () => {
  it('snapshot and event carry the state; an older bridge leaves it unset', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
    const s = c.schedules!;
    expect(s.items.length).toBeGreaterThan(0);
    expect(needsLook(s)).toBe(true);
    // every session the mock's log names exists and is marked
    for (const e of s.log)
      if (e.sessionId && e.id !== MORNING.id)
        expect(c.sessions.get(e.sessionId)?.schedule?.id).toBe(e.id);
    c.send({ type: 'schedule', op: 'pause', paused: true });
    expect(c.schedules!.paused).toBe(true);
    c.send({ type: 'schedule', op: 'run', id: s.items[1]!.id });
    const run = c.schedules!.log[0]!;
    expect(run).toMatchObject({ kind: 'start', manual: true });
    expect(c.sessions.get(run.sessionId!)?.schedule).toEqual({ id: run.id, manual: true });
    c.send({ type: 'schedule', op: 'remove', id: 'nope' });
    expect(c.refusals.get('schedule')?.n).toBe(1);
    c.dispose();

    const st = emptyFleetState();
    const bridge = { version: 1, root: '', startedAt: 0 };
    applyFleetEvent(st, { type: 'snapshot', bridge, sessions: [], requests: [], gates: [] });
    expect(st.schedules).toBeUndefined();
    expect(needsLook(st.schedules)).toBe(false);
  });
});
