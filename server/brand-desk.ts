/**
 * What the panel may do with a brand's knowledge (TASK-738): open it, have it learned, preview a
 * change, approve it. The studio's flow (D-217): the panel sends sections, this side renders the file
 * and shows it, and only an `apply` that names that preview writes it, once, from the same connection
 * and only while the file is the one the preview was made from.
 *
 * Private text goes to the pages that opened that brand, to nobody else and into no log. Runs and
 * proposals live in memory only: after a restart there is neither, and nothing starts by itself.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BRAND } from '../src/content/brand.ts';
import { mergeFacts, planSections } from '../src/fleet/brand-file.ts';
import type {
  BrandKnowledge,
  BrandPreview,
  BrandSectionId,
  FleetBrand,
} from '../src/fleet/protocol.ts';
import { diffLines } from '../src/fleet/studio-file.ts';
import { readHistory } from './brand-history.ts';
import { brandDir, readBrandFile, writeBrandFile } from './brand-knowledge.ts';
import {
  learnArgs,
  learnDirs,
  learnEnv,
  learnPrompt,
  readAnswer,
  readFacts,
} from './brand-learn.ts';
import { loadBrands } from './brands.ts';
import { calm, runEnv } from './claude-process.ts';
import type { PrivateHome } from './private.ts';
import { loadProjects } from './projects.ts';
import type { StudioClient } from './studio.ts';

const W = BRAND.why;
const R = BRAND.run;

export interface BrandDeskOptions {
  home: PrivateHome;
  /** The switch (`FLEET_CHAT=1`): without it no run starts; reading and editing work. */
  learn: boolean;
  now(): number;
  env: NodeJS.ProcessEnv;
  /** Every process that is started (`children.ts`). */
  track?(proc: ChildProcess): void;
}

export interface BrandDesk {
  info(): { learn: boolean };
  /** A `knowledge` command, not validated yet; throws with the message the panel shows. */
  command(v: Record<string, unknown>, client: StudioClient): void;
  /** The brand's file or history changed outside the desk: tell the pages that have it open. */
  refresh(brand: string): void;
  /** The connection is gone, and its preview with it. */
  leave(client: StudioClient): void;
  /** The bridge goes down: every run ends. */
  stop(): void;
}

interface Pending {
  view: BrandPreview;
  base: string;
  at: number;
  proposal?: string;
}
interface Run {
  proc: ChildProcess;
  /** Set when this side ended it; the reason. */
  ended?: string;
}
interface Found {
  id: string;
  lines: Partial<Record<BrandSectionId, string[]>>;
}

