import { FRAME } from '../content/frame.ts';
import type { Box } from './desk-layout.ts';
import { put } from './dom.ts';

const C = FRAME.command;

/** The three numbers of the panel, in jobs; a job is in one of them only. */
export interface FrameCounts {
  waiting: number;
  running: number;
  /** Ended today. */
  finished: number;
}

/**
 * The card on the map while the panel is closed (TASK-756, D-243): three counts and a text box.
 * Nothing is sent from here: "İş ver" hands the text on.
 */
export interface Command {
  el: HTMLElement;
  /** null: no room or no fleet. `short`: one row; `words` false: one-word counts (phone). */
  place(box: Box | null, short: boolean, words: boolean): void;
  render(): void;
  dispose(): void;
}

export interface CommandOptions {
  counts(): FrameCounts;
  onWaiting(byKey: boolean): void;
  onJobs(byKey: boolean): void;
  onPanel(byKey: boolean): void;
  /** False: the text was not taken and stays here. */
  onGive(text: string): boolean;
}

const KEYS = ['waiting', 'running', 'finished'] as const;
const PANEL =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16"/></svg>';

export function createCommand(root: HTMLElement, o: CommandOptions): Command {
  const el = document.createElement('section');
  el.className = 'mar-cmd';
  el.hidden = true;
  el.setAttribute('aria-label', C.label);
  el.innerHTML = `
    <div class="mar-cmd-counts">${KEYS.map((k) => `<button type="button" data-n="${k}"></button>`).join('')}<button class="mar-cmd-open" type="button" data-n="panel" aria-label="${FRAME.openPanel}">${PANEL}<span>${FRAME.openPanel}</span></button></div>
    <div class="mar-cmd-box">
      <textarea rows="2" aria-label="${C.placeholder}" placeholder="${C.placeholder}" aria-describedby="mar-cmd-note"></textarea>
      <p class="mar-cmd-note" id="mar-cmd-note" role="status">${C.example}</p>
      <button class="mar-cmd-go" type="button">${C.go}</button>
    </div>`;
  root.appendChild(el);
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const btns = KEYS.map((k) => q<HTMLButtonElement>(`[data-n="${k}"]`));
  const field = q<HTMLTextAreaElement>('textarea');
  const note = q<HTMLElement>('.mar-cmd-note');
  btns[2].title = C.finishedHint;
  let words = true;

  const say = (text: string): void => {
    put(note, text);
    note.classList.toggle('mar-cmd-warn', text !== C.example);
  };
  const give = (): void => {
    const text = field.value.trim();
    if (!text) {
      say(C.empty);
      return field.focus({ preventScroll: true });
    }
    if (o.onGive(text)) field.value = '';
    say(C.example);
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    // the second click of a double click must not press what the first one brought up
    if (!b || e.detail > 1) return;
    const byKey = e.detail === 0;
    const n = b.dataset.n;
    if (n === undefined) give();
    else if (n === 'panel') o.onPanel(byKey);
    else if (n === 'waiting') o.onWaiting(byKey);
    else o.onJobs(byKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.target !== field || e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) give();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      field.blur();
    }
  };
  const onInput = (): void => say(C.example);
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  field.addEventListener('input', onInput);

  return {
    el,
    place(b, short, w) {
      el.hidden = !b;
      if (!b) return;
      words = w;
      el.style.left = `${b.l}px`;
      el.style.top = `${b.t}px`;
      el.style.width = `${b.r - b.l}px`;
      el.style.height = `${b.b - b.t}px`;
      el.classList.toggle('mar-cmd-short', short);
      el.classList.toggle('mar-cmd-phone', !w);
    },
    render() {
      if (el.hidden) return;
      const n = o.counts();
      KEYS.forEach((k, i) => {
        put(btns[i], (words ? C.counts : C.short)[k](n[k]));
        btns[i].setAttribute('aria-label', C.counts[k](n[k]));
      });
      btns[0].classList.toggle('mar-cmd-wait', n.waiting > 0);
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      field.removeEventListener('input', onInput);
      el.remove();
    },
  };
}
