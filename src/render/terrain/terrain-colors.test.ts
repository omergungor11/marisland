import { describe, expect, it } from 'vitest';
import { generateWorld } from '../../world/index.ts';
import { heightAt, Zone, ZONE_COUNT } from '../../world/types.ts';
import { THEMES } from '../../content/themes/index.ts';
import {
  DEFAULT_GROUND,
  DETAIL_LAYER_IDS,
  GROUND_SHORE,
  GROUND_WALL,
  MATERIAL_LAYERS,
} from '../../content/ground.ts';
import type { GroundSpec } from '../../content/ground.ts';
import {
  EDGE_TEXEL,
  PALETTE_SCALE,
  PALETTE_TEXELS,
  WALL_TONE_TEXEL,
  WALL_TONES,
  buildAlbedoGrid,
  buildGroundPalette,
  fillAlbedoGrid,
  padZone,
  shoreZone,
  TerrainClass,
  wallColors,
  zoneClass,
  zoneTexel,
} from './terrain-colors.ts';

describe('albedo grid + ground palette (TASK-372)', () => {
  const world = generateWorld(1001);
  const n = world.height.n;
  const albedo = buildAlbedoGrid(world);
  const width = ZONE_COUNT * PALETTE_TEXELS;
  const texel = (pal: Uint8Array, row: number, zone: number, t: number): number[] => {
    const o = (row * width + zone * PALETTE_TEXELS + t) * 4;
    return Array.from(pal.subarray(o, o + 4));
  };

  it('is deterministic and stores the island id in alpha', () => {
    expect(buildAlbedoGrid(world).rgba).toEqual(albedo.rgba);
    // islets (TASK-471, ids past the islands) use palette row 0; shore stand-ins (TASK-713) carry
    // the row of the ground beside them
    for (let i = 0; i < n * n; i += 97)
      if (shoreZone(world, i % n, Math.floor(i / n)) < 0)
        expect(albedo.rgba[i * 4 + 3]).toBe(
          world.islandMap[i] <= world.islands.length ? world.islandMap[i] : 0,
        );
  });

  it('pad edge (TASK-716): only zones with an `edge` carry one; the strip fill is render data', () => {
    const pal = buildGroundPalette(world);
    const qa = world.islands.findIndex((i) => i.theme === 'qa') + 1;
    const edge = THEMES.qa.ground[Zone.streetQa]!.edge!;
    for (let row = 0; row <= world.islands.length; row++)
      for (let z = 0; z < ZONE_COUNT; z++)
        expect(texel(pal, row, z, EDGE_TEXEL)[3]).toBe(
          row === qa && z === Zone.streetQa ? Math.round(edge.width * PALETTE_SCALE.edge) : 0,
        );
    // filled samples: vegetation between two walk samples of the QA island, drawn as walk
    let filled = 0;
    for (let i = 0; i < n * n; i++) {
      const [ix, iz] = [i % n, Math.floor(i / n)];
      const pad = padZone(world, ix, iz);
      if (pad < 0) continue;
      filled++;
      expect(pad).toBe(Zone.streetQa);
      expect(zoneClass(world.zone[i])).toBe(TerrainClass.veg);
      expect(
        [world.zone[i - 1], world.zone[i + 1], world.zone[i - n], world.zone[i + n]].filter(
          (z) => z === Zone.streetQa,
        ).length,
      ).toBeGreaterThanOrEqual(2);
      expect(zoneTexel(world, ix, iz) % 64).toBe(Zone.streetQa);
    }
    expect(filled).toBeGreaterThan(0);
  });

  it('earth walls (TASK-391): per-zone weight / kind and the island wall colour', () => {
    const pal = buildGroundPalette(world);
    const srgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    // kinds: cliff = soil wall anywhere, rock = own colour, sand = coastal soil, grass = no wall
    expect(texel(pal, 0, Zone.cliff, 1).slice(2)).toEqual([255, 128]);
    expect(texel(pal, 0, Zone.rock, 1).slice(2)).toEqual([255, 255]);
    expect(texel(pal, 0, Zone.sandDry, 1).slice(2)).toEqual([255, 0]);
    expect(texel(pal, 0, Zone.grass, 1)[2]).toBe(0);
    expect(texel(pal, 0, Zone.crater, 1)[2]).toBe(0);
    // strata (TASK-613): texels 5–8 = the theme's band tones, texel 4 = their linear mean, the
    // same for every zone of a row; row 0 = the default tones
    const tone = (row: number, z: number, k: number): number[] =>
      texel(pal, row, z, WALL_TONE_TEXEL + k).slice(0, 3);
    for (let k = 0; k < WALL_TONES; k++)
      expect(tone(0, Zone.cliff, k)).toEqual(srgb(GROUND_WALL.strata.default[k]));
    const mk = world.islands.findIndex((i) => i.theme === 'marketing');
    expect(mk).toBeGreaterThanOrEqual(0);
    for (const z of [Zone.cliff, Zone.sandWet]) {
      for (let k = 0; k < WALL_TONES; k++)
        expect(tone(mk + 1, z, k)).toEqual(srgb(GROUND_WALL.strata.marketing[k]));
      const mean = wallColors('marketing').mean;
      const enc = [mean.r, mean.g, mean.b].map((c) =>
        Math.round((c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055) * 255),
      );
      expect(texel(pal, mk + 1, z, 4).slice(0, 3)).toEqual(enc);
    }
    // walls of different islands differ in colour
    const means = new Set(world.islands.map((_, i) => texel(pal, i + 1, Zone.cliff, 4).join()));
    expect(means.size).toBe(new Set(world.islands.map((i) => i.theme)).size);
  });

  it('strata tables (TASK-613): 4 tones per theme with an HSL L spread ≥ 18 %', () => {
    const light = (hex: string): number => {
      const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      return (Math.max(...v) + Math.min(...v)) / 2;
    };
    for (const tones of Object.values(GROUND_WALL.strata)) {
      expect(tones).toHaveLength(WALL_TONES);
      const ls = tones.map(light);
      expect(Math.max(...ls) - Math.min(...ls)).toBeGreaterThanOrEqual(0.18);
    }
  });

  it('a sub-rect refill equals the full build (edit path)', () => {
    const g = { rgba: albedo.rgba.slice() };
    g.rgba.fill(0, 4 * (100 * n), 4 * (141 * n));
    fillAlbedoGrid(world, g, 0, n - 1, 100, 140);
    expect(g.rgba).toEqual(albedo.rgba);
  });

  it('palette row 0 = defaults; a theme ground spec recolours its zone and sets its layers', () => {
    const pal = buildGroundPalette(world);
    const grassLayers = MATERIAL_LAYERS[DEFAULT_GROUND[Zone.grass].material];
    expect(texel(pal, 0, Zone.grass, 0)[0]).toBe(DETAIL_LAYER_IDS.indexOf(grassLayers[0]));
    // override: Coding plaza → blue-grey pavers
    const isl = world.islands.findIndex((i) => i.theme === 'coding');
    const ground = THEMES.coding.ground as Partial<Record<number, GroundSpec>>;
    const before = ground[Zone.plaza];
    ground[Zone.plaza] = {
      material: 'paving',
      base: '#C9CED6',
      layer: { tile: { size: 1, grout: '#8A93A0' } },
    };
    try {
      const pal2 = buildGroundPalette(world);
      expect(texel(pal2, isl + 1, Zone.plaza, 0)[0]).toBe(DETAIL_LAYER_IDS.indexOf('tiles'));
      expect(texel(pal2, isl + 1, Zone.plaza, 1)[0]).toBe(128); // tile 1 u = 2 × the 0.5 u paver
      // another brick size is another material (the shader never blends two scales as one)
      ground[Zone.plaza] = {
        material: 'paving',
        base: '#C9CED6',
        layer: { tile: { size: 0.8, grout: '#8A93A0' } },
      };
      const other = texel(buildGroundPalette(world), isl + 1, Zone.plaza, 0);
      expect(other.slice(0, 3)).toEqual(texel(pal2, isl + 1, Zone.plaza, 0).slice(0, 3));
      expect(other[3]).not.toBe(texel(pal2, isl + 1, Zone.plaza, 0)[3]);
      const alb = buildAlbedoGrid(world);
      let checked = 0;
      for (let i = 0; i < n * n; i++)
        if (
          world.zone[i] === Zone.plaza &&
          world.islandMap[i] === isl + 1 &&
          world.height.data[i] > 0
        ) {
          // flat zone: base × macro × AO, so blue stays ≥ red (the default plaza is warm)
          expect(alb.rgba[i * 4 + 2]).toBeGreaterThanOrEqual(alb.rgba[i * 4]);
          checked++;
        }
      expect(checked).toBeGreaterThan(0);
    } finally {
      if (before) ground[Zone.plaza] = before;
      else delete ground[Zone.plaza];
    }
  });
});

