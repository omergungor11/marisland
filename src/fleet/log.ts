/**
 * A session's lines as a readable log (TASK-721): pure, no DOM. Lines become blocks (a prompt, an
 * answer, a run of tool calls, the end of a turn, an error); a call and its result are one entry; a
 * long run folds. `ui/session-log.ts` draws the blocks, keyed by their first line.
 */
import { SESSION_VIEW as V } from '../content/session-view.ts';
import type { FleetStore } from './client.ts';
import type { FleetLine } from './protocol.ts';
import { isTerminal } from './state.ts';

export interface ToolCall {
  seq: number;
  tool: string;
  text: string;
  /** First line of the result; null while it runs. */
  result: string | null;
  fail: boolean;
}

export type LogBlock =
  | { kind: 'note' | 'prompt' | 'say' | 'end' | 'err'; key: number; last: number; line: FleetLine }
  | { kind: 'tools'; key: number; last: number; calls: ToolCall[] };

export type ToolsBlock = Extract<LogBlock, { kind: 'tools' }>;

const ERROR = /^error: ?/;

/** `tool_use` "Bash pnpm test" → ["Bash", "pnpm test"]. */
export function splitTool(l: Pick<FleetLine, 'text' | 'tool'>): [string, string] {
  const tool = l.tool ?? l.text.split(' ')[0];
  return [tool, l.text.startsWith(tool) ? l.text.slice(tool.length).trimStart() : l.text];
}

export function logBlocks(lines: readonly FleetLine[]): LogBlock[] {
  const out: LogBlock[] = [];
  let run: ToolsBlock | null = null;
  const push = (l: FleetLine, c: ToolCall): void => {
    if (!run) out.push((run = { kind: 'tools', key: l.seq, last: l.seq, calls: [] }));
    run.calls.push(c);
    run.last = l.seq;
  };
  for (const l of lines) {
    if (l.kind === 'tool_use') {
      const [tool, text] = splitTool(l);
      push(l, { seq: l.seq, tool, text, result: null, fail: false });
      continue;
    }
    if (l.kind === 'tool_result') {
      const fail = ERROR.test(l.text);
      const text = l.text.replace(ERROR, '').split('\n')[0];
      // calls of one message run side by side: the first open one of that tool gets the result
      const open: ToolCall[] = ((run as ToolsBlock | null)?.calls ?? []).filter(
        (c) => c.result === null,
      );
      const call = open.find((c) => c.tool === l.tool) ?? (l.tool ? undefined : open[0]);
      if (call && run) {
        call.result = text;
        call.fail = fail;
        (run as ToolsBlock).last = l.seq;
      } else push(l, { seq: l.seq, tool: l.tool ?? '', text: '', result: text, fail });
      continue;
    }
    run = null;
    const kind = (
      { system: 'note', user: 'prompt', assistant: 'say', result: 'end', stderr: 'err' } as const
    )[l.kind];
    if (kind) out.push({ kind, key: l.seq, last: l.seq, line: said(l) });
  }
  return out;
}

/** A run's first line is the bridge's English ("init · opus · 18 tools · …"). */
function said(l: FleetLine): FleetLine {
  if (l.kind !== 'system') return l;
  const text = l.text.replace(
    /^init · (.*?) · (\d+) tools\b/,
    (_, model: string, n: string) => `${V.log.init} · ${model} · ${V.log.toolCount(n)}`,
  );
  return text === l.text ? l : { ...l, text };
}

export interface RunView {
  /** The run has a "Göster / Gizle" head. */
  foldable: boolean;
  open: boolean;
  shown: ToolCall[];
  hidden: number;
}

/**
 * Which calls of a run show. A short run shows whole. A long one folds to its head and its failed
 * calls; the run in progress (`current`) also keeps its last ones. `open`: what the user chose.
 */
export function runView(calls: readonly ToolCall[], current: boolean, open?: boolean): RunView {
  if (calls.length <= V.foldAfter)
    return { foldable: false, open: true, shown: [...calls], hidden: 0 };
  if (open) return { foldable: true, open: true, shown: [...calls], hidden: 0 };
  const from = current ? calls.length - V.tail : calls.length;
  const shown = calls.filter((c, i) => i >= from || c.fail);
  return { foldable: true, open: false, shown, hidden: calls.length - shown.length };
}

