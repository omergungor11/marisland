/** TASK-734: the studio against a temporary copy of `fleet/islands`; the repo's own is never written. */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { STUDIO } from '../src/content/studio.ts';
import type { FleetEvent, StudioPreview, StudioState } from '../src/fleet/protocol.ts';
import { createStudio, type StudioClient } from './studio.ts';

const W = STUDIO.why;
const ROOT = resolve(import.meta.dirname, '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-studio-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let root = '';
let n = 0;
let now = 0;
let running = 0;
let used = '';
let published: StudioState | undefined;
const isle = (p = '', i = 'coding'): string => join(root, 'fleet/islands', i, p);

beforeEach(() => {
  root = join(tmp, String(n++));
  cpSync(resolve(ROOT, 'fleet/islands'), join(root, 'fleet/islands'), { recursive: true });
  now = 1000;
  running = 0;
  used = '';
  published = undefined;
});

const make = (enabled = true): ReturnType<typeof createStudio> =>
  createStudio({
    root,
    enabled,
    now: () => now,
    running: () => running,
    inUse: (_i, a) => a === used,
    publish: (s) => (published = s),
  });
const client = (page = true): StudioClient & { got: FleetEvent[] } => {
  const got: FleetEvent[] = [];
  return { page, got, reply: (e) => got.push(e) };
};
const agent = (p: object = {}): Record<string, unknown> => ({
  kind: 'agent',
  island: 'coding',
  name: 'coding-reviewer',
  description: 'Gözden geçirir',
  tools: ['Grep', 'Read'],
  model: 'sonnet',
  body: 'Metin',
  ...p,
});
const skill = (p: object = {}): Record<string, unknown> => ({
  kind: 'skill',
  island: 'coding',
  name: 'rapor',
  description: 'Rapor yazarken',
  body: 'Adımlar',
  ...p,
});
type S = ReturnType<typeof make>;
type C = ReturnType<typeof client>;
const preview = (s: S, c: C, input: object, edit = false): StudioPreview => {
  s.command({ op: 'save', edit, input }, c);
  return (c.got.at(-1) as Extract<FleetEvent, { type: 'studio-preview' }>).preview;
};
const save = (s: S, c: C, input: object, edit = false): StudioPreview => {
  const p = preview(s, c, input, edit);
  s.command({ op: 'apply', preview: p.id }, c);
  return p;
};
/** Every file under the copy, with its text. */
const disk = (): Record<string, string> => {
  const out: Record<string, string> = {};
  const base = join(root, 'fleet/islands');
  for (const f of readdirSync(base, { recursive: true, withFileTypes: true }))
    if (f.isFile())
      out[join(f.parentPath, f.name)] = readFileSync(join(f.parentPath, f.name), 'utf8');
  return out;
};

describe('save', () => {
  it('previews without writing, writes that exact text on approval', () => {
    const s = make();
    const c = client();
    const before = disk();
    const p = preview(s, c, agent());
    expect(disk()).toEqual(before);
    expect(p).toMatchObject({
      op: 'save',
      path: 'fleet/islands/coding/.claude/agents/coding-reviewer.md',
      tools: ['Read', 'Grep'],
      model: 'sonnet',
    });
    expect(p.diff).toBeUndefined();
    s.command({ op: 'apply', preview: p.id }, c);
    expect(readFileSync(join(root, p.path), 'utf8')).toBe(p.text);
    expect(Object.keys(disk())).toHaveLength(Object.keys(before).length + 1);
    expect(c.got.at(-1)).toEqual({ type: 'studio-done', id: p.id });
    expect(published!.islands.find((i) => i.island === 'coding')!.items).toMatchObject([
      { name: 'coding-reviewer', tools: ['Read', 'Grep'] },
    ]);
    // once
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow(W.preview);
  });

  it('an edit shows the difference; new and edit are not confused', () => {
    const s = make();
    const c = client();
    save(s, c, skill());
    expect(() => preview(s, c, skill({ body: 'B' }))).toThrow(W.exists);
    expect(() => preview(s, c, skill({ name: 'yok' }), true)).toThrow(W.missing);
    expect(() => preview(s, c, skill(), true)).toThrow(W.same);
    const p = save(s, c, skill({ body: 'Adımlar\niki' }), true);
    expect(p.diff!.filter(([k]) => k !== ' ')).toEqual([['+', 'iki']]);
    expect(readFileSync(isle('.claude/skills/rapor/SKILL.md'), 'utf8')).toBe(p.text);
  });

  it('refuses what the island does not allow', () => {
    const s = make();
    const c = client();
    const before = disk();
    for (const p of [
      { tools: ['Read', 'Bash'] },
      { tools: ['Bash(git log*)'] },
      { tools: ['WebFetch'] },
      { tools: [] },
      { model: 'opus' },
      { model: 'haiku' },
      { name: 'reviewer' },
      { name: 'qa-reviewer' },
      { name: 'coding-../../../x' },
      { body: '!`date`' },
      { hooks: {} },
      { permissionMode: 'bypassPermissions' },
    ])
      expect(() => preview(s, c, agent(p)), JSON.stringify(p)).toThrow();
    expect(preview(s, c, agent({ island: 'hq', name: 'hq-x', model: 'opus' })).model).toBe('opus');
    expect(disk()).toEqual(before);
  });

  it('checks everything again on approval', () => {
    const s = make();
    const c = client();
    const p = preview(s, c, agent());
    const manifest = isle('island.json');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"Grep",', ''));
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow('Grep');
    expect(existsSync(join(root, p.path))).toBe(false);
  });

  it('a file that changed or appeared after the preview is left alone', () => {
    const s = make();
    const c = client();
    const p = preview(s, c, agent());
    writeFileSync(join(root, p.path), 'mine');
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow(W.changed);
    expect(readFileSync(join(root, p.path), 'utf8')).toBe('mine');
    rmSync(join(root, p.path));
    save(s, c, agent());
    const q = preview(s, c, agent({ body: 'B' }), true);
    writeFileSync(join(root, p.path), p.text.replace('Metin', 'Baska'));
    expect(() => s.command({ op: 'apply', preview: q.id }, c)).toThrow(W.changed);
    expect(readFileSync(join(root, p.path), 'utf8')).toContain('Baska');
  });

  it('a lint problem of the island writes nothing', () => {
    const s = make();
    const c = client();
    const p = preview(s, c, agent());
    writeFileSync(isle('CLAUDE.md'), 'x\n'.repeat(130));
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow('130 lines');
    expect(() => preview(s, c, agent())).toThrow('130 lines');
    expect(existsSync(join(root, p.path))).toBe(false);
  });

  it('counts the files of an island', () => {
    const s = make();
    const c = client();
    for (let i = 0; i < STUDIO.perIsland; i++) save(s, c, skill({ name: `s${i}` }));
    expect(() => preview(s, c, agent())).toThrow(W.full(STUDIO.perIsland));
    save(s, c, skill({ name: 's0', body: 'B' }), true);
    save(s, c, skill({ island: 'qa' }));
  });
});

describe('who may write', () => {
  it('off: reads, refuses the rest', () => {
    const s = make(false);
    const c = client();
    expect(s.state()).toMatchObject({ enabled: false });
    expect(s.state().islands).toHaveLength(7);
    s.command({ op: 'list' }, c);
    for (const v of [
      { op: 'save', edit: false, input: agent() },
      { op: 'remove', kind: 'agent', island: 'coding', name: 'coding-x' },
      { op: 'apply', preview: 'x' },
    ])
      expect(() => s.command(v, c)).toThrow(W.off);
  });

  it('only a page, only the connection that saw the preview, only that preview, in time', () => {
    const s = make();
    const c = client();
    expect(() => preview(s, client(false), agent())).toThrow(W.page);
    const p = preview(s, c, agent());
    for (const [who, id] of [
      [client(false), p.id],
      [client(), p.id],
      [c, 'x'],
      [c, undefined],
    ] as const)
      expect(() => s.command({ op: 'apply', preview: id }, who)).toThrow();
    // a newer request replaces it, even a refused one
    expect(() => preview(s, c, agent({ model: 'opus' }))).toThrow();
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow(W.preview);
    const q = preview(s, c, agent());
    now += STUDIO.previewMs + 1;
    expect(() => s.command({ op: 'apply', preview: q.id }, c)).toThrow(W.preview);
    const r = preview(s, c, agent());
    s.leave(c);
    expect(() => s.command({ op: 'apply', preview: r.id }, c)).toThrow(W.preview);
    expect(existsSync(join(root, p.path))).toBe(false);
  });

  it('nothing is written while a session runs; the preview waits', () => {
    const s = make();
    const c = client();
    const p = preview(s, c, agent());
    running = 2;
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow(W.busy(2));
    expect(existsSync(join(root, p.path))).toBe(false);
    running = 0;
    s.command({ op: 'apply', preview: p.id }, c);
    expect(existsSync(join(root, p.path))).toBe(true);
  });
});

describe('paths', () => {
  it('no symbolic link on the way is followed', () => {
    const s = make();
    const c = client();
    const out = join(root, 'outside');
    mkdirSync(out);
    rmSync(isle('.claude/agents'), { recursive: true });
    symlinkSync(out, isle('.claude/agents'));
    expect(() => preview(s, c, agent())).toThrow();
    expect(readdirSync(out)).toEqual([]);
    expect(s.state().islands.find((i) => i.island === 'coding')!.items[0]!.foreign).toBe(W.path);

    // swapped in between the preview and the approval
    const p = preview(s, c, skill({ island: 'qa' }));
    symlinkSync(out, isle('.claude/skills/rapor', 'qa'));
    expect(() => s.command({ op: 'apply', preview: p.id }, c)).toThrow();
    expect(readdirSync(out)).toEqual([]);

    // a linked file is neither read nor replaced
    writeFileSync(join(out, 'secret'), 'secret');
    symlinkSync(join(out, 'secret'), isle('.claude/agents/design-x.md', 'design'));
    const d = s.state().islands.find((i) => i.island === 'design')!.items[0]!;
    expect(d).toMatchObject({ foreign: W.link, text: '' });
    expect(() => s.agent('design', 'design-x')).toThrow();
  });

  it('a linked island directory is refused', () => {
    const s = make();
    const moved = join(root, 'moved');
    cpSync(isle(), moved, { recursive: true });
    rmSync(isle(), { recursive: true });
    symlinkSync(moved, isle());
    expect(() => preview(s, client(), agent())).toThrow();
  });
});

describe('remove', () => {
  const ask = { op: 'remove', kind: 'agent', island: 'coding', name: 'coding-reviewer' };
  it('previews, then removes the file or the skill directory', () => {
    const s = make();
    const c = client();
    const before = disk();
    save(s, c, agent());
    save(s, c, skill());
    for (const v of [ask, { ...ask, kind: 'skill', name: 'rapor' }]) {
      s.command(v, c);
      const { preview: p } = c.got.at(-1) as Extract<FleetEvent, { type: 'studio-preview' }>;
      expect(p.op).toBe('remove');
      expect(existsSync(join(root, p.path))).toBe(true);
      s.command({ op: 'apply', preview: p.id }, c);
    }
    expect(disk()).toEqual(before);
    expect(existsSync(isle('.claude/skills/rapor'))).toBe(false);
  });

  it('leaves what the studio could not have written, and what a session uses', () => {
    const s = make();
    const c = client();
    writeFileSync(
      isle('.claude/agents/coding-reviewer.md'),
      '---\nname: coding-reviewer\ndescription: d\nhooks: {}\n---\nx',
    );
    mkdirSync(isle('.claude/skills/rapor'));
    writeFileSync(isle('.claude/skills/rapor/run.sh'), 'x');
    expect(() => s.command(ask, c)).toThrow('hooks');
    expect(() => s.command({ ...ask, kind: 'skill', name: 'rapor' }, c)).toThrow(W.extra);
    expect(() => s.command({ ...ask, name: '../settings' }, c)).toThrow(W.missing);
    expect(() => preview(s, c, agent(), true)).toThrow('hooks');
    expect(s.state().islands.find((i) => i.island === 'coding')!.items).toMatchObject([
      { name: 'coding-reviewer', foreign: W.unknownField('hooks') },
      { name: 'rapor', foreign: W.extra },
    ]);
    rmSync(isle('.claude/agents/coding-reviewer.md'));
    rmSync(isle('.claude/skills/rapor'), { recursive: true });
    save(s, c, agent());
    used = 'coding-reviewer';
    expect(() => s.command(ask, c)).toThrow(W.inUse);
  });

  it('works while another file of the island is a problem', () => {
    const s = make();
    const c = client();
    save(s, c, agent());
    writeFileSync(isle('.claude/agents/odd.txt'), 'x');
    s.command(ask, c);
    const { preview: p } = c.got.at(-1) as Extract<FleetEvent, { type: 'studio-preview' }>;
    s.command({ op: 'apply', preview: p.id }, c);
    expect(readdirSync(isle('.claude/agents')).sort()).toEqual(['.gitkeep', 'odd.txt']);
  });
});

it('an agent for a session: there, its own file, allowed today', () => {
  const s = make();
  const c = client();
  save(s, c, agent());
  expect(s.agent('coding', 'coding-reviewer')).toEqual({
    name: 'coding-reviewer',
    model: 'sonnet',
  });
  for (const [i, name] of [
    ['qa', 'coding-reviewer'],
    ['coding', 'coding-yok'],
    ['coding', '../agents/coding-reviewer'],
    ['coding', '--dangerously-skip-permissions'],
    ['coding', 'Explore'],
  ] as const)
    expect(() => s.agent(i, name)).toThrow();
  const manifest = isle('island.json');
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"Grep",', ''));
  expect(() => s.agent('coding', 'coding-reviewer')).toThrow('Grep');
  expect(s.state().islands.find((x) => x.island === 'coding')!.items[0]!.problem).toContain('Grep');
});
