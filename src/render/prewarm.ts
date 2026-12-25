import * as THREE from 'three';

/**
 * Loader-time prewarm (TASK-705). A program, a render pipeline (Metal / D3D build one per program ×
 * vertex layout × target format, at its first draw) and a buffer upload all cost their time on
 * first use; without this the first zoom-in pays for them inside visible frames.
 */

/**
 * Run `draw` with every object of `scene` drawable (visible, unculled, casting its shadow when it has a
 * depth material) but cheap: one instance, one triangle. Buffers still upload whole. Lights stay as
 * they are (their number is part of every lit program's key). Everything is restored, also when
 * `draw` throws.
 */
export function withEverythingDrawn(scene: THREE.Object3D, draw: () => void): void {
  const undo: (() => void)[] = [];
  const cut = new Set<THREE.BufferGeometry>();
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) return;
    const { visible, frustumCulled, castShadow } = o;
    undo.push(() => Object.assign(o, { visible, frustumCulled, castShadow }));
    o.visible = true;
    o.frustumCulled = false;
    if (o.customDepthMaterial) o.castShadow = true;
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh) {
      const { count } = m;
      undo.push(() => (m.count = count));
      m.count = Math.min(1, m.instanceMatrix.count);
    }
    const g = m.geometry as THREE.BufferGeometry | undefined;
    if (g && !cut.has(g)) {
      cut.add(g);
      const { start, count } = g.drawRange;
      undo.push(() => g.setDrawRange(start, count));
      g.setDrawRange(start, Math.min(3, count));
    }
  });
  try {
    draw();
  } finally {
    for (const f of undo) f();
  }
}

/**
 * Link the programs of full-screen `materials` for `target` (the output colour space is part of a
 * program's key: null = the canvas). Resolves when the driver is done; links run in parallel.
 */
export function compileFullscreen(
  renderer: THREE.WebGLRenderer,
  materials: Iterable<THREE.Material>,
  target: THREE.WebGLRenderTarget | null,
): Promise<unknown> {
  const scene = new THREE.Scene();
  // never drawn, so never uploaded: only its attribute names reach the program key
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  for (const m of materials) scene.add(new THREE.Mesh(geometry, m));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  try {
    return renderer.compileAsync(scene, new THREE.Camera());
  } finally {
    renderer.setRenderTarget(before);
  }
}
