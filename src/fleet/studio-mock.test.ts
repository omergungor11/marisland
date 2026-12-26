import { describe, expect, it } from 'vitest';
import { STUDIO } from '../content/studio.ts';
import { applyFleetEvent, createFleetClient, emptyFleetState } from './client.ts';
import { boxKey, createDrafts } from './composer.ts';
import type { FleetCommand, StudioState } from './protocol.ts';
import { parseDef } from './studio-file.ts';
import { studioIsland, usableAgents } from './studio-view.ts';

const NOW = Date.UTC(2026, 11, 25, 12);
const mock = (): ReturnType<typeof createFleetClient> =>
  createFleetClient({ mode: 'mock', seed: 1, now: NOW, frozen: true });
const input = {
  kind: 'skill' as const,
  island: 'design' as const,
  name: 'renk',
  description: 'Renk seçerken',
  body: 'Adımlar',
};

describe('studio in the store (TASK-734)', () => {
  it('sample data: own files are in the studio’s form, the foreign one and the problem say why', () => {
    const c = mock();
    const all = c.studio!.islands.flatMap((i) => i.items);
    for (const x of all) expect(parseDef(x.kind, x.text).ok !== undefined).toBe(!x.foreign);
    expect(all.filter((x) => x.foreign)).toHaveLength(1);
    expect(all.filter((x) => x.problem)).toHaveLength(1);
    c.dispose();
  });

  it('preview, approve once, remove; a refusal says so', () => {
    const c = mock();
    const names = (): string[] => studioIsland(c.studio, 'design')!.items.map((x) => x.name);
    c.send({ type: 'studio', op: 'save', edit: false, input });
    const p = c.studioPreview!;
    expect(p).toMatchObject({ op: 'save', path: expect.stringContaining('skills/renk/SKILL.md') });
    expect(names()).toEqual([]);
    c.send({ type: 'studio', op: 'apply', preview: p.id });
    expect(c.studioDone).toBe(p.id);
    expect(c.studioPreview).toBeUndefined();
    expect(names()).toEqual(['renk']);

    const n = c.refusals.get('studio')?.n ?? 0;
    c.send({ type: 'studio', op: 'apply', preview: p.id });
    expect(c.refusals.get('studio')).toMatchObject({ n: n + 1, message: STUDIO.why.preview });
    c.send({ type: 'studio', op: 'save', edit: false, input });
    expect(c.refusals.get('studio')!.message).toBe(STUDIO.why.exists);

    c.send({ type: 'studio', op: 'save', edit: true, input: { ...input, body: 'B' } });
    expect(c.studioPreview!.diff).toContainEqual(['+', 'B']);
    c.send({ type: 'studio', op: 'remove', kind: 'skill', island: 'design', name: 'renk' });
    c.send({ type: 'studio', op: 'apply', preview: c.studioPreview!.id });
    expect(names()).toEqual([]);
    c.dispose();
  });

  it('a new connection forgets the preview', () => {
    const c = mock();
    c.send({ type: 'studio', op: 'save', edit: false, input });
    const st = emptyFleetState();
    applyFleetEvent(st, { type: 'studio-preview', preview: c.studioPreview! });
    expect(st.studioPreview).toBeDefined();
    applyFleetEvent(st, {
      type: 'snapshot',
      bridge: c.bridge!,
      sessions: [],
      requests: [],
      gates: [],
    });
    expect(st.studioPreview).toBeUndefined();
    expect(st.studio).toBeUndefined();
    c.dispose();
  });
});

describe('agent of a new session', () => {
  it('offers only what can start now', () => {
    const c = mock();
    const st: StudioState = c.studio!;
    expect(usableAgents(st, 'coding').map((x) => x.name)).toEqual([
      'coding-gozden-geciren',
      'coding-shader-okuru',
    ]);
    // its tools are not allowed there
    expect(usableAgents(st, 'qa')).toEqual([]);
    expect(usableAgents(undefined, 'coding')).toEqual([]);
    c.dispose();
  });

  it('goes with `start` only', () => {
    const out: FleetCommand[] = [];
    const st = emptyFleetState();
    const store = { ...st, connected: true, send: (c: FleetCommand) => out.push(c) > 0 };
    const d = createDrafts();
    d.set(boxKey('', 'coding'), 'iş');
    d.submit(store, '', 'coding', NOW, 'coding-x');
    d.set(boxKey('', 'qa'), 'iş');
    d.submit(store, '', 'qa', NOW, '');
    d.set('a', 'devam');
    d.submit(store, 'a', null, NOW, 'coding-x');
    expect(out).toEqual([
      { type: 'start', island: 'coding', prompt: 'iş', agent: 'coding-x' },
      { type: 'start', island: 'qa', prompt: 'iş' },
      { type: 'send', sessionId: 'a', prompt: 'devam' },
    ]);
  });
});
