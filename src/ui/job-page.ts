import { CONTINUE } from '../content/continue.ts';
import { JOBS } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { jobView, kbPathOf, type JobAsk, type JobKind, type StepTech } from '../fleet/job-view.ts';
import type { Job, JobWait } from '../fleet/jobs.ts';
import { fileTitle } from '../fleet/files.ts';
import type { KbTreeResponse } from '../fleet/kb.ts';
import { askTail, logBlocks, runSummary } from '../fleet/log.ts';
import { syncKeyed } from '../fleet/rows.ts';
import type { BoardContext } from './board-context.ts';
import { createContinueForm } from './continue.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';
import { createSessionLog } from './session-log.ts';

const P = JOBS.page;

/**
 * One job (TASK-744, a page to read since TASK-759): where it stands, what matters for that state,
 * its files, who did what. Everything technical is in one closed fold at the end. What it says is
 * `fleet/job-view.ts`; the actions, the menu and the reply box are `board-jobs.ts`. A terminal job is
 * answered right here (`continue.ts`, TASK-763); a hand-off's button leads to the inbox.
 */
export interface JobPage {
  el: HTMLElement;
  title: HTMLElement;
  /** Where the menu hangs. */
  acts: HTMLElement;
  /** Where the reply box stands. */
  reply: HTMLElement;
  draw(job: Job, now: number, tz: number): void;
  /** Another job comes: folds, the log and what was copied start over. */
  reset(): void;
  /** "Teknik ayrıntılar" open (a link). */
  unfold(): void;
  /** A press on one of the page's own buttons; false: not one of them. */
  press(b: HTMLButtonElement): boolean;
  dispose(): void;
}

export interface JobPageHooks {
  /** The button of a waiting item; the first one is the page's main action. */
  action(it: JobWait, job: Job, first: boolean): string;
  /** The one button of a job that waits for nothing ('' none). */
  main(job: Job): string;
  setMore(b: HTMLButtonElement, job: Job): void;
  /** Why the last command was not taken. */
  note(job: Job): string;
  projectName(id: string): string;
  /** The files the panel can show; null while they load, or without a bridge. */
  tree(): KbTreeResponse | null;
  /** Another session's job in this one's place: the copy that started here, or the one it came from. */
  openJobOf(sessionId: string): void;
  render(): void;
}

interface TechNode {
  el: HTMLLIElement;
  facts: HTMLElement;
  slot: HTMLElement;
}

