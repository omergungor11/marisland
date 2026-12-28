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
 * The card on the map while the panel is closed (TASK-756, D-243): three counts, and under them the
 * steps of giving a job (`give.ts`, TASK-758), which it only holds: the element stands on the panel's
 * page while that is open.
 */
export interface Command {
  el: HTMLElement;
  /**
   * null: no room or no fleet. `short`: a low viewport; `words` false: one-word counts (phone);
   * `high`: `box` is the most it takes, the card ends where the text does and its bottom stays.
   */
  place(box: Box | null, short: boolean, words: boolean, high: boolean): void;
  /** The steps stand here. */
  hold(give: HTMLElement): void;
  render(): void;
  dispose(): void;
}

export interface CommandOptions {
  counts(): FrameCounts;
  onWaiting(byKey: boolean): void;
  onJobs(byKey: boolean): void;
  /** The panel, on Bugün. */
  onPanel(byKey: boolean): void;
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
    <div class="mar-cmd-counts">${KEYS.map((k) => `<button type="button" data-n="${k}"></button>`).join('')}<button class="mar-cmd-open" type="button" data-n="panel" aria-label="${FRAME.openPanel}">${PANEL}<span>${FRAME.openPanel}</span></button></div>`;
  root.appendChild(el);
  const btns = KEYS.map((k) => el.querySelector(`[data-n="${k}"]`) as HTMLButtonElement);
  btns[2].title = C.finishedHint;
  let words = true;

  const onClick = (e: MouseEvent): void => {
    const n = (e.target as Element).closest<HTMLElement>('[data-n]')?.dataset.n;
    // the second click of a double click must not press what the first one brought up
    if (!n || e.detail > 1) return;
    const byKey = e.detail === 0;
    if (n === 'panel') o.onPanel(byKey);
    else if (n === 'waiting') o.onWaiting(byKey);
    // today's results stand in Bugün
    else if (n === 'finished') o.onPanel(byKey);
    else o.onJobs(byKey);
  };
  el.addEventListener('click', onClick);

  return {
    el,
    place(b, short, w, high) {
      el.hidden = !b;
      if (!b) return;
      words = w;
      const h = `${b.b - b.t}px`;
      el.style.left = `${b.l}px`;
      el.style.width = `${b.r - b.l}px`;
      el.style.bottom = `calc(100% - ${b.b}px)`;
      el.style.height = high ? 'auto' : h;
      el.style.maxHeight = h;
      el.classList.toggle('mar-cmd-high', high);
      el.classList.toggle('mar-cmd-short', short);
      el.classList.toggle('mar-cmd-phone', !w);
    },
    hold(give) {
      if (give.parentElement !== el) el.append(give);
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
      el.remove();
    },
  };
}
