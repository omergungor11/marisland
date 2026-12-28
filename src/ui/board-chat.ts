/**
 * Sohbet tab (TASK-743): the conversations, one of them, and the message field. An agent here only
 * reads; what it may propose is a route, drawn by `route-card.ts`, which starts on one approval.
 *
 * What the user is doing is left alone by the store: the message field is written only by the user's
 * own actions (and to give back a message that was refused), the conversation stays where it was
 * scrolled to unless it was at the end, and no event takes the focus. All model text is escaped.
 */
import { BRAND } from '../content/brand.ts';
import { CHAT, CHAT_VIEW as V, RECIPE_WHY } from '../content/chat.ts';
import { FLEET_TERM } from '../content/fleet.ts';
import { MORNING } from '../content/morning.ts';
import { THEMES } from '../content/themes.ts';
import {
  atEnd,
  availText,
  chatAvail,
  composerKey,
  messageError,
  turnView,
  type ChatAvail,
} from '../fleet/chat-view.ts';
import type {
  BridgeInfo,
  ChatCommand,
  ChatTurn,
  FleetChat,
  FleetProject,
} from '../fleet/protocol.ts';
import {
  cardModel,
  runOf,
  supersededTurns,
  type CardButton,
  type CardModel,
} from '../fleet/route-view.ts';
import { syncKeyed } from '../fleet/rows.ts';
import { relTime } from '../fleet/sessions.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';
import { createRouteCard, type RouteCard } from './route-card.ts';

const NEW = 'new';
const R = V.route;
const F = V.facts;
const K = V.recipes;

export interface ChatTab {
  el: HTMLElement;
  render(): void;
  /** Deep link (`admin=sohbet:…`): a conversation id, `@new`, `@off` (captures), '' the newest. */
  show(arg: string): void;
  /** A new general conversation with this text in its field, not sent; false: no field to put it in. */
  compose(text: string): boolean;
  /** TASK-749: the conversation shown, '' on the start page. */
  current(): string;
  /** Esc: true when a step back was taken (a question closed, or the list on a narrow card). */
  back(): boolean;
  dispose(): void;
}

interface TurnNode {
  el: HTMLLIElement;
  me: HTMLElement;
  agent: HTMLElement;
  slot: HTMLElement;
  foot: HTMLElement;
  card?: RouteCard;
}

/** The one command on its way. */
type Pending = { n: number; bridge?: BridgeInfo } & (
  | { kind: 'new' | 'send'; id: string; text: string; turns: number }
  | { kind: 'stop' | 'remove'; id: string }
  | { kind: 'fact'; id: string; turn: string; k: number }
  | { kind: 'card'; chat: string; turn: string; was: string }
  | { kind: 'keep'; run: string; turn: string }
  | { kind: 'recipe'; recipe: string; id: string }
  | { kind: 'unrecipe'; recipe: string }
);