export function createJobPage(o: BoardContext, h: JobPageHooks): JobPage {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-job';
  el.hidden = true;
  el.innerHTML = `
      <button class="mar-job-back" type="button" data-act="back" aria-label="${esc(JOBS.backLabel)}">‹ ${esc(JOBS.back)}</button>
      <h3 class="mar-job-title" tabindex="-1"></h3>
      <p class="mar-job-head"></p>
      <section class="mar-job-ask" hidden><div></div></section>
      <div class="mar-job-state"></div>
      <div class="mar-job-files"></div>
      <div class="mar-job-acts"><span></span><button class="mar-jact mar-jmore" type="button" data-tone="quiet" aria-haspopup="menu" aria-expanded="false">${esc(P.more)}</button></div>
      <div class="mar-job-reply"></div>
      <p class="mar-jnote" role="status"></p>
      <div class="mar-job-mine"></div>
      <div class="mar-job-steps"></div>
      <details class="mar-fold mar-job-tech"><summary data-k="tech">${esc(P.tech)}</summary><dl class="mar-facts"></dl><ol></ol></details>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const title = q<HTMLElement>('.mar-job-title');
  const head = q<HTMLElement>('.mar-job-head');
  const box = q<HTMLElement>('.mar-job-ask');
  const first = q<HTMLElement>('.mar-job-ask>div');
  const state = q<HTMLElement>('.mar-job-state');
  const files = q<HTMLElement>('.mar-job-files');
  const acts = q<HTMLElement>('.mar-job-acts');
  const mainEl = q<HTMLElement>('.mar-job-acts>span');
  const more = q<HTMLButtonElement>('.mar-jmore');
  const reply = q<HTMLElement>('.mar-job-reply');
  const note = q<HTMLElement>('.mar-jnote');
  const mine = q<HTMLElement>('.mar-job-mine');
  const steps = q<HTMLElement>('.mar-job-steps');
  const tech = q<HTMLDetailsElement>('details');
  const total = q<HTMLElement>('details>dl');
  const techList = q<HTMLElement>('details>ol');
  const log = createSessionLog(() => h.render());
  log.el.classList.add('mar-job-log');
  const form = createContinueForm({
    store,
    answers: o.answers,
    onOpen: h.openJobOf,
    onStarted: h.openJobOf,
    onChange: () => h.render(),
  });
  // its content is drawn only while it is open
  tech.addEventListener('toggle', () => tech.open && h.render());

  const nodes = new Map<string, TechNode>();
  let order: string[] = [];
  /** The step whose command log is open ('' none). */
  let logOf = '';
  let copied = '';
  const asked = new Set<string>();
  /** Tool counts by session: the log is read again only when it grew. */
  const tools = new Map<string, { sig: string; text: string }>();

  const section = (label: string, body: string, cls = ''): string =>
    `<section${cls ? ` class="${cls}"` : ''}><h4>${esc(label)}</h4>${body}</section>`;
  const text = (t: string): string => `<p class="mar-jtext">${esc(t)}</p>`;

  const askHtml = (a: JobAsk): string =>
    `<h4>${esc(a.question)}</h4>${a.detail ? text(a.detail) : ''}`;

  const toolsOf = (id: string): string => {
    const lines = store.linesOf(id);
    const sig = `${lines.length}|${lines.at(-1)?.seq}`;
    const had = tools.get(id);
    if (had?.sig === sig) return had.text;
    const calls = logBlocks(lines).flatMap((b) => (b.kind === 'tools' ? b.calls : []));
    const out = runSummary(calls);
    tools.set(id, { sig, text: out });
    return out;
  };
  const factsHtml = (list: readonly (readonly [string, string])[]): string =>
    list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  const techHtml = (t: StepTech): string => {
    const used = t.terminal ? '' : toolsOf(t.id);
    const button = (attr: string, k: string, label: string, extra = ''): string =>
      `<button class="mar-jact" type="button" data-tone="quiet" ${attr}="${esc(t.id)}" data-k="${k}:${esc(t.id)}" aria-label="${esc(`${label}: ${t.title}`)}"${extra}>${esc(label)}</button>`;
    return `<h5>${esc(THEMES[t.island].displayName)} <span>${esc(t.title)}</span></h5>${t.summary ? text(t.summary) : ''}<dl class="mar-facts">${factsHtml([...t.facts, ...(used ? [[P.facts.tools, used] as const] : [])])}</dl>${
      t.opened.length
        ? `<p>${esc(JOBS.stepOpened)}</p><ul>${t.opened.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>`
        : ''
    }<div class="mar-job-techacts">${
      t.terminal
        ? ''
        : button(
            'data-log',
            'log',
            logOf === t.id ? P.logHide : P.log,
            ` aria-expanded="${logOf === t.id}"`,
          )
    }${button('data-sid', 'open', JOBS.openSession)}${o.hasTerminal() ? button('data-term', 'term', JOBS.act.term) : ''}</div>`;
  };
  const drawTech = (list: readonly StepTech[], tz: number): void => {
    // a closed fold asks for nothing and reads nothing
    if (!tech.open) return;
    for (const t of list)
      if (!t.terminal && store.connected && !asked.has(t.id)) {
        asked.add(t.id);
        askTail(store, t.id);
      }
    order = syncKeyed(
      nodes,
      order,
      list.map((t) => t.id),
      {
        make: () => {
          const li = document.createElement('li');
          li.innerHTML = '<div></div><div class="mar-job-logslot"></div>';
          const [facts, slot] = li.children as unknown as HTMLElement[];
          return { el: li, facts, slot };
        },
        insert: (n, ref) => techList.insertBefore(n.el, ref ? ref.el : null),
        drop: (n) => n.el.remove(),
      },
    );
    for (const t of list) {
      const n = nodes.get(t.id) as TechNode;
      n.el.style.setProperty('--acc', o.accents[t.island]);
      setHtml(n.facts, techHtml(t));
      if (logOf !== t.id) continue;
      if (log.el.parentElement !== n.slot) {
        log.reset();
        n.slot.append(log.el);
      }
      const s = store.sessions.get(t.id);
      log.render(store.linesOf(t.id), { live: !!s && s.status === 'running', tzMin: tz });
    }
    if (!logOf) log.el.remove();
  };

  const filesHtml = (
    list: ReturnType<typeof jobView>['files'],
    moreFiles: number,
    next: string,
  ): string => {
    const tree = h.tree();
    const known = new Map(tree?.files.map((f) => [f.path, fileTitle(f)]));
    let away = false;
    const rows = list
      .map((f) => {
        const path = kbPathOf(f.path, f.island, known);
        const name = known.get(path) ?? f.name;
        if (!path) away = true;
        const btn = path
          ? `<button class="mar-jact" type="button" data-tone="quiet" data-file="${esc(path)}" data-k="file:${esc(f.path)}" aria-label="${esc(P.openLabel(name))}">${esc(P.open)}</button>`
          : tree || !o.kb || !store.connected
            ? `<button class="mar-jact" type="button" data-tone="bare" data-copy="${esc(f.path)}" data-k="copy:${esc(f.path)}" aria-label="${esc(P.copyLabel(f.name))}">${esc(copied === f.path ? P.copied : P.copy)}</button>`
            : '';
        return `<li><span title="${esc(f.path)}"><b>${esc(name)}</b>${f.note ? `<span>${esc(f.note)}</span>` : ''}</span>${btn}</li>`;
      })
      .join('');
    const rest = moreFiles ? `<li><span>${esc(JOBS.moreFiles(moreFiles))}</span></li>` : '';
    return `${
      rows || rest
        ? section(
            P.files(list.length + moreFiles),
            `<ul>${rows}${rest}</ul>${away && tree ? `<p class="mar-jquiet">${esc(P.elsewhere)}</p>` : ''}`,
          )
        : ''
    }${next ? section(JOBS.stepNext, text(next)) : ''}`;
  };

  const mineHtml = (m: NonNullable<ReturnType<typeof jobView>['mine']>): string =>
    section(
      CONTINUE.mine,
      `${m.answer ? text(m.answer) : ''}${
        store.sessions.has(m.from)
          ? `<button class="mar-jact" type="button" data-tone="quiet" data-origin="${esc(m.from)}" data-k="origin" title="${esc(CONTINUE.fromHint(m.title))}">${esc(CONTINUE.from)}</button>`
          : `<p class="mar-jquiet">${esc(CONTINUE.fromGone)}</p>`
      }`,
    );

  /** The question of a terminal job in its box, else under what the page says about it. */
  const placeForm = (sessionId: string, waiting: boolean): void => {
    form.show(sessionId);
    form.el.hidden = !sessionId;
    const after = waiting ? first : state;
    if (form.el.previousElementSibling !== after) after.after(form.el);
  };

  /** The actions stand where the state is said: in the question's box, else under what it explains. */
  const placeActs = (kind: JobKind): void => {
    if (kind === 'waiting') {
      if (acts.parentElement !== box) box.append(acts);
      return;
    }
    const after = kind === 'done' ? files : form.el;
    if (acts.previousElementSibling !== after) after.after(acts);
  };

  return {
    el,
    title,
    acts,
    reply,
    draw(job, now, tz) {
      const v = jobView(job, now, tz, h.projectName);
      put(title, job.title);
      el.dataset.kind = v.kind;
      put(head, v.head);
      box.hidden = !v.asks.length;
      const asks = v.asks[0]?.kind === 'ask';
      setHtml(first, v.asks.length && !asks ? askHtml(v.asks[0]) : '');
      placeForm(v.form, asks);
      setHtml(
        state,
        `${v.asks
          .slice(1)
          .map(
            (a) =>
              `<section class="mar-job-ask">${askHtml(a)}<div class="mar-job-acts">${h.action(a.item, job, false)}</div></section>`,
          )
          .join('')}${
          v.now
            ? section(
                P.now,
                `${text(v.now.text)}${v.now.step ? `<p class="mar-jquiet">${esc(v.now.step)}</p>` : ''}`,
              )
            : ''
        }${v.paused ? section(CONTINUE.turns.head, text(v.paused)) : ''}${
          v.why === null
            ? ''
            : v.kind === 'stopped'
              ? text(v.why)
              : section(
                  P.why,
                  `${text(v.why)}${job.route || job.terminal ? '' : `<p class="mar-jquiet">${esc(P.whyHint)}</p>`}`,
                  'mar-job-why',
                )
        }${v.result ? section(v.result.head, text(v.result.text)) : ''}`,
      );
      setHtml(files, filesHtml(v.files, v.moreFiles, v.next));
      setHtml(
        mainEl,
        asks ? '' : job.waits.length ? h.action(job.waits[0], job, true) : h.main(job),
      );
      h.setMore(more, job);
      placeActs(v.kind);
      put(note, h.note(job));
      setHtml(mine, v.mine ? mineHtml(v.mine) : '');
      setHtml(
        steps,
        v.steps.length
          ? section(
              P.steps,
              `<ol>${v.steps
                .map(
                  (s) =>
                    `<li style="--acc:${o.accents[s.island]}" data-s="${s.state}"${s.n === null ? ' data-sub' : ''}><i aria-hidden="true">${s.n ?? ''}</i><span><b>${esc(THEMES[s.island].displayName)}</b> ${esc(s.text)}</span><em>${esc(s.stateText)}</em></li>`,
                )
                .join('')}</ol>`,
            )
          : '',
      );
      setHtml(total, factsHtml(v.total));
      drawTech(v.tech, tz);
      // last: it measures what is laid out
      form.render(now);
    },
    reset() {
      tech.open = false;
      form.leave();
      logOf = copied = '';
      asked.clear();
      tools.clear();
      log.reset();
      log.el.remove();
      for (const n of nodes.values()) n.el.remove();
      nodes.clear();
      order = [];
    },
    unfold: () => void (tech.open = true),
    press(b) {
      const { log: id, copy, origin } = b.dataset;
      if (origin !== undefined) {
        h.openJobOf(origin);
        return true;
      }
      if (id !== undefined) {
        logOf = logOf === id ? '' : id;
        h.render();
        return true;
      }
      if (copy !== undefined) {
        void navigator.clipboard?.writeText(copy).then(
          () => {
            copied = copy;
            h.render();
          },
          () => undefined,
        );
        return true;
      }
      return false;
    },
    dispose() {
      form.dispose();
      log.dispose();
    },
  };
}
