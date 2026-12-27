import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { WEB } from '../src/content/web.ts';
import type { IslandManifest } from './config.ts';
import {
  cleanEvent,
  isInside,
  leaks,
  noteOk,
  openedIn,
  publicHost,
  readTerms,
  refusal,
  type Guard,
} from './web-guard.ts';
import { webSpawn } from './web-spawn.ts';

const R = WEB.refuse;
const TERMS = {
  names: ['ornek-kahve', 'Örnek Kahve', 'Çay', 'zeynep'],
  paths: ['/srv/isler/deneme-berber', 'isler/deneme-berber'],
};

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mar-web-guard-')));
const own = join(dir, 'research');
const docs = join(dir, 'mar-docs');
mkdirSync(join(own, 'reports'), { recursive: true });
mkdirSync(docs);
writeFileSync(join(dir, 'outside.md'), 'x');
symlinkSync(join(dir, 'outside.md'), join(own, 'link.md'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const NOTE = `${WEB.note.head}\n\n${WEB.note.sources}\n- [a](https://example.com/a)\n\nMetin`;
function guard(more: Partial<Guard> = {}): Guard {
  const n = { search: 0, fetch: 0 };
  return {
    terms: () => TERMS,
    dirs: [own, docs],
    hidden: [join(docs, 'taslak.md')],
    note: join(own, 'reports/web-1.md'),
    count: (kind) => ++n[kind],
    lookup: () => Promise.resolve(['93.184.215.14']),
    ...more,
  };
}
const fetching = (url: unknown, g = guard()): Promise<string | undefined> =>
  refusal('WebFetch', { url, prompt: 'özetle' }, g);
const searching = (query: string, g = guard()): Promise<string | undefined> =>
  refusal('WebSearch', { query }, g);

describe('what may leave the machine', () => {
  it.each([
    'Örnek Kahve rakipleri',
    'ORNEK KAHVE',
    'örnek-kahve.com yorum',
    'https://a.example/?d=%C3%96rnek%20Kahve',
    'https://a.example/?d=%25C3%2596rnek%2520Kahve',
    // Turkish in one byte per letter, as old sites want it; and a stray byte behind a coded name
    'https://a.example/?d=%D6rnek+Kahve',
    'https://a.example/?d=%6F%72%6E%65%6B%6B%61%68%76%65%FF',
    'https://ornekkahve.a.example/',
    'ör\u200bnek kah\u00advesi',
    'O\u0308rnek Kahve',
    'en iyi çay markası',
    '/srv/isler/deneme-berber/plan.md',
    'https://a.example/isler/deneme-berber',
    '/Users/zeynep/x',
    'biri@example.com kimdir',
  ])('a registered name, a path or a person: %s', (text) => {
    expect(leaks(text, TERMS)).toBe(R.name);
  });
  it.each(['kahve dükkanı menü tasarımı', 'çaycı', 'berber randevu', 'örnek menü'])(
    'ordinary words pass: %s',
    (text) => {
      expect(leaks(text, TERMS)).toBeUndefined();
    },
  );
  it('names in another alphabet, in the host and in the domain filter of a search', async () => {
    const g = guard({ terms: () => ({ names: ['örnekçi'], paths: [] }) });
    expect(await fetching(new URL('https://örnekçi.example/').href, g)).toBe(R.name);
    const query = { query: 'menü', allowed_domains: ['ornekci.example'] };
    expect(await refusal('WebSearch', query, g)).toBe(R.name);
  });
  it('a list that cannot be read lets nothing out', () => {
    const home = join(dir, 'home');
    mkdirSync(home);
    expect(readTerms(home, 'zeynep')).toEqual({ names: ['zeynep'], paths: [] });
    writeFileSync(join(home, 'brands.json'), '{');
    expect(() => readTerms(home, 'zeynep')).toThrow();
  });
});

describe('a key or a password does not leave the machine', () => {
  // put together here: a literal that looks like a key would alarm every scanner
  const low = 'abcdefgh1234';
  const mixed = 'aB3dE5fG7hJ9'.repeat(4);
  const word = ['par', 'ola'].join('');
  const FAMILIES: Record<string, string> = {
    anthropic: ['sk', 'ant', 'x'.repeat(40)].join('-'),
    openai: ['sk', 'proj', mixed].join('-'),
    'stripe secret': ['sk', 'live', mixed].join('_'),
    'stripe public': ['pk', 'test', mixed].join('_'),
    'stripe restricted': ['rk', 'live', mixed].join('_'),
    ...Object.fromEntries(
      ['ghp', 'gho', 'ghs', 'ghu', 'ghr'].map((t) => [`github ${t}`, [t, mixed].join('_')]),
    ),
    'github fine-grained': ['github', 'pat', mixed].join('_'),
    gitlab: ['glpat', low].join('-'),
    'slack bot': ['xoxb', '1234567890', low].join('-'),
    npm: ['npm', mixed].join('_'),
    supabase: ['sbp', low].join('_'),
    'supabase secret': ['sb', 'secret', low].join('_'),
    webhook: ['whsec', low].join('_'),
    docker: ['dckr', 'pat', low].join('_'),
    'hugging face': ['hf', low].join('_'),
    resend: ['re', low].join('_'),
    sendgrid: ['SG', low, low].join('.'),
    aws: ['AK', 'IA', 'ABCDEFGH12345678'].join(''),
    'aws temporary': ['AS', 'IA', 'ABCDEFGH12345678'].join(''),
    google: ['AI', 'za', mixed.slice(0, 35)].join(''),
    jwt: [['ey', 'J', low].join(''), ['ey', 'J', low].join(''), low].join('.'),
    'private key': ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '),
    'credentials in an address': ['postgres://user', 'gizli@db.example/x'].join(':'),
    'bearer header': ['Bearer', low].join(' '),
    'api key': ['api', 'key'].join(' ') + `: ${low}`,
    'password with a colon': `${word}: ${low}`,
    'password in a sentence': `wifi ${word}sı kahve2026`,
    hex: '0123456789abcdef'.repeat(2),
    random: mixed.slice(0, 32),
  };
  /** Every byte as `%XX`. */
  const coded = (t: string): string =>
    [...Buffer.from(t)].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
  const page = 'https://a.example/ara';

  it.each(Object.keys(FAMILIES))('%s', async (family) => {
    const key = FAMILIES[family];
    const inUrl = {
      'as a value': `${page}?d=${encodeURIComponent(key)}`,
      // a space is a plus there
      'as a form sends it': `${page}?${new URLSearchParams({ d: key, s: '2' }).toString()}`,
      'every byte coded': `${page}?d=${coded(key)}`,
      'coded twice': `${page}?d=${encodeURIComponent(coded(key))}`,
      'in the path': `${page}/${encodeURIComponent(key)}/x`,
      'in the fragment': `${page}#${encodeURIComponent(key)}`,
    };
    const inQuery = { alone: key, 'in a sentence': `menü ${key} nedir`, coded: coded(key) };
    for (const [how, url] of Object.entries(inUrl)) {
      expect(leaks(url, TERMS), how).toBe(R.key);
      expect(await fetching(url), how).toBe(R.key);
    }
    for (const [how, query] of Object.entries(inQuery)) {
      expect(leaks(query, TERMS), how).toBe(R.key);
      expect(await searching(query), how).toBe(R.key);
    }
    // the reason goes into the run and its log
    expect(R.key).not.toContain(key);
  });

  it.each([
    'anahtar kelime araştırması kahve dükkanı',
    'şifre yöneticisi önerileri',
    'api key nedir',
    'token cost karşılaştırması',
    'bearer token nasıl çalışır',
    'secret menu ideas',
    'sk-learn örnekleri',
    'react-three-fiber performans ipuçları',
    '2026-11-03 kahve fuarı',
    '#6B4A2F ile uyumlu renkler',
    'npm install prettier',
  ])('ordinary words pass: %s', async (text) => {
    for (const t of [text, coded(text), `${page}?${new URLSearchParams({ q: text }).toString()}`])
      expect(leaks(t, TERMS), t).toBeUndefined();
    expect(await searching(text)).toBeUndefined();
    expect(await fetching(`${page}?q=${encodeURIComponent(text)}`)).toBeUndefined();
  });
});

describe('addresses', () => {
  it.each([
    'http://localhost:5174/api/projects',
    'http://localhost/',
    'http://localhost./',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://192.168.1.1/',
    'http://8.8.8.8/',
    'http://router.local/',
    'http://wiki/',
    'https://a.example:5174/',
    'file:///etc/hosts',
    'ftp://a.example/',
    'a.example',
  ])('not a public page: %s', async (url) => {
    expect(publicHost(url)).toBeUndefined();
    expect(await fetching(url)).toBe(R.address);
  });
  it('a public name that leads inside, or nowhere, is refused', async () => {
    const at = (ips: string[]): Guard => guard({ lookup: () => Promise.resolve(ips) });
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '169.254.169.254',
      '::1',
      'fe80::1',
      '::ffff:10.0.0.1',
    ])
      expect(await fetching('https://a.example/', at(['1.1.1.1', ip])), ip).toBe(R.inside);
    expect(isInside('1.1.1.1')).toBe(false);
    expect(await fetching('https://a.example/', at([]))).toBe(R.inside);
    const dead = guard({ lookup: () => Promise.reject(new Error('x')) });
    expect(await fetching('https://a.example/', dead)).toBe(R.inside);
    expect(await fetching('https://a.example/yol?s=2')).toBeUndefined();
  });
  it('length and number of calls; a refused one does not count', async () => {
    const g = guard();
    expect(await fetching(`https://a.example/${'a-'.repeat(WEB.limits.urlChars)}`, g)).toBe(R.long);
    expect(await searching('a '.repeat(WEB.limits.queryChars), g)).toBe(R.long);
    expect(await fetching('http://localhost/', g)).toBe(R.address);
    for (let i = 0; i < WEB.limits.fetches; i++)
      expect(await fetching('https://a.example/', g)).toBeUndefined();
    expect(await fetching('https://a.example/', g)).toBe(R.fetches);
    for (let i = 0; i < WEB.limits.searches; i++)
      expect(await searching('menü', g)).toBeUndefined();
    expect(await searching('menü', g)).toBe(R.searches);
  });
});

