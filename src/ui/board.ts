import { ADMIN as A, type AdminTab } from '../content/fleet.ts';
import { MORNING } from '../content/morning.ts';
import { REPORT as R } from '../content/report.ts';
import { SCHEDULE as S } from '../content/schedule.ts';
import { STUDIO } from '../content/studio.ts';
import { adminSpec } from '../core/params.ts';
import { hasUnread } from '../fleet/chat-view.ts';
import { tabStep } from '../fleet/rows.ts';
import { needsLook } from '../fleet/schedule-view.ts';
import { createChatTab } from './board-chat.ts';
import type { BoardContext } from './board-context.ts';
import { createJobsTab, type JobsShow } from './board-jobs.ts';
import { createKbView, type KbTab } from './board-kb.ts';
import { createProjectsTab } from './board-projects.ts';
import { createReportView } from './board-report.ts';
import { createScheduleView } from './board-schedule.ts';
import { createStudioView } from './board-studio.ts';
import { escHtml as esc } from './md.ts';

/**
 * Wide mode of the inspector (TASK-720; the "Admin" window of M43 before): the tab bar with the
 * search field, and Sohbet (TASK-743) / Projeler / İşler / Hafıza / Bilgi / Raporlar under it. Raporlar holds two
 * views (TASK-732): "Özet", the computed report, and "Dosyalar", the report files of the knowledge
 * base. İşler (TASK-744, tab id `sessionlar`) has three: "Pano", "Zamanlanmış" (TASK-733), the tasks that start sessions by
 * themselves, and "Agent · Skill" (TASK-734), what the sessions of an island can run as and use.
 */
export interface Board {
  el: HTMLElement;
  /** `<tab>[:<arg>]` (`admin=`): a KB tab opens the `KbFile.path`, `sessionlar` searches the arg. */
  show(spec: string): void;
  /** Esc inside the card: true when a tab closed a question or stepped back a level itself. */
  back(): boolean;
  /** TASK-749: the open conversation's id, '' when another tab is open, null: no conversation. */
  mapFocus(): string | null;
  render(): void;
  /** The store changed (the KB tabs only refresh the session count: a redraw would lose the scroll). */
  refresh(): void;
  settled(): Promise<void>;
  dispose(): void;
}

