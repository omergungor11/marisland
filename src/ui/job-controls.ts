/**
 * TASK-745: the three things a job of the İşler tab opens: its "…" menu, the reply box and the "try
 * again" form. One of each, moved to where it belongs, so a render never loses what is in it. What
 * they offer is `fleet/job-actions.ts`; `board-jobs.ts` decides when they are open.
 */
import { JOBS as J } from '../content/session-view.ts';
import { STUDIO } from '../content/studio.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import type { JobAct } from '../fleet/job-actions.ts';
import type { FleetProject } from '../fleet/protocol.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { agentOptions } from './agent-pick.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';

export interface JobMenu {
  el: HTMLElement;
  /** `sure`: "Durdur" was pressed once and asks for the second press. */
  draw(job: string, title: string, items: readonly JobAct[], sure: boolean): void;
  focus(which: 'first' | 'last'): void;
  /** Arrows, Home and End; false for any other key. */
  move(e: KeyboardEvent): boolean;
}

export function createJobMenu(): JobMenu {
  const el = document.createElement('div');
  el.className = 'mar-jmenu';
  el.setAttribute('role', 'menu');
  const items = (): HTMLButtonElement[] => [...el.querySelectorAll('button')];
  return {
    el,
    draw(job, title, list, sure) {
      el.setAttribute('aria-label', J.moreLabel(title));
      setHtml(
        el,
        list
          .map((a) => {
            const ask = sure && a === 'stop';
            const item = (act: string, label: string, tone = ''): string =>
              `<button type="button" role="menuitem" tabindex="-1" data-do="${act}" data-id="${esc(job)}" data-k="menu:${act}"${tone}>${esc(label)}</button>`;
            const label = a === 'decide' ? J.decide : a === 'ask' ? J.seeAsk : J.act[a];
            return ask
              ? item(a, J.act.stopSure, ' data-tone="sure"') + item('keep', J.act.stopKeep)
              : item(a, label);
          })
          .join(''),
      );
    },
    focus(which) {
      items()
        .at(which === 'first' ? 0 : -1)
        ?.focus();
    },
    move(e) {
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      const to =
        e.key === 'ArrowDown'
          ? at + 1
          : e.key === 'ArrowUp'
            ? at - 1
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? -1
                : null;
      if (to === null) return false;
      e.preventDefault();
      all[(to + all.length) % all.length]?.focus();
      return true;
    },
  };
}

export interface ReplyBox {
  el: HTMLElement;
  field: HTMLTextAreaElement;
  /** Another job's box: its draft goes into the field. */
  open(job: string, title: string, text: string): void;
  draw(o: { text: string; sending: boolean; connected: boolean }): void;
}

export function createReplyBox(): ReplyBox {
  const el = document.createElement('div');
  el.className = 'mar-jreply';
  el.innerHTML = `<textarea rows="3" spellcheck="false" placeholder="${esc(J.reply.placeholder)}"></textarea><p class="mar-jquiet">${esc(J.reply.hint)}</p><div><button class="mar-jact" type="button" data-tone="quiet" data-act="reply-cancel">${esc(J.reply.cancel)}</button><button class="mar-jact" type="button" data-act="reply-send"></button></div>`;
  const field = el.querySelector('textarea') as HTMLTextAreaElement;
  const [cancel, send] = el.querySelectorAll('button');
  return {
    el,
    field,
    open(job, title, text) {
      field.value = text;
      field.setAttribute('aria-label', J.reply.label(title));
      for (const [n, k] of [
        [field, 'reply'],
        [cancel, 'reply-cancel'],
        [send, 'reply-send'],
      ] as const) {
        n.dataset.k = `${k}:${job}`;
        n.dataset.id = job;
      }
    },
    draw({ text, sending, connected }) {
      // a draft that went out leaves the field; what is typed is never overwritten
      if (field.value.trim() !== text.trim()) field.value = text;
      field.readOnly = sending;
      put(send, sending ? J.reply.sending : J.reply.send);
      send.setAttribute('aria-disabled', String(sending || !connected || !text.trim()));
    },
  };
}

