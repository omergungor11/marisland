import { runSteps, type Steps } from './steps.ts';

/**
 * Ownership of disposable resources (CLAUDE.md rule 5). Everything seed-derived
 * registers in the `world` scope and is freed on regen; renderer-lifetime things
 * live in `app`.
 */
export interface Disposable {
  dispose(): void;
}

export class Scope {
  readonly name: string;
  private items: Disposable[] = [];
  private disposed = false;

  constructor(name: string) {
    this.name = name;
  }

  add<T extends Disposable>(item: T): T {
    if (this.disposed) throw new Error(`Scope "${this.name}" is disposed`);
    this.items.push(item);
    return item;
  }

  /** Register an arbitrary cleanup callback. */
  defer(fn: () => void): void {
    this.add({ dispose: fn });
  }

  get size(): number {
    return this.items.length;
  }

  /** Dispose everything in reverse order; the scope stays usable afterwards. */
  dispose(): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      try {
        this.items[i].dispose();
      } catch (e) {
        console.error(`dispose failed in scope "${this.name}"`, e);
      }
    }
    this.items.length = 0;
  }

  /**
   * Dispose everything except the items `keep` selects, in reverse order; the kept items move
   * to the returned scope (dispose it later). Regen keeps the old world's materials alive until
   * the new world has compiled, so programs with the same key are reused instead of relinked.
   */
  disposeExcept(keep: (item: Disposable) => boolean, name = `${this.name}-kept`): Scope {
    const kept = new Scope(name);
    runSteps(this.disposeSteps(keep, kept));
    return kept;
  }

  /**
   * `disposeExcept` into `kept`, a few items per step. A `dispose()` in between frees what is left
   * (kept or not) and ends the steps.
   */
  *disposeSteps(keep: (item: Disposable) => boolean, kept: Scope): Steps<void> {
    for (let n = 1; this.items.length > 0; n++) {
      const it = this.items.pop()!;
      if (keep(it)) kept.items.unshift(it);
      else {
        try {
          it.dispose();
        } catch (e) {
          console.error(`dispose failed in scope "${this.name}"`, e);
        }
      }
      if (n % 8 === 0) yield;
    }
  }

  /** Dispose and seal. */
  destroy(): void {
    this.dispose();
    this.disposed = true;
  }
}
