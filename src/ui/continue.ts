import { CONTINUE as C } from '../content/continue.ts';
import type { FleetStore } from '../fleet/client.ts';
import {
  askSig,
  continueState,
  terminalCommand,
  type Continues,
  type ContinueState,
} from '../fleet/continue.ts';
import type { FleetSession, TerminalAsk } from '../fleet/protocol.ts';
import { guardSwap, put, setHtml } from './dom.ts';
import { escHtml as esc, renderMd } from './md.ts';

/**
 * A job of the terminal goes on from the panel (TASK-763; look in `continue-styles.ts`). The one form
 * for it, wherever such a job is opened: what it asks, options that write the answer, the answer, what
 * the press does, one button; under it the terminal command. `fleet/continue.ts` keeps the answers, so
 * every place shows the same one.
 *
 * Everything asked is text of a transcript: escaped, and links in it lead nowhere.
 */
export interface ContinueForm {
  el: HTMLElement;
  /** The job on screen; '' = the form is not. */
  show(sessionId: string): void;
  /** Also while no job is on screen: the one just answered leaves the list before its copy is known. */
  render(now: number): void;
  /** The user went elsewhere: a copy that starts now does not come up by itself. */
  leave(): void;
  dispose(): void;
}

export interface ContinueFormOptions {
  store: FleetStore;
  answers: Continues;
  /** "Devam eden işi aç". */
  onOpen(sessionId: string): void;
  /** The press on this form started this session. */
  onStarted(sessionId: string): void;
  /** Something the user did needs a render now. */
  onChange(): void;
}

const FIELD_PX = [72, 220] as const;

