import { describe, expect, it } from 'vitest';
import { JOB_REPORT as L } from '../content/session-view.ts';
import { clipWords, parseReport, tidyPaths } from './report-text.ts';

const REPORT = [
  'Bitti.',
  '## Özet',
  '**Randevu formu** saat dilimini doğru kaydediyor.',
  'İki test eklendi.',
  '## Değişen dosyalar',
  '- `src/form.ts` — saat dilimi',
  '- src/form.test.ts — iki test',
  '## Dersler',
  '- bir ders',
  "## HQ'ya öneri",
  'QA adası formu telefonda denesin.',
  '## → qa: formu dene',
  'gizli kalmalı',
].join('\n');

describe('parseReport (TASK-744)', () => {
  it('reads the summary, the changed files and the suggestion', () => {
    expect(parseReport(REPORT)).toEqual({
      summary: 'Randevu formu saat dilimini doğru kaydediyor.\nİki test eklendi.',
      files: ['src/form.ts — saat dilimi', 'src/form.test.ts — iki test'],
      next: 'QA adası formu telefonda denesin.',
    });
  });

  it('takes a typographic apostrophe, other heading levels and upper case', () => {
    expect(parseReport('### ÖZET\na\n### HQ’ya Öneri\nb')).toEqual({ summary: 'a', next: 'b' });
  });

  it('is undefined without any of the headings, or with empty ones', () => {
    expect(parseReport('yalnız metin')).toBeUndefined();
    expect(parseReport('## Özet\n\n## Değişen dosyalar\n- yok\n')).toBeUndefined();
    expect(parseReport('')).toBeUndefined();
  });

  it('ignores headings inside a code fence and keeps deeper headings in the section', () => {
    expect(parseReport('```\n## Özet\nörnek\n```')).toBeUndefined();
    expect(parseReport('## Özet\na\n### ayrıntı\nb\n## Dersler\nc')?.summary).toBe('a\nb');
  });

  it('keeps markup as text', () => {
    expect(parseReport('## Özet\n<img src=x onerror=alert(1)>')?.summary).toBe(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('cuts to size and counts the files left out', () => {
    const files = Array.from({ length: L.files + 3 }, (_, i) => `- f${i}.ts`).join('\n');
    const r = parseReport(`## Özet\n${'kelime '.repeat(400)}\n## Değişen dosyalar\n${files}`);
    expect(r?.summary?.length).toBeLessThanOrEqual(L.summaryMax);
    expect(r?.summary?.endsWith('kelime…')).toBe(true);
    expect(r?.files).toHaveLength(L.files);
    expect(r?.moreFiles).toBe(3);
  });

  it('never keeps a path of the machine', () => {
    const r = parseReport(
      '## Özet\n/Users/birisi/isler/repo/src/a.ts düzeldi.\n## Değişen dosyalar\n- /home/birisi/x.ts\n- ~/notlar/b.md',
    );
    expect(JSON.stringify(r)).not.toMatch(/birisi|Users|home/);
    expect(r?.summary).toBe('…/src/a.ts düzeldi.');
    expect(r?.files).toEqual(['…/x.ts', '…/notlar/b.md']);
  });
});

describe('tidyPaths', () => {
  it('shortens machine paths only', () => {
    expect(tidyPaths('Read /Users/a/b/c/d.ts')).toBe('Read …/c/d.ts');
    expect(tidyPaths('(/private/tmp/x/y/z.log)')).toBe('(…/y/z.log)');
    expect(tidyPaths('/Users/a')).toBe('…');
    expect(tidyPaths('C:\\Users\\a\\proj\\m.ts')).toBe('…/proj/m.ts');
    for (const keep of ['src/a/b.ts', 'GET /api/kb/tree', 'https://x.dev/home/a', '~5 dk'])
      expect(tidyPaths(keep)).toBe(keep);
  });
});

describe('clipWords', () => {
  it('cuts between words', () => {
    expect(clipWords('bir iki üç dört', 10)).toBe('bir iki…');
    expect(clipWords('kısa', 10)).toBe('kısa');
    expect(clipWords('a'.repeat(20), 10)).toBe(`${'a'.repeat(9)}…`);
  });
});
