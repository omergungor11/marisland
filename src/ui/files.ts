import { BRAND } from '../content/brand.ts';
import { FILES as T, type FileKind } from '../content/files.ts';
import {
  buildFiles,
  fileTitle,
  REPORT_KEY,
  type FileOwner,
  type FileRow,
  type FilesQuery,
} from '../fleet/files.ts';
import type { KbTreeResponse } from '../fleet/kb.ts';
import type { FleetProject, KbHit } from '../fleet/protocol.ts';
import { syncKeyed } from '../fleet/rows.ts';
import { findFolded } from '../fleet/search-fold.ts';
import type { ThemeId } from '../world/types.ts';
import { createBrandView } from './board-brand.ts';
import type { BoardContext } from './board-context.ts';
import { createDocView } from './board-kb.ts';
import { createProjectsView } from './board-projects.ts';
import { createReportView } from './board-report.ts';
import { guardSwap, put, setHtml, typedIn } from './dom.ts';
import { missing } from './how.ts';
import { escHtml as esc } from './md.ts';

/**
 * Dosyalar (TASK-760, D-243): one search, one row of kinds, one list; a row opens in the place of the
 * list, with the way back above it. What the list shows is `fleet/files.ts`; an opened file, project,
 * brand and report are the views of `board-*.ts`.
 */
export interface FilesPage {
  el: HTMLElement;
  /** The store's projects plus those just added here. */
  projects(): FleetProject[];
  /**
   * Links (`admin=`), old and new: `dosyalar[:<kind>|:@ara,<text>|:@ekle|:@rapor…]`, and the four old
   * tabs (`projeler`, `hafiza`, `bilgi`, `raporlar`) with their arguments.
   */
  show(tab: string, arg: string): void;
  /** Name of what is open in it, for the way back. */
  heading(): string;
  /** The section was entered: files may have changed since. */
  enter(): void;
  /** The menu was pressed while the page is on screen: back to the list, unless something is typed. */
  home(): void;
  back(): boolean;
  render(): void;
  settled(): Promise<void>;
  dispose(): void;
}

/** One opened thing; the list is the empty stack. */
type Open =
  { k: 'doc'; id: string; line?: number } | { k: 'project' | 'brand' | 'report'; id: string };

interface Row {
  li: HTMLLIElement;
  open: HTMLButtonElement;
  lines: HTMLElement;
}

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** What belongs to no island wears its kind instead of an island's icon. */
const KIND_ICON: Readonly<Record<FileKind, string>> = {
  proje: svg('<path d="M3 7v11h18V9h-9l-2-3H3z"/>'),
  marka: svg('<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8.5 8.5h.01"/>'),
  not: svg('<path d="M5 4h14v16H5zM9 9h6M9 13h6"/>'),
  bilgi: svg('<path d="M4 5h7l1 1.5L13 5h7v14h-7l-1 1-1-1H4zM12 7v12"/>'),
  rapor: svg('<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>'),
};
/** Kind of the four old tabs' links. */
const OLD: Readonly<Record<string, FileKind>> = {
  projeler: 'proje',
  hafiza: 'not',
  bilgi: 'bilgi',
  raporlar: 'rapor',
};

/** Search text in a line, marked (escaped first). */
function marked(text: string, q: string): string {
  const at = q ? findFolded(text, q) : null;
  if (!at) return esc(text);
  const [from, to] = at;
  return `${esc(text.slice(0, from))}<mark>${esc(text.slice(from, to))}</mark>${esc(text.slice(to))}`;
}

