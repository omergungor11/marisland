import * as THREE from 'three';
import { THEMES } from '../../content/themes/index.ts';
import type { Quality } from '../../core/params.ts';
import type { WorldData } from '../../world/types.ts';
import { heightAt, Zone, ZONE_COUNT } from '../../world/types.ts';
import { CRATER_GLOW, TERRAIN_FX, TERRAIN_MASK } from '../../content/terrain.ts';
import { NIGHT_FAR } from '../../content/lighting.ts';
import {
  DETAIL_LAYER_IDS,
  DETAIL_LAYERS,
  GROUND_DETAIL,
  GROUND_LIGHT,
  GROUND_WALL,
  type DetailLayerParams,
} from '../../content/ground.ts';
import {
  LIP_ZONE_FLAG,
  TerrainClass,
  PALETTE_SCALE,
  PALETTE_TEXELS,
  EDGE_TEXEL,
  PATTERN_LAYERS,
  WALL_TONE_TEXEL,
  WALL_TONES,
  zoneClass,
} from './terrain-colors.ts';
import { groundDetailData } from './ground-detail.ts';
import { SHARED } from '../uniforms.ts';
import type { WorldTextures } from '../world-textures.ts';
import { CLOUD_SHADOW_GLSL } from '../shaders/chunks/cloud-shadow.glsl.ts';
import { NIGHT_GLSL, POOL_GAIN } from '../shaders/chunks/night.glsl.ts';
import { MIST_GLSL } from '../shaders/chunks/mist.glsl.ts';
import { BRUSH_RING } from '../../content/edit-ui.ts';
import { MORNING_MIST } from '../../content/weather.ts';
import {
  GROUND_ART_COLOR_GLSL,
  GROUND_ART_LIGHT_GLSL,
  GROUND_ART_PARS_GLSL,
  groundArtUniforms,
} from './ground-art.ts';
import { SEABED_SKIP_GLSL, SEABED_SKIP_PARS_GLSL } from './seabed-skip.ts';
import { LAVA_COLOR_GLSL, LAVA_EMISSIVE_GLSL, LAVA_PARS_GLSL, lavaUniforms } from '../lava.ts';
import { LAKE_COLOR_GLSL, LAKE_EMISSIVE_GLSL, LAKE_PARS_GLSL, lakeUniforms } from '../lake.ts';

/**
 * Editor brush ring (TASK-212), shared by every terrain material like `HOVER_UNIFORMS`:
 * `uBrush` = (centre x, centre z, radius, w) with w = 0 hidden, w > 0 strength (valid),
 * w < 0 invalid (|w| = strength). Written by `edit/cursor.ts`; reset with the world.
 */
export const BRUSH_UNIFORMS = {
  uBrush: { value: new THREE.Vector4(0, 0, 0, 0) },
  uBrushCol: { value: new THREE.Color(BRUSH_RING.color).multiplyScalar(BRUSH_RING.brightness) },
  uBrushBad: { value: new THREE.Color(BRUSH_RING.invalid).multiplyScalar(BRUSH_RING.brightness) },
};

/**
 * Terrain material (D-003): MeshLambertMaterial + vertex colours, patched with
 * onBeforeCompile for
 *  (a) the semantic debug mask (SHARED.uDebugMask) — flat unlit zone colours,
 *  (b) a subtle fresnel rim × horizon colour on grazing land faces (ART_BIBLE §3),
 *  (c) shallow voronoi caustics 0–3 u below y = 0, by day (TASK-596, content TERRAIN_FX.caustic;
 *      define MAR_CAUSTICS, off on low quality),
 *  (d) the wet-sand shore lap (SDF band, 4.5 s period) that the water foam matches,
 *  (f) lantern pools at night (TASK-171, chunks/night.glsl.ts): additive warm light × albedo,
 *  (g) the low weather mist band after three's fog (TASK-172, chunks/mist.glsl.ts),
 *  (h) the Emberpeak crater glow (D5, content CRATER_GLOW): emissive, brightest on the floor,
 *  (i) the editor brush ring (TASK-212, `BRUSH_UNIFORMS`): off (`uBrush.w == 0`) → no-op,
 *  (j) ground art (TASK-468, ground-art.ts): the HQ compass mosaic (every quality) and the Design
 *      prism-arch light pools (MAR_PRISM, not on low).
 *  (k) the Emberpeak lava river (TASK-509a, render/lava.ts): crust plates over glowing cracks along
 *      the channel polyline (every quality), the warm night spill beside it (MAR_DETAIL).
 *  (l) the Data Lake (TASK-547, render/lake.ts): navy water and static fibre lines by outline (every
 *      quality); flowing lines, packets and the night spill on the quay (MAR_DETAIL).
 * One program per quality level; all chunks share one material instance.
 */
export interface TerrainMaterial {
  material: THREE.MeshLambertMaterial;
  uniforms: Record<string, THREE.IUniform>;
}

export function createTerrainMaterial(
  world: WorldData,
  textures: WorldTextures,
  quality: Quality,
): TerrainMaterial {
  // No vertex colours (M14b contract): colour comes from the albedo / palette textures.
  const material = new THREE.MeshLambertMaterial();
  if (!textures.albedo || !textures.palette || !textures.groundDetail)
    throw new Error('terrain material needs the TASK-372 world textures');
  const detail = quality !== 'low';
  const h = world.height;
  // crater glow (D5): xy = crater centre, z = floor y, w = rim y (w <= z → off)
  const crater = new THREE.Vector4(0, 0, 0, 0);
  for (const isl of world.islands) {
    const cr = isl.anchors.crater;
    if (isl.archetype !== 'emberpeak' || !cr) continue;
    const floor = heightAt(h, cr.x, cr.z);
    crater.set(cr.x, cr.z, floor, Math.max(floor + 1, isl.peakY));
  }
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: SHARED.uTime,
    uSwell: SHARED.uSwell,
    uHorizon: SHARED.uHorizon,
    uDebugMask: SHARED.uDebugMask,
    uCloudShadow: SHARED.uCloudShadow,
    uCloudSun: SHARED.uCloudSun,
    uCloudSeed: SHARED.uCloudSeed,
    uCloudCover: SHARED.uCloudCover,
    uLamps: SHARED.uLamps,
    uPoolTex: SHARED.uPoolTex,
    uPoolMap: SHARED.uPoolMap,
    uPoolColor: SHARED.uPoolColor,
    uMist: SHARED.uMist,
    uMistColor: SHARED.uMistColor,
    uMistMax: SHARED.uMistMax,
    uMistChannel: SHARED.uMistChannel,
    uTerrainSdf: { value: textures.sdf },
    uTerrainZone: { value: textures.zone },
    uTerrainHeight: { value: textures.height },
    uAlbedo: { value: textures.albedo },
    uPalette: { value: textures.palette },
    // xy = origin, z = 1 / cellSize, w = samples per side (texel-centre mapping)
    uTerrainGrid: { value: new THREE.Vector4(h.originX, h.originZ, 1 / h.cellSize, h.n) },
    uNight: SHARED.uNight,
    uCrater: { value: crater },
    uCraterColor: { value: new THREE.Color(CRATER_GLOW.color) },
    uMaskLand: { value: new THREE.Color(TERRAIN_MASK.land) },
    uMaskWet: { value: new THREE.Color(TERRAIN_MASK.wetSand) },
    uMaskRock: { value: new THREE.Color(TERRAIN_MASK.rock) },
    uMaskSeabed: { value: new THREE.Color(TERRAIN_MASK.seabed) },
    uBrush: BRUSH_UNIFORMS.uBrush,
    uBrushCol: BRUSH_UNIFORMS.uBrushCol,
    uBrushBad: BRUSH_UNIFORMS.uBrushBad,
    ...groundArtUniforms(world),
    ...lavaUniforms(world),
    ...lakeUniforms(world),
    ...groundLightUniforms(),
  };
  const caustics = quality !== 'low';
  const prism = quality !== 'low';
  if (detail) {
    const meanA = groundDetailData().meanA;
    uniforms.uDetail = { value: textures.groundDetail() };
    uniforms.uGLayer = {
      value: DETAIL_LAYER_IDS.map((id) => {
        const L = DETAIL_LAYERS[id];
        return new THREE.Vector4(1 / L.tile, L.amplitude, L.normal, L.accent ?? 0);
      }),
    };
    uniforms.uGLayer2 = {
      value: DETAIL_LAYER_IDS.map((id, l) => {
        // non-pattern layers are rotated off-axis so their repeats do not line up with the grid
        const pattern = PATTERN_LAYERS.includes(id);
        const a = pattern ? 0 : 0.47 + 1.13 * l;
        return new THREE.Vector4(meanA[l], pattern ? 1 : 0, Math.cos(a), Math.sin(a));
      }),
    };
  }
  const f = (v: number): string => v.toFixed(4);
  const F = TERRAIN_FX;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.defines = shader.defines ?? {};
    if (caustics) shader.defines.MAR_CAUSTICS = '';
    if (detail) shader.defines.MAR_DETAIL = '';
    if (prism) shader.defines.MAR_PRISM = '';

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMarWorld;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvMarWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vMarWorld;
uniform float uTime;
uniform float uDebugMask;
uniform vec3 uHorizon;
uniform float uNight;
uniform vec4 uCrater;
uniform vec3 uCraterColor;
uniform vec3 uMaskLand, uMaskWet, uMaskRock, uMaskSeabed;
uniform sampler2D uTerrainSdf;
uniform sampler2D uTerrainZone;
uniform sampler2D uTerrainHeight;
uniform vec4 uTerrainGrid;
${SEABED_SKIP_PARS_GLSL}
${groundGlsl()}
uniform vec4 uBrush;
uniform vec3 uBrushCol;
uniform vec3 uBrushBad;
${CLOUD_SHADOW_GLSL}
${NIGHT_GLSL}
${MIST_GLSL}
${GROUND_ART_PARS_GLSL}
${LAVA_PARS_GLSL}
${LAKE_PARS_GLSL}
${GROUND_LIGHT_PARS_GLSL}
vec2 marTerrainUv(vec2 xz) {
  return ((xz - uTerrainGrid.xy) * uTerrainGrid.z + 0.5) / uTerrainGrid.w;
}
/* Caustic web (TASK-596): voronoi edge F2 - F1 (cell units) of points orbiting their cell centre;
   TASK-686: .y = a hash of the edge (the nearest cell pair, the same on both sides of it),
   .z = F1 (≈ 0.5 mid-edge, larger toward a junction). */
