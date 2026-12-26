import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CHAT, CHAT_PROMPT } from '../src/content/chat.ts';
import type { FleetBrand, FleetProject } from '../src/fleet/protocol.ts';
import { chatDisk } from './chat.ts';
import { readAnswer } from './chat-answer.ts';
import { chatSpawn, SECRET_FILES, type ChatSpawn } from './chat-spawn.ts';
import { within } from './private.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-chat-spawn-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
let root = '';
let home = '';
let projects: FleetProject[] = [];
let brands: FleetBrand[] = [];
const at = (...p: string[]): string => join(root, ...p);
const project = (id: string, dir = at('work', id)): FleetProject => ({
  id,
  name: `Proje ${id}`,
  dir,
  createdAt: 1,
});
const brand = (id: string, ...own: string[]): FleetBrand => ({
  id,
  name: `Marka ${id}`,
  projects: own,
  createdAt: 1,
});
beforeEach(() => {
  root = join(tmp, `t${n++}`);
  home = at('repo/fleet-private');
  for (const d of ['brands/kahve', 'brands/berber', 'brands/silinen', 'chats', 'general'])
    mkdirSync(join(home, d), { recursive: true });
  for (const d of ['work/kahve-site', 'work/berber-site', '.claude/projects'])
    mkdirSync(at(d), { recursive: true });
  writeFileSync(join(home, 'brands.json'), '{}');
  projects = [project('kahve-site'), project('berber-site'), project('sahipsiz')];
  brands = [brand('kahve', 'kahve-site'), brand('berber', 'berber-site')];
});

const plan = (id?: string, more: { resume?: boolean; home?: string } = {}): ChatSpawn =>
  chatSpawn({
    home: more.home ?? home,
    claudeDir: at('.claude'),
    brand: id,
    brands,
    projects,
    session: 'S',
    resume: more.resume ?? false,
    disk: chatDisk,
  });
const flag = (p: ChatSpawn, name: string): string | undefined =>
  p.args.includes(name) ? p.args[p.args.indexOf(name) + 1] : undefined;
const settings = (p: ChatSpawn) =>
  JSON.parse(flag(p, '--settings')!) as Record<string, unknown> & {
    permissions: { blockReadsOutsideWorkingDirectories: boolean; deny: string[] };
  };
/** The directories the flags open, resolved again here. */
const dirs = (p: ChatSpawn): string[] =>
  [p.cwd, ...p.args.flatMap((a, i) => (p.args[i - 1] === '--add-dir' ? [a] : []))].map((d) =>
    chatDisk.isDir(d) ? realpathSync.native(d) : d,
  );
const reads = (p: ChatSpawn, file: string): boolean => dirs(p).some((d) => within(d, file));
const denied = (p: ChatSpawn, file: string): boolean =>
  settings(p).permissions.deny.some((r) => {
    const path = /^Read\(\/(.*?)(?:\/\*\*)?\)$/.exec(r)![1];
    return within(path, file);
  });

