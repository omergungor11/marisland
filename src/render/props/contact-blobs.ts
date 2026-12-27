import * as THREE from 'three';
import { SHARED } from '../uniforms.ts';
import { FIELDS_GLSL } from '../shaders/chunks/fields.glsl.ts';
import { BLOOM_IN } from '../../content/anim.ts';
import { MIST_GLSL } from '../shaders/chunks/mist.glsl.ts';
import { APPEAR_OUT_GLSL } from './appear.ts';
import { CONTACT_SHADE as CS } from '../../content/ground.ts';

/**
 * Contact-shadow blobs (ART_BIBLE §1, content CONTACT_SHADE): a soft dark disc under every grounded
 * prop, a little wider than its footprint, tinted with the shadow colour and laid on the ground
 * (vertex shader, height texture). Instanced, sharing the prop group's `aAppear` so blobs bloom in
 * with their props. The only shadows on low quality.
 */
let geometry: THREE.BufferGeometry | null = null;
let material: THREE.ShaderMaterial | null = null;

function blobGeometry(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const n = 12;
  const pos = new Float32Array((n + 2) * 3);
  const uv = new Float32Array((n + 2) * 2);
  const idx: number[] = [];
  pos[0] = 0;
  pos[1] = 0;
  pos[2] = 0;
  uv[0] = 0;
  uv[1] = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pos[(i + 1) * 3] = Math.cos(a);
    pos[(i + 1) * 3 + 1] = 0;
    pos[(i + 1) * 3 + 2] = Math.sin(a);
    uv[(i + 1) * 2] = Math.cos(a);
    uv[(i + 1) * 2 + 1] = Math.sin(a);
    if (i < n) idx.push(0, i + 2, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  geometry = g;
  return g;
}

/** Ground under the blobs: the world's height texture and grid (origin x, z, 1 / cell, n; n 0 = none). */
const GROUND_UNIFORMS = {
  uBlobHeight: { value: null as THREE.Texture | null },
  uBlobGrid: { value: new THREE.Vector4(0, 0, 1, 0) },
};

/** Lay the blobs on `height` (called with each new terrain); the returned release undoes it. */
export function setBlobGround(
  height: THREE.Texture,
  h: { originX: number; originZ: number; cellSize: number; n: number },
): () => void {
  const G = GROUND_UNIFORMS;
  G.uBlobHeight.value = height;
  G.uBlobGrid.value.set(h.originX, h.originZ, 1 / h.cellSize, h.n);
  return () => {
    if (G.uBlobHeight.value !== height) return; // a newer world took over
    G.uBlobHeight.value = null;
    G.uBlobGrid.value.w = 0;
  };
}

const g = (v: number): string => v.toFixed(4);

export function blobMaterial(): THREE.ShaderMaterial {
  if (material) return material;
  material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime,
      uShadowTint: SHARED.uShadowTint,
      uNight: SHARED.uNight,
      uDebugMask: SHARED.uDebugMask,
      uSpring: { value: new THREE.Vector2(BLOOM_IN.k, BLOOM_IN.c) },
      uMotionScale: SHARED.uMotionScale,
      uMist: SHARED.uMist,
      uMistColor: SHARED.uMistColor,
      uMistMax: SHARED.uMistMax,
      uMistChannel: SHARED.uMistChannel,
      ...GROUND_UNIFORMS,
    },
    vertexShader: /* glsl */ `
      ${FIELDS_GLSL}
      ${APPEAR_OUT_GLSL}
      attribute float aAppear;
      uniform float uTime;
      uniform vec2 uSpring;
      uniform float uMotionScale;
      varying vec2 vUv;
      varying float vFadeIn;
      varying vec3 vWorld;
      uniform highp sampler2D uBlobHeight;
      uniform vec4 uBlobGrid;
      float marGround(vec2 xz) {
        return textureLod(uBlobHeight, ((xz - uBlobGrid.xy) * uBlobGrid.z + 0.5) / uBlobGrid.w, 0.0).r;
      }
      void main() {
        vUv = uv;
        // reduced motion: the scale spring becomes an alpha fade (matches the lit materials' dither)
        float bt = uTime - aAppear;
        bool reduced = uMotionScale < 0.999;
        vFadeIn = reduced ? smoothstep(0.0, ${(BLOOM_IN.ditherMs / 1000).toFixed(4)}, bt) : 1.0;
        float s = reduced ? 1.0 : marSpringIn(bt, uSpring.x, uSpring.y);
        // removed by an edit (TASK-211): fade the blob out with its prop
        if (marIsRemoved(aAppear)) {
          vFadeIn = marRemoveFade(aAppear, uTime, reduced);
          s = 1.0;
        }
        vec3 p = position * s;
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        float on = 0.0;
        float r = length(instanceMatrix[0].xyz);
        if (uBlobGrid.w > 0.0 && r > 0.0 && r < ${g(CS.drapeRadius[1])}) {
          vec4 o = modelMatrix * instanceMatrix[3];
          float g0 = marGround(o.xz);
          float g1 = marGround(wp.xz);
          on = (1.0 - smoothstep(${g(0.6 * CS.drape)}, ${g(CS.drape)}, abs(g0 + ${g(CS.lift)} - o.y)))
             * (1.0 - smoothstep(${g(CS.drapeRadius[0])}, ${g(CS.drapeRadius[1])}, r))
             * (1.0 - smoothstep(${g(CS.drapeSlope[0])}, ${g(CS.drapeSlope[1])}, abs(g1 - g0) / r));
          wp.y = mix(wp.y, g1 + ${g(CS.lift)}, on);
        }
        vWorld = wp.xyz;
        vec4 mv = viewMatrix * wp;
        // along the view ray: same pixels, a little nearer than the ground mesh
        mv.xyz *= 1.0 - ${g(CS.bias)} * on / max(length(mv.xyz), 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uShadowTint;
      uniform float uNight;
      uniform float uDebugMask;
      varying vec2 vUv;
      varying float vFadeIn;
      varying vec3 vWorld;
      ${MIST_GLSL}
      void main() {
        if (uDebugMask > 0.5) discard;
        float r = length(vUv);
        float a = (1.0 - smoothstep(${g(CS.fall[0])}, ${g(CS.fall[1])}, r)) * ${g(CS.strength)} * (1.0 - 0.5 * uNight) * vFadeIn;
        // the low weather mist (TASK-172) hides the contact shadow with the ground under it
        if (uMist.x > 0.0) a *= 1.0 - marMist(vWorld, cameraPosition);
        if (a < 0.01) discard;
        gl_FragColor = vec4(uShadowTint * 0.6, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return material;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/**
 * Build a blob InstancedMesh mirroring `mesh` (same count/matrices, shared aAppear);
 * `capacity` ≥ mesh.count allocates spare instances for edits (TASK-211).
 */
export function makeBlobs(
  mesh: THREE.InstancedMesh,
  radii: Float32Array,
  aAppear: THREE.InstancedBufferAttribute,
  capacity = mesh.count,
  /** z / x of the disc (PropDef `contact`). */
  squash = 1,
): THREE.InstancedMesh {
  const g = new THREE.InstancedBufferGeometry();
  const base = blobGeometry();
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('uv', base.attributes.uv);
  g.setIndex(base.index);
  g.setAttribute('aAppear', aAppear);
  const blobs = new THREE.InstancedMesh(g, blobMaterial(), Math.max(capacity, mesh.count));
  blobs.count = mesh.count;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _m);
    _m.decompose(_p, _q, _s);
    const r = radii[i] > 0 ? radii[i] + CS.pad : 0;
    _p.y += CS.lift;
    _m.compose(_p, _q, _s.set(r, 1, r * squash));
    blobs.setMatrixAt(i, _m);
  }
  blobs.instanceMatrix.needsUpdate = true;
  blobs.computeBoundingSphere();
  blobs.renderOrder = 5;
  blobs.frustumCulled = true;
  blobs.name = `${mesh.name}:blobs`;
  return blobs;
}

/**
 * Rewrite blob `k` for a prop at (x, y, z) with yaw `rotY` and blob radius `r` (0 = hidden),
 * as `makeBlobs` places it (TASK-211 edits). Adds an update range; the caller recomputes bounds.
 */
export function writeBlobMatrix(
  blobs: THREE.InstancedMesh,
  k: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  r: number,
  squash = 1,
): void {
  const rr = r > 0 ? r + CS.pad : 0;
  _p.set(x, y + CS.lift, z);
  _q.setFromAxisAngle(_up, rotY);
  _m.compose(_p, _q, _s.set(rr, 1, rr * squash));
  blobs.setMatrixAt(k, _m);
  blobs.instanceMatrix.addUpdateRange(k * 16, 16);
  blobs.instanceMatrix.needsUpdate = true;
}
const _up = new THREE.Vector3(0, 1, 0);