vec3 marVoroEdge(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 fr = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  vec2 c1 = vec2(0.0);
  vec2 c2 = vec2(0.0);
  for (int k = 0; k < 9; k++) {
    vec2 o = vec2(float(k - 3 * (k / 3) - 1), float(k / 3 - 1));
    vec2 h = vec2(marHash12(i + o), marHash12(i + o + 17.3));
    vec2 q = o + 0.5 + 0.38 * vec2(sin(t + 6.2832 * h.x), cos(0.87 * t + 6.2832 * h.y)) - fr;
    float d = dot(q, q);
    if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = o; } else if (d < d2) { d2 = d; c2 = o; }
  }
  return vec3(sqrt(d2) - sqrt(d1), marHash12(2.0 * i + c1 + c2 + 7.13 * abs(c1 - c2) + 3.1), sqrt(d1));
}
/* One caustic octave: bright lines on the cell edges, widened to >= ~1.5 px and dimmed by the same
   factor (mean kept), folding into the flat far lift while cells shrink toward a pixel. TASK-686:
   each edge draws its own width (weak edges drop out) and swells toward the junctions, so the web
   breaks up instead of drawing an even mesh. */
float marCausticOct(vec2 p, float t, float cpx) {
  float ff = smoothstep(${f(F.caustic.fade[0])}, ${f(F.caustic.fade[1])}, cpx);
  if (ff >= 1.0) return ${f(F.caustic.farLift)};
  vec3 e = marVoroEdge(p, t);
  float we = ${f(F.caustic.width)} * mix(${f(F.caustic.edge.width[0])}, ${f(F.caustic.edge.width[1])}, e.y)
           * mix(${f(F.caustic.edge.taper[0])}, ${f(F.caustic.edge.taper[1])}, smoothstep(0.45, 0.7, e.z));
  float w = max(we, ${f(F.caustic.edge.minPx)} * cpx);
  float line = (1.0 - smoothstep(0.0, w, e.x)) * we / w
             * smoothstep(${f(F.caustic.edge.drop[0])}, ${f(F.caustic.edge.drop[1])}, e.y) * ${f(F.caustic.edge.norm)};
  return mix(line, ${f(F.caustic.farLift)}, ff);
}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `${SEABED_SKIP_GLSL}#include <clipping_planes_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
  vec2 marUv = marTerrainUv(vMarWorld.xz);
  // lip texels (TASK-616) carry their vegetation zone + LIP_ZONE_FLAG: the material reads the
  // vegetation zone, the semantic mask the original cliff
  float marZoneTx = floor(texture2D(uTerrainZone, marUv).r * 255.0 + 0.5);
  float marZone = mod(marZoneTx, ${LIP_ZONE_FLAG}.0);
${GROUND_COLOR_GLSL}
${GROUND_ART_COLOR_GLSL}
${LAVA_COLOR_GLSL}
${LAKE_COLOR_GLSL}
  {
    // (d) wet-sand lap: the wet edge advances ${f(F.lapAdvance)} u with the 4.5 s lap
    float sdf = texture2D(uTerrainSdf, marUv).r;
    float lap = 0.5 + 0.5 * sin(uTime * ${f((2 * Math.PI) / F.lapPeriod)});
    float reach = ${f(F.lapBand - F.lapAdvance)} + ${f(F.lapAdvance)} * lap;
    float wet = (1.0 - smoothstep(reach - ${f(F.lapSoft[0])}, reach + ${f(F.lapSoft[1])}, sdf)) * step(0.0, vMarWorld.y);
    if (wet > 0.0) {
      // bilinear share of the sand zones (TASK-713: the nearest texel cut the lap into triangles)
      vec2 marLg = floor(marG);
      vec2 marLf = marG - marLg;
      vec2 marLs = vec2(0.0);
      for (int k = 0; k < 4; k++) {
        ivec2 o = ivec2(k - 2 * (k / 2), k / 2);
        float z = floor(texelFetch(uTerrainZone, marTexel(ivec2(marLg) + o), 0).r * 255.0 + 0.5);
        float bw = (o.x == 1 ? marLf.x : 1.0 - marLf.x) * (o.y == 1 ? marLf.y : 1.0 - marLf.y);
        if (z == ${Zone.sandBlack}.0) marLs.y += bw;
        else if (z == ${Zone.sandWet}.0 || z == ${Zone.sandDry}.0) marLs.x += bw;
      }
      marLs = smoothstep(${f(F.lapShare[0])}, ${f(F.lapShare[1])}, marLs) * wet;
      diffuseColor.rgb *= 1.0 - 0.18 * marLs.y;
      diffuseColor.rgb *= mix(vec3(1.0), vec3(${F.lapTint.map(f).join(', ')}), marLs.x);
    }
  }
#ifdef MAR_CAUSTICS
  {
    // (c) shallow caustics (TASK-596): two octaves of animated voronoi edges on the seabed, 0–3 u
    // deep, by day with the sun up (golden hour / night: none); footprint taken in uniform flow
    float marCd = -vMarWorld.y;
    float marCk = smoothstep(0.0, ${f(F.caustic.depth[0])}, marCd) * (1.0 - smoothstep(${f(F.caustic.depth[1])}, ${f(F.caustic.depth[2])}, marCd))
                * (1.0 - uNight) * smoothstep(${f(F.caustic.sunY[0])}, ${f(F.caustic.sunY[1])}, normalize(uSunDir).y) * (1.0 - uDebugMask);
    float marCpx = max(length(marDPx.xz), length(marDPy.xz)) / ${f(F.caustic.cell)};
    if (marCk > 0.0) {
      float marCl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      float marCg = ${f(F.caustic.gain)} * (1.0 - ${f(F.caustic.bright.amount)} * smoothstep(${f(F.caustic.bright.lum[0])}, ${f(F.caustic.bright.lum[1])}, marCl));
      // TASK-686: low-pass by view footprint (geometric mean of the pixel's seabed footprint, in
      // cells): from above the web folds to its mean long before the lines thin to a pixel, so the
      // HQ bay from 85 u keeps a faint web and the shelf ring at island scale none
      float marCva = sqrt(abs(marDPx.x * marDPy.z - marDPx.z * marDPy.x)) / ${f(F.caustic.cell)};
      float marCv = smoothstep(${f(F.caustic.view[0])}, ${f(F.caustic.view[1])}, marCva);
      float marCst = ${f(F.caustic.farLift * (1 + F.caustic.second))};
      float marCpa = 1.0;
      // TASK-735: nothing of the web is left where the fold is complete (map views)
      if (marCv < 1.0) {
        float marCt = uTime * ${f(F.caustic.speed)};
        // TASK-679: uneven cells (lattice bent by value noise) and a slow patch field, so the web
        // stops reading as an even net from above; less gain over pale sand
        vec2 marCw = vMarWorld.xz / ${f(F.caustic.warp.scale)};
        vec2 marCp = vMarWorld.xz / ${f(F.caustic.cell)} + vec2(0.031, 0.022) * uTime
                   + ${f(2 * F.caustic.warp.amount)} * (vec2(marVNoise(marCw), marVNoise(marCw + 31.7)) - 0.5);
        marCst = marCausticOct(marCp, marCt, marCpx);
        vec2 marCq = mat2(0.8, 0.6, -0.6, 0.8) * marCp * ${f(F.caustic.octave)} - vec2(0.047, 0.018) * uTime + 13.7;
        marCst += ${f(F.caustic.second)} * marCausticOct(marCq, -1.3 * marCt, marCpx * ${f(F.caustic.octave)});
        marCpa = mix(${f(F.caustic.patch.range[0])}, ${f(F.caustic.patch.range[1])},
                     smoothstep(0.2, 0.8, marVNoise((vMarWorld.xz + ${f(F.caustic.patch.drift)} * uTime) / ${f(F.caustic.patch.scale)})));
        marCpa = mix(marCpa, ${f((F.caustic.patch.range[0] + F.caustic.patch.range[1]) / 2)}, smoothstep(${f(F.caustic.fade[0])}, ${f(F.caustic.fade[1])}, marCpx));
        marCst = mix(marCst, ${f(F.caustic.farLift * (1 + F.caustic.second))}, marCv);
        marCpa = mix(marCpa, 1.0, marCv);
      }
      diffuseColor.rgb *= 1.0 + marCg * marCst * marCpa * marCk;
    }
  }
#endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
  if (dot(marNP, marNP) > 0.0) {
    // detail normals: world tilt (tangent part only) → view space
    vec3 marT = marNP - marWN * dot(marNP, marWN);
    normal = normalize(normal + (viewMatrix * vec4(marT, 0.0)).xyz);
    // mean-preserving tilt: renormalising n + t scales n·l by 1 / |n + t| on average (a zero-mean
    // tilt darkens), so the albedo takes |n + t| back (exact for the direct term, slightly over for
    // the hemisphere's constant part, hence ${f(F.tiltCompensation)})
    diffuseColor.rgb *= 1.0 + ${f(F.tiltCompensation)} * (sqrt(1.0 + dot(marT, marT)) - 1.0);
  }`,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `#include <aomap_fragment>
  {
    // (b) fresnel rim on grazing land faces (silhouettes separate from the water)
    float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float rim = pow(1.0 - ndv, ${f(F.rimPower)}) * step(0.0, vMarWorld.y);
    totalEmissiveRadiance += uHorizon * ${f(F.rim)} * rim;
  }
${GROUND_RIM_GLSL}
  if (uCrater.w > uCrater.z) {
    // (h) crater glow (D5): warm emissive walls, brightest on the floor, pulsing 0.7–1.0
    float cd = length(vMarWorld.xz - uCrater.xy);
    float cm = (1.0 - smoothstep(${f(CRATER_GLOW.radius * 0.55)}, ${f(CRATER_GLOW.radius)}, cd))
             * (1.0 - smoothstep(uCrater.z, uCrater.w, vMarWorld.y));
    if (cm > 0.0) {
      float pulse = ${f((CRATER_GLOW.pulse[0] + CRATER_GLOW.pulse[1]) / 2)} + ${f((CRATER_GLOW.pulse[1] - CRATER_GLOW.pulse[0]) / 2)} * sin(uTime * ${f((2 * Math.PI) / CRATER_GLOW.period)});
      totalEmissiveRadiance += uCraterColor * (cm * cm * pulse * (${f(CRATER_GLOW.day)} + ${f(CRATER_GLOW.night)} * uNight) * (1.0 - uDebugMask));
    }
  }
${LAVA_EMISSIVE_GLSL}
${LAKE_EMISSIVE_GLSL}`,
      )
      .replace(
        '#include <opaque_fragment>',
        // (e) cloud shadows (TASK-153): same field as the clouds, ×0.82 with a 6 u soft edge
        /* glsl */ `	outgoingLight *= marCloudShadowMul(vMarWorld.xz, uDebugMask);
${GROUND_SHADE_GLSL}
  {
    // (f) lantern pools: warm additive light on the ground around lanterns / doors / stalls
    vec2 marPl = marPool(vMarWorld.xz);
    if (marPl.x > 0.0) {
      float marNear = 1.0 - smoothstep(${POOL_GAIN.fade0}, ${POOL_GAIN.fade1}, abs(vMarWorld.y - marPl.y));
      // D14: the pool follows the ground facets (world normal from three's view-space normal)
      float marFacet = marPoolFacet(vMarWorld.xz, marPl.x, normalize((vec4(normal, 0.0) * viewMatrix).xyz));
      outgoingLight += diffuseColor.rgb * marPoolColor(vMarWorld.xz)
        * (marPl.x * marNear * marFacet * ${POOL_GAIN.ground} * marPoolFlicker(vMarWorld.xz, uTime));
    }
  }
${GROUND_ART_LIGHT_GLSL}
  if (uBrush.w != 0.0) {
    // (i) editor brush: a soft ~1-cell band at the radius over a faint fill (never < 1.5 px;
    // thinner on small rings so a prop footprint still reads as a ring)
    float marBd = length(vMarWorld.xz - uBrush.xy);
    float marBw = max(min(${f(BRUSH_RING.widthCells)} / uTerrainGrid.z, ${f(BRUSH_RING.maxWidthOfRadius)} * uBrush.z), 1.5 * fwidth(marBd));
    float marRing = 1.0 - smoothstep(0.3 * marBw, 0.6 * marBw, abs(marBd - uBrush.z));
    float marFill = (1.0 - smoothstep(uBrush.z - 0.6 * marBw, uBrush.z - 0.3 * marBw, marBd)) * ${f(BRUSH_RING.fill)};
    float marBa = max(marRing * mix(${f(BRUSH_RING.alpha[0])}, ${f(BRUSH_RING.alpha[1])}, clamp(abs(uBrush.w), 0.0, 1.0)), marFill);
    // soft darker rim either side of the band: reads on pale sand as well as on grass
    float marEdge = max(1.0 - smoothstep(0.6 * marBw, 1.1 * marBw, abs(marBd - uBrush.z)) - marRing, 0.0);
    outgoingLight *= 1.0 - ${f(BRUSH_RING.outline)} * marEdge;
    outgoingLight = mix(outgoingLight, uBrush.w < 0.0 ? uBrushBad : uBrushCol, marBa);
  }
#include <opaque_fragment>`,
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `#include <fog_fragment>
#ifdef USE_FOG
  if (uMist.x > 0.0) {
    // (g) low mist band, same (output) colour space as three's fogColor
    // channel mist (TASK-472 H6): masked by the shore SDF (negative = into the sea), so beaches and hills stay clear
    float marMistSdf = texture2D(uTerrainSdf, marTerrainUv(vMarWorld.xz)).r;
    float marMi = marMistK(vMarWorld, cameraPosition, marMistMask(smoothstep(${f(MORNING_MIST.channelSdf[0])}, ${f(MORNING_MIST.channelSdf[1])}, -marMistSdf)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(uMistColor, 1.0)).rgb, marMi);
  }
#endif`,
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `#include <dithering_fragment>
  if (uDebugMask > 0.5) {
    // (a) semantic mask: flat unlit colours, no fog / tone mapping
    vec3 m = uMaskLand;
    if (vMarWorld.y < 0.0) m = uMaskSeabed;
    else if (marZone == ${Zone.sandWet}.0) m = uMaskWet;
    else if (marZone == ${Zone.rock}.0 || marZone == ${Zone.cliff}.0 || marZoneTx >= ${LIP_ZONE_FLAG}.0) m = uMaskRock;
    gl_FragColor = vec4(m, 1.0);
    #include <colorspace_fragment>
  }`,
      );
  };
  // reachable for the GPU-memory walk (the patched uniforms otherwise live only in this closure)
  material.userData.uniforms = uniforms;
  material.customProgramCacheKey = () =>
    `mar-terrain-v3-${caustics ? 'c' : 'n'}${detail ? 'd' : ''}${prism ? 'p' : ''}`;
  return { material, uniforms };
}

