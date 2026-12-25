import { it } from 'vitest';
import * as THREE from 'three';
import { Scope } from '../core/scope.ts';
import { generateWorld } from '../world/index.ts';
import { createLife } from './index.ts';
import type { Workers } from './workers.ts';
const T = ['hq', 'coding', 'marketing', 'qa', 'design', 'devops', 'research'];
it('counts', () => {
  for (const seed of [1001, 7, 42, 2024]) {
    const world = generateWorld(seed);
    for (const q of ['low', 'medium', 'high'] as const) {
      const life = createLife({
        world,
        scope: new Scope('x'),
        seed,
        quality: q,
        water: { splat: () => undefined },
        counters: { agents: 0 } as never,
        getTier: () => 2,
        cameraPos: new THREE.Vector3(0, 400, 0),
      });
      const w = life.kinds.workers as Workers;
      process.stdout.write(
        [
          seed,
          q,
          T.map((t, k) => t + ':' + w.residentsOf(k).length).join(' '),
          'res',
          w.residents,
          'cap',
          w.capacity,
        ].join(' ') + '\n',
      );
    }
  }
});
