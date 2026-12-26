/**
 * Agent and skill studio (TASK-734): what the panel may do to `fleet/islands/<island>/.claude/agents`
 * and `skills`. The panel sends fields; this side renders the file, shows it (`preview`) and writes it
 * only on an `apply` that names that preview.
 *
 * It fails closed: `apply` checks everything again (switch, fields, manifest, lint of the directory as
 * it would be, the file still as it was previewed) and any doubt throws before the disk is touched.
 */
import { randomUUID } from 'node:crypto';
import { lintIsland, studioRules } from '../scripts/fleet-lint.ts';
import { STUDIO } from '../src/content/studio.ts';
import type {
  FleetEvent,
  FleetIsland,
  StudioInput,
  StudioIsland,
  StudioItem,
  StudioKind,
  StudioPreview,
  StudioState,
} from '../src/fleet/protocol.ts';
import {
  diffLines,
  entryPath,
  isSlug,
  readEntry,
  readInput,
  renderDef,
  ruleProblem,
  type StudioDef,
  type StudioEntry,
} from '../src/fleet/studio-file.ts';
import { THEME_IDS } from '../src/world/types.ts';
import { readEntries, removeEntry, writeEntry } from './studio-files.ts';

const W = STUDIO.why;

export interface StudioOptions {
  root: string;
  enabled: boolean;
  now(): number;
  /** `claude` processes of the bridge that are alive: no definition changes under them, or by them. */
  running(): number;
  /** A session that is not over uses this agent. */
  inUse(island: FleetIsland, agent: string): boolean;
  publish(state: StudioState): void;
}

/** One connection. `page`: it came with a browser's `Origin` (already checked to be local). */
export interface StudioClient {
  page: boolean;
  reply(ev: FleetEvent): void;
}

export interface Studio {
  state(): StudioState;
  /** A `studio` command, not validated yet; throws with the message the panel shows. */
  command(v: Record<string, unknown>, client: StudioClient): void;
  /** The connection is gone, and its preview with it. */
  leave(client: StudioClient): void;
  /** The agent a session is about to run as; throws when it is not there or not valid now. */
  agent(island: FleetIsland, name: string): { name: string; model: string };
}

interface Pending {
  view: StudioPreview;
  /** Set for `save`. */
  input?: StudioInput;
  /** The file as the preview was made; null: there was none. */
  before: string | null;
  at: number;
}

