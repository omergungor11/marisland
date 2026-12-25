import * as THREE from 'three';
import { BloomEffect, Effect, Pass, ToneMappingEffect, type EffectComposer } from 'postprocessing';

/**
 * Every full-screen material the chain can draw with, split by where it draws: the last pass writes
 * the canvas, all others a buffer. Found by walking the passes, their effects and the passes those
 * own (blur, circle of confusion, bokeh, ray march …), so an effect added later is covered without
 * a list to maintain (TASK-705: the lazily used ones linked inside the zoom). Passes the library
 * builds but this configuration never renders are left out (`idleParts`).
 */
export function postMaterials(composer: Pick<EffectComposer, 'passes'>): {
  buffer: Set<THREE.Material>;
  screen: Set<THREE.Material>;
} {
  const buffer = new Set<THREE.Material>();
  const screen = new Set<THREE.Material>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, into: Set<THREE.Material>): void => {
    if (typeof v !== 'object' || v === null || seen.has(v)) return;
    if (v instanceof THREE.Material) into.add(v);
    else if (Array.isArray(v)) for (const x of v) walk(x, into);
    else if (v instanceof Pass || v instanceof Effect) {
      seen.add(v);
      // a pass's own quad draws with `fullscreenMaterial`; what it owns renders into buffers
      if (v instanceof Pass) walk((v as unknown as FullscreenPass).fullscreenMaterial, into);
      const idle = idleParts(v);
      for (const x of Object.values(v)) if (!idle.includes(x)) walk(x, buffer);
    }
  };
  for (const p of composer.passes) walk(p, p.renderToScreen ? screen : buffer);
  // the quad's material is also reachable as an own property of its pass
  for (const m of screen) buffer.delete(m);
  return { buffer, screen };
}

/** Render targets `effect` and its passes own (they allocate on first use, again after `dispose`). */
export function ownTargets(effect: Effect): THREE.WebGLRenderTarget[] {
  const out: THREE.WebGLRenderTarget[] = [];
  const walk = (v: Pass | Effect): void => {
    for (const x of Object.values(v)) {
      if (x instanceof THREE.WebGLRenderTarget) out.push(x);
      else if (x instanceof Pass) walk(x);
    }
  };
  walk(effect);
  return out;
}

/** Passes of a library effect that its options switch off for good. */
function idleParts(v: Pass | Effect): readonly unknown[] {
  const own = v as unknown as Record<string, unknown>;
  // the mipmap blur replaces the Kawase one
  if (v instanceof BloomEffect && v.mipmapBlurPass.enabled) return [own.blurPass];
  // only the adaptive (Reinhard 2) mode measures the scene's luminance
  if (v instanceof ToneMappingEffect && !v.adaptive)
    return [own.luminancePass, own.adaptiveLuminancePass];
  return [];
}

/** `Pass.fullscreenMaterial` is protected in the typings. */
interface FullscreenPass {
  fullscreenMaterial: THREE.Material | null;
}
