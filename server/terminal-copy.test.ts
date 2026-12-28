import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONTINUE as C } from '../src/content/continue.ts';
import { TERMINAL } from '../src/content/terminal.ts';
import { parseConfig, parseManifest } from './config.ts';
import { claudeArgs } from './resume.ts';
import { PROMPT_KEEP } from '../src/fleet/protocol.ts';
import { copyPlace, copyPrompt, copySpawn, keptAnswer } from './terminal-copy.ts';
import { askOfState, newAskState, reduceAskLine, scrubText } from './transcript.ts';

const say = (id: string, ...content: object[]): string =>
  JSON.stringify({ type: 'assistant', message: { id, content } });
const text = (t: string): object => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): object => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const user = (content: unknown, more: object = {}): string =>
  JSON.stringify({ type: 'user', message: { content }, ...more });
const answer = (id: string): string => user([{ type: 'tool_result', tool_use_id: id }]);
const ask = (...lines: string[]) => {
  const st = newAskState();
  for (const l of lines) reduceAskLine(st, l);
  return askOfState(st, ['ornekisim'], '/srv/demo/blog');
};
const question = (over: object = {}): object => ({
  question: 'Hangi renk?',
  header: 'Renk',
  options: [{ label: 'Mavi', description: 'Sakin' }, { label: 'Sarı' }],
  multiSelect: false,
  ...over,
});

describe('what a job asks', () => {
  it('the open question with its options, and nothing else of the call', () => {
    const r = ask(
      user('başla'),
      say('m1', text('Bakıyorum'), use('q', 'AskUserQuestion', { questions: [question()] })),
    );
    expect(r).toEqual({
      stamp: r.stamp,
      kind: 'question',
      questions: [
        { text: 'Hangi renk?', options: [{ label: 'Mavi', about: 'Sakin' }, { label: 'Sarı' }] },
      ],
    });
    expect(
      ask(say('m', use('q', 'AskUserQuestion', { questions: [question({ multiSelect: true })] }))),
    ).toMatchObject({ questions: [{ many: true }] });
  });
  it('a plan, without the path of its file', () => {
    const r = ask(
      say('m1', use('p', 'ExitPlanMode', { plan: '# Plan\n1. Yaz', planFilePath: 'x' })),
    );
    expect(r).toEqual({ stamp: r.stamp, kind: 'plan', text: '# Plan\n1. Yaz' });
    expect(ask(say('m1', use('p', 'ExitPlanMode', {})))).not.toHaveProperty('text');
  });
  it('once it is answered, the last text of the main thread', () => {
    const open = say('m1', use('q', 'AskUserQuestion', { questions: [question()] }));
    const r = ask(
      open,
      answer('q'),
      say('m2', text('Bitti.')),
      say('m2', text('Devam edeyim mi?')),
      JSON.stringify({ ...JSON.parse(say('m3', text('yan iş'))), isSidechain: true }),
      '{broken',
    );
    expect(r).toMatchObject({ kind: 'said', text: 'Bitti.\n\nDevam edeyim mi?' });
    expect(ask(open, answer('other')).kind).toBe('question');
    expect(ask(open, user('[Request interrupted by user]')).kind).toBe('said');
    expect(ask(say('m2', text('eski')), user('yeni istek'))).not.toHaveProperty('text');
  });
  it('the stamp changes with what it asks, also where that is not shown', () => {
    const at = (q: string): string =>
      ask(say('m', use('q', 'AskUserQuestion', { questions: [question({ question: q })] }))).stamp;
    expect(at('a')).toBe(at('a'));
    expect(at('password: bir')).not.toBe(at('password: iki'));
  });
  it('bad shapes give an empty question, not an error', () => {
    for (const input of [null, 7, { questions: 'x' }, { questions: [null, 3] }])
      expect(ask(say('m', use('q', 'AskUserQuestion', input)))).toMatchObject({ questions: [] });
  });
  it('caps the numbers and leaves out an option it cannot show', () => {
    const many = Array.from({ length: 9 }, () => question());
    const r = ask(say('m', use('q', 'AskUserQuestion', { questions: many })));
    expect(r.questions).toHaveLength(TERMINAL.ask.questions);
    expect(r.cut).toBe(true);
    const h = ask(
      say(
        'm',
        use('q', 'AskUserQuestion', {
          questions: [question({ options: [{ label: 'password: x9' }, { label: 'Hayır' }] })],
        }),
      ),
    );
    expect(h).toMatchObject({ hidden: true, questions: [{ options: [{ label: 'Hayır' }] }] });
  });
});

