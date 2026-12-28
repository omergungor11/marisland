/**
 * Fleet bridge (TASK-562, `mar-plans/FLEET.md`): `pnpm bridge`. Spawns `claude -p` sessions per
 * island, reduces their stream-json to `FleetLine`s, persists raw jsonl + index, and serves
 * HTTP + WebSocket on FLEET_PORT. Node only (no three, no DOM); the wall clock is fine here.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  FLEET_PROTOCOL_VERSION,
  FLEET_REFUSED,
  FLEET_WS_PATH,
  FLEET_WS_PROTOCOL,
  draftTitle,
  isLive,
  PROMPT_KEEP,
  type FleetCommand,
  type FleetEvent,
  type FleetIsland,
  type FleetLine,
  type FleetRequest,
  type FleetSession,
} from '../src/fleet/protocol.ts';
import { CHAT, ROUTE_RUN, ROUTE_RUN_WHY } from '../src/content/chat.ts';
import { CONTINUE } from '../src/content/continue.ts';
import { RUN_CARE } from '../src/content/run-care.ts';
import { WEB, WEB_PROMPT } from '../src/content/web.ts';
import { clipWords, parseReport, tidyPaths } from '../src/fleet/report-text.ts';
import { THEME_IDS } from '../src/world/types.ts';
import { firstOutOfBounds, policyChange, policyState, type PolicyState } from './bounds.ts';
import { NUDGE_NOTICE, NUDGE_PROMPT, settleStep, withMaxTurns } from './done-gate.ts';
import {
  CHILD_GATES_CLOSED,
  childGatesClosed,
  childStart,
  parseHandoffs,
  planGates,
  reportBackPrompt,
  roundPrompt,
  summaryLine,
  summaryOf,
  type ReportStatus,
} from './chain.ts';
import {
  chatEnabled,
  islandSpawn,
  maxPerMessage,
  parseConfig,
  withEnvPort,
  scheduleConfig,
  studioEnabled,
  terminalConfig,
  webEnabled,
  parseConfigText,
  parseManifestText,
  type FleetConfig,
  type IslandManifest,
  type IslandSpawn,
} from './config.ts';
import {
  TAIL_MAX,
  accumulate,
  claudeArgs,
  closeRun,
  knownCost,
  openRun,
  ownCost,
  requestWithTitle,
  tailSource,
  userRecord,
  withAgent,
  onlyCurrent,
} from './resume.ts';
import { allowedRequest } from './origin.ts';
import { createKey, requestKey, socketKey } from './key.ts';
import { createScheduler, offState } from './scheduler.ts';
import { createStudio, type StudioClient } from './studio.ts';
import { createChat } from './chat.ts';
import { morningInput } from './morning.ts';
import { researchNotes } from './research-notes.ts';
import { routeIslands } from './route-rules.ts';
import { createTerminalWatcher } from './terminal.ts';
import { copyPlace, copySpawn, createTerminalCopies, type CopyMark } from './terminal-copy.ts';
import { createChildren } from './children.ts';
import { calm, runEnv } from './claude-process.ts';
import { kbDoc, kbSearch, kbTree } from './kb.ts';
import { leaveBrand, loadBrands, removeBrand, saveBrand } from './brands.ts';
import { createBrandDesk } from './brand-desk.ts';
import { recordJob } from './brand-history.ts';
import { brandCard } from './brand-knowledge.ts';
import {
  createPrivateHome,
  openAddDirs,
  privateDir,
  stampFile,
  type PrivateState,
} from './private.ts';
import { addProject, loadProjects, moveProjects, removeProject, writableDir } from './projects.ts';
import {
  clip,
  newStreamState,
  parseTitle,
  reduceEvent,
  reduceJsonl,
  titleArgs,
  type StreamState,
  isHookNoise,
} from './stream.ts';
import { cleanEvent, openedIn, readTerms } from './web-guard.ts';
import { unpublished, webSpawn, type WebSpawn } from './web-spawn.ts';
import { createRouteRunner, islandStamp, type StepMark } from './route-runner.ts';
import {
  indexPath,
  isIndex,
  parseIndex,
  publicGate,
  recoverIndex,
  runPath,
  serializeIndex,
  type StoredGate,
  upsertRequest,
  upsertSession,
} from './store.ts';

const ROOT = resolve(import.meta.dirname, '..');
/** `FLEET_RUNS_DIR`: a test bridge keeps its index away from the real one. */
const RUNS = resolve(ROOT, process.env.FLEET_RUNS_DIR ?? 'fleet/runs');
const CONFIG_PATH = resolve(ROOT, 'fleet/fleet.config.json');
const MEM_LINES = 2000;
const KILL_GRACE_MS = 5000;
/** Loopback only, for local pages (`origin.ts`) that have the key: the feed carries the user's work. */
const HOST = '127.0.0.1';
/** One HTTP body or WebSocket message (bytes). */
const MAX_BODY = 1_000_000;
/** Refused sockets: how many may be on their way out, and how long each has to answer the close. */
const REFUSED_MAX = 8;
const REFUSED_MS = 1000;
const VIEW_ONLY = 'terminal session is view-only';
/** The user pasted what the terminal shows: it would end in a prompt, a log and on an island. */
const KEY_QUOTED = 'Bu metinde panelin gizli bağlantısı var. Onu çıkarıp yeniden gönder.';
/** Partial-message `lastLine` updates are broadcast at most this often. */
const LAST_LINE_MS = 300;

const cfg: FleetConfig = withEnvPort(
  existsSync(CONFIG_PATH) ? parseConfigText(readFileSync(CONFIG_PATH, 'utf8')) : parseConfig({}),
  process.env,
);
mkdirSync(RUNS, { recursive: true });

/** Projects and brands (TASK-737). A bridge with its own directory leaves the repo's old file alone. */
const home = createPrivateHome(privateDir(ROOT, process.env));
if (process.env.FLEET_PRIVATE_DIR === undefined)
  try {
    const n = moveProjects(home, ROOT);
    if (n) console.info(`fleet private: ${n} projects moved to ${home.dir}`);
  } catch (e) {
    console.error(`fleet private: ${(e as Error).message}`);
  }

const startedAt = Date.now();
const stored = existsSync(indexPath(RUNS)) ? readFileSync(indexPath(RUNS), 'utf8') : undefined;
if (stored !== undefined && !isIndex(stored)) {
  // read as empty, and written over below: the user's list of sessions stays beside it
  const kept = `${indexPath(RUNS)}.unreadable-${startedAt}`;
  writeFileSync(kept, stored, { mode: 0o600 });
  console.warn(`fleet: index.json could not be read, kept as ${basename(kept)}`);
}
const index = recoverIndex(parseIndex(stored), startedAt);
const writeIndex = (): void => {
  const tmp = `${indexPath(RUNS)}.tmp`;
  writeFileSync(tmp, serializeIndex(index));
  renameSync(tmp, indexPath(RUNS));
};
// sessions recorded before M41 have no lastSeq: derive it once from the jsonl
for (const s of index.sessions) {
  const f = runPath(RUNS, s.id);
  if (s.lastSeq === undefined && existsSync(f))
    s.lastSeq = reduceJsonl(readFileSync(f, 'utf8'), s.id, s.startedAt).length - 1;
}

const key = createKey();
// this signal opens Node's debugger to every local program, and with it the memory that holds the key
process.on('SIGUSR1', () => {});

const children = createChildren(join(RUNS, 'pids.json'));
/** The bridge is going down: no process starts any more, whatever ends now would have led to. */
let closing = false;
const CLOSING = 'bridge kapanıyor';

/* ---------------------------------------------------------------- live session runtime */

