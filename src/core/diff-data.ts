/**
 * First difference between two data graphs as `path: a / b`, or null (TASK-706: a world that crossed
 * a worker against a directly generated one). Exact: value bits (`Object.is`), key order, prototypes,
 * typed array types and layout, and sharing: what one graph refers to twice, the other must too.
 */
export function diffData(a: unknown, b: unknown): string | null {
  const twin = new Map<object, object>();
  const back = new Map<object, object>();
  /** `a` and `b` are met as a pair for the first time (true), again (false), or not paired (null). */
  const pair = (x: object, y: object): boolean | null => {
    if (!twin.has(x) && !back.has(y)) {
      twin.set(x, y);
      back.set(y, x);
      return true;
    }
    return twin.get(x) === y && back.get(y) === x ? false : null;
  };
  const stack: [unknown, unknown, string][] = [[a, b, '']];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [x, y, at] = top;
    if (typeof x !== 'object' || x === null || typeof y !== 'object' || y === null) {
      if (!Object.is(x, y) || typeof x === 'function') return `${at}: ${String(x)} / ${String(y)}`;
      continue;
    }
    if (Object.getPrototypeOf(x) !== Object.getPrototypeOf(y)) return `${at}: prototype`;
    const met = pair(x, y);
    if (met === null) return `${at}: shared differently`;
    if (!met) continue;
    if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) {
      if (pair(x.buffer, y.buffer) === null) return `${at}: buffer shared differently`;
      if (x.byteOffset !== y.byteOffset || x.byteLength !== y.byteLength) return `${at}: layout`;
      const p = new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
      const q = new Uint8Array(y.buffer, y.byteOffset, y.byteLength);
      for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return `${at}: byte ${i}`;
      continue;
    }
    const keys = Object.keys(x);
    if (keys.join('\n') !== Object.keys(y).join('\n')) return `${at}: keys`;
    for (const k of keys)
      stack.push([
        (x as Record<string, unknown>)[k],
        (y as Record<string, unknown>)[k],
        `${at}.${k}`,
      ]);
  }
  return null;
}
