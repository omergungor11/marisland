import * as THREE from 'three';
import type { WorldData } from '../../world/types.ts';
import { CHUNK_CELLS, Zone } from '../../world/types.ts';
import { TERRAIN_FACETS, TERRAIN_LOD } from '../../content/terrain.ts';
import { sampleSurface, type SurfaceSample } from '../../shared/terrain-sample.ts';

/**
 * Smooth chunk mesher (M14b D-030, TASK-371). Indexed grid over one 64 u chunk at a level's
 * stride (4 / 2 / 1 / 0.5 u), every vertex ON the clamped Catmull-Rom surface with its analytic
 * normal. Attributes (contract with the terrain material, TASK-372):
 *  - `position`, `normal`;
 *  - `aMorph` (vec4, fixed location `TERRAIN_MORPH_LOCATION`): x = Δy to the next-coarser level
 *    at this xz, yz = that level's normal (x, z; y = √(1 − x² − z²)), w = level index. Even
 *    vertices (shared with the coarser level) carry Δy = 0 and their own normal;
 * No colour / AO attributes: the material reads the albedo world texture (AO baked in, TASK-372).
 * Quad split (TASK-694, `quadSplits`): each quad takes the diagonal with the smaller height
 * difference (a wall-foot crease along (x1,z0)–(x0,z1) no longer stair-steps), but a fine quad
 * that straddles its parent quad's diagonal must follow that diagonal, and the parent's centre
 * vertex morphs to that diagonal's midpoint, so level k still nests in level k − 1: odd vertices
 * fully morphed lie exactly on the coarser level's triangles (no cracks, no pops). The choice
 * reads only world-space corner heights, so it is the same in every chunk and at every level.
 * Skirts: a row of vertices hanging `TERRAIN_LOD.skirt` u below each skirted edge (same normal /
 * morph as the edge, so they follow it) hides sub-pixel seams between neighbours.
 */
export interface ChunkGeometryStats {
  triangles: number;
  /** Lowest / highest vertex y (skirts included). */
  minY: number;
  maxY: number;
  /** Attribute + index bytes. */
  bytes: number;
}

/** `aMorph` vertex location (D-016): free in the terrain program (aSpin's slot elsewhere). */
export const TERRAIN_MORPH_LOCATION = 13;

/**
 * Per level (start, end) of the morph distance window, u: level k blends to k − 1 between them;
 * end = band × (1 − hysteresis) = where a chunk switches between the two levels. Level 0: never.
 */
export function morphBands(): [number, number][] {
  const L = TERRAIN_LOD;
  const out: [number, number][] = [[1e9, 2e9]];
  for (let k = 1; k < L.strides.length; k++) {
    const b = L.bands[k - 1];
    const inner = k < L.bands.length ? L.bands[k] : 0;
    const end = b * (1 - L.hysteresis);
    out.push([end - L.morph * (b - inner), end]);
  }
  return out;
}

/** CPU twin of the vertex-shader morph weight. */
export function morphWeight(level: number, dist: number): number {
  const [a, b] = morphBands()[level];
  return Math.min(1, Math.max(0, (dist - a) / (b - a)));
}

const f4 = (v: number): string => v.toFixed(4);

/** Height as the R16F height texture stores it (the shader's facet twin reads that texture). */
const half = (y: number): number => THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(y));

/**
 * Free quad split from its corner heights a (x0,z0), b (x1,z0), c (x0,z1), e (x1,z1): true = the
 * anti diagonal b–c, when |c − b| beats |e − a| by more than `TERRAIN_LOD.splitBias`.
 */
export function freeSplitAnti(a: number, b: number, c: number, e: number): boolean {
  return splitAnti(half(a), half(b), half(c), half(e));
}

/** `freeSplitAnti` on corner heights already rounded by `half`. */
const splitAnti = (a: number, b: number, c: number, e: number): boolean =>
  Math.abs(c - b) + TERRAIN_LOD.splitBias < Math.abs(e - a);

/**
 * Forced split of a fine quad at (lx, ly) ∈ {0, 1}² inside a parent quad split `parentAnti`: the
 * two fine quads on the parent's diagonal must follow it (null = free; the other two lie inside
 * one parent triangle, so either split nests).
 */
export function forcedSplit(parentAnti: boolean, lx: number, ly: number): boolean | null {
  return parentAnti !== (lx === ly) ? parentAnti : null;
}

/**
 * Splits of every level 0 … `level` of a chunk (1 = anti), coarse → fine, from the level's own
 * vertex heights `y` (side × side, stride 1 at `level`; coarser vertices are every 2^d-th one).
 * Runs inside frames (2 chunk builds per frame), so each height is rounded once, not per quad.
 */