interface Run {
  session: FleetSession;
  proc?: ChildProcess;
  /** Of `proc`: it is gone; the check after it (`checkPolicy`) is through. */
  closed?: Promise<unknown>;
  /** `endRun` has been through: no event of `proc` will come any more. */
  over?: boolean;
  checked?: Promise<void>;
  /** Nothing of `proc` runs any more (`clear`), since `goneAt`. */
  cleared?: Promise<void>;
  goneAt?: number;
  /** Its result is in and is settled once it is `cleared`. */
  settles?: boolean;
  stream: StreamState;
  mem: FleetLine[];
  nextSeq: number;
  buf: string;
  gotResult: boolean;
  stopRequested: boolean;
  titled: boolean;
  prompt: string;
  /** Final assistant text of the current run (hand-off + `## Özet` parsing, M42). */
  lastText: string;
  finalText: string;
  /** Final text of the run before the done-gate nudge (kept if the nudge brings no summary). */
  nudgeBefore?: string;
  /** Repo-relative write prefixes and the `git status` taken at start (bounds check). */
  writable: string[];
  baseline: string;
  /** When `baseline` was taken. */
  since: number;
  /** Agents, skills and settings as they were at start (TASK-734). */
  policy: PolicyState;
  /** The private home as it was at start (TASK-737). */
  priv: PrivateState;
  lastPublish: number;
  /** turns / cost of earlier runs of this session (each run's `result` counts only itself). */
  baseTurns: number;
  baseCost: number;
  /** Pages a web run asked for and has no answer to yet (`openedIn`). */
  asked?: Map<string, string>;
}
const runs = new Map<string, Run>();
const clients = new Set<WebSocket>();

function broadcast(ev: FleetEvent): void {
  const msg = JSON.stringify(ev);
  for (const c of clients) if (c.readyState === c.OPEN) c.send(msg);
}

function publishSession(run: Run, patch: Partial<FleetSession> = {}): void {
  run.session = { ...run.session, ...patch, lastSeq: run.nextSeq - 1, updatedAt: Date.now() };
  upsertSession(index, run.session);
  writeIndex();
  broadcast({ type: 'session', session: run.session });
  const st = patch.status;
  if ((st === 'done' || st === 'error' || st === 'stopped') && run.session.parentId)
    void reportBack(run, st);
  routes.changed(run.session);
  if (st === 'done') void stepDone(run);
}

/**
 * TASK-741: the next step of a route starts only when nothing of this one runs any more (`clear`, before it
 * is `done`) and the check after it found nothing.
 */
async function stepDone(run: Run): Promise<void> {
  if (!routes.active(run.session.requestId)) return;
  await (run.checked ?? checkPolicy(run));
  routes.ended(run.session, summaryOf(run.finalText).text);
}

/**
 * TASK-764: a `result` ends a run, so nothing of it may go on: neither its process nor a program that one
 * started. What does not end by itself is ended, and the log says so. Everything that comes after a run
 * waits for this: the question for its summary, its hand-offs, the next step. Else the next one is blamed
 * for what this one still writes. Called before a signal: it looks up the programs first.
 */
function clear(run: Run, waitMs: number = RUN_CARE.graceMs): Promise<void> {
  const { proc, closed } = run;
  return (run.cleared ??= (async () => {
    const n = proc ? await children.end(proc, waitMs) : 0;
    // its last lines
    if (closed) await Promise.race([closed, new Promise((ok) => setTimeout(ok, KILL_GRACE_MS))]);
    if (run.proc !== proc) return;
    run.goneAt = Date.now();
    if (n) stderrLine(run, RUN_CARE.closed(n));
  })());
}

function publishGate(g: StoredGate): void {
  writeIndex();
  broadcast({ type: 'gate', gate: publicGate(g) });
}

function publishRequest(r: FleetRequest): void {
  upsertRequest(index, r);
  writeIndex();
  broadcast({ type: 'request', request: r });
}

function appendRaw(run: Run, text: string): void {
  appendFileSync(runPath(RUNS, run.session.id), `${text}\n`);
}

function pushLine(run: Run, l: Pick<FleetLine, 'kind' | 'text' | 'tool'>, at: number): void {
  const line: FleetLine = { sessionId: run.session.id, seq: run.nextSeq++, at, ...l };
  run.mem.push(line);
  if (run.mem.length > MEM_LINES) run.mem.splice(0, run.mem.length - MEM_LINES);
  broadcast({ type: 'line', line });
}

function linesFrom(id: string, from: number): FleetLine[] {
  const run = runs.get(id);
  const src = tailSource(run ? (run.mem[0]?.seq ?? null) : undefined, from);
  // at most TAIL_MAX lines per answer: the client asks again from the last seq + 1
  if (run && src === 'memory') return run.mem.filter((l) => l.seq >= from).slice(0, TAIL_MAX);
  const s = index.sessions.find((x) => x.id === id);
  const file = runPath(RUNS, id);
  if (!s || !existsSync(file)) return [];
  return reduceJsonl(readFileSync(file, 'utf8'), id, s.startedAt)
    .filter((l) => l.seq >= from)
    .slice(0, TAIL_MAX);
}

/* ---------------------------------------------------------------- terminal sessions (TASK-730) */

const termCfg = terminalConfig(cfg, process.env);
const terminal = termCfg.enabled
  ? createTerminalWatcher({
      root: join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects'),
      windowMs: termCfg.windowHours * 3_600_000,
      maxSessions: termCfg.maxSessions,
      staleMs: termCfg.staleMinutes * 60_000,
      projects: termCfg.projects,
      banned: [userInfo().username, basename(homedir())].map((w) => w.toLowerCase()),
      home: homedir(),
      isOwn: (id) => runs.has(id) || index.sessions.some((s) => s.id === id) || chat.owns(id),
      copyOf(id) {
        // one that never got to work leaves the question where it is
        const s = index.sessions
          .filter((x) => x.from?.id === id && (isLive(x) || x.turns > 0))
          .at(-1);
        return s && { id: s.id, at: s.startedAt };
      },
      // never persisted: these stay out of fleet/runs
      publish: (session) => broadcast({ type: 'session', session }),
      drop: (sessionId) => broadcast({ type: 'drop', sessionId }),
    })
  : undefined;
const viewOnly = (id: string): boolean => terminal?.has(id) === true;
const allSessions = (): FleetSession[] => [...index.sessions, ...(terminal?.sessions() ?? [])];
/** TASK-763. */
const copies =
  terminal &&
  createTerminalCopies({
    terminal,
    sessions: () => index.sessions,
    projects: () => loadProjects(home),
    start: (cmd, copy) => startSession({ type: 'start', ...cmd }, { copy }),
  });

/* ---------------------------------------------------------------- spawn */

function handleStdoutLine(run: Run, line: string): void {
  if (!line.trim()) return;
  let raw = line;
  let ev: unknown;
  try {
    ev = JSON.parse(raw);
  } catch {
    appendRaw(run, raw);
    return;
  }
  if (run.session.web) {
    // other sessions can read the log
    const clean = cleanEvent(ev, () => readTerms(home.dir, userInfo().username));
    if (clean !== ev) raw = JSON.stringify((ev = clean));
  }
  appendRaw(run, raw);
  const r = reduceEvent(run.stream, ev);
  const now = Date.now();
  if (run.session.status === 'queued') publishSession(run, { status: 'running' });
  for (const l of r.lines) pushLine(run, l, now);
  const patch: Partial<FleetSession> = {};
  if (r.init) {
    if (r.init.model) patch.model = r.init.model;
    if (r.init.cwd) patch.cwd = r.init.cwd;
  }
  if (run.session.web) {
    const pages = openedIn(ev, (run.asked ??= new Map()));
    const opened = [...new Set([...run.session.web.opened, ...pages])].slice(0, WEB.limits.opened);
    if (opened.length > run.session.web.opened.length) patch.web = { opened };
  }
  if (r.lastLine !== undefined && r.lastLine !== run.session.lastLine) patch.lastLine = r.lastLine;
  if (r.result) {
    void clear(run); // before anybody hears of the end
    run.gotResult = true;
    run.finalText = r.result.text || run.lastText;
    const known = knownCost(run.baseCost, r.result);
    Object.assign(patch, accumulate({ turns: run.baseTurns, costUsd: run.baseCost }, known));
    patch.runs = closeRun(run.session.runs, now, ownCost(run.baseCost, known));
    if (!run.stopRequested && !r.result.ok) {
      patch.status = 'error';
      patch.endedAt = now;
      patch.reason = r.result.subtype;
    }
  }
  const keys = Object.keys(patch);
  if (keys.length === 1 && keys[0] === 'lastLine' && now - run.lastPublish < LAST_LINE_MS) {
    run.session.lastLine = patch.lastLine; // partials: keep it in memory, flushed by the next publish
  } else if (keys.length) {
    run.lastPublish = now;
    publishSession(run, patch);
  }
  if (r.assistantText) run.lastText = r.assistantText;
  if (r.assistantText && !run.titled) {
    run.titled = true;
    void runTitleJob(run);
  }
  if (!r.result || run.stopRequested) return;
  if (!r.result.ok) return finishRequest(run, 'error');
  // a second result of the same process only replaces the text
  if (!run.settles) void run.cleared!.then(() => settleOk(run));
  run.settles = true;
}

