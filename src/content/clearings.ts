/** Empty-land cluster fill (mar-docs/ROADS_AND_LIGHT.md §5); read by world/gen/clearings.ts. */
import type { ThemeId } from '../world/types.ts';

export const CLEARINGS = {
  /** A land sample with no building, fixture, path or big prop within this (u) is empty. */
  emptyDist: 6,
  /** Empty share of an island's land the fill stops at (B1). */
  target: { default: 0.09, devops: 0.11 } as Readonly<Partial<Record<ThemeId, number>>> & {
    default: number;
  },
  /** Land samples every `step` grid cells, at least `landShore` u inland. */
  step: 2,
  landShore: 3,
  /** Cluster centres apart (u), pieces per cluster, cluster radius (u). */
  spacing: 8,
  count: [3, 7] as const,
  radius: [1.2, 4] as const,
  pathGap: 2,
  tries: 14,
  maxClusters: 40,
  /** The one tall piece of a cluster (B3) and the low ones; only (def, variant) pairs the island already draws. */
  big: [
    'roundTree',
    'canopyTree',
    'pine',
    'leanPalm',
    'palm',
    'basaltBoulder',
    'boulder',
    'rockCluster',
  ],
  small: ['floraBush', 'bush', 'rockCluster', 'boulder', 'grassTuft', 'flower', 'mushroom'],
  /** DevOps stays ash and stone (§5 table). */
  devopsBig: ['basaltBoulder', 'boulder', 'rockCluster'],
  bigScale: [1.1, 1.45] as const,
  smallScale: [0.6, 1] as const,
} as const;
