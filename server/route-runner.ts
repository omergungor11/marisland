/**
 * Runs approved routes (TASK-741, D-221, D-226): one step after the other through the bridge's own
 * start of a session, all of them one request. The record is `routes/<id>.json` in the private home,
 * written before anything starts; what it can go through is in `route-run.ts`.
 *
 * Nothing starts by itself but the next step of a route that is `running`, and only once the step
 * before it is over and checked (`ended`). Approve, go and stop reach this through a page's chat
 * command (`chat.ts`). What a step may do comes from its island alone; here are only the limits a route
 * adds: its cost cap, and that no session of it runs once it is over (`grant`).
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CHAT, ROUTE_RUN, ROUTE_RUN_WHY as W } from '../src/content/chat.ts';
import {
  draftTitle,
  type ChatRoute,
  type FleetBrand,
  type FleetGate,
  type FleetIsland,
  type FleetProject,
  type FleetRequest,
  type FleetSession,
  type RouteRun,
} from '../src/fleet/protocol.ts';
import { stampFile, type PrivateHome } from './private.ts';
import { brandProjects, type RouteIsland } from './route-rules.ts';
import {
  advance,
  comingIslands,
  failedStep,
  isCurrent,
  isOver,
  isStoredRun,
  leftOf,
  nextStep,
  publicRun,
  recoverRun,
  resumePrompt,
  runId,
  stepPrompt,
  withCost,
  type RunEvent,
  type StoredRun,
} from './route-run.ts';

const DIR = 'routes';
const file = (id: string): string => `${DIR}/${id}.json`;

/** What the start of a step's session is told on top of an ordinary `start`. */
export interface StepMark {
  sessionId: string;
  /** Title of the job, and of this session. */
  route: { title: string; step: string };
}

export interface RouteRunnerOptions {
  home: PrivateHome;
  now(): number;
  brands(): readonly FleetBrand[];
  projects(): readonly FleetProject[];
  /** The directory is there and can be written to. */
  usable(dir: string): boolean;
  /** Islands a step can run on now (`routeIslands`). */
  islands(): readonly RouteIsland[];
  /** Changes with what decides an island's rights and prompts (`islandStamp`). */
  stamp(island: FleetIsland): string;
  sessions(): readonly FleetSession[];
  gates(): readonly Pick<FleetGate, 'requestId' | 'status'>[];
  /** The bridge's start path; rejects when no session could be made. */
  start(
    cmd: { island: FleetIsland; prompt: string; requestId: string; project?: string },
    mark: StepMark,
  ): Promise<unknown>;
  /** Goes on with a session that was cut short. */
  resume(sessionId: string, prompt: string): Promise<unknown>;
  /** Claude reported this session, so it can be resumed. */
  known(sessionId: string): boolean;
  /** Takes a session out of the list that never began. */
  drop(sessionId: string): void;
  /** Ends every live session of a request and closes its open gates. */
  halt(requestId: string): void;
  request(id: string, status: FleetRequest['status']): void;
  publish(run: RouteRun): void;
  /**
   * A route that is over, as it is now (TASK-747): when it ends, when its cost still changes, and at
   * the start for each record. May be told the same twice; must not throw.
   */
  over?(run: StoredRun): void;
}

export interface RouteRunner {
  /** Reads the records. Once the port is taken, and after the index was recovered. */
  start(): void;
  /** The bridge goes down: from now on nothing starts, and what runs is `interrupted`. */
  close(): void;
  /** Newest first. */
  list(): RouteRun[];
  /** Starts a route the user approved, once. Throws with the message the panel shows. */
  approve(chat: string, turn: string, route: ChatRoute): void;
  stop(id: unknown): void;
  go(id: unknown): void;
  /** A route of this conversation is not over. */
  busy(chat: string): boolean;
  /** The conversation was deleted. */
  forget(chat: string): void;

  /** The request belongs to a route, over or not. */
  has(requestId: string | undefined): boolean;
  /** … and that route is not over. */
  active(requestId: string | undefined): boolean;
  /** Islands this session needs no gate for: later steps of its route. */
  covered(session: Pick<FleetSession, 'id' | 'requestId'>): readonly FleetIsland[];
  /**
   * Asked right before a process starts, after the last `await`. Undefined: not a route's; otherwise
   * what this run may cost. Throws when it must not start. `step`: started by the route itself;
   * `child`: a hand-off the user allowed; `again`: a further run of a session.
   */
  grant(requestId: string, sessionId: string, kind: 'step' | 'child' | 'again'): number | undefined;
  /** Any change of a session. */
  changed(session: FleetSession): void;
  /** The session works on a step of its route now. */
  step(session: Pick<FleetSession, 'id' | 'requestId'>): boolean;
  /** The session is `done`, everything it started gone and what it wrote checked. */
  ended(session: FleetSession, report: string): void;
  /** The user stopped this session. True: it was a route's step, and the route is stopped with it. */
  stopStep(session: Pick<FleetSession, 'id' | 'requestId'>): boolean;
  /** A session that waited for a hand-off could not go on. */
  stuck(requestId: string, e: unknown): void;
}