function gitStatus(): Promise<string> {
  return new Promise((ok) =>
    execFile(
      'git',
      ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'],
      { cwd: ROOT },
      (_e, out) => ok(out ?? ''),
    ),
  );
}

const stamp = (path: string): string => stampFile(resolve(ROOT, path));
/**
 * Somebody else than the bridge wrote into the private home while a session was running (TASK-737).
 * The reason goes into the prompts of other sessions too, so it does not name the file.
 */
function privateBroken(before: PrivateState): string | undefined {
  const file = home.changed(before);
  if (file) console.warn(`fleet private: changed during a session: ${file}`);
  return file && 'fleet-private/';
}
/** The agent, skill or settings file that changed while `run` was running. */
const policyBroken = (run: Run, before: PolicyState, after: string): string | undefined =>
  policyChange(
    before,
    after,
    stamp,
    run.session.island === 'hq' ||
      [...runs.values()].some((r) => r.session.island === 'hq' && isLive(r.session)),
  );

/** Successful result: the bounds check decides between `done` and `error` (FLEET.md "Kontrol"). */
async function settleOk(run: Run): Promise<void> {
  if (run.stopRequested || !isLive(run.session)) return;
  const step = settleStep(
    {
      turns: run.session.turns,
      step: routes.step(run.session),
      // the copy of a terminal job never read the islands' report form
      nudged: index.nudged.includes(run.session.id) || run.session.from !== undefined,
      before: run.nudgeBefore,
    },
    run.finalText,
    cfg.doneGate,
  );
  if (step.kind === 'nudge' && !run.stopRequested) return nudgeSession(run);
  // gates / parent resume / report-back all run below, once, on the final text
  if (step.kind === 'final') run.finalText = step.text;
  const after = await gitStatus();
  // sessions that ran beside it legitimately write in their own dirs: their prefixes are allowed too
  const allowed = [...runs.values()]
    .filter((r) => isLive(r.session) || (r.goneAt ?? Infinity) >= run.since)
    .flatMap((r) => r.writable);
  const bad =
    privateBroken(run.priv) ??
    policyBroken(run, run.policy, after) ??
    firstOutOfBounds(run.baseline, after, [...run.writable, ...allowed]);
  if (run.stopRequested || !isLive(run.session)) return;
  const gated = !bad && openGates(run);
  const patch: Partial<FleetSession> = bad
    ? { status: 'error', reason: `out-of-bounds write: ${bad}`, endedAt: Date.now() }
    : gated
      ? { status: 'waiting' }
      : { status: 'done', endedAt: Date.now() };
  patch.summary = summaryLine(run.finalText ?? '');
  patch.report = parseReport(run.finalText ?? '');
  patch.unfinished = gated || bad ? undefined : unfinished(run);
  publishSession(run, patch);
  if (!gated) finishRequest(run, bad ? 'error' : 'done');
}

/** TASK-764: what the report itself says is missing; undefined: nothing. Nothing is guessed from its text. */
function unfinished(run: Run): string | undefined {
  const { stated, missing } = summaryOf(run.finalText);
  if (missing !== undefined)
    return clipWords(tidyPaths(missing), CHAT.limits.gives) || ROUTE_RUN_WHY.unnamed;
  return !stated && routes.step(run.session) ? '' : undefined;
}

/**
 * Once the process is gone, however it ended: `settleOk` sees only a good result, and not what was
 * written after it. A definition that changed is named.
 */
async function checkPolicy(run: Run): Promise<void> {
  const { policy, priv } = run;
  const after = await gitStatus();
  const bad = privateBroken(priv) ?? policyBroken(run, policy, after);
  const reason = `out-of-bounds write: ${bad}`;
  if (!bad || run.policy !== policy || run.session.reason === reason) return;
  stderrLine(run, reason);
  if (isLive(run.session)) return;
  const wasDone = run.session.status === 'done';
  publishSession(run, { reason, ...(wasDone ? { status: 'error' as const } : {}) });
  if (wasDone) finishRequest(run, 'error');
}

/** The session's agent (TASK-734), looked up and checked again for every run. */
function asAgent(args: string[], island: FleetIsland, agent: string): string[] {
  return agent === 'default' ? args : withAgent(args, studio.agent(island, agent));
}

/**
 * Done gate (TASK-632): the session ended without `## Özet`, so instead of `done` it gets ONE
 * more turn (`--resume`, capped by `doneGate.nudgeMaxTurns`). Status stays `running`; the second
 * `result` lands in `settleOk` again, where `nudged` makes it final.
 */
async function nudgeSession(run: Run): Promise<void> {
  const s = run.session;
  index.nudged.push(s.id);
  run.nudgeBefore = run.finalText;
  writeIndex();
  pushLine(run, { kind: 'system', text: NUDGE_NOTICE }, Date.now());
  let sp: RunSpawn;
  try {
    sp = await spawnOf(s, loadManifest(s.island));
  } catch (e) {
    stderrLine(run, (e as Error).message);
    return settleOk(run);
  }
  if (closing || run.stopRequested || !isLive(run.session)) return;
  const project =
    s.project && !s.from ? loadProjects(home).find((p) => p.id === s.project) : undefined;
  if (project && !s.web) sp.args.push('--add-dir', project.dir);
  try {
    sp.args = withBudget(
      asAgent(sp.args, s.island, s.agent),
      routes.grant(s.requestId, s.id, 'again'),
    );
  } catch (e) {
    // its agent is gone or changed meanwhile, or its route has nothing left: the first report counts
    stderrLine(run, (e as Error).message);
    return settleOk(run);
  }
  Object.assign(run, {
    stream: newStreamState(),
    buf: '',
    gotResult: false,
    lastText: '',
    finalText: '',
    baseTurns: s.turns,
    baseCost: s.costUsd ?? 0,
  });
  const at = Date.now();
  publishSession(run, { runs: openRun(run.session, at) });
  appendRaw(run, userRecord(NUDGE_PROMPT, at));
  pushLine(run, { kind: 'user', text: NUDGE_PROMPT }, at);
  attachProc(
    run,
    claudeArgs({
      prompt: NUDGE_PROMPT,
      sessionId: s.id,
      resume: true,
      islandArgs: withMaxTurns(sp.args, cfg.doneGate.nudgeMaxTurns),
      locked: s.web !== undefined,
    }),
    sp.cwd,
    sp.env,
  );
}

/* ---------------------------------------------------------------- chains (M42, D-149) */

const stderrLine = (run: Run, text: string): void => {
  const at = Date.now();
  appendRaw(run, JSON.stringify({ type: 'bridge_stderr', at, text }));
  pushLine(run, { kind: 'stderr', text: text.slice(0, 400) }, at);
};

function islandNames(): { theme: FleetIsland; name: string }[] {
  return THEME_IDS.flatMap((theme) => {
    try {
      return [{ theme, name: loadManifest(theme).name }];
    } catch {
      return [];
    }
  });
}

function depthOf(s: FleetSession): number {
  let d = 0;
  for (let cur: FleetSession | undefined = s; cur?.parentId && d < 20; d++)
    cur = index.sessions.find((x) => x.id === cur?.parentId);
  return d;
}

