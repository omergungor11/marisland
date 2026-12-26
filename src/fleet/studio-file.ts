/**
 * Agent and skill files of an island (TASK-734): the one place that reads, checks and renders them.
 * Pure: no fs, no DOM. The bridge decides with it (`server/studio.ts`), `fleet:lint` checks the
 * directories with it, the mock answers with it.
 *
 * Such a file is executable policy, so this is an allowlist: a file is the studio's own only when
 * rendering what was read from it gives the same bytes again. Whatever else is on disk (a field that
 * widens rights, another YAML style, a hidden character) is foreign: shown, never written or started.
 */
import { STUDIO } from '../content/studio.ts';
import type { StudioDiffLine, StudioInput, StudioKind } from './protocol.ts';

const W = STUDIO.why;

/** Fields of a file, in the order they are written. */
const FIELDS: Readonly<Record<StudioKind, readonly string[]>> = {
  agent: ['name', 'description', 'tools', 'model'],
  skill: ['name', 'description'],
};

export type StudioDef = Omit<StudioInput, 'island'>;
type Checked<T> = { ok: T; why?: undefined } | { ok?: undefined; why: string };

const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const isSlug = (name: string): boolean => name.length <= STUDIO.nameMax && SLUG.test(name);

/** Agents carry their island in front: the nearest definition of a name wins, all islands included. */
export const namePrefix = (kind: StudioKind, island: string): string =>
  kind === 'agent' ? `${island}-` : '';

/**
 * Control, format (zero width, bidi, tags), surrogate, private and separator characters and the
 * variation selectors supplement: what the user approves must be what is there.
 */
export const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u{E0100}-\u{E01EF}]/u;

/**
 * Commands a skill runs while it loads: `` !`cmd` `` and a ```` ```! ```` block. Wider than the
 * documented form on purpose (anywhere, and `!$`, which arguments could complete).
 */
const SHELL = /![`$]|(?:`{3,}|~{3,})[^\n]*!/;

const normalBody = (body: string): string =>
  body.replace(/\r\n?/g, '\n').replace(/^\n+/, '').trimEnd();

/** The tools of a manifest that are allowed as a whole: `tools` in a file grants a tool as a whole. */
export const wholeTools = (allowedTools: readonly string[]): string[] => [
  ...new Set(allowedTools.filter((t) => TOOL.test(t))),
];
const TOOL = /^[A-Za-z]+$/;

/** Cheapest first. */
const MODELS = ['haiku', 'sonnet', 'opus'];
/** Models some manifest uses today, up to the island's own. */
export const modelsUpTo = (own: string, inUse: Iterable<string>): string[] => {
  const used = new Set(inUse);
  return MODELS.filter((m, i) => used.has(m) && i <= MODELS.indexOf(own));
};

/** What is wrong with the fields themselves, whatever the manifest says. */
function shapeProblem(d: StudioDef): string | undefined {
  if (!isSlug(d.name)) return W.name(STUDIO.nameMax);
  if (HIDDEN.test(d.description)) return W.hidden(W.inDescription);
  if (
    !d.description ||
    d.description !== d.description.trim() ||
    d.description.length > STUDIO.descriptionMax
  )
    return W.description(STUDIO.descriptionMax);
  const lines = d.body.split('\n');
  const bad = lines.findIndex((l) => HIDDEN.test(l.replaceAll('\t', '')));
  if (bad >= 0) return W.hidden(W.inBody(bad + 1));
  if (
    !d.body ||
    d.body !== normalBody(d.body) ||
    d.body.length > STUDIO.bodyMax ||
    lines.length > STUDIO.bodyLines
  )
    return W.body(STUDIO.bodyMax, STUDIO.bodyLines);
  if (SHELL.test(d.body) || SHELL.test(d.description)) return W.shell;
  if (d.kind === 'skill')
    return d.tools !== undefined || d.model !== undefined ? W.skillFields : undefined;
  if (!d.tools?.length || new Set(d.tools).size !== d.tools.length) return W.tools;
  const t = d.tools.find((x) => !TOOL.test(x));
  if (t !== undefined) return W.toolForm(t);
  if (d.model === undefined || !MODELS.includes(d.model)) return W.model(String(d.model));
  return undefined;
}

/** What the island allows an agent today. */
export interface StudioRules {
  island: string;
  tools: readonly string[];
  models: readonly string[];
}

/** Why the island may not have it now (undefined: it may). */
export function ruleProblem(d: StudioDef, r: StudioRules): string | undefined {
  const prefix = namePrefix(d.kind, r.island);
  if (!d.name.startsWith(prefix) || d.name.length === prefix.length) return W.prefix(prefix);
  if (d.kind === 'skill') return undefined;
  const t = d.tools?.find((x) => !r.tools.includes(x));
  if (t !== undefined) return W.toolNot(t);
  return r.models.includes(d.model ?? '') ? undefined : W.model(String(d.model));
}

/**
 * The fields of a `save`, not trusted: exactly the known keys and types. A key that does not belong
 * is refused, not dropped: the sender meant something by it.
 */
