/** What the panel does with the link that a bridge prints (TASK-752), for the tests that start one. */
import { FLEET_KEY_HASH, FLEET_WS_PROTOCOL } from '../../src/fleet/protocol.ts';

/** '' as long as the link is not in the output. */
export const keyIn = (log: string): string =>
  new RegExp(`#${FLEET_KEY_HASH}=([\\w-]+)`).exec(log)?.[1] ?? '';
export const protocols = (key: string): string[] =>
  key ? [FLEET_WS_PROTOCOL, key] : [FLEET_WS_PROTOCOL];
export const auth = (key: string): { authorization: string } => ({
  authorization: `Bearer ${key}`,
});
