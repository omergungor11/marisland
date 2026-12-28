import { FILES, SETTINGS, type SettingsView } from '../content/files.ts';
import { FRAME, type FrameSection } from '../content/frame.ts';
import { TODAY } from '../content/inbox.ts';
import { MORNING } from '../content/morning.ts';
import { SCHEDULE as S } from '../content/schedule.ts';
import { adminSpec } from '../core/params.ts';
import { hasUnread } from '../fleet/chat-view.ts';
import { tabStep } from '../fleet/rows.ts';
import { needsLook } from '../fleet/schedule-view.ts';
import type { ThemeId } from '../world/types.ts';
import { createChatTab } from './board-chat.ts';
import type { BoardContext } from './board-context.ts';
import { createJobsTab, type JobsHome, type JobsShow } from './board-jobs.ts';
import { createLookView } from './board-look.ts';
import { createNewView } from './board-new.ts';
import { createScheduleView } from './board-schedule.ts';
import { createStudioView } from './board-studio.ts';
import { createFilesPage } from './files.ts';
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
 *   Dosyalar  — one list of projects, brands, notes, knowledge and reports (`files.ts`, TASK-760)
 *   Ayarlar   — Zamanlanmış işler, Agent'lar ve skill'ler, Görüntü ve ses (`sessionlar:@zamanli`,
 *               `:@studyo`, `:@goruntu`)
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
  /** Jobs put away by the user. */
  archived(): ReadonlySet<string>;
  /** Work waiting for the user: the number in the menu. */
  /** The number beside Bugün; `hint` says what it is made of. */
  setWaiting(n: number, hint: string): void;
  /** The menu runs left to right (a phone). */
  setMenuRow(row: boolean): void;
  /** The page "Yeni iş ver", with this text in its box; nothing is sent. */
  compose(text: string): boolean;
  /**
   * `bugun`, `yeni` or `<tab>[:<arg>]` (`admin=`): `sessionlar` searches the arg; `dosyalar` and the four
   * old tabs it took over (`projeler`, `hafiza`, `bilgi`, `raporlar`) are `FilesPage.show`.
   */
  show(spec: string): void;
  /** Esc inside the card: true when a tab closed a question or stepped back a level itself. */
  back(): boolean;
  /** TASK-749: the open conversation's id, '' when another tab is open, null: no conversation. */
  mapFocus(): string | null;
  render(): void;
  /** The store changed. */
  refresh(): void;
  settled(): Promise<void>;
  dispose(): void;
}

/**
 * What is on screen; İşler and Ayarlar are views of `sessionlar`, as their links are. `yeni`: the page
 * "Yeni iş ver".
 */
type Tab = 'bugun' | 'sessionlar' | 'sohbet' | 'dosyalar' | 'yeni';
type SessView = 'liste' | 'cizelge' | SettingsView;

