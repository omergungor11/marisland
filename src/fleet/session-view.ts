/** The session view's head in words (TASK-721): pure, no DOM. */
import { THEMES } from '../content/themes.ts';
import { SESSION_VIEW as V, TERMINAL_VIEW as T, WORK_STATE as W } from '../content/session-view.ts';
import type { WorkState } from '../content/session-view.ts';
import { callText, lastAnswer, type LogBlock } from './log.ts';
import { isLive, type FleetGate, type FleetSession } from './protocol.ts';
import { chainOf, formatDuration, requestTree, type ChainNode } from './rows.ts';
import { askOf, isTerminal, needsUser, workState } from './state.ts';

type Store = Parameters<typeof chainOf>[0];

export interface ChainLinks {
  /** Title and size of the request; null for a session on its own. */
  request: { title: string; count: number } | null;
  parent: FleetSession | null;
  /** Hand-offs in start order, then the gates that wait. */
  children: { session: FleetSession | null; gate: FleetGate | null }[];
}

const find = (nodes: readonly ChainNode[], id: string): ChainNode | null => {
  for (const n of nodes) {
    const hit = n.session?.id === id ? n : find(n.children, id);
    if (hit) return hit;
  }
  return null;
};

/** Parent, children and pending hand-offs of a session: each one step away. */
export function chainLinks(store: Store, id: string): ChainLinks {
  const s = store.sessions.get(id);
  const c = chainOf(store, id);
  const node = c && find(c.roots, id);
  if (!s || !c || !node) return { request: null, parent: null, children: [] };
  return {
    request: { title: c.title, count: c.count },
    parent: (s.parentId && store.sessions.get(s.parentId)) || null,
    children: node.children.map(({ session, gate }) => ({ session, gate })),
  };
}

/** Subagents of a terminal session, in start order. */
export const subagentsOf = (
  store: Pick<Store, 'sessions'>,
  s: Pick<FleetSession, 'id' | 'requestId'>,
): FleetSession[] =>
  requestTree(store, s.requestId)
    .map((r) => r.session)
    .filter((x) => x.parentId === s.id);

export interface NowView {
  state: WorkState;
  head: string;
  /** Tool of the running call ('' none), shown bold before `text`. */
  tool: string;
  text: string;
  /** Does it wait for me? '' = nothing to add. */
  wait: string;
  /** It cannot go on without the user. */
  needs: boolean;
  /** "son hareket 3 dk önce" while it works, else "20 dk önce". */
  when: string;
}

const ago = (ms: number): string => {
  const d = formatDuration(ms);
  return ms < 60_000 ? d : `${d} önce`;
};

/** Answers "what is it doing now" and "is it waiting for me". */
export function nowView(
  s: FleetSession,
  links: ChainLinks,
  blocks: readonly LogBlock[],
  now: number,
): NowView {
  const gates = links.children.flatMap((c) => (c.gate ? [c.gate] : []));
  const state = workState(s, gates.length);
  const isle = (t: FleetSession['island']): string => THEMES[t].displayName;
  let tool = '';
  let text = '';
  if (state === 'approval') text = V.gates(gates.map((g) => isle(g.toIsland)).join(', '));
  else if (state === 'question') text = askOf(s) ?? '';
  else if (isTerminal(s)) text = s.lastLine ? T.lastTool(s.lastLine) : '';
  else if (state === 'handoff') {
    const kids = links.children.flatMap((c) => (c.session && isLive(c.session) ? [c.session] : []));
    if (kids.length) text = V.waitsFor(kids.map((k) => isle(k.island)).join(', '));
  } else if (state === 'running') {
    const b = blocks.at(-1);
    if (b?.kind === 'tools') {
      const c =
        [...b.calls].reverse().find((x) => x.result === null) ?? b.calls[b.calls.length - 1];
      tool = c.tool;
      text = callText(c);
    } else text = b?.kind === 'say' ? lastAnswer(blocks) : (s.lastLine ?? '');
  } else if (state === 'done') text = lastAnswer(blocks);
  else if (state !== 'queued') text = s.reason ?? '';
  const live = isLive(s);
  return {
    state,
    head: W.head[state],
    tool,
    text,
    wait: isTerminal(s) && !live ? '' : W.wait[state],
    needs: needsUser(state),
    when:
      state === 'running'
        ? V.lastMove(ago(now - s.updatedAt))
        : ago(now - (s.endedAt ?? s.updatedAt)),
  };
}
