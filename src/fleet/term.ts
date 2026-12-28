/**
 * TASK-746: the terminal in the dock strip, the pure part. A session's blocks (`log.ts`, the same
 * reducer as the session view) become rows of one height, so that only the rows near the view have
 * to be in the DOM; which session is shown; what its prompt line offers.
 */
import { CONTINUE } from '../content/continue.ts';
import { DOCK_TERM as D } from '../content/dock-term.ts';
import { SESSION_VIEW as V, TERMINAL_VIEW as X, WORK_STATE as W } from '../content/session-view.ts';
import { THEMES } from '../content/themes.ts';
import type { FleetStore } from './client.ts';
import { routeOpen } from './job-actions.ts';
import { callText, type LogBlock } from './log.ts';
import { isLive, type FleetSession, type RouteRun } from './protocol.ts';
import { resultBar } from './rows.ts';
import { isTerminal, needsUser, workState } from './state.ts';

/** Escape sequences (CSI, OSC, the short ones), then the characters that move or hide text. */
/* eslint-disable no-control-regex */
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]*[0-~])/g;
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
/* eslint-enable no-control-regex */

/** Text of a session as it may stand on screen: no escape or control characters, tabs as spaces. */
export const cleanText = (text: string): string =>
  text.replace(/\r\n?/g, '\n').replace(ESCAPES, '').replace(/\t/g, '  ').replace(CONTROLS, '');

/** Cells a character takes in a monospace row: two for CJK and emoji. */
const cells = (code: number): number => (code >= 0x2e80 ? 2 : 1);

/** `text` as rows of at most `cols` cells, cut at a space where one is near the end. */
export function wrapText(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const chars = Array.from(para);
    let from = 0;
    do {
      let used = 0;
      let to = from;
      let space = -1;
      while (to < chars.length && used + cells(chars[to].codePointAt(0) as number) <= cols) {
        used += cells(chars[to].codePointAt(0) as number);
        if (chars[to] === ' ') space = to;
        to++;
      }
      let next = to;
      if (to < chars.length) {
        if (chars[to] === ' ') next = to + 1;
        else if (space > from + (to - from) / 2) {
          to = space;
          next = space + 1;
        }
      }
      // a character wider than the row still goes somewhere
      if (next === from) next = to = from + 1;
      out.push(chars.slice(from, to).join(''));
      from = next;
    } while (from < chars.length);
  }
  return out;
}

export type TermKind = keyof typeof D.mark;

export interface TermRow {
  /** Stable while the lines around it come and go. */
  id: string;
  /** Line it comes from. */
  seq: number;
  kind: TermKind;
  /** Gutter; '' on a wrapped row. */
  mark: string;
  text: string;
}

function rowsOf(seq: number, key: string, kind: TermKind, text: string, cols: number): TermRow[] {
  const clean = cleanText(text).replace(/\n{3,}/g, '\n\n');
  return wrapText(clean.replace(/^\n+|\s+$/g, ''), cols).map((t, i) => ({
    id: `${key}.${i}`,
    seq,
    kind,
    mark: i ? '' : D.mark[kind],
    text: t,
  }));
}

function blockRows(b: LogBlock, cols: number): TermRow[] {
  if (b.kind === 'tools')
    return b.calls.flatMap((c) => {
      const head = c.text
        ? rowsOf(c.seq, `${c.seq}c`, 'call', `${c.tool} ${callText(c)}`, cols)
        : [];
      if (c.result === null) return head;
      const kind = c.fail ? 'fail' : 'result';
      const text = c.fail ? `${D.failWord}: ${c.result}` : c.result;
      // a result without its call still says which tool it is from
      return [
        ...head,
        ...rowsOf(c.seq, `${c.seq}r`, kind, c.text ? text : `${c.tool} ${text}`, cols),
      ];
    });
  const { seq, text } = b.line;
  const key = `${seq}`;
  switch (b.kind) {
    case 'prompt':
      return rowsOf(seq, key, 'prompt', text, cols);
    case 'say':
      return rowsOf(seq, key, 'say', text, cols);
    case 'end':
      return rowsOf(
        seq,
        key,
        text.startsWith('done') ? 'end' : text.startsWith('error_max_turns') ? 'note' : 'endfail',
        resultBar(text),
        cols,
      );
    case 'err':
      return rowsOf(seq, key, 'err', `${D.failWord}: ${text}`, cols);
    default:
      return rowsOf(seq, key, 'note', text, cols);
  }
}

/** Rows of a block by its key; redone when the block grew, a result came or the width changed. */
export type RowCache = Map<number, { sig: string; rows: TermRow[] }>;

