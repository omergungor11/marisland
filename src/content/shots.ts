/**
 * Capture presets (ART_BIBLE §11 + ARCHITECTURE §9). Pure data: the app resolves
 * `?shot=<id>` here, the shots harness picks sets from here. W-seeds pinned by TASK-113, re-themed
 * by TASK-380 (every seed rolls all seven departments, D-024): W5 DevOps forge (1001), W6 QA lagoon
 * (4004), W7 Coding turbines (1001), W10 Design Atelier Tree (6006); 2024 Beacon Rock (W4).
 */
import type { EditToolKind } from './edit-ui.ts';
import { FRAMING } from './camera.ts';
import type { ThemeId } from '../world/types.ts';

export type ShotSet = 'ci' | 'dev' | 'wow' | 'intro' | 'edit' | 'ladder' | 'live' | 'ground';

export interface ShotPreset {
  id: string;
  title: string;
  seed: number;
  /** overview | island:<name> | village | dock | macro-beach | ladder|zoom:<island>:<dist> | site:<anchor>:x,y,z,tx,ty,tz (anchor frame) | raw x,y,z,tx,ty,tz */
  cam: string;
  /** Game hour. */
  time: number;
  weather?: 'clear' | 'cloudy' | 'rain' | 'fog';
  /** Sim warm-up seconds. */
  simt?: number;
  quality?: 'low' | 'medium' | 'high';
  width?: number;
  height?: number;
  /** Capture a second frame this many seconds later for motion checks. */
  deltaT?: number;
  /** Also capture the semantic mask frame. */
  mask?: boolean;
  /** Before capture: dolly in from this distance over `dollySeconds` (hardPops must stay 0). */
  dollyFrom?: number;
  dollySeconds?: number;
  /** `false`: the harness passes `birds=0` (no gull flocks: 6 fewer agents, the low budget of the T3 fleet frames). */
  birds?: false;
  /** Show the HUD (the harness defaults to `hud=0`). */
  hud?: boolean;
  /** HUD panel open (`panel=`): photo bar, settings sheet, edit panel (`edit:<tool>`) or the admin window (M43). */
  panel?: 'photo' | 'settings' | 'edit' | `edit:${EditToolKind}` | 'admin';
  /** Admin window view (`admin=`, M43): `<tab>[:<KbFile.path>]` of the mock knowledge base. */
  admin?: string;
  /** Phase 2 edit log (`edit=`, `encodeLog`), replayed before the first build. */
  edit?: string;
  /** Fleet feed (`fleet=`, TASK-563): the deterministic mock fills the island panel. */
  fleet?: 'mock';
  /** Bot QA staging (`bots=`, TASK-592 / 677): line-up grid, looks row, eyes row or fleet muster. */
  bots?: 'lineup' | 'looks' | 'eyes' | 'muster' | 'pair' | 'terminal';
  /** Inspector (TASK-720): the session list of an island or of the whole fleet, or the inbox (TASK-722). */
  fleetList?: 'fleet' | 'inbox' | ThemeId;
  /** Inspector: the first live session of `fleetList` (default: the fleet) (M41), or this one (M42). */
  fleetOpen?: 'running' | `mock-${string}`;
  /** TASK-746: the dock strip shows its terminal with this session. */
  fleetTerm?: `mock-${string}`;
  /**
   * Mock request chain variant (M42): the Design gate allowed, its child running (default: both gates pending);
   * `calm` / `empty` (TASK-757) = finished work only / no job ever;
   * `leaving` = allowed 1 s ago (ship casting off), `returned` = the child ended so that the ship has just turned for home (ship returning with the scroll).
   */
  fleetChain?: 'allowed' | 'leaving' | 'returned' | 'calm' | 'empty';
  /** Search text of the fleet list (with `fleetList`). */
  fleetQuery?: string;
  /** M51 (TASK-622): open the courier ship card of this island (theme id) at boot. */
  fleetCard?: ThemeId;
  /**
   * TASK-758: the command card at a step: a sample conversation's id, `off` (chat switched off), `own`
   * (its island list), or a text that is sent; a frozen mock stays at "Planı hazırlıyor".
   */
  fleetGive?: string;
  /** `pick=` (TASK-650): click this once ready (`ship:<theme>` or `x,y` CSS px) through the real pick path. */
  pick?: string;
  /** Opening-sequence still at this time (s) (`introt=`). */
  introt?: number;
  /**
   * Zoom-ladder preset (M14b TASK-374, set 'ladder'): frames at fixed pitch / azimuth aimed at the
   * island hero target (`cam=ladder:<island>:<dist>`), one per distance (u, far → near); `pairs`:
   * tier-boundary distances b captured at 1.06 b and 0.94 b. Pitch in degrees.
   */
  ladder?: { island: string; dists: number[]; pitch: number; pairs: number[] };
  /**
   * Living close-up check (M14c, set 'live'): the `deltaT` pair's motion inside this crop
   * (normalised x0, y0, x1, y1 of the frame) is measured with `motionMetric` (scripts/ladder-metrics.ts).
   */
  live?: { crop: [number, number, number, number] };
  sets: ShotSet[];
}

/** Encoded edit logs (seed 1001) of the `edit` set; regenerate with `encodeLog` when the codec changes. */
export const EDIT_LOGS = {
  hill: 'AekHAAgA4lXAUYAFgA4AwAE_AAAAwAFAAAAA_wFAAAAAgAEfAAAAPz-_Av8FAwAggAL_BQQAH58CAQ',
  flood:
    'AekHABAB4l2AYMADgAwBgAKAAgAAAYABvwIAAAH_AYAFAAABwAP_AQAAAb8IwAcAAAHAAkAAAAHAAr8BAAABf_8IAAABgAKAAgAAAYABvwIAAAH_AYAFAAABwAP_AQAAAb8IwAcAAAHAAkAAAAHAAr8BAAA',
  meadow:
    'AekHBQRwaW5lC3JvY2tDbHVzdGVyBmZsb3dlcgRidXNoDWdpYW50TXVzaHJvb20VA6I61IgBgAS0AgQAAAABBIACoAG_AQE1AADFAZcBsRGKAgE1AgC_AZkB9Qf3AQE1AABsZZAChgIBNQAApQKOA94PngIANQABjgS7A_0X6QEANQABmQKUBIgc7QEBNQABfPED6w78AQE1AAErlgOtGd8BATUAAiTdAfAEjAIANQAChgEExhCGAgA1AAIHPM8a-wEANQACInfnF9oBATUAAlFiyRD0AQE1AANTZd0V-wEBNQAD6gGQAbESigIANQADxQFMiRiTAgA1AAOuAdsBvQaPAgE1AARH5gH-Go4CAA',
  mixed:
    'AekHBQdjb3R0YWdlBHBhbG0GZmxvd2VyC2xhbnRlcm5Qb3N0BWJlbmNoFgatzn8CpH76NKACgCACAAAAAAMAAGDLHQQAAJ8BAQLAAYACX8wTAmAAAP8JAgAAAAACYAAAmQcCAAAAAAJQAB_LAQIAAAAAA68BAGCZAQQgAD8DFQAA3wKvAocDgAIVAAHAAXDjDpoCFQABvwLPAewSjQIVAALgAfABxAGAAhUAAj8QzwaAAhUAAj8f2wuAAhUAA6ABTwCAAhUABM8BMIcDgAI',
} as const;

/**
 * TASK-650: Marketing's courier 18 s into the allowed voyage to Design (F-courier-sail-b's moment, simt 8 +
 * the 10 s the gate was answered before), seed 1001: at (-250.7, -84.4); the ladder:marketing:140 frame no
 * longer holds it. Raw cam ~136 u over it (the hull ~35 px). Re-pin with `voyageRoute` when routes change.
 */
const SHIP_B_CAM = '-250.7,110,-4.4,-250.7,0.5,-84.4';

/** Department themes on seed 1001 (findIsland matches the theme id) with their display names. */
const CAMPUS_THEMES = [
  ['hq', 'HQ'],
  ['coding', 'Coding'],
  ['marketing', 'Marketing'],
  ['qa', 'QA'],
  ['design', 'Design'],
  ['devops', 'DevOps'],
  ['research', 'Research'],
] as const;

/**
 * L-live-<theme> cameras (M14c, seed 1001, raw `eye → target`): T3 close-ups on each campus' busiest
 * spot (life agent's TASK-383 picks; Coding, DevOps, Design re-aimed at the bot clusters in the
 * M14c verification), clear of canopies. Re-pin when the layout changes. TASK-396 (the M17b bluffs
 * raised Coding ≈ 4 u): Coding looks over the dev office and the pod beside it (typing pair,
 * walking bots, code screens; the old eye saw a tree and aimed under the plateau, 2.8 %). TASK-405:
 * DevOps looks over the harbour quay — the build-hall rack sheds, crates on the CI/CD belt into the
 * container yard, yard bots (the old west-shore rack yard moved onto the harbour shelf).
 */
const LIVE_CAMS: Record<(typeof CAMPUS_THEMES)[number][0], string> = {
  hq: '-76.26,14,-11.72,-56.26,1.4,-14.72',
  qa: '89.4,23,-169.44,101.1,9,-157.14',
  design: '-93.87,30,-177.26,-100.87,17,-159.26',
  coding: '-111.13,17,145.82,-122.13,11,155.82',
  // TASK-402b: over the glasshouse row and the base pods (bots at the terrariums, mast and pods)
  research: '141.71,15,122.1,127.71,8,112.1',
  devops: '174.38,7.5,22.53,184.38,2.6,10.53',
  marketing: '-259.02,15,12.2,-235.02,6,4.2',
};

/** Warm-up per live campus (s; default 6): picked for the most bots in motion near the target. */
const LIVE_SIMT: Partial<Record<(typeof CAMPUS_THEMES)[number][0], number>> = { coding: 5, qa: 4 };

/** The campus crop of the live pairs: the target sits at the frame centre (normalised x0, y0, x1, y1). */
const LIVE_CROP: [number, number, number, number] = [0.15, 0.1, 0.85, 0.9];

/**
 * D-story-* cameras (raw `eye → target`, seed 1001; TASK-432): [id, title, cam, game hour, warm-up s].
 * Each looks at a story spot whose person is a tableau bot (content/life.ts TABLEAU).
 */
const STORY_SHOTS: readonly (readonly [string, string, string, number, number])[] = [
  ['signpostDebate', 'Signpost debate · HQ', '-59.72,8.5,-1.11,-56.92,2,-6.91', 14, 6],
  // TASK-497: re-aimed at the turbine-foot nap hammock (the chime turbine moved onto the Kite Hill)
  ['hammockNap', 'Hammock nap · Coding', '-137.59,12.41,169.36,-131.36,9.41,164.44', 14, 6],
  // TASK-507: re-aimed at the spot after the TASK-503 Emberpeak push
  ['containerNap', 'Container nap · DevOps', '173,10,3.3,178,7.3,2', 14, 6],
  ['lighthouseSelfie', 'Selfie · Marketing', '-189.14,28.37,-21.87,-184.03,25.67,-22.88', 14, 6],
  ['gafferTurn', 'Gaffer · Design', '-97.6,24.75,-175.95,-99.57,22.05,-171.13', 14, 6],
  ['teaTime', 'Tea time · Research', '111.45,11.18,94.4,111.05,8.48,99.58', 14, 6],
  ['onsenCapybara', 'Onsen · DevOps', '172.57,12.66,-32.01,169.59,9.96,-36.27', 14, 6],
] as const;

/**
 * D-critter-* cameras (raw `eye → target`, seed 1001; TASK-433): the animals of the story spots at T3
 * (life-spot-critters.ts SPOT_CRITTERS): [id, title, cam, game hour, warm-up s].
 */
const CRITTER_SHOTS: readonly (readonly [string, string, string, number, number])[] = [
  ['cat-timetable', 'Cat on the timetable · HQ', '-66.73,5.6,-5,-62.68,3.35,-7.87', 14, 6],
  [
    'capybara-onsen',
    'Capybara in the onsen · DevOps',
    // TASK-507: re-aimed (TASK-503 push), a step back from the deck
    '174.2,10.9,-40.4,170.6,9.3,-37.2',
    14,
    6,
  ],
  ['fox-orb', 'Fox and the glass orb · Design', '-105.87,23,-166.72,-109.87,21.5,-170.12', 14, 6],
  ['owl-night', 'Owl at the box · Research', '133.48,9.76,115.3,130.33,8.89,113.77', 22, 6],
  ['ladybugs-zoo', 'Ladybugs at the Bug Zoo · QA', '83.29,12.4,-159.49,80.1,9.01,-165.72', 14, 6],
  [
    'gull-bowl',
    'Gull in the seconds bowl · Design',
    '-94.91,24.57,-174.41,-98.41,22.65,-174.46',
    14,
    6,
  ],
  [
    'duck-crossing',
    'Duck family crossing · Coding',
    '-119.6,13.9,152.61,-113.6,9.5,158.31',
    14,
    10,
  ],
] as const;

/** W7 camera (raw, seed 1001 Coding; TASK-380), re-pin when that layout changes. */
const W7_CAM = '-157,19.5,149,-115.43,14,162.5';

/** D-devops-* (raw, seed 1001 Ember Works; TASK-405), re-pin when that layout changes. */
const DEVOPS_CAM = '126.38,92,67.99,198.38,2,-20.01';
/** D-devops-terraces (raw, seed 1001): the data center terraces from the sea north-west of them. */
const DEVOPS_TERRACE_CAM = '132.38,30,-82.01,174.38,8,-54.01';
/** D-devops-harbour (raw, seed 1001): the container yard, CI/CD belt, pier and a cargo ship. */
const DEVOPS_HARBOUR_CAM = '200.38,20,35.99,174.38,2,5.99';
/** D-culture-devops (raw, seed 1001; TASK-422): the onsen, quay and gate from the lee sea. */
const DEVOPS_CULTURE_CAM = '126.38,36,-57.47,174.38,6,-23.47';
/** D-culture-devops-onsen (raw, seed 1001; TASK-422): the onsen deck and bath house close up. */
// TASK-507: re-aimed from the pool side (the old cam looked through a cooling tower)
const DEVOPS_ONSEN_CAM = '163.5,14,-27.5,168.5,9,-38.5';

/**
 * W9 Research hero (raw, seed 1001 Observatory University; TASK-402b), re-pin when the layout
 * changes. TASK-471 (hub layout): Research now sits NE of HQ, so the look comes from the
 * south-west (the channel off HQ) toward the open sea behind the summit; the old ENE look had
 * HQ's plateau in frame (841 k triangles > 800 k).
 */
const W9_CAM = '76,21,56,120,15,104';

/** W14 campus at golden hour (raw, seed 1001; TASK-402b, re-aimed from the SW in TASK-471): pier, quad, gardens and the summit observatory, open sea behind. */
const W14_CAM = '63,46,74,116,5,112';

/**
 * D-desk camera (raw `x,y,z,tx,ty,tz`), re-pin when the seed 1001 layout changes (TASK-396: +4 u
 * for the raised Coding plateau, ground ≈ 9.5). TASK-403: swung 18° toward the open sea (same
 * devPod and desks) — the old look had the Media Rock's fair and trees at the frame's edge, and
 * every per-island LOD0 group whose bounds touch the frustum costs a call (202 > the low 170).
 */
const DESK_CAM = '-110.21,13,137.98,-107.61,10.2,135.02';

/**
 * Hearthholm beach macro (raw, seed 1001; D-macro and W8, TASK-396): the `macro-beach` orbit now
 * faces the clocktower's wall (TASK-393 height), so a fixed T3 look west from the HQ quad over the
 * coffee kiosk, flower bed and crab to the reeds, foam line and sea. Re-pin when the layout changes.
 */
const MACRO_CAM = '-48.98,7.4,-11.81,-58.48,2,-7.71';

/** D-culture-hq cameras (raw, seed 1001 Harbour Guild; TASK-420), re-pin when HQ's layout changes. */
const HQ_CULTURE_CAM = '-36.33,33,22.1,-54.83,1.2,-14.4';
const HQ_CULTURE_NIGHT_CAM = '-42.83,12,4.6,-53.83,1.2,-14.4';

/**
 * D-move-* (TASK-431 culture movers): close frames with a deltaT pair so the ambient motion (rings,
 * flutter, ants, confetti tumble) shows between the two frames; the ritual pose (kites, flag,
 * container, balloon) comes from the game hour. Raw cameras, seed 1001 (Research: 2024, the seed
 * 1001 academy has no cart). Re-pin when the layouts change.
 */
/** Seconds into the day-clock ritual of each frame (rhythm.ts: kiteDay 60 s, greenLight 30 s, …). */
const MOVE_SIMT: Record<string, number> = {
  hq: 4,
  coding: 22,
  devops: 8,
  marketing: 3,
  'marketing-night': 6,
  qa: 12,
  research: 12,
};
/**
 * D-move-coding-hill / -tunnel / -tunnel-night (TASK-498 Wind Tunnel + Kite Day, seed 1001): Kite Day
 * 14:00 + 20 s (all hill kites up, one stuck low), the tunnel with its fan and gust-lifted socks by day
 * and its blue server light + warm lanterns at night. Raw cameras; re-pin when the layout moves.
 */
const TUNNEL_SHOTS: readonly ShotPreset[] = (
  [
    [
      'hill',
      'Wind Gardens · 14:00 +20 s Kite Day over the hill',
      '-86.46,26,162.74,-112.46,13,195.74',
      14,
      20,
    ],
    [
      'tunnel',
      'Wind Gardens · wind tunnel, fan + windsocks (14:00)',
      '-143.75,12,164.41,-138.08,10.5,185.58',
      14,
      20,
    ],
    [
      'socks-a',
      'Wind Gardens · tunnel windsocks, sim 4 s',
      '-143,15,178.88,-138.08,10.2,185.88',
      14,
      4,
    ],
    [
      'socks-b',
      'Wind Gardens · tunnel windsocks, sim 11 s',
      '-143,15,178.88,-138.08,10.2,185.88',
      14,
      11,
    ],
    [
      'socks-c',
      'Wind Gardens · tunnel windsocks, sim 19 s',
      '-143,15,178.88,-138.08,10.2,185.88',
      14,
      19,
    ],
    [
      'tunnel-night',
      'Wind Gardens · tunnel night: blue server light + warm park',
      '-143.75,12,164.41,-138.08,10.5,185.58',
      21,
      6,
    ],
  ] as const
).map(([id, title, cam, time, simt]) => ({
  id: `D-move-coding-${id}`,
  title,
  seed: 1001,
  cam,
  time,
  simt,
  deltaT: 0.7,
  quality: 'medium' as const,
  sets: ['dev' as const],
}));

