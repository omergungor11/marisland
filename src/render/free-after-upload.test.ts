import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  attributeBytes,
  freeAfterUpload,
  geometryBytes,
  hasCpuCopy,
  releaseArray,
} from './free-after-upload.ts';
import { createPropBatcher } from './props/batcher.ts';
import { createPropMaterials } from './materials/prop-materials.ts';
import { createWorldTextures } from './world-textures.ts';
import { buildTerrain } from './terrain/terrain.ts';
import { TERRAIN_LOD } from '../content/terrain.ts';
import { PROP_DEFS, PROP_DEF_INDEX } from '../content/props.ts';
import { buildProp } from '../geo/index.ts';
import { buildAirshipGeometry } from '../geo/sky-craft.ts';
import { biomeCanopy } from '../content/biome-scatter.ts';
import { createPropStore, PropFlag } from '../world/prop-store.ts';
import { generateWorld } from '../world/index.ts';
import { THEME_IDS, type Heightfield } from '../world/types.ts';
import { Scope } from '../core/scope.ts';

/**
 * The buffer side of three (WebGLAttributes / WebGLGeometries): a buffer is made from the CPU copy at an
 * attribute's first draw and deleted with the first geometry that holds it. Drawing an attribute
 * with neither a buffer nor a CPU copy is the fault TASK-709 must not have.
 */
class FakeGpu {
  private buffers = new WeakSet<object>();
  private known = new WeakSet<object>();

  draw(root: THREE.Object3D): void {
    root.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (!g) return;
      const attributes = (): THREE.BufferAttribute[] =>
        [...Object.values(g.attributes), g.index].filter((a) => a !== null) as never;
      if (!this.known.has(g)) {
        this.known.add(g);
        g.addEventListener('dispose', () => {
          for (const a of attributes()) this.buffers.delete(a);
          this.known.delete(g);
        });
      }
      for (const a of attributes()) {
        if (this.buffers.has(a)) continue;
        if (!hasCpuCopy(a)) throw new Error(`${o.name}: nothing left to upload`);
        this.buffers.add(a);
        a.onUploadCallback();
      }
    });
  }
}

const counters = () => ({
  hardPops: 0,
  instances: 0,
  groundCover: 0,
  agents: 0,
  particles: 0,
  gpuMemoryMB: 0,
  rebuilds: 0,
});

describe('freeAfterUpload (TASK-709)', () => {
  it('drops the arrays at the first upload; sizes, counts and bounds stay', () => {
    const g = new THREE.BoxGeometry();
    const bytes = geometryBytes(g);
    freeAfterUpload(g);
    expect(hasCpuCopy(g.getAttribute('position'))).toBe(true); // not drawn yet
    new FakeGpu().draw(new THREE.Mesh(g));
    const p = g.getAttribute('position');
    expect(hasCpuCopy(p)).toBe(false);
    expect(hasCpuCopy(g.index!)).toBe(false);
    expect(() => p.getX(0)).toThrow(); // loud, not NaN
    expect([geometryBytes(g), attributeBytes(p), p.count]).toEqual([bytes, 24 * 12, 24]);
    expect(g.boundingSphere).not.toBeNull();
    expect(g.boundingBox).not.toBeNull();
  });

  it('frees only the named attributes', () => {
    const g = freeAfterUpload(new THREE.BoxGeometry(), ['uv']);
    new FakeGpu().draw(new THREE.Mesh(g));
    const left = ['position', 'normal', 'uv'].filter((n) => hasCpuCopy(g.getAttribute(n)));
    expect(left).toEqual(['position', 'normal']);
    expect(hasCpuCopy(g.index!)).toBe(true);
  });
});

