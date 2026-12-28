import { describe, expect, it } from 'vitest';
import { GOVERNOR, GOVERNOR_DPR_FLOOR, GOVERNOR_START_DPR } from '../content/governor.ts';
import {
  Governor,
  governorLabel,
  governorLevels,
  percentile,
  startLevel,
  type GovernorAction,
} from './governor.ts';

/** Feed `seconds` of frames of `ms` each starting at `t`; returns the end time and actions. */
function run(
  g: Governor,
  t: number,
  seconds: number,
  ms: number,
): { t: number; actions: GovernorAction[] } {
  const actions: GovernorAction[] = [];
  const end = t + seconds;
  while (t < end) {
    t += ms / 1000;
    const a = g.sample(ms, t);
    if (a) actions.push(a);
  }
  return { t, actions };
}

describe('governorLevels', () => {
  it('steps DPR to the floor, then caps the tier', () => {
    const l = governorLevels(1.75, GOVERNOR_DPR_FLOOR.high, GOVERNOR);
    // no 1.08 before 1: a step that changes a tenth of the ratio is not worth a step
    expect(l.map((x) => x.dpr)).toEqual([1.75, 1.49, 1.27, 1, 1]);
    expect(l.map((x) => x.tierCap)).toEqual([3, 3, 3, 3, 2]);
  });

  it('starts at the remembered ratio, else at the default of the quality', () => {
    const l = governorLevels(1.75, GOVERNOR_DPR_FLOOR.high, GOVERNOR);
    expect(startLevel(l, GOVERNOR_START_DPR.high)).toBe(2);
    expect(startLevel(l, 1.75)).toBe(0);
    expect(startLevel(l, 1)).toBe(3); // never a level that takes detail away
    expect(startLevel(l, 0.4)).toBe(3);
    expect(startLevel(l, NaN)).toBe(0);
    // a plain screen: the only ratio there is
    expect(startLevel(governorLevels(1, 1, GOVERNOR), GOVERNOR_START_DPR.high)).toBe(0);
  });

  it('skips DPR steps when already at the floor', () => {
    const l = governorLevels(1, GOVERNOR_DPR_FLOOR.medium, GOVERNOR);
    expect(l).toEqual([
      { dpr: 1, tierCap: 3 },
      { dpr: 1, tierCap: 2 },
    ]);
  });
});

describe('percentile', () => {
  it('nearest-rank p90', () => {
    const a = Float64Array.from([5, 1, 4, 2, 3, 10, 9, 8, 7, 6]);
    expect(percentile(a, 10, 0.9)).toBe(9);
    expect(percentile(a, 0, 0.9)).toBeNaN();
  });
});