/** Tabs whose links Dosyalar answers. */
const FILE_LINKS: readonly string[] = ['dosyalar', 'projeler', 'hafiza', 'bilgi', 'raporlar'];
const isSetting = (v: SessView): v is SettingsView => v !== 'liste' && v !== 'cizelge';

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
  const row = (
    cls: string,
    label: string,
    btns: readonly (readonly [string, string, string?])[],
  ): string =>
    `<div class="mar-sub ${cls}" role="group" aria-label="${esc(label)}" hidden>${btns
      .map(
        ([id, text, rest = '']) =>
          `<button type="button" data-sub="${id}" aria-pressed="false"${rest ? ` aria-label="${esc(text + rest)}"` : ''}>${esc(text)}${rest ? `<span>${esc(rest)}</span>` : ''}</button>`,
      )
      .join('')}</div>`;
  el.innerHTML = `
    <div class="mar-board-bar">
      ${row('mar-sub-set', FRAME.settingsLabel, SETTINGS.views)}
      ${row('mar-sub-jobs', FRAME.sections[1][1], [
        ['liste', FRAME.toList],
        ['cizelge', FRAME.toLine],
      ])}
    </div>
    <div class="mar-admin-body"><div class="mar-today"></div></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const bar = q<HTMLElement>('.mar-board-bar');
  const body = q<HTMLElement>('.mar-admin-body');
  const todayEl = q<HTMLElement>('.mar-today');
  const subs = {
    ayarlar: q<HTMLElement>('.mar-sub-set'),
    isler: q<HTMLElement>('.mar-sub-jobs'),
  };
  const schedBtn = q<HTMLElement>('[data-sub="zamanli"]');

  let tab: Tab = 'bugun';
  /** The last view of Ayarlar: the menu opens it again. */
  let setView: SettingsView = 'zamanli';
  let waiting = -1;
  /** The view of the `sessionlar` tab: two of them stand in İşler, the rest in Ayarlar. */
  let sessView: SessView = 'liste';
  /** Back from a job to Bugün: the job whose row takes the keyboard. */
  let standOn: string | null = null;
  /** Where "Yeni iş ver" was opened from. */
  let before: Exclude<Tab, 'yeni'> = 'bugun';
  const section = (): FrameSection => {
    const t = tab === 'yeni' ? before : tab;
    return t !== 'sessionlar' ? t : isSetting(sessView) ? 'ayarlar' : 'isler';
  };

  const rowCtx = { ...o, openSession: (id: string) => openJobOf(id) };
  const files = createFilesPage(rowCtx, (id) => openChat(id));
  const jobs = createJobsTab(
    { ...o, openChat: (id) => openChat(id), give: slots.give },
    files.projects,
  );
  bar.append(jobs.tools);
  const schedule = createScheduleView(
    { ...rowCtx, openChat: (id) => openChat(id) },
    files.projects,
  );
  const studio = createStudioView(o);
  const chat = createChatTab({ ...o, openJob: (id) => openJob(id) }, files.projects);
  const look = createLookView();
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
  /**
   * From a row of a project's page, of the report or of a scheduled job (TASK-761): the job opens in the
   * place of that page, and the way back stands on the row again. `rowKey`: its `data-k`.
   */
  let rowKey = '';
  const rowHome = (page: { el: HTMLElement }, back: () => string): JobsHome => ({
    get back() {
      return back();
    },
    get backLabel() {
      return FILES.backLabel(back());
    },
    leave() {
      const k = rowKey;
      rowKey = '';
      o.onSection();
      if (o.capture) return;
      const at = [...page.el.querySelectorAll<HTMLElement>('[data-k]')].find(
        (e) => e.dataset.k === k && e.offsetParent,
      );
      (at ?? secBtn(section())).focus();
    },
  });
  const filesHome = rowHome(files, () => files.heading());
  const schedHome = rowHome(schedule, () => S.title);
  function openJobOf(sid: string): void {
    const job = o.store.sessions.get(sid)?.requestId;
    // older than what the store keeps: only its own page may still know it
    if (!job) return o.openSession(sid);
    const a = document.activeElement;
    rowKey = a instanceof HTMLElement ? (a.dataset.k ?? '') : '';
    jobs.open(job);
    showOverToday();
  }
  function showOverToday(): void {
    o.onSection();
    if (!o.capture) focusJobPage();
  }
  function focusJobPage(): void {
    [...jobs.el.querySelectorAll<HTMLElement>('.mar-job-title')]
      .find((e) => !e.closest('[hidden]'))
      ?.focus({ preventScroll: true });
  }
  body.append(chat.el, jobs.el, slots.line, files.el, schedule.el, studio.el, look.el, newJob.el);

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
    if (isSetting(sessView) && sec === 'ayarlar') setView = sessView;
    for (const b of secBtns) {
      const on = b.dataset.sec === sec;
      b.setAttribute('aria-selected', String(on));
      // one Tab stop for the menu; the arrows walk it
      b.tabIndex = on ? 0 : -1;
    }
    for (const [id, e] of Object.entries(subs)) e.hidden = id !== sec;
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-sub]'))
      b.setAttribute('aria-pressed', String(b.dataset.sub === sessView));

    const board = tab === 'sessionlar' && sessView === 'liste';
    const onToday = tab === 'bugun';
    const onLine = tab === 'sessionlar' && sessView === 'cizelge';
    const onFiles = tab === 'dosyalar';
    const onSched = tab === 'sessionlar' && sessView === 'zamanli';
    jobs.home = onToday
      ? todayHome
      : onLine
        ? lineHome
        : onFiles
          ? filesHome
          : onSched
            ? schedHome
            : null;
    const over = jobs.home !== null && jobs.covering;
    // the one job page and the one inbox: an approval has one guarded place
    const host = onToday ? todayEl : body;
    if ((board || over) && jobs.el.parentElement !== host) host.append(jobs.el);
    todayEl.hidden = !onToday;
    today.el.hidden = over;
    chat.el.hidden = tab !== 'sohbet';
    newJob.el.hidden = tab !== 'yeni';
    files.el.hidden = !onFiles || over;
    jobs.el.hidden = !board && !over;
    slots.line.hidden = !onLine || over;
    schedule.el.hidden = !onSched || over;
    studio.el.hidden = tab !== 'sessionlar' || sessView !== 'studyo';
    look.el.hidden = tab !== 'sessionlar' || sessView !== 'goruntu';
    // an open job stands alone, with its way back
    const syncTools = (): void => {
      jobs.tools.hidden = !board || jobs.covering;
      bar.hidden = tab !== 'sessionlar' || jobs.covering;
    };
    syncTools();
    renderAlert();
    if (tab === 'sohbet') chat.render();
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
        const page = onLine ? slots.line : onFiles ? files.el : schedule.el;
        page.hidden = false;
        syncTools();
        if (onFiles) files.render();
        else if (onSched) schedule.render();
      }
    } else if (onFiles) files.render();
    else if (tab === 'sessionlar') {
      if (onSched) schedule.render();
      else if (sessView === 'studyo') studio.render();
      else if (sessView === 'goruntu') look.render();
    } else if (tab === 'yeni') newJob.render();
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
    if (t === 'dosyalar') files.enter();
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
    if (id === 'bugun' && !onTodayPage()) jobs.query = '';
    if ((id === 'isler' || id === 'ayarlar') && jobs.covering) jobs.open('');
    if (id === 'dosyalar' && tab === id) {
      if (jobs.covering) jobs.open('');
      files.home();
    }
    if (id === 'bugun' || id === 'sohbet' || id === 'dosyalar') setTab(id);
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
    if (!v) return;
    setSessView(v as SessView);
    o.onSection();
  };
  menu.addEventListener('click', onMenu);
  menuList.addEventListener('keydown', onMenuKey);
  bar.addEventListener('click', onSub);

  return {
    el,
    menu,
    title,
    heading: () => (onTodayPage() ? today.title() : title()),
    today: onTodayPage,
    newOpen: () => tab === 'yeni',
    line: () => tab === 'sessionlar' && sessView === 'cizelge',
    archived: () => jobs.archived(),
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
      if (t === 'sessionlar' || t === 'sohbet') tab = t;
      if (FILE_LINKS.includes(t)) {
        tab = 'dosyalar';
        jobs.query = '';
        files.show(t, arg);
      }
      if (t === 'sessionlar') {
        // `sessionlar:@cizelge` (TASK-756, the timeline),
        // `sessionlar:@zamanli[,<ScheduleView.show>]`, `sessionlar:@studyo[,<StudioView.show>]`,
        // `sessionlar:@goruntu` (TASK-760),
        // `sessionlar:@is,<job id>` (TASK-744); `@menu|@cevap|@tekrar,<job id>` and
        // `@sabit|@arsiv,<id~id>` (TASK-745, `JobsTab.show`), `@suz`,
        // `@ayrinti,<job id>` (TASK-759)
        // `sessionlar:@cizelge,<job id>`: a job opened from the timeline (TASK-759)
        const m =
          /^@(cizelge|zamanli|studyo|goruntu|is|menu|cevap|tekrar|sabit|arsiv|suz|ayrinti)(?:,(.*))?$/.exec(
            arg,
          );
        sessView =
          m?.[1] === 'cizelge' ||
          m?.[1] === 'zamanli' ||
          m?.[1] === 'studyo' ||
          m?.[1] === 'goruntu'
            ? m[1]
            : 'liste';
        jobs.query = m ? '' : arg;
        if (m?.[1] === 'is' || (m?.[1] === 'cizelge' && m[2])) jobs.open(m[2] ?? '');
        else if (sessView === 'zamanli' || sessView === 'studyo') {
          if (m?.[2]) (sessView === 'studyo' ? studio : schedule).show(m[2]);
        } else if (m && sessView === 'liste') jobs.show(m[1] as JobsShow, m[2] ?? '');
      }
      // `sohbet:<conversation id>|@new|@off` (TASK-743)
      if (t === 'sohbet') chat.show(arg);
      if (o.active()) {
        render();
        // from a bar of the timeline: the keyboard goes along
        if (tab === 'sessionlar' && jobs.home && jobs.covering && !o.capture) focusJobPage();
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
      if (tab === 'bugun' || jobs.covering) return jobs.back();
      if (tab === 'dosyalar') return files.back();
      return sessView === 'zamanli'
        ? schedule.back()
        : sessView === 'studyo'
          ? studio.back()
          : jobs.back();
    },
    refresh: render,
    async settled() {
      await files.settled();
      await jobs.settled();
    },
    dispose() {
      menu.removeEventListener('click', onMenu);
      menuList.removeEventListener('keydown', onMenuKey);
      bar.removeEventListener('click', onSub);
      schedule.dispose();
      studio.dispose();
      chat.dispose();
      newJob.dispose();
      today.dispose();
      files.dispose();
      jobs.dispose();
      menu.remove();
      el.remove();
    },
  };
}
