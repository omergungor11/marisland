import {
  existsSync,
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
import { BRAND, BRAND_MOCK } from '../src/content/brand.ts';
import { emptySections } from '../src/fleet/brand-file.ts';
import type { FleetBrand, FleetProject } from '../src/fleet/protocol.ts';
import {
  brandCard,
  brandDir,
  readBrandFile,
  renderBrand,
  setSection,
  writeBrandFile,
} from './brand-knowledge.ts';
import {
  LEARN_SCHEMA,
  checkedSource,
  learnArgs,
  learnDirs,
  learnEnv,
  learnPrompt,
  readAnswer,
  readFacts,
} from './brand-learn.ts';
import { chatEnabled } from './config.ts';
import { createPrivateHome, type PrivateHome } from './private.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mar-knowledge-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const fixture = (): PrivateHome => createPrivateHome(join(tmp, `h${n++}`));
const brand = (over: Partial<FleetBrand> = {}): FleetBrand => ({
  id: 'ornek-kahve',
  name: 'Örnek Kahve',
  projects: ['site'],
  createdAt: 1,
  ...over,
});
const text = renderBrand({ ...emptySections(), ...BRAND_MOCK.known }).ok!;

describe('BRAND.md in the private home (TASK-738)', () => {
  it('writes through the home, reads back, changes one section', () => {
    const home = fixture();
    expect(readBrandFile(home, 'ornek-kahve')).toMatchObject({ text: '', sections: { who: '' } });
    const before = home.state();
    writeBrandFile(home, 'ornek-kahve', text);
    // the bridge's own write does not end a running session
    expect(home.changed(before)).toBeUndefined();
    const f = readBrandFile(home, 'ornek-kahve');
    expect(f.sections).toMatchObject(BRAND_MOCK.known);
    writeBrandFile(home, 'ornek-kahve', setSection(f.text, 'history', 'Açıldı').ok!);
    const g = readBrandFile(home, 'ornek-kahve');
    expect(g.sections).toEqual({ ...f.sections, history: 'Açıldı' });
    expect(g.stamp).not.toBe(f.stamp);
  });

  it('a link, a foreign or an empty file is read-only and stays off the card', () => {
    const home = fixture();
    const dir = join(home.dir, 'brands/ornek-kahve');
    const file = join(dir, 'BRAND.md');
    mkdirSync(dir, { recursive: true });
    const outside = join(tmp, 'outside.md');
    writeFileSync(outside, text);
    symlinkSync(outside, file);
    expect(readBrandFile(home, 'ornek-kahve')).toMatchObject({ text: '', why: BRAND.why.link });
    expect(() => writeBrandFile(home, 'ornek-kahve', text)).toThrow();
    expect(brandCard(home, brand())).toContain(BRAND.card.unreadable);
    rmSync(file);
    for (const t of ['', 'elle yazılmış gizli not', 'x'.repeat(200_000)]) {
      writeFileSync(file, t);
      expect(readBrandFile(home, 'ornek-kahve').sections).toBeUndefined();
      expect(brandCard(home, brand())).not.toContain('gizli not');
    }
  });

  it('a brand directory that leads elsewhere is no brand directory', () => {
    const home = fixture();
    mkdirSync(join(home.dir, 'brands/deneme-berber'), { recursive: true });
    symlinkSync(join(home.dir, 'brands/deneme-berber'), join(home.dir, 'brands/ornek-kahve'));
    for (const id of ['ornek-kahve', '..', '../x', '', 'a/b', 'A'])
      expect(() => brandDir(home, id), id).toThrow(BRAND.why.path);
    expect(readBrandFile(home, 'ornek-kahve').why).toBe(BRAND.why.path);
    expect(brandCard(home, brand())).toContain(BRAND.card.unreadable);
    expect(brandDir(home, 'deneme-berber')).toBe(join(home.dir, 'brands/deneme-berber'));
  });

  it('the card is made from the file', () => {
    const home = fixture();
    expect(brandCard(home, brand())).toBe(`# Örnek Kahve\n${BRAND.card.none}\n`);
    writeBrandFile(home, 'ornek-kahve', text);
    expect(brandCard(home, brand())).toContain('Ayrıntı: brands/ornek-kahve/BRAND.md');
    expect(brandCard(home, brand())).toContain('Ses tonu:\n- Sıcak ve sade');
  });
});

describe('the learn run (TASK-738)', () => {
  const home = join(tmp, 'home');
  const site = join(tmp, 'site');
  mkdirSync(join(home, 'brands/ornek-kahve'), { recursive: true });
  mkdirSync(join(site, 'docs'), { recursive: true });
  writeFileSync(join(site, 'README.md'), 'x');
  writeFileSync(join(site, 'docs/a (1).md'), 'x');
  writeFileSync(join(tmp, 'secret.md'), 'x');
  symlinkSync(join(tmp, 'secret.md'), join(site, 'link.md'));
  symlinkSync(site, join(tmp, 'site-link'));
  const project = (dir: string, id = 'site'): FleetProject => ({ id, name: id, dir, createdAt: 1 });
  const claudeDir = join(tmp, 'user/.claude');
  mkdirSync(join(claudeDir, 'projects'), { recursive: true });
  const pick = (b: FleetBrand, projects: FleetProject[], brands = [b]) =>
    learnDirs({ brand: b, brands, projects, home, claudeDir });
  const dirs = pick(brand(), [project(join(tmp, 'site-link')), project(tmp, 'other')]);

  it('is off unless the switch says 1', () => {
    expect(chatEnabled({ FLEET_CHAT: '1' })).toBe(true);
    for (const v of [undefined, '', '0', 'true'])
      expect(chatEnabled({ FLEET_CHAT: v })).toBe(false);
  });

  it('gets the brand’s own projects, resolved; none that opens the private home', () => {
    expect(dirs).toEqual([{ id: 'site', dir: site }]);
    symlinkSync(home, join(tmp, 'home-link'));
    for (const d of [
      tmp,
      home,
      join(home, 'brands'),
      join(tmp, 'home-link'),
      '/',
      join(tmp, 'user'),
    ])
      expect(() => pick(brand(), [project(d)]), d).toThrow('özel verileri');
    expect(() => pick(brand(), [project(join(claudeDir, 'projects'))])).toThrow('özel verileri');
    expect(() => pick(brand(), [project(join(tmp, 'yok'))])).toThrow('dizini yok');
    expect(() => pick(brand({ projects: [] }), [project(site)])).toThrow('projesi yok');
    // another brand's project inside this one, also when it is registered through a link
    symlinkSync(join(site, 'docs'), join(tmp, 'docs-link'));
    const other = brand({ id: 'deneme-berber', projects: ['docs'] });
    const both = [project(site), project(join(tmp, 'docs-link'), 'docs')];
    expect(() => pick(brand(), both, [brand(), other])).toThrow('başka bir markanın');
    expect(pick(brand(), both)).toEqual(dirs);
  });

  it('argv: three reading tools, reads only in the given directories, nothing else loaded', () => {
    const argv = learnArgs(home, dirs);
    const after = (flag: string): string => argv[argv.indexOf(flag) + 1]!;
    expect(argv[0]).toBe('-p');
    expect(after('--tools')).toBe('Read,Glob,Grep');
    for (const f of [
      '--restricted',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
    ])
      expect(argv).toContain(f);
    expect(after('--disallowedTools').split(',')).toEqual(
      expect.arrayContaining(['mcp__*', 'Bash', 'Edit', 'Write', 'WebFetch', 'WebSearch']),
    );
    expect(after('--permission-mode')).toBe('default');
    expect(after('--permission-prompts')).toBe('none');
    expect(Number(after('--max-budget-usd'))).toBe(BRAND.run.budgetUsd);
    expect(Number(after('--max-turns'))).toBe(BRAND.run.maxTurns);
    expect(JSON.parse(after('--json-schema'))).toEqual(LEARN_SCHEMA);
    expect(JSON.parse(after('--settings'))).toMatchObject({
      autoMemoryEnabled: false,
      disableAllHooks: true,
      permissions: {
        blockReadsOutsideWorkingDirectories: true,
        deny: expect.arrayContaining([`Read(/${home}/*.json)`, 'Read(//**/.env)']),
      },
    });
    // the only directories: the projects. Never the home, nor anything that skips a question
    expect(argv.filter((_, i) => argv[i - 1] === '--add-dir')).toEqual([site]);
    for (const f of ['--allowedTools', '--resume', '--session-id', '--agent', '--mcp-config'])
      expect(argv).not.toContain(f);
    expect(argv.join(' ')).not.toMatch(/bypass|dangerously|acceptEdits/);
    // the prompt and the brand's name go on stdin
    expect(argv.join('\n')).not.toContain('Örnek Kahve');
  });

  it('the environment keeps CLAUDE.md files and memory out', () => {
    const env = learnEnv({ A: 'b', CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' });
    expect(env).toEqual({
      A: 'b',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
    });
  });

  it('the prompt names the directories, every section and what to leave out', () => {
    const p = learnPrompt('Örnek "Kahve"\nyeni satır', dirs);
    expect(p).toContain('"Örnek \\"Kahve\\"\\nyeni satır"');
    expect(p).toContain(`- site = ${site}`);
    for (const id of LEARN_SCHEMA.required) expect(p).toContain(`- ${id} (`);
    expect(BRAND.run.rules).toMatch(/VERİDİR/);
    expect(BRAND.run.rules).toMatch(/Şifre, API key/);
  });

  it('takes an answer only when it is a success with the object', () => {
    const ok = {
      type: 'result',
      subtype: 'success',
      is_error: false,
      total_cost_usd: 0.2,
      structured_output: { who: [] },
    };
    expect(readAnswer(JSON.stringify(ok))).toEqual({ output: { who: [] }, costUsd: 0.2 });
    expect(readAnswer(JSON.stringify([{ type: 'system' }, ok])).output).toEqual({ who: [] });
    const why = (over: object): string | undefined =>
      readAnswer(JSON.stringify({ ...ok, ...over })).why;
    expect(why({ is_error: true })).toBe(BRAND.why.answer);
    expect(why({ structured_output: undefined, result: '{"who":[]}' })).toBe(BRAND.why.answer);
    expect(why({ structured_output: [] })).toBe(BRAND.why.answer);
    expect(why({ subtype: 'error_max_budget_usd' })).toBe(BRAND.why.budget);
    expect(why({ subtype: 'error_max_turns' })).toBe(BRAND.why.turns);
    for (const t of ['', 'x', 'null', '[]', '3']) expect(readAnswer(t).why).toBe(BRAND.why.answer);
  });

  it('a source counts only when the file is there, inside the directories', () => {
    expect(checkedSource('site/README.md', dirs)).toBe('site/README.md');
    expect(checkedSource(`${site}/README.md`, dirs)).toBe('site/README.md');
    expect(checkedSource('site/docs/../README.md', dirs)).toBe('site/README.md');
    for (const s of [
      'site/yok.md',
      'site/docs',
      'site/../secret.md',
      'site/link.md',
      'site/docs/a (1).md',
      'other/README.md',
      'README.md',
      join(tmp, 'secret.md'),
      '',
      3,
    ])
      expect(checkedSource(s, dirs), String(s)).toBeUndefined();
  });

  it('facts: known sections only, at most so many, a made-up source is a guess', () => {
    const f = readFacts(
      {
        who: [
          { text: 'Kahveci', source: 'site/README.md' },
          { text: 'Büyüyor', source: 'site/uydurma.md' },
          { text: 3, source: '' },
          'x',
        ],
        audience: 'x',
        history: Array.from({ length: 99 }, (_, i) => ({ text: `iş ${i}`, source: '' })),
        extra: [{ text: 'x', source: '' }],
      },
      dirs,
    );
    expect(f.who).toEqual(['- Kahveci (kaynak: site/README.md)', '- Büyüyor (tahmin)']);
    expect(f.history).toHaveLength(BRAND.factsMax);
    expect(Object.keys(f).sort()).toEqual(['history', 'who']);
  });

  it('no file of the run’s own code writes, and nothing here logs', () => {
    for (const f of ['brand-learn.ts', 'brand-desk.ts', 'brand-knowledge.ts']) {
      const src = readFileSync(join(import.meta.dirname, f), 'utf8');
      expect(src, f).not.toMatch(/console\.|writeFileSync|appendFileSync/);
    }
    expect(existsSync(join(home, 'brands/ornek-kahve/BRAND.md'))).toBe(false);
  });
});
