import { ADMIN as A, type AdminTab } from '../content/fleet.ts';
import { adminSpec } from '../core/params.ts';
import type { BoardContext } from './board-context.ts';
import { createKbView, type KbTab } from './board-kb.ts';
import { createProjectsTab } from './board-projects.ts';
import { createSessionsTab } from './board-sessions.ts';
import { escHtml as esc } from './md.ts';

/**
 * Wide mode of the inspector (TASK-720; the "Admin" window of M43 before): the tab bar with the
 * search field, and Projeler / Session'lar / Hafıza / Bilgi / Raporlar under it. A tab that
 * TASK-732 or 734 adds is one more module next to these.
 */
export interface Board {
  el: HTMLElement;
  /** `<tab>[:<arg>]` (`admin=`): a KB tab opens the `KbFile.path`, `sessionlar` searches the arg. */
  show(spec: string): void;
  render(): void;
  /** The store changed (the KB tabs only refresh the session count: a redraw would lose the scroll). */
  refresh(): void;
  settled(): Promise<void>;
  dispose(): void;
}

const isKb = (t: AdminTab): t is KbTab => t !== 'projeler' && t !== 'sessionlar';

export function createBoard(o: BoardContext): Board {
  const el = document.createElement('div');
  el.className = 'mar-board';
  el.innerHTML = `
    <div class="mar-board-bar">
      <div class="mar-admin-tabs" role="tablist">${A.tabs
        .map(
          ([id, label]) =>
            `<button type="button" role="tab" data-tab="${id}" aria-selected="false">${esc(label)}${id === 'sessionlar' ? '<em class="mar-admin-tabn"></em>' : ''}</button>`,
        )
        .join('')}</div>
      <input class="mar-admin-search" type="search" spellcheck="false" autocomplete="off">
    </div>
    <div class="mar-admin-body"></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const tabsEl = q<HTMLElement>('.mar-admin-tabs');
  const tabCount = q<HTMLElement>('.mar-admin-tabn');
  const search = q<HTMLInputElement>('.mar-admin-search');
  const body = q<HTMLElement>('.mar-admin-body');

  let tab: AdminTab = 'projeler';
  let kbQuery = '';
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const projects = createProjectsTab(o);
  const sessions = createSessionsTab(o, projects.projects, () => syncSearch());
  const kb = createKbView(o, {
    tab: () => (isKb(tab) ? tab : null),
    setTab: (t) => (tab = t),
    render: () => render(),
  });
  kb.el.hidden = true;
  body.append(projects.el, sessions.el, kb.el);

  const renderCount = (): void => {
    const text = ` · ${sessions.count()}`;
    if (tabCount.textContent !== text) tabCount.textContent = text;
  };
  function render(): void {
    for (const b of tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]'))
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    projects.el.hidden = tab !== 'projeler';
    sessions.el.hidden = tab !== 'sessionlar';
    const fresh = kb.el.hidden === true;
    kb.el.hidden = !isKb(tab);
    renderCount();
    if (tab === 'projeler') projects.render();
    else if (tab === 'sessionlar') sessions.render();
    else kb.render(tab, fresh);
  }
  /** The search field shows the active tab's text: the sessions query or the KB search. */
  function syncSearch(): void {
    const sess = tab === 'sessionlar';
    const want = sess ? sessions.query : kbQuery;
    if (search.value !== want) search.value = want;
    const ph = sess ? A.sessions.placeholder : A.search.placeholder;
    search.placeholder = ph;
    search.setAttribute('aria-label', ph);
  }
  const setTab = (t: AdminTab): void => {
    if (t === tab) return;
    tab = t;
    if (isKb(t)) kb.retry();
    syncSearch();
    render();
  };

  const onTabs = (e: MouseEvent): void => {
    const t = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as
      AdminTab | undefined;
    if (t) setTab(t);
  };
  const onSearch = (): void => {
    if (tab === 'sessionlar') {
      sessions.query = search.value;
      sessions.render();
      renderCount();
      return;
    }
    kbQuery = search.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      // a KB search from the projects shows its hits
      if (tab === 'projeler' && kbQuery.trim().length >= A.search.minChars) tab = 'hafiza';
      kb.search(kbQuery);
    }, A.search.debounceMs);
  };
  tabsEl.addEventListener('click', onTabs);
  search.addEventListener('input', onSearch);
  syncSearch();

  return {
    el,
    show(spec) {
      const { tab: t, arg } = adminSpec(spec);
      if (A.tabs.some(([id]) => id === t)) tab = t as AdminTab;
      if (tab === 'sessionlar') sessions.query = arg;
      syncSearch();
      if (arg && isKb(tab)) kb.openPath(arg);
      else if (o.active()) render();
      if (arg && tab === 'projeler') projects.confirmRemove(arg);
    },
    render,
    refresh() {
      if (tab === 'projeler' || tab === 'sessionlar') render();
      else renderCount();
    },
    settled: () => kb.settled(),
    dispose() {
      if (searchTimer) clearTimeout(searchTimer);
      tabsEl.removeEventListener('click', onTabs);
      search.removeEventListener('input', onSearch);
      projects.dispose();
      sessions.dispose();
      kb.dispose();
      el.remove();
    },
  };
}