export function createContinueForm(o: ContinueFormOptions): ContinueForm {
  const { store, answers } = o;
  const el = document.createElement('section');
  el.className = 'mar-ct';
  el.innerHTML = `
    <div class="mar-ct-ask"></div>
    <div class="mar-ct-form">
      <label class="mar-ct-field"><b></b><textarea rows="3" spellcheck="false"></textarea></label>
      <p class="mar-ct-quiet mar-ct-effect">${C.effect}</p>
      <p class="mar-ct-sample">${C.sample}</p>
    </div>
    <p class="mar-ct-note" role="status"></p>
    <div class="mar-ct-acts"><button class="mar-ct-go" type="button" data-k="ct-go">${C.go}</button><button class="mar-ct-go" type="button" data-k="ct-copy">${C.openCopy}</button></div>
    <div class="mar-ct-term"><span>${C.terminal.text}</span><button type="button">${C.terminal.copy}</button><p role="status"></p><code tabindex="0"></code></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const askEl = q<HTMLElement>('.mar-ct-ask');
  const formEl = q<HTMLElement>('.mar-ct-form');
  const labelEl = q<HTMLElement>('.mar-ct-field b');
  const field = q<HTMLTextAreaElement>('textarea');
  const effect = q<HTMLElement>('.mar-ct-effect');
  const sample = q<HTMLElement>('.mar-ct-sample');
  const note = q<HTMLElement>('.mar-ct-note');
  const [go, openBtn] = q<HTMLElement>('.mar-ct-acts').children as unknown as HTMLButtonElement[];
  const cmdBtn = q<HTMLButtonElement>('.mar-ct-term button');
  const cmdNote = q<HTMLElement>('.mar-ct-term p');
  const cmdText = q<HTMLElement>('.mar-ct-term code');
  sample.hidden = store.mode !== 'mock';

  let sessionId = '';
  let at = 0;
  let state: ContinueState | null = null;
  /** `askSig` the shown question was asked for with, and when. */
  let sig = '';
  let readAt = 0;
  /** The last answer of the bridge, on screen while a newer one is read. */
  let shown: TerminalAsk | undefined;
  /** The job answered here whose copy comes up once it is there ('' none). */
  let sent = '';
  let whole = false;
  /** Pressed without an answer. */
  let empty = false;
  let command: 'none' | 'copied' | 'hand' = 'none';
  const guard = guardSwap(el);

  const request = (s: FleetSession): void => {
    const ask = store.asks.get(s.id);
    if (!store.connected || (shown && !ask)) sig = '';
    if (!store.connected) return;
    const next = askSig(store, s);
    if (next === sig) return;
    sig = next;
    readAt = at;
    store.send({ type: 'terminal', op: 'ask', sessionId: s.id });
  };

  const optionsHtml = (ask: TerminalAsk): string =>
    (ask.questions ?? [])
      .map((x, i) => {
        const text = x.text || C.noText.question;
        return `<p class="mar-ct-q">${esc(text)}</p>${x.many ? `<p class="mar-ct-quiet">${C.many}</p>` : ''}${
          x.options.length
            ? `<div class="mar-ct-opts" role="group" aria-label="${esc(C.options(text))}">${x.options
                .map(
                  (p, k) =>
                    `<button type="button" data-k="ct-${i}-${k}" data-ct-q="${i}" data-ct-o="${k}" aria-pressed="${answers.picked(ask.sessionId, i, k)}"><b>${esc(p.label)}</b>${p.about ? `<span>${esc(p.about)}</span>` : ''}</button>`,
                )
                .join('')}</div>`
            : ''
        }`;
      })
      .join('');
  const textHtml = (ask: TerminalAsk, kind: 'plan' | 'said'): string =>
    ask.text
      ? `<div class="mar-ct-text mar-md${whole ? '' : ' mar-ct-clamp'}">${renderMd(ask.text).replace(/<\/?a\b[^>]*>/g, '')}</div><button class="mar-ct-more" type="button" data-k="ct-more" data-ct-more aria-expanded="${whole}" hidden>${whole ? C.less : C.more}</button>`
      : `<p class="mar-ct-quiet">${C.noText[kind]}</p>`;
  const askHtml = (ask: TerminalAsk): string => {
    if (ask.kind === 'none') return '';
    const n = ask.questions?.length ?? 0;
    const head = ask.kind === 'question' ? C.head.question(n) : C.head[ask.kind];
    const body =
      ask.kind === 'question'
        ? n
          ? optionsHtml(ask)
          : `<p class="mar-ct-quiet">${C.noText.question}</p>`
        : textHtml(ask, ask.kind);
    const lines = [ask.hidden ? C.hidden : '', ask.cut ? C.cut : ''].filter(Boolean);
    return `<p class="mar-ct-head">${head}</p>${body}${lines.map((l) => `<p class="mar-ct-quiet">${l}</p>`).join('')}${
      ask.kind === 'plan'
        ? `<div class="mar-ct-opts"><button type="button" data-k="ct-yes" data-ct-yes aria-pressed="${answers.text(ask.sessionId).startsWith(C.approveText)}"><b>${C.approve}</b></button></div>`
        : ''
    }`;
  };

  const fit = (): void => {
    field.style.height = 'auto';
    field.style.height = `${Math.min(FIELD_PX[1], Math.max(FIELD_PX[0], field.scrollHeight))}px`;
  };

  const draw = (s: FleetSession): void => {
    request(s);
    const ask = store.asks.get(s.id) ?? shown;
    if (ask) answers.sync(ask);
    // another question under the pointer
    if (ask?.stamp !== shown?.stamp || ask?.kind !== shown?.kind || ask?.why !== shown?.why)
      guard.swapped();
    shown = ask;
    const text = answers.text(s.id);
    state = continueState(s, ask, {
      text,
      connected: store.connected,
      sentAt: answers.sentAt(s.id),
      problem: answers.problem(s.id),
      readAt,
      now: at,
    });
    const v = state;
    askEl.hidden = !v.form || !ask;
    if (v.form && ask) {
      setHtml(askEl, askHtml(ask));
      const p = askEl.querySelector<HTMLElement>('.mar-ct-text');
      const more = askEl.querySelector<HTMLElement>('.mar-ct-more');
      if (p && more) more.hidden = !whole && p.scrollHeight <= p.clientHeight + 1;
      if (ask.kind !== 'none') put(labelEl, C.field[ask.kind]);
      const hint = ask.questions?.some((x) => x.options.length)
        ? C.field.placeholder
        : ask.kind === 'plan'
          ? C.field.placeholderPlan
          : C.field.placeholderFree;
      if (field.placeholder !== hint) field.placeholder = hint;
    }
    // no field where nothing can be sent, unless the user has written something
    formEl.hidden = !v.form || (!!ask?.why && !text);
    if (field.value !== text) {
      field.value = text;
      fit();
    }
    field.readOnly = v.busy;
    effect.hidden = !!ask?.why;
    empty &&= !text.trim() && !v.note;
    const said = empty ? C.refused.text : v.note;
    put(note, said);
    note.hidden = !said;
    note.classList.toggle('mar-ct-warn', v.warn || empty);
    go.hidden = formEl.hidden || !!ask?.why;
    put(go, v.busy ? C.going : C.go);
    // not `disabled`: a focused button would lose the keyboard when the state changes
    go.setAttribute('aria-disabled', String(!v.can));
    openBtn.hidden = !v.copy;
    (go.parentElement as HTMLElement).hidden = go.hidden && openBtn.hidden;
    put(
      cmdNote,
      command === 'none' ? '' : command === 'copied' ? C.terminal.copied : C.terminal.byHand,
    );
    cmdText.hidden = command !== 'hand';
    put(cmdText, terminalCommand(s.id));
  };

  const render = (now: number): void => {
    at = now;
    const copy = sent && answers.settle(store, sent);
    if (copy) {
      sent = '';
      // not inside the render of the view that is about to change
      queueMicrotask(() => o.onStarted(copy));
    }
    const s = store.sessions.get(sessionId);
    if (!s) return;
    answers.settle(store, sessionId);
    draw(s);
  };

  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest('button');
    const ask = shown;
    // the second half of a double click would take the first one back
    if (!b || e.detail > 1) return;
    if (b === cmdBtn) {
      const id = sessionId;
      const say = (how: 'copied' | 'hand'): void => {
        if (id !== sessionId) return;
        command = how;
        o.onChange();
      };
      const done =
        navigator.clipboard?.writeText(terminalCommand(id)) ?? Promise.reject(new Error());
      return void done.then(
        () => say('copied'),
        () => say('hand'),
      );
    }
    if (b === openBtn) return state?.copy ? o.onOpen(state.copy) : undefined;
    if (b === go) {
      if (!state?.can) {
        if (state?.busy || answers.text(sessionId).trim()) return;
        empty = true;
        field.focus();
        return o.onChange();
      }
      sent = answers.submit(store, sessionId, at) ? sessionId : '';
    } else if (!ask || state?.busy) return;
    else if (b.dataset.ctO !== undefined)
      answers.pick(ask, Number(b.dataset.ctQ), Number(b.dataset.ctO));
    else if (b.dataset.ctYes !== undefined) answers.approve(ask);
    else if (b.dataset.ctMore !== undefined) whole = !whole;
    else return;
    o.onChange();
  };
  const onInput = (): void => {
    answers.set(sessionId, field.value);
    fit();
    o.onChange();
  };
  /** A held key presses nothing in here. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && e.target !== field && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  field.addEventListener('input', onInput);

  return {
    el,
    show(id) {
      if (id === sessionId) return;
      sessionId = id;
      shown = undefined;
      sig = '';
      whole = empty = false;
      command = 'none';
      guard.swapped();
    },
    render,
    leave: () => void (sent = ''),
    dispose() {
      guard.dispose();
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      field.removeEventListener('input', onInput);
      el.remove();
    },
  };
}
