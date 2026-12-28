/**
 * TASK-755: why a step ended badly, in words. The wire's `reason` is the CLI's or the bridge's own
 * text ("exit 1", "error_max_turns"); it stays reachable under "Teknik ayrıntılar". Pure.
 */
import { REASON } from '../content/session-view.ts';

export function reasonText(reason: string | undefined): string {
  if (!reason) return '';
  return REASON.known.find(([re]) => re.test(reason))?.[1] ?? REASON.unknown;
}
