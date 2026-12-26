/**
 * `?fleet=mock` scheduled tasks (TASK-733): sample schedules and log around two sessions the mock
 * already has, and the panel's commands answered offline. Nothing ever becomes due here. No clock:
 * times are offsets from the `now` passed in.
 */
import { SCHEDULE } from '../content/schedule.ts';
import {
  draftTitle,
  type FleetSchedule,
  type ScheduleCommand,
  type ScheduleLogEntry,
  type ScheduleState,
} from './protocol.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const mid = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const EVERY = [0, 1, 2, 3, 4, 5, 6];

/** Mock session id → the schedule that started it. */
export const SCHEDULE_MOCK_SESSIONS: Readonly<Record<string, string>> = {
  'mock-qa-cast3': mid(1),
  'mock-coding-cast0': mid(3),
};

type Item = ScheduleState['items'][number];

/** Offsets fit the capture clock (Saturday 15:00 local): the sessions above began 11:30 and 13:00. */
function sample(now: number): { items: Item[]; log: ScheduleLogEntry[] } {
  const items: Item[] = [
    {
      id: mid(1),
      island: 'qa',
      project: 'marisland',
      prompt:
        'Gece çekimlerinde kontrast turu at. Okunmayan yazıları ve kaybolan ikonları ekran adıyla listele.',
      time: '11:30',
      days: EVERY,
      enabled: true,
      enabledAt: now - 9 * DAY,
      createdAt: now - 9 * DAY,
      nextAt: now - 210 * MIN + DAY,
    },
    {
      id: mid(2),
      island: 'research',
      project: 'piton-studios',
      prompt: 'Rakip ajansların yeni blog yazılarını tara, öne çıkan beş konuyu özetle.',
      time: '09:00',
      days: [1, 2, 3, 4, 5],
      enabled: true,
      enabledAt: now - 5 * DAY,
      createdAt: now - 5 * DAY,
      nextAt: now - 6 * 60 * MIN + 2 * DAY,
    },
    {
      id: mid(3),
      island: 'coding',
      project: 'marisland',
      prompt: 'Zoom kademesi geçişinde titreme var mı bak, varsa nedenini bul.',
      time: '13:00',
      days: EVERY,
      enabled: false,
      failedOff: 3,
      createdAt: now - 4 * DAY,
      nextAt: null,
    },
    {
      id: mid(4),
      island: 'hq',
      prompt: 'Haftanın raporlarını oku, gelecek hafta için üç öncelik öner.',
      time: '18:30',
      days: [0],
      enabled: false,
      createdAt: now - DAY,
      nextAt: null,
    },
  ];
  const line = (
    k: number,
    agoMin: number,
    more: Partial<ScheduleLogEntry> & Pick<ScheduleLogEntry, 'kind'>,
  ): ScheduleLogEntry => {
    const s = items[k]!;
    return {
      at: now - agoMin * MIN,
      id: s.id,
      island: s.island,
      title: draftTitle(s.prompt),
      ...(more.kind === 'skip' || more.kind === 'start' ? { dueAt: now - agoMin * MIN } : {}),
      ...more,
    };
  };
  const D = DAY / MIN;
  return {
    items,
    log: [
      line(2, 118, { kind: 'off', reason: '3' }),
      line(2, 120, { kind: 'start', sessionId: 'mock-coding-cast0' }),
      line(0, 210, { kind: 'start', sessionId: 'mock-qa-cast3' }),
      line(1, D + 360, { kind: 'skip', skip: 'missed' }),
      line(0, D + 210, { kind: 'skip', skip: 'live' }),
      line(1, 2 * D + 360, { kind: 'skip', skip: 'cap' }),
    ],
  };
}

export interface ScheduleMock {
  state(): ScheduleState;
  /** The refusal, or undefined when it was done. `run` starts a mock session and returns its id. */
  command(c: ScheduleCommand, at: number, run: (s: FleetSchedule) => string): string | undefined;
}

export function createScheduleMock(now: number): ScheduleMock {
  let { items, log } = sample(now);
  let paused = false;
  return {
    state: () => ({
      enabled: true,
      maxPerDay: SCHEDULE.maxPerDay,
      graceMinutes: SCHEDULE.graceMinutes,
      maxFailures: SCHEDULE.maxFailures,
      paused,
      startsToday: 2,
      items: [...items],
      log: [...log],
    }),
    command(c, at, run) {
      if (c.op === 'pause') {
        paused = c.paused;
        return undefined;
      }
      if (c.op === 'save') {
        const old = items.find((s) => s.id === c.schedule.id);
        const next: Item = {
          ...c.schedule,
          enabled: false,
          createdAt: old?.createdAt ?? at,
          nextAt: null,
        };
        items = old ? items.map((s) => (s === old ? next : s)) : [...items, next];
        return undefined;
      }
      const s = items.find((x) => x.id === c.id);
      if (!s) return 'görev bulunamadı';
      if (c.op === 'remove') items = items.filter((x) => x !== s);
      else if (c.op === 'switch') {
        const { failedOff: _f, ...rest } = s;
        const next: Item = { ...rest, enabled: c.on, nextAt: c.on ? at + DAY : null };
        items = items.map((x) => (x === s ? next : x));
      } else
        log = [
          {
            at,
            id: s.id,
            island: s.island,
            title: draftTitle(s.prompt),
            kind: 'start',
            manual: true,
            sessionId: run(s),
          },
          ...log,
        ];
      return undefined;
    },
  };
}
