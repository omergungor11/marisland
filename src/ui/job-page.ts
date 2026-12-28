import { ADMIN, FLEET_DURATION, FLEET_TERM } from '../content/fleet.ts';
import { TODAY } from '../content/inbox.ts';
import { SCHEDULE } from '../content/schedule.ts';
import { JOBS as J, WORK_STATE } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import { summaryText, waitText, type Job, type JobStep, type JobWait } from '../fleet/jobs.ts';
import type { FleetSession } from '../fleet/protocol.ts';
import { reasonText } from '../fleet/reason.ts';
import { costText, turnsText, workText } from '../fleet/report.ts';
import { clipWords, tidyPaths } from '../fleet/report-text.ts';
import { formatDuration, glyphSvg, sessionSpan, syncKeyed, terminalMark } from '../fleet/rows.ts';
import { relTime } from '../fleet/sessions.ts';
import { longRunning } from '../fleet/stats.ts';
import { isTerminal, stateGlyph, whoOf } from '../fleet/state.ts';
import type { BoardContext } from './board-context.ts';
import { put, setHtml } from './dom.ts';
import { escHtml as esc } from './md.ts';

const F = ADMIN.sessions;
const ST = ADMIN.stats;
const LONG = { runMs: ST.longRunMs, openMs: ST.longOpenMs };

/** Pieces of a job that its card and its page both show. */
export function createJobBits(
  o: BoardContext,
  c: { projectName(id: string): string; pinned(id: string): boolean },
) {
  const glyph = (step: Pick<JobStep, 'state'>): string => {
    if (step.state === 'planned')
      return `<i class="mar-jglyph" aria-hidden="true">${glyphSvg('dashed', 11)}</i>`;
    const g = stateGlyph(step.state);
    return `<i class="mar-jglyph" aria-hidden="true" style="color:${g.color}">${g.svg}</i>`;
  };
  const stateWord = (step: Pick<JobStep, 'state'>): string =>
    step.state === 'planned' ? J.planned : WORK_STATE.label[step.state];
  const chip = (step: JobStep): string =>
    `<span class="mar-jchip" data-s="${step.state}" style="--acc:${o.accents[step.island]}" title="${esc(`${THEMES[step.island].displayName}: ${stateWord(step)}`)}">${glyph(step)}${esc(THEMES[step.island].displayName)}<span class="mar-jsr">, ${esc(stateWord(step))}</span></span>`;
  const chips = (job: Job): string => {
    const shown = job.steps.slice(0, J.chips);
    const rest = job.steps.length - shown.length;
    return `<span class="mar-jchips">${shown
      .map(chip)
      .join(
        `<span class="mar-jarrow" aria-hidden="true">${J.arrow}</span>`,
      )}${rest > 0 ? `<span class="mar-jchip">${esc(J.moreChips(rest))}</span>` : ''}</span>`;
  };
  const who = (job: Job): string => {
    const project = job.project ? c.projectName(job.project) : (job.projectName ?? '');
    const term = job.terminal
      ? `<span class="mar-jterm">${terminalMark(11)} ${esc(J.terminal)}</span>`
      : '';
    return project || term
      ? `<span class="mar-jwho">${project ? `<b>${esc(project)}</b>` : ''}${term}</span>`
      : '';
  };
  const tags = (job: Job, now: number): string => {
    const ran = job.steps
      .map((x) => (x.session ? longRunning(x.session, now, LONG) : null))
      .filter((ms): ms is number => ms !== null);
    const list = [
      c.pinned(job.id) ? `<span class="mar-atag mar-jtag-pin">${esc(J.pinnedTag)}</span>` : '',
      job.failed ? `<span class="mar-atag mar-jtag-fail">${esc(J.failedTag)}</span>` : '',
      job.stopped ? `<span class="mar-atag">${esc(J.stoppedTag)}</span>` : '',
      job.scheduled
        ? `<span class="mar-atag mar-sch-tag" title="${esc(SCHEDULE.tagHint)}">${esc(SCHEDULE.tag)}</span>`
        : '',
      ran.length
        ? `<span class="mar-atag mar-jtag-long" title="${esc(ST.longHint(formatDuration(Math.max(...ran))))}">${esc(ST.long)}</span>`
        : '',
    ].join('');
    return list ? `<span class="mar-jtags">${list}</span>` : '';
  };
  const worked = (job: Job): string => FLEET_DURATION.worked(workText(job.totals.workMs));
  return { chip, chips, stateWord, who, tags, worked };
}
export type JobBits = ReturnType<typeof createJobBits>;