export function quadSplits(y: ArrayLike<number>, side: number, level: number): Uint8Array[] {
  const m = side - 1;
  const hy = new Float32Array(side * side); // lossless: every half-float is a float32
  for (let v = 0; v < hy.length; v++) hy[v] = half(y[v]);
  const out: Uint8Array[] = [];
  for (let l = 0; l <= level; l++) {
    const step = 1 << (level - l);
    const ml = m / step;
    const s = new Uint8Array(ml * ml);
    const prev = out[l - 1];
    for (let qj = 0; qj < ml; qj++)
      for (let qi = 0; qi < ml; qi++) {
        const f = prev
          ? forcedSplit(prev[(qj >> 1) * (ml >> 1) + (qi >> 1)] === 1, qi & 1, qj & 1)
          : null;
        let anti = f;
        if (anti === null) {
          const v = qj * step * side + qi * step;
          anti = splitAnti(hy[v], hy[v + step], hy[v + step * side], hy[v + step * side + step]);
        }
        s[qj * ml + qi] = anti ? 1 : 0;
      }
    out.push(s);
  }
  return out;
}

const MORPH_PARS = /* glsl */ `
layout(location = ${TERRAIN_MORPH_LOCATION}) attribute vec4 aMorph;
uniform vec2 uMorphBand[${TERRAIN_LOD.strides.length}];
varying vec3 vMarSurf;
varying float vMarCoarse;
`;
const MORPH_NORMAL = /* glsl */ `
  // geomorph (TASK-371): odd vertices slide to the coarser level as the camera recedes
  vec2 marMb = uMorphBand[int(aMorph.w + 0.5)];
  float marMw = clamp((distance(position, cameraPosition) - marMb.x) / (marMb.y - marMb.x), 0.0, 1.0);
  objectNormal = mix(objectNormal, vec3(aMorph.y, sqrt(max(1.0 - dot(aMorph.yz, aMorph.yz), 0.0)), aMorph.z), marMw);
  // share of the coarsest (4 u) level in this vertex: level 0, or level 1 morphing toward it
  vMarCoarse = aMorph.w < 0.5 ? 1.0 : (aMorph.w < 1.5 ? marMw : 0.0);
`;
const MORPH_POSITION = /* glsl */ `
  transformed.y += aMorph.x * marMw;
  vMarSurf = transformed;
`;
const FACET_PARS = /* glsl */ `
varying vec3 vMarSurf;
varying float vMarCoarse;
uniform sampler2D uMarHeight;
uniform vec4 uMarHeightGrid;
`;
/**
 * Largest corner height range of a quad (per cell size) whose facets are all flatter than
 * `TERRAIN_FACETS.ny[1]` (facet weight 0): a triangle's two axis slopes are at most the range each.
 */
