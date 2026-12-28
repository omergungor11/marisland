/**
 * Route card (TASK-743): one proposed route, and after the approval its run. What it says and which
 * button it has is `fleet/route-view.ts`; this draws it and guards the two presses that start paid
 * work, "Onayla" and "Devam et" (D-209, `fleet/approve.ts`): a press counts only on a card that was
 * painted, unchanged and unmoved for a moment; a held key and the second click of a double click do
 * nothing. The focus goes to the card's title, never to a button.
 *
 * TASK-758: Sohbet and the command card draw their plans here, the latter in the short form. This
 * file is the only one that builds an `approve` command, after the guard has let the press through
 * and with the key of what was drawn (`one-approval.test.ts` keeps it so).
 */
import { CHAT_VIEW, RECIPE } from '../content/chat.ts';
import { GIVE } from '../content/frame.ts';
import { createApproveGuard } from '../fleet/approve.ts';
import type { ChatCommand } from '../fleet/protocol.ts';
import { approveLabel, taskLine, type CardButton, type CardModel } from '../fleet/route-view.ts';
import type { ThemeId } from '../world/types.ts';
import { put, setHtml, watchCard } from './dom.ts';
import { escHtml as esc } from './md.ts';

const R = CHAT_VIEW.route;
const K = CHAT_VIEW.recipes;
const P = GIVE.plan;

/** The short form's own buttons: none of them starts anything. */
export type ShortAct = 'edit' | 'drop' | 'whole';

/** What a press on `drawn` sends: it names the content that was on screen. */
const commandOf = (act: 'approve' | 'go' | 'stop', drawn: CardModel): ChatCommand => {
  const { chat, turn, key, run } = drawn.ids;
  return act === 'approve'
    ? { type: 'chat', op: 'approve', id: chat, turn, key }
    : { type: 'chat', op: act === 'go' ? 'route-go' : 'route-stop', run };
};

export interface RouteCardOptions {
  accents: Readonly<Record<ThemeId, string>>;
  /** The card as the store has it now, which may be ahead of the screen. */
  current(): CardModel | null;
  /** Where the buttons are, in the conversation's own px (the user's scrolling does not count). */
  place(el: HTMLElement): { x: number; y: number };
  /** Send this; it names `drawn`. */
  send(cmd: ChatCommand, drawn: CardModel): void;
  /** Keep the finished run of `drawn` as a recipe. */
  save(name: string, drawn: CardModel): void;
  openJob(run: string): void;
  /** A press was dropped: draw again. */
  redraw(): void;
  /** Title, who does what, the most it may cost; the rest is behind "Planın tamamı". */
  short?(act: ShortAct): void;
}

export interface RouteCard {
  el: HTMLElement;
  /** `sending`: an answer to this card is on its way. */
  draw(m: CardModel, sending: boolean): void;
  /** A refusal of the bridge, or why a press did not count ('' clears). */
  say(text: string): void;
  /** The conversation was scrolled by code: a card that moved has to be read again. */
  watch(): void;
  /** Onto the card's title. */
  focus(): void;
  /** Opens the name field of "Tarif olarak kaydet". */
  name(): void;
  /** Esc: closes that field when it is on screen. */
  back(): boolean;
}

