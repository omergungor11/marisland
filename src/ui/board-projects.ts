import { ADMIN as A, FLEET_TERM } from '../content/fleet.ts';
import { THEMES } from '../content/themes.ts';
import { countJobs } from '../fleet/counts.ts';
import { buildJobs, type Job } from '../fleet/jobs.ts';
import { shortDir } from '../fleet/kb.ts';
import {
  isLive,
  type FleetBrand,
  type FleetProject,
  type FleetSession,
} from '../fleet/protocol.ts';
import { sentence, statusGlyph, syncKeyed } from '../fleet/rows.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { BRAND } from '../content/brand.ts';
import { STUDIO } from '../content/studio.ts';
import { agentOptions } from './agent-pick.ts';
import { createBrandView } from './board-brand.ts';
import type { BoardContext } from './board-context.ts';
import { setHtml, typedIn } from './dom.ts';
import { escHtml as esc } from './md.ts';

/**
 * Projeler tab (M43 TASK-585): one card per `FleetProject` (accent bar, name, `~/` dir, note, agent
 * chips: live first with the running glyph, finished ones muted ✓ / ✗; a chip opens the session),
 * "Bu projede başlat" (island chips + prompt → `start` with `project`), and a dashed "+ proje" card
 * (POST /api/projects; the bridge's `project` event adds it). A card also names the project's brand
 * (TASK-737): pick one, none, or type a new one. Above the cards the brands: one opens its knowledge
 * in place of the cards (TASK-738).
 */
export interface ProjectsTab {
  el: HTMLElement;
  render(): void;
  /** Esc: a brand's page, a question or a form closes one level; false when there is none. */
  back(): boolean;
  /** The store's projects plus those just added here. */
  projects(): FleetProject[];
  /** Open the confirm step of a project's removal (`admin=projeler:<id>`). */
  confirmRemove(id: string): void;
  /** Open the start form of a project (`admin=projeler:<id>,<island>`). */
  openStart(id: string, island: string): void;
  /** Open a brand's knowledge (`admin=projeler:@marka,<BrandView.show>`). */
  showBrand(arg: string): void;
  dispose(): void;
}

/** Option value of "new brand"; no brand id can be this. */
const NEW_BRAND = '+';
const FINISHED_MARK: Readonly<Record<string, string>> = { done: '✓', error: '✗', stopped: '■' };

interface Card {
  el: HTMLElement;
  head: HTMLElement;
  counts: HTMLElement;
  chips: HTMLElement;
  brand: HTMLElement;
  form: HTMLElement;
  rm: HTMLElement;
  key: string;
  brandKey: string;
  rmKey: string;
}

