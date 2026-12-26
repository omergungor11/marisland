/**
 * The morning summary (TASK-751): what the model is given and how its one process is started. When it
 * may start is decided by the scheduler, what becomes of the answer by `chat.ts`.
 *
 * Code collects the record; the model only words it. Titles, reports and reasons in it are model output
 * and may come from the web, so they stand in a marked block that nothing in them can close, and the
 * process gets no tool: whatever they talk it into can only be text. Pure but for the disk it is handed.
 */
import { join } from 'node:path';
import { CHAT } from '../src/content/chat.ts';
import { MORNING, MORNING_PROMPT as P } from '../src/content/morning.ts';
import { THEMES } from '../src/content/themes.ts';
import { keyLike } from '../src/fleet/brand-file.ts';
import { heldRoutes, waitingItems } from '../src/fleet/inbox.ts';
import type {
  FleetBrand,
  FleetGate,
  FleetIsland,
  FleetSession,
  RouteRun,
} from '../src/fleet/protocol.ts';
import { windowTotals } from '../src/fleet/stats.ts';
import { plain } from './brand-history.ts';
import type { ChatDisk, ChatSpawn } from './chat-spawn.ts';

const HOUR = 3_600_000;
const L = MORNING.limits;

/** A turn of any conversation that ended. */
export interface ChatSpend {
  brand?: string;
  at: number;
  /** Unset: not known. */
  costUsd?: number;
}

export interface MorningSource {
  now: number;
  /** IANA zone of the bridge machine. */
  tz: string;
  /** Until when the last summary looked. */
  since?: number;
  /** Terminal sessions too: they can wait for the user. */
  sessions: readonly FleetSession[];
  gates: readonly FleetGate[];
  routes: readonly RouteRun[];
  brands: readonly FleetBrand[];
  chats: readonly ChatSpend[];
}

type Section = 'waiting' | 'failed' | 'done' | 'stopped';

/** Text of a model or a page, on one line, unable to close the block it stands in. */
const quote = (s: string, max: number): string => (keyLike(s) ? P.hidden : plain(s, max));
const usd = (n: number): string => `$${n.toFixed(2)}`;

/** The window it looks at: from the last summary on, but never from the future or too long ago. */
export function windowOf(now: number, since: number | undefined): { from: number; to: number } {
  if (since === undefined || since > now) return { from: now - L.firstHours * HOUR, to: now };
  return { from: Math.max(since, now - L.maxHours * HOUR), to: now };
}