export function readInput(v: unknown, islands: readonly string[]): StudioInput {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(W.input);
  const o = v as Record<string, unknown>;
  if (o.kind !== 'agent' && o.kind !== 'skill') throw new Error(W.input);
  const kind = o.kind;
  const known = ['kind', 'island', 'body', ...FIELDS[kind]];
  const extra = Object.keys(o).filter((k) => !known.includes(k));
  if (extra.length) throw new Error(W.unknownField(extra.join(', ').slice(0, 80)));
  const str = (k: string): string => {
    const x = o[k];
    if (typeof x !== 'string' || x.length > STUDIO.fileMax) throw new Error(W.input);
    return x;
  };
  const island = str('island');
  if (!islands.includes(island)) throw new Error(W.input);
  const tools = o.tools;
  if (
    kind === 'agent' &&
    (!Array.isArray(tools) || tools.length > 32 || !tools.every((t) => typeof t === 'string'))
  )
    throw new Error(W.input);
  return {
    kind,
    island: island as StudioInput['island'],
    name: str('name'),
    description: str('description').trim(),
    ...(kind === 'agent' ? { tools: tools as string[], model: str('model') } : {}),
    body: normalBody(str('body')),
  };
}

/** The file, or why there is none. Quoted scalars are JSON strings, which YAML reads the same. */
export function renderDef(d: StudioDef): Checked<string> {
  const why = shapeProblem(d);
  if (why !== undefined) return { why };
  const head = [`name: ${JSON.stringify(d.name)}`, `description: ${JSON.stringify(d.description)}`];
  if (d.kind === 'agent') head.push(`tools: ${d.tools!.join(', ')}`, `model: ${d.model}`);
  return { ok: `---\n${head.join('\n')}\n---\n\n${d.body}\n` };
}

const quoted = (s: string): string => {
  try {
    const v: unknown = JSON.parse(s);
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
};

/** Reads a file of the studio; anything it could not have written gives the reason instead. */
export function parseDef(kind: StudioKind, text: string): Checked<StudioDef> {
  if (text.length > STUDIO.fileMax) return { why: W.big };
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!m) return { why: W.frontmatter };
  const lines = m[1].split('\n');
  const strange = lines.flatMap((l) => {
    const k = /^["']?([\w-]+)["']?\s*:/.exec(l)?.[1];
    return k !== undefined && !FIELDS[kind].includes(k) ? [k] : [];
  });
  if (strange.length) return { why: W.unknownField(strange.join(', ')) };
  const value = (k: string): string =>
    lines.find((l) => l.startsWith(`${k}: `))?.slice(k.length + 2) ?? '';
  const def: StudioDef = {
    kind,
    name: quoted(value('name')),
    description: quoted(value('description')),
    ...(kind === 'agent' ? { tools: value('tools').split(', '), model: value('model') } : {}),
    body: normalBody(text.slice(m[0].length)),
  };
  if (SHELL.test(def.body)) return { why: W.shell };
  const again = renderDef(def);
  return again.ok === text ? { ok: def } : { why: again.why ?? W.form };
}

/** Line difference, removed lines before added ones (longest common subsequence). */
export function diffLines(before: string, after: string): StudioDiffLine[] {
  const a = before.replace(/\n$/, '').split('\n');
  const b = after.replace(/\n$/, '').split('\n');
  const w = b.length + 1;
  const len = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i * w + j] =
        a[i] === b[j]
          ? len[(i + 1) * w + j + 1] + 1
          : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  const out: StudioDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length)
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push([' ', a[i++]]);
      j++;
    } else if (i < a.length && (j === b.length || len[(i + 1) * w + j] >= len[i * w + j + 1]))
      out.push(['-', a[i++]]);
    else out.push(['+', b[j++]]);
  return out;
}

/** An entry of `.claude/agents` or `.claude/skills` as the reader found it. */
export interface StudioEntry {
  kind: StudioKind;
  /** File name without `.md`, directory name, or the odd entry's own name. */
  name: string;
  /** Null: not a file the studio may read. */
  text: string | null;
  /** Set: the entry itself is wrong (link, extra files, …). */
  odd?: string;
}

/** Own definition of an entry, or why it is foreign. */
export function readEntry(e: StudioEntry): Checked<StudioDef> {
  if (e.odd !== undefined) return { why: e.odd };
  if (e.text === null) return { why: W.unreadable };
  const d = parseDef(e.kind, e.text);
  return d.ok && d.ok.name !== e.name ? { why: W.fileName } : d;
}

export const entryPath = (e: Pick<StudioEntry, 'kind' | 'name'>): string =>
  e.kind === 'agent' ? `.claude/agents/${e.name}.md` : `.claude/skills/${e.name}/SKILL.md`;

/** Lint of an island's definitions, on disk or as they would be: what a session must not find there. */
export function lintEntries(entries: readonly StudioEntry[], r: StudioRules): string[] {
  const out: string[] = [];
  for (const e of entries) {
    const at = e.odd === undefined ? entryPath(e) : `.claude/${e.kind}s/${e.name}`;
    const d = readEntry(e);
    const why = d.ok ? ruleProblem(d.ok, r) : d.why;
    if (why !== undefined) out.push(`${at}: ${why}`);
  }
  if (entries.length > STUDIO.perIsland) out.push(W.full(STUDIO.perIsland));
  return out;
}
