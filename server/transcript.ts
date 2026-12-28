/**
 * Claude Code transcript reducer (TASK-730, pure: no fs, no clock).
 *
 * PRIVACY. Transcripts hold the user's conversations, file contents and account fields. This file
 * is the only place a transcript line is looked at, and it is an allowlist built from nothing:
 * `reduceTranscriptLine` copies single named values into `TranscriptState`, each through a shape
 * check, and `server/terminal.ts` builds the wire `FleetSession` from that state field by field.
 * No message text, tool input / output, raw line or parse error is stored, returned or thrown.
 *
 * One exception (TASK-763): `reduceAskLine` and `askOfState` read, for one job the user opened, what it
 * asks (the questions and options of `AskUserQuestion`, the `plan` of `ExitPlanMode`) or the last text
 * it wrote. That state lives as long as the request; what comes out is scrubbed line by line and cut.
 *
 * The format is not a public API: anything unknown or malformed is skipped.
 */
import { createHash } from 'node:crypto';
import { TERMINAL } from '../src/content/terminal.ts';
import type { TerminalAsk, TerminalQuestion } from '../src/fleet/protocol.ts';

export interface TranscriptState {
  /** `cli`, `claude-desktop`, `sdk-cli`… (who drives the session). */
  entrypoint?: string;
  /** First working directory seen. Never leaves the bridge: only its last segment does. */
  cwd?: string;
  startedAt?: number;
  /** Time of the last conversation (user / assistant / system) line. */
  lastAt?: number;
  /** Title candidates, already scrubbed (undefined = none, or dropped by the scrub). */
  customTitle?: string;
  aiTitle?: string;
  agentName?: string;
  /** The assistant ended its turn (or was interrupted): the next move is the user's. */
  turnOver: boolean;
  /** A session-end record (`cost-state`) follows the last conversation line. */
  closed: boolean;
  /** Tool calls without a result yet: tool_use id → tool name. */
  pending: Map<string, string>;
  lastTool?: string;
  /** Assistant messages counted in the bytes read (a lower bound for a tail-read file). */
  turns: number;
  lastMessageId?: string;
}

export const newTranscriptState = (): TranscriptState => ({
  turnOver: false,
  closed: false,
  pending: new Map(),
  turns: 0,
});

/** Tools that stop the session until the user answers. */
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
export const isAsking = (st: TranscriptState): boolean =>
  [...st.pending.values()].some((t) => ASKING_TOOLS.has(t));

