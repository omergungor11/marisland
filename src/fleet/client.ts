/**
 * Fleet client (TASK-563, `mar-plans/FLEET.md`): the browser's view of the bridge. One store, fed
 * either by the WebSocket (`live`), by the deterministic mock (`mock`), or by nothing (`off`).
 * No three.js; the only wall-clock reads are the live socket's (the mock gets `now` passed in).
 */
import { FLEET } from '../content/fleet.ts';
import { applyKnowledge, type KnowledgeView } from './brand-view.ts';
import { createFleetMock, type FleetChain, type FleetMock } from './mock.ts';
import {
  FLEET_PORT,
  FLEET_REFUSED,
  FLEET_WS_PATH,
  FLEET_WS_PROTOCOL,
  type BridgeInfo,
  type ChatEvent,
  type ChatState,
  type ChatTurn,
  type FleetChat,
  type FleetBrand,
  type FleetCommand,
  type FleetEvent,
  type FleetGate,
  type FleetLine,
  type FleetProject,
  type FleetRequest,
  type FleetSession,
  type ScheduleState,
  type StudioPreview,
  type StudioState,
  type TerminalAsk,
} from './protocol.ts';

export interface Refusal {
  n: number;
  message: string;
}

/** A command type; with a session id behind it when the refusal names one (TASK-748). */
export type RefusalKey = FleetCommand['type'] | `${FleetCommand['type']}:${string}`;

export type FleetMode = 'live' | 'mock' | 'off';

export interface FleetStore {
  readonly mode: FleetMode;
  /** The bridge talks to this page (mock: always true). */
  readonly connected: boolean;
  /**
   * TASK-752: there is a bridge, and it does not take this page: no key, or that of an earlier start. Only
   * another link helps, so nothing is tried again until `reconnect`.
   */
  readonly refused: boolean;
  /** A snapshot has arrived at least once (mock: at once): the panel may show. */
  readonly ready: boolean;
  readonly sessions: ReadonlyMap<string, FleetSession>;
  readonly requests: ReadonlyMap<string, FleetRequest>;
  /** Island hand-off gates (M42): pending, allowed, denied. */
  readonly gates: ReadonlyMap<string, FleetGate>;
  /** Rejected `gate` commands per gate id (a count: the panel re-enables the card on a rise). */
  readonly gateErrors: ReadonlyMap<string, number>;
  /** Last refusal per command type, or per session when it names one; `n` counts them, so a sender sees a new one (TASK-721). */
  readonly refusals: ReadonlyMap<RefusalKey, Refusal>;
  /** M43: registered projects (snapshot `projects`, then `project` events, upsert by id). */
  readonly projects: ReadonlyMap<string, FleetProject>;
  /** TASK-737; unset: an older bridge. */
  readonly brands?: readonly FleetBrand[];
  /** TASK-738; unset: an older bridge. */
  readonly knowledge?: KnowledgeView;
  /** The last snapshot's `bridge` (TASK-732); unset before it. */
  readonly bridge?: BridgeInfo;
  /** Scheduled tasks (TASK-733); unset: an older bridge. */
  readonly schedules?: ScheduleState;
  /** Agents and skills of the islands (TASK-734); unset: an older bridge. */
  readonly studio?: StudioState;
  /** The bridge's last preview for this client, until it is written. */
  readonly studioPreview?: StudioPreview;
  /** Id of the last preview that was written. */
  readonly studioDone?: string;
  /** Conversations (TASK-739); unset: an older bridge. */
  readonly chat?: ChatState;
  /** TASK-763: what an opened terminal job wants, by session id; empty again after a reconnect. */
  readonly asks: ReadonlyMap<string, TerminalAsk>;
  /** TASK-763: `press` of a "continue" → the session it started. */
  readonly copies: ReadonlyMap<string, string>;
  /** Turns of a conversation; undefined until `open` is answered, and again after a reconnect. */
  chatTurns(id: string): readonly ChatTurn[] | undefined;
  linesOf(sessionId: string): readonly FleetLine[];
  /** Called after every applied event and on connection changes; returns the unsubscribe. */
  subscribe(cb: () => void): () => void;
  /** Send a command to the bridge (mock: answered offline); false when it cannot (off, socket closed). */
  send(cmd: FleetCommand): boolean;
  /** Live: this tab has a new key; opens the socket again with it. */
  reconnect(): void;
  dispose(): void;
}

