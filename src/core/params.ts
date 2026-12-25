/**
 * URL parameters (ARCHITECTURE §9). Parsed once at boot; every system reads from
 * the resulting object, never from `location` directly.
 */
import { EDIT_TOOLS, type EditToolKind } from '../content/edit-ui.ts';
import { parsePick, type PickSpec } from '../capture/pick.ts';

export type Quality = 'low' | 'medium' | 'high';
export type DebugView =
  'none' | 'stats' | 'mask' | 'overdraw' | 'wire' | 'height' | 'zone' | 'slope' | 'coast';
const BOT_MODES = ['lineup', 'looks', 'eyes', 'muster', 'pair', 'terminal'] as const;
export type WeatherName = 'clear' | 'cloudy' | 'rain' | 'fog';

export interface Params {
  seed: number;
  /** Bible W1–W10 or a dev D* preset id; '' when none. */
  shot: string;
  /** overview | island:<name> | village | dock | macro-beach | x,y,z,tx,ty,tz | '' */
  cam: string;
  /** Hours [0,24); NaN when unspecified. */
  time: number;
  weather: WeatherName | '';
  /** Sim warm-up seconds before the first frame. */
  simt: number;
  /** Capture mode: no intro, orbit or governor; RAF stops once ready. */
  freeze: boolean;
  quality: Quality | '';
  /** Device pixel ratio override; NaN when unspecified. */
  dpr: number;
  hud: boolean;
  debug: DebugView;
  perf: boolean;
  /**
   * `regen`: 5 regen cycles, memory back to baseline; `ctxloss`: lose + restore the context;
   * `edit`: 50 brush edits + undo all, memory back to baseline (TASK-211).
   */
  selftest: 'regen' | 'rebuild' | 'ctxloss' | 'edit' | 'prewarm' | 'worker' | '';
  /** Phase 2 edit log (`encodeLog`, URL-safe), replayed before the first build; '' = none. */
  edit: string;
  intro: boolean;
  gallery: boolean;
  /** Reduced motion forced on. */
  rm: boolean;
  /**
   * HUD panel open at boot (capture review of the photo bar / settings / edit panel):
   * '' | photo | settings | edit | admin (M43). `panel=edit:<tool>` also selects the edit tool.
   */
  panel: HudPanel;
  /** Edit tool from `panel=edit:<tool>`; '' = the default. */
  panelTool: EditToolKind | '';
  /** Capture: freeze the opening sequence at this time (s); NaN = off. Needs `freeze=1`. */
  introt: number;
  /** Capture: `craft=0` leaves the hot-air balloons / airship out (zoom-ladder frames, TASK-450). */
  craft: boolean;
  /** Capture: `birds=0` leaves the gull flocks out (zoom-ladder frames, TASK-478). */
  birds: boolean;
  /**
   * Capture: `fog=0` renders without distance fog (zoom-ladder drift frames, TASK-487: the fog
   * depends on the camera distance only, never on the tier, so the island drift is measured
   * without it).
   */
  fog: boolean;
  /**
   * Tour mode (TASK-473): `now` (`tour=1`) starts the wow chain at once (after the intro; before
   * the `simt` warm-up in capture, so the pose is a function of time), `off` (`tour=0`) never
   * auto-starts, `idle` (default) starts after `TOUR.idleAfter` seconds without input.
   */
  tour: 'off' | 'idle' | 'now';
  /**
   * Fleet feed (Faz 4, TASK-563): `live` (bridge socket), `mock` (deterministic sample fleet), `off`
   * (`fleet=0` or anything else); '' = unset (live on a local host outside capture, else off).
   */
  fleet: '' | 'live' | 'mock' | 'off';
  /** `bots=lineup|looks|eyes|muster|pair|terminal` (TASK-592 / 677 / 731): deterministic QA bots on open Coding ground. */
  bots: '' | 'lineup' | 'looks' | 'eyes' | 'muster' | 'pair' | 'terminal';
  /**
   * Capture: admin window view (M43, with `panel=admin`): `<tab>[:<arg>]` (`adminSpec`), e.g.
   * `hafiza:island:coding/memory/golge-acne.md` (a KB tab opens that file) or `sessionlar:shader`
   * (TASK-630: the search text of the Session'lar tab) or `projeler:<id>` (TASK-619: that project's
   * removal asks for confirmation); '' = the default (Projeler).
   */
  admin: string;
  /**
   * Capture: `pick=ship:<theme>` or `pick=<x>,<y>` (CSS px) clicks that point once the world is ready, so a
   * pick-driven card opens in a headless shot (TASK-650). Only with `freeze=1`; null otherwise.
   */
  pick: PickSpec | null;
  /** `bridge=5177`: port of the fleet bridge to connect to (TASK-577); NaN = the default `FLEET_PORT`. */
  bridge: number;
}

