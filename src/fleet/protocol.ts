/**
 * Fleet protocol (Faz 4, D-141, `mar-plans/FLEET.md`): the wire types the bridge (`server/`) and
 * the browser (`src/fleet/client.ts`, `src/ui/desk.ts`) share. Pure types + tiny helpers,
 * no three.js, no DOM, no Node: both tsconfigs include it.
 *
 * Transport: `ws://localhost:5174/ws` carries `FleetEvent` (bridge → browser) and `FleetCommand`
 * (browser → bridge) as one JSON object per message. REST mirrors the read side
 * (`GET /api/sessions`, `GET /api/sessions/:id/lines?from=<seq>`) and `POST /api/start`.
 */
import type { ThemeId } from '../world/types.ts';

export const FLEET_PORT = 5174;
export const FLEET_WS_PATH = '/ws';
export const FLEET_PROTOCOL_VERSION = 1;
/**
 * TASK-752: the bridge makes a secret at every start and prints a link that has it in the fragment
 * (`#fleet=…`). A socket offers it as a second subprotocol beside `FLEET_WS_PROTOCOL`, a request sends it
 * as `Authorization: Bearer …`. A socket without it is closed with `FLEET_REFUSED` and gets no event.
 */
export const FLEET_KEY_HASH = 'fleet';
export const FLEET_WS_PROTOCOL = 'marisland';
export const FLEET_REFUSED = 4401;

/** Island = department. */
export type FleetIsland = ThemeId;

export type SessionStatus = 'queued' | 'running' | 'waiting' | 'done' | 'error' | 'stopped';

/** TASK-634: one `claude` run of a bridge session (the first prompt, then every resume). */
export interface FleetRun {
  from: number;
  /** Unset while the run goes on. */
  to?: number;
  /** From the run's `result`; unset when it never wrote one (stopped, died, still running). */
  costUsd?: number;
  turns?: number;
}

/**
 * TASK-744: what the last successful run's report says, cut to size by the bridge
 * (`fleet/report-text.ts`). Model output: show it as text, never as HTML.
 */
export interface FleetReport {
  /** Body of `## Özet`. */
  summary?: string;
  /** One line per item of `## Değişen dosyalar`. */
  files?: string[];
  /** Items past the cap. */
  moreFiles?: number;
  /** Body of `## HQ'ya öneri`. */
  next?: string;
}

export interface FleetSession {
  /** Claude Code session id (also the `fleet/runs/<id>.jsonl` name). */
  id: string;
  island: FleetIsland;
  /**
   * Department agent that runs it (`default` = the island's CLAUDE.md persona). Bridge sessions: an
   * agent file of the island, checked by the bridge at every run (TASK-734).
   */
  agent: string;
  /** Readable one-liner: the first 60 chars of the prompt, replaced by the haiku title. */
  title: string;
  status: SessionStatus;
  /** Wall-clock ms (bridge clock). The panel's "since 12 min" counts from `startedAt`. */
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
  /** Assistant turns so far (from the `result` event at the end). */
  turns: number;
  costUsd?: number;
  /**
   * TASK-634: the session's runs, oldest first; the time between them (idle, waiting at a gate) is
   * not work. Unset on terminal sessions and on records older than this field.
   */
  runs?: FleetRun[];
  /** Parent session when this one was spawned by an island hand-off (M42). */
  parentId?: string;
  /** Request (user ask) this session belongs to. */
  requestId: string;
  cwd: string;
  /**
   * TASK-730: a Claude Code session the user runs in a terminal (subagents included). The bridge never
   * writes to it and refuses every command for it but `terminal` (TASK-763, a copy goes on). It has no
   * lines, `cwd` is the project name (never a path) and `lastLine` the last tool name. `requestId` = the
   * main thread's id.
   */
  source?: 'terminal';
  /** TASK-763, a terminal session: a copy of it goes on in this session, and it has not moved since. */
  continued?: string;
  /** TASK-763: it began as a copy of this terminal session. Set by the bridge only. */
  from?: { id: string; title: string };
  /** Terminal sessions: last segment of the working directory. */
  projectName?: string;
  /** M43: the registered project this session works on (`FleetProject.id`). */
  project?: string;
  /** Model alias the session runs on. */
  model?: string;
  /** Last meaningful line (assistant text or tool name), for the collapsed row. */
  lastLine?: string;
  /** TASK-732: first line of the last successful run's `## Özet` (bridge sessions only). */
  summary?: string;
  /**
   * TASK-764: its last report says that the work is not finished, and what is missing. '': a step of a plan
   * that did not say whether it is.
   */
  unfinished?: string;
  /** TASK-744: set with `summary`; unset on older records and when the report has no such heading. */
  report?: FleetReport;
  /**
   * TASK-733: a schedule started this session; `manual` = the user pressed "Şimdi çalıştır". Set by
   * the bridge only, a `start` command cannot carry it.
   */
  schedule?: { id: string; manual?: true };
  /**
   * TASK-742: it began with the web and keeps that profile for good. `opened`: the pages it read, oldest
   * first. Set by the bridge only.
   */
  web?: { opened: string[] };
  /**
   * TASK-745: the prompt the user typed to start this session, for "Tekrar dene". Absent on terminal
   * sessions, route steps, hand-off children and scheduled starts (the bridge composes those, and they
   * can hold other sessions' reports), on a prompt longer than `PROMPT_KEEP` and on older records. On a
   * copy (`from`) it is the user's answer, without the question.
   */
  prompt?: string;
  /** Status detail for `error` / `stopped` (exit code, bridge restarted…). */
  reason?: string;
  /** Highest line `seq` the bridge holds for this session (M41: a reconnecting client tails from `linesOf(id).length`). */
  lastSeq?: number;
}

