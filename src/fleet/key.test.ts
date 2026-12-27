import { describe, expect, it } from 'vitest';
import { createFleetKey, type KeyPage } from './key.ts';

const page = (hash: string, store = new Map<string, string>()): KeyPage & { urls: string[] } => {
  const urls: string[] = [];
  return {
    urls,
    location: { hash, pathname: '/marisland/', search: '?bridge=5177' },
    history: { state: null, replaceState: (_s, _t, u) => void urls.push(String(u)) },
    sessionStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    },
  };
};

describe('the key of the bridge in the tab (TASK-752)', () => {
  it('leaves the address at once, the rest of it stays, and a reload still has it', () => {
    const store = new Map<string, string>();
    const p = page('#fleet=ab_C-9', store);
    const k = createFleetKey(p);
    expect(k.take()).toBe(true);
    expect(p.urls).toEqual(['/marisland/?bridge=5177']);
    expect(k.get()).toBe('ab_C-9');
    const again = createFleetKey(page('', store));
    expect(again.take()).toBe(false);
    expect(again.get()).toBe('ab_C-9');
  });
  it('a newer link in the same tab replaces it', () => {
    const p = page('#fleet=eski');
    const k = createFleetKey(p);
    k.take();
    p.location.hash = '#fleet=yeni';
    expect(k.take()).toBe(true);
    expect(k.get()).toBe('yeni');
  });
  it('touches no other fragment, and an empty key is none', () => {
    for (const hash of ['', '#', '#x', '#fleet', '#xfleet=a']) {
      const p = page(hash);
      expect(createFleetKey(p).take()).toBe(false);
      expect(p.urls).toEqual([]);
    }
    const p = page('#fleet=');
    expect(createFleetKey(p).take()).toBe(false);
    expect(p.urls).toHaveLength(1);
  });
  it('works as long as the page when the storage is refused', () => {
    const p = page('#fleet=abc');
    Object.defineProperty(p, 'sessionStorage', {
      get: () => {
        throw new Error('refused');
      },
    });
    const k = createFleetKey(p);
    expect(k.get()).toBe('');
    k.take();
    expect(k.get()).toBe('abc');
  });
});
