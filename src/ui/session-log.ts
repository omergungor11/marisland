import { SESSION_VIEW as V } from '../content/session-view.ts';
import {
  callText,
  isLong,
  logBlocks,
  runSummary,
  runView,
  type LogBlock,
  type ToolCall,
  type ToolsBlock,
} from '../fleet/log.ts';
import type { FleetLine } from '../fleet/protocol.ts';
import { resultBar, syncKeyed } from '../fleet/rows.ts';
import { clockTime } from '../fleet/sessions.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc, renderMd } from './md.ts';

const L = V.log;

/**
 * Log of a session (TASK-721): prompts, answers, tool runs, errors and turn ends as keyed blocks
 * (`fleet/log.ts`). A feed line touches only the block it belongs to, and at most
 * `SESSION_VIEW.pageBlocks` blocks are in the DOM until the user asks for older ones, so a long
 * session costs what a short one does.
 *
 * Scrolling: at the end it follows the feed. Scrolled up, the block at the top of the view stays
 * where it is whatever happens above or below, and a pill says how much is new and leads back.
 */
export interface SessionLog {
  el: HTMLElement;
  /** Another session (or none): folds, page and scroll start over. */
  reset(): void;
  render(lines: readonly FleetLine[], o: { live: boolean; tzMin: number }): readonly LogBlock[];
  dispose(): void;
}

interface Node {
  el: HTMLLIElement;
}

const foldBtn = (open: boolean, label: string): string =>
  `<button class="mar-lg-fold" type="button" data-k="fold" aria-expanded="${open}">${esc(label)}</button>`;

const callHtml = (c: ToolCall): string =>
  `<div class="mar-lg-call"${c.fail ? ' data-fail' : ''}><span class="mar-lg-cmd" title="${esc(c.text)}">${c.tool ? `<b>${esc(c.tool)}</b> ` : ''}${esc(callText(c))}</span>${
    c.result ? `<span class="mar-lg-res">${c.fail ? '✕ ' : ''}${esc(c.result)}</span>` : ''
  }</div>`;

function toolsHtml(b: ToolsBlock, current: boolean, open: boolean | undefined): string {
  const r = runView(b.calls, current, open);
  const calls = r.shown.map(callHtml).join('');
  if (!r.foldable) return calls;
  const fails = b.calls.filter((c) => c.fail).length;
  const count = current && !r.open ? L.earlier(r.hidden) : L.tools(b.calls.length);
  const of = current && !r.open ? b.calls.filter((c) => !r.shown.includes(c)) : b.calls;
  return `<div class="mar-lg-run"><span><b>${esc(count)}</b>${fails ? ` · <em>${esc(L.failed(fails))}</em>` : ''} · ${esc(runSummary(of))}</span>${foldBtn(r.open, r.open ? L.fold : L.unfold)}</div>${calls}`;
}

function blockHtml(
  b: LogBlock,
  o: { current: boolean; open: boolean | undefined; tzMin: number },
): string {
  if (b.kind === 'tools') return toolsHtml(b, o.current, o.open);
  const { text, at } = b.line;
  const time = `<time>${clockTime(at, o.tzMin)}</time>`;
  switch (b.kind) {
    case 'prompt': {
      const long = isLong(text);
      return `<div class="mar-lg-head"><b>${L.prompt}</b>${time}</div><p${long && !o.open ? ' class="mar-lg-clamp"' : ''}>${esc(text)}</p>${long ? foldBtn(!!o.open, o.open ? L.less : L.more) : ''}`;
    }
    case 'say':
      return `<div class="mar-md">${renderMd(text)}</div>`;
    case 'end': {
      const ok = text.startsWith('done');
      return `<span class="mar-lg-end"${ok ? '' : ' data-fail'}>${ok ? '✓' : '✕'} ${esc(resultBar(text))}</span>${time}`;
    }
    default:
      return esc(text);
  }
}

