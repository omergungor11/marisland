import { describe, expect, it } from 'vitest';
import { BRAND, BRAND_MOCK } from '../content/brand.ts';
import { parseBrand } from './brand-file.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState } from './client.ts';
import type { FleetCommand, FleetEvent } from './protocol.ts';

const NOW = Date.UTC(2026, 11, 26, 12);
const brand = BRAND_MOCK.brand;

describe('brand knowledge in the store (TASK-738)', () => {
  it('the mock: open, learn, preview, approve once', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
    const send = (cmd: object): void =>
      void c.send({ type: 'knowledge', brand, ...cmd } as FleetCommand);
    expect(c.brands!.some((b) => b.id === brand)).toBe(true);
    expect(c.knowledge).toEqual({ learn: true });
    send({ op: 'open' });
    expect(parseBrand(c.knowledge!.open!.text).ok).toMatchObject(BRAND_MOCK.known);
    const sessions = c.sessions.size;
    send({ op: 'learn' });
    const k = c.knowledge!.open!;
    expect(k.proposal).toMatchObject({ added: 4, guesses: 1, dropped: 0 });
    expect(c.sessions.size).toBe(sessions);
    const { id, sections } = k.proposal!;
    send({ op: 'preview', base: 'x', sections });
    expect(c.refusals.get('knowledge')!.message).toBe(BRAND.why.changed);
    send({ op: 'preview', base: k.stamp, sections, proposal: id });
    const p = c.knowledge!.preview!;
    expect(p.diff!.filter(([d]) => d === '-').map(([, t]) => t)).toEqual([
      'bilinmiyor',
      'bilinmiyor',
    ]);
    send({ op: 'apply', preview: p.id });
    expect(c.knowledge).toMatchObject({ done: p.id, preview: undefined, open: { text: p.text } });
    expect(c.knowledge!.open!.proposal).toBeUndefined();
    send({ op: 'apply', preview: p.id });
    expect(c.refusals.get('knowledge')!.n).toBe(2);
    send({ op: 'open', brand: 'deneme-berber' });
    expect(c.knowledge!.open).toMatchObject({ brand: 'deneme-berber', text: '' });
    c.dispose();
  });

  it('a new connection has nothing open; an older bridge has no knowledge at all', () => {
    const st = emptyFleetState();
    const snap = (knowledge?: { learn: boolean }): FleetEvent => ({
      type: 'snapshot',
      bridge: { version: 1, root: '', startedAt: 0 },
      sessions: [],
      requests: [],
      gates: [],
      ...(knowledge ? { knowledge } : {}),
    });
    const ev: FleetEvent = { type: 'knowledge', knowledge: { brand, text: '', stamp: 'x' } };
    applyFleetEvent(st, snap({ learn: false }));
    applyFleetEvent(st, ev);
    expect(st.knowledge!.open!.stamp).toBe('x');
    applyFleetEvent(st, snap({ learn: false }));
    expect(st.knowledge).toEqual({ learn: false });
    applyFleetEvent(st, snap());
    applyFleetEvent(st, ev);
    expect(st.knowledge).toBeUndefined();
  });
});
