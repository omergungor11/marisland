import { describe, expect, it } from 'vitest';
import {
  CHILD_GATES_CLOSED,
  capCheck,
  childGatesClosed,
  childPrompt,
  childStart,
  parseHandoffs,
  summaryLine,
  summaryOf,
  maxPerMessage,
  planGates,
  reportBackPrompt,
  roundPrompt,
} from './chain.ts';

const islands = [
  { theme: 'marketing', name: 'Pazarlama' },
  { theme: 'design', name: 'Tasarım' },
  { theme: 'coding', name: 'Kodlama' },
] as const;

describe('parseHandoffs', () => {
  it('ThemeId, spacing and arrow variants', () => {
    expect(parseHandoffs('## → design: afiş çiz', islands)).toEqual([
      { island: 'design', prompt: 'afiş çiz' },
    ]);
    expect(parseHandoffs('## → Design :   afiş', islands)).toEqual([
      { island: 'design', prompt: 'afiş' },
    ]);
    expect(parseHandoffs('##→CODING:x', islands)).toEqual([{ island: 'coding', prompt: 'x' }]);
    expect(parseHandoffs('## -> design: ok', islands)).toHaveLength(1);
  });
  it('Turkish island names, folded', () => {
    expect(parseHandoffs('## → Pazarlama: metin', islands)[0].island).toBe('marketing');
    expect(parseHandoffs('## → TASARIM: x', islands)[0].island).toBe('design');
    expect(
      parseHandoffs('## → Kalite (QA): x', [{ theme: 'qa', name: 'Kalite (QA)' }])[0].island,
    ).toBe('qa');
  });
  it('multi-line prompts end at the next heading; several hand-offs', () => {
    const t = [
      '## Özet',
      'bitti',
      '## → design: ilk satır',
      'ikinci satır',
      '',
      '- madde',
      '## → coding: kodla',
      '## HQ’ya öneri',
      '- başka',
    ].join('\n');
    expect(parseHandoffs(t, islands)).toEqual([
      { island: 'design', prompt: 'ilk satır\nikinci satır\n\n- madde' },
      { island: 'coding', prompt: 'kodla' },
    ]);
  });
  it('none: unknown islands, empty prompts, fenced examples, plain text', () => {
    expect(parseHandoffs('merhaba', islands)).toEqual([]);
    expect(parseHandoffs('## → mars: x', islands)).toEqual([]);
    expect(parseHandoffs('## → design:', islands)).toEqual([]);
    expect(parseHandoffs('```\n## → design: x\n```', islands)).toEqual([]);
    // prose arrows and other heading levels never open a gate
    expect(parseHandoffs('→ design: x', islands)).toEqual([]);
    expect(parseHandoffs('- → design: x', islands)).toEqual([]);
    expect(parseHandoffs('metin\n  ## → design: x', islands)).toEqual([]);
    expect(parseHandoffs('### → design: x', islands)).toEqual([]);
    expect(parseHandoffs('# → design: x', islands)).toEqual([]);
  });
});

const parseSummary = (text: string): string => summaryOf(text).text;
describe('summaryOf', () => {
  it('reads the state line and leaves it out; nothing else says that a step is unfinished', () => {
    const of = (state: string): object => summaryOf(`## Özet\n${state}\nYapıldı.`);
    expect(of('Durum: bitti')).toEqual({ text: 'Yapıldı.', explicit: true, stated: true });
    for (const s of ['Durum: eksik — testler kırmızı', '- **Durum:** Eksik: testler kırmızı'])
      expect(of(s)).toEqual({
        text: 'Yapıldı.',
        explicit: true,
        stated: true,
        missing: 'testler kırmızı',
      });
    expect(of('Durum: eksik')).toMatchObject({ missing: '' });
    // both: not finished
    expect(of('Durum: bitti\nDurum: eksik, kareler yok')).toMatchObject({ missing: 'kareler yok' });
    for (const s of ['Teslim tamam değil.', 'Durum: bittiği gün', 'Durum karışık: eksik'])
      expect(of(s)).toMatchObject({ stated: false, text: `${s}\nYapıldı.` });
    expect(summaryOf('## Özet\nDurum: bitti')).toMatchObject({ text: '', explicit: true });
    expect(summaryOf('Durum: eksik — x')).toMatchObject({ stated: false });
  });

  it('takes the Özet body up to the next heading', () => {
    expect(parseSummary('giriş\n## Özet\n- a\n- b\n## Dosyalar\nx')).toBe('- a\n- b');
    expect(parseSummary('## ozet\nx')).toBe('x');
  });
  it('falls back to the first 600 chars', () => {
    expect(parseSummary('a'.repeat(900))).toHaveLength(600);
    expect(summaryOf('x').explicit).toBe(false);
    expect(summaryOf('## Özet\ny').explicit).toBe(true);
    expect(parseSummary('## Özet\n\n## Başka\nx')).toBe('## Özet\n\n## Başka\nx');
  });
});