export type LineKind =
  'system' | 'user' | 'assistant' | 'tool_use' | 'tool_result' | 'result' | 'stderr';

/** One reduced stream line. `seq` is per session, dense from 0; `text` is already short (≤ 400 chars). */
export interface FleetLine {
  sessionId: string;
  seq: number;
  at: number;
  kind: LineKind;
  text: string;
  /** Tool name for `tool_use` / `tool_result`. */
  tool?: string;
}

export type RequestStatus = 'open' | 'done' | 'error' | 'stopped';

export interface FleetRequest {
  id: string;
  /** The user's ask, one line. */
  title: string;
  island: FleetIsland;
  rootSessionId: string;
  createdAt: number;
  status: RequestStatus;
}

/** Island hand-off waiting for the user (M42). */
export interface FleetGate {
  id: string;
  requestId: string;
  fromSessionId: string;
  fromIsland: FleetIsland;
  toIsland: FleetIsland;
  prompt: string;
  status: 'pending' | 'allowed' | 'denied';
  createdAt: number;
  /** Gates opened by one message share a round id (panel groups by it). */
  round?: string;
  /** Child session started on allow. */
  childId?: string;
  /** First ~400 chars of the child's report, once it came back. */
  report?: string;
  /** When the gate was answered (bridge clock, ms). */
  answeredAt?: number;
}

/**
 * M43 admin window (TASK-584 / 585). A registered project the fleet may work on: `dir` is an
 * absolute path on the bridge machine (added to a session with `--add-dir`). Stored outside git
 * (`server/private.ts`, TASK-737); the bridge and the window read it, sessions do not.
 */
export interface FleetProject {
  /** Slug, unique (`marisland`, `kahve-sitesi`). */
  id: string;
  name: string;
  /** Absolute directory; the bridge refuses one that does not exist. */
  dir: string;
  note?: string;
  /** Accent hex (`#RRGGBB`); the window falls back to a palette colour. */
  color?: string;
  createdAt: number;
}

/** TASK-737: a brand groups registered projects; a project belongs to at most one. Stored outside git. */
export interface FleetBrand {
  /** Slug, unique, never changes: also the name of the brand's private directory. */
  id: string;
  name: string;
  /** `#RRGGBB`. */
  color?: string;
  note?: string;
  projects: FleetProject['id'][];
  createdAt: number;
}

/**
 * Knowledge-base sources the bridge serves read-only over HTTP (TASK-584):
 *   GET /api/kb/tree                → { sources: KbSource[]; files: KbFile[] }
 *   GET /api/kb/file?path=<KbFile.path> → KbDoc
 *   GET /api/kb/search?q=<text>     → { hits: KbHit[] }   (case-insensitive, ≤ 200 hits)
 *   GET /api/projects               → { projects: FleetProject[] }
 *   POST /api/projects {name, dir, note?, color?} → { project: FleetProject } (201) | { error } (400)
 *   DELETE /api/projects/<id>       → { project } (200) | { error } (404); unregisters only
 * TASK-737, brands. `projects` takes those projects out of the brand they were in:
 *   GET /api/brands                 → { brands: FleetBrand[] }
 *   POST /api/brands {name, color?, note?, projects?} → { brand, brands } (201) | { error } (400)
 *   PATCH /api/brands/<id> {the same, all optional}   → { brand, brands } (200) | { error } (400, 404)
 *   DELETE /api/brands/<id>         → { brand, brands } (200) | { error } (404); unregisters only
 * `KbFile.path` is `<source id>/<relative path>`; the bridge resolves it inside that source's root
 * only (no `..`, no symlink escape). Sources: `island:<theme>` (the island dir: CLAUDE.md, memory/,
 * knowledge/, reports/), `fleet` (fleet/CLAUDE.md, fleet/kb/, fleet/fleet.config.json),
 * `mar-docs` (mar-docs/MEMORY.md, DECISIONS.md), `hq-memory` (fleet.config.json → `hqMemoryDir`,
 * `~` expanded; absent when unset). Only `.md` / `.json` files, ≤ 256 KB each, dot-dirs skipped.
 */
