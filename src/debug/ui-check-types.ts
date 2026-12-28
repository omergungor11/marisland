/** What `scripts/ui-check.ts` and its page say to each other (TASK-761); no DOM in here. */
import type { FleetChain } from '../fleet/mock.ts';

/** One view: what stands on screen (the fields of a `ShotPreset`), and how the bridge is. */
export interface CheckView {
  id: string;
  admin?: string;
  list?: string;
  query?: string;
  open?: string;
  term?: string;
  give?: string;
  chain?: FleetChain;
  /** `off`: never reached; `lost`: gone after the first data; `key`: it refuses this page. */
  bridge?: 'off' | 'lost' | 'key' | 'nochat';
  /** Opens "Harita araçları" or its settings. */
  tools?: 'tools' | 'settings';
}

export interface CheckRules {
  textPx: number;
  targetPx: number;
  /** No sentence for the user holds one of these (a RegExp source, case ignored). */
  words: string;
  /** Where such a word may stand. */
  wordsOk: readonly string[];
  /** Text of others (files, logs, titles): its words are not the panel's. */
  data: readonly string[];
  small: readonly string[];
  target: readonly string[];
  overlap: readonly string[];
  wide: readonly string[];
}

export interface Finding {
  kind: 'text' | 'target' | 'overlap' | 'wide' | 'word';
  where: string;
  what: string;
}
