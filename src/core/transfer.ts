/**
 * The buffers of every typed array reachable from plain data, each once (a buffer listed twice is a
 * DataCloneError). Posting with this list moves them; everything else is cloned as one graph, so two
 * fields that hold the same object or buffer still do on the other side.
 */
export function transferList(root: unknown): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v !== 'object' || v === null || seen.has(v)) continue;
    seen.add(v);
    if (ArrayBuffer.isView(v)) buffers.add(v.buffer as ArrayBuffer);
    else for (const k of Object.values(v)) stack.push(k);
  }
  return [...buffers];
}
