import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNITS, type MapGrid, type ProjectileState, type TerrainType, type UnitTypeId, type VisualEffect } from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

const MAX_POOL_PARTICLES = 180;
const MAX_CORPSES_PER_POOL = 200;
const MAX_BLOOD_POOLS = 200;
const MAX_PROJ_POOL = 360;
const MAX_FX_POOL = 180;
const MAX_SLASH_ARCS = 32;

const PARTICLE_VERT_GLSL = `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = clamp(aSize * (620.0 / max(1.0, -mvPos.z)), 2.0, 96.0);
}
`;

const PARTICLE_FRAG_GLSL = `
precision mediump float;
uniform sampler2D uSpriteTex;
varying vec3 vColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.005) discard;
  vec4 tex = texture2D(uSpriteTex, gl_PointCoord);
  float a = tex.a * vAlpha;
  if (a <= 0.005) discard;
  gl_FragColor = vec4(vColor * tex.rgb, a);
}
`;

interface ParticleSlot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  growRate: number;
  r: number;
  g: number;
  b: number;
  baseAlpha: number;
  age: number;
  life: number;
  additive: boolean;
}

interface PooledFlashHalo {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  baseScale: number;
  active: boolean;
}

interface SlashArcState {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotZ: number;
  startRoll: number;
  spinDir: number;
  r: number;
  g: number;
  b: number;
  age: number;
  life: number;
}

interface Bird3D {
  x: number;
  z: number;
  vx: number;
  vz: number;
  alt: number;
  phase: number;
}

interface InstancedAlphaPool {
  mesh: THREE.InstancedMesh;
  alphaAttr: THREE.InstancedBufferAttribute;
  maxCount: number;
  count: number;
}

type CorpseKind = 'humanoid' | 'cavalry' | 'elephant' | 'siege' | 'ship';

const _tmpDummy = new THREE.Object3D();
const _tmpPivot = new THREE.Object3D();
const _tmpMatA = new THREE.Matrix4();
const _tmpMatB = new THREE.Matrix4();
const _tmpCol = new THREE.Color();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpPos = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();

function prepareCorpsePart(
  src: THREE.BufferGeometry,
  pos: [number, number, number],
  rot: [number, number, number],
  scale: [number, number, number],
  hexColor: string,
  teamMask: number,
): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  _tmpDummy.position.set(pos[0], pos[1], pos[2]);
  _tmpDummy.rotation.set(rot[0], rot[1], rot[2]);
  _tmpDummy.scale.set(scale[0], scale[1], scale[2]);
  _tmpDummy.updateMatrix();
  g.applyMatrix4(_tmpDummy.matrix);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const vCount = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  _tmpCol.set(hexColor);
  const cols = new Float32Array(vCount * 3);
  const mask = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    cols[i * 3] = _tmpCol.r;
    cols[i * 3 + 1] = _tmpCol.g;
    cols[i * 3 + 2] = _tmpCol.b;
    mask[i] = teamMask;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('aTeamMask', new THREE.Float32BufferAttribute(mask, 1));
  return g;
}

/**
 * AAA Fully GPU-Instanced 3D VFX, Projectiles, Articulated Death Animations & Tasteful Blood Engine!
 * - ZERO per-death, per-projectile, per-explosion, or per-slash THREE.Mesh / Material allocations!
 * - 100% GPU InstancedMesh pooling across ALL 5 articulated corpse types (humanoid, cavalry, elephant,
 *   siege, sinking ship), ground blood decals, parabolic projectiles, shockwaves/explosions/craters,
 *   3D steel slash arcs, particles (2 GPU Points clouds), and soaring birds!
 * - Collapses 1,000+ extreme-battle draw calls down to ~10 draw calls with identical articulated visuals!
 */
export class Vfx3DManager {
  readonly group = new THREE.Group();
  private particles: ParticleSlot[] = [];
  private flashPool: PooledFlashHalo[] = [];
  private slashArcs: SlashArcState[] = [];
  private birds: Bird3D[] = [];
  private birdsReady = false;
  private birdWingGeom: THREE.BoxGeometry | null = null;
  private birdMat: THREE.MeshStandardMaterial | null = null;
  private birdPool: THREE.InstancedMesh | null = null;
  private birdDummy = new THREE.Object3D();

  // 2 GPU-Batched Points particle clouds (Normal + Additive) -> 2 draw calls & ZERO GC!
  private normPosArr = new Float32Array(MAX_POOL_PARTICLES * 3);
  private normSizeArr = new Float32Array(MAX_POOL_PARTICLES);
  private normColArr = new Float32Array(MAX_POOL_PARTICLES * 3);
  private normAlphaArr = new Float32Array(MAX_POOL_PARTICLES);
  private normGeom: THREE.BufferGeometry;
  private normMat: THREE.ShaderMaterial;
  private normPoints: THREE.Points;

  private addPosArr = new Float32Array(MAX_POOL_PARTICLES * 3);
  private addSizeArr = new Float32Array(MAX_POOL_PARTICLES);
  private addColArr = new Float32Array(MAX_POOL_PARTICLES * 3);
  private addAlphaArr = new Float32Array(MAX_POOL_PARTICLES);
  private addGeom: THREE.BufferGeometry;
  private addMat: THREE.ShaderMaterial;
  private addPoints: THREE.Points;

  private readonly tmpColor = new THREE.Color();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMat = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();

  // Shared GPU InstancedMesh pools (ZERO runtime Mesh/Material creation!)
  private corpseMat: THREE.MeshStandardMaterial;
  private corpsePools: Record<CorpseKind, InstancedAlphaPool>;
  private bloodPool: InstancedAlphaPool;
  private ringFxPool: InstancedAlphaPool;
  private sphereFxPool: InstancedAlphaPool;
  private craterFxPool: InstancedAlphaPool;
  private slashPool: InstancedAlphaPool;
  private arrowProjPool: THREE.InstancedMesh;
  private ballProjPool: THREE.InstancedMesh;
  private projMat: THREE.MeshBasicMaterial;
  private bloodMat: THREE.MeshBasicMaterial;
  private ringFxMat: THREE.MeshBasicMaterial;
  private sphereFxMat: THREE.MeshBasicMaterial;
  private craterFxMat: THREE.MeshBasicMaterial;
  private slashMat: THREE.MeshBasicMaterial;

