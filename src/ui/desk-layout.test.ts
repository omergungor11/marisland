import { describe, expect, it } from 'vitest';
import { DESK, type InspectorMode } from '../content/desk.ts';
import { FRAMING } from '../content/camera.ts';
import { barBox, coveredBoxes, deskInsets, deskLayout, type Box } from './desk-layout.ts';

const SIZES: [number, number][] = [
  [600, 480],
  [768, 1024],
  [960, 540],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
];
const MODES: InspectorMode[] = ['closed', 'narrow', 'wide'];
const over = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

describe('deskLayout (TASK-720)', () => {
  it('keeps HUD row, dock and inspector apart and inside every viewport', () => {
    for (const [vw, vh] of SIZES)
      for (const mode of MODES) {
        const at = `${vw}×${vh} ${mode}`;
        const d = deskLayout(vw, vh, mode, true);
        const boxes = coveredBoxes(d);
        for (const [i, a] of boxes.entries()) {
          expect(a.l, at).toBeGreaterThanOrEqual(0);
          expect(a.t, at).toBeGreaterThanOrEqual(0);
          expect(a.r, at).toBeLessThanOrEqual(vw);
          expect(a.b, at).toBeLessThanOrEqual(vh);
          for (const b of boxes.slice(i + 1)) expect(over(a, b), at).toBe(false);
        }
        expect(d.inspector !== null, at).toBe(mode !== 'closed');
        expect(d.bar, at).not.toBeNull();
      }
  });

  it('has the dock on screen with the narrow inspector, at the acceptance sizes', () => {
    for (const [vw, vh] of [
      [960, 540],
      [1280, 720],
      [1920, 1080],
    ]) {
      const d = deskLayout(vw, vh, 'narrow', true);
      expect(d.dock).not.toBeNull();
      expect((d.dock as Box).r - (d.dock as Box).l).toBeGreaterThanOrEqual(
        DESK.layout.dockMinWidth,
      );
      expect(d.rows).toBeGreaterThanOrEqual(7); // a row per island
    }
  });

  it('leaves world to pan between the cards', () => {
    for (const [vw, vh] of [
      [960, 540],
      [1280, 720],
      [1920, 1080],
    ]) {
      const d = deskLayout(vw, vh, 'narrow', true);
      const right = (d.inspector as Box).l;
      expect(right).toBeGreaterThan(vw * 0.55);
      expect((d.dock as Box).t - (d.bar as Box).b).toBeGreaterThan(vh * 0.3);
    }
  });

  it('small viewport: no dock, the HUD row stays, the inspector is a sheet above it', () => {
    const d = deskLayout(390, 844, 'narrow', true);
    expect(d).toMatchObject({ mode: 'sheet', dock: null, bar: null });
    expect((d.inspector as Box).b).toBe(844 - DESK.layout.sheet.wrapClear);
    expect(deskLayout(844, 390, 'closed', true)).toMatchObject({ dock: null, inspector: null });
  });

  it('no fleet: no dock, the HUD row stays at the bottom', () => {
    const d = deskLayout(1280, 720, 'closed', false);
    expect(coveredBoxes(d)).toEqual([]);
    expect(deskInsets(d, 1280, 720, FRAMING.hudInsets)).toEqual(FRAMING.hudInsets);
    expect((deskLayout(1280, 720, 'wide', false).inspector as Box).b).toBe(
      720 - DESK.layout.barClear,
    );
  });

  it('wraps the HUD row into the width it gets', () => {
    const one = barBox(1000);
    const two = barBox(240);
    expect(one.b - one.t).toBe(DESK.layout.bar.dial);
    expect(two.b).toBeGreaterThan(one.b);
    expect(two.r - two.l).toBeLessThanOrEqual(240);
  });

  it('frames the camera in the free part of the screen', () => {
    const d = deskLayout(1280, 720, 'narrow', true);
    const i = deskInsets(d, 1280, 720, FRAMING.hudInsets);
    expect(i.right).toBe(1280 - (d.inspector as Box).l + DESK.layout.gap);
    expect(i.bottom).toBe(720 - (d.dock as Box).t + DESK.layout.gap);
  });
});