export function createStudio(o: StudioOptions): Studio {
  /** One preview per connection; a new one replaces it. */
  const pending = new Map<StudioClient, Pending>();
  let sent = '';

  const item = (e: StudioEntry, island: string): StudioItem => {
    const d = readEntry(e);
    const text = (e.text ?? '').slice(0, STUDIO.fileMax);
    if (!d.ok) return { kind: e.kind, name: e.name, text, foreign: d.why };
    const problem = ruleProblem(d.ok, studioRules(o.root, island));
    const { description, tools, model } = d.ok;
    return {
      kind: e.kind,
      name: e.name,
      text,
      description,
      ...(tools ? { tools, model } : {}),
      ...(problem !== undefined ? { problem } : {}),
    };
  };
  const state = (): StudioState => ({
    enabled: o.enabled,
    islands: THEME_IDS.map((island): StudioIsland => {
      const { tools, models } = studioRules(o.root, island);
      return {
        island,
        tools: [...tools],
        models: [...models],
        ...(models.length ? { model: models[models.length - 1] } : {}),
        items: readEntries(o.root, island).map((e) => item(e, island)),
      };
    }),
  });
  const publish = (): void => {
    const s = state();
    const key = JSON.stringify(s);
    if (key === sent) return;
    sent = key;
    o.publish(s);
  };

  const find = (island: string, kind: StudioKind, name: string): StudioEntry | undefined =>
    readEntries(o.root, island).find((e) => e.kind === kind && e.name === name);
  /** Only a file the studio itself could have written is changed or removed. */
  const ownText = (e: StudioEntry): string => {
    const d = readEntry(e);
    if (!d.ok) throw new Error(W.readOnly(d.why));
    return e.text ?? '';
  };

  /** Everything a `save` must pass; the exact file and the one it replaces. */
  function planSave(input: StudioInput, edit: boolean): { text: string; before: string | null } {
    const { island, ...def } = input;
    const r = renderDef(def satisfies StudioDef);
    if (r.ok === undefined) throw new Error(r.why);
    const why = ruleProblem(def, studioRules(o.root, island));
    if (why !== undefined) throw new Error(why);
    const old = find(island, input.kind, input.name);
    if (old && !edit) throw new Error(W.exists);
    if (!old && edit) throw new Error(W.missing);
    const before = old ? ownText(old) : null;
    if (before === r.ok) throw new Error(W.same);
    const rest = readEntries(o.root, island).filter(
      (e) => e.kind !== input.kind || e.name !== input.name,
    );
    if (!old && rest.length >= STUDIO.perIsland) throw new Error(W.full(STUDIO.perIsland));
    lint(island, [...rest, { kind: input.kind, name: input.name, text: r.ok }], []);
    return { text: r.ok, before };
  }
  function planRemove(island: FleetIsland, kind: StudioKind, name: string): string {
    const old = find(island, kind, name);
    if (!old) throw new Error(W.missing);
    const before = ownText(old);
    if (kind === 'agent' && o.inUse(island, name)) throw new Error(W.inUse);
    const rest = readEntries(o.root, island).filter((e) => e.kind !== kind || e.name !== name);
    // what was wrong before must not keep a file from being removed
    lint(island, rest, lintIsland(o.root, island));
    return before;
  }
  function lint(island: string, would: StudioEntry[], known: readonly string[]): void {
    const bad = lintIsland(o.root, island, would).filter((p) => !known.includes(p));
    if (bad.length) throw new Error(W.lint(bad.slice(0, 3).join('; ')));
  }

  const mayWrite = (client: StudioClient): void => {
    if (!o.enabled) throw new Error(W.off);
    if (!client.page) throw new Error(W.page);
  };
  const offer = (client: StudioClient, p: Pending): void => {
    pending.set(client, p);
    client.reply({ type: 'studio-preview', preview: p.view });
  };

  function save(v: Record<string, unknown>, client: StudioClient): void {
    if (typeof v.edit !== 'boolean') throw new Error(W.input);
    const input = readInput(v.input, THEME_IDS);
    // in the manifest's order, whatever order they were ticked in; an unknown one stays and is refused
    const order = studioRules(o.root, input.island).tools;
    input.tools?.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const { text, before } = planSave(input, v.edit);
    const { kind, island, name, tools, model } = input;
    offer(client, {
      input,
      before,
      at: o.now(),
      view: {
        id: randomUUID(),
        op: 'save',
        kind,
        island,
        name,
        path: `fleet/islands/${island}/${entryPath(input)}`,
        text,
        ...(before !== null ? { diff: diffLines(before, text) } : {}),
        ...(tools ? { tools, model } : {}),
      },
    });
  }
  function remove(v: Record<string, unknown>, client: StudioClient): void {
    const { kind, name } = v;
    const island = THEME_IDS.find((t) => t === v.island);
    if ((kind !== 'agent' && kind !== 'skill') || !island || typeof name !== 'string')
      throw new Error(W.input);
    const before = planRemove(island, kind, name);
    offer(client, {
      before,
      at: o.now(),
      view: {
        id: randomUUID(),
        op: 'remove',
        kind,
        island,
        name,
        path: `fleet/islands/${island}/${entryPath({ kind, name })}`,
        text: before,
      },
    });
  }

  function apply(v: Record<string, unknown>, client: StudioClient): void {
    const p = pending.get(client);
    if (!p || v.preview !== p.view.id) throw new Error(W.preview);
    if (o.now() - p.at > STUDIO.previewMs || o.now() < p.at) {
      pending.delete(client);
      throw new Error(W.preview);
    }
    // the preview stays: the user can approve again when the sessions are done
    const n = o.running();
    if (n > 0) throw new Error(W.busy(n));
    pending.delete(client);
    const { op, island, kind, name } = p.view;
    const now = find(island, kind, name)?.text ?? null;
    if (now !== p.before) throw new Error(W.changed);
    if (op === 'save' && p.input) {
      const again = planSave(p.input, p.before !== null);
      if (again.text !== p.view.text || again.before !== p.before) throw new Error(W.changed);
      disk(() => writeEntry(o.root, island, kind, name, again.text));
      if (find(island, kind, name)?.text !== p.view.text) throw new Error(W.disk);
    } else {
      planRemove(island, kind, name);
      disk(() => removeEntry(o.root, island, kind, name));
    }
    console.info(`fleet studio: ${op} ${p.view.path}`);
    publish();
    client.reply({ type: 'studio-done', id: p.view.id });
  }
  /** A system error names a private path: the panel gets the plain sentence. */
  const disk = (f: () => void): void => {
    try {
      f();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === undefined) throw e;
      console.error(`fleet studio: ${code}`);
      throw new Error(W.disk, { cause: e });
    }
  };

  return {
    state,
    command(v, client) {
      if (v.op === 'list') return publish();
      mayWrite(client);
      try {
        // a new request ends the old preview, even when it is refused
        if (v.op !== 'apply') pending.delete(client);
        if (v.op === 'save') save(v, client);
        else if (v.op === 'remove') remove(v, client);
        else if (v.op === 'apply') apply(v, client);
        else throw new Error(W.input);
      } catch (e) {
        // the list on screen may be what is out of date
        publish();
        throw e;
      }
    },
    leave: (client) => void pending.delete(client),
    agent(island, name) {
      const e = isSlug(name) ? find(island, 'agent', name) : undefined;
      if (!e) throw new Error(W.agentMissing(name.slice(0, STUDIO.nameMax)));
      const d = readEntry(e);
      const why = d.ok ? ruleProblem(d.ok, studioRules(o.root, island)) : d.why;
      if (!d.ok || why !== undefined) throw new Error(W.agentBad(name, why ?? ''));
      return { name, model: d.ok.model ?? '' };
    },
  };
}
