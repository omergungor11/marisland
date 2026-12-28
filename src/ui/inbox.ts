import { FLEET_GATE as G, FLEET_TERM as T } from '../content/fleet.ts';
import { INBOX as I } from '../content/inbox.ts';
import { JOBS, TERMINAL_VIEW } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { createApproveGuard } from '../fleet/approve.ts';
import type { FleetStore } from '../fleet/client.ts';
import {
  answeredLines,
  groupByJob,
  idleTerminals,
  inboxItems,
  openItem,
  questionText,
  sinceText,
  type InboxItem,
} from '../fleet/inbox.ts';
import {
  formatDuration,
  requestTitle,
  sessionSpan,
  syncKeyed,
  terminalMark,
  trackAnswers,
} from '../fleet/rows.ts';
import { clipWords, tidyPaths } from '../fleet/report-text.ts';
import { agentName, stateGlyph, whoOf } from '../fleet/state.ts';
import type { ThemeId } from '../world/types.ts';
import type { Continues } from '../fleet/continue.ts';
import { createContinueForm } from './continue.ts';
import { put, setHtml, watchCard } from './dom.ts';
import { escHtml as esc } from './md.ts';

/**
 * "Seni bekliyor" (TASK-722, its cards TASK-757): one card per job, oldest first. One of them is
 * open: island, how long it waits, the job's title once, the question in words, the answers. The
 * others are one row. A second question of the open job is a row inside its card. An answer sends the
 * question off and opens the next one. Agent, time, turns and cost are behind "Ayrıntı", under the
 * buttons, so the fold never moves them.
 *
 * A question of a terminal job is the form of `continue.ts` (TASK-763).
 *
 * Safety: an approval starts a paid session, so only an open card has answer buttons, every item
 * keeps its own nodes (an update can never put another gate under a button), the focus goes to a
 * job's title and never to "İzin ver", and `fleet/approve.ts` drops key repeats, double clicks and
 * presses on a card that has just opened, changed or moved.
 */
export interface Inbox {
  el: HTMLElement;
  /** The view comes on screen: whatever card is open has to be read again. */
  enter(): void;
  /** Open this gate's card. */
  openGate(gateId: string): void;
  render(now: number): void;
  dispose(): void;
}

export interface InboxOptions {
  store: FleetStore;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  onSession(id: string): void;
  /** A held route's card, in its conversation. */
  onRoute(chat: string): void;
  /** The last item went away with the focus on it. */
  onFocusLost(): void;
  /** Shared by every form that answers a terminal job (TASK-763). */
  answers: Continues;
  /** Such a form started this copy. */
  onCopy(id: string): void;
  /** Something the user did needs a render now. */
  onChange(): void;
}

/** A job's card: its head (the whole of it while closed) over its questions. */
interface Entry {
  li: HTMLLIElement;
  head: HTMLButtonElement;
  list: HTMLOListElement;
  order: string[];
}

/** One question: a row while another one of its job is open. */
interface Node {
  li: HTMLLIElement;
  row: HTMLButtonElement;
  body: HTMLElement;
}

