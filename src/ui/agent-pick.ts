import { STUDIO } from '../content/studio.ts';
import type { FleetStore } from '../fleet/client.ts';
import { usableAgents } from '../fleet/studio-view.ts';
import type { ThemeId } from '../world/types.ts';
import { escHtml as esc } from './md.ts';

/**
 * Agent choice where a session starts (TASK-734): the `<option>`s of an island, '' while it has no
 * agent to choose. `''` as a value is the island itself.
 */
export function agentOptions(
  store: Pick<FleetStore, 'studio'>,
  island: ThemeId,
  chosen: string,
): string {
  const agents = usableAgents(store.studio, island);
  if (!agents.length) return '';
  const option = (value: string, label: string, hint = ''): string =>
    `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}${hint ? ` title="${esc(hint)}"` : ''}>${esc(label)}</option>`;
  return [
    option('', STUDIO.pick.none),
    ...agents.map((a) => option(a.name, `${a.name} · ${a.model ?? ''}`, a.description)),
  ].join('');
}