describe('the other tools', () => {
  it('reads its own directories only, and nothing unpublished', async () => {
    const g = guard();
    const read = (file_path: string): Promise<string | undefined> =>
      refusal('Read', { file_path }, g);
    expect(await read(join(own, 'CLAUDE.md'))).toBeUndefined();
    expect(await read(join(docs, 'a.md'))).toBeUndefined();
    for (const p of [
      join(dir, 'outside.md'),
      `${own}/../outside.md`,
      join(own, 'link.md'),
      join(docs, 'taslak.md'),
      `${own}-x/a`,
    ])
      expect(await read(p), p).toBe(R.path);
    expect(await refusal('Read', {}, g)).toBe(R.path);
    expect(await refusal('Glob', { pattern: '**/*.md' }, g)).toBeUndefined();
    for (const pattern of ['/**', '../**', 'a/../../b', '~/x', '{a,../b}'])
      expect(await refusal('Glob', { pattern }, g), pattern).toBe(R.path);
    expect(await refusal('Grep', { pattern: 'x', path: dir }, g)).toBe(R.path);
    expect(await refusal('Grep', { pattern: 'x', glob: '../*' }, g)).toBe(R.path);
    expect(await refusal('Grep', { pattern: '../x', path: docs }, g)).toBeUndefined();
  });
  it('writes its note only, and only with its origin on top', async () => {
    const g = guard();
    const write = (file_path: string, content = NOTE): Promise<string | undefined> =>
      refusal('Write', { file_path, content }, g);
    expect(await write(g.note)).toBeUndefined();
    expect(await write(join(own, 'reports/2026-01-01.md'))).toBe(R.write);
    expect(await write(join(own, 'CLAUDE.md'))).toBe(R.write);
    expect(await write(g.note, '# Not')).toBe(R.note);
    expect(noteOk(NOTE)).toBe(true);
    expect(noteOk(NOTE.replace('https://example.com/a', 'a'))).toBe(false);
    expect(noteOk(`# Not\n${NOTE}`)).toBe(false);
  });
  it('every other tool is refused', async () => {
    for (const t of ['Bash', 'Edit', 'NotebookEdit', 'Agent', 'mcp__x__y', 'Artifact', undefined])
      expect(await refusal(t, {}, guard())).toBe(R.tool);
    expect(await refusal('WebFetch', 'x', guard())).toBe(R.broken);
    expect(await fetching(5)).toBe(R.broken);
  });
});