export function termRows(
  blocks: readonly LogBlock[],
  cols: number,
  cache: RowCache = new Map(),
): TermRow[] {
  const out: TermRow[] = [];
  const first = blocks[0]?.key ?? 0;
  if (first > 0) out.push(...rowsOf(-1, 'cut', 'note', V.log.cut(first), cols));
  const seen = new Set<number>();
  for (const b of blocks) {
    const open = b.kind === 'tools' ? b.calls.filter((c) => c.result === null).length : 0;
    const sig = `${b.last}|${open}|${cols}`;
    let hit = cache.get(b.key);
    if (hit?.sig !== sig) cache.set(b.key, (hit = { sig, rows: blockRows(b, cols) }));
    seen.add(b.key);
    for (const r of hit.rows) out.push(r);
  }
  for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
  return out;
}

/** A terminal session has no lines: what the panel knows about it, as rows. */
export function factRows(s: FleetSession, subs: readonly FleetSession[], cols: number): TermRow[] {
  const F = X.facts;
  const lines: [TermKind, string][] = [
    ['note', `${F.project}: ${s.projectName ?? X.noProject}`],
    ['note', `${F.agent}: ${s.parentId ? s.agent : X.main}`],
    ['note', `${W.head[workState(s, 0)]}`],
  ];
  if (s.lastLine) lines.push(['call', X.lastTool(s.lastLine)]);
  if (subs.length) {
    lines.push(['note', X.subs(subs.length)]);
    for (const x of subs)
      lines.push([
        'result',
        `${x.title} · ${x.agent} · ${THEMES[x.island].displayName} · ${W.label[workState(x, 0)]}`,
      ]);
  }
  return lines.flatMap(([kind, text], i) => rowsOf(i, `fact${i}`, kind, text, cols));
}

/** First and one past the last row to have in the DOM. */
export function windowOf(
  count: number,
  top: number,
  height: number,
  rowPx: number = D.rowPx,
  overscan = D.overscan,
): [number, number] {
  const to = Math.min(count, Math.max(0, Math.ceil((top + height) / rowPx) + overscan));
  const from = Math.max(0, Math.min(to, Math.floor(top / rowPx) - overscan));
  return [from, to];
}

/** Sessions that wait for the user's yes on a hand-off. */
export const gatedSessions = (store: Pick<FleetStore, 'gates'>): Set<string> =>
  new Set(
    [...store.gates.values()].filter((g) => g.status === 'pending').map((g) => g.fromSessionId),
  );

/** The live sessions for the strip's short list: what waits first, then the latest to move. */
export function liveList(
  sessions: Iterable<FleetSession>,
  /** Sessions with a hand-off that waits for the user's yes. */
  gated: ReadonlySet<string> = new Set(),
): FleetSession[] {
  const rank = (s: FleetSession): number =>
    needsUser(workState(s, gated.has(s.id) ? 1 : 0))
      ? 0
      : s.status === 'running'
        ? 1
        : s.status === 'waiting'
          ? 2
          : 3;
  return [...sessions]
    .filter(isLive)
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
}

/** The session the terminal opens by itself: the last one opened, else a live one, else the latest. */
export function termSession(
  sessions: ReadonlyMap<string, FleetSession>,
  last: string,
  gated?: ReadonlySet<string>,
): string {
  if (sessions.has(last)) return last;
  const live = liveList(sessions.values(), gated)[0];
  if (live) return live.id;
  let best: FleetSession | null = null;
  for (const s of sessions.values()) if (!best || s.updatedAt > best.updatedAt) best = s;
  return best?.id ?? '';
}

export interface PromptLine {
  /** A prompt can be typed here. */
  input: boolean;
  /** "Durdur" is offered. */
  stop: boolean;
  /** Why there is no prompt, or what it does ('' nothing to say). */
  why: string;
  /** A terminal job the panel can answer or go on with (TASK-763); the form is in the panel. */
  answer: boolean;
  /** Conversation of the route the session is a step of, while the route is not over. */
  chat: string;
}

/** What the strip offers for a session: nothing that the bridge would refuse (D-229). */
export function promptLine(s: FleetSession, run: RouteRun | undefined): PromptLine {
  const none = { input: false, stop: false, answer: false, chat: '' };
  if (isTerminal(s)) {
    if (s.parentId) return { ...none, why: D.why.sub };
    if (s.status === 'running') return { ...none, why: D.why.terminal };
    return { ...none, answer: true, why: s.continued ? CONTINUE.continued : D.why.answer };
  }
  if (run && routeOpen(run)) return { ...none, why: D.why.route, chat: run.chat };
  return { ...none, input: true, stop: isLive(s), why: s.web ? D.why.web : '' };
}

export type DockFace = 'timeline' | 'terminal';

export interface DockMark {
  face: DockFace;
  /** Last session opened ('' none). */
  session: string;
}

export function parseDockMark(text: string | null | undefined): DockMark {
  try {
    const o = JSON.parse(text ?? '') as Partial<Record<keyof DockMark, unknown>> | null;
    return {
      face: o?.face === 'terminal' ? 'terminal' : 'timeline',
      session: typeof o?.session === 'string' && o.session.length <= 200 ? o.session : '',
    };
  } catch {
    return { face: 'timeline', session: '' };
  }
}
