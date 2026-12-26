/**
 * `PreToolUse` hook of a run with the web (TASK-742, `web-spawn.ts`): one call on stdin, a refusal on
 * stdout or nothing. Whatever goes wrong here refuses the call: exit 2, and `onFailure: "block"` when
 * this file does not even start. What it needs comes in the environment, because an error message that
 * reaches the model quotes the command line.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { userInfo } from 'node:os';
import { randomUUID } from 'node:crypto';
import { WEB } from '../src/content/web.ts';
import { readTerms, refusal } from './web-guard.ts';
import type { WebGuardEnv } from './web-spawn.ts';

try {
  const o = JSON.parse(process.env.FLEET_WEB_GUARD ?? '') as WebGuardEnv;
  const calls = process.env.FLEET_WEB_CALLS;
  if (!calls) throw new Error('no counter');
  const call = JSON.parse(readFileSync(0, 'utf8')) as { tool_name?: unknown; tool_input?: unknown };
  const why = await refusal(call.tool_name, call.tool_input, {
    ...o,
    terms: () => readTerms(o.home, userInfo().username),
    // calls of one message are checked at the same time: each finds its own line
    count(kind) {
      const mine = `${kind} ${randomUUID()}`;
      appendFileSync(calls, `${mine}\n`);
      const same = readFileSync(calls, 'utf8')
        .split('\n')
        .filter((l) => l.startsWith(`${kind} `));
      return same.indexOf(mine) + 1 || Infinity;
    },
    lookup: async (host) => (await lookup(host, { all: true })).map((a) => a.address),
  });
  if (why)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: why,
        },
      }),
    );
} catch {
  // the error could quote a private file
  process.stderr.write(WEB.refuse.broken);
  process.exitCode = 2;
}
