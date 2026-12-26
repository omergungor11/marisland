import * as THREE from 'three';

/**
 * CPU copies of static vertex data (TASK-709). three keeps every attribute's typed array for the life
 * of the geometry, but reads it only to create or refill its GL buffer. For geometry written once
 * that copy was half of the page's heap (`performance.memory` counts array buffers).
 *
 * After `freeAfterUpload` an attribute's `array` is null once its buffer exists: a later reader fails
 * at once instead of reading stale or empty data. Only for geometry that
 * - belongs to the world scope: a lost context rebuilds the world from its seed, never from here;
 * - is never written again (`needsUpdate` would throw);
 * - no CPU code reads after the first draw (merges, bounds, statistics);
 * - shares no attribute with a geometry that is disposed earlier: three deletes the buffer with the
 *   first of them, and the others would upload again.
 */
const BYTES = new WeakMap<object, number>();

/**
 * Give an array's memory back now. Dropping the reference is not enough: a small wrapper is all V8 sees,
 * so tens of MB of dead buffers wait for its next full GC (over 40 MB after boot). Moving the buffer
 * to one of size 0 frees it at once. Only for an array nobody else holds; one that is a window into
 * a larger buffer is left to the GC, and so is every array in a browser without `transfer`.
 */
export function releaseArray(a: ArrayBufferView): void {
  const b = a.buffer as ArrayBuffer & { transfer?: (size: number) => ArrayBuffer };
  if (a.byteLength === b.byteLength) b.transfer?.(0);
}

type AnyAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** three calls it as a method of the attribute, right after `bufferData`. */
function release(this: THREE.BufferAttribute): void {
  BYTES.set(this, this.array.byteLength);
  releaseArray(this.array);
  (this as { array: unknown }).array = null;
}

const markStatic = (a: AnyAttribute | null | undefined): void => {
  if (a instanceof THREE.BufferAttribute) a.onUpload(release);
};

/** Free the CPU copy of `g` (the attributes `names`, default all and the index) when it is on the GPU. */
export function freeAfterUpload<G extends THREE.BufferGeometry>(
  g: G,
  names?: readonly string[],
): G {
  // what culling and picking would otherwise derive from the positions later
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  for (const name of names ?? Object.keys(g.attributes)) markStatic(g.attributes[name]);
  if (!names) markStatic(g.index);
  return g;
}

/** False once `freeAfterUpload` let go of the attribute's data. */
export const hasCpuCopy = (a: AnyAttribute): boolean => !BYTES.has(a);

/** Size of an attribute's GL buffer, with or without its CPU copy. */
export const attributeBytes = (a: AnyAttribute): number => BYTES.get(a) ?? a.array.byteLength;

/** Bytes of a geometry's buffers (attributes and index). */
export function geometryBytes(g: THREE.BufferGeometry): number {
  let b = g.index ? attributeBytes(g.index) : 0;
  for (const a of Object.values(g.attributes)) b += attributeBytes(a);
  return b;
}
