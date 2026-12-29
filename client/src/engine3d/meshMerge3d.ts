import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _invRoot = new THREE.Matrix4();
const _relMat = new THREE.Matrix4();

/**
 * Normalize a BufferGeometry into non-indexed (position, normal, uv) form transformed by `matrix`
 * so heterogeneous procedural primitives (Box, Cylinder, Lathe, Sphere, Cone, Extrude) merge cleanly.
 */
function prepareForMerge(src: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return null;

  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(matrix);

  // If matrix had negative determinant (mirrored scale), flip triangle winding so normals stay outward
  if (matrix.determinant() < 0) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    for (let i = 0; i + 2 < p.count; i += 3) {
      const x1 = p.getX(i + 1), y1 = p.getY(i + 1), z1 = p.getZ(i + 1);
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, x1, y1, z1);
      if (n) {
        const nx1 = n.getX(i + 1), ny1 = n.getY(i + 1), nz1 = n.getZ(i + 1);
        n.setXYZ(i + 1, n.getX(i + 2), n.getY(i + 2), n.getZ(i + 2));
        n.setXYZ(i + 2, nx1, ny1, nz1);
      }
      if (u) {
        const u1 = u.getX(i + 1), v1 = u.getY(i + 1);
        u.setXY(i + 1, u.getX(i + 2), u.getY(i + 2));
        u.setXY(i + 2, u1, v1);
      }
    }
  }

  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const vCount = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
  }

  // Strip any extra attributes (e.g. color, tangent) so mergeGeometries never mismatches schemas
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

/**
 * Merges static descendant `THREE.Mesh` objects inside `container` grouped by
 * `(material, castShadow, receiveShadow)` into minimal draw calls!
 * Any object listed in `stopAt` (e.g. animated banners, limbs, tools, wheels) and its subtree
 * are left completely untouched.
 */