/** Hand-offs in the run's final text become one round of pending gates (caps permitting); true = parent waits. */
function openGates(run: Run): boolean {
  const s = run.session;
  const coming = routes.covered(s);
  const handoffs = parseHandoffs(run.finalText, islandNames()).filter((h) => {
    if (coming.includes(h.island)) stderrLine(run, `devir rotada zaten var (${h.island})`);
    return !coming.includes(h.island);
  });
  if (!handoffs.length) return false;
  if (s.web) {
    // its text may be a page's: it asks nobody for anything
    stderrLine(run, WEB.noHandoff);
    return false;
  }
  if (childGatesClosed(s, loadManifest(s.island))) {
    pushLine(run, { kind: 'system', text: CHILD_GATES_CLOSED }, Date.now());
    return false;
  }
  const requestChildren =
    index.sessions.filter((x) => x.requestId === s.requestId && x.parentId).length +
    index.gates.filter((g) => g.requestId === s.requestId && g.status === 'pending').length;
  const plan = planGates(
    handoffs,
    { requestChildren, depth: depthOf(s), perMessage: maxPerMessage(s.island) },
    loadManifest(s.island),
  );
  for (const text of plan.rejected) stderrLine(run, text);
  if (!plan.open.length) return false;
  const summary = summaryOf(run.finalText);
  const round = randomUUID();
  const gates = plan.open.map((h): StoredGate => ({
    id: randomUUID(),
    requestId: s.requestId,
    fromSessionId: s.id,
    fromIsland: s.island,
    toIsland: h.island,
    prompt: h.prompt,
    status: 'pending',
    createdAt: Date.now(),
    parentSummary: summary.text,
    parentSummaryExplicit: summary.explicit,
    round,
  }));
  index.gates.push(...gates);
  for (const g of gates) publishGate(g);
  return true;
}

/** Gate outcome known (denied / child report): once the whole round is in, ONE resume of the parent. */
async function resolveGate(gate: StoredGate, report: string): Promise<void> {
  if (gate.status === 'denied' ? false : gate.report !== undefined) return;
  gate.report = report;
  writeIndex();
  publishGate(gate);
  const round = index.gates.filter(
    (g) => g.fromSessionId === gate.fromSessionId && g.round === gate.round,
  );
  if (round.some((g) => g.status === 'pending' || g.report === undefined)) return;
  const parent = index.sessions.find((x) => x.id === gate.fromSessionId);
  if (!parent || parent.status !== 'waiting') return;
  try {
    await sendSession(parent.id, roundPrompt(round.map((g) => g.report ?? '')), 'chain');
  } catch (e) {
    routes.stuck(parent.requestId, e);
    console.warn(`fleet: could not resume ${parent.id}: ${(e as Error).message}`);
  }
}

/** Child ended: its gate gets the report (or the failure variant). */
async function reportBack(child: Run, status: ReportStatus): Promise<void> {
  await child.cleared;
  const c = child.session;
  const gate = index.gates.find((g) => g.childId === c.id && g.status === 'allowed');
  if (!gate || gate.report !== undefined) return;
  const { text: body, missing } = summaryOf(child.finalText);
  const said = `${missing === undefined ? '' : `Durum: eksik — ${missing}\n`}${body || '(rapor boş)'}`;
  const text = status === 'done' ? (c.web ? WEB_PROMPT.data(said) : said) : (c.reason ?? '');
  await resolveGate(gate, reportBackPrompt(c.island, text, status));
}

async function decideGate(gateId: string, allow: boolean, page: boolean): Promise<void> {
  if (viewOnly(gateId)) throw new Error(`gate: ${VIEW_ONLY}`);
  const gate = index.gates.find((g) => g.id === gateId);
  if (!gate) throw new Error('gate: unknown gate');
  if (gate.status !== 'pending') throw new Error('gate: already decided');
  if (!page && routes.active(gate.requestId)) throw new Error(ROUTE_RUN_WHY.page);
  const parent = index.sessions.find((x) => x.id === gate.fromSessionId);
  if (!parent || parent.status !== 'waiting') throw new Error('gate: parent is not waiting');
  gate.status = allow ? 'allowed' : 'denied';
  gate.answeredAt = Date.now();
  publishGate(gate);
  if (!allow) return resolveGate(gate, reportBackPrompt(gate.toIsland, '', 'denied'));
  const req = index.requests.find((x) => x.id === gate.requestId);
  try {
    const child = await startSession(
      {
        type: 'start',
        ...childStart(gate, {
          requestTitle: req?.title ?? parent.title,
          parentSummary: gate.parentSummary ?? '',
          parentSummaryExplicit: gate.parentSummaryExplicit,
          // only while it is still registered: a removed project does not stop the hand-off
          project: loadProjects(home).find((p) => p.id === parent.project)?.id,
        }),
      },
      { gate },
    );
    gate.childId = child.id;
    writeIndex();
    publishGate(gate);
  } catch (e) {
    await resolveGate(gate, reportBackPrompt(gate.toIsland, (e as Error).message, 'error'));
  }
}

function finishRequest(run: Run, status: FleetRequest['status']): void {
  if (routes.has(run.session.requestId)) return; // the route says when its job is over
  const req = index.requests.find((x) => x.id === run.session.requestId);
  if (req && req.rootSessionId === run.session.id) publishRequest({ ...req, status });
}