describe('the log', () => {
  const use = (name: string, input: object): object => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: '1', name, input }] },
  });
  it('a refused search or address is not in it, wherever the event has it', () => {
    const bad = { url: 'https://a.example/?d=ornek-kahve' };
    for (const e of [
      use('WebFetch', bad),
      use('WebSearch', { query: 'Örnek Kahve' }),
      { type: 'result', permission_denials: [{ tool_name: 'WebFetch', tool_input: bad }] },
    ]) {
      const out = JSON.stringify(cleanEvent(e, () => TERMS));
      expect(out).not.toMatch(/kahve/i);
      expect(out).toContain(WEB.hidden);
    }
    const fine = use('WebFetch', { url: 'https://a.example/' });
    expect(cleanEvent(fine, () => TERMS)).toBe(fine);
    const unreadable = (): never => {
      throw new Error('x');
    };
    expect(JSON.stringify(cleanEvent(fine, unreadable))).toContain(WEB.hidden);
  });
  it('an address counts as opened once its answer came', () => {
    const asked = new Map<string, string>();
    const answer = (is_error: boolean): object => ({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: '1', is_error }] },
    });
    expect(openedIn(use('WebFetch', { url: 'https://a.example/' }), asked)).toEqual([]);
    expect(openedIn(answer(true), asked)).toEqual([]);
    openedIn(use('WebFetch', { url: 'https://b.example/' }), asked);
    expect(openedIn(answer(false), asked)).toEqual(['https://b.example/']);
    expect(openedIn(answer(false), asked)).toEqual([]);
  });
});

