import { ADMIN as A, type AdminTab } from '../content/fleet.ts';
import {
  groupHits,
  hitLine,
  isStale,
  kbTabOf,
  resolveLink,
  tabFiles,
  type KbTreeResponse,
} from '../fleet/kb.ts';
import type { KbDoc, KbFile, KbHit } from '../fleet/protocol.ts';
import type { BoardContext } from './board-context.ts';
import { escHtml as esc, renderMd } from './md.ts';

export type KbTab = Exclude<AdminTab, 'projeler' | 'sessionlar'>;

/**
 * Hafıza / Bilgi / Raporlar (M43 TASK-585): sources → files ("eski" badge past `staleDays`) →
 * document (frontmatter chips + `renderMd`); `[[name]]` opens the file it names. A search groups its
 * hits by file in place of the file list; a hit opens the document at its line.
 */
export interface KbView {
  el: HTMLElement;
  /** Draws tab `t` (loads the file tree the first time); `fresh`: another tab was on screen before. */
  render(t: KbTab, fresh: boolean): void;
  /** A tab was picked: after a failed load try again, the bridge may be up now. */
  retry(): void;
  search(text: string): void;
  /** Deep link: open `path` once the tree is there, its source filter set. */
  openPath(path: string): void;
  /** Resolves once the pending loads (tree, document) are done. */
  settled(): Promise<void>;
  dispose(): void;
}

export interface KbHooks {
  /** The KB tab on screen, null while another tab is. */
  tab(): KbTab | null;
  /** A document of another kind opened: move to its tab (no render). */
  setTab(t: KbTab): void;
  render(): void;
}

/** Search text in a hit line, marked (escaped first). */
function markHit(text: string, q: string): string {
  const fold = (s: string): string => s.toLowerCase().replace(/̇/g, '').replace(/ı/g, 'i');
  const i = q ? fold(text).indexOf(fold(q)) : -1;
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}

