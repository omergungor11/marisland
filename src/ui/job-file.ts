import { JOBS } from '../content/session-view.ts';
import { fileTitle } from '../fleet/files.ts';
import type { KbTreeResponse } from '../fleet/kb.ts';
import type { BoardContext } from './board-context.ts';
import { createDocView } from './board-kb.ts';
import { put } from './dom.ts';

const P = JOBS.page;

/**
 * A file a job made (TASK-759), read in the job's place: the page of Dosyalar (`board-kb.ts`) under
 * the job's own way back. A link in it opens the next file; the way back leads through them.
 */
export interface JobFileView {
  el: HTMLElement;
  title: HTMLElement;
  /** `KbFile.path` of the one on screen, '' none. */
  readonly path: string;
  open(path: string): void;
  /** One file back; false: that was the first, the job comes up. */
  back(): boolean;
  close(): void;
  render(): void;
  dispose(): void;
}

export function createJobFile(
  o: BoardContext,
  hooks: {
    tree(): KbTreeResponse | null;
    /** Tells the page about a load, so a capture can wait for it. */
    track(p: Promise<unknown>): void;
    /** Another file is on screen. */
    changed(): void;
  },
): JobFileView {
  const el = document.createElement('div');
  el.className = 'mar-job mar-job-doc';
  el.hidden = true;
  el.innerHTML = `
    <button class="mar-job-back" type="button" data-act="back"></button>
    <h3 class="mar-job-title" tabindex="-1"></h3>
    <div class="mar-fl"></div>`;
  const [backBtn, title, host] = el.children as unknown as HTMLElement[];
  let stack: string[] = [];
  const doc = createDocView(o, {
    tree: hooks.tree,
    track: hooks.track,
    open: (path) => {
      show([...stack, path]);
      hooks.changed();
    },
  });
  host.append(doc.el);

  const nameOf = (path: string): string => {
    const f = hooks.tree()?.files.find((x) => x.path === path);
    return f ? fileTitle(f) : path.replace(/^.*[/:]/, '');
  };
  function show(to: string[]): void {
    stack = to;
    el.hidden = !to.length;
    el.scrollTop = 0;
    if (to.length) doc.show(to.at(-1)!);
  }
  return {
    el,
    title,
    get path() {
      return stack.at(-1) ?? '';
    },
    open: (path) => show([path]),
    back() {
      show(stack.slice(0, -1));
      return stack.length > 0;
    },
    close: () => show([]),
    render() {
      const path = stack.at(-1);
      if (path === undefined) return;
      const from = stack.at(-2);
      const to = from === undefined ? P.backToJob : nameOf(from);
      put(title, nameOf(path));
      put(backBtn, `‹ ${to}`);
      doc.render();
    },
    dispose() {
      doc.dispose();
      el.remove();
    },
  };
}
