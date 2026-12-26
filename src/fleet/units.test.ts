import { describe, expect, it } from 'vitest';
import { BRAND } from '../content/brand.ts';
import { ROUTE_RUN_WHY } from '../content/chat.ts';
import { FLEET_TERM } from '../content/fleet.ts';
import { MORNING } from '../content/morning.ts';
import { workText } from './report.ts';
import { formatDuration } from './rows.ts';

const MIN = 60_000;

describe('one format per unit (TASK-724)', () => {
  it('writes a long duration as the timeline does, never as a decimal of hours', () => {
    expect(workText(349 * MIN)).toBe('5 sa 49 dk');
    expect(workText(349 * MIN)).toBe(formatDuration(349 * MIN));
    expect(workText(30 * 60 * MIN)).toBe('30 sa');
    expect(workText(30_000)).toBe('<1 dk');
  });

  it('writes money with the sign in front and two decimals', () => {
    expect(FLEET_TERM.cost(0.31)).toBe('$0.31');
    expect(BRAND.cost(0.18)).toContain('$0.18');
    expect(BRAND.learnNote(1, 5)).toContain('$1.00');
    expect(ROUTE_RUN_WHY.cap(4)).toContain('($4.00)');
    expect(MORNING.cost(0.004)).toBe('$0.01’den az');
  });
});