export function createFilesPage(
  o: BoardContext & { iconFor(theme: ThemeId): string },
  openChat: (id: string) => void,
): FilesPage {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-fl';
  el.innerHTML = `
    <div class="mar-fl-list">
      <div class="mar-fl-top"><p>${esc(T.about[0])}<span>${esc(T.about[1])}</span></p><button class="mar-fl-btn" type="button" data-fl="add">${esc(T.project.add)}</button></div>
      <div class="mar-fl-find">
        <input class="mar-fl-search" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(T.search.placeholder)}" aria-label="${esc(T.search.placeholder)}">
        <select class="mar-fl-owner" aria-label="${esc(T.owner.label)}"></select>
        <div class="mar-fl-kinds" role="group" aria-label="${esc(T.kindsLabel)}">${T.kinds
          .map(
            ([id, label]) =>
              `<button type="button" data-kind="${id}" aria-pressed="false">${esc(label)} <em></em></button>`,
          )
          .join('')}</div>
      </div>
      <div class="mar-fl-off" role="status" hidden></div>
      <p class="mar-fl-what" role="status" hidden></p>
      <ul class="mar-fl-rows"></ul>
      <div class="mar-fl-none"></div>
      <button class="mar-fl-link mar-fl-more" type="button" data-fl="more" hidden></button>
    </div>
    <section class="mar-fl-open" hidden>
      <button class="mar-fl-back" type="button" data-fl="back"></button>
      <h3 tabindex="-1"></h3>
      <div class="mar-fl-body"></div>
    </section>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const listEl = q<HTMLElement>('.mar-fl-list');
  const search = q<HTMLInputElement>('.mar-fl-search');
  const owner = q<HTMLSelectElement>('.mar-fl-owner');
  const kindBtns = [...el.querySelectorAll<HTMLButtonElement>('[data-kind]')];
  const off = q<HTMLElement>('.mar-fl-off');
  const what = q<HTMLElement>('.mar-fl-what');
  const rowsEl = q<HTMLElement>('.mar-fl-rows');
  const none = q<HTMLElement>('.mar-fl-none');
  const more = q<HTMLButtonElement>('.mar-fl-more');
  const openEl = q<HTMLElement>('.mar-fl-open');
  const backBtn = q<HTMLButtonElement>('.mar-fl-back');
  const title = openEl.querySelector('h3') as HTMLElement;
  const body = q<HTMLElement>('.mar-fl-body');

  let tree: KbTreeResponse | null = null;
  let treeState: 'none' | 'loading' | 'ok' | 'failed' = 'none';
  /** The connection the tree came over; a new one is asked again. */
  let askedOver: unknown;
  let kind: FilesQuery['kind'] = 'hepsi';
  let ownerId = '';
  /** The text searched for; '' = none. */
  let text = '';
  let hits: KbHit[] | null = null;
  let searching = false;
  let searchSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let limit: number = T.page;
  const rows = new Map<string, Row>();
  let order: string[] = [];
  let stack: Open[] = [];
  /** The list as it was left: its scroll and the pressed row. */
  let left = { top: 0, key: '' };
  /** Loads under way, for `settled`. */
  const pending = new Set<Promise<unknown>>();
  const track = (p: Promise<unknown>): void => {
    pending.add(p);
    void p.finally(() => pending.delete(p));
  };
  const guard = guardSwap(el);

  const projects = createProjectsView(o, {
    iconFor: o.iconFor,
    openBrand: (id) => go({ k: 'brand', id }),
    changed({ added }) {
      if (added) go({ k: 'project', id: added });
      else toList();
    },
    form: () => void (addBtn.hidden = projects.adding),
  });
  const addBtn = q<HTMLButtonElement>('[data-fl="add"]');
  listEl.insertBefore(projects.addEl, listEl.children[1]);
  const brand = createBrandView(o, projects.brands, () => pop(), openChat);
  const doc = createDocView(o, { tree: () => tree, open: (id) => go({ k: 'doc', id }), track });
  const report = createReportView(o, projects.projects);
  const views = { doc, project: projects, brand, report };
  for (const v of Object.values(views)) {
    v.el.hidden = true;
    body.append(v.el);
  }

  // ---- loads ----------------------------------------------------------------------------------
  const loadTree = (): void => {
    if (!o.kb || treeState === 'loading') return;
    treeState = 'loading';
    askedOver = store.bridge;
    track(
      o.kb.tree().then(
        (t) => {
          tree = t;
          treeState = 'ok';
          if (o.active()) render();
        },
        () => {
          treeState = 'failed';
          if (o.active()) render();
        },
      ),
    );
  };
  const retry = (): void => {
    treeState = 'none';
    loadTree();
    doc.retry();
    if (text) runSearch(text);
    render();
  };
  const runSearch = (to: string): void => {
    text = to.trim().length >= T.search.minChars ? to.trim() : '';
    limit = T.page;
    hits = null;
    const n = ++searchSeq;
    searching = text !== '' && o.kb !== null;
    if (!searching) return;
    track(
      o.kb!.search(text).then(
        (h) => {
          if (n !== searchSeq) return;
          hits = h;
          searching = false;
          if (o.active()) render();
        },
        () => {
          if (n !== searchSeq) return;
          searching = false;
          if (o.active()) render();
        },
      ),
    );
  };

  // ---- the list -------------------------------------------------------------------------------
  const make = (key: string): Row => {
    const li = document.createElement('li');
    li.innerHTML = `<button class="mar-fl-row" type="button" data-key="${esc(key)}"><span class="mar-fl-disc" aria-hidden="true"></span><b></b><time></time><span class="mar-fl-line"></span></button><div class="mar-fl-hits"></div>`;
    const [open, lines] = li.children as unknown as [HTMLButtonElement, HTMLElement];
    return { li, open, lines };
  };
  const draw = ({ open, lines }: Row, r: FileRow): void => {
    const [disc, name, time, line] = open.children as unknown as HTMLElement[];
    const face = r.island ?? r.kind;
    if (disc.dataset.t !== face) {
      disc.dataset.t = face;
      disc.style.background = r.island ? o.accents[r.island] : '';
      disc.innerHTML = r.island ? o.iconFor(r.island) : KIND_ICON[r.kind];
    }
    setHtml(name, marked(r.title, text));
    put(time, r.key === REPORT_KEY ? '' : r.when);
    setHtml(
      line,
      `<i>${esc(T.kind[r.kind])}</i>${r.owner && r.kind !== 'marka' ? ` <span>${esc(r.owner)}</span>` : ''}`,
    );
    setHtml(
      lines,
      r.lines
        .map(
          (h) =>
            `<button type="button" data-key="${esc(r.key)}" data-line="${h.line}" data-k="${esc(`${r.key}#${h.line}`)}">${marked(h.text, text)}</button>`,
        )
        .join('') + (r.moreLines ? `<small>${esc(T.search.moreLines(r.moreLines))}</small>` : ''),
    );
  };
  const ownerHtml = (owners: readonly FileOwner[]): string => {
    const option = (id: string, label: string): string =>
      `<option value="${esc(id)}">${esc(label)}</option>`;
    return `${option('', T.owner.all)}${(['islands', 'brands', 'shared'] as const)
      .map((g) => {
        const of = owners.filter((x) => x.group === g);
        return of.length
          ? `<optgroup label="${esc(T.owner[g])}">${of.map((x) => option(x.id, x.name)).join('')}</optgroup>`
          : '';
      })
      .join('')}`;
  };
  const button = (act: string, label: string): string =>
    `<button class="mar-fl-btn" type="button" data-fl="${act}" data-k="${act}">${esc(label)}</button>`;

  function renderList(): void {
    const now = o.now();
    const view = buildFiles(
      {
        sessions: store.sessions,
        projects: projects.projects(),
        // an older bridge has no brand page to open
        brands: store.knowledge ? projects.brands() : [],
        files: tree?.files ?? [],
        sources: tree?.sources ?? [],
        report: store.ready,
        now,
        tzMin: o.tzMin(now),
      },
      { kind, owner: ownerId, text, hits },
    );
    if (search.value.trim() !== text && document.activeElement !== search && !searchTimer)
      search.value = text;
    setHtml(owner, ownerHtml(view.owners));
    if (owner.value !== ownerId) owner.value = ownerId;
    owner.classList.toggle('mar-fl-on', ownerId !== '');
    // before the files are there a number would be wrong
    const known = tree !== null;
    for (const b of kindBtns) {
      const id = b.dataset.kind as FilesQuery['kind'];
      b.setAttribute('aria-pressed', String(id === kind));
      put(b.lastElementChild as HTMLElement, known ? String(view.counts[id]) : '');
    }
    const gone =
      treeState === 'failed' || (store.mode === 'live' && !store.connected && treeState !== 'none');
    off.hidden = !gone;
    if (gone)
      setHtml(
        off,
        `<div>${missing(tree ? T.off.old : T.off.text, 'program')}</div>${button('retry', T.off.retry)}`,
      );

    const n = view.rows.length;
    const said = text
      ? searching
        ? T.search.busy
        : [n ? T.search.count(n) : '', hits ? '' : T.search.titlesOnly].filter(Boolean).join(' ')
      : kind === 'hepsi'
        ? ''
        : T.what[kind];
    put(what, said);
    what.hidden = !said;

    const cut = view.rows.slice(0, limit);
    order = syncKeyed(
      rows,
      order,
      cut.map((r) => r.key),
      {
        make,
        insert: (r, ref) => rowsEl.insertBefore(r.li, ref ? ref.li : null),
        drop: (r) => r.li.remove(),
      },
    );
    for (const r of cut) draw(rows.get(r.key) as Row, r);
    more.hidden = n <= limit;
    if (n > limit) put(more, T.more(Math.min(T.page, n - limit)));

    const filtered = kind !== 'hepsi' || ownerId !== '';
    const say = (head: string, line: string, acts = ''): string =>
      `<h4>${esc(head)}</h4>${line ? `<p>${esc(line)}</p>` : ''}${acts}`;
    let empty: string;
    if (n || (gone && !tree)) empty = '';
    else if (text)
      empty = searching
        ? ''
        : view.found && filtered
          ? say(
              T.search.none(text),
              T.search.elsewhere(view.found),
              button('widen', T.search.widen),
            )
          : say(T.search.none(text), T.search.noneHint, button('clear', T.search.clear));
    else if (!tree) empty = `<p>${esc(T.loading)}</p>`;
    else if (filtered)
      empty = say(
        T.empty.kind,
        '',
        kind === 'proje' && !ownerId
          ? button('add', T.project.add)
          : button('widen', T.search.widen),
      );
    else empty = say(T.empty.title, T.empty.text, button('add', T.project.add));
    setHtml(none, empty);
    none.hidden = !empty;
  }

  // ---- an opened one --------------------------------------------------------------------------
  const top = (): Open | undefined => stack.at(-1);
  const titleOf = (v: Open): string => {
    if (v.k === 'report') return report.title();
    if (v.k === 'project') return projects.projects().find((p) => p.id === v.id)?.name ?? v.id;
    if (v.k === 'brand') {
      const b = projects.brands().find((x) => x.id === v.id);
      return b ? BRAND.title(b.name) : v.id;
    }
    const f = tree?.files.find((x) => x.path === v.id);
    return fileTitle(f ?? { path: v.id, title: v.id.replace(/^.*[/:]/, '').replace(/\.\w+$/, '') });
  };
  /** Something typed in what is open: only its own buttons drop that. */
  const dirty = (): boolean => {
    const v = top();
    if (!v) return typedIn(projects.addEl);
    return v.k === 'brand' ? brand.dirty() : typedIn(views[v.k].el);
  };
  /** Shows the last of the stack; `fresh`: it is loaded anew (not on the way back). */
  const showTop = (withFocus = true): void => {
    const v = top();
    guard.swapped();
    listEl.hidden = !!v;
    openEl.hidden = !v;
    for (const [k, view] of Object.entries(views)) view.el.hidden = k !== v?.k;
    render();
    if (!withFocus || o.capture) return;
    if (v) title.focus({ preventScroll: true });
  };
  const load = (v: Open, how?: string): void => {
    if (v.k === 'doc') doc.show(v.id, v.line);
    else if (v.k === 'project') projects.open(v.id, how);
    else if (v.k === 'brand') brand.open(v.id);
  };
  function go(v: Open, how?: string): void {
    if (!stack.length) {
      const a = document.activeElement;
      const key = a instanceof HTMLElement && listEl.contains(a) ? (a.dataset.key ?? '') : '';
      left = { top: listEl.scrollTop, key };
    }
    const before = stack.at(-2);
    // the one it was opened from: a step back, not one more in
    if (before && before.k === v.k && before.id === v.id) stack.pop();
    else stack.push(v);
    load(v, how);
    showTop();
  }
  function toList(): void {
    if (!stack.length) return;
    stack = [];
    showTop();
    listEl.scrollTop = left.top;
    if (o.capture) return;
    const row = rows.get(left.key)?.open;
    (row ?? kindBtns.find((b) => b.dataset.kind === kind))?.focus({ preventScroll: true });
  }
  function pop(): void {
    if (stack.length < 2) return toList();
    stack.pop();
    load(top()!);
    showTop();
  }
  const childBack = (): boolean => {
    const v = top();
    if (!v) return projects.backAdd();
    return v.k === 'project' ? projects.back() : v.k === 'brand' && brand.back();
  };

  function render(): void {
    if (
      treeState === 'none' ||
      (store.connected && treeState !== 'loading' && askedOver !== store.bridge)
    )
      loadTree();
    const v = top();
    if (!v) return renderList();
    // a link opened before the bridge's first word: nothing is known yet, so nothing is missing either
    const known = store.ready || (v.k !== 'project' && v.k !== 'brand');
    if (known && v.k === 'project' && !projects.projects().some((p) => p.id === v.id)) return pop();
    put(title, titleOf(v));
    const from = stack.at(-2);
    const to = from ? titleOf(from) : T.back;
    put(backBtn, `‹ ${to}`);
    backBtn.setAttribute('aria-label', T.backLabel(to));
    if (known) views[v.k].render();
  }

  // ---- events ---------------------------------------------------------------------------------
  const refilter = (): void => {
    limit = T.page;
    listEl.scrollTop = 0;
    render();
  };
  const clearSearch = (): void => {
    search.value = '';
    runSearch('');
    refilter();
    if (!o.capture) search.focus();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const { fl, key, line } = b.dataset;
    if (b.dataset.kind && kindBtns.includes(b as HTMLButtonElement)) {
      kind = b.dataset.kind as typeof kind;
      return refilter();
    }
    if (key !== undefined && listEl.contains(b)) {
      const at = key.indexOf(':');
      const id = key.slice(at + 1);
      left.key = key;
      if (key === REPORT_KEY) {
        report.show('@day');
        return go({ k: 'report', id: '' });
      }
      if (key.startsWith('proje:')) return go({ k: 'project', id });
      if (key.startsWith('marka:')) return go({ k: 'brand', id });
      return go({ k: 'doc', id, ...(line ? { line: Number(line) } : {}) });
    }
    if (fl === 'back') {
      if (dirty()) childBack();
      else pop();
    } else if (fl === 'more') {
      const from = limit;
      limit += T.page;
      render();
      if (!o.capture) rows.get(order[from] ?? '')?.open.focus({ preventScroll: true });
    } else if (fl === 'retry') retry();
    else if (fl === 'clear') clearSearch();
    else if (fl === 'widen') {
      kind = 'hepsi';
      ownerId = '';
      refilter();
      if (!o.capture) kindBtns[0].focus();
    } else if (fl === 'add') {
      listEl.scrollTop = 0;
      projects.openAdd();
    }
  };
  const onSearch = (): void => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      runSearch(search.value);
      refilter();
    }, T.search.debounceMs);
  };
  const onOwner = (): void => {
    ownerId = owner.value;
    refilter();
  };
  /** A held Enter opens one thing, not the one that comes up after it. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('button'))
      e.preventDefault();
    // Esc empties the search before it leaves anything
    else if (e.key === 'Escape' && e.target === search && search.value) {
      e.preventDefault();
      e.stopPropagation();
      clearSearch();
    }
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  search.addEventListener('input', onSearch);
  owner.addEventListener('change', onOwner);

  return {
    el,
    projects: projects.projects,
    heading() {
      const v = top();
      return v ? titleOf(v) : T.back;
    },
    show(tab, arg) {
      stack = [];
      const openOne = (v: Open, how?: string): void => {
        stack = [v];
        load(v, how);
      };
      const old = OLD[tab];
      if (tab === 'raporlar' && (!arg || arg.startsWith('@'))) {
        report.show(arg || '@day');
        stack = [{ k: 'report', id: '' }];
      } else if (tab === 'projeler' && arg) {
        // `projeler:<id>` asks to remove it, `projeler:<id>,<island>` opens its start form,
        // `projeler:@marka,<BrandView.show>` a brand's knowledge (TASK-738)
        const [id = '', isle] = arg.split(',');
        if (id !== '@marka') openOne({ k: 'project', id }, isle ?? 'remove');
        else {
          const spec = arg.slice(id.length + 1);
          stack = [{ k: 'brand', id: spec.split(',')[0]! }];
          brand.show(spec);
        }
      } else if (old && arg) openOne({ k: 'doc', id: arg });
      else {
        const [id = '', ...rest] = arg.split(',');
        kind = old ?? T.kinds.find(([k]) => k === id)?.[0] ?? 'hepsi';
        ownerId = '';
        search.value = id === '@ara' ? rest.join(',') : '';
        runSearch(search.value);
        // `@proje,<id>`: a project as a press on its row shows it
        if (id === '@proje') openOne({ k: 'project', id: rest[0] ?? '' });
        if (id === '@ekle') projects.openAdd();
      }
      if (o.active()) {
        showTop(false);
        brand.reveal();
      }
    },
    enter() {
      if (treeState === 'ok' || treeState === 'failed') loadTree();
    },
    home() {
      if (dirty()) return void childBack();
      toList();
    },
    back() {
      if (childBack()) return true;
      if (stack.length) {
        pop();
        return true;
      }
      return false;
    },
    render() {
      // a link sets what is open before the page is on screen
      const v = top();
      if (listEl.hidden !== !!v || (v && views[v.k].el.hidden)) showTop(false);
      else render();
    },
    async settled() {
      // what a load brings may start another
      while (pending.size) await Promise.allSettled([...pending]);
    },
    dispose() {
      if (searchTimer) clearTimeout(searchTimer);
      guard.dispose();
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      search.removeEventListener('input', onSearch);
      owner.removeEventListener('change', onOwner);
      for (const v of Object.values(views)) v.dispose();
      el.remove();
    },
  };
}
