/**
 * The page `pnpm ui:check` opens (TASK-761): the HUD and the panel over a plain colour, without the
 * world, so a view stands in milliseconds and every one of them can be measured at every size.
 * Nothing in the app imports this file; `scripts/ui-check.ts` builds it by itself.
 */
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import { FLEET } from '../content/fleet.ts';
import { THEME_ACCENTS } from '../content/islands-ui.ts';
import { THEMES } from '../content/themes.ts';
import { createFleetClient, type FleetStore } from '../fleet/client.ts';
import { createKb, httpBaseOf } from '../fleet/kb.ts';
import { createDesk, type Desk } from '../ui/desk.ts';
import { createHud, type Hud } from '../ui/hud.ts';
import { injectStyles, preloadFonts } from '../ui/styles.ts';
import { themeIcon } from '../ui/theme-icons.ts';
import type { ThemeId } from '../world/types.ts';
import type { CheckRules, CheckView, Finding } from './ui-check-types.ts';

let hud: Hud | null = null;
let desk: Desk | null = null;
let store: FleetStore | null = null;

/** The sample fleet, seen through a bridge that is gone, refuses, or has the chat switched off. */
function withBridge(s: FleetStore, how: CheckView['bridge']): FleetStore {
  if (how !== 'lost' && how !== 'key' && how !== 'nochat') return s;
  return new Proxy(s, {
    get(t, k) {
      if (k === 'mode') return 'live';
      if (how === 'nochat') {
        if (k === 'chat') return t.chat && { ...t.chat, enabled: false };
      } else {
        if (k === 'connected') return false;
        if (k === 'refused') return how === 'key';
        if (k === 'send') return () => false;
      }
      const v = Reflect.get(t, k, t) as unknown;
      return typeof v === 'function' ? (v.bind(t) as unknown) : v;
    },
  });
}

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

function open(v: CheckView, port: number): void {
  desk?.dispose();
  hud?.dispose();
  store?.dispose();
  const root = document.getElementById('app') as HTMLElement;
  root.innerHTML = '';
  const now = (): number => FLEET.captureNow;
  const none = (): void => {};
  const h = createHud(
    root,
    {
      onNewSeed: none,
      onHour: none,
      onWeather: none,
      onSound: none,
      onTour: none,
      onCompass: none,
      onWhole: none,
      onLabel: none,
      onQuality: none,
      onReducedMotion: none,
      onCompassVisible: none,
      onPhotoMode: none,
      onEditPanel: none,
      onFov: none,
      onFreeze: none,
      onShutter: () => Promise.resolve(null),
      onAdmin: none,
    },
    {
      quality: 'medium',
      reducedMotion: false,
      compass: true,
      weather: 'clear',
      fov: 35,
      frozen: false,
      tour: false,
      admin: 'closed',
    },
    true,
  );
  hud = h;
  const live = v.bridge === 'off';
  const url = `ws://localhost:${port}/ws`;
  store = createFleetClient({
    mode: live ? 'live' : 'mock',
    seed: 1001,
    now: now(),
    frozen: true,
    chain: v.chain ?? 'pending',
    url,
  });
  const seen = withBridge(store, v.bridge);
  const d = createDesk(h.el, {
    store: seen,
    kb: createKb(live ? 'live' : 'mock', {
      httpBase: httpBaseOf(url),
      seed: 1001,
      now: now(),
      key: () => '',
    }),
    accents: THEME_ACCENTS,
    iconFor: (t) => themeIcon(THEMES[t].icon, 15),
    islandName: (t) => THEMES[t].displayName,
    now,
    capture: true,
    onFly: none,
    onLayout: (l) => h.setTopBar(l.barAt !== 'bottom'),
    onState: ({ board, waiting }) => h.setState({ admin: board ? 'open' : 'closed', waiting }),
    covered: () => h.sheetOpen,
    cardOpen: () => false,
  });
  desk = d;
  h.show();
  if (v.query) d.inspector.setQuery(v.query);
  if (v.list)
    d.inspector.open(
      v.list === 'inbox'
        ? { kind: 'inbox' }
        : { kind: 'list', island: v.list === 'fleet' ? null : (v.list as ThemeId) },
    );
  if (v.open)
    d.inspector.open({
      kind: 'session',
      id: v.open === 'running' ? d.inspector.firstLive(now()) : v.open,
    });
  if (v.term) d.openTerminal(v.term);
  if (v.give) d.give.show(v.give);
  if (v.admin) {
    d.setBoardOpen(true);
    d.inspector.showBoard(v.admin);
  }
  if (v.tools) h.el.querySelector<HTMLElement>('[data-action="tools"]')?.click();
  if (v.tools === 'settings') h.openPanel('settings');
  d.flush();
}

