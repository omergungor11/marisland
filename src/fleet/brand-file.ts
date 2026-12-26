/**
 * `BRAND.md` (TASK-738): the one place that reads, checks and renders it. Pure: no fs, no DOM; the
 * bridge decides with it (`server/brand-knowledge.ts`), the mock answers with it.
 *
 * As in the studio, a file is ours only when rendering what was read from it gives the same bytes
 * again; any other is shown, never changed. The headings are fixed, so one section can be replaced.
 */
import { BRAND } from '../content/brand.ts';
import type { BrandSectionId, BrandSections } from './protocol.ts';
import { foldSearch } from './search-fold.ts';
import { HIDDEN } from './studio-file.ts';

const W = BRAND.why;
export const SECTION_IDS = Object.keys(BRAND.sections) as BrandSectionId[];
const headingOf = (id: BrandSectionId): string => BRAND.sections[id].heading;

type Checked<T> = { ok: T; why?: undefined } | { ok?: undefined; why: string };

/**
 * Text that looks like a password or a key: known prefixes, private keys, `parola: …`, credentials in
 * an address, long random strings. It would rather refuse too much: the user can say it differently.
 * Narrower than the one for titles (`server/transcript.ts`), which also drops addresses, dates, phone
 * numbers and paths: a brand's page has those.
 */
const KEYS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}/,
  /\b(?:gh[opsur]_|github_pat_|glpat-|xox[a-z]-|npm_|sbp_|sb_secret_|whsec_|dckr_pat_|hf_|re_|SG\.)[A-Za-z0-9_.-]{10,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@/i,
  // with a Turkish ending or one more word: "panel parolası: …", "şifre olarak = …"
  /(?:passw(?:or)?d|\bpwd|parola|[şs][iİ]fre|secret|token|api[\s_-]?(?:key|anahtar)|access[\s_-]?key)[\p{L}\p{N}\s_"'*`]{0,16}[:=]\s*["'`*]*[^\s"'`*]{4,}/iu,
  /(?:passw(?:or)?d|parola|[şs][iİ]fre)[\p{L}]*\s+\S*\d\S*/iu,
  /\bbearer\s+\S{8,}/i,
  /\b[0-9a-f]{32,}\b/i,
  /\b(?=[A-Za-z0-9+/]*[a-z])(?=[A-Za-z0-9+/]*[A-Z])(?=(?:[A-Za-z+/]*[0-9]){3})[A-Za-z0-9+/]{28,}/,
];
export const keyLike = (line: string): boolean => KEYS.some((k) => k.test(line));

const normal = (body: string): string => {
  const t = body
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
  return foldSearch(t.trim()) === foldSearch(BRAND.unknown) ? '' : t;
};

function sectionProblem(id: BrandSectionId, body: string): string | undefined {
  const h = headingOf(id);
  const lines = body.split('\n');
  if (body.length > BRAND.sectionMax || lines.length > BRAND.sectionLines)
    return W.long(h, BRAND.sectionMax, BRAND.sectionLines);
  const at = (bad: (l: string) => boolean): number => lines.findIndex(bad) + 1;
  const hidden = at((l) => HIDDEN.test(l.replaceAll('\t', '')));
  if (hidden) return W.hidden(h, hidden);
  const title = at((l) => /^\s*#{1,6}(?:\s|$)/.test(l));
  if (title) return W.title(h, title);
  // the line's number, never its text
  const key = at(keyLike);
  return key ? W.key(h, key) : undefined;
}

export const emptySections = (): BrandSections =>
  Object.fromEntries(SECTION_IDS.map((id) => [id, ''])) as BrandSections;

export function renderBrand(sections: BrandSections): Checked<string> {
  const parts: string[] = [BRAND.heading];
  for (const id of SECTION_IDS) {
    const body = normal(sections[id]);
    const why = sectionProblem(id, body);
    if (why !== undefined) return { why };
    parts.push(`## ${headingOf(id)}`, body || BRAND.unknown);
  }
  return { ok: `${parts.join('\n\n')}\n` };
}

/** No file at all has every section unknown. */
export function parseBrand(text: string): Checked<BrandSections> {
  if (!text) return { ok: emptySections() };
  const parts = text.split(/^## (.*)$/m);
  const out = emptySections();
  if (parts.length !== 1 + 2 * SECTION_IDS.length) return { why: W.form };
  for (const [i, id] of SECTION_IDS.entries()) {
    if (parts[1 + 2 * i] !== headingOf(id)) return { why: W.form };
    out[id] = normal(parts[2 + 2 * i]!);
  }
  const again = renderBrand(out);
  return again.ok === text ? { ok: out } : { why: again.why ?? W.form };
}

/** The file with one section replaced ('' = unknown), every other byte as it was. */
export function setSection(text: string, id: BrandSectionId, body: string): Checked<string> {
  const d = parseBrand(text);
  return d.ok ? renderBrand({ ...d.ok, [id]: body }) : { why: d.why };
}

/** The sections a preview would write into `text`; keys and types are not trusted. */
export function planSections(text: string, input: unknown): Checked<string> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { why: W.input };
  const old = parseBrand(text);
  if (!old.ok) return { why: W.readOnly(old.why) };
  let next = text;
  for (const [k, body] of Object.entries(input)) {
    const id = SECTION_IDS.find((x) => x === k);
    if (!id || typeof body !== 'string') return { why: W.input };
    const r = setSection(next, id, body);
    if (r.ok === undefined) return r;
    next = r.ok;
  }
  const now = parseBrand(next).ok;
  return SECTION_IDS.every((id) => now?.[id] === old.ok[id]) ? { why: W.same } : { ok: next };
}

