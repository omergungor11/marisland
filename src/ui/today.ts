import { CONTINUE } from '../content/continue.ts';
import { TODAY as T } from '../content/inbox.ts';
import { THEMES } from '../content/themes.ts';
import { syncKeyed } from '../fleet/rows.ts';
import { buildToday, todayTitle, type Today, type TodayRow } from '../fleet/today.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml } from './dom.ts';
import { missing } from './how.ts';
import { escHtml as esc } from './md.ts';

/**
 * Bugün (TASK-757, D-243): "what do I have to do now". The waiting jobs (the panel's one inbox
 * element), then what runs and what finished today, at most `TODAY.rows` each. A row opens the job;
 * nothing is stopped or answered from a row. What stands where is `fleet/today.ts`.
 */
export interface TodayPage {
  el: HTMLElement;
  /** The page's title, as of now. */
  title(): string;
  render(): void;
  /** Back from a job: the keyboard on its row, else on the page's first heading. */
  focusJob(id: string): void;
  dispose(): void;
}

export type TodayColumn = 'running' | 'finished';

export interface TodayOptions extends BoardContext {
  iconFor(theme: keyof typeof THEMES): string;
  openJob(id: string): void;
  /** The "try again" form of a job; nothing starts by itself. */
  retry(id: string): void;
  /** All of them, in İşler. */
  all(column: TodayColumn): void;
  /** "Yeni iş ver". */
  give(): void;
  /** Jobs put away in İşler. */
  archive(): ReadonlySet<string>;
}

/** One job as a row, here and in İşler (TASK-759): the whole row opens it, one button stands below. */
export interface JobRowEl {
  li: HTMLLIElement;
  open: HTMLButtonElement;
  /** "Tekrar dene" here; whatever the job needs first in İşler. */
  act: HTMLButtonElement;
}

export function makeJobRow(id: string): JobRowEl {
  const li = document.createElement('li');
  li.innerHTML = `<button class="mar-td-row" type="button" data-job="${esc(id)}" data-k="job:${esc(id)}"><span class="mar-td-disc" aria-hidden="true"></span><b></b><time></time><span class="mar-td-line"><i></i> <span></span></span></button><button class="mar-td-retry" type="button" hidden></button>`;
  const [open, act] = li.children as unknown as [HTMLButtonElement, HTMLButtonElement];
  return { li, open, act };
}

/** Its texts; `mark`: a word before the island. The button is the caller's. */
export function drawJobRow(
  o: Pick<TodayOptions, 'accents' | 'iconFor'>,
  { li, open }: JobRowEl,
  r: TodayRow,
  mark = '',
): void {
  const [disc, title, time, line] = open.children as unknown as HTMLElement[];
  if (disc.dataset.t !== r.island) {
    disc.dataset.t = r.island;
    disc.style.background = o.accents[r.island];
    disc.innerHTML = o.iconFor(r.island);
  }
  put(title, r.title);
  put(time, r.time);
  const name = THEMES[r.island].displayName;
  put(line.firstElementChild as HTMLElement, mark ? `${mark} · ${name}` : name);
  put(line.lastElementChild as HTMLElement, r.line);
  li.classList.toggle('mar-td-cut', r.cut);
}

const COLUMNS = ['running', 'finished'] as const satisfies readonly TodayColumn[];