describe('the hook, started the way the settings say', () => {
  const home = join(dir, 'private');
  mkdirSync(home);
  const brands = [{ id: 'ornek-kahve', name: 'Örnek Kahve', projects: [] }];
  writeFileSync(join(home, 'brands.json'), JSON.stringify({ brands }));
  const sp = webSpawn({
    root: dir,
    manifest: {
      theme: 'research',
      name: 'Araştırma',
      role: 'Araştırır.',
      model: 'sonnet',
      maxTurns: 5,
    } as IslandManifest,
    home,
    session: 'abcdef01-x',
    online: true,
    hidden: [],
  });
  const settings = JSON.parse(sp.args[sp.args.indexOf('--settings') + 1]) as {
    hooks: { PreToolUse: { hooks: { command: string; args: string[] }[] }[] };
  };
  const hook = settings.hooks.PreToolUse[0].hooks[0];
  const calls = join(dir, 'calls');
  const run = (
    input: string,
    env: Record<string, string | undefined> = {},
  ): SpawnSyncReturns<string> =>
    spawnSync(hook.command, hook.args, {
      input,
      encoding: 'utf8',
      cwd: own,
      env: { ...process.env, ...sp.env, FLEET_WEB_CALLS: calls, ...env },
    });
  const search = (query: string): string =>
    JSON.stringify({ tool_name: 'WebSearch', tool_input: { query } });

  it('says nothing for a call that is fine, counts it, and refuses with a decision', () => {
    const ok = run(search('menü tasarımı'));
    expect([ok.status, ok.stdout, ok.stderr]).toEqual([0, '', '']);
    expect(readFileSync(calls, 'utf8').trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(run(search('Örnek Kahve menü')).stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: R.name,
      },
    });
    writeFileSync(calls, 'search x\n'.repeat(WEB.limits.searches));
    expect(run(search('menü')).stdout).toContain(R.searches);
  }, 30_000);
  it('anything unexpected blocks (exit 2) and quotes nothing', () => {
    const cases: [string, Record<string, string | undefined>][] = [
      ['{', {}],
      [search('menü'), { FLEET_WEB_GUARD: undefined }],
      [search('menü'), { FLEET_WEB_CALLS: undefined }],
      [search('menü'), { FLEET_WEB_CALLS: join(dir, 'yok/calls') }],
    ];
    for (const [input, env] of cases) {
      const p = run(input, env);
      expect([p.status, p.stdout, p.stderr]).toEqual([2, '', R.broken]);
    }
    writeFileSync(join(home, 'brands.json'), 'Örnek {');
    expect(run(search('menü')).stderr).toBe(R.broken);
  }, 30_000);
});
