import { SETTINGS } from '../content/files.ts';
import { HUD_COPY } from '../content/frame.ts';
import { escHtml as esc } from './md.ts';

/**
 * Ayarlar → Görüntü ve ses (TASK-760): the HUD's own rows. The HUD draws them into `rows`, keeps them in
 * step with its sheet and answers their presses (`mar-settings` in `hud.ts`); nothing is kept here.
 */
export interface LookView {
  el: HTMLElement;
  /** Call once the element is inside the HUD. */
  render(): void;
}

export function createLookView(): LookView {
  const T = SETTINGS.look;
  const el = document.createElement('div');
  el.className = 'mar-look mar-set';
  el.innerHTML = `<p>${esc(T.about)}</p><div class="mar-look-rows"></div><div class="mar-row"><span>${esc(T.sound)}</span><em>${esc(HUD_COPY.soundOff)}</em></div><p class="mar-look-hint">${esc(T.quality)}</p>`;
  const rows = el.querySelector('.mar-look-rows') as HTMLElement;
  return {
    el,
    render() {
      if (!rows.childElementCount)
        rows.dispatchEvent(new CustomEvent('mar-settings', { bubbles: true }));
    },
  };
}