describe('released buffers', () => {
  it('are given back at once, a window into a larger buffer is not', () => {
    const own = new Float32Array(8);
    releaseArray(own);
    expect(own.buffer.byteLength).toBe(0);
    const pool = new Float32Array(8);
    releaseArray(pool.subarray(2, 4));
    expect(pool.buffer.byteLength).toBe(32);
  });

  it('belong to one attribute only: no two built props share one', () => {
    const seen = new Map<ArrayBufferLike, string>();
    const check = (name: string, g: THREE.BufferGeometry): void => {
      for (const [k, a] of Object.entries(g.attributes)) {
        const { buffer } = (a as THREE.BufferAttribute).array;
        expect(seen.get(buffer), `${name} ${k}`).toBeUndefined();
        seen.set(buffer, `${name} ${k}`);
      }
    };
    for (const d of PROP_DEFS)
      for (const lod of [0, 1] as const)
        for (const again of [0, 1]) check(`${d.id} L${lod} #${again}`, buildProp(d.geo, 1, 0, lod));
    for (const again of [0, 1]) check(`airship #${again}`, buildAirshipGeometry());
  });
});

describe('props without CPU copies', () => {
  const { grounded, windy, clusterable } = PropFlag;
  const make = () => {
    const s = createPropStore(64);
    for (const [isl, x0] of [
      [0, 0],
      [1, 1000],
    ] as const) {
      for (let v = 0; v < 7; v++)
        s.push(PROP_DEF_INDEX.cultureGate, v, x0 + v * 6, 0, 0, 0, 1, isl, 0, windy);
      for (let k = 0; k < 4; k++)
        s.push(PROP_DEF_INDEX.pine, 0, x0 + k, 0, 20, 0, 1, isl, 0, grounded | windy | clusterable);
      s.push(PROP_DEF_INDEX.lighthouse, 0, x0, 0, -30, 0, 1, isl, 0, grounded);
    }
    const scope = new Scope('t');
    const pm = createPropMaterials(scope);
    const b = createPropBatcher(s, {
      scope,
      seed: 7,
      counters: counters(),
      materialFor: pm.materialFor,
      depthMaterialFor: pm.depthMaterialFor,
      mergedMaterialFor: pm.mergedFor,
      softAppear: true,
      castShadows: true,
      instantEdits: true,
    });
    return { s, b, gpu: new FakeGpu(), scope };
  };
  const position = (g: { mesh: THREE.InstancedMesh }) => g.mesh.geometry.getAttribute('position');

  it('keeps what the merges read, frees trees, big props and the merged meshes', () => {
    const { b, gpu } = make();
    gpu.draw(b.group);
    for (const g of b.groups) {
      if (g.def.id === 'treeBlob') continue;
      const mergeable = g.lod === 1 || g.def.id === 'cultureGate';
      const small = position(g).count <= 2000;
      if (mergeable) expect(hasCpuCopy(position(g)), g.mesh.name).toBe(true);
      if (g.lod === 0 && (g.def.id === 'pine' || !small))
        expect(hasCpuCopy(position(g)), g.mesh.name).toBe(false);
    }
    b.setTier(2, 0);
    b.update(0, 0, 0, new THREE.Vector3(20, 15, 40));
    gpu.draw(b.group);
    for (const m of [...b.nearMerge!.meshes, ...b.farMerge!.meshes])
      expect(hasCpuCopy(m.mesh.geometry.getAttribute('position'))).toBe(false);
    expect(b.nearMerge!.meshes.length).toBeGreaterThan(0);
  });

  it('edits, grown and new groups, tier changes and new merges draw from what is left', () => {
    const { s, b, gpu } = make();
    const cam = new THREE.Vector3(20, 15, 40);
    let time = 0;
    const frame = (): void => {
      time += 3;
      b.update(time, 0, 0, cam);
      gpu.draw(b.group);
    };
    b.setTier(1, 0);
    frame();
    const add = (def: string, variant: number, x: number, isl: number, flags: number): number => {
      s.push(PROP_DEF_INDEX[def], variant, x, 0, 24, 0, 1, isl, 0, flags);
      return s.count - 1;
    };
    // pine appended until its group is reallocated; the same buffers serve the other island's group
    let grown = 0;
    for (let k = 0; k < 12; k++) {
      grown += b.rewrite([add('pine', 0, k, 0, grounded | windy | clusterable)], time).grown;
      frame();
    }
    expect(grown).toBeGreaterThan(0);
    b.rewrite([add('lighthouse', 0, 12, 2, grounded)], time); // a big prop's first on an island
    frame();
    // remove and restore a merged gate: the island is merged again from the CPU copies
    for (const flags of [windy | PropFlag.removed, windy]) {
      s.flags[0] = flags;
      b.rewrite([0], time);
      for (const t of [2, 3, 0, 1]) {
        b.setTier(t, time);
        frame();
      }
    }
    cam.set(1020, 15, 40);
    b.setTier(2, time);
    frame();
    frame();
    expect(new Set(b.nearMerge!.meshes.map((m) => m.island))).toEqual(new Set([0, 1]));
  });
});

