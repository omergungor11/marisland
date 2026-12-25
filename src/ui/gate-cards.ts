import { FLEET_GATE as G } from '../content/fleet.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from '../fleet/client.ts';
import { gateGroups, trackAnswers, type GateGroup } from '../fleet/rows.ts';
import type { ThemeId } from '../world/types.ts';
import { escHtml as esc } from './md.ts';

/**
 * Hand-off gate cards (M42; in the inspector since TASK-720): one pending gate is the full card
 * (route, prompt with "devamı", İzin ver / Reddet), the others one row each (a click opens it), an
 * answer collapses to a muted line. Grouped by parent session in the fleet / island list; a session
 * view shows only its own gates, without the group head. TASK-722 grows this into the inbox.
 */
export type GateScope =
  { kind: 'fleet' } | { kind: 'island'; island: ThemeId } | { kind: 'session'; id: string };

export interface GateCards {
  el: HTMLElement;
  setScope(s: GateScope): void;
  /** Show this pending gate as the full card. */
  open(gateId: string): void;
  /** The pending gate shown as the full card, null without one. */
  readonly current: string | null;
  render(now: number): void;
  dispose(): void;
}

export interface GateCardsOptions {
  store: FleetStore;
  accents: Readonly<Record<ThemeId, string>>;
  iconFor(theme: ThemeId): string;
  /** An answered line with a child session was clicked. */
  onSession(id: string): void;
  /**
   * The focused button went away with its answered card. The focus goes to the card's title row, not
   * to the next "İzin ver": a second Enter must never approve something unread.
   */
  onFocusLost(): void;
  /** Something the user did needs a render now. */
  onChange(): void;
}