export function createRouteCard(o: RouteCardOptions): RouteCard {
  const el = document.createElement('section');
  el.className = o.short ? 'mar-route mar-route-short' : 'mar-route';
  el.innerHTML = `<p class="mar-route-kind"></p><h4 tabindex="-1"></h4><div class="mar-route-body"></div><div class="mar-route-acts"></div><div class="mar-route-save" hidden><label>${esc(K.name)}<input type="text" maxlength="${RECIPE.name}" autocomplete="off"></label><button type="button" class="mar-abtn mar-route-keep">${esc(K.saveGo)}</button><button type="button" class="mar-abtn mar-route-nokeep">${esc(CHAT_VIEW.cancel)}</button></div><p class="mar-route-note"></p><p class="mar-route-held" role="status"></p>`;
  const [kind, title, body, acts, form, note, held] = el.children as unknown as HTMLElement[];
  const field = form.querySelector('input') as HTMLInputElement;
  const openName = (): void => {
    if (!drawn?.buttons.includes('save') || !form.hidden) return;
    field.value = drawn.title.slice(0, RECIPE.name);
    form.hidden = false;
    put(held, '');
  };
  const closeName = (): void => {
    form.hidden = true;
    acts.querySelector<HTMLElement>('[data-act="save"]')?.focus({ preventScroll: true });
  };
  const keepIt = (): void => {
    if (drawn) o.save(field.value, drawn);
  };
  const guard = createApproveGuard();
  let drawn: CardModel | null = null;
  /** "The card changed" outlives the redraw it causes, and only that one. */
  let keep = false;

  const watch = (): void => {
    if (!drawn?.buttons.some((b) => b === 'approve' || b === 'go')) return watchCard(guard, null);
    watchCard(guard, { id: drawn.ids.turn, sig: drawn.sig, ...o.place(acts) });
  };
  const shortHtml = (m: CardModel): string => {
    const brand = m.facts.find(([k, v]) => k === R.brand && v !== R.noBrand)?.[1];
    const steps = m.steps
      .map(
        (s) =>
          `<li style="--acc:${o.accents[s.island]}"><b>${esc(s.name)}</b><span>${esc(taskLine(s.task))}</span></li>`,
      )
      .join('');
    return `${brand ? `<p class="mar-route-for">${esc(P.forBrand(brand))}</p>` : ''}<ol aria-label="${esc(R.steps(m.steps.length))}">${steps}</ol>`;
  };
  const shortActs = (m: CardModel, sending: boolean): string =>
    [
      ...(m.buttons.includes('approve') ? (['approve'] as const) : []),
      ...(['edit', 'drop', 'whole'] as const),
    ]
      .map((b) => {
        const label =
          b === 'approve'
            ? sending
              ? P.sending
              : P.go
            : b === 'edit'
              ? P.edit
              : b === 'drop'
                ? GIVE.drop
                : P.whole;
        return `<button type="button" data-act="${b}" data-k="route:${esc(m.ids.turn)}:${b}"${sending ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
      })
      .join('');
  const bodyHtml = (m: CardModel): string => {
    const status = m.status
      ? `<p class="mar-route-status" data-s="${m.runState}">${esc(m.status)}${m.why ? `<span>${esc(m.why)}</span>` : ''}</p>`
      : '';
    const facts = m.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const steps = m.steps
      .map(
        (s) =>
          `<li style="--acc:${o.accents[s.island]}"${s.state ? ` data-s="${s.state}"` : ''}><div class="mar-route-step"><b>${esc(s.name)}</b>${s.added ? `<span class="mar-atag">${esc(R.added)}</span>` : ''}${s.stateText ? `<span class="mar-route-state">${esc(s.stateText)}</span>` : ''}</div><p class="mar-route-task">${esc(s.task)}</p><p class="mar-route-gives"><b>${esc(R.gives)}:</b> ${esc(s.gives)}</p></li>`,
      )
      .join('');
    return `${status}<dl>${facts}</dl><div class="mar-route-research">${m.research.map((l) => `<p>${esc(l)}</p>`).join('')}</div><ol aria-label="${esc(R.steps(m.steps.length))}">${steps}</ol>`;
  };
  const actsHtml = (m: CardModel, sending: boolean): string =>
    m.buttons
      .map((b) => {
        // not `disabled`: a focused button would drop the keyboard while the answer travels
        const off = sending && b !== 'job' ? ' aria-disabled="true"' : '';
        const label =
          sending && (b === 'approve' || b === 'go')
            ? R.sending
            : b === 'approve'
              ? approveLabel(m)
              : b === 'go'
                ? R.go
                : b === 'stop'
                  ? R.stop
                  : b === 'save'
                    ? K.save
                    : R.job;
        const go = b === 'approve' || b === 'go' ? ' mar-route-yes' : '';
        return `<button type="button" class="mar-abtn${go}" data-act="${b}" data-k="route:${esc(m.ids.turn)}:${b}"${off}>${esc(label)}</button>`;
      })
      .join('');

  const answerOf = (e: Event): string => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    return act === 'approve' || act === 'go' ? (drawn?.ids.turn ?? '') : '';
  };
  const onDown = (e: PointerEvent): void => {
    watch();
    guard.press(answerOf(e), e.timeStamp);
  };
  /** The button comes up under a double click: its second half must not focus it for the next Enter. */
  const onMouseDown = (e: MouseEvent): void => {
    if (e.detail > 1 && answerOf(e)) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.target === field) {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (!e.repeat) keepIt();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation(); // the panel stays
        closeName();
      }
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // a held key does nothing anywhere on the card
    if (e.repeat) return e.preventDefault();
    watch();
    guard.press(answerOf(e), e.timeStamp);
  };
  const onClick = (e: MouseEvent): void => {
    // the card answers for its own buttons: a redraw detaches them, and the conversation's handler
    // would then read "stop" as the composer's
    e.stopPropagation();
    const t = e.target as Element;
    if (t.closest('.mar-route-keep')) return e.detail > 1 ? undefined : keepIt();
    if (t.closest('.mar-route-nokeep')) return closeName();
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-act]');
    if (!b || !drawn || b.getAttribute('aria-disabled') === 'true') return;
    const act = b.dataset.act as CardButton | ShortAct;
    if (act === 'edit' || act === 'drop' || act === 'whole')
      return e.detail > 1 ? undefined : o.short?.(act);
    if (act === 'job') return e.detail > 1 ? undefined : o.openJob(drawn.ids.run);
    if (act === 'save') {
      openName();
      field.focus({ preventScroll: true });
      return field.select();
    }
    if (act === 'stop') return e.detail > 1 ? undefined : o.send(commandOf('stop', drawn), drawn);
    const now = o.current();
    if (!now || now.sig !== drawn.sig) {
      put(held, R.changed);
      keep = true;
      return o.redraw();
    }
    // where the card is now, not where the last draw left it
    watch();
    const v = guard.click(drawn.ids.turn, e.timeStamp, e.detail);
    if (v !== 'go') {
      put(held, R.held[v]);
      // the line makes the card taller: its reading time starts now, not at the next press
      return watch();
    }
    put(held, '');
    o.send(commandOf(act, drawn), drawn);
  };
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('mousedown', onMouseDown);
  el.addEventListener('keydown', onKey);
  el.addEventListener('click', onClick);

  return {
    el,
    draw(m, sending) {
      const had = el.contains(document.activeElement);
      // what was said about a press belongs to the card it was pressed on
      if (drawn && drawn.sig !== m.sig) {
        if (!keep) put(held, '');
        keep = false;
      }
      drawn = m;
      el.dataset.run = m.runState;
      el.setAttribute('aria-label', `${m.head}: ${m.title}`);
      put(kind, o.short ? P.head : m.head);
      put(title, m.title);
      setHtml(body, o.short ? shortHtml(m) : bodyHtml(m));
      setHtml(acts, o.short ? shortActs(m, sending) : actsHtml(m, sending));
      // kept, or no longer to be kept: the name field goes
      if (!m.buttons.includes('save')) form.hidden = true;
      put(note, o.short && m.note === R.approveNote ? P.note(m.capUsd) : m.note);
      // the pressed button is gone with what it did: the card's title, not another button
      if (
        had &&
        (!el.contains(document.activeElement) || document.activeElement?.closest('[hidden]'))
      )
        title.focus({ preventScroll: true });
      watch();
    },
    say: (text) => put(held, text),
    watch,
    focus: () => title.focus({ preventScroll: true }),
    name: openName,
    back() {
      if (form.hidden || !form.offsetParent) return false;
      closeName();
      return true;
    },
  };
}
