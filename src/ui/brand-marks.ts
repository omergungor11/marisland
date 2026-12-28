import { BRAND as B } from '../content/brand.ts';
import { escHtml as esc } from './md.ts';

/**
 * How a brand's facts read on its page: a source is a small number behind the fact and a file name under
 * the section; a colour has its swatch. Works on what `renderMd` made, so the text is escaped already: a
 * source is taken only when it is plain text, anything else stays as it is written.
 */
const [before, after] = B.source('\n').split('\n') as [string, string];
const plain = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SOURCE = new RegExp(`\\s*${plain(before)}([^()<>"]+)${plain(after)}(?=</li>|</p>)`, 'g');

export function markFacts(html: string): { html: string; sources: string[] } {
  const sources: string[] = [];
  const out = html
    .replace(SOURCE, (_, file: string) => {
      const at = sources.indexOf(file);
      const n = at < 0 ? sources.push(file) : at + 1;
      return `<sup title="${file}">${n}</sup>`;
    })
    // a tag is passed over, so that nothing is put into an attribute
    .replace(/<[^>]*>|#[0-9a-f]{6}(?![0-9a-z])/gi, (m) =>
      m[0] === '<' ? m : `<span class="mar-brand-hex"><i style="background:${m}"></i>${m}</span>`,
    );
  return { html: out, sources };
}

/** The line under a section; two files of one name keep their directory. '' = no sources. */
export function sourcesHtml(sources: readonly string[]): string {
  if (!sources.length) return '';
  const name = (s: string): string => s.slice(s.lastIndexOf('/') + 1);
  const items = sources.map((s, i) => {
    const twice = sources.some((x) => x !== s && name(x) === name(s));
    return `<span title="${s}"><b>${i + 1}</b> ${twice ? s : name(s)}</span>`;
  });
  return `<p class="mar-brand-src" aria-label="${esc(B.sourcesLabel)}">${items.join('')}</p>`;
}
