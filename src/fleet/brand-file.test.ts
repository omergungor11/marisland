import { describe, expect, it } from 'vitest';
import { BRAND, BRAND_MOCK } from '../content/brand.ts';
import {
  SECTION_IDS,
  cardOf,
  emptySections,
  factLine,
  keyLike,
  mergeFacts,
  parseBrand,
  planSections,
  renderBrand,
  setSection,
} from './brand-file.ts';

const known = { ...emptySections(), ...BRAND_MOCK.known };
const file = renderBrand(known).ok!;

describe('BRAND.md (TASK-738)', () => {
  it('reads what it wrote; unknown is written out', () => {
    expect(parseBrand(file).ok).toEqual(known);
    expect(parseBrand('').ok).toEqual(emptySections());
    expect(file.match(/^bilinmiyor$/gm)).toHaveLength(2);
    expect([...file.matchAll(/^## (.*)$/gm)].map((m) => m[1])).toEqual(
      SECTION_IDS.map((id) => BRAND.sections[id].heading),
    );
  });

  it('changes one section and no other byte', () => {
    const next = setSection(file, 'dont', 'Tek satır  \r\n\r\n').ok!;
    expect(next).toBe(file.replace(known.dont, 'Tek satır'));
    expect(parseBrand(setSection(file, 'dont', ' Bilinmiyor ').ok!).ok!.dont).toBe('');
  });

  it('any other form is not ours', () => {
    for (const t of [
      'x',
      file.trimEnd(),
      file.replace('## Kime', '## Kimler'),
      file.replace('## Kim\n', '## Kim \n'),
      `${file}\n## Ek\n\nx\n`,
      file.replace(BRAND.heading, '# Başka'),
      file.replace('Sıcak', 'Sı\u200bcak'),
    ]) {
      expect(parseBrand(t).ok, t.slice(0, 30)).toBeUndefined();
      expect(setSection(t, 'who', 'x').ok).toBeUndefined();
    }
  });

  it('a section holds no heading, hidden character or too much text', () => {
    const why = (body: string): string | undefined => setSection('', 'who', body).why;
    expect(why('a\n## Kime\nb')).toContain('2. satırı bir başlık');
    expect(why('a\u202eb')).toContain('görünmeyen');
    expect(why('x'.repeat(BRAND.sectionMax + 1))).toContain('çok uzun');
    expect(why('x\n'.repeat(BRAND.sectionLines) + 'x')).toContain('çok uzun');
    expect(why('#6B4A2F kahverengi\n#hashtag')).toBeUndefined();
  });

  // put together here, so that no scanner takes this file for a leak
  const fake = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY';
  it.each([
    ['sk-' + fake],
    ['ghp_' + fake],
    ['AKIA' + 'ABCDEFGH12345678'],
    ['eyJ' + 'hbGciOiJI.eyJzdWIiOiIx'],
    ['-----BEGIN RSA ' + 'PRIVATE KEY-----'],
    ['postgres://user:' + 'gizli@localhost/db'],
    ['Admin paneli şifresi: kahve123'],
    ['API_KEY=deneme1'],
    ['Panelin parolası: abcd1234'],
    ['ŞİFRE = kahve123'],
    ['wifi şifresi kahve2026'],
    ['Authorization Bearer ' + 'abcdefgh1'],
    ['API anahtarımız: abcd1234'],
    ['"password": "abcd"'],
    ['0123456789abcdef'.repeat(2)],
    [fake],
  ])('refuses a key: %s', (text) => {
    expect(keyLike(text)).toBe(true);
    const r = setSection(file, 'who', `iyi satır\n- ${text}`);
    expect(r.ok).toBeUndefined();
    expect(r.why).toContain('2. satırı');
    // the refusal travels: it must not carry the key
    expect(r.why).not.toContain(text);
    // a file that got one by hand is not ours, so it does not reach a card either
    const planted = file.replace(known.dont, text);
    expect(cardOf({ name: 'x' }, planted, 'f')).not.toContain(text);
  });

  it('ordinary sentences are not keys', () => {
    for (const l of [
      ...Object.values(known).flatMap((s) => s.split('\n')),
      'Ana renk #6B4A2F, vurgu #FF8A65 (kaynak: kahve-sitesi/src/styles/theme/colours.css)',
      'Şifre istemeden sipariş verilir.',
      'Site: https://ornek-kahve.example/menu/2026/kis-kampanyasi-son-hali',
      'Anahtar kelimeler: kahve, menü, kahvaltı',
      'Telefonla rezervasyon alınmaz; 2026-11-03 tarihinde karar verildi.',
    ])
      expect(keyLike(l), l).toBe(false);
  });

  it('plans only known sections of a file it can read', () => {
    expect(planSections(file, { dont: 'yeni' }).ok).toBe(setSection(file, 'dont', 'yeni').ok);
    expect(planSections(file, { ...known }).why).toBe(BRAND.why.same);
    expect(planSections('', emptySections()).why).toBe(BRAND.why.same);
    for (const bad of [null, [], 'x', { extra: 'x' }, { who: 1 }, { __proto__x: 'x' }])
      expect(planSections(file, bad).why).toBe(BRAND.why.input);
    expect(planSections('elle yazılmış', { who: 'x' }).why).toContain('değiştirilemez');
  });
});

describe('learned facts (TASK-738)', () => {
  it('one line with its file, or marked as a guess; a mark in the text does not count', () => {
    expect(factLine(' - İki\nşube ', 'a/README.md')).toBe('- İki şube (kaynak: a/README.md)');
    expect(factLine('İki şube (kaynak: uydurma.md)')).toBe('- İki şube (tahmin)');
    expect(factLine('## Kime\u200b')).toBe('- Kime (tahmin)');
    expect(factLine(' \u200b ')).toBe('');
    expect(factLine('x'.repeat(999)).length).toBeLessThan(BRAND.factMax + 20);
  });

  it('are added behind what is known; a repeated, key-like or oversized one is not', () => {
    const r = mergeFacts(known, {
      who: ['- iki şubesi var (tahmin)', '- Yeni (tahmin)', '- parola: abcd1234 (tahmin)'],
      history: ['- A (kaynak: a/b.md)', '- A (tahmin)'],
      tone: [`- ${'x'.repeat(BRAND.sectionMax)} (tahmin)`],
    });
    expect(r).toMatchObject({ added: 2, guesses: 1, dropped: 2 });
    expect(r.sections).toEqual({
      ...known,
      who: `${known.who}\n- Yeni (tahmin)`,
      history: '- A (kaynak: a/b.md)',
    });
  });
});

describe('the card (TASK-738)', () => {
  it('has the brand, the first lines and the guesses; not the sources', () => {
    const c = cardOf({ name: 'Örnek Kahve', note: 'a\n# b' }, file, 'brands/ornek-kahve/BRAND.md');
    expect(c.startsWith('# Örnek Kahve\nNot: a # b\nKim:\n- Çekirdeğini')).toBe(true);
    expect(c).toContain('kullanmaz. (tahmin)');
    expect(c).not.toContain('kaynak:');
    expect(c).toContain('Kararlar: bilinmiyor');
    expect(c).toContain('Ayrıntı: brands/ornek-kahve/BRAND.md');
    expect(cardOf({ name: 'Deneme Berber' }, '', 'f')).toContain(BRAND.card.none);
    expect(cardOf({ name: 'Deneme Berber' }, 'elle', 'f')).toContain(BRAND.card.unreadable);
  });

  it('is one page however long the file is; history shows its end', () => {
    const body = Array.from({ length: BRAND.sectionLines }, (_, i) => `- ${i} ${'ab '.repeat(22)}`);
    const all = Object.fromEntries(SECTION_IDS.map((id) => [id, body.join('\n')]));
    const text = renderBrand(all as never);
    expect(text.why).toBeUndefined();
    const c = cardOf({ name: 'x'.repeat(200), note: 'y'.repeat(300) }, text.ok!, 'f'.repeat(60));
    expect(c.length).toBeLessThanOrEqual(BRAND.card.max);
    expect(c).toContain('- 0 ab');
    expect(c.split('Geçmiş:')[1]).toContain('- 39 ab');
  });
});
