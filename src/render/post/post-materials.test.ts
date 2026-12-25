import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  BloomEffect,
  DepthOfFieldEffect,
  EffectPass,
  TiltShiftEffect,
  ToneMappingEffect,
  type Pass,
} from 'postprocessing';
import { ownTargets, postMaterials } from './post-materials.ts';

/** TASK-705: what the loader links. The passes that are off at rest are the ones that matter. */
describe('postMaterials', () => {
  const cam = new THREE.PerspectiveCamera();
  const names = (s: Iterable<THREE.Material>): string[] => [...s].map((m) => m.name).sort();

  it('finds the passes an effect owns, splits off the canvas pass, skips unused library parts', () => {
    const dof = new EffectPass(cam, new DepthOfFieldEffect(cam));
    dof.enabled = false;
    const last = new EffectPass(
      cam,
      new TiltShiftEffect(),
      new BloomEffect({ mipmapBlur: true }),
      new ToneMappingEffect(),
    );
    last.renderToScreen = true;
    const { buffer, screen } = postMaterials({ passes: [dof, last] as Pass[] });
    expect(screen.size).toBe(1);
    expect(names(buffer)).toEqual(
      [
        // depth of field: off until the camera is close
        'EffectMaterial',
        'CircleOfConfusionMaterial',
        'MaskMaterial',
        ...Array<string>(4).fill('BokehMaterial'),
        'KawaseBlurMaterial',
        'CopyMaterial',
        // tilt-shift: off beyond 420 u
        'KawaseBlurMaterial',
        'CopyMaterial',
        // bloom, mipmap blur only: no third Kawase blur, no adaptive luminance
        'LuminanceMaterial',
        'DownsamplingMaterial',
        'UpsamplingMaterial',
      ].sort(),
    );
  });

  it('lists the render targets of an effect and its passes', () => {
    // the blurred result, and the two the blur alternates between
    expect(ownTargets(new TiltShiftEffect())).toHaveLength(3);
  });
});
