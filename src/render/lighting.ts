import * as THREE from 'three';
import type { Scope } from '../core/scope.ts';
import type { EnvState } from '../env/env-state.ts';
import type { Quality } from '../core/params.ts';
import { QUALITY_PRESETS } from '../core/quality.ts';
import { LIGHT_RIG, NIGHT_FAR, SHADOW, SOFT_SHADOW } from '../content/lighting.ts';
import { setSurfaceQuality } from './shaders/chunks/surface.glsl.ts';
import { SHARED } from './uniforms.ts';
import { fitShadow, type ShadowFit } from './shadows.ts';

/**
 * Light rig (ARCHITECTURE §3 "Sky & lights", ART_BIBLE §3): one DirectionalLight
 * (sun by day, moon at night — EnvState already swaps direction and colour) and
 * one HemisphereLight (blue-violet sky / grass-tinted ground → cool shade in
 * Lambert). The shadow camera is re-fitted to the view every frame.
 */
export interface LightRig {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  group: THREE.Group;
  /** Last shadow fit (debug/HUD). */
  fit: ShadowFit;
  update(env: EnvState, camera: THREE.PerspectiveCamera, focus: THREE.Vector3): void;
}

/** Three's 5-tap PCF sum (r186 `shadowmap_pars_fragment`), replaced on high by a SOFT_SHADOW.taps loop. */
const PCF_5 =
  /\(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;

/**
 * High-tier soft shadows (TASK-606, D-182): more Vogel taps for the wider penumbra. A global chunk
 * edit is safe because the quality is fixed per page load (a quality switch reloads), so medium and
 * low never compile it; it changes no program parameter, so the program count is unchanged.
 */
export function softenPcf(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('MAR_SOFT_PCF')) return;
  const n = SOFT_SHADOW.taps;
  const loop = `0.0; // MAR_SOFT_PCF
				for ( int i = 0; i < ${n}; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, ${n}, phi ) * radius, shadowCoord.z ) );
				shadow *= ${(1 / n).toFixed(6)};`;
  if (!PCF_5.test(chunk)) throw new Error('softenPcf: three PCF chunk changed (r186 expected)');
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(PCF_5, loop);
}

export function createLightRig(quality: Quality, scope: Scope): LightRig {
  const preset = QUALITY_PRESETS[quality];
  const soft = quality === 'high';
  if (soft && preset.shadows) softenPcf();
  // material classes / edge light / near grain (TASK-594): uniform switches, off on low
  setSurfaceQuality(quality);
  const group = new THREE.Group();
  group.name = 'lights';
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.name = 'sun';
  sun.castShadow = preset.shadows;
  if (preset.shadows) {
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    sun.shadow.bias = SHADOW.bias;
    sun.shadow.normalBias = SHADOW.normalBiasMin;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 1200;
  }
  group.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xcfeaff, 0xb9d08a, LIGHT_RIG.hemiDay);
  hemi.name = 'hemi';
  group.add(hemi);
  scope.defer(() => sun.shadow.dispose());

  const maxSize = SHADOW.maxSize[quality] ?? 760;
  const _dir = new THREE.Vector3();
  const fit: ShadowFit = { size: 0, texel: 0, points: 0 };

  return {
    sun,
    hemi,
    group,
    fit,
    update(env, camera, focus) {
      const night = env.night;
      const far = SHARED.uNightFar.value;
      sun.color.setRGB(env.sunColor.r, env.sunColor.g, env.sunColor.b);
      const golden = env.golden * (1 - night);
      sun.intensity =
        env.sunIntensity *
        THREE.MathUtils.lerp(LIGHT_RIG.sunScale, LIGHT_RIG.moonScale, night) *
        THREE.MathUtils.lerp(1, NIGHT_FAR.moon, far) *
        THREE.MathUtils.lerp(1, LIGHT_RIG.goldenSun, golden) *
        // dim through the sun ↔ moon handover so the direction swing reads as a soft fade
        (1 - LIGHT_RIG.handoverDip * 4 * env.keyBlend * (1 - env.keyBlend));
      hemi.color.setRGB(env.hemiSky.r, env.hemiSky.g, env.hemiSky.b);
      hemi.groundColor.setRGB(env.hemiGround.r, env.hemiGround.g, env.hemiGround.b);
      hemi.intensity =
        THREE.MathUtils.lerp(LIGHT_RIG.hemiDay, LIGHT_RIG.hemiNight, night) *
        THREE.MathUtils.lerp(1, NIGHT_FAR.hemi, far) *
        THREE.MathUtils.lerp(1, LIGHT_RIG.goldenHemi, golden);
      _dir.set(env.sunDir.x, env.sunDir.y, env.sunDir.z).normalize();
      if (preset.shadows) {
        fitShadow(sun, camera, _dir, focus, preset.shadowMapSize, maxSize, fit);
        if (soft)
          sun.shadow.radius = THREE.MathUtils.clamp(
            SOFT_SHADOW.penumbra / fit.texel,
            SHADOW.pcfMin,
            SOFT_SHADOW.pcfMax,
          );
      } else {
        sun.target.position.copy(focus);
        sun.position.copy(focus).addScaledVector(_dir, 400);
      }
    },
  };
}
