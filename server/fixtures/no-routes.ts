import type { ChatOptions } from '../chat.ts';

/** For tests of a chat that approves nothing. */
export const noRoutes: ChatOptions['routes'] = {
  list: () => [],
  approve: () => undefined,
  stop: () => undefined,
  go: () => undefined,
  busy: () => false,
  forget: () => undefined,
};
