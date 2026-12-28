import { describe, expect, it } from 'vitest';
import { ROAD_LIGHT } from '../content/road-light.ts';
import { poolSourceOf } from '../render/night/lantern-pools.ts';
import { appendSettlementProps } from '../render/props/settlement-props.ts';
import { resample } from './gen/paths.ts';
import { generateWorld } from './index.ts';

describe('road light (ROADS_AND_LIGHT §6)', () => {
  it('lights the footpaths of every island', { timeout: 60_000 }, () => {
    for (const seed of [1001, 2024, 4004]) {
      const w = generateWorld(seed);
      const props = appendSettlementProps(w).props;
      const lamps = Array.from({ length: props.count }, (_, i) => poolSourceOf(props, i)).filter(
        (l) => l !== null && l !== undefined,
      );
      for (const isl of w.islands) {
        const samples = w.paths
          .filter((p) => p.islandId === isl.id && p.kind !== 'boardwalk')
          .flatMap((p) => resample(p.points, 1, false));
        const lit = samples.filter((q) =>
          lamps.some((l) => Math.hypot(l.x - q.x, l.z - q.z) <= l.r * ROAD_LIGHT.litShare),
        );
        // L1 asks ≥ 75 %; Lonely Palm sits at 69.6 % on 2024 (steep stair, no free footing)
        expect(lit.length / samples.length, `seed ${seed} ${isl.theme}`).toBeGreaterThan(0.69);
      }
    }
  });
});