export function createKbView(o: BoardContext, hooks: KbHooks): KbView {
  const el = document.createElement('div');
  el.className = 'mar-admin-kbwrap';
  el.innerHTML =
    '<div class="mar-admin-kb"><div class="mar-admin-src"></div><div class="mar-admin-files"></div><article class="mar-admin-doc"></article></div><div class="mar-admin-state" hidden></div>';
  const [kbEl, stateEl] = el.children as unknown as HTMLElement[];
  const [srcEl, filesEl, docEl] = kbEl.children as unknown as HTMLElement[];
  const render = hooks.render;

  let tree: KbTreeResponse | null = null;
  let treeState: 'idle' | 'loading' | 'ok' | 'error' = 'idle';
  let busy: Promise<unknown> = Promise.resolve();
  const track = (p: Promise<unknown>): void => {
    busy = Promise.all([busy, p.catch(() => undefined)]);
  };
  /** Source filter ('' = all) per tab, the shown file and its document. */
  const source: Record<KbTab, string> = { hafiza: '', bilgi: '', raporlar: '' };
  let docPath = '';
  let doc: KbDoc | null = null;
  let docLine = -1;
  let docSeq = 0;
  let query = '';
  let hits: KbHit[] | null = null;
  let searchSeq = 0;

  const loadTree = (): void => {
    // once per idle state: a failed load waits for the next tab change (`retry`)
    if (!o.kb || treeState !== 'idle') return;
    treeState = 'loading';
    const p = o.kb.tree().then(
      (t) => {
        tree = t;
        treeState = 'ok';
        if (o.active()) render();
      },
      () => {
        treeState = 'error';
        if (o.active()) render();
      },
    );
    track(p);
  };
  const fileOf = (path: string): KbFile | undefined => tree?.files.find((f) => f.path === path);
  const srcDisc = (id: string): string => {
    const s = tree?.sources.find((x) => x.id === id);
    return s?.island ? o.accents[s.island] : A.kb.neutralDisc;
  };
  const srcOrder = (): string[] => tree?.sources.map((x) => x.id) ?? [];
  const srcLabel = (id: string): string => tree?.sources.find((x) => x.id === id)?.label ?? id;

  const openDoc = (path: string, line = -1): void => {
    const f = fileOf(path);
    if (f) {
      const t = kbTabOf(f.kind);
      if (hooks.tab() !== t) hooks.setTab(t);
      if (source[t] && source[t] !== f.source) source[t] = f.source;
    }
    docPath = path;
    docLine = line;
    const seq = ++docSeq;
    if (doc?.file.path === path) {
      render();
      return;
    }
    doc = null;
    if (!o.kb) return;
    const p = o.kb.doc(path).then(
      (d) => {
        if (seq !== docSeq) return;
        doc = d;
        if (o.active()) render();
      },
      () => {
        if (seq !== docSeq) return;
        doc = null;
        if (o.active()) render();
      },
    );
    track(p);
    render();
  };

  const renderSources = (t: KbTab): void => {
    if (!tree) return;
    const files = tabFiles(tree.files, t, '', srcOrder());
    const count = (id: string): number => files.filter((f) => !id || f.source === id).length;
    const rows = [
      { id: '', label: A.kb.allSources, disc: '' },
      ...tree.sources
        .filter((s) => count(s.id) > 0)
        .map((s) => ({ id: s.id, label: s.label, disc: srcDisc(s.id) })),
    ];
    srcEl.innerHTML = rows
      .map(
        (r) =>
          `<button class="mar-asrc" type="button" data-src="${esc(r.id)}" aria-pressed="${source[t] === r.id}">${r.disc ? `<i class="mar-asrc-disc" style="background:${r.disc}"></i>` : '<i class="mar-asrc-disc mar-asrc-all"></i>'}<span>${esc(r.label)}</span><em>${count(r.id)}</em></button>`,
      )
      .join('');
  };
  const fileRow = (f: KbFile, now: number): string => {
    const chips = [
      f.type ? `<span class="mar-atag mar-atag-type">${esc(f.type)}</span>` : '',
      `<span class="mar-atag">${esc(A.kb.kind[f.kind])}</span>`,
      isStale(f, now) ? `<span class="mar-atag mar-atag-stale">${esc(A.stale)}</span>` : '',
      `<span class="mar-afile-size">${esc(A.kb.size(f.size))}</span>`,
    ].join('');
    const name = f.path.slice(f.path.indexOf('/') + 1);
    return `<button class="mar-afile" type="button" data-path="${esc(f.path)}" aria-pressed="${f.path === docPath}" style="--acc:${srcDisc(f.source)}"><b>${esc(f.title)}</b><span class="mar-afile-path">${esc(name)}</span><span class="mar-afile-tags">${chips}</span></button>`;
  };
  const renderFiles = (t: KbTab): void => {
    if (!tree) return;
    const now = o.now();
    if (hits) {
      const groups = groupHits(
        hits.filter((h) => !source[t] || h.path.startsWith(`${source[t]}/`)),
      );
      const total = groups.reduce((n, g) => n + g.total, 0);
      filesEl.innerHTML = groups.length
        ? `<div class="mar-ahits-head">${esc(A.search.count(total, groups.length))}</div>${groups
            .map((g) => {
              const f = fileOf(g.path);
              return `<div class="mar-ahit" style="--acc:${srcDisc(f?.source ?? '')}"><button class="mar-ahit-file" type="button" data-path="${esc(g.path)}"><b>${esc(f?.title ?? g.path)}</b><span>${esc(srcLabel(f?.source ?? ''))}</span></button>${g.hits
                .map(
                  (h) =>
                    `<button class="mar-ahit-line" type="button" data-path="${esc(h.path)}" data-hline="${h.line}" data-htext="${esc(h.text)}"><em>${h.line}</em><span>${markHit(h.text, query.trim())}</span></button>`,
                )
                .join('')}</div>`;
            })
            .join('')}`
        : `<p class="mar-aempty">${esc(A.search.empty)}</p>`;
      return;
    }
    const files = tabFiles(tree.files, t, source[t], srcOrder());
    filesEl.innerHTML = files.length
      ? files.map((f) => fileRow(f, now)).join('')
      : `<p class="mar-aempty">${esc(A.kb.noFiles)}</p>`;
  };
  /** What the document pane shows; a re-render with the same key keeps its scroll. */
  let docKey = '';
  const renderDoc = (): void => {
    const key = `${docPath}|${doc ? 1 : 0}|${docLine}|${pendingHitText}|${tree ? 1 : 0}`;
    if (key === docKey) return;
    docKey = key;
    docEl.scrollTop = 0;
    if (!docPath) {
      docEl.innerHTML = `<p class="mar-aempty">${esc(A.kb.pick)}</p>`;
      return;
    }
    if (!doc) {
      docEl.innerHTML = `<p class="mar-aempty">${esc(A.kb.loading)}</p>`;
      return;
    }
    const f = doc.file;
    const fmChips = Object.entries(doc.frontmatter)
      .filter(([k]) => k !== 'name' && k !== 'description')
      .map(([k, v]) => `<span class="mar-atag"><i>${esc(k)}</i> ${esc(v)}</span>`)
      .join('');
    const stale = isStale(f, o.now())
      ? `<span class="mar-atag mar-atag-stale">${esc(A.stale)}</span>`
      : '';
    const body = f.path.endsWith('.json')
      ? `<pre data-line="1"><code>${esc(doc.text)}</code></pre>`
      : renderMd(doc.text);
    docEl.innerHTML = `<header class="mar-adoc-head" style="--acc:${srcDisc(f.source)}"><h2>${esc(f.title)}</h2>${f.description ? `<p>${esc(f.description)}</p>` : ''}<div class="mar-adoc-tags"><span class="mar-atag mar-atag-src"><i class="mar-asrc-disc" style="background:${srcDisc(f.source)}"></i>${esc(srcLabel(f.source))}</span>${fmChips}${stale}<code>${esc(f.path.slice(f.path.indexOf('/') + 1))}</code></div></header><div class="mar-md">${body}</div>`;
    // the body's opening `# Title` repeats the header: drop it
    const h1 = docEl.querySelector<HTMLElement>('.mar-md > h1:first-child');
    if (h1 && h1.textContent?.trim() === f.title.trim()) h1.remove();
    // unresolved [[links]] read muted
    for (const a of docEl.querySelectorAll<HTMLElement>('.mar-md-wiki, .mar-md-ref')) {
      const name = a.dataset.link ?? (a.dataset.ref ?? '').replace(/^.*\//, '');
      if (!tree || !resolveLink(tree.files, name, f.source)) {
        a.classList.add('mar-md-dead');
        a.title = A.kb.unresolved;
      }
    }
    if (docLine >= 0) {
      const i = hitLine(doc.text, { line: docLine, text: pendingHitText });
      const want = i >= 0 ? i + 1 : docLine;
      let best: HTMLElement | null = null;
      let bestLine = -1;
      for (const b of docEl.querySelectorAll<HTMLElement>('.mar-md [data-line]')) {
        const l = Number(b.dataset.line);
        if (l <= want && l >= bestLine) {
          best = b;
          bestLine = l;
        }
      }
      if (best) {
        best.classList.add('mar-md-hit');
        docEl.scrollTop = Math.max(0, best.offsetTop - 36);
      }
    }
  };
  let pendingHitText = '';

  const renderKb = (t: KbTab): void => {
    if (!o.kb || treeState === 'error') {
      kbEl.hidden = true;
      stateEl.hidden = false;
      stateEl.innerHTML = `<div class="mar-astate"><b>${esc(A.kb.offline)}</b><p>${renderInline(A.kb.offlineHint)}</p></div>`;
      return;
    }
    if (!tree) {
      kbEl.hidden = true;
      stateEl.hidden = false;
      stateEl.innerHTML = `<div class="mar-astate"><p>${esc(A.kb.loading)}</p></div>`;
      return;
    }
    stateEl.hidden = true;
    kbEl.hidden = false;
    renderSources(t);
    renderFiles(t);
    renderDoc();
  };
  const renderInline = (s: string): string =>
    esc(s).replace(/`([^`]+)`/g, (_, c: string) => `<code>${c}</code>`);

  const runSearch = (raw: string): void => {
    query = raw;
    const text = query.trim();
    const seq = ++searchSeq;
    if (text.length < A.search.minChars || !o.kb) {
      hits = null;
      render();
      return;
    }
    const p = o.kb.search(text).then(
      (h) => {
        if (seq !== searchSeq) return;
        hits = h;
        if (o.active()) render();
      },
      () => {
        if (seq !== searchSeq) return;
        hits = [];
        if (o.active()) render();
      },
    );
    track(p);
  };

  const onKbClick = (e: MouseEvent): void => {
    const t = e.target as Element;
    const src = t.closest<HTMLElement>('[data-src]');
    const tab = hooks.tab();
    if (src && tab) {
      source[tab] = src.dataset.src ?? '';
      render();
      return;
    }
    const line = t.closest<HTMLElement>('[data-hline]');
    if (line?.dataset.path) {
      pendingHitText = line.dataset.htext ?? '';
      return openDoc(line.dataset.path, Number(line.dataset.hline));
    }
    const file = t.closest<HTMLElement>('[data-path]');
    if (file?.dataset.path) return openDoc(file.dataset.path);
    const link = t.closest<HTMLElement>('.mar-md-wiki, .mar-md-ref');
    if (link && tree && doc && !link.classList.contains('mar-md-dead')) {
      const name = link.dataset.link ?? (link.dataset.ref ?? '').replace(/^.*\//, '');
      const f = resolveLink(tree.files, name, doc.file.source);
      if (f) openDoc(f.path);
    }
  };

  kbEl.addEventListener('click', onKbClick);
  return {
    el,
    render(t, fresh) {
      if (fresh) docKey = ''; // the pane was hidden: its scroll is gone, go to the hit again
      loadTree();
      renderKb(t);
    },
    retry() {
      if (treeState === 'error') treeState = 'idle';
    },
    search: runSearch,
    openPath(path) {
      loadTree();
      // the source filter follows the file (so its list shows the neighbours)
      const p = busy.then(() => {
        const f = fileOf(path);
        if (f) source[kbTabOf(f.kind)] = f.source;
        openDoc(path);
      });
      track(p);
    },
    async settled() {
      // a load may start another (tree → doc): wait until nothing new was queued
      for (let b = busy; ; b = busy) {
        await b;
        if (b === busy) return;
      }
    },
    dispose() {
      kbEl.removeEventListener('click', onKbClick);
      el.remove();
    },
  };
}
