import { describe, expect, it } from 'vitest';
import { DESK, type InspectorMode } from '../content/desk.ts';
import { FRAMING } from '../content/camera.ts';
import { coveredBoxes, deskInsets, deskLayout, type Box } from './desk-layout.ts';

const PHONES: [number, number][] = [
  [360, 640],
  [390, 844],
  [844, 390],
];
const DESKS: [number, number][] = [
  [600, 480],
  [768, 1024],
  [960, 540],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1512, 860],
  [1920, 1080],
  [2560, 1440],
];
/** The sizes the panel is used at. */
const MAIN: [number, number][] = [
  [1280, 720],
  [1512, 860],
  [1920, 1080],
];
const MODES: InspectorMode[] = ['closed', 'narrow', 'wide'];
const over = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const w = (b: Box | null): number => (b ? b.r - b.l : 0);

describe('deskLayout (TASK-756)', () => {
  it('keeps every box apart and inside every viewport', () => {
    for (const [vw, vh] of [...PHONES, ...DESKS])
      for (const mode of MODES)
        for (const strip of [false, true]) {
          const at = `${vw}×${vh} ${mode} ${strip}`;
          const d = deskLayout(vw, vh, mode, true, strip);
          const boxes = coveredBoxes(d);
          for (const [i, a] of boxes.entries()) {
            expect(a.l, at).toBeGreaterThanOrEqual(0);
            expect(a.t, at).toBeGreaterThanOrEqual(0);
            expect(a.r, at).toBeLessThanOrEqual(vw);
            expect(a.b, at).toBeLessThanOrEqual(vh);
            for (const b of boxes.slice(i + 1)) expect(over(a, b), at).toBe(false);
          }
          expect(d.inspector !== null, at).toBe(mode !== 'closed');
          expect(d.line !== null, at).toBe(mode === 'wide');
          expect(d.bar === null, at).toBe(d.barAt === 'off');
        }
  });

  it('closed: the command card in the middle at the bottom, no strip', () => {
    for (const [vw, vh] of [...PHONES, ...DESKS]) {
      const d = deskLayout(vw, vh, 'closed', true);
      const c = d.command as Box;
      expect(d.strip).toBeNull();
      expect(Math.abs((c.l + c.r) / 2 - vw / 2)).toBeLessThanOrEqual(1);
      // most of the map stays free above it
      expect(c.t).toBeGreaterThan(vh * 0.6);
    }
  });

  it('a step to read: the command card grows upward and keeps clear (TASK-758)', () => {
    for (const [vw, vh] of [...PHONES, ...DESKS])
      for (const mode of ['closed', 'narrow'] as const) {
        const at = `${vw}×${vh} ${mode}`;
        const low = deskLayout(vw, vh, mode, true);
        const d = deskLayout(vw, vh, mode, true, false, true);
        expect(d.command === null, at).toBe(low.command === null);
        if (!d.command || !low.command) continue;
        expect(low.commandHigh, at).toBe(false);
        expect(d.commandHigh, at).toBe(true);
        // the same place and width, only the top moves
        expect([d.command.l, d.command.r, d.command.b]).toEqual([
          low.command.l,
          low.command.r,
          low.command.b,
        ]);
        expect(d.command.b - d.command.t, at).toBeGreaterThanOrEqual(DESK.layout.command.highMin);
        expect(d.command.t, at).toBeGreaterThan(0);
        const boxes = coveredBoxes(d);
        for (const [i, a] of boxes.entries())
          for (const b of boxes.slice(i + 1)) expect(over(a, b), at).toBe(false);
        // the camera frames what is left above it
        expect(deskInsets(d, vw, vh, FRAMING.hudInsets).bottom).toBe(
          vh - d.command.t + DESK.layout.gap,
        );
      }
    // a phone: more than a third is left for the map
    const phone = deskLayout(390, 844, 'closed', true, false, true).command as Box;
    expect(phone.t).toBeGreaterThanOrEqual(844 * 0.35);
    // the full panel shows the steps itself
    expect(deskLayout(1512, 860, 'wide', true, false, true).command).toBeNull();
  });

  it('full panel: the whole height, the map beside it, no command card', () => {
    for (const [vw, vh] of MAIN) {
      const d = deskLayout(vw, vh, 'wide', true);
      const p = d.inspector as Box;
      expect([p.t, p.b]).toEqual([DESK.layout.margin, vh - DESK.layout.margin]);
      expect(p.l).toBeGreaterThan(vw * 0.28);
      expect(d.command).toBeNull();
      expect(d.barAt).toBe('low');
      // the screens inside get their wide layouts
      expect(w(p) - DESK.layout.menu.width).toBeGreaterThanOrEqual(DESK.layout.boardNarrow);
      expect(d.line?.rows).toBeGreaterThanOrEqual(14); // two rows per island
    }
  });

  it('narrow card: the command card stays beside it', () => {
    for (const [vw, vh] of MAIN) {
      const d = deskLayout(vw, vh, 'narrow', true);
      expect(w(d.command)).toBeGreaterThanOrEqual(DESK.layout.command.min);
      expect((d.command as Box).r).toBeLessThan((d.inspector as Box).l);
    }
  });

  it('terminal strip: at the bottom, also under the full panel', () => {
    for (const [vw, vh] of MAIN)
      for (const mode of MODES) {
        const d = deskLayout(vw, vh, mode, true, true);
        expect(d.strip, mode).not.toBeNull();
        expect(w(d.strip)).toBeGreaterThanOrEqual(DESK.layout.stripMinWidth);
        expect(d.command).toBeNull();
      }
    expect(deskLayout(390, 844, 'closed', true, true).strip).toBeNull();
    expect(deskLayout(960, 540, 'wide', true, true).strip).toBeNull();
  });

  it('phone: the panel covers the screen, HUD row and all', () => {
    const d = deskLayout(390, 844, 'wide', true);
    expect(d).toMatchObject({ mode: 'sheet', barAt: 'off', bar: null, command: null });
    expect(d.inspector).toEqual({ l: 8, t: 8, r: 382, b: 836 });
  });

  it('no fleet: the HUD row stays at the bottom', () => {
    const d = deskLayout(1280, 720, 'closed', false);
    expect(coveredBoxes(d)).toEqual([]);
    expect(d.barAt).toBe('bottom');
    expect(deskInsets(d, 1280, 720, FRAMING.hudInsets)).toEqual(FRAMING.hudInsets);
    expect((deskLayout(1280, 720, 'wide', false).inspector as Box).b).toBe(
      720 - DESK.layout.barClear,
    );
  });

  it('frames the camera in the free part of the screen', () => {
    const { gap } = DESK.layout;
    const open = deskLayout(1280, 720, 'wide', true);
    expect(deskInsets(open, 1280, 720, FRAMING.hudInsets).right).toBe(
      1280 - (open.inspector as Box).l + gap,
    );
    const shut = deskLayout(1280, 720, 'closed', true);
    expect(deskInsets(shut, 1280, 720, FRAMING.hudInsets).bottom).toBe(
      720 - (shut.command as Box).t + gap,
    );
  });
});