export function createChatTab(
  o: BoardContext & { openJob(id: string): void },
  projects: () => FleetProject[],
): ChatTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-chat';
  el.innerHTML = `
    <div class="mar-chat-how" hidden><p></p></div>
    <div class="mar-chat-side">
      <button class="mar-abtn mar-chat-new" type="button" data-act="new">${esc(V.new)}</button>
      <ul aria-label="${esc(V.listLabel)}"></ul>
    </div>
    <section class="mar-chat-main" aria-label="${esc(V.talkLabel)}">
      <header class="mar-chat-head">
        <button class="mar-asf mar-chat-back" type="button" data-act="list">‹ ${esc(V.back)}</button>
        <div><h3 tabindex="-1"></h3><p></p></div>
        <button class="mar-asf mar-chat-del" type="button" data-act="del">${esc(V.remove)}</button>
      </header>
      <div class="mar-chat-ask" hidden><p><b>${esc(V.removeAsk)}</b> ${esc(CHAT.deleteHint)}</p><button class="mar-abtn mar-abtn-danger" type="button" data-act="del-yes">${esc(V.removeGo)}</button><button class="mar-abtn" type="button" data-act="del-no">${esc(V.cancel)}</button></div>
      <div class="mar-chat-banner"></div>
      <div class="mar-chat-scroll" tabindex="0">
        <div class="mar-chat-start" hidden></div>
        <div class="mar-chat-recipes" hidden></div>
        <p class="mar-chat-load" hidden>${esc(V.loading)}</p>
        <ol></ol>
      </div>
      <p class="mar-chat-note" role="status"></p>
      <div class="mar-chat-compose">
        <textarea class="mar-aprompt" rows="2" aria-label="${esc(V.message)}" aria-describedby="mar-chat-keys"></textarea>
        <button class="mar-abtn mar-chat-stop" type="button" data-act="stop" hidden>${esc(V.stop)}</button>
        <button class="mar-abtn mar-chat-send" type="button" data-act="send">${esc(V.send)}</button>
      </div>
      <p class="mar-chat-keys" id="mar-chat-keys">${esc(V.keys)}</p>
    </section>
    <p class="mar-jsr" aria-live="polite"></p>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const how = q<HTMLElement>('.mar-chat-how');
  const side = q<HTMLElement>('.mar-chat-side');
  const main = q<HTMLElement>('.mar-chat-main');
  const list = q<HTMLUListElement>('.mar-chat-side ul');
  const title = q<HTMLElement>('.mar-chat-head h3');
  const sub = q<HTMLElement>('.mar-chat-head p');
  const delBtn = q<HTMLButtonElement>('.mar-chat-del');
  const askEl = q<HTMLElement>('.mar-chat-ask');
  const banner = q<HTMLElement>('.mar-chat-banner');
  const scroller = q<HTMLElement>('.mar-chat-scroll');
  const startEl = q<HTMLElement>('.mar-chat-start');
  const recipesEl = q<HTMLElement>('.mar-chat-recipes');
  const loadEl = q<HTMLElement>('.mar-chat-load');
  const turnsEl = q<HTMLOListElement>('.mar-chat-scroll ol');
  const noteEl = q<HTMLElement>('.mar-chat-note');
  const field = q<HTMLTextAreaElement>('textarea');
  const sendBtn = q<HTMLButtonElement>('.mar-chat-send');
  const stopBtn = q<HTMLButtonElement>('.mar-chat-stop');
  const live = q<HTMLElement>('.mar-jsr');

  /** The conversation on screen; '' none chosen yet, `NEW` a new one. */
  let cur = '';
  /** Narrow card: which of the two is on screen. */
  let pane: 'list' | 'talk' = 'list';
  /** Brand of a new conversation ('' general). */
  let brandPick = '';
  /** Conversation whose draft the field holds. */
  let drafted = NEW;
  const drafts = new Map<string, string>();
  /** Where each conversation was left: the end, or a scroll offset. */
  const left = new Map<string, number | 'end'>();
  /** The conversation the nodes belong to, and whether it still has to be scrolled into place. */
  let drawnFor = '';
  let place = false;
  /** Scrolls of our own: a card moved by one has to be read again. */
  let jumps = 0;
  let pending: Pending | null = null;
  let asked: { id: string; bridge?: BridgeInfo } | null = null;
  let note = '';
  /** What the bridge said to the last "Ekle" / "Geç", under the line it was about. */
  let factSaid: { turn: string; k: number; text: string } | null = null;
  let confirmDel = false;
  let forceOff = false;
  /** TASK-750: the recipe whose "Sil" was pressed once, and what the bridge said to the last press. */
  let dropAsk = '';
  let recipeSaid: { id: string; text: string } | null = null;
  /** Capture only (`@ad,<id>`): that conversation's finished route as not kept yet, its name field open. */
  let naming = '';
  /** The unread message this page has said it shows (TASK-751). */
  let readSent = '';
  /** Last turn's state, to announce its end; each card's run state, to announce a change. */
  let lastState = '';
  const runStates = new Map<string, string>();
  /** The conversation had no height at the last look: it was not on screen. */
  let wasHidden = true;
  const rows = new Map<string, HTMLLIElement>();
  let rowOrder: string[] = [];
  const nodes = new Map<string, TurnNode>();
  let turnOrder: string[] = [];

  const narrow = (): boolean => !!el.closest('.mar-admin-narrow');
  const avail = (): ChatAvail => (forceOff ? 'off' : chatAvail(store));
  const chats = (): readonly FleetChat[] => (forceOff ? [] : (store.chat?.chats ?? []));
  const chatOf = (id: string): FleetChat | undefined => chats().find((c) => c.id === id);
  const brandName = (id: string): string | undefined =>
    store.brands?.find((b) => b.id === id)?.name;
  const who = (brand: string | undefined): string =>
    brand === undefined ? V.general : (brandName(brand) ?? V.gone);
  const usd = (n: number): string => FLEET_TERM.cost(n);
  const refusals = (): number => store.refusals.get('chat')?.n ?? 0;
  const brandGone = (c: FleetChat | undefined): boolean =>
    c?.brand !== undefined && brandName(c.brand) === undefined;

  /** Put another conversation on screen (a user's action, or the one shown is gone). */
  const select = (id: string): void => {
    if (id !== cur) {
      note = '';
      factSaid = null;
      confirmDel = false;
      dropAsk = '';
      recipeSaid = null;
    }
    cur = id;
    const key = id || NEW;
    if (key === drafted) return;
    drafts.set(drafted, field.value);
    field.value = drafts.get(key) ?? '';
    drafted = key;
  };

  /** A message that did not arrive goes back where it was typed, unless something else is there. */
  const giveBack = (p: Pending): void => {
    if (p.kind !== 'send' && p.kind !== 'new') return;
    const back = p.kind === 'new' ? NEW : p.id;
    if (p.kind === 'new' && cur === p.id) cur = drafted = NEW;
    if (drafted === back) field.value ||= p.text;
    else drafts.set(back, drafts.get(back) || p.text);
  };
  const runMark = (chat: string, turn: string): string => {
    const run = runOf(store.chat?.routes, chat, turn);
    return run ? `${run.status}:${run.updatedAt}` : '';
  };

  // ---- commands ----------------------------------------------------------------------------------
  /** False: not sent. The pending mark is set first: the mock answers inside `send`. */
  const send = (cmd: ChatCommand, p: Pending): boolean => {
    pending = p;
    note = '';
    if (store.send(cmd)) return true;
    pending = null;
    note = V.notSent;
    return false;
  };
  const mark = (): { n: number; bridge?: BridgeInfo } => ({ n: refusals(), bridge: store.bridge });

  const submit = (): void => {
    const text = field.value;
    const c = chatOf(cur);
    const a = avail();
    const why =
      a !== 'ok'
        ? availText[a]
        : pending
          ? R.sending
          : c?.status === 'running'
            ? CHAT.why.busy
            : brandGone(c)
              ? V.brandGone
              : messageError(text);
    if (why) {
      note = why;
      return render();
    }
    field.value = '';
    if (c) {
      send(
        { type: 'chat', op: 'send', id: c.id, prompt: text },
        { ...mark(), kind: 'send', id: c.id, text, turns: c.turns },
      );
      if (!pending) field.value = text;
    } else {
      const id = crypto.randomUUID();
      drafts.delete(NEW);
      cur = drafted = id;
      pane = 'talk';
      const sent = send(
        { type: 'chat', op: 'new', id, ...(brandPick ? { brand: brandPick } : {}), prompt: text },
        { ...mark(), kind: 'new', id, text, turns: 0 },
      );
      if (!sent) {
        cur = drafted = NEW;
        field.value = text;
      }
    }
    // the user's own message comes into view
    left.set(cur, 'end');
    place = true;
    render();
  };

  /** A refusal gives back what was sent; an answer lets the next command go. */
  const settle = (): void => {
    const p = pending;
    if (!p) return;
    // the connection that was asked is gone: its answer will not come
    if (p.bridge !== store.bridge) {
      pending = null;
      if ('turns' in p && (chatOf(p.id)?.turns ?? 0) <= p.turns) giveBack(p);
    } else if (refusals() > p.n) {
      pending = null;
      const why = store.refusals.get('chat')?.message ?? '';
      if (p.kind === 'card') return nodes.get(p.turn)?.card?.say(why);
      if (p.kind === 'fact') return void (factSaid = { turn: p.turn, k: p.k, text: why });
      if (p.kind === 'keep') return nodes.get(p.turn)?.card?.say(why);
      if (p.kind === 'recipe' || p.kind === 'unrecipe')
        return void (recipeSaid = { id: p.recipe, text: why });
      note = why;
      giveBack(p);
    } else if (p.kind === 'card') {
      if (runMark(p.chat, p.turn) !== p.was) pending = null;
    } else if (p.kind === 'keep') {
      if (store.chat?.recipes?.some((r) => r.from === p.run)) pending = null;
    } else if (p.kind === 'unrecipe') {
      if (store.chat?.recipes?.some((r) => r.id === p.recipe)) return;
      pending = null;
      put(live, K.removed);
    } else if (p.kind === 'recipe') {
      if (!chatOf(p.id)) return;
      pending = null;
      // only while the start page is still what the user looks at
      if (cur !== NEW) return;
      select(p.id);
      pane = 'talk';
      left.set(p.id, 'end');
      place = true;
    } else if (p.kind === 'fact') {
      const fact = store.chatTurns(p.id)?.find((t) => t.id === p.turn)?.facts?.[p.k];
      if (!fact?.state) return;
      pending = null;
      put(live, F.about(F.state[fact.state], fact.text));
    } else {
      const c = chatOf(p.id);
      const done =
        'turns' in p
          ? !!c && c.turns > p.turns
          : p.kind === 'remove'
            ? !c
            : c?.status !== 'running';
      if (done) pending = null;
    }
  };

  const ask = (): void => {
    const c = chatOf(cur);
    if (!c || avail() !== 'ok' || store.chatTurns(c.id)) return;
    if (asked && asked.id === c.id && asked.bridge === store.bridge) return;
    asked = { id: c.id, bridge: store.bridge };
    store.send({ type: 'chat', op: 'open', id: c.id });
  };

  // ---- route cards -------------------------------------------------------------------------------
  const model = (turn: string): CardModel | null => {
    const turns = store.chatTurns(cur);
    const t = turns?.find((x) => x.id === turn);
    if (!t?.route) return null;
    const a = avail();
    const run = runOf(store.chat?.routes, cur, turn);
    const kept = store.chat?.recipes;
    const name = naming === cur ? undefined : kept?.find((r) => r.from === run?.id)?.name;
    return cardModel({
      ...(kept ? { recipe: name === undefined ? {} : { name } } : {}),
      chat: cur,
      turn,
      route: t.route,
      run,
      superseded: supersededTurns(turns as ChatTurn[]).has(turn),
      blocked: a === 'ok' ? '' : a === 'offline' ? 'offline' : 'off',
      hasJob:
        !!run &&
        (store.requests.has(run.id) ||
          run.steps.some((s) => s.sessionId !== undefined && store.sessions.has(s.sessionId))),
      brandName,
      projectName: (id) => projects().find((p) => p.id === id)?.name,
      tzMin: o.tzMin(o.now()),
    });
  };
  const keepRecipe = (name: string, m: CardModel): void => {
    const { turn, run } = m.ids;
    const a = avail();
    const why = pending ? R.sending : a !== 'ok' ? availText[a] : '';
    if (why) return nodes.get(turn)?.card?.say(why);
    nodes.get(turn)?.card?.say('');
    if (
      !send({ type: 'chat', op: 'recipe-save', run, name }, { ...mark(), kind: 'keep', run, turn })
    )
      nodes.get(turn)?.card?.say(V.notSent);
    render();
  };
  const cardSend = (act: Exclude<CardButton, 'job' | 'save'>, m: CardModel): void => {
    const { chat, turn, key, run } = m.ids;
    if (pending) return nodes.get(turn)?.card?.say(R.sending);
    const a = avail();
    if (a !== 'ok') return nodes.get(turn)?.card?.say(a === 'offline' ? R.offline : R.off);
    const cmd: ChatCommand =
      act === 'approve'
        ? { type: 'chat', op: 'approve', id: chat, turn, key }
        : { type: 'chat', op: act === 'go' ? 'route-go' : 'route-stop', run };
    if (!send(cmd, { ...mark(), kind: 'card', chat, turn, was: runMark(chat, turn) }))
      nodes.get(turn)?.card?.say(V.notSent);
    render();
  };
  const makeCard = (turn: string): RouteCard =>
    createRouteCard({
      accents: o.accents,
      current: () => model(turn),
      place(at) {
        const r = at.getBoundingClientRect();
        const s = scroller.getBoundingClientRect();
        return { x: r.left - s.left, y: r.top - s.top + scroller.scrollTop + jumps * 1e4 };
      },
      send: cardSend,
      save: keepRecipe,
      openJob: o.openJob,
      redraw: () => render(),
    });

  // ---- facts (TASK-747) --------------------------------------------------------------------------
  const factsHtml = (t: ChatTurn): string => {
    const rows = (t.facts ?? []).map((f, k) => {
      const key = `fact:${esc(t.id)}:${k}`;
      const busy = pending?.kind === 'fact' && pending.turn === t.id && pending.k === k;
      const act = (add: boolean): string => {
        const label = add ? F.add : F.skip;
        return `<button type="button" class="mar-abtn${add ? ' mar-chat-add' : ''}" data-fact="${k}" data-turn="${esc(t.id)}" data-add="${add ? 1 : 0}" data-k="${key}:${add ? 'add' : 'skip'}" aria-label="${esc(F.about(label, f.text))}"${busy ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
      };
      const why = factSaid?.turn === t.id && factSaid.k === k && !f.state ? factSaid.text : '';
      return `<li tabindex="-1" data-k="${key}"${f.state ? ` data-s="${f.state}"` : ''}><p><b>${esc(BRAND.sections[f.section].heading)}</b> ${esc(f.text)}</p>${
        f.state
          ? `<span class="mar-chat-done">${esc(F.state[f.state])}</span>`
          : `<div>${act(true)}${act(false)}</div>`
      }${why ? `<p class="mar-chat-why" role="alert">${esc(why)}</p>` : ''}</li>`;
    });
    const dropped = t.factsDropped
      ? `<p class="mar-chat-dropped">${esc(F.dropped(t.factsDropped))}</p>`
      : '';
    return rows.length
      ? `<div class="mar-chat-facts"><p><b>${esc(F.ask)}</b></p><ul>${rows.join('')}</ul>${dropped}</div>`
      : dropped;
  };
  const decide = (b: HTMLButtonElement): void => {
    const { turn = '', add } = b.dataset;
    const k = Number(b.dataset.fact);
    if (pending || !chatOf(cur)) return;
    const a = avail();
    factSaid = null;
    // onto the line itself: its buttons go when the answer is there
    focus(b.closest('li') as HTMLElement);
    if (a !== 'ok') note = availText[a];
    else
      send(
        { type: 'chat', op: 'fact', id: cur, turn, n: k, add: add === '1' },
        { ...mark(), kind: 'fact', id: cur, turn, k },
      );
    render();
  };

  // ---- drawing -----------------------------------------------------------------------------------
  const makeTurn = (): TurnNode => {
    const li = document.createElement('li');
    li.innerHTML =
      '<div class="mar-chat-me"></div><div class="mar-chat-agent"></div><div></div><p class="mar-chat-foot"></p>';
    const [me, agent, slot, foot] = li.children as unknown as HTMLElement[];
    return { el: li, me, agent, slot, foot };
  };
  const agentHtml = (t: ChatTurn, name: string, last: boolean): string => {
    const v = turnView(t);
    const reply = t.reply
      ? `<p class="mar-chat-reply"><span class="mar-jsr">${esc(name)}: </span>${esc(t.reply)}</p>`
      : '';
    const question = t.question
      ? `<div class="mar-chat-q"><p>${esc(t.question.text)}</p>${
          t.question.options?.length
            ? `<div>${t.question.options
                .map((x, i) =>
                  last
                    ? `<button type="button" class="mar-asf" data-option="${i}" data-k="opt:${esc(t.id)}:${i}" title="${esc(V.askOption)}">${esc(x)}</button>`
                    : `<span>${esc(x)}</span>`,
                )
                .join('')}</div>`
            : ''
        }</div>`
      : '';
    const state = v.state
      ? `<p class="mar-chat-state" data-s="${t.status}">${esc(v.state)}${v.detail ? `<small>${esc(v.detail)}</small>` : ''}</p>`
      : '';
    const extra = [v.plain, v.refused]
      .filter(Boolean)
      .map((x) => `<p class="mar-chat-warn">${esc(x)}</p>`)
      .join('');
    return `${reply}${question}${factsHtml(t)}${extra}${state}`;
  };
  const renderTurns = (c: FleetChat | undefined, turns: readonly ChatTurn[]): void => {
    turnOrder = syncKeyed(
      nodes,
      turnOrder,
      turns.map((t) => t.id),
      {
        make: makeTurn,
        insert: (n, ref) => turnsEl.insertBefore(n.el, ref ? ref.el : null),
        drop: (n) => n.el.remove(),
      },
    );
    const name = who(c?.brand);
    turns.forEach((t, i) => {
      const n = nodes.get(t.id) as TurnNode;
      // a morning summary answers nobody: its day stands where the message would be (TASK-751)
      n.me.classList.toggle('mar-chat-auto', !!t.auto);
      setHtml(
        n.me,
        t.auto
          ? `<p>${esc(`${MORNING.title} · ${relTime(t.at, o.now(), o.tzMin(o.now()))}`)}</p>`
          : `<p><span class="mar-jsr">${esc(V.you)}: </span>${esc(t.prompt)}</p>`,
      );
      setHtml(n.agent, agentHtml(t, name, i === turns.length - 1));
      const m = model(t.id);
      if (m) {
        if (!n.card) n.slot.append((n.card = makeCard(t.id)).el);
        n.card.draw(m, pending?.kind === 'card' && pending.turn === t.id);
        if (naming === cur) n.card.name();
        const was = runStates.get(t.id);
        if (was !== undefined && was !== m.status && m.status) put(live, `${m.title}: ${m.status}`);
        runStates.set(t.id, m.status);
      }
      const cost = t.auto ? MORNING.cost : usd;
      put(n.foot, t.costUsd === undefined ? '' : V.cost(cost(t.costUsd)));
    });
  };
  const renderList = (now: number): void => {
    const all = chats();
    const active = document.activeElement as HTMLElement | null;
    const had = active && list.contains(active) ? active.dataset.k : undefined;
    rowOrder = syncKeyed(
      rows,
      rowOrder,
      all.map((c) => c.id),
      {
        make: () => document.createElement('li'),
        insert: (n, ref) => list.insertBefore(n, ref),
        drop: (n) => n.remove(),
      },
    );
    const tz = o.tzMin(now);
    for (const c of all) {
      const runs = (store.chat?.routes ?? []).filter((x) => x.chat === c.id);
      const run = runs.find((x) => x.status === 'paused' || x.status === 'interrupted') ?? runs[0];
      const tag = run
        ? `<span class="mar-atag" data-s="${run.status}">${esc(`${R.runHead}: ${R.run[run.status]}`)}</span>`
        : '';
      setHtml(
        rows.get(c.id) as HTMLLIElement,
        `<button type="button" data-chat="${esc(c.id)}" data-k="chat:${esc(c.id)}"${c.id === cur ? ' aria-current="true"' : ''}><b>${esc(c.title || V.untitled)}</b><span>${esc(who(c.brand))} · <i data-s="${c.status}">${esc(V.status[c.status])}</i> · ${esc(relTime(c.updatedAt, now, tz))}</span>${c.unread ? `<span class="mar-atag mar-chat-unread">${esc(MORNING.unread)}</span>` : ''}${tag}</button>`,
      );
    }
    if (had && document.activeElement !== active)
      list.querySelector<HTMLElement>(`[data-k="${CSS.escape(had)}"]`)?.focus({
        preventScroll: true,
      });
  };
  const startHtml = (): string => {
    const brands = store.brands ?? [];
    const chip = (id: string, label: string): string =>
      `<button type="button" class="mar-asf" data-brand="${esc(id)}" data-k="brand:${esc(id)}" aria-pressed="${brandPick === id}">${esc(label)}</button>`;
    const empty = chats().length
      ? ''
      : `<p class="mar-chat-empty"><b>${esc(V.empty)}</b>${esc(V.emptyHint)}</p>`;
    return `${empty}<p>${esc(V.newHint)}</p><div role="group" aria-label="${esc(V.withLabel)}">${chip('', V.general)}${brands.map((b) => chip(b.id, b.name)).join('')}</div>`;
  };
  // ---- recipes (TASK-750) ------------------------------------------------------------------------
  const recipesHtml = (): string => {
    const all = forceOff ? undefined : store.chat?.recipes;
    if (!all) return '';
    // "Genel" shows every one, so that none is out of reach when its brand is gone
    const list = brandPick ? all.filter((r) => r.brand === brandPick) : all;
    const busy = !!pending || avail() !== 'ok';
    const items = list.map((r) => {
      const id = esc(r.id);
      const btn = (act: string, label: string, cls = '', off = false): string =>
        `<button type="button" class="mar-abtn${cls}" data-recipe="${id}" data-do="${act}" data-k="recipe:${id}:${act}" aria-label="${esc(K.about(label, r.name))}"${off ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
      const acts =
        dropAsk === r.id
          ? `<b>${esc(K.removeAsk)}</b>${btn('drop', K.removeGo, ' mar-abtn-danger', busy)}${btn('keep', V.cancel)}`
          : `${r.why ? '' : btn('run', K.run, ' mar-chat-run', busy)}${btn('ask', K.remove)}`;
      const islands = r.islands
        .map((i) => `<span style="--acc:${o.accents[i]}">${esc(THEMES[i].displayName)}</span>`)
        .join('');
      const said = recipeSaid?.id === r.id && recipeSaid.text !== r.why ? recipeSaid.text : '';
      return `<li tabindex="-1" data-k="recipe:${id}"><p><b>${esc(r.name)}</b><small>${esc(r.brand === undefined ? K.noBrand : who(r.brand))}</small></p><p class="mar-chat-isles">${islands}</p>${r.why ? `<p class="mar-chat-warn">${esc(r.why)}</p>` : ''}<div>${acts}</div>${said ? `<p class="mar-chat-why" role="alert">${esc(said)}</p>` : ''}</li>`;
    });
    const body = items.length
      ? `<ul>${items.join('')}</ul>`
      : store.chat?.recipesBroken
        ? `<p class="mar-chat-warn">${esc(RECIPE_WHY.file)}</p>`
        : `<p class="mar-chat-none">${esc(all.length ? K.none : K.hint)}</p>`;
    return `<h4>${esc(K.head)}</h4>${body}`;
  };
  const renderRecipes = (show: boolean): void => {
    const html = show ? recipesHtml() : '';
    recipesEl.hidden = !html;
    const active = document.activeElement as HTMLElement | null;
    const had = active && recipesEl.contains(active) ? active.dataset.k : undefined;
    setHtml(recipesEl, html);
    // an event redrew the list: the focus stays with the same button
    if (had && !recipesEl.contains(document.activeElement))
      recipesEl
        .querySelector<HTMLElement>(`[data-k="${CSS.escape(had)}"]`)
        ?.focus({ preventScroll: true });
  };
  const onRecipe = (b: HTMLButtonElement): void => {
    const { recipe = '', do: act } = b.dataset;
    recipeSaid = null;
    if (act === 'ask' || act === 'keep') {
      dropAsk = act === 'ask' ? recipe : '';
      render();
      // never onto "Evet, sil"
      const next = act === 'ask' ? 'keep' : 'ask';
      const to = recipesEl.querySelector<HTMLElement>(
        `[data-k="recipe:${CSS.escape(recipe)}:${next}"]`,
      );
      if (to) focus(to);
      return;
    }
    if (pending) return;
    const a = avail();
    // onto the recipe itself: its buttons may go when the answer is there
    focus(b.closest('li') as HTMLElement);
    dropAsk = '';
    if (a !== 'ok') note = availText[a];
    else if (act === 'drop')
      send({ type: 'chat', op: 'recipe-remove', recipe }, { ...mark(), kind: 'unrecipe', recipe });
    else {
      const id = crypto.randomUUID();
      send(
        { type: 'chat', op: 'recipe-run', recipe, id },
        { ...mark(), kind: 'recipe', recipe, id },
      );
    }
    render();
  };

  const renderTalk = (): void => {
    const c = chatOf(cur);
    const isNew = cur === NEW || cur === '';
    const a = avail();
    const turns = c ? store.chatTurns(c.id) : undefined;
    if (brandPick && brandName(brandPick) === undefined) brandPick = '';
    put(title, c ? c.title || V.untitled : isNew ? V.newTitle : V.loading);
    put(
      sub,
      c
        ? `${who(c.brand)} · ${V.total(usd(c.costUsd), !!c.costOpen)}`
        : isNew
          ? who(brandPick || undefined)
          : '',
    );
    sub.title = c?.costOpen ? CHAT.costOpen : '';
    delBtn.hidden = !c || c.status === 'running';
    askEl.hidden = !confirmDel || !c || c.status === 'running';
    setHtml(
      banner,
      [
        ...(a === 'ok' ? [] : [availText[a]]),
        ...(brandGone(c) ? [V.brandGone] : []),
        ...(c?.closed ?? []).map((x) =>
          V.closed(
            projects().find((p) => p.id === x.project)?.name ?? x.project,
            CHAT.closed[x.why],
          ),
        ),
      ]
        .map((x) => `<p>${esc(x)}</p>`)
        .join(''),
    );

    // at the end before anything is added: stay there
    const key = c ? c.id : NEW;
    const shown = scroller.clientHeight > 0;
    const moved = key !== drawnFor;
    const stick = !moved && !place && shown && atEnd(scroller);
    if (moved) {
      drawnFor = key;
      place = true;
      lastState = '';
      runStates.clear();
      for (const n of nodes.values()) n.el.remove();
      nodes.clear();
      turnOrder = [];
    }
    startEl.hidden = !isNew;
    if (isNew) setHtml(startEl, startHtml());
    renderRecipes(isNew);
    loadEl.hidden = isNew || !!turns;
    renderTurns(c, turns ?? []);
    if (shown && (turns || isNew)) {
      const to = place ? (left.get(key) ?? 'end') : stick ? 'end' : null;
      if (to !== null) scrollTo(isNew ? 0 : to);
      place = false;
    }
    // on screen, not only chosen: a narrow card may show the list, the tab may be in the background
    if (c?.unread && turns && shown && document.visibilityState === 'visible') {
      const what = `${c.id}:${c.updatedAt}:${store.bridge?.startedAt}`;
      if (what !== readSent) {
        readSent = what;
        store.send({ type: 'chat', op: 'read', id: c.id });
      }
    }
    const last = turns?.at(-1);
    const state = last ? `${last.id}:${last.status}` : '';
    if (lastState.endsWith(':running') && state !== lastState && last?.status !== 'running')
      put(live, last?.status === 'done' ? V.answered : turnView(last as ChatTurn).state);
    lastState = state;

    const running = c?.status === 'running';
    const readOnly = brandGone(c);
    stopBtn.hidden = !running;
    sendBtn.setAttribute('aria-disabled', String(a !== 'ok' || running || readOnly || !!pending));
    field.readOnly = readOnly;
    const ph = V.placeholder((c ? c.brand : brandPick) ? who(c ? c.brand : brandPick) : '');
    if (field.placeholder !== ph) field.placeholder = ph;
    // a reason that no longer holds goes
    if (
      (note === CHAT.why.busy && !running) ||
      (note === R.sending && !pending) ||
      (a === 'ok' && (Object.values(availText) as string[]).includes(note))
    )
      note = '';
    put(noteEl, note);
  };
  const scrollTo = (to: number | 'end'): void => {
    const before = scroller.scrollTop;
    scroller.scrollTop = to === 'end' ? scroller.scrollHeight : to;
    if (Math.abs(scroller.scrollTop - before) <= 1) return;
    jumps++;
    for (const n of nodes.values()) n.card?.watch();
  };

  function render(): void {
    const had = document.activeElement as HTMLElement | null;
    const inside = !!had && el.contains(had);
    draw();
    // a press put the focus on a card's title: after the conversation has moved, it is in view
    const on = document.activeElement;
    if (on !== had && on?.matches('.mar-route h4')) on.scrollIntoView({ block: 'nearest' });
    // the focused button went away with what it was for: the title, never another button
    if (inside && (!had.isConnected || had.closest('[hidden]'))) {
      if (!el.contains(document.activeElement) || document.activeElement === had) focus(title);
    }
  }
  function draw(): void {
    ask();
    settle();
    const a = avail();
    // nothing to show: the whole tab says what to do
    const bare = a !== 'ok' && chats().length === 0;
    how.hidden = !bare;
    side.hidden = main.hidden = bare;
    if (bare) return put(how.firstElementChild as HTMLElement, availText[a]);
    // the conversation that was on screen is gone (deleted here or in another window)
    if (cur && cur !== NEW && !chatOf(cur) && !(pending?.kind === 'new' && pending.id === cur)) {
      pane = 'list';
      cur = '';
      drafted = NEW;
      field.value ||= drafts.get(NEW) ?? '';
    }
    // chosen once, then pinned: a newer conversation must not take the screen from the user
    if (!cur) {
      const first = chats()[0]?.id ?? NEW;
      // what was typed stays in the field
      if (field.value) cur = NEW;
      else select(first);
      ask();
    }
    el.dataset.pane = pane;
    renderList(o.now());
    renderTalk();
  }

  // ---- events ------------------------------------------------------------------------------------
  const focus = (e: HTMLElement): void => {
    if (!o.capture) e.focus({ preventScroll: true });
  };
  const toList = (): void => {
    pane = 'list';
    render();
    const row = list.querySelector<HTMLElement>('[aria-current="true"]');
    focus(row ?? q<HTMLElement>('.mar-chat-new'));
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    // the cards answer for their own buttons
    if (!b || b.closest('.mar-route')) return;
    const d = b.dataset;
    if (e.detail > 1) return;
    if (d.chat) {
      select(d.chat);
      pane = 'talk';
      render();
      if (narrow()) focus(title);
    } else if (d.act === 'new') {
      select(NEW);
      pane = 'talk';
      render();
      focus(field);
    } else if (d.recipe !== undefined) {
      if (b.getAttribute('aria-disabled') !== 'true') onRecipe(b);
    } else if (d.fact !== undefined) {
      if (b.getAttribute('aria-disabled') !== 'true') decide(b);
    } else if (d.brand !== undefined) {
      brandPick = d.brand;
      render();
    } else if (d.option !== undefined) {
      const x = store.chatTurns(cur)?.at(-1)?.question?.options?.[Number(d.option)];
      if (x === undefined) return;
      field.value = field.value ? `${field.value.trimEnd()}\n${x}` : x;
      focus(field);
    } else if (d.act === 'list') toList();
    else if (d.act === 'send') submit();
    else if (d.act === 'stop') {
      if (!pending && chatOf(cur))
        send({ type: 'chat', op: 'stop', id: cur }, { ...mark(), kind: 'stop', id: cur });
      render();
      focus(field);
    } else if (d.act === 'del') {
      confirmDel = true;
      render();
      focus(q<HTMLElement>('[data-act="del-no"]'));
    } else if (d.act === 'del-no') {
      confirmDel = false;
      render();
      focus(delBtn);
    } else if (d.act === 'del-yes') {
      confirmDel = false;
      const id = cur;
      if (!pending && chatOf(id)) {
        drafts.delete(id);
        field.value = '';
        send({ type: 'chat', op: 'remove', id }, { ...mark(), kind: 'remove', id });
      }
      render();
      focus(q<HTMLElement>('.mar-chat-new'));
    }
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.target === field) {
      const act = composerKey(e);
      if (act === 'none') return;
      e.preventDefault();
      if (act === 'send') submit();
    } else if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };
  const onScroll = (): void => {
    if (scroller.clientHeight > 0 && !place && drawnFor)
      left.set(drawnFor, atEnd(scroller) ? 'end' : scroller.scrollTop);
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  scroller.addEventListener('scroll', onScroll);
  // shown again, or resized (the field, a banner): a conversation left at its end stays there
  const sizes = new ResizeObserver(() => {
    const hidden = scroller.clientHeight === 0;
    // back on screen: whatever card is there has to be read again
    if (!hidden && wasHidden) jumps++;
    wasHidden = hidden;
    if (hidden || !drawnFor || drawnFor === NEW) return;
    scrollTo(left.get(drawnFor) ?? 'end');
    for (const n of nodes.values()) n.card?.watch();
  });
  sizes.observe(scroller);

  return {
    el,
    render,
    show(arg) {
      forceOff = arg === '@off';
      brandPick = '';
      confirmDel = false;
      dropAsk = '';
      naming = '';
      if (o.capture && arg.startsWith('@ad,')) arg = naming = arg.slice(4);
      if (arg === '@new') {
        select(NEW);
        pane = 'talk';
      } else if (arg && !arg.startsWith('@')) {
        select(arg);
        pane = 'talk';
        left.set(arg, 'end');
        place = true;
      } else pane = 'list';
    },
    compose(text) {
      forceOff = false;
      brandPick = '';
      select(NEW);
      pane = 'talk';
      render();
      if (main.hidden) return false;
      if (text) field.value = field.value ? `${field.value.trimEnd()}\n${text}` : text;
      focus(field);
      return true;
    },
    current: () => (cur === NEW ? '' : cur),
    back() {
      for (const n of nodes.values()) if (n.card?.back()) return true;
      const keep = recipesEl.offsetParent
        ? recipesEl.querySelector<HTMLElement>(`[data-k="recipe:${CSS.escape(dropAsk)}:keep"]`)
        : null;
      if (dropAsk && keep) {
        // the same as "Vazgeç": back onto the button that asked
        onRecipe(keep as HTMLButtonElement);
        return true;
      }
      if (confirmDel) {
        confirmDel = false;
        render();
        focus(delBtn);
        return true;
      }
      if (!narrow() || pane === 'list' || main.hidden) return false;
      toList();
      return true;
    },
    dispose() {
      sizes.disconnect();
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      scroller.removeEventListener('scroll', onScroll);
      el.remove();
    },
  };
}
