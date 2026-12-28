/**
 * The way ahead of a route on the sea (TASK-749), pure: which route is on the map, and where its
 * marks lie. `route-line.ts` draws them.
 *
 * The route shown is the one of the conversation on screen (the panel's, or the command card's), a plan
 * that waits for its approval included; with none it is the only one that runs. Another tab of the panel, or a route that is over: nothing.
 */
import { ROUTE_MAP } from '../content/route-map.ts';
import { pointAtLength } from '../core/math/catmull-rom.ts';
import type { ChatTurn, RouteRun } from '../fleet/protocol.ts';
import type { ThemeId } from '../world/types.ts';
import type { Berth, VoyageRoute } from './courier-route.ts';

/** What the panel shows: a conversation's id, `''` another tab, null nothing of the panel. */
export type MapFocus = string | null;

const open = (r: RouteRun): boolean =>
  r.status === 'running' || r.status === 'paused' || r.status === 'interrupted';

/** Plans as runs that have not begun, one object per plan: the map asks every frame. */
const plans = new WeakMap<ChatTurn, RouteRun>();
type Routed = ChatTurn & Pick<RouteRun, 'route'>;
function proposed(chat: string, turn: Routed): RouteRun {
  let p = plans.get(turn);
  if (!p) {
    const { id, route, at } = turn;
    const steps = route.steps.map(() => ({ state: 'planned' as const }));
    p = { id, chat, turn: id, route, status: 'paused', steps, at, updatedAt: at, costUsd: 0 };
    plans.set(turn, p);
  }
  return p;
}

/** `turns`: the messages of a conversation, as far as they are here. */
export function routeOnMap(
  routes: readonly RouteRun[],
  focus: MapFocus,
  now: number,
  turns?: (chat: string) => readonly ChatTurn[] | undefined,
): RouteRun | null {
  if (focus === '') return null;
  const known = routes.filter((r) => r.at <= now);
  if (focus !== null) {
    const mine = known.filter((r) => r.chat === focus).sort((a, b) => b.at - a.at);
    const live = mine.find(open);
    if (live) return live;
    const said = turns?.(focus) ?? [];
    let i = said.length - 1;
    while (i >= 0 && !said[i].route) i--;
    if (i >= 0 && !mine.some((r) => r.turn === said[i].id))
      return proposed(focus, said[i] as Routed);
    if (mine.length > 0) return null;
  }
  const running = known.filter((r) => r.status === 'running');
  return running.length === 1 ? running[0] : null;
}

export type StepMark = 'done' | 'now' | 'planned';

export interface RoutePlan {
  run: RouteRun;
  steps: { island: ThemeId; n: number; mark: StepMark; twin: number }[];
  /** Leg into step `i + 1`; done once that step has started. */
  legs: { from: ThemeId; to: ThemeId; done: boolean }[];
  /** Changes with anything drawn. */
  sig: string;
}

export function routePlan(run: RouteRun): RoutePlan {
  const now = run.steps.findIndex((s) => s.state !== 'done');
  const seen = new Map<ThemeId, number>();
  const steps = run.route.steps.map((s, i) => {
    const twin = seen.get(s.island) ?? 0;
    seen.set(s.island, twin + 1);
    const mark: StepMark = run.steps[i]?.state === 'done' ? 'done' : i === now ? 'now' : 'planned';
    return { island: s.island, n: i + 1, mark, twin };
  });
  // the way behind: the report has set out for every step that has started
  const legs = steps.slice(1).map((s, i) => ({
    from: steps[i].island,
    to: s.island,
    done: run.steps[i + 1]?.state !== 'planned',
  }));
  const sig = `${run.id} ${steps.map((s, i) => `${s.island}:${s.mark}:${legs[i - 1]?.done ?? ''}`).join(' ')}`;
  return { run, steps, legs, sig };
}

/** A mark on a leg: where, its heading (unit) and whether that leg is done. */
export interface LineMark {
  x: number;
  z: number;
  dx: number;
  dz: number;
  done: boolean;
}

/** Gap between marks for a camera `height` u over the sea: doubles with the height. */
export function markSpacing(height: number): number {
  const S = ROUTE_MAP.spacing;
  return S.base * 2 ** Math.max(0, Math.floor(Math.log2(Math.max(height, 1) / S.height) + 1));
}

const _a = { x: 0, y: 0 };
const _b = { x: 0, y: 0 };

/**
 * The marks of one leg every `gap` u (done legs closer: their dashes read as one stroke), `shift` u
 * further along (the way ahead drifts). Nothing within `clear` of either berth.
 */
export function legMarks(
  route: VoyageRoute,
  done: boolean,
  gap: number,
  shift: number,
  out: LineMark[],
): void {
  const { clear } = ROUTE_MAP;
  const { dashShare } = ROUTE_MAP.spacing;
  const step = done ? gap * dashShare : gap;
  const end = route.total - clear;
  for (let d = clear + (done ? 0 : shift % step); d <= end; d += step) {
    const a = pointAtLength(route.pts, route.lens, d + 0.5, false, _a);
    const b = pointAtLength(route.pts, route.lens, d - 0.5, false, _b);
    const len = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const dx = (a.x - b.x) / len;
    const dz = (a.y - b.y) / len;
    const p = pointAtLength(route.pts, route.lens, d, false, _a);
    out.push({ x: p.x, z: p.y, dx, dz, done });
  }
}

/** Where step disc of radius `r` stands off `berth`; `twin`: the island's nth number. */
export function discSpot(berth: Berth, r: number, twin: number): { x: number; z: number } {
  const hx = Math.cos(berth.rotY);
  const hz = Math.sin(berth.rotY);
  const out = ROUTE_MAP.outBase + r * ROUTE_MAP.out;
  const side = twin * r * ROUTE_MAP.twin;
  return { x: berth.x + hx * out - hz * side, z: berth.z + hz * out + hx * side };
}
