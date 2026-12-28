/**
 * The route card (TASK-743): what it says and which button it has. Every decision is here, pure;
 * `ui/route-card.ts` only draws it. An approval names what is on screen, and `sig` changes with
 * anything on the card, so a press on a card that is no longer the drawn one can be dropped.
 */
import { CHAT, CHAT_VIEW } from '../content/chat.ts';
import { money } from '../content/fleet.ts';
import { THEMES } from '../content/themes.ts';
import type { ChatRoute, ChatTurn, FleetIsland, RouteRun } from './protocol.ts';

const R = CHAT_VIEW.route;

export type CardButton = 'approve' | 'go' | 'stop' | 'save' | 'job';

export interface CardStep {
  island: FleetIsland;
  name: string;
  task: string;
  gives: string;
  /** Research that code put in front. */
  added: boolean;
  /** Set once the route runs. */
  state?: RouteRun['steps'][number]['state'];
  stateText?: string;
}

export interface CardModel {
  head: string;
  title: string;
  capUsd: number;
  /** Label, value. */
  facts: [string, string][];
  research: string[];
  steps: CardStep[];
  /** The run's state in words ('' not approved), and why it stands. */
  status: string;
  why: string;
  runState: RouteRun['status'] | '';
  buttons: CardButton[];
  /** A line under the buttons: what a press does, or why there is no button. */
  note: string;
  /** What an approval or "Devam et" names. */
  ids: { chat: string; turn: string; key: string; run: string };
  sig: string;
}

export interface CardInput {
  chat: string;
  turn: string;
  route: ChatRoute;
  run?: RouteRun;
  /** A later turn of the conversation has a route of its own. */
  superseded: boolean;
  /** Why nothing can be sent now ('' it can). */
  blocked: '' | 'off' | 'offline';
  /** Its sessions are a job the İşler tab can show. */
  hasJob: boolean;
  /** TASK-750: unset: the bridge keeps no recipes; `name`: this run is kept already. */
  recipe?: { name?: string };
  brandName(id: string): string | undefined;
  projectName(id: string): string | undefined;
  tzMin: number;
}

/** The run of a turn: the newest, should there ever be two. */
export function runOf(
  routes: readonly RouteRun[] | undefined,
  chat: string,
  turn: string,
): RouteRun | undefined {
  return routes?.filter((r) => r.chat === chat && r.turn === turn).sort((a, b) => b.at - a.at)[0];
}

/** Turns whose route has a newer one after it. */
export function supersededTurns(turns: readonly ChatTurn[]): Set<string> {
  const routed = turns.filter((t) => t.route);
  return new Set(routed.slice(0, -1).map((t) => t.id));
}

export function dayText(at: number, tzMin: number): string {
  const [y, m, d] = new Date(at + tzMin * 60_000).toISOString().slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

function estimateText(e: ChatRoute['estimate']): string {
  const parts = [
    e.ms === undefined ? '' : `${Math.max(1, Math.round(e.ms / 60_000))} dk`,
    e.costUsd === undefined ? '' : money(e.costUsd),
  ].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} (${R.samples(e.samples)})` : R.unknown;
}

function researchLines(r: ChatRoute['research'], tzMin: number): string[] {
  if (r.state === 'planned') return [R.research.planned];
  if (r.state === 'added')
    return [R.research.added, ...(r.refused ? [R.research.refused(CHAT.skip[r.refused])] : [])];
  return [
    R.research.skipped(CHAT.skip[r.why]),
    ...(r.note ? [R.research.note(r.note.title, dayText(r.note.at, tzMin))] : []),
  ];
}

export function cardModel(c: CardInput): CardModel {
  // once approved, the card shows the route exactly as it was approved
  const route = c.run?.route ?? c.route;
  const { run } = c;
  const facts: [string, string][] = [
    [R.brand, route.brand ? (c.brandName(route.brand) ?? route.brand) : R.noBrand],
    [R.project, route.project ? (c.projectName(route.project) ?? route.project) : R.noProject],
    [R.estimate, estimateText(route.estimate)],
    [R.cap, R.capText(route.capUsd)],
    ...(run
      ? [
          [R.spent, run.costOpen ? R.atLeast(money(run.costUsd)) : money(run.costUsd)] as [
            string,
            string,
          ],
        ]
      : []),
  ];
  const steps = route.steps.map((s, i): CardStep => {
    const state = run?.steps[i]?.state;
    return {
      island: s.island,
      name: THEMES[s.island].displayName,
      task: s.task,
      gives: s.gives,
      added: i === 0 && route.research.state === 'added',
      ...(run ? { state: state ?? 'planned', stateText: R.state[state ?? 'planned'] } : {}),
    };
  });
  const buttons: CardButton[] = [];
  let note = '';
  if (run) {
    const open =
      run.status === 'running' || run.status === 'paused' || run.status === 'interrupted';
    if (run.status === 'paused' || run.status === 'interrupted') buttons.push('go');
    if (open) buttons.push('stop');
    if (run.status === 'done' && c.recipe) {
      if (c.recipe.name !== undefined) note = CHAT_VIEW.recipes.saved(c.recipe.name);
      else if (!c.blocked) buttons.push('save');
    }
    if (c.hasJob) buttons.push('job');
  } else if (c.superseded) note = R.superseded;
  else {
    buttons.push('approve');
    note = R.approveNote;
  }
  if (c.blocked && (buttons.includes('approve') || buttons.includes('stop')))
    note = c.blocked === 'off' ? R.off : R.offline;
  const model: Omit<CardModel, 'sig'> = {
    head: run ? R.runHead : R.head,
    title: route.title,
    capUsd: route.capUsd,
    facts,
    research: researchLines(route.research, c.tzMin),
    steps,
    status: run ? R.run[run.status] : '',
    why: run?.why ?? '',
    runState: run?.status ?? '',
    buttons,
    note,
    ids: { chat: c.chat, turn: c.turn, key: route.key, run: run?.id ?? '' },
  };
  return { ...model, sig: JSON.stringify(model) };
}

export const approveLabel = (m: CardModel): string => R.approve(m.steps.length, m.capUsd);

/** A task in one line: its first one (TASK-758). */
export const taskLine = (task: string): string => task.trim().split('\n')[0].trim();
