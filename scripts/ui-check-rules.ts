/**
 * What `pnpm ui:check` holds (TASK-761) and what it lets pass. An exception is a selector with its
 * reason; a new one needs a reason, too.
 */
import type { CheckRules, CheckView } from '../src/debug/ui-check-types.ts';
import { SHOT_PRESETS } from '../src/content/shots.ts';

export const SIZES = [
  [1512, 860],
  [960, 540],
  [390, 844],
  [360, 740],
] as const;

type Exceptions = Readonly<Record<string, string>>;

export const EXCEPTIONS = {
  small: {},
  target: {
    '.mar-md a': 'a link inside the running text of a document',
  },
  overlap: {},
  wide: {
    '.mar-fl-kinds': 'the kinds of files are one row to push sideways in a narrow list',
  },
  wordsOk: {
    '.mar-how code': 'the exact command, behind "Nasıl açılır?" only',
    '.mar-fold': 'the fold "Teknik ayrıntılar" holds the raw names and reasons',
  },
  data: {
    '.mar-lg-call': 'a command the job ran, quoted from its log',
    '.mar-term-call': 'the same in the terminal strip',
    '.mar-frow .mar-fline': 'the last line of the job, quoted from its log',
  },
} satisfies Record<string, Exceptions>;

const keys = (o: Exceptions): string[] => Object.keys(o);

export const RULES: CheckRules = {
  textPx: 13,
  targetPx: 32,
  words:
    '\\bbridge|FLEET_|\\bpnpm\\b|\\bsession|\\bfork|\\bdefault\\b|\\berror_|\\bexit \\d|subagent|\\bloading\\b',
  small: keys(EXCEPTIONS.small),
  target: keys(EXCEPTIONS.target),
  overlap: keys(EXCEPTIONS.overlap),
  wide: keys(EXCEPTIONS.wide),
  wordsOk: keys(EXCEPTIONS.wordsOk),
  data: keys(EXCEPTIONS.data),
};

/** Every view a screenshot preset opens (once), and the panel without its bridge. */
export function checkViews(): CheckView[] {
  const out = new Map<string, CheckView>();
  const put = (v: CheckView): void => {
    const { id: _, ...rest } = v;
    const k = JSON.stringify(rest);
    if (!out.has(k)) out.set(k, v);
  };
  for (const p of SHOT_PRESETS) {
    if (p.fleet !== 'mock' || !p.hud || !p.id.startsWith('F-')) continue;
    put({
      id: p.id,
      ...(p.panel === 'admin' ? { admin: p.admin || 'bugun' } : {}),
      ...(p.fleetList ? { list: p.fleetList } : {}),
      ...(p.fleetQuery ? { query: p.fleetQuery } : {}),
      ...(p.fleetOpen ? { open: p.fleetOpen } : {}),
      ...(p.fleetTerm ? { term: p.fleetTerm } : {}),
      ...(p.fleetGive ? { give: p.fleetGive } : {}),
      ...(p.fleetChain ? { chain: p.fleetChain } : {}),
    });
  }
  const pages = {
    bugun: 'bugun',
    isler: 'sessionlar',
    cizelge: 'sessionlar:@cizelge',
    sohbet: 'sohbet',
    dosyalar: 'dosyalar',
    zamanli: 'sessionlar:@zamanli',
    studyo: 'sessionlar:@studyo,coding',
    yeni: 'yeni',
  };
  for (const [name, admin] of Object.entries(pages)) {
    put({ id: `off-${name}`, admin, bridge: 'off' });
    put({ id: `lost-${name}`, admin, bridge: 'lost' });
    put({ id: `empty-${name}`, admin, chain: 'empty' });
  }
  const lost = {
    proje: 'dosyalar:@proje,marisland',
    marka: 'projeler:@marka,ornek-kahve',
    is: 'sessionlar:@is,req-marketing-2',
    cevap: 'sessionlar:@cevap,req-coding-cast0',
    terminal: 'sessionlar:@is,mock-term-3',
    konusma: 'sohbet:00000000-0000-4000-8000-000000000750',
    rota: 'sohbet:00000000-0000-4000-8000-000000000710',
  };
  for (const [name, admin] of Object.entries(lost))
    put({ id: `lost-${name}`, admin, bridge: 'lost' });
  put({ id: 'lost-harita', bridge: 'lost' });
  put({ id: 'lost-ada', list: 'coding', bridge: 'lost' });
  put({ id: 'key-harita', bridge: 'key' });
  put({ id: 'nochat-harita', bridge: 'nochat' });
  put({ id: 'nochat-yeni', admin: 'yeni', bridge: 'nochat' });
  put({ id: 'nochat-sohbet', admin: 'sohbet', bridge: 'nochat' });
  put({ id: 'harita-araclari', tools: 'tools' });
  put({ id: 'harita-ayarlari', tools: 'settings' });
  put({ id: 'yeni-is-ada', list: 'coding', chain: 'empty' });
  return [...out.values()];
}