  // Shared geometries
  private arrowGeom: THREE.CylinderGeometry;
  private ballGeom: THREE.SphereGeometry;
  private ringGeom: THREE.RingGeometry;
  private sphereFxGeom: THREE.SphereGeometry;
  private flashGeom: THREE.SphereGeometry;
  private craterGeom: THREE.CircleGeometry;
  private bloodPoolGeom: THREE.CircleGeometry;
  private slashArcGeom: THREE.BufferGeometry;
  private corpseGeoms: Record<CorpseKind, THREE.BufferGeometry>;

  constructor(private readonly pbr: PbrTextureLibrary) {
    this.arrowGeom = new THREE.CylinderGeometry(0.018, 0.022, 0.56, 5);
    this.arrowGeom.rotateX(Math.PI * 0.5);
    this.ballGeom = new THREE.SphereGeometry(0.11, 8, 6);
    this.ringGeom = new THREE.RingGeometry(0.75, 1.0, 24);
    this.ringGeom.rotateX(-Math.PI * 0.5);
    this.sphereFxGeom = new THREE.SphereGeometry(0.45, 9, 7);
    this.flashGeom = new THREE.SphereGeometry(0.45, 9, 7);
    this.craterGeom = new THREE.CircleGeometry(0.65, 14);
    this.craterGeom.rotateX(-Math.PI * 0.5);
    this.bloodPoolGeom = new THREE.CircleGeometry(0.36, 12);
    this.bloodPoolGeom.rotateX(-Math.PI * 0.5);

    // Sweeping 140-degree curved ribbon geometry for gleaming kinetic 3D weapon slash trails!
    const segs = 12;
    const rIn = 0.28;
    const rOut = 0.68;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = -Math.PI * 0.38 + t * Math.PI * 0.78;
      const sx = Math.sin(ang);
      const sz = Math.cos(ang);
      pos.push(sx * rIn, 0, sz * rIn, sx * rOut, 0, sz * rOut);
      uv.push(t, 0, t, 1);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.slashArcGeom = new THREE.BufferGeometry();
    this.slashArcGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.slashArcGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.slashArcGeom.setIndex(idx);

    // Pre-bake 5 sculpted vertex-colored articulated corpse templates (1 geometry each, ZERO runtime allocs!)
    const torsoG = new THREE.CylinderGeometry(0.12, 0.10, 0.34, 8);
    const headG = new THREE.SphereGeometry(0.088, 8, 7);
    const turbanG = new THREE.SphereGeometry(0.102, 8, 6);
    const limbG = new THREE.CylinderGeometry(0.036, 0.028, 0.30, 6);
    const shieldG = new THREE.CylinderGeometry(0.14, 0.14, 0.03, 10);
    const swordG = new THREE.BoxGeometry(0.03, 0.42, 0.025);
    const horseG = new THREE.CapsuleGeometry(0.19, 0.48, 4, 8);
    horseG.rotateZ(Math.PI * 0.5);
    const elephG = new THREE.SphereGeometry(0.44, 10, 8);
    const shipG = new THREE.BoxGeometry(0.42, 0.22, 1.15);

    const buildHumanoidParts = (): THREE.BufferGeometry[] => [
      prepareCorpsePart(torsoG, [0, 0.44, 0], [0, 0, 0], [1, 1, 1], '#ffffff', 1.0),
      prepareCorpsePart(headG, [0, 0.70, 0], [0, 0, 0], [1, 1, 1], '#b98258', 0.0),
      prepareCorpsePart(turbanG, [0, 0.74, 0], [0, 0, 0], [1.05, 0.75, 1.05], '#ffffff', 1.0),
      prepareCorpsePart(limbG, [-0.068, 0.16, -0.02], [0, 0, -0.16], [1, 1, 1], '#e6dcc8', 0.0),
      prepareCorpsePart(limbG, [0.068, 0.16, 0.02], [0, 0, 0.16], [1, 1, 1], '#e6dcc8', 0.0),
      prepareCorpsePart(limbG, [-0.155, 0.46, 0.04], [-0.35, 0, -0.58], [0.82, 0.86, 0.82], '#b98258', 0.0),
      prepareCorpsePart(limbG, [0.155, 0.46, 0.04], [-0.35, 0, 0.58], [0.82, 0.86, 0.82], '#b98258', 0.0),
      prepareCorpsePart(shieldG, [0.24, 0.34, 0.16], [0.5, 0, 0.4], [0.95, 0.95, 0.95], '#a8843e', 0.0),
      prepareCorpsePart(swordG, [-0.24, 0.38, 0.20], [0.4, 0.5, 0.9], [1, 1, 1], '#aeb8c2', 0.0),
    ];

    const mergeAndFree = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      const m = mergeGeometries(parts, false)!;
      for (const p of parts) p.dispose();
      return m;
    };

    const humanoidGeom = mergeAndFree(buildHumanoidParts());
    const cavalryParts = buildHumanoidParts();
    cavalryParts.push(prepareCorpsePart(horseG, [-0.28, 0.22, -0.18], [0, 0.45, 0], [1, 1, 1], '#6f4a2e', 0.0));
    const cavalryGeom = mergeAndFree(cavalryParts);

    const elephantGeom = mergeAndFree([
      prepareCorpsePart(elephG, [0, 0.65, 0], [0, 0, 0], [0.95, 1.05, 1.38], '#6d6966', 0.0),
      prepareCorpsePart(torsoG, [0, 1.05, 0], [0, 0, 0], [2.2, 1.1, 2.2], '#ffffff', 1.0),
      prepareCorpsePart(headG, [0, 0.78, 0.62], [0, 0, 0], [2.6, 2.6, 2.6], '#6d6966', 0.0),
    ]);
    const siegeGeom = mergeAndFree([
      prepareCorpsePart(shipG, [0, 0.24, 0], [0, 0, 0], [1.2, 0.9, 0.75], '#6e4928', 0.0),
      prepareCorpsePart(torsoG, [0, 0.42, 0], [0, 0, 0.3], [1.2, 0.8, 1.2], '#ffffff', 1.0),
    ]);
    const shipGeom = mergeAndFree([
      prepareCorpsePart(shipG, [0, 0.08, 0], [0, 0, 0], [1, 1, 1], '#6b4426', 0.0),
      prepareCorpsePart(swordG, [0, 0.35, 0], [0, 0, 0.4], [5, 2.2, 4], '#e6dcc8', 0.0),
    ]);