export function createTodayPage(o: TodayOptions, inbox: HTMLElement): TodayPage {
  const el = document.createElement('div');
  el.className = 'mar-td';
  el.innerHTML = `
    <div class="mar-td-link" role="status" hidden></div>
    <p class="mar-td-calm" hidden>${esc(T.calm)}</p>
    <section class="mar-td-first" hidden><h3>${esc(T.first.title)}</h3><p>${esc(T.first.text)}</p><button class="mar-td-go" type="button" data-td="give">${esc(T.give)}</button></section>
    <div class="mar-td-cols">${COLUMNS.map(
      (c) =>
        `<section data-col="${c}" aria-labelledby="mar-td-h-${c}"><h3 id="mar-td-h-${c}" tabindex="-1"></h3><ul></ul><div class="mar-td-none" hidden></div><button class="mar-td-all" type="button" data-td="all" aria-label="${esc(T.allLabel[c])}">${esc(T.all)}</button></section>`,
    ).join('')}</div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const link = q<HTMLElement>('.mar-td-link');
  const calm = q<HTMLElement>('.mar-td-calm');
  const first = q<HTMLElement>('.mar-td-first');
  const cols = q<HTMLElement>('.mar-td-cols');
  const columns = COLUMNS.map((id) => {
    const s = q<HTMLElement>(`[data-col="${id}"]`);
    return {
      id,
      head: s.querySelector('h3') as HTMLElement,
      list: s.querySelector('ul') as HTMLUListElement,
      none: s.querySelector('.mar-td-none') as HTMLElement,
      all: s.querySelector('.mar-td-all') as HTMLButtonElement,
      rows: new Map<string, JobRowEl>(),
      order: [] as string[],
    };
  });

  const model = (): Today => {
    const now = o.now();
    return buildToday(o.store, now, o.tzMin(now), o.archive());
  };
  const draw = (row: JobRowEl, r: TodayRow): void => {
    drawJobRow(o, row, r);
    const { act } = row;
    act.hidden = !r.retry && !r.more;
    for (const k of ['retry', 'job']) delete act.dataset[k];
    // "Devam et" spends quota: the page says so first
    act.dataset[r.more ? 'job' : 'retry'] = r.id;
    const label = r.more ? CONTINUE.turns.go : T.retry;
    put(act, label);
    act.setAttribute('aria-label', r.more ? `${label}: ${r.title}` : T.retryLabel(r.title));
  };

  const render = (): void => {
    const t = model();
    const { waiting, running } = t.counts;
    link.hidden = t.link === 'on';
    if (t.link !== 'on') setHtml(link, missing(T.link[t.link], 'program'));
    // without a word from a bridge nothing is known: no zeros, no "nothing to do"
    const known = t.link !== 'none';
    if (inbox.parentElement !== el) cols.before(inbox);
    inbox.hidden = !known;
    first.hidden = !known || !t.first;
    // nothing runs either: that column says what to do next
    calm.hidden = t.link !== 'on' || waiting > 0 || !running;
    cols.hidden = !known || t.first;
    for (const c of columns) {
      const rows = t[c.id];
      const total = t.counts[c.id];
      put(c.head, T[c.id](total));
      c.order = syncKeyed(
        c.rows,
        c.order,
        rows.map((r) => r.id),
        {
          make: makeJobRow,
          insert: (n, ref) => c.list.insertBefore(n.li, ref ? ref.li : null),
          drop: (n) => n.li.remove(),
        },
      );
      for (const r of rows) draw(c.rows.get(r.id) as JobRowEl, r);
      c.none.hidden = total > 0;
      if (!total)
        setHtml(
          c.none,
          c.id === 'running'
            ? `<p>${esc(T.noRunning)}</p><button class="mar-td-go" type="button" data-td="give" data-k="give">${esc(T.give)}</button>`
            : `<p>${esc(T.noFinished)}</p><button class="mar-td-all" type="button" data-td="all" data-k="all">${esc(T.older)}</button>`,
        );
      c.all.hidden = total <= rows.length;
    }
  };

  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    // the second click of a double click must not press what the first one brought up
    if (!b || e.detail > 1) return;
    const { job, retry, td } = b.dataset;
    if (job) o.openJob(job);
    else if (retry) o.retry(retry);
    else if (td === 'give') o.give();
    else if (td === 'all')
      o.all((b.closest<HTMLElement>('[data-col]') as HTMLElement).dataset.col as TodayColumn);
  };
  /** A held key must not walk on into what comes up next. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };
  // the inbox has its own listeners: only what is this page's
  for (const part of [first, cols]) {
    part.addEventListener('click', onClick);
    part.addEventListener('keydown', onKey);
  }

  return {
    el,
    title: () => todayTitle(model()),
    render,
    focusJob(id) {
      const row = columns.map((c) => c.rows.get(id)).find(Boolean);
      const to = row?.open ?? columns.find((c) => !cols.hidden && c.head)?.head;
      to?.focus();
    },
    dispose() {
      for (const part of [first, cols]) {
        part.removeEventListener('click', onClick);
        part.removeEventListener('keydown', onKey);
      }
      el.remove();
    },
  };
}