export function facetRange(): number {
  return Math.floor(1e4 * Math.sqrt((1 / TERRAIN_FACETS.ny[1] ** 2 - 1) / 2)) / 1e4;
}
// Flat normal of the 2 u grid triangle under the fragment (the mesh's split, `quadSplits`)
const FACET_NORMAL = /* glsl */ `
  if (vMarCoarse > 0.0) {
    // TASK-486: the 4 u far level lays steep walls back (more sun, lighter and greyer far cliffs:
    // the ladder's far drift); shade it with the 2 u grid's slope (height texture, central
    // difference over ${TERRAIN_FACETS.slopeSpan} u), which the finer levels follow. textureLod: no derivatives here
    vec2 marHu = ((vMarSurf.xz - uMarHeightGrid.xy) * uMarHeightGrid.z + 0.5) / uMarHeightGrid.w;
    vec2 marHo = vec2(${f4(TERRAIN_FACETS.slopeSpan / 2)} * uMarHeightGrid.z / uMarHeightGrid.w, 0.0);
    vec2 marHd = vec2(textureLod(uMarHeight, marHu + marHo.xy, 0.0).r - textureLod(uMarHeight, marHu - marHo.xy, 0.0).r,
                      textureLod(uMarHeight, marHu + marHo.yx, 0.0).r - textureLod(uMarHeight, marHu - marHo.yx, 0.0).r);
    vec3 marTn = normalize(vec3(-marHd.x, ${f4(TERRAIN_FACETS.slopeSpan)}, -marHd.y));
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(marTn, 0.0)).xyz), vMarCoarse));
  }
  {
    // uTerrainZone: declared by the terrain material (same program)
    vec2 marG = clamp((vMarSurf.xz - uMarHeightGrid.xy) * uMarHeightGrid.z, vec2(0.0), vec2(uMarHeightGrid.w - 1.001));
    ivec2 marC = ivec2(floor(marG));
    vec2 marF = marG - vec2(marC);
    float marHa = texelFetch(uMarHeight, marC, 0).r;
    float marHb = texelFetch(uMarHeight, marC + ivec2(1, 0), 0).r;
    float marHc = texelFetch(uMarHeight, marC + ivec2(0, 1), 0).r;
    float marHe = texelFetch(uMarHeight, marC + ivec2(1, 1), 0).r;
    // TASK-712: with its corners within facetRange() no split of this quad is steep enough for a
    // facet, so flat ground skips the four parent fetches (same pixels)
    float marHr = max(max(marHa, marHb), max(marHc, marHe)) - min(min(marHa, marHb), min(marHc, marHe));
    if (marHr * uMarHeightGrid.z > ${f4(facetRange())}) {
    // TASK-694: the mesh's split (quadSplits): the 4 u parent quad's free split, which the two
    // 2 u quads on its diagonal follow; the other two pick their own smaller height difference
    ivec2 marP = (marC / 2) * 2;
    float marP0 = texelFetch(uMarHeight, marP, 0).r;
    float marP1 = texelFetch(uMarHeight, marP + ivec2(2, 0), 0).r;
    float marP2 = texelFetch(uMarHeight, marP + ivec2(0, 2), 0).r;
    float marP3 = texelFetch(uMarHeight, marP + ivec2(2, 2), 0).r;
    bool marPa = abs(marP2 - marP1) + ${f4(TERRAIN_LOD.splitBias)} < abs(marP3 - marP0);
    ivec2 marL = marC - marP;
    bool marAnti = marPa != (marL.x == marL.y) ? marPa
                 : abs(marHc - marHb) + ${f4(TERRAIN_LOD.splitBias)} < abs(marHe - marHa);
    vec2 marD = marAnti
      ? (marF.x + marF.y <= 1.0 ? vec2(marHb - marHa, marHc - marHa) : vec2(marHe - marHc, marHe - marHb))
      : (marF.x >= marF.y ? vec2(marHb - marHa, marHe - marHb) : vec2(marHe - marHc, marHc - marHa));
    vec3 marFn = normalize(vec3(-marD.x, 1.0 / uMarHeightGrid.z, -marD.y));
    float marFw = 1.0 - smoothstep(${f4(TERRAIN_FACETS.ny[0])}, ${f4(TERRAIN_FACETS.ny[1])}, marFn.y);
    if (marFw > 0.0) {
      // relief gate: only tall walls facet (a low ridge stays smooth however steep it is)
      float marR0 = texelFetch(uMarHeight, clamp(marC - ivec2(2), ivec2(0), ivec2(int(uMarHeightGrid.w) - 1)), 0).r;
      float marR1 = texelFetch(uMarHeight, clamp(marC + ivec2(3), ivec2(0), ivec2(int(uMarHeightGrid.w) - 1)), 0).r;
      float marR2 = texelFetch(uMarHeight, clamp(marC + ivec2(3, -2), ivec2(0), ivec2(int(uMarHeightGrid.w) - 1)), 0).r;
      float marR3 = texelFetch(uMarHeight, clamp(marC + ivec2(-2, 3), ivec2(0), ivec2(int(uMarHeightGrid.w) - 1)), 0).r;
      float marRel = max(max(max(marR0, marR1), max(marR2, marR3)), max(max(marHa, marHb), max(marHc, marHe)))
                   - min(min(min(marR0, marR1), min(marR2, marR3)), min(min(marHa, marHb), min(marHc, marHe)));
      marFw *= smoothstep(${f4(TERRAIN_FACETS.relief[0])}, ${f4(TERRAIN_FACETS.relief[1])}, marRel) * ${f4(TERRAIN_FACETS.strength)};
      // rock / cliff / crater ground only (bilinear over the 4 corners: no blocky on / off)
      vec4 marZq = vec4(texelFetch(uTerrainZone, marC, 0).r, texelFetch(uTerrainZone, marC + ivec2(1, 0), 0).r,
                        texelFetch(uTerrainZone, marC + ivec2(0, 1), 0).r, texelFetch(uTerrainZone, marC + ivec2(1, 1), 0).r) * 255.0;
      vec4 marRk = step(abs(marZq - ${Zone.rock}.0), vec4(0.5)) + step(abs(marZq - ${Zone.cliff}.0), vec4(0.5))
                 + step(abs(marZq - ${Zone.crater}.0), vec4(0.5));
      marFw *= mix(mix(marRk.x, marRk.y, marF.x), mix(marRk.z, marRk.w, marF.x), marF.y);
    }
    if (marFw > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(marFn, 0.0)).xyz), marFw));
    }
  }
`;

