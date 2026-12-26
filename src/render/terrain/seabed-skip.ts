import { WATER_BANDS } from '../../content/palette.ts';
import { SEABED_SKIP, WATER_SHADER as W } from '../../content/water.ts';

/**
 * TASK-735: seabed under opaque water is not shaded. The water is opaque by its colour band, not by
 * depth: alpha 1 where the banded shore distance is past the mid ring (`s3 == 1` in water.glsl.ts),
 * at most `alpha.deep` elsewhere however deep the sea is. So the terrain shader looks where its view
 * ray crosses the water, reads the same shore distance texel the water reads there, and returns
 * before any ground, light or shadow work when that water is opaque.
 *
 * The fragment still writes its depth: nothing changes for the depth texture, the draw order or the
 * sky behind. The rule reads the live SDF texture, so an edit moves it in the frame it moves the
 * water, and ground above the lowest swell is never skipped.
 *
 * Margins: the water surface lies within ± the swell amplitude of y = 0, so the crossing is off by
 * at most `run × amplitude`; `SEABED_SKIP.slope` bounds the change of the banded distance per u.
 * A fragment that returns leaves the derivatives of its 2 × 2 quad undefined, so all of a quad's
 * other pixels must be hidden too: one pixel of footprint on the water, and `fwidth(y)` on the
 * height (a helper pixel past the edge of a steep land face lies deep under the sea bed).
 */

/** Banded shore distance from which the water's alpha is exactly 1 (end of the s3 ramp). */
export const OPAQUE_BAND = WATER_BANDS.midMax + 1.6 * W.bandSoft;

/**
 * CPU twin of the shader's test. `d`, `ring` = the SDF texture (shore distance > 0 at sea, band
 * scale) where the ray from the seabed point to the camera crosses y = 0; `run` = horizontal run of
 * the ray per u of height, `swell` = swell amplitude, `pixel` = footprint of one pixel there (u).
 */
export function underOpaqueWater(
  d: number,
  ring: number,
  run: number,
  swell: number,
  pixel: number,
): boolean {
  const band = (d - W.bandJitter) / Math.max(ring, 1);
  return band - SEABED_SKIP.slope * (run * swell + pixel) >= OPAQUE_BAND;
}

const f = (v: number): string => v.toFixed(4);

/** Uses uTerrainSdf / uTerrainGrid of the terrain material; call it in uniform control flow. */
export const SEABED_SKIP_PARS_GLSL = /* glsl */ `uniform vec2 uSwell;
bool marSeabedHidden(vec3 p) {
  vec2 run = (cameraPosition.xz - p.xz) / max(cameraPosition.y - p.y, 1e-3);
  vec2 xz = p.xz - run * p.y;
  float px = length(dFdx(xz)) + length(dFdy(xz));
  if (p.y + 2.0 * fwidth(p.y) >= -uSwell.x || cameraPosition.y <= uSwell.x) return false;
  // the water's own texel mapping (marGridUv), not the terrain's
  vec2 s = textureLod(uTerrainSdf, (xz - uTerrainGrid.xy) * uTerrainGrid.z / (uTerrainGrid.w - 1.0), 0.0).rg;
  return (-s.x - ${f(W.bandJitter)}) / max(s.y, 1.0)
         - ${f(SEABED_SKIP.slope)} * (length(run) * uSwell.x + px) >= ${f(OPAQUE_BAND)};
}`;

/** At the very start of main: seabed under opaque water writes its depth and no shading. */
export const SEABED_SKIP_GLSL = /* glsl */ `
  if (marSeabedHidden(vMarWorld)) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
`;