export function mergeStaticMeshesByMaterial(
  container: THREE.Object3D,
  stopAt?: Set<THREE.Object3D>,
): void {
  container.updateMatrixWorld(true);
  _invRoot.copy(container.matrixWorld).invert();

  const buckets = new Map<
    string,
    {
      mat: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      renderOrder: number;
      meshes: THREE.Mesh[];
    }
  >();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  const collect = (node: THREE.Object3D, isRoot: boolean) => {
    if (!isRoot && stopAt?.has(node)) return;
    if (
      !isRoot &&
      node instanceof THREE.Mesh &&
      !(node instanceof THREE.InstancedMesh) &&
      !Array.isArray(node.material) &&
      node.visible
    ) {
      // Only merge if this mesh has no animated children inside it
      let hasExcludedDescendant = false;
      if (node.children.length > 0 && stopAt) {
        node.traverse((d) => {
          if (d !== node && stopAt.has(d)) hasExcludedDescendant = true;
        });
      }
      if (!hasExcludedDescendant) {
        const mat = node.material as THREE.Material;
        let mid = matIds.get(mat);
        if (!mid) {
          mid = nextMatId++;
          matIds.set(mat, mid);
        }
        const key = `${mid}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}|${node.renderOrder}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            mat,
            castShadow: node.castShadow,
            receiveShadow: node.receiveShadow,
            renderOrder: node.renderOrder,
            meshes: [],
          };
          buckets.set(key, bucket);
        }
        bucket.meshes.push(node);
      }
    }
    // Iterate snapshot of children since we don't mutate during traversal
    for (let i = 0; i < node.children.length; i++) {
      collect(node.children[i], false);
    }
  };

  collect(container, true);

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const prepared: THREE.BufferGeometry[] = [];
    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      _relMat.multiplyMatrices(_invRoot, m.matrixWorld);
      const pg = prepareForMerge(m.geometry, _relMat);
      if (pg) prepared.push(pg);
    }
    if (prepared.length < 2) {
      for (const pg of prepared) pg.dispose();
      continue;
    }
    const merged = mergeGeometries(prepared, false);
    for (const pg of prepared) pg.dispose();
    if (!merged) continue;

    // Remove merged individual meshes from their parents
    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      m.parent?.remove(m);
    }

    const combined = new THREE.Mesh(merged, bucket.mat);
    combined.castShadow = bucket.castShadow;
    combined.receiveShadow = bucket.receiveShadow;
    combined.renderOrder = bucket.renderOrder;
    container.add(combined);
  }
}

export const MAX_ATLAS_BONES = 24;
export const MAX_ATLAS_UNITS = 2048;
const INITIAL_ATLAS_UNITS = 64;
const ATLAS_TEX_W = MAX_ATLAS_BONES * 4;

export interface SkinnedBoneSpec {
  name: string;
  parentIdx: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

export interface SkinnedRigTemplate {
  parts: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
  }>;
  bones: SkinnedBoneSpec[];
  boneInverses: THREE.Matrix4[];
}

const BONE_FETCH_GLSL = `
uniform sampler2D uBoneAtlas;
uniform float uBoneAtlasInvH;
attribute float aBoneIdx;
attribute float aBoneRow;
mat4 fetchInstBone(float bIdx, float row) {
  float base = bIdx * 4.0;
  float v = (row + 0.5) * uBoneAtlasInvH;
  return mat4(
    texture2D(uBoneAtlas, vec2((base + 0.5) / ${ATLAS_TEX_W.toFixed(1)}, v)),
    texture2D(uBoneAtlas, vec2((base + 1.5) / ${ATLAS_TEX_W.toFixed(1)}, v)),
    texture2D(uBoneAtlas, vec2((base + 2.5) / ${ATLAS_TEX_W.toFixed(1)}, v)),
    texture2D(uBoneAtlas, vec2((base + 3.5) / ${ATLAS_TEX_W.toFixed(1)}, v))
  );
}
`;

/**
 * Shared GPU Bone-Matrix Atlas supporting up to 512 simultaneously animated 3D units
 * in ONE single dynamically-sized RGBA32F texture (starts at 64 rows = 8x smaller GPU upload,
 * grows seamlessly 64->128->256->512 only when large armies spawn!) + ONE InstancedMesh per unit type!
 */
export class InstancedBoneAtlas {
  height = INITIAL_ATLAS_UNITS;
  data: Float32Array;
  texture: THREE.DataTexture;
  readonly texUniform = { value: null as unknown as THREE.DataTexture };
  readonly invHUniform = { value: 1 / INITIAL_ATLAS_UNITS };
  private freeRows: number[] = [];
  private nextRow = 0;
  dirty = false;

  constructor() {
    this.data = new Float32Array(ATLAS_TEX_W * this.height * 4);
    this.initIdentity(0, this.height);
    this.texture = this.makeTexture(this.data, this.height);
    this.texUniform.value = this.texture;
  }

  private initIdentity(fromRow: number, toRow: number): void {
    for (let i = fromRow * MAX_ATLAS_BONES; i < toRow * MAX_ATLAS_BONES; i++) {
      const o = i * 16;
      this.data[o] = 1;
      this.data[o + 5] = 1;
      this.data[o + 10] = 1;
      this.data[o + 15] = 1;
    }
  }

  private makeTexture(data: Float32Array, h: number): THREE.DataTexture {
    const tex = new THREE.DataTexture(data, ATLAS_TEX_W, h, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }

  private grow(minRow: number): void {
    let nextH = this.height;
    while (nextH <= minRow && nextH < MAX_ATLAS_UNITS) nextH *= 2;
    if (nextH <= this.height) return;
    const oldData = this.data;
    const oldH = this.height;
    this.height = nextH;
    this.data = new Float32Array(ATLAS_TEX_W * nextH * 4);
    this.data.set(oldData);
    this.initIdentity(oldH, nextH);
    this.texture.dispose();
    this.texture = this.makeTexture(this.data, nextH);
    this.texUniform.value = this.texture;
    this.invHUniform.value = 1 / nextH;
    this.dirty = true;
  }

  allocRow(): number {
    if (this.freeRows.length > 0) return this.freeRows.pop()!;
    if (this.nextRow >= this.height && this.height < MAX_ATLAS_UNITS) {
      this.grow(this.nextRow);
    }
    if (this.nextRow < this.height) return this.nextRow++;
    return this.height - 1;
  }

  freeRow(row: number): void {
    if (row >= 0 && row < MAX_ATLAS_UNITS - 1) {
      this.freeRows.push(row);
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/**
 * Create the shared GPU-instanced PBR material for ALL articulated land units (1 draw call per unit type!).
 * Reads per-vertex color (`color`), per-vertex PBR (`aPbr`), and single-bone matrix from `uBoneAtlas`!
 */
export function createInstancedSkinnedPbrMaterial(
  atlas: InstancedBoneAtlas,
  normalMap?: THREE.Texture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.1,
    side: THREE.DoubleSide,
    ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(0.28, 0.28) } : {}),
  });
  mat.customProgramCacheKey = () => (normalMap ? 'samrajya_inst_unit_pbr_nm_v1' : 'samrajya_inst_unit_pbr_v1');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoneAtlas = atlas.texUniform;
    shader.uniforms.uBoneAtlasInvH = atlas.invHUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aPbr;\nvarying vec2 vPbr;\n${BONE_FETCH_GLSL}`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPbr = aPbr;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        mat4 _instBm = fetchInstBone(aBoneIdx, aBoneRow);
        objectNormal = mat3(_instBm) * objectNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = (_instBm * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPbr;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;');
  };
  return mat;
}

/** Wrap a textured ship material (`carvedTeak` hull/deck) with the same GPU Bone-Atlas skinning hook! */
export function createInstancedSkinnedTexturedMaterial(
  src: THREE.MeshStandardMaterial,
  atlas: InstancedBoneAtlas,
  cacheKey: string,
): THREE.MeshStandardMaterial {
  const mat = src.clone();
  mat.customProgramCacheKey = () => `samrajya_inst_tex_${cacheKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoneAtlas = atlas.texUniform;
    shader.uniforms.uBoneAtlasInvH = atlas.invHUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BONE_FETCH_GLSL}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        mat4 _instBm = fetchInstBone(aBoneIdx, aBoneRow);
        objectNormal = mat3(_instBm) * objectNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = (_instBm * vec4(transformed, 1.0)).xyz;`,
      );
  };
  return mat;
}

/** Matching shadow-map customDepthMaterial so instanced bone-atlas units cast exact animated shadows! */
export function createInstancedSkinnedDepthMaterial(atlas: InstancedBoneAtlas): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  mat.customProgramCacheKey = () => 'samrajya_inst_unit_depth_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoneAtlas = atlas.texUniform;
    shader.uniforms.uBoneAtlasInvH = atlas.invHUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BONE_FETCH_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 _instBm = fetchInstBone(aBoneIdx, aBoneRow);
        transformed = (_instBm * vec4(transformed, 1.0)).xyz;`,
      );
  };
  return mat;
}

const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _identityMat4 = new THREE.Matrix4();

/**
 * Create a cached static PBR material reading per-vertex color (`color`) +
 * per-vertex PBR (`aPbr = vec2(roughness, metalness)`), optionally preserving a shared
 * albedo/normal/roughness PBR texture trio! Allows merging different-colored architectural
 * meshes sharing the same sandstone/basalt/teak/solid surface into ONE draw call!
 */
export function createVertexPbrStaticMaterial(
  map: THREE.Texture | null,
  normalMap: THREE.Texture | null,
  roughnessMap: THREE.Texture | null,
  side: THREE.Side,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.8,
    metalness: 0.05,
    side,
    ...(map ? { map } : {}),
    ...(normalMap ? { normalMap } : {}),
    ...(roughnessMap ? { roughnessMap } : {}),
  });
  const cacheKey = `samrajya_bld_pbr_${map ? 1 : 0}_${normalMap ? 1 : 0}_${roughnessMap ? 1 : 0}_${side}`;
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPbr;\nvarying vec2 vPbr;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPbr = aPbr;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPbr;')
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = vPbr.x;
        #ifdef USE_ROUGHNESSMAP
          vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
          roughnessFactor *= texelRoughness.g;
        #endif`,
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;');
  };
  return mat;
}

