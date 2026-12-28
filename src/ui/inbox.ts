import { FLEET_GATE as G, FLEET_TERM as T } from '../content/fleet.ts';
import { INBOX as I } from '../content/inbox.ts';
import { JOBS, TERMINAL_VIEW, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { createApproveGuard } from '../fleet/approve.ts';
import type { FleetStore } from '../fleet/client.ts';
import {
  answeredLines,
  groupByJob,
  idleTerminals,
  inboxItems,
  nextItem,
  openItem,
  sinceText,
  type InboxItem,
  type RouteWait,
} from '../fleet/inbox.ts';
import {
  formatDuration,
  requestTitle,
  sessionSpan,
  syncKeyed,
  terminalMark,
  trackAnswers,
} from '../fleet/rows.ts';
import { stateGlyph, whoOf } from '../fleet/state.ts';
import type { ThemeId } from '../world/types.ts';
import { put, setHtml, watchCard } from './dom.ts';
import { escHtml as esc } from './md.ts';

/**
 * "Seni bekliyor" (TASK-722): one entry per job (TASK-755), oldest first, its questions under it
 * as rows of their own, one of them open with what it takes to decide. An answer sends the question
 * off and opens the next one.
 *
 * Safety: an approval starts a paid session, so only an open card has answer buttons, every item
 * keeps its own nodes (an update can never put another gate under a button), the focus goes to a
 * card's title and never to "İzin ver", and `fleet/approve.ts` drops key repeats, double clicks and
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
  /** Something the user did needs a render now. */
  onChange(): void;
}

/** A job's entry: its title (with two or more questions) over its question rows. */
interface Entry {
  li: HTMLLIElement;
  title: HTMLElement;
  list: HTMLOListElement;
  order: string[];
}

interface Node {
  li: HTMLLIElement;
  head: HTMLButtonElement;
  since: HTMLElement;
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
  /** Gate id → line under its buttons (held press, refusal). */
  const notes = new Map<string, string>();
  /** Answers sent and not yet echoed → the rejected-command count at send time. */
  const asked = new Map<string, number>();
  const seenPending = new Set<string>();
  const answeredAt = new Map<string, number>();

  const disc = (t: ThemeId): string =>
    `<span class="mar-fgate-disc" style="background:${o.accents[t]}">${o.iconFor(t)}</span>`;
  const name = (t: ThemeId): string => esc(THEMES[t].displayName);

