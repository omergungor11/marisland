import * as THREE from 'three';
import { EffectPass, RenderPass, type Effect } from 'postprocessing';

/**
 * MSAA target of the scene on high (TASK-707). It is not one of the composer's two ping-pong buffers:
 * every second full-screen pass would then be drawn into the ×4 buffer and resolved, colour and
 * depth, once more (≈ 0.9 ms at 1920×1080 on an M5). Its depth texture is what the later passes read:
 * nothing draws into this target after the scene, so the composer's second copy of it is not needed.
 */
export function createSceneTarget(samples: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(1, 1);
  depthTexture.type = THREE.FloatType;
  depthTexture.name = 'MarScene.Depth';
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples,
    depthTexture,
  });
  target.texture.name = 'MarScene.Target';
  return target;
}

/** The scene, into `target` (null: the composer's input buffer). */
export class ScenePass extends RenderPass {
  private readonly view: THREE.Scene;
  private readonly target: THREE.WebGLRenderTarget | null;

  constructor(scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null) {
    super(scene, camera);
    this.view = scene;
    this.target = target;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    inputBuffer: THREE.WebGLRenderTarget | null,
    outputBuffer: THREE.WebGLRenderTarget | null,
    deltaTime?: number,
    stencilTest?: boolean,
  ): void {
    // Over a plain background colour three clears the target itself, after the shadow maps. A clear
    // before them is a render pass of its own: stored, then loaded again for the scene.
    this.clearPass.enabled = !(this.view.background as THREE.Color | null)?.isColor;
    super.render(renderer, this.target ?? inputBuffer, outputBuffer, deltaTime, stencilTest);
  }

  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    this.target?.setSize(width, height);
  }

  override dispose(): void {
    super.dispose();
    this.target?.dispose();
    this.target?.depthTexture?.dispose();
  }
}

/** The first effect pass after the scene: reads `source`, whatever the composer passes in. */
export class FromScenePass extends EffectPass {
  private readonly source: THREE.WebGLRenderTarget;

  constructor(camera: THREE.Camera, source: THREE.WebGLRenderTarget, ...effects: Effect[]) {
    super(camera, ...effects);
    this.source = source;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _inputBuffer: THREE.WebGLRenderTarget | null,
    outputBuffer: THREE.WebGLRenderTarget | null,
    deltaTime?: number,
    stencilTest?: boolean,
  ): void {
    super.render(renderer, this.source, outputBuffer, deltaTime, stencilTest);
  }
}
