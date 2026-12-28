import { ADMIN } from '../content/fleet.ts';
import { FILES as T } from '../content/files.ts';
import { THEMES } from '../content/themes.ts';
import { fileKindOf, fileTitle } from '../fleet/files.ts';
import { isStale, resolveLink, type KbTreeResponse } from '../fleet/kb.ts';
import type { KbDoc, KbFile } from '../fleet/protocol.ts';
import { relTime } from '../fleet/sessions.ts';
import type { BoardContext } from './board-context.ts';
import { escHtml as esc, renderMd } from './md.ts';

/**
 * Dosyalar → one file (M43 TASK-585, a page of its own since TASK-760): what it is, whose and since
 * when, its text, and the rest (path, size, the head's fields) in a fold. `[[name]]` opens the file it
 * names. The title and the way back are the page's (`files.ts`).
 */
export interface DocView {
  el: HTMLElement;
  /** The file to show; `line`: the search hit to scroll to. */
  show(path: string, line?: number): void;
  render(): void;
  /** After a failed load: ask again. */
  retry(): void;
  dispose(): void;
}

export interface DocHooks {
  tree(): KbTreeResponse | null;
  /** A link to another file was pressed. */
  open(path: string): void;
  /** Tells the page about a load, so a capture can wait for it. */
  track(p: Promise<unknown>): void;
}

const code = (text: string): string => `<code>${esc(text)}</code>`;

export function createDocView(o: BoardContext, hooks: DocHooks): DocView {
  const el = document.createElement('article');
  el.className = 'mar-doc';
  let path = '';
  let line = -1;
  let doc: KbDoc | null = null;
  let state: 'loading' | 'ok' | 'missing' | 'failed' = 'loading';
  let seq = 0;
  /** What is drawn; the same again keeps the scroll. */
  let drawn = '';

  const load = (): void => {
    const n = ++seq;
    doc = null;
    state = 'loading';
    if (!o.kb) {
      state = 'failed';
      return;
    }
    hooks.track(
      o.kb.doc(path).then(
        (d) => {
          if (n !== seq) return;
          doc = d;
          state = d ? 'ok' : 'missing';
          if (o.active()) render();
        },
        () => {
          if (n !== seq) return;
          state = 'failed';
          if (o.active()) render();
        },
      ),
    );
  };

  const headHtml = (f: KbFile): string => {
    const now = o.now();
    const src = hooks.tree()?.sources.find((s) => s.id === f.source);
    const island = f.island ?? src?.island;
    const owner = island
      ? THEMES[island].displayName
      : (T.owner.names[f.source] ?? src?.label ?? f.source);
    const meta = [
      T.kind[fileKindOf(f.kind)],
      owner,
      T.doc.changed(relTime(f.mtime, now, o.tzMin(now))),
    ];
    return `<p class="mar-doc-meta">${esc(meta.join(' · '))}</p>${
      f.description ? `<p class="mar-doc-about">${esc(f.description)}</p>` : ''
    }${isStale(f, now) ? `<p class="mar-doc-stale">${esc(T.doc.stale(ADMIN.staleDays))}</p>` : ''}`;
  };
  const detailsHtml = (d: KbDoc): string => {
    const f = d.file;
    const fact = (k: string, v: string): string => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
    const head = Object.entries(d.frontmatter).filter(([k]) => k !== 'name' && k !== 'description');
    return `<details class="mar-fold"><summary>${esc(T.details)}</summary><dl class="mar-facts">${fact(T.doc.path, code(f.path))}${fact(T.doc.fileKind, esc(ADMIN.kb.kind[f.kind]))}${fact(T.doc.size, esc(ADMIN.kb.size(f.size)))}${head.map(([k, v]) => fact(k, esc(v))).join('')}</dl></details>`;
  };
  const docHtml = (d: KbDoc): string => {
    const f = d.file;
    const body = !d.text.trim()
      ? `<p class="mar-fl-say">${esc(T.doc.empty)}</p>`
      : f.path.endsWith('.json')
        ? `<pre data-line="1"><code>${esc(d.text)}</code></pre>`
        : renderMd(d.text);
    return `<header>${headHtml(f)}</header><div class="mar-md">${body}</div>${detailsHtml(d)}`;
  };

  const settle = (d: KbDoc): void => {
    const f = d.file;
    // the text's opening `# Title` repeats the page's title
    const h1 = el.querySelector<HTMLElement>('.mar-md > h1:first-child');
    const said = h1?.textContent?.trim();
    if (h1 && (said === f.title.trim() || said === fileTitle(f))) h1.remove();
    // links that lead nowhere read muted
    const tree = hooks.tree();
    for (const a of el.querySelectorAll<HTMLElement>('.mar-md-wiki, .mar-md-ref')) {
      const to = tree && resolveLink(tree.files, linkName(a), f.source);
      if (to) {
        // a link that says only the file's name says its title instead
        if (a.textContent === a.dataset.link) a.textContent = fileTitle(to);
        a.tabIndex = 0;
        a.setAttribute('role', 'link');
        continue;
      }
      a.classList.add('mar-md-dead');
      a.title = T.doc.deadLink;
    }
    el.scrollTop = 0;
    if (line <= 0) return;
    let best: HTMLElement | null = null;
    let bestLine = -1;
    for (const b of el.querySelectorAll<HTMLElement>('.mar-md [data-line]')) {
      const l = Number(b.dataset.line);
      if (l <= line && l >= bestLine) {
        best = b;
        bestLine = l;
      }
    }
    if (!best) return;
    best.classList.add('mar-md-hit');
    el.scrollTop = Math.max(0, best.offsetTop - 36);
  };
  const linkName = (a: HTMLElement): string =>
    a.dataset.link ?? (a.dataset.ref ?? '').replace(/^.*\//, '');

  function render(): void {
    if (!path) return;
    const key = `${path}|${state}|${line}|${hooks.tree() ? 1 : 0}`;
    if (key === drawn) return;
    drawn = key;
    if (doc) {
      el.innerHTML = docHtml(doc);
      settle(doc);
      return;
    }
    const failed = state === 'failed';
    const text = failed ? T.doc.failed : state === 'missing' ? T.doc.missing : T.doc.loading;
    el.innerHTML = `<p class="mar-fl-say" role="status">${esc(text)}</p>${failed ? `<button class="mar-fl-btn" type="button" data-act="retry">${esc(T.off.retry)}</button>` : ''}`;
  }

  const retry = (): void => {
    if (!path || state !== 'failed') return;
    load();
    render();
  };
  const onClick = (e: MouseEvent): void => {
    const t = e.target as Element;
    if (t.closest('[data-act="retry"]')) return retry();
    const a = t.closest<HTMLElement>('.mar-md-wiki, .mar-md-ref');
    const tree = hooks.tree();
    if (!a || !tree || !doc) return;
    e.preventDefault();
    const f = resolveLink(tree.files, linkName(a), doc.file.source);
    if (f) hooks.open(f.path);
  };
  /** Links between files have no address: Enter presses them. */
  const onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.repeat || t.getAttribute('role') !== 'link') return;
    e.preventDefault();
    t.click();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);

  return {
    el,
    show(to, at = -1) {
      // the same file again: its text may have changed meanwhile
      const same = to === path && state === 'ok';
      path = to;
      line = at;
      if (!same) drawn = '';
      load();
    },
    render,
    retry,
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