export type KbFileKind = 'memory' | 'knowledge' | 'report' | 'claude' | 'doc' | 'config' | 'other';
export interface KbSource {
  /** `island:coding` | `fleet` | `mar-docs` | `hq-memory` */
  id: string;
  label: string;
  island?: FleetIsland;
}
export interface KbFile {
  path: string;
  source: KbSource['id'];
  island?: FleetIsland;
  kind: KbFileKind;
  /** Frontmatter `name`, else the first `# ` heading, else the file name without extension. */
  title: string;
  /** Frontmatter `description`, when present. */
  description?: string;
  /** Frontmatter `type` (`user | feedback | project | reference`), top level or under `metadata:`. */
  type?: string;
  /** mtime (ms since epoch) and size in bytes. */
  mtime: number;
  size: number;
}
export interface KbDoc {
  file: KbFile;
  /** Body without the frontmatter block. */
  text: string;
  /** Flattened frontmatter (nested keys joined with `.`: `metadata.type`). */
  frontmatter: Record<string, string>;
  /** `[[name]]` targets found in the body, in order, unique. */
  links: string[];
}
export interface KbHit {
  path: string;
  /**
   * 1-based line of the match in `KbDoc.text` (the body the reader shows); 0 = a frontmatter line.
   * `text` is that line trimmed (≤ 200 chars).
   */
  line: number;
  text: string;
}

export interface BridgeInfo {
  version: number;
  /** Repo root the bridge serves from. */
  root: string;
  startedAt: number;
  /**
   * TASK-732: what the terminal list covers, so a report can say what it misses. null: terminal
   * sessions are off; unset: an older bridge.
   */
  terminal?: { windowHours: number; maxSessions: number } | null;
}

/**
 * TASK-733: "every morning at 09:00, do this" for an island. Times are local to the bridge machine.
 * Stored next to the runs (`FLEET_RUNS_DIR`, git-ignored): the prompt is private.
 */
export interface ScheduleInput {
  /** Chosen by the panel (UUID), so it recognises what it saved; an existing id is an edit. */
  id: string;
  island: FleetIsland;
  /** `FleetProject.id`. */
  project?: string;
  prompt: string;
  /** `HH:MM`, 24 h. */
  time: string;
  /** 0 = Sunday … 6, sorted, at least one. */
  days: number[];
}

export interface FleetSchedule extends ScheduleInput {
  /** The schedule's own switch; every save turns it off. */
  enabled: boolean;
  /** Last switched on: only due times after it count. */
  enabledAt?: number;
  createdAt: number;
  /** Switched off by the bridge after this many failed runs in a row. */
  failedOff?: number;
}

export type ScheduleSkip =
  | 'missed'
  | 'clock'
  | 'paused'
  | 'twice'
  | 'live'
  | 'project'
  | 'cap'
  /** TASK-751, the morning summary only. */
  | 'chat'
  | 'back'
  | 'busy'
  | 'data'
  | 'nothing';

/** One line of `schedule-log.jsonl`. `start` is written before the session exists. */
export interface ScheduleLogEntry {
  at: number;
  /** `FleetSchedule.id`; island and title stay readable after the schedule is gone. */
  id: string;
  island: FleetIsland;
  title: string;
  kind: 'start' | 'skip' | 'fail' | 'off';
  manual?: true;
  /** Automatic decisions: the local calendar day and time they belong to, and that instant. */
  day?: string;
  time?: string;
  dueAt?: number;
  /** `start`, `fail`. Of the morning summary (`MORNING.id`): the turn in its conversation. */
  sessionId?: string;
  /** `skip`. */
  skip?: ScheduleSkip;
  /** `fail`: the error; `off`: the number of failed runs, or `cap` (the morning summary cost too much). */
  reason?: string;
}

