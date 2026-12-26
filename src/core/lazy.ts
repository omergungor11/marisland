/**
 * A module loaded on demand (TASK-708), where the load can fail: offline, or an old page after a new
 * deploy when the hashed file is gone.
 *
 * Calls share one load; a failed one is forgotten so the next call tries again. Some browsers keep a
 * failed `import()` and reject the same URL without asking the server, so a retry asks for the chunk
 * under a new URL when the error names it (`…/<chunk>-<hash>.js`). Its own imports are relative and
 * resolve to the same files, so nothing is loaded twice.
 */
export class ChunkError extends Error {
  constructor(chunk: string, cause: unknown) {
    super(
      `chunk "${chunk}" did not load: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = 'ChunkError';
  }
}

export function lazyModule<T>(
  chunk: string,
  load: () => Promise<T>,
  loadUrl: (url: string) => Promise<T> = (url) => import(/* @vite-ignore */ url) as Promise<T>,
): () => Promise<T> {
  let pending: Promise<T> | null = null;
  let failedUrl = '';
  let retries = 0;
  const named = new RegExp(`https?://\\S+?/${chunk}-[\\w-]+\\.js`);
  return () =>
    (pending ??= (failedUrl ? loadUrl(`${failedUrl}?retry=${++retries}`) : load()).catch(
      (e: unknown) => {
        pending = null;
        failedUrl ||= named.exec(e instanceof Error ? e.message : String(e))?.[0] ?? '';
        throw new ChunkError(chunk, e);
      },
    ));
}