  /** The island a held route would go on with. */
  const nextIsland = ({ run }: RouteWait): ThemeId | undefined => {
    const at = run.steps.findIndex((x) => x.state !== 'done');
    return (run.route.steps[at] ?? run.route.steps.at(-1))?.island;
  };
  const why = ({ run }: RouteWait): string =>
    run.status === 'paused' ? JOBS.routePaused(run.why ?? '') : JOBS.routeCut;
  const routeHead = (it: RouteWait): string => {
    const t = nextIsland(it);
    return `${t ? `${disc(t)}<b>${name(t)}</b>` : ''}<span class="mar-inb-kind">${I.route.kind}</span>`;
  };
  const headHtml = (it: InboxItem): string =>
    it.kind === 'route'
      ? routeHead(it)
      : it.kind === 'gate'
        ? `${disc(it.gate.fromIsland)}<b>${name(it.gate.fromIsland)}</b><i class="mar-fgate-arrow">${G.arrow}</i>${disc(it.gate.toIsland)}<b>${name(it.gate.toIsland)}</b>`
        : `${terminalMark(20)}<b>${esc(whoOf(it.session))}</b><span class="mar-inb-kind">${TERMINAL_VIEW.name}</span>`;
  const workHtml = (it: InboxItem, now: number): string => {
    if (it.kind === 'route')
      return `<div class="mar-inb-work"><b>${esc(it.run.route.title)}</b></div>`;
    const s = it.session;
    const title =
      it.kind === 'gate' ? (s?.title ?? requestTitle(store, it.gate.requestId)) : it.session.title;
    const facts = s
      ? [
          ...(it.kind === 'gate' ? [s.agent] : []),
          sessionSpan(s, now),
          T.turns(s.turns),
          ...(s.costUsd !== undefined ? [T.cost(s.costUsd)] : []),
        ].join(' · ')
      : '';
    const inner = `<b>${esc(title)}</b><span>${esc(facts)}</span>`;
    return s
      ? `<button class="mar-inb-work" type="button" data-k="work" data-sid="${esc(s.id)}" title="${I.ask.open}">${inner}</button>`
      : `<div class="mar-inb-work">${inner}</div>`;
  };
  /** What is asked, then what an answer does. */
  const askHtml = (it: InboxItem): string => {
    if (it.kind === 'route')
      return `<p class="mar-inb-what">${esc(why(it))}</p><p class="mar-inb-note">${I.route.elsewhere}</p>`;
    if (it.kind === 'ask')
      return `<p class="mar-inb-what">${esc(it.what)}</p><p class="mar-inb-note">${I.ask.elsewhere}</p>`;
    const g = it.gate;
    const whole = full.has(g.id);
    return `<p class="mar-inb-lbl">${I.gate.wants(name(it.gate.toIsland))}</p><p class="mar-inb-prompt${whole ? '' : ' mar-inb-clamp'}">${esc(g.prompt)}</p><button class="mar-inb-more" type="button" data-k="more" data-more="${esc(g.id)}" aria-expanded="${whole}" hidden>${whole ? G.less : G.more}</button><p class="mar-inb-note">${I.gate.effect(name(g.toIsland), name(g.fromIsland))}</p>`;
  };
  const actsHtml = (it: InboxItem): string => {
    const next =
      items.length > 1
        ? `<button class="mar-inb-next" type="button" data-k="next" data-next>${I.next}</button>`
        : '';
    if (it.kind === 'route')
      return `<button type="button" data-k="route" data-chat="${esc(it.run.chat)}">${JOBS.act.route}</button>${next}`;
    if (it.kind === 'ask')
      return `<button type="button" data-k="open" data-sid="${esc(it.session.id)}">${I.ask.open}</button>${next}`;
    const id = esc(it.gate.id);
    const sent = asked.has(it.gate.id);
    // not `disabled`: a focused button would drop the keyboard while the answer travels
    const off = sent ? ' aria-disabled="true"' : '';
    return `<button class="mar-inb-allow" type="button" data-k="allow" data-gate="${id}" data-allow="1"${off}>${sent ? I.sending : G.allow}</button><button type="button" data-k="deny" data-gate="${id}" data-allow="0"${off}>${G.deny}</button>${next}`;
  };

  const make = (id: string): Node => {
    const li = document.createElement('li');
    li.innerHTML =
      '<button class="mar-inb-head" type="button"><span class="mar-inb-route"></span><span class="mar-inb-snip"></span><span class="mar-inb-since"></span></button><div class="mar-inb-body" hidden><div></div><div></div><div class="mar-inb-acts"></div><p class="mar-inb-held" role="status"></p></div>';
    const head = li.firstElementChild as HTMLButtonElement;
    head.dataset.item = id;
    return {
      li,
      head,
      since: head.lastElementChild as HTMLElement,
      body: li.lastElementChild as HTMLElement,
    };
  };