/** "Read ×3, Bash ×2, Edit" (most used first). */
export function runSummary(calls: readonly ToolCall[]): string {
  const n = new Map<string, number>();
  for (const c of calls) if (c.tool) n.set(c.tool, (n.get(c.tool) ?? 0) + 1);
  return [...n]
    .sort((a, b) => b[1] - a[1])
    .map(([t, k]) => (k > 1 ? `${t} ×${k}` : t))
    .join(', ');
}

/** The end of a long path ("…/src/ui/desk.ts"); other text unchanged. */
export function shortPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return /\s/.test(path) || parts.length <= V.pathTail
    ? path
    : `…/${parts.slice(-V.pathTail).join('/')}`;
}

/** Call text for the row: a file tool shows the end of its path. */
export const callText = (c: Pick<ToolCall, 'tool' | 'text'>): string =>
  V.fileTools.includes(c.tool) ? shortPath(c.text) : c.text;

/** A prompt long enough to be clamped. */
export const isLong = (text: string): boolean =>
  text.length > V.promptMax || text.split('\n').length > V.promptLines;

/** Files the lines say were written, latest first, each once; a failed write does not count. */
export function filesWritten(blocks: readonly LogBlock[]): string[] {
  const seen = new Set<string>();
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b.kind !== 'tools') continue;
    for (let k = b.calls.length - 1; k >= 0; k--) {
      const c = b.calls[k];
      if (c.text && !c.fail && V.writes.includes(c.tool)) seen.add(c.text);
    }
  }
  return [...seen];
}

/** Markdown marks off, one line. */
const plain = (text: string): string =>
  text
    .replace(/^\s*(#{1,6}|>|[-*])\s+/gm, '')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const clip = (text: string): string =>
  text.length <= V.nowMax ? text : `${text.slice(0, V.nowMax - 1).trimEnd()}…`;

/** What the last answer says: its "Özet" section when it has one, else its start. */
export function lastAnswer(blocks: readonly LogBlock[]): string {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b.kind !== 'say') continue;
    const m = V.summaryHead.exec(b.line.text);
    const body = m ? b.line.text.slice(m.index + m[0].length).split(/\n#{1,3}\s/)[0] : b.line.text;
    return clip(plain(body));
  }
  return '';
}

/**
 * Where a replay has to start (`tail.from`) so that the newest `V.tailLines` lines are here; null
 * when they are. The bridge answers with at most 2000 lines from there on.
 */
export function tailFrom(
  lines: readonly Pick<FleetLine, 'seq'>[],
  lastSeq: number | undefined,
): number | null {
  const end = Math.max(lastSeq ?? -1, lines.length ? lines[lines.length - 1].seq : -1);
  if (end < 0) return 0; // unknown: ask, an empty answer costs nothing
  const start = Math.max(0, end - V.tailLines + 1);
  let want = start;
  for (const l of lines) {
    if (l.seq < want) continue;
    if (l.seq > want) return want;
    want++;
  }
  return want > end ? null : want;
}

/** Lines that came after `read` (the last one seen while following); a run of calls counts each. */
export function unreadCount(blocks: readonly LogBlock[], read: number): number {
  let n = 0;
  for (let i = blocks.length - 1; i >= 0 && blocks[i].last > read; i--) {
    const b = blocks[i];
    n += b.kind === 'tools' ? b.calls.filter((c) => c.seq > read).length : 1;
  }
  return n;
}

/** Ask for the lines this client lacks (the mock answers at once, the bridge with `lines`). */
export function askTail(
  store: Pick<FleetStore, 'sessions' | 'linesOf' | 'send'>,
  sessionId: string,
): void {
  const s = store.sessions.get(sessionId);
  if (!s || isTerminal(s)) return;
  const from = tailFrom(store.linesOf(sessionId), s.lastSeq);
  if (from !== null) store.send({ type: 'tail', sessionId, from });
}
