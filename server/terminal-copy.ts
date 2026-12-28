/**
 * A terminal job goes on in the panel (TASK-763): as a copy of its conversation (`--resume <id>
 * --fork-session`), a panel session with an id of its own. The terminal's conversation is only read.
 *
 * The session's id and directory come from the bridge's own scan; a page names a job of that list and
 * sends its answer. The copy gets its island's tools, limits and denials like any job of the panel, and
 * nothing that was allowed in the terminal: the project's own settings (`settings.local.json` holds the
 * "always allow" answers) and MCP servers are left out.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { CONTINUE as C } from '../src/content/continue.ts';
import { TERMINAL } from '../src/content/terminal.ts';
import {
  isLive,
  PROMPT_KEEP,
  type FleetEvent,
  type FleetIsland,
  type FleetProject,
  type FleetSession,
  type TerminalAsk,
  type TerminalWhy,
} from '../src/fleet/protocol.ts';
import { islandSpawn, type IslandManifest, type IslandSpawn } from './config.ts';
import { writableDir } from './projects.ts';
import type { OpenedJob, TerminalWatcher } from './terminal.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Presses remembered, so that a late second one finds the copy of the first. */
const PRESSES = 100;

const real = (dir: string): string | undefined => {
  try {
    return realpathSync(dir);
  } catch {
    return undefined;
  }
};
const inside = (dir: string, root: string): boolean =>
  dir === root || dir.startsWith(root.endsWith(sep) ? root : root + sep);

/** Where a job of this directory may go on: the directory itself, in the innermost project that holds it. */
export function copyPlace(
  cwd: string | undefined,
  projects: readonly FleetProject[],
): { dir: string; project: FleetProject } | 'project' | 'gone' {
  // links resolved: a link inside a project does not lead out of it
  const dir = cwd && real(cwd);
  if (!dir)
    return cwd && projects.some((p) => inside(cwd, p.dir) || inside(cwd, real(p.dir) ?? p.dir))
      ? 'gone'
      : 'project';
  const mine = projects
    .flatMap((project) => {
      const root = real(project.dir);
      return root && inside(dir, root) ? [{ dir, project, root }] : [];
    })
    .sort((a, b) => b.root.length - a.root.length)[0];
  if (!mine) return 'project';
  return writableDir(dir) ? { dir, project: mine.project } : 'gone';
}

