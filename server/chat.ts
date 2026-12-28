/**
 * Conversations with a brand's agent or the general one (TASK-739): `chats/<id>.json` in the private
 * home, one file each, and the `claude -p` process of a turn. Not a job: nothing here reaches the
 * fleet index, `fleet/runs/` or another session.
 *
 * The files stay outside `brands/`, so no agent has them in a directory it may read. What was written
 * (message, answer) is kept, the raw stream is not. Nothing starts by itself: a turn that was running
 * when the bridge went down is marked `interrupted`, a lost session waits for the next message.
 *
 * Every turn of a brand's chat gets the brand's finished routes (`brand-history.ts`), and its answer may
 * propose facts that only the user's "Ekle" writes (`chat-facts.ts`, TASK-747).
 *
 * One conversation of the general agent is the morning summary's (`MORNING.id`, TASK-751). Its summaries
 * are turns the scheduler starts through `morning`, with a process and a session of their own; what the
 * user writes there is an ordinary turn.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  CHAT,
  CHAT_PROMPT,
  RECIPE_TURN,
  RECIPE_WHY,
  ROUTE_RUN_WHY,
  ROUTE_WHY,
} from '../src/content/chat.ts';
import { BRAND } from '../src/content/brand.ts';
import { MORNING, MORNING_PROMPT } from '../src/content/morning.ts';
import { SECTION_IDS } from '../src/fleet/brand-file.ts';
import {
  draftTitle,
  type ChatClosed,
  type ChatEvent,
  type ChatFact,
  type ChatState,
  type ChatTurn,
  type FleetBrand,
  type FleetChat,
  type FleetProject,
  type FleetRecipe,
  type FleetSession,
  type RouteRun,
} from '../src/fleet/protocol.ts';
import { historyBlock, plain } from './brand-history.ts';
import { readBrandFile } from './brand-knowledge.ts';
import { readAnswer, type ReadAnswer } from './chat-answer.ts';
import { addFact, offerFacts } from './chat-facts.ts';
import { calm, runEnv } from './claude-process.ts';
import { chatSpawn, type ChatDisk, type ChatSpawn } from './chat-spawn.ts';
import { morningSpawn, type ChatSpend } from './morning.ts';
import { realPath, type PrivateHome } from './private.ts';
import {
  readRecipes,
  recipeProposal,
  recipeView,
  recipeWhy,
  removeRecipe,
  saveRecipe,
  type Recipe,
} from './recipes.ts';
import { notesFor, type ResearchNote } from './research-notes.ts';
import { ownCost } from './resume.ts';
import {
  brandProjects,
  checkProposal,
  isRoute,
  isYoung,
  type RouteContext,
  type RouteIsland,
} from './route-rules.ts';
import type { RouteRunner } from './route-runner.ts';
import type { MorningRunner } from './scheduler.ts';
import { clip, newStreamState, reduceEvent, type ResultInfo } from './stream.ts';
import type { StudioClient } from './studio.ts';

const W = CHAT.why;
const DIR = 'chats';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** One connection. `page`: it came with a browser's `Origin` (already checked to be local). */
export type ChatClient = StudioClient;

export interface ChatOptions {
  enabled: boolean;
  home: PrivateHome;
  /** The program a turn runs. No default: a test must name its fake. */
  claude: string;
  /** Claude Code's own directory (`~/.claude`). */
  claudeDir: string;
  brands(): readonly FleetBrand[];
  projects(): readonly FleetProject[];
  /** The one-page cards of all brands, for the general agent (TASK-738). */
  cards(): string;
  /** TASK-740: the islands a route can use, the research notes and the sessions to estimate from. */
  islands(): readonly RouteIsland[];
  notes(): readonly ResearchNote[];
  sessions(): readonly FleetSession[];
  /** Runs what the user approves here (TASK-741). */
  routes: Pick<RouteRunner, 'list' | 'approve' | 'stop' | 'go' | 'busy' | 'forget'>;
  now(): number;
  /** "Ekle" wrote into this brand's `BRAND.md`. */
  wrote?(brand: string): void;
  /** Every process that is started (`children.ts`). */
  track?(proc: ChildProcess): void;
  limits?: Partial<Record<keyof typeof CHAT.limits, number>>;
}