/** Marks a learned line ends with: where it came from, or that it is a guess. */
const MARK = /\s*\((?:kaynak:[^)]*|sohbet,[^)]*|tahmin)\)/g;
export const isGuess = (line: string): boolean => line.endsWith(BRAND.guess);
const withoutMarks = (line: string): string => line.replace(MARK, '');
/** The same statement, whatever its bullet, mark and letter case. */
const same = (line: string): string =>
  foldSearch(withoutMarks(line))
    .replace(/^\s*[-*]\s+/, '')
    .replace(/[\s.]+$/, '');

/** One line of a section; `source`: a file that was checked, unset = a guess. '' = nothing left. */
export function factLine(text: string, source?: string): string {
  const t = withoutMarks([...text.replace(/\s+/g, ' ')].filter((c) => !HIDDEN.test(c)).join(''))
    .replace(/^\s*(?:[-*>]\s+|#{1,6}\s+)+/, '')
    .trim();
  if (!t) return '';
  const cut = t.length <= BRAND.factMax ? t : `${t.slice(0, BRAND.factMax - 1).trimEnd()}…`;
  return `- ${cut} ${source === undefined ? BRAND.guess : BRAND.source(source)}`;
}

/** `lines` behind what the sections hold; nothing the user approved before is changed or removed. */
export function mergeFacts(
  sections: BrandSections,
  lines: Partial<Record<BrandSectionId, readonly string[]>>,
): { sections: BrandSections; added: number; guesses: number; dropped: number } {
  const out = { ...sections };
  let [added, guesses, dropped] = [0, 0, 0];
  for (const id of SECTION_IDS) {
    const have = new Set(out[id].split('\n').map(same));
    for (const l of lines[id] ?? []) {
      if (have.has(same(l))) continue;
      const next = out[id] ? `${out[id]}\n${l}` : l;
      if (sectionProblem(id, next) !== undefined) {
        dropped++;
        continue;
      }
      have.add(same(l));
      out[id] = next;
      added++;
      if (isGuess(l)) guesses++;
    }
  }
  return { sections: out, added, guesses, dropped };
}

/**
 * A fact a chat proposes (TASK-747): one line of plain text, no key in it. Its bullet, heading marks
 * and any source it claims are taken off; a long one is refused, not cut: the user approves it whole.
 */
export function chatFact(input: unknown): string | undefined {
  if (typeof input !== 'string' || HIDDEN.test(input.trim())) return undefined;
  const t = withoutMarks(input)
    .replace(/^\s*(?:[-*>]\s+|#{1,6}\s+)+/, '')
    .trim();
  return t && t.length <= BRAND.factMax && !keyLike(input) && !keyLike(t) ? t : undefined;
}

/** The same statement is in one of the sections. */
export const hasFact = (sections: BrandSections, text: string): boolean =>
  SECTION_IDS.some((id) => sections[id].split('\n').some((l) => same(l) === same(text)));

/** The line "Ekle" writes; `day`: `YYYY-MM-DD`. */
export const chatLine = (text: string, day: string): string => `- ${text} ${BRAND.chatSource(day)}`;

const oneLine = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

/** The one page about a brand, from its text (unset: not readable). `file`: where the rest is. */
export function cardOf(
  b: { name: string; note?: string },
  text: string | undefined,
  file: string,
): string {
  const C = BRAND.card;
  const head = [`# ${oneLine(b.name, C.lineMax)}`];
  if (b.note) head.push(`${C.note}: ${oneLine(b.note, C.noteMax)}`);
  if (text === '') return `${[...head, C.none].join('\n')}\n`;
  const d = text === undefined ? undefined : parseBrand(text);
  if (!d?.ok) return `${[...head, C.unreadable].join('\n')}\n`;
  for (const id of SECTION_IDS) {
    const lines = d.ok[id].split('\n').filter((l) => l.trim());
    // a history and a list of decisions grow at the end
    const newest = id === 'history' || id === 'decisions';
    const some = newest ? lines.slice(-C.lines) : lines.slice(0, C.lines);
    const left = lines.length - some.length;
    head.push(
      `${headingOf(id)}:${lines.length ? (left ? ` (+${left})` : '') : ` ${BRAND.unknown}`}`,
    );
    for (const l of some) {
      const mark = isGuess(l) ? ` ${BRAND.guess}` : '';
      const t = withoutMarks(l).replace(/^\s*[-*]\s+/, '');
      head.push(`- ${oneLine(t, C.lineMax - mark.length)}${mark}`);
    }
  }
  return `${[...head, `${C.file}: ${file}`].join('\n')}\n`;
}