export function createInbox(o: InboxOptions): Inbox {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-inb';
  el.innerHTML = `
    <div class="mar-inb-none" hidden><b>${I.empty}</b><p>${I.emptyHint}</p></div>
    <ol class="mar-inb-list"></ol>
    <div class="mar-inb-idle" hidden></div>
    <div class="mar-inb-done" hidden></div>`;
  const [none, list, idleEl, doneEl] = el.children as unknown as [
    HTMLElement,
    HTMLOListElement,
    HTMLElement,
    HTMLElement,
  ];

  const guard = createApproveGuard();
  const form = createContinueForm({
    store,
    answers: o.answers,
    onOpen: o.onSession,
    onStarted: o.onCopy,
    onChange: o.onChange,
  });
  const nodes = new Map<string, Node>();
  const entries = new Map<string, Entry>();
  let entryOrder: string[] = [];
  let items: InboxItem[] = [];
  let order: string[] = [];
  let open: string | null = null;
  /** Bring the open card into view once drawn, with the focus on its title. */
  let reveal = false;
  let focus = false;
  let idleOpen = false;
  const full = new Set<string>();
  /** Items whose "Ayrıntı" is open. */
  const unfolded = new Set<string>();
  /** Gate id → line under its buttons (held press, refusal). */
  const notes = new Map<string, string>();
  /** Answers sent and not yet echoed → the rejected-command count at send time. */
  const asked = new Map<string, number>();
  const seenPending = new Set<string>();
  const answeredAt = new Map<string, number>();

  const disc = (t: ThemeId): string =>
    `<span class="mar-fgate-disc" style="background:${o.accents[t]}">${o.iconFor(t)}</span>`;
  const name = (t: ThemeId): string => esc(THEMES[t].displayName);

  /** The island that asks; of a held route the one that worked last. */
  const islandOf = (it: InboxItem): ThemeId | undefined => {
    if (it.kind === 'gate') return it.gate.fromIsland;
    if (it.kind === 'ask') return it.session.island;
    const mine = [...store.sessions.values()].filter((s) => s.requestId === it.run.id);
    return mine.sort((x, y) => y.startedAt - x.startedAt)[0]?.island;
  };
  /** The job's title, as İşler has it. */
  const titleOf = (it: InboxItem, job: string): string =>
    clipWords(
      tidyPaths(
        requestTitle(store, job) || (it.kind === 'gate' ? it.gate.prompt.split('\n')[0] : job),
      ),
      JOBS.titleMax,
    );
  /** Agent, time, turns and cost of the step that asks; '' when nothing is known. */
  const factsOf = (it: InboxItem, now: number): string => {
    if (it.kind === 'route')
      return JOBS.steps(it.run.steps.filter((x) => x.state === 'done').length, it.run.steps.length);
    const s = it.session;
    return s
      ? [
          it.kind === 'ask' ? `${TERMINAL_VIEW.name} · ${whoOf(s)}` : I.agent(agentName(s.agent)),
          sessionSpan(s, now),
          T.turns(s.turns),
          ...(s.costUsd !== undefined ? [T.cost(s.costUsd)] : []),
        ].join(' · ')
      : '';
  };
  /** What is asked, then what an answer does. */
  const askHtml = (it: Exclude<InboxItem, { kind: 'ask' }>): string => {
    const what = `<p class="mar-inb-what">${esc(questionText(it))}</p>`;
    if (it.kind === 'route')
      return `${what}${it.run.why ? `<p class="mar-inb-note">${esc(I.route.why(it.run.why))}</p>` : ''}<p class="mar-inb-note">${I.route.elsewhere}</p>`;
    const g = it.gate;
    const whole = full.has(g.id);
    return `${what}<p class="mar-inb-prompt${whole ? '' : ' mar-inb-clamp'}">${esc(g.prompt)}</p><button class="mar-inb-more" type="button" data-k="more" data-more="${esc(g.id)}" aria-expanded="${whole}" hidden>${whole ? G.less : G.more}</button><p class="mar-inb-note">${I.gate.effect(name(g.toIsland), name(g.fromIsland))}</p>`;
  };
  const factsHtml = (it: InboxItem, now: number): string => {
    if (!unfolded.has(it.id)) return '';
    const s = it.kind === 'route' ? null : it.session;
    return `<span>${esc(factsOf(it, now))}</span>${s ? `<button type="button" data-k="work" data-sid="${esc(s.id)}">${I.ask.open}</button>` : ''}`;
  };
  const actsHtml = (it: InboxItem, facts: boolean): string => {
    const more = facts
      ? `<button class="mar-inb-facts" type="button" data-k="facts" data-facts="${esc(it.id)}" aria-expanded="${unfolded.has(it.id)}">${I.facts}</button>`
      : '';
    if (it.kind === 'route')
      return `<button class="mar-inb-go" type="button" data-k="route" data-chat="${esc(it.run.chat)}">${JOBS.act.route}</button>${more}`;
    if (it.kind === 'ask') return more; // its form has the button
    const id = esc(it.gate.id);
    const sent = asked.has(it.gate.id);
    // not `disabled`: a focused button would drop the keyboard while the answer travels
    const off = sent ? ' aria-disabled="true"' : '';
    return `<button class="mar-inb-allow" type="button" data-k="allow" data-gate="${id}" data-allow="1"${off}>${sent ? I.sending : G.allow}</button><button type="button" data-k="deny" data-gate="${id}" data-allow="0"${off}>${G.deny}</button>${more}`;
  };

  const make = (id: string): Node => {
    const li = document.createElement('li');
    li.innerHTML =
      '<button class="mar-inb-q" type="button" aria-expanded="false"></button><div class="mar-inb-body" hidden><div></div><div class="mar-inb-acts"></div><p class="mar-inb-held" role="status"></p><div class="mar-inb-factline"></div></div>';
    const [row, body] = li.children as unknown as [HTMLButtonElement, HTMLElement];
    row.dataset.item = id;
    return { li, row, body };
  };

  const makeEntry = (): Entry => {
    const li = document.createElement('li');
    li.innerHTML =
      '<button class="mar-inb-head" type="button"><span class="mar-inb-disc" aria-hidden="true"></span><span class="mar-inb-isle"></span><b class="mar-inb-title"></b><span class="mar-inb-snip"></span><span class="mar-inb-since"></span></button><ol class="mar-inb-qs"></ol>';
    const [head, qs] = li.children as unknown as [HTMLButtonElement, HTMLOListElement];
    return { li, head, list: qs, order: [] };
  };
  const drawHead = (e: Entry, job: string, mine: readonly InboxItem[], now: number): void => {
    const on = mine.some((i) => i.id === open);
    const it = mine[0];
    const isle = islandOf(it);
    e.li.classList.toggle('mar-inb-on', on);
    // an open card's head leads nowhere: it stays on the question that is open
    e.head.dataset.item = on ? (open as string) : it.id;
    e.head.setAttribute('aria-expanded', String(on));
    const [discEl, isleEl, title, snip, since] = e.head.children as unknown as HTMLElement[];
    setHtml(discEl, isle ? disc(isle) : '');
    put(isleEl, isle ? THEMES[isle].displayName : '');
    put(title, titleOf(it, job));
    const first = questionText(it);
    put(snip, on ? '' : mine.length > 1 ? I.several(mine.length, first) : first);
    const at = Math.min(...mine.map((i) => i.since));
    put(since, on ? sinceText(at, now) : formatDuration(now - at));
  };

  const render = (now: number): void => {
    trackAnswers(store.gates.values(), seenPending, answeredAt, now);
    for (const [id, n] of asked) {
      if (store.gates.get(id)?.status !== 'pending') asked.delete(id);
      else if ((store.gateErrors.get(id) ?? 0) > n) {
        asked.delete(id);
        notes.set(id, I.refused(store.refusals.get('gate')?.message ?? ''));
      }
    }
    const jobs = groupByJob(inboxItems(store));
    items = jobs.flatMap((e) => e.items);
    const ids = items.map((i) => i.id);
    const had = el.contains(document.activeElement);
    const was = open;
    open = openItem(order, ids, open);
    // the answered card had the focus: the next one takes it, on its title
    if (open !== was && had && was !== null && !ids.includes(was)) focus = reveal = true;
    entryOrder = syncKeyed(
      entries,
      entryOrder,
      jobs.map((e) => e.job),
      {
        make: makeEntry,
        insert: (e, ref) => list.insertBefore(e.li, ref ? ref.li : null),
        drop: (e) => e.li.remove(),
      },
    );
    for (const id of [...nodes.keys()])
      if (!ids.includes(id)) {
        nodes.get(id)!.li.remove();
        nodes.delete(id);
      }
    for (const { job, items: mine } of jobs) {
      const e = entries.get(job) as Entry;
      drawHead(e, job, mine, now);
      e.order = syncKeyed(
        nodes,
        e.order.filter((id) => nodes.has(id)),
        mine.map((i) => i.id),
        {
          make,
          insert: (n, ref) => e.list.insertBefore(n.li, ref ? ref.li : null),
          drop: (n) => n.li.remove(),
        },
      );
    }
    order = ids;
    for (const it of items) {
      const n = nodes.get(it.id) as Node;
      const on = it.id === open;
      n.row.hidden = on;
      put(n.row, questionText(it));
      n.body.hidden = !on;
      if (!on) continue;
      const [ask, acts, held, facts] = n.body.children as unknown as HTMLElement[];
      if (it.kind === 'ask') {
        if (form.el.parentElement !== ask) ask.replaceChildren(form.el);
        form.show(it.session.id);
        form.render(now);
      } else setHtml(ask, askHtml(it));
      setHtml(acts, actsHtml(it, factsOf(it, now) !== ''));
      put(held, it.kind === 'gate' ? (notes.get(it.gate.id) ?? '') : '');
      setHtml(facts, factsHtml(it, now));
      const p = n.body.querySelector<HTMLElement>('.mar-inb-prompt');
      const more = n.body.querySelector<HTMLElement>('.mar-inb-more');
      if (p && more)
        more.hidden = p.classList.contains('mar-inb-clamp') && p.scrollHeight <= p.clientHeight + 1;
    }
    if (items.find((i) => i.id === open)?.kind !== 'ask') {
      form.show('');
      form.render(now);
    }
    none.hidden = items.length > 0;

    const idle = idleTerminals(store);
    idleEl.hidden = idle.length === 0;
    if (idle.length) {
      const g = stateGlyph('turn');
      setHtml(
        idleEl,
        `<button class="mar-inb-fold" type="button" data-k="idle" data-idle aria-expanded="${idleOpen}"><i style="color:${g.color}">${g.svg}</i><span>${esc(I.idle.head(idle.length))}</span></button>${
          idleOpen
            ? `<p>${I.idle.hint}</p><ul>${idle.map((s) => `<li><button type="button" data-k="${esc(s.id)}" data-sid="${esc(s.id)}">${terminalMark(14)}<span><b>${esc(s.title)}</b><small>${esc(whoOf(s))}</small></span><time>${esc(formatDuration(now - s.updatedAt))}</time></button></li>`).join('')}</ul>`
            : ''
        }`,
      );
    }
    const done = answeredLines(store, answeredAt, now);
    doneEl.hidden = done.length === 0;
    if (done.length)
      setHtml(
        doneEl,
        `<h3>${I.answered}</h3>${done
          .map(({ gate: g, text }) => {
            const line = `${name(g.fromIsland)} ${G.arrow} ${name(g.toIsland)} · ${esc(text)}`;
            return g.childId && store.sessions.has(g.childId)
              ? `<button type="button" data-k="${esc(g.id)}" data-sid="${esc(g.childId)}">${line}</button>`
              : `<p>${line}</p>`;
          })
          .join('')}`,
      );

    const n = open === null ? undefined : nodes.get(open);
    const card = jobs.find((e) => e.items.some((i) => i.id === open));
    const entry = card && entries.get(card.job);
    if (reveal && entry) bringIn(entry.li);
    if (focus) {
      if (entry) entry.head.focus({ preventScroll: true });
      else o.onFocusLost();
    }
    reveal = focus = false;
    watch(n);
  };

  /**
   * Scrolls the box around the list only: `scrollIntoView` moves clipped ancestors, too. A card taller
   * than the box shows its title, not its end.
   */
  const bringIn = (li: HTMLElement): void => {
    let box: HTMLElement | null = el;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!box) return;
    const [r, b] = [li.getBoundingClientRect(), box.getBoundingClientRect()];
    if (r.top < b.top || r.height > b.height) box.scrollTop += r.top - b.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  };

  /** Tell the guard what is on screen now. */
  const watch = (n: Node | undefined): void => {
    const it = items.find((i) => i.id === open);
    const b = n?.body.querySelector<HTMLElement>('.mar-inb-acts');
    if (!n || !b || it?.kind !== 'gate') return watchCard(guard, null);
    const r = b.getBoundingClientRect();
    // the user's own scrolling is no move, whichever box around the list scrolls
    let y = r.top;
    for (let e: HTMLElement | null = el; e; e = e.parentElement) y += e.scrollTop;
    watchCard(guard, {
      id: it.gate.id,
      sig: `${it.gate.toIsland} ${it.gate.prompt}`,
      x: r.left,
      y,
    });
  };

  const show = (id: string, byUser: boolean): void => {
    open = id;
    form.leave();
    notes.clear();
    reveal = true;
    focus = byUser;
  };
  const answer = (b: HTMLButtonElement, e: MouseEvent): void => {
    const id = b.dataset.gate as string;
    if (asked.has(id)) return;
    // where the card is now, not where the last render left it
    watch(open === null ? undefined : nodes.get(open));
    const v = guard.click(id, e.timeStamp, e.detail);
    if (v !== 'go') notes.set(id, I.held[v]);
    else {
      notes.delete(id);
      // first the mark: the mock answers inside `send`
      asked.set(id, store.gateErrors.get(id) ?? 0);
      if (!store.send({ type: 'gate', gateId: id, allow: b.dataset.allow === '1' })) {
        asked.delete(id);
        notes.set(id, I.offline);
      }
    }
    o.onChange();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    const { item, sid, more, gate, facts, idle, chat } = b.dataset;
    if (gate) return answer(b, e);
    if (chat) return e.detail > 1 ? undefined : o.onRoute(chat);
    if (sid) return store.sessions.has(sid) ? o.onSession(sid) : undefined;
    if (more) {
      if (!full.delete(more)) full.add(more);
    } else if (facts) {
      if (!unfolded.delete(facts)) unfolded.add(facts);
    } else if (idle !== undefined) idleOpen = !idleOpen;
    else if (item && item !== open) show(item, true);
    else return;
    o.onChange();
  };
  const answerOf = (e: Event): string =>
    (e.target as Element).closest<HTMLElement>('[data-gate]')?.dataset.gate ?? '';
  const onDown = (e: PointerEvent): void => {
    watch(open === null ? undefined : nodes.get(open));
    guard.press(answerOf(e), e.timeStamp);
  };
  /** The next question's button comes up under a double click: its second half must not focus it. */
  const onMouseDown = (e: MouseEvent): void => {
    if (e.detail > 1 && answerOf(e)) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target instanceof HTMLTextAreaElement) return;
    // a held key does nothing anywhere in here: it neither answers nor walks on
    if (e.repeat) return e.preventDefault();
    guard.press(answerOf(e), e.timeStamp);
  };
  el.addEventListener('click', onClick);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('mousedown', onMouseDown);
  el.addEventListener('keydown', onKey);

  return {
    el,
    enter() {
      form.leave();
      notes.clear();
      watchCard(guard, null);
    },
    openGate: (gateId) => show(`g:${gateId}`, false),
    render,
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('keydown', onKey);
      form.dispose();
      el.remove();
    },
  };
}
