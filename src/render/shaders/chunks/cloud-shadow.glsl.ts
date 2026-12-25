import { CLOUDS } from '../../../content/anim.ts';
import { MEAN_ALT } from '../../clouds/cloud-field.ts';

const f = (v: number): string => v.toFixed(6);

/**
 * GLSL twin of `render/clouds/cloud-field.ts` (TASK-153). Keep the two in step —
 * `cloud-field.test.ts` ports this formula and checks parity.
 *
 * Uniforms (SHARED, written by clouds.ts each frame):
 *  uCloudShadow xy = wind offset (wrapped), z = coverage (0 → off), w = strength (1 − 0.82 by day)
 *  uCloudSun    xy = −sunDir.xz / sunDir.y, zw = window centre
 *  uCloudSeed   x = salt, z = cell size, w = cells (y is the CPU's active threshold)
 *  uCloudCover  the clouds of the window by cell (iz × cells + ix), two vec4 each (`cloudTable`):
 *               shadow centre xz, cos yaw, sin yaw | half length (0 = no cloud), window-edge fade
 *
 * TASK-707: a cell's hashes, yaw and window wrap are the same for every pixel, so the CPU does them
 * once a frame; per fragment they cost ≈ 1 ms at the overview (every lit pixel and the whole sea).
 *
 * `marCloudShadow(xz)` → 0..1 mask; `marCloudShadowMul(xz)` → lit-colour multiplier
 * (1 when off or in debug-mask mode). Fragment-only; needs WebGL2 (uint).
 */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
uniform vec4 uCloudShadow;
uniform vec4 uCloudSun;
uniform vec4 uCloudSeed;
uniform vec4 uCloudCover[${2 * CLOUDS.cells * CLOUDS.cells}];
uint marCloudH32(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}
float marCloudLat(uint X, uint Z, uint salt) {
  return float(marCloudH32(marCloudH32(Z + salt * 4096u) ^ X) >> 8u) / 16777216.0;
}
float marCloudVN(vec2 p, uint salt) {
  vec2 i = floor(p);
  vec2 fr = p - i;
  vec2 u = fr * fr * (3.0 - 2.0 * fr);
  uint X = uint(int(i.x) + 1024);
  uint Z = uint(int(i.y) + 1024);
  float a = marCloudLat(X, Z, salt);
  float b = marCloudLat(X + 1u, Z, salt);
  float c = marCloudLat(X, Z + 1u, salt);
  float d = marCloudLat(X + 1u, Z + 1u, salt);
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
float marCloudShadow(vec2 xz) {
  if (uCloudShadow.z <= 0.0) return 0.0;
  float cell = uCloudSeed.z;
  float cells = uCloudSeed.w;
  uint salt = uint(uCloudSeed.x + 0.5);
  vec2 q = (xz - uCloudShadow.xy - uCloudSun.zw - uCloudSun.xy * ${f(MEAN_ALT)}) / cell + 0.5 * cells;
  vec2 base = floor(q - 0.5);
  float m = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 c = base + vec2(float(k & 1), float(k >> 1));
    vec2 w = mod(c, cells);
    int at = 2 * int(w.x + w.y * cells + 0.5);
    vec2 size = uCloudCover[at + 1].xy;
    if (size.x <= 0.0) continue;
    vec4 cloud = uCloudCover[at];
    vec2 d = xz - cloud.xy;
    float cy = cloud.z, sy = cloud.w;
    vec2 l = vec2(cy * d.x - sy * d.y, sy * d.x + cy * d.y);
    float ax = size.x;
    float az = ax * ${f(CLOUDS.aspect)};
    float dn = length(l / vec2(ax, az));
    float sd = (dn - 1.0) * sqrt(ax * az);
    if (sd > ${f(CLOUDS.shadowBlur / 2 + CLOUDS.wobble)}) continue; // exact: wobble can't reach
    float wob = 0.65 * marCloudVN(l * 0.11 + w * 17.0, salt)
              + 0.35 * marCloudVN(l * 0.23 + 5.0, salt);
    sd += (wob - 0.5) * ${f(2 * CLOUDS.wobble)};
    m = max(m, (1.0 - smoothstep(${f(-CLOUDS.shadowBlur / 2)}, ${f(CLOUDS.shadowBlur / 2)}, sd)) * size.y);
  }
  return m;
}
float marCloudShadowMul(vec2 xz, float debugMask) {
  if (uCloudShadow.z <= 0.0 || uCloudShadow.w <= 0.0 || debugMask > 0.5) return 1.0;
  return 1.0 - uCloudShadow.w * marCloudShadow(xz);
}
`;
