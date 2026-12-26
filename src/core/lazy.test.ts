import { describe, expect, it } from 'vitest';
import { ChunkError, lazyModule } from './lazy.ts';

const URL_ = 'https://x.test/marisland/assets/fleet-ui-Ab_1-c.js';

describe('lazyModule', () => {
  it('shares one load', async () => {
    let n = 0;
    const get = lazyModule('a', () => Promise.resolve(++n));
    expect(await Promise.all([get(), get()])).toEqual([1, 1]);
    expect(await get()).toBe(1);
  });

  it('tries again after a failure, under a new URL when the error names the chunk', async () => {
    const urls: string[] = [];
    let first = 0;
    const get = lazyModule<string>(
      'fleet-ui',
      () => {
        first++;
        return Promise.reject(
          new TypeError(`Failed to fetch dynamically imported module: ${URL_}`),
        );
      },
      (url) => {
        urls.push(url);
        return urls.length < 2
          ? Promise.reject(new TypeError('still offline'))
          : Promise.resolve('ok');
      },
    );
    await expect(get()).rejects.toBeInstanceOf(ChunkError);
    await expect(get()).rejects.toBeInstanceOf(ChunkError);
    expect(await get()).toBe('ok');
    expect(first).toBe(1);
    expect(urls).toEqual([`${URL_}?retry=1`, `${URL_}?retry=2`]);
  });

  it('repeats the plain load when the error names no URL or another file', async () => {
    let n = 0;
    const get = lazyModule<number>('generate', () => {
      n++;
      return n < 3
        ? Promise.reject(new Error(n === 1 ? 'Importing a module script failed.' : URL_))
        : Promise.resolve(n);
    });
    await expect(get()).rejects.toThrow('generate');
    await expect(get()).rejects.toThrow('generate');
    expect(await get()).toBe(3);
  });
});