export type ScheduleProblem = 'log' | 'schedules' | 'write' | 'internal';

export interface ScheduleState {
  /** The feature's switch (`fleet.config.json` / `FLEET_SCHEDULE`); off: the rest is empty. */
  enabled: boolean;
  /** Limits, for display: the bridge enforces them. */
  maxPerDay: number;
  graceMinutes: number;
  maxFailures: number;
  /** "Hepsini duraklat". */
  paused: boolean;
  /** Automatic starts that count against today's cap. */
  startsToday: number;
  /** `nextAt`: next due time, null when there is none (switched off). */
  items: (FleetSchedule & { nextAt: number | null })[];
  /** Newest first. */
  log: ScheduleLogEntry[];
  /** TASK-751; unset: the feature is off, or an older bridge. */
  morning?: MorningState;
  /** Set: nothing starts by itself until the bridge is restarted. */
  problem?: ScheduleProblem;
}

/** The morning summary (TASK-751): one task that writes into one conversation (`MORNING.id`). */
export interface MorningState {
  enabled: boolean;
  /** `HH:MM`. */
  time: string;
  /** Dollars a run may cost: while it is on, what the user agreed to. */
  capUsd: number;
  nextAt: number | null;
  /** Conversations are switched off (`FLEET_CHAT`): it cannot run or be turned on. */
  why?: 'chat';
  /** The bridge switched it off: after so many failed runs, or because a run cost this much. */
  failedOff?: number;
  overCap?: number;
  /** The newest run. `status` unset: not known (its conversation was deleted). */
  last?: { turn: ChatTurn['id']; at: number; status?: ChatTurnStatus; costUsd?: number };
}

export type StudioKind = 'agent' | 'skill';

/** TASK-734: what the panel sends for an agent or a skill. Never a finished file: the bridge writes it. */
export interface StudioInput {
  kind: StudioKind;
  island: FleetIsland;
  /** Slug = file (agent) or directory (skill) name; agents start with `<island>-`. */
  name: string;
  description: string;
  /** Agents only, both required there. */
  tools?: string[];
  model?: string;
  /** Agent: the system prompt; skill: the instructions. */
  body: string;
}

/** One entry of an island's `.claude/agents` or `.claude/skills`, valid or not. */
export interface StudioItem {
  kind: StudioKind;
  name: string;
  /** The file as it is ('' = not readable here), cut at `STUDIO.fileMax`. */
  text: string;
  description?: string;
  tools?: string[];
  model?: string;
  /** Set: the studio could not have written it, so it is read-only; the reason. */
  foreign?: string;
  /** Set: the studio's own form, but the island's manifest does not allow it now; the reason. */
  problem?: string;
}

export interface StudioIsland {
  island: FleetIsland;
  /** What an agent of this island may be given, cheapest model first. */
  tools: string[];
  models: string[];
  /** The island's own model (the default of a new agent). */
  model?: string;
  items: StudioItem[];
}

export interface StudioState {
  /** Editing (`fleet.config.json → studio` / `FLEET_STUDIO`); the lists come either way. */
  enabled: boolean;
  islands: StudioIsland[];
}

/** `same`, added, removed. */
export type StudioDiffLine = readonly [' ' | '+' | '-', string];

/** What the bridge would do. Only `apply` with this id does it, once, from the same connection. */
export interface StudioPreview {
  id: string;
  op: 'save' | 'remove';
  kind: StudioKind;
  island: FleetIsland;
  name: string;
  /** Relative to the repo root. */
  path: string;
  /** The exact file (`remove`: the one that goes). */
  text: string;
  /** Unset: a new file or a removal. */
  diff?: StudioDiffLine[];
  tools?: string[];
  model?: string;
}

/* ---- TASK-738: brand knowledge ---- */

export type BrandSectionId =
  'who' | 'audience' | 'tone' | 'colours' | 'do' | 'dont' | 'decisions' | 'history';
/** Text of every section; '' = unknown. */
export type BrandSections = Record<BrandSectionId, string>;

/** `brands/<id>/BRAND.md` as the panel shows it. Partly model output: text, never HTML. */
export interface BrandKnowledge {
  brand: FleetBrand['id'];
  /** The file; '' = there is none. */
  text: string;
  /** Changes with the file; a preview names the one it was made from. */
  stamp: string;
  /** Unset: not in the panel's form, read-only; `foreign` says why. */
  sections?: BrandSections;
  foreign?: string;
  /** "Markayı tanı" is running. */
  running?: boolean;
  /** Why the last run brought nothing. */
  failed?: string;
  /** Cost of the last run, as far as it is known. */
  costUsd?: number;
  /** What a run found, already added to today's sections. Only in the bridge's memory. */
  proposal?: BrandProposal;
  /** TASK-747: routes of this brand that are over, newest first; unset: none. */
  history?: BrandJob[];
  /** `history.json` cannot be read; it is left as it is. */
  historyBroken?: true;
}