describe('scrubText', () => {
  const of = (s: unknown) => scrubText(s, 400, ['ornekisim'], '/srv/demo/blog');
  it('drops the lines that look like a secret, a path or an address, and says so', () => {
    for (const bad of [
      'token: abc123',
      'sk-ant-abcdefghijklmnop0123',
      'kisi@example.org',
      '/Users/kisi/gizli.txt',
      'OrnekIsim yazdı',
      'password:\n\nhunter2hunter2',
      '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----',
    ])
      expect(of(`önce\n${bad}\nsonra`), bad).toEqual({
        text: 'önce\nsonra',
        hidden: true,
        cut: false,
      });
  });
  it('keeps plain text, dates and paths of the job itself', () => {
    const plain = '2026-12-28 günü src/a.ts değişti.\n\n- bir\n- iki';
    expect(of(plain)).toEqual({ text: plain, hidden: false, cut: false });
    expect(of('/srv/demo/blog/src/a.ts').text).toBe('src/a.ts');
  });
  it('takes control and direction characters out, and cuts', () => {
    expect(of('a\u202Eb\u0007c').text).toBe('a b c');
    const long = of('kelime '.repeat(200));
    expect(long.cut).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(400);
    expect(of(undefined).text).toBe('');
  });
});

describe('the copy', () => {
  let dir = '';
  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-copy-')));
    mkdirSync(join(dir, 'site/app/src'), { recursive: true });
    mkdirSync(join(dir, 'site-iki'));
    mkdirSync(join(dir, 'baska'));
    symlinkSync(join(dir, 'baska'), join(dir, 'site/disari'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const project = (id: string, at: string) => ({ id, name: id, dir: join(dir, at), createdAt: 0 });

  it('goes on in its own directory, inside the innermost registered project', () => {
    const all = [project('site', 'site'), project('app', 'site/app')];
    expect(copyPlace(join(dir, 'site/app/src'), all)).toMatchObject({
      dir: join(dir, 'site/app/src'),
      project: { id: 'app' },
    });
    expect(copyPlace(join(dir, 'site'), all)).toMatchObject({ project: { id: 'site' } });
    expect(copyPlace(join(dir, 'site-iki'), all)).toBe('project');
    expect(copyPlace(join(dir, 'site/disari'), all)).toBe('project');
    expect(copyPlace(join(dir, 'site/yok'), all)).toBe('gone');
    expect(copyPlace(join(dir, 'yok'), all)).toBe('project');
    expect(copyPlace(undefined, all)).toBe('project');
  });

  it('is started with the limits of its island and nothing of the terminal', () => {
    const root = resolve(import.meta.dirname, '..');
    const manifest = parseManifest(
      {
        name: 'Coding',
        role: 'writes the code',
        owner: 'hq',
        theme: 'coding',
        model: 'sonnet',
        maxTurns: 30,
        allowedTools: ['Read', 'Edit'],
        addDirs: ['src'],
      },
      'coding',
      parseConfig({}),
    );
    const sp = copySpawn(root, manifest, '/srv/private', '/srv/demo');
    expect(sp.cwd).toBe('/srv/demo');
    const args = claudeArgs({
      prompt: 'P',
      sessionId: 'NEW',
      copyOf: 'OLD',
      resume: false,
      islandArgs: sp.args,
    });
    const settings = args[args.indexOf('--settings') + 1]!;
    expect(args).toEqual([
      '-p',
      'P',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--resume',
      'OLD',
      '--fork-session',
      '--session-id',
      'NEW',
      '--permission-mode',
      'acceptEdits',
      '--permission-prompts',
      'none',
      '--allowedTools',
      'Read,Edit',
      '--max-turns',
      '30',
      '--model',
      'sonnet',
      '--settings',
      settings,
      '--setting-sources',
      'user',
      '--strict-mcp-config',
    ]);
    const { deny } = (JSON.parse(settings) as { permissions: { deny: string[] } }).permissions;
    expect(deny).toEqual(
      expect.arrayContaining([
        'Read(//srv/private/**)',
        'Bash(git push*)',
        'Bash(git commit*)',
        'Bash(rm -rf*)',
      ]),
    );
  });

  it('keeps the answer without the text of the questions', () => {
    const q = (text: string) => ({ text, options: [] });
    const ask = { stamp: '', kind: 'question' as const, questions: [q('Renk?'), q('Kaç\ntane?')] };
    expect(keptAnswer(ask, 'Renk? Mavi, Mor\nKaç\ntane? İki\nAcele yok')).toBe(
      'Mavi, Mor\nİki\nAcele yok',
    );
    expect(keptAnswer(ask, 'x'.repeat(5000))).toHaveLength(PROMPT_KEEP);
  });

  it('is told the question or plan again, then the answer', () => {
    const q = { stamp: '', kind: 'question' as const, questions: [{ text: 'Renk?', options: [] }] };
    expect(copyPrompt(q, 'Mavi')).toBe(
      [C.prompt.question, 'Renk?', C.prompt.answer, 'Mavi', C.prompt.rules].join('\n\n'),
    );
    expect(copyPrompt({ stamp: '', kind: 'plan', text: '1. Yaz' }, 'Olur')).toContain('1. Yaz');
    expect(copyPrompt({ stamp: '', kind: 'said', text: 'Bitti' }, 'Devam')).toBe(
      `Devam\n\n${C.prompt.rules}`,
    );
  });
});
