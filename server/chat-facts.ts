/**
 * Facts a brand's chat proposes (TASK-747): what is offered of what the model wrote, and the one write
 * behind "Ekle". The model writes nothing: an offer is a line in the conversation until the user says
 * yes, and then it goes through the brand editor's own checks into `BRAND.md`.
 */
import { BRAND } from '../src/content/brand.ts';
import { CHAT } from '../src/content/chat.ts';
import {
  SECTION_IDS,
  chatFact,
  chatLine,
  hasFact,
  mergeFacts,
  planSections,
} from '../src/fleet/brand-file.ts';
import type { BrandSectionId, ChatFact } from '../src/fleet/protocol.ts';
import { readBrandFile, writeBrandFile } from './brand-knowledge.ts';
import { isObj } from './chat-answer.ts';
import type { PrivateHome } from './private.ts';

const sectionOf = (v: unknown): BrandSectionId | undefined => SECTION_IDS.find((id) => id === v);
/** `YYYY-MM-DD` of this machine's clock. */
export const localDay = (at: number): string => {
  const d = new Date(at);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

export interface OfferedFacts {
  facts?: ChatFact[];
  factsDropped?: number;
  /** Stamp of the `BRAND.md` the offer was checked against. */
  base?: string;
}

/** `proposed`: what the model put in `facts`, not trusted. */
export function offerFacts(
  home: PrivateHome,
  brand: string,
  proposed: unknown,
  now: number,
): OfferedFacts {
  if (proposed === undefined) return {};
  const list = Array.isArray(proposed) ? (proposed as unknown[]) : [proposed];
  const file = readBrandFile(home, brand);
  const facts: ChatFact[] = [];
  let sections = file.sections;
  for (const x of list) {
    if (!sections || facts.length >= CHAT.limits.facts) break;
    if (!isObj(x, ['section', 'text'])) continue;
    const section = sectionOf(x.section);
    const text = chatFact(x.text);
    if (!section || !text || hasFact(sections, text)) continue;
    // also leaves out what would not fit into the section any more
    const next = mergeFacts(sections, { [section]: [chatLine(text, localDay(now))] });
    if (!next.added) continue;
    sections = next.sections;
    facts.push({ section, text });
  }
  const dropped = list.length - facts.length;
  return {
    ...(facts.length ? { facts, base: file.stamp } : {}),
    ...(dropped ? { factsDropped: dropped } : {}),
  };
}

export type Added =
  /** Written; `before` and `after`: the file's stamps. */
  | { state: 'added'; before: string; after: string }
  | { state: 'known' }
  /** The file is not the one that was seen; `stamp`: what it is now. Nothing was written. */
  | { state: 'changed'; stamp: string };

/** "Ekle". `base`: the stamp the user's card stands on. Throws with the message the panel shows. */
export function addFact(
  home: PrivateHome,
  brand: string,
  fact: ChatFact,
  base: string | undefined,
  now: number,
): Added {
  const file = readBrandFile(home, brand);
  if (!file.sections) throw new Error(BRAND.why.readOnly(file.why ?? ''));
  if (hasFact(file.sections, fact.text)) return { state: 'known' };
  if (file.stamp !== base) return { state: 'changed', stamp: file.stamp };
  const section = sectionOf(fact.section);
  const text = chatFact(fact.text);
  if (!section || !text) throw new Error(CHAT.why.fact.unknown);
  const old = file.sections[section];
  const line = chatLine(text, localDay(now));
  const next = planSections(file.text, { [section]: old ? `${old}\n${line}` : line });
  if (next.ok === undefined) throw new Error(next.why);
  try {
    writeBrandFile(home, brand, next.ok);
  } catch (e) {
    // the system's own message names a private path
    throw new Error(CHAT.why.disk, { cause: e });
  }
  return { state: 'added', before: file.stamp, after: readBrandFile(home, brand).stamp };
}
