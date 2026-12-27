/**
 * What happened for a brand (TASK-747): `brands/<id>/history.json` in the private home, one entry per
 * route that is over, written by code. What is TRUE about a brand is in `BRAND.md`, and only the user
 * writes there. A route or its conversation can be deleted; the entry stays.
 *
 * A file that cannot be read is never written over.
 */
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { money } from '../src/content/fleet.ts';
import { BRAND } from '../src/content/brand.ts';
import { CHAT, CHAT_PROMPT } from '../src/content/chat.ts';
import type { BrandJob, FleetBrand, RouteRun } from '../src/fleet/protocol.ts';
import { brandDir } from './brand-knowledge.ts';
import type { PrivateHome } from './private.ts';

const H = BRAND.history;
const rel = (id: string): string => `brands/${id}/history.json`;

const isJob = (v: unknown): v is BrandJob => {
  const j = (v ?? {}) as Record<string, unknown>;
  return (
    typeof j.run === 'string' &&
    typeof j.title === 'string' &&
    typeof j.at === 'number' &&
    typeof j.costUsd === 'number' &&
    ['done', 'stopped', 'error'].includes(j.status as string) &&
    Array.isArray(j.islands) &&
    j.islands.every((i) => typeof i === 'string') &&
    (j.summary === undefined || typeof j.summary === 'string')
  );
};

export interface BrandHistory {
  /** Newest first. */
  jobs: BrandJob[];
  /** The file is there and cannot be read. */
  broken?: true;
}

/** Never throws. */
export function readHistory(home: PrivateHome, id: string): BrandHistory {
  try {
    const file = join(brandDir(home, id), 'history.json');
    const s = lstatSync(file, { throwIfNoEntry: false });
    if (!s) return { jobs: [] };
    if (s.isFile() && s.size <= H.bytes) {
      const v = (JSON.parse(readFileSync(file, 'utf8')) as { jobs?: unknown } | null)?.jobs;
      if (Array.isArray(v) && v.every(isJob)) return { jobs: v };
    }
  } catch {
    // the parser's message quotes the file
  }
  return { jobs: [], broken: true };
}

const oneLine = (s: string, max: number): string => {
  const t = s.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

/** The entry of a route that is over. `report`: the last finished step's `## Özet`. */
export function jobOf(run: RouteRun & { report?: string }): BrandJob {
  const summary = oneLine(run.report ?? '', H.summary);
  return {
    run: run.id,
    at: run.endedAt ?? run.updatedAt,
    title: run.route.title,
    islands: run.route.steps.map((s) => s.island),
    status: run.status as BrandJob['status'],
    costUsd: run.costUsd,
    ...(run.costOpen ? { costOpen: true as const } : {}),
    ...(summary ? { summary } : {}),
  };
}

/**
 * Puts the entry of a run in, or brings the one it has up to date (the bill of a stopped step comes
 * after the route is over). True when the file changed. Never throws: nobody is waiting for it.
 */
export function recordJob(
  home: PrivateHome,
  brands: readonly FleetBrand[],
  run: RouteRun & { report?: string },
): boolean {
  const id = run.route.brand;
  // a brand that was removed keeps what it has, like its BRAND.md
  if (id === undefined || !brands.some((b) => b.id === id)) return false;
  const old = readHistory(home, id);
  if (old.broken) {
    console.warn('fleet history: a file could not be read, left as it is');
    return false;
  }
  const jobs = [jobOf(run), ...old.jobs.filter((j) => j.run !== run.id)]
    .sort((a, b) => b.at - a.at)
    .slice(0, H.max);
  if (JSON.stringify(jobs) === JSON.stringify(old.jobs)) return false;
  try {
    home.write(rel(id), `${JSON.stringify({ jobs }, null, 2)}\n`);
  } catch (e) {
    console.error(`fleet history: not written (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
    return false;
  }
  return true;
}

/* ---------------------------------------------------------------- what a chat is told */

/** Nothing in it can close the mark around it, or open one. */
export const plain = (s: string, max: number): string =>
  oneLine(s, max).replaceAll('<', '‹').replaceAll('>', '›');
const day = (at: number): string => new Date(at).toISOString().slice(0, 10);
const head = (j: BrandJob): string =>
  `${day(j.at)} · ${plain(j.title, CHAT.limits.routeTitle)} · ${CHAT_PROMPT.historyState[j.status]}`;

/**
 * The block that goes on stdin with every turn; '' = there is nothing. A brand's chat (`brand`) gets
 * its newest routes, the general agent one line per brand.
 */
export function historyBlock(
  home: PrivateHome,
  brands: readonly FleetBrand[],
  brand: string | undefined,
  max: number,
): string {
  let lines: string[];
  if (brand !== undefined)
    lines = readHistory(home, brand)
      .jobs.slice(0, max)
      .map(
        (j) =>
          `- ${head(j)} · ${j.islands.join(' → ')} · ${j.costOpen ? '≥ ' : ''}${money(j.costUsd)}${
            j.summary ? `\n  ${CHAT_PROMPT.historySummary}: ${plain(j.summary, H.summary)}` : ''
          }`,
      );
  else
    lines = brands.flatMap((b) => {
      const { jobs } = readHistory(home, b.id);
      return jobs.length
        ? [`- ${CHAT_PROMPT.historyBrand(plain(b.name, 60), jobs.length)}: ${head(jobs[0]!)}`]
        : [];
    });
  return lines.length ? `<geçmiş>\n${CHAT_PROMPT.history}\n${lines.join('\n')}\n</geçmiş>` : '';
}
