/** Agents and skills as the panel shows them (TASK-734): pure, no DOM. */
import type { FleetIsland, StudioIsland, StudioItem, StudioState } from './protocol.ts';

export const studioIsland = (
  st: StudioState | undefined,
  island: FleetIsland,
): StudioIsland | undefined => st?.islands.find((i) => i.island === island);

/** Agents a session may start as now; the bridge checks again. */
export const usableAgents = (st: StudioState | undefined, island: FleetIsland): StudioItem[] =>
  (studioIsland(st, island)?.items ?? []).filter(
    (x) => x.kind === 'agent' && x.foreign === undefined && x.problem === undefined,
  );
