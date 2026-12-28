import * as THREE from 'three';
import type { CameraSystem, CameraWorld } from '../camera/controls.ts';
import { islandNear, themeOf } from '../camera/poses.ts';
import { FRAMING } from '../content/camera.ts';
import { FLEET, FLEET_CARD } from '../content/fleet.ts';
import { THEME_ACCENTS } from '../content/islands-ui.ts';
import type { ShotPreset } from '../content/shots.ts';
import { THEMES } from '../content/themes.ts';
import type { AppEvents, Emitter } from '../core/events.ts';
import type { Scope } from '../core/scope.ts';
import type { FleetStore } from '../fleet/client.ts';
import { createKb, httpBaseOf } from '../fleet/kb.ts';
import type { PickHit } from '../interact/picking.ts';
import type { Couriers } from '../life/couriers.ts';
import type { FleetBots } from '../life/fleet-bots.ts';
import { THEME_IDS, type ThemeId } from '../world/types.ts';
import { createCourierCard } from './courier-card.ts';
import { deskInsets } from './desk-layout.ts';
import { createDesk, type Desk } from './desk.ts';
import { createFleetTip } from './fleet-tip.ts';
import type { Hud } from './hud.ts';
import { themeIcon } from './theme-icons.ts';

/**
 * Everything the fleet puts on the HUD: panel v2 (TASK-720), the courier card and the bot tip. The
 * app imports this module on demand (TASK-708), so it takes the live world through getters: a new
 * seed replaces the islands, the bots and the ships.
 */
export interface FleetUiDeps {
  hud: Hud;
  fleet: FleetStore;
  fleetUrl: string;
  /** The bridge's key as this tab has it now (TASK-752). */
  fleetKey(): string;
  seed: number;
  capture: boolean;
  /** Fleet clock (ms; fixed under capture). */
  now(): number;
  /** The `?shot=` preset: a list, its search text, a session, a courier card. */
  preset: ShotPreset | undefined;
  cam: CameraSystem;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  events: Emitter<AppEvents>;
  /** The app's: everything here goes with it. */
  scope: Scope;
  world(): CameraWorld;
  bots(): FleetBots | null;
  couriers(): Couriers | null;
  /** TASK-749: the conversation of the route line on the map. */
  routeChat(): string | null;
}

export interface FleetUi {
  desk: Desk;
  /** Every HUD frame. */
  sync(): void;
  botTip(hit: PickHit | null, x: number, y: number): void;
}

