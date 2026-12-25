/**
 * Who may talk to the bridge (TASK-730): it can start paid sessions and it serves the user's work,
 * so only a page on this machine may. Pure: no fs, no sockets.
 */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

const isLoopback = (url: string): boolean => {
  try {
    return LOOPBACK.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * `Origin` (sent by browsers on WebSockets, on every POST and on cross-origin reads) must be a
 * loopback page, any port; a request without one comes from a local tool such as curl. `Host` must
 * be loopback too: a foreign name that resolves to 127.0.0.1 (DNS rebinding) carries its own.
 */
export function allowedRequest(h: { origin?: string; host?: string }): boolean {
  if (h.host === undefined || !isLoopback(`http://${h.host}`)) return false;
  return h.origin === undefined || isLoopback(h.origin);
}
