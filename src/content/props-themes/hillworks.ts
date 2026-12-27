/**
 * Hillside works (TASK-714, D-239): signal masts, pipeline stage decks and the chute between them.
 * Appended at the very end of PROP_DEFS so no existing defId shifts. Planner-pinned, never rolled.
 * Geometry: geo/themes/hillworks.ts, numbers: content/hillworks.ts.
 */
import { PropFlag } from '../../world/prop-store.ts';
import type { PropDef } from '../props.ts';
import { CHUTE, SIGNAL_MAST, STAGE_DECK } from '../hillworks.ts';

const { grounded, windy } = PropFlag;

export const HILLWORKS_PROP_DEFS: readonly PropDef[] = [
  // tier 0 like the semaphore tower they ring: the flags are what the hill shows from afar
  {
    id: 'signalMast',
    geo: 'signalMast',
    tier: 0,
    variants: 7,
    rollVariants: 1,
    footprint: SIGNAL_MAST.plinth,
    flags: grounded | windy,
  },
  // the decks carry their own floor height (never re-grounded)
  {
    id: 'stageDeck',
    geo: 'stageDeck',
    tier: 0,
    variants: STAGE_DECK.stages.length,
    rollVariants: 1,
    footprint: 2.6,
    flags: 0,
  },
  {
    id: 'chute',
    geo: 'chute',
    tier: 1,
    fromT0: true,
    variants: CHUTE.variants * 2,
    rollVariants: 1,
    footprint: 1,
    flags: 0,
  },
];