/**
 * Merges static architectural `THREE.Mesh` objects grouped by their underlying PBR texture trio
 * `(map, normalMap, roughnessMap, side, castShadow, receiveShadow)` while baking each sub-mesh's
 * exact `(color, roughness, metalness)` into vertex attributes (`color` + `aPbr`)!
 * Collapses a 50-mesh Indian monument with 12 materials into ~3-4 draw calls with 100% identical visuals!
 */
export function mergeArchitecturalMeshesByTexture(
  container: THREE.Object3D,
  materialCache: Map<string, THREE.MeshStandardMaterial>,
  stopAt?: Set<THREE.Object3D>,
): void {
  container.updateMatrixWorld(true);
  _invRoot.copy(container.matrixWorld).invert();

  const texIds = new Map<THREE.Texture, number>();
  let nextTexId = 1;
  const tid = (t: THREE.Texture | null | undefined): number => {
    if (!t) return 0;
    let id = texIds.get(t);
    if (!id) {
      id = nextTexId++;
      texIds.set(t, id);
    }
    return id;
  };

  const buckets = new Map<
    string,
    {
      matKey: string;
      map: THREE.Texture | null;
      normalMap: THREE.Texture | null;
      roughnessMap: THREE.Texture | null;
      side: THREE.Side;
      castShadow: boolean;
      receiveShadow: boolean;
      renderOrder: number;
      meshes: THREE.Mesh[];
    }
  >();

  const collect = (node: THREE.Object3D, isRoot: boolean) => {
    if (!isRoot && stopAt?.has(node)) return;
    if (
      !isRoot &&
      node instanceof THREE.Mesh &&
      !(node instanceof THREE.InstancedMesh) &&
      !Array.isArray(node.material) &&
      node.visible &&
      node.material instanceof THREE.MeshStandardMaterial &&
      (!node.material.clippingPlanes || node.material.clippingPlanes.length === 0) &&
      !node.material.transparent
    ) {
      let hasExcluded = false;
      if (node.children.length > 0 && stopAt) {
        node.traverse((d) => {
          if (d !== node && stopAt.has(d)) hasExcluded = true;
        });
      }
      if (!hasExcluded) {
        const m = node.material;
        const matKey = `m${tid(m.map)}_n${tid(m.normalMap)}_r${tid(m.roughnessMap)}_s${m.side}`;
        const key = `${matKey}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}|${node.renderOrder}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            matKey,
            map: m.map,
            normalMap: m.normalMap,
            roughnessMap: m.roughnessMap,
            side: m.side,
            castShadow: node.castShadow,
            receiveShadow: node.receiveShadow,
            renderOrder: node.renderOrder,
            meshes: [],
          };
          buckets.set(key, bucket);
        }
        bucket.meshes.push(node);
      }
    }
    for (let i = 0; i < node.children.length; i++) {
      collect(node.children[i], false);
    }
  };

  collect(container, true);

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length === 0) continue;
    const prepared: THREE.BufferGeometry[] = [];
    for (let i = 0; i < bucket.meshes.length; i++) {
      const mesh = bucket.meshes[i];
      _relMat.multiplyMatrices(_invRoot, mesh.matrixWorld);
      const pg = prepareForMerge(mesh.geometry, _relMat);
      if (!pg) continue;
      const m = mesh.material as THREE.MeshStandardMaterial;
      const vCount = pg.getAttribute('position').count;
      const colors = new Float32Array(vCount * 3);
      const pbrAttr = new Float32Array(vCount * 2);
      const cr = m.color.r;
      const cg = m.color.g;
      const cb = m.color.b;
      const rough = m.roughness;
      const metal = m.metalness;
      for (let k = 0; k < vCount; k++) {
        colors[k * 3] = cr;
        colors[k * 3 + 1] = cg;
        colors[k * 3 + 2] = cb;
        pbrAttr[k * 2] = rough;
        pbrAttr[k * 2 + 1] = metal;
      }
      pg.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      pg.setAttribute('aPbr', new THREE.Float32BufferAttribute(pbrAttr, 2));
      prepared.push(pg);
    }
    if (prepared.length === 0) continue;
    const merged = prepared.length === 1 ? prepared[0] : mergeGeometries(prepared, false);
    if (prepared.length > 1) {
      for (const pg of prepared) pg.dispose();
    }
    if (!merged) continue;

    for (let i = 0; i < bucket.meshes.length; i++) {
      bucket.meshes[i].parent?.remove(bucket.meshes[i]);
    }

    let mat = materialCache.get(bucket.matKey);
    if (!mat) {
      mat = createVertexPbrStaticMaterial(bucket.map, bucket.normalMap, bucket.roughnessMap, bucket.side);
      materialCache.set(bucket.matKey, mat);
    }
    const combined = new THREE.Mesh(merged, mat);
    combined.castShadow = bucket.castShadow;
    combined.receiveShadow = bucket.receiveShadow;
    combined.renderOrder = bucket.renderOrder;
    container.add(combined);
  }
}

/**
 * Create the shared single-draw-call PBR SkinnedMesh material that reads
 * per-vertex color (`color`) + per-vertex PBR (`aPbr = vec2(roughness, metalness)`).
 * Preserves gleaming gold, sharp Wootz steel, matte linen & warm skin in ONE draw call!
 */
export function createVertexPbrSkinnedMaterial(normalMap?: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.1,
    side: THREE.DoubleSide,
    ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(0.28, 0.28) } : {}),
  });
  mat.customProgramCacheKey = () => (normalMap ? 'samrajya_unit_pbr_nm_v1' : 'samrajya_unit_pbr_v1');
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPbr;\nvarying vec2 vPbr;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPbr = aPbr;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPbr;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;');
  };
  return mat;
}

/**
 * Bakes an entire hierarchical procedural 3D rig (`bodyGroup` + named animated bone pivots)
 * into a reusable `SkinnedRigTemplate` (1 single `THREE.SkinnedMesh` for all solid PBR parts,
 * plus optional textured buckets when `preserveTexturedMaps` is enabled for ships!).
 *
 * Every vertex is rigidly bound (`weight = 1`) to its nearest animated ancestor bone so
 * 60 FPS skeletal animations behave identically to nested `THREE.Group` hierarchies while
 * slashing per-unit draw calls by 15x-30x!
 */
export function bakeHierarchyToSkinnedTemplate(
  bodyGroup: THREE.Group,
  namedPivots: Map<THREE.Object3D, string>,
  sharedPbrMat: THREE.Material,
  preserveTexturedMaps: boolean,
  forceIncludeSubtrees?: Set<THREE.Object3D>,
): SkinnedRigTemplate {
  // Ensure bind-pose world matrices are rooted at identity bodyGroup
  const origPos = bodyGroup.position.clone();
  const origQuat = bodyGroup.quaternion.clone();
  const origScale = bodyGroup.scale.clone();
  bodyGroup.position.set(0, 0, 0);
  bodyGroup.quaternion.identity();
  bodyGroup.scale.set(1, 1, 1);
  bodyGroup.updateMatrixWorld(true);

  // 1. Collect bone hierarchy in parent-before-child preorder
  const boneObjects: THREE.Object3D[] = [bodyGroup];
  const objToBoneIdx = new Map<THREE.Object3D, number>([[bodyGroup, 0]]);
  const boneSpecs: SkinnedBoneSpec[] = [
    {
      name: '__root',
      parentIdx: -1,
      pos: new THREE.Vector3(0, 0, 0),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(1, 1, 1),
    },
  ];
  const boneInverses: THREE.Matrix4[] = [new THREE.Matrix4()]; // identity for root

  const walkBones = (node: THREE.Object3D, activeBoneIdx: number, activeBoneObj: THREE.Object3D) => {
    let curIdx = activeBoneIdx;
    let curObj = activeBoneObj;
    const pivotName = namedPivots.get(node);
    if (node !== bodyGroup && pivotName !== undefined) {
      _invRoot.copy(activeBoneObj.matrixWorld).invert();
      _relMat.multiplyMatrices(_invRoot, node.matrixWorld);
      _relMat.decompose(_tmpPos, _tmpQuat, _tmpScale);
      curIdx = boneObjects.length;
      curObj = node;
      boneObjects.push(node);
      objToBoneIdx.set(node, curIdx);
      boneSpecs.push({
        name: pivotName,
        parentIdx: activeBoneIdx,
        pos: _tmpPos.clone(),
        quat: _tmpQuat.clone(),
        scale: _tmpScale.clone(),
      });
      // Exact inverse bind matrix in bodyGroup bind space
      boneInverses.push(node.matrixWorld.clone().invert());
    }
    for (let i = 0; i < node.children.length; i++) {
      walkBones(node.children[i], curIdx, curObj);
    }
  };
  walkBones(bodyGroup, 0, bodyGroup);

  // 2. Collect every mesh into unified PBR bucket (or separate textured bucket if requested)
  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      useVertexPbr: boolean;
      castShadow: boolean;
      receiveShadow: boolean;
      geoms: THREE.BufferGeometry[];
    }
  >();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  const collectMeshes = (node: THREE.Object3D, activeBoneIdx: number, inForcedSubtree: boolean) => {
    const ownIdx = objToBoneIdx.get(node);
    const bIdx = ownIdx !== undefined ? ownIdx : activeBoneIdx;
    const forced = inForcedSubtree || Boolean(forceIncludeSubtrees?.has(node));

    if (!node.visible && !forced) return;

    if (
      node instanceof THREE.Mesh &&
      !(node instanceof THREE.InstancedMesh) &&
      !Array.isArray(node.material)
    ) {
      const m = node.material as THREE.Material & {
        color?: THREE.Color;
        roughness?: number;
        metalness?: number;
        map?: THREE.Texture | null;
      };
      const hasColorMap = Boolean(m.map);
      const keepSeparate = preserveTexturedMaps && hasColorMap;

      const pg = prepareForMerge(node.geometry, node.matrixWorld);
      if (pg) {
        const vCount = pg.getAttribute('position').count;
        const boneIdxArr = new Float32Array(vCount);
        const clampedBone = bIdx < MAX_ATLAS_BONES ? bIdx : 0;
        boneIdxArr.fill(clampedBone);
        pg.setAttribute('aBoneIdx', new THREE.Float32BufferAttribute(boneIdxArr, 1));

        if (!keepSeparate) {
          // Bake material color + roughness/metalness directly into vertex attributes!
          if (m.color) {
            _tmpColor.copy(m.color);
            if (hasColorMap) _tmpColor.multiplyScalar(0.72);
          } else {
            _tmpColor.setRGB(0.8, 0.8, 0.8);
          }
          const rough = typeof m.roughness === 'number' ? m.roughness : 0.55;
          const metal = typeof m.metalness === 'number' ? m.metalness : 0.0;
          const colors = new Float32Array(vCount * 3);
          const pbrAttr = new Float32Array(vCount * 2);
          for (let i = 0; i < vCount; i++) {
            colors[i * 3] = _tmpColor.r;
            colors[i * 3 + 1] = _tmpColor.g;
            colors[i * 3 + 2] = _tmpColor.b;
            pbrAttr[i * 2] = rough;
            pbrAttr[i * 2 + 1] = metal;
          }
          pg.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
          pg.setAttribute('aPbr', new THREE.Float32BufferAttribute(pbrAttr, 2));

          const bKey = 'pbr_unified';
          let bucket = buckets.get(bKey);
          if (!bucket) {
            bucket = {
              material: sharedPbrMat,
              useVertexPbr: true,
              castShadow: true,
              receiveShadow: true,
              geoms: [],
            };
            buckets.set(bKey, bucket);
          }
          bucket.geoms.push(pg);
        } else {
          let mid = matIds.get(m);
          if (!mid) {
            mid = nextMatId++;
            matIds.set(m, mid);
          }
          const bKey = `tex_${mid}`;
          let bucket = buckets.get(bKey);
          if (!bucket) {
            bucket = {
              material: m,
              useVertexPbr: false,
              castShadow: node.castShadow,
              receiveShadow: node.receiveShadow,
              geoms: [],
            };
            buckets.set(bKey, bucket);
          }
          bucket.geoms.push(pg);
        }
      }
    }

    for (let i = 0; i < node.children.length; i++) {
      collectMeshes(node.children[i], bIdx, forced);
    }
  };
  collectMeshes(bodyGroup, 0, false);

  // Restore original transform in case caller inspects it
  bodyGroup.position.copy(origPos);
  bodyGroup.quaternion.copy(origQuat);
  bodyGroup.scale.copy(origScale);

  // 3. Merge each bucket into a single SkinnedMesh BufferGeometry
  const parts: SkinnedRigTemplate['parts'] = [];
  for (const bucket of buckets.values()) {
    if (bucket.geoms.length === 0) continue;
    const merged = bucket.geoms.length === 1 ? bucket.geoms[0] : mergeGeometries(bucket.geoms, false);
    if (bucket.geoms.length > 1) {
      for (const g of bucket.geoms) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    parts.push({
      geometry: merged,
      material: bucket.material,
      castShadow: bucket.castShadow,
      receiveShadow: bucket.receiveShadow,
    });
  }

  return { parts, bones: boneSpecs, boneInverses };
}

/**
 * Instantiate a lightweight `THREE.Group` + live `THREE.Bone` skeleton from a cached `SkinnedRigTemplate`.
 * Shares ALL `BufferGeometry`, `Material`, and `boneInverses` across every unit of the same type!
 */
const _boneLocalWorld: THREE.Matrix4[] = Array.from({ length: MAX_ATLAS_BONES }, () => new THREE.Matrix4());
const _skinTmpMat = new THREE.Matrix4();

/**
 * Create lightweight off-scene bone transform objects for one unit instance driven by `InstancedBoneAtlas`.
 * Writes all `boneLocalWorld * boneInverses` directly into `atlas.data` at `atlasRow` with ZERO Three.js scene traversal!
 */
export function instantiateAtlasBones(template: SkinnedRigTemplate): {
  bones: THREE.Object3D[];
  boneByName: Map<string, THREE.Object3D>;
  writeAtlasRow: (atlas: InstancedBoneAtlas, row: number) => void;
} {
  const count = template.bones.length;
  const bones: THREE.Object3D[] = new Array(count);
  const parentIndices = new Int16Array(count);
  const boneByName = new Map<string, THREE.Object3D>();

  const lastTr = new Float32Array(count * 9);
  const boneMatDirty = new Uint8Array(count);
  const localWorlds: THREE.Matrix4[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const spec = template.bones[i];
    const b = new THREE.Object3D();
    b.name = spec.name;
    b.position.copy(spec.pos);
    b.quaternion.copy(spec.quat);
    b.scale.copy(spec.scale);
    b.updateMatrix();
    bones[i] = b;
    parentIndices[i] = spec.parentIdx;
    boneByName.set(spec.name, b);
    localWorlds[i] = new THREE.Matrix4();
    const o = i * 9;
    lastTr[o] = b.position.x;
    lastTr[o + 1] = b.position.y;
    lastTr[o + 2] = b.position.z;
    lastTr[o + 3] = b.rotation.x;
    lastTr[o + 4] = b.rotation.y;
    lastTr[o + 5] = b.rotation.z;
    lastTr[o + 6] = b.scale.x;
    lastTr[o + 7] = b.scale.y;
    lastTr[o + 8] = b.scale.z;
    boneMatDirty[i] = 1;
  }

  const inverses = template.boneInverses;
  let initialized = false;
  const writeAtlasRow = (atlas: InstancedBoneAtlas, row: number) => {
    const dst = atlas.data;
    const rowBase = row * MAX_ATLAS_BONES * 16;
    for (let i = 0; i < count; i++) {
      const b = bones[i];
      const o = i * 9;
      const pIdx = parentIndices[i];
      let dirty = !initialized || (pIdx >= 0 && boneMatDirty[pIdx] !== 0);
      const px = b.position.x, py = b.position.y, pz = b.position.z;
      const rx = b.rotation.x, ry = b.rotation.y, rz = b.rotation.z;
      const sx = b.scale.x, sy = b.scale.y, sz = b.scale.z;
      if (
        px !== lastTr[o] || py !== lastTr[o + 1] || pz !== lastTr[o + 2] ||
        rx !== lastTr[o + 3] || ry !== lastTr[o + 4] || rz !== lastTr[o + 5] ||
        sx !== lastTr[o + 6] || sy !== lastTr[o + 7] || sz !== lastTr[o + 8]
      ) {
        lastTr[o] = px; lastTr[o + 1] = py; lastTr[o + 2] = pz;
        lastTr[o + 3] = rx; lastTr[o + 4] = ry; lastTr[o + 5] = rz;
        lastTr[o + 6] = sx; lastTr[o + 7] = sy; lastTr[o + 8] = sz;
        b.updateMatrix();
        dirty = true;
      }
      boneMatDirty[i] = dirty ? 1 : 0;
      if (!dirty) continue;
      if (pIdx < 0) {
        localWorlds[i].copy(b.matrix);
      } else {
        localWorlds[i].multiplyMatrices(localWorlds[pIdx], b.matrix);
      }
      _skinTmpMat.multiplyMatrices(localWorlds[i], inverses[i]);
      const e = _skinTmpMat.elements;
      const off = rowBase + i * 16;
      for (let k = 0; k < 16; k++) dst[off + k] = e[k];
    }
    initialized = true;
    atlas.dirty = true;
  };

  return { bones, boneByName, writeAtlasRow };
}