describe('flags of a chat turn (TASK-739)', () => {
  it('says everything on every turn: a resumed one differs in the session flag only', () => {
    for (const id of [undefined, 'kahve']) {
      const [first, again] = [plan(id), plan(id, { resume: true })];
      expect(flag(first, '--session-id')).toBe('S');
      expect(flag(again, '--resume')).toBe('S');
      expect(again.args.map((a) => (a === '--resume' ? '--session-id' : a))).toEqual(first.args);
      expect({ ...again, args: [] }).toEqual({ ...first, args: [] });
    }
  });

  it('reads only: no other tool, no MCP, no skill, nobody to ask', () => {
    const p = plan('kahve');
    expect(flag(p, '--tools')).toBe('Read,Glob,Grep');
    expect(flag(p, '--disallowedTools')).toContain('mcp__*');
    expect(flag(p, '--permission-mode')).toBe('dontAsk');
    expect(flag(p, '--setting-sources')).toBe('');
    for (const f of ['--strict-mcp-config', '--disable-slash-commands'])
      expect(p.args).toContain(f);
    for (const a of ['--allowedTools', '--dangerously-skip-permissions'])
      expect(p.args).not.toContain(a);
    expect(settings(p)).toMatchObject({
      autoMemoryEnabled: false,
      disableAllHooks: true,
      permissions: { blockReadsOutsideWorkingDirectories: true },
    });
    expect(p.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS).toBe('1');
    expect(flag(p, '--max-budget-usd')).toBe(String(CHAT.limits.budgetUsd));
  });

  it('files that hold secrets are denied in every directory it opens', () => {
    const { deny } = settings(plan('kahve')).permissions;
    for (const f of SECRET_FILES) expect(deny).toContain(`Read(/${at('work/kahve-site')}/**/${f})`);
    expect(SECRET_FILES).toEqual(expect.arrayContaining(['.env', '.env.*', '*.pem', '*.key']));
  });

  it('a brand agent: its own directory and projects, nothing of another brand', () => {
    const p = plan('kahve');
    expect(dirs(p)).toEqual([join(home, 'brands/kahve'), at('work/kahve-site')]);
    const others = [
      join(home, 'brands/berber/BRAND.md'),
      join(home, 'brands/silinen/BRAND.md'),
      join(home, 'chats/x.json'),
      join(home, 'brands.json'),
      join(home, 'projects.json'),
      at('.claude/projects/x/y.jsonl'),
      at('work/berber-site/index.html'),
    ];
    for (const f of others) expect([f, reads(p, f), denied(p, f)]).toEqual([f, false, true]);
    expect(denied(p, join(home, 'brands/kahve/BRAND.md'))).toBe(false);
    expect(denied(p, at('work/kahve-site/index.html'))).toBe(false);
    // the whole argv says nothing about a project that belongs to nobody
    expect(p.args.join(' ')).not.toContain('sahipsiz');
  });

  it('the general agent: the registered brands’ own directories, no project, no conversation', () => {
    const p = plan();
    expect(dirs(p)).toEqual(['general', 'brands/kahve', 'brands/berber'].map((d) => join(home, d)));
    for (const f of ['chats/x.json', 'brands.json', 'projects.json', 'brands/silinen/BRAND.md'])
      expect([f, reads(p, join(home, f)), denied(p, join(home, f))]).toEqual([f, false, true]);
    expect(denied(p, join(home, 'brands/berber/BRAND.md'))).toBe(false);
    expect(reads(p, at('work/kahve-site/x'))).toBe(false);
  });

  it('names no brand or card in the system prompt', () => {
    expect(flag(plan('kahve'), '--append-system-prompt')).toBe(CHAT_PROMPT.system);
  });
});