/** Everything that goes on stdin; '' when nothing has ended or begun to wait since then. */
export function morningInput(o: MorningSource): string {
  const { from, to } = windowOf(o.now, o.since);
  const fresh = (t: number | undefined): boolean => t !== undefined && t > from && t <= to;
  const islands = (list: readonly FleetIsland[]): string =>
    list.map((i) => THEMES[i].displayName).join(' → ');
  const brandName = (id: string | undefined): string => {
    const b = o.brands.find((x) => x.id === id);
    return b ? quote(b.name, 60) : P.noBrand;
  };
  const routeOf = new Map(o.routes.map((r) => [r.id, r]));
  const brandOf = (s: FleetSession): string | undefined =>
    routeOf.get(s.requestId)?.route.brand ??
    (s.project === undefined
      ? undefined
      : o.brands.find((b) => b.projects.includes(s.project!))?.id);
  const byId = new Map(o.sessions.map((s) => [s.id, s]));

  const found: { section: Section; at: number; isNew: boolean; text: string }[] = [];
  const add = (
    section: Section,
    at: number,
    isNew: boolean,
    head: (string | undefined)[],
    said?: string,
  ): void => {
    const summary = said?.trim() ? `\n  ${P.summary}: ${quote(said, L.summary)}` : '';
    found.push({ section, at, isNew, text: `- ${head.filter(Boolean).join(' · ')}${summary}` });
  };

  /* what waits: the same rules as the panel's inbox; an old one is told again, but starts no run */
  for (const w of waitingItems({ sessions: byId, gates: new Map(o.gates.map((g) => [g.id, g])) })) {
    const s = w.session;
    add('waiting', w.since, fresh(w.since), [
      w.kind === 'gate' ? P.gate : P.ask,
      s ? brandName(brandOf(s)) : undefined,
      w.kind === 'gate' ? islands([w.gate.fromIsland, w.gate.toIsland]) : undefined,
      s ? `"${quote(s.title, L.title)}"` : undefined,
    ]);
  }
  for (const r of heldRoutes({ sessions: byId, chat: { routes: o.routes } }))
    add('waiting', r.updatedAt, fresh(r.updatedAt), [
      P.route,
      brandName(r.route.brand),
      `"${quote(r.route.title, L.title)}"`,
      P.held[r.status as keyof typeof P.held],
      r.why && quote(r.why, L.summary),
    ]);

  const sectionOf = { done: 'done', error: 'failed', stopped: 'stopped' } as const;
  type Over = keyof typeof sectionOf;
  /* what ended */
  for (const r of o.routes) {
    if (!(r.status in sectionOf) || !fresh(r.endedAt)) continue;
    const step = r.steps.filter((s) => s.state === 'done').at(-1)?.sessionId;
    const report = step === undefined ? undefined : byId.get(step);
    add(
      sectionOf[r.status as Over],
      r.endedAt!,
      true,
      [
        P.route,
        brandName(r.route.brand),
        `"${quote(r.route.title, L.title)}"`,
        islands(r.route.steps.map((s) => s.island)),
        `${r.costOpen ? `${P.atLeast} ` : ''}${usd(r.costUsd)}`,
        r.why && quote(r.why, L.summary),
      ],
      report?.report?.summary ?? report?.summary,
    );
  }
  for (const s of o.sessions) {
    if (s.source === 'terminal' || routeOf.has(s.requestId)) continue;
    if (!(s.status in sectionOf) || !fresh(s.endedAt)) continue;
    add(
      sectionOf[s.status as Over],
      s.endedAt!,
      true,
      [P.job, brandName(brandOf(s)), `"${quote(s.title, L.title)}"`, islands([s.island])],
      s.report?.summary ?? s.summary,
    );
  }
  if (!found.some((f) => f.isNew)) return '';

  /* what it cost: sessions and conversations, per brand */
  const spent = new Map<string, { usd: number; open: boolean }>();
  const count = (brand: string | undefined, cost: number, open: boolean): void => {
    if (!cost && !open) return;
    const key = o.brands.some((b) => b.id === brand) ? brand! : '';
    const x = spent.get(key) ?? { usd: 0, open: false };
    spent.set(key, { usd: x.usd + cost, open: x.open || open });
  };
  for (const s of o.sessions) {
    if (s.source === 'terminal') continue;
    const t = windowTotals([s], { from, to }, to);
    count(brandOf(s), t.costUsd ?? 0, t.costUnknown > 0);
  }
  for (const c of o.chats) if (fresh(c.at)) count(c.brand, c.costUsd ?? 0, c.costUsd === undefined);
  const sum = (name: string, x: { usd: number; open: boolean }): string =>
    `- ${name}: ${x.open ? `${P.atLeast} ` : ''}${usd(x.usd)}`;
  const all = [...spent.values()];
  const costs = [...spent]
    .sort((a, b) => b[1].usd - a[1].usd)
    .slice(0, L.lines)
    .map(([id, x]) => sum(brandName(id || undefined), x));
  if (costs.length > 1)
    costs.push(
      sum(P.total, { usd: all.reduce((n, x) => n + x.usd, 0), open: all.some((x) => x.open) }),
    );

  const time = new Intl.DateTimeFormat('tr-TR', {
    timeZone: o.tz,
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const frame = (body: string): string => `<kayıt>\n${body}\n</kayıt>\n\n${P.task}`;
  const head = [P.data, P.period(time.format(from), time.format(to))].join('\n');
  const tail = costs.length ? `\n\n${P.sections.cost}:\n${costs.join('\n')}` : '';
  let room = L.input - frame(head + tail).length;
  let body = '';
  // the most urgent first: what does not fit is counted, not told
  for (const section of ['waiting', 'failed', 'done', 'stopped'] as const) {
    const list = found.filter((f) => f.section === section).sort((a, b) => b.at - a.at);
    if (!list.length) continue;
    let text = `\n\n${P.sections[section]} (${list.length}):`;
    let n = 0;
    for (const { text: line } of list.slice(0, L.lines)) {
      if (text.length + line.length + 60 > room) break;
      text += `\n${line}`;
      n++;
    }
    if (n < list.length) text += `\n${P.more(list.length - n)}`;
    if (text.length > room) break;
    body += text;
    room -= text.length;
  }
  return frame(head + body + tail);
}

/**
 * The one process: no tools, no MCP, no settings, one answer, nothing kept by Claude. Its directory is
 * the general agent's empty one. `CLAUDE_CODE_MAX_OUTPUT_TOKENS` bounds the one answer that
 * `--max-budget-usd` would still let finish.
 */
export function morningSpawn(o: {
  /** The private home. */
  home: string;
  session: string;
  capUsd: number;
  disk: Pick<ChatDisk, 'real' | 'links'>;
}): ChatSpawn {
  const cwd = join(o.disk.real(o.home), 'general');
  if (o.disk.real(cwd) !== cwd || o.disk.links(cwd).length) throw new Error(CHAT.why.place);
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--session-id',
    o.session,
    '--no-session-persistence',
    '--model',
    MORNING.model,
    '--effort',
    'low',
    '--max-turns',
    '1',
    '--max-budget-usd',
    String(o.capUsd),
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    // empty = none at all
    '--tools',
    '',
    '--disallowedTools',
    'mcp__*,Read,Glob,Grep,Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,Agent,Task,Skill',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-chrome',
    '--restricted',
    '--system-prompt',
    P.system,
    '--settings',
    JSON.stringify({
      autoMemoryEnabled: false,
      disableAllHooks: true,
      disableSkillShellExecution: true,
      permissions: { blockReadsOutsideWorkingDirectories: true },
    }),
  ];
  const env = {
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(MORNING.outputTokens),
    // it would win over `--effort`
    CLAUDE_CODE_EFFORT_LEVEL: undefined,
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: undefined,
    CLAUDE_CODE_ENTRYPOINT: undefined,
  };
  return { cwd, args, env, open: [], closed: [] };
}