export function createSessionLog(onChange: () => void): SessionLog {
  const el = document.createElement('div');
  el.className = 'mar-lg';
  el.innerHTML = `
    <div class="mar-lg-body" tabindex="0" role="log" aria-live="off" aria-label="${L.label}">
      <p class="mar-lg-cut" hidden></p>
      <button class="mar-lg-older" type="button" hidden></button>
      <ol class="mar-lg-list"></ol>
    </div>
    <button class="mar-lg-pill" type="button" hidden></button>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const body = q<HTMLElement>('.mar-lg-body');
  const cut = q<HTMLElement>('.mar-lg-cut');
  const older = q<HTMLButtonElement>('.mar-lg-older');
  const list = q<HTMLOListElement>('.mar-lg-list');
  const pill = q<HTMLButtonElement>('.mar-lg-pill');

  let blocks: LogBlock[] = [];
  let sig = '';
  const nodes = new Map<string, Node>();
  let order: string[] = [];
  /** Block key → the user's fold choice. */
  const folds = new Map<number, boolean>();
  let pages = 1;
  let follow = true;
  /** Last line that was on screen while the log followed. */
  let read = -1;

  const atEnd = (): boolean => body.scrollHeight - body.scrollTop - body.clientHeight <= V.stickPx;
  const lastSeq = (): number => blocks.at(-1)?.last ?? -1;
  const syncPill = (): void => {
    const show = !follow && body.clientHeight > 0;
    pill.hidden = !show;
    if (!show) return;
    let n = 0;
    for (let i = blocks.length - 1; i >= 0 && blocks[i].last > read; i--) {
      const b = blocks[i];
      n += b.kind === 'tools' ? b.calls.filter((c) => c.seq > read).length : 1;
    }
    put(pill, `↓ ${n ? L.unread(n) : L.toEnd}`);
    pill.classList.toggle('mar-lg-new', n > 0);
  };
  /** Where the log put itself at the end. */
  let placed = 0;
  const pin = (): void => {
    body.scrollTop = body.scrollHeight;
    placed = body.scrollTop;
  };
  const toEnd = (): void => {
    follow = true;
    read = lastSeq();
    pin();
    syncPill();
  };
  /** The block whose place on screen must not change: `key`, else the first one in view. */
  const anchorOf = (key?: number): (() => void) => {
    const top = body.getBoundingClientRect().top;
    const kids = list.children;
    let at = key === undefined ? undefined : nodes.get(String(key))?.el;
    if (!at) {
      let lo = 0;
      let hi = kids.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (kids[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
        else hi = mid;
      }
      at = kids[lo] as HTMLLIElement | undefined;
    }
    const was = at?.getBoundingClientRect().top ?? 0;
    return () => {
      if (at?.isConnected) body.scrollTop += at.getBoundingClientRect().top - was;
    };
  };

  let live = false;
  let tzMin = 0;
  const draw = (key?: number): void => {
    const hold = follow && key === undefined ? null : anchorOf(key);
    const from = Math.max(0, blocks.length - pages * V.pageBlocks);
    const page = blocks.slice(from);
    order = syncKeyed(
      nodes,
      order,
      page.map((b) => String(b.key)),
      {
        make: (k) => {
          const li = document.createElement('li');
          li.dataset.key = k;
          return { el: li };
        },
        insert: (n, ref) => list.insertBefore(n.el, ref ? ref.el : null),
        drop: (n) => n.el.remove(),
      },
    );
    page.forEach((b, i) => {
      const li = (nodes.get(String(b.key)) as Node).el;
      const tip = i === page.length - 1;
      li.className = `mar-lg-${b.kind}${tip && live ? ' mar-lg-tip' : ''}`;
      setHtml(li, blockHtml(b, { current: tip && live, open: folds.get(b.key), tzMin }));
    });
    older.hidden = from === 0;
    put(older, L.older(from));
    const first = blocks[0]?.key ?? 0;
    cut.hidden = first === 0 || from > 0;
    put(cut, L.cut(first));
    if (hold) hold();
    else pin();
    if (follow) read = lastSeq();
    syncPill();
  };

  const onScroll = (): void => {
    // hidden, or our own move seen late (the box may have changed its height since)
    if (!body.clientHeight || (follow && body.scrollTop === placed)) return;
    follow = atEnd();
    if (follow) read = lastSeq();
    syncPill();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest('button');
    if (b === older) {
      pages++;
      follow = false;
      return draw();
    }
    if (!b?.classList.contains('mar-lg-fold')) return;
    const key = Number(b.closest('li')?.dataset.key);
    folds.set(key, b.getAttribute('aria-expanded') !== 'true');
    follow = false;
    draw(key);
    follow = atEnd();
    syncPill();
  };
  const onPill = (): void => {
    toEnd();
    // the pill goes away with the click: the keyboard stays in the log
    body.focus({ preventScroll: true });
    onChange();
  };
  /** The camera listens to these on the window. */
  const onKey = (e: KeyboardEvent): void => {
    if (/^(Arrow|Page|Home|End)/.test(e.key)) e.stopPropagation();
  };
  // the head or the prompt box grew, the view came back on screen: the end stays in sight
  const sizes = new ResizeObserver(() => {
    if (follow) pin();
    syncPill();
  });
  sizes.observe(body);
  body.addEventListener('scroll', onScroll, { passive: true });
  body.addEventListener('click', onClick);
  body.addEventListener('keydown', onKey);
  pill.addEventListener('click', onPill);

  return {
    el,
    reset() {
      blocks = [];
      sig = '';
      nodes.clear();
      order = [];
      folds.clear();
      pages = 1;
      follow = true;
      read = -1;
      list.replaceChildren();
      older.hidden = cut.hidden = pill.hidden = true;
    },
    render(lines, o) {
      const last = lines.at(-1);
      const next = `${lines.length}|${lines[0]?.seq}|${last?.seq}|${o.live}|${o.tzMin}`;
      if (next === sig) return blocks;
      sig = next;
      blocks = logBlocks(lines);
      ({ live, tzMin } = o);
      draw();
      return blocks;
    },
    dispose() {
      sizes.disconnect();
      body.removeEventListener('scroll', onScroll);
      body.removeEventListener('click', onClick);
      body.removeEventListener('keydown', onKey);
      pill.removeEventListener('click', onPill);
      el.remove();
    },
  };
}