  const makeEntry = (): Entry => {
    const li = document.createElement('li');
    li.innerHTML = '<p class="mar-inb-job"></p><ol class="mar-inb-qs"></ol>';
    const [title, qs] = li.children as unknown as [HTMLElement, HTMLOListElement];
    return { li, title, list: qs, order: [] };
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
      e.title.hidden = mine.length < 2;
      e.li.classList.toggle('mar-inb-multi', mine.length > 1);
      if (mine.length > 1) put(e.title, I.entry(requestTitle(store, job) || job, mine.length));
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
      n.li.className = on ? 'mar-inb-on' : '';
      n.head.setAttribute('aria-expanded', String(on));
      setHtml(n.head.children[0] as HTMLElement, headHtml(it));
      put(
        n.head.children[1] as HTMLElement,
        it.kind === 'gate' ? it.gate.prompt : it.kind === 'ask' ? it.what : it.run.route.title,
      );
      put(n.since, on ? sinceText(it.since, now) : formatDuration(now - it.since));
      n.body.hidden = !on;
      if (!on) continue;
      const [work, ask, acts, held] = n.body.children as unknown as HTMLElement[];
      setHtml(work, workHtml(it, now));
      setHtml(ask, askHtml(it));
      setHtml(acts, actsHtml(it));
      put(held, it.kind === 'gate' ? (notes.get(it.gate.id) ?? '') : '');
      const p = n.body.querySelector<HTMLElement>('.mar-inb-prompt');
      const more = n.body.querySelector<HTMLElement>('.mar-inb-more');
      if (p && more)
        more.hidden = p.classList.contains('mar-inb-clamp') && p.scrollHeight <= p.clientHeight + 1;
    }
    none.hidden = items.length > 0;

    const idle = idleTerminals(store);
    idleEl.hidden = idle.length === 0;
    if (idle.length) {
      const g = stateGlyph('turn');
      setHtml(
        idleEl,
        `<button class="mar-inb-fold" type="button" data-k="idle" data-idle aria-expanded="${idleOpen}"><i style="color:${g.color}">${g.svg}</i><span><b>${esc(I.idle.head(idle.length))}</b><small>${I.idle.hint}</small></span></button>${
          idleOpen
            ? `<ul>${idle.map((s) => `<li><button type="button" data-k="${esc(s.id)}" data-sid="${esc(s.id)}" title="${esc(s.title)}">${terminalMark(14)}<span><b>${esc(s.title)}</b><small>${esc(whoOf(s))} · ${WORK_STATE.label.turn}</small></span><time>${esc(formatDuration(now - s.updatedAt))}</time></button></li>`).join('')}</ul>`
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
    if (reveal && n) n.li.scrollIntoView({ block: 'nearest' });
    if (focus) {
      if (n) n.head.focus({ preventScroll: true });
      else o.onFocusLost();
    }
    reveal = focus = false;
    watch(n);
  };

  /** Tell the guard what is on screen now. */
  const watch = (n: Node | undefined): void => {
    const it = items.find((i) => i.id === open);
    const b = n?.body.querySelector<HTMLElement>('.mar-inb-acts');
    if (!n || !b || it?.kind !== 'gate') return watchCard(guard, null);
    const r = b.getBoundingClientRect();
    watchCard(guard, {
      id: it.gate.id,
      sig: `${it.gate.toIsland} ${it.gate.prompt}`,
      x: r.left,
      y: r.top + el.scrollTop,
    });
  };

  const show = (id: string, byUser: boolean): void => {
    open = id;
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
    const { item, sid, more, gate, next, idle, chat } = b.dataset;
    if (gate) return answer(b, e);
    if (chat) return e.detail > 1 ? undefined : o.onRoute(chat);
    if (sid) return store.sessions.has(sid) ? o.onSession(sid) : undefined;
    if (more) {
      if (!full.delete(more)) full.add(more);
    } else if (next !== undefined) {
      const id = nextItem(order, open);
      if (id) show(id, true);
    } else if (idle !== undefined) idleOpen = !idleOpen;
    else if (item) show(item, true);
    o.onChange();
  };
  const answerOf = (e: Event): string =>
    (e.target as Element).closest<HTMLElement>('[data-gate]')?.dataset.gate ?? '';
  const onDown = (e: PointerEvent): void => {
    watch(open === null ? undefined : nodes.get(open));
    guard.press(answerOf(e), e.timeStamp);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // a held key does nothing anywhere in here: it neither answers nor walks on
    if (e.repeat) return e.preventDefault();
    guard.press(answerOf(e), e.timeStamp);
  };
  el.addEventListener('click', onClick);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('keydown', onKey);

  return {
    el,
    enter() {
      notes.clear();
      watchCard(guard, null);
    },
    openGate: (gateId) => show(`g:${gateId}`, false),
    render,
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