describe('directories that would open more (TASK-739)', () => {
  const closed = (p: ChatSpawn) => p.closed.map((c) => c.why);

  it('a project that contains the private home, lies in it, or holds the transcripts is refused', () => {
    symlinkSync(at('repo'), at('work/link-up'));
    symlinkSync(join(home, 'chats'), at('work/link-in'));
    symlinkSync(at('.claude/projects'), at('work/link-claude'));
    const bad = [at('repo'), root, '/', home, join(home, 'chats'), at('.claude')].concat(
      ['link-up', 'link-in', 'link-claude'].map((l) => at('work', l)),
    );
    for (const dir of bad) {
      projects[0] = project('kahve-site', dir);
      const p = plan('kahve');
      expect([dir, closed(p), dirs(p)]).toEqual([dir, ['private'], [join(home, 'brands/kahve')]]);
    }
  });

  it('the home itself reached through a link is the same home', () => {
    symlinkSync(home, at('alias'));
    projects[0] = project('kahve-site', at('repo'));
    const p = plan('kahve', { home: at('alias') });
    expect(p.cwd).toBe(join(home, 'brands/kahve'));
    expect(closed(p)).toEqual(['private']);
  });

  it('a project that is or contains one of another brand is refused, through a link too', () => {
    symlinkSync(at('work/berber-site'), at('work/link-berber'));
    for (const dir of [at('work'), at('work/berber-site'), at('work/link-berber')]) {
      projects[0] = project('kahve-site', dir);
      expect([dir, closed(plan('kahve'))]).toEqual([dir, ['brand']]);
    }
    // the inner one is its own: only the outer brand would see too much
    mkdirSync(at('work/berber-site/kahve'));
    projects[0] = project('kahve-site', at('work/berber-site/kahve'));
    const inner = plan('kahve');
    expect(inner.closed).toEqual([]);
    expect(denied(inner, at('work/berber-site/kahve/x'))).toBe(false);
    expect(closed(plan('berber'))).toEqual(['brand']);
  });

  it('a project is opened by its resolved path, a missing one not at all', () => {
    symlinkSync(at('work/kahve-site'), at('work/link-own'));
    projects[0] = project('kahve-site', at('work/link-own'));
    expect(dirs(plan('kahve'))[1]).toBe(at('work/kahve-site'));
    expect(plan('kahve').args).not.toContain(at('work/link-own'));
    projects[0] = project('kahve-site', at('work/yok'));
    expect(closed(plan('kahve'))).toEqual(['missing']);
  });

  it('a link that leads out of a brand’s directory stops its agent; the general one leaves it out', () => {
    for (const target of [join(home, 'brands/berber'), join(home, 'chats'), at('yok')]) {
      const link = join(home, 'brands/kahve/link');
      symlinkSync(target, link);
      expect(() => plan('kahve')).toThrow(CHAT.why.place);
      expect(plan().open.map((d) => d.name)).toEqual(['Marka berber']);
      unlinkSync(link);
    }
    writeFileSync(join(home, 'brands/kahve/BRAND.md'), 'x');
    symlinkSync('BRAND.md', join(home, 'brands/kahve/kısa'));
    expect(plan('kahve').cwd).toBe(join(home, 'brands/kahve'));
  });

  it('a brand directory that is a link itself, a bad id and an unknown brand are refused', () => {
    symlinkSync(join(home, 'brands/berber'), join(home, 'brands/sahte'));
    brands.push(brand('sahte'), brand('../chats'));
    expect(() => plan('sahte')).toThrow(CHAT.why.place);
    expect(() => plan('../chats')).toThrow(CHAT.why.place);
    expect(() => plan('silinen')).toThrow(CHAT.why.brand);
    expect(plan().open.map((d) => d.name)).toEqual(['Marka kahve', 'Marka berber']);
  });
});

describe('the structured answer (TASK-739)', () => {
  const route = { title: 'Kampanya', steps: [{ island: 'research', task: 'Bak' }] };
  const question = { text: 'Hangisi?', options: ['A', 'B'] };

  it('takes a reply, a question and a route', () => {
    const all = { reply: 'Tamam', question, route };
    expect(readAnswer(all, '')).toEqual(all);
    expect(readAnswer({ reply: 'Tamam' }, 'başka')).toEqual({ reply: 'Tamam' });
  });

  it('one thing wrong: plain text with a mark, never a route or a question', () => {
    const step = route.steps[0];
    const bad: unknown[] = [
      { reply: 'Tamam', route: { ...route, steps: [] } },
      { reply: 'Tamam', route: { ...route, steps: Array(CHAT.limits.routeSteps + 1).fill(step) } },
      { reply: 'Tamam', route: { ...route, steps: [{ ...step, island: 'atlantis' }] } },
      { reply: 'Tamam', route: { ...route, steps: [{ ...step, tools: ['Bash'] }] } },
      { reply: 'Tamam', route: { ...route, steps: [{ ...step, task: ' ' }] } },
      { reply: 'Tamam', route: { steps: [step] } },
      { reply: 'Tamam', route: null },
      { reply: 'Tamam', route, question: { text: 1 } },
      { reply: 'Tamam', route, question: { ...question, options: Array(20).fill('x') } },
      { reply: 'Tamam', route, approved: true },
    ];
    for (const v of bad) expect(readAnswer(v, 'düz')).toEqual({ reply: 'Tamam', plain: true });
    for (const v of [
      undefined,
      null,
      'x',
      [],
      { route },
      { reply: '', route },
      { reply: 5, route },
    ])
      expect(readAnswer(v, 'düz')).toEqual({ reply: 'düz', plain: true });
    const long = readAnswer({ reply: 'x'.repeat(CHAT.limits.reply + 1), route }, '');
    expect([long.reply.length, long.plain, long.route]).toEqual([
      CHAT.limits.reply,
      true,
      undefined,
    ]);
  });
});