export function createProjectsTab(o: BoardContext, openChat: (id: string) => void): ProjectsTab {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-admin-projects';
  el.innerHTML =
    '<p class="mar-admin-note" hidden></p><div class="mar-brands" hidden></div><div class="mar-admin-cards"></div>';
  const noteEl = el.children[0] as HTMLElement;
  const brandsEl = el.children[1] as HTMLElement;
  const cardsEl = el.children[2] as HTMLElement;

  const cards = new Map<string, Card>();
  let cardOrder: string[] = [];
  /** Projects `addProject` returned before the bridge's `project` event (mock: never comes). */
  const added = new Map<string, FleetProject>();
  /** Start form state per project: chosen island, hint. */
  const startIsland = new Map<string, ThemeId>();
  let addOpen = false;
  let addError = '';
  let addBusy = false;
  /** Removal: the card asking, the request under way, the refusal. */
  let rmId = '';
  let rmBusy = false;
  let rmError = '';
  /** Removed here while no `project` event will come (mock). */
  const removed = new Set<string>();
  /** Brand choice: the card that names a new brand, a request under way, the last refusal. */
  let brandNew = '';
  let brandBusy = false;
  let brandError = { pid: '', text: '' };
  /** Brands after a change here while no `brands` event will come (mock). */
  let ownBrands: readonly FleetBrand[] | undefined;
  /** Refusals of `start` seen before the last one sent from here. */
  let startRefusals = Infinity;

  const projects = (): FleetProject[] => {
    const out = [...store.projects.values()];
    for (const p of added.values())
      // once the store has it, the store decides (another window may remove it)
      if (store.projects.has(p.id)) added.delete(p.id);
      else out.push(p);
    return out.filter((p) => !removed.has(p.id));
  };
  const brands = (): readonly FleetBrand[] | undefined => ownBrands ?? store.brands;
  const brandOf = (pid: string): FleetBrand | undefined =>
    brands()?.find((b) => b.projects.includes(pid));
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
    c.innerHTML = `<div class="mar-acard-head"><div class="mar-acard-id"></div><span class="mar-acard-counts"></span></div><div class="mar-achips"></div><div class="mar-acard-brand"></div><div class="mar-acard-form"></div><div class="mar-acard-rm"></div>`;
    return {
      el: c,
      head: c.querySelector('.mar-acard-id') as HTMLElement,
      counts: c.querySelector('.mar-acard-counts') as HTMLElement,
      chips: c.querySelector('.mar-achips') as HTMLElement,
      brand: c.querySelector('.mar-acard-brand') as HTMLElement,
      form: c.querySelector('.mar-acard-form') as HTMLElement,
      rm: c.querySelector('.mar-acard-rm') as HTMLElement,
      key: '',
      brandKey: '',
      rmKey: '',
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
    const agents = agentOptions(store, isl, '');
    const pick = agents
      ? `<label class="mar-stu-pick"><span>${esc(STUDIO.pick.label)}</span><select class="mar-ainput" data-f="agent">${agents}</select></label>`
      : '';
    return `<div class="mar-aisles">${chips}</div>${pick}<textarea class="mar-aprompt" rows="3" spellcheck="false" placeholder="${esc(A.projects.promptPlaceholder)}"></textarea><div class="mar-aform-acts"><span class="mar-ahint" hidden></span><button class="mar-abtn" type="button" data-act="start-cancel">${esc(A.projects.cancel)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="start-go" style="--acc:${o.accents[isl]};--on:${FLEET_TERM.onAccent[isl]}">${esc(A.projects.startGo)}</button></div>`;
  };
  const rmHtml = (p: FleetProject): string =>
    rmId === p.id
      ? `<p>${esc(A.projects.removeAsk)}</p>${rmError ? `<p class="mar-aerr">${esc(rmError)}</p>` : ''}<div class="mar-aform-acts"><button class="mar-abtn" type="button" data-act="rm-cancel">${esc(A.projects.cancel)}</button><button class="mar-abtn mar-abtn-danger" type="button" data-act="rm-go"${rmBusy ? ' disabled' : ''}>${esc(A.projects.removeGo)}</button></div>`
      : `<button class="mar-alink mar-arm-open" type="button" data-act="rm-open" title="${esc(A.projects.removeHint)}" aria-label="${esc(`${A.projects.removeHint}: ${p.name}`)}">${esc(A.projects.remove)}</button>`;
  const renderRemove = (c: Card, p: FleetProject): void => {
    const html = rmHtml(p);
    if (html === c.rmKey) return;
    c.rmKey = html;
    c.rm.innerHTML = html;
  };
  const brandHtml = (p: FleetProject): string => {
    const all = brands();
    if (!all) return '';
    const B = A.projects.brand;
    const naming = brandNew === p.id;
    const cur = naming ? NEW_BRAND : (brandOf(p.id)?.id ?? '');
    const options = [['', B.none], ...all.map((b) => [b.id, b.name]), [NEW_BRAND, B.add]]
      .map(
        ([v, l]) => `<option value="${esc(v!)}"${v === cur ? ' selected' : ''}>${esc(l!)}</option>`,
      )
      .join('');
    return `<label class="mar-stu-pick"><span>${esc(B.label)}</span><select class="mar-ainput" data-f="brand">${options}</select></label>${
      naming
        ? `<input class="mar-ainput" data-f="brand-name" type="text" maxlength="${B.nameMax}" spellcheck="false" autocomplete="off" placeholder="${esc(B.name)}" aria-label="${esc(B.name)}"><div class="mar-aform-acts"><button class="mar-abtn" type="button" data-act="brand-cancel">${esc(A.projects.cancel)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="brand-go">${esc(B.go)}</button></div>`
        : ''
    }${brandError.pid === p.id ? `<p class="mar-aerr" role="alert">${esc(brandError.text)}</p>` : ''}`;
  };
  /** `force`: the select shows a choice that did not happen. */
  const renderBrand = (c: Card, p: FleetProject, force = false): void => {
    const html = brandHtml(p);
    if (html === c.brandKey && !force) return;
    c.brandKey = html;
    const field = (f: string | undefined): HTMLInputElement | null =>
      f ? c.brand.querySelector<HTMLInputElement>(`[data-f="${f}"]`) : null;
    const typed = field('brand-name')?.value ?? '';
    const focused = c.brand.contains(document.activeElement)
      ? ((document.activeElement as HTMLElement).dataset.f ?? 'brand')
      : undefined;
    c.brand.innerHTML = html;
    const name = field('brand-name');
    if (name) name.value = typed;
    (field(focused) ?? field(focused && 'brand'))?.focus();
  };
  const renderCard = (c: Card, p: FleetProject, i: number, jobs: readonly Job[]): void => {
    renderRemove(c, p);
    renderBrand(c, p);
    const color = p.color ?? A.projects.palette[i % A.projects.palette.length];
    c.el.style.setProperty('--pc', color);
    const ss = sessionsOf(p.id);
    const now = o.now();
    const n = countJobs(
      jobs.filter((j) => j.project === p.id),
      now,
      o.tzMin(now),
    );
    const key = JSON.stringify([
      n,
      p.name,
      p.dir,
      p.note,
      ss.map((s) => [s.id, s.status, s.agent, s.title]),
    ]);
    if (key === c.key) return;
    c.key = key;
    c.head.innerHTML = `<b class="mar-acard-name">${esc(p.name)}</b><code class="mar-acard-dir" title="${esc(p.dir)}">${esc(shortDir(p.dir))}</code>${p.note ? `<p class="mar-acard-note">${esc(p.note)}</p>` : ''}`;
    c.counts.textContent = A.projects.counts(n.waiting, n.running, n.finished);
    c.counts.title = A.projects.countsTip(n.waiting, n.running, n.finished);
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
  // TASK-738: the knowledge of one brand, in place of the cards
  const knowledge = createBrandView(
    o,
    () => brands() ?? [],
    (id) => {
      renderProjects();
      if (!o.capture)
        brandsEl.querySelector<HTMLElement>(`[data-brand="${CSS.escape(id)}"]`)?.focus();
    },
    openChat,
  );
  el.append(knowledge.el);
  const renderBrands = (): void => {
    const all = store.knowledge ? (brands() ?? []) : [];
    knowledge.render();
    const inside = knowledge.brand !== '';
    knowledge.el.hidden = !inside;
    cardsEl.hidden = inside;
    brandsEl.hidden = inside || !all.length;
    if (inside) noteEl.hidden = true;
    setHtml(
      brandsEl,
      `<span>${esc(BRAND.open)}</span>${all
        .map(
          (b) =>
            `<button class="mar-asf" type="button" data-brand="${esc(b.id)}" data-k="${esc(b.id)}" aria-label="${esc(BRAND.openHint(b.name))}">${esc(b.name)}</button>`,
        )
        .join('')}`,
    );
  };
  const onBrands = (e: MouseEvent): void => {
    const id = (e.target as Element).closest<HTMLElement>('[data-brand]')?.dataset.brand;
    if (!id) return;
    knowledge.open(id);
    renderProjects();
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
    const jobs = buildJobs(store, o.now());
    ps.forEach((p, i) => renderCard(cards.get(p.id) as Card, p, i, jobs));
    if (!addCard) renderAddCard();
    const offline = store.mode === 'live' && !store.connected;
    const refusal = store.refusals.get('start');
    const refused = refusal && refusal.n > startRefusals ? refusal.message : '';
    const note = offline ? A.kb.offline : refused || (ps.length ? '' : A.projects.empty);
    noteEl.textContent = note;
    noteEl.hidden = !note;
    noteEl.classList.toggle('mar-admin-note-off', offline || refused !== '');
    renderBrands();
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
        closeStart(pid);
        return;
      case 'start-go': {
        const island = startIsland.get(pid);
        const ta = c?.form.querySelector<HTMLTextAreaElement>('.mar-aprompt');
        const hint = c?.form.querySelector<HTMLElement>('.mar-ahint');
        const prompt = ta?.value.trim() ?? '';
        if (!c || !island || !prompt || !hint) return;
        startRefusals = store.refusals.get('start')?.n ?? 0;
        const agent = c.form.querySelector<HTMLSelectElement>('[data-f="agent"]')?.value;
        const ok = store.send({
          type: 'start',
          island,
          prompt,
          project: pid,
          ...(agent ? { agent } : {}),
        });
        hint.textContent = ok ? '' : FLEET_TERM.offline;
        hint.hidden = ok;
        if (ok) {
          startIsland.delete(pid);
          c.form.innerHTML = startForm(pid);
        }
        return;
      }
      case 'brand-cancel':
        nameBrand('');
        return;
      case 'brand-go':
        void saveBrand(pid, NEW_BRAND);
        return;
      case 'rm-open':
        askRemove(pid);
        if (!o.capture) focusIn(pid, '[data-act="rm-cancel"]');
        return;
      case 'rm-cancel':
        askRemove('');
        if (!o.capture) focusIn(pid, '[data-act="rm-open"]');
        return;
      case 'rm-go':
        // the second click of a double click is not a confirmation
        if (e.detail <= 1) void submitRemove(pid);
        return;
      case 'add-open':
        addOpen = true;
        addError = '';
        renderAddCard();
        if (!o.capture) addCard?.querySelector<HTMLInputElement>('.mar-ainput')?.focus();
        return;
      case 'add-cancel':
        closeAdd();
        return;
      case 'add-go':
        void submitProject();
        return;
    }
  };
  const closeStart = (pid: string): void => {
    const c = cards.get(pid);
    if (!c) return;
    startIsland.delete(pid);
    c.form.innerHTML = startForm(pid);
    if (!o.capture) focusIn(pid, '[data-act="start-open"]');
  };
  const closeAdd = (): void => {
    addOpen = false;
    addError = '';
    // cancelled: the next opening starts empty
    addCard?.querySelectorAll<HTMLInputElement>('.mar-ainput').forEach((x) => (x.value = ''));
    renderAddCard();
    if (!o.capture) addCard?.querySelector<HTMLElement>('[data-act="add-open"]')?.focus();
  };
  const back = (): boolean => {
    if (knowledge.back()) return true;
    if (brandNew) {
      const pid = brandNew;
      nameBrand('');
      if (!o.capture) focusIn(pid, '[data-f="brand"]');
      return true;
    }
    if (rmId) {
      const pid = rmId;
      askRemove('');
      if (!o.capture) focusIn(pid, '[data-act="rm-open"]');
      return true;
    }
    if (addOpen && addCard) {
      if (!typedIn(addCard)) closeAdd();
      else if (!o.capture) addCard.querySelector<HTMLElement>('[data-act="add-cancel"]')?.focus();
      return true;
    }
    const at = document.activeElement?.closest<HTMLElement>('.mar-acard')?.dataset.pid ?? '';
    const pid = startIsland.has(at) ? at : [...startIsland.keys()].at(-1);
    const c = pid === undefined ? undefined : cards.get(pid);
    if (pid === undefined || !c) return false;
    if (!typedIn(c.form)) closeStart(pid);
    else if (!o.capture) focusIn(pid, '[data-act="start-cancel"]');
    return true;
  };
  const nameBrand = (pid: string): void => {
    brandNew = pid;
    brandError = { pid: '', text: '' };
    renderProjects();
    if (pid && !o.capture) focusIn(pid, '[data-f="brand-name"]');
  };
  /** Puts a project into brand `to` ('' = none, NEW_BRAND = the one typed on its card). */
  const saveBrand = async (pid: string, to: string): Promise<void> => {
    if (brandBusy) return;
    const known = new Set(projects().map((p) => p.id));
    const others = (b: FleetBrand | undefined): string[] =>
      (b?.projects ?? []).filter((p) => p !== pid && known.has(p));
    const from = brandOf(pid);
    const target = to === '' ? from : brands()?.find((b) => b.id === to);
    if (to === '' && !from) return nameBrand('');
    const name = cards.get(pid)?.brand.querySelector<HTMLInputElement>('[data-f="brand-name"]');
    if (to === NEW_BRAND && !name?.value.trim()) return;
    brandBusy = true;
    const r = !o.kb
      ? { error: A.kb.offline }
      : to === NEW_BRAND
        ? await o.kb.saveBrand({ name: name!.value.trim(), projects: [pid] })
        : await o.kb.saveBrand(
            { projects: to === '' ? others(from) : [...others(target), pid] },
            target?.id,
          );
    brandBusy = false;
    if (r.error) brandError = { pid, text: sentence(r.error) };
    else {
      brandError = { pid: '', text: '' };
      brandNew = '';
      if (store.mode !== 'live') ownBrands = r.brands;
    }
    if (!o.active()) return;
    renderProjects();
    const [c, p] = [cards.get(pid), projects().find((x) => x.id === pid)];
    if (r.error && c && p) renderBrand(c, p, true);
  };
  const onChange = (e: Event): void => {
    const t = e.target as HTMLElement;
    const pid = t.closest<HTMLElement>('.mar-acard')?.dataset.pid;
    if (!pid || !t.matches('select[data-f="brand"]')) return;
    const to = (t as HTMLSelectElement).value;
    if (to === NEW_BRAND) nameBrand(pid);
    else {
      if (brandNew === pid) brandNew = '';
      void saveBrand(pid, to);
    }
  };
  const askRemove = (id: string): void => {
    rmId = id;
    rmError = '';
    renderProjects();
  };
  const focusIn = (pid: string, sel: string): void =>
    cards.get(pid)?.el.querySelector<HTMLElement>(sel)?.focus();
  const submitRemove = async (pid: string): Promise<void> => {
    if (rmBusy || rmId !== pid) return;
    if (!o.kb) {
      rmError = A.kb.offline;
      renderProjects();
      return;
    }
    rmBusy = true;
    renderProjects();
    const r = await o.kb.removeProject(pid);
    rmBusy = false;
    if (r.error) rmError = sentence(r.error);
    else {
      rmId = '';
      added.delete(pid);
      startIsland.delete(pid);
      if (store.mode !== 'live') removed.add(pid);
    }
    if (!o.active()) return;
    renderProjects();
    // the focused button went with the card
    if (!r.error && !o.capture)
      cardsEl.querySelector<HTMLElement>('.mar-aadd-open, .mar-aadd-form .mar-ainput')?.focus();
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
      removed.delete(r.project.id);
      addOpen = false;
      addError = '';
      addCard.querySelectorAll<HTMLInputElement>('.mar-ainput').forEach((x) => (x.value = ''));
    } else addError = sentence(r.error ?? A.kb.offline);
    renderAddCard();
    if (o.active()) renderProjects();
    // the pressed button was drawn anew: onto the field still to fill, or the next "+ proje"
    if (!o.active() || o.capture) return;
    const fields = [...addCard.querySelectorAll<HTMLInputElement>('.mar-ainput')];
    const to = addOpen
      ? (fields.find((x) => !x.value.trim()) ?? fields[0])
      : addCard.querySelector<HTMLElement>('[data-act="add-open"]');
    to?.focus();
  };

  const onPromptKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    // a held Enter must not walk through the removal's two steps
    if (e.repeat && t.closest('.mar-acard-rm')) return e.preventDefault();
    if (t.classList.contains('mar-aprompt')) {
      e.preventDefault();
      (
        t.closest('.mar-acard-form')?.querySelector('[data-act="start-go"]') as HTMLElement | null
      )?.click();
    } else if (t.matches('[data-f="brand-name"]')) {
      e.preventDefault();
      void saveBrand(t.closest<HTMLElement>('.mar-acard')?.dataset.pid ?? '', NEW_BRAND);
    } else if (t.matches('input.mar-ainput')) {
      e.preventDefault();
      void submitProject();
    }
  };

  brandsEl.addEventListener('click', onBrands);
  cardsEl.addEventListener('click', onCards);
  cardsEl.addEventListener('keydown', onPromptKey);
  cardsEl.addEventListener('change', onChange);
  return {
    el,
    render: renderProjects,
    back,
    projects,
    confirmRemove(id) {
      if (projects().some((p) => p.id === id)) askRemove(id);
    },
    openStart(id, island) {
      const c = cards.get(id);
      const t = THEME_IDS.find((x) => x === island);
      if (!c || !t) return;
      startIsland.set(id, t);
      c.form.innerHTML = startForm(id);
    },
    showBrand(arg) {
      knowledge.show(arg);
      renderProjects();
      knowledge.reveal();
    },
    dispose() {
      knowledge.dispose();
      brandsEl.removeEventListener('click', onBrands);
      cardsEl.removeEventListener('click', onCards);
      cardsEl.removeEventListener('keydown', onPromptKey);
      cardsEl.removeEventListener('change', onChange);
      el.remove();
    },
  };
}