export function createFleetUi(d: FleetUiDeps): FleetUi {
  const { hud: h, fleet, cam, camera, canvas, events, scope, preset, now: wallNow } = d;
  const isleOf = (t: ThemeId): string =>
    d.world().islands.find((i) => themeOf(i) === t)?.name ?? '';
  let focusTheme: ThemeId | null = null;
  // created before the courier card: its capture-phase Esc runs first
  const dk = createDesk(h.el, {
    store: fleet,
    kb: createKb(fleet.mode, {
      httpBase: httpBaseOf(d.fleetUrl),
      seed: d.seed,
      now: wallNow(),
      key: d.fleetKey,
    }),
    accents: THEME_ACCENTS,
    iconFor: (t) => themeIcon(THEMES[t].icon, 15),
    islandName: isleOf,
    now: wallNow,
    capture: d.capture,
    onFly: (t) => {
      if (cam.tier === 0 || focusTheme !== t) void cam.flyToIsland(isleOf(t));
    },
    onLayout: (l) => {
      cam.setSafeInsets(
        deskInsets(l, window.innerWidth, window.innerHeight, FRAMING.hudInsets),
        !d.capture,
      );
      h.setTopBar(l.barAt !== 'bottom');
      h.relayout();
    },
    onState: ({ board, waiting }) => {
      h.setState({ admin: board ? 'open' : 'closed', waiting });
      events.emit('panelOpen', { open: board });
    },
    covered: () => h.sheetOpen,
    cardOpen: () => cc.onScreen,
  });
  scope.defer(() => dk.dispose());
  // M51 courier card (TASK-622)
  const shipAt = new THREE.Vector3();
  const ship = new THREE.Matrix4();
  const cc = createCourierCard(h.el, {
    store: fleet,
    plans: () => d.couriers()?.plans ?? [],
    accents: THEME_ACCENTS,
    iconFor: (t) => themeIcon(THEMES[t].icon, 15),
    anchor: (t, out) => {
      const m = d.couriers()?.ships[THEME_IDS.indexOf(t)];
      if (!m || !m.visible || m.count === 0) return false;
      ship.fromArray(m.instanceMatrix.array as Float32Array, 0);
      shipAt.setFromMatrixPosition(ship).setY(shipAt.y + FLEET_CARD.anchorLift);
      shipAt.project(camera);
      if (shipAt.z > 1 || Math.abs(shipAt.x) > 1 || Math.abs(shipAt.y) > 1) return false;
      out.x = ((shipAt.x + 1) / 2) * canvas.clientWidth;
      out.y = ((1 - shipAt.y) / 2) * canvas.clientHeight;
      return true;
    },
    openSession: (id) => dk.inspector.open({ kind: 'session', id }),
    avoid: () => dk.covered,
    bottomClear: () => dk.bottomClear,
  });
  scope.defer(() => cc.dispose());
  // TASK-572: the T0 island labels keep clear of the cards
  h.setLabelAvoid(() => dk.covered);
  scope.defer(() => h.setLabelAvoid(null));
  // M41: a bound bot opens its session, any other department bot a new-session box
  scope.defer(
    events.on('picked', ({ kind, id }) => {
      // TASK-749: a ship that carries a route's report, and the line, open the conversation
      const chat =
        kind === 'agent:couriers'
          ? (d.couriers()?.plans[id]?.route?.chat ?? null)
          : kind === 'agent:route'
            ? d.routeChat()
            : null;
      if (kind === 'agent:couriers' && !chat) return cc.show(THEME_IDS[id]);
      cc.hide();
      if (chat) return dk.inspector.showBoard(`sohbet:${chat}`);
      const bots = d.bots();
      if (kind !== 'agent:workers' || !bots) return;
      const s = bots.sessionOf(id);
      const isl = s ? null : (bots.islandOf(id) ?? focusTheme);
      if (s) dk.inspector.open({ kind: 'session', id: s.id });
      else if (isl) dk.inspector.open({ kind: 'draft', island: isl });
    }),
  );
  // capture presets: a list, its search text, a session
  if (preset?.fleetList) {
    if (preset.fleetQuery) dk.inspector.setQuery(preset.fleetQuery);
    const l = preset.fleetList;
    dk.inspector.open(
      l === 'inbox' ? { kind: 'inbox' } : { kind: 'list', island: l === 'fleet' ? null : l },
    );
  }
  if (preset?.fleetOpen) {
    const id =
      preset.fleetOpen === 'running' ? dk.inspector.firstLive(wallNow()) : preset.fleetOpen;
    dk.inspector.open({ kind: 'session', id });
  }
  if (preset?.fleetTerm) dk.openTerminal(preset.fleetTerm);
  if (preset?.fleetCard) cc.show(preset.fleetCard);
  if (preset?.fleetGive) {
    dk.give.show(preset.fleetGive);
    dk.flush();
  }
  const tip = createFleetTip(h.el);
  scope.defer(() => tip.dispose());
  // the island is re-picked only once the target moved `focusMoveU` (or the world changed)
  let fx = NaN;
  let fz = NaN;
  scope.defer(events.on('seedChanged', () => (fx = NaN)));
  const target = new THREE.Vector3();
  return {
    desk: dk,
    botTip(hit, x, y) {
      const s = hit?.name === 'workers' ? d.bots()?.sessionOf(hit.id) : null;
      if (s) tip.show(s, THEME_ACCENTS[s.island], x, y);
      else tip.hide();
      cc.hover(hit?.name === 'couriers' ? THEME_IDS[hit.id] : null, x, y);
    },
    sync() {
      const on = !h.photoMode && !h.editing && h.visible && h.el.classList.contains('mar-hud-on');
      if (on) {
        cam.controls.getTarget(target);
        if (!(Math.hypot(target.x - fx, target.z - fz) < FLEET.focusMoveU)) {
          fx = target.x;
          fz = target.z;
          const isl = islandNear(d.world(), fx, fz, FLEET.focusReach);
          focusTheme = isl ? (themeOf(isl) ?? null) : null;
        }
        dk.setFocusIsland(cam.tier >= 1 ? focusTheme : null);
      }
      dk.update(wallNow(), on);
      cc.update(d.couriers()?.nowMs ?? wallNow(), on && fleet.ready && !fleet.refused);
    },
  };
}