const MOVE_SHOTS: readonly ShotPreset[] = (
  [
    ['hq', 'Harbour Guild · 06:00 bell fanfare', 1001, '-67.83,4.5,-18.18,-61.23,2.8,-14.78', 6],
    ['hq-crane', 'Harbour Guild · crane sack', 1001, '-65.62,5.5,-1.41,-58.62,2,-1.41', 9],
    // TASK-497: the Kite Day rack at the Kite Hill foot, up the hill to the chime turbine and its kites
    ['coding', 'Wind Gardens · 14:00 Kite Day', 1001, '-98.46,15,159.74,-103.96,11.5,184.74', 14],
    [
      'devops',
      'Ember Works · 21:00 Release Night lift + horn',
      1001,
      '161.78,8,23.83,173.38,4,7.53',
      21,
    ],
    ['marketing', 'Carnival · 17:30 confetti show', 1001, '-251.02,9,6.74,-239.02,6,-9.26', 17.5],
    [
      'marketing-night',
      'Carnival · 20:30 searchlights',
      1001,
      '-261.02,12,-27.26,-237.02,16,-9.26',
      20.5,
    ],
    ['qa', 'Inspectors · 16:00 green-light flag', 1001, '108.1,11.5,-157.3,115.1,9.5,-157.3', 16],
    ['qa-ants', 'Inspectors · ant trail', 1001, '86.6,10.2,-162.8,84.1,8,-165.3', 12],
    [
      'design-noon',
      'Glass & Light · 12:00 prism patches',
      1001,
      '-77.87,17,-178.92,-69.37,8.5,-178.92',
      12,
    ],
    [
      'design-golden',
      'Glass & Light · 17:30 prism patches',
      1001,
      '-77.87,17,-178.92,-69.37,8.5,-178.92',
      17.5,
    ],
    [
      'research',
      'Star Academy · 06:00 weather balloon',
      2024,
      '-138.85,14,-77.71,-152.55,12,-94.11',
      6,
    ],
  ] as const
).map(([id, title, seed, cam, time]) => ({
  id: `D-move-${id}`,
  title,
  seed,
  cam,
  time,
  simt: MOVE_SIMT[id] ?? 4,
  deltaT: id === 'marketing-night' ? 1 : 0.7,
  quality: 'medium' as const,
  sets: ['dev' as const],
}));

/**
 * TASK-505 Marina Dusk (raw, seed 1001, 19:45 +4 s, the lamp ramp just through): from the pier side over
 * the comb's masts (lamps lit) at the star fort on the horn, its windows and red light on, the flag
 * flying, the green light of the breakwater head beyond and the ferry buoys over open water.
 */
const MARINA_DUSK_CAM = '-34.62,9,-15.17,-62.62,4,10.83';

/** TASK-505 marina cams: [id, title, cam, game hour, warm-up s]; raw `eye → target`, seed 1001. */
const MARINA_CAMS: readonly (readonly [string, string, string, number, number])[] = [
  ['D-marina-top', 'Marina from above · HQ cove', '-49.95,95,44.27,-49.95,0,17.27', 14, 4],
  ['D-marina-t1', 'Marina from the sea · HQ cove (T1)', '-129.95,42,84.27,-49.95,0,19.27', 14, 4],
  ['D-marina-fort', 'Star fort at the cove mouth · HQ', '-96.37,16,70.2,-64.37,3,44.2', 14, 4],
  ['D-marina-dusk', 'Marina dusk · masts and the fort flag', MARINA_DUSK_CAM, 19.75, 4],
  ['D-marina-top-night', 'Marina from above at night', '-49.95,95,44.27,-49.95,0,17.27', 20.5, 4],
];
const MARINA_SHOTS: readonly ShotPreset[] = MARINA_CAMS.map(([id, title, cam, time, simt]) => ({
  id,
  title,
  seed: 1001,
  cam,
  time,
  simt,
  quality: 'medium' as const,
  sets: ['dev' as const],
}));

/**
 * TASK-507 wow cams (raw, seed 1001). Funicular Dawn (06:00 + 5 s: the shift siren rings the
 * summit bell, the lower car turns at its first switchback, its lantern flares): high from the
 * sea east of Emberpeak down on the whole line, foot to summit (a lower look toward the hub draws
 * every island behind the cone: 450 calls; TASK-511: 10° steeper, the grown HQ took it to 832k tris). Ember Lane Night (21:30): down the smiths' lane aisle toward the open sea, trip
 * hammers striking with sparks under the lit stalls.
 */
const FUNICULAR_DAWN_CAM = '254,67,0,221,17,-23';
// TASK-512: the first take (and D-devops-smiths-night) filled the frame with two striped roofs; now high
// over the lane's open end, looking down the aisle between the two stall rows so the lit stalls, hammers,
// sparks, lanterns and the funicular car all read (low cams from either aisle end hit the mine cart)
const EMBER_LANE_CAM = '233,19,3,242,6,-10';
/**
 * TASK-509c (D-093) Lava River Dusk (19:40): from the sea off the windward bluff, up the lava fall and
 * the carved river to the notch, the ember bridge glowing over it, steam rising off the delta.
 */
const LAVA_RIVER_DUSK_CAM = '238,38,-114,225,5,-79';

/**
 * TASK-512 wow cams (raw, seed 1001), re-pin when the layouts move. Kite Hill Afternoon (14:00 +20 s,
 * the Kite Day kites up round the hill foot) from D-move-coding-hill; Proving Grounds Noon (12:00 +3 s,
 * the siren test) from D-qa-proving-siren; Fairy Night (22:00) down a row of the Tech Park's
 * fairy-light grove (the wreathed quad-end trees, TASK-479 C13) with the fireflies about.
 */
const KITE_HILL_CAM = '-62,20,152,-100,17,177';
const PROVING_NOON_CAM = '124,16,-112,100,9.5,-137';
const FAIRY_NIGHT_CAM = '-120,10.5,194,-132,9.6,202';

/**
 * TASK-507 (D-089) DevOps M25 cams: [id, title, cam, game hour, warm-up s]; raw `eye → target`,
 * seed 1001 (Emberpeak's east flank: funicular, smiths' lane, ore cableway; the onsen town on the
 * west bank, the geyser field south). `pnpm shots dev --only=D-devops-m25-east,…`.
 */
const DEVOPS_M25_CAMS: readonly (readonly [string, string, string, number, number])[] = [
  [
    'D-devops-m25-east',
    'Emberpeak east flank · funicular, lane, cableway (T1)',
    '290,40,20,226,12,-16',
    14,
    8,
  ],
  ['D-devops-funicular', 'Funicular switchbacks · DevOps (T2)', '258,24,-2,229,15,-17', 14, 8],
  [
    'D-devops-smiths-night',
    "Smiths' lane at night · hammers + sparks",
    '252,13,-2,241,8,-10',
    21.5,
    4,
  ],
  ['D-devops-onsen-town', 'Onsen town · stilt houses + capybaras', '150,12,-8,168,3,-22', 14, 6],
  ['D-devops-geysers', 'Geyser field · 17:30 shift end eruption', '205,16,-98,186,8,-76', 17.5, 3],
  [
    'D-devops-smiths-close',
    "Smiths' lane · trip hammers (T3)",
    '246.5,10.6,-6.2,242,8.6,-11.6',
    21.5,
    4,
  ],
  [
    'D-devops-funicular-turn',
    'Funicular car turning at a switchback',
    '246,15,-4,235.6,9.5,-11.8',
    6,
    5,
  ],
  // TASK-509a (D-091): the lava river down the windward slope (notch 210,-46 → lip 232,-86) and the
  // lava fall + steam delta at the lip, day and night
  [
    'D-lava-channel',
    'Lava river · notch to the windward lip (T1)',
    '262,46,-118,218,12,-60',
    14,
    6,
  ],
  ['D-lava-channel-night', 'Lava river at night (T1)', '262,46,-118,218,12,-60', 21.5, 6],
  ['D-lava-fall', 'Lava fall + steam delta (T2)', '248,11,-106,230,3,-82', 14, 6],
  ['D-lava-fall-night', 'Lava fall + steam delta at night (T2)', '248,11,-106,230,3,-82', 21.5, 6],
  // TASK-509c (D-093): the M26 lava pack placed (seed 1001: bridge 228.6,-76.8 over the carved bed,
  // deck 211,-30.6 on the rim, kiln 250,-16 by the smiths' lane, obsidian beach 245,-76, tug leading
  // the cargo ship off the pier head 159,23)
  ['D-m26-bridge', 'Ember bridge over the lava bed (T3)', '238,12,-88,228.6,7.4,-76.8', 14, 6],
  ['D-m26-bridge-night', 'Ember bridge at night (T3)', '238,12,-88,228.6,7.4,-76.8', 21.5, 6],
  ['D-m26-deck', 'Crater deck + stargazer (T3)', '220,40,-24,209,33.5,-32', 14, 6],
  // TASK-515: the couple on the deck benches, close (spot 211,-30.6), three beats (simt) and dusk
  ['D-m26-deck-couple-a', 'Crater deck couple a (T3)', '219,38,-21,211,34.2,-30.6', 14, 3],
  ['D-m26-deck-couple-b', 'Crater deck couple b (T3)', '219,38,-21,211,34.2,-30.6', 14, 6.5],
  ['D-m26-deck-couple-c', 'Crater deck couple c (T3)', '219,38,-21,211,34.2,-30.6', 14, 9.5],
  [
    'D-m26-deck-couple-dusk',
    'Crater deck couple dusk (T3)',
    '219,38,-21,211,34.2,-30.6',
    18.6,
    9.5,
  ],
  ['D-m26-kiln-night', 'Lava-glass kiln at night (T3)', '242,12.5,-9.5,250,7.8,-16', 21.5, 6],
  ['D-m26-obsidian', 'Obsidian beach · sea stacks + tide pool (T2)', '264,10,-93,246,2,-77', 14, 6],
  // TASK-513: the black-sand cove carved into the bluff there (floor origin 244.6,-76.2, out to sea
  // heading 5.48), three-quarter view from the shelf
  [
    'D-obsidian-cove',
    'Obsidian black-sand cove in the bluff (T2)',
    '257,13,-97.6,243,1.5,-75',
    16,
    6,
  ],
  ['D-m26-tug', 'Tug leading the cargo ship + smoke (T2)', '131,9,31,145,1.5,17', 14, 20],
];
/**
 * TASK-518 (D-097): the Beacon Rock M27 kit placed and moving, seed 2024 (summit terminal
 * 164,-106; stack pylons 139.4,-102 / 135.4,-127; far terminal 153.1,-150.8; dive tower
 * 136.8,-100.7 → pool 130,-97.5; transmitter 132.9,-125.7; sea billboard 151,4,-155.6; ON AIR
 * 157.1,17.7,-114.6 facing -x: TASK-523 moved it 3.1 u along the cliff, out of the cable
 * corridor). `simt` picks the moment: gondola 0 on the first span at 10 s, the diver in the air
 * at ~29.5 s, all five letters lit 1.6-8.3 s into each 9 s spell-out.
 */
const MARKETING_M27_CAMS: readonly (readonly [string, string, string, number, number])[] = [
  ['D-m27-cable', 'Cable car line over the sea stacks (T1)', '92,34,-150,148,14,-122', 14, 12],
  [
    'D-m27-gondola',
    'Gondola on the first span, close (T3)',
    '141,22.5,-94,149.4,20,-102.6',
    14,
    10,
  ],
  [
    'D-m27-onair-night',
    'ON AIR cliff neon at night (T2)',
    '128,20,-111.1,157.1,17.7,-114.6',
    21.5,
    6,
  ],
  [
    'D-m27-onair-seq',
    'ON AIR spelling out, 3 letters lit (T2)',
    '128,20,-111.1,157.1,17.7,-114.6',
    21.5,
    9.9,
  ],
  ['D-m27-dive', 'Dive tower: the diver in the air (T3)', '143,12,-79,133.4,10,-99.1', 15, 29],
  [
    'D-m27-dive-splash',
    'Dive tower: the splash in the pool (T3)',
    '134.5,6,-86,130.7,0.5,-98',
    15,
    31,
  ],
  ['D-m27-billboard', 'Sea billboard on the far stack (T2)', '139,8,-178,151,4,-155.6', 14, 6],
];
const MARKETING_M27_SHOTS: readonly ShotPreset[] = MARKETING_M27_CAMS.map(
  ([id, title, cam, time, simt]) => ({
    id,
    title,
    seed: 2024,
    cam,
    time,
    simt,
    quality: 'medium' as const,
    sets: ['dev' as const],
  }),
);
/**
 * TASK-526 (D-107): the Research M28 kit on seed 1001 (Star Stair foot 115.6,93.4 → switchbacks
 * 113.5,99.8 / 119.2,96.9 → top 118.2,100.2 at 15.3 u; dome 122,104; meridian dial 125.2,5.8,92.2;
 * rim decks 130.3,96.5 / 130.8,120). Raw cameras; re-pin when the layout moves.
 */
const RESEARCH_M28_CAMS: readonly (readonly [string, string, string, number, number])[] = [
  ['D-m28-stair', 'Star Stair: stone flights and teal lanterns (T2)', '102,17,84,117,10,98', 16, 6],
  [
    'D-m28-stair-night',
    'Star Stair at night: the lantern chain (T2)',
    '102,17,84,117,10,98',
    22.08,
    6,
  ],
  ['D-m28-sundial', 'Meridian dial at 12:00 (T2)', '127.5,13,83.5,125.2,6,92.2', 12, 6],
  ['D-m28-deck', 'Rim deck gazer (T3)', '137,9.5,93.5,130.3,6.8,96.5', 15, 6],
];
/**
 * TASK-541 (D-122): the Thrill Test Park, cams in the site's kit frame (`site:coaster:`, x across, z along
 * the rect, y up, scaled with the site), so they hold when the layout moves. Noon: `time=12&simt=4` = the
 * bot train entering the loop under the siren (the show is anchored there, render/coaster-motion.ts).
 */
const COASTER_CAM = (v: string): string => `site:coaster:${v}`;
const COASTER_SHOTS: readonly ShotPreset[] = (
  [
    // the train on the loop, close: from outside it and from the infield (seed 1001 = the 0.8 site); both
    // cams clear of the support lattice, the infield one low under the hoop toward the hangars (TASK-554)
    ['D-coaster-loop', '12,9,-10,4.8,4.2,1.2', 12, 5],
    ['D-coaster-loop-in', '-5,1.5,-3,4.6,5.2,1.4', 12, 5],
    // the track from T2 and from island distance (LOD1)
    ['D-coaster-far', '-60,38,-60,0,3,0', 15, 10],
    ['D-coaster-far1', '-130,90,-130,0,3,0', 15, 10],
    // bumper cars
    ['D-coaster-bumpers', '2,4.5,-13,0,0.6,-5', 14, 8],
    // ✓ lamps at night: dark while the dummy waits (+20 s), lit with the bots aboard (+60 s)
    ['D-coaster-lamp-off', '-17,6,-17,-7,3.2,-9', 21, 20],
    ['D-coaster-lamp-on', '-17,6,-17,-7,3.2,-9', 21, 60],
    // chain lift, the click ring at the last car
    ['D-coaster-lift', '-16,9,-4,-4,5,7', 10, 15],
    // the whole site, the loop face on (from the station side)
    ['D-coaster-site', '-30,18,18,0,3,0', 12, 5],
  ] as const
).map(([id, cam, time, simt]) => ({
  id,
  title: `Coaster ${id.slice(10)}`,
  seed: 1001,
  cam: COASTER_CAM(cam),
  time,
  simt,
  quality: 'medium' as const,
  width: 1280,
  height: 720,
  sets: ['dev'] as ShotSet[],
}));
/**
 * TASK-547 (D-125): the Data Lake surface, cams in the lake's frame (`site:dataLake:`, x across, z along
 * the long axis, y over the water), so they hold when the layout moves. `near` = close up, `far` = about
 * the W7 distance and further; `pools` (Tech Park, raw) and `none` (seed 186 has no lake) stay unchanged.
 */
const LAKE_CAM = (v: string): string => `site:dataLake:${v}`;
const LAKE_NEAR = LAKE_CAM('15,9,-9,0,0,0');
const LAKE_FAR = LAKE_CAM('42,24,-30,0,0,0');
const POOLS_CAM = '-105.73,24,172,-105.73,5,150';
const LAKE_SHOTS: readonly ShotPreset[] = (
  [
    ['D-lake-noon', 'Data Lake noon', 1001, LAKE_NEAR, 12, 'medium'],
    ['D-lake-dusk', 'Data Lake dusk', 1001, LAKE_NEAR, 19.4, 'medium'],
    ['D-lake-night', 'Data Lake night', 1001, LAKE_NEAR, 21, 'medium'],
    ['D-lake-far-noon', 'Data Lake far noon', 1001, LAKE_FAR, 12, 'medium'],
    ['D-lake-far-dusk', 'Data Lake far dusk', 1001, LAKE_FAR, 19.4, 'medium'],
    ['D-lake-far-night', 'Data Lake far night', 1001, LAKE_FAR, 21, 'medium'],
    ['D-lake-low-noon', 'Data Lake low noon', 1001, LAKE_NEAR, 12, 'low'],
    ['D-lake-low-night', 'Data Lake low night', 1001, LAKE_NEAR, 21, 'low'],
    ['D-lake-high-night', 'Data Lake high night', 1001, LAKE_NEAR, 21, 'high'],
    ['D-lake-pools', 'Tech Park pools', 1001, POOLS_CAM, 12, 'medium'],
    ['D-lake-pools-night', 'Tech Park pools night', 1001, POOLS_CAM, 21, 'medium'],
    ['D-lake-none', 'Coding, a seed with no lake', 186, 'island:Millbrook', 21, 'medium'],
  ] as const
).map(([id, title, seed, cam, time, quality]) => ({
  id,
  title,
  seed,
  cam,
  time,
  simt: 8,
  quality,
  width: 1280,
  height: 720,
  deltaT: 2,
  sets: ['dev'] as ShotSet[],
}));
/**
 * TASK-545 (D-124): the Bot Foundry, Drone Port, test track and Data Lake, cams in each site's anchor frame
 * (`site:`: x across, z along the site's heading, y up), so they hold when the layout moves. Foundry frame:
 * +z = belt toward the exit end; the arms and crates at -x.
 */