describe('tree colours without CPU copies', () => {
  it('a blob class first needed after its tree was drawn gets the colour it would have had', () => {
    // far blobs of the first theme's round trees take the colour of its own tree def
    const own = THEME_IDS.find(
      (t) => (biomeCanopy(t, 'deciduous')?.def ?? 'roundTree') !== 'roundTree',
    );
    const plain = THEME_IDS.find((t) => !biomeCanopy(t, 'deciduous'));
    if (!own || !plain) throw new Error('content changed: pick other themes');
    const height = {
      n: 2,
      cellSize: 4096,
      originX: -2048,
      originZ: -2048,
      data: new Float32Array(4),
    };
    const colours = (drawFirst: boolean): number[] => {
      const flags = PropFlag.grounded | PropFlag.windy | PropFlag.clusterable;
      const s = createPropStore(16);
      const tree = (x: number, isl: number): void =>
        void s.push(PROP_DEF_INDEX.roundTree, 0, x, 0, 0, 0, 1, isl, 0, flags);
      tree(0, 0);
      const scope = new Scope('t');
      const b = createPropBatcher(s, {
        scope,
        seed: 7,
        counters: counters(),
        materialFor: () => new THREE.MeshLambertMaterial(),
        softAppear: true,
        castShadows: false,
        instantEdits: true,
        world: { height: height as Heightfield, islands: [{ theme: own }, { theme: plain }] },
      });
      if (drawFirst) new FakeGpu().draw(b.group);
      tree(400, 1);
      b.rewrite([1], 0);
      const blobs = b.groups.filter((g) => g.def.id === 'treeBlob');
      expect(blobs).toHaveLength(2);
      return [...blobs[1].mesh.geometry.getAttribute('color').array];
    };
    expect(colours(true)).toEqual(colours(false));
  });
});

describe('terrain without CPU copies', () => {
  it('keeps the level the island merge reads; edits rebuild the rest from the world', () => {
    const world = generateWorld(1001, { islands: 1 });
    const scope = new Scope('t');
    const terrain = buildTerrain(world, createWorldTextures(world, scope), 'high', scope);
    terrain.instant = true;
    const gpu = new FakeGpu();
    const isl = world.islands[0];
    const near = new THREE.Vector3(isl.cx, isl.peakY + 10, isl.cz);
    terrain.update(0, near);
    gpu.draw(terrain.group);
    const { mergeLevel } = TERRAIN_LOD;
    const fine = terrain.chunks.filter((c) => c.levels.some((m, lv) => m && lv !== mergeLevel));
    expect(fine.length).toBeGreaterThan(0);
    const bytes = terrain.bytes;
    for (const c of terrain.chunks)
      c.levels.forEach((m, lv) => {
        if (m) expect(hasCpuCopy(m.geometry.getAttribute('position'))).toBe(lv === mergeLevel);
      });
    for (const c of fine) {
      terrain.rebuildChunk(c.cx, c.cz);
      gpu.draw(terrain.group);
    }
    terrain.update(1, near);
    expect(terrain.bytes).toBe(bytes); // unchanged data: the same sizes, counted without the arrays
    terrain.update(2, new THREE.Vector3(isl.cx, 2000, isl.cz));
    gpu.draw(terrain.group);
    scope.dispose();
  });
});
