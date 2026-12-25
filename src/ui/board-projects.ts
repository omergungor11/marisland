import { ADMIN as A, FLEET_TERM } from '../content/fleet.ts';
import { THEMES } from '../content/themes.ts';
import { shortDir } from '../fleet/kb.ts';
import { isLive, type FleetProject, type FleetSession } from '../fleet/protocol.ts';
import { statusGlyph, syncKeyed } from '../fleet/rows.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { escHtml as esc } from './md.ts';

/**
 * Projeler tab (M43 TASK-585): one card per `FleetProject` (accent bar, name, `~/` dir, note, agent
 * chips: live first with the running glyph, finished ones muted ✓ / ✗; a chip opens the session),
 * "Bu projede başlat" (island chips + prompt → `start` with `project`), and a dashed "+ proje" card
 * (POST /api/projects; the bridge's `project` event adds it).
 */
export interface ProjectsTab {
  el: HTMLElement;
  render(): void;
  /** The store's projects plus those just added here. */
  projects(): FleetProject[];
  dispose(): void;
}

const FINISHED_MARK: Readonly<Record<string, string>> = { done: '✓', error: '✗', stopped: '■' };

interface Card {
  el: HTMLElement;
  head: HTMLElement;
  counts: HTMLElement;
  chips: HTMLElement;
  form: HTMLElement;
  key: string;
}