const FOUNDRY_SHOTS: readonly ShotPreset[] = (
  [
    ['D-foundry-line', 'site:foundryYard:16,9,-2,0,1,1', 9, 2.4],
    ['D-foundry-arm', 'site:foundryYard:5,5.5,-4.5,-0.5,1,-1.2', 10, 2.1],
    ['D-foundry-hop', 'site:foundryYard:8,3.5,18,0.5,1,10.5', 10, 2.2],
    ['D-port-park', 'site:dronePort:-11,6,-11,0,1.5,2', 10, 18],
    ['D-track', 'site:botTrackYard:14,11,-8,0,0.6,1.5', 11, 29.7],
    ['D-lake-day', 'site:dataLake:-14,9,-16,0,1,0', 14, 8],
    ['D-lake-pavilion', 'site:lakePavilion:7,5.5,-6,0,1.2,0', 21, 8],
  ] as const
).map(([id, cam, time, simt]) => ({
  id,
  title: `Coding M33 ${id.slice(2)}`,
  seed: 1001,
  cam,
  time,
  simt,
  quality: 'medium' as const,
  width: 1280,
  height: 720,
  sets: ['dev'] as ShotSet[],
}));
/**
 * TASK-536 (D-126): the Carnival Pier from the sea, in the boardwalk's frame (`site:carnivalDeck:`, z =
 * the pier heading, x across it), so it survives a layout change. The Rock's campus is cut (a frame
 * holding it costs 340+ calls), the T-head and the ferry in front, the wheel and the screen behind.
 */
const CARNIVAL_CAM = (v: string): string => `site:carnivalDeck:${v}`;
const CARNIVAL_CAMS = {
  front: CARNIVAL_CAM('-6,26,58,0,0,-2'),
  arrival: CARNIVAL_CAM('10,22,36,12,0,0'),
};
/**
 * Dev frames: the arrival as a strip of stills (seed 1001: the ferry stops at sim ≈ 40 s, dwells 8 s), the
 * wheel at two times a second apart in and out of its boost, the deck close and at night.
 */
const CARNIVAL_SHOTS: readonly ShotPreset[] = (
  [
    ['D-carnival-in', CARNIVAL_CAMS.arrival, 13, 36],
    ['D-carnival-0', CARNIVAL_CAMS.arrival, 13, 40.2],
    ['D-carnival-1', CARNIVAL_CAMS.arrival, 13, 40.85],
    ['D-carnival-2', CARNIVAL_CAMS.arrival, 13, 43],
    ['D-carnival-3', CARNIVAL_CAMS.arrival, 13, 46.5],
    ['D-carnival-4', CARNIVAL_CAMS.arrival, 13, 52],
    ['D-carnival-5', CARNIVAL_CAMS.arrival, 13, 60],
    // the pre-TASK-554 arrival cam: at dusk the lit ritual costs ~30 calls more, the new cam reads 309 here
    ['D-carnival-dusk', CARNIVAL_CAM('-20,3,14,10,3.5,0'), 19.5, 41.35],
    ['D-carnival-deck', CARNIVAL_CAM('-7,3.5,9,2,2.5,0'), 12, 8],
    ['D-carnival-night', CARNIVAL_CAMS.front, 22, 8],
    ['D-carnival-arm', CARNIVAL_CAM('20,10,32,18,0,4'), 11, 8],
  ] as const
).map(([id, cam, time, simt]) => ({
  id,
  title: `Carnival ${id.slice(11)}`,
  seed: 1001,
  cam,
  time,
  simt,
  quality: 'medium' as const,
  width: 1280,
  height: 720,
  sets: ['dev'] as ShotSet[],
}));
/** TASK-534 (D-118): seed 1001 cams round the Research Tide-Lab harbour. */
/** Colour Wharf (TASK-537): `site:` cams in the pier's frame (+z out to sea), seed 1001 mirrored by the arm. */
const WHARF_CAM = (v: string): string => `site:harbourPier1@design:${v}`;
const WHARF_CAMS = {
  day: WHARF_CAM('38,19,12,13,0.5,-13'),
  dusk: WHARF_CAM('38,17,17,11,0.5,-12'),
  arrival: WHARF_CAM('4,15.5,25,4.5,0.5,-3'),
} as const;
const WHARF_SHOTS: readonly ShotPreset[] = (
  [
    // the whole harbour from above (any seed: the cam does not depend on the arm's side)
    ['D-wharf-harbour', WHARF_CAM('6,46,6,6,0,-8'), 11, 6],
    // the row's doors from the lagoon
    ['D-wharf-row', WHARF_CAM('19,9,-2,22,0.5,-16'), 11, 6],
    ['D-wharf-row-dusk', WHARF_CAM('19,9,-2,22,0.5,-16'), 19, 6],
    // the pavilion astride the pier, a pot close up
    ['D-wharf-pavilion', WHARF_CAM('-7,8.5,4,0,1,-5'), 11, 6],
    ['D-wharf-pot', WHARF_CAM('15,2.6,-8,14,0.6,-12'), 11, 6],
    // the ritual in steps: the call at sim 124.6 (dwell 8 s): before, first lights, all lit, fading
    ['D-wharf-call-0', WHARF_CAMS.arrival, 18.5, 122],
    ['D-wharf-call-1', WHARF_CAMS.arrival, 18.5, 126],
    ['D-wharf-call-2', WHARF_CAMS.arrival, 18.5, 131],
    ['D-wharf-call-3', WHARF_CAMS.arrival, 18.5, 137.5],
    ['D-wharf-call-4', WHARF_CAMS.arrival, 18.5, 141],
    // the lantern boat: moored, leaving, past the tip, on the ring
    ['D-wharf-boat-0', WHARF_CAMS.dusk, 19, 148],
    ['D-wharf-boat-1', WHARF_CAMS.dusk, 19, 156],
    ['D-wharf-boat-2', WHARF_CAMS.dusk, 19, 164],
    ['D-wharf-boat-3', WHARF_CAM('10,40,50,10,0,12'), 21, 180],
  ] as const
).map(([id, cam, time, simt]): ShotPreset => ({
  id,
  title: `Colour Wharf · ${id.slice(8)}`,
  seed: 1001,
  cam,
  time,
  simt,
  quality: 'medium',
  sets: ['dev'],
}));
const TIDE_LAB_CAMS = {
  noon: '74,30,82,88,0,99',
  dusk: '56,18,140,82,2.5,118',
} as const;
const TIDE_LAB_SHOTS: readonly ShotPreset[] = (
  [
    // the whole harbour from the ferry's side
    ['D-tide-harbour', '52,26,128,88,1,112', 11, 6],
    // T-head, seal, vessel + moored sub, kiosks on the pier root
    ['D-tide-head', '66,10,116,84,1,116', 7, 4],
    ['D-tide-kiosks', '84,7,124,93,1.5,116', 10, 4],
    // the lab + its pier, the ferry just in: lights, keeper, flash
    ['D-tide-lab', '74,6,138,86,2,128', 10, 229],
    // the ruins close, the sub on its way out and at the dive
    ['D-tide-ruins', '80,12,92,88,-0.5,97', 12, 6],
    ['D-tide-sub-out', '56,20,116,80,0,100', 8.4, 8],
    ['D-tide-sub-dive', '64,10,84,78,0,88', 9, 3],
    ['D-tide-night', '60,16,140,84,3,116', 22, 6],
  ] as const
).map(([id, cam, time, simt]) => ({
  id,
  title: `Tide-Lab ${id.slice(7)}`,
  seed: 1001,
  cam,
  time,
  simt,
  quality: 'medium',
  sets: ['dev'],
}));

const RESEARCH_M28_SHOTS: readonly ShotPreset[] = RESEARCH_M28_CAMS.map(
  ([id, title, cam, time, simt]) => ({
    id,
    title,
    seed: 1001,
    cam,
    time,
    simt,
    quality: 'medium' as const,
    sets: ['dev' as const],
  }),
);
/**
 * TASK-714 (D-239): the hillside works on seeds 1001 and 42: signal ring, delivery line, Star Stair
 * cypresses. Raw cameras; re-pin when the layout moves.
 */
const HILLWORKS_SHOTS: readonly ShotPreset[] = (
  [
    ['D-hill-ring', 1001, '-6,37,30,26,16,-1', 10],
    ['D-hill-ring-night', 1001, '-6,37,30,26,16,-1', 21],
    ['D-hill-mast', 1001, '3,20.5,3,15,18.6,-4', 10],
    ['D-hill-mast-night', 1001, '3,20.5,3,15,18.6,-4', 21],
    ['D-hill-line', 1001, '232,38,24,203,19,-15', 14],
    ['D-hill-line-night', 1001, '232,38,24,203,19,-15', 21],
    ['D-hill-stage', 1001, '216,38,-6,206,31,-19', 14],
    ['D-hill-stage-night', 1001, '216,38,-6,206,31,-19', 21],
    ['D-hill-release', 1001, '206,17,10,197,10,-5', 14],
    ['D-hill-stair', 1001, '104,17,82,116,10,98', 16],
    ['D-hill-ring-42', 42, '-4,37,48,-36,16,18', 10],
    ['D-hill-line-42', 42, '66,36,-178,45,18,-210', 14],
    ['D-hill-line-42-night', 42, '66,36,-178,45,18,-210', 21],
    ['D-hill-stair-42', 42, '-150,20,68,-164,10,83', 16],
  ] as const
).map(([id, seed, cam, time]) => ({
  id,
  title: `Hillside works ${id.slice(7)}`,
  seed,
  cam,
  time,
  simt: 6,
  quality: 'medium' as const,
  sets: ['dev' as const],
}));
const DEVOPS_M25_SHOTS: readonly ShotPreset[] = DEVOPS_M25_CAMS.map(
  ([id, title, cam, time, simt]) => ({
    id,
    title,
    seed: 1001,
    cam,
    time,
    simt,
    quality: 'medium' as const,
    sets: ['dev' as const],
  }),
);

/**
 * TASK-663 (M52): Horseshoe Harbour, the Marketing marina town, in the basin's frame (`site:marinaBasin:`,
 * z = the mouth heading out to sea, x across, scale 1 u). Seed 1001; the wide frame is expected to be heavy.
 */
const HORSESHOE_CAM = (v: string): string => `site:marinaBasin:${v}`;
const HORSESHOE_WOW: readonly ShotPreset[] = (
  [
    ['W-horseshoe-day', 'Horseshoe Harbour · day', HORSESHOE_CAM('0,60,55,0,0,-6'), 11],
    ['W-horseshoe-quay', 'Horseshoe Harbour · quay', HORSESHOE_CAM('0,3.2,6,0,1.8,-24'), 13],
    ['W-horseshoe-dusk', 'Horseshoe Harbour · dusk', HORSESHOE_CAM('0,22,38,0,0,-2'), 19],
    ['W-horseshoe-night', 'Horseshoe Harbour · night', HORSESHOE_CAM('0,22,38,0,0,-2'), 22],
  ] as const
).map(([id, title, cam, time]) => ({
  id,
  title,
  seed: 1001,
  cam,
  time,
  simt: 6,
  quality: 'medium' as const,
  width: 1920,
  height: 1080,
  sets: ['wow'] as ShotSet[],
}));
const HORSESHOE_DEV: readonly ShotPreset[] = (
  [
    ['D-horseshoe-row', 'Horseshoe row', HORSESHOE_CAM('0,4,-2,-6,3,-22'), 12],
    ['D-horseshoe-mouth', 'Horseshoe mouth', HORSESHOE_CAM('0,6,34,0,2,12'), 12],
    ['D-horseshoe-wide', 'Horseshoe wide', HORSESHOE_CAM('0,150,120,-30,0,-22'), 12],
  ] as const
).map(([id, title, cam, time]) => ({
  id,
  title,
  seed: 1001,
  cam,
  time,
  simt: 6,
  quality: 'medium' as const,
  width: 1280,
  height: 720,
  sets: ['dev'] as ShotSet[],
}));

