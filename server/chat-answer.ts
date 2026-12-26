/**
 * The structured answer of a chat turn (TASK-739): the schema the model gets and the check of what
 * comes back. The model's output is not trusted: a reply or question that is not as described makes
 * the whole answer plain text, so a route is never read out of a broken answer. The proposal is only
 * handed on: `route-rules.ts` decides whether it becomes a route. Pure.
 */
import { CHAT } from '../src/content/chat.ts';
import { SECTION_IDS } from '../src/fleet/brand-file.ts';
import type { ChatQuestion, RouteSkip } from '../src/fleet/protocol.ts';
import { THEME_IDS } from '../src/world/types.ts';

const str = { type: 'string' };
export const SKIPS: readonly RouteSkip[] = ['small', 'known', 'note', 'asked'];
/** `--json-schema` (draft-07). Lengths are checked below only: a retry for a long text costs money. */
export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply'],
  properties: {
    reply: str,
    question: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: { text: str, options: { type: 'array', items: str } },
    },
    proposal: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'steps'],
      properties: {
        title: str,
        brand: str,
        project: str,
        steps: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['island', 'task', 'gives'],
            properties: {
              island: { type: 'string', enum: [...THEME_IDS] },
              task: str,
              gives: str,
            },
          },
        },
        skip: {
          type: 'object',
          additionalProperties: false,
          required: ['why'],
          properties: { why: { type: 'string', enum: [...SKIPS] }, file: str },
        },
      },
    },
  },
};

/**
 * A brand's agent may also propose facts (TASK-747). The general agent's schema has no such field.
 * How many and how long is checked in code (`chat-facts.ts`).
 */
export const BRAND_ANSWER_SCHEMA = {
  ...ANSWER_SCHEMA,
  properties: {
    ...ANSWER_SCHEMA.properties,
    facts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['section', 'text'],
        properties: { section: { type: 'string', enum: [...SECTION_IDS] }, text: str },
      },
    },
  },
};

const L = CHAT.limits;
type Obj = Record<string, unknown>;
/** An object with these keys and no others. */
export const isObj = (v: unknown, keys: readonly string[]): v is Obj =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => keys.includes(k));
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim() !== '' && v.length <= max;

function question(v: unknown): ChatQuestion | undefined {
  if (!isObj(v, ['text', 'options']) || !isText(v.text, L.question)) return undefined;
  const { text, options = [] } = v;
  if (!Array.isArray(options) || options.length > L.options) return undefined;
  if (!options.every((x): x is string => isText(x, L.option))) return undefined;
  return { text, ...(options.length ? { options } : {}) };
}

export interface ReadAnswer {
  reply: string;
  question?: ChatQuestion;
  /** What the model wrote there, whatever it is. */
  proposal?: unknown;
  facts?: unknown;
  plain?: true;
}

const cut = (s: string): string => (s.length <= L.reply ? s : `${s.slice(0, L.reply - 1)}…`);

/**
 * `structured`: `structured_output` of a successful result; `prose`: what the model wrote beside it.
 * Not valid: the best text there is, marked `plain`.
 */
export function readAnswer(structured: unknown, prose: string): ReadAnswer {
  const keys = ['reply', 'question', 'proposal', 'facts'];
  if (isObj(structured, keys) && isText(structured.reply, L.reply)) {
    const { reply, proposal, facts } = structured;
    const q = question(structured.question);
    if (q || structured.question === undefined)
      return {
        reply,
        ...(q ? { question: q } : {}),
        ...(proposal !== undefined ? { proposal } : {}),
        ...(facts !== undefined ? { facts } : {}),
      };
  }
  const reply = (structured as Obj | null | undefined)?.reply;
  return { reply: cut(typeof reply === 'string' && reply.trim() ? reply : prose), plain: true };
}
