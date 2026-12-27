/**
 * The bridge's key in this tab (TASK-752). It comes in the fragment of the link the bridge printed,
 * leaves the address bar at once and lasts as long as the tab: `sessionStorage`, so that a reload keeps
 * it. Nothing here logs it or gives it to anybody but the two places that talk to the bridge.
 */
import { FLEET_KEY_HASH } from './protocol.ts';

const SLOT = 'marisland.fleet.key';
const LINK = new RegExp(`^#${FLEET_KEY_HASH}=([\\w-]*)$`);

export interface KeyPage {
  location: Pick<Location, 'hash' | 'pathname' | 'search'>;
  history: Pick<History, 'replaceState' | 'state'>;
  readonly sessionStorage: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface FleetKey {
  /** Takes the key out of the address, if there is one; true: this tab has a new one. */
  take(): boolean;
  /** '' without one. */
  get(): string;
}

export function createFleetKey(w: KeyPage): FleetKey {
  /** For a browser that refuses the storage. */
  let held = '';
  return {
    take() {
      const m = LINK.exec(w.location.hash);
      if (!m) return false;
      w.history.replaceState(w.history.state, '', w.location.pathname + w.location.search);
      if (!m[1]) return false;
      held = m[1];
      try {
        w.sessionStorage.setItem(SLOT, held);
      } catch {
        // it lasts until the next reload
      }
      return true;
    },
    get() {
      if (held) return held;
      try {
        return w.sessionStorage.getItem(SLOT) ?? '';
      } catch {
        return '';
      }
    },
  };
}
