import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { withEverythingDrawn } from './prewarm.ts';

/** TASK-705: the loader draws every object once; nothing of that may leak into the real frames. */
describe('withEverythingDrawn', () => {
  const build = () => {
    const scene = new THREE.Scene();
    const box = new THREE.BoxGeometry();
    const hidden = new THREE.Mesh(box, new THREE.MeshBasicMaterial());
    hidden.visible = false;
    hidden.customDepthMaterial = new THREE.MeshDepthMaterial();
    const twin = new THREE.Mesh(box, new THREE.MeshBasicMaterial());
    const empty = new THREE.InstancedMesh(new THREE.PlaneGeometry(), twin.material, 4);
    empty.count = 0;
    const many = new THREE.InstancedMesh(box, twin.material, 9);
    const light = new THREE.DirectionalLight();
    light.visible = false;
    scene.add(hidden, twin, empty, many, light);
    return { scene, box, hidden, twin, empty, many, light };
  };

  it('shows every mesh with one instance and one triangle, and leaves the lights alone', () => {
    const { scene, box, hidden, twin, empty, many, light } = build();
    let ran = false;
    withEverythingDrawn(scene, () => {
      ran = true;
      for (const o of [hidden, twin, empty, many])
        expect([o.visible, o.frustumCulled]).toEqual([true, false]);
      expect([hidden.castShadow, twin.castShadow]).toEqual([true, false]);
      expect([empty.count, many.count]).toEqual([1, 1]);
      expect(box.drawRange.count).toBe(3);
      expect(light.visible).toBe(false);
    });
    expect(ran).toBe(true);
  });

  it('restores everything, also when the draw throws', () => {
    const { scene, box, hidden, empty, many } = build();
    const boom = (): void => {
      throw new Error('boom');
    };
    expect(() => withEverythingDrawn(scene, boom)).toThrow('boom');
    expect([hidden.visible, hidden.frustumCulled, hidden.castShadow]).toEqual([false, true, false]);
    expect([empty.count, many.count]).toEqual([0, 9]);
    expect(box.drawRange).toEqual({ start: 0, count: Infinity });
  });
});