const g = (v: number): string => v.toFixed(5);
const GD = GROUND_DETAIL;
const GW = GROUND_WALL;
const LAYERS = DETAIL_LAYER_IDS.length;

/**
 * Ground pars (TASK-372, D-030): hash / value noise for organic zone borders and accent patches,
 * palette access and cliff strata; with MAR_DETAIL the detail-layer sampler and the per-material
 * evaluation (≤ 2 layers for the primary material, its first layer triplanar on steep ground; 1
 * layer for the border material). Every texture read in a branch uses textureGrad / texelFetch
 * with derivatives taken in uniform control flow.
 */
function groundGlsl(): string {
  const P = PALETTE_SCALE;
  return /* glsl */ `
uniform sampler2D uAlbedo;
uniform sampler2D uPalette;
float marHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float marVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(marHash12(i), marHash12(i + vec2(1.0, 0.0)), f.x),
             mix(marHash12(i + vec2(0.0, 1.0)), marHash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 marSrgbDecode(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
ivec2 marTexel(ivec2 t) {
  int m = int(uTerrainGrid.w) - 1;
  return clamp(t, ivec2(0), ivec2(m));
}
/** Material class of a zone id (the albedo smoothing classes of terrain-colors.ts). */
int marZoneClass(float z) {
  int i = int(z + 0.5);
  ${zoneClassGlsl()}
}
/** Zones some theme gives a pad edge (GroundSpec.edge); only their borders read the edge texel. */
bool marEdgeZone(float z) {
  int i = int(z + 0.5);
  ${edgeZoneGlsl()}
}
/** Crisp-border weight of a zone id (GROUND_DETAIL.crispZone, unset = 1). */
float marCrispW(float z) {
  int i = int(z + 0.5);
  ${crispZoneGlsl()}
}
vec4 marPal(float zone, float isl, int c) {
  return texelFetch(uPalette, ivec2(int(zone) * ${PALETTE_TEXELS} + c, int(isl)), 0);
}
/** Rock-wall strata tone of band b (hashed; × own albedo, tones normalised to mean 1). */
vec3 marWallTone(float b) {
  ${wallTonesGlsl()}
}
/** Earth-wall band b of island row isl: its theme tone (cycled bottom → top) ± a hashed lightness. */
vec3 marStrataTone(float zone, float isl, float b) {
  int k = int(mod(b, ${WALL_TONES}.0));
  vec3 c = marSrgbDecode(marPal(zone, isl, ${WALL_TONE_TEXEL} + k).rgb);
  return c * (1.0 + ${g(GW.bandJitter)} * (2.0 * marHash12(vec2(b, isl + 3.7)) - 1.0));
}
#ifdef MAR_DETAIL
uniform sampler2DArray uDetail;
uniform vec4 uGLayer[${LAYERS}];
uniform vec4 uGLayer2[${LAYERS}];
mat2 marLayerRot(int l) {
  vec4 b = uGLayer2[l];
  return mat2(b.z, b.w, -b.w, b.z);
}
/** Flat-ground-only layers (DETAIL_LAYERS steep, TASK-712): the irregular layer that takes over on slopes, -1 = none. */
int marSteepLayer(int l) {
  ${layerRowsGlsl((L) => (L.steep ? String(DETAIL_LAYER_IDS.indexOf(L.steep)) : null), '-1')}
}
/**
 * Regular-pattern fold (DETAIL_LAYERS period, TASK-636): (colour, tilt) weights, 1 while a period
 * spans > periodPx / periodNormalPx px (the tilt folds earlier: a low sun turns it into stripes).
 */
vec2 marPeriodFade(int l, float fp, float ps) {
  fp /= uGLayer2[l].y > 0.5 ? ps : 1.0;
  ${periodFadeGlsl()}
}
/** Amplitude of a pattern's steep companion (DETAIL_LAYERS steepAmp). */
float marSteepAmp(int l) {
  ${layerRowsGlsl((L) => (L.steepAmp === undefined ? null : g(L.steepAmp)), '1.0')}
}
/** Share of a pattern layer at normal y (DETAIL_LAYERS flat, default GROUND_DETAIL.flat). */
float marFlatShare(int l, float ny) {
  ${layerRowsGlsl((L) => (L.flat ? flatBandGlsl(L.flat) : null), flatBandGlsl(GD.flat))}
}
/** Amplitude kept in the worn patches of a layer (DETAIL_LAYERS worn, TASK-712; unset = 1). */
float marWorn(int l) {
  ${layerRowsGlsl((L) => (L.worn === undefined ? null : g(L.worn)), '1.0')}
}
vec4 marLayerTex(int l, vec2 p, vec2 gx, vec2 gy, float ps) {
  float inv = uGLayer[l].x / (uGLayer2[l].y > 0.5 ? ps : 1.0);
  mat2 R = marLayerRot(l);
  return textureGrad(uDetail, vec3(R * p * inv, float(l)), R * gx * inv, R * gy * inv);
}
/** Detail tilt of texel s in the plane's (u, v) axes (undo the layer rotation). */
vec2 marTilt(int l, vec4 s) {
  return (s.gb * 2.0 - 1.0) * marLayerRot(l) * uGLayer[l].z;
}
void marApply(int l, vec4 s, float amp, vec3 acc, inout vec3 col) {
  vec4 a = uGLayer[l];
  vec3 c0 = col;
  col *= 1.0 + a.y * amp * (s.r * 2.0 - 1.0);
  // accent: mean-compensated pull toward the accent colour (flowers, grout, leaves, lichen); taken
  // from the pre-delta colour so a lightness / mask correlation cannot bias the mean
  col += a.w * amp * (s.a - uGLayer2[l].x) * (acc - c0);
}
/**
 * Layer l triplanar on top of col, amplitude amp: top plane by flatness (flatW), the sides by
 * |n.x|^4 : |n.z|^4; side planes squash v (world y) so plates / cracks read as horizontal layers on
 * cliffs. One texture read on flat ground, at most three.
 */
void marTriplanar(int l, float amp, vec3 acc, vec3 wp, vec3 wn, vec3 dpx, vec3 dpy, float ps, float flatW,
                  inout vec3 col, inout vec3 np) {
  const vec2 marSq = vec2(1.0, 2.2);
  vec2 sw = pow(abs(wn.xz) + 1e-4, vec2(4.0));
  sw = sw / (sw.x + sw.y) * (1.0 - flatW);
  vec4 s = vec4(0.0);
  vec3 t = vec3(0.0);
  float ws = 0.0;
  if (flatW > 0.01) {
    vec4 sy = marLayerTex(l, wp.xz, dpx.xz, dpy.xz, ps);
    vec2 ty = marTilt(l, sy);
    s += sy * flatW;
    t += vec3(ty.x, 0.0, ty.y) * flatW;
    ws += flatW;
  }
  if (sw.x > 0.01) {
    vec4 sx = marLayerTex(l, wp.zy * marSq, dpx.zy * marSq, dpy.zy * marSq, ps);
    vec2 tx = marTilt(l, sx);
    s += sx * sw.x;
    t += vec3(0.0, tx.y, tx.x) * sw.x;
    ws += sw.x;
  }
  if (sw.y > 0.01) {
    vec4 sz = marLayerTex(l, wp.xy * marSq, dpx.xy * marSq, dpy.xy * marSq, ps);
    vec2 tz = marTilt(l, sz);
    s += sz * sw.y;
    t += vec3(tz.x, tz.y, 0.0) * sw.y;
    ws += sw.y;
  }
  marApply(l, s / max(ws, 1e-4), amp, acc, col);
  np += t / max(ws, 1e-4) * amp;
}
/**
 * One ground material on top of col: p0 / p1 = palette texels 0 / 1, acc = accent colour, worn =
 * 0..1 patch field, primary = full evaluation (2 layers, triplanar first layer) else first layer on
 * flat ground. Adds the world-space normal tilt to np.
 */
vec3 marMaterial(vec4 p0, vec4 p1, vec3 acc, float worn, vec3 col, vec3 wp, vec3 wn, vec3 dpx, vec3 dpy,
                 float fade, bool primary, inout vec3 np) {
  float amp = fade * p0.b * ${g(255 / P.amp)};
  float ps = max(p1.r * ${g(255 / P.pattern)}, 0.05);
  float fp = max(length(dpx.xz), length(dpy.xz));
  float flatW = smoothstep(${g(GD.steep[0])}, ${g(GD.steep[1])}, abs(wn.y));
  int l0 = int(p0.r * 255.0 + 0.5);
  int l1 = int(p0.g * 255.0 + 0.5);
  if (l0 < ${LAYERS}) {
    // a regular pattern (bricks, sand ripples) stays on near-flat ground, where the top projection
    // does not stretch it; its irregular companion layer takes over on the slope (TASK-712)
    int ls = marSteepLayer(l0);
    float wf = ls >= 0 ? marFlatShare(l0, abs(wn.y)) : primary ? 1.0 : flatW;
    if (ls >= 0 || !primary || flatW >= 0.999) {
      vec2 f0 = marPeriodFade(l0, fp, ps);
      float a0 = amp * wf * f0.x * mix(marWorn(l0), 1.0, worn);
      if (a0 > 0.0) {
        vec4 s = marLayerTex(l0, wp.xz, dpx.xz, dpy.xz, ps);
        marApply(l0, s, a0, acc, col);
        vec2 t = marTilt(l0, s);
        np += vec3(t.x, 0.0, t.y) * a0 * f0.y;
      }
    } else marTriplanar(l0, amp, acc, wp, wn, dpx, dpy, ps, flatW, col, np);
    if (ls >= 0 && primary && wf < 1.0)
      marTriplanar(ls, amp * marSteepAmp(l0) * (1.0 - wf), acc, wp, wn, dpx, dpy, ps, flatW, col, np);
  }
  if (primary && l1 < ${LAYERS} && flatW > 0.0) {
    vec2 f1 = marPeriodFade(l1, fp, ps);
    float a1 = amp * (marSteepLayer(l1) >= 0 ? marFlatShare(l1, abs(wn.y)) : flatW) * p1.g * ${g(255 / P.amp)} * f1.x;
    vec4 s = marLayerTex(l1, wp.xz, dpx.xz, dpy.xz, ps);
    marApply(l1, s, a1, acc, col);
    vec2 t = marTilt(l1, s);
    np += vec3(t.x, 0.0, t.y) * a1 * f1.y;
  }
  return col;
}
#endif
`;
}