/** The store's reducer, shared by the live socket and the mock (exported for tests). */
export interface FleetState {
  sessions: Map<string, FleetSession>;
  requests: Map<string, FleetRequest>;
  gates: Map<string, FleetGate>;
  gateErrors: Map<string, number>;
  refusals: Map<RefusalKey, Refusal>;
  projects: Map<string, FleetProject>;
  brands?: readonly FleetBrand[];
  knowledge?: KnowledgeView;
  lines: Map<string, FleetLine[]>;
  ready: boolean;
  bridge?: BridgeInfo;
  schedules?: ScheduleState;
  studio?: StudioState;
  studioPreview?: StudioPreview;
  studioDone?: string;
  chat?: ChatState;
  chatTurns: Map<string, readonly ChatTurn[]>;
  asks: Map<string, TerminalAsk>;
  copies: Map<string, string>;
}

export const emptyFleetState = (): FleetState => ({
  sessions: new Map(),
  requests: new Map(),
  gates: new Map(),
  gateErrors: new Map(),
  refusals: new Map(),
  projects: new Map(),
  lines: new Map(),
  chatTurns: new Map(),
  asks: new Map(),
  copies: new Map(),
  ready: false,
});

/* TASK-739 */
function applyChat(st: FleetState, ev: ChatEvent): void {
  const put = (id: string, chat?: FleetChat): void => {
    if (!st.chat) return;
    const rest = st.chat.chats.filter((c) => c.id !== id);
    st.chat = { ...st.chat, chats: chat ? [chat, ...rest] : rest };
    st.chat.chats.sort((a, b) => b.updatedAt - a.updatedAt);
  };
  if (ev.type === 'chats') st.chat = ev.chat;
  else if (ev.type === 'route') {
    if (!st.chat) return;
    const rest = (st.chat.routes ?? []).filter((r) => r.id !== ev.run.id);
    st.chat = { ...st.chat, routes: [ev.run, ...rest].sort((a, b) => b.at - a.at) };
  } else if (ev.type === 'recipes') {
    if (st.chat) st.chat = { ...st.chat, recipes: ev.recipes, recipesBroken: ev.broken };
  } else if (ev.type === 'chat-turns') st.chatTurns.set(ev.id, ev.turns);
  else if (ev.type === 'chat-gone') {
    put(ev.id);
    st.chatTurns.delete(ev.id);
  } else {
    const { chat, turn } = ev;
    put(chat.id, chat);
    // the first turn is the whole conversation; of any other one the earlier turns may be missing
    const old = st.chatTurns.get(chat.id) ?? (chat.turns === 1 ? [] : undefined);
    if (!turn || !old) return;
    const at = old.findIndex((t) => t.id === turn.id);
    st.chatTurns.set(chat.id, at < 0 ? [...old, turn] : old.map((t, i) => (i === at ? turn : t)));
  }
}

function addLines(st: FleetState, sessionId: string, add: readonly FleetLine[]): void {
  let arr = st.lines.get(sessionId);
  if (!arr) st.lines.set(sessionId, (arr = []));
  // a replay fills the lines before the ones that already streamed in: collected, sorted once
  const late: FleetLine[] = [];
  for (const l of add) {
    const last = arr[arr.length - 1];
    if (!last || l.seq > last.seq) arr.push(l);
    else late.push(l);
  }
  if (late.length) {
    const have = new Set(arr.map((l) => l.seq));
    const n = arr.length;
    for (const l of late)
      if (!have.has(l.seq)) {
        have.add(l.seq);
        arr.push(l);
      }
    if (arr.length > n) arr.sort((a, b) => a.seq - b.seq);
  }
  if (arr.length > FLEET.linesCap) arr.splice(0, arr.length - FLEET.linesCap);
}

