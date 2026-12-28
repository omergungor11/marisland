/**
 * Terminal sessions (TASK-730): watches `~/.claude/projects` and turns recent transcripts into
 * view-only `FleetSession`s. STRICTLY READ-ONLY: this file only calls lstat / readdir / open('r')
 * / read / watch. Symlinks under the root are never followed. Nothing is persisted or logged but
 * counts and error codes; transcript content goes through `transcript.ts` only. What a job asks
 * (TASK-763) is read when it is opened (`open`) and not kept here.
 *
 * Layout read (observed, not a public format):
 *   <root>/<project>/<sessionId>.jsonl                          main thread
 *   <root>/<project>/<sessionId>/custom-title.json              `/rename` title
 *   <root>/<project>/<sessionId>/subagents/agent-<id>.jsonl     subagent (+ `.meta.json`)
 *   <root>/<project>/<sessionId>/subagents/workflows/<wf>/…     workflow subagents
 */
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  watch,
  type FSWatcher,
} from 'node:fs';
import { basename, join, sep } from 'node:path';
import { TERMINAL, TERMINAL_AGENT_ISLANDS } from '../src/content/terminal.ts';
import {
  isLive,
  type FleetIsland,
  type FleetSession,
  type TerminalAsk,
} from '../src/fleet/protocol.ts';
import {
  askOfState,
  isAsking,
  newAskState,
  newTranscriptState,
  parseAgentMeta,
  reduceAskLine,
  reduceTranscriptLine,
  scrubLabel,
  type AgentMeta,
  type TranscriptState,
} from './transcript.ts';

/** Who drives a session that counts as a terminal one; `sdk-*` is automation (the bridge's own). */
const SHOWN_ENTRYPOINTS = new Set(['cli', 'claude-desktop']);

const CHUNK = 256 * 1024;
/** First read of a big file: its head (who, where, since when) and its tail (what now). */
const HEAD_MAX = 1024 * 1024;
const TAIL_BYTES = 512 * 1024;
const TAIL_MAX_BYTES = 8 * 1024 * 1024;
/** A longer line is skipped. */
const LINE_MAX = 8 * 1024 * 1024;
const SIDECAR_MAX = 64 * 1024;
/** `meta.finished` counts while the transcript has not moved on past the meta file. */
const META_SLACK_MS = 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AGENT_FILE = /^(agent-[A-Za-z0-9_-]{1,64})\.(jsonl|meta\.json)$/;
const WORKFLOW_DIR = /^[A-Za-z0-9_-]{1,64}$/;

interface Target {
  kind: 'main' | 'agent' | 'meta' | 'title';
  sessionId: string;
  /** Path segments under the root. */
  parts: string[];
  agentId?: string;
}

/** What a root-relative path is; undefined = not ours. */
export function classify(rel: string): Target | undefined {
  const parts = rel.split(sep);
  const [, a, b, c, d, e] = parts;
  if (!parts[0] || parts[0] === '..' || !a) return undefined;
  if (parts.length === 2) {
    const id = a.endsWith('.jsonl') ? a.slice(0, -6) : '';
    return UUID.test(id) ? { kind: 'main', sessionId: id, parts } : undefined;
  }
  if (!UUID.test(a)) return undefined;
  if (parts.length === 3 && b === 'custom-title.json')
    return { kind: 'title', sessionId: a, parts };
  const file =
    b === 'subagents' && parts.length === 4
      ? c
      : b === 'subagents' && c === 'workflows' && parts.length === 6 && WORKFLOW_DIR.test(d ?? '')
        ? e
        : undefined;
  const m = file ? AGENT_FILE.exec(file) : null;
  if (!m) return undefined;
  return { kind: m[2] === 'jsonl' ? 'agent' : 'meta', sessionId: a, agentId: m[1], parts };
}

interface FileEntry {
  id: string;
  sessionId: string;
  agentId?: string;
  parts: string[];
  state: TranscriptState;
  offset: number;
  ino: number;
  mtime: number;
  /** Bytes of a line not yet ended. */
  rest: Buffer;
  skipping: boolean;
}

