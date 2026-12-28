/**
 * Giving a job (TASK-758): write, see the plan, start it, one step at a time in the same place. Which
 * step it is and what it says is `fleet/give.ts`, read off one general conversation; this draws it and
 * sends what the user presses.
 *
 * There is one element for all of it. It stands in the command card on the map or, while it is open,
 * on the panel's page "Yeni iş ver": nothing is lost on the way, and a plan has one place where it
 * can be started. The approval is the plan card's own (`route-card.ts`, its short form): this file
 * passes on the command that card built and cannot build one.
 *
 * What costs quota is a press: "İş ver", "Gönder", a ready answer, "Tekrar dene". Nothing is sent by a
 * link, a reload or an event.
 */
import { CHAT_VIEW as V } from '../content/chat.ts';
import { GIVE as G } from '../content/frame.ts';
import { THEMES } from '../content/themes.ts';
import {
  availHow,
  chatAvail,
  composerKey,
  messageError,
  type ChatAvail,
} from '../fleet/chat-view.ts';
import type { FleetStore } from '../fleet/client.ts';
import {
  giveIsHigh,
  givePlan,
  giveSays,
  giveStep,
  parseGiveMark,
  type GiveMark,
  type GiveStep,
  type GiveView,
} from '../fleet/give.ts';
import type { BridgeInfo, ChatCommand, FleetChat } from '../fleet/protocol.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { put, setHtml } from './dom.ts';
import { missing } from './how.ts';
import { escHtml as esc } from './md.ts';
import { createRouteCard } from './route-card.ts';

/** Where the steps are on screen; '' nowhere. */
export type GivePlace = 'map' | 'page' | '';

export interface Give {
  el: HTMLElement;
  /** The step has to be read: the command card needs its tall box. */
  readonly high: boolean;
  /** The step is the box itself: nothing is under way. */
  readonly idle: boolean;
  /** An answer waits for the user. */
  readonly ready: '' | 'plan' | 'other';
  /** A message or a command is on its way, or the plan is being made. */
  readonly busy: boolean;
  /** The conversation on the map (`Board.mapFocus`), null none. */
  focus(): string | null;
  /** Where it stands now; elsewhere than before: a plan has to be read again. */
  place(at: GivePlace): void;
  /** Its box changed after it was drawn: a plan's reading time starts now, not at the first press. */
  moved(): void;
  render(): void;
  /** Text into the box ('' leaves it), and the keyboard. */
  write(text: string): void;
  /** Opens the plan of a kept job; `refused` gets the bridge's reason. */
  useRecipe(recipe: string, refused: (why: string) => void): void;
  /** Shots and links: a conversation's id, `off`, `own`; any other text is sent in the mock only. */
  show(arg: string): void;
  /** Esc: true when a step back was taken. */
  back(): boolean;
  dispose(): void;
}

export interface GiveOptions {
  store: FleetStore;
  accents: Readonly<Record<ThemeId, string>>;
  now(): number;
  tzMin(now: number): number;
  capture: boolean;
  /** İşler at this job; '' the list. */
  openJob(id: string): void;
  openChat(id: string): void;
  /** The form that gives a job to one island. */
  onIsland(t: ThemeId): void;
  /** Something changed here: draw again. */
  onChange(): void;
}

/** The one command on its way. */
type Pending = { n: number; bridge: BridgeInfo | undefined } & (
  | { kind: 'send'; id: string; fresh: boolean; turns: number; text: string }
  | { kind: 'stop' }
  | { kind: 'card' }
  | { kind: 'recipe'; id: string; refused: (why: string) => void }
);
type Send = Extract<Pending, { kind: 'send' }>;

type Act =
  | 'go'
  | 'stop'
  | 'drop'
  | 'plan'
  | 'edit'
  | 'back'
  | 'read'
  | 'retry'
  | 'job'
  | 'next'
  | 'own'
  | 'own-back';

const KEY = 'mar-give:';
/** Steps with the text field. */
const hasField = (s: GiveStep): boolean =>
  s.kind === 'write' ||
  s.kind === 'edit' ||
  s.kind === 'refused' ||
  (s.kind === 'ask' && !s.options.length);