/** GLSL function body: a per-layer DETAIL_LAYERS value (null = unset) as index checks, else `other`. */
function layerRowsGlsl(value: (layer: DetailLayerParams) => string | null, other: string): string {
  const rows = DETAIL_LAYER_IDS.flatMap((id, l) => {
    const v = value(DETAIL_LAYERS[id]);
    return v === null ? [] : [`if (l == ${l}) return ${v};`];
  });
  return `${rows.join(' ')}\n  return ${other};`;
}

const flatBandGlsl = (b: readonly [number, number]): string =>
  `smoothstep(${b[0].toFixed(5)}, ${b[1].toFixed(5)}, ny)`;

/** GLSL body of `marPeriodFade`: per `period` layer a footprint fold (pixels per period). */
function periodFadeGlsl(): string {
  const [p0, p1] = GROUND_DETAIL.periodPx;
  const [n0, n1] = GROUND_DETAIL.periodNormalPx;
  const rows = DETAIL_LAYER_IDS.flatMap((id, l) => {
    const T = DETAIL_LAYERS[id].period;
    return T
      ? [
          `if (l == ${l}) { float px = ${g(T)} / max(fp, 1e-5); return vec2(smoothstep(${g(p0)}, ${g(p1)}, px), smoothstep(${g(n0)}, ${g(n1)}, px)); }`,
        ]
      : [];
  });
  return `${rows.join(' ')}\n  return vec2(1.0);`;
}

/** GLSL body of `marCrispW`: the GROUND_DETAIL.crispZone table as index checks. */
function crispZoneGlsl(): string {
  const rows = Object.entries(GROUND_DETAIL.crispZone).map(
    ([z, w]) => `if (i == ${z}) return ${g(w ?? 1)};`,
  );
  return `${rows.join(' ')}\n  return 1.0;`;
}