export interface TerminalOptions {
  /** `<claude config dir>/projects`. */
  root: string;
  windowMs: number;
  maxSessions: number;
  staleMs: number;
  /** Project name → island. */
  projects: Readonly<Record<string, FleetIsland>>;
  /** Lower-case words no published label may contain (the OS user name). */
  banned: readonly string[];
  /** The user's home: a session started there has no project name. */
  home: string;
  /** The bridge's own sessions (never listed twice). */
  isOwn(sessionId: string): boolean;
  /** TASK-763: the panel's latest copy of this session, and when it began. */
  copyOf?(sessionId: string): { id: string; at: number } | undefined;
  publish(session: FleetSession): void;
  drop(sessionId: string): void;
  now?: () => number;
}

/** TASK-763: a terminal job as it is at this moment. Stays on the server, but for `ask`. */
export interface OpenedJob {
  session: FleetSession;
  /** It or a subagent of it works. */
  busy: boolean;
  /** Where it was started. */
  cwd?: string;
  /** Unset: a subagent, or it works, so nothing was read. */
  ask?: Omit<TerminalAsk, 'sessionId' | 'why' | 'copy'>;
}

export interface TerminalWatcher {
  /** First scan, then watch. */
  start(): void;
  /** Re-list everything inside the window and publish what changed. */
  sweep(): void;
  /** Read the changed root-relative paths and publish what changed. */
  touch(paths: Iterable<string>): void;
  /** The published sessions (parents before children). */
  sessions(): FleetSession[];
  /** A terminal session id, published or not: commands for it are refused. */
  has(sessionId: string): boolean;
  /** Reads a published session again, now. Undefined: it is not in the list (any more). */
  open(sessionId: string): OpenedJob | undefined;
  stop(): void;
}

/** Island of a terminal session: agent rule, else the parent's, else the project's, else default. */
export function terminalIsland(
  agent: string,
  project: string | undefined,
  projects: Readonly<Record<string, FleetIsland>>,
  parent?: FleetIsland,
): FleetIsland {
  if (agent !== TERMINAL.mainAgent)
    for (const [re, island] of TERMINAL_AGENT_ISLANDS) if (re.test(agent)) return island;
  if (parent) return parent;
  return (
    (project && Object.hasOwn(projects, project) && projects[project]) || TERMINAL.defaultIsland
  );
}

export function projectName(
  cwd: string | undefined,
  home: string,
  banned: readonly string[],
): string | undefined {
  if (!cwd) return undefined;
  const dir = cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '').replace(/[\\/]+$/, '');
  if (!dir || dir === home.replace(/[\\/]+$/, '')) return undefined;
  return scrubLabel(basename(dir), banned, 40);
}

