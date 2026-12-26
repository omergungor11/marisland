import { describe, expect, it } from 'vitest';
import { tabStep } from './rows.ts';

describe('arrow keys on a tab row (TASK-724)', () => {
  it('walks with left and right, round the ends, and jumps with Home and End', () => {
    expect(tabStep('ArrowRight', 0, 6)).toBe(1);
    expect(tabStep('ArrowRight', 5, 6)).toBe(0);
    expect(tabStep('ArrowLeft', 0, 6)).toBe(5);
    expect(tabStep('Home', 4, 6)).toBe(0);
    expect(tabStep('End', 1, 6)).toBe(5);
    expect(tabStep('ArrowDown', 1, 6)).toBeNull();
  });
});
