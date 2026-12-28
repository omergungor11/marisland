import type { ApproveGuard, ShownCard } from '../fleet/approve.ts';

/** Set text only when it changed (selection, hover and layout stay as they are). */
export const put = (e: HTMLElement, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};

const shown = new WeakMap<Element, string>();
/**
 * Set markup only when it changed. A focused button inside comes back by its `data-k`; the caller
 * escapes every dynamic text.
 */
export function setHtml(e: HTMLElement, html: string): void {
  if (shown.get(e) === html) return;
  shown.set(e, html);
  const a = document.activeElement;
  const k = a instanceof HTMLElement && e.contains(a) ? a.dataset.k : undefined;
  e.innerHTML = html;
  if (k === undefined) return;
  for (const b of e.querySelectorAll<HTMLElement>('[data-k]'))
    if (b.dataset.k === k) return b.focus({ preventScroll: true });
}

/** Tell the guard what is on screen; its clock starts once the browser has painted it (two frames). */
export function watchCard(guard: ApproveGuard, card: ShownCard | null): void {
  const k = guard.shown(card);
  if (k) requestAnimationFrame(() => requestAnimationFrame(() => guard.seen(k, performance.now())));
}

/** Whether a field of a form says something else than it did when built: Esc must not drop that. */
export const typedIn = (el: HTMLElement): boolean =>
  [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')].some(
    (f) => f.value !== f.defaultValue,
  );

/**
 * A press that brings up other content under the pointer: the second half of a double click must
 * neither press nor focus what stands there now. Call `swapped` when the content changed.
 */
export function guardSwap(el: HTMLElement): { swapped(): void; dispose(): void } {
  let changed = false;
  const onAny = (e: MouseEvent): void => {
    if (e.type === 'mousedown' && e.detail <= 1) changed = false;
    if (!changed || e.detail <= 1) return;
    e.preventDefault();
    e.stopPropagation();
  };
  for (const type of ['mousedown', 'click'] as const) el.addEventListener(type, onAny, true);
  return {
    swapped: () => void (changed = true),
    dispose() {
      for (const type of ['mousedown', 'click'] as const) el.removeEventListener(type, onAny, true);
    },
  };
}
