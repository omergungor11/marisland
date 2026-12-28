import { FILES } from '../content/files.ts';
import { ADMIN as A, FLEET_TERM } from '../content/fleet.ts';
import { STUDIO } from '../content/studio.ts';
import { THEMES } from '../content/themes.ts';
import { buildJobs, currentStep, jobLine, type Job } from '../fleet/jobs.ts';
import { shortDir } from '../fleet/kb.ts';
import type { FleetBrand, FleetProject, FleetSession } from '../fleet/protocol.ts';
import { workText } from '../fleet/report.ts';
import { sentence } from '../fleet/rows.ts';
import { relTime } from '../fleet/sessions.ts';
import { isTerminal } from '../fleet/state.ts';
import { doingText } from '../fleet/today.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { agentOptions } from './agent-pick.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml, typedIn } from './dom.ts';
import { missing } from './how.ts';
import { escHtml as esc } from './md.ts';

/**
 * Dosyalar → one project (M43 TASK-585, a page of its own since TASK-760): what it is, "Bu projede iş
 * ver" (island + prompt → `start` with `project`), the jobs in it, its brand (TASK-737: pick one, none,
 * or type a new one), and in a fold its directory and "Kaldır". `addEl` is the form of a new project;
 * the page (`files.ts`) puts it over its list. The title and the way back are the page's too.
 */
export interface ProjectsView {
  el: HTMLElement;
  addEl: HTMLElement;
  /** The project on screen, '' = none. */
  readonly project: string;
  /** The store's projects plus those just added here. */
  projects(): FleetProject[];
  brands(): readonly FleetBrand[];
  /** `what`: `remove` = with the question before it leaves the list; an island = with the start form. */
  open(id: string, what?: string): void;
  openAdd(): void;
  readonly adding: boolean;
  render(): void;
  /** Esc: a question or a form closes; false when there is none. */
  back(): boolean;
  /** The same for the form of a new project. */
  backAdd(): boolean;
  dispose(): void;
}

export interface ProjectsHooks {
  iconFor(theme: ThemeId): string;
  openBrand(id: string): void;
  /** A project was added, or left the list. */
  changed(what: { added?: string; removed?: string }): void;
  /** The form of a new project was opened or closed. */
  form(open: boolean): void;
}

/** Option value of "new brand"; no brand id can be this. */
const NEW_BRAND = '+';
const P = A.projects;
const F = FILES.project;