export type HudPanel = '' | 'photo' | 'settings' | 'edit' | 'admin';

export const DEFAULT_SEED = 1001;

/** `admin=` split at the first `:`: the tab and its argument (KB file path / sessions query). */
export function adminSpec(spec: string): { tab: string; arg: string } {
  const i = spec.indexOf(':');
  return i < 0 ? { tab: spec, arg: '' } : { tab: spec.slice(0, i), arg: spec.slice(i + 1) };
}

function parseTime(v: string | null): number {
  if (v === null || v === '') return NaN;
  if (v.includes(':')) {
    const [h, m] = v.split(':').map(Number);
    return ((h || 0) + (m || 0) / 60) % 24;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return NaN;
  // 0..1 → fraction of day, else hours.
  return n <= 1 ? n * 24 : n % 24;
}

function parseBool(v: string | null, def: boolean): boolean {
  if (v === null) return def;
  return !(v === '0' || v === 'false' || v === 'off');
}

export function parseParams(search: string): Params {
  const q = new URLSearchParams(search);
  const seedRaw = q.get('seed');
  const seedNum = seedRaw === null ? DEFAULT_SEED : Number(seedRaw);
  const weather = (q.get('weather') ?? '') as Params['weather'];
  const quality = (q.get('quality') ?? '') as Params['quality'];
  const debugRaw = q.get('debug') ?? 'none';
  const selftest = (q.get('selftest') ?? '') as Params['selftest'];
  const [panel, panelToolRaw = ''] = (q.get('panel') ?? '').split(':');
  const panelTool = (EDIT_TOOLS as readonly string[]).includes(panelToolRaw)
    ? (panelToolRaw as EditToolKind)
    : '';
  const fleetRaw = q.get('fleet');
  const bridgeRaw = q.get('bridge');
  const bridge = bridgeRaw === null || bridgeRaw === '' ? NaN : Number(bridgeRaw);
  const introtRaw = q.get('introt');
  const introt = introtRaw === null || introtRaw === '' ? NaN : Number(introtRaw);
  return {
    seed: Number.isFinite(seedNum) ? seedNum >>> 0 : DEFAULT_SEED,
    shot: q.get('shot') ?? '',
    cam: q.get('cam') ?? '',
    time: parseTime(q.get('time')),
    weather: ['clear', 'cloudy', 'rain', 'fog'].includes(weather) ? weather : '',
    simt: Math.max(0, Number(q.get('simt') ?? 0) || 0),
    freeze: parseBool(q.get('freeze'), false),
    quality: ['low', 'medium', 'high'].includes(quality) ? quality : '',
    dpr: Number(q.get('dpr') ?? NaN),
    hud: parseBool(q.get('hud'), true),
    debug: ([
      'none',
      'stats',
      'mask',
      'overdraw',
      'wire',
      'height',
      'zone',
      'slope',
      'coast',
    ].includes(debugRaw)
      ? debugRaw
      : 'none') as DebugView,
    perf: parseBool(q.get('perf'), false),
    selftest: ['regen', 'rebuild', 'ctxloss', 'edit', 'prewarm', 'worker'].includes(selftest)
      ? selftest
      : '',
    edit: q.get('edit') ?? '',
    intro: parseBool(q.get('intro'), true),
    gallery: parseBool(q.get('gallery'), false),
    rm: parseBool(q.get('rm'), false),
    panel:
      panel === 'photo' || panel === 'settings' || panel === 'edit' || panel === 'admin'
        ? panel
        : '',
    panelTool: panel === 'edit' ? panelTool : '',
    introt: Number.isFinite(introt) && introt >= 0 ? introt : NaN,
    craft: parseBool(q.get('craft'), true),
    birds: parseBool(q.get('birds'), true),
    fog: parseBool(q.get('fog'), true),
    tour: q.get('tour') === null ? 'idle' : parseBool(q.get('tour'), true) ? 'now' : 'off',
    bots: BOT_MODES.find((m) => m === q.get('bots')) ?? '',
    fleet: fleetRaw === null ? '' : fleetRaw === 'live' || fleetRaw === 'mock' ? fleetRaw : 'off',
    admin: q.get('admin') ?? '',
    pick: parseBool(q.get('freeze'), false) ? parsePick(q.get('pick')) : null,
    bridge: Number.isInteger(bridge) && bridge > 0 && bridge < 65536 ? bridge : NaN,
  };
}
