import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOBS } from '../content/session-view.ts';
import { createSure } from './sure.ts';

describe('the two presses of "Durdur" (TASK-724)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops nothing at the first press, and only what that press was on at the second', () => {
    const sure = createSure(() => {});
    expect(sure.press('a')).toBe(false);
    expect(sure.id).toBe('a');
    expect(sure.press('b')).toBe(false);
    expect(sure.press('b')).toBe(true);
    expect(sure.id).toBe('');
  });

  it('falls back by itself and says which one did, not after "Vazgeç"', () => {
    const lapsed = vi.fn();
    const sure = createSure(lapsed);
    sure.press('a');
    sure.clear();
    vi.advanceTimersByTime(JOBS.sureMs);
    expect(lapsed).not.toHaveBeenCalled();
    sure.press('a');
    vi.advanceTimersByTime(JOBS.sureMs);
    expect(lapsed).toHaveBeenCalledWith('a');
    expect(sure.press('a')).toBe(false);
  });
});