export function createGateCards(o: GateCardsOptions): GateCards {
  const { store } = o;
  const el = document.createElement('div');
  el.className = 'mar-fgates';
  let scope: GateScope = { kind: 'fleet' };
  /** Gates seen pending, when each answer was seen. */
  const seenPending = new Set<string>();
  const answeredAt = new Map<string, number>();
  /** Answers sent and not yet echoed → the rejected-command count at send time. */
  const asked = new Map<string, number>();
  let wanted: string | null = null;
  let current: string | null = null;
  const fullPrompt = new Set<string>();
  let shownKey = '';

  const disc = (t: ThemeId): string =>
    `<span class="mar-fgate-disc" style="background:${o.accents[t]}">${o.iconFor(t)}</span>`;

  const groupHtml = (gr: GateGroup): string => {
    const grouped = gr.pending > 1 && scope.kind !== 'session';
    const from = THEMES[gr.island].displayName;
    const parent = store.sessions.get(gr.parentId);
    const head = grouped
      ? `<div class="mar-fgroup-head">${disc(gr.island)}<b>${esc(from)} · ${esc(G.count(gr.pending))}</b>${parent ? `<span>${esc(parent.title)}</span>` : ''}</div>`
      : '';
    const body = gr.views
      .map(({ gate: g, mode, text }) => {
        const to = THEMES[g.toIsland].displayName;
        const route = `${grouped ? '' : `${disc(g.fromIsland)}<b>${esc(from)}</b>`}<i class="mar-fgate-arrow">${G.arrow}</i>${disc(g.toIsland)}<b>${esc(to)}</b>`;
        if (mode === 'line') {
          const line = `${esc(from)} ${G.arrow} ${esc(to)} · ${esc(text)}`;
          return g.childId
            ? `<button class="mar-fgate-done" type="button" data-s="${g.status}" data-child="${esc(g.childId)}">${line}</button>`
            : `<div class="mar-fgate-done" data-s="${g.status}">${line}</div>`;
        }
        const off = asked.has(g.id) ? ' disabled' : '';
        const acts = `<div class="mar-fgate-acts"><button class="mar-fgate-allow" type="button" data-g="${esc(g.id)}" data-allow="1"${off}>${G.allow}</button><button class="mar-fgate-deny" type="button" data-g="${esc(g.id)}" data-allow="0"${off}>${G.deny}</button></div>`;
        if (mode === 'row')
          return `<article class="mar-fgate mar-fgate-row"><button class="mar-fgate-route" type="button" data-open="${esc(g.id)}"><i class="mar-fgate-arrow">${G.arrow}</i>${disc(g.toIsland)}<b>${esc(to)}</b><span class="mar-fgate-snip">${esc(g.prompt)}</span></button>${acts}</article>`;
        const full = fullPrompt.has(g.id);
        const prompt = `<div class="mar-fgate-pwrap"><p class="mar-fgate-prompt${full ? ' mar-fgate-full' : ''}">${esc(g.prompt)}</p><button class="mar-fgate-more" type="button" data-more="${esc(g.id)}" hidden>${full ? G.less : G.more}</button></div>`;
        return `<article class="mar-fgate" data-g="${esc(g.id)}"><div class="mar-fgate-route">${route}</div><div class="mar-fgate-label">${esc(G.pending)}</div>${prompt}${acts}</article>`;
      })
      .join('');
    return `<div class="mar-fgroup${grouped ? ' mar-fgroup-on' : ''}">${head}${body}</div>`;
  };

  /** Rebuilt only when what it shows changed (a pending card's buttons keep hover / focus). */
  const render = (now: number): void => {
    trackAnswers(store.gates.values(), seenPending, answeredAt, now);
    // a rejected `gate` command (error with gateId) re-enables its card
    for (const [id, n] of asked) if ((store.gateErrors.get(id) ?? 0) > n) asked.delete(id);
    const s = scope;
    const gates =
      s.kind === 'session'
        ? [...store.gates.values()].filter((g) => g.fromSessionId === s.id)
        : store.gates.values();
    const groups = gateGroups(
      gates,
      s.kind === 'island' ? s.island : null,
      answeredAt,
      now,
      store.sessions,
      wanted,
    );
    const views = groups.flatMap((gr) => gr.views);
    current = views.find((v) => v.mode === 'card')?.gate.id ?? null;
    const key = JSON.stringify([
      s.kind,
      views.map((v) => [
        v.gate.id,
        v.mode,
        v.text,
        v.gate.childId,
        asked.has(v.gate.id),
        fullPrompt.has(v.gate.id),
      ]),
    ]);
    if (key === shownKey) return;
    shownKey = key;
    const had = el.contains(document.activeElement);
    el.innerHTML = groups.map(groupHtml).join('');
    // "devamı" only where the clamp cuts the request (or while it is shown whole)
    const p = el.querySelector<HTMLElement>('.mar-fgate-prompt');
    const more = el.querySelector<HTMLElement>('.mar-fgate-more');
    if (p && more)
      more.hidden = !p.classList.contains('mar-fgate-full') && p.scrollHeight <= p.clientHeight + 1;
    if (had) o.onFocusLost();
  };

  /** Render, then put the focus back where the rebuild took it from. */
  const refocus = (sel: string): void => {
    o.onChange();
    el.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    const { child, more, open, g, allow } = b.dataset;
    if (child) return store.sessions.has(child) ? o.onSession(child) : undefined;
    if (more) {
      if (!fullPrompt.delete(more)) fullPrompt.add(more);
      return refocus('.mar-fgate-more');
    }
    if (open) {
      wanted = open;
      return refocus('.mar-fgate-allow');
    }
    if (g) {
      if (store.send({ type: 'gate', gateId: g, allow: allow === '1' }))
        asked.set(g, store.gateErrors.get(g) ?? 0);
      o.onChange();
    }
  };
  el.addEventListener('click', onClick);

  return {
    el,
    setScope(s) {
      scope = s;
    },
    open(id) {
      wanted = id;
    },
    get current() {
      return current;
    },
    render,
    dispose() {
      el.removeEventListener('click', onClick);
      el.remove();
    },
  };
}