export interface Chat {
  /** Reads the stored conversations. Call it once the port is taken: it marks interrupted turns. */
  start(): void;
  state(client: ChatClient): ChatState;
  /** From now on this connection hears of changes, if it is a page. */
  join(client: ChatClient): void;
  leave(client: ChatClient): void;
  /** A `chat` command, not validated yet; throws with the message the panel shows. */
  command(v: Record<string, unknown>, client: ChatClient): void;
  /** An approved route is new or changed: to the pages. */
  route(run: RouteRun): void;
  /** Brands or projects changed, and with them what a recipe can do: the list to the pages. */
  recipesChanged(): void;
  /** TASK-751: the summary's turns. Only the scheduler calls `run`. */
  morning: Pick<MorningRunner, 'busy' | 'run' | 'status'>;
  /** Every turn that ended, for the cost in the summary. */
  spent(): ChatSpend[];
  /** A Claude session of a conversation. */
  owns(sessionId: string): boolean;
  /** The bridge goes down: ends what runs. */
  close(): void;
}

/** `chats/<id>.json`. */
interface Stored {
  id: string;
  brand?: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  turns: ChatTurn[];
  costUsd: number;
  costOpen?: true;
  closed?: ChatClosed[];
  /** Claude's session to resume; unset: the next turn opens a new one and tells it what was said. */
  session?: string;
  /** `total_cost_usd` of that session so far. */
  sessionCost: number;
  /** A turn since then ended without its cost: the next difference is not one turn's. */
  gap?: true;
  /** Hash of the context (brand, directories, cards) the session was given. */
  seen?: string;
  /** Turn id → the stamp of `BRAND.md` its open facts stand on. */
  bases?: Record<string, string>;
  /** `FleetChat.unread`. */
  unread?: true;
}

interface Run {
  proc: ChildProcess;
  turn: ChatTurn;
  session: string;
  resume: boolean;
  /** Hash of the context this turn sent or the session already has. */
  context: string;
  timer?: NodeJS.Timeout;
  halted?: 'stopped' | 'time';
  /** Claude reported the session. */
  init: boolean;
  text: string;
  stderr: string;
  result?: ResultInfo;
  structured?: unknown;
  over: boolean;
  /** Set: a morning summary; told once how it ended. */
  summary?: Parameters<MorningRunner['run']>[3];
}

export const chatDisk: ChatDisk = {
  real: realPath,
  isDir(path) {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  },
  names(dir) {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
  links(dir) {
    const out: string[] = [];
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const path = join(d, e.name);
        if (e.isDirectory()) walk(path);
        else if (e.isSymbolicLink()) out.push(realpathSync.native(path));
      }
    };
    try {
      if (chatDisk.isDir(dir)) walk(dir);
    } catch {
      out.push('/'); // cannot be looked at, or a link that leads nowhere yet: not safe
    }
    return out;
  },
};

const isFacts = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.length <= CHAT.limits.facts &&
  (v as Partial<ChatFact>[]).every(
    (f) =>
      typeof f?.text === 'string' &&
      SECTION_IDS.includes(f.section!) &&
      (f.state === undefined || ['added', 'known', 'skipped'].includes(f.state)),
  );

const isStored = (v: unknown, id: string): v is Stored => {
  const c = (v ?? {}) as Record<string, unknown>;
  return (
    c.id === id &&
    (c.brand === undefined || typeof c.brand === 'string') &&
    typeof c.title === 'string' &&
    [c.createdAt, c.updatedAt, c.costUsd, c.sessionCost].every((n) => typeof n === 'number') &&
    Array.isArray(c.turns) &&
    c.turns.length > 0 &&
    (c.turns as Partial<ChatTurn>[]).every(
      (t) => typeof t?.id === 'string' && typeof t.prompt === 'string',
    )
  );
};