/** Open every fold on screen; false: there was none to open. */
function unfold(): boolean {
  const all = [...document.querySelectorAll<HTMLDetailsElement>('#app details:not([open])')];
  const shown = all.filter((d) => d.checkVisibility());
  for (const d of shown) d.open = true;
  return shown.length > 0;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await frame();
    desk?.flush();
    await desk?.inspector.settled();
  }
  await frame();
}

// ---- measuring
const TARGETS =
  'button,a[href],input,select,textarea,summary,[role="button"],[role="menuitem"],[role="slider"],[role="separator"][tabindex]';

/** `nav.mar-menu > button`: the nearest two classes tell a reader where to look. */
function where(e: Element): string {
  const one = (x: Element): string => {
    const cls = [...x.classList].slice(0, 2).join('.');
    return x.tagName.toLowerCase() + (cls ? `.${cls}` : '');
  };
  const up = e.parentElement?.closest('[class]');
  return `${up ? `${one(up)} > ` : ''}${one(e)}`;
}

const cut = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 70 ? `${t.slice(0, 69)}…` : t;
};

/** On screen, or reached by scrolling: drawn, not transparent, not a text for screen readers only. */
function drawn(e: Element): boolean {
  if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const r = e.getBoundingClientRect();
  return r.width > 1.5 && r.height > 1.5;
}

interface Edges {
  l: number;
  t: number;
  r: number;
  b: number;
}
/** What scrolls the text of an element up and down: the nearest box that does, itself included. */
const scroller = (e: Element): Element | null => {
  for (let p: Element | null = e; p; p = p.parentElement)
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

/**
 * The part of a box its clipping ancestors leave. `raw`: what is only scrolled away still counts;
 * `seen`: only what is on screen now.
 */
function clipped(e: Element, r: DOMRect, text = false): { raw: Edges; seen: Edges } {
  const raw = { l: r.left, t: r.top, r: r.right, b: r.bottom };
  const seen = { ...raw };
  for (let p: Element | null = e; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    const q = p.getBoundingClientRect();
    for (const b of [raw, seen]) {
      if (s.overflowX !== 'visible' && (text || p !== e)) {
        b.l = Math.max(b.l, q.left);
        b.r = Math.min(b.r, q.right);
      }
      if (
        /hidden|clip/.test(s.overflowY) ||
        (b === seen && s.overflowY !== 'visible' && (text || p !== e))
      ) {
        b.t = Math.max(b.t, q.top);
        b.b = Math.min(b.b, q.bottom);
      }
    }
    if (s.position === 'fixed') break;
  }
  return { raw, seen };
}

/** A hit area larger than the box: an absolute `::before` / `::after` with a negative inset. */
function hitSize(e: Element): { w: number; h: number } {
  const r = e.getBoundingClientRect();
  let [w, h] = [r.width, r.height];
  for (const p of ['::before', '::after']) {
    const s = getComputedStyle(e, p);
    if (s.content === 'none' || s.position !== 'absolute') continue;
    w = Math.max(w, parseFloat(s.width) || 0);
    h = Math.max(h, parseFloat(s.height) || 0);
  }
  return { w, h };
}

/** The layer an element is drawn in: what floats over the page covers it on purpose. */
function layer(e: Element): Element {
  for (let p: Element | null = e; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.position === 'fixed' || (s.position !== 'static' && s.zIndex !== 'auto')) return p;
    if (s.position === 'absolute' || s.position === 'sticky') return p;
  }
  return document.body;
}