describe('prompts', () => {
  const handoff = { island: 'design', prompt: 'iki görsel' } as const;
  it('childPrompt carries title, parent, summary, hand-off and the report instruction', () => {
    const p = childPrompt({
      requestTitle: '5 gönderi',
      parentIsland: 'marketing',
      parentSummary: 'metinler hazır',
      handoff,
    });
    expect(p).toContain('Marketing adasından devir');
    expect(p).toContain('5 gönderi');
    expect(p).toContain('metinler hazır');
    expect(p).toContain('iki görsel');
    expect(p).toContain('## Özet');
  });
  it('childPrompt tells the child to hand off only to a named island', () => {
    const p = childPrompt({
      requestTitle: 't',
      parentIsland: 'marketing',
      parentSummary: 's',
      handoff,
    });
    expect(p).toContain('Bu bir child session; yalnız istekte açıkça adı geçen adaya devret');
    expect(p).toContain("`## HQ'ya öneri`");
  });
  it('childGatesClosed: only a child of an island with childGates false', () => {
    expect(childGatesClosed({ parentId: 'p' }, { childGates: false })).toBe(true);
    expect(childGatesClosed({}, { childGates: false })).toBe(false);
    expect(childGatesClosed({ parentId: 'p' }, { childGates: true })).toBe(false);
    expect(childGatesClosed({ parentId: 'p' }, {})).toBe(false);
    expect(CHILD_GATES_CLOSED).toBe("child session: devir kapalı, istek HQ'ya öneri olarak kaldı");
  });
  it('reportBackPrompt variants', () => {
    expect(reportBackPrompt('design', 'tamam', 'done')).toBe('Design adasından rapor:\ntamam');
    expect(reportBackPrompt('design', 'exit 1', 'error')).toContain('hata');
    expect(reportBackPrompt('design', '', 'stopped')).toContain('durduruldu');
    expect(reportBackPrompt('design', '', 'denied')).toContain("Design'a devir reddedildi");
  });
  it('childStart hands the parent’s project to the child (TASK-619)', () => {
    const gate = {
      fromSessionId: 'p1',
      fromIsland: 'marketing',
      toIsland: 'design',
      prompt: 'x',
      requestId: 'r1',
    } as const;
    const ctx = { requestTitle: 't', parentSummary: 's' };
    expect(childStart(gate, { ...ctx, project: 'demo' }).project).toBe('demo');
    expect(childStart(gate, ctx)).not.toHaveProperty('project');
  });

  it('childStart maps a gate to start args', () => {
    const s = childStart(
      {
        fromSessionId: 'p1',
        fromIsland: 'marketing',
        toIsland: 'design',
        prompt: 'x',
        requestId: 'r1',
      },
      { requestTitle: 't', parentSummary: 's' },
    );
    expect(s).toMatchObject({ island: 'design', parentId: 'p1', requestId: 'r1' });
    expect(s.prompt).toContain('x');
  });
});

describe('caps', () => {
  const m = { maxChildren: 3 };
  it('ok / children / depth', () => {
    expect(capCheck({ requestChildren: 2, depth: 2 }, m)).toEqual({ ok: true });
    expect(capCheck({ requestChildren: 3, depth: 0 }, m)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('3 alt session'),
    });
    expect(capCheck({ requestChildren: 0, depth: 3 }, m)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('derinliği'),
    });
  });
  it('a hand-off holds no character the user cannot see at the gate (TASK-748)', () => {
    const tags = [...'rm'].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
    const [h] = parseHandoffs(
      `## → design: Afiş\u200b çiz${tags}\u202e\u115f\n- ölçü: A3 ✔️\n\tkoyu`,
      [],
    );
    expect(h.prompt).toBe('Afiş çiz\n- ölçü: A3 ✔️\n\tkoyu');
  });

  it('planGates opens a round up to the per-message limit and rejects the rest', () => {
    const hs = [
      { island: 'design', prompt: 'a' },
      { island: 'coding', prompt: 'b' },
      { island: 'qa', prompt: 'c' },
    ] as const;
    const r = planGates(hs, { requestChildren: 0, depth: 0, perMessage: 2 }, m);
    expect(r.open).toEqual([hs[0], hs[1]]);
    expect(r.rejected).toHaveLength(1);
    expect(r.rejected[0]).toContain('devir reddedildi');
    expect(planGates(hs, { requestChildren: 3, depth: 0, perMessage: 2 }, m).open).toEqual([]);
    // children cap counts the gates of the same round
    expect(planGates(hs, { requestChildren: 2, depth: 0, perMessage: 7 }, m).open).toHaveLength(1);
  });
  it('per-message limits: 2 everywhere, 7 for hq', () => {
    expect(maxPerMessage('marketing')).toBe(2);
    expect(maxPerMessage('hq')).toBe(7);
  });
  it('roundPrompt joins reports with a blank line', () => {
    expect(roundPrompt(['Design adasından rapor:\na', "Coding'a devir reddedildi"])).toBe(
      "Design adasından rapor:\na\n\nCoding'a devir reddedildi",
    );
  });
  it('childPrompt notes a missing parent summary', () => {
    const p = childPrompt({
      requestTitle: 't',
      parentIsland: 'marketing',
      parentSummary: 's',
      parentSummaryExplicit: false,
      handoff: { island: 'design', prompt: 'x' },
    });
    expect(p).toContain('üst ada özet vermedi');
  });
});

describe('summaryLine (TASK-732)', () => {
  it('takes the first line of the Özet section, without markdown', () => {
    expect(summaryLine('giriş\n## Özet\n\n- **Gölge** `bias` düzeltildi.\n- ikinci')).toBe(
      'Gölge bias düzeltildi.',
    );
  });
  it('falls back to the first text and caps it', () => {
    expect(summaryLine('# Rapor\nHazır.')).toBe('Hazır.');
    expect(summaryLine('a'.repeat(300))).toHaveLength(160);
    expect(summaryLine('')).toBeUndefined();
  });
});