class CapReached extends Error {}

/**
 * What decides an island's rights and prompts: its manifest, its `CLAUDE.md` and everything below its
 * `.claude` (settings, agents, skills).
 */
export function islandStamp(root: string, island: string): string {
  const dir = join(root, 'fleet/islands', island);
  let own: string[] = [];
  try {
    own = readdirSync(join(dir, '.claude'), { recursive: true, withFileTypes: true })
      .filter((e) => !e.isDirectory() && e.name !== '.DS_Store')
      .map((e) => join(e.parentPath, e.name))
      .sort();
  } catch {
    // none
  }
  return [join(dir, 'island.json'), join(dir, 'CLAUDE.md'), ...own]
    .map((f) => `${f.slice(dir.length + 1)} ${stampFile(f)}`)
    .join('\n');
}

export function createRouteRunner(o: RouteRunnerOptions): RouteRunner {
  const runs = new Map<string, StoredRun>();
  /** Session id → the budget its run was started with. Counts only while the session runs. */
  const held = new Map<string, number>();
  let closed = false;

  const write = (run: StoredRun): void =>
    o.home.write(file(run.id), `${JSON.stringify(run, null, 2)}\n`);

  /** The panel knows a change by its time: never the same twice, not even within a millisecond. */
  const tick = (run: StoredRun): number => Math.max(o.now(), run.updatedAt + 1);

  /** Takes over a changed record. What it says is a fact already: memory keeps it without the disk. */
  function commit(old: StoredRun, next: StoredRun, written = false): void {
    if (next === old) return;
    const over = isOver(next.status) && !isOver(old.status);
    const updatedAt = written ? next.updatedAt : tick(old);
    const run = { ...next, updatedAt, ...(over ? { endedAt: updatedAt } : {}) };
    runs.set(run.id, run);
    if (!written)
      try {
        write(run);
      } catch (e) {
        console.error(`fleet route: not written (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
      }
    o.publish(publicRun(run));
    if (isOver(run.status)) o.over?.(run);
    if (!over) return;
    o.request(run.id, run.status as 'done' | 'stopped' | 'error');
    // the record is over first: nothing of the job can start a run any more
    if (run.status !== 'done') o.halt(run.id);
  }
  const apply = (id: string, ev: RunEvent): void => {
    const run = runs.get(id);
    if (run) commit(run, advance(run, ev));
  };

  const stateOf = (sessionId: string | undefined): FleetSession | undefined =>
    o.sessions().find((s) => s.id === sessionId);
  /** It has delivered, as far as it says itself. */
  const delivered = (s: FleetSession | undefined): boolean =>
    s?.status === 'done' && s.unfinished === undefined;
  const live = (id: string): FleetSession[] =>
    o
      .sessions()
      .filter((s) => s.requestId === id && (s.status === 'queued' || s.status === 'running'));
  const asked = (id: string): boolean =>
    o.gates().some((g) => g.requestId === id && g.status === 'pending');

  /* -------------------------------------------------------------- before every step */

  const projectOf = (route: ChatRoute): FleetProject | undefined =>
    o.projects().find((p) => p.id === route.project);
  const stampOf = (route: ChatRoute, key: string): string =>
    key === 'project' ? (projectOf(route)?.dir ?? '') : o.stamp(key as FleetIsland);

  /** Why step `i` cannot run now, whatever was approved. */
  function missing(route: ChatRoute, i: number): string | undefined {
    if (route.brand !== undefined && !o.brands().some((b) => b.id === route.brand)) return W.brand;
    if (route.project !== undefined) {
      const p = projectOf(route);
      const own = brandProjects(o.brands(), o.projects(), route.brand);
      if (!p || !own.includes(p.id) || !o.usable(p.dir)) return W.project;
    }
    if (!o.islands().some((x) => x.theme === route.steps[i].island)) return W.island(i + 1);
    return undefined;
  }
  /** What step `i` runs with is not what it was at the approval. */
  const drifted = (run: StoredRun, i: number): string | undefined =>
    [...(run.route.project !== undefined ? ['project'] : []), run.route.steps[i].island].find(
      (key) => run.stamps[key] !== stampOf(run.route, key),
    );

  /** Starts the next step of a route that is `running`, or pauses it with the reason. */
  function launch(id: string): void {
    const run = runs.get(id);
    if (!run || run.status !== 'running' || closed) return;
    const i = nextStep(run);
    const why = missing(run.route, i);
    if (why) return apply(id, { type: 'pause', why });
    const key = drifted(run, i);
    if (key) {
      // `go` accepts what is there now; another change until then pauses it again
      const stamps = { ...run.stamps, [key]: stampOf(run.route, key) };
      const says = key === 'project' ? W.projectChanged : W.islandChanged(i + 1);
      return commit(run, { ...advance(run, { type: 'pause', why: says }), stamps });
    }
    if (leftOf(run) < ROUTE_RUN.minUsd)
      return apply(id, {
        type: 'end',
        status: 'stopped',
        step: 'stopped',
        why: W.cap(run.route.capUsd),
      });

    const old = run.steps[i].sessionId;
    const again = old !== undefined && o.known(old);
    const sessionId = again ? old : randomUUID();
    const next = { ...advance(run, { type: 'begin', sessionId }), updatedAt: tick(run) };
    try {
      write(next);
    } catch {
      return apply(id, { type: 'pause', why: W.disk });
    }
    commit(run, next, true);
    if (old !== undefined && !again) o.drop(old);
    const { island, task } = run.route.steps[i];
    const { project } = run.route;
    // up to its first `await` this runs now, with what was just checked
    const started = again
      ? o.resume(sessionId, resumePrompt(next, stateOf(sessionId)?.unfinished !== undefined))
      : o.start(
          {
            island,
            prompt: stepPrompt(next),
            requestId: id,
            ...(project !== undefined ? { project } : {}),
          },
          { sessionId, route: { title: run.route.title, step: draftTitle(task) } },
        );
    started.catch(() => {
      const cur = runs.get(id);
      if (!cur || closed || !isCurrent(cur, sessionId)) return;
      // a session that is there says itself how it ended
      if (!again && o.sessions().some((s) => s.id === sessionId)) return;
      apply(id, { type: again ? 'pause' : 'unstarted', why: W.start(i + 1) });
    });
  }

  /* -------------------------------------------------------------- the user */

  const find = (id: unknown): StoredRun => {
    const run = typeof id === 'string' ? runs.get(id) : undefined;
    if (!run) throw new Error(W.unknown);
    if (isOver(run.status)) throw new Error(W.over);
    return run;
  };
  function approve(chat: string, turn: string, route: ChatRoute): void {
    const id = runId(chat, turn);
    // a record that could not be read says so too
    if (runs.has(id) || o.home.has(file(id))) throw new Error(W.twice);
    const open = [...runs.values()].filter((r) => !isOver(r.status));
    if (route.project !== undefined && open.some((r) => r.route.project === route.project))
      throw new Error(W.busy);
    if (open.length >= ROUTE_RUN.routes) throw new Error(W.many(ROUTE_RUN.routes));
    for (const i of route.steps.keys()) {
      const why = missing(route, i);
      if (why) throw new Error(why);
    }
    const now = o.now();
    const keys = [
      ...(route.project !== undefined ? ['project'] : []),
      ...new Set(route.steps.map((s) => s.island)),
    ];
    const run: StoredRun = {
      id,
      chat,
      turn,
      route,
      status: 'running',
      steps: route.steps.map(() => ({ state: 'planned' })),
      at: now,
      updatedAt: now,
      costUsd: 0,
      stamps: Object.fromEntries(keys.map((k) => [k, stampOf(route, k)])),
      spent: {},
    };
    try {
      write(run);
    } catch {
      throw new Error(W.disk);
    }
    runs.set(id, run);
    launch(id);
  }
  function stop(id: unknown): void {
    const run = find(id);
    const s = stateOf(run.steps[nextStep(run)].sessionId);
    apply(run.id, {
      type: 'end',
      status: 'stopped',
      step: delivered(s) && !run.atGate ? 'done' : 'stopped',
      why: W.stopped,
    });
  }
  function go(id: unknown): void {
    const run = find(id);
    if (run.status === 'running') throw new Error(W.goes);
    if (asked(run.id)) throw new Error(W.gateOpen);
    apply(run.id, { type: 'go' });
    o.request(run.id, 'open');
    // the step still works: after its hand-off, or for it
    const cur = run.steps[nextStep(run)].sessionId;
    const s = o.sessions().find((x) => x.id === cur);
    const works = s?.status === 'waiting' || s?.status === 'queued' || s?.status === 'running';
    if (!works && !checking(run)) launch(run.id);
  }
  /** The step's session is `done`, but its process is not gone or not checked yet: `ended` will come. */
  const checking = (run: StoredRun): boolean => {
    const cur = run.steps[nextStep(run)];
    return cur.state === 'running' && !run.atGate && delivered(stateOf(cur.sessionId));
  };

  return {
    start() {
      let bad = 0;
      let names: string[] = [];
      try {
        names = readdirSync(join(o.home.dir, DIR));
      } catch {
        // no route yet
      }
      for (const f of names) {
        const id = basename(f, '.json');
        if (f === id) continue;
        let v: unknown;
        try {
          v = JSON.parse(readFileSync(join(o.home.dir, DIR, f), 'utf8'));
        } catch {
          // the parser's message quotes the file
        }
        if (!isStoredRun(v, id)) {
          bad++;
          continue;
        }
        runs.set(id, v);
        // the bridge may have died between the record and the history
        if (isOver(v.status)) o.over?.(v);
        const costs = o
          .sessions()
          .filter((s) => s.requestId === id)
          .reduce(withCost, v);
        const next = recoverRun(costs, o.sessions());
        commit(v, next);
        // the rest of a hand-off that was cut
        if (next.status === 'interrupted') o.halt(id);
        // its conversation was deleted, and the bridge died before this went too
        if (isOver(next.status) && !o.home.has(`chats/${v.chat}.json`)) discard(id);
      }
      if (bad) console.warn(`fleet route: ${bad} records could not be read, left as they are`);
    },
    close() {
      closed = true;
      for (const id of runs.keys()) apply(id, { type: 'down' });
    },
    list: () => [...runs.values()].sort((a, b) => b.at - a.at).map(publicRun),
    approve,
    stop,
    go,
    busy: (chat) => [...runs.values()].some((r) => r.chat === chat && !isOver(r.status)),
    forget(chat) {
      for (const r of [...runs.values()]) if (r.chat === chat && isOver(r.status)) discard(r.id);
    },

    has: (id) => id !== undefined && runs.has(id),
    active: (id) => id !== undefined && runs.has(id) && !isOver(runs.get(id)!.status),
    covered({ id, requestId }) {
      const run = runs.get(requestId);
      return run && isCurrent(run, id) ? comingIslands(run) : [];
    },
    grant(requestId, sessionId, kind) {
      const run = runs.get(requestId);
      if (!run) return undefined;
      if (isOver(run.status)) {
        if (kind === 'step') throw new Error(W.over);
        return undefined; // the user goes on with a session of a job that is over
      }
      if (closed || run.status === 'interrupted') throw new Error(W.over);
      if (kind === 'step' && (run.status !== 'running' || !isCurrent(run, sessionId)))
        throw new Error(W.over);
      const others = live(requestId)
        .filter((s) => s.id !== sessionId)
        .reduce((n, s) => n + (held.get(s.id) ?? 0), 0);
      const left = leftOf(run, others);
      // two hand-offs can run at once: neither gets all of it
      const usd = kind === 'child' ? Math.min(left, CHAT.limits.stepUsd) : left;
      if (usd < ROUTE_RUN.minUsd) throw new CapReached(W.cap(run.route.capUsd));
      held.set(sessionId, usd);
      return Math.floor(usd * 1e4) / 1e4;
    },
    changed(s) {
      const run = runs.get(s.requestId);
      if (!run) return;
      const paid = withCost(run, s);
      commit(run, paid);
      if (closed || isOver(run.status)) return;
      const own = isCurrent(run, s.id);
      if (s.status === 'waiting' && asked(run.id)) apply(run.id, { type: 'gate', own });
      if (!own) return;
      if (s.status === 'running') apply(run.id, { type: 'resumed' });
      else if (s.status === 'error') apply(run.id, failedStep(run, s.reason));
      else if (s.status === 'stopped')
        apply(run.id, { type: 'end', status: 'stopped', step: 'stopped', why: W.stopped });
    },
    step(s) {
      const run = runs.get(s.requestId);
      return run !== undefined && isCurrent(run, s.id);
    },
    ended(s, report) {
      const run = runs.get(s.requestId);
      if (!run || closed || s.status !== 'done' || !isCurrent(run, s.id)) return;
      if (s.unfinished !== undefined)
        return apply(run.id, { type: 'pause', why: W.unfinished(nextStep(run) + 1, s.unfinished) });
      apply(run.id, { type: 'finished', report });
      launch(run.id);
    },
    stopStep(s) {
      const run = runs.get(s.requestId);
      if (!run || closed || !isCurrent(run, s.id)) return false;
      stop(run.id);
      return true;
    },
    stuck(requestId, e) {
      const run = runs.get(requestId);
      if (!run || closed || isOver(run.status) || run.status === 'interrupted') return;
      const cap = e instanceof CapReached;
      apply(requestId, {
        type: 'end',
        status: cap ? 'stopped' : 'error',
        step: 'stopped',
        why: cap ? W.cap(run.route.capUsd) : W.resume(nextStep(run) + 1),
      });
    },
  };

  function discard(id: string): void {
    try {
      o.home.remove(file(id));
      runs.delete(id);
    } catch (e) {
      console.error(`fleet route: not removed (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    }
  }
}
