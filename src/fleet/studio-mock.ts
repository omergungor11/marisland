/**
 * `?fleet=mock` agents and skills (TASK-734): sample files and the panel's commands answered offline
 * by the same rules the bridge uses (`studio-file.ts`). Nothing is stored. No clock, no RNG.
 */
import { STUDIO, STUDIO_TEMPLATES } from '../content/studio.ts';
import { THEME_IDS } from '../world/types.ts';
import type {
  FleetEvent,
  FleetIsland,
  StudioCommand,
  StudioItem,
  StudioPreview,
  StudioState,
} from './protocol.ts';
import {
  diffLines,
  entryPath,
  parseDef,
  readInput,
  renderDef,
  ruleProblem,
  type StudioDef,
  type StudioRules,
} from './studio-file.ts';

const W = STUDIO.why;
const TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep'];
const rulesOf = (island: FleetIsland): StudioRules => ({
  island,
  tools: TOOLS,
  models: island === 'hq' ? ['sonnet', 'opus'] : ['sonnet'],
});

const itemOf = (island: FleetIsland, kind: StudioItem['kind'], name: string, text: string) => {
  const d = parseDef(kind, text);
  if (!d.ok) return { kind, name, text, foreign: d.why } satisfies StudioItem;
  const problem = ruleProblem(d.ok, rulesOf(island));
  const { description, tools, model } = d.ok;
  return {
    kind,
    name,
    text,
    description,
    ...(tools ? { tools, model } : {}),
    ...(problem !== undefined ? { problem } : {}),
  } satisfies StudioItem;
};

function sample(island: FleetIsland): StudioItem[] {
  const own = (d: StudioDef): StudioItem => itemOf(island, d.kind, d.name, renderDef(d).ok ?? '');
  const from = (kind: StudioItem['kind'], k: number, tools?: string[]): StudioItem => {
    const { label: _l, name, tools: t, ...rest } = STUDIO_TEMPLATES[kind][k]!;
    return own({
      kind,
      ...rest,
      name: kind === 'agent' ? `${island}-${name}` : name,
      ...(t ? { tools: tools ?? [...t], model: 'sonnet' } : {}),
    });
  };
  if (island === 'coding')
    return [
      from('agent', 0),
      own({
        kind: 'agent',
        name: 'coding-shader-okuru',
        description:
          'GLSL parçalarını okuyup ne yaptığını, kaç texture okuduğunu ve hangi uniform’a bağlı olduğunu anlatır.',
        tools: ['Read', 'Grep'],
        model: 'sonnet',
        body: 'Shader kodunu satır satır açıklarsın. Dosya değiştirmezsin.',
      }),
      itemOf(
        island,
        'agent',
        'coding-surum',
        '---\nname: coding-surum\ndescription: Sürüm notlarını hazırlar\npermissionMode: bypassPermissions\nhooks:\n  Stop: []\n---\n\nSürüm notlarını hazırla.\n',
      ),
      from('skill', 2),
    ];
  if (island === 'qa')
    return [from('agent', 0, ['Read', 'Glob', 'Grep', 'WebFetch']), from('skill', 0)];
  if (island === 'research') return [from('agent', 2)];
  return [];
}

export interface StudioMock {
  state(): StudioState;
  command(c: StudioCommand, emit: (ev: FleetEvent) => void): void;
}

export function createStudioMock(): StudioMock {
  const items = new Map(THEME_IDS.map((t) => [t, sample(t)]));
  let pending: StudioPreview | undefined;
  let n = 0;
  const state = (): StudioState => ({
    enabled: true,
    islands: THEME_IDS.map((island) => {
      const { tools, models } = rulesOf(island);
      return {
        island,
        tools: [...tools],
        models: [...models],
        model: models[models.length - 1],
        items: [...(items.get(island) ?? [])],
      };
    }),
  });
  const find = (i: FleetIsland, kind: string, name: string): StudioItem | undefined =>
    items.get(i)?.find((x) => x.kind === kind && x.name === name);

  const planned = (c: Extract<StudioCommand, { op: 'save' | 'remove' }>): StudioPreview => {
    const id = `mock-preview-${n++}`;
    if (c.op === 'remove') {
      const old = find(c.island, c.kind, c.name);
      if (!old) throw new Error(W.missing);
      if (old.foreign !== undefined) throw new Error(W.readOnly(old.foreign));
      const { kind, island, name } = c;
      const path = `fleet/islands/${island}/${entryPath(c)}`;
      return { id, op: 'remove', kind, island, name, path, text: old.text };
    }
    const input = readInput(c.input, THEME_IDS);
    const { island, ...def } = input;
    const r = renderDef(def);
    const why = r.ok === undefined ? r.why : ruleProblem(def, rulesOf(island));
    if (r.ok === undefined || why !== undefined) throw new Error(why);
    const old = find(island, input.kind, input.name);
    if (old && !c.edit) throw new Error(W.exists);
    if (!old && c.edit) throw new Error(W.missing);
    if (old?.text === r.ok) throw new Error(W.same);
    if (!old && (items.get(island)?.length ?? 0) >= STUDIO.perIsland)
      throw new Error(W.full(STUDIO.perIsland));
    return {
      id,
      op: 'save',
      kind: input.kind,
      island,
      name: input.name,
      path: `fleet/islands/${island}/${entryPath(input)}`,
      text: r.ok,
      ...(old ? { diff: diffLines(old.text, r.ok) } : {}),
      ...(input.tools ? { tools: input.tools, model: input.model } : {}),
    };
  };

  return {
    state,
    command(c, emit) {
      if (c.op === 'list') return;
      try {
        if (c.op !== 'apply') {
          pending = undefined;
          pending = planned(c);
          return emit({ type: 'studio-preview', preview: pending });
        }
        const v = pending;
        if (!v || v.id !== c.preview) throw new Error(W.preview);
        pending = undefined;
        const rest = (items.get(v.island) ?? []).filter(
          (x) => x.kind !== v.kind || x.name !== v.name,
        );
        if (v.op === 'save') rest.push(itemOf(v.island, v.kind, v.name, v.text));
        items.set(
          v.island,
          rest.sort((a, b) => (a.kind + a.name < b.kind + b.name ? -1 : 1)),
        );
        emit({ type: 'studio', studio: state() });
        emit({ type: 'studio-done', id: v.id });
      } catch (e) {
        emit({ type: 'error', message: (e as Error).message, command: 'studio' });
      }
    },
  };
}