function insertAfter(src: string, find: string, insert: string): string {
  const i = src.indexOf(find);
  if (i < 0) throw new Error(`terrain surface: chunk "${find}" not found`);
  return src.slice(0, i + find.length) + insert + src.slice(i + find.length);
}

/**
 * Chain the smooth-surface terms onto the terrain material's own `onBeforeCompile` (same program
 * key: the patch is constant, so the program count is unchanged):
 *  - geomorph (vertex): `aMorph` blend by camera distance, `uMorphBand` per level;
 *  - cliff facets (fragment, `TERRAIN_FACETS`): tall steep walls shade with the 2 u grid's flat
 *    triangle normals from the height texture (1 sampler, 4 texel fetches, on quads that can
 *    facet + 4 for the mesh split (TASK-694, TASK-712) + 4 for the relief gate).
 * Chunks / merges have identity model and instance matrices, so `position` is world space.
 */
export function addTerrainSurface(
  material: THREE.Material,
  height: THREE.Texture,
  h: { originX: number; originZ: number; cellSize: number; n: number },
): void {
  const base = material.onBeforeCompile;
  const uniforms = {
    uMorphBand: { value: morphBands().map(([a, b]) => new THREE.Vector2(a, b)) },
    uMarHeight: { value: height },
    uMarHeightGrid: { value: new THREE.Vector4(h.originX, h.originZ, 1 / h.cellSize, h.n) },
  };
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    let vs = shader.vertexShader;
    vs = insertAfter(vs, '#include <common>', MORPH_PARS);
    vs = insertAfter(vs, '#include <beginnormal_vertex>', MORPH_NORMAL);
    vs = insertAfter(vs, '#include <begin_vertex>', MORPH_POSITION);
    shader.vertexShader = vs;
    let fs = shader.fragmentShader;
    fs = insertAfter(fs, '#include <common>', FACET_PARS);
    fs = insertAfter(fs, '#include <normal_fragment_begin>', FACET_NORMAL);
    shader.fragmentShader = fs;
  };
}

const _s: SurfaceSample = { y: 0, dydx: 0, dydz: 0 };