const SESS_VIEWS = [...S.views, STUDIO.view] as const;
const isKb = (t: AdminTab): t is KbTab => t !== 'sohbet' && t !== 'projeler' && t !== 'sessionlar';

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
      <div class="mar-rep-views" role="group" aria-label="${esc(R.viewsLabel)}" hidden>${R.views
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-view="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</div>
      <div class="mar-rep-views mar-sch-views" role="group" aria-label="${esc(S.viewsLabel)}" hidden>${SESS_VIEWS.map(
        ([id, label]) =>
          `<button class="mar-asf" type="button" data-sview="${id}" aria-pressed="false">${esc(label)}</button>`,
      ).join('')}</div>
      <input class="mar-admin-search" type="search" spellcheck="false" autocomplete="off">
    </div>
    <div class="mar-admin-body"></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const tabsEl = q<HTMLElement>('.mar-admin-tabs');
  const tabCount = q<HTMLElement>('.mar-admin-tabn');
  const search = q<HTMLInputElement>('.mar-admin-search');
  const body = q<HTMLElement>('.mar-admin-body');
  const viewsEl = q<HTMLElement>('.mar-rep-views');
  const sessViewsEl = q<HTMLElement>('.mar-sch-views');
  const sessTab = q<HTMLElement>('[data-tab="sessionlar"]');
  const chatTab = q<HTMLElement>('[data-tab="sohbet"]');
  const schedBtn = q<HTMLElement>('[data-sview="zamanli"]');

  let tab: AdminTab = 'projeler';
  let kbQuery = '';
  /** The view of the Raporlar tab. */
  let view: (typeof R.views)[number][0] = 'ozet';
  /** The view of the İşler tab. */
  let sessView: (typeof SESS_VIEWS)[number][0] = 'liste';
  const summary = (): boolean => tab === 'raporlar' && view === 'ozet';
  const kbShown = (): boolean => isKb(tab) && !summary();
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const projects = createProjectsTab(o, (id) => openChat(id));
  const jobs = createJobsTab({ ...o, openChat: (id) => openChat(id) }, projects.projects, () =>
    syncSearch(),
  );
  const schedule = createScheduleView({ ...o, openChat: (id) => openChat(id) }, projects.projects);
  const studio = createStudioView(o);
  const chat = createChatTab({ ...o, openJob: (id) => openJob(id) }, projects.projects);
  const kb = createKbView(o, {
    tab: () => (kbShown() ? (tab as KbTab) : null),
    setTab: (t) => {
      // a report file opened (search hit, link): the files view shows it
      if (t === 'raporlar') view = 'dosyalar';
      tab = t;
    },
    render: () => render(),
  });
  const report = createReportView(o, projects.projects);
  kb.el.hidden = true;
  report.el.hidden = true;
  body.append(chat.el, projects.el, jobs.el, schedule.el, studio.el, kb.el, report.el);

  const sessionViews = { liste: jobs, zamanli: schedule, studyo: studio };

  const renderCount = (): void => {
    const text = ` · ${jobs.count()}`;
    if (tabCount.textContent !== text) tabCount.textContent = text;
  };
  /**
   * A mark on the tab and on the view: a task was switched off by the bridge, or all have stopped. And
   * on Sohbet: a morning summary nobody has opened (TASK-751).
   */
  const renderAlert = (): void => {
    const on = needsLook(o.store.schedules);
    for (const b of [sessTab, schedBtn]) {
      b.classList.toggle('mar-sch-dot', on);
      if (on) b.title = S.alert;
      else b.removeAttribute('title');
    }
    const news = hasUnread(o.store.chat);
    chatTab.classList.toggle('mar-sch-dot', news);
    if (news) chatTab.title = MORNING.unreadTab;
    else chatTab.removeAttribute('title');
  };
  function render(): void {
    for (const b of tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
      // one Tab stop for the row; the arrows walk it
      b.tabIndex = b.dataset.tab === tab ? 0 : -1;
    }
    chat.el.hidden = tab !== 'sohbet';
    projects.el.hidden = tab !== 'projeler';
    jobs.el.hidden = tab !== 'sessionlar' || sessView !== 'liste';
    schedule.el.hidden = tab !== 'sessionlar' || sessView !== 'zamanli';
    // the search is the list's
    search.hidden = tab === 'sohbet' || (tab === 'sessionlar' && sessView !== 'liste');
    studio.el.hidden = tab !== 'sessionlar' || sessView !== 'studyo';
    sessViewsEl.hidden = tab !== 'sessionlar';
    for (const b of sessViewsEl.querySelectorAll<HTMLButtonElement>('[data-sview]'))
      b.setAttribute('aria-pressed', String(b.dataset.sview === sessView));
    const fresh = kb.el.hidden === true;
    kb.el.hidden = !kbShown();
    report.el.hidden = !summary();
    viewsEl.hidden = tab !== 'raporlar';
    for (const b of viewsEl.querySelectorAll<HTMLButtonElement>('[data-view]'))
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    renderCount();
    renderAlert();
    if (tab === 'sohbet') chat.render();
    else if (tab === 'projeler') projects.render();
    else if (tab === 'sessionlar') sessionViews[sessView].render();
    else if (summary()) report.render();
    else kb.render(tab as KbTab, fresh);
  }
  /** The search field shows the active tab's text: the sessions query or the KB search. */
  function syncSearch(): void {
    const sess = tab === 'sessionlar';
    const want = sess ? jobs.query : kbQuery;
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

  /** A route's job, from its card (TASK-743). */
  function openJob(id: string): void {
    sessView = 'liste';
    jobs.query = '';
    jobs.open(id);
    if (tab === 'sessionlar') render();
    else setTab('sessionlar');
    // the card's button is off screen now
    if (!o.capture) jobs.el.querySelector<HTMLElement>('.mar-job-title')?.focus();
  }

  /** A route's conversation, from its job (TASK-745) or a brand's history (TASK-747). */
  function openChat(id: string): void {
    chat.show(id);
    if (tab === 'sohbet') render();
    else setTab('sohbet');
    if (!o.capture) chat.el.querySelector<HTMLElement>('.mar-chat-head h3')?.focus();
  }

  const onTabs = (e: MouseEvent): void => {
    const t = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as
      AdminTab | undefined;
    if (t) setTab(t);
  };
  const onTabKey = (e: KeyboardEvent): void => {
    const all = [...tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]')];
    const to = tabStep(e.key, all.indexOf(e.target as HTMLButtonElement), all.length);
    if (to === null || e.ctrlKey || e.metaKey || e.altKey) return;
    // the camera uses the arrows too
    e.preventDefault();
    e.stopPropagation();
    all[to].focus();
    setTab(all[to].dataset.tab as AdminTab);
  };
  const onSearch = (): void => {
    if (tab === 'sessionlar') {
      jobs.query = search.value;
      return render();
    }
    kbQuery = search.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      // a KB search from the projects shows its hits
      const searching = kbQuery.trim().length >= A.search.minChars;
      if (tab === 'projeler' && searching) tab = 'hafiza';
      if (summary() && searching) view = 'dosyalar';
      kb.search(kbQuery);
    }, A.search.debounceMs);
  };
  const onViews = (e: MouseEvent): void => {
    const v = (e.target as Element).closest<HTMLElement>('[data-view]')?.dataset.view;
    if (!v || v === view) return;
    view = v as typeof view;
    if (view === 'dosyalar') kb.retry();
    render();
  };
  const onSessViews = (e: MouseEvent): void => {
    const v = (e.target as Element).closest<HTMLElement>('[data-sview]')?.dataset.sview;
    if (!v || v === sessView) return;
    sessView = v as typeof sessView;
    // files edited by hand since the snapshot; a bridge without the studio does not know the command
    if (v === 'studyo' && o.store.studio) o.store.send({ type: 'studio', op: 'list' });
    render();
  };
  viewsEl.addEventListener('click', onViews);
  sessViewsEl.addEventListener('click', onSessViews);
  tabsEl.addEventListener('click', onTabs);
  tabsEl.addEventListener('keydown', onTabKey);
  search.addEventListener('input', onSearch);
  syncSearch();

  return {
    el,
    show(spec) {
      const { tab: t, arg } = adminSpec(spec);
      if (A.tabs.some(([id]) => id === t)) tab = t as AdminTab;
      if (t === 'sessionlar') {
        // `sessionlar:@zamanli[,<ScheduleView.show>]`, `sessionlar:@studyo[,<StudioView.show>]`,
        // `sessionlar:@is,<job id>` (TASK-744); `@menu|@cevap|@tekrar,<job id>` and
        // `@sabit|@arsiv,<id~id>` (TASK-745, `JobsTab.show`)
        const m = /^@(zamanli|studyo|is|menu|cevap|tekrar|sabit|arsiv)(?:,(.*))?$/.exec(arg);
        sessView = m?.[1] === 'zamanli' || m?.[1] === 'studyo' ? m[1] : 'liste';
        jobs.query = m ? '' : arg;
        if (m?.[1] === 'is') jobs.open(m[2] ?? '');
        else if (sessView !== 'liste') {
          if (m?.[2]) (sessView === 'studyo' ? studio : schedule).show(m[2]);
        } else if (m) jobs.show(m[1] as JobsShow, m[2] ?? '');
      }
      // `sohbet:<conversation id>|@new|@off` (TASK-743)
      if (t === 'sohbet') chat.show(arg);
      // `raporlar:<KbFile.path>` opens that file; `raporlar` and `raporlar:@…` the computed report
      if (t === 'raporlar') {
        view = arg && !arg.startsWith('@') ? 'dosyalar' : 'ozet';
        if (view === 'ozet') report.show(arg);
      }
      syncSearch();
      if (arg && kbShown()) kb.openPath(arg);
      else if (o.active()) render();
      if (arg && tab === 'projeler') {
        // `projeler:<id>` asks to remove it, `projeler:<id>,<island>` opens its start form,
        // `projeler:@marka,<BrandView.show>` a brand's knowledge (TASK-738)
        const [id, isle] = arg.split(',');
        if (id === '@marka') projects.showBrand(arg.slice(id.length + 1));
        else if (isle) projects.openStart(id, isle);
        else projects.confirmRemove(id);
      }
    },
    render,
    // TASK-749: the conversation whose route the map shows; '' on another tab
    mapFocus: () => (tab === 'sohbet' ? chat.current() || null : ''),
    back: () =>
      tab === 'sohbet'
        ? chat.back()
        : tab === 'projeler'
          ? projects.back()
          : tab === 'sessionlar' && sessionViews[sessView].back(),
    refresh() {
      if (tab === 'sohbet' || tab === 'projeler' || tab === 'sessionlar' || summary()) render();
      else {
        renderCount();
        renderAlert();
      }
    },
    settled: () => kb.settled(),
    dispose() {
      if (searchTimer) clearTimeout(searchTimer);
      tabsEl.removeEventListener('click', onTabs);
      tabsEl.removeEventListener('keydown', onTabKey);
      viewsEl.removeEventListener('click', onViews);
      sessViewsEl.removeEventListener('click', onSessViews);
      report.dispose();
      schedule.dispose();
      studio.dispose();
      chat.dispose();
      search.removeEventListener('input', onSearch);
      projects.dispose();
      jobs.dispose();
      kb.dispose();
      el.remove();
    },
  };
}