export function createGive(o: GiveOptions): Give {
  const { store } = o;
  /** Invented data: nothing here starts anything, and it says so. */
  const sample = store.mode === 'mock';
  const el = document.createElement('div');
  el.className = 'mar-give';
  // a step without a title of its own takes the keyboard here
  el.tabIndex = -1;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', G.field);
  el.innerHTML = `
    <div class="mar-give-text"><h3 tabindex="-1"></h3><div class="mar-give-body"></div></div>
    <textarea rows="2" aria-label="${esc(G.field)}" aria-describedby="mar-give-note"></textarea>
    <p class="mar-give-note" id="mar-give-note"></p>
    <div class="mar-give-acts"></div>
    <p class="mar-jsr" aria-live="polite"></p>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const textEl = q<HTMLElement>('.mar-give-text');
  const head = q<HTMLElement>('h3');
  const body = q<HTMLElement>('.mar-give-body');
  const field = q<HTMLTextAreaElement>('textarea');
  const noteEl = q<HTMLElement>('.mar-give-note');
  const acts = q<HTMLElement>('.mar-give-acts');
  const live = q<HTMLElement>('.mar-jsr');

  // ---- what this tab remembers
  const box = ((): Storage | null => {
    try {
      return o.capture ? null : window.sessionStorage;
    } catch {
      return null;
    }
  })();
  const readMark = (): string | null => {
    try {
      return box?.getItem(KEY + store.mode) ?? null;
    } catch {
      return null;
    }
  };
  const mark: GiveMark = parseGiveMark(readMark());
  let saved = '';
  const save = (): void => {
    mark.text = field.value;
    const s = JSON.stringify(mark);
    if (s === saved) return;
    saved = s;
    try {
      box?.setItem(KEY + store.mode, s);
    } catch {
      // full or refused: it lasts as long as the page
    }
  };
  field.value = mark.text;

  let pending: Pending | null = null;
  /** A message that was on its way when the connection went: it may have arrived. */
  let lost: Send | null = null;
  let asked: { id: string; bridge: BridgeInfo | undefined } | null = null;
  let note: { text: string; warn: boolean } | null = null;
  /** The islands to choose from are open (chat is off). */
  let own = false;
  let forced: ChatAvail | null = null;
  let where: GivePlace = '';
  /** Times the element moved or came back: a card's place on screen. */
  let moves = 0;
  let now: GiveStep = { kind: 'write' };
  let shownKey = '';
  let planTurn = '';
  /** The run whose "İş başladı" is on screen, and the timer that ends it. */
  let over = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Where the focus goes with the next step: a field the user asked for. */
  let toField = false;

  const avail = (): ChatAvail => forced ?? chatAvail(store);
  const chatOf = (id: string): FleetChat | undefined => store.chat?.chats.find((c) => c.id === id);
  const refusals = (): number => store.refusals.get('chat')?.n ?? 0;
  const sent = (): { n: number; bridge: BridgeInfo | undefined } => ({
    n: refusals(),
    bridge: store.bridge,
  });
  const say = (text: string, warn = true): void => void (note = text ? { text, warn } : null);
  const view = (v: GiveView): void => void (mark.view = v);
  const lastTurn = () => store.chatTurns(mark.chat)?.at(-1);

  /** The box again. The conversation stays in Sohbet. */
  const clear = (): void => {
    mark.chat = '';
    view('');
    own = false;
  };
  /** A message that did not arrive is where it was typed again. */
  const giveBack = (p: Send): void => {
    field.value ||= p.text;
    if (p.fresh) clear();
    else view('edit');
  };

  const card = createRouteCard({
    accents: o.accents,
    current: () => givePlan(store, mark.chat, planTurn, o.tzMin(o.now())),
    // on the map the card stands still on the screen; on the page the user may scroll it
    place(at) {
      const r = at.getBoundingClientRect();
      const base = where === 'page' ? el.getBoundingClientRect() : { left: 0, top: 0 };
      return { x: r.left - base.left, y: r.top - base.top + moves * 1e4 };
    },
    send(cmd) {
      if (pending) return card.say(V.route.sending);
      const a = avail();
      if (a !== 'ok') return card.say(a === 'offline' ? V.route.offline : V.route.off);
      pending = { ...sent(), kind: 'card' };
      if (!store.send(cmd)) {
        pending = null;
        card.say(V.route.offline);
      }
      o.onChange();
    },
    short(act) {
      if (pending) return;
      if (act === 'whole') return o.openChat(mark.chat);
      if (act === 'drop') {
        clear();
        field.value = '';
        say(G.plan.kept, false);
      } else {
        view('edit');
        toField = true;
      }
      o.onChange();
    },
    // the short form is a plan that nobody approved yet: it has neither
    save: () => {},
    openJob: () => {},
    redraw: () => o.onChange(),
  });
  textEl.after(card.el);

  // ---- commands ----------------------------------------------------------------------------------
  const send = (cmd: ChatCommand, p: Pending): boolean => {
    pending = p;
    if (store.send(cmd)) return true;
    pending = null;
    return false;
  };
  /** A message: the first of a new conversation, or the next one of this one. */
  const message = (text: string): void => {
    const a = avail();
    const why =
      a !== 'ok'
        ? G.blocked[a]
        : pending
          ? V.route.sending
          : text.trim()
            ? messageError(text)
            : G.empty;
    if (why) {
      say(why);
      toField = true;
      return o.onChange();
    }
    const id = mark.chat || crypto.randomUUID();
    const fresh = !mark.chat;
    const p: Send = {
      ...sent(),
      kind: 'send',
      id,
      fresh,
      turns: chatOf(id)?.turns ?? 0,
      text,
    };
    say('');
    field.value = '';
    mark.chat = id;
    view('');
    const prompt = text;
    const ok = send(
      fresh ? { type: 'chat', op: 'new', id, prompt } : { type: 'chat', op: 'send', id, prompt },
      p,
    );
    if (!ok) {
      giveBack(p);
      say(G.notSent);
    }
    o.onChange();
  };

  /** A refusal gives back what was sent; an answer lets the next command go. */
  const settle = (): void => {
    if (lost && store.connected && store.bridge !== lost.bridge) {
      // it had arrived after all: the conversation goes on, the text is not sent twice
      if ((chatOf(lost.id)?.turns ?? 0) > lost.turns) {
        mark.chat = lost.id;
        view('');
        if (field.value === lost.text) field.value = '';
        say('');
      }
      lost = null;
    }
    const p = pending;
    if (!p) return;
    const gone = !store.connected || p.bridge !== store.bridge;
    if (p.kind === 'send') {
      if ((chatOf(p.id)?.turns ?? 0) > p.turns) pending = null;
      else if (gone || refusals() > p.n) {
        pending = null;
        giveBack(p);
        say(gone ? G.lost : (store.refusals.get('chat')?.message ?? G.notSent));
        if (gone) lost = p;
      }
      return;
    }
    if (gone) return void (pending = null);
    if (refusals() > p.n) {
      pending = null;
      const why = store.refusals.get('chat')?.message ?? '';
      if (p.kind === 'card') card.say(why);
      else if (p.kind === 'recipe') p.refused(why);
      // a refused stop: the answer was there first, and it is what is shown now
      return;
    }
    if (p.kind === 'recipe') {
      if (!chatOf(p.id)) return;
      pending = null;
      mark.chat = p.id;
      view('');
      say('');
    } else if (p.kind === 'card') {
      if (store.chat?.routes?.some((r) => r.chat === mark.chat && r.turn === planTurn))
        pending = null;
    } else {
      const t = lastTurn();
      if (t?.status === 'running') return;
      pending = null;
      if (t?.status !== 'stopped') return;
      field.value ||= t.prompt;
      if (store.chatTurns(mark.chat)?.some((x) => x.route)) view('plan');
      else clear();
      say(G.dropped, false);
    }
  };
  /** The turns of the conversation, once per connection (a reload, a reconnect). */
  const ask = (): void => {
    const id = mark.chat;
    if (!id || avail() !== 'ok' || store.chatTurns(id) || !chatOf(id)) return;
    if (asked && asked.id === id && asked.bridge === store.bridge) return;
    asked = { id, bridge: store.bridge };
    store.send({ type: 'chat', op: 'open', id });
  };

  // ---- drawing -----------------------------------------------------------------------------------
  interface Look {
    head: string;
    body: string;
    acts: [Act, string][];
    note: string;
    placeholder: string;
  }
  const line = (text: string, cls = ''): string =>
    text ? `<p${cls ? ` class="${cls}"` : ''}>${esc(text)}</p>` : '';
  const chips = (items: string): string => `<div class="mar-give-chips">${items}</div>`;
  const look = (s: GiveStep): Look => {
    const l = (more: Partial<Look>): Look => ({
      head: '',
      body: '',
      acts: [],
      note: '',
      placeholder: '',
      ...more,
    });
    const toPlan: [Act, string][] = 'plan' in s && s.plan ? [['plan', G.toPlan]] : [];
    switch (s.kind) {
      case 'write':
        return l({
          note: G.note,
          acts: [['go', G.go]],
          // the phone's box is one line: no room for the example
          placeholder: el.closest('.mar-cmd-phone') ? G.field : G.placeholder,
        });
      case 'blocked':
        if (own)
          return l({
            head: G.own.head,
            body: chips(
              THEME_IDS.map(
                (t) =>
                  `<button type="button" data-island="${t}" data-k="isle:${t}" style="--acc:${o.accents[t]}"><i></i>${esc(THEMES[t].displayName)}</button>`,
              ).join(''),
            ),
            acts: [['own-back', G.own.back]],
          });
        return l({
          body: missing(G.blocked[s.avail], availHow[s.avail]),
          acts: s.avail === 'offline' ? [] : [['own', G.own.go]],
        });
      case 'load':
        return l({ body: line(G.load) });
      case 'think': {
        const off = avail() === 'offline';
        return l({
          head: G.think.head,
          body:
            (off ? line(G.blocked.offline) : line(s.doing || G.think.hint, 'mar-give-doing')) +
            line(s.sent && `“${s.sent}”`, 'mar-give-sent'),
          acts: [['stop', G.drop]],
        });
      }
      case 'plan':
        return l({ body: line(s.asks && G.plan.asks(s.asks), 'mar-give-asks') });
      case 'edit':
        return l({
          head: s.plan ? G.edit.head : G.edit.plainHead,
          note: G.edit.note,
          acts: [
            ['go', G.edit.go],
            ...(toPlan.length ? toPlan : ([['back', G.edit.back]] as [Act, string][])),
          ],
          placeholder: s.plan ? G.edit.placeholder : G.edit.plainHead,
        });
      case 'ask':
        return l({
          head: s.text,
          body:
            line(s.lead, 'mar-give-lead') +
            (s.options.length
              ? chips(
                  s.options
                    .map(
                      (x, i) =>
                        `<button type="button" data-option="${i}" data-k="opt:${i}">${esc(x)}</button>`,
                    )
                    .join(''),
                )
              : ''),
          note: s.options.length ? G.ask.choose : G.edit.note,
          acts: [
            ...(s.options.length
              ? ([['edit', G.ask.own]] as const)
              : ([['go', G.edit.go]] as const)),
            ...toPlan,
            ['drop', G.drop],
            ['read', G.whole],
          ] as [Act, string][],
          placeholder: G.ask.placeholder,
        });
      case 'answer':
        return l({
          head: G.answer.head,
          body: line(s.text, 'mar-give-reply'),
          acts: [['read', G.whole], ['edit', G.answer.reply], ...toPlan, ['drop', G.answer.close]],
        });
      case 'refused':
        return l({
          head: G.refused.head,
          body: line(s.why),
          note: G.edit.note,
          acts: [['go', G.refused.go], ...toPlan, ['drop', G.drop], ['read', G.whole]],
          placeholder: G.field,
        });
      case 'failed':
        return l({
          head: G.failed.head,
          body: line(s.why) + line(G.failed.sent(s.sent), 'mar-give-sent'),
          note: G.failed.note,
          acts: [['retry', G.failed.retry], ['edit', G.plan.edit], ...toPlan, ['drop', G.drop]],
        });
      case 'started':
        return l({
          head: sample ? G.started.sample : G.started.head,
          body: line(s.title, 'mar-give-sent') + (sample ? line(G.started.sampleNote) : ''),
          acts: [
            ['job', G.started.job],
            ['next', G.started.next],
          ],
        });
    }
  };
  /** Changes when the user is at another step, not with every line of a step. */
  const keyOf = (s: GiveStep): string =>
    s.kind === 'write' || s.kind === 'blocked'
      ? `${s.kind}:${own}`
      : `${s.kind}:${s.kind === 'plan' ? s.turn : ''}:${mark.chat}:${pending?.kind === 'send' ? '' : (store.chatTurns(mark.chat)?.length ?? 0)}`;

  const focus = (e: HTMLElement): void => {
    if (!o.capture) e.focus({ preventScroll: true });
  };
  const endStarted = (s: GiveStep): void => {
    const run = s.kind === 'started' ? s.run : '';
    if (run === over) return;
    over = run;
    if (timer) clearTimeout(timer);
    timer = null;
    if (!run || o.capture) return;
    timer = setTimeout(() => {
      timer = null;
      clear();
      field.value = '';
      o.onChange();
    }, G.startedMs);
  };

  function render(): void {
    settle();
    // deleted in Sohbet, or a bridge that does not have it
    if (
      mark.chat &&
      pending?.kind !== 'send' &&
      store.ready &&
      store.connected &&
      !chatOf(mark.chat)
    )
      clear();
    ask();
    const s = giveStep({
      avail: avail(),
      chat: mark.chat,
      sending: pending?.kind === 'send',
      turns: store.chatTurns(mark.chat),
      routes: store.chat?.routes,
      view: mark.view,
    });
    if (s.kind === 'think' && pending?.kind === 'send') s.sent = pending.text;
    if (s.kind !== 'blocked') own = false;
    now = s;
    const key = keyOf(s);
    const changed = key !== shownKey;
    shownKey = key;
    if (changed && s.kind === 'refused') field.value ||= s.sent;
    endStarted(s);
    save();
    if (!where) return;

    const active = document.activeElement as HTMLElement | null;
    const had = !!active && el.contains(active);
    const v = look(s);
    el.dataset.step = s.kind;
    put(head, v.head);
    setHtml(body, v.body);
    textEl.hidden = !v.head && !v.body;
    field.hidden = !hasField(s) && !(s.kind === 'blocked' && field.value && !own);
    field.readOnly = s.kind === 'blocked';
    if (field.placeholder !== v.placeholder) field.placeholder = v.placeholder;
    const off = pending ? ' aria-disabled="true"' : '';
    // where choices stand, they are what to press
    const chosen = s.kind === 'ask' && s.options.length > 0;
    setHtml(
      acts,
      v.acts
        .map(
          ([act, label], i) =>
            `<button type="button" data-do="${act}" data-k="do:${act}"${i || chosen ? '' : ' class="mar-give-first"'}${off}>${esc(label)}</button>`,
        )
        .join(''),
    );
    if (s.kind === 'plan') {
      planTurn = s.turn;
      const m = givePlan(store, mark.chat, s.turn, o.tzMin(o.now()));
      card.el.hidden = !m;
      if (m) card.draw(m, pending?.kind === 'card');
    } else card.el.hidden = true;
    // a card out of sight is not watched any more: its next look counts as a new one
    if (card.el.hidden && planTurn && changed) moves++;
    const said = note?.text ?? (sample && (v.note || s.kind === 'plan') ? G.sample : v.note);
    put(noteEl, said);
    noteEl.hidden = !said;
    noteEl.classList.toggle('mar-give-warn', !!note?.warn);

    if (toField && !field.hidden && !o.capture) {
      field.focus({ preventScroll: true });
      if (note?.warn) put(live, note.text);
    } else if ((changed && had) || toField) {
      // the title, never a button: a held Enter or a second click must not press what came up
      if (s.kind === 'plan') card.focus();
      else focus(v.head ? head : el);
    } else if (changed) put(live, giveSays(s, sample) || (note?.text ?? ''));
    toField = false;
  }

  // ---- events ------------------------------------------------------------------------------------
  const act = (a: Act): void => {
    const s = now;
    if (a === 'go') return message(field.value);
    if (a === 'read') return o.openChat(mark.chat);
    if (a === 'job') {
      const run = s.kind === 'started' ? s.run : '';
      return o.openJob(store.requests.has(run) ? run : '');
    }
    if (a === 'retry') return s.kind === 'failed' ? message(s.sent) : undefined;
    say('');
    if (a === 'stop') {
      if (
        !pending &&
        !send({ type: 'chat', op: 'stop', id: mark.chat }, { ...sent(), kind: 'stop' })
      )
        say(G.notSent);
    } else if (a === 'plan') view('plan');
    else if (a === 'edit') {
      if (s.kind === 'failed') field.value ||= s.sent;
      view('edit');
      toField = true;
    } else if (a === 'back') view('');
    else if (a === 'next') {
      clear();
      field.value = '';
      toField = true;
    } else if (a === 'own' || a === 'own-back') own = a === 'own';
    else {
      if (s.kind === 'failed') field.value ||= s.sent;
      clear();
    }
    o.onChange();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    // the plan card answers for its own; the second click of a double click presses nothing
    if (!b || b.closest('.mar-route') || e.detail > 1) return;
    if (b.getAttribute('aria-disabled') === 'true') return;
    const d = b.dataset;
    if (d.do) act(d.do as Act);
    else if (d.island) o.onIsland(d.island as ThemeId);
    else if (d.option !== undefined && now.kind === 'ask') {
      const x = now.options[Number(d.option)];
      if (x !== undefined) message(x);
    }
  };
  /** The next step comes up under a double click: its second half focuses none of its buttons. */
  const onMouseDown = (e: MouseEvent): void => {
    if (e.detail > 1 && (e.target as Element).closest('button')) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.target !== field) {
      // a held key presses nothing here
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      if (mark.view === 'edit' && !field.value) {
        view('');
        o.onChange();
      } else field.blur();
      return;
    }
    const k = composerKey(e);
    if (k === 'none') return;
    e.preventDefault();
    if (k === 'send') message(field.value);
  };
  const onInput = (): void => {
    if (note) {
      say('');
      o.onChange();
    } else save();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('mousedown', onMouseDown);
  el.addEventListener('keydown', onKey);
  field.addEventListener('input', onInput);

  return {
    el,
    get high() {
      return own || giveIsHigh(now);
    },
    get idle() {
      return now.kind === 'write' || now.kind === 'blocked' || now.kind === 'started';
    },
    get ready() {
      return now.kind === 'plan'
        ? 'plan'
        : ['ask', 'answer', 'refused', 'failed'].includes(now.kind)
          ? 'other'
          : '';
    },
    get busy() {
      return !!pending || now.kind === 'think' || avail() !== 'ok';
    },
    focus: () => mark.chat || null,
    place(at) {
      if (at === where) return;
      where = at;
      moves++;
    },
    moved() {
      if (now.kind === 'plan') card.watch();
    },
    render,
    write(text) {
      if (text) field.value = field.value ? `${field.value.trimEnd()}\n${text}` : text;
      toField = true;
    },
    useRecipe(recipe, refused) {
      if (pending) return;
      const id = crypto.randomUUID();
      if (
        !send(
          { type: 'chat', op: 'recipe-run', recipe, id },
          { ...sent(), kind: 'recipe', id, refused },
        )
      )
        refused(V.route.offline);
      o.onChange();
    },
    show(arg) {
      forced = arg === 'off' || arg === 'own' ? 'off' : null;
      own = arg === 'own';
      if (forced || !arg) return;
      if (/^[0-9a-f-]{36}$/.test(arg)) {
        mark.chat = arg;
        view('');
      } else if (store.mode === 'mock') message(arg);
    },
    back() {
      if (mark.view !== 'edit') return false;
      view('');
      o.onChange();
      return true;
    },
    dispose() {
      if (timer) clearTimeout(timer);
      el.removeEventListener('click', onClick);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('keydown', onKey);
      field.removeEventListener('input', onInput);
      el.remove();
    },
  };
}
