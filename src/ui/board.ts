import { ADMIN as A, type AdminTab } from '../content/fleet.ts';
import { FRAME, type FrameSection } from '../content/frame.ts';
import { TODAY } from '../content/inbox.ts';
import { MORNING } from '../content/morning.ts';
import { REPORT as R } from '../content/report.ts';
import { SCHEDULE as S } from '../content/schedule.ts';
import { STUDIO } from '../content/studio.ts';
import { adminSpec } from '../core/params.ts';
import { hasUnread } from '../fleet/chat-view.ts';
import { tabStep } from '../fleet/rows.ts';
import { needsLook } from '../fleet/schedule-view.ts';
import type { ThemeId } from '../world/types.ts';
import { createChatTab } from './board-chat.ts';
import type { BoardContext } from './board-context.ts';
import { createJobsTab, type JobsHome, type JobsShow } from './board-jobs.ts';
import { createKbView, type KbTab } from './board-kb.ts';
import { createNewView } from './board-new.ts';
import { createProjectsTab } from './board-projects.ts';
import { createReportView } from './board-report.ts';
import { createScheduleView } from './board-schedule.ts';
import { createStudioView } from './board-studio.ts';
import type { Give } from './give.ts';
import { escHtml as esc } from './md.ts';
import { createTodayPage } from './today.ts';

/**
 * The full panel (TASK-756, D-243; the wide mode of TASK-720): a named menu and the screens it opens.
 * This file is the frame: which screen stands where. The screens keep their own files and the ids of
 * their links (`admin=`).
 *
 *   Bugün     — the inbox, then what runs and what finished today (`today.ts`); a job opens in its place
 *   İşler     — the board (`sessionlar`), or the timeline
 *   Sohbet    — conversations
 *   Dosyalar  — Projeler, Hafıza, Bilgi, Raporlar (its two views: the computed report, the files)
 *   Ayarlar   — Zamanlanmış, Agent · Skill (`sessionlar:@zamanli`, `:@studyo`)
 *
 * "Yeni iş ver" (`yeni`, TASK-758) is a page of its own, opened from any of them; it goes back there.
 */
