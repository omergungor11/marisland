import { describe, expect, it } from 'vitest';
import { findFolded, foldSearch } from './search-fold.ts';

describe('foldSearch', () => {
  it('reads I, İ, ı and i as one letter, decomposed İ too', () => {
    for (const s of ['İSTANBUL', 'ISTANBUL', 'istanbul', 'ıstanbul', 'İstanbul'])
      expect(foldSearch(s)).toBe('istanbul');
    expect(foldSearch('ŞĞÜÖÇ')).toBe('şğüöç');
  });
  it('gives the match in the original indexes', () => {
    expect(findFolded('Kapı İZNİ', 'izni')).toEqual([5, 9]);
    const t = 'a İz';
    const [from, to] = findFolded(t, 'iz')!;
    expect(t.slice(from, to)).toBe('İz');
    expect(findFolded('abc', 'x')).toBeNull();
    expect(findFolded('abc', '')).toBeNull();
  });
});
