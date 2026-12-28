import { FLEET_TERM } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { STUDIO as S, STUDIO_TEMPLATES } from '../content/studio.ts';
import { THEMES } from '../content/themes.ts';
import type {
  StudioCommand,
  StudioDiffLine,
  StudioInput,
  StudioItem,
  StudioKind,
  StudioPreview,
  StudioState,
} from '../fleet/protocol.ts';
import { namePrefix, parseDef } from '../fleet/studio-file.ts';
import { studioIsland } from '../fleet/studio-view.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml, typedIn } from './dom.ts';
import { missing } from './how.ts';
import { escHtml as esc } from './md.ts';

/**
 * Ayarlar → Agent'lar ve skill'ler (TASK-734): what the two are, one island's as rows that open
 * (TASK-760), the form of one, and the bridge's preview of what would be written. The panel sends fields and shows what comes back;
 * the bridge renders, checks and writes. One of the three is on screen at a time.
 */
export interface StudioView {
  el: HTMLElement;
  render(): void;
  /** Esc: the preview goes back to the form, the form to the list. */
  back(): boolean;
  /**
   * `<island>[,<what>[,<n>]]`; what = `new-agent`, `new-skill`, `tpl` (an agent from a template),
   * `view`, `edit`, `preview`, `del` (n-th entry); with the mock also `off`, `empty`.
   */
  show(arg: string): void;
  dispose(): void;
}

const KINDS = ['agent', 'skill'] as const;

/** A difference as a scrolling box; the brand view (TASK-738) shows its previews with it too. */
export const diffHtml = (d: readonly StudioDiffLine[]): string =>
  `<pre class="mar-stu-file mar-stu-diff" tabindex="0" role="group" aria-label="${esc(S.preview.diff)}">${d
    .map(([k, text]) =>
      k === ' '
        ? `<span>  ${esc(text)}</span>`
        : `<span data-d="${k}"><i>${k === '+' ? S.preview.added : S.preview.removed}</i>${k} ${esc(text)}</span>`,
    )
    .join('')}</pre>`;