/** TASK-747: one finished route of a brand, as code wrote it to `brands/<id>/history.json`. */
export interface BrandJob {
  /** `RouteRun.id`; one entry per run. */
  run: string;
  /** When it was over. */
  at: number;
  title: string;
  islands: FleetIsland[];
  status: 'done' | 'stopped' | 'error';
  costUsd: number;
  /** `costUsd` is the least it can be. */
  costOpen?: true;
  /** `## Özet` of the last finished step, one line, cut. Model output, may come from the web. */
  summary?: string;
}

export interface BrandProposal {
  id: string;
  sections: BrandSections;
  added: number;
  /** Of `added`: without a file they came from. */
  guesses: number;
  /** Left out: looks like a key, or does not fit. */
  dropped: number;
}

/** The exact text `apply` would write, once, from the same connection. `diff` unset: a new file. */
export interface BrandPreview {
  id: string;
  brand: FleetBrand['id'];
  text: string;
  diff?: StudioDiffLine[];
}

/** Answers go to the pages that opened the brand, never to every connection. */
export type KnowledgeEvent =
  | { type: 'knowledge'; knowledge: BrandKnowledge }
  | { type: 'knowledge-preview'; preview: BrandPreview }
  | { type: 'knowledge-done'; id: string };

/** Nothing but `apply` writes; nothing but `learn` starts a run. */
export type KnowledgeCommand = { type: 'knowledge' } & (
  | { op: 'open' | 'learn' | 'stop' | 'discard'; brand: string }
  | {
      op: 'preview';
      brand: string;
      /** `BrandKnowledge.stamp` the sections were made from. */
      base: string;
      sections: Partial<BrandSections>;
      /** The proposal these come from: approved, it is used up. */
      proposal?: string;
    }
  | { op: 'apply'; preview: string }
);

/* ---------------------------------------------------------------- chat (TASK-739) */

/** A question the agent needs answered to go on; the answer is the next message. Model output: text. */
export interface ChatQuestion {
  text: string;
  /** Ready answers, at most `CHAT.limits.options`. */
  options?: string[];
}

/** Why a route may do without research (`CHAT.skip`). */
export type RouteSkip = 'small' | 'known' | 'note' | 'asked';

export interface RouteStep {
  island: FleetIsland;
  /** What the island is asked to do. Model output: show it as text, line breaks included. */
  task: string;
  /** What it hands to the next step, or to the user when it is the last one. */
  gives: string;
}

/** What became of "research first" (TASK-740). */
export type RouteResearch =
  /** The agent put it first itself. */
  | { state: 'planned' }
  /** Code put `steps[0]` in front; `refused`: the agent's reason to skip it, which did not hold. */
  | { state: 'added'; refused?: RouteSkip }
  /** `note` with `why: 'note'`: the research note it goes by, as it is on disk; `at`: how old it is. */
  | { state: 'skipped'; why: RouteSkip; note?: { file: string; title: string; at: number } };

/** Medians of finished sessions of the steps' islands, added up. No numbers: not known. */
export interface RouteEstimate {
  /** Sessions behind the step that has the fewest. */
  samples: number;
  ms?: number;
  costUsd?: number;
}

/**
 * A route the user can approve: what the bridge made of the agent's proposal (`server/route-rules.ts`,
 * TASK-740). The proposal itself never gets here.
 */
export interface ChatRoute {
  title: string;
  /** The brand it is for: the conversation's, or the one the general agent named. */
  brand?: FleetBrand['id'];
  /** The project every step works in; unset: none, the islands stay in their own directories. */
  project?: FleetProject['id'];
  /** 1 to `CHAT.limits.routeSteps`, never the same island twice in a row. */
  steps: RouteStep[];
  research: RouteResearch;
  /** As of the answer. */
  estimate: RouteEstimate;
  /** What the whole route may cost at most; it stops there, wherever it is. */
  capUsd: number;
  /** Hash of everything above: an approval names it, and holds for exactly this content. */
  key: string;
}

