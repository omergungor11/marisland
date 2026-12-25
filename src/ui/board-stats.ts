import { ADMIN, FLEET_TERM } from '../content/fleet.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetSession } from '../fleet/protocol.ts';
import { formatDuration } from '../fleet/rows.ts';
import { fleetStats, longRunning, type PeriodTotals, type Totals } from '../fleet/stats.ts';
import { THEME_IDS } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { escHtml as esc } from './md.ts';

/**
 * Cost / time strip of the Session'lar tab (TASK-634): today and the last 7 days for the sessions
 * the filters leave, the same per island in a fold, what the totals leave out, and a chip for the
 * live sessions that run long. The maths is `fleet/stats.ts`.
 */
export interface StatsStrip {
  el: HTMLElement;
  render(scope: readonly FleetSession[], filtered: boolean): void;
  dispose(): void;
}

const ST = ADMIN.stats;
const LONG = { runMs: ST.longRunMs, openMs: ST.longOpenMs };
type Period = keyof PeriodTotals;

const dur = (ms: number): string => {
  if (ms < 60_000) return ST.short;
  return ms < 3_600_000 ? ST.minutes(Math.floor(ms / 60_000)) : ST.hours(ms / 3_600_000);
};

export function createStatsStrip(o: BoardContext): StatsStrip {
  const el = document.createElement('section');
  el.className = 'mar-astats';
  el.setAttribute('aria-label', ST.title);
  // the controls are built once: a redraw keeps the keyboard focus on them
  el.innerHTML = `
    <div class="mar-astats-head">
      <button class="mar-asf" type="button" data-act="islands" aria-expanded="false">${esc(ST.islands)} <span aria-hidden="true">▾</span></button>
      <span class="mar-astats-per" role="group" aria-label="${esc(ST.islandsPeriod)}" hidden>${ST.periods
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-per="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</span>
      <button class="mar-asf mar-astats-long" type="button" data-act="long" hidden></button>
    </div>
    <div class="mar-astats-tables"></div>
    <p class="mar-astats-note"></p>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const toggle = q<HTMLButtonElement>('[data-act="islands"]');
  const perEl = q<HTMLElement>('.mar-astats-per');
  const longEl = q<HTMLButtonElement>('[data-act="long"]');
  const tables = q<HTMLElement>('.mar-astats-tables');
  const note = q<HTMLElement>('.mar-astats-note');

  let open = window.innerHeight >= ST.tableOpenMinHeight;
  let period: Period = 'today';
  let scope: readonly FleetSession[] = [];
  let filtered = false;
  let longId = '';
  let key = '';

  const cost = (t: Totals): string => {
    if (t.costUsd === null)
      return `<td title="${esc(ST.costUnknownHint)}">${esc(t.sessions ? ST.none : FLEET_TERM.cost(0))}</td>`;
    const partial = t.costUnknown + t.terminal > 0;
    return `<td>${esc(`${partial ? ST.atLeast : ''}${FLEET_TERM.cost(t.costUsd)}`)}</td>`;
  };
  const cells = (t: Totals): string => {
    const longest = t.longest
      ? `<button class="mar-alink" type="button" data-sid="${esc(t.longest.id)}" title="${esc(o.store.sessions.get(t.longest.id)?.title ?? '')}">${esc(dur(t.longest.ms))}</button>`
      : esc(ST.none);
    return [
      cost(t),
      `<td>${esc(t.sessions ? dur(t.workMs) : ST.none)}</td>`,
      `<td>${esc(`${t.turnsAtLeast ? ST.atLeast : ''}${t.turns}`)}</td>`,
      `<td${t.children ? ` title="${esc(ST.childHint(t.children))}"` : ''}>${t.sessions}</td>`,
      `<td>${longest}</td>`,
    ].join('');
  };
  const head = (first: string): string =>
    `<thead><tr><th scope="col">${esc(first)}</th>${Object.values(ST.cols)
      .map((c) => `<th scope="col">${esc(c)}</th>`)
      .join('')}</tr></thead>`;

  const draw = (): void => {
    const now = o.now();
    const stats = fleetStats(scope, {
      now,
      tzMin: o.tzMin(now),
      weekDays: ADMIN.sessions.weekDays,
    });
    const who = filtered ? ST.filtered : ST.fleet;
    let html = `<table>${head(who)}<tbody>${ST.periods
      .map(([id, label]) => `<tr><th scope="row">${esc(label)}</th>${cells(stats[id])}</tr>`)
      .join('')}</tbody></table>`;
    if (open) {
      const rows = THEME_IDS.filter((t) => stats.islands.get(t)?.[period].sessions)
        .map((t) => {
          const totals = (stats.islands.get(t) as PeriodTotals)[period];
          return `<tr><th scope="row"><i class="mar-asrow-disc" style="--acc:${o.accents[t]}"></i>${esc(THEMES[t].displayName)}</th>${cells(totals)}</tr>`;
        })
        .join('');
      if (rows) html += `<table>${head(ST.islands)}<tbody>${rows}</tbody></table>`;
    }
    const notes = [
      stats.week.terminal ? ST.noteTerminal(stats.week.terminal) : '',
      stats.week.costUnknown ? ST.noteUnknown(stats.week.costUnknown) : '',
      stats.week.estimated - stats.week.terminal > 0
        ? ST.noteEstimated(stats.week.estimated - stats.week.terminal)
        : '',
      open ? ST.noteIslands : '',
      ST.noteRule,
    ]
      .filter(Boolean)
      .join(' ');

    const long = scope
      .map((s) => ({ id: s.id, ms: longRunning(s, now, LONG) }))
      .filter((x): x is { id: string; ms: number } => x.ms !== null)
      .sort((a, b) => b.ms - a.ms);
    longId = long[0]?.id ?? '';
    longEl.hidden = !long.length;
    if (long.length) {
      longEl.textContent = ST.longChip(long.length);
      longEl.title = `${o.store.sessions.get(longId)?.title ?? ''}\n${ST.longHint(formatDuration(long[0]!.ms))}`;
    }
    toggle.setAttribute('aria-expanded', String(open));
    perEl.hidden = !open;
    for (const b of perEl.querySelectorAll<HTMLElement>('[data-per]'))
      b.setAttribute('aria-pressed', String(b.dataset.per === period));
    // unchanged markup is left alone: a focused "en uzun" link survives the store's events
    if (html !== key) {
      key = html;
      const focused = (document.activeElement as HTMLElement | null)?.dataset.sid;
      const had = tables.contains(document.activeElement);
      tables.innerHTML = html;
      if (had && focused)
        tables.querySelector<HTMLElement>(`[data-sid="${CSS.escape(focused)}"]`)?.focus();
    }
    if (note.textContent !== notes) note.textContent = notes;
  };

  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    // the tab's own click handler reads the same data attributes
    e.stopPropagation();
    if (b.dataset.sid) return o.openSession(b.dataset.sid);
    if (b.dataset.act === 'long') return longId ? o.openSession(longId) : undefined;
    if (b.dataset.act === 'islands') open = !open;
    else if (b.dataset.per) period = b.dataset.per as Period;
    draw();
  };
  el.addEventListener('click', onClick);

  return {
    el,
    render(next, isFiltered) {
      scope = next;
      filtered = isFiltered;
      draw();
    },
    dispose() {
      el.removeEventListener('click', onClick);
      el.remove();
    },
  };
}
