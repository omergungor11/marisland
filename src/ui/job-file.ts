import { JOBS } from '../content/session-view.ts';
import type { KbDoc } from '../fleet/protocol.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc, renderMd } from './md.ts';

const P = JOBS.page;

/** A file a job made (TASK-759), read in the job's place; the way back leads to the job. */
export interface JobFileView {
  el: HTMLElement;
  title: HTMLElement;
  /** `KbFile.path`, '' none. */
  readonly path: string;
  open(path: string, name: string): void;
  close(): void;
  dispose(): void;
}

export function createJobFile(
  o: Pick<BoardContext, 'kb' | 'active'>,
  /** Tells the page about a load, so a capture can wait for it. */
  track: (p: Promise<unknown>) => void,
): JobFileView {
  const el = document.createElement('div');
  el.className = 'mar-job mar-job-doc';
  el.hidden = true;
  el.innerHTML = `
    <button class="mar-job-back" type="button" data-act="back" aria-label="${esc(P.backToJob)}">‹ ${esc(P.backToJob)}</button>
    <h3 class="mar-job-title" tabindex="-1"></h3>
    <p class="mar-jquiet"></p>
    <div class="mar-md"></div>`;
  const title = el.querySelector('h3') as HTMLElement;
  const where = el.querySelector('p') as HTMLElement;
  const body = el.querySelector('.mar-md') as HTMLElement;
  let path = '';

  const say = (text: string): void => setHtml(body, `<p role="status">${esc(text)}</p>`);
  const show = (d: KbDoc): void => {
    put(title, d.file.title);
    setHtml(
      body,
      d.file.path.endsWith('.json')
        ? `<pre><code>${esc(d.text)}</code></pre>`
        : renderMd(d.text) || `<p>${esc(P.fileEmpty)}</p>`,
    );
    // the text's opening title repeats the page's
    const h1 = body.querySelector<HTMLElement>(':scope>h1:first-child');
    if (h1?.textContent?.trim() === d.file.title.trim()) h1.remove();
  };
  return {
    el,
    title,
    get path() {
      return path;
    },
    open(to, name) {
      path = to;
      el.hidden = false;
      el.scrollTop = 0;
      put(title, name);
      put(where, to.replace(/^island:/, ''));
      say(P.fileLoading);
      if (!o.kb) return say(P.fileFailed);
      track(
        o.kb.doc(to).then(
          (d) => {
            if (path !== to) return;
            if (d) show(d);
            else say(P.fileGone);
          },
          () => {
            if (path === to) say(P.fileFailed);
          },
        ),
      );
    },
    close() {
      path = '';
      el.hidden = true;
      setHtml(body, '');
    },
    dispose() {
      el.remove();
    },
  };
}