/** The island's rules that do not hang on its own directory; the copy does not run there. */
function islandDenials(root: string, island: FleetIsland): string[] {
  const file = `${root}/fleet/islands/${island}/.claude/settings.json`;
  const deny = (JSON.parse(readFileSync(file, 'utf8')) as { permissions: { deny: string[] } })
    .permissions.deny;
  return deny.filter((r) => /^(Bash\(|Edit\(\*\*\/)/.test(r));
}

/** What every run of a copy is started with: the first one and those after it. */
export function copySpawn(
  root: string,
  manifest: IslandManifest,
  privateDir: string,
  dir: string,
): IslandSpawn {
  // its directory is the only one: the island's added ones belong to this repo
  const { args } = islandSpawn(root, { ...manifest, addDirs: [] }, privateDir);
  const at = args.indexOf('--settings') + 1;
  const settings = JSON.parse(args[at]!) as { permissions: { deny: string[] } };
  settings.permissions.deny.push(...islandDenials(root, manifest.theme));
  args[at] = JSON.stringify(settings);
  return {
    cwd: dir,
    args: [...args, '--setting-sources', 'user', '--strict-mcp-config'],
    writable: islandSpawn(root, manifest, privateDir).writable,
  };
}

/** The question again, as the page showed it, then the answer. */
export function copyPrompt(ask: NonNullable<OpenedJob['ask']>, answer: string): string {
  const P = C.prompt;
  const asked =
    ask.kind === 'question'
      ? (ask.questions ?? []).map((q) => q.text).filter(Boolean)
      : ask.kind === 'plan' && ask.text
        ? [ask.text]
        : [];
  return [
    ...(asked.length ? [ask.kind === 'plan' ? P.plan : P.question, ...asked, P.answer] : []),
    answer,
    P.rules,
  ].join('\n\n');
}

/** The answer as the copy's record keeps it: without the question's text, which stays off the disk. */
export function keptAnswer(ask: NonNullable<OpenedJob['ask']>, answer: string): string {
  let text = answer;
  for (const q of ask.questions ?? []) if (q.text) text = text.replaceAll(`${q.text} `, '');
  text = text.trim();
  return text.length <= PROMPT_KEEP ? text : `${text.slice(0, PROMPT_KEEP - 1)}…`;
}

/** What `startSession` needs of a copy. */
export interface CopyMark {
  id: string;
  title: string;
  dir: string;
  /** `keptAnswer`. */
  answer: string;
  /** Asked again when the process is about to start: throws when it must not. */
  check(): void;
}

export interface CopyDeps {
  terminal: Pick<TerminalWatcher, 'open'>;
  sessions(): readonly FleetSession[];
  projects(): readonly FleetProject[];
  start(
    cmd: { island: FleetIsland; prompt: string; project: string },
    copy: CopyMark,
  ): Promise<FleetSession>;
}

export interface TerminalCopies {
  command(v: Record<string, unknown>, c: { page: boolean; reply(ev: FleetEvent): void }): void;
  /** A reply to a session that is a copy: throws when it must not run now. Any other session passes. */
  again(s: FleetSession): void;
}

export function createTerminalCopies(d: CopyDeps): TerminalCopies {
  const presses = new Map<string, Promise<FleetSession>>();
  const live = (): FleetSession[] => d.sessions().filter((s) => s.from && isLive(s));

  const whyNot = (job: OpenedJob): TerminalWhy | undefined => {
    if (job.session.parentId) return 'subagent';
    if (job.busy) return 'working';
    const running = live();
    if (running.some((s) => s.from!.id === job.session.id)) return 'copied';
    const place = copyPlace(job.cwd, d.projects());
    if (typeof place === 'string') return place;
    return running.length >= TERMINAL.copies ? 'limit' : undefined;
  };
  const askOf = (job: OpenedJob): TerminalAsk => {
    const { id } = job.session;
    const why = whyNot(job);
    const copy = why === 'copied' && live().find((s) => s.from!.id === id)?.id;
    return {
      sessionId: id,
      ...(job.ask ?? { stamp: '', kind: 'none' }),
      ...(why ? { why } : {}),
      ...(copy ? { copy } : {}),
    };
  };

  /** Opens the job again and checks everything; throws the sentence the page shows. */
  function checked(id: string, stamp: string): { job: OpenedJob; dir: string; project: string } {
    const job = d.terminal.open(id);
    if (!job) throw new Error(C.refused.left);
    const why = whyNot(job);
    if (why) throw new Error(C.why[why]);
    if (!job.ask || job.ask.stamp !== stamp) throw new Error(C.refused.moved);
    const place = copyPlace(job.cwd, d.projects());
    if (typeof place === 'string') throw new Error(C.why[place]);
    return { job, dir: place.dir, project: place.project.id };
  }

  function begin(id: string, stamp: string, text: string): Promise<FleetSession> {
    const { job, dir, project } = checked(id, stamp);
    return d.start(
      { island: job.session.island, prompt: copyPrompt(job.ask!, text), project },
      {
        id,
        title: job.session.title,
        dir,
        answer: keptAnswer(job.ask!, text),
        check: () => void checked(id, stamp),
      },
    );
  }

  return {
    again(s) {
      if (!s.from) return;
      const running = live().filter((x) => x.id !== s.id);
      if (d.terminal.open(s.from.id)?.busy) throw new Error(C.why.working);
      if (running.some((x) => x.from!.id === s.from!.id)) throw new Error(C.why.copied);
      if (running.length >= TERMINAL.copies) throw new Error(C.why.limit);
    },
    command(v, c) {
      const id = typeof v.sessionId === 'string' ? v.sessionId : '';
      const no = (message: string): void =>
        c.reply({ type: 'error', message, command: 'terminal', ...(id ? { sessionId: id } : {}) });
      if (!c.page) return no(C.refused.page);
      const tell = (): void => {
        const job = d.terminal.open(id);
        if (job) c.reply({ type: 'terminal-ask', ask: askOf(job) });
        else no(C.refused.left);
      };
      if (v.op === 'ask') return tell();
      const { press, stamp, text } = v;
      if (v.op !== 'continue' || typeof press !== 'string' || !UUID.test(press))
        return no(C.refused.form);
      if (typeof stamp !== 'string' || typeof text !== 'string') return no(C.refused.form);
      const key = `${id} ${press}`;
      let run = presses.get(key);
      if (!run) {
        const answer = text.trim();
        if (!answer) return no(C.refused.text);
        if (answer.length > TERMINAL.ask.answer) return no(C.refused.long);
        run = (async () => begin(id, stamp, answer))();
        presses.set(key, run);
        if (presses.size > PRESSES) presses.delete(presses.keys().next().value as string);
        run.catch(() => presses.delete(key));
      }
      run.then(
        (s) => c.reply({ type: 'terminal-copy', press, id: s.id }),
        (e: Error) => {
          // first what it asks now, so that the reason stands beside it
          const job = d.terminal.open(id);
          if (job) c.reply({ type: 'terminal-ask', ask: askOf(job) });
          no(e.message);
        },
      );
    },
  };
}