/** GLSL body of `marEdgeZone`: the zones any theme's `ground` gives an `edge`. */
function edgeZoneGlsl(): string {
  const zones = new Set<string>();
  for (const t of Object.values(THEMES))
    for (const [z, spec] of Object.entries(t.ground)) if (spec.edge) zones.add(z);
  const rows = [...zones].sort().map((z) => `if (i == ${z}) return true;`);
  return `${rows.join(' ')}\n  return false;`;
}

/** GLSL body of `marZoneClass`: the CPU `zoneClass` table as range checks. */
function zoneClassGlsl(): string {
  const out: string[] = [];
  for (let z = 0; z < ZONE_COUNT; z++) out.push(`if (i == ${z}) return ${zoneClass(z)};`);
  return `${out.join(' ')}\n  return 0;`;
}

/**
 * Earth-wall probes along the fall line (unrolled): the highest uphill sample is the wall top
 * (and where the lip colour comes from), the lowest downhill one its foot.
 */
const WALL_PROBES_GLSL = GROUND_WALL.probe
  .map(
    (d, k, all) => `      {
        vec2 q = vMarWorld.xz + marIn * ${g(d)};
        float hq = texture2D(uTerrainHeight, marTerrainUv(q)).r;
        if (hq > marTop + ${g(GROUND_WALL.probeRise * (d - (k > 0 ? all[k - 1] : 0)))}) { marTop = hq; marTopXz = q; }
        marFoot = min(marFoot, texture2D(uTerrainHeight, marTerrainUv(vMarWorld.xz - marIn * ${g(d)})).r);
      }`,
  )
  .join('\n');

/** GLSL body of `marWallTone`: GROUND_WALL.tones normalised to mean 1, picked by a band hash. */
function wallTonesGlsl(): string {
  const T = GROUND_WALL.tones;
  const mean = [0, 1, 2].map((c) => T.reduce((a, t) => a + t[c], 0) / T.length);
  const v = T.map((t) => `vec3(${t.map((x, c) => g(x / mean[c])).join(', ')})`);
  return `int i = int(min(marHash12(vec2(b, 7.31)) * ${T.length}.0, ${T.length - 1}.0));
  ${v.map((x, k) => (k < v.length - 1 ? `if (i == ${k}) return ${x};` : `return ${x};`)).join('\n  ')}`;
}