function measure(R: CheckRules): Finding[] {
  const out = new Map<string, Finding>();
  const add = (kind: Finding['kind'], at: string, what: string): void => {
    const k = `${kind}|${at}`;
    if (!out.has(k)) out.set(k, { kind, where: at, what });
  };
  const root = document.getElementById('app') as HTMLElement;
  const inAny = (e: Element, list: readonly string[]): boolean => list.some((s) => e.closest(s));
  const vw = window.innerWidth;
  const words = new RegExp(R.words, 'iu');
  const say = (e: Element, text: string): void => {
    const m = words.exec(text);
    if (m && !inAny(e, R.wordsOk) && !inAny(e, R.data)) add('word', where(e), cut(text));
  };

  // text: size, words, and the boxes for the overlap below
  const boxes: { e: Element; text: string; by: Element | null; raw: Edges; seen: Edges }[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.textContent?.trim() ?? '';
    const e = n.parentElement as Element;
    if (!text || e.closest('style,script,title') || !drawn(e)) continue;
    const s = getComputedStyle(e);
    const px = parseFloat(s.fontSize);
    if (px < R.textPx - 0.01 && !inAny(e, R.small)) add('text', where(e), `${px} px: ${cut(text)}`);
    say(e, text);
    const by = scroller(e);
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const q of range.getClientRects()) {
      const c = clipped(e, q, true);
      const b = c.raw;
      if (b.r - b.l < 3 || b.b - b.t < 3) continue;
      if ((b.r > vw + 1 || b.l < -1) && !inAny(e, R.wide)) add('wide', where(e), cut(text));
      boxes.push({ e, text, by, ...c });
    }
  }
  for (const e of root.querySelectorAll('[title],[aria-label],[placeholder]')) {
    if (!drawn(e)) continue;
    for (const a of ['title', 'aria-label', 'placeholder']) say(e, e.getAttribute(a) ?? '');
    if (e.getAttribute('placeholder')) {
      const px = parseFloat(getComputedStyle(e).fontSize);
      if (px < R.textPx - 0.01 && !inAny(e, R.small)) add('text', where(e), `${px} px: field`);
    }
  }

  // two texts of one layer on the same spot
  for (let i = 0; i < boxes.length; i++) {
    const p = boxes[i];
    for (let k = i + 1; k < boxes.length; k++) {
      const q = boxes[k];
      if (p.e === q.e) continue;
      // two that scroll together are where they are to each other; else only what is on screen meets
      const [a, b] = p.by === q.by ? [p.raw, q.raw] : [p.seen, q.seen];
      if (b.t >= a.b || a.t >= b.b) continue;
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      // line boxes of neighbours touch by the leading: a third of the lower one is text on text
      if (w < 3 || h < Math.min(a.b - a.t, b.b - b.t) * 0.34) continue;
      if (inAny(p.e, R.overlap) || inAny(q.e, R.overlap) || layer(p.e) !== layer(q.e)) continue;
      add('overlap', `${where(p.e)} × ${where(q.e)}`, `${cut(p.text)} / ${cut(q.text)}`);
    }
  }

  // targets: size, and whether a press in the middle reaches them
  for (const e of root.querySelectorAll(TARGETS)) {
    if (!drawn(e) || getComputedStyle(e).pointerEvents === 'none') continue;
    const box = e.matches('input[type="checkbox"],input[type="radio"]')
      ? (e.closest('label') ?? e)
      : e;
    const { w, h } = hitSize(box);
    if ((w < R.targetPx - 0.5 || h < R.targetPx - 0.5) && !inAny(e, R.target))
      add('target', where(e), `${Math.round(w)}×${Math.round(h)}: ${cut(e.textContent || '')}`);
    const r = e.getBoundingClientRect();
    const c = clipped(e, r);
    if ((c.raw.r > vw + 1 || c.raw.l < -1) && !inAny(e, R.wide))
      add('wide', where(e), cut(e.outerHTML));
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    if (x < c.seen.l || y < c.seen.t || x > c.seen.r || y > c.seen.b) continue;
    if (x < 0 || y < 0 || x > vw || y > window.innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (!top || top === e || e.contains(top) || top.contains(e)) continue;
    // under a card, a sheet or a sticky head: scrolled away or closed on purpose
    if (layer(top) !== layer(e) || inAny(e, R.overlap)) continue;
    if (top.closest('label')?.contains(e)) continue;
    add('overlap', `${where(top)} over ${where(e)}`, cut(e.textContent || ''));
  }

  // a box that can be pushed sideways
  for (const e of [document.documentElement, ...root.querySelectorAll('*')]) {
    if (e.scrollWidth <= e.clientWidth + 1 || !drawn(e) || inAny(e, R.wide)) continue;
    const o = getComputedStyle(e).overflowX;
    if (e === document.documentElement || o === 'auto' || o === 'scroll')
      add('wide', where(e), `${e.scrollWidth} px in ${e.clientWidth} px`);
  }
  return [...out.values()];
}

export interface UiCheck {
  ready: Promise<unknown>;
  /** The view as it opens, then with everything folded unfolded. */
  run(v: CheckView, port: number, rules: CheckRules): Promise<Finding[]>;
  /** Only opened, for a picture. */
  open(v: CheckView, port: number): Promise<void>;
  unfold(): boolean;
}

declare global {
  interface Window {
    __uiCheck?: UiCheck;
  }
}

injectStyles();
window.__uiCheck = {
  ready: preloadFonts(),
  unfold,
  async open(v, port) {
    open(v, port);
    await settle();
  },
  async run(v, port, rules) {
    open(v, port);
    await settle();
    const first = measure(rules);
    if (!unfold()) return first;
    await settle();
    // redrawn meanwhile: open what came back closed
    unfold();
    await frame();
    const seen = new Set(first.map((f) => f.kind + f.where));
    return [...first, ...measure(rules).filter((f) => !seen.has(f.kind + f.where))];
  },
};
