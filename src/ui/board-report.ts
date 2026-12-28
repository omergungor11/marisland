import { FILES } from '../content/files.ts';
import { ADMIN } from '../content/fleet.ts';
import { REPORT as R } from '../content/report.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetIsland, FleetProject } from '../fleet/protocol.ts';
import {
  buildReport,
  costText,
  DEFAULT_SPEC,
  parseReportSpec,
  reportEmpty,
  reportFileName,
  reportMarkdown,
  reportNotes,
  reportTiles,
  stateText,
  workText,
  type Report,
  type ReportDay,
  type ReportItem,
  type ReportKind,
  type ReportSpec,
} from '../fleet/report.ts';
import { glyphSvg, terminalMark } from '../fleet/rows.ts';
import { stateGlyph } from '../fleet/state.ts';
import { THEME_IDS } from '../world/types.ts';
import type { BoardContext } from './board-context.ts';
import { setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';

/**
 * Dosyalar → the report (TASK-732): a day or a week of the fleet or one island. First the counts every
 * page shows, then what finished and what broke off (TASK-760); cost, turns, steps, the islands and the
 * projects are in a fold. The numbers are `fleet/report.ts`; the export is made here,
 * in the browser.
 */
export interface ReportView {
  el: HTMLElement;
  /** "Bugünün raporu", as the period on screen is called. */
  title(): string;
  render(): void;
  /** Deep link (`parseReportSpec`). */
  show(arg: string): void;
  dispose(): void;
}

type ListId = 'done' | 'failed' | 'open';

const chartGlyph = (s: ReportItem): string => {
  if (s.state === 'later') return `<i class="mar-rep-state">${glyphSvg('dashed', 12)}</i>`;
  const g = stateGlyph(s.state);
  return `<i class="mar-rep-state" style="color:${g.color}">${g.svg}</i>`;
};
const share = (n: number, max: number): string => `${max > 0 ? (n / max) * 100 : 0}%`;

/** The tiles of the fold; the others are the counts of `fleet/counts.ts`. */
const TECHNICAL: ReadonlySet<string> = new Set(['work', 'cost', 'steps', 'turns']);

export function createReportView(o: BoardContext, projects: () => FleetProject[]): ReportView {
  const el = document.createElement('div');
  el.className = 'mar-rep';
  // the controls are built once: a redraw keeps the keyboard focus on them
  el.innerHTML = `
    <div class="mar-rep-bar">
      <span class="mar-rep-grp" role="group" aria-label="${esc(R.kindLabel)}">${R.kinds
        .map(
          ([id, label]) =>
            `<button class="mar-asf" type="button" data-kind="${id}" aria-pressed="false">${esc(label)}</button>`,
        )
        .join('')}</span>
      <span class="mar-rep-grp mar-rep-nav">
        <button class="mar-asf" type="button" data-step="1" aria-label="${esc(R.prevPeriod)}" title="${esc(R.prevPeriod)}">‹</button>
        <b class="mar-rep-period" aria-live="polite"></b>
        <button class="mar-asf" type="button" data-step="-1" aria-label="${esc(R.nextPeriod)}" title="${esc(R.nextPeriod)}">›</button>
      </span>
      <select class="mar-rep-isle" aria-label="${esc(R.scopeLabel)}">${[
        ['', R.fleet],
        ...THEME_IDS.map((t) => [t, THEMES[t].displayName]),
      ]
        .map(([v, l]) => `<option value="${esc(v!)}">${esc(l!)}</option>`)
        .join('')}</select>
      <span class="mar-rep-grp mar-rep-export">
        <span class="mar-rep-said" role="status"></span>
        <button class="mar-asf" type="button" data-act="copy" title="${esc(R.copyHint)}">${esc(R.copy)}</button>
        <button class="mar-asf" type="button" data-act="save" title="${esc(R.downloadHint)}">${esc(R.download)}</button>
      </span>
    </div>
    <div class="mar-rep-body"></div>
    <details class="mar-fold"><summary>${esc(FILES.details)}</summary><div class="mar-rep-rest"></div></details>`;
  const q = <E extends HTMLElement>(sel: string): E => el.querySelector(sel) as E;
  const body = q<HTMLElement>('.mar-rep-body');
  const fold = q<HTMLDetailsElement>('.mar-fold');
  const rest = q<HTMLElement>('.mar-rep-rest');
  const periodEl = q<HTMLElement>('.mar-rep-period');
  const isle = q<HTMLSelectElement>('.mar-rep-isle');
  const prev = q<HTMLButtonElement>('[data-step="1"]');
  const next = q<HTMLButtonElement>('[data-step="-1"]');
  const said = q<HTMLElement>('.mar-rep-said');

  let spec: ReportSpec = DEFAULT_SPEC;
  /** Lists the user opened past the cap. */
  const all = new Set<ListId>();
  let report: Report | null = null;
  let saidTimer: ReturnType<typeof setTimeout> | null = null;

  const build = (): Report => {
    const now = o.now();
    return buildReport(spec, {
      sessions: o.store.sessions.values(),
      gates: o.store.gates.values(),
      requests: o.store.requests,
      routes: o.store.chat?.routes,
      terminal: o.store.bridge?.terminal,
      now,
      tzMin: o.tzMin(now),
      weekDays: ADMIN.sessions.weekDays,
      projectName: (id) => projects().find((p) => p.id === id)?.name ?? id,
    });
  };

  const disc = (t: FleetIsland): string =>
    `<i class="mar-asrow-disc" style="--acc:${o.accents[t]}"></i>`;

  const tiles = (r: Report, technical: boolean): string =>
    `<dl class="mar-rep-tiles">${reportTiles(r)
      .filter((t) => TECHNICAL.has(t.id) === technical)
      .map((t) => {
        const arrow = t.dir ? (t.dir > 0 ? '▲ ' : '▼ ') : '';
        const note = t.note ? `<dd class="mar-rep-was">${esc(t.note)}</dd>` : '';
        const was = t.was ? `<dd class="mar-rep-was">${esc(`${arrow}${t.was}`)}</dd>` : '';
        return `<div class="mar-rep-tile" data-tile="${t.id}"><dt>${esc(R.tiles[t.id])}</dt><dd>${esc(t.value)}</dd>${note}${was}</div>`;
      })
      .join('')}</dl>`;

  const chart = (r: Report): string => {
    const max = Math.max(...r.days.map((d) => d.totals.workMs));
    const bar = (d: ReportDay): string => {
      const shown = r.spec.kind === 'day' && d.back === r.spec.back;
      const label = R.chart.aria(d.label, workText(d.totals.workMs), d.done + d.failed, d.part);
      return `<button class="mar-rep-day${d.part ? ' mar-rep-part' : ''}" type="button" data-day="${d.back}" data-k="day:${d.back}" aria-pressed="${shown}" aria-label="${esc(label)}" title="${esc(label)}"><em>${d.totals.sessions ? esc(workText(d.totals.workMs)) : ''}</em><span class="mar-rep-col"><i style="height:${share(d.totals.workMs, max)}"></i></span><b>${esc(d.label)}</b><small>${esc(d.totals.sessions ? R.chart.meta(d.done + d.failed) : R.chart.metaNone)}</small></button>`;
    };
    return `<section class="mar-rep-card mar-rep-wide"><h3>${esc(R.chart.title)}</h3><div class="mar-rep-days">${r.days.map(bar).join('')}</div>${r.days.some((d) => d.part) ? `<p class="mar-rep-hint">${esc(R.chart.partNote)}</p>` : ''}</section>`;
  };

  const islandTable = (r: Report): string => {
    if (!r.islands.length) return '';
    const c = R.islands.cols;
    const max = Math.max(...r.islands.map((x) => x.totals.workMs));
    return `<section class="mar-rep-card mar-rep-wide"><h3>${esc(R.islands.title)}</h3><p class="mar-rep-hint">${esc(R.islands.hint)}</p><table class="mar-rep-table mar-rep-isles"><thead><tr>${[c.name, c.work, c.done, c.open, c.failed, c.cost].map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${r.islands
      .map(
        (x) =>
          `<tr><th scope="row"><button class="mar-rep-link" type="button" data-isle="${x.island}" data-k="isle:${x.island}">${disc(x.island)}<span>${esc(THEMES[x.island].displayName)}</span></button></th><td>${esc(workText(x.totals.workMs))}<span class="mar-rep-meter" aria-hidden="true"><i style="width:${share(x.totals.workMs, max)};background:${o.accents[x.island]}"></i></span></td><td>${x.done}</td><td>${x.open}</td><td>${x.failed}</td><td>${esc(costText(x.totals))}</td></tr>`,
      )
      .join('')}</tbody></table></section>`;
  };

  const row = (r: Report, list: string, x: ReportItem, sub: string, meter = ''): string =>
    `<li><button class="mar-rep-row" type="button" data-sid="${esc(x.id)}" data-k="${list}:${esc(x.id)}">${chartGlyph(x)}<span class="mar-rep-main"><b>${x.terminal ? `${terminalMark(11)} ` : ''}${esc(x.title)}${x.scheduled ? ` <span class="mar-atag mar-sch-tag" title="${esc(SCHEDULE.tagHint)}">${esc(SCHEDULE.tag)}</span>` : ''}</b>${sub}${meter}</span><span class="mar-rep-side">${r.spec.island ? '' : `<span>${disc(x.island)} ${esc(THEMES[x.island].displayName)}</span>`}<span>${esc(workText(x.ms))}</span></span></button></li>`;

  const listCard = (r: Report, id: ListId): string => {
    const items = r.items[id];
    const shown = all.has(id) ? items : items.slice(0, R.listCap);
    const sub = (x: ReportItem): string => {
      if (id === 'done')
        return x.summary
          ? `<span class="mar-rep-sum">${esc(x.summary)}</span>`
          : `<span class="mar-rep-sum mar-rep-nosum">${esc(x.terminal ? R.terminal : R.noSummary)}</span>`;
      const state = `${stateText(x.state)}${x.reason ? `: ${x.reason}` : ''}`;
      return `<span class="mar-rep-sum">${esc(state)}</span>`;
    };
    const rest = items.length - R.listCap;
    const more =
      rest > 0
        ? `<button class="mar-rep-link mar-rep-more" type="button" data-more="${id}" data-k="more:${id}" aria-expanded="${all.has(id)}">${esc(all.has(id) ? R.less : R.more(rest))}</button>`
        : '';
    const idle =
      id === 'open' && r.idle ? `<p class="mar-rep-hint">${esc(R.idle(r.idle))}</p>` : '';
    return `<section class="mar-rep-card"><h3>${esc(R.lists[id])} <em>${items.length}</em></h3>${items.length ? `<ul>${shown.map((x) => row(r, id, x, sub(x))).join('')}</ul>${more}` : `<p class="mar-rep-hint">${esc(R.none[id])}</p>`}${idle}</section>`;
  };

  const longest = (r: Report): string => {
    const max = r.longest[0]?.ms ?? 0;
    return `<section class="mar-rep-card"><h3>${esc(R.lists.longest)}</h3><ul>${r.longest
      .map((x) =>
        row(
          r,
          'long',
          x,
          '',
          `<span class="mar-rep-meter" aria-hidden="true"><i style="width:${share(x.ms, max)};background:${o.accents[x.island]}"></i></span>`,
        ),
      )
      .join('')}</ul></section>`;
  };

  const projectCard = (r: Report): string => {
    const max = Math.max(0, ...r.projects.map((p) => p.totals.workMs));
    return `<section class="mar-rep-card"><h3>${esc(R.lists.projects)}</h3><table class="mar-rep-table mar-rep-projects"><thead><tr>${R.md.projectCols.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${r.projects
      .map(
        (p) =>
          `<tr><th scope="row">${esc(p.name)}</th><td>${esc(workText(p.totals.workMs))}<span class="mar-rep-meter" aria-hidden="true"><i style="width:${share(p.totals.workMs, max)}"></i></span></td><td>${p.totals.sessions}</td><td>${esc(costText(p.totals))}</td></tr>`,
      )
      .join('')}</tbody></table></section>`;
  };

  const view = (r: Report): string => {
    const days = `<div class="mar-rep-grid">${chart(r)}</div>`;
    // the chart stays: it is the way to a day that has something
    if (reportEmpty(r)) return `<p class="mar-rep-empty">${esc(R.empty)}</p>${days}`;
    return `${tiles(r, false)}<div class="mar-rep-grid"><div>${listCard(r, 'done')}</div><div>${listCard(r, 'failed')}${listCard(r, 'open')}</div></div>${days}`;
  };
  const technical = (r: Report): string => {
    const notes = reportNotes(r);
    const foot = notes.length ? `<p class="mar-rep-notes">${esc(notes.join(' '))}</p>` : '';
    return reportEmpty(r)
      ? foot
      : `${tiles(r, true)}<div class="mar-rep-grid">${longest(r)}${projectCard(r)}${islandTable(r)}</div>${foot}`;
  };

  const render = (): void => {
    const r = (report = build());
    for (const b of el.querySelectorAll<HTMLElement>('[data-kind]'))
      b.setAttribute('aria-pressed', String(b.dataset.kind === spec.kind));
    if (periodEl.textContent !== r.label) periodEl.textContent = r.label;
    if (isle.value !== spec.island) isle.value = spec.island;
    // a disabled button drops the focus: aria-disabled keeps the keyboard where it is
    prev.setAttribute('aria-disabled', String(!r.older));
    next.setAttribute('aria-disabled', String(spec.back === 0));
    setHtml(body, view(r));
    const more = technical(r);
    fold.hidden = !more;
    setHtml(rest, more);
  };

  const say = (text: string): void => {
    said.textContent = text;
    if (saidTimer) clearTimeout(saidTimer);
    saidTimer = setTimeout(() => {
      saidTimer = null;
      said.textContent = '';
    }, R.noticeMs);
  };
  const copy = (): void => {
    const text = reportMarkdown(build());
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
    done.then(
      () => say(R.copied),
      () => say(R.copyFailed),
    );
  };
  const save = (): void => {
    const r = build();
    const url = URL.createObjectURL(
      new Blob([reportMarkdown(r)], { type: 'text/markdown;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = reportFileName(r, o.tzMin(o.now()));
    a.click();
    // the click has taken the blob; revoked on the next task for browsers that read it late
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const change = (patch: Partial<ReportSpec>): void => {
    spec = { ...spec, ...patch };
    all.clear();
    el.scrollTop = 0;
    render();
  };
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    if (d.sid) return o.openSession(d.sid);
    if (d.kind) {
      if (d.kind !== spec.kind) change({ kind: d.kind as ReportKind, back: 0 });
    } else if (d.step) {
      if (b.getAttribute('aria-disabled') !== 'true')
        change({ back: Math.max(0, spec.back + Number(d.step)) });
    } else if (d.day !== undefined) change({ kind: 'day', back: Number(d.day) });
    else if (d.isle) change({ island: d.isle as FleetIsland });
    else if (d.more) {
      const id = d.more as ListId;
      if (!all.delete(id)) all.add(id);
      if (report) render();
    } else if (d.act === 'copy') copy();
    else if (d.act === 'save') save();
  };
  const onIsle = (): void => change({ island: isle.value as ReportSpec['island'] });

  el.addEventListener('click', onClick);
  isle.addEventListener('change', onIsle);
  return {
    el,
    title: () =>
      R.title[
        spec.kind === 'week'
          ? 'week'
          : spec.back === 0
            ? 'today'
            : spec.back === 1
              ? 'yesterday'
              : 'day'
      ],
    render,
    show(arg) {
      const next = parseReportSpec(arg);
      if (!next) return;
      spec = next;
      all.clear();
      fold.open = false;
      el.scrollTop = 0;
    },
    dispose() {
      if (saidTimer) clearTimeout(saidTimer);
      el.removeEventListener('click', onClick);
      isle.removeEventListener('change', onIsle);
      el.remove();
    },
  };
}
