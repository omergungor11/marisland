/**
 * The world's data as the page reads it: types, samplers, edits, the whale route. Everything of the
 * world but the generator, which only the worker runs; the page loads it on demand (TASK-708). App
 * code imports from here, never from `index.ts`: that would put the generator back into the first
 * download (`scripts/bundle-size.test.ts` fails then).
 */
export * from './types.ts';
export * from './edit-types.ts';
export { CHUNK_HAS_LAND, CHUNK_HAS_SHALLOW } from './gen/chunks.ts';
export { dataLakeOf, lakeEdge, lakePoint, type DataLake, type LakeOutline } from './data-lake.ts';
export { slopeAtCell } from './gen/zones.ts';
export { openSeaAt, reefClearance, routeClearance } from './gen/reefs.ts';
export {
  planWhaleRoute,
  routeAt as whaleRouteAt,
  whaleEventAt,
  whaleEvents,
  whaleTimes,
  type WhaleEvent,
  type WhaleRoute,
} from './gen/whale-route.ts';
export { PropFlag, PROP_FLAGS, growPropStore, propCapacity, type PropStore } from './prop-store.ts';
export {
  applyEdit,
  canPlace,
  canonicalCmd,
  decodeLog,
  editHash,
  encodeLog,
  propIdAt,
  propIndexOf,
  replay,
  type EditPatchData,
  type PlaceCheck,
} from './edit.ts';