export interface ChatAnswer {
  /** Model output: show it as text, never as HTML. */
  reply: string;
  question?: ChatQuestion;
  route?: ChatRoute;
  /** There was a route, but not one that can be approved: why, in words (`ROUTE_WHY`). */
  routeRefused?: string;
  /** The answer was not in the agreed form: only text was taken from it. Show `CHAT.plain`. */
  plain?: true;
  /** TASK-747, a brand's chat: what the agent would add to `BRAND.md`, if the user says so. */
  facts?: ChatFact[];
  /** Proposed facts the bridge did not take. */
  factsDropped?: number;
}

/** One line for a section of `BRAND.md`. Model output: text, never HTML. */
export interface ChatFact {
  section: BrandSectionId;
  text: string;
  /** Unset: not decided. `known`: it was in the file when "Ekle" was pressed. */
  state?: 'added' | 'known' | 'skipped';
}

/** `interrupted`: the bridge went down meanwhile; it is never started again by itself. */
export type ChatTurnStatus = 'running' | 'done' | 'stopped' | 'error' | 'interrupted';

/** One message and its answer. `reply` can also be there when it was cut short, without the rest. */
export interface ChatTurn extends Partial<ChatAnswer> {
  id: string;
  prompt: string;
  status: ChatTurnStatus;
  at: number;
  endedAt?: number;
  /** While `running`: the tool it used last (`Read`, `Glob`, `Grep`). */
  doing?: string;
  /** `error`: a key of `CHAT.reasons`; `detail` is Claude's own message, for the panel only. */
  reason?: 'time' | 'budget' | 'steps' | 'lost' | 'spawn' | 'failed';
  detail?: string;
  /** What this turn cost; unset: not known. */
  costUsd?: number;
  /** TASK-751: a morning summary. Nobody typed `prompt`; no question, route or fact comes with it. */
  auto?: true;
}

/** A registered project of the brand its agent may not read, and why (`CHAT.closed`). */
export interface ChatClosed {
  project: FleetProject['id'];
  why: 'private' | 'brand' | 'missing';
}

/** A conversation, without its turns. Not a job: no session, request, bot or line belongs to it. */
export interface FleetChat {
  /** Chosen by the panel (UUID). */
  id: string;
  /** Unset: the general agent. The brand can be gone; then it can be read and deleted only. */
  brand?: FleetBrand['id'];
  /** Start of the first message. */
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Number of turns, and the state of the last one. */
  turns: number;
  status: ChatTurnStatus;
  /** Of the whole conversation. */
  costUsd: number;
  /** The cost of a turn that was cut short is not known: `costUsd` is the least it can be. */
  costOpen?: true;
  /** As of the last turn. */
  closed?: ChatClosed[];
  /** TASK-751: a morning summary came that no page has shown yet. */
  unread?: true;
}

/**
 * `paused`: something came up that the approval does not cover, the user decides whether it goes on.
 * `interrupted`: the bridge went down meanwhile. Neither goes on by itself.
 */
export type RouteRunStatus = 'running' | 'paused' | 'interrupted' | 'done' | 'stopped' | 'error';

/** An approved route and how far it is (TASK-741). Its sessions are one job in İşler. */
export interface RouteRun {
  /** Also the `requestId` of its sessions. */
  id: string;
  chat: FleetChat['id'];
  turn: ChatTurn['id'];
  /** Exactly as approved. */
  route: ChatRoute;
  status: RouteRunStatus;
  /** One per step of the route, in order. */
  steps: {
    state: 'planned' | 'running' | 'done' | 'error' | 'stopped';
    sessionId?: FleetSession['id'];
  }[];
  at: number;
  updatedAt: number;
  endedAt?: number;
  /** Of every session of the job, hand-offs included. */
  costUsd: number;
  /** A run was cut short and its cost is not known: `costUsd` is the least it can be. */
  costOpen?: true;
  /** `paused`, `stopped`, `error`: why, in words. */
  why?: string;
}

export interface ChatState {
  /** `FLEET_CHAT=1`; off: `chats` is empty and every command is refused. */
  enabled: boolean;
  /** Newest first. Empty for a connection that is not a page. */
  chats: FleetChat[];
  /** Approved routes, newest first (TASK-741); unset: none, or not a page. */
  routes?: RouteRun[];
  /** Kept routes, newest first (TASK-750); unset: an older bridge, chat off, or not a page. */
  recipes?: FleetRecipe[];
  /** Their file cannot be read, so the list is empty (TASK-748). */
  recipesBroken?: true;
}

