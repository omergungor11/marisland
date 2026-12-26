/**
 * Values of the static occupancy grid. A leaf module: the edit model needs them on the page, and
 * must not bring `settlements.ts` and every theme planner into the first download (TASK-708).
 */

/** Occupancy value for structures (ground cover avoids these; trees avoid any non-zero). */
export const OCC_STRUCTURE = 2;
/** Occupancy value for footpaths. */
export const OCC_PATH = 1;