const PENDING_CAP = 64;
const END_REASONS = new Set(['end_turn', 'stop_sequence', 'refusal', 'max_tokens']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/* ---------------------------------------------------------------- scrub */

const SECRET_PATTERNS: readonly RegExp[] = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // e-mail
  /\b[a-z][a-z0-9+.-]*:\/\//i, // URL (may carry credentials or a private host)
  /\b(sk|pk|rk)[-_](live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{8,}/i,
  /\b(gh[pousr]|github_pat|glpat|npm|xox[abprs]|sbp|whsec|re)[-_][A-Za-z0-9_-]{10,}/i,
  /\b(AKIA|ASIA|AIza)[A-Za-z0-9_-]{12,}/,
  /\beyJ[A-Za-z0-9_-]{8,}/, // JWT
  /\bbearer\s+\S{8,}/i,
  /(password|passwd|pwd|parola|şifre|sifre|token|secret|credential|api[-_ ]?key)s?\s*[:=]\s*\S/i,
  /(password|passwd|parola|şifre|sifre|token|secret|credential|api[-_ ]?key)s?\s+(is\s+)?\S*\d\S*/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, // UUID (session, account)
  /\b[0-9a-f]{24,}\b/i,
  /(?=[A-Za-z0-9+_=-]*\d)(?=[A-Za-z0-9+_=-]*[a-z])(?=[A-Za-z0-9+_=-]*[A-Z])[A-Za-z0-9+_=-]{20,}/,
  /\b\d{1,3}(\.\d{1,3}){3}\b/, // IP address
  /\+?\d[\d ()-]{8,}\d/, // phone, card, account number
  /\b[A-Z]{2}\d{2}[A-Z0-9 ]{11,}/, // IBAN
  /(^|[\s"'`(=:])(~\/|\/(Users|home|private|var|etc|tmp|Volumes|opt)\/|[A-Za-z]:\\)/, // paths
];

/**
 * A short label safe to publish, or undefined. A match drops the WHOLE string (a partial redaction
 * can leave half a secret). `banned` = lower-case words that must not appear (the OS user name).
 * Pattern based: a secret written as ordinary words passes.
 */
export function scrubLabel(
  raw: unknown,
  banned: readonly string[] = [],
  max: number = TERMINAL.titleMax,
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  // bounded before matching; control and direction characters removed
  const s = raw
    .slice(0, 400)
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return undefined;
  if (SECRET_PATTERNS.some((re) => re.test(s))) return undefined;
  const low = s.toLowerCase();
  if (banned.some((w) => w.length >= 3 && low.includes(w))) return undefined;
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * A tool name, or undefined. An MCP tool keeps only its last segment (the server name can name a
 * product or a customer).
 */
export function safeToolName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = raw.startsWith('mcp__') ? (raw.split('__').pop() ?? '') : raw;
  return /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(name) ? scrubLabel(name) : undefined;
}

/** An agent type (`engine`, `Explore`, `plugin:name`), or undefined. */
export function safeAgentType(raw: unknown, banned: readonly string[] = []): string | undefined {
  if (typeof raw !== 'string' || !/^[A-Za-z][A-Za-z0-9 _.:-]{0,47}$/.test(raw)) return undefined;
  return scrubLabel(raw, banned);
}

/* ---------------------------------------------------------------- reducer */

function parseTime(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > 0 ? t : undefined;
}

function contentBlocks(o: Obj): { message: Obj; blocks: Obj[]; text?: string } | undefined {
  const message = isObj(o.message) ? o.message : undefined;
  if (!message) return undefined;
  const c = message.content;
  return typeof c === 'string'
    ? { message, blocks: [], text: c }
    : { message, blocks: Array.isArray(c) ? c.filter(isObj) : [] };
}

/** Compared, never stored: Claude Code's own marker for Esc / Ctrl-C. */
const INTERRUPTED = '[Request interrupted';

function assistantLine(st: TranscriptState, o: Obj): void {
  const c = contentBlocks(o);
  if (!c) return;
  const id = str(c.message.id);
  if (!id || id !== st.lastMessageId) st.turns++;
  st.lastMessageId = id;
  for (const b of c.blocks) {
    if (b.type !== 'tool_use') continue;
    const name = safeToolName(b.name);
    const callId = str(b.id);
    if (!name || !callId) continue;
    st.lastTool = name;
    st.pending.set(callId, name);
    if (st.pending.size > PENDING_CAP) st.pending.delete(st.pending.keys().next().value as string);
  }
  st.turnOver = END_REASONS.has(c.message.stop_reason as string);
  if (st.turnOver) st.pending.clear();
}

function userLine(st: TranscriptState, o: Obj): boolean {
  const c = contentBlocks(o);
  if (!c) return false;
  const results = c.blocks.filter((b) => b.type === 'tool_result');
  for (const b of results) st.pending.delete(str(b.tool_use_id) ?? '');
  const head = c.text ?? str(c.blocks.find((b) => b.type === 'text')?.text) ?? '';
  if (head.startsWith(INTERRUPTED)) {
    st.turnOver = true;
    st.pending.clear();
    return true;
  }
  // injected context (`isMeta`) and the output of local slash commands start no turn
  if (o.isMeta === true || head.startsWith('<local-command') || head.startsWith('<command-name>'))
    return false;
  st.turnOver = false;
  if (!results.length) st.pending.clear(); // a new prompt: earlier calls will get no result
  return true;
}

function systemLine(st: TranscriptState, o: Obj): void {
  if (o.subtype === 'turn_duration' || o.subtype === 'stop_hook_summary') {
    st.turnOver = true;
    st.pending.clear();
  }
}

function conversationLine(st: TranscriptState, o: Obj): void {
  const at = parseTime(o.timestamp);
  let counts = true;
  if (o.type === 'assistant') assistantLine(st, o);
  else if (o.type === 'user') counts = userLine(st, o);
  else systemLine(st, o);
  if (at === undefined) return;
  st.startedAt = st.startedAt === undefined ? at : Math.min(st.startedAt, at);
  // system records trail a session (away summary, scheduled task): they are not activity
  if (counts && o.type !== 'system') {
    st.lastAt = Math.max(st.lastAt ?? 0, at);
    st.closed = false;
  }
}

/** Fold one raw jsonl line into the state. Never throws; never keeps the line. */
export function reduceTranscriptLine(
  st: TranscriptState,
  line: string,
  banned: readonly string[] = [],
): void {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (!isObj(o)) return;
  st.entrypoint ??= str(o.entrypoint)?.slice(0, 32);
  st.cwd ??= str(o.cwd);
  switch (o.type) {
    case 'user':
    case 'assistant':
    case 'system':
      conversationLine(st, o);
      break;
    case 'custom-title':
      st.customTitle = scrubLabel(o.customTitle, banned);
      break;
    case 'ai-title':
      st.aiTitle = scrubLabel(o.aiTitle, banned);
      break;
    case 'agent-name':
      st.agentName = scrubLabel(o.agentName, banned);
      break;
    case 'cost-state':
      st.closed = true;
      st.pending.clear();
      break;
    default:
      break;
  }
}

/** The three fields read from a subagent's `<id>.meta.json`. */
export interface AgentMeta {
  agentType?: string;
  /** The parent's short task description, scrubbed. */
  description?: string;
  finished: boolean;
}

export function parseAgentMeta(text: string, banned: readonly string[] = []): AgentMeta {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return { finished: false };
  }
  if (!isObj(o)) return { finished: false };
  return {
    agentType: safeAgentType(o.agentType, banned),
    description: scrubLabel(o.description, banned),
    finished: o.finished === true,
  };
}

/* ---------------------------------------------------------------- what an opened job asks (TASK-763) */

/** Raw text: never stored outside one request, never sent. */
export interface AskState {
  /** The question or plan without an answer yet. */
  open?: { id: string; tool: string; input: Obj };
  /** Text blocks of the last assistant message that had any. */
  said: string[];
  saidId?: string;
}
export const newAskState = (): AskState => ({ said: [] });

/** Fold one raw line of the main thread into the state. Never throws. */
export function reduceAskLine(st: AskState, line: string): void {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (!isObj(o) || o.isSidechain === true) return;
  const c = o.type === 'assistant' || o.type === 'user' ? contentBlocks(o) : undefined;
  if (!c) return;
  if (o.type === 'assistant') {
    const id = str(c.message.id);
    for (const b of c.blocks) {
      const text = b.type === 'text' ? str(b.text) : undefined;
      if (text?.trim()) {
        if (!id || id !== st.saidId) st.said = [];
        st.saidId = id;
        st.said.push(text);
      }
      const call = b.type === 'tool_use' ? str(b.id) : undefined;
      if (call && ASKING_TOOLS.has(b.name as string))
        st.open = { id: call, tool: b.name as string, input: isObj(b.input) ? b.input : {} };
    }
    return;
  }
  const results = c.blocks.filter((b) => b.type === 'tool_result');
  if (results.length) {
    if (results.some((b) => b.tool_use_id === st.open?.id)) st.open = undefined;
    return;
  }
  const head = c.text ?? str(c.blocks.find((b) => b.type === 'text')?.text) ?? '';
  if (head.startsWith(INTERRUPTED)) st.open = undefined;
  else if (!(o.isMeta === true || /^<(local-command|command-name>)/.test(head)))
    Object.assign(st, newAskState(), { open: undefined, saidId: undefined }); // a new prompt
}

const PEM = /-----(BEGIN|END) [A-Z ]+-----/;
const DATE = /\b\d{4}-\d{2}-\d{2}\b/g;

/**
 * Text of several lines, safe to show. As with a title a match drops the whole line, and a pair of lines
 * that only matches together ("password:" and the next one) goes as a pair. `cwd`: the job's own
 * directory, which its paths are shown relative to.
 */
export function scrubText(
  raw: unknown,
  max: number,
  banned: readonly string[] = [],
  cwd = '',
): { text: string; hidden: boolean; cut: boolean } {
  if (typeof raw !== 'string') return { text: '', hidden: false, cut: false };
  // bounded before matching; a last line cut in the middle could show half a secret
  const limit = max * 2;
  let s = raw.slice(0, limit);
  if (raw.length > limit && s.includes('\n')) s = s.slice(0, s.lastIndexOf('\n'));
  if (cwd.length > 1) s = s.replaceAll(`${cwd}/`, '');
  const lines = s
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .split('\n')
    .map((l) =>
      l
        .replace(/\t/g, '  ')
        .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
        .trimEnd(),
    );
  const bad = (l: string): boolean => {
    const low = l.toLowerCase();
    // a date is no phone number
    const t = l.replace(DATE, 'x');
    return (
      SECRET_PATTERNS.some((re) => re.test(t)) ||
      banned.some((w) => w.length >= 3 && low.includes(w))
    );
  };
  let key = false;
  const drop = lines.map((l) => {
    const edge = PEM.exec(l);
    if (edge) key = edge[1] === 'BEGIN';
    return key || !!edge || bad(l);
  });
  const alone = [...drop];
  let last = -1; // the last line with text: a blank one between them hides nothing
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    if (last >= 0 && !alone[last] && !alone[i] && bad(`${lines[last]} ${l.trim()}`))
      drop.fill(true, last, i + 1);
    last = i;
  });
  const text = lines
    .filter((_, i) => !drop[i])
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const long = text.length > max;
  return {
    text: long ? `${text.slice(0, max - 1).trimEnd()}…` : text,
    hidden: drop.includes(true),
    cut: long || raw.length > limit,
  };
}

