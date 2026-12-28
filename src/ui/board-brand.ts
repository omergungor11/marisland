import { BRAND as B } from '../content/brand.ts';
import { FLEET_TERM } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { THEMES } from '../content/themes.ts';
import { SECTION_IDS } from '../fleet/brand-file.ts';
import { relTime } from '../fleet/sessions.ts';
import type {
  BrandKnowledge,
  BrandPreview,
  BrandSections,
  BridgeInfo,
  FleetBrand,
  KnowledgeCommand,
} from '../fleet/protocol.ts';
import type { BoardContext } from './board-context.ts';
import { diffHtml } from './board-studio.ts';
import { markFacts, sourcesHtml } from './brand-marks.ts';
import { put, setHtml, typedIn } from './dom.ts';
import { escHtml as esc, renderMd } from './md.ts';

/**
 * Projeler → a brand's knowledge (TASK-738): its sections, "Markayı tanı", the form and the bridge's
 * preview. As in the studio the panel sends sections and shows what comes back; the bridge renders,
 * checks and writes. Part of the text is model output: everything goes through `esc`.
 */
export interface BrandView {
  el: HTMLElement;
  /** The brand on screen, '' = none. */
  readonly brand: string;
  open(id: string): void;
  render(): void;
  /** Esc: preview → form → knowledge → the project cards. */
  back(): boolean;
  /** `<brand>[,<what>]`; what = `learned`, `preview`, `edit`, `jobs` (captures). */
  show(arg: string): void;
  /** After `show`, once the view is on screen: captures that start at a part of it. */
  reveal(): void;
  dispose(): void;
}

/** What the form holds and a preview is made from. */
interface Draft {
  base: string;
  sections: BrandSections;
  proposal?: string;
}

/** A section's own line breaks stay: only its "- " lines are a list. */
const lineByLine = (text: string): string => text.replace(/\n(?!\s*[-*] )/g, '\n\n');

