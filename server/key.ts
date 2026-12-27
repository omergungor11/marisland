/**
 * The secret of one bridge start (TASK-752). An island may run code, and that code reaches localhost like
 * any other program; `origin.ts` cannot tell it from the panel. So the bridge talks only to who has the
 * link it printed. The secret lives in this closure and in that one line: never in the environment, an
 * argv, a file or an event, because an island could read it there.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { FLEET_KEY_HASH, FLEET_PORT, FLEET_WS_PROTOCOL } from '../src/fleet/protocol.ts';

/** `pnpm preview` (package.json). `pnpm dev` has 5173, which the line under the link says. */
const PAGE = 'http://localhost:4173/';

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

export interface BridgeKey {
  /** In constant time. */
  matches(said: string | undefined): boolean;
  /** The secret is somewhere in this text, as when the printed link was pasted into a prompt. */
  quotedIn(text: string): boolean;
  /** The page with the secret in its fragment, which a browser sends to no server. */
  link(port: number): string;
}

export function createKey(): BridgeKey {
  const secret = randomBytes(32).toString('base64url');
  const want = digest(secret);
  return {
    matches: (said) => said !== undefined && timingSafeEqual(digest(said), want),
    quotedIn: (text) => text.includes(secret),
    link: (port) =>
      `${PAGE}${port === FLEET_PORT ? '' : `?bridge=${port}`}#${FLEET_KEY_HASH}=${secret}`,
  };
}

/** What a request presents. */
export const requestKey = (h: IncomingHttpHeaders): string | undefined =>
  /^Bearer (\S+)$/.exec(h.authorization ?? '')?.[1];
/** What a socket presents: a browser can set no header there, but it can offer subprotocols. */
export const socketKey = (h: IncomingHttpHeaders): string | undefined =>
  h['sec-websocket-protocol']
    ?.split(',')
    .map((p) => p.trim())
    .find((p) => p !== FLEET_WS_PROTOCOL);
