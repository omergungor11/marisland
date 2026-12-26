import type { FleetStore } from '../fleet/client.ts';
import type { KbApi } from '../fleet/kb.ts';
import type { ThemeId } from '../world/types.ts';

/** What the wide mode's tabs share (TASK-720; they were one closure in the old admin window). */
export interface BoardContext {
  store: FleetStore;
  /** null: no knowledge base (fleet off). */
  kb: KbApi | null;
  accents: Readonly<Record<ThemeId, string>>;
  /** World island name of a theme (the Session'lar search matches it). */
  islandName(theme: ThemeId): string;
  /** Fleet clock (ms; fixed under capture). */
  now(): number;
  /** Minutes east of UTC at `now` (fixed under capture). */
  tzMin(now: number): number;
  /** Capture: no focus moves. */
  capture: boolean;
  /** Open a session in the inspector's session view. */
  openSession(id: string): void;
  /** Open this hand-off's card in the inbox, where it is answered (TASK-744). */
  openGate(gateId: string): void;
  /** TASK-746: the dock strip is on screen beside the board, so its terminal can be offered. */
  hasTerminal(): boolean;
  openTerminal(sessionId: string): void;
  /** The wide mode is on screen (async loads render only then). */
  active(): boolean;
}