/** Ground colour (TASK-372): albedo → (near) crisp noisy zone borders + detail → strata. */
const GROUND_COLOR_GLSL = /* glsl */ `
  vec3 marDPx = dFdx(vMarWorld);
  vec3 marDPy = dFdy(vMarWorld);
  // grid cells per pixel (border antialiasing) and world-y change per pixel (strata)
  float marGw = max(length(vec2(marDPx.x, marDPy.x)), length(vec2(marDPx.z, marDPy.z))) * uTerrainGrid.z;
  float marYw = abs(marDPx.y) + abs(marDPy.y);
  vec2 marG = (vMarWorld.xz - uTerrainGrid.xy) * uTerrainGrid.z;
  vec3 marWN = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
  vec3 marNP = vec3(0.0);
  float marFade = 0.0;
#ifdef MAR_DETAIL
  marFade = 1.0 - smoothstep(${g(GD.fadeNear)}, ${g(GD.fadeFar)}, length(vMarWorld - cameraPosition));
#endif
  vec3 marBase;
  {
    // noise-warped grid coordinates, shared by the far colour and the near materials (TASK-712: two
    // warps drew two borders side by side in the fade band): rounded, organic zone contours instead
    // of the 2 u staircase; the warp fades out once a cell is under ~1 px (no far shimmer)
    vec2 marQ = vMarWorld.xz / ${g(GD.borderWarpScale)};
    vec2 marGp = marG + (vec2(marVNoise(marQ), marVNoise(marQ + 37.0)) * 2.0 - 1.0)
               * ${g(GD.borderWarp)} * (1.0 - smoothstep(0.5, 1.5, marGw));
    vec2 marF = fract(marGp);
    // the 4 corner samples, fetched once: albedo, island row, zone (lip flag stripped)
    vec3 marAlb[4];
    float marZn[4];
    float marIl[4];
    float marK = ${g(GD.borderSharpen)} * (1.0 - smoothstep(0.3, 1.0, marGw));
    if (marK > 0.0 || marFade > 0.0) {
      ivec2 marI0 = ivec2(floor(marGp));
      for (int k = 0; k < 4; k++) {
        ivec2 t = marTexel(marI0 + ivec2(k - 2 * (k / 2), k / 2));
        vec4 a = texelFetch(uAlbedo, t, 0);
        marAlb[k] = a.rgb;
        marIl[k] = floor(a.a * 255.0 + 0.5);
        marZn[k] = mod(floor(texelFetch(uTerrainZone, t, 0).r * 255.0 + 0.5), ${LIP_ZONE_FLAG}.0);
      }
    }
    if (marFade < 1.0) {
      // far / low colour (every quality, identical at every distance): Catmull-Rom albedo (5
      // bilinear taps, corners dropped), so 1-cell paths keep their full colour. Not read where
      // the near materials cover it completely (TASK-712).
      vec2 marT1 = floor(marGp) + 0.5;
      vec2 marW0 = marF * (-0.5 + marF * (1.0 - 0.5 * marF));
      vec2 marW1 = 1.0 + marF * marF * (-2.5 + 1.5 * marF);
      vec2 marW2 = marF * (0.5 + marF * (2.0 - 1.5 * marF));
      vec2 marW3 = marF * marF * (-0.5 + 0.5 * marF);
      vec2 marW12 = marW1 + marW2;
      vec2 marT0 = (marT1 - 1.0) / uTerrainGrid.w;
      vec2 marT3 = (marT1 + 2.0) / uTerrainGrid.w;
      vec2 marT12 = (marT1 + marW2 / marW12) / uTerrainGrid.w;
      float marWs = marW12.x * marW0.y + marW0.x * marW12.y + marW12.x * marW12.y + marW3.x * marW12.y + marW12.x * marW3.y;
      // textureLod: the albedo has no mips, and a branch has no derivatives
      diffuseColor.rgb = max((textureLod(uAlbedo, vec2(marT12.x, marT0.y), 0.0).rgb * (marW12.x * marW0.y)
                            + textureLod(uAlbedo, vec2(marT0.x, marT12.y), 0.0).rgb * (marW0.x * marW12.y)
                            + textureLod(uAlbedo, marT12, 0.0).rgb * (marW12.x * marW12.y)
                            + textureLod(uAlbedo, vec2(marT3.x, marT12.y), 0.0).rgb * (marW3.x * marW12.y)
                            + textureLod(uAlbedo, vec2(marT12.x, marT3.y), 0.0).rgb * (marW12.x * marW3.y)) / marWs, 0.0);
      // crisp edges with round contours: between the nearest corner colour A and the most different
      // corner B of another material class (sand / vegetation / rock / cliff / paved / crater),
      // threshold the smooth colour's position at 0.5 (keeping its off-axis part); only where A and
      // B clearly differ and while a cell spans > 1 px. Same-class patches (forest floor in grass)
      // stay smooth, so no small patch thresholds away up close (mean-preserving across the ladder).
      // Four corners of one zone have no B (TASK-735: the whole open seabed, most of a lawn).
      if (marK > 0.0 && (marZn[0] != marZn[1] || marZn[0] != marZn[2] || marZn[0] != marZn[3])) {
        int marNa = (marF.x >= 0.5 ? 1 : 0) + (marF.y >= 0.5 ? 2 : 0);
        vec3 marCa = marAlb[marNa];
        int marKa = marZoneClass(marZn[marNa]);
        vec3 marCb = marCa;
        float marDb = 0.0;
        float marZb = marZn[marNa];
        for (int k = 0; k < 4; k++) {
          vec3 dc = marAlb[k] - marCa;
          float d = dot(dc, dc);
          if (d > marDb && marZoneClass(marZn[k]) != marKa) { marDb = d; marCb = marAlb[k]; marZb = marZn[k]; }
        }
        // per-zone crisp weight (TASK-636): the softer zone of the pair wins
        marK *= min(marCrispW(marZn[marNa]), marCrispW(marZb));
        vec3 marAb = marCb - marCa;
        float marT = clamp(dot(diffuseColor.rgb - marCa, marAb) / max(marDb, 1e-6), 0.0, 1.0);
        float marE = clamp(0.75 * marGw, ${g(GD.borderSoft)}, 0.5);
        vec3 marCrisp = diffuseColor.rgb + marAb * (smoothstep(0.5 - marE, 0.5 + marE, marT) - marT);
        diffuseColor.rgb = mix(diffuseColor.rgb, marCrisp, marK * smoothstep(${g(GD.borderContrast[0])}, ${g(GD.borderContrast[1])}, sqrt(marDb)));
      }
    }
    // pad edge (TASK-716): the signed distance (u) into a zone with an edge, from the bilinear
    // share of its corners; drawn over the far and the near colour alike, so both show one border
    float marPad = 0.0;
    float marPadD = 0.0;
    float marPadW = 0.0;
    vec3 marPadCol = vec3(0.0);
    if ((marK > 0.0 || marFade > 0.0)
        && (marEdgeZone(marZn[0]) || marEdgeZone(marZn[1]) || marEdgeZone(marZn[2]) || marEdgeZone(marZn[3]))) {
      vec4 marE4[4];
      for (int k = 0; k < 4; k++) marE4[k] = marPal(marZn[k], marIl[k], ${EDGE_TEXEL});
      vec4 marI = vec4(step(0.001, marE4[0].a), step(0.001, marE4[1].a), step(0.001, marE4[2].a), step(0.001, marE4[3].a));
      float marN = marI.x + marI.y + marI.z + marI.w;
      if (marN > 0.5 && marN < 3.5) {
        float marP = mix(mix(marI.x, marI.y, marF.x), mix(marI.z, marI.w, marF.x), marF.y);
        vec2 marDir = vec2(mix(marI.y - marI.x, marI.w - marI.z, marF.y), mix(marI.z - marI.x, marI.w - marI.y, marF.x));
        marPadD = (marP - 0.5) / max(length(marDir), 0.7) / uTerrainGrid.z;
        vec4 marEc = marE4[0];
        for (int k = 1; k < 4; k++) if (marE4[k].a > marEc.a) marEc = marE4[k];
        marPadCol = marSrgbDecode(marEc.rgb);
        marPadW = marEc.a * ${g(255 / PALETTE_SCALE.edge)};
        marPad = smoothstep(${g(GD.kerb.ny[0])}, ${g(GD.kerb.ny[1])}, marWN.y) * smoothstep(-0.05, 0.05, vMarWorld.y);
      }
    }
    // 1 on and beside the course: the ragged grass fringe and contact line stay off there
    float marPadOn = marPad * (1.0 - smoothstep(marPadW, marPadW + 0.3, abs(marPadD)));
    marBase = diffuseColor.rgb;
#ifdef MAR_DETAIL
    if (marFade > 0.0) {
      // (a) the 4 corners' materials with their bilinear weights → organic material borders
      float marW[4];
      marW[0] = (1.0 - marF.x) * (1.0 - marF.y);
      marW[1] = marF.x * (1.0 - marF.y);
      marW[2] = (1.0 - marF.x) * marF.y;
      marW[3] = marF.x * marF.y;
      vec4 marKey[4];
      for (int k = 0; k < 4; k++) marKey[k] = marPal(marZn[k], marIl[k], 0);
      // two materials show: A = the strongest of the dominant class (sand / vegetation / paved / …),
      // B = the strongest of the runner-up class near its border, else A's runner-up in its own
      // class. Weights and colours pool by class (TASK-712: grass and meadow counted apart, so the
      // edge of a lawn jumped to a new line where flowers met paving).
      int marKc[4];
      for (int k = 0; k < 4; k++) marKc[k] = marZoneClass(marZn[k]);
      float marPw[4];
      float marPc[4];
      for (int k = 0; k < 4; k++) {
        marPw[k] = 0.0;
        marPc[k] = 0.0;
        for (int j = 0; j < 4; j++) {
          if (marKc[j] == marKc[k]) marPc[k] += marW[j];
          if (marKey[j] == marKey[k]) marPw[k] += marW[j];
        }
      }
      int marA = 0;
      for (int k = 1; k < 4; k++)
        if (marPc[k] > marPc[marA] || (marKc[k] == marKc[marA] && marPw[k] > marPw[marA])) marA = k;
      int marB = -1;
      for (int k = 0; k < 4; k++)
        if (marKc[k] != marKc[marA]
            && (marB < 0 || marPc[k] > marPc[marB] || (marKc[k] == marKc[marB] && marPw[k] > marPw[marB]))) marB = k;
      vec3 marCA = vec3(0.0);
      vec3 marCB = vec3(0.0);
      for (int k = 0; k < 4; k++) {
        if (marKc[k] == marKc[marA]) marCA += marW[k] * marAlb[k];
        else if (marKc[k] == marKc[marB]) marCB += marW[k] * marAlb[k];
      }
      marCA /= marPc[marA];
      // a corner on the cell edge has weight 0 (f = 0 / 1 exactly): guard the 0 / 0
      marCB = marB < 0 ? marCA : marCB / max(marPc[marB], 1e-6);
      int marKcA = marKc[marA];
      int marKcB = marB < 0 ? marKcA : marKc[marB];
      float marT = marB < 0 ? 0.0 : marPc[marB] / (marPc[marA] + marPc[marB]);
      // horizontal distance to the waterline (u): height ÷ slope
      float marSh = vMarWorld.y * marWN.y / max(length(marWN.xz), ${g(GD.kerb.minSlope)});
      float marFl = smoothstep(${g(GD.kerb.ny[0])}, ${g(GD.kerb.ny[1])}, marWN.y) * smoothstep(-0.05, 0.05, vMarWorld.y);
      // kerbed paving (brick materials) and the distance (u) into it from its sand / water edge
      bool marPvA = marKcA == ${TerrainClass.path};
      bool marPvB = marKcB == ${TerrainClass.path};
      float marTile = marPvA ? marKey[marA].r : marPvB ? marKey[marB].r : 1.0;
      marTile = 1.0 - step(0.5, abs(marTile * 255.0 - ${DETAIL_LAYER_IDS.indexOf('tiles')}.0));
      float marKx = marPvA && marPvB ? marSh - ${g(GD.kerb.at)} : 1e3;
      if (marPvA != marPvB) {
        // paving ends at the water: below its edge the other material takes the ground
        float sg = marPvA ? 1.0 : -1.0;
        float d = marSh - ${g(GD.kerb.at)};
        if (marPvA ? marKcB == ${TerrainClass.sand} : marKcA == ${TerrainClass.sand}) marKx = min(d, sg * (0.5 - marT) / uTerrainGrid.z);
        marT += sg * (1.0 - smoothstep(-0.1, 0.1, d));
      }
      float marKerb = marFl * marTile * (1.0 - smoothstep(${g(GD.kerb.width + 0.1)}, ${g(GD.kerb.width + 0.3)}, abs(marKx)));
      // a small ragged fringe where vegetation meets other ground (tufts) instead of a knife line;
      // on flat ground only (a wall draws its own lip), leaning the same way whichever side is A
      if ((marKcA == ${TerrainClass.veg}) != (marKcB == ${TerrainClass.veg}))
        marT += ${g(GD.fringe)} * (marKcA < marKcB ? marFl : -marFl) * (1.0 - marKerb) * (1.0 - marPadOn)
              * (marVNoise(vMarWorld.xz / ${g(GD.fringeScale)}) - 0.5) * max(4.0 * marT * (1.0 - marT), 0.0);
      float marTB = 0.0;
      float marLay = 0.0;
      if (marB >= 0) {
        // TASK-636: a soft zone pair (crispZone) widens the blend toward bilinear
        float e = mix(0.5, clamp(0.75 * marGw, mix(${g(GD.borderSoftNear)}, ${g(GD.kerb.soft)}, marKerb), 0.5),
                      min(marCrispW(marZn[marA]), marCrispW(marZn[marB])));
        marTB = smoothstep(0.5 - e, 0.5 + e, marT);
        // grass lies over the ground beside it: a soft contact line on the other side
        if ((marKcA == ${TerrainClass.veg}) != (marKcB == ${TerrainClass.veg})) {
          float v = marKcA == ${TerrainClass.veg} ? 0.5 - marT : marT - 0.5;
          marLay = marFl * (1.0 - marPadOn) * smoothstep(-${g(GD.overlap.width)}, 0.0, v) * (1.0 - smoothstep(0.0, 0.04, v));
        }
      }
      if (marTB <= 0.004) {
        // inside one class: a second material of it (flowers in grass, a street into a square)
        // fades in by its detail alone, the colours are blended already
        marB = -1;
        for (int k = 0; k < 4; k++)
          if (marKc[k] == marKcA && marKey[k] != marKey[marA] && (marB < 0 || marPw[k] > marPw[marB])) marB = k;
        marTB = marB < 0 ? 0.0 : smoothstep(0.25, 0.75, marPw[marB] / (marPw[marA] + marPw[marB]));
        marCB = marCA;
      }
      vec3 marCrisp = mix(marCA, marCB, marTB);
      marBase = mix(marBase, marCrisp, marFade);
      // (b, c) material detail: accent 1 / 2 picked per patch
      float marSel = smoothstep(0.35, 0.65, marVNoise(vMarWorld.xz / ${g(GD.accentPatch)} + 5.1));
      vec3 marAcc = mix(marSrgbDecode(marPal(marZn[marA], marIl[marA], 2).rgb),
                        marSrgbDecode(marPal(marZn[marA], marIl[marA], 3).rgb), marSel);
      vec3 marNA = vec3(0.0);
      vec3 marCol = marMaterial(marKey[marA], marPal(marZn[marA], marIl[marA], 1), marAcc, marSel, marCrisp,
                                vMarWorld, marWN, marDPx, marDPy, marFade, true, marNA);
      marNP = marNA;
      if (marTB > 0.004) {
        vec3 marAccB = mix(marSrgbDecode(marPal(marZn[marB], marIl[marB], 2).rgb),
                           marSrgbDecode(marPal(marZn[marB], marIl[marB], 3).rgb), marSel);
        vec3 marNB = vec3(0.0);
        vec3 marColB = marMaterial(marKey[marB], marPal(marZn[marB], marIl[marB], 1), marAccB, marSel, marCrisp,
                                   vMarWorld, marWN, marDPx, marDPy, marFade, false, marNB);
        marCol = mix(marCol, marColB, marTB);
        marNP = mix(marNA, marNB, marTB);
      }
      marCol *= 1.0 - ${g(GD.overlap.dark)} * marLay;
      // kerb: a pale stone course where bricks meet sand or water, a joint on its land side
      if (marKerb > 0.0) {
        float marPv = marKerb * (marKcA == marKcB ? float(marPvA) : marPvA ? 1.0 - marTB : marTB);
        float marKe = marGw / uTerrainGrid.z;
        float marKs = 1.0 - smoothstep(-marKe, marKe, marKx - ${g(GD.kerb.width)});
        float marKj = 1.0 - smoothstep(${g(GD.kerb.joint)} - marKe, ${g(GD.kerb.joint)} + marKe, marKx - ${g(GD.kerb.width)});
        vec3 marKc2 = mix(marCrisp, vec3(dot(marCrisp, vec3(0.2126, 0.7152, 0.0722))), ${g(GD.kerb.grey)}) * ${g(GD.kerb.light)};
        marCol = mix(marCol, mix(marCol * (1.0 - ${g(GD.kerb.jointDark)} * marKj), marKc2, marKs), marPv);
        marNP *= 1.0 - marKs * marPv;
      }
      // (d) far pixels equal the albedo exactly: the near colour fades in with the detail
      diffuseColor.rgb = mix(diffuseColor.rgb, marCol, marFade);
    }
#endif
    if (marPad > 0.0) {
      // the course straddles the contour (it covers the soft blend under it), a joint outside;
      // coverage by the pixel footprint in u
      float marPx = max(marGw / uTerrainGrid.z, 1e-4);
      float marH = 0.5 * marPadW;
      float marCo = clamp((marH - abs(marPadD)) / marPx + 0.5, 0.0, 1.0);
      float marJo = clamp((0.5 * ${g(GD.padEdge.joint)} - abs(marPadD + marH + 0.5 * ${g(GD.padEdge.joint)})) / marPx + 0.5, 0.0, 1.0);
      diffuseColor.rgb *= 1.0 - ${g(GD.padEdge.jointDark)} * marJo * marPad;
      diffuseColor.rgb = mix(diffuseColor.rgb, marPadCol, marCo * marPad);
    }
  }
  {
    // (k) earth walls (TASK-391, GROUND_WALL): every steep land face reads as layered soil —
    // strata in tones of the island's wall colour, a grass lip with drips over the top edge, a
    // dark line under it, a darker foot and a wet line above the water (every quality)
    float marIsl = 0.0;
    // wall kind per zone (palette texel 1: B weight, A kind 0 coastal soil / 0.5 cliff / 1 rock),
    // bilinear over the 4 grid corners so wall edges follow the surface, not the 2 u cells: cliff
    // and rock zones are walls on their own band, other zones only when very steep near the coast
    float marWallSoil = 0.0;
    float marWallCliff = 0.0;
    float marOwn = 0.0;
    float marSteepCliff = 1.0 - smoothstep(${g(GW.ny.cliff[0])}, ${g(GW.ny.cliff[1])}, marWN.y);
    if (marSteepCliff > 0.0 && vMarWorld.y > ${g(-GW.wetBelow)}) {
      marIsl = floor(texelFetch(uAlbedo, marTexel(ivec2(floor(marG + 0.5))), 0).a * 255.0 + 0.5);
      float marSteepSoil = 1.0 - smoothstep(${g(GW.ny.soil[0])}, ${g(GW.ny.soil[1])}, marWN.y);
      float marCoast = 1.0 - smoothstep(${g(GW.coast[0])}, ${g(GW.coast[1])}, texture2D(uTerrainSdf, marUv).r);
      ivec2 marC0 = ivec2(floor(marG));
      vec2 marCf = marG - floor(marG);
      for (int k = 0; k < 4; k++) {
        ivec2 o = ivec2(k - 2 * (k / 2), k / 2);
        float bw = (o.x == 1 ? marCf.x : 1.0 - marCf.x) * (o.y == 1 ? marCf.y : 1.0 - marCf.y);
        // lip texels (TASK-616) stay cliff here: the slope alone draws the lip line
        float marWz = floor(texelFetch(uTerrainZone, marTexel(marC0 + o), 0).r * 255.0 + 0.5);
        vec4 wp = marPal(marWz >= ${LIP_ZONE_FLAG}.0 ? ${Zone.cliff}.0 : marWz, marIsl, 1);
        float inl = step(0.25, wp.a);
        float own = step(0.75, wp.a);
        float wk = bw * wp.b * ${g(255 / PALETTE_SCALE.wall)};
        marWallSoil += wk * (1.0 - inl) * marSteepSoil * marCoast;
        // rock: only its near-vertical faces (a cone of rock stays plain, no contour rings)
        marWallCliff += wk * inl * mix(marSteepCliff, marSteepSoil, own);
        marOwn += bw * own;
      }
    }
    float marWall = (marWallSoil + marWallCliff) * smoothstep(${g(-GW.wetBelow)}, ${g(-0.4 * GW.wetBelow)}, vMarWorld.y);
    if (marWall > 0.0) {
      // wall top / foot along the fall line (height texture probes)
      vec2 marIn = -normalize(marWN.xz + vec2(1e-5, 0.0));
      float marTop = vMarWorld.y;
      vec2 marTopXz = vMarWorld.xz;
      float marFoot = vMarWorld.y;
${WALL_PROBES_GLSL}
      marFoot = max(marFoot, 0.0);
      // TASK-688: foot texels past the coastline carry island row 0 (open sea: the default strata);
      // the nearest-texel row switch drew those 2 u cells as wedges of another wall colour, so a
      // wall takes its row from its top
      if (marIsl < 0.5)
        marIsl = floor(texelFetch(uAlbedo, marTexel(ivec2(floor((marTopXz - uTerrainGrid.xy) * uTerrainGrid.z + 0.5))), 0).a * 255.0 + 0.5);
      // soil walls stand on the beach / sea (a steep hillside further up stays green)
      marWall = (marWallSoil * (1.0 - smoothstep(${g(GW.footMax[0])}, ${g(GW.footMax[1])}, marFoot)) + marWallCliff)
              * smoothstep(${g(-GW.wetBelow)}, ${g(-0.4 * GW.wetBelow)}, vMarWorld.y);
      marWall *= smoothstep(${g(GW.minHeight[0])}, ${g(GW.minHeight[1])}, marTop - marFoot);
      // lip depth (TASK-636): a height contour on the 2 u mesh zig-zags where a wall runs across
      // the grid (grass teeth under the lip, W-sunken), so the lip measures its depth against
      // the height texture box-blurred over ±lipSmooth u (exact on a plane), mixed by lipSmoothW
      vec2 marLo = vec2(${g(GW.lipSmooth)}, 0.0);
      float marHb = 0.25 * (texture2D(uTerrainHeight, marTerrainUv(vMarWorld.xz + marLo)).r
                          + texture2D(uTerrainHeight, marTerrainUv(vMarWorld.xz - marLo)).r
                          + texture2D(uTerrainHeight, marTerrainUv(vMarWorld.xz + marLo.yx)).r
                          + texture2D(uTerrainHeight, marTerrainUv(vMarWorld.xz - marLo.yx)).r);
      float marDl = marTop - mix(vMarWorld.y, marHb, ${g(GW.lipSmoothW)});
      // strata (TASK-613): the island theme's band tones, cycled bottom → top, in wobbling bands
      // of uneven thickness that grow with height (bandGrow: a 25 u stack gets thicker bands
      // than a 6 u bluff); bands fade to their mean (the wall colour) only under ~2 px
      float marBh = ${g(GW.band)} * (1.0 + max(vMarWorld.y, 0.0) / ${g(GW.bandGrow)});
      float marBw = ${g(GW.bandWobble / GW.band)} * marBh * (sin(vMarWorld.x * 0.09 + vMarWorld.z * 0.06) + 0.5 * sin(vMarWorld.z * 0.21 - vMarWorld.x * 0.13));
      float marBt = ${g(GW.bandGrow / GW.band)} * log(1.0 + max(vMarWorld.y + marBw, 0.0) / ${g(GW.bandGrow)});
      marBt += 0.32 * sin(marBt * 2.1 + marIsl);
      float marBi = floor(marBt);
      float marBf = marBt - marBi;
      float marBpx = marYw / marBh;
      float marBfade = 1.0 - smoothstep(${g(GW.bandFade[0])}, ${g(GW.bandFade[1])}, marBpx);
      float marBmix = smoothstep(1.0 - clamp(marBpx * 1.5, 0.04, 0.5), 1.0, marBf);
      vec3 marTone = mix(marWallTone(marBi + 17.0 * marIsl), marWallTone(marBi + 1.0 + 17.0 * marIsl), marBmix);
      marTone = mix(vec3(1.0), marTone, marBfade * ${g(GW.rockContrast)});
      vec3 marBand = mix(marStrataTone(marZone, marIsl, marBi), marStrataTone(marZone, marIsl, marBi + 1.0), marBmix);
      marBand = mix(marSrgbDecode(marPal(marZone, marIsl, 4).rgb), marBand, marBfade);
      float marGroove = 1.0 - ${g(GW.groove)} * (1.0 - smoothstep(0.035, 0.07, marBpx)) * (1.0 - smoothstep(0.0, max(0.08, 1.5 * marBpx), marBf));
      // macro cells along the wall (G4): ± lightness and grain strength over ~22 u cells, so the
      // 6.5 u crack layer never repeats identically on one wall (zero-mean, every quality)
      vec2 marWd = vec2(-marIn.y, marIn.x);
      float marU = dot(vMarWorld.xz, marWd);
      vec2 marMq = vec2(marU / ${g(GW.macroCell)}, vMarWorld.y / ${g(GW.macroCellY)}) + 5.3 * marIsl;
      float marMac = marVNoise(marMq) * 2.0 - 1.0;
      float marMacG = mix(${g(GW.macroGrain[0])}, ${g(GW.macroGrain[1])}, marVNoise(marMq * 1.7 + 23.0));
      // grain: the near detail layer's lightness change, partly kept on the soil
      float marGrain = mix(1.0, clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))
                         / max(dot(marBase, vec3(0.2126, 0.7152, 0.0722)), 1e-4), 0.6, 1.5), ${g(GW.grain)} * marMacG);
      // wall foot: darker and cooler toward the beach / sea (P4: shade leans blue-violet)
      float marFootT = 1.0 - smoothstep(0.0, ${g(GW.footHeight)}, vMarWorld.y - marFoot);
      vec3 marSoil = mix(marBand, marBase * marTone, marOwn) * marGroove * marGrain
                   * (1.0 + ${g(GW.macroTone)} * marMac * (1.0 - marOwn))
                   * mix(vec3(1.0), ${g(1 - GW.footDark)} * vec3(${g(1 - GW.footCool)}, ${g(1 - 0.4 * GW.footCool)}, 1.0), marFootT * marFootT);
      // grass lip: the top's albedo hanging over the edge, drips along the wall (along-wall axis
      // picked by the wall's facing; drips settle to their mean while a cell is under ~2 px)
      vec2 marSw = pow(abs(marWN.xz) + 1e-4, vec2(4.0));
      marSw /= marSw.x + marSw.y;
      vec2 marAl = vec2(vMarWorld.z, vMarWorld.x) * ${g(GW.dripFreq)};
      float marDn = marSw.x * (marVNoise(vec2(marAl.x, 3.7)) + 0.5 * marVNoise(vec2(marAl.x * 2.7, 8.3)))
                  + marSw.y * (marVNoise(vec2(marAl.y, 9.1)) + 0.5 * marVNoise(vec2(marAl.y * 2.7, 1.9)));
      float marDrip = mix(0.3, smoothstep(0.55, 1.25, marDn), 1.0 - smoothstep(0.3, 0.8, marGw));
      float marLipY = ${g(GW.lip)} + ${g(GW.drip)} * marDrip * (1.0 - smoothstep(${g(GW.dripSteep[0])}, ${g(GW.dripSteep[1])}, marWN.y));
      float marEw = max(0.05, marYw);
      float marLip = 1.0 - smoothstep(marLipY - marEw, marLipY + marEw, marDl);
      vec3 marLipCol = texture2D(uAlbedo, marTerrainUv(marTopXz + marIn * ${g(GW.lipInset)})).rgb * ${g(GW.lipShade)};
      // the overhang's shadow line: never thinner than lipLinePx pixels, so it holds at T0 / T1
      float marLw = max(${g(GW.lipLine)}, ${g(GW.lipLinePx)} * marYw);
      float marLine = (1.0 - smoothstep(${g(1 - GW.lipLineSoft)} * marLw, marLw, marDl - marLipY)) * (1.0 - marLip);
      vec3 marWc = mix(marSoil * mix(vec3(1.0), ${g(1 - GW.lipLineDark)} * vec3(${g(1 - GW.lipLineCool)}, ${g(1 - 0.4 * GW.lipLineCool)}, 1.0), marLine),
                       marLipCol, marLip);
      // wet rock band (TASK-616, G3): 0.6–1.2 u above the water (never under wetPx px), darker and
      // cooler, carrying on below the waterline; a thin salt line on its top edge on light strata
      float marWetY = max(${g(GW.wetHeight)} + ${g(GW.wetWobble)} * sin(vMarWorld.x * 0.37 + vMarWorld.z * 0.29 + 1.7 * sin(vMarWorld.z * 0.11)), ${g(GW.wetPx)} * marYw);
      float marWet = 1.0 - smoothstep(marWetY - marEw, marWetY + marEw, vMarWorld.y);
      float marSd = vMarWorld.y - marWetY;
      float marSaltW = max(${g(GW.saltWidth)}, ${g(GW.saltPx)} * marYw);
      float marSalt = smoothstep(-marEw, 0.0, marSd) * (1.0 - smoothstep(marSaltW, marSaltW + marEw, marSd))
                    * smoothstep(${g(GW.saltLum[0])}, ${g(GW.saltLum[1])}, dot(marBand, vec3(0.2126, 0.7152, 0.0722))) * (1.0 - marLip);
      // TASK-713: pale sandy strata go grey where wet (dark yellow reads olive)
      marWc = mix(marWc, vec3(dot(marWc, vec3(0.2126, 0.7152, 0.0722))),
                  ${g(GW.wetGrey)} * marWet * smoothstep(${g(GW.wetGreyHue[0])}, ${g(GW.wetGreyHue[1])}, marWc.g / max(marWc.r, 1e-4)));
      marWc *= mix(vec3(1.0), ${g(1 - GW.wetDark)} * vec3(${g(1 - GW.wetCool)}, ${g(1 - GW.wetCoolG * GW.wetCool)}, 1.0), marWet)
             * (1.0 + ${g(GW.salt)} * marSalt);
      // under the waterline (TASK-636): a further blue lean, warm strata never read olive in the lagoon
      marWc *= mix(vec3(1.0), vec3(${g(1 - GW.underCool)}, ${g(1 - GW.wetCoolG * GW.underCool)}, 1.0), smoothstep(0.0, ${g(-GW.underDepth)}, vMarWorld.y));
      // carving: vertical cracks (ridged noise along the wall, stretched in y, mean-compensated)
      // and a ledge roll per strata band, below the lip only
      float marRock = marWall * (1.0 - marLip);
      float marCr = 1.0 - abs(2.0 * marVNoise(vec2(marU * ${g(GW.crackFreq)}, vMarWorld.y * ${g(GW.crackFreq * GW.crackStretch)})) - 1.0);
      float marCrAa = (1.0 - smoothstep(${g(GW.crackAa[0])}, ${g(GW.crackAa[1])}, marGw))
                    * (1.0 - smoothstep(${g(GW.crackSteep[0])}, ${g(GW.crackSteep[1])}, marWN.y));
      float marCk = (smoothstep(${g(GW.crackEdge[0])}, ${g(GW.crackEdge[1])}, marCr) - ${g(GW.crackMean)}) * marCrAa;
      marWc *= 1.0 - ${g(GW.crack)} * marCk * (1.0 - marLip);
      diffuseColor.rgb = mix(diffuseColor.rgb, marWc, marWall);
      float marLedge = -cos(6.28318531 * marBf) * marBfade;
      marNP += vec3(0.0, marRock * ${g(GW.ledge)} * marLedge, 0.0) - vec3(marWd.x, 0.0, marWd.y) * marRock * ${g(GW.crackNormal)} * marCk;
    }
  }
`;

