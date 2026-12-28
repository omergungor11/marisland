import { describe, expect, it } from 'vitest';
import { factLine } from '../fleet/brand-file.ts';
import { markFacts, sourcesHtml } from './brand-marks.ts';
import { renderMd } from './md.ts';

const page = (...lines: string[]): ReturnType<typeof markFacts> =>
  markFacts(renderMd(lines.join('\n')));

describe('facts on the brand page', () => {
  it('a source becomes a number; the same file has the same one', () => {
    const { html, sources } = page(
      factLine('Bir', 'site/README.md'),
      factLine('İki', 'site/src/tr.json'),
      factLine('Üç', 'site/README.md'),
    );
    expect(sources).toEqual(['site/README.md', 'site/src/tr.json']);
    expect(html).not.toContain('kaynak');
    expect([...html.matchAll(/<sup title="([^"]+)">(\d)<\/sup><\/li>/g)].map((m) => m[2])).toEqual([
      '1',
      '2',
      '1',
    ]);
  });

  it('a guess, and a source in the middle of a sentence, stay as they are written', () => {
    const { html, sources } = page(factLine('Bir'), '- Not (kaynak: a.md) devam ediyor.');
    expect(sources).toEqual([]);
    expect(html).toContain('(tahmin)');
    expect(html).toContain('(kaynak: a.md) devam');
  });

  it('a colour has a swatch in the text, never in an attribute', () => {
    const { html } = page(
      '- Ana renk #6B4A2F, [site](https://ornek.example/#6b4a2f), #6B4A2F9 değil',
    );
    expect(html.match(/mar-brand-hex/g)).toHaveLength(1);
    expect(html).toContain('style="background:#6B4A2F"></i>#6B4A2F</span>,');
    expect(html).toContain('href="https://ornek.example/#6b4a2f"');
  });

  it('nothing in a source gets out of the title', () => {
    const { html, sources } = page(
      '- Bir (kaynak: a" onclick="x.md)',
      '- İki (kaynak: <img src=x>)',
    );
    expect(html + sourcesHtml(sources)).not.toMatch(/<img|" onclick/);
  });

  it('under the section: file names, with the directory where two share one', () => {
    expect(sourcesHtml([])).toBe('');
    const s = sourcesHtml(['a/README.md', 'b/README.md', 'a/src/tr.json']);
    expect(s.replace(/<[^>]+>/g, '|')).toMatch(
      /1\| a\/README\.md.*2\| b\/README\.md.*3\| tr\.json/,
    );
  });
});