export function applyFleetEvent(st: FleetState, ev: FleetEvent): void {
  switch (ev.type) {
    case 'snapshot':
      st.sessions.clear();
      st.requests.clear();
      st.gates.clear();
      for (const s of ev.sessions) st.sessions.set(s.id, s);
      for (const r of ev.requests) st.requests.set(r.id, r);
      for (const g of ev.gates ?? []) st.gates.set(g.id, g);
      st.projects.clear();
      for (const p of ev.projects ?? []) st.projects.set(p.id, p);
      st.brands = ev.brands;
      // TASK-738: a new connection has opened no brand and asked for no preview
      st.knowledge = ev.knowledge && { learn: ev.knowledge.learn };
      st.bridge = ev.bridge;
      st.schedules = ev.schedules;
      st.studio = ev.studio;
      // previews belong to the connection that asked for them
      st.studioPreview = undefined;
      st.chat = ev.chat;
      st.chatTurns.clear();
      st.asks.clear();
      st.ready = true;
      break;
    case 'terminal-ask':
      st.asks.set(ev.ask.sessionId, ev.ask);
      break;
    case 'terminal-copy':
      st.copies.set(ev.press, ev.id);
      break;
    case 'schedules':
      st.schedules = ev.schedules;
      break;
    case 'studio':
      st.studio = ev.studio;
      break;
    case 'studio-preview':
      st.studioPreview = ev.preview;
      break;
    case 'studio-done':
      st.studioPreview = undefined;
      st.studioDone = ev.id;
      break;
    case 'chats':
    case 'chat':
    case 'chat-turns':
    case 'chat-gone':
    case 'route':
    case 'recipes':
      applyChat(st, ev);
      break;
    case 'session':
      st.sessions.set(ev.session.id, ev.session);
      break;
    case 'drop':
      st.sessions.delete(ev.sessionId);
      st.lines.delete(ev.sessionId);
      st.asks.delete(ev.sessionId);
      break;
    case 'project':
      if (ev.removed) st.projects.delete(ev.project.id);
      else st.projects.set(ev.project.id, ev.project);
      break;
    case 'brands':
      st.brands = ev.brands;
      break;
    case 'knowledge':
    case 'knowledge-preview':
    case 'knowledge-done':
      st.knowledge = applyKnowledge(st.knowledge, ev);
      break;
    case 'request':
      st.requests.set(ev.request.id, ev.request);
      break;
    case 'line':
      addLines(st, ev.line.sessionId, [ev.line]);
      break;
    case 'lines':
      addLines(st, ev.sessionId, ev.lines);
      break;
    case 'error':
      console.warn(`fleet: ${ev.message}`);
      if (ev.command) {
        const key: RefusalKey = ev.sessionId ? `${ev.command}:${ev.sessionId}` : ev.command;
        st.refusals.set(key, {
          n: (st.refusals.get(key)?.n ?? 0) + 1,
          message: ev.message,
        });
      }
      if (ev.gateId) st.gateErrors.set(ev.gateId, (st.gateErrors.get(ev.gateId) ?? 0) + 1);
      break;
    case 'gate':
      st.gates.set(ev.gate.id, ev.gate);
      break;
  }
}

/** `params.fleet` → mode; unset → live on a local host, off in capture and on public hosts. */
export function fleetModeOf(raw: '' | FleetMode, capture: boolean, hostname: string): FleetMode {
  if (raw) return raw;
  return !capture && FLEET.liveHosts.includes(hostname) ? 'live' : 'off';
}

export interface FleetClientOptions {
  mode: FleetMode;
  seed: number;
  /** Wall clock at page open (ms); the mock's session times are offsets from it. */
  now: number;
  /** Mock: no feed timer (capture), so a shot sees the same sessions at any warm-up. */
  frozen?: boolean;
  /** Mock: the scripted request chain's variant (M42, default `pending`). */
  chain?: FleetChain;
  /** Live: socket URL (default `ws://localhost:5174/ws`). */
  url?: string;
  /** Live: the bridge's key as this tab has it now (`fleet/key.ts`), '' without one. */
  key?: () => string;
}