/** A kept route as the panel lists it (TASK-750). Its steps stay with the bridge until it is run. */
export interface FleetRecipe {
  id: string;
  name: string;
  brand?: FleetBrand['id'];
  islands: FleetIsland[];
  /** The run it was taken from. */
  from: RouteRun['id'];
  createdAt: number;
  /** It cannot run now, in words. */
  why?: string;
}

/** Only from a page. `new` and `send` spend quota; one turn at a time per conversation. */
export type ChatCommand = { type: 'chat' } & (
  | { op: 'list' }
  /** Asks for the turns of a conversation (`chat-turns`). */
  | { op: 'open'; id: string }
  | { op: 'new'; id: string; brand?: FleetBrand['id']; prompt: string }
  | { op: 'send'; id: string; prompt: string }
  | { op: 'stop'; id: string }
  /** TASK-751: the conversation is on screen; clears `unread`. */
  | { op: 'read'; id: string }
  /** Refused while a turn runs. */
  | { op: 'remove'; id: string }
  /** The one approval of the route in that turn: starts it, once, and only with the key on its card. */
  | { op: 'approve'; id: string; turn: string; key: string }
  /** TASK-747: fact number `n` of that turn: `add` writes it to `BRAND.md`, else it is passed over. */
  | { op: 'fact'; id: string; turn: string; n: number; add: boolean }
  /** `run`: a `RouteRun.id`. `route-go` continues a paused or interrupted one. */
  | { op: 'route-stop'; run: string }
  | { op: 'route-go'; run: string }
  /** TASK-750: keeps the route of a finished run. */
  | { op: 'recipe-save'; run: string; name: string }
  /** Opens conversation `id` with a fresh card of that route. Starts nothing, costs nothing. */
  | { op: 'recipe-run'; recipe: string; id: string }
  | { op: 'recipe-remove'; recipe: string }
);

/** To pages only. `chats`, `chat-turns`: answers to one connection. */
export type ChatEvent =
  | { type: 'chats'; chat: ChatState }
  | { type: 'chat-turns'; id: string; turns: ChatTurn[] }
  /** The conversation is new or changed; `turn`: the turn that did. */
  | { type: 'chat'; chat: FleetChat; turn?: ChatTurn }
  | { type: 'chat-gone'; id: string }
  /** An approved route is new or changed. */
  | { type: 'route'; run: RouteRun }
  /** The whole list again (TASK-750). */
  | { type: 'recipes'; recipes: FleetRecipe[]; broken?: true };

/* ---------------------------------------------------------------- terminal jobs (TASK-763) */

/** Why a terminal job cannot go on in the panel now (`CONTINUE.why`). */
export type TerminalWhy =
  /** Works right now, itself or a subagent of it. */
  | 'working'
  | 'subagent'
  /** Its directory belongs to no registered project. */
  | 'project'
  /** Its directory is gone or cannot be written. */
  | 'gone'
  /** So many copies run already. */
  | 'limit'
  /** A copy of it runs already (`TerminalAsk.copy`). */
  | 'copied';

export interface TerminalQuestion {
  /** '' = not shown (`hidden`). */
  text: string;
  options: { label: string; about?: string }[];
  /** More than one option can be chosen. */
  many?: true;
}

/**
 * What a terminal job wants, read from its transcript when the user opens it and sent to that page only:
 * never in a snapshot, a file or a log. Scrubbed and cut by `server/transcript.ts`. Text, never HTML.
 */
export interface TerminalAsk {
  sessionId: string;
  /** Changes with what the terminal says; `continue` names the one the user read. */
  stamp: string;
  /** `none`: nothing is read (it works, or it is a subagent). */
  kind: 'question' | 'plan' | 'said' | 'none';
  questions?: TerminalQuestion[];
  /** `plan`: the plan; `said`: the last thing it wrote. Unset: there is none, or nothing of it is shown. */
  text?: string;
  /** Left out: it looks like a secret, a path or an address. */
  hidden?: true;
  /** Longer in the terminal. */
  cut?: true;
  why?: TerminalWhy;
  copy?: FleetSession['id'];
}

/** Only from a page. `continue` starts a paid run: a copy of the conversation, never the original. */
export type TerminalCommand = { type: 'terminal'; sessionId: string } & (
  | { op: 'ask' }
  /** `press`: a UUID of the panel per copy; the same one never starts a second copy. */
  | { op: 'continue'; press: string; stamp: string; text: string }
);

/** Answers to one connection. */
export type TerminalEvent =
  | { type: 'terminal-ask'; ask: TerminalAsk }
  /** The copy is this session. */
  | { type: 'terminal-copy'; press: string; id: FleetSession['id'] };