/** One job (TASK-744): its facts, what it waits for, its actions, every step. */
export interface JobPage {
  el: HTMLElement;
  title: HTMLElement;
  /** Where the menu hangs. */
  acts: HTMLElement;
  /** Where the reply box stands. */
  reply: HTMLElement;
  draw(job: Job, now: number, tz: number): void;
  /** Another job comes: its steps are other nodes. */
  reset(): void;
}

export interface JobPageHooks {
  /** The button of a waiting item. */
  action(it: JobWait, job: Job): string;
  /** The one button of a job that waits for nothing ('' none). */
  main(job: Job): string;
  setMore(b: HTMLButtonElement, job: Job): void;
  /** Why the last command was not taken. */
  note(job: Job): string;
}

export function createJobPage(o: BoardContext, bits: JobBits, h: JobPageHooks): JobPage {
  const { chip, chips, stateWord, who, tags, worked } = bits;
  const jobEl = document.createElement('div');
  jobEl.className = 'mar-job';
  jobEl.hidden = true;
  jobEl.innerHTML = `
      <button class="mar-asf mar-job-back" type="button" data-act="back" aria-label="${esc(J.backLabel)}">‹ ${esc(J.back)}</button>
      <h3 class="mar-job-title" tabindex="-1"></h3>
      <div class="mar-job-head"></div>
      <div class="mar-job-waits"></div>
      <div class="mar-job-acts"><span></span><button class="mar-jmore" type="button" aria-haspopup="menu" aria-expanded="false">${esc(J.more)}</button></div>
      <div class="mar-job-reply"></div>
      <p class="mar-jnote" role="status"></p>
      <h4 class="mar-job-stepshead"></h4>
      <ol class="mar-job-steps"></ol>`;
  const q = <E extends HTMLElement>(sel: string): E => jobEl.querySelector(sel) as E;
  const jobTitle = q<HTMLElement>('.mar-job-title');
  const jobHead = q<HTMLElement>('.mar-job-head');
  const jobWaits = q<HTMLElement>('.mar-job-waits');
  const stepsHead = q<HTMLElement>('.mar-job-stepshead');
  const stepsEl = q<HTMLOListElement>('.mar-job-steps');
  const jobActs = q<HTMLElement>('.mar-job-acts');
  const jobMain = q<HTMLElement>('.mar-job-acts>span');
  const jobMore = q<HTMLButtonElement>('.mar-job-acts>.mar-jmore');
  const jobReply = q<HTMLElement>('.mar-job-reply');
  const jobNote = q<HTMLElement>('.mar-jnote');
  const stepNodes = new Map<string, HTMLLIElement>();
  let stepOrder: string[] = [];

  const stepFacts = (s: FleetSession, now: number): string =>
    [
      sessionSpan(s, now),
      ...(isTerminal(s) ? [] : [FLEET_TERM.turns(s.turns)]),
      ...(s.costUsd !== undefined ? [FLEET_TERM.cost(s.costUsd)] : []),
    ].join(' · ');
  const stepBody = (step: JobStep): string => {
    const s = step.session;
    if (!s) {
      const g = step.gate as NonNullable<JobStep['gate']>;
      return `<p class="mar-jtext">${esc(clipWords(tidyPaths(g.prompt), F.promptMax))}</p>`;
    }
    const report = s.report;
    const summary = summaryText(s);
    const term = isTerminal(s);
    const none = term
      ? J.terminalNoSummary
      : step.state === 'done' || step.state === 'error' || step.state === 'stopped'
        ? J.noSummary
        : '';
    const files = report?.files ?? [];
    return [
      // in words, as the row that led here; the raw text under it
      s.status === 'error'
        ? `<p class="mar-jreason">${esc(TODAY.cut(reasonText(s.reason)))}</p>${s.reason ? `<p class="mar-jquiet">${esc(tidyPaths(s.reason))}</p>` : ''}`
        : s.status === 'stopped'
          ? `<p class="mar-jreason">${esc(TODAY.stopped)}</p>`
          : '',
      summary
        ? `<p class="mar-jtext">${esc(summary)}</p>`
        : none
          ? `<p class="mar-jquiet">${esc(none)}</p>`
          : '',
      term && s.lastLine ? `<p class="mar-jquiet">${esc(J.lastTool(s.lastLine))}</p>` : '',
      files.length
        ? `<h5>${esc(J.stepFiles)}</h5><ul class="mar-jfiles">${files.map((f) => `<li>${esc(f)}</li>`).join('')}${report?.moreFiles ? `<li>${esc(J.moreFiles(report.moreFiles))}</li>` : ''}</ul>`
        : '',
      report?.next
        ? `<h5>${esc(J.stepNext)}</h5><p class="mar-jtext mar-jnext">${esc(tidyPaths(report.next))}</p>`
        : '',
      s.web?.opened.length
        ? `<h5>${esc(J.stepOpened)}</h5><ul class="mar-jfiles">${s.web.opened.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>`
        : '',
    ].join('');
  };
  const stepHtml = (step: JobStep, now: number): string => {
    const s = step.session;
    const facts = s ? stepFacts(s, now) : '';
    const head = `<div class="mar-jstep-head">${chip(step)}${s ? `<b>${esc(whoOf(s))}</b>` : ''}<span aria-hidden="true">${esc(stateWord(step))}</span>${facts ? `<span>${esc(facts)}</span>` : ''}</div>`;
    const title = s ? `<p class="mar-jstep-title">${esc(tidyPaths(s.title))}</p>` : '';
    const open = s
      ? `<div class="mar-jstep-acts"><button class="mar-asf" type="button" data-sid="${esc(s.id)}" data-k="open:${esc(s.id)}" aria-label="${esc(`${J.openSession}: ${s.title}`)}">${esc(J.openSession)}</button>${
          o.hasTerminal()
            ? `<button class="mar-asf" type="button" data-term="${esc(s.id)}" data-k="term:${esc(s.id)}" aria-label="${esc(`${J.act.term}: ${s.title}`)}">${esc(J.act.term)}</button>`
            : ''
        }</div>`
      : '';
    return `${head}${title}${stepBody(step)}${open}`;
  };
  const renderJob = (job: Job, now: number, tz: number): void => {
    if (jobTitle.textContent !== job.title) jobTitle.textContent = job.title;
    const facts = [
      relTime(job.startedAt, now, tz),
      worked(job),
      job.totals.costUsd === null ? '' : costText(job.totals),
      job.totals.sessions && !job.terminal ? J.turns(turnsText(job.totals)) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    setHtml(
      jobHead,
      `${who(job)}${tags(job, now)}<span class="mar-jmeta">${esc(facts)}</span>${chips(job)}`,
    );
    setHtml(
      jobWaits,
      job.waits.length
        ? `<h4>${esc(J.waitsHead)}</h4>${job.waits
            .map(
              (it) =>
                `<div class="mar-jwait"><p>${esc(waitText(it))}</p>${h.action(it, job)}</div>`,
            )
            .join('')}`
        : '',
    );
    // what waits has its button above
    setHtml(jobMain, job.waits.length ? '' : h.main(job));
    // "…" stands beside the job's actions: under a waiting box they are in that box
    const box = jobWaits.querySelector<HTMLElement>('.mar-jwait:last-child');
    if (box && jobActs.parentElement !== box) box.append(jobActs);
    else if (!box && jobActs.nextElementSibling !== jobReply) jobReply.before(jobActs);
    h.setMore(jobMore, job);
    put(jobNote, h.note(job));
    stepsHead.textContent = J.stepsHead(job.steps.length);
    stepOrder = syncKeyed(
      stepNodes,
      stepOrder,
      job.steps.map((x) => x.key),
      {
        make: () => document.createElement('li'),
        insert: (n, ref) => stepsEl.insertBefore(n, ref),
        drop: (n) => n.remove(),
      },
    );
    for (const step of job.steps) {
      const li = stepNodes.get(step.key) as HTMLLIElement;
      li.style.setProperty('--acc', o.accents[step.island]);
      li.style.setProperty('--depth', String(Math.min(step.depth, 3)));
      setHtml(li, stepHtml(step, now));
    }
  };

  return {
    el: jobEl,
    title: jobTitle,
    acts: jobActs,
    reply: jobReply,
    draw: renderJob,
    reset() {
      for (const n of stepNodes.values()) n.remove();
      stepNodes.clear();
      stepOrder = [];
    },
  };
}