    torsoG.dispose();
    headG.dispose();
    turbanG.dispose();
    limbG.dispose();
    shieldG.dispose();
    swordG.dispose();
    horseG.dispose();
    elephG.dispose();
    shipG.dispose();

    this.corpseGeoms = {
      humanoid: humanoidGeom,
      cavalry: cavalryGeom,
      elephant: elephantGeom,
      siege: siegeGeom,
      ship: shipGeom,
    };

    // Shared instanced corpse PBR material with per-instance team color masking + per-instance opacity fade!
    this.corpseMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.08,
      transparent: true,
      opacity: 1,
    });
    this.corpseMat.customProgramCacheKey = () => 'samrajya_inst_corpse_v1';
    this.corpseMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTeamMask;\nattribute float aAlpha;\nvarying float vInstAlpha;')
        .replace(
          '#include <color_vertex>',
          `#include <color_vertex>
          #if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
            vColor.rgb = mix( color.rgb, instanceColor.rgb, aTeamMask );
          #endif
          vInstAlpha = aAlpha;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vInstAlpha;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstAlpha;');
    };

    const attachInstAlpha = (mat: THREE.MeshBasicMaterial, key: string) => {
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vInstAlpha;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstAlpha = aAlpha;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vInstAlpha;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstAlpha;');
      };
    };

    this.bloodMat = new THREE.MeshBasicMaterial({
      map: this.pbr.softParticleTex,
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    attachInstAlpha(this.bloodMat, 'samrajya_inst_blood_v2');

    this.ringFxMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    attachInstAlpha(this.ringFxMat, 'samrajya_inst_ringfx_v1');

    this.sphereFxMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    attachInstAlpha(this.sphereFxMat, 'samrajya_inst_spherefx_v1');

    this.craterFxMat = new THREE.MeshBasicMaterial({
      map: this.pbr.softParticleTex,
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    attachInstAlpha(this.craterFxMat, 'samrajya_inst_craterfx_v2');

    this.slashMat = new THREE.MeshBasicMaterial({
      map: this.pbr.slashTrailTex,
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    attachInstAlpha(this.slashMat, 'samrajya_inst_slash_v1');

    this.projMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });

    const createAlphaPool = (
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      maxCount: number,
      renderOrder = 0,
    ): InstancedAlphaPool => {
      const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxCount), 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('aAlpha', alphaAttr);
      const im = new THREE.InstancedMesh(geom, mat, maxCount);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.visible = false;
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      im.renderOrder = renderOrder;
      this.group.add(im);
      return { mesh: im, alphaAttr, maxCount, count: 0 };
    };

    this.corpsePools = {
      humanoid: createAlphaPool(this.corpseGeoms.humanoid, this.corpseMat, MAX_CORPSES_PER_POOL, 1),
      cavalry: createAlphaPool(this.corpseGeoms.cavalry, this.corpseMat, 64, 1),
      elephant: createAlphaPool(this.corpseGeoms.elephant, this.corpseMat, 32, 1),
      siege: createAlphaPool(this.corpseGeoms.siege, this.corpseMat, 32, 1),
      ship: createAlphaPool(this.corpseGeoms.ship, this.corpseMat, 24, 1),
    };
    this.bloodPool = createAlphaPool(this.bloodPoolGeom, this.bloodMat, MAX_BLOOD_POOLS, 0);
    this.ringFxPool = createAlphaPool(this.ringGeom, this.ringFxMat, MAX_FX_POOL, 2);
    this.sphereFxPool = createAlphaPool(this.sphereFxGeom, this.sphereFxMat, MAX_FX_POOL, 2);
    this.craterFxPool = createAlphaPool(this.craterGeom, this.craterFxMat, MAX_FX_POOL, 0);
    this.slashPool = createAlphaPool(this.slashArcGeom, this.slashMat, MAX_SLASH_ARCS, 4);

    const createProjPool = (geom: THREE.BufferGeometry): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(geom, this.projMat, MAX_PROJ_POOL);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PROJ_POOL * 3), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.visible = false;
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      this.group.add(im);
      return im;
    };
    this.arrowProjPool = createProjPool(this.arrowGeom);
    this.ballProjPool = createProjPool(this.ballGeom);

    // Build 2 GPU Points particle clouds (Normal for dust/smoke/blood/droplets, Additive for sparks/fire!)
    const makeCloud = (
      posArr: Float32Array,
      sizeArr: Float32Array,
      colArr: Float32Array,
      alphaArr: Float32Array,
      blending: THREE.Blending,
    ) => {
      const geom = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(posArr, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      const sizeAttr = new THREE.BufferAttribute(sizeArr, 1);
      sizeAttr.setUsage(THREE.DynamicDrawUsage);
      const colAttr = new THREE.BufferAttribute(colArr, 3);
      colAttr.setUsage(THREE.DynamicDrawUsage);
      const alphaAttr = new THREE.BufferAttribute(alphaArr, 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('position', posAttr);
      geom.setAttribute('aSize', sizeAttr);
      geom.setAttribute('aColor', colAttr);
      geom.setAttribute('aAlpha', alphaAttr);
      geom.setDrawRange(0, 0);

      const mat = new THREE.ShaderMaterial({
        vertexShader: PARTICLE_VERT_GLSL,
        fragmentShader: PARTICLE_FRAG_GLSL,
        uniforms: { uSpriteTex: { value: this.pbr.softParticleTex } },
        transparent: true,
        depthWrite: false,
        blending,
      });
      const pts = new THREE.Points(geom, mat);
      pts.frustumCulled = false;
      pts.renderOrder = 3;
      this.group.add(pts);
      return { geom, mat, pts };
    };
    const nc = makeCloud(this.normPosArr, this.normSizeArr, this.normColArr, this.normAlphaArr, THREE.NormalBlending);
    this.normGeom = nc.geom;
    this.normMat = nc.mat;
    this.normPoints = nc.pts;
    const ac = makeCloud(this.addPosArr, this.addSizeArr, this.addColArr, this.addAlphaArr, THREE.AdditiveBlending);
    this.addGeom = ac.geom;
    this.addMat = ac.mat;
    this.addPoints = ac.pts;

    // 2 pooled glowing muzzle-flash halo spheres (ZERO dynamic PointLights -> NUM_POINT_LIGHTS=0 globally!)
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ff9832',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.flashGeom, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.flashPool.push({ mesh, mat, age: 0, life: 0.25, baseScale: 1.5, active: false });
    }
  }

  private pushAlphaInstance(
    pool: InstancedAlphaPool,
    mat4: THREE.Matrix4,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): void {
    const idx = pool.count;
    if (idx >= pool.maxCount || alpha <= 0.01) return;
    const mArr = pool.mesh.instanceMatrix.array as Float32Array;
    const e = mat4.elements;
    const off16 = idx * 16;
    for (let k = 0; k < 16; k++) mArr[off16 + k] = e[k];
    const cArr = pool.mesh.instanceColor!.array as Float32Array;
    const off3 = idx * 3;
    cArr[off3] = r;
    cArr[off3 + 1] = g;
    cArr[off3 + 2] = b;
    (pool.alphaAttr.array as Float32Array)[idx] = alpha;
    pool.count = idx + 1;
  }

  private flushAlphaPool(pool: InstancedAlphaPool): void {
    const cnt = pool.count;
    pool.mesh.visible = cnt > 0;
    if (cnt > 0) {
      pool.mesh.count = cnt;
      pool.mesh.instanceMatrix.needsUpdate = true;
      pool.mesh.instanceColor!.needsUpdate = true;
      pool.alphaAttr.needsUpdate = true;
    }
  }

  /** Spawn a gleaming 3D curved steel sword-arc slash ribbon angled cleanly to match comboIdx! */
  emitSlashArc(x: number, y: number, z: number, yaw: number, comboIdx: number, color = '#fff2c4'): void {
    if (this.slashArcs.length >= MAX_SLASH_ARCS) {
      this.slashArcs[0] = this.slashArcs[this.slashArcs.length - 1];
      this.slashArcs.pop();
    }
    this.tmpColor.set(color);
    this.slashArcs.push({
      x,
      y,
      z,
      rotX: comboIdx === 0 ? 0.25 : 0.05,
      rotZ: comboIdx === 0 ? 0.85 : comboIdx === 1 ? 0.08 : -0.62,
      startRoll: yaw,
      spinDir: comboIdx === 1 ? -1 : 1,
      r: this.tmpColor.r,
      g: this.tmpColor.g,
      b: this.tmpColor.b,
      age: 0,
      life: 0.22,
    });
  }

  /** Tasteful, grounded dark-crimson battle blood droplets on weapon hits & fatal blows! */
  emitBloodBurst(x: number, y: number, z: number, count = 4, heavy = false): void {
    const n = Math.min(heavy ? 7 : 4, count);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (heavy ? 0.95 : 0.65) + Math.random() * (heavy ? 1.1 : 0.75);
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.16,
        y: y + (heavy ? 0.55 : 0.62) + Math.random() * 0.18,
        z: z + (Math.random() - 0.5) * 0.16,
        vx: Math.cos(ang) * spd,
        vy: (heavy ? 1.35 : 0.95) + Math.random() * 0.85,
        vz: Math.sin(ang) * spd,
        gravity: 6.4,
        scale: (heavy ? 0.16 : 0.12) + Math.random() * 0.07,
        growRate: -0.04,
        color: i % 2 === 0 ? '#8c1512' : '#b2221a',
        alpha: heavy ? 0.86 : 0.78,
        life: 0.34 + Math.random() * 0.18,
        kind: 'blood',
      });
    }
  }

  /** Tumbling green leaf cluster burst & ground dust puff when a chopped tree shudders or crashes! */
  emitLeafBurst(x: number, y: number, z: number, count = 6, isFall = false): void {
    const capped = Math.min(isFall ? 10 : 4, count);
    for (let i = 0; i < capped; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isFall ? 1.1 : 0.6) + Math.random() * 0.9;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * (isFall ? 0.95 : 0.4),
        y: y + (isFall ? 0.85 + Math.random() * 0.9 : 1.2 + Math.random() * 0.5),
        z: z + (Math.random() - 0.5) * (isFall ? 0.95 : 0.4),
        vx: Math.cos(ang) * spd,
        vy: (isFall ? 0.8 : 0.35) + Math.random() * 0.7,
        vz: Math.sin(ang) * spd,
        gravity: 2.2,
        scale: 0.19 + Math.random() * 0.12,
        growRate: 0.0,
        color: i % 3 === 0 ? '#8bc24a' : i % 3 === 1 ? '#5e9632' : '#c89c54',
        alpha: 0.85,
        life: 0.68 + Math.random() * 0.35,
        kind: 'dust',
      });
    }
  }

  /** Biome-aware subtle volumetric ground dust wisps OR sparkling water splashes in river fords! */
  emitMovementDust(
    x: number,
    y: number,
    z: number,
    scale: number,
    terrain: TerrainType,
    dirX: number,
    dirZ: number,
  ): void {
    if (terrain === 'shallow' || terrain === 'water') {
      const cnt = Math.min(3, Math.max(1, Math.round(2 * scale)));
      for (let i = 0; i < cnt; i++) {
        this.spawnParticle({
          x: x + (Math.random() - 0.5) * 0.2,
          y: Math.max(WATER_Y + 0.04, y + 0.04),
          z: z + (Math.random() - 0.5) * 0.2,
          vx: (Math.random() - 0.5) * 0.85 - dirX * 0.2,
          vy: 1.3 + Math.random() * 0.9,
          vz: (Math.random() - 0.5) * 0.85 - dirZ * 0.2,
          gravity: 5.5,
          scale: 0.17 * scale,
          growRate: 0.04,
          color: i % 2 === 0 ? '#eefcff' : '#9ee2f2',
          alpha: 0.68,
          life: 0.34 + Math.random() * 0.14,
          kind: 'droplet',
        });
      }
      return;
    }

    const col =
      terrain === 'desert' || terrain === 'sandstone'
        ? '#c6ab7a'
        : terrain === 'forest'
          ? '#75644a'
          : '#9e8e68';
    const alpha = terrain === 'desert' || terrain === 'sandstone' ? 0.24 : 0.18;

    this.spawnParticle({
      x: x - dirX * 0.2 + (Math.random() - 0.5) * 0.2,
      y: y + 0.08 + Math.random() * 0.06,
      z: z - dirZ * 0.2 + (Math.random() - 0.5) * 0.2,
      vx: -dirX * 0.32 + (Math.random() - 0.5) * 0.22 + 0.1,
      vy: 0.26 + Math.random() * 0.2,
      vz: -dirZ * 0.32 + (Math.random() - 0.5) * 0.22,
      gravity: 0.1,
      scale: (0.4 + Math.random() * 0.2) * scale,
      growRate: 0.65,
      color: col,
      alpha,
      life: 0.6 + Math.random() * 0.25,
      kind: 'dust',
    });
  }

  emitGunpowderSmoke(x: number, y: number, z: number, heavy = false): void {
    const cnt = heavy ? 4 : 2;
    for (let i = 0; i < cnt; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.28,
        y: y + 0.52,
        z: z + (Math.random() - 0.5) * 0.28,
        vx: (Math.random() - 0.5) * (heavy ? 0.85 : 0.38) + 0.28,
        vy: 0.6 + Math.random() * 0.55,
        vz: (Math.random() - 0.5) * (heavy ? 0.85 : 0.38),
        gravity: -0.14,
        scale: (heavy ? 0.78 : 0.46) + Math.random() * 0.22,
        growRate: 0.85,
        color: i % 2 === 0 ? '#ded8ce' : '#969088',
        alpha: heavy ? 0.45 : 0.32,
        life: heavy ? 1.2 : 0.7,
        kind: 'smoke',
      });
    }
    if (heavy) {
      this.triggerFlashLight(x, y + 0.85, z, '#ff9832', 4.2, 0.24);
    }
  }

  emitCombatSparks(x: number, y: number, z: number, count = 4, color = '#ffe588'): void {
    const n = Math.min(6, count);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.95 + Math.random() * 1.6;
      this.spawnParticle({
        x,
        y: y + 0.55,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.3 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        gravity: 6.2,
        scale: 0.16 + Math.random() * 0.08,
        growRate: -0.1,
        color: i % 2 === 0 ? '#fff6c4' : color,
        alpha: 0.88,
        life: 0.28 + Math.random() * 0.16,
        kind: 'spark',
      });
    }
  }

  private triggerFlashLight(x: number, y: number, z: number, color: string, intensity: number, life: number): void {
    const slot = this.flashPool.find((f) => !f.active) ?? this.flashPool[0];
    slot.mat.color.set(color);
    slot.mat.opacity = 0.52;
    slot.mesh.position.set(x, y, z);
    slot.baseScale = 0.8 + intensity * 0.22;
    slot.mesh.scale.setScalar(slot.baseScale);
    slot.mesh.visible = true;
    slot.age = 0;
    slot.life = life;
    slot.active = true;
  }

  private spawnParticle(cfg: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    gravity: number;
    scale: number;
    growRate: number;
    color: string;
    alpha: number;
    life: number;
    kind: 'dust' | 'smoke' | 'spark' | 'droplet' | 'fire' | 'blood';
  }): void {
    if (this.particles.length >= MAX_POOL_PARTICLES) {
      this.particles[0] = this.particles[this.particles.length - 1];
      this.particles.pop();
    }
    this.tmpColor.set(cfg.color);
    this.particles.push({
      x: cfg.x,
      y: cfg.y,
      z: cfg.z,
      vx: cfg.vx,
      vy: cfg.vy,
      vz: cfg.vz,
      gravity: cfg.gravity,
      baseScale: cfg.scale,
      growRate: cfg.growRate,
      r: this.tmpColor.r,
      g: this.tmpColor.g,
      b: this.tmpColor.b,
      baseAlpha: cfg.alpha,
      age: 0,
      life: cfg.life,
      additive: cfg.kind === 'spark' || cfg.kind === 'fire',
    });
  }

  syncProjectilesAndEffects(
    projectiles: ProjectileState[],
    effects: VisualEffect[],
    terrain3d: Terrain3D,
    map: MapGrid,
    simTime: number,
    dtSec: number,
    camera?: THREE.PerspectiveCamera,
  ): void {
    let useFrustum = false;
    if (camera) {
      this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMat);
      useFrustum = true;
    }
    // 1. Update live volumetric 3D particles & pack into 2 GPU Points draw calls (ZERO GC!)
    let normCount = 0;
    let addCount = 0;
    const pArr = this.particles;
    let writeIdx = 0;
    for (let i = 0; i < pArr.length; i++) {
      const p = pArr[i];
      p.age += dtSec;
      if (p.age >= p.life) continue;
      if (writeIdx !== i) pArr[writeIdx] = p;
      writeIdx++;

      const t = p.age / p.life;
      p.vy -= p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y = Math.max(WATER_Y + 0.02, p.y + p.vy * dtSec);
      p.z += p.vz * dtSec;
      const sc = Math.max(0.04, p.baseScale + p.growRate * p.age);
      const env = (t < 0.14 ? t / 0.14 : 1) * (1 - t) * (1 - t);
      const alpha = p.baseAlpha * env;

      if (p.additive) {
        const k = addCount++;
        const k3 = k * 3;
        this.addPosArr[k3] = p.x;
        this.addPosArr[k3 + 1] = p.y;
        this.addPosArr[k3 + 2] = p.z;
        this.addSizeArr[k] = sc;
        this.addColArr[k3] = p.r;
        this.addColArr[k3 + 1] = p.g;
        this.addColArr[k3 + 2] = p.b;
        this.addAlphaArr[k] = alpha;
      } else {
        const k = normCount++;
        const k3 = k * 3;
        this.normPosArr[k3] = p.x;
        this.normPosArr[k3 + 1] = p.y;
        this.normPosArr[k3 + 2] = p.z;
        this.normSizeArr[k] = sc;
        this.normColArr[k3] = p.r;
        this.normColArr[k3 + 1] = p.g;
        this.normColArr[k3 + 2] = p.b;
        this.normAlphaArr[k] = alpha;
      }
    }
    pArr.length = writeIdx;

    this.normPoints.visible = normCount > 0;
    if (normCount > 0) {
      this.normGeom.setDrawRange(0, normCount);
      (this.normGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.normGeom.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.normGeom.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.normGeom.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }
    this.addPoints.visible = addCount > 0;
    if (addCount > 0) {
      this.addGeom.setDrawRange(0, addCount);
      (this.addGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.addGeom.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.addGeom.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.addGeom.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }

    // 2. Update 2 pooled additive flash halos
    for (let i = 0; i < this.flashPool.length; i++) {
      const f = this.flashPool[i];
      if (!f.active) continue;
      f.age += dtSec;
      if (f.age >= f.life) {
        f.active = false;
        f.mesh.visible = false;
      } else {
        const rem = 1 - f.age / f.life;
        f.mat.opacity = 0.52 * rem;
        f.mesh.scale.setScalar(f.baseScale * (0.75 + 0.45 * (1 - rem)));
      }
    }

    // 2b. Batch ALL kinetic 3D steel sword-arc slash ribbons into 1 GPU InstancedMesh draw call!
    this.slashPool.count = 0;
    let sWrite = 0;
    for (let i = 0; i < this.slashArcs.length; i++) {
      const s = this.slashArcs[i];
      s.age += dtSec;
      if (s.age >= s.life) continue;
      if (sWrite !== i) this.slashArcs[sWrite] = s;
      sWrite++;
      const t = s.age / s.life;
      _tmpDummy.rotation.order = 'YXZ';
      _tmpDummy.position.set(s.x, s.y, s.z);
      _tmpDummy.rotation.set(s.rotX, s.startRoll + s.spinDir * t * 0.95, s.rotZ);
      _tmpDummy.scale.setScalar(0.85 + t * 0.42);
      _tmpDummy.updateMatrix();
      this.pushAlphaInstance(this.slashPool, _tmpDummy.matrix, s.r, s.g, s.b, (1 - t) * (1 - t) * 0.9);
    }
    this.slashArcs.length = sWrite;
    this.flushAlphaPool(this.slashPool);

    // 3. Batch ALL parabolic 3D projectiles into 2 GPU InstancedMesh draw calls (Arrows/Rockets + Balls/Stones)!
    let arrowCnt = 0;
    let ballCnt = 0;
    const arrowMatArr = this.arrowProjPool.instanceMatrix.array as Float32Array;
    const arrowColArr = this.arrowProjPool.instanceColor!.array as Float32Array;
    const ballMatArr = this.ballProjPool.instanceMatrix.array as Float32Array;
    const ballColArr = this.ballProjPool.instanceColor!.array as Float32Array;

    for (let i = 0; i < projectiles.length; i++) {
      const pr = projectiles[i];
      if (useFrustum) {
        this.cullSphere.center.set(pr.x, 1.5, pr.y);
        this.cullSphere.radius = 3.5;
        if (!this.frustum.intersectsSphere(this.cullSphere)) continue;
      }
      const isBall = pr.kind === 'cannonball' || pr.kind === 'stone';
      const arcH = pr.kind === 'stone' ? 3.8 : pr.kind === 'baan_rocket' ? 2.1 : pr.kind === 'arrow' ? 1.5 : 0.45;
      const baseH = terrain3d.sampleHeight(pr.x, pr.y);
      const py = baseH + 0.65 + Math.sin(pr.progress * Math.PI) * arcH;

      const colHex =
        pr.kind === 'baan_rocket' || pr.kind === 'fire_stream'
          ? '#ff9830'
          : pr.kind === 'cannonball'
            ? '#24211d'
            : pr.kind === 'stone'
              ? '#9e9588'
              : pr.kind === 'bullet'
                ? '#ffe878'
                : '#f2e0be';
      _tmpCol.set(colHex);

      if (isBall) {
        if (ballCnt < MAX_PROJ_POOL) {
          const o16 = ballCnt * 16;
          ballMatArr[o16] = 1; ballMatArr[o16 + 1] = 0; ballMatArr[o16 + 2] = 0; ballMatArr[o16 + 3] = 0;
          ballMatArr[o16 + 4] = 0; ballMatArr[o16 + 5] = 1; ballMatArr[o16 + 6] = 0; ballMatArr[o16 + 7] = 0;
          ballMatArr[o16 + 8] = 0; ballMatArr[o16 + 9] = 0; ballMatArr[o16 + 10] = 1; ballMatArr[o16 + 11] = 0;
          ballMatArr[o16 + 12] = pr.x; ballMatArr[o16 + 13] = py; ballMatArr[o16 + 14] = pr.y; ballMatArr[o16 + 15] = 1;
          const o3 = ballCnt * 3;
          ballColArr[o3] = _tmpCol.r; ballColArr[o3 + 1] = _tmpCol.g; ballColArr[o3 + 2] = _tmpCol.b;
          ballCnt++;
        }
      } else if (arrowCnt < MAX_PROJ_POOL) {
        _tmpPos.set(pr.x, py, pr.y);
        if (pr.progress < 0.01) {
          _tmpTarget.set(pr.targetX, py + arcH * 0.25, pr.targetY);
        } else {
          const prevT = Math.max(0, pr.progress - 0.05);
          const px0 = pr.startX + (pr.targetX - pr.startX) * prevT;
          const pz0 = pr.startY + (pr.targetY - pr.startY) * prevT;
          const py0 = baseH + 0.65 + Math.sin(prevT * Math.PI) * arcH;
          _tmpTarget.set(pr.x + (pr.x - px0), py + (py - py0), pr.y + (pr.y - pz0));
        }
        _tmpMatA.lookAt(_tmpTarget, _tmpPos, _tmpUp);
        _tmpMatA.setPosition(_tmpPos);
        const e = _tmpMatA.elements;
        const o16 = arrowCnt * 16;
        for (let k = 0; k < 16; k++) arrowMatArr[o16 + k] = e[k];
        const o3 = arrowCnt * 3;
        arrowColArr[o3] = _tmpCol.r; arrowColArr[o3 + 1] = _tmpCol.g; arrowColArr[o3 + 2] = _tmpCol.b;
        arrowCnt++;
      }

      if (pr.kind === 'baan_rocket' && Math.random() < 0.45) {
        this.spawnParticle({
          x: pr.x,
          y: py,
          z: pr.y,
          vx: (Math.random() - 0.5) * 0.25,
          vy: 0.2,
          vz: (Math.random() - 0.5) * 0.25,
          gravity: 0.4,
          scale: 0.26,
          growRate: 0.28,
          color: '#ff902a',
          alpha: 0.8,
          life: 0.24,
          kind: 'fire',
        });
      }
    }

    this.arrowProjPool.visible = arrowCnt > 0;
    if (arrowCnt > 0) {
      this.arrowProjPool.count = arrowCnt;
      this.arrowProjPool.instanceMatrix.needsUpdate = true;
      this.arrowProjPool.instanceColor!.needsUpdate = true;
    }
    this.ballProjPool.visible = ballCnt > 0;
    if (ballCnt > 0) {
      this.ballProjPool.count = ballCnt;
      this.ballProjPool.instanceMatrix.needsUpdate = true;
      this.ballProjPool.instanceColor!.needsUpdate = true;
    }

    // 4. Batch ALL Articulated Falling Deaths, Blood Pools, Explosions, Craters & Rings into GPU InstancedMesh pools!
    this.corpsePools.humanoid.count = 0;
    this.corpsePools.cavalry.count = 0;
    this.corpsePools.elephant.count = 0;
    this.corpsePools.siege.count = 0;
    this.corpsePools.ship.count = 0;
    this.bloodPool.count = 0;
    this.ringFxPool.count = 0;
    this.sphereFxPool.count = 0;
    this.craterFxPool.count = 0;

    // Pre-converted rich subtle crimson blood color (linear sRGB for #8c1614)
    const bloodR = 0.262;
    const bloodG = 0.008;
    const bloodB = 0.007;

    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      const age = simTime - fx.createdAt;
      if (age < 0 || age > fx.duration) continue;
      const k = fx.kind;
      if (k === 'resource_dropoff' || k === 'chauth_gold' || k === 'blood_splat' || k === 'slash') {
        continue;
      }
      if (useFrustum) {
        this.cullSphere.center.set(fx.x, 0.8, fx.y);
        this.cullSphere.radius = Math.max(3.0, fx.radius * 2.0);
        if (!this.frustum.intersectsSphere(this.cullSphere)) continue;
      }
      const t = age / fx.duration;
      const h = terrain3d.sampleHeight(fx.x, fx.y);

      if (k === 'unit_death') {
        const lbl = fx.label ?? '';
        const pipeIdx = lbl.indexOf('|');
        const uType = (pipeIdx >= 0 ? lbl.slice(0, pipeIdx) : lbl) as UnitTypeId;
        const facing = pipeIdx >= 0 ? Number(lbl.slice(pipeIdx + 1)) || 0 : 0;
        const uDef = UNITS[uType];
        const isShip = uDef?.domain === 'water';
        const isElephant = uDef?.branch === 'gajabala';
        const isCavalry = uDef?.branch === 'ashvarohi' || uType === 'zamburak';
        const isSiege = uDef?.branch === 'yantra';
        const kind: CorpseKind = isShip
          ? 'ship'
          : isElephant
            ? 'elephant'
            : isSiege
              ? 'siege'
              : isCavalry
                ? 'cavalry'
                : 'humanoid';
        const fallDir = (fx.id & 1) === 0 ? 1 : -1;
        const yaw = Math.atan2(Math.cos(facing), Math.sin(facing));

        _tmpCol.set(fx.color || '#c85a24');
        _tmpDummy.rotation.order = 'XYZ';
        _tmpDummy.position.set(fx.x, isShip ? WATER_Y : h + 0.02, fx.y);
        _tmpDummy.rotation.set(0, yaw, 0);
        _tmpDummy.scale.set(1, 1, 1);
        _tmpDummy.updateMatrix();

        if (isShip) {
          const sinkT = Math.min(1, age / Math.max(1.2, fx.duration));
          _tmpPivot.position.set(0, -sinkT * 0.85, 0);
          _tmpPivot.rotation.set(sinkT * 0.45, 0, sinkT * 0.65 * fallDir);
          _tmpPivot.scale.set(1, 1, 1);
          _tmpPivot.updateMatrix();
          _tmpMatB.multiplyMatrices(_tmpDummy.matrix, _tmpPivot.matrix);
          const a = Math.max(0, 1 - sinkT * 1.05);
          this.pushAlphaInstance(this.corpsePools.ship, _tmpMatB, _tmpCol.r, _tmpCol.g, _tmpCol.b, a);
        } else {
          const fallT = Math.min(1, age / 0.62);
          const fallEase =
            fallT < 0.85
              ? Math.pow(fallT / 0.85, 2.0)
              : 1.0 - Math.sin(((fallT - 0.85) / 0.15) * Math.PI) * 0.04;
          _tmpPivot.position.set(0, (1 - fallEase) * 0.04 + 0.06, -fallEase * 0.18);
          _tmpPivot.rotation.set(-fallEase * (Math.PI * 0.48), 0, fallEase * 0.24 * fallDir);
          _tmpPivot.scale.set(1, 1, 1);
          _tmpPivot.updateMatrix();
          _tmpMatB.multiplyMatrices(_tmpDummy.matrix, _tmpPivot.matrix);

          const hold = Math.max(1.5, fx.duration - 3.2);
          const fadeAlpha = age <= hold ? 1 : Math.max(0, 1 - (age - hold) / 3.2);
          this.pushAlphaInstance(this.corpsePools[kind], _tmpMatB, _tmpCol.r, _tmpCol.g, _tmpCol.b, fadeAlpha);

          // Ground blood pool spreading smoothly beneath fallen living soldiers/mounts (soft feathered radial texture!)
          if (!isSiege && age > 0.22) {
            const spread = Math.min(1, (age - 0.22) / 0.65);
            const bAlpha = spread * 0.48 * fadeAlpha;
            const bScale = (isElephant ? 1.65 : isCavalry ? 1.15 : 0.72) * (0.45 + spread * 0.55);
            _tmpMatA.makeScale(bScale, 1, bScale);
            _tmpMatA.setPosition(fx.x + 0.04, h + 0.045, fx.y - 0.08);
            this.pushAlphaInstance(this.bloodPool, _tmpMatA, bloodR, bloodG, bloodB, bAlpha);
          }
        }
        continue;
      }

      if (k === 'explosion' || k === 'baan_fire') {
        const sc = 0.5 + t * fx.radius * 1.5;
        _tmpMatA.makeScale(sc, sc, sc);
        _tmpMatA.setPosition(fx.x, h + 0.08, fx.y);
        _tmpCol.set('#ffae38');
        this.pushAlphaInstance(this.sphereFxPool, _tmpMatA, _tmpCol.r, _tmpCol.g, _tmpCol.b, Math.max(0, 1 - t));
      } else if (k === 'crater') {
        const sc = Math.max(0.2, fx.radius);
        _tmpMatA.makeScale(sc, 1, sc);
        _tmpMatA.setPosition(fx.x, h + 0.04, fx.y);
        _tmpCol.set('#1a140e');
        this.pushAlphaInstance(this.craterFxPool, _tmpMatA, _tmpCol.r, _tmpCol.g, _tmpCol.b, 0.55 * (1 - t));
      } else if (k === 'convert_beam') {
        const sc = 0.65 + Math.sin(t * Math.PI) * 0.35;
        _tmpMatA.makeScale(sc, 1, sc);
        _tmpMatA.setPosition(fx.x, h + 0.18 + t * 1.25, fx.y);
        _tmpCol.set('#ffe570');
        this.pushAlphaInstance(this.ringFxPool, _tmpMatA, _tmpCol.r, _tmpCol.g, _tmpCol.b, (1 - t) * 0.92);
      } else {
        const sc = Math.max(0.3, fx.radius * (0.35 + t * 0.9));
        _tmpMatA.makeScale(sc, 1, sc);
        _tmpMatA.setPosition(fx.x, h + 0.08, fx.y);
        _tmpCol.set(fx.color || '#ffe588');
        this.pushAlphaInstance(this.ringFxPool, _tmpMatA, _tmpCol.r, _tmpCol.g, _tmpCol.b, Math.max(0, 1 - t));
      }
    }

    this.flushAlphaPool(this.corpsePools.humanoid);
    this.flushAlphaPool(this.corpsePools.cavalry);
    this.flushAlphaPool(this.corpsePools.elephant);
    this.flushAlphaPool(this.corpsePools.siege);
    this.flushAlphaPool(this.corpsePools.ship);
    this.flushAlphaPool(this.bloodPool);
    this.flushAlphaPool(this.ringFxPool);
    this.flushAlphaPool(this.sphereFxPool);
    this.flushAlphaPool(this.craterFxPool);

    // 5. High-Soaring Ambient 3D Indian Kites/Eagles batched in 1 single InstancedMesh (1 draw call total!)
    if (!this.birdsReady) {
      this.birdsReady = true;
      this.birdWingGeom = new THREE.BoxGeometry(0.45, 0.03, 0.16);
      this.birdMat = new THREE.MeshStandardMaterial({ color: '#382a1e', roughness: 0.8 });
      this.birdPool = new THREE.InstancedMesh(this.birdWingGeom, this.birdMat, 8);
      this.birdPool.castShadow = true;
      this.birdPool.frustumCulled = false;
      this.group.add(this.birdPool);
      for (let i = 0; i < 4; i++) {
        this.birds.push({
          x: Math.random() * map.width,
          z: Math.random() * map.height,
          vx: 1.4 + Math.random() * 0.8,
          vz: 0.7 + Math.random() * 0.6,
          alt: 7.5 + Math.random() * 2.5,
          phase: Math.random() * 6.28,
        });
      }
    }
    if (this.birdPool) {
      const dummy = this.birdDummy;
      for (let i = 0; i < this.birds.length; i++) {
        const b = this.birds[i];
        b.x += b.vx * dtSec;
        b.z += b.vz * dtSec;
        b.phase += dtSec * 5.0;
        if (b.x > map.width + 6) b.x = -6;
        if (b.z > map.height + 6) b.z = -6;
        const yaw = Math.atan2(b.vx, b.vz);
        const flap = Math.sin(b.phase) * 0.35;
        const cx = Math.cos(yaw);
        const sx = Math.sin(yaw);
        dummy.rotation.order = 'YXZ';
        dummy.position.set(b.x - cx * 0.22, b.alt, b.z + sx * 0.22);
        dummy.rotation.set(0, yaw, flap);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.birdPool.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(b.x + cx * 0.22, b.alt, b.z - sx * 0.22);
        dummy.rotation.set(0, yaw, -flap);
        dummy.updateMatrix();
        this.birdPool.setMatrixAt(i * 2 + 1, dummy.matrix);
      }
      this.birdPool.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.particles = [];
    this.slashArcs = [];
    this.normGeom.dispose();
    this.normMat.dispose();
    this.addGeom.dispose();
    this.addMat.dispose();
    for (const f of this.flashPool) {
      this.group.remove(f.mesh);
      f.mat.dispose();
    }
    this.flashPool = [];
    if (this.birdPool) {
      this.group.remove(this.birdPool);
      this.birdPool.dispose();
      this.birdPool = null;
    }
    this.birdWingGeom?.dispose();
    this.birdMat?.dispose();
    for (const pool of [
      this.corpsePools.humanoid,
      this.corpsePools.cavalry,
      this.corpsePools.elephant,
      this.corpsePools.siege,
      this.corpsePools.ship,
      this.bloodPool,
      this.ringFxPool,
      this.sphereFxPool,
      this.craterFxPool,
      this.slashPool,
    ]) {
      this.group.remove(pool.mesh);
      pool.mesh.dispose();
    }
    this.group.remove(this.arrowProjPool);
    this.arrowProjPool.dispose();
    this.group.remove(this.ballProjPool);
    this.ballProjPool.dispose();
    this.corpseMat.dispose();
    this.bloodMat.dispose();
    this.ringFxMat.dispose();
    this.sphereFxMat.dispose();
    this.craterFxMat.dispose();
    this.slashMat.dispose();
    this.projMat.dispose();
    for (const g of Object.values(this.corpseGeoms)) g.dispose();
    this.arrowGeom.dispose();
    this.ballGeom.dispose();
    this.ringGeom.dispose();
    this.sphereFxGeom.dispose();
    this.flashGeom.dispose();
    this.craterGeom.dispose();
    this.bloodPoolGeom.dispose();
    this.slashArcGeom.dispose();
  }
}
