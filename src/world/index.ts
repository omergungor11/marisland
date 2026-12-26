/**
 * World generation entry point (ARCHITECTURE §2). Pure data, no three.js.
 * seed → layout → raw land → shore SDF → shelf/beach heights → zones → settlements
 * (pads, paths, docks) → boat routes → chunks → occupancy + prop scatter → hashes.
 *
 * For the worker, scripts and tests; the page imports `data.ts` (TASK-708).
 */
export * from './data.ts';
export { generateWorld, STAGE_HASH_KEYS, type GenerateOptions } from './generate.ts';
