/**
 * `?fleet=mock` brand knowledge (TASK-738): an invented brand's file, answered offline by the bridge's
 * own rules (`brand-file.ts`). "Markayı tanı" gives its proposal at once. No clock, no RNG, no storage.
 */
import { BRAND, BRAND_MOCK, BRAND_MOCK_JOBS } from '../content/brand.ts';
import { emptySections, mergeFacts, parseBrand, planSections, renderBrand } from './brand-file.ts';
import type {
  BrandJob,
  BrandKnowledge,
  BrandPreview,
  FleetEvent,
  KnowledgeCommand,
} from './protocol.ts';
import { diffLines } from './studio-file.ts';

const W = BRAND.why;

export interface BrandMock {
  command(c: KnowledgeCommand, emit: (ev: FleetEvent) => void): void;
}

export function createBrandMock(now: number): BrandMock {
  const history = BRAND_MOCK_JOBS.map(({ agoMin, islands, ...j }): BrandJob => ({
    ...j,
    islands: [...islands],
    at: now - agoMin * 60_000,
  }));
  const files = new Map([
    [BRAND_MOCK.brand, renderBrand({ ...emptySections(), ...BRAND_MOCK.known }).ok ?? ''],
  ]);
  const learned = new Set<string>();
  let pending: (BrandPreview & { proposal?: string }) | undefined;
  let n = 0;
  /** Stands for the bridge's hash. */
  const stampOf = (brand: string): string => files.get(brand) ?? '';
  const state = (brand: string): BrandKnowledge => {
    const text = files.get(brand) ?? '';
    const sections = parseBrand(text).ok ?? emptySections();
    const found = mergeFacts(sections, learned.has(brand) ? BRAND_MOCK.learned : {});
    return {
      brand,
      text,
      stamp: stampOf(brand),
      sections,
      ...(brand === BRAND_MOCK.brand ? { history } : {}),
      ...(learned.has(brand) && found.added
        ? { costUsd: 0.18, proposal: { id: `mock-found-${brand}`, ...found } }
        : {}),
    };
  };
  const run = (c: KnowledgeCommand, emit: (ev: FleetEvent) => void): void => {
    if (c.op === 'apply') {
      const v = pending;
      pending = undefined;
      if (!v || v.id !== c.preview) throw new Error(W.preview);
      files.set(v.brand, v.text);
      if (v.proposal !== undefined) learned.delete(v.brand);
      emit({ type: 'knowledge', knowledge: state(v.brand) });
      return emit({ type: 'knowledge-done', id: v.id });
    }
    pending = undefined;
    if (c.op === 'preview') {
      if (c.base !== stampOf(c.brand)) throw new Error(W.changed);
      const old = files.get(c.brand) ?? '';
      const r = planSections(old, c.sections);
      if (r.ok === undefined) throw new Error(r.why);
      const view: BrandPreview = {
        id: `mock-knowledge-${n++}`,
        brand: c.brand,
        text: r.ok,
        ...(old ? { diff: diffLines(old, r.ok) } : {}),
      };
      pending = { ...view, ...(c.proposal !== undefined ? { proposal: c.proposal } : {}) };
      return emit({ type: 'knowledge-preview', preview: view });
    }
    if (c.op === 'learn') learned.add(c.brand);
    if (c.op === 'discard') learned.delete(c.brand);
    emit({ type: 'knowledge', knowledge: state(c.brand) });
  };
  return {
    command(c, emit) {
      try {
        run(c, emit);
      } catch (e) {
        emit({ type: 'error', message: (e as Error).message, command: 'knowledge' });
      }
    },
  };
}