export function createBrandDesk(o: BrandDeskOptions): BrandDesk {
  /** The brand each page has open. */
  const open = new Map<StudioClient, string>();
  /** One preview per connection; a new one replaces it. */
  const pending = new Map<StudioClient, Pending>();
  const runs = new Map<string, Run>();
  const found = new Map<string, Found>();
  const last = new Map<string, { failed?: string; costUsd?: number }>();

  const find = (id: unknown): FleetBrand | undefined => loadBrands(o.home).find((x) => x.id === id);
  const brandOf = (id: unknown): FleetBrand => {
    const b = find(id);
    if (!b) throw new Error(W.missing);
    return b;
  };
  const state = (id: string): BrandKnowledge => {
    const f = readBrandFile(o.home, id);
    const p = found.get(id);
    const merged = p && f.sections ? mergeFacts(f.sections, p.lines) : undefined;
    const past = readHistory(o.home, id);
    return {
      brand: id,
      text: f.text,
      stamp: f.stamp,
      ...(f.sections ? { sections: f.sections } : { foreign: f.why }),
      ...(runs.has(id) ? { running: true } : {}),
      ...last.get(id),
      ...(p && merged?.added ? { proposal: { id: p.id, ...merged } } : {}),
      ...(past.jobs.length ? { history: past.jobs } : {}),
      ...(past.broken ? { historyBroken: true as const } : {}),
    };
  };
  const show = (id: string): void => {
    for (const [client, b] of open)
      if (b === id) client.reply({ type: 'knowledge', knowledge: state(id) });
  };

  function learn(brand: FleetBrand): void {
    if (!o.learn) throw new Error(W.off);
    const { id, name } = brand;
    if (runs.has(id)) throw new Error(W.busy);
    const f = readBrandFile(o.home, id);
    if (!f.sections) throw new Error(W.readOnly(f.why ?? ''));
    const dirs = learnDirs({
      brand,
      brands: loadBrands(o.home),
      projects: loadProjects(o.home),
      home: o.home.dir,
      claudeDir: o.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
    });
    const cwd = brandDir(o.home, id);
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    const proc = calm(
      spawn('claude', learnArgs(o.home.dir, dirs), {
        cwd,
        env: runEnv(learnEnv(o.env)),
        // its stderr can name private paths, and nobody here may log them
        stdio: ['pipe', 'pipe', 'ignore'],
      }),
    );
    o.track?.(proc);
    const run: Run = { proc };
    runs.set(id, run);
    last.delete(id);
    const timer = setTimeout(() => end(run, W.timeout), R.timeoutMs);
    let out = '';
    proc.stdout!.setEncoding('utf8').on('data', (d: string) => {
      out += d;
      if (out.length > R.outputMax) {
        out = '';
        end(run, W.answer);
      }
    });
    const finish = (failed?: string): void => {
      if (runs.get(id) !== run) return;
      clearTimeout(timer);
      runs.delete(id);
      const now = find(id);
      if (!now) return;
      const a = readAnswer(out);
      const cost = a.costUsd === undefined ? {} : { costUsd: a.costUsd };
      let why = failed ?? run.ended ?? a.why;
      if (why === undefined && now.projects.join() !== brand.projects.join()) why = W.projects;
      if (why === undefined && a.output) {
        const lines = readFacts(a.output, dirs);
        const { sections } = readBrandFile(o.home, id);
        if (sections && mergeFacts(sections, lines).added)
          found.set(id, { id: randomUUID(), lines });
        else why = W.nothing;
      }
      last.set(id, { ...(why === undefined ? {} : { failed: why }), ...cost });
      show(id);
    };
    proc.on('error', () => finish(W.start));
    proc.on('close', () => finish());
    // it may be gone before it has read anything
    proc.stdin!.on('error', () => {});
    proc.stdin!.end(learnPrompt(name, dirs));
    show(id);
  }
  function end(run: Run, why: string): void {
    if (run.ended !== undefined) return;
    run.ended = why;
    run.proc.kill('SIGTERM');
    const t = setTimeout(() => run.proc.kill('SIGKILL'), R.killMs);
    run.proc.once('close', () => clearTimeout(t));
  }

  function preview(v: Record<string, unknown>, client: StudioClient): void {
    const { id } = brandOf(v.brand);
    const f = readBrandFile(o.home, id);
    if (v.base !== f.stamp) throw new Error(W.changed);
    if (!f.sections) throw new Error(W.readOnly(f.why ?? ''));
    const r = planSections(f.text, v.sections);
    if (r.ok === undefined) throw new Error(r.why);
    const view: BrandPreview = {
      id: randomUUID(),
      brand: id,
      text: r.ok,
      ...(f.text ? { diff: diffLines(f.text, r.ok) } : {}),
    };
    pending.set(client, {
      view,
      base: f.stamp,
      at: o.now(),
      ...(typeof v.proposal === 'string' ? { proposal: v.proposal } : {}),
    });
    client.reply({ type: 'knowledge-preview', preview: view });
  }
  function apply(v: Record<string, unknown>, client: StudioClient): void {
    const p = pending.get(client);
    if (!p || v.preview !== p.view.id) throw new Error(W.preview);
    pending.delete(client);
    if (o.now() - p.at > BRAND.previewMs || o.now() < p.at) throw new Error(W.preview);
    const { id } = brandOf(p.view.brand);
    if (readBrandFile(o.home, id).stamp !== p.base) throw new Error(W.changed);
    try {
      writeBrandFile(o.home, id, p.view.text);
    } catch (e) {
      // the system's own message names a private path
      throw new Error(W.disk, { cause: e });
    }
    if (p.proposal !== undefined && found.get(id)?.id === p.proposal) found.delete(id);
    show(id);
    client.reply({ type: 'knowledge-done', id: p.view.id });
  }

  return {
    info: () => ({ learn: o.learn }),
    refresh: show,
    command(v, client) {
      if (!client.page) throw new Error(W.page);
      if (v.op === 'apply') return apply(v, client);
      // anything else ends the old preview, even when it is refused
      pending.delete(client);
      if (v.op === 'preview') return preview(v, client);
      const brand = brandOf(v.brand);
      const { id } = brand;
      if (v.op === 'open') {
        open.set(client, id);
        return client.reply({ type: 'knowledge', knowledge: state(id) });
      }
      if (v.op === 'learn') return learn(brand);
      if (v.op === 'stop') {
        const run = runs.get(id);
        if (!run) throw new Error(W.idle);
        return end(run, W.stopped);
      }
      if (v.op !== 'discard') throw new Error(W.input);
      found.delete(id);
      show(id);
    },
    leave(client) {
      open.delete(client);
      pending.delete(client);
    },
    stop() {
      for (const r of runs.values()) end(r, W.stopped);
    },
  };
}