export function createTerminalWatcher(o: TerminalOptions): TerminalWatcher {
  const now = o.now ?? Date.now;
  const files = new Map<string, FileEntry>(); // by public session id
  const metas = new Map<string, { meta: AgentMeta; mtime: number }>(); // by public agent id
  const titles = new Map<string, string>(); // custom-title.json, by session id
  const published = new Map<string, { json: string; session: FleetSession }>();
  let root = '';
  let watcher: FSWatcher | undefined;
  const timers: NodeJS.Timeout[] = [];
  const dirty = new Set<string>();
  let debounce: NodeJS.Timeout | undefined;
  let warned = false;

  const warn = (e: unknown): void => {
    if (warned) return;
    warned = true;
    // the code only: a message can quote a path or a line
    console.warn(`fleet terminal: read failed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
  };

  /* ------------------------------------------------------------ fs (read only) */

  /** lstat every segment: a symlink anywhere under the root ends the walk. */
  function safeStat(parts: readonly string[]): { path: string; mtime: number } | undefined {
    let path = root;
    for (let i = 0; i < parts.length; i++) {
      path = join(path, parts[i]!);
      let st;
      try {
        st = lstatSync(path);
      } catch {
        return undefined;
      }
      if (i < parts.length - 1 ? !st.isDirectory() : !st.isFile()) return undefined;
      if (i === parts.length - 1) return { path, mtime: st.mtimeMs };
    }
    return undefined;
  }

  const openRead = (path: string): number =>
    openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));

  function readSidecar(path: string): string | undefined {
    const fd = openRead(path);
    try {
      const { size } = fstatSync(fd);
      if (size > SIDECAR_MAX) return undefined;
      const buf = Buffer.alloc(size);
      return buf.toString('utf8', 0, readSync(fd, buf, 0, size, 0));
    } finally {
      closeSync(fd);
    }
  }

  /** Feed `[from, to)` to the reducer in chunks; `skipFirst` drops a line cut by `from`. */
  function feed(fd: number, e: FileEntry, from: number, to: number, skipFirst = false): void {
    const buf = Buffer.alloc(Math.min(CHUNK, Math.max(0, to - from)));
    e.skipping ||= skipFirst;
    for (let pos = from; pos < to;) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, to - pos), pos);
      if (n <= 0) break;
      pos += n;
      let start = 0;
      for (;;) {
        const nl = buf.indexOf(10, start);
        if (nl < 0 || nl >= n) break;
        if (!e.skipping) {
          const part = buf.subarray(start, nl);
          const line = e.rest.length ? Buffer.concat([e.rest, part]) : part;
          reduceTranscriptLine(e.state, line.toString('utf8'), o.banned);
        }
        e.skipping = false;
        e.rest = Buffer.alloc(0);
        start = nl + 1;
      }
      if (!e.skipping && start < n) {
        e.rest = Buffer.concat([e.rest, buf.subarray(start, n)]);
        if (e.rest.length > LINE_MAX) {
          e.rest = Buffer.alloc(0);
          e.skipping = true;
        }
      }
    }
  }

  const skipped = (e: FileEntry): boolean =>
    !e.agentId && !!e.state.entrypoint && !SHOWN_ENTRYPOINTS.has(e.state.entrypoint);

  /** Head (identity) + tail (current state) of a file too big to read through. */
  function loadEnds(fd: number, e: FileEntry, size: number): void {
    const head = e.state;
    for (let pos = 0; pos < Math.min(size, HEAD_MAX); pos += CHUNK) {
      feed(fd, e, pos, Math.min(size, pos + CHUNK));
      if (head.entrypoint && head.cwd && head.startedAt !== undefined) break;
    }
    if (skipped(e)) return;
    for (let want = TAIL_BYTES; ; want *= 2) {
      const from = Math.max(0, size - want);
      // only identity and titles survive from the head: the rest of it is long past
      e.state = {
        ...newTranscriptState(),
        entrypoint: head.entrypoint,
        cwd: head.cwd,
        startedAt: head.startedAt,
        customTitle: head.customTitle,
        aiTitle: head.aiTitle,
        agentName: head.agentName,
      };
      e.rest = Buffer.alloc(0);
      e.skipping = false;
      feed(fd, e, from, size, from > 0);
      if (e.state.lastAt !== undefined || from === 0 || want >= TAIL_MAX_BYTES) return;
    }
  }

  /** Read what is new in a transcript. */
  function ingest(t: Target, anyAge = false): void {
    const id = t.agentId ? `${t.sessionId}.${t.agentId}` : t.sessionId;
    const found = safeStat(t.parts);
    if (!found || (!anyAge && found.mtime < now() - o.windowMs)) {
      files.delete(id);
      return;
    }
    let fd: number | undefined;
    try {
      fd = openRead(found.path);
      const st = fstatSync(fd);
      let e = files.get(id);
      if (e && (e.ino !== st.ino || st.size < e.offset)) e = undefined;
      const fresh = !e;
      e ??= {
        id,
        sessionId: t.sessionId,
        agentId: t.agentId,
        parts: t.parts,
        state: newTranscriptState(),
        offset: 0,
        ino: st.ino,
        mtime: 0,
        rest: Buffer.alloc(0),
        skipping: false,
      };
      e.mtime = st.mtimeMs;
      if (!skipped(e)) {
        const behind = st.size - e.offset;
        if (behind > (fresh ? HEAD_MAX : TAIL_MAX_BYTES)) {
          e.rest = Buffer.alloc(0);
          e.skipping = false;
          loadEnds(fd, e, st.size);
        } else if (behind > 0) feed(fd, e, e.offset, st.size);
      }
      e.offset = st.size;
      files.set(id, e);
    } catch (err) {
      warn(err);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  function sidecar(t: Target): void {
    const found = safeStat(t.parts);
    if (!found) return;
    try {
      const text = readSidecar(found.path);
      if (text === undefined) return;
      if (t.kind === 'meta')
        metas.set(`${t.sessionId}.${t.agentId}`, {
          meta: parseAgentMeta(text, o.banned),
          mtime: found.mtime,
        });
      else {
        let title: unknown;
        try {
          title = (JSON.parse(text) as { customTitle?: unknown } | null)?.customTitle;
        } catch {
          return;
        }
        const safe = scrubLabel(title, o.banned);
        if (safe) titles.set(t.sessionId, safe);
        else titles.delete(t.sessionId);
      }
    } catch (err) {
      warn(err);
    }
  }

  /** A subagent file needs its meta, and its parent loaded even when that one is quiet. */
  function handle(rel: string): void {
    const t = classify(rel);
    if (!t) return;
    if (t.kind === 'meta' || t.kind === 'title') return sidecar(t);
    const parent = t.kind === 'agent' ? files.get(t.sessionId) : undefined;
    if (parent && skipped(parent)) return;
    ingest(t);
    if (t.kind === 'main') {
      sidecar({ ...t, kind: 'title', parts: [t.parts[0]!, t.sessionId, 'custom-title.json'] });
      return;
    }
    const id = `${t.sessionId}.${t.agentId}`;
    if (!files.has(id)) return;
    const meta = [...t.parts];
    meta[meta.length - 1] = `${t.agentId}.meta.json`;
    sidecar({ ...t, kind: 'meta', parts: meta });
    if (!files.has(t.sessionId)) {
      const main = [t.parts[0]!, `${t.sessionId}.jsonl`];
      // the parent may be older than the window
      ingest({ kind: 'main', sessionId: t.sessionId, parts: main }, true);
    }
  }

  function list(dir: string): { name: string; dir: boolean }[] {
    try {
      // a symlink dirent is neither: it is left out
      return readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() || d.isFile())
        .map((d) => ({ name: d.name, dir: d.isDirectory() }));
    } catch {
      return [];
    }
  }

  /** Root-relative transcript paths, main threads first. */
  function candidates(): string[] {
    const mains: string[] = [];
    const agents: string[] = [];
    const take = (rel: string, into: string[]): void => {
      const t = classify(rel);
      if (!t || (t.kind !== 'main' && t.kind !== 'agent')) return;
      const found = safeStat(t.parts);
      if (found && found.mtime >= now() - o.windowMs) into.push(rel);
    };
    for (const p of list(root)) {
      if (!p.dir) continue;
      for (const f of list(join(root, p.name))) {
        if (!f.dir) take(join(p.name, f.name), mains);
        else if (UUID.test(f.name)) {
          const sub = join(p.name, f.name, 'subagents');
          if (!list(join(root, p.name, f.name)).some((x) => x.dir && x.name === 'subagents'))
            continue;
          for (const a of list(join(root, sub))) {
            if (!a.dir) take(join(sub, a.name), agents);
            else if (a.name === 'workflows')
              for (const w of list(join(root, sub, a.name)))
                if (w.dir)
                  for (const x of list(join(root, sub, a.name, w.name)))
                    if (!x.dir) take(join(sub, a.name, w.name, x.name), agents);
          }
        }
      }
    }
    return [...mains, ...agents];
  }

  /* ------------------------------------------------------------ sessions */

  /** Its last line, or a subagent of it, says that it is over; `k`: the subagent, `s`: its main thread. */
  function subEnded(k: FileEntry, s: TranscriptState): boolean {
    const m = metas.get(k.id);
    return (
      (!!m?.meta.finished && k.mtime - m.mtime < META_SLACK_MS) ||
      k.state.turnOver ||
      s.closed ||
      now() - (k.state.lastAt ?? k.state.startedAt!) > o.staleMs
    );
  }

  /** What the main thread asks: from the end of its file, as far back as it takes. */
  function readAsk(e: FileEntry): OpenedJob['ask'] {
    const found = safeStat(e.parts);
    if (!found) return undefined;
    let fd: number | undefined;
    try {
      fd = openRead(found.path);
      const { size } = fstatSync(fd);
      for (let want = TAIL_BYTES; ; want *= 2) {
        const from = Math.max(0, size - want);
        const buf = Buffer.alloc(size - from);
        const text = buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, from));
        const st = newAskState();
        // a line cut by `from` is left out
        for (const line of text.split('\n').slice(from > 0 ? 1 : 0)) reduceAskLine(st, line);
        if (st.open || st.said.length || from === 0 || want >= TAIL_MAX_BYTES)
          return askOfState(st, o.banned, e.state.cwd);
      }
    } catch (err) {
      warn(err);
      return undefined;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  function open(id: string): OpenedJob | undefined {
    if (!published.has(id)) return undefined;
    const main = id.split('.')[0]!;
    // what was written in the last moment has not come through the watcher yet
    const paths = [...dirty];
    dirty.clear();
    for (const e of files.values()) if (e.sessionId === main) paths.push(e.parts.join(sep));
    touch(paths);
    const session = published.get(id)?.session;
    const e = files.get(id);
    if (!session || !e) return undefined;
    const subs = [...files.values()].filter((k) => k.agentId && k.sessionId === main);
    const busy =
      session.status === 'running' ||
      subs.some((k) => k.state.startedAt !== undefined && !subEnded(k, e.state));
    const ask = e.agentId || busy ? undefined : readAsk(e);
    return { session, busy, cwd: e.state.cwd, ...(ask ? { ask } : {}) };
  }

  function derive(): FleetSession[] {
    const t = now();
    const kids = new Map<string, FileEntry[]>();
    for (const e of files.values())
      if (e.agentId && e.state.startedAt !== undefined) {
        const k = kids.get(e.sessionId) ?? [];
        kids.set(e.sessionId, k);
        k.push(e);
      }
    const groups: { main: FleetSession; subs: FleetSession[] }[] = [];
    for (const e of files.values()) {
      const s = e.state;
      if (e.agentId || s.startedAt === undefined) continue;
      if (!s.entrypoint || !SHOWN_ENTRYPOINTS.has(s.entrypoint) || o.isOwn(e.id)) continue;
      const project = projectName(s.cwd, o.home, o.banned);
      const own = s.lastAt ?? s.startedAt;
      const island = terminalIsland(TERMINAL.mainAgent, project, o.projects);
      const make = (
        x: FileEntry,
        agent: string,
        title: string,
        status: FleetSession['status'],
        at: number,
        where: FleetIsland,
        parentId?: string,
      ): FleetSession => ({
        // the whole wire shape, named field by field: nothing else leaves the bridge
        id: x.id,
        source: 'terminal',
        island: where,
        agent,
        title,
        status,
        startedAt: x.state.startedAt!,
        updatedAt: at,
        ...(status === 'done' ? { endedAt: at } : {}),
        turns: x.state.turns,
        requestId: e.id,
        ...(parentId ? { parentId } : {}),
        cwd: project ?? '',
        ...(project ? { projectName: project } : {}),
        ...(x.state.lastTool ? { lastLine: x.state.lastTool } : {}),
      });
      const subs: FleetSession[] = [];
      let subLast = 0;
      for (const k of kids.get(e.id) ?? []) {
        const m = metas.get(k.id);
        const at = k.state.lastAt ?? k.state.startedAt!;
        const ended = subEnded(k, s);
        if (at >= t - o.windowMs) subLast = Math.max(subLast, at);
        const agent = m?.meta.agentType ?? 'agent';
        subs.push(
          make(
            k,
            agent,
            m?.meta.description ?? agent,
            ended ? 'done' : 'running',
            at,
            terminalIsland(agent, project, o.projects, island),
            e.id,
          ),
        );
      }
      const last = Math.max(own, subLast);
      if (last < t - o.windowMs) continue;
      const asking = isAsking(s) && !s.closed && t - own <= o.staleMs;
      const busy = subs.some((x) => x.status === 'running');
      const status: FleetSession['status'] = asking
        ? 'waiting'
        : busy
          ? 'running'
          : s.closed || t - last > o.staleMs
            ? 'done'
            : s.turnOver
              ? 'waiting'
              : 'running';
      const copy = status === 'running' ? undefined : o.copyOf?.(e.id);
      const continued = copy && copy.at >= last ? copy.id : undefined;
      const title =
        titles.get(e.id) ?? s.customTitle ?? s.aiTitle ?? s.agentName ?? project ?? 'terminal';
      groups.push({
        main: {
          // the panel's copy goes on: this one waits for nobody until it moves again
          ...make(e, TERMINAL.mainAgent, title, continued ? 'done' : status, last, island),
          ...(continued ? { continued } : {}),
        },
        subs: subs.filter((x) => x.updatedAt >= t - o.windowMs),
      });
    }
    // cap: live first, then newest; a subagent only comes with its main thread
    const ranked = groups
      .flatMap((g) => [g.main, ...g.subs].map((s) => ({ s, main: g.main })))
      .sort(
        (a, b) =>
          Number(isLive(b.s)) - Number(isLive(a.s)) ||
          b.s.updatedAt - a.s.updatedAt ||
          (a.s.id < b.s.id ? -1 : 1),
      );
    const picked = new Map<string, FleetSession>();
    for (const { s, main } of ranked) {
      const need = (picked.has(main.id) ? 0 : 1) + (s === main || picked.has(s.id) ? 0 : 1);
      if (picked.size + need > o.maxSessions) continue;
      picked.set(main.id, main);
      picked.set(s.id, s);
    }
    return [...picked.values()];
  }

  function publishChanges(): void {
    const next = derive();
    const ids = new Set(next.map((s) => s.id));
    for (const id of published.keys())
      if (!ids.has(id)) {
        published.delete(id);
        o.drop(id);
      }
    for (const session of next) {
      const json = JSON.stringify(session);
      if (published.get(session.id)?.json === json) continue;
      published.set(session.id, { json, session });
      o.publish(session);
    }
  }

  function sweep(): void {
    for (const e of files.values()) if (!safeStat(e.parts)) files.delete(e.id);
    for (const rel of candidates()) handle(rel);
    // forget what left the window (a parent stays while a subagent of it is inside)
    const cut = now() - o.windowMs;
    const held = new Set<string>();
    for (const e of files.values()) if (e.agentId && e.mtime >= cut) held.add(e.sessionId);
    for (const e of files.values())
      if (e.mtime < cut && !held.has(e.id)) {
        files.delete(e.id);
        metas.delete(e.id);
        titles.delete(e.id);
      }
    publishChanges();
  }

  function touch(paths: Iterable<string>): void {
    for (const p of paths) handle(p);
    publishChanges();
  }

  const guard = (fn: () => void) => (): void => {
    try {
      fn();
    } catch (e) {
      warn(e);
    }
  };

  const onFs = (_ev: string, name: string | Buffer | null): void => {
    if (!name) return;
    dirty.add(String(name));
    debounce ??= setTimeout(
      guard(() => {
        debounce = undefined;
        const paths = [...dirty];
        dirty.clear();
        touch(paths);
      }),
      1000,
    );
  };

  const every = (ms: number, fn: () => void): void => {
    const h = setInterval(guard(fn), ms);
    h.unref();
    timers.push(h);
  };

  return {
    start() {
      try {
        root = realpathSync(o.root);
      } catch {
        console.warn('fleet terminal: no transcript directory, nothing to watch');
        return;
      }
      let watching = true;
      try {
        watcher = watch(root, { recursive: true }, onFs);
        watcher.on('error', warn);
      } catch (e) {
        watching = false;
        warn(e);
      }
      guard(sweep)();
      // statuses age without any write; the sweep is the net under missed watch events
      every(10_000, publishChanges);
      every(watching ? 300_000 : 30_000, sweep);
    },
    sweep() {
      root ||= realpathSync(o.root);
      sweep();
    },
    touch,
    sessions: () => [...published.values()].map((p) => p.session),
    has: (id) => {
      const e = files.get(id);
      return published.has(id) || (!!e && !skipped(e) && !o.isOwn(e.sessionId));
    },
    open,
    stop() {
      watcher?.close();
      if (debounce) clearTimeout(debounce);
      for (const h of timers) clearInterval(h);
      timers.length = 0;
    },
  };
}