export function createBrandView(
  o: BoardContext,
  brands: () => readonly FleetBrand[],
  close: (brand: string) => void,
  openChat: (id: string) => void,
): BrandView {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-sch mar-stu mar-brand';
  el.setAttribute('role', 'region');
  el.innerHTML = `
    <div class="mar-sch-bar"><button class="mar-alink" type="button" data-act="close">${esc(B.back)}</button><h3></h3></div>
    <div class="mar-sch-notes" role="status"></div>
    <div class="mar-brand-read"></div>
    <div class="mar-sch-form mar-brand-form" hidden></div>
    <div class="mar-sch-form mar-brand-prev" hidden></div>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const title = q<HTMLElement>('h3');
  const notes = q<HTMLElement>('.mar-sch-notes');
  const readEl = q<HTMLElement>('.mar-brand-read');
  const formEl = q<HTMLElement>('.mar-brand-form');
  const prevEl = q<HTMLElement>('.mar-brand-prev');

  let brand = '';
  /** The part a capture asked for. */
  let wanted: string | undefined;
  /** The connection that was asked for the brand; a new one has to be asked again. */
  let asked: BridgeInfo | undefined;
  let draft: Draft | null = null;
  let formOpen = false;
  /** The preview on screen and when it came up. */
  let shown: { view: BrandPreview; at: number } | null = null;
  let waiting: 'state' | 'preview' | 'apply' | null = null;
  /** What was there before the last command; anything newer is its answer. */
  let refusalsBefore = Infinity;
  let openBefore: BrandKnowledge | undefined;
  let previewBefore: BrandPreview | undefined;
  let said: { text: string; bad: boolean } | null = null;
  /** Selector that takes the focus once the view is drawn. */
  let focusAfter = '';

  const offline = (): boolean => store.mode === 'live' && !store.connected;
  const known = (): BrandKnowledge | undefined => {
    const k = store.knowledge?.open;
    return k?.brand === brand ? k : undefined;
  };
  const send = (cmd: KnowledgeCommand, what: NonNullable<typeof waiting>): void => {
    refusalsBefore = store.refusals.get('knowledge')?.n ?? 0;
    openBefore = store.knowledge?.open;
    previewBefore = store.knowledge?.preview;
    said = null;
    // first the mark: the mock answers inside `send`
    waiting = what;
    if (!store.send(cmd)) {
      waiting = null;
      fail(B.offline);
    }
  };
  /** The error line of what is on screen ('' clears it). */
  const fail = (text: string): void => {
    const box = shown ? prevEl : formOpen ? formEl : null;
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

  // ---- reading --------------------------------------------------------------------------------
  const button = (act: string, label: string, go = false, busy = false): string =>
    `<button class="mar-abtn${go ? ' mar-abtn-go' : ''}" type="button" data-act="${act}" data-k="${act}"${busy ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
  const notesHtml = (k: BrandKnowledge | undefined): string => {
    const note = (kind: string, text: string, acts = ''): string =>
      `<div class="mar-sch-note" data-n="${kind}">${esc(text)}${acts ? `<div class="mar-aform-acts">${acts}</div>` : ''}</div>`;
    const out: string[] = [];
    if (offline()) out.push(note('bad', B.offline));
    else if (waiting) out.push(note('warn', B.waiting));
    if (said && !offline()) out.push(note(said.bad ? 'bad' : 'ok', said.text));
    if (formOpen || shown || !k) return out.join('');
    if (k.foreign !== undefined) out.push(note('bad', B.foreign(k.foreign)));
    if (k.running) out.push(note('warn', B.running, button('stop', B.stop)));
    if (k.failed !== undefined) out.push(note('bad', B.failed(k.failed)));
    const p = k.proposal;
    if (p) {
      const text = [
        B.proposal(p.added, p.guesses),
        p.dropped ? B.dropped(p.dropped) : '',
        k.costUsd === undefined ? '' : B.cost(k.costUsd),
      ];
      out.push(
        note(
          'warn',
          text.filter(Boolean).join(' '),
          button('discard', B.discard) + button('see', B.see, true),
        ),
      );
    }
    return out.join('');
  };
  /** TASK-747: the routes of this brand that are over. A conversation is linked while it is there. */
  const jobsHtml = (k: BrandKnowledge): string => {
    if (k.historyBroken) return `<p class="mar-stu-what">${esc(B.jobs.broken)}</p>`;
    if (!k.history?.length) return '';
    const now = o.now();
    const rows = k.history.map((j) => {
      const chat = store.chat?.routes?.find((r) => r.id === j.run)?.chat;
      const talk = chat && store.chat?.chats.some((c) => c.id === chat) ? chat : undefined;
      const meta = [
        relTime(j.at, now, o.tzMin(now)),
        j.islands.map((i) => THEMES[i]?.displayName ?? i).join(' → '),
        B.jobs.state[j.status],
        B.jobs.cost(FLEET_TERM.cost(j.costUsd), !!j.costOpen),
      ];
      return `<li data-s="${esc(j.status)}"><b>${esc(j.title)}</b><span>${esc(meta.join(' · '))}</span>${
        j.summary ? `<p>${esc(j.summary)}</p>` : ''
      }${
        talk
          ? `<button type="button" class="mar-alink" data-act="talk" data-chat="${esc(talk)}" data-k="talk:${esc(j.run)}" aria-label="${esc(`${B.jobs.talk}: ${j.title}`)}">${esc(B.jobs.talk)}</button>`
          : ''
      }</li>`;
    });
    return `<div class="mar-brand-jobs"><h4>${esc(B.jobs.head)}</h4><ul>${rows.join('')}</ul></div>`;
  };
  const readHtml = (k: BrandKnowledge | undefined): string => {
    if (!k) return '';
    const s = k.sections;
    if (!s)
      return `${
        k.text
          ? `<pre class="mar-stu-file" tabindex="0" role="group" aria-label="${esc(B.open)}">${esc(k.text)}</pre>`
          : ''
      }${jobsHtml(k)}`;
    const learn = store.knowledge?.learn === true;
    const acts = `<div class="mar-aform-acts mar-brand-acts">${button('edit', B.edit)}${learn ? button('learn', B.learn, true, k.running) : ''}</div>`;
    const how = learn
      ? `<p class="mar-stu-what">${esc(B.learnNote(B.run.budgetUsd, B.run.timeoutMs / 60_000))}</p>`
      : `<div class="mar-stu-off"><p>${esc(B.off.text)}</p><p><code>${esc(B.off.command)}</code></p></div>`;
    const body = k.text
      ? `<div class="mar-brand-secs">${SECTION_IDS.map((id) => {
          const m = markFacts(renderMd(lineByLine(s[id])));
          return `<section><h4>${esc(B.sections[id].heading)}</h4>${s[id] ? `<div class="mar-md">${m.html}</div>${sourcesHtml(m.sources)}` : `<p data-none>${esc(B.unknown)}</p>`}</section>`;
        }).join('')}</div>`
      : `<p class="mar-stu-none">${esc(B.empty)}</p>`;
    return `${body}${acts}${how}${jobsHtml(k)}`;
  };

  // ---- form: built once per opening, so a store event never touches what is being typed ---------
  const openForm = (d: Draft): void => {
    draft = d;
    formOpen = true;
    shown = null;
    said = null;
    prevEl.innerHTML = '';
    formEl.innerHTML = `<h3>${esc(B.form.title)}</h3><p class="mar-stu-what">${esc(B.form.note)}</p>${SECTION_IDS.map(
      (id) =>
        `<label class="mar-sch-field"><span>${esc(B.sections[id].heading)} · ${esc(B.sections[id].ask)}</span><textarea class="mar-aprompt" data-f="${id}" rows="${Math.min(8, Math.max(2, d.sections[id].split('\n').length + 1))}" maxlength="${B.sectionMax}" spellcheck="false" placeholder="${esc(B.unknown)}">${esc(d.sections[id])}</textarea></label>`,
    ).join(
      '',
    )}<p class="mar-aerr" role="alert" hidden></p><div class="mar-aform-acts"><button class="mar-abtn" type="button" data-act="cancel">${esc(B.cancel)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="preview" data-busy>${esc(B.toPreview)}</button></div>`;
    el.scrollTop = 0;
    focusAfter = 'textarea';
  };
  const typed = (): BrandSections =>
    Object.fromEntries(
      SECTION_IDS.map((id) => [
        id,
        formEl.querySelector<HTMLTextAreaElement>(`[data-f="${id}"]`)?.value ?? '',
      ]),
    ) as BrandSections;
  const askPreview = (d: Draft): void => {
    draft = d;
    fail('');
    send({ type: 'knowledge', op: 'preview', brand, ...d }, 'preview');
  };

  // ---- preview --------------------------------------------------------------------------------
  const openPreview = (v: BrandPreview): void => {
    shown = { view: v, at: performance.now() };
    prevEl.innerHTML = `<h3>${esc(v.diff ? B.preview.edit : B.preview.create)}</h3>${
      v.diff
        ? diffHtml(v.diff)
        : `<pre class="mar-stu-file" tabindex="0" role="group" aria-label="${esc(B.preview.create)}">${esc(v.text)}</pre>`
    }<p class="mar-stu-what">${esc(B.preview.note)}</p><p class="mar-aerr" role="alert" hidden></p><div class="mar-aform-acts"><button class="mar-abtn" type="button" data-act="cancel">${esc(B.cancel)}</button><button class="mar-abtn" type="button" data-act="back">${esc(B.edit)}</button><button class="mar-abtn mar-abtn-go" type="button" data-act="apply" data-busy>${esc(B.preview.go)}</button></div>`;
    el.scrollTop = 0;
    // not on the button that writes: a second press of the same key gives nothing away
    focusAfter = '.mar-brand-prev [data-act="cancel"]';
  };
  const toRead = (): void => {
    draft = null;
    formOpen = false;
    shown = null;
    waiting = null;
    formEl.innerHTML = '';
    prevEl.innerHTML = '';
    focusAfter = '[data-act="edit"]';
  };

  /** What the bridge said to the last command. */
  const settle = (): void => {
    const s = store.knowledge;
    if (waiting) {
      const r = store.refusals.get('knowledge');
      if (r && r.n > refusalsBefore) {
        waiting = null;
        fail(r.message);
      } else if (offline()) {
        waiting = null;
        fail(B.offline);
      } else if (waiting === 'state' && s?.open && s.open !== openBefore) waiting = null;
      else if (waiting === 'preview' && s?.preview && s.preview !== previewBefore) {
        waiting = null;
        openPreview(s.preview);
      } else if (waiting === 'apply' && shown && s?.done === shown.view.id) {
        toRead();
        said = { text: B.done, bad: false };
        el.scrollTop = 0;
      }
    }
    // a new connection knows nothing of it; what was typed stays
    if (shown && !waiting && !s?.preview) {
      const d = draft;
      if (d) openForm(d);
      else toRead();
      fail(B.why.preview);
    }
  };

  function render(): void {
    if (!brand) return;
    const b = brands().find((x) => x.id === brand);
    if (!b) return leave();
    if (store.knowledge && !offline() && !waiting && asked !== store.bridge) {
      asked = store.bridge;
      send({ type: 'knowledge', op: 'open', brand }, 'state');
    }
    settle();
    const k = known();
    put(title, B.title(b.name));
    el.setAttribute('aria-label', B.title(b.name));
    readEl.hidden = formOpen || shown !== null;
    formEl.hidden = !formOpen || shown !== null;
    prevEl.hidden = shown === null;
    for (const x of el.querySelectorAll<HTMLElement>('[data-busy]'))
      x.setAttribute('aria-disabled', String(waiting !== null));
    setHtml(notes, notesHtml(k));
    setHtml(readEl, readHtml(k));
    if (focusAfter) {
      const sel = focusAfter;
      focusAfter = '';
      if (!o.capture) el.querySelector<HTMLElement>(sel)?.focus();
    }
  }
  const leave = (): void => {
    const was = brand;
    toRead();
    focusAfter = '';
    said = null;
    brand = '';
    close(was);
  };
  const open = (id: string): void => {
    toRead();
    said = null;
    brand = id;
    asked = undefined;
    el.scrollTop = 0;
    focusAfter = '[data-act="close"]';
  };

  const onClick = (e: MouseEvent): void => {
    const hit = (e.target as Element).closest<HTMLElement>('[data-act]');
    const act = hit?.dataset.act;
    if (!act) return;
    if (act === 'close') return leave();
    if (act === 'talk') return openChat(hit.dataset.chat ?? '');
    const k = known();
    if (act === 'cancel') toRead();
    else if (waiting || !k) return;
    else if (act === 'learn') {
      if (k.running) return;
      send({ type: 'knowledge', op: 'learn', brand }, 'state');
    } else if (act === 'stop' || act === 'discard')
      send({ type: 'knowledge', op: act, brand }, 'state');
    else if (act === 'edit' && k.sections) openForm({ base: k.stamp, sections: k.sections });
    else if (act === 'see' && k.proposal)
      askPreview({ base: k.stamp, sections: k.proposal.sections, proposal: k.proposal.id });
    else if (act === 'preview' && draft) askPreview({ ...draft, sections: typed() });
    else if (act === 'back' && draft) openForm(draft);
    else if (act === 'apply' && shown) {
      // neither the second click of a double click nor a press before it can have been read
      if (e.detail > 1 || e.timeStamp - shown.at < INBOX.armMs) return;
      fail('');
      send({ type: 'knowledge', op: 'apply', preview: shown.view.id }, 'apply');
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
    get brand() {
      return brand;
    },
    open,
    render,
    back() {
      if (!brand) return false;
      if (shown) {
        if (formOpen && draft) {
          openForm(draft);
          focusAfter = '[data-act="preview"]';
        } else {
          toRead();
          focusAfter = '[data-act="see"]';
        }
      } else if (formOpen) {
        // what a preview was made from counts as typed too: the rebuilt form starts with it
        const was = known()?.sections;
        if (typedIn(formEl) || SECTION_IDS.some((id) => draft?.sections[id] !== was?.[id])) {
          if (!o.capture) formEl.querySelector<HTMLElement>('[data-act="cancel"]')?.focus();
          return true;
        }
        toRead();
      } else leave();
      render();
      return true;
    },
    show(arg) {
      const [id = '', what] = arg.split(',');
      wanted = what;
      open(id);
      render();
      if (store.mode !== 'mock' || !known()) return;
      if (what === 'learned' || what === 'preview') {
        send({ type: 'knowledge', op: 'learn', brand }, 'state');
        settle();
      }
      const k = known();
      if (what === 'edit' && k?.sections) openForm({ base: k.stamp, sections: k.sections });
      if (what === 'preview' && k?.proposal)
        askPreview({ base: k.stamp, sections: k.proposal.sections, proposal: k.proposal.id });
      render();
    },
    reveal() {
      if (wanted !== 'jobs') return;
      // the list is below the sections
      const list = el.querySelector<HTMLElement>('.mar-brand-jobs');
      if (list)
        el.scrollTop += list.getBoundingClientRect().top - el.getBoundingClientRect().top - 4;
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
