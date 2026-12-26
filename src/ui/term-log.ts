/**
 * Output of the strip's terminal (TASK-746): rows of one height (`fleet/term.ts`), of which only
 * the ones near the view are in the DOM. Scrolling follows the feed as the session view does
 * (`follow.ts`); scrolled up, the row at the top stays where it is. Every text goes in as text.
 */
import { DOCK_TERM as D } from '../content/dock-term.ts';
import { SESSION_VIEW as V } from '../content/session-view.ts';
import { unreadCount, type LogBlock } from '../fleet/log.ts';
import { syncKeyed } from '../fleet/rows.ts';
import { windowOf, type TermRow } from '../fleet/term.ts';
import { put } from './dom.ts';
import { createFollow } from './follow.ts';

export interface TermLog {
  el: HTMLElement;
  body: HTMLElement;
  /** Characters a row holds at this width. */
  cols(): number;
  /** Another session: the rows and the scroll start over. */
  reset(): void;
  /** `blocks`: what the rows were made of (for the count of new lines). */
  set(rows: readonly TermRow[], blocks: readonly LogBlock[]): void;
  dispose(): void;
}

export function createTermLog(onResize: () => void): TermLog {
  const el = document.createElement('div');
  el.className = 'mar-term-out';
  el.innerHTML = `
    <div class="mar-term-body" tabindex="0" role="log" aria-live="off" aria-label="${D.label}">
      <span class="mar-term-probe" aria-hidden="true">0000000000</span>
      <div class="mar-term-space"></div>
    </div>
    <button class="mar-term-pill" type="button" hidden></button>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const body = q<HTMLElement>('.mar-term-body');
  const probe = q<HTMLElement>('.mar-term-probe');
  const space = q<HTMLElement>('.mar-term-space');
  const pill = q<HTMLButtonElement>('.mar-term-pill');

  let rows: readonly TermRow[] = [];
  let blocks: readonly LogBlock[] = [];
  const nodes = new Map<string, HTMLElement>();
  let order: string[] = [];
  const follow = createFollow(body, D.stickPx);
  let read = -1;
  /** A box that goes off screen loses its place. */
  let top = 0;
  let width = 0;

  const lastSeq = (): number => blocks.at(-1)?.last ?? -1;
  const syncPill = (): void => {
    const show = !follow.on && body.clientHeight > 0;
    pill.hidden = !show;
    if (!show) return;
    const n = unreadCount(blocks, read);
    put(pill, `↓ ${n ? V.log.unread(n) : V.log.toEnd}`);
    pill.classList.toggle('mar-term-new', n > 0);
  };
  const draw = (): void => {
    const [from, to] = windowOf(rows.length, body.scrollTop, body.clientHeight);
    const at = new Map<string, number>();
    for (let i = from; i < to; i++) at.set(rows[i].id, i);
    order = syncKeyed(nodes, order, [...at.keys()], {
      make: () => {
        const n = document.createElement('div');
        n.append(document.createElement('i'), document.createElement('span'));
        return n;
      },
      insert: (n, ref) => space.insertBefore(n, ref),
      drop: (n) => n.remove(),
    });
    for (const [id, i] of at) {
      const n = nodes.get(id) as HTMLElement;
      const r = rows[i];
      const y = `${i * D.rowPx}px`;
      if (n.style.top !== y) n.style.top = y;
      const cls = `mar-term-row mar-term-${r.kind}`;
      if (n.className !== cls) n.className = cls;
      put(n.firstChild as HTMLElement, r.mark);
      put(n.lastChild as HTMLElement, r.text);
    }
  };

  const onScroll = (): void => {
    if (!body.clientHeight) return;
    top = body.scrollTop;
    if (follow.scrolled() && follow.on) read = lastSeq();
    draw();
    syncPill();
  };
  const onPill = (): void => {
    follow.on = true;
    read = lastSeq();
    follow.pin();
    draw();
    syncPill();
    // the pill goes away with the click: the keyboard stays in the output
    body.focus({ preventScroll: true });
  };
  /** The camera listens to these on the window. */
  const onKey = (e: KeyboardEvent): void => {
    if (/^(Arrow|Page|Home|End)/.test(e.key)) e.stopPropagation();
  };
  // the strip changed its size or came back on screen
  const sizes = new ResizeObserver(() => {
    if (!body.clientHeight) return;
    if (follow.on) follow.pin();
    else body.scrollTop = top;
    draw();
    syncPill();
    if (body.clientWidth !== width) {
      width = body.clientWidth;
      onResize();
    }
  });
  sizes.observe(body);
  body.addEventListener('scroll', onScroll, { passive: true });
  body.addEventListener('keydown', onKey);
  pill.addEventListener('click', onPill);

  return {
    el,
    body,
    cols() {
      const ch = probe.getBoundingClientRect().width / probe.textContent.length;
      const room = space.clientWidth - 3 * ch;
      if (!ch || room <= 0) return D.cols.unmeasured;
      return Math.max(D.cols.min, Math.floor(room / ch));
    },
    reset() {
      rows = [];
      blocks = [];
      nodes.clear();
      order = [];
      follow.on = true;
      read = -1;
      top = 0;
      space.replaceChildren();
      space.style.height = '0';
      pill.hidden = true;
    },
    set(next, from) {
      // the row at the top of the view keeps its place, whatever happens above it
      const first = Math.floor(body.scrollTop / D.rowPx);
      const anchor = follow.on ? undefined : rows[first]?.id;
      const off = body.scrollTop - first * D.rowPx;
      rows = next;
      blocks = from;
      space.style.height = `${rows.length * D.rowPx}px`;
      if (follow.on) {
        follow.pin();
        read = lastSeq();
      } else if (anchor !== undefined) {
        const i = rows.findIndex((r) => r.id === anchor);
        if (i >= 0) body.scrollTop = i * D.rowPx + off;
      }
      if (body.clientHeight) top = body.scrollTop;
      draw();
      syncPill();
    },
    dispose() {
      sizes.disconnect();
      body.removeEventListener('scroll', onScroll);
      body.removeEventListener('keydown', onKey);
      pill.removeEventListener('click', onPill);
      el.remove();
    },
  };
}