export function buildChunkGeometry(
  world: WorldData,
  cx: number,
  cz: number,
  level: number,
  /** Skirt edges as bits: 1 = north (−z), 2 = south (+z), 4 = west (−x), 8 = east (+x). */
  skirtEdges = 15,
): { geometry: THREE.BufferGeometry; stats: ChunkGeometryStats } {
  const h = world.height;
  const s = TERRAIN_LOD.strides[level];
  const size = CHUNK_CELLS * h.cellSize;
  const m = Math.round(size / s);
  const side = m + 1;
  const x0 = h.originX + cx * size;
  const z0 = h.originZ + cz * size;
  const edges = [1, 2, 4, 8].filter((b) => skirtEdges & b);
  const nSurf = side * side;
  const nv = nSurf + edges.length * side;
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const mor = new Float32Array(nv * 4);
  const ys = new Float64Array(nSurf);

  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const v = j * side + i;
      const x = x0 + i * s;
      const z = z0 + j * s;
      sampleSurface(h, x, z, _s);
      const l = Math.hypot(_s.dydx, 1, _s.dydz);
      pos[v * 3] = x;
      pos[v * 3 + 1] = _s.y;
      pos[v * 3 + 2] = z;
      ys[v] = _s.y;
      nor[v * 3] = -_s.dydx / l;
      nor[v * 3 + 1] = 1 / l;
      nor[v * 3 + 2] = -_s.dydz / l;
    }

  const splits = quadSplits(ys, side, level);
  const split = splits[level];
  const parent = level > 0 ? splits[level - 1] : null;

  // geomorph targets: the coarser level's (nested) triangles at each odd vertex
  let maxDy = 0;
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const v = j * side + i;
      const o = v * 4;
      mor[o + 3] = level;
      let a = v;
      let b = v;
      if (level > 0 && (i & 1 || j & 1)) {
        const di = i & 1;
        const dj = j & 1;
        // centre of a parent quad: the parent's split diagonal (anti: (i+1, j−1)–(i−1, j+1))
        const anti = di && dj && parent![(j >> 1) * (m >> 1) + (i >> 1)] === 1;
        a = (j - dj) * side + (anti ? i + 1 : i - di);
        b = (j + dj) * side + (anti ? i - 1 : i + di);
      }
      if (a === v) {
        mor[o + 1] = nor[v * 3];
        mor[o + 2] = nor[v * 3 + 2];
        continue;
      }
      const dy = (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2 - pos[v * 3 + 1];
      mor[o] = dy;
      maxDy = Math.max(maxDy, Math.abs(dy));
      const nx = nor[a * 3] + nor[b * 3];
      const ny = nor[a * 3 + 1] + nor[b * 3 + 1];
      const nz = nor[a * 3 + 2] + nor[b * 3 + 2];
      const l = Math.hypot(nx, ny, nz);
      mor[o + 1] = nx / l;
      mor[o + 2] = nz / l;
    }

  const tris = m * m * 2 + edges.length * m * 2;
  const index = nv > 65535 ? new Uint32Array(tris * 3) : new Uint16Array(tris * 3);
  let t = 0;
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const a = j * side + i;
      const b = a + 1;
      const c = a + side;
      const e = c + 1;
      if (split[j * m + i]) {
        index[t++] = a;
        index[t++] = c;
        index[t++] = b;
        index[t++] = b;
        index[t++] = c;
        index[t++] = e;
      } else {
        index[t++] = a;
        index[t++] = c;
        index[t++] = e;
        index[t++] = a;
        index[t++] = e;
        index[t++] = b;
      }
    }

  // skirts: per edge a hanging copy of the edge row, triangles facing outward
  let base = nSurf;
  for (const bit of edges) {
    const at = (k: number): number =>
      bit === 1 ? k : bit === 2 ? m * side + k : bit === 4 ? k * side : k * side + m;
    for (let k = 0; k < side; k++) {
      const v = at(k);
      const sv = base + k;
      const y = pos[v * 3 + 1];
      let step = 0;
      if (k > 0) step = Math.abs(y - pos[at(k - 1) * 3 + 1]);
      if (k < m) step = Math.max(step, Math.abs(y - pos[at(k + 1) * 3 + 1]));
      pos[sv * 3] = pos[v * 3];
      pos[sv * 3 + 1] = y - TERRAIN_LOD.skirt - 0.5 * step;
      pos[sv * 3 + 2] = pos[v * 3 + 2];
      for (let q = 0; q < 3; q++) nor[sv * 3 + q] = nor[v * 3 + q];
      for (let q = 0; q < 4; q++) mor[sv * 4 + q] = mor[v * 4 + q];
    }
    // north / east face −z / +x with (t0, t1, b0); south / west with (t0, b0, t1)
    const flip = bit === 2 || bit === 4;
    for (let k = 0; k < m; k++) {
      const t0 = at(k);
      const t1 = at(k + 1);
      const b0 = base + k;
      const b1 = base + k + 1;
      if (flip) {
        index[t++] = t0;
        index[t++] = b0;
        index[t++] = t1;
        index[t++] = t1;
        index[t++] = b0;
        index[t++] = b1;
      } else {
        index[t++] = t0;
        index[t++] = t1;
        index[t++] = b0;
        index[t++] = t1;
        index[t++] = b1;
        index[t++] = b0;
      }
    }
    base += side;
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (let v = 0; v < nv; v++) {
    const y = pos[v * 3 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('aMorph', new THREE.BufferAttribute(mor, 4));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  // morphed vertices move by up to maxDy
  geometry.boundingSphere!.radius += maxDy;
  geometry.boundingBox!.expandByScalar(maxDy);
  return { geometry, stats: { triangles: tris, minY, maxY, bytes: geometryBytes(geometry) } };
}

export function geometryBytes(g: THREE.BufferGeometry): number {
  let b = g.index ? g.index.array.byteLength : 0;
  for (const a of Object.values(g.attributes)) b += (a as THREE.BufferAttribute).array.byteLength;
  return b;
}

/** One indexed geometry from several chunk geometries with the same attributes (island merge). */
export function mergeChunkGeometries(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const p of parts) {
    nv += p.getAttribute('position').count;
    ni += p.index!.count;
  }
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const out = new THREE.BufferGeometry();
  const names = parts.length ? Object.keys(parts[0].attributes) : ['position'];
  for (const name of names) {
    const size = parts[0].getAttribute(name).itemSize;
    const arr = new Float32Array(nv * size);
    let o = 0;
    for (const p of parts) {
      const src = p.getAttribute(name).array as Float32Array;
      arr.set(src, o);
      o += src.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    const src = p.index!.array;
    for (let k = 0; k < src.length; k++) index[io + k] = src[k] + vo;
    io += src.length;
    vo += p.getAttribute('position').count;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}
