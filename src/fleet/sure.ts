/**
 * The two presses of "Durdur" (D-229), shared by the board, the strip and the session view: the first
 * arms one thing, the second on the same one counts, and the question falls back by itself.
 */
import { JOBS } from '../content/session-view.ts';

export interface Sure {
  /** What the first press was on ('' nothing). */
  readonly id: string;
  /** True: the second press, do it. */
  press(id: string): boolean;
  /** "Vazgeç", Esc, or what was armed is gone. */
  clear(): void;
}

export function createSure(lapsed: (id: string) => void): Sure {
  let armed = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  const set = (id: string): void => {
    armed = id;
    if (timer) clearTimeout(timer);
    timer = id
      ? setTimeout(() => {
          armed = '';
          lapsed(id);
        }, JOBS.sureMs)
      : null;
  };
  return {
    get id() {
      return armed;
    },
    press(id) {
      const second = armed === id;
      set(second ? '' : id);
      return second;
    },
    clear: () => set(''),
  };
}