export interface Board {
  el: HTMLElement;
  /** The menu; the panel puts it beside the screens or, on a phone, under them. */
  menu: HTMLElement;
  /** Name of the open section. */
  title(): string;
  /** The title on screen: Bugün says what waits for the user (TASK-757). */
  heading(): string;
  /** Bugün is on screen, no job over it: the inbox stands in it. */
  today(): boolean;
  /** The page "Yeni iş ver" is open: the steps of giving a job stand in it. */
  newOpen(): boolean;
  /** The timeline is on screen (while the panel is). */
  line(): boolean;
  /** Work waiting for the user: the number in the menu. */
  /** The number beside Bugün; `hint` says what it is made of. */
  setWaiting(n: number, hint: string): void;
  /** The menu runs left to right (a phone). */
  setMenuRow(row: boolean): void;
  /** The page "Yeni iş ver", with this text in its box; nothing is sent. */
  compose(text: string): boolean;
  /** `bugun`, `yeni` or `<tab>[:<arg>]` (`admin=`): a KB tab opens the `KbFile.path`, `sessionlar` searches the arg. */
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

/** What is on screen: a tab of the links, Bugün, or the page "Yeni iş ver". */
type Tab = AdminTab | 'bugun' | 'yeni';
type SessView = 'liste' | 'cizelge' | 'zamanli' | 'studyo';

const SETTINGS = [...S.views.filter(([id]) => id === 'zamanli'), STUDIO.view] as const;
const FILES = A.tabs.filter(([id]) => id !== 'sohbet' && id !== 'sessionlar');
const isKb = (t: Tab): t is KbTab =>
  t !== 'bugun' && t !== 'yeni' && t !== 'sohbet' && t !== 'projeler' && t !== 'sessionlar';

/**
 * `slots`: what a screen shows but does not own (the inbox, the timeline, the steps of a new job);
 * `give`: "Yeni iş ver" was pressed.
 */
export function createBoard(
  o: BoardContext & { iconFor(theme: ThemeId): string },
  slots: { inbox: HTMLElement; line: HTMLElement; steps: Give; give(): void },
): Board {
  const menu = document.createElement('nav');
  menu.className = 'mar-menu';
  menu.setAttribute('aria-label', FRAME.menuLabel);
  menu.innerHTML = `<div role="tablist" aria-orientation="vertical">${FRAME.sections
    .map(
      ([id, label]) =>
        `<button type="button" role="tab" data-sec="${id}" aria-selected="false"><span>${esc(label)}</span>${id === 'bugun' ? '<em hidden></em>' : ''}</button>`,
    )
    .join('')}</div>`;
  const menuList = menu.firstElementChild as HTMLElement;
  const secBtns = [...menu.querySelectorAll<HTMLButtonElement>('[data-sec]')];
  const secBtn = (id: FrameSection): HTMLButtonElement =>
    secBtns.find((b) => b.dataset.sec === id) as HTMLButtonElement;
  const waitEl = menu.querySelector('em') as HTMLElement;

  const el = document.createElement('div');
  el.className = 'mar-board';
  const row = (cls: string, label: string, btns: readonly (readonly [string, string])[]): string =>
    `<div class="mar-sub ${cls}" role="group" aria-label="${esc(label)}" hidden>${btns
      .map(
        ([id, text]) =>
          `<button type="button" data-sub="${id}" aria-pressed="false">${esc(text)}</button>`,
      )
      .join('')}</div>`;
  el.innerHTML = `
    <div class="mar-board-bar">
      ${row('mar-sub-files', FRAME.filesLabel, FILES)}
      ${row('mar-sub-set', FRAME.settingsLabel, SETTINGS)}
      ${row('mar-sub-jobs', FRAME.sections[1][1], [
        ['liste', FRAME.toList],
        ['cizelge', FRAME.toLine],
      ])}
      <div class="mar-rep-views" role="group" aria-label="${esc(R.viewsLabel)}" hidden>${R.views
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-view="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</div>
      <input class="mar-admin-search" type="search" spellcheck="false" autocomplete="off">
    </div>
    <div class="mar-admin-body"><div class="mar-today"></div></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const search = q<HTMLInputElement>('.mar-admin-search');
  const bar = q<HTMLElement>('.mar-board-bar');
  const body = q<HTMLElement>('.mar-admin-body');
  const todayEl = q<HTMLElement>('.mar-today');
  const viewsEl = q<HTMLElement>('.mar-rep-views');
  const subs = {
    dosyalar: q<HTMLElement>('.mar-sub-files'),
    ayarlar: q<HTMLElement>('.mar-sub-set'),
    isler: q<HTMLElement>('.mar-sub-jobs'),
  };
  const schedBtn = q<HTMLElement>('[data-sub="zamanli"]');

  let tab: Tab = 'bugun';
  /** The last screen of Dosyalar: the menu opens it again. */
  let filesTab: AdminTab = 'projeler';
  let setView: SessView = 'zamanli';
  let waiting = -1;
  let kbQuery = '';
  /** The view of the Raporlar tab. */
  let view: (typeof R.views)[number][0] = 'ozet';
  /** The view of the `sessionlar` tab: two of them stand in İşler, two in Ayarlar. */
  let sessView: SessView = 'liste';
  /** Back from a job to Bugün: the job whose row takes the keyboard. */
  let standOn: string | null = null;
  /** Where "Yeni iş ver" was opened from. */
  let before: Tab = 'bugun';
  const section = (t: Tab = tab): FrameSection =>
    t === 'yeni'
      ? section(before)
      : t === 'bugun' || t === 'sohbet'
        ? t
        : t !== 'sessionlar'
          ? 'dosyalar'
          : sessView === 'zamanli' || sessView === 'studyo'
            ? 'ayarlar'
            : 'isler';
  const summary = (): boolean => tab === 'raporlar' && view === 'ozet';
  const kbShown = (): boolean => isKb(tab) && !summary();
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const projects = createProjectsTab(o, (id) => openChat(id));
  const jobs = createJobsTab(
    { ...o, openChat: (id) => openChat(id), give: slots.give },
    projects.projects,
  );
  bar.append(jobs.tools);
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
  const nameOf = (id: FrameSection): string =>
    (FRAME.sections.find(([x]) => x === id) ?? FRAME.sections[0])[1];
  const newJob = createNewView({
    ...o,
    give: slots.steps,
    from: () => nameOf(section()),
    onBack: () => leaveNew(),
    onChange: () => o.onSection(),
  });
  const today = createTodayPage(
    {
      ...o,
      give: slots.give,
      archive: () => jobs.archived(),
      openJob(id) {
        jobs.open(id);
        showOverToday();
      },
      retry(id) {
        jobs.show('tekrar', id);
        jobs.render();
        showOverToday();
      },
      all(column) {
        setSessView('liste');
        o.onSection();
        const head = jobs.el.querySelector<HTMLElement>(
          `[data-col="${column === 'finished' ? 'done' : column}"] h3`,
        );
        if (!o.capture) head?.focus();
      },
    },
    slots.inbox,
  );
  todayEl.append(today.el);
  /** The job page opened from Bugün goes back there. */
  const todayHome: JobsHome = {
    back: TODAY.back,
    backLabel: TODAY.backLabel,
    leave(id) {
      standOn = id;
      o.onSection();
    },
  };
  /** And the one opened from a bar of the timeline (TASK-759). */
  const lineHome: JobsHome = {
    back: FRAME.toLine,
    backLabel: FRAME.backToLine,
    leave(id) {
      o.onSection();
      if (o.capture) return;
      const bars = [...slots.line.querySelectorAll<HTMLElement>('[data-sid]')];
      const of = (b: HTMLElement): string | undefined =>
        o.store.sessions.get(b.dataset.sid as string)?.requestId;
      (bars.find((b) => of(b) === id) ?? secBtn('isler')).focus({ preventScroll: true });
    },
  };
  function showOverToday(): void {
    o.onSection();
    if (!o.capture) focusJobPage();
  }
  function focusJobPage(): void {
    [...jobs.el.querySelectorAll<HTMLElement>('.mar-job-title')]
      .find((e) => !e.closest('[hidden]'))
      ?.focus({ preventScroll: true });
  }
  kb.el.hidden = true;
  report.el.hidden = true;
  body.append(
    chat.el,
    projects.el,
    jobs.el,
    slots.line,
    schedule.el,
    studio.el,
    kb.el,
    report.el,
    newJob.el,
  );

  const title = (): string => (tab === 'yeni' ? FRAME.newJob : nameOf(section()));
  const onTodayPage = (): boolean => tab === 'bugun' && !jobs.covering;

  /**
   * A mark on the menu and on the view: a task was switched off by the bridge, or all have stopped. And
   * on Sohbet: a morning summary nobody has opened (TASK-751).
   */
  const renderAlert = (): void => {
    const on = needsLook(o.store.schedules);
    for (const b of [secBtn('ayarlar'), schedBtn]) {
      b.classList.toggle('mar-sch-dot', on);
      if (on) b.title = S.alert;
      else b.removeAttribute('title');
    }
    const news = hasUnread(o.store.chat);
    const chatBtn = secBtn('sohbet');
    chatBtn.classList.toggle('mar-sch-dot', news);
    if (news) chatBtn.title = MORNING.unreadTab;
    else chatBtn.removeAttribute('title');
  };
  function render(): void {
    const sec = section();
    if (sec === 'dosyalar') filesTab = tab as AdminTab;
    if (sec === 'ayarlar') setView = sessView;
    for (const b of secBtns) {
      const on = b.dataset.sec === sec;
      b.setAttribute('aria-selected', String(on));
      // one Tab stop for the menu; the arrows walk it
      b.tabIndex = on ? 0 : -1;
    }
    for (const [id, e] of Object.entries(subs)) e.hidden = id !== sec;
    const sub = tab === 'sessionlar' ? sessView : tab;
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-sub]'))
      b.setAttribute('aria-pressed', String(b.dataset.sub === sub));

    const board = tab === 'sessionlar' && sessView === 'liste';
    const onToday = tab === 'bugun';
    const onLine = tab === 'sessionlar' && sessView === 'cizelge';
    jobs.home = onToday ? todayHome : onLine ? lineHome : null;
    const over = (onToday || onLine) && jobs.covering;
    // the one job page and the one inbox: an approval has one guarded place
    const host = onToday ? todayEl : body;
    if ((board || over) && jobs.el.parentElement !== host) host.append(jobs.el);
    todayEl.hidden = !onToday;
    today.el.hidden = over;
    chat.el.hidden = tab !== 'sohbet';
    newJob.el.hidden = tab !== 'yeni';
    projects.el.hidden = tab !== 'projeler';
    jobs.el.hidden = !board && !over;
    slots.line.hidden = !onLine || over;
    schedule.el.hidden = tab !== 'sessionlar' || sessView !== 'zamanli';
    studio.el.hidden = tab !== 'sessionlar' || sessView !== 'studyo';
    // the search is the list's
    search.hidden = tab === 'bugun' || tab === 'yeni' || tab === 'sohbet' || tab === 'sessionlar';
    // İşler has its own search; an open job stands alone, with its way back
    const syncTools = (): void => {
      jobs.tools.hidden = !board || jobs.covering;
      bar.hidden =
        tab === 'bugun' ||
        tab === 'yeni' ||
        tab === 'sohbet' ||
        ((board || onLine) && jobs.covering);
    };
    syncTools();
    const fresh = kb.el.hidden === true;
    kb.el.hidden = !kbShown();
    report.el.hidden = !summary();
    viewsEl.hidden = tab !== 'raporlar';
    for (const b of viewsEl.querySelectorAll<HTMLButtonElement>('[data-view]'))
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    renderAlert();
    if (tab === 'sohbet') chat.render();
    else if (tab === 'projeler') projects.render();
    else if (onToday) {
      if (over) {
        const had = jobs.el.contains(document.activeElement);
        jobs.render();
        if (jobs.covering) return;
        // the job is gone, or its form was sent
        jobs.el.hidden = true;
        today.el.hidden = false;
        if (had) standOn ??= '';
      }
      today.render();
      const id = standOn;
      standOn = null;
      if (id !== null && !o.capture) today.focusJob(id);
    } else if (board) {
      jobs.render();
      // the job may be gone, or just opened by its own form
      syncTools();
    } else if (over) {
      jobs.render();
      if (!jobs.covering) {
        jobs.el.hidden = true;
        slots.line.hidden = false;
        syncTools();
      }
    } else if (tab === 'sessionlar') {
      if (sessView === 'zamanli') schedule.render();
      else if (sessView === 'studyo') studio.render();
    } else if (summary()) report.render();
    else if (tab === 'yeni') newJob.render();
    else kb.render(tab as KbTab, fresh);
  }
  /** The search field shows the active tab's text: the sessions query or the KB search. */
  function syncSearch(): void {
    if (search.value !== kbQuery) search.value = kbQuery;
    search.placeholder = A.search.placeholder;
    search.setAttribute('aria-label', A.search.placeholder);
  }
  /** "Yeni iş ver" opened, and left for the page it was opened from. */
  const openNew = (): void => {
    if (tab !== 'yeni') before = tab;
    tab = 'yeni';
  };
  function leaveNew(): void {
    setTab(before);
    o.onSection();
    if (!o.capture) secBtn(section()).focus({ preventScroll: true });
  }
  const setTab = (t: Tab): void => {
    if (t === tab) return;
    // a job opened from Bugün is closed with it
    if (jobs.covering) jobs.query = '';
    tab = t;
    // no search field there: nothing may be filtered unseen
    if (t === 'bugun') jobs.query = '';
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

  const setSessView = (v: SessView): void => {
    // files edited by hand since the snapshot; a bridge without the studio does not know the command
    if (v === 'studyo' && sessView !== v && o.store.studio)
      o.store.send({ type: 'studio', op: 'list' });
    sessView = v;
    if (tab === 'sessionlar') render();
    else setTab('sessionlar');
  };
  const openSection = (id: FrameSection): void => {
    // the menu leads to the page, not to the job over it
    if ((id === 'bugun' || id === 'isler') && jobs.covering) jobs.query = '';
    if (id === 'bugun' || id === 'sohbet') setTab(id);
    else if (id === 'dosyalar') setTab(filesTab);
    else setSessView(id === 'ayarlar' ? setView : 'liste');
    o.onSection();
  };
  const onMenu = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('[data-sec]');
    if (b) openSection(b.dataset.sec as FrameSection);
  };
  const onMenuKey = (e: KeyboardEvent): void => {
    const key = { ArrowDown: 'ArrowRight', ArrowUp: 'ArrowLeft' }[e.key] ?? e.key;
    const to = tabStep(key, secBtns.indexOf(e.target as HTMLButtonElement), secBtns.length);
    if (to === null || e.ctrlKey || e.metaKey || e.altKey) return;
    // the camera uses the arrows too
    e.preventDefault();
    e.stopPropagation();
    secBtns[to].focus();
    openSection(secBtns[to].dataset.sec as FrameSection);
  };
  const onSub = (e: MouseEvent): void => {
    const v = (e.target as Element).closest<HTMLElement>('[data-sub]')?.dataset.sub;
    // the way back from a job stood where this bar comes up
    if (!v || e.detail > 1) return;
    if (FILES.some(([id]) => id === v)) setTab(v as AdminTab);
    else setSessView(v as SessView);
    o.onSection();
  };
  const onSearch = (): void => {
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
  viewsEl.addEventListener('click', onViews);
  menu.addEventListener('click', onMenu);
  menuList.addEventListener('keydown', onMenuKey);
  const onBarDown = (e: MouseEvent): void => {
    if (e.detail > 1 && !(e.target as Element).closest('input')) e.preventDefault();
  };
  bar.addEventListener('click', onSub);
  bar.addEventListener('mousedown', onBarDown);
  search.addEventListener('input', onSearch);
  syncSearch();

  return {
    el,
    menu,
    title,
    heading: () => (onTodayPage() ? today.title() : title()),
    today: onTodayPage,
    newOpen: () => tab === 'yeni',
    line: () => tab === 'sessionlar' && sessView === 'cizelge',
    setWaiting(n, hint) {
      if (secBtn('bugun').title !== hint) secBtn('bugun').title = hint;
      if (n === waiting) return;
      waiting = n;
      waitEl.hidden = !n;
      waitEl.textContent = String(n);
      const b = secBtn('bugun');
      if (n) b.setAttribute('aria-label', `${FRAME.sections[0][1]}, ${FRAME.waiting(n)}`);
      else b.removeAttribute('aria-label');
    },
    setMenuRow(on) {
      menuList.setAttribute('aria-orientation', on ? 'horizontal' : 'vertical');
    },
    compose(text) {
      openNew();
      slots.steps.write(text);
      render();
      return true;
    },
    show(spec) {
      const { tab: t, arg } = adminSpec(spec);
      if (t === 'bugun') {
        tab = t;
        jobs.query = '';
        // `bugun:@is,<job id>`: a job opened from there (TASK-757)
        const m = /^@is,(.+)$/.exec(arg);
        if (m) jobs.open(m[1]);
      }
      // `yeni`, `yeni:<Give.show>`
      if (t === 'yeni') {
        openNew();
        slots.steps.show(arg);
      }
      if (A.tabs.some(([id]) => id === t)) tab = t as AdminTab;
      if (t === 'sessionlar') {
        // `sessionlar:@cizelge` (TASK-756, the timeline),
        // `sessionlar:@zamanli[,<ScheduleView.show>]`, `sessionlar:@studyo[,<StudioView.show>]`,
        // `sessionlar:@is,<job id>` (TASK-744); `@menu|@cevap|@tekrar,<job id>` and
        // `@sabit|@arsiv,<id~id>` (TASK-745, `JobsTab.show`)
        // `sessionlar:@cizelge,<job id>`: a job opened from the timeline (TASK-759)
        const m = /^@(cizelge|zamanli|studyo|is|menu|cevap|tekrar|sabit|arsiv)(?:,(.*))?$/.exec(
          arg,
        );
        sessView =
          m?.[1] === 'cizelge' || m?.[1] === 'zamanli' || m?.[1] === 'studyo' ? m[1] : 'liste';
        jobs.query = m ? '' : arg;
        if (m?.[1] === 'is' || (m?.[1] === 'cizelge' && m[2])) jobs.open(m[2] ?? '');
        else if (sessView === 'zamanli' || sessView === 'studyo') {
          if (m?.[2]) (sessView === 'studyo' ? studio : schedule).show(m[2]);
        } else if (m && sessView === 'liste') jobs.show(m[1] as JobsShow, m[2] ?? '');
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
      else if (o.active()) {
        render();
        // from a bar of the timeline: the keyboard goes along
        if (tab === 'sessionlar' && jobs.home && jobs.covering && !o.capture) focusJobPage();
      }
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
    mapFocus: () =>
      tab === 'sohbet' ? chat.current() || null : tab === 'yeni' ? (slots.steps.focus() ?? '') : '',
    back: () => {
      if (tab === 'yeni') {
        if (!newJob.back()) leaveNew();
        return true;
      }
      if (tab === 'sohbet') return chat.back();
      if (tab === 'projeler') return projects.back();
      if (tab === 'bugun') return jobs.back();
      if (tab !== 'sessionlar') return false;
      return sessView === 'zamanli'
        ? schedule.back()
        : sessView === 'studyo'
          ? studio.back()
          : jobs.back();
    },
    refresh() {
      if (!isKb(tab) || summary()) render();
      else renderAlert();
    },
    settled: async () => {
      await kb.settled();
      await jobs.settled();
    },
    dispose() {
      if (searchTimer) clearTimeout(searchTimer);
      menu.removeEventListener('click', onMenu);
      menuList.removeEventListener('keydown', onMenuKey);
      viewsEl.removeEventListener('click', onViews);
      bar.removeEventListener('click', onSub);
      bar.removeEventListener('mousedown', onBarDown);
      report.dispose();
      schedule.dispose();
      studio.dispose();
      chat.dispose();
      newJob.dispose();
      search.removeEventListener('input', onSearch);
      today.dispose();
      projects.dispose();
      jobs.dispose();
      kb.dispose();
      menu.remove();
      el.remove();
    },
  };
}
