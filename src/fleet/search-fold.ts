/**
 * Search folding (TASK-619), shared by the bridge, the mock and the hit highlight: I, İ, ı and i are
 * one letter, so "istanbul" finds "İSTANBUL" and "FILE" finds "file". Pure.
 */
export const foldSearch = (s: string): string =>
  s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/i̇/g, 'i');

/** `[start, end)` of the first match of `q` in `text`, in `text`'s own indexes; null when none. */
export function findFolded(text: string, q: string): [number, number] | null {
  const needle = foldSearch(q);
  if (!needle) return null;
  // a decomposed İ folds from two units to one: keep where each folded unit came from
  let folded = '';
  const from: number[] = [];
  for (let i = 0; i < text.length;) {
    const n = text[i + 1] === '̇' && (text[i] === 'I' || text[i] === 'i') ? 2 : 1;
    const f = foldSearch(text.slice(i, i + n));
    for (let k = 0; k < f.length; k++) from.push(i);
    folded += f;
    i += n;
  }
  const at = folded.indexOf(needle);
  if (at < 0) return null;
  return [from[at]!, from[at + needle.length] ?? text.length];
}
