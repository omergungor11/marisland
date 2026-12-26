/**
 * TASK-745: pinned and archived jobs. Ids only, kept in this browser, bounded (`JOB_MARKS`), and an id
 * whose job is gone is dropped. The newest mark stands last; past the bound the oldest goes.
 */
import { JOB_MARKS } from '../content/session-view.ts';
import type { Job } from './jobs.ts';

export interface Marks {
  pins: readonly string[];
  archive: readonly string[];
}

export const NO_MARKS: Marks = { pins: [], archive: [] };

const ids = (v: unknown, max: number): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 200))].slice(
        -max,
      )
    : [];

export function parseMarks(text: string | null | undefined): Marks {
  try {
    const o = JSON.parse(text ?? '') as Partial<Record<keyof Marks, unknown>> | null;
    return { pins: ids(o?.pins, JOB_MARKS.pins), archive: ids(o?.archive, JOB_MARKS.archive) };
  } catch {
    return NO_MARKS;
  }
}

/** Sets or clears one mark. Archiving a job unpins it. */
export function setMark(m: Marks, kind: keyof Marks, id: string, on: boolean): Marks {
  const without = (list: readonly string[]): string[] => list.filter((x) => x !== id);
  const next = {
    ...m,
    [kind]: on ? ids([...without(m[kind]), id], JOB_MARKS[kind]) : without(m[kind]),
  };
  return kind === 'archive' && on ? { ...next, pins: without(next.pins) } : next;
}

/**
 * Drops what is gone, and the archive mark of a job that runs or waits again. The same object when
 * nothing changed. No jobs at all says nothing (a bridge that has just lost its records).
 */
export function pruneMarks(m: Marks, jobs: readonly Job[]): Marks {
  if (!jobs.length) return m;
  const by = new Map(jobs.map((j) => [j.id, j]));
  const pins = m.pins.filter((id) => by.has(id));
  const archive = m.archive.filter((id) => by.get(id)?.column === 'done');
  return pins.length === m.pins.length && archive.length === m.archive.length
    ? m
    : { pins, archive };
}

type Box = Pick<Storage, 'getItem' | 'setItem'>;

/** `box` null (capture, private mode): kept in memory only. */
export function createMarkStore(box: Box | null, mode: string) {
  const key = `${JOB_MARKS.key}${mode}`;
  const read = (): Marks | null => {
    try {
      return box ? parseMarks(box.getItem(key)) : null;
    } catch {
      return null;
    }
  };
  let marks = NO_MARKS;
  return {
    /** Read again each time: another tab of this browser may have written. */
    get: (): Marks => (marks = read() ?? marks),
    put(next: Marks): void {
      marks = next;
      try {
        box?.setItem(key, JSON.stringify(next));
      } catch {
        // full or refused: the marks last as long as the page
      }
    },
  };
}