describe('Governor', () => {
  const levels = governorLevels(1.75, GOVERNOR_DPR_FLOOR.high, GOVERNOR);

  it('does nothing at the top while frames are fast', () => {
    const g = new Governor(levels, GOVERNOR);
    expect(run(g, 0, 30, 16.7).actions).toEqual([]);
    expect(g.state.level).toBe(0);
  });

  it('drops one level after ≥ 2 s of p90 > 20 ms, DPR first', () => {
    const g = new Governor(levels, GOVERNOR);
    const r = run(g, 0, 6, 30);
    expect(r.actions).toHaveLength(1);
    const a = r.actions[0];
    expect(a.kind).toBe('down');
    expect(a.to.dpr).toBeLessThan(a.from.dpr);
    expect(a.to.tierCap).toBe(3);
    // settle + window fill + 2 s hold
    expect(a.t).toBeGreaterThanOrEqual(GOVERNOR.settleSeconds + GOVERNOR.windowSeconds + 2 - 0.05);
  });

  it('a short spike does not trigger', () => {
    const g = new Governor(levels, GOVERNOR);
    let t = run(g, 0, 4, 16).t;
    t = run(g, t, 1.5, 40).t;
    expect(run(g, t, 4, 16).actions).toEqual([]);
  });

  it('keeps dropping to the last level under sustained load, then stops', () => {
    const g = new Governor(levels, GOVERNOR);
    const r = run(g, 0, 60, 40);
    expect(r.actions.map((a) => a.kind)).toEqual(['down', 'down', 'down', 'down']);
    expect(g.current).toEqual({ dpr: 1, tierCap: 2 });
  });

  it('goes up while the frame rate holds, also on a 60 Hz screen', () => {
    const g = new Governor(levels, GOVERNOR, 0, 2);
    const r = run(g, 0, 60, 16.7);
    expect(r.actions.map((a) => a.kind)).toEqual(['up', 'up']);
    expect(g.current.dpr).toBe(1.75);
  });

  it('comes back fast from a level that does not hold, and leaves it alone for longer each time', () => {
    const g = new Governor(levels, GOVERNOR, 0, 2);
    // a device that holds level 2 and nothing above it
    const ups: number[] = [];
    const slow: number[] = [];
    let t = 0;
    while (t < 1200) {
      const ms = g.state.level < 2 ? 30 : 16.7;
      t += ms / 1000;
      const a = g.sample(ms, t);
      if (a?.kind === 'up') ups.push(t);
      if (a?.kind === 'down') slow.push(t - ups[ups.length - 1]);
    }
    expect(ups.length).toBeGreaterThanOrEqual(3);
    expect(ups.length).toBeLessThanOrEqual(5);
    const gaps = ups.slice(1).map((x, i) => x - ups[i]);
    expect(gaps[0]).toBeGreaterThan(GOVERNOR.retrySeconds);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThan(gaps[i - 1] * 1.7);
    expect(Math.max(...slow)).toBeLessThan(4);
    expect(g.state.level).toBe(2);
  });

  it('a remembered level is trusted: nothing above it is tried at once', () => {
    const g = new Governor(levels, GOVERNOR, 0, 2, true);
    expect(run(g, 0, GOVERNOR.retrySeconds - 1, 16.7).actions).toEqual([]);
    expect(run(g, GOVERNOR.retrySeconds, 15, 16.7).actions[0].kind).toBe('up');
  });

  it('honours a limit on upgrades (low: every step there resizes the canvas)', () => {
    const g = new Governor(levels, { ...GOVERNOR, maxUpgrades: 1 }, 0, 3);
    expect(run(g, 0, 120, 8).actions).toHaveLength(1);
  });

  it('is a no-op while disabled and starts a fresh window when re-enabled', () => {
    const g = new Governor(levels, GOVERNOR);
    g.setDisabled('photo', true, 0);
    expect(g.sample(100, 5)).toBeNull();
    expect(run(g, 0, 20, 40).actions).toEqual([]);
    expect(g.state.reason).toBe('photo');
    g.setDisabled('photo', false, 20);
    const r = run(g, 20, 2, 40);
    expect(r.actions).toEqual([]); // settle + window not yet over
    expect(run(g, r.t, 4, 40).actions).toHaveLength(1);
  });

  it('ignores outliers (tab switch) and mid-band frames', () => {
    const g = new Governor(levels, GOVERNOR);
    let t = 0;
    for (let i = 0; i < 20; i++) {
      t += 1;
      expect(g.sample(5000, t)).toBeNull();
    }
    expect(run(g, t, 30, 15).actions).toEqual([]);
  });

  it('still steps down on a device running at a few fps', () => {
    const g = new Governor(levels, GOVERNOR);
    const r = run(g, 0, 10, 400);
    expect(r.actions.length).toBeGreaterThanOrEqual(1);
    expect(r.actions[0].kind).toBe('down');
  });

  it('labels its state for the stats overlay', () => {
    const g = new Governor(levels, GOVERNOR);
    expect(governorLabel(g.state)).toMatch(/^gov L0\/4 {2}dpr 1\.75 {2}Tmax 3/);
    g.setDisabled('capture', true, 0);
    expect(governorLabel(g.state)).toMatch(/^gov off \(capture\)/);
  });
});