/** What the state asks, field by field, ready for the wire. */
export function askOfState(
  st: AskState,
  banned: readonly string[] = [],
  cwd = '',
): Omit<TerminalAsk, 'sessionId' | 'why' | 'copy'> {
  const A = TERMINAL.ask;
  let hidden = false;
  let cut = false;
  const take = (raw: unknown, max: number): string => {
    const t = scrubText(raw, max, banned, cwd);
    hidden ||= t.hidden;
    cut ||= t.cut;
    return t.text;
  };
  const line = (raw: unknown, max: number): string => take(raw, max).replace(/\s+/g, ' ');
  const { open } = st;
  const stamp = createHash('sha256')
    .update(JSON.stringify(open ?? [st.saidId, st.said]))
    .digest('hex')
    .slice(0, 16);
  let out: Pick<TerminalAsk, 'kind' | 'questions' | 'text'>;
  if (open?.tool === 'AskUserQuestion') {
    const all = Array.isArray(open.input.questions) ? open.input.questions.filter(isObj) : [];
    cut ||= all.length > A.questions;
    const questions = all.slice(0, A.questions).map((q): TerminalQuestion => {
      const options = Array.isArray(q.options) ? q.options.filter(isObj) : [];
      cut ||= options.length > A.options;
      return {
        text: take(q.question, A.question),
        options: options.slice(0, A.options).flatMap((x) => {
          const label = line(x.label, A.label);
          const about = line(x.description, A.about);
          return label ? [{ label, ...(about ? { about } : {}) }] : [];
        }),
        ...(q.multiSelect === true ? { many: true as const } : {}),
      };
    });
    out = { kind: 'question', questions };
  } else {
    const text = open ? take(open.input.plan, A.plan) : take(st.said.join('\n\n'), A.said);
    out = { kind: open ? 'plan' : 'said', ...(text ? { text } : {}) };
  }
  return {
    stamp,
    ...out,
    ...(hidden ? { hidden: true as const } : {}),
    ...(cut ? { cut: true as const } : {}),
  };
}