export function createProjectsTab(o: BoardContext): ProjectsTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-admin-projects';
  el.innerHTML = '<p class="mar-admin-note" hidden></p><div class="mar-admin-cards"></div>';
  const noteEl = el.children[0] as HTMLElement;
  const cardsEl = el.children[1] as HTMLElement;

  const cards = new Map<string, Card>();
  let cardOrder: string[] = [];
  /** Projects `addProject` returned before the bridge's `project` event (mock: never comes). */
  const added = new Map<string, FleetProject>();
  /** Start form state per project: chosen island, hint. */
  const startIsland = new Map<string, ThemeId>();
  let addOpen = false;
  let addError = '';
  let addBusy = false;

  const projects = (): FleetProject[] => {
    const out = [...store.projects.values()];
    for (const p of added.values()) if (!store.projects.has(p.id)) out.push(p);
    return out;
  };
  const sessionsOf = (id: string): FleetSession[] => {
    const all = [...store.sessions.values()].filter((s) => s.project === id);
    const live = all.filter(isLive).sort((a, b) => b.startedAt - a.startedAt);
    const done = all.filter((s) => !isLive(s)).sort((a, b) => b.updatedAt - a.updatedAt);
    return [...live, ...done];
  };
  const chipHtml = (s: FleetSession): string => {
    const live = isLive(s);
    const acc = o.accents[s.island];
    const g = statusGlyph(s.status);
    const mark = live
      ? `<i class="mar-fdot" data-s="${s.status}" style="color:${g.color}">${g.svg}</i>`
      : `<i class="mar-achip-mark" data-s="${s.status}">${FINISHED_MARK[s.status] ?? '✓'}</i>`;
    return `<button class="mar-achip${live ? '' : ' mar-achip-done'}" type="button" data-sid="${esc(s.id)}" style="--acc:${acc}" title="${esc(s.title)}">${mark}<b>${esc(s.agent)}</b><span>${esc(THEMES[s.island].displayName)}</span></button>`;
  };
  const makeCard = (id: string): Card => {
    const c = document.createElement('article');
    c.className = 'mar-acard';
    c.dataset.pid = id;
    c.innerHTML = `<div class="mar-acard-head"><div class="mar-acard-id"></div><span class="mar-acard-counts"></span></div><div class="mar-achips"></div><div class="mar-acard-form"></div>`;
    return {
      el: c,
      head: c.querySelector('.mar-acard-id') as HTMLElement,
      counts: c.querySelector('.mar-acard-counts') as HTMLElement,
      chips: c.querySelector('.mar-achips') as HTMLElement,
      form: c.querySelector('.mar-acard-form') as HTMLElement,
      key: '',
    };
  };
  const startForm = (pid: string): string => {
    const isl = startIsland.get(pid);
    if (!isl)
      return `<button class="mar-abtn" type="button" data-act="start-open">${esc(A.projects.start)}</button>`;
    const chips = THEME_IDS.map(
      (t) =>
        `<button class="mar-aisle" type="button" data-isle="${t}" aria-pressed="${t === isl}" style="--acc:${o.accents[t]};--on:${FLEET_TERM.onAccent[t]}">${esc(THEMES[t].displayName)}</button>`,
    ).join('');
    return `<div class="mar-aisles">${chips}</div><textarea class="mar-aprompt" rows="3" spellcheck="false" placeholder="${esc(A.projects.promptPlaceholder)}"></textarea><div class="mar-aform-acts"><span class="mar-ahint" hidden></span><button class="mar-abtn" type="button" data-act="start-cancel">${esc(A.projects.cancel)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="start-go" style="--acc:${o.accents[isl]};--on:${FLEET_TERM.onAccent[isl]}">${esc(A.projects.startGo)}</button></div>`;
  };
  const renderCard = (c: Card, p: FleetProject, i: number): void => {
    const color = p.color ?? A.projects.palette[i % A.projects.palette.length];
    c.el.style.setProperty('--pc', color);
    const ss = sessionsOf(p.id);
    const live = ss.filter(isLive).length;
    const key = JSON.stringify([
      p.name,
      p.dir,
      p.note,
      ss.map((s) => [s.id, s.status, s.agent, s.title]),
    ]);
    if (key === c.key) return;
    c.key = key;
    c.head.innerHTML = `<b class="mar-acard-name">${esc(p.name)}</b><code class="mar-acard-dir" title="${esc(p.dir)}">${esc(shortDir(p.dir))}</code>${p.note ? `<p class="mar-acard-note">${esc(p.note)}</p>` : ''}`;
    c.counts.textContent = A.projects.counts(live, ss.length - live);
    c.chips.innerHTML = ss.length
      ? ss.map(chipHtml).join('')
      : `<span class="mar-achips-empty">${esc(A.projects.noAgents)}</span>`;
    if (!c.form.childElementCount) c.form.innerHTML = startForm(p.id);
  };
  const addCardHtml = (): string =>
    addOpen
      ? `<div class="mar-aadd-form"><b class="mar-acard-name">${esc(A.projects.add)}</b>${(
          ['name', 'dir', 'note'] as const
        )
          .map(
            (k) =>
              `<input class="mar-ainput" data-f="${k}" type="text" spellcheck="false" autocomplete="off" placeholder="${esc(A.projects.fields[k])}" aria-label="${esc(A.projects.fields[k])}">`,
          )
          .join(
            '',
          )}<p class="mar-aerr"${addError ? '' : ' hidden'}>${esc(addError)}</p><div class="mar-aform-acts"><button class="mar-abtn" type="button" data-act="add-cancel">${esc(A.projects.cancel)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="add-go"${addBusy ? ' disabled' : ''}>${esc(A.projects.addGo)}</button></div></div>`
      : `<button class="mar-aadd-open" type="button" data-act="add-open"><b>${esc(A.projects.add)}</b><span>${esc(A.projects.addHint)}</span></button>`;
  let addCard: HTMLElement | null = null;
  const renderAddCard = (): void => {
    if (!addCard) {
      addCard = document.createElement('article');
      addCard.className = 'mar-acard mar-acard-add';
    }
    // keep typed values across a re-render (an error came back)
    const vals = [...addCard.querySelectorAll<HTMLInputElement>('.mar-ainput')].map((x) => x.value);
    addCard.innerHTML = addCardHtml();
    addCard.querySelectorAll<HTMLInputElement>('.mar-ainput').forEach((x, i) => {
      x.value = vals[i] ?? '';
    });
    cardsEl.appendChild(addCard);
  };
  const renderProjects = (): void => {
    const ps = projects();
    cardOrder = syncKeyed(
      cards,
      cardOrder,
      ps.map((p) => p.id),
      {
        make: makeCard,
        insert: (n, ref) => cardsEl.insertBefore(n.el, ref ? ref.el : addCard),
        drop: (n) => n.el.remove(),
      },
    );
    ps.forEach((p, i) => renderCard(cards.get(p.id) as Card, p, i));
    if (!addCard) renderAddCard();
    const offline = store.mode === 'live' && !store.connected;
    const note = offline ? A.kb.offline : ps.length ? '' : A.projects.empty;
    noteEl.textContent = note;
    noteEl.hidden = !note;
    noteEl.classList.toggle('mar-admin-note-off', offline);
  };

  const onCards = (e: MouseEvent): void => {
    const t = e.target as Element;
    const chip = t.closest<HTMLElement>('[data-sid]');
    if (chip?.dataset.sid) return o.openSession(chip.dataset.sid);
    const card = t.closest<HTMLElement>('.mar-acard');
    const pid = card?.dataset.pid ?? '';
    const c = cards.get(pid);
    const isle = t.closest<HTMLElement>('[data-isle]')?.dataset.isle as ThemeId | undefined;
    if (isle && c) {
      startIsland.set(pid, isle);
      const text = c.form.querySelector<HTMLTextAreaElement>('.mar-aprompt')?.value ?? '';
      c.form.innerHTML = startForm(pid);
      const ta = c.form.querySelector<HTMLTextAreaElement>('.mar-aprompt');
      if (ta) ta.value = text;
      return;
    }
    switch (t.closest<HTMLElement>('[data-act]')?.dataset.act) {
      case 'start-open':
        if (!c) return;
        startIsland.set(pid, THEME_IDS[0]);
        c.form.innerHTML = startForm(pid);
        if (!o.capture) c.form.querySelector<HTMLTextAreaElement>('.mar-aprompt')?.focus();
        return;
      case 'start-cancel':
        if (!c) return;
        startIsland.delete(pid);
        c.form.innerHTML = startForm(pid);
        return;
      case 'start-go': {
        const island = startIsland.get(pid);
        const ta = c?.form.querySelector<HTMLTextAreaElement>('.mar-aprompt');
        const hint = c?.form.querySelector<HTMLElement>('.mar-ahint');
        const prompt = ta?.value.trim() ?? '';
        if (!c || !island || !prompt || !hint) return;
        const ok = store.send({ type: 'start', island, prompt, project: pid });
        hint.textContent = ok ? '' : FLEET_TERM.offline;
        hint.hidden = ok;
        if (ok) {
          startIsland.delete(pid);
          c.form.innerHTML = startForm(pid);
        }
        return;
      }
      case 'add-open':
        addOpen = true;
        addError = '';
        renderAddCard();
        if (!o.capture) addCard?.querySelector<HTMLInputElement>('.mar-ainput')?.focus();
        return;
      case 'add-cancel':
        addOpen = false;
        addError = '';
        renderAddCard();
        return;
      case 'add-go':
        void submitProject();
        return;
    }
  };
  const submitProject = async (): Promise<void> => {
    if (!addCard || addBusy) return;
    const v = (k: string): string =>
      addCard?.querySelector<HTMLInputElement>(`[data-f="${k}"]`)?.value.trim() ?? '';
    const input = { name: v('name'), dir: v('dir'), ...(v('note') ? { note: v('note') } : {}) };
    if (!o.kb) {
      addError = A.kb.offline;
      renderAddCard();
      return;
    }
    addBusy = true;
    renderAddCard();
    const r = await o.kb.addProject(input);
    addBusy = false;
    if (r.project) {
      added.set(r.project.id, r.project);
      addOpen = false;
      addError = '';
      addCard.querySelectorAll<HTMLInputElement>('.mar-ainput').forEach((x) => (x.value = ''));
    } else addError = r.error ?? A.kb.offline;
    renderAddCard();
    if (o.active()) renderProjects();
  };

  const onPromptKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    if (t.classList.contains('mar-aprompt')) {
      e.preventDefault();
      (
        t.closest('.mar-acard-form')?.querySelector('[data-act="start-go"]') as HTMLElement | null
      )?.click();
    } else if (t.classList.contains('mar-ainput')) {
      e.preventDefault();
      void submitProject();
    }
  };

  cardsEl.addEventListener('click', onCards);
  cardsEl.addEventListener('keydown', onPromptKey);
  return {
    el,
    render: renderProjects,
    projects,
    dispose() {
      cardsEl.removeEventListener('click', onCards);
      cardsEl.removeEventListener('keydown', onPromptKey);
      el.remove();
    },
  };
}