export type FleetEvent =
  | {
      type: 'snapshot';
      bridge: BridgeInfo;
      sessions: FleetSession[];
      requests: FleetRequest[];
      gates: FleetGate[];
      /** M43 (TASK-584): registered projects; older bridges omit it. */
      projects?: FleetProject[];
      /** TASK-737; older bridges omit it. */
      brands?: FleetBrand[];
      /** TASK-733; older bridges omit it. */
      schedules?: ScheduleState;
      /** TASK-734; older bridges omit it. */
      studio?: StudioState;
      /** TASK-738; older bridges omit it. `learn`: "Markayı tanı" is switched on. */
      knowledge?: { learn: boolean };
      /** TASK-739; older bridges omit it. */
      chat?: ChatState;
    }
  | KnowledgeEvent
  | TerminalEvent
  | { type: 'schedules'; schedules: ScheduleState }
  | { type: 'studio'; studio: StudioState }
  /** Answers to one connection: the preview it asked for; the preview it approved is on disk. */
  | { type: 'studio-preview'; preview: StudioPreview }
  | { type: 'studio-done'; id: string }
  | ChatEvent
  | { type: 'session'; session: FleetSession }
  /** TASK-730: a terminal session left the list (too old, over the cap, file gone). */
  | { type: 'drop'; sessionId: string }
  /** M43: a project was added / changed, or unregistered (`removed`). */
  | { type: 'project'; project: FleetProject; removed?: boolean }
  /** TASK-737: all brands, after any change. */
  | { type: 'brands'; brands: FleetBrand[] }
  | { type: 'request'; request: FleetRequest }
  | { type: 'line'; line: FleetLine }
  | { type: 'lines'; sessionId: string; lines: FleetLine[] }
  | { type: 'gate'; gate: FleetGate }
  | {
      type: 'error';
      message: string;
      command?: FleetCommand['type'];
      gateId?: string;
      /** The session a refused `send`, `stop` or `terminal` named (TASK-748). */
      sessionId?: string;
    };

export type FleetCommand =
  | {
      type: 'start';
      island: FleetIsland;
      prompt: string;
      /** An agent file of the island (TASK-734); refused when it is not there or not valid now. */
      agent?: string;
      /** Hand-off: the session that asked for it (M42). */
      parentId?: string;
      /** Join an existing request instead of opening a new one. */
      requestId?: string;
      /** M43: work on a registered project (`FleetProject.id`): its dir is added with `--add-dir`. */
      project?: string;
    }
  /** Follow-up turn on an existing session (`claude --resume`, M41). */
  | { type: 'send'; sessionId: string; prompt: string }
  | { type: 'stop'; sessionId: string }
  /** Replay persisted lines from `seq` (inclusive); the bridge answers with `lines`. */
  | { type: 'tail'; sessionId: string; from: number }
  | { type: 'gate'; gateId: string; allow: boolean }
  /** TASK-733. `run` = "Şimdi çalıştır", a manual start. Refused while the feature is off. */
  | ScheduleCommand
  | StudioCommand
  | KnowledgeCommand
  | TerminalCommand
  | ChatCommand;

/**
 * TASK-734. Nothing but `apply` writes, and it names a preview the bridge made. `list` reads the
 * directories again and works with editing off.
 */
export type StudioCommand = { type: 'studio' } & (
  | { op: 'list' }
  | { op: 'save'; edit: boolean; input: StudioInput }
  | { op: 'remove'; kind: StudioKind; island: FleetIsland; name: string }
  | { op: 'apply'; preview: string }
);

export type ScheduleCommand = { type: 'schedule' } & (
  | { op: 'save'; schedule: ScheduleInput }
  | { op: 'switch'; id: string; on: boolean }
  | { op: 'remove'; id: string }
  | { op: 'run'; id: string }
  | { op: 'pause'; paused: boolean }
  /** TASK-751: the approval for one run a day; `time` and `capUsd` as the user read them. Pages only. */
  | { op: 'morning'; on: true; time: string; capUsd: number }
  | { op: 'morning'; on: false }
);

/** A longer prompt is not kept on the record (every snapshot carries all sessions). */
export const PROMPT_KEEP = 4000;

export const isLive = (s: Pick<FleetSession, 'status'>): boolean =>
  s.status === 'queued' || s.status === 'running' || s.status === 'waiting';

/** Panel one-liner for a prompt before the haiku title lands. */
export function draftTitle(prompt: string, max = 60): string {
  const line = prompt.trim().split('\n')[0] ?? '';
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}
