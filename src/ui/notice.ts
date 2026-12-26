import { LAZY_UI } from '../content/ui.ts';

/** A short message over the scene (TASK-708: a part of the page did not load). One at a time. */
export function showNotice(root: HTMLElement, text: string): void {
  root.querySelector('.mar-notice')?.remove();
  const el = document.createElement('div');
  el.className = 'mar-notice';
  el.setAttribute('role', 'status');
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => el.remove(), LAZY_UI.noticeMs);
}
