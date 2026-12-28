/**
 * What a session's status means for the user (TASK-721): pure, no DOM. The wire's `waiting` covers
 * four cases (see `WorkState`); every list, tip and card reads the state from here.
 */
import { FLEET_STATUS } from '../content/fleet.ts';
import {
  JOBS,
  TERMINAL_VIEW as T,
  WORK_STATE as W,
  type WorkState,
} from '../content/session-view.ts';
import { TERMINAL } from '../content/terminal.ts';
import type { FleetSession } from './protocol.ts';
import { glyphSvg } from './rows.ts';

type Source = Pick<FleetSession, 'source'>;
type Wire = Pick<FleetSession, 'status'> &
  Partial<Pick<FleetSession, 'source' | 'lastLine' | 'from' | 'reason'>>;

export const isTerminal = (s: Source): boolean => s.source === 'terminal';

/** A schedule started it on its own (TASK-733); "Şimdi çalıştır" is the user's start. */
export const byItself = (s: Pick<FleetSession, 'schedule'>): boolean =>
  s.schedule !== undefined && !s.schedule.manual;

/**
 * What a waiting terminal session asks, null when it asks nothing. The wire carries no "asks" flag:
 * the last tool stands for it, so a turn that ended right after an answered question reads as one
 * more question until its next tool call.
 */
export const askOf = (s: Wire): string | null =>
  s.source === 'terminal' && s.status === 'waiting' && s.lastLine
    ? Object.hasOwn(T.asking, s.lastLine)
      ? T.asking[s.lastLine]
      : null
    : null;

/** A copy of a terminal job that stopped only because it used up the turns of one run (TASK-763). */
export const outOfTurns = (s: Wire): boolean =>
  s.from !== undefined && s.status === 'error' && /max_turns/.test(s.reason ?? '');

/** `gates`: pending gates of this session. */
export function workState(s: Wire, gates: number): WorkState {
  if (gates > 0) return 'approval';
  if (outOfTurns(s)) return 'turn';
  if (s.status !== 'waiting') return s.status;
  if (s.source !== 'terminal') return 'handoff';
  return askOf(s) === null ? 'turn' : 'question';
}

/** The session cannot go on without the user. A terminal turn that merely ended does not count. */
export const needsUser = (w: WorkState): boolean => w === 'approval' || w === 'question';

export const stateGlyph = (w: WorkState): { color: string; svg: string } => ({
  color: W.color[w] || 'var(--acc)',
  svg: glyphSvg(W.glyph[w], FLEET_STATUS.sizePx),
});

/** An agent's name on screen: "default" is the island itself, never shown as that bare word. */
export const agentName = (agent: string): string =>
  agent === TERMINAL.mainAgent ? JOBS.page.agent : agent;

/** Who works: the agent; a terminal main thread goes by its project. */
export function whoOf(s: Pick<FleetSession, 'source' | 'agent' | 'projectName'>): string {
  if (!isTerminal(s) || s.agent !== TERMINAL.mainAgent) return agentName(s.agent);
  return s.projectName ?? T.name;
}