export function createProjectsView(o: BoardContext, hooks: ProjectsHooks): ProjectsView {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-pj';
  el.innerHTML = `
    <p class="mar-pj-note"></p>
    <div class="mar-pj-said" role="status" hidden></div>
    <div class="mar-pj-give"></div>
    <div class="mar-pj-jobs"></div>
    <section class="mar-pj-brand"></section>
    <details class="mar-fold"><summary>${esc(FILES.details)}</summary><dl class="mar-facts"><div><dt>${esc(F.path)}</dt><dd><code></code></dd></div></dl><div class="mar-pj-rm"></div></details>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const noteEl = q<HTMLElement>('.mar-pj-note');
  const saidEl = q<HTMLElement>('.mar-pj-said');
  const giveEl = q<HTMLElement>('.mar-pj-give');
  const jobsEl = q<HTMLElement>('.mar-pj-jobs');
  const brandEl = q<HTMLElement>('.mar-pj-brand');
  const fold = q<HTMLDetailsElement>('details');
  const dirEl = q<HTMLElement>('.mar-facts code');
  const rmEl = q<HTMLElement>('.mar-pj-rm');
  const addEl = document.createElement('div');
  addEl.className = 'mar-pj-add';
  addEl.hidden = true;

  let pid = '';
  /** Projects `addProject` returned before the bridge's `project` event (mock: never comes). */
  const added = new Map<string, FleetProject>();
  /** Removed here while no `project` event will come (mock). */
  const removed = new Set<string>();
  /** Brands after a change here while no `brands` event will come (mock). */
  let ownBrands: readonly FleetBrand[] | undefined;
  /** The start form: its island; null = closed. */
  let island: ThemeId | null = null;
  /** Refusals of `start` seen before the last one sent from here. */
  let startRefusals = Infinity;
  let started = false;
  let allDone = false;
  let addOpen = false;
  let addBusy = false;
  /** Removal: asked, the request under way, the refusal. */
  let rmAsk = false;
  let rmBusy = false;
  let rmError = '';
  /** Brand choice: a new one is being named, a request under way, the last refusal. */
  let naming = false;
  let brandBusy = false;
  let brandError = '';

  const projects = (): FleetProject[] => {
    const out = [...store.projects.values()];
    for (const p of added.values())
      // once the store has it, the store decides (another window may remove it)
      if (store.projects.has(p.id)) added.delete(p.id);
      else out.push(p);
    return out.filter((p) => !removed.has(p.id));
  };
  const brands = (): readonly FleetBrand[] | undefined => ownBrands ?? store.brands;
  const brandOf = (id: string): FleetBrand | undefined =>
    brands()?.find((b) => b.projects.includes(id));
  const focusOn = (sel: string): void => {
    if (!o.capture) el.querySelector<HTMLElement>(sel)?.focus();
  };

  // ---- give a job -----------------------------------------------------------------------------
  /** Built when it opens and when the island changes, so an event never touches what is typed. */
  const drawGive = (): void => {
    const text = giveEl.querySelector<HTMLTextAreaElement>('textarea')?.value ?? '';
    if (!island) {
      giveEl.innerHTML = `<button class="mar-fl-btn mar-fl-go" type="button" data-act="start-open">${esc(F.give)}</button>`;
      return;
    }
    const chips = THEME_IDS.map(
      (t) =>
        `<button class="mar-aisle" type="button" data-isle="${t}" aria-pressed="${t === island}" style="--acc:${o.accents[t]};--on:${FLEET_TERM.onAccent[t]}">${esc(THEMES[t].displayName)}</button>`,
    ).join('');
    const agents = agentOptions(store, island, '');
    const pick = agents
      ? `<label class="mar-fl-field"><span>${esc(STUDIO.pick.label)}</span><select class="mar-ainput" data-f="agent">${agents}</select></label>`
      : '';
    giveEl.innerHTML = `<div class="mar-fl-form"><h4>${esc(F.give)}</h4><div class="mar-fl-field"><span>${esc(F.island)}</span><div class="mar-aisles" role="group" aria-label="${esc(F.island)}">${chips}</div></div><label class="mar-fl-field"><span>${esc(F.prompt)}</span><textarea class="mar-aprompt" rows="3" spellcheck="false" placeholder="${esc(F.promptHint)}"></textarea></label>${pick}<p class="mar-aerr" role="alert" hidden></p><div class="mar-fl-acts"><span class="mar-fl-hint">${esc(F.quota)}</span><button class="mar-fl-btn" type="button" data-act="start-cancel">${esc(P.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="start-go">${esc(P.startGo)}</button></div></div>`;
    // set, not written into the markup: it stays something the user typed (`typedIn`)
    giveEl.querySelector('textarea')!.value = text;
  };
  const closeGive = (): void => {
    island = null;
    drawGive();
  };
  const submitStart = (): void => {
    const ta = giveEl.querySelector<HTMLTextAreaElement>('textarea');
    const err = giveEl.querySelector<HTMLElement>('.mar-aerr');
    const prompt = ta?.value.trim() ?? '';
    if (!island || !err) return;
    startRefusals = store.refusals.get('start')?.n ?? 0;
    const agent = giveEl.querySelector<HTMLSelectElement>('[data-f="agent"]')?.value;
    const why = !prompt
      ? F.noPrompt
      : store.send({
            type: 'start',
            island,
            prompt,
            project: pid,
            ...(agent ? { agent } : {}),
          })
        ? ''
        : FLEET_TERM.offline;
    put(err, why);
    err.hidden = !why;
    if (why) return ta?.focus();
    started = true;
    closeGive();
    render();
    focusOn('[data-act="start-open"]');
  };

  // ---- its jobs -------------------------------------------------------------------------------
  /** The session a press on the row opens. */
  const faceOf = (j: Job): FleetSession | undefined =>
    (j.column === 'running' ? currentStep(j)?.session : null) ??
    j.steps.find((x) => x.session?.status === 'error')?.session ??
    j.steps.find((x) => x.session)?.session ??
    undefined;
  const rowHtml = (j: Job): string => {
    const now = o.now();
    const s = faceOf(j);
    if (!s) return '';
    const w = j.waits[0];
    const to = w?.kind === 'gate' ? ` data-gate="${esc(w.gate.id)}"` : '';
    const line = j.column === 'running' ? doingText(s.lastLine, isTerminal(s)) : jobLine(j);
    const time =
      j.column === 'running'
        ? workText(j.totals.workMs)
        : relTime(j.endedAt ?? j.updatedAt, now, o.tzMin(now));
    return `<li${j.failed ? ' class="mar-fl-cut"' : ''}><button class="mar-fl-row" type="button" data-sid="${esc(s.id)}" data-k="${esc(j.id)}"${to}><span class="mar-fl-disc" style="background:${o.accents[s.island]}" aria-hidden="true">${hooks.iconFor(s.island)}</span><b>${esc(j.title)}</b><time>${esc(time)}</time><span class="mar-fl-line"><i>${esc(THEMES[s.island].displayName)}</i> <span>${esc(line)}</span></span></button></li>`;
  };
  const jobsHtml = (): string => {
    const mine = buildJobs(store, o.now()).filter((j) => j.project === pid);
    const by = (j: Job): number => j.endedAt ?? j.updatedAt;
    const waiting = mine.filter((j) => j.column === 'waiting');
    const running = mine.filter((j) => j.column === 'running' && !j.idle);
    const done = mine.filter((j) => j.column === 'done').sort((a, b) => by(b) - by(a));
    const list = (js: readonly Job[]): string => `<ul>${js.map(rowHtml).join('')}</ul>`;
    const part = (head: string, body: string): string =>
      `<section><h4>${esc(head)}</h4>${body}</section>`;
    const rest = done.length - F.rows;
    return `${waiting.length ? part(F.waiting(waiting.length), list(waiting)) : ''}${part(
      F.running(running.length),
      running.length ? list(running) : `<p class="mar-fl-say">${esc(F.noRunning)}</p>`,
    )}${
      done.length
        ? part(
            F.finished(done.length),
            `${list(allDone ? done : done.slice(0, F.rows))}${rest > 0 && !allDone ? `<button class="mar-fl-link" type="button" data-act="more" data-k="more">${esc(FILES.more(rest))}</button>` : ''}`,
          )
        : ''
    }`;
  };

  // ---- its brand ------------------------------------------------------------------------------
  const brandHtml = (): string => {
    const all = brands();
    if (!all) return '';
    const B = P.brand;
    const mine = brandOf(pid);
    const cur = naming ? NEW_BRAND : (mine?.id ?? '');
    const options = [['', B.none], ...all.map((b) => [b.id, b.name]), [NEW_BRAND, B.add]]
      .map(
        ([v, l]) => `<option value="${esc(v!)}"${v === cur ? ' selected' : ''}>${esc(l!)}</option>`,
      )
      .join('');
    return `<h4>${esc(F.brand)}</h4><div class="mar-pj-pick"><select class="mar-ainput" data-f="brand" aria-label="${esc(B.label)}">${options}</select>${
      mine && !naming && store.knowledge
        ? `<button class="mar-fl-btn" type="button" data-act="brand-open">${esc(F.openBrand)}</button>`
        : ''
    }</div>${
      naming
        ? `<input class="mar-ainput" data-f="brand-name" type="text" maxlength="${B.nameMax}" spellcheck="false" autocomplete="off" placeholder="${esc(B.name)}" aria-label="${esc(B.name)}"><div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="brand-cancel">${esc(P.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="brand-go">${esc(B.go)}</button></div>`
        : ''
    }${brandError ? `<p class="mar-aerr" role="alert">${esc(brandError)}</p>` : ''}`;
  };
  let brandKey = '';
  /** `force`: the select shows a choice that did not happen. */
  const renderBrand = (force = false): void => {
    const html = brandHtml();
    if (html === brandKey && !force) return;
    brandKey = html;
    const field = (f: string | undefined): HTMLInputElement | null =>
      f ? brandEl.querySelector<HTMLInputElement>(`[data-f="${f}"]`) : null;
    const typed = field('brand-name')?.value ?? '';
    const focused = brandEl.contains(document.activeElement)
      ? ((document.activeElement as HTMLElement).dataset.f ?? 'brand')
      : undefined;
    brandEl.innerHTML = html;
    brandEl.hidden = !html;
    const name = field('brand-name');
    if (name) name.value = typed;
    (field(focused) ?? field(focused && 'brand'))?.focus();
  };
  const nameBrand = (on: boolean): void => {
    naming = on;
    brandError = '';
    render();
    if (on) focusOn('[data-f="brand-name"]');
  };
  /** Puts the project into brand `to` ('' = none, NEW_BRAND = the one typed here). */
  const saveBrand = async (to: string): Promise<void> => {
    if (brandBusy) return;
    const id = pid;
    const known = new Set(projects().map((p) => p.id));
    const others = (b: FleetBrand | undefined): string[] =>
      (b?.projects ?? []).filter((p) => p !== id && known.has(p));
    const from = brandOf(id);
    const target = to === '' ? from : brands()?.find((b) => b.id === to);
    if (to === '' && !from) return nameBrand(false);
    const name = brandEl.querySelector<HTMLInputElement>('[data-f="brand-name"]')?.value.trim();
    if (to === NEW_BRAND && !name) return;
    brandBusy = true;
    const r = !o.kb
      ? { error: A.kb.offline }
      : to === NEW_BRAND
        ? await o.kb.saveBrand({ name: name!, projects: [id] })
        : await o.kb.saveBrand(
            { projects: to === '' ? others(from) : [...others(target), id] },
            target?.id,
          );
    brandBusy = false;
    if (!r.error && store.mode !== 'live') ownBrands = r.brands;
    // another project was opened meanwhile: the answer is not this page's
    if (pid !== id) return;
    brandError = r.error ? sentence(r.error) : '';
    if (!r.error) naming = false;
    if (!o.active()) return;
    render();
    if (r.error) renderBrand(true);
  };

  // ---- leaving the list -----------------------------------------------------------------------
  const rmHtml = (name: string): string =>
    rmAsk
      ? `<p>${esc(P.removeAsk)}</p>${rmError ? `<p class="mar-aerr" role="alert">${esc(rmError)}</p>` : ''}<div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="rm-cancel" data-k="rm-cancel">${esc(P.cancel)}</button><button class="mar-fl-btn mar-fl-danger" type="button" data-act="rm-go" data-k="rm-go"${rmBusy ? ' disabled' : ''}>${esc(P.removeGo)}</button></div>`
      : `<button class="mar-fl-btn" type="button" data-act="rm-open" data-k="rm-open" aria-label="${esc(`${P.removeHint}: ${name}`)}">${esc(P.removeHint)}</button>`;
  const askRemove = (on: boolean): void => {
    rmAsk = on;
    rmError = '';
    render();
  };
  const submitRemove = async (): Promise<void> => {
    if (rmBusy || !rmAsk) return;
    const id = pid;
    rmBusy = true;
    render();
    const r = o.kb ? await o.kb.removeProject(id) : { error: A.kb.offline };
    rmBusy = false;
    if (!r.error) {
      added.delete(id);
      if (store.mode !== 'live') removed.add(id);
      if (pid === id) pid = '';
      return hooks.changed({ removed: id });
    }
    if (pid !== id) return;
    rmError = sentence(r.error);
    if (o.active()) render();
  };

  // ---- a new project --------------------------------------------------------------------------
  const addField = (f: string): HTMLInputElement | null =>
    addEl.querySelector<HTMLInputElement>(`[data-f="${f}"]`);
  const addError = (text: string): void => {
    const e = addEl.querySelector<HTMLElement>('.mar-aerr');
    if (!e) return;
    put(e, text);
    e.hidden = !text;
  };
  const openAdd = (): void => {
    if (addOpen) return;
    addOpen = true;
    addEl.hidden = false;
    addEl.innerHTML = `<div class="mar-fl-form"><h4>${esc(F.addTitle)}</h4><p>${esc(F.addText)}</p>${(
      ['name', 'dir', 'note'] as const
    )
      .map(
        (k) =>
          `<label class="mar-fl-field"><span>${esc(F.fields[k])}</span><input class="mar-ainput" data-f="${k}" type="text" spellcheck="false" autocomplete="off" placeholder="${esc(F.hints[k])}"></label>`,
      )
      .join(
        '',
      )}<p class="mar-aerr" role="alert" hidden></p><div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="add-cancel">${esc(P.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="add-go">${esc(P.addGo)}</button></div></div>`;
    hooks.form(true);
    if (!o.capture) addField('name')?.focus();
  };
  const closeAdd = (): void => {
    addOpen = false;
    addEl.hidden = true;
    addEl.innerHTML = '';
    hooks.form(false);
  };
  const submitAdd = async (): Promise<void> => {
    if (addBusy) return;
    const v = (k: string): string => addField(k)?.value.trim() ?? '';
    const input = { name: v('name'), dir: v('dir'), ...(v('note') ? { note: v('note') } : {}) };
    addBusy = true;
    const go = addEl.querySelector<HTMLElement>('[data-act="add-go"]');
    go?.setAttribute('aria-disabled', 'true');
    const r = o.kb ? await o.kb.addProject(input) : { error: A.kb.offline };
    addBusy = false;
    go?.setAttribute('aria-disabled', 'false');
    if (!r.project) {
      addError(sentence(r.error ?? A.kb.offline));
      const fields = [...addEl.querySelectorAll<HTMLInputElement>('.mar-ainput')];
      if (!o.capture) (fields.find((x) => !x.value.trim()) ?? fields[0])?.focus();
      return;
    }
    added.set(r.project.id, r.project);
    removed.delete(r.project.id);
    if (addOpen) closeAdd();
    hooks.changed({ added: r.project.id });
  };

  // ---- render, events -------------------------------------------------------------------------
  function render(): void {
    const p = projects().find((x) => x.id === pid);
    if (!p) return;
    put(noteEl, p.note || F.noNote);
    put(dirEl, shortDir(p.dir));
    if (dirEl.title !== p.dir) dirEl.title = p.dir;
    const offline = store.mode === 'live' && !store.connected;
    const refusal = store.refusals.get('start');
    const refused = refusal && refusal.n > startRefusals ? refusal.message : '';
    const said = refused ? sentence(refused) : started ? F.started : '';
    setHtml(saidEl, offline ? missing(F.offline, 'program') : said ? `<p>${esc(said)}</p>` : '');
    saidEl.hidden = !offline && !said;
    saidEl.classList.toggle('mar-pj-bad', offline || refused !== '');
    if (!giveEl.childElementCount) drawGive();
    setHtml(jobsEl, jobsHtml());
    renderBrand();
    setHtml(rmEl, rmHtml(p.name));
  }
  const reset = (): void => {
    naming = rmAsk = started = allDone = false;
    rmError = brandError = '';
    startRefusals = Infinity;
    fold.open = false;
    giveEl.innerHTML = '';
    island = null;
    el.scrollTop = 0;
  };

  const onClick = (e: MouseEvent): void => {
    const t = (e.target as Element).closest<HTMLElement>('button');
    if (!t) return;
    const { sid, gate, isle, act } = t.dataset;
    if (gate) return o.openGate(gate);
    if (sid) return o.openSession(sid);
    if (isle) {
      island = isle as ThemeId;
      drawGive();
      return focusOn(`[data-isle="${isle}"]`);
    }
    if (act === 'start-open') {
      island = THEME_IDS[0];
      started = false;
      drawGive();
      render();
      focusOn('textarea');
    } else if (act === 'start-cancel') {
      closeGive();
      focusOn('[data-act="start-open"]');
    } else if (act === 'start-go') submitStart();
    else if (act === 'more') {
      allDone = true;
      render();
    } else if (act === 'brand-open') hooks.openBrand(brandOf(pid)?.id ?? '');
    else if (act === 'brand-cancel') nameBrand(false);
    else if (act === 'brand-go') void saveBrand(NEW_BRAND);
    else if (act === 'rm-open') {
      askRemove(true);
      focusOn('[data-act="rm-cancel"]');
    } else if (act === 'rm-cancel') {
      askRemove(false);
      focusOn('[data-act="rm-open"]');
    }
    // the second click of a double click is not a confirmation
    else if (act === 'rm-go' && e.detail <= 1) void submitRemove();
  };
  const onChange = (e: Event): void => {
    const t = e.target as HTMLElement;
    if (!t.matches('select[data-f="brand"]')) return;
    const to = (t as HTMLSelectElement).value;
    if (to === NEW_BRAND) return nameBrand(true);
    naming = false;
    void saveBrand(to);
  };
  const onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    // a held Enter must not walk through the steps of a question
    if (e.repeat && t.closest('button')) return e.preventDefault();
    const send = t.matches('textarea')
      ? submitStart
      : t.matches('[data-f="brand-name"]')
        ? () => void saveBrand(NEW_BRAND)
        : t.matches('.mar-pj-add input')
          ? () => void submitAdd()
          : null;
    if (!send) return;
    e.preventDefault();
    send();
  };
  const onAddClick = (e: MouseEvent): void => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'add-cancel') closeAdd();
    else if (act === 'add-go') void submitAdd();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('keydown', onKey);
  addEl.addEventListener('click', onAddClick);
  addEl.addEventListener('keydown', onKey);

  return {
    el,
    addEl,
    get project() {
      return pid;
    },
    get adding() {
      return addOpen;
    },
    projects,
    brands: () => brands() ?? [],
    open(id, what) {
      pid = id;
      reset();
      const t = THEME_IDS.find((x) => x === what);
      if (t) island = t;
      if (what === 'remove') {
        rmAsk = true;
        fold.open = true;
      }
      drawGive();
      render();
      if (what === 'remove') el.scrollTop = el.scrollHeight;
    },
    openAdd,
    render,
    back() {
      if (naming) {
        nameBrand(false);
        focusOn('[data-f="brand"]');
      } else if (rmAsk) {
        askRemove(false);
        focusOn('[data-act="rm-open"]');
      } else if (!island) return false;
      else if (typedIn(giveEl)) focusOn('[data-act="start-cancel"]');
      else {
        closeGive();
        focusOn('[data-act="start-open"]');
      }
      return true;
    },
    backAdd() {
      if (!addOpen) return false;
      if (!typedIn(addEl)) closeAdd();
      else if (!o.capture) addEl.querySelector<HTMLElement>('[data-act="add-cancel"]')?.focus();
      return true;
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('keydown', onKey);
      addEl.removeEventListener('click', onAddClick);
      addEl.removeEventListener('keydown', onKey);
      addEl.remove();
      el.remove();
    },
  };
}
