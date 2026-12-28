import type { ThemeId } from '../world/types.ts';

/**
 * Terminal sessions (TASK-730, D-206 M57): the bridge's read-only view of Claude Code sessions the
 * user runs in a terminal. Limits are defaults (`fleet.config.json → terminal` overrides); the
 * feature itself is off unless switched on (`server/config.ts`).
 */
export const TERMINAL = {
  /** Only transcripts changed within this window are read. */
  windowHours: 24,
  /** Published sessions, subagents included (live first, then newest). */
  maxSessions: 40,
  /** No conversation line for this long: the session counts as finished (closed without a mark). */
  staleMinutes: 30,
  titleMax: 60,
  /** Agent label of a session's main thread. */
  mainAgent: 'default',
  /** TASK-763: copies of terminal jobs that may run at the same time. */
  copies: 2,
  /** What an opened job shows at most: characters, and options of a question. */
  ask: {
    questions: 4,
    options: 6,
    question: 600,
    label: 120,
    about: 240,
    plan: 6000,
    said: 4000,
    /** The user's answer. */
    answer: 8000,
  },
  /** Island when no rule matches. */
  defaultIsland: 'coding' as ThemeId,
} as const;

/**
 * Agent type → island, first match wins (case-insensitive). A subagent that matches nothing stays
 * on its parent's island; a main thread goes by its project (`fleet.config.json →
 * terminal.projects`), else to `TERMINAL.defaultIsland`.
 */
export const TERMINAL_AGENT_ISLANDS: ReadonlyArray<readonly [RegExp, ThemeId]> = [
  [/^(engine|worldgen)$/i, 'coding'],
  [/^(shader|props|life)$/i, 'design'],
  [/qa|test|review|verif/i, 'qa'],
  [/devops|deploy|\bci\b|infra/i, 'devops'],
  [/design|shader|\bui\b|\bux\b/i, 'design'],
  [/market|seo|copy|content/i, 'marketing'],
  [/^explore$|research|search|docs|guide/i, 'research'],
  [/^plan$|architect|orchestrat/i, 'hq'],
];