export function createFleetClient(o: FleetClientOptions): FleetStore {
  const st = emptyFleetState();
  const subs = new Set<() => void>();
  const notify = (): void => {
    for (const cb of subs) cb();
  };
  const apply = (ev: FleetEvent): void => {
    applyFleetEvent(st, ev);
    notify();
  };
  let connected = o.mode === 'mock';
  let refused = false;
  let reconnect = (): void => {};
  let ws: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let mock: FleetMock | null = null;

  if (o.mode === 'mock')
    mock = createFleetMock(
      { seed: o.seed, now: o.now, frozen: o.frozen ?? false, chain: o.chain ?? 'pending' },
      apply,
    );
  else if (o.mode === 'live') {
    const url = o.url ?? `ws://localhost:${FLEET_PORT}${FLEET_WS_PATH}`;
    const R = FLEET.reconnect;
    let wait: number = R.firstMs;
    let failures = 0;
    let everOpen = false;
    const fail = (): void => {
      ws = null;
      if (connected) {
        connected = false;
        notify();
      }
      if (disposed) return;
      if (!everOpen && ++failures >= R.giveUpAfter) {
        console.info('fleet: bridge yok');
        return;
      }
      retry = setTimeout(connect, wait);
      wait = Math.min(wait * 2, R.maxMs);
    };
    const connect = (): void => {
      retry = null;
      let sock: WebSocket;
      try {
        const key = o.key?.();
        sock = new WebSocket(url, key ? [FLEET_WS_PROTOCOL, key] : [FLEET_WS_PROTOCOL]);
      } catch {
        fail();
        return;
      }
      ws = sock;
      sock.onmessage = (e) => {
        // not at `onopen`: a socket that is refused opens, too
        if (!connected) {
          everOpen = connected = true;
          failures = 0;
          wait = R.firstMs;
        }
        let ev: FleetEvent;
        try {
          ev = JSON.parse(String(e.data)) as FleetEvent;
        } catch {
          return;
        }
        apply(ev);
      };
      sock.onclose = (e) => {
        if (e.code !== FLEET_REFUSED) return fail();
        ws = null;
        connected = false;
        refused = true;
        notify();
      };
    };
    reconnect = () => {
      if (disposed) return;
      if (retry) clearTimeout(retry);
      if (ws) {
        ws.onclose = ws.onmessage = null;
        ws.close();
      }
      connected = refused = false;
      failures = 0;
      wait = R.firstMs;
      connect();
      notify();
    };
    connect();
  }

  return {
    mode: o.mode,
    get connected() {
      return connected;
    },
    get refused() {
      return refused;
    },
    reconnect: () => reconnect(),
    get ready() {
      return st.ready;
    },
    get bridge() {
      return st.bridge;
    },
    get schedules() {
      return st.schedules;
    },
    get studio() {
      return st.studio;
    },
    get studioPreview() {
      return st.studioPreview;
    },
    get studioDone() {
      return st.studioDone;
    },
    get chat() {
      return st.chat;
    },
    chatTurns: (id) => st.chatTurns.get(id),
    sessions: st.sessions,
    requests: st.requests,
    gates: st.gates,
    gateErrors: st.gateErrors,
    refusals: st.refusals,
    asks: st.asks,
    copies: st.copies,
    projects: st.projects,
    get brands() {
      return st.brands;
    },
    get knowledge() {
      return st.knowledge;
    },
    linesOf: (id) => st.lines.get(id) ?? [],
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    send(cmd) {
      if (mock) return mock.command(cmd);
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(cmd));
      return true;
    },
    dispose() {
      disposed = true;
      if (retry) clearTimeout(retry);
      retry = null;
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
      mock?.stop();
      mock = null;
      subs.clear();
    },
  };
}