let titleWarned = false;
function runTitleJob(run: Run): Promise<void> {
  return new Promise((done) => {
    if (closing) return done();
    const p = calm(
      spawn('claude', titleArgs(cfg.titleModel, run.prompt), {
        cwd: tmpdir(),
        env: runEnv(process.env),
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
    children.track(p);
    let out = '';
    const fail = (why: string): void => {
      if (!titleWarned) {
        titleWarned = true;
        console.warn(`fleet: title job failed (${why}); keeping the draft title`);
      }
      done();
    };
    p.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    p.on('error', (e) => fail(e.message));
    p.on('close', (code) => {
      const title = parseTitle(out);
      if (!title) return fail(`exit ${code}`);
      publishSession(run, { title });
      const req = requestWithTitle(index.requests, run.session, title);
      if (req) publishRequest(req);
      done();
    });
  });
}

function loadManifest(island: FleetIsland): IslandManifest {
  const file = resolve(ROOT, 'fleet/islands', island, 'island.json');
  if (!existsSync(file)) throw new Error(`island "${island}" has no island.json`);
  const manifest = parseManifestText(readFileSync(file, 'utf8'), island, cfg);
  const open = openAddDirs(ROOT, home.dir, manifest.addDirs);
  if (open.length) throw new Error(`island ${island}: addDirs "${open[0]}" opens the private data`);
  return manifest;
}

type RunSpawn = IslandSpawn & Partial<Pick<WebSpawn, 'env'>>;

/**
 * What a run of this session is started with: its island's profile, or the web one it began with. A copy
 * of a terminal job (TASK-763) works in that job's directory, as long as it belongs to a project.
 */
async function spawnOf(
  s: Pick<FleetSession, 'id' | 'web' | 'from' | 'cwd'>,
  manifest: IslandManifest,
): Promise<RunSpawn> {
  if (s.from) {
    const place = copyPlace(s.cwd, loadProjects(home));
    if (typeof place === 'string') throw new Error(CONTINUE.why[place]);
    return copySpawn(ROOT, manifest, home.dir, place.dir);
  }
  if (!s.web) return islandSpawn(ROOT, manifest, home.dir);
  return webSpawn({
    root: ROOT,
    manifest,
    home: home.dir,
    session: s.id,
    online: webEnabled(process.env) && manifest.web === true,
    hidden: await unpublished(ROOT, manifest),
  });
}

const withBudget = (args: string[], usd: number | undefined): string[] =>
  usd === undefined ? args : [...args, '--max-budget-usd', String(usd)];
/** A step of a route: the approved dollars end it, not the turns of a job started by hand. */
const asStep = (args: string[], m: IslandManifest): string[] =>
  withMaxTurns(args, Math.max(m.maxTurns, ROUTE_RUN.turns));

/**
 * `mark`: started by a schedule (TASK-733), as a route's step (TASK-741), by an allowed gate or as a copy
 * of a terminal job (TASK-763). Never read from a command.
 */
async function startSession(
  cmd: Extract<FleetCommand, { type: 'start' }>,
  mark: Partial<StepMark> & {
    schedule?: NonNullable<FleetSession['schedule']>;
    gate?: StoredGate;
    copy?: CopyMark;
  } = {},
): Promise<FleetSession> {
  const id = mark.sessionId ?? randomUUID();
  const now = Date.now();
  const manifest = loadManifest(cmd.island);
  const project = cmd.project ? loadProjects(home).find((p) => p.id === cmd.project) : undefined;
  if (cmd.project && !project) throw new Error(`proje bulunamadı: ${cmd.project}`);
  if (project && !writableDir(project.dir))
    throw new Error(`proje dizini yok ya da yazılamıyor: ${project.name}`);
  const agent = cmd.agent ?? 'default';
  // an agent file can bring tools and hooks of its own: such a session gets no web
  const { copy } = mark;
  const web =
    webEnabled(process.env) && manifest.web && agent === 'default' && !copy
      ? { opened: [] }
      : undefined;
  const origin = copy && { id: copy.id, title: copy.title };
  const sp = await spawnOf({ id, web, from: origin, cwd: copy?.dir ?? '' }, manifest);
  if (project && !web && !copy) sp.args.push('--add-dir', project.dir);
  const since = Date.now();
  const baseline = await gitStatus();
  sp.args = asAgent(sp.args, cmd.island, agent);
  const title = mark.route?.step ?? copy?.title ?? draftTitle(cmd.prompt);
  const requestId = cmd.requestId ?? randomUUID();
  // from here on nothing waits: what is asked now still holds when the process starts
  if (closing) throw new Error(CLOSING);
  const from = mark.gate?.fromSessionId;
  if (from && index.sessions.find((s) => s.id === from)?.status !== 'waiting')
    throw new Error('gate: parent is not waiting');
  copy?.check();
  if (mark.route) sp.args = asStep(sp.args, manifest);
  sp.args = withBudget(sp.args, routes.grant(requestId, id, mark.route ? 'step' : 'child'));
  const session: FleetSession = {
    id,
    island: cmd.island,
    agent,
    title,
    status: 'queued',
    startedAt: now,
    updatedAt: now,
    turns: 0,
    runs: [{ from: now }],
    requestId,
    cwd: sp.cwd,
    ...(project ? { project: project.id } : {}),
    ...(cmd.parentId ? { parentId: cmd.parentId } : {}),
    ...(mark.schedule ? { schedule: mark.schedule } : {}),
    ...(web ? { web } : {}),
    ...(origin ? { from: origin } : {}),
    // a copy's prompt quotes the terminal: the record keeps the user's answer only
    ...(copy ? { prompt: copy.answer } : {}),
    ...(!copy &&
    !mark.route &&
    !mark.gate &&
    !mark.schedule &&
    !cmd.parentId &&
    cmd.prompt.length <= PROMPT_KEEP
      ? { prompt: cmd.prompt }
      : {}),
    model: sp.args[sp.args.indexOf('--model') + 1],
  };
  const run: Run = {
    session,
    stream: newStreamState(),
    mem: [],
    nextSeq: 0,
    buf: '',
    gotResult: false,
    stopRequested: false,
    // it has one, and the title job would cost beside the cap
    titled: mark.route !== undefined || copy !== undefined,
    prompt: copy ? '' : cmd.prompt,
    lastText: '',
    finalText: '',
    writable: sp.writable,
    baseline,
    since,
    policy: policyState(baseline, stamp),
    priv: home.state(),
    lastPublish: 0,
    baseTurns: 0,
    baseCost: 0,
  };
  runs.set(id, run);
  upsertSession(index, session);
  if (!cmd.requestId || (mark.route && !index.requests.some((r) => r.id === requestId)))
    publishRequest({
      id: requestId,
      title: mark.route?.title ?? title,
      island: cmd.island,
      rootSessionId: id,
      createdAt: now,
      status: 'open',
    });
  writeIndex();
  broadcast({ type: 'session', session });
  if (copy) {
    appendRaw(run, userRecord(copy.answer, now));
    pushLine(run, { kind: 'user', text: clip(copy.answer) }, now);
  }

  attachProc(
    run,
    claudeArgs({
      prompt:
        project && !copy
          ? `${web ? WEB_PROMPT.project : `Proje: ${project.name} — ${project.dir}`}\n\n${cmd.prompt}`
          : cmd.prompt,
      sessionId: id,
      resume: false,
      islandArgs: sp.args,
      locked: web !== undefined,
      ...(copy ? { copyOf: copy.id } : {}),
    }),
    sp.cwd,
    sp.env,
  );
  // the terminal's job waits no more
  if (copy) terminal?.touch([]);
  return session;
}

function attachProc(run: Run, argv: string[], cwd: string, webEnv?: WebSpawn['env']): void {
  // the hook counts the run's calls here
  const count = webEnv && mkdtempSync(join(tmpdir(), 'fleet-web-'));
  const start = () =>
    calm(
      spawn('claude', argv, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: runEnv({
          ...process.env,
          // text from the web gets into the prompts of other sessions: an `@path` in it opens no file
          ...(webEnabled(process.env) || webEnv ? { CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1' } : {}),
          ...webEnv,
          ...(count ? { FLEET_WEB_CALLS: join(count, 'calls') } : {}),
        }),
      }),
    );
  let proc: ReturnType<typeof start>;
  try {
    proc = start();
  } catch (e) {
    // too long for an argument, or a character that none can hold; the message would quote the prompt
    if (count) rmSync(count, { recursive: true, force: true });
    Object.assign(run, { proc: undefined, closed: undefined, cleared: undefined });
    endRun(run, null, `spawn failed: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
    return;
  }
  if (count) proc.once('close', () => rmSync(count, { recursive: true, force: true }));
  children.track(proc);
  run.proc = proc;
  Object.assign(run, { checked: undefined, cleared: undefined, goneAt: undefined, settles: false });
  run.over = false;
  run.closed = new Promise((ok) => proc.once('close', ok));

  const guard = <T extends unknown[]>(fn: (...a: T) => void) => onlyCurrent(run, proc, fn);
  // decoded as streams: a Turkish letter can lie across two chunks
  proc.stdout.setEncoding('utf8').on(
    'data',
    guard((d: string) => {
      run.buf += d;
      let nl: number;
      while ((nl = run.buf.indexOf('\n')) >= 0) {
        const raw = run.buf.slice(0, nl);
        run.buf = run.buf.slice(nl + 1);
        handleStdoutLine(run, raw);
      }
    }),
  );
  proc.stderr.setEncoding('utf8').on(
    'data',
    guard((d: string) => {
      for (const text of d.split('\n')) {
        if (!text.trim()) continue;
        const at = Date.now();
        appendRaw(run, JSON.stringify({ type: 'bridge_stderr', at, text }));
        if (!isHookNoise(text)) pushLine(run, { kind: 'stderr', text: text.slice(0, 400) }, at);
      }
    }),
  );
  proc.on(
    'error',
    guard((e: Error) => endRun(run, null, `spawn failed: ${e.message}`)),
  );
  proc.on(
    'close',
    guard((code: number | null, signal: NodeJS.Signals | null) =>
      endRun(run, code, signal ?? undefined),
    ),
  );
}

/** Follow-up turn: `claude -p --resume <id>` with the first run's flags and cwd, same record. */
async function sendSession(
  sessionId: string,
  prompt: string,
  /**
   * `chain`: the bridge's own resume of a `waiting` parent (gate decided / child reported); `route`: a
   * step that was cut short (TASK-741).
   */
  by: 'user' | 'chain' | 'route' = 'user',
): Promise<FleetSession> {
  if (viewOnly(sessionId)) throw new Error(`send: ${VIEW_ONLY}`);
  const known = index.sessions.find((x) => x.id === sessionId);
  if (!known) throw new Error(`send: unknown session ${sessionId}`);
  const blocked = (s: FleetSession): string | undefined => {
    if (by === 'chain') return s.status === 'waiting' ? undefined : 'send: parent is not waiting';
    if (by === 'user' && routes.active(s.requestId)) return ROUTE_RUN_WHY.send;
    if (s.status === 'waiting') return 'send: önce bekleyen soruyu cevapla';
    return isLive(s) ? 'send: session is still running' : undefined;
  };
  const why = blocked(known);
  if (why) throw new Error(why);
  if (!prompt.trim()) throw new Error('send: prompt is required');
  // what is left of its last run is on its way out
  await runs.get(sessionId)?.cleared;
  if (by === 'user') copies?.again(known);
  const manifest = loadManifest(known.island);
  const sp = await spawnOf(known, manifest);
  if (by === 'route') sp.args = asStep(sp.args, manifest);
  const knownProject =
    known.project && !known.from
      ? loadProjects(home).find((p) => p.id === known.project)
      : undefined;
  if (knownProject && !known.web) sp.args.push('--add-dir', knownProject.dir); // not restored by --resume
  const since = Date.now();
  const baseline = await gitStatus();
  sp.args = asAgent(sp.args, known.island, known.agent);
  const policy = policyState(baseline, stamp);
  const priv = home.state();
  const cur = index.sessions.find((x) => x.id === sessionId);
  const raced = cur ? blocked(cur) : 'send: unknown session';
  if (!cur || raced) throw new Error(raced); // raced during the await
  if (by === 'user') copies?.again(cur);
  if (closing) throw new Error(CLOSING);
  sp.args = withBudget(
    sp.args,
    routes.grant(cur.requestId, sessionId, by === 'route' ? 'step' : 'again'),
  );
  let run = runs.get(sessionId);
  if (!run) {
    // after a bridge restart: rebuild seq and the cache window from the jsonl
    const file = runPath(RUNS, sessionId);
    const all = existsSync(file)
      ? reduceJsonl(readFileSync(file, 'utf8'), sessionId, cur.startedAt)
      : [];
    run = {
      session: cur,
      stream: newStreamState(),
      mem: all.slice(-MEM_LINES),
      nextSeq: all.length,
      buf: '',
      gotResult: false,
      stopRequested: false,
      titled: true,
      prompt,
      lastText: '',
      finalText: '',
      writable: sp.writable,
      baseline,
      since,
      policy,
      priv,
      lastPublish: 0,
      baseTurns: 0,
      baseCost: 0,
    };
    runs.set(sessionId, run);
  }
  index.nudged = index.nudged.filter((x) => x !== sessionId); // a new user turn may be nudged again
  Object.assign(run, {
    nudgeBefore: undefined,
    stream: newStreamState(),
    buf: '',
    gotResult: false,
    stopRequested: false,
    lastText: '',
    finalText: '',
    writable: sp.writable,
    baseline,
    since,
    policy,
    priv,
    lastPublish: 0,
    baseTurns: run.session.turns,
    baseCost: run.session.costUsd ?? 0,
  });
  const at = Date.now();
  appendRaw(run, userRecord(prompt, at));
  pushLine(run, { kind: 'user', text: clip(prompt) }, at);
  const runsNow = openRun(run.session, at); // before `endedAt` goes: it ends the old run
  const { endedAt: _e, reason: _r, unfinished: _u, ...rest } = run.session;
  run.session = { ...rest, runs: runsNow };
  publishSession(run, { status: 'running' });
  const req = index.requests.find((x) => x.id === cur.requestId);
  if (req && req.rootSessionId === sessionId && req.status !== 'open' && !routes.has(req.id))
    publishRequest({ ...req, status: 'open' });
  const locked = known.web !== undefined;
  attachProc(
    run,
    claudeArgs({ prompt, sessionId, resume: true, islandArgs: sp.args, locked }),
    sp.cwd,
    sp.env,
  );
  return run.session;
}

function endRun(run: Run, code: number | null, detail?: string): void {
  run.over = true;
  if (run.buf.trim()) handleStdoutLine(run, run.buf);
  run.buf = '';
  // a run without a `result` ends with its process
  const closed = closeRun(run.session.runs, Date.now());
  if (closed !== run.session.runs) publishSession(run, { runs: closed });
  run.checked = checkPolicy(run);
  void clear(run);
  if (!isLive(run.session)) {
    // result already settled it
    if (!run.stopRequested) return;
  }
  const now = Date.now();
  if (run.stopRequested) {
    endStopped(run);
  } else if (!run.gotResult && run.nudgeBefore !== undefined) {
    // the nudge turn died without a result: settle on the report we already have
    run.finalText = run.nudgeBefore;
    void settleOk(run);
  } else if (!run.gotResult) {
    const reason = `exit ${code ?? '?'}${detail ? ` (${detail})` : ''} without result`;
    publishSession(run, { status: 'error', endedAt: now, reason });
    finishRequest(run, 'error');
  }
}

function endStopped(run: Run): void {
  publishSession(run, { status: 'stopped', endedAt: Date.now(), reason: 'stopped by user' });
  finishRequest(run, 'stopped');
}

/** `down`: the bridge is shutting down, which ends processes and nothing that waits for the user. */
function stopSession(id: string, down = false): boolean {
  const run = runs.get(id);
  const known = index.sessions.find((s) => s.id === id);
  if (known && routes.stopStep(known)) return true;
  if (known?.status === 'waiting') {
    if (!down) return stopWaiting(known, run);
    return false;
  }
  if (!run || !run.proc || !isLive(run.session)) return false;
  run.stopRequested = true;
  if (run.over) {
    // its result is in, but not settled yet (`settleOk`): nobody else would end it any more
    endStopped(run);
    return true;
  }
  // what it started ends too, also what it does not end itself
  void clear(run, KILL_GRACE_MS);
  // SIGINT: Claude still writes a result, with the cost a route has to count
  run.proc.kill(routes.has(run.session.requestId) ? 'SIGINT' : 'SIGTERM');
  const timer = setTimeout(() => run.proc?.kill('SIGKILL'), KILL_GRACE_MS);
  run.proc.once('close', () => clearTimeout(timer));
  return true;
}

/**
 * TASK-745: a session that waits for a hand-off has no process to signal, and after a restart no run
 * either. Its open gates close as refused, without `resolveGate`: that would resume it.
 */
function stopWaiting(session: FleetSession, run: Run | undefined): boolean {
  const now = Date.now();
  if (run) run.stopRequested = true;
  for (const g of index.gates)
    if (g.fromSessionId === session.id && g.status === 'pending') {
      Object.assign(g, { status: 'denied', answeredAt: now });
      publishGate(g);
    }
  const end = { status: 'stopped' as const, endedAt: now, reason: 'stopped by user' };
  if (run) publishSession(run, end);
  else {
    const next = upsertSession(index, { ...session, ...end, updatedAt: now });
    writeIndex();
    broadcast({ type: 'session', session: next });
  }
  const req = index.requests.find((x) => x.id === session.requestId);
  if (req && req.rootSessionId === session.id && !routes.has(req.id))
    publishRequest({ ...req, status: 'stopped' });
  return true;
}

/* ---------------------------------------------------------------- scheduled tasks (TASK-733) */

const schedCfg = scheduleConfig(cfg, process.env);
const scheduler = schedCfg.enabled
  ? createScheduler({
      dir: RUNS,
      cfg: schedCfg,
      now: () => Date.now(),
      tz: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      sessions: () => index.sessions,
      project: (id) => {
        const p = loadProjects(home).find((x) => x.id === id);
        return !p ? 'unknown' : writableDir(p.dir) ? 'ok' : 'known';
      },
      start: (cmd, mark) => startSession({ type: 'start', ...cmd }, mark),
      publish: (schedules) => broadcast({ type: 'schedules', schedules }),
      // TASK-751
      morning: {
        enabled: chatEnabled(process.env),
        busy: () => chat.morning.busy(),
        input: (since) =>
          morningInput({
            now: Date.now(),
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
            since,
            sessions: allSessions(),
            gates: index.gates,
            routes: routes.list(),
            brands: loadBrands(home),
            chats: chat.spent(),
          }),
        run: (...a) => chat.morning.run(...a),
        status: (turn) => chat.morning.status(turn),
      },
    })
  : undefined;

/* ---------------------------------------------------------------- routes (TASK-741) */

/** Everything of a job ends: open gates close, processes are stopped, sessions that only wait too. */
function haltJob(requestId: string): void {
  const now = Date.now();
  for (const g of index.gates)
    if (g.requestId === requestId && g.status === 'pending') {
      Object.assign(g, { status: 'denied', answeredAt: now });
      publishGate(g);
    }
  // a parent comes before its children: when they end it is not waiting any more
  for (const s of index.sessions.filter((x) => x.requestId === requestId && isLive(x))) {
    const run = runs.get(s.id);
    const { proc } = run ?? {};
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      stopSession(s.id);
      if (s.status !== 'waiting') continue;
    }
    const end = { status: 'stopped' as const, endedAt: now, reason: 'stopped by user' };
    if (run) publishSession(run, end);
    else {
      const session = upsertSession(index, { ...s, ...end, updatedAt: now });
      writeIndex();
      broadcast({ type: 'session', session });
    }
  }
}

/** Islands a route can use now (TASK-740): not one whose manifest is broken. */
const stepIslands = (): ReturnType<typeof routeIslands> =>
  routeIslands(
    THEME_IDS.flatMap((theme) => {
      try {
        return [loadManifest(theme)];
      } catch {
        return [];
      }
    }),
  );

const routes = createRouteRunner({
  home,
  now: () => Date.now(),
  brands: () => loadBrands(home),
  projects: () => loadProjects(home),
  usable: writableDir,
  islands: stepIslands,
  stamp: (island) => islandStamp(ROOT, island),
  sessions: () => index.sessions,
  gates: () => index.gates,
  start: (cmd, mark) => startSession({ type: 'start', ...cmd }, mark),
  resume: (id, prompt) => sendSession(id, prompt, 'route'),
  known: (id) =>
    existsSync(runPath(RUNS, id)) &&
    readFileSync(runPath(RUNS, id), 'utf8').includes('"subtype":"init"'),
  drop(id) {
    if (!index.sessions.some((s) => s.id === id)) return;
    index.sessions = index.sessions.filter((s) => s.id !== id);
    runs.delete(id);
    writeIndex();
    broadcast({ type: 'drop', sessionId: id });
  },
  halt: haltJob,
  request(id, status) {
    const req = index.requests.find((r) => r.id === id);
    if (req && req.status !== status) publishRequest({ ...req, status });
  },
  publish: (run) => chat.route(run),
  over(run) {
    if (recordJob(home, loadBrands(home), run)) brandDesk.refresh(run.route.brand!);
  },
});

/* ---------------------------------------------------------------- agent and skill studio (TASK-734) */

const studio = createStudio({
  root: ROOT,
  enabled: studioEnabled(cfg, process.env),
  now: () => Date.now(),
  // the process, not the status: one whose result is in can still be running
  running: () =>
    [...runs.values()].filter(
      ({ proc: p }) => p?.pid !== undefined && p.exitCode === null && p.signalCode === null,
    ).length,
  inUse: (island, agent) =>
    index.sessions.some((s) => s.island === island && s.agent === agent && isLive(s)),
  publish: (state) => broadcast({ type: 'studio', studio: state }),
});

/* ---------------------------------------------------------------- brand knowledge (TASK-738) */

const brandDesk = createBrandDesk({
  home,
  learn: chatEnabled(process.env),
  now: () => Date.now(),
  env: process.env,
  track: children.track,
});

/* ---------------------------------------------------------------- chat (TASK-739) */

const chat = createChat({
  enabled: chatEnabled(process.env),
  home,
  claude: 'claude',
  claudeDir: process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
  brands: () => loadBrands(home),
  projects: () => loadProjects(home),
  cards: () =>
    loadBrands(home)
      .map((b) => brandCard(home, b))
      .join('\n'),
  islands: stepIslands,
  notes: () => researchNotes(ROOT),
  sessions: () => index.sessions,
  routes,
  now: () => Date.now(),
  wrote: (brand) => brandDesk.refresh(brand),
  track: children.track,
});

/* ---------------------------------------------------------------- commands + http */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Validate a `start` payload (WS command or REST body). */
function parseStart(v: unknown): Extract<FleetCommand, { type: 'start' }> | string {
  if (!isObj(v)) return 'start: body must be an object';
  if (typeof v.island !== 'string' || !(THEME_IDS as readonly string[]).includes(v.island))
    return `start: island must be one of ${THEME_IDS.join(', ')}`;
  if (typeof v.prompt !== 'string' || !v.prompt.trim()) return 'start: prompt is required';
  if (v.agent !== undefined && typeof v.agent !== 'string') return 'start: agent must be a name';
  if ([v.parentId, v.requestId].some((id) => typeof id === 'string' && viewOnly(id)))
    return `start: ${VIEW_ONLY}`;
  const parent = index.sessions.find((s) => s.id === v.parentId);
  if ([v.requestId, parent?.requestId].some((id) => typeof id === 'string' && routes.has(id)))
    return ROUTE_RUN_WHY.join;
  return {
    type: 'start',
    island: v.island as FleetIsland,
    prompt: v.prompt,
    ...(v.agent ? { agent: v.agent as string } : {}),
    ...(typeof v.parentId === 'string' ? { parentId: v.parentId } : {}),
    ...(typeof v.requestId === 'string' ? { requestId: v.requestId } : {}),
    ...(typeof v.project === 'string' && v.project ? { project: v.project } : {}),
  };
}

function handleCommand(ws: WebSocket, raw: string, client: StudioClient): void {
  const reply = (ev: FleetEvent): void => ws.send(JSON.stringify(ev));
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return reply({ type: 'error', message: 'malformed JSON' });
  }
  if (!isObj(v) || typeof v.type !== 'string')
    return reply({ type: 'error', message: 'command needs a "type"' });
  if (key.quotedIn(raw))
    return reply({
      type: 'error',
      message: KEY_QUOTED,
      command: v.type as FleetCommand['type'],
      ...(typeof v.sessionId === 'string' ? { sessionId: v.sessionId } : {}),
    });
  switch (v.type) {
    case 'start': {
      const cmd = parseStart(v);
      if (typeof cmd === 'string') return reply({ type: 'error', message: cmd, command: 'start' });
      startSession(cmd).catch((e: Error) =>
        reply({ type: 'error', message: e.message, command: 'start' }),
      );
      return;
    }
    case 'stop': {
      const { sessionId } = v;
      const no = (message: string): void =>
        reply({
          type: 'error',
          message: `stop: ${message}`,
          command: 'stop',
          ...(typeof sessionId === 'string' ? { sessionId } : {}),
        });
      if (typeof sessionId === 'string' && viewOnly(sessionId)) return no(VIEW_ONLY);
      if (typeof sessionId !== 'string' || !stopSession(sessionId)) no('no such live session');
      return;
    }
    case 'tail': {
      if (typeof v.sessionId !== 'string')
        return reply({ type: 'error', message: 'tail: sessionId required', command: 'tail' });
      const from = typeof v.from === 'number' ? v.from : 0;
      return reply({ type: 'lines', sessionId: v.sessionId, lines: linesFrom(v.sessionId, from) });
    }
    case 'send':
      if (typeof v.sessionId !== 'string' || typeof v.prompt !== 'string')
        return reply({
          type: 'error',
          message: 'send: sessionId and prompt required',
          command: 'send',
        });
      {
        const { sessionId } = v;
        sendSession(sessionId, v.prompt).catch((e: Error) =>
          reply({ type: 'error', message: e.message, command: 'send', sessionId }),
        );
      }
      return;
    case 'gate':
      if (typeof v.gateId !== 'string' || typeof v.allow !== 'boolean')
        return reply({
          type: 'error',
          message: 'gate: gateId and allow required',
          command: 'gate',
        });
      {
        const gateId = v.gateId;
        decideGate(gateId, v.allow, client.page).catch((e: Error) =>
          reply({ type: 'error', message: e.message, command: 'gate', gateId }),
        );
      }
      return;
    case 'schedule':
      try {
        if (!scheduler) throw new Error('zamanlanmış görevler kapalı');
        scheduler.command(v, client.page);
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message, command: 'schedule' });
      }
      return;
    case 'studio':
      try {
        studio.command(v, client);
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message, command: 'studio' });
      }
      return;
    case 'knowledge': // TASK-738
      try {
        brandDesk.command(v, client);
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message, command: 'knowledge' });
      }
      return;
    case 'terminal': // TASK-763
      if (copies) copies.command(v, client);
      else reply({ type: 'error', message: CONTINUE.refused.left, command: 'terminal' });
      return;
    case 'chat':
      try {
        chat.command(v, client);
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message, command: 'chat' });
      }
      return;
    default:
      return reply({ type: 'error', message: `unknown command "${v.type}"` });
  }
}

const CORS = {
  vary: 'origin',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { ...CORS, 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let s = '';
    req.setEncoding('utf8').on('data', (d: string) => {
      s += d;
      if (s.length > MAX_BODY) {
        fail(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => (key.quotedIn(s) ? fail(new Error(KEY_QUOTED)) : ok(s)));
    req.on('error', fail);
  });
}

const badBody = (e: unknown): { error: string } => ({
  error: (e as Error).message === KEY_QUOTED ? KEY_QUOTED : 'malformed JSON',
});

const publishBrands = (): void => {
  broadcast({ type: 'brands', brands: loadBrands(home) });
  chat.recipesChanged(); // TASK-750
};

const server = createServer((req, res) => {
  if (closing || !allowedRequest(req.headers)) {
    res.writeHead(closing ? 503 : 403).end();
    return;
  }
  if (req.headers.origin) res.setHeader('access-control-allow-origin', req.headers.origin);
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    // the body is not read; the connection goes with it
    if (!key.matches(requestKey(req.headers)))
      return res.writeHead(401, { ...CORS, connection: 'close' }).end();
    if (req.method === 'GET' && url.pathname === '/api/sessions')
      return json(res, 200, { sessions: allSessions(), requests: index.requests });
    if (req.method === 'GET' && url.pathname === '/api/gates')
      return json(res, 200, { gates: index.gates.map(publicGate) });
    if (req.method === 'GET' && url.pathname === '/api/kb/tree')
      return json(res, 200, kbTree(ROOT, cfg));
    if (req.method === 'GET' && url.pathname === '/api/kb/file') {
      const path = url.searchParams.get('path');
      if (!path) return json(res, 400, { error: 'path is required' });
      const doc = kbDoc(ROOT, cfg, path);
      return doc ? json(res, 200, doc) : json(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' && url.pathname === '/api/kb/search')
      return json(res, 200, { hits: kbSearch(ROOT, cfg, url.searchParams.get('q') ?? '') });
    if (req.method === 'GET' && url.pathname === '/api/projects')
      return json(res, 200, { projects: loadProjects(home) });
    if (req.method === 'POST' && url.pathname === '/api/projects') {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return json(res, 400, badBody(e));
      }
      try {
        const project = addProject(home, body);
        broadcast({ type: 'project', project });
        chat.recipesChanged();
        return json(res, 201, { project });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    const pm = /^\/api\/projects\/([a-z0-9-]+)$/.exec(url.pathname);
    if (req.method === 'DELETE' && pm) {
      if (!loadProjects(home).some((p) => p.id === pm[1]))
        return json(res, 404, { error: 'proje bulunamadı' });
      if (leaveBrand(home, pm[1])) publishBrands();
      const project = removeProject(home, pm[1])!;
      broadcast({ type: 'project', project, removed: true });
      chat.recipesChanged();
      return json(res, 200, { project });
    }
    const bm = /^\/api\/brands(?:\/([a-z0-9-]+))?$/.exec(url.pathname);
    if (bm && !bm[1] && req.method === 'GET') return json(res, 200, { brands: loadBrands(home) });
    if (bm && req.method === (bm[1] ? 'PATCH' : 'POST')) {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return json(res, 400, badBody(e));
      }
      try {
        const brand = saveBrand(home, body, bm[1]);
        if (!brand) return json(res, 404, { error: 'marka bulunamadı' });
        publishBrands();
        return json(res, bm[1] ? 200 : 201, { brand, brands: loadBrands(home) });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    if (bm?.[1] && req.method === 'DELETE') {
      const brand = removeBrand(home, bm[1]);
      if (!brand) return json(res, 404, { error: 'marka bulunamadı' });
      publishBrands();
      return json(res, 200, { brand, brands: loadBrands(home) });
    }
    const m = /^\/api\/sessions\/([^/]+)\/lines$/.exec(url.pathname);
    if (req.method === 'GET' && m)
      return json(res, 200, {
        lines: linesFrom(m[1], Number(url.searchParams.get('from') ?? 0) || 0),
      });
    const sm = /^\/api\/sessions\/([^/]+)\/send$/.exec(url.pathname);
    if (req.method === 'POST' && sm) {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return json(res, 400, badBody(e));
      }
      const prompt = isObj(body) && typeof body.prompt === 'string' ? body.prompt : '';
      try {
        return json(res, 200, { session: await sendSession(sm[1], prompt) });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/start') {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return json(res, 400, badBody(e));
      }
      const cmd = parseStart(body);
      if (typeof cmd === 'string') return json(res, 400, { error: cmd });
      try {
        return json(res, 200, { session: await startSession(cmd) });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    json(res, 404, { error: 'not found' });
  })().catch((e: Error) => json(res, 500, { error: e.message }));
});

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_BODY,
  path: FLEET_WS_PATH,
  verifyClient: ({ req }: { req: IncomingMessage }) => !closing && allowedRequest(req.headers),
  // never the key, which is offered beside it
  handleProtocols: (offered) => offered.has(FLEET_WS_PROTOCOL) && FLEET_WS_PROTOCOL,
});
let refused = 0;
/** A page cannot see why a handshake failed, so the socket opens and is closed with a code of its own. */
function refuse(ws: WebSocket): void {
  ws.on('error', () => {});
  if (refused >= REFUSED_MAX) return ws.terminate();
  refused++;
  const timer = setTimeout(() => ws.terminate(), REFUSED_MS);
  ws.on('close', () => {
    refused--;
    clearTimeout(timer);
  });
  ws.close(FLEET_REFUSED);
}
wss.on('connection', (ws, req) => {
  if (!key.matches(socketKey(req.headers))) return refuse(ws);
  clients.add(ws);
  const client: StudioClient = {
    page: req.headers.origin !== undefined,
    reply: (ev) => ws.send(JSON.stringify(ev)),
  };
  ws.on('close', () => {
    clients.delete(ws);
    studio.leave(client);
    brandDesk.leave(client);
    chat.leave(client);
  });
  // a message over the limit ends its own connection, not the bridge
  ws.on('error', () => clients.delete(ws));
  ws.on('message', (d) => handleCommand(ws, d.toString(), client));
  const snap: FleetEvent = {
    type: 'snapshot',
    bridge: {
      version: FLEET_PROTOCOL_VERSION,
      root: ROOT,
      startedAt,
      terminal: termCfg.enabled
        ? { windowHours: termCfg.windowHours, maxSessions: termCfg.maxSessions }
        : null,
    },
    sessions: allSessions(),
    requests: index.requests,
    gates: index.gates.map(publicGate),
    projects: loadProjects(home),
    brands: loadBrands(home),
    schedules: scheduler?.state() ?? offState(schedCfg),
    studio: studio.state(),
    knowledge: brandDesk.info(),
    chat: chat.state(client),
  };
  ws.send(JSON.stringify(snap));
  chat.join(client);
});

server.listen(cfg.port, HOST, () => {
  const toFile = ((): boolean => {
    try {
      return fstatSync(1).isFile();
    } catch {
      return false;
    }
  })();
  console.info(
    [
      `fleet bridge: port ${cfg.port}`,
      ...(toFile
        ? [
            'Panel bağlantısı yazılmadı: bu çıktı bir dosyaya gidiyor, onu adalar da okuyabilir.',
            'Bridge’i bir terminal penceresinde `pnpm bridge` ile başlat.',
          ]
        : [
            'Paneli bu bağlantıyla aç (yalnız bu başlatma için geçerli, kimseyle paylaşma):',
            `  ${key.link(cfg.port)}`,
            'Sayfa `pnpm dev` ile açılıyorsa bağlantıda 4173 yerine 5173 yaz.',
          ]),
    ].join('\n'),
  );
  // only now: a second bridge that could not take the port must not start or write anything
  writeIndex();
  home.sweep();
  // before anything can go on with their sessions
  const lost = children.reap();
  if (lost) console.warn(`fleet: ended ${lost} claude processes of a bridge that was killed`);
  routes.start();
  chat.start();
  if (scheduler) {
    scheduler.start();
    console.info(`fleet schedule: on, at most ${schedCfg.maxPerDay} automatic starts a day`);
  }
  const haiku = process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL;
  if (haiku && !haiku.includes('haiku'))
    console.warn(`fleet: titles and the morning summary run on ${haiku}, which may cost more`);
  if (!terminal) return;
  const t0 = performance.now();
  terminal.start();
  console.info(
    `fleet terminal: ${terminal.sessions().length} sessions, first scan ${Math.round(performance.now() - t0)} ms`,
  );
});

/** The port stays taken until the last process is gone: until then the files are this bridge's. */
const shutdown = (): void => {
  if (closing) return;
  closing = true;
  for (const c of clients) c.terminate();
  chat.close();
  routes.close();
  scheduler?.stop();
  terminal?.stop();
  brandDesk.stop();
  for (const id of runs.keys()) stopSession(id, true);
  const from = Date.now();
  setInterval(() => {
    const ms = Date.now() - from;
    if (ms < 300 || (children.alive() && ms < KILL_GRACE_MS)) return;
    children.kill();
    process.exit(0);
  }, 50);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
