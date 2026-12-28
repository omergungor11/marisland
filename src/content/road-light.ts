/** Road lantern pass (mar-docs/ROADS_AND_LIGHT.md §6); read by world/gen/road-lanterns.ts. */
export const ROAD_LIGHT = {
  /** A path sample is lit within this share of a pool's radius (L1). */
  litShare: 0.8,
  /** How far ahead (samples ≈ u) a new lantern is tried first, so it covers both ways. */
  ahead: [3, 2, 4, 1, 0, -1, -2],
  /** Lantern offset past the path's half width (u). */
  side: 0.8,
  /** Clearance from every path axis past the half width (u, C1). */
  pathGap: 0.3,
  /** Min distance between a new lantern and any lantern (u, L3). */
  spacing: 6,
  maxPerIsland: 40,
  minShore: 1,
  /** Above the flat foot of the waterfalls, whose rock ring must keep its spots (TASK-684). */
  minY: 0.8,
  /** Footprint disc (u), its clearance from other sites and the ground relief under it. */
  radius: 0.35,
  gap: 0.1,
  maxRelief: 1.2,
  def: 'lanternPost',
  themeDef: { devops: 'lavaLantern' } as Readonly<Record<string, string>>,
} as const;