export interface Redo {
  island: ThemeId;
  /** '' the island itself. */
  agent: string;
  /** '' no project. */
  project: string;
  text: string;
  /** The first prompt is not on record. */
  noPrompt: boolean;
  /** Its project is registered no more. */
  projectGone: boolean;
  /** The island has its agent no more. */
  agentGone: boolean;
}

export interface RedoForm {
  el: HTMLElement;
  title: HTMLElement;
  open(redo: Redo): void;
  draw(o: {
    redo: Redo;
    store: Pick<FleetStore, 'studio' | 'connected'>;
    projects: readonly FleetProject[];
    sending: boolean;
    problem: string;
  }): void;
  /** What the fields say now. */
  read(redo: Redo): void;
}

export function createRedoForm(): RedoForm {
  const el = document.createElement('div');
  el.className = 'mar-jredo';
  const R = J.redo;
  const select = (name: string, label: string): string =>
    `<label data-row="${name}"><span>${esc(label)}</span><select data-redo="${name}" data-k="redo:${name}"></select></label>`;
  el.innerHTML = `
    <button class="mar-job-back" type="button" data-act="back" aria-label="${esc(J.backLabel)}">‹ ${esc(J.back)}</button>
    <h3 class="mar-job-title" tabindex="-1">${esc(R.head)}</h3>
    <p class="mar-jquiet">${esc(R.hint)}</p>
    ${select('island', R.island)}${select('agent', STUDIO.pick.label)}${select('project', R.project)}
    <label data-row="text"><span>${esc(R.prompt)}</span><textarea rows="6" spellcheck="false" data-redo="text" data-k="redo:text"></textarea></label>
    <p class="mar-jredo-note" role="status"></p>
    <div class="mar-jredo-acts"><button class="mar-jact" type="button" data-tone="quiet" data-act="redo-cancel" data-k="redo:cancel">${esc(R.cancel)}</button><button class="mar-jact" type="button" data-act="redo-go" data-k="redo:go"></button></div>`;
  const q = <E extends Element>(s: string): E => el.querySelector(s) as E;
  const island = q<HTMLSelectElement>('[data-redo="island"]');
  const agent = q<HTMLSelectElement>('[data-redo="agent"]');
  const project = q<HTMLSelectElement>('[data-redo="project"]');
  const field = q<HTMLTextAreaElement>('textarea');
  const note = q<HTMLElement>('.mar-jredo-note');
  const go = q<HTMLButtonElement>('[data-act="redo-go"]');
  const agentRow = q<HTMLElement>('[data-row="agent"]');
  island.innerHTML = THEME_IDS.map(
    (t) => `<option value="${t}">${esc(THEMES[t].displayName)}</option>`,
  ).join('');
  return {
    el,
    title: q<HTMLElement>('h3'),
    open(redo) {
      island.value = redo.island;
      // a value, never markup
      field.value = redo.text;
      el.scrollTop = 0;
    },
    draw({ redo, store, projects, sending, problem }) {
      const agents = agentOptions(store, redo.island, redo.agent);
      agentRow.hidden = !agents;
      setHtml(agent, agents);
      if (agents) agent.value = redo.agent;
      setHtml(
        project,
        [['', R.noProject], ...projects.map((p) => [p.id, p.name])]
          .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
          .join(''),
      );
      project.value = redo.project;
      for (const s of [island, agent, project]) s.disabled = sending;
      field.readOnly = sending;
      put(
        note,
        problem ||
          [
            redo.noPrompt && !redo.text.trim() ? R.noPrompt : '',
            redo.projectGone ? R.projectGone : '',
            redo.agentGone ? R.agentGone : '',
          ]
            .filter(Boolean)
            .join(' ') ||
          (store.connected ? '' : J.notSent),
      );
      note.classList.toggle('mar-jredo-warn', problem !== '' || !store.connected);
      put(go, sending ? R.sending : R.go);
      go.setAttribute('aria-disabled', String(sending || !store.connected || !redo.text.trim()));
    },
    read(redo) {
      redo.island = island.value as ThemeId;
      redo.agent = agent.value;
      redo.project = project.value;
      redo.text = field.value;
    },
  };
}