export const SHOT_PRESETS: readonly ShotPreset[] = [
  // ---- bible wow shots (1920×1080, medium quality)
  {
    id: 'W1',
    title: 'Postcard',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    mask: true,
    sets: ['wow'],
  },
  {
    id: 'W2',
    title: 'Golden Harbor',
    seed: 1001,
    cam: 'dock',
    time: 17.75,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    mask: true,
    sets: ['wow'],
  },
  {
    id: 'W3',
    title: 'Lantern Night',
    seed: 1001,
    cam: 'village',
    time: 22,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W4',
    title: 'Beacon',
    // TASK-396: the ×1.7 lighthouse (TASK-393) left the `island:` fit (island sphere only), so a
    // raw T1 look from the north-west at 140 u: Beacon Rock in the left third, the whole lighthouse
    // against the night sky, two sea stacks and the lit landing; `simt` 3 puts the beam broadside
    seed: 2024,
    cam: '108.6,57.5,4.27,196.3,26,-100.23',
    time: 21.5,
    simt: 3,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W5',
    title: 'Forge & Steam',
    // DevOps (TASK-380): campus framing — steaming cooling towers, the terraced data centers on
    // the cone, crater steam, warm afternoon light. A low horizon look (raw cam over the west
    // shore) measured 281–373 calls on medium (other islands at T2 + shadows) > D-028 255.
    seed: 1001,
    cam: 'village:devops',
    time: 13,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W6',
    title: 'QA Test Factory',
    // QA (TASK-401, was the TASK-380 lagoon): the raised factory plateau on its earth walls, the
    // yard with sawtooth hangars, conveyor bridges and the loop track, the check tower. TASK-484:
    // from the east at 15:00 (raw), the sun behind the camera on the R3-14 white-mint-yellow hangar
    // walls; the slalom buoys, grandstand and rim hammock in frame (the noon village look was flat)
    seed: 4004,
    cam: '-112,50,-129,-172,7,-107',
    time: 15,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W7',
    title: 'Turbine Morning',
    // Coding (TASK-380): low over the tech park toward the wind turbines and solar rows, morning
    // haze behind; the blades turn between the two frames
    seed: 1001,
    cam: W7_CAM,
    time: 6.75,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    deltaT: 0.5,
    sets: ['wow'],
  },
  {
    id: 'W8',
    title: 'Macro Shore',
    seed: 1001,
    cam: MACRO_CAM,
    time: 14,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    deltaT: 2,
    sets: ['wow'],
  },
  {
    id: 'W9',
    title: 'Observatory University',
    // TASK-402b (was the Lonely Palm / Biodome hero): a low look from the east-north-east, the
    // summit observatory against the evening sky over the base pods, glasshouses and dishes
    seed: 1001,
    cam: W9_CAM,
    time: 18.75,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W10',
    title: 'Rainy Grove',
    // Design (TASK-380): the Atelier Tree over the atelier glade and sculpture garden, in the rain
    seed: 6006,
    cam: 'village:design',
    time: 13,
    weather: 'rain',
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W11',
    title: 'Concept',
    // M17b (TASK-390…392): the low 3/4 "concept art" look over the whole archipelago, where island
    // walls and landmarks overlap in depth: the fitted `postcard` pose the intro ends on (TASK-392).
    seed: 1001,
    cam: 'postcard',
    time: 15.5,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W13',
    title: 'Falls',
    // M17b (TASK-395): from the sea, a Mossgrove waterfall off the bluff lip into its foam disc
    // and mist (seed 1001, raw `eye → target`; re-pin when the layout changes); the flow scrolls
    // between the two frames
    seed: 1001,
    cam: '-32.07,13,-146.16,-63.87,4.1,-168.26',
    time: 10.5,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    deltaT: 0.5,
    sets: ['wow'],
  },
  {
    id: 'W14',
    title: 'Campus Golden Hour',
    // TASK-402b: Observatory University from the east at golden hour, over the base pods and the
    // glasshouses to the parterre garden, the quad and the summit observatory with its dishes;
    // open sea behind (no other campus in frame, D-028 calls)
    seed: 1001,
    cam: W14_CAM,
    time: 17.75,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W15',
    title: 'Relay Night',
    // TASK-450/453a: the Launch Day Relay from the W11 postcard pose at 21:00 (+105 s: the airship has left the top edge, the beam island and QA tick lit; was +45 s, airship 85% cropped; HQ, DevOps,
    // QA and Coding still glowing, Marketing's flash on top); same frame as W11
    seed: 1001,
    cam: 'postcard',
    time: 21,
    simt: 105,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W16',
    title: 'Harbour Guild Morning',
    // TASK-450: the Harbour Guild at 09:00 (the fog burns off after 08:30; earlier it greys the
    // frame), low over the bay (raw): the pier root with awning + timetable, crates, pennant
    // lines and banners as the subject, the whole clock tower behind it. TASK-478 re-frame (the
    // TASK-466 plaza moved the pier root out of the old look and parked a balloon on the tower
    // crown): from over the bay north-west of the pier, the ferry office / awning at the pier root
    // in front, gates and pennant lines on the plaza, the clock tower whole with sky above it
    seed: 1001,
    // TASK-505 (D-085): the marina's masts crowded the lower frame; 8 u higher and 3 u further out
    cam: '-56.77,24,29.1,-43.77,6,-20.9',
    time: 9,
    simt: 15,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W17',
    title: 'Jewel Tree Night',
    // TASK-450: Design at night, the Atelier Tree's canopy vitray lit from inside (D-stained-night pose)
    seed: 1001,
    cam: '-117.87,52,-144.72,-91.87,33,-154.72',
    time: 21,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W18',
    title: 'UV Bug Hunt',
    // QA at night (21:30): the loop track and yard rim lit violet by the UV lamp posts (UV pools,
    // TASK-440), the "BUGS: 0" scoreboard, dummy on its bench, stamp desk and clipboard wall at the
    // Hall of Checks with its lit tick badges. The 16:00 green-light framing never read as a postcard
    // (empty lawn, tiny flag), so the QA hero is the night hunt.
    seed: 1001,
    cam: '83.1,27,-153.6,97.1,7,-171.6',
    time: 21.5,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W19',
    title: 'Prism Hour',
    // TASK-450: Design at 17:30 (raw). TASK-470 re-frame: the TASK-467 Glass Conservatory took the
    // glade and the old north-east look had the Atelier Tree in front of it; now from the
    // north-north-west, sun on the right: the conservatory whole beside the tree, the glasshouse
    // row behind, the spray rainbow off the west bluff on the left, the balloon above the tree
    seed: 1001,
    cam: '-134,50,-94,-112,26,-160',
    time: 17.5,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  // ---- M20 wow shots (TASK-470): the HQ Seven Gates and the Design Glass Conservatory
  {
    id: 'W20',
    title: 'Compass Star',
    // The HQ compass mosaic (TASK-468 ground art) from above: the seven culture-coloured rays and
    // the gates at the street mouths, clock tower, stalls, bay sand on the left (refined
    // D-compass-top: centred on the plaza + gates, 82 u up)
    seed: 1001,
    cam: '-45,82,-11.52,-44,1.4,-34.52',
    time: 15.5,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W21',
    title: 'Conservatory Prism Hour',
    // Design's Glass Conservatory at golden hour (seed 6006: three prism arches on its Prism Walk,
    // 1001 has one) from behind the conservatory looking down the walk to the sea: the faceted
    // dome in front, the glasshouse rainbow row, two arches with their rainbow pools thrown away
    // from the sun, the Atelier Tree, two spray rainbows and open sea behind (≈ 160 calls)
    seed: 6006,
    cam: '96,52,-118,128,16,-170',
    time: 17.75,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W22',
    title: 'Seven Gates Night',
    // HQ at 21:00 +5 s, HQ's turn in the Launch Day Relay: the compass plaza lit warm, gate
    // lanterns at the street mouths, the clock tower and the post yard; the semaphore on the
    // summit sits off-frame (66 u from the plaza: a frame holding both reads as dark, empty land)
    seed: 1001,
    cam: '-40.33,55,25.04,-24.33,4,-24.96',
    time: 21,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  // ---- M22 wow shots (TASK-484): the five-island quick wins
  {
    id: 'W23',
    title: 'Rim Walk Afternoon',
    // QA from the sunny south-east (15:00): the Q6 rim walkway (dark safety rubber, yellow-black
    // hazard posts, mint rails) round the plateau lip, the Q18 palm rim inland of it, the repainted
    // hangars and the check tower (≈ 220 calls; a lower look takes in the archipelago, 330–380)
    seed: 1001,
    cam: '178,55,-188,118,4,-160',
    time: 15,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W24',
    title: 'Lantern Zigzag',
    // DevOps Release Night (21:00 +5 s) from the W5 side: the D12 switchback lantern roads up the
    // cone in warm pools, the D5 watch tower's red beacon at the summit, container LED strips and
    // the lit harbour sheds, the steam plume lit from the crater
    seed: 1001,
    cam: '167.63,52,22.9,193.63,19,-45.1',
    time: 21,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W25',
    title: 'Carpet Night',
    // Marketing at 20:00 (seed 2024): the M7 red-carpet boulevard with its gold trim across Beacon
    // Rock's top, seen across it from the north (TASK-485: from the bay side the giant screen at the
    // boulevard's lee end hid half the carpet), the lit giant screen end-on, billboards and bulb
    // strings, the lighthouse with its beam, a sea-stack transmitter, the fair's wheel and searchlights
    seed: 2024,
    cam: '170,64,-84,182,21,-115',
    time: 20,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W26',
    title: 'Test Firing Noon',
    // Research 12:00 +2.6 s (the 4 s test firing, steam near its peak): from high over the sea to
    // the south-east, the R13 launch gantry and rocket on the headland pad with the trench steam
    // rolling out (lower centre-right, the radio dish beside it), the R12 hedge-maze parterres and
    // armillary across the middle, the observatory hill, and the R17 belfry tower, faculty hall and
    // quad behind (TASK-551: the old low cam from the south-west hid the gantry behind the bluff)
    seed: 1001,
    cam: '157,41,137,120,5,109',
    time: 12,
    simt: 2.6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W15b',
    title: 'Relay Wave',
    // TASK-490 (W:B1 + W:B6): the postcard at 21:00 +11 s, DevOps' step: the skerry beacons and the
    // Marketing lighthouse sweep one after another (1 s lag in route order), the signal lamps sit on
    // the island peaks and DevOps' lamp throws its first flash toward QA
    seed: 1001,
    cam: 'postcard',
    time: 21,
    simt: 11.2,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W15c',
    title: 'Harbour Fireworks',
    // TASK-490 (W:G7): 22:01 (the relay and the Comet Night are over) +14.9 s into the show, from the
    // sea south of the Harbour Guild: the finale shells over the bay (TASK-496: low and far enough that
    // their mirror image on the open water below shares the frame), the island's lit quay between (raw)
    seed: 1001,
    cam: '-32.01,2.2,274.81,-32.01,7,9.81',
    time: 21,
    simt: 99.9,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'D-fireworks-rain',
    title: 'Harbour Fireworks cancelled in rain (W15c clock)',
    // TASK-490: the show is cancelled in rain — the W15c frame under rain has no shells
    seed: 1001,
    cam: '-32.01,8,199.81,-32.01,38,9.81',
    time: 21,
    simt: 99.9,
    weather: 'rain',
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'W15d',
    title: 'Skerry Beacon',
    // TASK-490 (W:B1): a mini lighthouse on a south skerry at 23:00 (raw; TASK-511: the grown HQ moved
    // the islets, now the skerry at -110,-63), its beam sweeping the sea,
    // the island lights behind it
    seed: 1001,
    cam: '-136,34,-28.3,-108,8,-66.3',
    time: 23,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W15e',
    title: 'Signal Lamp',
    // TASK-490 (W:B6): the Wind Gardens' signal lamp on its peak at 21:00 +31 s (Coding's step, first
    // flash; TASK-496: seen from the side) — its beam's light front reaching across the sea to the next
    // island of the chain, Marketing's Beacon Rock (raw)
    seed: 1001,
    cam: '30,120,120,-150,15,85',
    time: 21,
    simt: 31.35,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W27',
    title: 'Constellation Night',
    // TASK-491 (W:G4): Comet Night (22:00 +30 s, lines lifted) from the sea between HQ and the
    // Star Academy, looking up over Research at its own constellation, the Telescope (the target sits
    // 300 u out so the view stays tier 1: a 100 u target put it at 850k tris)
    seed: 1001,
    cam: '50,18,45,256,60,259',
    time: 22,
    simt: 30,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W28',
    title: 'Whale Surfacing',
    // 17:45 +0.5 s: the whale's cape pass (TASK-489, D-070), 8.5 s into its surfacing, spout in the air.
    // TASK-494: the overview left the whale a few pixels at the corner, so this is a raw cam 34° down from the
    // north-east: the whale facing us in the open water with its spout, the Research cape beside it for scale
    seed: 1001,
    cam: '234,62,44,174,0,116',
    time: 17.75,
    simt: 0.5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W28b',
    title: 'Whale Blow',
    // TASK-489: the same cape pass close up (raw, looking down 32° from in front of the whale, TASK-494): its
    // round face, flippers, tail and the soft spout column
    seed: 1001,
    cam: '226,28,76,198,0,110',
    time: 17.75,
    simt: 0.5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },

  // ---- dev set (960×540) + ci subset (640×360)
  {
    id: 'D-overview',
    title: 'Overview 1001',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    sets: ['ci', 'dev'],
  },
  {
    id: 'D-overview2',
    title: 'Overview 42',
    seed: 42,
    cam: 'overview',
    time: 15,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-island',
    title: 'Island',
    seed: 1001,
    cam: 'island:Hearthholm',
    time: 15,
    simt: 2,
    sets: ['ci', 'dev'],
  },
  {
    id: 'D-village',
    title: 'Village',
    seed: 1001,
    cam: 'village',
    time: 15,
    simt: 2,
    sets: ['dev'],
  },
  { id: 'D-dock', title: 'Dock', seed: 1001, cam: 'dock', time: 15, simt: 2, sets: ['dev'] },
  {
    id: 'D-shore',
    title: 'Shore',
    seed: 1001,
    // TASK-396: the `shore` orbit looks through the taller clocktower; a raw 40 u look west over
    // the kiosk sandbar, its foam bands and the ferry pier (tower just out of frame, right)
    cam: '-19.98,21,1.27,-54.58,1,1.27',
    time: 14,
    simt: 2,
    deltaT: 2,
    sets: ['ci', 'dev'],
  },
  {
    id: 'D-macro',
    title: 'Macro',
    seed: 1001,
    cam: MACRO_CAM,
    time: 14,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-golden',
    title: 'Golden hour',
    seed: 1001,
    cam: 'dock',
    time: 17.75,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-night',
    title: 'Night',
    seed: 1001,
    cam: 'village',
    time: 22,
    simt: 2,
    sets: ['ci', 'dev'],
  },
  {
    id: 'D-rain',
    title: 'Rain',
    seed: 1001,
    cam: 'island:Hearthholm',
    time: 13,
    weather: 'rain',
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-fog',
    title: 'Fog',
    seed: 1001,
    cam: 'overview',
    time: 6.75,
    weather: 'fog',
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-sheep',
    title: 'Sheep at T2',
    seed: 1001,
    // sheep graze the Design meadows since TASK-379 (none on Coding)
    cam: 'village:design',
    time: 10,
    simt: 6,
    deltaT: 3,
    sets: ['dev'],
  },
  {
    id: 'D-mill',
    title: 'Millbrook',
    seed: 1001,
    cam: 'island:Millbrook',
    time: 10,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-beacon',
    title: 'Beacon Rock',
    seed: 1001,
    cam: 'island:Beacon Rock',
    time: 16,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-ember',
    title: 'Emberpeak',
    seed: 42,
    cam: 'island:Emberpeak',
    time: 11,
    simt: 4,
    sets: ['dev'],
  },
  {
    id: 'D-lagoon',
    title: 'Palmlagoon',
    seed: 1001,
    cam: 'island:Palmlagoon',
    time: 12,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-grove',
    title: 'Mossgrove',
    seed: 1001,
    cam: 'island:Mossgrove',
    time: 13,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-mobile',
    title: 'Mobile 390×844',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    width: 390,
    height: 844,
    sets: ['dev'],
  },
  // ---- Phase 3 campuses (TASK-309): one village framing per department (findIsland matches the
  // theme id), a T3 desk close-up over the Coding dev office (front opening, typing bots) and a
  // night campus (screens and rack LEDs glow).
  ...CAMPUS_THEMES.map(([theme, name]): ShotPreset => ({
    id: `D-campus-${theme}`,
    title: `Campus · ${name}`,
    seed: 1001,
    // TASK-402b: the Research campus is big enough for the village fit again (was a raw cam on
    // the TASK-400 crater)
    cam: `village:${theme}`,
    time: 14,
    simt: 2,
    sets: ['dev'],
  })),
  {
    id: 'D-desk',
    title: 'Desk · Coding',
    seed: 1001,
    // seed 1001 devPod at (91.1, 20.4) (door facing SE, seated workers on low and medium): from outside its front, ~6 u (T3)
    cam: DESK_CAM,
    time: 14,
    simt: 2,
    deltaT: 0.2,
    sets: ['dev'],
  },
  {
    id: 'D-pool-ducks',
    title: 'Pool · duck family (Coding)',
    seed: 1001,
    // seed 1001: the family paddles on the pool centred (110.4, 4.6), not its twin at (101.5, -4); steep T3 look down
    // (TASK-402b: the seed 1001 layout moved 16.54 u in −z)
    cam: '-105.73,15,158.32,-105.73,5.4,153.92',
    time: 11,
    simt: 3,
    // low has no ducks (LIFE_PLAN.low.ducks = 0), the dev set defaults to low
    quality: 'high',
    sets: ['dev'],
  },
  {
    id: 'D-puffins-ledge',
    title: 'Ledge · puffin colony (Marketing)',
    seed: 1001,
    // TASK-332: the colony stands on a bare Media Rock coast shelf at about (-221.5, 4, -32.5) (planPuffinLedges,
    // the sea is to -z); low has no puffins (LIFE_PLAN.low.puffins = 0). Re-pin if the seed 1001 layout changes.
    cam: '-217.5,6.4,-40.5,-221.5,4.6,-32.5',
    time: 14,
    simt: 12,
    deltaT: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  // Sky craft close looks (TASK-404). Raw cams aimed at the closed-form orbit position at simt 2
  // (seed 1001, medium): balloon 0 at (66.4, 60.6, -7.1), the airship at (-144.4, 96, 54.5) heading
  // ≈ +z, seen from its +x flank. Re-pin if `skyCraftPaths` or the seed layout changes.
  {
    id: 'D-sky-craft',
    title: 'Sky craft · steampunk balloon (day)',
    seed: 1001,
    cam: '-120.03,63,161.05,-144.03,58,134.95',
    time: 12,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-basket',
    title: 'Sky craft · basket, burner and sandbags',
    seed: 1001,
    cam: '-124.43,67,158.05,-144.03,51.5,134.95',
    time: 12,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-airship',
    title: 'Sky craft · steampunk airship (day)',
    seed: 1001,
    cam: '-111.47,88,-152.72,-95.87,94,-188.72',
    time: 15,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-night',
    title: 'Sky craft · lit windows and burner flame (night)',
    seed: 1001,
    cam: '-111.47,88,-152.72,-95.87,94,-188.72',
    time: 22,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-balloon-night',
    title: 'Sky craft · burner flame (night)',
    seed: 1001,
    cam: '-120.03,63,161.05,-144.03,58,134.95',
    time: 22,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  // TASK-441 sky culture: every balloon belongs to a culture (gores = its accent, basket flies its
  // pennant); cams are on the balloon's local +z flank (pennants face +-z) at 30 u, seed 1001 t = 2.
  // Re-pin if `skyCraftPaths` or the seed layout changes.
  {
    id: 'D-sky-hype',
    title: 'Hype Fleet · Star Academy balloon, star pennant',
    seed: 1001,
    cam: '-201.92,46.1,-1.26,-196.72,44,-37.76',
    time: 12,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-hype-hq',
    title: 'Hype Fleet · Harbour Guild balloon, swallowtail pennant',
    seed: 1001,
    cam: '82.75,37,-71.37,113.25,35,-46.87',
    time: 12,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-orchestrator',
    title: 'Orchestrator airship · seven-pennant tail string (day)',
    seed: 1001,
    cam: '-82.77,97.6,-224.12,-101.67,99.6,-210.32',
    time: 15,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-sky-fleet',
    title: 'Hype Fleet · four balloons over the archipelago',
    seed: 1001,
    cam: 'overview',
    time: 12,
    simt: 2,
    quality: 'medium',
    sets: ['dev'],
  },
  // Launch Show: 17:30 + 8 s the launch balloon inflates beside the Carnival mast; 24 s later it is
  // lifting off toward the fleet orbit (culture clock runs on sim time under freeze).
  {
    id: 'D-sky-launch',
    title: 'Launch Show · balloon inflating at the mast, then lifting off',
    seed: 1001,
    cam: '-229.02,5,37.74,-239.02,19,9.74',
    time: 17.5,
    simt: 8,
    deltaT: 24,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-night',
    title: 'Test Factory night · QA',
    // TASK-401: hangar windows, sawtooth glazing and the check sign lit
    seed: 1001,
    cam: 'village:qa',
    time: 22,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-devops-campus',
    title: 'Ember Works · DevOps',
    // TASK-405: high from the south-west so the three facilities share the frame: data center
    // terraces (left), the harbour quay (centre), the foundry step (right, past the cone)
    seed: 1001,
    cam: DEVOPS_CAM,
    time: 15,
    simt: 6,
    sets: ['dev'],
  },
  {
    id: 'D-devops-terraces',
    title: 'Data center terraces · DevOps',
    // density pass: the two data center levels, the cooling towers, lodges and sheds around them
    seed: 1001,
    cam: DEVOPS_TERRACE_CAM,
    time: 11,
    simt: 6,
    sets: ['dev'],
  },
  {
    id: 'D-devops-harbour',
    title: 'Deployment harbour · DevOps',
    // TASK-405: T2 over the quay: gantry crane, stacks, control tower, rack sheds + belt, ships
    seed: 1001,
    cam: DEVOPS_HARBOUR_CAM,
    time: 10,
    simt: 6,
    sets: ['dev'],
  },
  {
    id: 'D-devops-night',
    title: 'Ember Works night · DevOps',
    // TASK-405: furnace mouths, lava troughs, forge coals, tower cab and cottage windows lit
    seed: 1001,
    cam: DEVOPS_CAM,
    time: 22,
    simt: 6,
    sets: ['dev'],
  },
  {
    id: 'D-marketing-campus',
    title: 'Media Rock terraces · Marketing',
    // TASK-403: from the lee sea, the stack stepping down — summit boulevard and giant screen,
    // the campus ledges (antenna, offices, shops), the fair ground with the ferris wheel. Raw
    // cam on the seed 1001 layout; re-pin when it changes.
    seed: 1001,
    cam: '-269.02,46,22.2,-213.02,8,-3.8',
    time: 10.5,
    simt: 4,
    sets: ['dev'],
  },
  {
    id: 'D-marketing-night',
    title: 'Media Rock night · Marketing',
    // TASK-403: fair lights, the wheel's pods and rim bulbs, tent lanterns, the giant screen and
    // the antenna lamps on the window / emissive path
    seed: 1001,
    cam: '-257.02,24,18.2,-231.02,6,2.2',
    time: 21.5,
    simt: 4,
    sets: ['dev'],
  },
  {
    id: 'D-campus-night',
    title: 'Campus night · Coding',
    seed: 1001,
    cam: 'village:coding',
    time: 22,
    simt: 2,
    sets: ['dev'],
  },
  {
    id: 'D-culture-devops',
    title: 'Kor Demircileri · DevOps',
    // TASK-422: T2 (~70 u) from the lee sea at shift's end: onsen deck + bath house on the pool
    // rim, lava lanterns down the quay, the harbour gate. Raw cam on the seed 1001 layout.
    seed: 1001,
    cam: DEVOPS_CULTURE_CAM,
    time: 17.75,
    simt: 6,
    sets: ['dev'],
  },
  {
    id: 'D-culture-devops-onsen',
    title: 'Onsen night · DevOps',
    // TASK-422: across the pool from the sea side: the onsen deck (capybara spot), the bath house,
    // lava lanterns lit at dusk
    seed: 1001,
    cam: DEVOPS_ONSEN_CAM,
    time: 20,
    simt: 6,
    sets: ['dev'],
  },
  // ---- HUD review (TASK-182): dock + dial, settings sheet, photo bar on desktop and phones
  {
    id: 'D-hud',
    title: 'HUD',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    hud: true,
    sets: ['dev'],
  },
  {
    id: 'D-photo',
    title: 'Photo mode',
    seed: 1001,
    cam: 'island:Hearthholm',
    time: 17.75,
    simt: 2,
    hud: true,
    panel: 'photo',
    sets: ['dev'],
  },
  {
    id: 'D-mobile-hud',
    title: 'Mobile HUD 390×844',
    seed: 1001,
    cam: 'overview',
    time: 21,
    simt: 2,
    width: 390,
    height: 844,
    hud: true,
    panel: 'settings',
    sets: ['dev'],
  },
  {
    id: 'D-land-hud',
    title: 'Landscape phone 844×390',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    width: 844,
    height: 390,
    hud: true,
    sets: ['dev'],
  },
  {
    id: 'D-land-photo',
    title: 'Landscape photo 844×390',
    seed: 1001,
    cam: 'island:Hearthholm',
    time: 15,
    simt: 2,
    width: 844,
    height: 390,
    hud: true,
    panel: 'photo',
    sets: ['dev'],
  },
  // ---- M19 cultures (wave 2): one T2 look per island culture + a story / night close-up
  {
    id: 'D-culture-coding',
    title: 'Culture · Coding Wind Gardens (T2, 14:00)',
    // seed 1001 Millbrook (TASK-421): the Tech Park lawn (pergola desks, giant duck) and, since
    // TASK-497, the Kite Hill in front: the chime pagoda turbine on top, kites round its foot
    seed: 1001,
    cam: '-66.13,46,179.36,-112.13,9.5,169.36',
    time: 14,
    simt: 3,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-coding-desks',
    title: 'Culture · Coding pergola desks and the bug board (T3, 15:00)',
    // seed 1001: a lawn strip's pergola desks, mug crate and the bug whiteboard with its rubber
    // duck (story `bugDoodle`), seen from the paved spine over the pool with the rubber ducks
    seed: 1001,
    cam: '-103.13,20,143.36,-110.13,9.8,154.36',
    time: 15,
    simt: 3,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-hq',
    title: 'Harbour Guild morning · HQ',
    // TASK-420: T2 from the bay over the ferry pier: awning + timetable at the pier root, crane,
    // seven-colour crates, signpost, pennant lines up the harbour lane
    seed: 1001,
    cam: HQ_CULTURE_CAM,
    time: 8,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-marketing',
    title: 'Culture · Marketing Carnival Broadcasters (T2, 17:30)',
    // seed 1001 Media Rock (TASK-423): the fair at golden hour from the lee sea: popcorn carts,
    // confetti cannons and searchlights at the stage, prize booths and balloon masts by the wheel,
    // the SHOW sign at the pier side, the media campus ledges above
    seed: 1001,
    cam: '-283.02,32,18.74,-231.02,8,-7.26',
    time: 17.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-hq-night',
    title: 'Harbour Guild evening · HQ',
    // TASK-420: closer over the pier root at 20:30 (lit timetable, awning lantern, the quad beyond)
    seed: 1001,
    cam: HQ_CULTURE_NIGHT_CAM,
    time: 20.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-marketing-night',
    title: 'Culture · Marketing fair night (T3, 21:30)',
    // seed 1001: from the pier side, the lit SHOW marquee, the popcorn carts, the prize booth and
    // the searchlights behind the stage, the wheel's bulbs and the balloon bunch beyond
    seed: 1001,
    cam: '-261.02,18,-29.26,-237.02,5,-7.26',
    time: 21.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-qa',
    title: 'Culture · QA Inspectors (T2, 12:00 siren test)',
    // seed 1001 Palmlagoon (TASK-424): over the factory yard to the Hall of Checks (tick badges,
    // stamp desk, clipboard wall), the dummy benches, the scoreboards and UV lamps round the loop
    // track, the cone pyramid; the check tower with its flag mast behind
    seed: 1001,
    cam: '67.1,38,-139.6,101.1,8,-167.6',
    time: 12,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-qa-night',
    title: 'Culture · QA bug hunt night (UV lamps, 21:30)',
    // seed 1001: the loop track and the yard rim lit purple by the UV lamp posts, the "BUGS: 1"
    // scoreboard and its jar, the Bug Zoo beyond
    seed: 1001,
    cam: '83.1,27,-153.6,97.1,7,-171.6',
    time: 21.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-proving-siren',
    title: 'Proving Grounds · 12:00 siren test +3 s (T2)',
    // seed 1001 Proving Grounds (TASK-501): the figure-8 crash track on the stunt yard, the empty-cradle
    // drop tower at its far end, the test fan and the obstacle course round it; the crate is on its way up, the fan spins up
    seed: 1001,
    cam: '124,16,-112,100,9.5,-137',
    time: 12,
    simt: 3,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-proving-drop',
    title: 'Proving Grounds · mid-drop (T2)',
    // seed 1001 Proving Grounds (TASK-501): the figure-8 crash track on the stunt yard, the empty-cradle
    // drop tower at its far end, the test fan and the obstacle course round it; the crate in free fall, the cart at the ramp crest
    seed: 1001,
    cam: '124,16,-112,100,9.5,-137',
    time: 12,
    simt: 8.95,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-proving-jump',
    title: 'Proving Grounds · cart in the air (T2)',
    // seed 1001 Proving Grounds (TASK-501): the figure-8 crash track on the stunt yard, the empty-cradle
    // drop tower at its far end, the test fan and the obstacle course round it; the cart over the crossing, the crate just landed (squash, dust, lit check lamp)
    seed: 1001,
    cam: '124,16,-112,100,9.5,-137',
    time: 12,
    simt: 9.7,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'W-customs-noon',
    title: 'Customs Noon',
    // seed 1001 Customs Port (TASK-508, D-087): noon, the cargo ship 3 s into its visit sails under the scanner
    // arch (scan strip and crown lamp lit) toward the quay; crane, check line and pontoons beyond
    cam: '35.0,21.6,-118.5,65.4,4.6,-122.1',
    seed: 1001,
    time: 12,
    simt: 3,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow', 'dev'],
  },
  {
    id: 'D-qa-customs-unload',
    title: 'Customs Port · mid-unload (T2)',
    // seed 1001 Customs Port (TASK-508): the ship alongside, the crane carrying a container to the check line
    seed: 1001,
    cam: '43.0,14.6,-137.5,68.6,5.6,-137.4',
    time: 12,
    simt: 14.6,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-customs-lob',
    title: 'Customs Port · rejected crate in the air (T2)',
    // seed 1001 Customs Port (TASK-508): the second crate fails the check, the cross lamp is lit and the crate is
    // lobbed from the end of the line onto the quarantine pontoon
    seed: 1001,
    cam: '68.4,12.6,-111.7,72.8,4.6,-130.5',
    time: 12,
    simt: 23.7,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-qa-customs-spin',
    title: 'Customs Port · the ship turns on the spot (T2)',
    // seed 1001 Customs Port (TASK-508): unloaded, the ship slid out and spins to head back out under the arch
    seed: 1001,
    cam: '36.4,23.6,-129.7,59.8,3.6,-135.5',
    time: 12,
    simt: 25.2,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-research',
    title: 'Culture · Research Star Academy (T2, 17:45)',
    // seed 1001 Observatory University (TASK-426) at golden hour: the quad with the orrery, the
    // faculty pennants and the tea trolley at the library, the comet-night observatory with its
    // telescope terrace, the bell-cupola tower. TASK-551: raised and pitched down (was
    // 118.71,22,124.1 → 109.71,8,101.1, 915k tris > 800k medium; now ~738k, 203 calls)
    seed: 1001,
    cam: '119,36,124,110,6,100',
    time: 17.75,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-research-comet',
    title: 'Culture · Research Comet Night (T3, 22:00)',
    // seed 1001: the observatory with its slit open, the telescope + book-pile stool and the
    // comet board on its terrace, the owl box behind the dome
    seed: 1001,
    cam: '99.71,24,93.1,122.71,9,102.1',
    time: 22,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-design',
    title: 'Prism Hour · Design',
    // TASK-425: T2 (~60 u) from the north-east over the Atelier Glade at 17:30 golden hour: the
    // Atelier Tree's canopy vitray, the glass-roof gallery, the hot shop behind the quad, the
    // sculpture garden below and the spray rainbow off the west bluff; raw cam (seed 1001)
    seed: 1001,
    cam: '-61.87,46,-124.72,-99.87,19,-168.72',
    time: 17.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-culture-design-night',
    title: 'Jewel Tree · Design',
    // TASK-425: the Atelier Tree's canopy vitray lit from inside at night, the glade below
    seed: 1001,
    cam: '-59.87,40,-130.72,-92.87,30,-154.72',
    time: 21,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  // ---- culture tableaus (M19 wave 3, TASK-432): the story-spot bots (TABLEAU) at T3, seed 1001 raw
  // cams (re-pin when a layout changes). Medium quality: the campus wakes 4 tableau bots + walkers.
  ...STORY_SHOTS.map(([id, title, cam, time, simt]): ShotPreset => ({
    id: `D-story-${id}`,
    title: `Story · ${title}`,
    seed: 1001,
    cam,
    time,
    simt,
    quality: 'medium',
    sets: ['dev'],
  })),
  // ---- culture clock (TASK-430): the Launch Day Relay from the postcard pose (W15 candidate) —
  // frozen at 21:00 the relay runs on `simt`: 5 s = HQ's flash, 45 s = Marketing's (HQ, DevOps,
  // QA, Coding still glowing); and the time-gated rainbow, absent at noon (cf. D-culture-design)
  {
    id: 'D-relay-night',
    title: 'Launch Day Relay · 21:00:05 (HQ)',
    seed: 1001,
    cam: 'postcard',
    time: 21,
    simt: 5,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-relay-night-b',
    title: 'Launch Day Relay · 21:00:45 (Marketing)',
    seed: 1001,
    cam: 'postcard',
    time: 21,
    simt: 45,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-rainbow-noon',
    title: 'Design at noon · rainbow gated off',
    seed: 1001,
    cam: '-61.87,46,-124.72,-99.87,19,-168.72',
    time: 13,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  // ---- culture boats (M19 wave 3, TASK-434), seed 1001 raw cams (re-pin when routes / layout change):
  // the HQ ferry dwells ~8 s at the Marketing pier (sim 28–36 s) then pulls away (deltaT pair);
  // the Design lantern boat at its mooring (TASK-537), its glass lanterns lit at night.
  {
    id: 'D-ferry-dock',
    title: 'Ferry at the pier (dwell, then departure)',
    seed: 1001,
    cam: '-271.02,10,-51.26,-261.02,1.5,-21.26',
    time: 10,
    simt: 30,
    quality: 'medium',
    deltaT: 14,
    sets: ['dev'],
  },
  {
    id: 'D-lantern-boat-night',
    title: 'Lantern boat · night',
    seed: 1001,
    // TASK-537: it stands at the Colour Wharf mooring until sim 150
    cam: 'site:lanternMoor:9,5,4,0,1.5,-1',
    time: 21,
    simt: 20,
    quality: 'medium',
    sets: ['dev'],
  },
  // ---- culture critters (M19 wave 3, TASK-433): the story-spot animals at T3, seed 1001 raw cams
  ...CRITTER_SHOTS.map(([id, title, cam, time, simt]): ShotPreset => ({
    id: `D-critter-${id}`,
    title: `Critter · ${title}`,
    seed: 1001,
    cam,
    time,
    simt,
    quality: 'medium',
    deltaT: 2,
    sets: ['dev'],
  })),
  // ---- culture ground + light (M19 wave 4, TASK-440), seed 1001 raw cams (re-pin when the layout
  // changes): Design glass-shard terrazzo, stained glass lit through by a low sun (dawn from the
  // west, golden hour from the east) and from inside at night, the Marketing marquee chase at the
  // Launch Show (0.4 s pair), the QA UV lamp pools at the night bug hunt
  {
    id: 'D-ground-terrazzo',
    title: 'Terrazzo · Design hot-shop yard (T3, 14:00)',
    seed: 1001,
    cam: '-101.87,33,-179.72,-97.27,21.5,-165.72',
    time: 14,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-stained-dawn',
    title: 'Stained glass · dawn through the canopy vitray (06:15)',
    seed: 1001,
    cam: '-65.87,40,-146.72,-91.87,36,-152.72',
    time: 6.25,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-stained-golden',
    title: 'Stained glass · Prism Hour from the east (17:45)',
    seed: 1001,
    cam: '-117.87,52,-144.72,-91.87,33,-154.72',
    time: 17.75,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-stained-night',
    title: 'Stained glass · Jewel Tree close (21:00)',
    seed: 1001,
    cam: '-117.87,52,-144.72,-91.87,33,-154.72',
    time: 21,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  // ---- ground art (TASK-468): the HQ compass mosaic from above, the Design prism pools at golden
  // hour and at night (seed 6006 has three arches on its Prism Walk), the conservatory glass
  {
    id: 'D-compass-top',
    title: 'Compass mosaic · HQ plaza from above (15:00)',
    seed: 1001,
    cam: '-46.31,70,-7.37,-46.31,1.4,-27.37',
    time: 15,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-prism-golden',
    title: 'Prism pools · Design Prism Walk at golden hour (17:15)',
    seed: 6006,
    cam: '114,26,-184,124,18,-164',
    time: 17.25,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-prism-night',
    title: 'Prism pools + conservatory glass · Design at night (21:30)',
    seed: 6006,
    cam: '114,26,-184,124,18,-164',
    time: 21.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-marquee-show',
    title: 'Marquee chase · SHOW sign at the Launch Show (17:30, 0.4 s pair)',
    seed: 1001,
    cam: '-244.62,6.2,-20.06,-238.42,5.3,-18.16',
    time: 17.5,
    simt: 4,
    deltaT: 0.4,
    quality: 'medium',
    sets: ['dev'],
  },
  {
    id: 'D-ground-uv-night',
    title: 'UV lamp pools · QA night bug hunt (21:30)',
    seed: 1001,
    cam: '86.6,17.8,-155.5,97.1,8,-171.6',
    time: 21.5,
    simt: 4,
    quality: 'medium',
    sets: ['dev'],
  },
  // ---- living close-up (M14c, TASK-383/384): `pnpm shots live [--assert]`. A 0.5 s `deltaT` pair per
  // campus at T3 on medium (16 workers + drones + animated surfaces); the harness measures the motion
  // inside LIVE_CROP over solid pixels (the mask frame drops water / sky: foam and swell are not campus
  // life) and asserts ≥ 3 % changed pixels and ≥ 5 moving clusters (LIVE_THRESHOLDS).
  // Own set (not 'dev'): seven medium-quality pairs would double the dev run under SwiftShader.
  ...CAMPUS_THEMES.map(([theme, name]): ShotPreset => ({
    id: `L-live-${theme}`,
    title: `Live · ${name}`,
    seed: 1001,
    cam: LIVE_CAMS[theme],
    time: 14,
    simt: LIVE_SIMT[theme] ?? 6,
    quality: 'medium',
    deltaT: 0.5,
    mask: true,
    live: { crop: LIVE_CROP },
    sets: ['live'],
  })),
  // ---- fleet (TASK-563): Coding at T1 with the deterministic mock fleet, its list in the inspector (TASK-720)
  {
    id: 'F-panel',
    title: 'Fleet panel · Coding',
    seed: 1001,
    cam: 'island:coding',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'coding',
    sets: ['dev'],
  },
  // ---- fleet bot marker (TASK-564): a pergola desk of the Coding campus at T2 (raw cam: the desk is
  // fixed by the seed); the live session's bot has walked there by simt 30 and wears the accent gem
  {
    id: 'F-bot',
    title: 'Fleet bot marker · Coding campus',
    seed: 1001,
    cam: '-109,19,158,-113.56,11.5,150.3',
    time: 14,
    simt: 30,
    fleet: 'mock',
    birds: false,
    sets: ['dev'],
  },
  // ---- TASK-731: terminal sessions. The four head marks and a subagent with two botless sessions on
  // the Coding lawn (`bots=terminal`), then the Coding island with the mock's terminal sessions bound
  {
    id: 'F-term-marks',
    title: 'Terminal bots · the four states',
    seed: 1001,
    cam: '-134,23,165,-133.5,10.5,146',
    time: 14,
    simt: 2,
    bots: 'terminal',
    birds: false,
    sets: ['dev'],
  },
  {
    id: 'F-term-island',
    title: 'Terminal bots · Coding from the village distance',
    seed: 1001,
    cam: 'ladder:coding:110',
    time: 14,
    simt: 40,
    fleet: 'mock',
    birds: false,
    sets: ['dev'],
  },
  {
    id: 'F-term-night',
    title: 'Terminal bots · Coding campus at night',
    seed: 1001,
    cam: 'ladder:coding:60',
    time: 23,
    simt: 40,
    fleet: 'mock',
    birds: false,
    sets: ['dev'],
  },
  // TASK-573: the resident Research bot with its mock session
  {
    id: 'F-term-research',
    title: 'Resident Research bot with a session',
    seed: 1001,
    cam: 'ladder:research:60',
    time: 14,
    simt: 40,
    fleet: 'mock',
    birds: false,
    sets: ['dev'],
  },
  // ---- fleet terminal (TASK-569): Coding at T1, the first live session's terminal open (mock history)
  {
    id: 'F-terminal',
    title: 'Fleet terminal · Coding',
    seed: 1001,
    cam: 'island:coding',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'coding',
    fleetOpen: 'running',
    sets: ['dev'],
  },
  // ---- fleet list (TASK-569): every island's sessions; "shader" typed in the search
  {
    id: 'F-fleet',
    title: 'Fleet view · search',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'fleet',
    fleetQuery: 'shader',
    sets: ['dev'],
  },
  // ---- TASK-621 (M51): Marketing's courier at its pier (loading, two crates) and 3 moments of the allowed voyage
  {
    id: 'F-courier-load',
    title: 'Courier · loading at the pier',
    seed: 1001,
    cam: 'ladder:marketing:140',
    time: 14,
    simt: 2,
    hud: false,
    fleet: 'mock',
    sets: ['dev'],
  },
  {
    id: 'F-courier-sail-a',
    title: 'Courier · voyage at simt 2',
    seed: 1001,
    cam: 'ladder:marketing:140',
    time: 14,
    simt: 2,
    hud: false,
    fleet: 'mock',
    fleetChain: 'allowed',
    sets: ['dev'],
  },
  {
    id: 'F-courier-sail-b',
    title: 'Courier · voyage at simt 8',
    seed: 1001,
    cam: 'ladder:marketing:140',
    time: 14,
    simt: 8,
    hud: false,
    fleet: 'mock',
    fleetChain: 'allowed',
    sets: ['dev'],
  },
  {
    id: 'F-courier-sail-c',
    title: 'Courier · voyage at simt 14',
    seed: 1001,
    cam: 'ladder:marketing:140',
    time: 14,
    simt: 14,
    hud: false,
    fleet: 'mock',
    fleetChain: 'allowed',
    sets: ['dev'],
  },
  // ---- TASK-650: the same moment as F-courier-sail-b at night: the mast lantern halo must read on a ~25 px ship
  {
    id: 'F-courier-night',
    title: 'Courier · mast lantern at night, ~25 px ship',
    seed: 1001,
    cam: SHIP_B_CAM,
    time: 22,
    simt: 8,
    hud: false,
    fleet: 'mock',
    fleetChain: 'allowed',
    sets: ['dev'],
  },
  // ---- TASK-650: the card opened by a real ship pick (`?pick=ship:marketing`), not by the `fleetCard` preset field
  {
    id: 'F-courier-pick',
    title: 'Courier · card opened by a pick on the sailing ship',
    seed: 1001,
    cam: SHIP_B_CAM,
    time: 14,
    simt: 8,
    hud: true,
    fleet: 'mock',
    fleetChain: 'allowed',
    pick: 'ship:marketing',
    sets: ['dev'],
  },
  // ---- TASK-650: deck close-ups (raw cam, ~9 u from the deck) so the crate and the report scroll are
  // verified by eye. Marketing's berth on seed 1001 is (-262.5, -23.6); the loading / outbound frames
  // look at it from the seaward side, the returning frame 5 s into the return leg off Design's berth (-168.2, -188.0)
  {
    id: 'F-courier-deck-load',
    title: 'Courier deck · two crates loaded, waiting at the pier',
    seed: 1001,
    cam: '-264.6,7.5,-16.9,-262.5,1,-23.6',
    time: 14,
    simt: 2,
    hud: false,
    fleet: 'mock',
    sets: ['dev'],
  },
  {
    id: 'F-courier-deck-out',
    title: 'Courier deck · outbound, casting off with the crate aboard',
    seed: 1001,
    cam: '-264,10.5,-19.1,-262.5,1,-23.6',
    time: 14,
    simt: 0,
    hud: false,
    fleet: 'mock',
    fleetChain: 'leaving',
    sets: ['dev'],
  },
  {
    id: 'F-courier-deck-return',
    title: 'Courier deck · returning with the report scroll (5 s out of the Design berth)',
    seed: 1001,
    cam: '-166.9,10.5,-193,-168.2,1,-188',
    time: 14,
    simt: 14,
    hud: false,
    fleet: 'mock',
    fleetChain: 'returned',
    sets: ['dev'],
  },
  // ---- TASK-572: a session open while the camera shows the whole archipelago
  {
    id: 'F-terminal-out',
    title: 'Session view over the overview',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'coding',
    fleetOpen: 'running',
    sets: ['dev'],
  },
  // ---- TASK-575 (M42): Marketing at T2, the parent that waits for two hand-off gates on top of the list (TASK-722)
  {
    id: 'F-gate',
    title: 'Waiting session on top of the list · Marketing',
    seed: 1001,
    cam: 'ladder:marketing:110',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'marketing',
    sets: ['dev'],
  },
  // ---- TASK-575 (M42): the Marketing parent's terminal, chain strip fanned out (Design child
  // running, Coding gate pending), `allowed` variant
  {
    id: 'F-chain',
    title: 'Fleet request chain · Marketing parent',
    seed: 1001,
    cam: 'island:marketing',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetChain: 'allowed',
    fleetOpen: 'mock-marketing-chain',
    sets: ['dev'],
  },
  // ---- TASK-572: F-bot's tier-3 framing with the HUD: the dock leaves the bot in view
  {
    id: 'F-bot-hud',
    title: 'Timeline dock over a T3 close-up',
    seed: 1001,
    cam: '-109,19,158,-113.56,11.5,150.3',
    time: 14,
    simt: 30,
    hud: true,
    fleet: 'mock',
    birds: false,
    sets: ['dev'],
  },
  // TASK-611 D-reveal: the detail-reveal flip-book — one dolly on the Coding island (the ladder
  // heading, pitch 48°) at the distances named, medium (what a desktop sees, composer on)
  ...[260, 200, 140, 90, 60].map((dist): ShotPreset => ({
    id: `D-reveal-${dist}`,
    title: `Detail reveal · ${dist} u`,
    seed: 1001,
    cam: `ladder:coding:${dist}`,
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1280,
    height: 720,
    sets: ['dev'],
  })),
  // ---- M43 (TASK-585): the inspector's wide mode on its Projeler tab (960×540: it hides the dock)
  {
    id: 'F-admin',
    title: 'Inspector wide · Projeler',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'projeler',
    sets: ['dev'],
  },
  // ---- TASK-756 (D-243): the frame. Closed (map, command card), open on each menu entry, the narrow
  // card beside the command card, at the user's window, a smaller one and a phone
  ...(
    [
      ['F-closed', 'Frame · closed', undefined, 1512, 860],
      ['F-closed-720', 'Frame · closed, 1280×720', undefined, 1280, 720],
      ['F-closed-540', 'Frame · closed, 960×540', undefined, 960, 540],
      ['F-closed-phone', 'Frame · closed, phone', undefined, 390, 844],
      ['F-open', 'Frame · Bugün', 'bugun', 1512, 860],
      ['F-open-isler', 'Frame · İşler', 'sessionlar', 1512, 860],
      ['F-open-cizelge', 'Frame · İşler, timeline', 'sessionlar:@cizelge', 1512, 860],
      ['F-open-sohbet', 'Frame · Sohbet', 'sohbet', 1512, 860],
      ['F-open-dosyalar', 'Dosyalar · the list', 'dosyalar', 1512, 860],
      ['F-open-ayarlar', 'Ayarlar · Zamanlanmış işler', 'sessionlar:@zamanli', 1512, 860],
      // TASK-760: a search, nothing found, one frame per opened kind, the two other views of Ayarlar
      ['F-files-search', 'Dosyalar · a search', 'dosyalar:@ara,gölge', 1512, 860],
      ['F-files-none', 'Dosyalar · nothing found', 'dosyalar:@ara,zürafa', 1512, 860],
      ['F-files-note', 'Dosyalar · a note', 'hafiza:island:coding/memory/golge-acne.md', 1512, 860],
      ['F-files-project', 'Dosyalar · a project', 'dosyalar:@proje,marisland', 1512, 860],
      ['F-files-brand', 'Dosyalar · a brand', 'projeler:@marka,ornek-kahve', 1512, 860],
      ['F-files-report', 'Dosyalar · the report', 'raporlar', 1512, 860],
      ['F-files-add', 'Dosyalar · a new project', 'dosyalar:@ekle', 1512, 860],
      ['F-files-phone', 'Dosyalar · phone', 'dosyalar', 390, 844],
      ['F-set-studyo', 'Ayarlar · Agent’lar ve skill’ler', 'sessionlar:@studyo,coding', 1512, 860],
      ['F-set-goruntu', 'Ayarlar · Görüntü ve ses', 'sessionlar:@goruntu', 1512, 860],
      ['F-open-720', 'Frame · Bugün, 1280×720', 'bugun', 1280, 720],
      ['F-open-540', 'Frame · Bugün, 960×540', 'bugun', 960, 540],
      ['F-open-phone', 'Frame · Bugün, phone', 'bugun', 390, 844],
      ['F-narrow', 'Frame · narrow card, island', 'coding', 1512, 860],
      ['F-narrow-inbox', 'Frame · narrow card, inbox', 'inbox', 1512, 860],
    ] as const
  ).map(([id, title, what, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 && width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    ...(what === 'coding' || what === 'inbox'
      ? { fleetList: what }
      : what
        ? { panel: 'admin' as const, admin: what }
        : {}),
    sets: ['dev'],
  })),
  // ---- TASK-757: Bugün on the first day, on a day with nothing left to do, and a job opened from it
  ...(
    [
      ['F-today-empty', 'Bugün · no job yet', 'bugun', 'empty', 1512, 860],
      ['F-today-empty-phone', 'Bugün · no job yet, phone', 'bugun', 'empty', 390, 844],
      ['F-today-calm', 'Bugün · nothing waits or runs', 'bugun', 'calm', 1512, 860],
      ['F-today-job', 'Bugün · a finished job', 'bugun:@is,req-marketing-2', undefined, 1512, 860],
      ['F-jobs-none', 'İşler · no job yet', 'sessionlar', 'empty', 1512, 860],
    ] as const
  ).map(([id, title, admin, fleetChain, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    ...(fleetChain ? { fleetChain } : {}),
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-763: a terminal job opened: a question with options, a plan, one that cannot go on here
  ...(
    [
      ['F-continue', 'Terminal job · a question', 'mock-term-3', 1512, 860],
      ['F-continue-plan', 'Terminal job · a plan', 'mock-term-4', 1512, 860],
      ['F-continue-no', 'Terminal job · cannot go on here', 'mock-term-5', 1512, 860],
      ['F-continue-phone', 'Terminal job · a question, phone', 'mock-term-3', 390, 844],
    ] as const
  ).map(([id, title, fleetOpen, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    fleetOpen,
    sets: ['dev'],
  })),
  // TASK-619: the confirm step before a project is unregistered
  {
    id: 'F-admin-remove',
    title: 'Inspector wide · remove a project',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'projeler:kahve-sitesi',
    sets: ['dev'],
  },
  // ---- TASK-585: the wide mode with a document at 1056×588 (the
  // low-quality gpuMemoryMB budget holds the canvas up to ~0.62 Mpx), a Coding memory open
  // (frontmatter, table, code, a dead [[link]]; the list shows the "eski" badge)
  {
    id: 'F-admin-doc',
    title: 'Inspector wide · Hafıza document',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    width: 1056,
    height: 588,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'hafiza:island:coding/memory/golge-acne.md',
    sets: ['dev'],
  },
  // TASK-591 F-portraits: the fleet list with every session's bot portrait
  {
    id: 'F-portraits',
    title: 'Fleet view · bot portraits',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetList: 'fleet',
    sets: ['dev'],
  },
  // ---- TASK-720 / 756: the timeline in İşler at the three acceptance sizes (overlapping lanes,
  // lanes with one session, waiting work), then the narrow card. Over ~0.62 Mpx on medium: the low
  // memory budget is set at 960×540
  {
    id: 'F-dock-540',
    title: 'İşler · timeline, 960×540',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    width: 960,
    height: 540,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'sessionlar:@cizelge',
    sets: ['dev'],
  },
  {
    id: 'F-dock-720',
    title: 'İşler · timeline, 1280×720',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1280,
    height: 720,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'sessionlar:@cizelge',
    sets: ['dev'],
  },
  {
    id: 'F-dock-1080',
    title: 'İşler · timeline, 1920×1080',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1920,
    height: 1080,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'sessionlar:@cizelge',
    sets: ['dev'],
  },
  {
    id: 'F-desk-wait',
    title: 'Waiting work · Marketing session with its gates',
    seed: 1001,
    cam: 'island:marketing',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1280,
    height: 720,
    hud: true,
    fleet: 'mock',
    fleetOpen: 'mock-marketing-chain',
    sets: ['dev'],
  },
  {
    id: 'F-desk-1080',
    title: 'Session view · 1920×1080',
    seed: 1001,
    cam: 'island:coding',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1920,
    height: 1080,
    hud: true,
    fleet: 'mock',
    fleetList: 'coding',
    fleetOpen: 'running',
    sets: ['dev'],
  },
  {
    id: 'F-desk-admin',
    title: 'Panel · Projeler, 1280×720',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1280,
    height: 720,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'projeler',
    sets: ['dev'],
  },
  {
    id: 'F-desk-admin-1080',
    title: 'Inspector wide · 1920×1080',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    quality: 'medium',
    width: 1920,
    height: 1080,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: 'sessionlar',
    sets: ['dev'],
  },
  // ---- TASK-746: the terminal in the dock strip: live (the long session), waiting at a gate,
  // finished, a read-only terminal session, under the full panel; the head on a narrowed strip; "Terminalde aç" in a job's menu and steps
  ...(
    [
      ['F-term-dock', 'Terminal strip · live, 1280', 'mock-devops-0', 1280, 720],
      ['F-term-dock-wait', 'Terminal strip · waiting at a gate', 'mock-marketing-chain', 1280, 720],
      ['F-term-dock-done', 'Terminal strip · finished, 1920', 'mock-coding-2', 1920, 1080],
      ['F-term-dock-ro', 'Terminal strip · a terminal session', 'mock-term-0', 1280, 720],
      ['F-term-dock-board', 'Terminal strip · beside İşler, 1920', 'mock-devops-0', 1920, 1080],
      ['F-term-dock-narrow', 'Terminal strip · narrowed, 960×540', 'mock-devops-0', 960, 540],
    ] as const
  ).map(([id, title, fleetTerm, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    fleetTerm,
    ...(id === 'F-term-dock-board'
      ? { panel: 'admin' as const, admin: 'sessionlar' }
      : height === 540
        ? { fleetList: 'coding' as const }
        : {}),
    sets: ['dev'],
  })),
  ...(
    [
      ['F-term-menu', 'İşler · a menu with the terminal', 'sessionlar:@menu,req-coding-cast0'],
      ['F-term-job', 'İşler · a step with the terminal', 'sessionlar:@ayrinti,req-coding-cast0'],
    ] as const
  ).map(([id, title, admin]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    width: 1280,
    // tall enough for the step's buttons under the board's strip
    height: id === 'F-term-job' ? 1000 : 720,
    ...(id === 'F-term-job' ? {} : { quality: 'medium' as const }),
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-744 / 759: İşler. The three groups, "Süz" open, a search that matches nothing, a job opened
  // from the timeline, the job page in its four states, narrow and on a phone
  ...(
    [
      ['F-jobs', 'İşler · board', 'sessionlar', 1280, 720],
      ['F-job', 'İşler · a finished job', 'sessionlar:@is,req-marketing-2', 1280, 720],
      ['F-job-waiting', 'İşler · a job that waits', 'sessionlar:@is,req-chain', 1512, 860],
      ['F-job-running', 'İşler · a job that runs', 'sessionlar:@is,req-research-2', 1512, 860],
      ['F-job-done', 'İşler · a finished job', 'sessionlar:@is,req-marketing-2', 1512, 860],
      ['F-job-cut', 'İşler · a job that broke off', 'sessionlar:@is,req-coding-cast0', 1512, 860],
      ['F-job-line', 'İşler · a job from the timeline', 'sessionlar:@cizelge,req-qa-1', 1512, 860],
      ['F-jobs-filter', 'İşler · "Süz" open', 'sessionlar:@suz', 1512, 860],
      ['F-jobs-filter-phone', 'İşler · "Süz" open, phone', 'sessionlar:@suz', 390, 844],
      ['F-job-chain', 'İşler · a chain that waits', 'sessionlar:@is,req-chain', 960, 540],
      ['F-jobs-540', 'İşler · narrow, 960×540', 'sessionlar', 960, 540],
      ['F-jobs-phone', 'İşler · phone', 'sessionlar', 390, 844],
      ['F-job-phone', 'İşler · phone, one job', 'sessionlar:@is,req-marketing-2', 390, 844],
      ['F-job-ask', 'İşler · a terminal job answered', 'sessionlar:@is,mock-term-3', 1512, 860],
      ['F-job-ask-phone', 'İşler · phone, a plan', 'sessionlar:@is,mock-term-4', 390, 844],
      ['F-jobs-empty', 'İşler · nothing matches', 'sessionlar:zzz', 960, 540],
    ] as const
  ).map(([id, title, admin, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(width >= 1280 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-745: actions from the list: the menu, pins, the archive, a held route, reply, try again
  ...(
    [
      ['F-act-menu', 'İşler · a card’s menu', 'sessionlar:@menu,req-coding-cast0', 1280, 720],
      [
        'F-act-menu-phone',
        'İşler · phone, a card’s menu',
        'sessionlar:@menu,req-coding-cast0',
        390,
        844,
      ],
      [
        'F-act-pin',
        'İşler · pinned jobs',
        'sessionlar:@sabit,req-design-cast2~req-research-0',
        1280,
        720,
      ],
      [
        'F-act-archive',
        'İşler · the archive filter',
        'sessionlar:@arsiv,req-design-cast2~req-coding-cast0',
        960,
        540,
      ],
      ['F-act-held', 'İşler · a route that was cut', 'sessionlar:@is,req-qa-cast3', 960, 540],
      ['F-act-reply', 'İşler · a reply box', 'sessionlar:@cevap,req-coding-cast0', 1280, 720],
      [
        'F-act-reply-phone',
        'İşler · phone, a reply box',
        'sessionlar:@cevap,req-coding-cast0',
        390,
        844,
      ],
      [
        'F-act-redo',
        'İşler · try again, filled in',
        'sessionlar:@tekrar,req-coding-cast0',
        960,
        540,
      ],
      [
        'F-act-redo-phone',
        'İşler · phone, try again without the first text',
        'sessionlar:@tekrar,req-design-cast2',
        390,
        844,
      ],
      [
        'F-act-web',
        'İşler · a step that read the web',
        'sessionlar:@is,req-research-2',
        1280,
        1100,
      ],
      [
        'F-act-route',
        'Chat · a cut route, cost at least',
        'sohbet:00000000-0000-4000-8000-000000000790',
        1280,
        1100,
      ],
    ] as const
  ).map(([id, title, admin, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height === 720 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-743: Sohbet and the route card (conversations of the mock, `CHAT_MOCK_IDS`): a
  // conversation, the narrow card (errors), a phone, a new one, switched off; a route to approve,
  // running, paused, on a phone
  ...(
    [
      ['F-chat', 'Chat · a conversation', 'sohbet:00000000-0000-4000-8000-000000000750', 1280, 720],
      [
        'F-chat-540',
        'Chat · narrow, 960×540',
        'sohbet:00000000-0000-4000-8000-000000000730',
        960,
        540,
      ],
      [
        'F-chat-phone',
        'Chat · phone, a question',
        'sohbet:00000000-0000-4000-8000-000000000720',
        390,
        844,
      ],
      ['F-chat-new', 'Chat · new conversation', 'sohbet:@new', 960, 540],
      ['F-chat-off', 'Chat · switched off', 'sohbet:@off', 960, 540],
      [
        'F-route',
        'Route card · waiting for approval',
        'sohbet:00000000-0000-4000-8000-000000000710',
        1280,
        720,
      ],
      [
        'F-route-run',
        'Route card · running',
        'sohbet:00000000-0000-4000-8000-000000000780',
        1280,
        720,
      ],
      [
        'F-route-paused',
        'Route card · paused',
        'sohbet:00000000-0000-4000-8000-000000000770',
        960,
        540,
      ],
      [
        'F-route-phone',
        'Route card · phone',
        'sohbet:00000000-0000-4000-8000-000000000710',
        390,
        844,
      ],
      // TASK-747: facts under an answer (one added); a brand's finished jobs
      ['F-facts', 'Chat · facts to add', 'sohbet:00000000-0000-4000-8000-000000000700', 1280, 720],
      [
        'F-facts-phone',
        'Chat · facts, phone',
        'sohbet:00000000-0000-4000-8000-000000000700',
        390,
        844,
      ],
      // TASK-751: the morning summaries; the last one unread in a list tall enough to show it
      [
        'F-morning-unread',
        'Chat · morning summary not opened yet',
        'sohbet:00000000-0000-4000-8000-000000000750',
        1280,
        1700,
      ],
      [
        'F-morning-talk',
        'Chat · morning summary',
        'sohbet:00000000-0000-4000-8000-000000000751',
        1280,
        720,
      ],
      [
        'F-morning-talk-phone',
        'Chat · morning summary, phone',
        'sohbet:00000000-0000-4000-8000-000000000751',
        390,
        844,
      ],
      // TASK-750: the recipes on the start page, a kept route's card, the name field
      // (TASK-758: they stand on the page "Yeni iş ver" now)
      ['F-recipes', 'New job · the page and the kept plans', 'yeni', 1512, 860],
      ['F-recipes-phone', 'New job · the page, phone', 'yeni', 390, 844],
      [
        'F-recipe-kept',
        'Route card · kept as a recipe',
        'sohbet:00000000-0000-4000-8000-000000000760',
        1280,
        1100,
      ],
      [
        'F-recipe-name',
        'Route card · naming a recipe',
        'sohbet:@ad,00000000-0000-4000-8000-000000000760',
        1280,
        720,
      ],
      [
        'F-recipe-name-phone',
        'Route card · naming a recipe, phone',
        'sohbet:@ad,00000000-0000-4000-8000-000000000760',
        390,
        844,
      ],
      ['F-brand-jobs', 'Brand · finished jobs', 'projeler:@marka,ornek-kahve,jobs', 1280, 720],
      ['F-brand-jobs-phone', 'Brand · jobs, phone', 'projeler:@marka,ornek-kahve,jobs', 390, 844],
    ] as const
  ).map(([id, title, admin, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height === 720 || height === 860 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-758: giving a job from the map, step by step on the command card, and on the panel's page
  ...(
    [
      ['F-give-think', 'Give · the plan is being made', 'Kahve sitesi için açılış duyurusu yaz'],
      ['F-give-plan', 'Give · the plan', '00000000-0000-4000-8000-000000000710'],
      ['F-give-started', 'Give · started', '00000000-0000-4000-8000-000000000780'],
      ['F-give-ask', 'Give · a question', '00000000-0000-4000-8000-000000000720'],
      ['F-give-failed', 'Give · no plan', '00000000-0000-4000-8000-000000000730'],
      ['F-give-off', 'Give · chat is off', 'off'],
      ['F-give-own', 'Give · chat is off, the islands', 'own'],
      ['F-give-plan-720', 'Give · the plan, 1280×720', '00000000-0000-4000-8000-000000000710'],
      ['F-give-plan-phone', 'Give · the plan, phone', '00000000-0000-4000-8000-000000000710'],
      ['F-give-think-phone', 'Give · thinking, phone', 'Kahve sitesi için açılış duyurusu yaz'],
      ['F-give-page', 'Give · the plan in the panel', '00000000-0000-4000-8000-000000000710'],
    ] as const
  ).map(([id, title, what]): ShotPreset => {
    const phone = id.endsWith('-phone');
    return {
      id,
      title,
      seed: 1001,
      cam: 'overview',
      time: 14,
      simt: 2,
      ...(phone ? {} : { quality: 'medium' as const }),
      width: phone ? 390 : id.endsWith('-720') ? 1280 : 1512,
      height: phone ? 844 : id.endsWith('-720') ? 720 : 860,
      hud: true,
      fleet: 'mock',
      ...(id === 'F-give-page'
        ? { panel: 'admin' as const, admin: `yeni:${what}` }
        : { fleetGive: what }),
      sets: ['dev'],
    };
  }),
  // ---- TASK-749: a route on the map. Running = the mock's only running route (Research -> Design,
  // panel closed); paused = Marketing -> QA, its conversation open (the camera leaves the islands left
  // of the panel; on a phone the panel covers the map, so only the running one is framed there)
  ...(
    [
      ['F-route-map', 'Route on the map · running', 14, 1280, 720, ''],
      ['F-route-map-night', 'Route on the map · running, night', 22, 1280, 720, ''],
      ['F-route-map-phone', 'Route on the map · running, phone', 14, 390, 844, ''],
      ['F-route-map-phone-night', 'Route on the map · phone, night', 22, 390, 844, ''],
      ['F-route-map-paused', 'Route on the map · paused', 14, 1280, 720, 'paused'],
      ['F-route-map-paused-night', 'Route on the map · paused, night', 22, 1280, 720, 'paused'],
    ] as const
  ).map(([id, title, time, width, height, open]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: open ? '538,975,354,280,0,-198' : 'overview',
    time,
    simt: 2,
    ...(height === 720 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    ...(open
      ? { panel: 'admin' as const, admin: 'sohbet:00000000-0000-4000-8000-000000000770' }
      : {}),
    sets: ['dev'],
  })),
  {
    id: 'F-route-map-near',
    title: 'Route on the map · the line and a number up close',
    seed: 1001,
    cam: 'ladder:design:220',
    time: 14,
    simt: 2,
    quality: 'medium',
    hud: false,
    fleet: 'mock',
    sets: ['dev'],
  },
  {
    id: 'F-desk-phone',
    title: 'Phone · sheet',
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    width: 390,
    height: 844,
    hud: true,
    fleet: 'mock',
    fleetList: 'fleet',
    sets: ['dev'],
  },
  // ---- TASK-732: Raporlar → Özet — today's fleet, the week, one island, an empty day, a phone
  ...(
    [
      ['F-rep-day', 'Report · today, fleet', '@day', 1280, 720],
      ['F-rep-week', 'Report · week, fleet', '@week', 1920, 1080],
      ['F-rep-island', 'Report · today, Coding', '@day,0,coding', 960, 540],
      ['F-rep-empty', 'Report · day without sessions', '@day,3', 1280, 720],
      ['F-rep-phone', 'Report · phone', '@day', 390, 844],
    ] as const
  ).map(([id, title, spec, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 && width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: `raporlar:${spec}`,
    sets: ['dev'],
  })),
  // ---- TASK-733: Session'lar → Zamanlanmış — the list, the question before switching on (cost known /
  // unknown), the form, the first visit, the feature switched off, a phone
  ...(
    [
      ['F-sched', 'Scheduled tasks · list', '@zamanli', 1280, 720],
      ['F-sched-540', 'Scheduled tasks · 960×540', '@zamanli', 960, 540],
      ['F-sched-1080', 'Scheduled tasks · switching on', '@zamanli,on,3', 1920, 1080],
      ['F-sched-form', 'Scheduled tasks · form', '@zamanli,new', 1280, 720],
      ['F-sched-empty', 'Scheduled tasks · none yet', '@zamanli,empty', 960, 540],
      ['F-sched-off', 'Scheduled tasks · feature off', '@zamanli,off', 960, 540],
      ['F-morning-ask', 'Morning summary · switching on', '@zamanli,sabah', 1280, 720],
      ['F-morning-chat', 'Morning summary · chat is off', '@zamanli,sabah-sohbet', 960, 540],
      ['F-morning-cap', 'Morning summary · over the cap', '@zamanli,sabah-sinir', 960, 540],
      ['F-morning-phone', 'Morning summary · phone, switching on', '@zamanli,sabah', 390, 844],
      ['F-sched-phone', 'Scheduled tasks · phone, switching on', '@zamanli,on,4', 390, 844],
      ['F-sched-phone-form', 'Scheduled tasks · phone, form', '@zamanli,new', 390, 844],
    ] as const
  ).map(([id, title, spec, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 && width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin: `sessionlar:${spec}`,
    sets: ['dev'],
  })),
  // ---- TASK-738: Projeler → a brand's knowledge (invented) — the sections, a proposal, its preview, the
  // form, nothing known yet, a phone; and the brands above the cards
  ...(
    [
      ['F-brands', 'Dosyalar · brands only', 'dosyalar:marka', 1280, 720],
      ['F-brand', 'Brand · knowledge', 'projeler:@marka,ornek-kahve', 1280, 720],
      ['F-brand-found', 'Brand · a proposal', 'projeler:@marka,ornek-kahve,learned', 960, 540],
      ['F-brand-prev', 'Brand · preview', 'projeler:@marka,ornek-kahve,preview', 1280, 720],
      ['F-brand-form', 'Brand · form', 'projeler:@marka,ornek-kahve,edit', 960, 540],
      ['F-brand-empty', 'Brand · nothing known', 'projeler:@marka,deneme-berber', 960, 540],
      [
        'F-brand-phone',
        'Brand · phone, a proposal',
        'projeler:@marka,ornek-kahve,learned',
        390,
        844,
      ],
    ] as const
  ).map(([id, title, admin, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 && width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-734: Session'lar → Agent · Skill — what an island has (one file read-only), a new agent
  // from a template, the bridge's preview of an edit and of a removal, no entry yet, editing switched
  // off, a phone; and the agent choice in a project's start form
  ...(
    [
      ['F-studio', 'Studio · list', 'sessionlar:@studyo,coding', 1280, 720],
      ['F-studio-540', 'Studio · list, 960×540', 'sessionlar:@studyo,coding', 960, 540],
      [
        'F-studio-1080',
        'Studio · preview of an edit',
        'sessionlar:@studyo,coding,preview,2',
        1920,
        1080,
      ],
      [
        'F-studio-form',
        'Studio · agent from a template',
        'sessionlar:@studyo,design,tpl,1',
        1280,
        720,
      ],
      ['F-studio-del', 'Studio · removal', 'sessionlar:@studyo,coding,del,1', 960, 540],
      ['F-studio-empty', 'Studio · none yet', 'sessionlar:@studyo,design', 960, 540],
      ['F-studio-off', 'Studio · editing off', 'sessionlar:@studyo,coding,off', 960, 540],
      ['F-studio-phone', 'Studio · phone, list', 'sessionlar:@studyo,qa', 390, 844],
      ['F-studio-phone-form', 'Studio · phone, form', 'sessionlar:@studyo,coding,tpl,2', 390, 844],
      [
        'F-studio-phone-prev',
        'Studio · phone, preview',
        'sessionlar:@studyo,coding,preview,2',
        390,
        844,
      ],
      ['F-studio-start', 'Project start · agent choice', 'projeler:kahve-sitesi,coding', 1280, 720],
    ] as const
  ).map(([id, title, admin, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height >= 720 && width > 600 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    panel: 'admin',
    admin,
    sets: ['dev'],
  })),
  // ---- TASK-721: session view — a terminal session that asks, one at work with its subagents (read-only),
  // a finished session, and the sheet on a phone
  ...(
    [
      ['F-ses-ask', 'Terminal session · asks', 'mock-term-3', 1280, 720],
      ['F-ses-term', 'Terminal session · subagents', 'mock-term-0', 960, 540],
      ['F-ses-done', 'Session view · finished', 'mock-qa-cast3', 1280, 720],
      ['F-ses-phone', 'Session view · phone', 'mock-marketing-chain', 390, 844],
    ] as const
  ).map(([id, title, fleetOpen, width, height]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(height === 720 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    fleetOpen,
    sets: ['dev'],
  })),
  // ---- TASK-722: the courier card while its gate waits (answer buttons, guarded like the inbox)
  {
    id: 'F-courier-card-gate',
    title: 'Courier card · Marketing waits for the answer',
    seed: 1001,
    cam: 'ladder:marketing:140',
    time: 14,
    simt: 2,
    hud: true,
    fleet: 'mock',
    fleetCard: 'marketing',
    sets: ['dev'],
  },
  // ---- TASK-722: "Seni bekliyor" at the acceptance sizes and on a phone
  ...(
    [
      ['F-inbox', 960, 540],
      ['F-inbox-720', 1280, 720],
      ['F-inbox-1080', 1920, 1080],
      ['F-inbox-phone', 390, 844],
    ] as const
  ).map(([id, width, height]): ShotPreset => ({
    id,
    title: `Inbox · ${width}×${height}`,
    seed: 1001,
    cam: 'overview',
    time: 14,
    simt: 2,
    ...(width * height > 620_000 ? { quality: 'medium' as const } : {}),
    width,
    height,
    hud: true,
    fleet: 'mock',
    fleetList: 'inbox',
    sets: ['dev'],
  })),
  // ---- TASK-622 (M51): F-courier-sail-b's moment with the HUD, Marketing's ship card open (allowed
  // chain: Marketing → Design under way, the Coding gate still pending), at 960×540 and 1600×900; the raw
  // cam of F-courier-pick: the dock's framing margin moves the ladder pose off the ship (TASK-720)
  {
    id: 'F-courier-card',
    title: 'Courier card · Marketing → Design under way',
    seed: 1001,
    cam: SHIP_B_CAM,
    time: 14,
    simt: 8,
    hud: true,
    fleet: 'mock',
    fleetChain: 'allowed',
    fleetCard: 'marketing',
    sets: ['dev'],
  },
  {
    id: 'F-courier-card-wide',
    title: 'Courier card · 1600×900',
    seed: 1001,
    cam: SHIP_B_CAM,
    time: 14,
    simt: 8,
    // medium: the low memory budget (86 MB) is set at 960x540 and 1600x900 needs 115 MB of canvas buffers
    quality: 'medium',
    width: 1600,
    height: 900,
    hud: true,
    fleet: 'mock',
    fleetChain: 'allowed',
    fleetCard: 'marketing',
    sets: ['dev'],
  },
  // ---- sandbox edits (TASK-221): `pnpm shots edit`. Logs on seed 1001 generated with
  // `encodeLog` (world/edit.ts); re-recorded for the Phase 3 layout (TASK-309: moved with their
  // island, rejected placements dropped) and the theme-first world (TASK-380: one pine that now
  // collides with a Coding fixture dropped) — hill: 6 raises + smooth + meadow top behind the HQ
  // village; flood: 16 lowers on the harbour bay's east shore and south arm; meadow: smooth + meadow paint + 19 props on the Coding island
  // (pines, rocks, flowers, bushes, a mushroom; macro view so the T3 flowers show); mixed (TASK-396,
  // was a lagoon islet before TASK-401 raised QA into a plateau): on the factory plateau's east end
  // two bushes and a palm removed, the ground flattened + meadow-painted for a cottage garden (palms,
  // flowers, lantern, bench), and a sand slipway cut down through the bluff wall to the sea (stepped
  // flattens + smooth). The panel shots reuse them.
  {
    id: 'E-panel',
    title: 'Edit panel · place',
    seed: 1001,
    cam: '-33.25,70,68.39,-47.25,6,-31.61',
    time: 15,
    simt: 2,
    width: 1280,
    height: 720,
    hud: true,
    panel: 'edit:prop',
    edit: EDIT_LOGS.hill,
    sets: ['edit'],
  },
  {
    id: 'E-hill',
    title: 'Hill behind the village',
    seed: 1001,
    cam: '-33.25,70,68.39,-47.25,6,-31.61',
    time: 15,
    simt: 2,
    edit: EDIT_LOGS.hill,
    sets: ['edit'],
  },
  {
    id: 'E-flood',
    title: 'Flooded bay',
    seed: 1001,
    cam: 'island:Hearthholm',
    time: 15,
    simt: 2,
    edit: EDIT_LOGS.flood,
    sets: ['edit'],
  },
  {
    id: 'E-meadow',
    title: 'Meadow + 19 props',
    seed: 1001,
    cam: '-138.93,23,194.61,-150.93,6,162.61',
    time: 14,
    simt: 2,
    edit: EDIT_LOGS.meadow,
    sets: ['edit'],
  },
  {
    id: 'E-mixed',
    title: 'Plateau garden + slipway',
    seed: 1001,
    cam: '167,30,-174.34,126.1,6,-167.14',
    time: 15,
    simt: 2,
    edit: EDIT_LOGS.mixed,
    sets: ['edit'],
  },
  {
    id: 'E-mobile-panel',
    title: 'Edit panel 390×844',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    width: 390,
    height: 844,
    hud: true,
    panel: 'edit',
    edit: EDIT_LOGS.flood,
    sets: ['edit'],
  },
  {
    id: 'E-land-panel',
    title: 'Edit panel 844×390 · paint',
    seed: 1001,
    cam: 'overview',
    time: 15,
    simt: 2,
    width: 844,
    height: 390,
    hud: true,
    panel: 'edit:paint',
    edit: EDIT_LOGS.mixed,
    sets: ['edit'],
  },
  // ---- opening sequence every 0.5 s (ART_BIBLE §8 timing review): `pnpm shots intro`
  // ---- M50 Ground Look reference set (TASK-612, mar-plans/GROUND.md): four island bodies at the
  // three working distances (T0 postcard 380 u, T1 island 150 u, T2 close 55 u), noon and golden hour.
  // Same seed as the wow set so before / after sheets line up.
  ...(['hq', 'coding', 'research', 'devops'] as const).flatMap((isl) =>
    (
      [
        ['t0', 380],
        ['t1', 150],
        ['t2', 55],
      ] as const
    ).flatMap(([tier, dist]) =>
      (
        [
          ['noon', 13],
          ['gold', 17.5],
        ] as const
      ).map(([tod, time]): ShotPreset => ({
        id: `G-${isl}-${tier}-${tod}`,
        title: `Ground ${isl} ${tier.toUpperCase()} ${tod}`,
        seed: 1001,
        cam: `ladder:${isl}:${dist}`,
        time,
        simt: 3,
        sets: ['ground'],
      })),
    ),
  ),
  // TASK-696: Design at T1 only (its pink-plum shore palms, D-191), same cam style as above
  ...(
    [
      ['noon', 13],
      ['gold', 17.5],
    ] as const
  ).map(([tod, time]): ShotPreset => ({
    id: `G-design-t1-${tod}`,
    title: `Ground design T1 ${tod}`,
    seed: 1001,
    cam: 'ladder:design:150',
    time,
    simt: 3,
    sets: ['ground'],
  })),
  ...Array.from({ length: 21 }, (_, i): ShotPreset => ({
    id: `I-${(i * 0.5).toFixed(1)}`,
    title: `Intro ${(i * 0.5).toFixed(1)} s`,
    seed: 1001,
    cam: 'overview',
    time: 15,
    hud: true,
    introt: i * 0.5,
    sets: ['intro'],
  })),
  // ---- zoom ladder (D-031, TASK-374): `pnpm shots ladder [--only=L-coding,L-pairs-coding]`.
  // L-<theme>: the far → near ladder; L-pairs-<theme>: each tier / LOD boundary at 1.06 b and 0.94 b.
  ...CAMPUS_THEMES.flatMap(([theme, name]): ShotPreset[] => {
    const l = FRAMING.ladder;
    const base = { seed: 1001, cam: `ladder:${theme}`, time: 14, simt: 2 };
    return [
      {
        ...base,
        id: `L-${theme}`,
        title: `Ladder · ${name}`,
        sets: ['ladder'],
        ladder: { island: theme, dists: [...l.dists], pitch: l.pitch, pairs: [] },
      },
      {
        ...base,
        id: `L-pairs-${theme}`,
        title: `Boundary pairs · ${name}`,
        sets: ['ladder'],
        ladder: { island: theme, dists: [], pitch: l.pitch, pairs: [...l.pairs] },
      },
    ];
  }),
  ...MOVE_SHOTS,
  ...TUNNEL_SHOTS,
  // Zoom-in blur pair (TASK-586): the HQ island at 24 u on the real orbit pitch curve
  // (`cam=zoom:<island>:<dist>`), high (tilt-shift → DOF hand-over) and medium (tilt-shift only);
  // the plaza, the clock tower and the stalls behind must all read sharp.
  ...(['high', 'medium'] as const).map((q): ShotPreset => ({
    id: `Z-zoom-${q}`,
    title: `Zoom blur · ${q} · 24 u`,
    seed: 1001,
    cam: 'zoom:hq:24',
    time: 14,
    simt: 2,
    quality: q,
    width: 960,
    height: 540,
    sets: ['dev'],
  })),
  // ---- TASK-603 (D-184): coast micro-landscapes on seed 1001 (raw cams from the sea; re-pin when
  // the coast pass moves them): the HQ mossy bridge, the Emberpeak and Beacon Rock sea arches (TASK-682:
  // 14 u out along the opening axis, looking through it), an HQ tide-pool shelf
  ...(
    [
      ['D-coast-arch-hq', 'Coast · HQ arch', '-10.3,4.5,86.5,-22,0.9,78.7'],
      ['D-coast-arch-devops', 'Coast · Emberpeak arch', '264.6,4.5,-74.6,264.6,0.8,-60.6'],
      ['D-coast-arch-marketing', 'Coast · Beacon Rock arch', '-197.8,4.3,29.3,-211.5,0.6,26.5'],
      // TASK-635: the Design arch the moved Design falls left room for (fall foot ≥ 12 u off)
      ['D-coast-arch-design', 'Coast · Design arch', '-78.9,4.5,-114,-92.6,0.7,-116.7'],
      ['D-coast-tide-hq', 'Coast · HQ tide pools', '-52.6,9,-50.8,-44.6,0.3,-59.8'],
      // TASK-684: a fall foot's rock rim and the ledge shrubs either side of the ribbon
      ['D-coast-fall-coding', 'Coast · Coding fall foot', '-79,7,218,-88,3,201'],
      ['D-coast-fall-hq', 'Coast · HQ east fall foot', '70,7,1,53,3.5,-6'],
    ] as const
  ).map(([id, title, cam]): ShotPreset => ({
    id,
    title,
    seed: 1001,
    cam,
    time: 11,
    simt: 4,
    quality: 'medium',
    width: 1280,
    height: 720,
    sets: ['dev'],
  })),
  // ---- TASK-505 (D-085): the HQ yacht marina and the star fort (the "prop showcase" cams of the
  // marina: `pnpm shots dev --only=D-marina-t0,D-marina-t1,D-marina-fort,D-marina-night`; raw cams,
  // seed 1001, re-pin when HQ's layout changes)
  ...MARINA_SHOTS,
  // ---- TASK-507 (D-089): the DevOps M25 kit placed and moving
  {
    id: 'W-funicular-dawn',
    title: 'Funicular Dawn',
    // TASK-507: the lower car turning at a switchback at 06:00 + 5 s (see FUNICULAR_DAWN_CAM)
    seed: 1001,
    cam: FUNICULAR_DAWN_CAM,
    time: 6,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-ember-lane-night',
    title: 'Ember Lane Night',
    // TASK-507: the smiths' trip hammers and sparks at 21:30 (see EMBER_LANE_CAM)
    seed: 1001,
    cam: EMBER_LANE_CAM,
    time: 21.5,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-lava-river-dusk',
    title: 'Lava River Dusk',
    // TASK-509c: the lava fall, the river and the ember bridge at 19:40 (see LAVA_RIVER_DUSK_CAM)
    seed: 1001,
    cam: LAVA_RIVER_DUSK_CAM,
    time: 19.67,
    simt: 6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-cable-dusk',
    title: 'Cable Dusk',
    // TASK-518 (study W20): from the south-west sea at ~90 u, pitch ~18°, 19:15: the stacks, the
    // gondola line with a cabin between the summit and the first stack, ON AIR, the summit glow
    seed: 2024,
    cam: '78,42,-170,150,14,-118',
    time: 19.25,
    simt: 12,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-on-air-rock',
    title: 'On-Air Rock',
    // TASK-518 (study W21): the W4 side but further west so the ON AIR face (normal -x) reads
    // (~45° instead of W4's ~65°), 22:00, two frames 0.6 s apart (the stack lamps blink)
    seed: 2024,
    cam: '96,52,-44,185,14,-108',
    time: 22,
    simt: 3,
    deltaT: 0.6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...MARKETING_M27_SHOTS,
  ...DEVOPS_M25_SHOTS,
  ...RESEARCH_M28_SHOTS,
  ...HILLWORKS_SHOTS,
  // ---- TASK-526 (D-107): the Research M28 wow presets (study W-star-stair-night / W-meridian-noon)
  {
    id: 'W-star-stair-night',
    title: 'Star Stair Night',
    // 22:05 +12 s (Comet Night, phase 0.23): from the sea north of the crag, the lit dome and the
    // lantern chain up the stair's switchbacks, the comet and its tail upper right over open sea
    // (TASK-531: yaw ≈ 104°, pitch −4°; more yaw brings the Coding island in, > 300 calls)
    seed: 1001,
    cam: '120.3,25,54,111.8,22.6,87.9',
    time: 22.08,
    simt: 12,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-meridian-noon',
    title: 'Meridian Noon',
    // high 3/4 from the noon-sun side (≈ 70 u, pitch ≈ 40°) at 12:00: the gnomon's shadow on the
    // brass noon line, the rim decks and their gazers, the crag
    seed: 1001,
    cam: '139,51,40.5,124,7,96',
    time: 12,
    simt: 6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  // ---- TASK-534 (D-118): the Research Tide-Lab wow presets and its dev close-ups (seed 1001 cams:
  // re-pin when the harbour moves). The HQ ferry calls here at sim 226 s (cycle 340 s).
  {
    id: 'W-sunken-noon',
    title: 'Sunken Noon',
    // 12:00 from above the breakwater: the streets under the turquoise lagoon, the tops above it,
    // fish round them, the sub down (bubbles at the dive point and between the tops)
    seed: 1001,
    cam: TIDE_LAB_CAMS.noon,
    time: 12,
    simt: 6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    // TASK-679: the shallow-ring sun glitter (D-177) only shows inside the sun's mirror lobe. At 10:00
    // sunDir ≈ (−0.33, 0.94, 0.01): a camera 34 u up and 12 u toward +x has the mirror point at the
    // frame centre, here the W8 breakwater, with the shallow / mid rings on two sides in the lobe
    id: 'W-glitter-am',
    title: 'Morning Glitter',
    seed: 1001,
    cam: '-52,34,3,-64,0,3',
    time: 10,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-tide-lab-dusk',
    title: 'Tide-Lab Dusk',
    // 19:15, the ferry just in (sim 229): the lit lab and its pool on the water, the harbour light's
    // beam, the ruins' tops, the campus windows (the study's observatory on the crag behind costs
    // 340+ calls / 860k+ tris: every frame holding it pulled the whole campus to LOD0)
    seed: 1001,
    cam: TIDE_LAB_CAMS.dusk,
    time: 19.25,
    simt: 229,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...TIDE_LAB_SHOTS,
  // ---- TASK-536 (D-126): the Carnival Pier by day, lit at dusk, and the moment the ferry arrives
  {
    id: 'W-carnival-noon',
    title: 'Carnival Pier Noon',
    seed: 1001,
    cam: CARNIVAL_CAMS.front,
    time: 12,
    // the ferry coming in (it stops at ≈ 40 s) fills the right half (TASK-554)
    simt: 37,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-carnival-dusk',
    title: 'Carnival Pier Dusk',
    seed: 1001,
    cam: CARNIVAL_CAMS.front,
    time: 19.75,
    simt: 8,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-carnival-arrival',
    title: 'Carnival Pier Arrival',
    seed: 1001,
    cam: CARNIVAL_CAMS.arrival,
    time: 13,
    simt: 41.35,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...CARNIVAL_SHOTS,
  // ---- TASK-537 (D-127): Colour Wharf, seed 1001 (frame the harbour, the campus cut: D-118)
  {
    id: 'W-colour-wharf-day',
    title: 'Colour Wharf · day',
    // the pastel row across the lagoon, paint pots down the breakwater, the lantern boat moored
    seed: 1001,
    cam: WHARF_CAMS.day,
    time: 11,
    simt: 6,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-colour-wharf-dusk',
    title: 'Colour Wharf · dusk',
    // the houses' colour on the water, the lamps coming on, the lantern boat leaving the bay
    seed: 1001,
    cam: WHARF_CAMS.dusk,
    time: 19,
    simt: 159,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-colour-wharf-arrival',
    title: 'Colour Wharf · ferry arrival',
    // the ferry just in: prism colours on the pavilion, the paint pots lit in turn
    seed: 1001,
    cam: WHARF_CAMS.arrival,
    time: 18.5,
    simt: 128,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...WHARF_SHOTS,
  // ---- TASK-541 (D-122): the Thrill Test Park at noon: the siren test, the bots on the loop
  {
    id: 'W-thrill-noon',
    title: 'Thrill Noon',
    seed: 1001,
    // from high over the station's side: the loop with the bots at its crown, the rink and its cars in
    // front, drop tower and hangars behind; the roof stays a strip at the bottom (TASK-554)
    cam: COASTER_CAM('-26,19,-8,3,3,1'),
    time: 12,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...COASTER_SHOTS,
  ...LAKE_SHOTS,
  // ---- TASK-545 (D-124): Morning shift and the Data Lake at night
  {
    id: 'W-morning-shift',
    title: 'Morning Shift',
    seed: 1001,
    // the line in a queue, the port behind: `simt` 51 = courier 2 half-way up off its cradle, in front of
    // the cliff (at 52 it sits against the trees, out of the tilt-shift band), arms swinging (TASK-554)
    cam: 'site:foundryYard:23,13,17,-3,2.5,-4',
    time: 7,
    simt: 51,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-data-lake-night',
    title: 'Data Lake Night',
    seed: 1001,
    // from across the water, higher: the pods' LEDs face it, the pavilion right, the cloud whole at the
    // top left; the frame ends at the island's edge instead of empty sea (TASK-554)
    cam: 'site:dataLake:22,16,-10,-2,2.5,-1.5',
    time: 21.5,
    simt: 8,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  ...FOUNDRY_SHOTS,
  // ---- TASK-512: the three wow presets TASK-502 specified (D-090)
  {
    id: 'W-kite-hill-afternoon',
    title: 'Kite Hill Afternoon',
    // 14:00 + 20 s Kite Day: the hill kites up round the knoll's foot (see KITE_HILL_CAM)
    seed: 1001,
    cam: KITE_HILL_CAM,
    time: 14,
    simt: 20,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-proving-grounds-noon',
    title: 'Proving Grounds Noon',
    // 12:00 + 3 s siren test: crate on its way up the drop tower, the fan spinning up (see PROVING_NOON_CAM)
    seed: 1001,
    cam: PROVING_NOON_CAM,
    time: 12,
    simt: 3,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-fairy-night',
    title: 'Fairy Night',
    // 22:00: the Tech Park's fairy-light grove, wreathed trees glowing, fireflies about (see FAIRY_NIGHT_CAM)
    seed: 1001,
    cam: FAIRY_NIGHT_CAM,
    time: 22,
    simt: 4,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  // TASK-608 sky v2: the low sun and the pre-dawn moon from the west side of the archipelago,
  // looking west-north-west over the sea (sun disc, halo, glint, god rays on high; moon phase +
  // stars by altitude on high; stratus sheets, wisps and cloud rims on medium / high)
  {
    id: 'W-sky-dusk',
    title: 'Sky Dusk',
    seed: 1001,
    cam: '60,24,40,349.8,34.5,117.7',
    time: 18.9,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  {
    id: 'W-sky-moon',
    title: 'Sky Moon',
    seed: 1001,
    cam: '60,24,40,345.8,73.5,116.6',
    time: 4.25,
    simt: 5,
    quality: 'medium',
    width: 1920,
    height: 1080,
    sets: ['wow'],
  },
  // TASK-677 bot proof shots (retires F-bot-lineup): QA bots on open ground W of the Coding solar field
  // (plaza + (-40.3, 28.6) = -150.5, 178.2, ground 8.3), a low front camera (pitch 25-40 deg). `bots=` picks the staging.
  ...(
    [
      [
        'F-bots',
        'Fleet muster · 15 bots, 3 chassis, 5 eye states',
        'muster',
        '-137,23.9,166,-132.7,8.7,147.6',
      ],
      [
        'F-bot-looks',
        'Bot looks · 9 looks in one row, hatless',
        'looks',
        '-132.7,13.7,158.9,-132.7,8.9,147.6',
      ],
      [
        'F-bot-eyes',
        'Bot eyes · 5 eye states on one look, hatless',
        'eyes',
        '-132.7,12.6,157.2,-132.7,9.2,147.6',
      ],
      [
        'F-bot-pair',
        'Bot vs portrait · scout, hauler, spire, each beside its panel portrait',
        'pair',
        '-133.2,16.5,160,-133.2,8.2,146.6',
      ],
    ] as const
  ).flatMap(([id, title, bots, cam]): ShotPreset[] =>
    [2, 6, 10].map((simt) => ({
      id: simt === 2 ? id : `${id}-${simt}`,
      title: simt === 2 ? title : `${title} · simt ${simt}`,
      seed: 1001,
      cam,
      width: 1600,
      height: 900,
      time: 14,
      simt,
      quality: 'medium',
      fleet: 'mock',
      bots,
      birds: false,
      sets: ['dev'],
    })),
  ),
  ...HORSESHOE_WOW,
  ...HORSESHOE_DEV,
];

export const SET_DEFAULTS: Record<
  ShotSet,
  { width: number; height: number; quality: 'low' | 'medium' | 'high' }
> = {
  ci: { width: 640, height: 360, quality: 'low' },
  dev: { width: 960, height: 540, quality: 'low' },
  wow: { width: 1920, height: 1080, quality: 'medium' },
  intro: { width: 640, height: 360, quality: 'low' },
  edit: { width: 960, height: 540, quality: 'low' },
  // zoom-ladder metric frames (TASK-374 adds the L-* presets)
  ladder: { width: 960, height: 540, quality: 'low' },
  // living close-up pairs (M14c): medium = 16 workers, drones, animated surfaces
  live: { width: 960, height: 540, quality: 'medium' },
  // M50 Ground Look reference set (TASK-612): island body at T0 / T1 / T2, noon and golden hour
  ground: { width: 1280, height: 720, quality: 'medium' },
};

export function shotsForSet(set: ShotSet): ShotPreset[] {
  return SHOT_PRESETS.filter((s) => s.sets.includes(set));
}

export function findShot(id: string): ShotPreset | undefined {
  return SHOT_PRESETS.find((s) => s.id === id);
}
