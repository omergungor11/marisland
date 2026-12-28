/**
 * The page "Yeni iş ver" (TASK-758): the same steps as on the map's card (`give.ts`, the one element
 * of them), and under the box "Hazır işler", the kept plans of TASK-750, moved here from the start
 * page of Sohbet. "Kullan" opens a fresh plan of one and starts nothing; "Sil" asks first; one that
 * cannot run now says why. The bridge's text is escaped.
 */
import { CHAT_VIEW as V, RECIPE_WHY } from '../content/chat.ts';
import { GIVE } from '../content/frame.ts';
import { THEMES } from '../content/themes.ts';
import { availText, chatAvail } from '../fleet/chat-view.ts';
import type { BridgeInfo } from '../fleet/protocol.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml } from './dom.ts';
import type { Give } from './give.ts';
import { escHtml as esc } from './md.ts';

const P = GIVE.page;
const K = V.recipes;

export interface NewView {
  el: HTMLElement;
  render(): void;
  /** Esc: a question closed, a step back inside the box. */
  back(): boolean;
  dispose(): void;
}

export function createNewView(
  o: BoardContext & {
    give: Give;
    /** The section the user came from, and the way back to it. */
    from(): string;
    onBack(): void;
    /** Draw everything again. */
    onChange(): void;
  },
): NewView {
  const { store, give } = o;
  const el = document.createElement('div');
  el.className = 'mar-new';
  el.innerHTML = `
    <button class="mar-new-back" type="button" data-act="back"></button>
    <div class="mar-new-box"></div>
    <section class="mar-new-recipes" aria-label="${esc(P.recipes)}"></section>
    <p class="mar-jsr" aria-live="polite"></p>`;
  const [backBtn, box, list, live] = el.children as unknown as HTMLElement[];
  /** The recipe whose "Sil" was pressed once, and what the bridge said to the last press. */
  let dropAsk = '';
  let said: { id: string; text: string } | null = null;
  let removing: { recipe: string; n: number; bridge: BridgeInfo | undefined } | null = null;

  const refusals = (): number => store.refusals.get('chat')?.n ?? 0;
  const settle = (): void => {
    const p = removing;
    if (!p) return;
    if (!store.connected || p.bridge !== store.bridge) removing = null;
    else if (refusals() > p.n) {
      removing = null;
      said = { id: p.recipe, text: store.refusals.get('chat')?.message ?? '' };
    } else if (!store.chat?.recipes?.some((r) => r.id === p.recipe)) {
      removing = null;
      put(live, K.removed);
    }
  };
  const recipesHtml = (): string => {
    const all = store.chat?.recipes;
    if (!all || chatAvail(store) !== 'ok') return '';
    const busy = !!removing || give.busy;
    const items = all.map((r) => {
      const id = esc(r.id);
      const btn = (act: string, label: string, cls = '', off = false): string =>
        `<button type="button" class="${cls}" data-recipe="${id}" data-do="${act}" data-k="recipe:${id}:${act}" aria-label="${esc(K.about(label, r.name))}"${off ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
      const acts =
        dropAsk === r.id
          ? `<b>${esc(K.removeAsk)}</b>${btn('drop', K.removeGo, 'mar-new-danger', busy)}${btn('keep', V.cancel)}`
          : `${btn('ask', K.remove, 'mar-new-quiet')}${r.why ? '' : btn('use', P.use, 'mar-new-use', busy)}`;
      const brand =
        r.brand === undefined ? '' : (store.brands?.find((b) => b.id === r.brand)?.name ?? V.gone);
      const islands = r.islands
        .map(
          (i) => `<span style="--acc:${o.accents[i]}"><i></i>${esc(THEMES[i].displayName)}</span>`,
        )
        .join('');
      const why = said?.id === r.id && said.text !== r.why ? said.text : '';
      return `<li tabindex="-1" data-k="recipe:${id}"><div class="mar-new-what"><b>${esc(r.name)}</b><p>${islands}${brand ? `<em>${esc(brand)}</em>` : ''}</p>${r.why ? `<p class="mar-new-warn">${esc(r.why)}</p>` : ''}${why ? `<p class="mar-new-warn" role="alert">${esc(why)}</p>` : ''}</div><div class="mar-new-acts">${acts}</div></li>`;
    });
    const body = items.length
      ? `<p>${esc(P.recipesHint)}</p><ul>${items.join('')}</ul>`
      : store.chat?.recipesBroken
        ? `<p class="mar-new-warn">${esc(RECIPE_WHY.file)}</p>`
        : `<p>${esc(K.hint)}</p>`;
    return `<h3>${esc(P.recipes)}</h3>${body}`;
  };
  const focus = (e: HTMLElement | null): void => {
    if (!o.capture) e?.focus({ preventScroll: true });
  };
  const at = (recipe: string, act: string): HTMLElement | null =>
    list.querySelector<HTMLElement>(`[data-k="recipe:${CSS.escape(recipe)}:${act}"]`);

  function render(): void {
    settle();
    if (give.el.parentElement !== box) box.append(give.el);
    put(backBtn, P.back(o.from()));
    const active = document.activeElement as HTMLElement | null;
    const had = !!active && list.contains(active);
    // one thing at a time: while a plan is read there is nothing else to press
    const html = give.idle ? recipesHtml() : '';
    list.hidden = !html;
    setHtml(list, html);
    if (had && !list.contains(document.activeElement)) focus(backBtn);
  }

  const onRecipe = (b: HTMLButtonElement): void => {
    const { recipe = '', do: act } = b.dataset;
    said = null;
    if (act === 'ask' || act === 'keep') {
      dropAsk = act === 'ask' ? recipe : '';
      render();
      // never onto "Evet, sil"
      return focus(at(recipe, act === 'ask' ? 'keep' : 'ask'));
    }
    if (removing || give.busy) return;
    // onto the recipe itself: its buttons may go when the answer is there
    focus(b.closest('li'));
    dropAsk = '';
    const a = chatAvail(store);
    if (a !== 'ok') said = { id: recipe, text: availText[a] };
    else if (act === 'drop') {
      removing = { recipe, n: refusals(), bridge: store.bridge };
      if (!store.send({ type: 'chat', op: 'recipe-remove', recipe })) {
        removing = null;
        said = { id: recipe, text: V.route.offline };
      }
    } else {
      // the keyboard goes along: the plan's title takes it
      focus(give.el.querySelector('h3'));
      give.useRecipe(recipe, (text) => {
        said = { id: recipe, text };
      });
      el.scrollTop = 0;
    }
    o.onChange();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b || box.contains(b) || e.detail > 1) return;
    if (b === backBtn) return o.onBack();
    if (b.getAttribute('aria-disabled') !== 'true') onRecipe(b);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && list.contains(e.target as Node) && (e.key === 'Enter' || e.key === ' '))
      e.preventDefault();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);

  return {
    el,
    render,
    back() {
      if (dropAsk) {
        const id = dropAsk;
        dropAsk = '';
        render();
        focus(at(id, 'ask'));
        return true;
      }
      return give.back();
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
