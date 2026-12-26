/**
 * The structured answer of a chat turn (TASK-739): the schema the model gets and the check of what
 * comes back. The model's output is not trusted: one thing that is not as described and the whole
 * answer is plain text, so a route is never read out of a broken answer. Pure.
 */
import { CHAT } from '../src/content/chat.ts';
import type { ChatAnswer, ChatQuestion, ChatRoute } from '../src/fleet/protocol.ts';
import { THEME_IDS } from '../src/world/types.ts';

const str = { type: 'string' };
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
    route: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'steps'],
      properties: {
        title: str,
        steps: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['island', 'task'],
            properties: { island: { type: 'string', enum: [...THEME_IDS] }, task: str },
          },
        },
      },
    },
  },
};

const L = CHAT.limits;
type Obj = Record<string, unknown>;
/** An object with these keys and no others. */
const isObj = (v: unknown, keys: readonly string[]): v is Obj =>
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

function route(v: unknown): ChatRoute | undefined {
  if (!isObj(v, ['title', 'steps']) || !isText(v.title, L.routeTitle)) return undefined;
  if (!Array.isArray(v.steps) || !v.steps.length || v.steps.length > L.routeSteps) return undefined;
  const steps: ChatRoute['steps'] = [];
  for (const s of v.steps as unknown[]) {
    if (!isObj(s, ['island', 'task']) || !isText(s.task, L.task)) return undefined;
    const island = THEME_IDS.find((t) => t === s.island);
    if (!island) return undefined;
    steps.push({ island, task: s.task });
  }
  return { title: v.title, steps };
}

const cut = (s: string): string => (s.length <= L.reply ? s : `${s.slice(0, L.reply - 1)}…`);

/**
 * `structured`: `structured_output` of a successful result; `prose`: what the model wrote beside it.
 * Not valid: the best text there is, marked `plain`.
 */
export function readAnswer(structured: unknown, prose: string): ChatAnswer {
  if (isObj(structured, ['reply', 'question', 'route']) && isText(structured.reply, L.reply)) {
    const q = question(structured.question);
    const r = route(structured.route);
    if ((q || structured.question === undefined) && (r || structured.route === undefined))
      return {
        reply: structured.reply,
        ...(q ? { question: q } : {}),
        ...(r ? { route: r } : {}),
      };
  }
  const reply = (structured as Obj | null | undefined)?.reply;
  return { reply: cut(typeof reply === 'string' && reply.trim() ? reply : prose), plain: true };
}