export function createChat(o: ChatOptions): Chat {
  const L = { ...CHAT.limits, ...o.limits };
  const chats = new Map<string, Stored>();
  const runs = new Map<string, Run>();
  const pages = new Set<ChatClient>();

  const save = (c: Stored): void =>
    o.home.write(`${DIR}/${c.id}.json`, `${JSON.stringify(c, null, 2)}\n`);
  /** For a change that is a fact already: memory keeps it when the disk does not take it. */
  const keep = (c: Stored): void => {
    try {
      save(c);
    } catch (e) {
      console.error(`fleet chat: not written (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    }
  };
  const view = (c: Stored): FleetChat => ({
    id: c.id,
    ...(c.brand !== undefined ? { brand: c.brand } : {}),
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    turns: c.turns.length,
    status: c.turns[c.turns.length - 1].status,
    costUsd: c.costUsd,
    ...(c.costOpen ? { costOpen: true as const } : {}),
    ...(c.closed?.length ? { closed: c.closed } : {}),
    ...(c.unread ? { unread: true as const } : {}),
  });
  const publish = (ev: ChatEvent): void => {
    for (const p of pages) p.reply(ev);
  };
  const changed = (c: Stored, turn: ChatTurn): void => {
    c.updatedAt = o.now();
    publish({ type: 'chat', chat: view(c), turn });
  };

  /* -------------------------------------------------------------- what the agent is sent */

  function contextOf(c: Stored, plan: ChatSpawn): string {
    const T = CHAT_PROMPT;
    const brand = o.brands().find((b) => b.id === c.brand);
    const name = (id: string): string => o.projects().find((p) => p.id === id)?.name ?? id;
    const cards = brand ? '' : o.cards().trim();
    return [
      brand ? T.brand(brand.name, brand.note ?? '') : T.general,
      brand
        ? T.facts({
            sections: SECTION_IDS.map((id) => [id, BRAND.sections[id].heading] as const),
            facts: L.facts,
            chars: BRAND.factMax,
          })
        : '',
      plan.open.length ? [T.dirs, ...plan.open.map((d) => `- ${d.name}: ${d.dir}`)].join('\n') : '',
      plan.closed.length
        ? [T.closed, ...plan.closed.map((x) => `- ${name(x.project)}: ${CHAT.closed[x.why]}`)].join(
            '\n',
          )
        : '',
      brand ? '' : `<kartlar>\n${cards ? clipEnd(cards, L.cards) : T.noCards}\n</kartlar>`,
      T.route({
        islands: o.islands(),
        limits: L,
        notes: notesOf(c)
          .filter((n) => isYoung(n.at, o.now(), L.noteDays))
          .slice(0, L.notes)
          .map((n) => ({ ...n, day: new Date(n.at).toISOString().slice(0, 10) })),
        projects: projectsOf(brand?.id),
        ...(brand ? {} : { brands: o.brands().map((b) => ({ ...b, projects: projectsOf(b.id) })) }),
      }),
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  const projectsOf = (brand?: string): string[] => brandProjects(o.brands(), o.projects(), brand);
  const notesOf = (c: Pick<Stored, 'brand'>): ResearchNote[] =>
    notesFor(o.notes(), o.brands(), c.brand);
  /** TASK-740: what the turn gets for a proposal, a route or the reason why there is none. */
  function routeOf(c: Stored, proposal: unknown): Pick<ChatTurn, 'route' | 'routeRefused'> {
    // runs when a process has ended: nobody is there to catch what a broken file throws
    try {
      const got = checkProposal(proposal, contextFor(c));
      return got.route ? { route: got.route } : { routeRefused: got.why };
    } catch {
      return { routeRefused: ROUTE_WHY.failed };
    }
  }
  const contextFor = (c: Pick<Stored, 'brand' | 'turns'>): RouteContext => ({
    islands: o.islands(),
    brand: c.brand,
    brands: o.brands().map((b) => b.id),
    projects: projectsOf,
    known: (brand) =>
      Object.values(readBrandFile(o.home, brand).sections ?? {}).some((s) => s.trim() !== ''),
    notes: notesOf(c),
    said: c.turns.map((t) => t.prompt),
    sessions: o.sessions(),
    now: o.now(),
    limits: L,
  });
  const clipEnd = (s: string, max: number): string =>
    s.length <= max ? s : `${s.slice(0, max - 1)}…`;
  /** What was said so far, for a session that does not know it; the newest part when it is long. */
  function recapOf(c: Stored): string {
    const said = c.turns.slice(0, -1).flatMap((t) => {
      if (t.auto) return t.reply ? [`${MORNING_PROMPT.recap}: ${plain(t.reply, L.reply)}`] : [];
      return [
        `${CHAT_PROMPT.user}: ${t.prompt}`,
        ...(t.reply ? [`${CHAT_PROMPT.agent}: ${t.reply}`] : []),
        ...(t.question ? [`${CHAT_PROMPT.agent}: ${t.question.text}`] : []),
        // "change step 2" needs the steps; a recipe's route was never said by an agent
        ...(t.route ? [CHAT_PROMPT.recapRoute(t.route.title, t.route.steps)] : []),
      ];
    });
    const text = said.join('\n\n');
    return (
      text && `${CHAT_PROMPT.recap}\n\n${text.length > L.recap ? '…' : ''}${text.slice(-L.recap)}`
    );
  }

  /* -------------------------------------------------------------- one turn */

  /** Everything that can refuse comes first; after `save` the turn exists. */
  function begin(c: Stored, prompt: string): void {
    if (runs.has(c.id)) throw new Error(W.busy);
    if (runs.size >= L.running) throw new Error(W.cap(L.running));
    if (c.turns.length >= L.turns) throw new Error(W.turns(L.turns));
    const session = c.session ?? randomUUID();
    const plan = chatSpawn({
      home: o.home.dir,
      claudeDir: o.claudeDir,
      brand: c.brand,
      brands: o.brands(),
      projects: o.projects(),
      session,
      resume: c.session !== undefined,
      disk: chatDisk,
    });
    const about = contextOf(c, plan);
    const context = createHash('sha256').update(about).digest('hex');
    const now = o.now();
    const turn: ChatTurn = { id: randomUUID(), prompt, status: 'running', at: now };
    const next: Stored = { ...c, turns: [...c.turns, turn], updatedAt: now, closed: plan.closed };
    // never starts with the user's own text: a leading `/` would be a command
    const input = [
      c.seen === context ? '' : `<bağlam>\n${about}\n</bağlam>`,
      c.session === undefined && c.turns.length ? recapOf(next) : '',
      // every turn: a route can end between two messages
      historyBlock(o.home, o.brands(), c.brand, L.history),
      `<mesaj>\n${prompt}\n</mesaj>`,
    ];
    try {
      mkdirSync(plan.cwd, { recursive: true, mode: 0o700 });
      save(next);
    } catch {
      throw new Error(W.disk); // the system's own message names a private path
    }
    Object.assign(c, next);
    chats.set(c.id, c);
    run(c, turn, plan, { session, context, input: input.filter(Boolean).join('\n\n') });
    changed(c, turn);
  }

  function run(
    c: Stored,
    turn: ChatTurn,
    plan: ChatSpawn,
    x: { session: string; context: string; input: string; summary?: Run['summary'] },
  ): void {
    const proc = calm(
      spawn(o.claude, plan.args, {
        cwd: plan.cwd,
        env: runEnv({ ...process.env, ...plan.env }),
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    );
    o.track?.(proc);
    const r: Run = {
      proc,
      turn,
      session: x.session,
      resume: c.session !== undefined && !x.summary,
      context: x.context,
      ...(x.summary ? { summary: x.summary } : {}),
      init: false,
      text: '',
      stderr: '',
      over: false,
    };
    runs.set(c.id, r);
    r.timer = setTimeout(() => halt(r, 'time'), r.summary ? MORNING.turnMs : L.turnMs);
    const stream = newStreamState();
    let buf = '';
    const line = (raw: string): void => {
      if (r.over || !raw.trim()) return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      const got = reduceEvent(stream, ev);
      if (got.init && !r.init) {
        r.init = true;
        if (!r.resume && !r.summary)
          Object.assign(c, { session: r.session, sessionCost: 0, gap: undefined });
        // on disk now, so that a bridge that dies can go on with this session
        keep(c);
      }
      if (got.assistantText) r.text = got.assistantText;
      const tool = got.lines.filter((l) => l.kind === 'tool_use').at(-1)?.tool;
      if (tool && tool !== 'StructuredOutput' && tool !== turn.doing) {
        turn.doing = tool;
        changed(c, turn);
      }
      if (got.result) {
        r.result = got.result;
        r.structured = ev.structured_output;
        clearTimeout(r.timer);
        r.timer = setTimeout(() => signals(r, ['SIGTERM', 'SIGKILL']), L.lingerMs);
      }
    };
    // decoded as a stream: a letter can lie across two chunks
    proc.stdout.setEncoding('utf8').on('data', (d: string) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      lines.forEach(line);
    });
    proc.stderr
      .setEncoding('utf8')
      .on('data', (d: string) => (r.stderr = (r.stderr + d).slice(-2000)));
    proc.stdin.on('error', () => undefined); // it can end before it has read everything
    proc.stdin.end(x.input);
    const end = (failed: boolean): void => {
      line(buf);
      buf = '';
      finish(c, r, failed);
    };
    proc.on('error', () => end(true));
    proc.on('close', () => end(false));
    // something it started may hold the pipes open
    proc.on('exit', () => setTimeout(() => end(false), 1000).unref());
  }

  /** One after the other until the process is gone. */
  function signals(r: Run, list: NodeJS.Signals[]): void {
    clearTimeout(r.timer);
    if (r.over || !list.length) return;
    r.proc.kill(list[0]);
    r.timer = setTimeout(() => signals(r, list.slice(1)), L.graceMs);
  }
  /** SIGINT first: only then Claude still writes a result, with what the turn cost. */
  function halt(r: Run, why: 'stopped' | 'time'): void {
    if (r.halted) return;
    r.halted = why;
    signals(r, ['SIGINT', 'SIGTERM', 'SIGKILL']);
  }

  const cutShort = (r: Pick<Run, 'summary'>): Partial<Stored> => ({
    costOpen: true,
    ...(r.summary ? {} : { gap: true }),
  });
  function addCost(c: Stored, r: Run): void {
    const total = r.result?.costUsd;
    // an error result can carry a zero instead of the total
    const own =
      r.result && (r.result.ok || total)
        ? ownCost(r.summary ? 0 : c.sessionCost, r.result).costUsd
        : undefined;
    if (own === undefined || total === undefined) {
      if (r.init || r.result) Object.assign(c, cutShort(r));
      return;
    }
    if (r.summary) {
      // a session of its own: the bill of the conversation's session does not change
      r.turn.costUsd = total;
      c.costUsd = Math.round((c.costUsd + total) * 1e6) / 1e6;
      return;
    }
    if (!c.gap) r.turn.costUsd = own;
    c.gap = undefined;
    c.sessionCost = total;
    c.costUsd = Math.round((c.costUsd + own) * 1e6) / 1e6;
  }

  function finish(c: Stored, r: Run, spawnFailed: boolean): void {
    if (r.over) return;
    r.over = true;
    clearTimeout(r.timer);
    runs.delete(c.id);
    const { turn, result, text } = r;
    addCost(c, r);
    delete turn.doing;
    turn.endedAt = o.now();
    const fail = (reason: NonNullable<ChatTurn['reason']>, detail = ''): void => {
      Object.assign(turn, { status: 'error', reason });
      if (detail.trim()) turn.detail = clip(detail, 300);
    };
    const noShape = result?.subtype === 'error_max_structured_output_retries' && text.trim();
    // a halted turn counts as answered only when the whole answer was there
    if ((result?.ok && (!r.halted || r.structured !== undefined)) || (noShape && !r.halted)) {
      const prose = result?.text.trim() || text;
      // a summary is text and nothing else, whatever it looks like
      const { proposal, facts, ...a }: ReadAnswer = r.summary
        ? { reply: clipEnd(prose, MORNING.limits.reply) }
        : readAnswer(result?.ok ? r.structured : undefined, prose);
      if (a.reply.trim()) {
        Object.assign(
          turn,
          { status: 'done' },
          a,
          proposal === undefined ? {} : routeOf(c, proposal),
          factsOf(c, turn, facts),
        );
        c.seen = r.context;
        // the session does not know it: the next message opens a new one, which is told
        if (r.summary) Object.assign(c, { session: undefined, seen: undefined, unread: true });
      } else fail('failed');
    } else {
      if (r.halted === 'stopped') turn.status = 'stopped';
      else if (r.halted === 'time') fail('time');
      else if (spawnFailed) fail('spawn');
      else if (r.resume && !r.init) {
        // its transcript is gone (Claude deletes old ones): the next message opens a new session
        fail('lost', r.stderr);
        Object.assign(c, { session: undefined, seen: undefined });
      } else if (result?.subtype === 'error_max_budget_usd') fail('budget');
      else if (result?.subtype === 'error_max_turns') fail('steps');
      else fail('failed', result?.text || r.stderr.trim().split('\n').at(-1));
      if (text.trim()) turn.reply = clipEnd(text, L.reply);
    }
    changed(c, turn);
    keep(c);
    r.summary?.({
      status: turn.status,
      ...(turn.costUsd !== undefined ? { costUsd: turn.costUsd } : {}),
    });
  }

  /* -------------------------------------------------------------- the morning summary (TASK-751) */

  const morning: Chat['morning'] = {
    busy: () => runs.has(MORNING.id) || runs.size >= L.running,
    status: (turn) => chats.get(MORNING.id)?.turns.find((t) => t.id === turn)?.status,
    run(id, input, capUsd, over) {
      if (!o.enabled) throw new Error(W.off);
      if (morning.busy()) throw new Error(W.busy);
      const old = chats.get(MORNING.id);
      // a file that could not be read is not written over
      if (!old && o.home.has(`${DIR}/${MORNING.id}.json`)) throw new Error(W.unread);
      if (!old && chats.size >= L.chats) throw new Error(W.full(L.chats));
      if (old?.brand !== undefined) throw new Error(W.input);
      const now = o.now();
      const c: Stored = old ?? {
        id: MORNING.id,
        title: MORNING.title,
        createdAt: now,
        updatedAt: now,
        turns: [],
        costUsd: 0,
        sessionCost: 0,
      };
      // it comes every day: the oldest summary makes room, never something the user wrote
      const oldest = c.turns.length >= L.turns ? c.turns.findIndex((t) => t.auto) : -1;
      const turns = c.turns.filter((_, i) => i !== oldest);
      if (turns.length >= L.turns) throw new Error(W.turns(L.turns));
      const session = randomUUID();
      const plan = morningSpawn({ home: o.home.dir, session, capUsd, disk: chatDisk });
      const turn: ChatTurn = {
        id,
        prompt: MORNING.title,
        auto: true,
        status: 'running',
        at: now,
      };
      const next: Stored = { ...c, turns: [...turns, turn], updatedAt: now };
      try {
        mkdirSync(plan.cwd, { recursive: true, mode: 0o700 });
        save(next);
      } catch {
        throw new Error(W.disk);
      }
      Object.assign(c, next);
      chats.set(c.id, c);
      run(c, turn, plan, { session, context: '', input, summary: over });
      changed(c, turn);
    },
  };

  /* -------------------------------------------------------------- facts (TASK-747) */

  /** The general agent proposes none. */
  function factsOf(c: Stored, turn: ChatTurn, proposed: unknown): Partial<ChatTurn> {
    if (c.brand === undefined || !o.brands().some((b) => b.id === c.brand)) return {};
    // runs when a process has ended: nobody is there to catch what a broken disk throws
    try {
      const { base, ...got } = offerFacts(o.home, c.brand, proposed, o.now());
      if (base !== undefined) c.bases = { ...c.bases, [turn.id]: base };
      return got;
    } catch {
      return {};
    }
  }
  /** "Ekle" or "Geç". The command names the line, the bridge's own copy says what it is. */
  function decide(c: Stored, v: Record<string, unknown>): void {
    const turn = c.turns.find((t) => t.id === v.turn);
    const fact = typeof v.n === 'number' ? turn?.facts?.[v.n] : undefined;
    if (typeof v.add !== 'boolean') throw new Error(W.input);
    if (!turn || !fact) throw new Error(W.fact.unknown);
    if (fact.state) throw new Error(W.fact.decided[fact.state]);
    if (!v.add) fact.state = 'skipped';
    else {
      if (!o.brands().some((b) => b.id === c.brand)) throw new Error(W.brand);
      const brand = c.brand!;
      const got = addFact(o.home, brand, fact, c.bases?.[turn.id], o.now());
      if (got.state === 'changed') {
        // refused once: the next press is made knowing that the file changed
        c.bases = { ...c.bases, [turn.id]: got.stamp };
        keep(c);
        throw new Error(W.fact.changed);
      }
      fact.state = got.state;
      if (got.state === 'added') {
        // this conversation's other offers stood on the file as it was before the user's own press
        for (const [id, base] of Object.entries(c.bases ?? {}))
          if (base === got.before) c.bases![id] = got.after;
        o.wrote?.(brand);
      }
    }
    keep(c);
    publish({ type: 'chat', chat: view(c), turn });
  }

  /* -------------------------------------------------------------- recipes (TASK-750) */

  /** Why it cannot run now; the same words for the list and for "Koş". */
  const notNow = (r: Recipe): string | undefined =>
    recipeWhy(r, {
      brands: o.brands().map((b) => b.id),
      projects: projectsOf,
      islands: o.islands(),
    }) ??
    checkProposal(recipeProposal(r), {
      ...contextFor({ brand: r.brand, turns: [] }),
      notes: [],
      sessions: [],
    }).why;
  /** For display: a file that cannot be read is empty and said to be `broken`. Every change refuses to touch it. */
  function recipes(): { recipes: FleetRecipe[]; broken?: true } {
    try {
      return {
        recipes: readRecipes(o.home)
          .map((r) => recipeView(r, notNow(r)))
          .sort((a, b) => b.createdAt - a.createdAt),
      };
    } catch {
      return { recipes: [], broken: true };
    }
  }
  const recipesChanged = (): void => {
    if (o.enabled && pages.size) publish({ type: 'recipes', ...recipes() });
  };
  /**
   * A new conversation whose one turn holds the route of a recipe, built like any proposal. No process,
   * no cost, nothing approved: the card waits, and a next message opens a session as anywhere else.
   */
  function fromRecipe(v: Record<string, unknown>): void {
    if (!isNewId(v.id)) throw new Error(W.input);
    const r = readRecipes(o.home).find((x) => x.id === v.recipe);
    if (!r) throw new Error(RECIPE_WHY.unknown);
    if (chats.has(v.id) || o.home.has(`${DIR}/${v.id}.json`)) throw new Error(W.exists);
    if (chats.size >= L.chats) throw new Error(W.full(L.chats));
    const why = notNow(r);
    if (why) {
      recipesChanged();
      throw new Error(why);
    }
    const now = o.now();
    const turn: ChatTurn = {
      id: randomUUID(),
      prompt: RECIPE_TURN.prompt(r.name),
      status: 'done',
      at: now,
      endedAt: now,
      reply: RECIPE_TURN.reply,
    };
    const c: Stored = {
      id: v.id,
      ...(r.brand !== undefined ? { brand: r.brand } : {}),
      title: draftTitle(r.name),
      createdAt: now,
      updatedAt: now,
      turns: [turn],
      costUsd: 0,
      sessionCost: 0,
    };
    const got = routeOf(c, recipeProposal(r));
    if (!got.route) throw new Error(got.routeRefused);
    turn.route = got.route;
    try {
      save(c);
    } catch {
      throw new Error(W.disk);
    }
    chats.set(c.id, c);
    changed(c, turn);
  }

  /* -------------------------------------------------------------- commands */

  /** An id for a new conversation; the summary's is taken, whether there is one yet or not. */
  const isNewId = (id: unknown): id is string =>
    typeof id === 'string' && UUID.test(id) && id !== MORNING.id;
  const find = (v: Record<string, unknown>): Stored => {
    const c = typeof v.id === 'string' ? chats.get(v.id) : undefined;
    if (!c) throw new Error(W.unknown);
    return c;
  };
  const promptOf = (v: Record<string, unknown>): string => {
    if (typeof v.prompt !== 'string') throw new Error(W.input);
    if (!v.prompt.trim()) throw new Error(W.empty);
    if (v.prompt.length > L.prompt) throw new Error(W.long(L.prompt));
    return v.prompt.trim();
  };

  function create(v: Record<string, unknown>): void {
    if (!isNewId(v.id)) throw new Error(W.input);
    if (v.brand !== undefined && typeof v.brand !== 'string') throw new Error(W.input);
    const prompt = promptOf(v);
    // a file that could not be read is not written over either
    if (chats.has(v.id) || o.home.has(`${DIR}/${v.id}.json`)) throw new Error(W.exists);
    if (chats.size >= L.chats) throw new Error(W.full(L.chats));
    const now = o.now();
    begin(
      {
        id: v.id,
        ...(v.brand !== undefined ? { brand: v.brand } : {}),
        title: draftTitle(prompt),
        createdAt: now,
        updatedAt: now,
        turns: [],
        costUsd: 0,
        sessionCost: 0,
      },
      prompt,
    );
  }
  function remove(c: Stored): void {
    if (runs.has(c.id)) throw new Error(W.busy);
    if (o.routes.busy(c.id)) throw new Error(ROUTE_RUN_WHY.chat);
    try {
      o.home.remove(`${DIR}/${c.id}.json`);
    } catch {
      throw new Error(W.disk);
    }
    chats.delete(c.id);
    // after the chat: the other order could leave a route that can be approved a second time
    o.routes.forget(c.id);
    publish({ type: 'chat-gone', id: c.id });
  }
  /** The bridge's own copy of the route decides; the command only names it. */
  function approve(c: Stored, v: Record<string, unknown>): void {
    const at = c.turns.findIndex((t) => t.id === v.turn);
    const route = c.turns[at]?.route;
    if (!route) throw new Error(ROUTE_RUN_WHY.unknown);
    if (v.key !== route.key || !isRoute(route)) throw new Error(ROUTE_RUN_WHY.key);
    if (c.turns.slice(at + 1).some((t) => t.route)) throw new Error(ROUTE_RUN_WHY.older);
    o.routes.approve(c.id, c.turns[at].id, structuredClone(route));
  }

  const state = (client: ChatClient): ChatState => {
    const routes = o.enabled && client.page ? o.routes.list() : [];
    const kept = o.enabled && client.page ? recipes() : undefined;
    return {
      enabled: o.enabled,
      chats: client.page
        ? [...chats.values()].map(view).sort((a, b) => b.updatedAt - a.updatedAt)
        : [],
      ...(routes.length ? { routes } : {}),
      ...(kept ? { recipes: kept.recipes } : {}),
      ...(kept?.broken ? { recipesBroken: true as const } : {}),
    };
  };

  return {
    start() {
      if (!o.enabled) return;
      let bad = 0;
      for (const f of chatDisk.names(join(o.home.dir, DIR))) {
        const id = basename(f, '.json');
        if (f === id || !UUID.test(id)) continue;
        let c: unknown;
        try {
          c = JSON.parse(readFileSync(join(o.home.dir, DIR, f), 'utf8'));
        } catch {
          // the parser's message quotes the file
        }
        if (!isStored(c, id)) {
          bad++;
          continue;
        }
        // from before TASK-740, or not what the bridge wrote: nothing to approve
        for (const t of c.turns)
          if (t.route !== undefined && !isRoute(t.route)) {
            delete t.route;
            t.routeRefused = ROUTE_WHY.old;
          }
        for (const t of c.turns) if (t.facts !== undefined && !isFacts(t.facts)) delete t.facts;
        chats.set(id, c);
        const last = c.turns[c.turns.length - 1];
        if (last.status === 'running') {
          Object.assign(last, { status: 'interrupted', endedAt: o.now() });
          Object.assign(c, { costOpen: true, ...(last.auto ? {} : { gap: true }) });
          keep(c);
        }
      }
      if (bad) console.warn(`fleet chat: ${bad} files could not be read, left as they are`);
    },
    state,
    join: (client) => void (client.page && pages.add(client)),
    leave: (client) => void pages.delete(client),
    command(v, client) {
      if (!o.enabled) throw new Error(W.off);
      if (!client.page) throw new Error(W.page);
      switch (v.op) {
        case 'list':
          return client.reply({ type: 'chats', chat: state(client) });
        case 'open': {
          const c = find(v);
          return client.reply({ type: 'chat-turns', id: c.id, turns: c.turns });
        }
        case 'new':
          return create(v);
        case 'send':
          return begin(find(v), promptOf(v));
        case 'read': {
          const c = find(v);
          if (!c.unread) return;
          c.unread = undefined;
          keep(c);
          return publish({ type: 'chat', chat: view(c) });
        }
        case 'stop': {
          const r = runs.get(find(v).id);
          if (!r) throw new Error(W.idle);
          return halt(r, 'stopped');
        }
        case 'remove':
          return remove(find(v));
        case 'approve':
          return approve(find(v), v);
        case 'fact':
          return decide(find(v), v);
        case 'recipe-save':
          saveRecipe(
            o.home,
            o.routes.list().find((x) => x.id === v.run),
            v.name,
            o.now(),
          );
          return recipesChanged();
        case 'recipe-remove':
          removeRecipe(o.home, v.recipe);
          return recipesChanged();
        case 'recipe-run':
          return fromRecipe(v);
        case 'route-stop':
          return o.routes.stop(v.run);
        case 'route-go':
          return o.routes.go(v.run);
        default:
          throw new Error(W.input);
      }
    },
    route: (run) => publish({ type: 'route', run }),
    recipesChanged,
    morning,
    spent: () =>
      [...chats.values()].flatMap((c) =>
        c.turns
          .filter((t) => t.endedAt !== undefined && t.endedAt > t.at && t.reason !== 'spawn')
          .map((t) => ({
            ...(c.brand !== undefined ? { brand: c.brand } : {}),
            at: t.endedAt!,
            ...(t.costUsd !== undefined ? { costUsd: t.costUsd } : {}),
          })),
      ),
    owns: (sessionId) =>
      [...chats.values()].some((c) => c.session === sessionId) ||
      [...runs.values()].some((r) => r.session === sessionId),
    close() {
      for (const [id, r] of runs) {
        const c = chats.get(id);
        r.over = true;
        clearTimeout(r.timer);
        r.proc.kill('SIGINT');
        if (!c) continue;
        delete r.turn.doing;
        Object.assign(r.turn, { status: 'interrupted', endedAt: o.now() });
        Object.assign(c, cutShort(r));
        keep(c);
      }
      runs.clear();
    },
  };
}