/** TASK-713: what the W-sunken coast showed, stated on the data the terrain shader reads. */
describe('coast remnants (TASK-713)', () => {
  const NEAR = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  it.each([1001, 42, 3003])('seed %i: no seabed texel where the surface is above water', (seed) => {
    const w = generateWorld(seed);
    const n = w.height.n;
    const y = w.height.data;
    let shore = 0;
    for (let iz = 1; iz < n - 1; iz++)
      for (let ix = 1; ix < n - 1; ix++) {
        const i = iz * n + ix;
        if (y[i] > 0) continue;
        const z = zoneTexel(w, ix, iz);
        let above = 0;
        let land = false;
        for (const [dx, dz] of NEAR) {
          const yj = y[i + dz * n + dx];
          if (yj > 0) above = Math.max(above, yj / (yj - y[i]));
        }
        for (let d = 0; d < 9; d++)
          if (y[i + (Math.floor(d / 3) - 1) * n + (d % 3) - 1] > 0) land = true;
        // over half of an edge above water = its own half cell shows above the waterline
        if (above > 0.5) {
          expect(z).toBeGreaterThan(Zone.lagoon);
          shore++;
        }
        if (!land) expect(z).toBe(w.zone[i]); // open water keeps its zone
        // vegetation never runs into the sea
        if (z !== w.zone[i]) expect(zoneClass(z)).not.toBe(TerrainClass.veg);
      }
    expect(shore).toBeGreaterThan(200);
  });

  it.each([1001, 3003])(
    'seed %i: paving stops at the water, quay walls keep it (TASK-712)',
    (seed) => {
      const w = generateWorld(seed);
      const { n, data: y } = w.height;
      let sand = 0;
      let quay = 0;
      for (let iz = 1; iz < n - 1; iz++)
        for (let ix = 1; ix < n - 1; ix++) {
          const s = shoreZone(w, ix, iz);
          if (s < 0) continue;
          let rise = 0;
          let paved = false;
          for (let d = 0; d < 9; d++) {
            const j = iz * n + ix + (Math.floor(d / 3) - 1) * n + (d % 3) - 1;
            if (y[j] <= 0 || zoneClass(w.zone[j]) !== TerrainClass.path) continue;
            paved = true;
            rise = Math.max(rise, y[j]);
          }
          if (zoneClass(s) === TerrainClass.path) {
            expect(rise).toBeGreaterThanOrEqual(GROUND_SHORE.standInQuay);
            quay++;
          } else if (paved && rise < GROUND_SHORE.standInQuay) sand++;
        }
      expect(sand).toBeGreaterThan(0);
      if (seed === 1001) expect(quay).toBeGreaterThan(0); // the horseshoe quay
    },
  );

  const world = generateWorld(1001);
  const h = world.height;
  const cell = (x: number, z: number): [number, number] => [
    Math.round((x - h.originX) / h.cellSize),
    Math.round((z - h.originZ) / h.cellSize),
  ];

  it('a carved stream keeps the vegetation zones of its banks (Design, under the glass bridge)', () => {
    const [ix, iz] = cell(-132, -164);
    expect(h.data[iz * h.n + ix]).toBeLessThan(0);
    expect(zoneClass(world.zone[iz * h.n + ix])).toBe(TerrainClass.veg);
    expect(shoreZone(world, ix, iz)).toBe(-1);
  });

  it('the two humps on the Research breakwater are rock in the island row', () => {
    const { rgba } = buildAlbedoGrid(world);
    const research = world.islands.findIndex((i) => i.theme === 'research') + 1;
    for (const [x, z] of [
      [80, 92],
      [78, 96],
    ]) {
      const [ix, iz] = cell(x, z);
      const o = (iz * h.n + ix) * 4;
      expect(h.data[iz * h.n + ix]).toBeLessThan(0);
      expect(zoneTexel(world, ix, iz)).toBe(Zone.rock);
      expect(rgba[o + 2]).toBeGreaterThan(rgba[o]); // cool wet rock, not olive (blue lowest)
      expect(rgba[o + 3]).toBe(research);
    }
  });

  it('the lip takes its colour from the plateau edge, not from ground further in', () => {
    // twin of the shader's wall-top probes (WALL_PROBES_GLSL) at the pale lobe's fragment
    const lipZoneAt = (px: number, pz: number, rise: number): number => {
      const at = (x: number, z: number): number => heightAt(h, x, z);
      const gx = at(px + 0.5, pz) - at(px - 0.5, pz);
      const gz = at(px, pz + 0.5) - at(px, pz - 0.5);
      const l = Math.hypot(gx, gz);
      let top = at(px, pz);
      let d0 = 0;
      let dTop = 0;
      for (const d of GROUND_WALL.probe) {
        const q = at(px + (gx / l) * d, pz + (gz / l) * d);
        if (q > top + rise * (d - d0)) {
          top = q;
          dTop = d;
        }
        d0 = d;
      }
      const r = dTop + GROUND_WALL.lipInset;
      const [ix, iz] = cell(px + (gx / l) * r, pz + (gz / l) * r);
      return world.zone[iz * h.n + ix];
    };
    expect(lipZoneAt(95.72, 97.82, 0)).toBe(Zone.plaza); // the fault: 0.01 u higher 7 u in
    expect(zoneClass(lipZoneAt(95.72, 97.82, GROUND_WALL.probeRise))).toBe(TerrainClass.veg);
  });
});