export function createStudioView(o: BoardContext): StudioView {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-sch mar-stu mar-set';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', S.title);
  el.innerHTML = `
    <div class="mar-sch-notes" role="status"></div>
    <div class="mar-stu-home">
 <div class="mar-stu-whats">${KINDS.map((k) => `<p>${esc(S.kinds[k].what)}</p>`).join('')}</div>
      <div class="mar-aisles mar-stu-isles" role="group" aria-label="${esc(S.islands)}"></div>
      <div class="mar-stu-how"></div>
      <div class="mar-stu-lists"></div>
    </div>
    <div class="mar-sch-form mar-stu-form" hidden></div>
    <div class="mar-sch-form mar-stu-prev" hidden></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const notes = q<HTMLElement>('.mar-sch-notes');
  const home = q<HTMLElement>('.mar-stu-home');
  const isles = q<HTMLElement>('.mar-stu-isles');
  const how = q<HTMLElement>('.mar-stu-how');
  const lists = q<HTMLElement>('.mar-stu-lists');
  const formEl = q<HTMLElement>('.mar-stu-form');
  const prevEl = q<HTMLElement>('.mar-stu-prev');

  let island: ThemeId = THEME_IDS[0];
  let form: { kind: StudioKind; edit: StudioItem | null } | null = null;
  /** The preview on screen and when it came up. */
  let shown: { view: StudioPreview; at: number } | null = null;
  let waiting: 'preview' | 'apply' | null = null;
  /** Refusals and preview before the last command; anything newer is its answer. */
  let refusalsBefore = Infinity;
  let previewBefore: StudioPreview | undefined;
  /** Last line of the list view: what was written, or why there is no preview any more. */
  let said: { text: string; bad: boolean } | null = null;
  const open = new Set<string>();
  /** Mock only: a state the sample data does not have (`show`). */
  let sample: '' | 'off' | 'empty' = '';

  const state = (): StudioState | undefined => {
    const s = store.studio;
    if (!s || !sample) return s;
    return sample === 'off'
      ? { ...s, enabled: false }
      : { ...s, islands: s.islands.map((i) => ({ ...i, items: [] })) };
  };
  const keyOf = (x: Pick<StudioItem, 'kind' | 'name'>): string => `${x.kind}:${x.name}`;
  const itemOf = (key: string): StudioItem | undefined =>
    studioIsland(state(), island)?.items.find((x) => keyOf(x) === key);
  const offline = (): boolean => store.mode === 'live' && !store.connected;
  const send = (cmd: StudioCommand, what: typeof waiting): void => {
    refusalsBefore = store.refusals.get('studio')?.n ?? 0;
    previewBefore = store.studioPreview;
    said = null;
    // first the mark: the mock answers inside `send`
    waiting = what;
    if (!store.send(cmd)) {
      waiting = null;
      fail(S.offline);
    }
  };
  const focusOn = (sel: string): void => {
    if (!o.capture) el.querySelector<HTMLElement>(sel)?.focus();
  };
  /** Selector that takes the focus once the view is drawn. */
  let focusAfter = '';

  // ---- list -----------------------------------------------------------------------------------
  const acc = (t: ThemeId): string => `--acc:${o.accents[t]};--on:${FLEET_TERM.onAccent[t]}`;
  const howHtml = (st: StudioState | undefined): string =>
    !st
      ? // never connected: the line above says so already
        offline()
        ? ''
        : `<div class="mar-astate">${missing(S.how.old, 'old')}</div>`
      : st.enabled
        ? ''
        : `<div class="mar-stu-off"><b>${esc(S.how.title)}</b>${missing(S.how.text, 'studio')}</div>`;

  const itemHtml = (x: StudioItem, enabled: boolean): string => {
    const key = keyOf(x);
    const act = (id: string, label: string): string =>
      `<button class="mar-fl-btn" type="button" data-act="${id}" data-k="${id}:${esc(key)}" aria-label="${esc(`${label}: ${x.name}`)}">${esc(label)}</button>`;
    const own = x.foreign === undefined;
    const why = x.foreign ?? x.problem;
    const on = open.has(key);
    const fact = (name: string, text: string): string =>
      `<div><dt>${esc(name)}</dt><dd>${esc(text)}</dd></div>`;
    const facts = x.tools
      ? `<dl class="mar-facts">${fact(S.fields.tools, x.tools.join(', ') || S.noTools)}${fact(S.fields.model, x.model ?? '')}</dl>`
      : '';
    return `<li class="mar-sch-item" data-key="${esc(key)}"><button class="mar-sch-main" type="button" data-act="view" data-k="view:${esc(key)}" aria-expanded="${on}"><b>${esc(x.name)}</b>${x.description ? `<span class="mar-sch-meta">${esc(x.description)}</span>` : ''}</button>${
      why === undefined
        ? ''
        : `<p class="mar-sch-warn">${esc(own ? S.notNow : S.readOnly)}${on ? `: ${esc(why)}` : ''}</p>`
    }${
      on
        ? `${facts}${x.text ? `<pre class="mar-stu-file" tabindex="0" role="group" aria-label="${esc(S.fileOf(x.name))}">${esc(x.text)}</pre>` : ''}${own && enabled ? `<div class="mar-sch-acts">${act('edit', S.edit)}${act('del', S.remove)}</div>` : ''}`
        : ''
    }</li>`;
  };
  const listsHtml = (st: StudioState): string => {
    const items = studioIsland(st, island)?.items ?? [];
    return KINDS.map((kind) => {
      const K = S.kinds[kind];
      const mine = items.filter((x) => x.kind === kind);
      return `<section class="mar-stu-kind"><div class="mar-sch-bar"><h3>${esc(K.title)}</h3>${
        st.enabled
          ? `<button class="mar-fl-btn" type="button" data-act="new" data-kind="${kind}" data-k="new:${kind}">${esc(K.add)}</button>`
          : ''
      }</div>${
        mine.length
          ? `<ul class="mar-sch-list">${mine.map((x) => itemHtml(x, st.enabled)).join('')}</ul>`
          : `<p class="mar-stu-none">${esc(K.empty)}</p>`
      }</section>`;
    }).join('');
  };
  const templatesHtml = (kind: StudioKind): string =>
    `<div class="mar-stu-tpl" role="group" aria-label="${esc(S.templates)}"><span>${esc(S.templates)}:</span>${STUDIO_TEMPLATES[
      kind
    ]
      .map(
        (t, i) =>
          `<button class="mar-asf" type="button" data-act="tpl" data-kind="${kind}" data-tpl="${i}" data-k="tpl:${kind}:${i}" title="${esc(t.description)}">${esc(t.label)}</button>`,
      )
      .join('')}<small>${esc(S.templatesNote)}</small></div>`;

  // ---- form: built once per opening, so a store event never touches what is being typed ---------
  interface Values {
    name: string;
    description: string;
    tools: readonly string[];
    model?: string;
    body: string;
  }
  const valuesOf = (x: StudioItem): Values => ({
    name: x.name,
    description: x.description ?? '',
    tools: x.tools ?? [],
    model: x.model,
    body: parseDef(x.kind, x.text).ok?.body ?? '',
  });
  const openForm = (kind: StudioKind, edit: StudioItem | null, from?: Values): void => {
    form = { kind, edit };
    shown = null;
    waiting = null;
    said = null;
    const isle = studioIsland(state(), island);
    const v = from ?? (edit ? valuesOf(edit) : { name: '', description: '', tools: [], body: '' });
    const K = S.kinds[kind];
    const F = S.fields;
    const prefix = namePrefix(kind, island);
    const model = v.model ?? isle?.model;
    const field = (label: string, control: string, note = ''): string =>
      `<label class="mar-sch-field"><span>${esc(label)}</span>${control}${note ? `<small>${esc(note)}</small>` : ''}</label>`;
    formEl.innerHTML = `<h3>${esc(edit ? S.editing(edit.name) : S.create[kind])} <small>${esc(THEMES[island].displayName)}</small></h3>
      <p class="mar-sch-note mar-stu-public">${esc(S.publicNote)}</p>
      ${edit ? '' : templatesHtml(kind)}
      ${field(
        F.name,
        edit
          ? `<input class="mar-ainput" data-f="name" type="text" value="${esc(v.name)}" readonly>`
          : `<span class="mar-stu-name">${prefix ? `<b>${esc(prefix)}</b>` : ''}<input class="mar-ainput" data-f="name" type="text" maxlength="${S.nameMax - prefix.length}" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="${esc(F.nameHint)}" value="${esc(v.name)}"></span>`,
        edit ? F.nameFixed : '',
      )}
      ${field(F.description, `<input class="mar-ainput" data-f="description" type="text" maxlength="${S.descriptionMax}" spellcheck="false" autocomplete="off" placeholder="${esc(K.descriptionHint)}" value="${esc(v.description)}">`)}
      ${
        kind === 'agent'
          ? `<div class="mar-sch-field"><span>${esc(F.tools)}</span><div class="mar-stu-tools" role="group" aria-label="${esc(F.tools)}">${(
              isle?.tools ?? []
            )
              .map(
                (t) =>
                  `<button class="mar-asf" type="button" data-tool="${esc(t)}" aria-pressed="${v.tools.includes(t)}">${esc(t)}</button>`,
              )
              .join('')}</div><small>${esc(F.toolsNote)}</small></div>
      ${field(
        F.model,
        `<select class="mar-ainput" data-f="model">${(isle?.models ?? [])
          .map(
            (m) => `<option value="${esc(m)}"${m === model ? ' selected' : ''}>${esc(m)}</option>`,
          )
          .join('')}</select>`,
        F.modelNote,
      )}`
          : ''
      }
      ${field(K.body, `<textarea class="mar-aprompt mar-stu-body" data-f="body" rows="12" maxlength="${S.bodyMax}" spellcheck="false" placeholder="${esc(K.bodyHint)}">${esc(v.body)}</textarea>`, K.bodyNote)}
      <p class="mar-aerr" role="alert" hidden></p>
      <div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="cancel">${esc(S.cancel)}</button><button class="mar-fl-btn mar-fl-go" type="button" data-act="preview" data-busy>${esc(S.toPreview)}</button></div>`;
    el.scrollTop = 0;
    focusAfter = edit ? '[data-f="description"]' : '[data-f="name"]';
  };
  const closeForm = (): void => {
    form = null;
    formEl.innerHTML = '';
  };
  const cancelForm = (): void => {
    const back = form?.edit ? `edit:${keyOf(form.edit)}` : `new:${form?.kind}`;
    closeForm();
    waiting = null;
    focusAfter = `[data-k="${CSS.escape(back)}"]`;
  };
  const value = (f: string): string =>
    formEl.querySelector<HTMLInputElement>(`[data-f="${f}"]`)?.value ?? '';
  const submit = (): void => {
    if (!form || waiting) return;
    const { kind, edit } = form;
    const input: StudioInput = {
      kind,
      island,
      name: edit ? edit.name : namePrefix(kind, island) + value('name').trim(),
      description: value('description'),
      ...(kind === 'agent'
        ? {
            tools: [
              ...formEl.querySelectorAll<HTMLElement>('[data-tool][aria-pressed="true"]'),
            ].map((b) => b.dataset.tool ?? ''),
            model: value('model'),
          }
        : {}),
      body: value('body'),
    };
    fail('');
    send({ type: 'studio', op: 'save', edit: edit !== null, input }, 'preview');
  };

  // ---- preview --------------------------------------------------------------------------------
  const openPreview = (v: StudioPreview): void => {
    shown = { view: v, at: performance.now() };
    const P = S.preview;
    const remove = v.op === 'remove';
    const row = (k: string, text: string): string =>
      `<div><dt>${esc(k)}</dt><dd>${esc(text)}</dd></div>`;
    const file = `<pre class="mar-stu-file" tabindex="0" role="group" aria-label="${esc(P.whole)}">${esc(v.text)}</pre>`;
    prevEl.innerHTML = `<h3>${esc(remove ? P.remove : v.diff ? P.edit : P.create)}</h3>
      <dl class="mar-facts">${row(P.path, v.path)}${
        remove
          ? ''
          : v.tools
            ? row(P.tools, v.tools.join(', ')) + row(P.model, v.model ?? '')
            : row(P.tools, P.skillTools)
      }</dl>
      ${v.diff ? `<h4>${esc(P.diff)}</h4>${diffHtml(v.diff)}` : ''}
      <h4>${esc(P.whole)}</h4>${file}
      <p class="mar-stu-what">${esc(remove ? P.removeNote : P.note)}</p>
      <p class="mar-aerr" role="alert" hidden></p>
      <div class="mar-fl-acts"><button class="mar-fl-btn" type="button" data-act="back">${esc(form ? S.back : S.cancel)}</button><button class="mar-fl-btn ${remove ? 'mar-fl-danger' : 'mar-fl-go'}" type="button" data-act="apply" data-busy>${esc(remove ? P.removeGo : P.go)}</button></div>`;
    el.scrollTop = 0;
    // not on the button that writes: a second press of the same key gives nothing away
    focusAfter = '[data-act="back"]';
  };
  /** Back to the form, or to the list when there was none. */
  const leavePreview = (): void => {
    const v = shown?.view;
    shown = null;
    waiting = null;
    prevEl.innerHTML = '';
    if (form) focusAfter = '[data-act="preview"]';
    else if (v) focusAfter = `[data-k="del:${CSS.escape(keyOf(v))}"]`;
  };
  /** The error line of what is on screen ('' clears it). */
  const fail = (text: string): void => {
    const box = shown ? prevEl : form ? formEl : null;
    if (!box) {
      said = text ? { text, bad: true } : null;
      return;
    }
    const e = box.querySelector<HTMLElement>('.mar-aerr');
    if (!e) return;
    put(e, text);
    e.hidden = !text;
    if (text && !o.capture) e.scrollIntoView({ block: 'nearest' });
  };

  /** What the bridge said to the last command. */
  const settle = (): void => {
    if (waiting) {
      const r = store.refusals.get('studio');
      const p = store.studioPreview;
      if (r && r.n > refusalsBefore) {
        waiting = null;
        fail(r.message);
      } else if (offline()) {
        waiting = null;
        fail(S.offline);
      } else if (waiting === 'preview' && p && p !== previewBefore) {
        waiting = null;
        openPreview(p);
      } else if (waiting === 'apply' && shown && store.studioDone === shown.view.id) {
        const { op, path } = shown.view;
        const { kind } = shown.view;
        waiting = null;
        closeForm();
        leavePreview();
        said = { text: `${S.done[op]}: ${path}. ${S.doneNote}`, bad: false };
        focusAfter = `[data-k="new:${kind}"]`;
        el.scrollTop = 0;
      }
    }
    // a new connection knows nothing of it; an approval that was refused for now keeps it
    if (shown && !waiting && !store.studioPreview) {
      leavePreview();
      fail(S.why.preview);
    }
  };

  // ---- render ---------------------------------------------------------------------------------
  function render(): void {
    const st = state();
    settle();
    // editing was switched off by a restart: nothing here can be sent any more
    if (st?.enabled !== true && (form || shown) && store.connected) {
      closeForm();
      leavePreview();
    }
    home.hidden = form !== null || shown !== null;
    formEl.hidden = form === null || shown !== null;
    prevEl.hidden = shown === null;
    for (const b of el.querySelectorAll<HTMLElement>('[data-busy]'))
      b.setAttribute('aria-disabled', String(waiting !== null));
    el.style.cssText = acc(island);

    const lines: [string, string][] = [];
    if (offline()) lines.push(['bad', S.offline]);
    if (waiting) lines.push(['warn', S.waiting]);
    if (said && !(offline() && said.text === S.offline))
      lines.push([said.bad ? 'bad' : 'ok', said.text]);
    setHtml(
      notes,
      lines
        .map(
          ([k, l]) =>
            `<div class="mar-sch-note" data-n="${k}">${l === S.offline ? missing(l, 'program') : `<p>${esc(l)}</p>`}</div>`,
        )
        .join(''),
    );
    isles.hidden = !st;
    setHtml(
      isles,
      THEME_IDS.map((t) => {
        const n = studioIsland(st, t)?.items.length ?? 0;
        return `<button class="mar-aisle" type="button" data-isle="${t}" data-k="isle:${t}" aria-pressed="${t === island}" style="${acc(t)}">${esc(THEMES[t].displayName)}${n ? ` · ${n}` : ''}</button>`;
      }).join(''),
    );
    setHtml(how, howHtml(st));
    setHtml(lists, st ? listsHtml(st) : '');
    if (focusAfter) {
      const sel = focusAfter;
      focusAfter = '';
      focusOn(sel);
    }
  }

  // ---- events ---------------------------------------------------------------------------------
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    const kind = d.kind as StudioKind | undefined;
    if (d.isle) {
      island = d.isle as ThemeId;
      said = null;
      open.clear();
    } else if (d.tool !== undefined)
      return b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    else if (d.act === 'new' && kind) openForm(kind, null);
    else if (d.act === 'tpl' && kind) {
      const t = STUDIO_TEMPLATES[kind][Number(d.tpl)];
      if (!t) return;
      openForm(kind, null, { ...t, tools: t.tools ?? [] });
    } else if (d.act === 'preview') submit();
    else if (d.act === 'cancel') cancelForm();
    else if (d.act === 'back') leavePreview();
    else if (d.act === 'apply') {
      if (!shown || waiting) return;
      // neither the second click of a double click nor a press before it can have been read
      if (e.detail > 1 || e.timeStamp - shown.at < INBOX.armMs) return;
      fail('');
      send({ type: 'studio', op: 'apply', preview: shown.view.id }, 'apply');
    } else {
      const x = itemOf(b.closest<HTMLElement>('[data-key]')?.dataset.key ?? '');
      if (!x || waiting) return;
      if (d.act === 'view') {
        if (!open.delete(keyOf(x))) open.add(keyOf(x));
      } else if (d.act === 'edit') openForm(x.kind, x);
      else if (d.act === 'del')
        send({ type: 'studio', op: 'remove', kind: x.kind, island, name: x.name }, 'preview');
      else return;
    }
    render();
  };
  /** A held key must not walk through the steps. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('button'))
      e.preventDefault();
  };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);

  return {
    el,
    render,
    back() {
      if (shown) leavePreview();
      else if (!form) return false;
      else if (typedIn(formEl)) {
        focusOn('.mar-stu-form [data-act="cancel"]');
        return true;
      } else cancelForm();
      render();
      return true;
    },
    show(arg) {
      const [isle, what, n] = arg.split(',');
      const t = THEME_IDS.find((x) => x === isle);
      if (t) island = t;
      if (store.mode === 'mock') sample = what === 'off' || what === 'empty' ? what : '';
      const x = studioIsland(store.studio, island)?.items[Number(n ?? 1) - 1];
      if (store.studio?.enabled) {
        if (what === 'new-agent' || what === 'new-skill')
          openForm(what === 'new-agent' ? 'agent' : 'skill', null);
        else if (what === 'tpl') {
          const k = STUDIO_TEMPLATES.agent[Number(n ?? 1) - 1];
          if (k) openForm('agent', null, { ...k, tools: k.tools ?? [] });
        } else if (x && (what === 'edit' || what === 'preview')) {
          const v = valuesOf(x);
          const add = STUDIO_TEMPLATES.skill[2]!.body.split('\n').at(-1);
          openForm(x.kind, x, what === 'edit' ? v : { ...v, body: `${v.body}\n${add}` });
          if (what === 'preview') submit();
        } else if (x && what === 'del')
          send({ type: 'studio', op: 'remove', kind: x.kind, island, name: x.name }, 'preview');
      }
      if (x && what === 'view') open.add(keyOf(x));
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