// ---------------------------------------------------------------- painted light (TASK-617)

const GL = GROUND_LIGHT;

/** Key light + shade tint for the painted-light terms (shared env uniforms, no new texture). */
function groundLightUniforms(): Record<string, THREE.IUniform> {
  return {
    uSunDir: SHARED.uSunDir,
    uShadowTint: SHARED.uShadowTint,
    uNightFar: SHARED.uNightFar,
    uGroundRimColor: { value: new THREE.Color(GL.rimColor) },
  };
}

// uSunColor is declared by the ground-art pars (same shared uniform)
const GROUND_LIGHT_PARS_GLSL = /* glsl */ `uniform vec3 uSunDir;
uniform vec3 uShadowTint;
uniform vec3 uGroundRimColor;
uniform float uNightFar;`;

/**
 * Sun rim (GROUND_LIGHT.rim): grazing view × facing the key light → warm cream × sun colour on the
 * land silhouette (bluff tops, the island edge against the sea), in the aomap block (emissive).
 */
const GROUND_RIM_GLSL = /* glsl */ `  {
    vec3 marRn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float marRf = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), ${g(GL.rimPower)});
    float marRs = smoothstep(${g(GL.rimFacing[0])}, ${g(GL.rimFacing[1])}, dot(marRn, normalize(uSunDir)));
    float marRd = mix(1.0, ${g(GL.rimFar)}, smoothstep(${g(GL.rimFarDist[0])}, ${g(GL.rimFarDist[1])}, length(vViewPosition)));
    totalEmissiveRadiance += uGroundRimColor * uSunColor * (${g(GL.rim)} * marRd * marRf * marRs
      * step(0.0, vMarWorld.y) * (1.0 - uNight + ${g(NIGHT_FAR.rim)} * uNightFar) * (1.0 - uDebugMask));
  }`;

/**
 * Shade floor (GROUND_LIGHT.shade): land darker than `floor` (linear luminance) by day gets up to
 * `lift` × albedo × the env shadow tint back — cool shade, never black; lit ground untouched.
 */
const GROUND_SHADE_GLSL = /* glsl */ `  if (vMarWorld.y > 0.0) {
    float marSl = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    outgoingLight += diffuseColor.rgb * uShadowTint * (${g(GL.shade.lift)}
      * (1.0 - smoothstep(0.0, ${g(GL.shade.floor)}, marSl)) * (1.0 - uNight));
  }`;
