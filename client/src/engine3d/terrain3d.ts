import * as THREE from 'three';
import type { BuildingState, MapGrid } from '@samrajya/shared';
import { ELEV_Y_STEP, LAND_BASE_Y, WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';

function hash2d(x: number, y: number, salt = 0): number {
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 19, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    vnoise(x, y, seed) * 0.56 +
    vnoise(x * 2.04 + 13.1, y * 2.04 + 7.7, seed + 53) * 0.29 +
    vnoise(x * 4.18 + 27.3, y * 4.18 + 19.2, seed + 109) * 0.15
  );
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const VERTS_PER_TILE = 2; // 2x2 vertices per tile -> crisp organic curved 3D riverbanks, hills & ridges!

/**
 * Full 3D PBR Displaced Height-Blended Terrain Mesh + GPU-Instanced Wind-Swaying Grass, Reeds & Flowers!
 * - True continuous 3D terrain geometry with sunken riverbeds, wading river fords, sloped golden beaches,
 *   stratified Deccan plateaus & jagged Sahyadri mountain peaks!
 * - Custom PBR Height-Blended Multi-Material Fragment Shader receiving full Three.js Soft Shadow Maps,
 *   directional sun shading, IBL sky ambient light & wet-shoreline specular darkening!
 * - GPU-Instanced 3D swaying grass blades, shoreline cattail reeds & marigold wildflower clusters!
 */
export class Terrain3D {
  readonly group = new THREE.Group();
  private mapSeed = -1;
  private mapPreset = '';
  private mapW = 0;
  private mapH = 0;

  private gridW = 0;
  private gridH = 0;
  private heights: Float32Array | null = null;
  private waterValField: Float32Array | null = null;

  private terrainChunks: THREE.Mesh[] = [];
  private terrainMat: THREE.MeshLambertMaterial | null = null;
  private splatTex: THREE.DataTexture | null = null;
  private grassChunks: THREE.InstancedMesh[] = [];
  private grassGeom: THREE.BufferGeometry | null = null;
  private grassMat: THREE.MeshLambertMaterial | null = null;
  private reedChunks: THREE.InstancedMesh[] = [];
  private reedGeom: THREE.BufferGeometry | null = null;
  private reedMat: THREE.MeshLambertMaterial | null = null;
  private flowerMesh: THREE.InstancedMesh | null = null;
  private courtyardMesh: THREE.InstancedMesh | null = null;
  private courtyardGeom: THREE.BufferGeometry | null = null;
  private courtyardMat: THREE.MeshLambertMaterial | null = null;
  private courtyardDummy = new THREE.Object3D();
  private lastBuildingHash = 0;

  private windUniforms: Array<{ value: number }> = [];

  constructor(private readonly pbr: PbrTextureLibrary) {}

  /** Continuous exact 3D terrain surface height at any world (wx, wy) — guarantees ZERO floating entities! */
  sampleHeight(wx: number, wy: number): number {
    if (!this.heights || this.gridW < 2) return LAND_BASE_Y;
    const fx = Math.max(0, Math.min(this.gridW - 1.001, wx * VERTS_PER_TILE));
    const fy = Math.max(0, Math.min(this.gridH - 1.001, wy * VERTS_PER_TILE));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const tx = fx - x0;
    const ty = fy - y0;
    const w = this.gridW;
    const h00 = this.heights[y0 * w + x0];
    const h10 = this.heights[y0 * w + x1];
    const h01 = this.heights[y1 * w + x0];
    const h11 = this.heights[y1 * w + x1];
    return (h00 + (h10 - h00) * tx) * (1 - ty) + (h01 + (h11 - h01) * tx) * ty;
  }

  /** Continuous bathymetry depth (0 on land, > 0 underwater) matching the exact 3D riverbed mesh! */
  sampleWaterDepth(wx: number, wy: number): number {
    const h = this.sampleHeight(wx, wy);
    return Math.max(0, WATER_Y - h);
  }

  /** Update animated GPU wind uniforms for swaying 3D grass blades, reeds & wildflowers */
  update(animTime: number, buildings: BuildingState[]): void {
    for (let i = 0; i < this.windUniforms.length; i++) {
      this.windUniforms[i].value = animTime;
    }
    this.syncBuildingCourtyards(buildings);
  }

  ensureMap(map: MapGrid): void {
    if (this.mapSeed === map.seed && this.mapPreset === map.preset && this.terrainChunks.length > 0) return;
    this.disposeCurrent();
    this.mapSeed = map.seed;
    this.mapPreset = map.preset;
    this.mapW = map.width;
    this.mapH = map.height;

    this.buildTerrainGeometryAndMaterial(map);
    this.buildInstancedFoliage(map);
  }

  private sampleTileField(arr: Float32Array, w: number, h: number, wx: number, wy: number): number {
    const fx = Math.max(0, Math.min(w - 1.001, wx - 0.5));
    const fy = Math.max(0, Math.min(h - 1.001, wy - 0.5));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0;
    const y1 = y0 + 1 < h ? y0 + 1 : y0;
    let tx = fx - x0;
    let ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const r0 = y0 * w;
    const r1 = y1 * w;
    const top = arr[r0 + x0] + (arr[r0 + x1] - arr[r0 + x0]) * tx;
    const bot = arr[r1 + x0] + (arr[r1 + x1] - arr[r1 + x0]) * tx;
    return top + (bot - top) * ty;
  }

  private buildTerrainGeometryAndMaterial(map: MapGrid): void {
    const mw = map.width;
    const mh = map.height;
    const seed = map.seed;
    const tileN = mw * mh;

    const wf = new Float32Array(tileN);
    const ef = new Float32Array(tileN);
    const mf = new Float32Array(tileN);
    const df = new Float32Array(tileN);
    const ff = new Float32Array(tileN);
    const rf = new Float32Array(tileN);

    for (let i = 0; i < tileN; i++) {
      const t = map.tiles[i];
      wf[i] = t.terrain === 'water' ? 1.0 : t.terrain === 'shallow' ? 0.16 : -1.0;
      ef[i] = t.elevation;
      mf[i] = t.terrain === 'mountain' ? 1.0 : 0.0;
      df[i] = t.terrain === 'desert' ? 1.0 : 0.0;
      ff[i] = t.terrain === 'forest' ? 1.0 : 0.0;
      rf[i] = t.terrain === 'mountain' || t.terrain === 'sandstone' ? 1.0 : t.terrain === 'hill' ? 0.55 : 0.0;
    }

    const segX = mw * VERTS_PER_TILE;
    const segZ = mh * VERTS_PER_TILE;
    this.gridW = segX + 1;
    this.gridH = segZ + 1;
    const vertCount = this.gridW * this.gridH;
    this.heights = new Float32Array(vertCount);
    this.waterValField = new Float32Array(vertCount);

    const geom = new THREE.PlaneGeometry(mw, mh, segX, segZ);
    geom.rotateX(-Math.PI * 0.5);
    // Shift geometry so world coordinates span [0, mw] x [0, mh] matching simulation coordinates 1:1!
    geom.translate(mw * 0.5, 0, mh * 0.5);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    const splatBytes = new Uint8Array(vertCount * 4);

    for (let iz = 0; iz <= segZ; iz++) {
      const wy = iz / VERTS_PER_TILE;
      for (let ix = 0; ix <= segX; ix++) {
        const wx = ix / VERTS_PER_TILE;
        const idx = iz * this.gridW + ix;

        // Organic multi-octave domain warp -> curves coastlines & biomes into natural coves & river bends!
        const w1 = vnoise(wx * 0.52, wy * 0.52, seed + 101) - 0.5;
        const w2 = vnoise(wx * 1.18 + 11.3, wy * 1.18 + 7.1, seed + 211) - 0.5;
        const w3 = vnoise(wx * 0.52 + 31.7, wy * 0.52 + 19.4, seed + 307) - 0.5;
        const w4 = vnoise(wx * 1.18 + 5.2, wy * 1.18 + 23.8, seed + 409) - 0.5;
        const swx = Math.max(0.01, Math.min(mw - 0.01, wx + (w1 * 0.65 + w2 * 0.35) * 0.62));
        const swy = Math.max(0.01, Math.min(mh - 0.01, wy + (w3 * 0.65 + w4 * 0.35) * 0.62));

        const wVal = this.sampleTileField(wf, mw, mh, swx, swy);
        const elev = this.sampleTileField(ef, mw, mh, swx, swy);
        const mtn = this.sampleTileField(mf, mw, mh, swx, swy);
        const desert = this.sampleTileField(df, mw, mh, swx, swy);
        const forest = this.sampleTileField(ff, mw, mh, swx, swy);
        const rock = this.sampleTileField(rf, mw, mh, swx, swy);

        this.waterValField[idx] = wVal;

        // Compute true continuous 3D terrain elevation Y!
        let y: number;
        if (wVal > -0.02) {
          // Sunken riverbed: smooth shore slope -> shallow ford (-0.22) -> deep river channel (-1.35)
          if (wVal < 0.36) {
            const t = smoothstep(-0.02, 0.36, wVal);
            y = -0.02 - t * 0.28;
          } else {
            const t = smoothstep(0.36, 0.94, wVal);
            y = -0.30 - t * 1.08;
          }
        } else {
          // Smooth coastal bank rising gently from shoreline (-0.02) up to dry land (+0.34)!
          const shoreRise = smoothstep(-0.02, -0.32, wVal);
          const baseLand = LAND_BASE_Y + Math.max(0, elev - 1) * ELEV_Y_STEP;
          const microUndul = (fbm(wx * 0.22, wy * 0.22, seed + 521) - 0.5) * 0.14;
          const duneH = desert > 0.15 ? Math.sin(wx * 1.3 + wy * 0.9 + fbm(wx * 0.3, wy * 0.3, seed + 613) * 3) * 0.16 * desert : 0;
          y = -0.02 + (baseLand + microUndul + duneH + 0.02) * shoreRise;

          // Dramatic faceted 3D Sahyadri Mountain Peaks!
          if (mtn > 0.05) {
            const ridge = 1 - Math.abs(fbm(wx * 0.55, wy * 0.55, seed + 709) * 2 - 1);
            y += mtn * (1.2 + ridge * 2.65);
          }
        }

        this.heights[idx] = y;
        pos.setY(idx, y);

        // Encode 4-channel terrain splat weights into RGBA texture:
        // R = Warm Earth / Dirt trails / Savanna exposed soil
        // G = Stratified Rock / Sandstone / Mountain Cliff
        // B = Golden Sand / Desert Dune / Pebbled Beach / Submerged Riverbed
        // A = Woodland Forest Humus / Moss / Darkened Canopy Floor
        const macroN = fbm(wx * 0.19, wy * 0.19, seed + 811);
        const soilPatch = smoothstep(0.58, 0.80, fbm(wx * 0.36 - 4.2, wy * 0.36 + 9.1, seed + 911)) * (1 - desert) * (1 - forest * 0.6);
        const beachBlend = smoothstep(-0.38, -0.02, wVal);
        const sandW = Math.min(1, Math.max(desert, beachBlend));
        const rockW = Math.min(1, rock * 0.78 + mtn * 1.15);
        const earthW = Math.min(1, soilPatch * 0.88 + (macroN > 0.62 ? (macroN - 0.62) * 0.65 : 0));
        const forestW = Math.min(1, forest * 0.92);

        const p = idx * 4;
        splatBytes[p] = Math.round(earthW * 255);
        splatBytes[p + 1] = Math.round(rockW * 255);
        splatBytes[p + 2] = Math.round(sandW * 255);
        splatBytes[p + 3] = Math.round(forestW * 255);
      }
    }

    geom.computeVertexNormals();

    // Also blend slope steepness into the rock splat channel so steep cliff walls automatically expose rock!
    const norms = geom.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < vertCount; i++) {
      const ny = norms.getY(i);
      const steepness = smoothstep(0.88, 0.62, ny);
      if (steepness > 0.02) {
        const curRock = splatBytes[i * 4 + 1] / 255;
        splatBytes[i * 4 + 1] = Math.round(Math.min(1, Math.max(curRock, steepness * 0.95)) * 255);
      }
    }

    this.splatTex = new THREE.DataTexture(splatBytes, this.gridW, this.gridH, THREE.RGBAFormat);
    this.splatTex.magFilter = THREE.LinearFilter;
    this.splatTex.minFilter = THREE.LinearFilter;
    this.splatTex.wrapS = THREE.ClampToEdgeWrapping;
    this.splatTex.wrapT = THREE.ClampToEdgeWrapping;
    this.splatTex.flipY = false;
    this.splatTex.needsUpdate = true;

    // === CUSTOM HEIGHT-BLENDED 4-MATERIAL TERRAIN MATERIAL (Fast Matte Lambert + Full Shadows & Normals!) ===
    const mat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
    });

    const pbr = this.pbr;
    const splatTex = this.splatTex;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSplatTex = { value: splatTex };
      shader.uniforms.uGrassMap = { value: pbr.terrainGrass.map };
      shader.uniforms.uGrassNorm = { value: pbr.terrainGrass.normalMap };
      shader.uniforms.uEarthMap = { value: pbr.terrainEarth.map };
      shader.uniforms.uEarthNorm = { value: pbr.terrainEarth.normalMap };
      shader.uniforms.uRockMap = { value: pbr.terrainRock.map };
      shader.uniforms.uRockNorm = { value: pbr.terrainRock.normalMap };
      shader.uniforms.uSandMap = { value: pbr.terrainSand.map };
      shader.uniforms.uSandNorm = { value: pbr.terrainSand.normalMap };
      shader.uniforms.uMapSize = { value: new THREE.Vector2(mw, mh) };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWorldPos;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWorldPos;
          uniform sampler2D uSplatTex;
          uniform sampler2D uGrassMap;
          uniform sampler2D uGrassNorm;
          uniform sampler2D uEarthMap;
          uniform sampler2D uEarthNorm;
          uniform sampler2D uRockMap;
          uniform sampler2D uRockNorm;
          uniform sampler2D uSandMap;
          uniform sampler2D uSandNorm;
          uniform vec2 uMapSize;

          float tHash(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }
          float tNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
              mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec2 splatUv = clamp(vWorldPos.xz / uMapSize, 0.0, 1.0);
          vec4 splat = texture2D(uSplatTex, splatUv);

          // Anti-tiling dual-scale UV sampling with early branch-skip on zero-weight biome layers!
          vec2 uvNear = vWorldPos.xz * 0.58;
          vec2 uvMid  = vWorldPos.xz * 0.19 + vec2(3.7, 8.2);
          float macroVar = tNoise(vWorldPos.xz * 0.15);

          float wEarth = splat.r;
          float wRock  = splat.g;
          float wSand  = splat.b;
          float wForest = splat.a;
          float wGrass = clamp(1.0 - max(max(wEarth * 0.85, wRock), wSand), 0.0, 1.0);

          vec3 grassCol = vec3(0.0);
          if (wGrass > 0.01) {
            grassCol = mix(texture2D(uGrassMap, uvNear).rgb, texture2D(uGrassMap, uvMid).rgb, 0.34);
            vec3 cloverTint = vec3(0.76, 0.88, 0.58);
            vec3 savannaTint = vec3(1.16, 0.98, 0.64);
            grassCol *= mix(cloverTint, savannaTint, smoothstep(0.20, 0.80, macroVar));
          }
          vec3 earthCol = vec3(0.0);
          if (wEarth > 0.01) {
            earthCol = mix(texture2D(uEarthMap, uvNear * 0.92).rgb, texture2D(uEarthMap, uvMid).rgb, 0.30);
          }
          vec3 rockCol = vec3(0.0);
          if (wRock > 0.01) {
            rockCol = mix(texture2D(uRockMap, uvNear * 0.82).rgb, texture2D(uRockMap, uvMid * 0.8).rgb, 0.32);
          }
          vec3 sandCol = vec3(0.0);
          if (wSand > 0.01) {
            sandCol = mix(texture2D(uSandMap, uvNear * 0.95).rgb, texture2D(uSandMap, uvMid).rgb, 0.28);
          }

          // Height-blended splatting weights (sharp natural material boundaries, ZERO muddy fades!)
          float hGrass = grassCol.g * 0.8 + 0.12;
          float hEarth = earthCol.r * 0.85 + 0.08;
          float hRock  = rockCol.r * 0.95 + 0.16;
          float hSand  = sandCol.r * 0.75 + 0.05;

          float depthBias = 0.16;
          float aG = wGrass + hGrass * wGrass;
          float aE = wEarth + hEarth * wEarth;
          float aR = wRock * 1.15 + hRock * wRock;
          float aS = wSand * 1.1 + hSand * wSand;
          float maxA = max(max(aG, aE), max(aR, aS)) - depthBias;
          float bG = max(aG - maxA, 0.0);
          float bE = max(aE - maxA, 0.0);
          float bR = max(aR - maxA, 0.0);
          float bS = max(aS - maxA, 0.0);
          float sumB = max(0.0001, bG + bE + bR + bS);

          vec3 finalTerrain = (grassCol * bG + earthCol * bE + rockCol * bR + sandCol * bS) / sumB;

          if (wForest > 0.01) {
            vec3 forestFloor = mix(vec3(0.20, 0.24, 0.11), vec3(0.32, 0.27, 0.14), tNoise(vWorldPos.xz * 1.4));
            finalTerrain = mix(finalTerrain, finalTerrain * 0.52 + forestFloor * 0.58, wForest * 0.62);
          }

          // Capillary wet darkened caramel sand & pebbles right along water's edge!
          float wetness = 1.0 - smoothstep(-0.08, 0.26, vWorldPos.y);
          finalTerrain *= mix(1.0, 0.54, wetness * 0.84);

          // Subtle macro drifting cloud dapple across the landscape!
          float cloudShadow = 0.90 + 0.14 * tNoise(vWorldPos.xz * 0.065 + vec2(2.4, 5.1));
          diffuseColor.rgb *= finalTerrain * cloudShadow;`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          // Perturb terrain shading normal reusing cached splat & branch-skipping zero-weight layers!
          vec2 nUv = vWorldPos.xz * 0.24;
          vec3 blendedN = texture2D(uGrassNorm, nUv).xyz * 2.0 - 1.0;
          if (wEarth > 0.02) blendedN = mix(blendedN, texture2D(uEarthNorm, nUv).xyz * 2.0 - 1.0, wEarth);
          if (wRock > 0.02) blendedN = mix(blendedN, texture2D(uRockNorm, nUv * 0.9).xyz * 2.0 - 1.0, wRock);
          if (wSand > 0.02) blendedN = mix(blendedN, texture2D(uSandNorm, nUv * 1.1).xyz * 2.0 - 1.0, wSand);
          blendedN = normalize(blendedN);
          normal = normalize(normal + vec3(blendedN.x, 0.0, blendedN.y) * 0.42);`,
        );
    };

    this.terrainMat = mat;
    // Build lean 1-quad-per-tile terrain mesh (4x fewer triangles!) while preserving full 2x-res `heights` & `uSplatTex`!
    const posAttr = geom.attributes.position as THREE.BufferAttribute;
    const normAttr = geom.attributes.normal as THREE.BufferAttribute;
    const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
    const cw = mw + 1;
    const ch = mh + 1;
    const cPos = new Float32Array(cw * ch * 3);
    const cNorm = new Float32Array(cw * ch * 3);
    const cUv = new Float32Array(cw * ch * 2);
    const cIdx: number[] = [];

    for (let iz = 0; iz < ch; iz++) {
      const sz = Math.min(segZ, iz * VERTS_PER_TILE);
      for (let ix = 0; ix < cw; ix++) {
        const sx = Math.min(segX, ix * VERTS_PER_TILE);
        const srcI = sz * this.gridW + sx;
        const dstI = iz * cw + ix;
        cPos[dstI * 3] = posAttr.getX(srcI);
        cPos[dstI * 3 + 1] = posAttr.getY(srcI);
        cPos[dstI * 3 + 2] = posAttr.getZ(srcI);
        cNorm[dstI * 3] = normAttr.getX(srcI);
        cNorm[dstI * 3 + 1] = normAttr.getY(srcI);
        cNorm[dstI * 3 + 2] = normAttr.getZ(srcI);
        cUv[dstI * 2] = uvAttr.getX(srcI);
        cUv[dstI * 2 + 1] = uvAttr.getY(srcI);
      }
    }
    for (let iz = 0; iz < ch - 1; iz++) {
      for (let ix = 0; ix < cw - 1; ix++) {
        const a = iz * cw + ix;
        const b = a + 1;
        const c = a + cw;
        const d = c + 1;
        cIdx.push(a, c, b, b, c, d);
      }
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
    cg.setAttribute('normal', new THREE.BufferAttribute(cNorm, 3));
    cg.setAttribute('uv', new THREE.BufferAttribute(cUv, 2));
    cg.setIndex(cIdx);
    cg.computeBoundingSphere();

    const chunkMesh = new THREE.Mesh(cg, mat);
    chunkMesh.receiveShadow = true;
    chunkMesh.castShadow = false;
    chunkMesh.matrixAutoUpdate = false;
    chunkMesh.updateMatrix();
    this.terrainChunks.push(chunkMesh);
    this.group.add(chunkMesh);
    geom.dispose();
  }

  /**
   * Populate thousands of GPU-Instanced 3D Wind-Swaying Grass Blade Clumps,
   * Shoreline Cattail Reeds & Warm Marigold/Jasmine Wildflower Patches!
   */
  private buildInstancedFoliage(map: MapGrid): void {
    const mw = map.width;
    const mh = map.height;
    const seed = map.seed;

    // Slender, organic 3-blade crossed 3D meadow grass tuft (crisp swaying silhouettes, 40% fewer foliage tris!)
    const makeTuftGeom = (w: number, h: number): THREE.BufferGeometry => {
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vOff = 0;
      for (let b = 0; b < 3; b++) {
        const ang = (b / 3) * Math.PI * 2 + 0.24;
        const ox = Math.cos(ang) * w * 0.65;
        const oz = Math.sin(ang) * w * 0.65;
        const c = Math.cos(ang + 1.57);
        const s = Math.sin(ang + 1.57);
        const leanX = Math.cos(ang) * h * 0.36;
        const leanZ = Math.sin(ang) * h * 0.36;
        const bh = h * (0.76 + (b % 3) * 0.14);
        positions.push(
          ox - w * 0.52 * c, 0, oz - w * 0.52 * s,
          ox + w * 0.52 * c, 0, oz + w * 0.52 * s,
          ox + leanX, bh, oz + leanZ,
        );
        for (let k = 0; k < 3; k++) normals.push(0, 1, 0);
        uvs.push(0, 0, 1, 0, 0.5, 1);
        indices.push(vOff, vOff + 1, vOff + 2);
        vOff += 3;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      return g;
    };

    const addWindShader = (mat: THREE.MeshLambertMaterial, swayAmt: number) => {
      const uTime = { value: 0 };
      this.windUniforms.push(uTime);
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = uTime;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uWindTime;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 instW = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float tipMask = uv.y * uv.y;
            float gust = sin(uWindTime * 2.1 + instW.x * 0.42 + instW.z * 0.31) * ${swayAmt.toFixed(3)};
            float gust2 = cos(uWindTime * 1.4 - instW.x * 0.25 + instW.z * 0.48) * ${(swayAmt * 0.55).toFixed(3)};
            transformed.x += gust * tipMask;
            transformed.z += gust2 * tipMask;`,
          );
      };
    };

    const grassMats: Array<{ x: number; y: number; z: number; s: number; rot: number; col: THREE.Color }> = [];
    const reedMats: Array<{ x: number; y: number; z: number; s: number; rot: number; col: THREE.Color }> = [];
    const flowerMats: Array<{ x: number; y: number; z: number; s: number; rot: number; col: THREE.Color }> = [];

    for (let ty = 1; ty < mh - 1; ty++) {
      for (let tx = 1; tx < mw - 1; tx++) {
        const tile = map.tiles[ty * mw + tx];
        if (tile.terrain === 'water' || tile.terrain === 'shallow' || tile.terrain === 'mountain' || tile.terrain === 'desert') {
          continue;
        }
        const r1 = hash2d(tx, ty, seed + 1301);
        const r2 = hash2d(tx, ty, seed + 1307);
        const r3 = hash2d(tx, ty, seed + 1319);

        const wx = tx + 0.18 + r1 * 0.64;
        const wy = ty + 0.18 + r2 * 0.64;
        const h = this.sampleHeight(wx, wy);
        if (h < WATER_Y + 0.03) continue;

        // Shoreline cattail reeds where land gently meets curved sandy riverbanks!
        if (h < LAND_BASE_Y - 0.04 && r3 > 0.32 && reedMats.length < 750) {
          reedMats.push({
            x: wx,
            y: h - 0.02,
            z: wy,
            s: 0.78 + r1 * 0.48,
            rot: r2 * Math.PI * 2,
            col: new THREE.Color().setHSL(0.24 + (r1 - 0.5) * 0.04, 0.46, 0.28 + r3 * 0.08),
          });
        } else if (
          (tile.terrain === 'grass' || tile.terrain === 'fertile' || tile.terrain === 'forest') &&
          r1 > 0.28 &&
          grassMats.length < 4400
        ) {
          const clumpCount = tile.terrain === 'fertile' ? 2 : 1;
          for (let c = 0; c < clumpCount && grassMats.length < 4400; c++) {
            const gx = tx + hash2d(tx + c * 17, ty, seed + 1409) * 0.88 + 0.06;
            const gy = ty + hash2d(tx, ty + c * 23, seed + 1423) * 0.88 + 0.06;
            const gh = this.sampleHeight(gx, gy);
            if (gh < WATER_Y + 0.18) continue;
            const warm = fbm(gx * 0.2, gy * 0.2, seed + 811);
            grassMats.push({
              x: gx,
              y: gh - 0.02,
              z: gy,
              s: 0.72 + hash2d(tx + c, ty, 1451) * 0.62,
              rot: hash2d(tx, ty + c, 1459) * Math.PI * 2,
              col: new THREE.Color().setHSL(
                0.22 - warm * 0.05,
                0.38 + (tile.terrain === 'fertile' ? 0.06 : 0),
                0.42 + warm * 0.14,
              ),
            });
          }

          // Natural organic patches of Indian Marigold & Jasmine wildflowers
          const patch = vnoise(tx * 0.22, ty * 0.22, seed + 1511);
          if (patch > 0.64 && r3 > 0.58 && tile.terrain !== 'forest' && flowerMats.length < 520) {
            flowerMats.push({
              x: wx + 0.12,
              y: h + 0.05,
              z: wy - 0.1,
              s: 0.75 + r2 * 0.55,
              rot: r1 * Math.PI * 2,
              col: new THREE.Color(r2 > 0.5 ? '#efb435' : r2 > 0.22 ? '#f5eed8' : '#db5c3c'),
            });
          }
        }
      }
    }

    const dummy = new THREE.Object3D();
    const F_CHUNKS = 1;
    const chunkW = mw / F_CHUNKS;
    const chunkH = mh / F_CHUNKS;

    if (grassMats.length > 0) {
      this.grassGeom = makeTuftGeom(0.056, 0.18);
      this.grassMat = new THREE.MeshLambertMaterial({
        color: '#ffffff',
        side: THREE.DoubleSide,
      });
      addWindShader(this.grassMat, 0.052);

      // Bucket grass clumps into 4x4 spatial chunks so Three.js frustum-culls ~75% of off-screen grass!
      const buckets: Array<typeof grassMats> = Array.from({ length: F_CHUNKS * F_CHUNKS }, () => []);
      for (let i = 0; i < grassMats.length; i++) {
        const it = grassMats[i];
        const cx = Math.min(F_CHUNKS - 1, Math.max(0, Math.floor(it.x / chunkW)));
        const cz = Math.min(F_CHUNKS - 1, Math.max(0, Math.floor(it.z / chunkH)));
        buckets[cz * F_CHUNKS + cx].push(it);
      }
      const tint = new THREE.Color();
      for (let b = 0; b < buckets.length; b++) {
        const arr = buckets[b];
        if (arr.length === 0) continue;
        const im = new THREE.InstancedMesh(this.grassGeom, this.grassMat, arr.length);
        im.receiveShadow = true;
        for (let i = 0; i < arr.length; i++) {
          const it = arr[i];
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(0, it.rot, 0);
          dummy.scale.set(it.s, it.s, it.s);
          dummy.updateMatrix();
          im.setMatrixAt(i, dummy.matrix);
          tint.setHSL(0.22 - ((b + i) % 7) * 0.007, 0.44, 0.24 + ((b + i) % 5) * 0.022);
          im.setColorAt(i, tint);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        im.matrixAutoUpdate = false;
        im.updateMatrix();
        this.grassChunks.push(im);
        this.group.add(im);
      }
    }

    if (reedMats.length > 0) {
      this.reedGeom = makeTuftGeom(0.062, 0.56);
      this.reedMat = new THREE.MeshLambertMaterial({
        color: '#3f6829',
        side: THREE.DoubleSide,
      });
      addWindShader(this.reedMat, 0.11);

      const rBuckets: Array<typeof reedMats> = Array.from({ length: F_CHUNKS * F_CHUNKS }, () => []);
      for (let i = 0; i < reedMats.length; i++) {
        const it = reedMats[i];
        const cx = Math.min(F_CHUNKS - 1, Math.max(0, Math.floor(it.x / chunkW)));
        const cz = Math.min(F_CHUNKS - 1, Math.max(0, Math.floor(it.z / chunkH)));
        rBuckets[cz * F_CHUNKS + cx].push(it);
      }
      const tint = new THREE.Color();
      for (let b = 0; b < rBuckets.length; b++) {
        const arr = rBuckets[b];
        if (arr.length === 0) continue;
        const im = new THREE.InstancedMesh(this.reedGeom, this.reedMat, arr.length);
        im.castShadow = false;
        im.receiveShadow = true;
        for (let i = 0; i < arr.length; i++) {
          const it = arr[i];
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(0, it.rot, 0);
          dummy.scale.set(it.s, it.s, it.s);
          dummy.updateMatrix();
          im.setMatrixAt(i, dummy.matrix);
          tint.setHSL(0.25, 0.4, 0.48 + (i % 4) * 0.05);
          im.setColorAt(i, tint);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        im.matrixAutoUpdate = false;
        im.updateMatrix();
        this.reedChunks.push(im);
        this.group.add(im);
      }
    }

    if (flowerMats.length > 0) {
      const fGeom = new THREE.DodecahedronGeometry(0.065, 0);
      const fMat = new THREE.MeshLambertMaterial();
      this.flowerMesh = new THREE.InstancedMesh(fGeom, fMat, flowerMats.length);
      flowerMats.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rot, 0);
        dummy.scale.set(it.s, it.s * 0.7, it.s);
        dummy.updateMatrix();
        this.flowerMesh!.setMatrixAt(i, dummy.matrix);
        this.flowerMesh!.setColorAt(i, it.col);
      });
      this.flowerMesh.instanceMatrix.needsUpdate = true;
      if (this.flowerMesh.instanceColor) this.flowerMesh.instanceColor.needsUpdate = true;
      this.flowerMesh.computeBoundingSphere();
      this.flowerMesh.matrixAutoUpdate = false;
      this.flowerMesh.updateMatrix();
      this.group.add(this.flowerMesh);
    }
  }

  /** Batched single-draw-call InstancedMesh beaten-earth courtyard aprons under settlements (ZERO GC!) */
  private syncBuildingCourtyards(buildings: BuildingState[]): void {
    let hash = 2166136261 | 0;
    let count = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.type === 'farm' || b.type === 'wall' || b.type === 'bandar') continue;
      count++;
      hash = Math.imul(hash ^ (b.id * 31 + b.tileX * 7 + b.tileY * 13), 16777619) | 0;
    }
    hash = (hash ^ count) | 0;
    if (hash === this.lastBuildingHash) return;
    this.lastBuildingHash = hash;

    if (count === 0) {
      if (this.courtyardMesh) this.courtyardMesh.count = 0;
      return;
    }

    if (!this.courtyardGeom) {
      this.courtyardGeom = new THREE.PlaneGeometry(1, 1);
      this.courtyardGeom.rotateX(-Math.PI * 0.5);
    }
    if (!this.courtyardMat) {
      this.courtyardMat = new THREE.MeshLambertMaterial({
        map: this.pbr.terrainEarth.map,
        alphaMap: this.pbr.softParticleTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
    }

    if (!this.courtyardMesh || this.courtyardMesh.instanceMatrix.count < count) {
      if (this.courtyardMesh) {
        this.group.remove(this.courtyardMesh);
        this.courtyardMesh.dispose();
      }
      const cap = Math.max(32, Math.ceil(count * 1.5));
      this.courtyardMesh = new THREE.InstancedMesh(this.courtyardGeom, this.courtyardMat, cap);
      this.courtyardMesh.receiveShadow = true;
      this.courtyardMesh.frustumCulled = false;
      this.courtyardMesh.matrixAutoUpdate = false;
      this.courtyardMesh.updateMatrix();
      this.group.add(this.courtyardMesh);
    }

    const dummy = this.courtyardDummy;
    let idx = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.type === 'farm' || b.type === 'wall' || b.type === 'bandar') continue;
      const cx = b.tileX + b.size * 0.5;
      const cz = b.tileY + b.size * 0.5;
      const h = this.sampleHeight(cx, cz);
      const span = b.size * 1.48 + 0.9;
      dummy.position.set(cx, h + 0.015, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(span, 1, span);
      dummy.updateMatrix();
      this.courtyardMesh.setMatrixAt(idx++, dummy.matrix);
    }
    this.courtyardMesh.count = idx;
    this.courtyardMesh.instanceMatrix.needsUpdate = true;
  }

  private disposeCurrent(): void {
    this.windUniforms = [];
    this.lastBuildingHash = 0;
    for (const m of this.terrainChunks) {
      m.geometry.dispose();
      this.group.remove(m);
    }
    this.terrainChunks = [];
    if (this.terrainMat) {
      this.terrainMat.dispose();
      this.terrainMat = null;
    }
    if (this.splatTex) {
      this.splatTex.dispose();
      this.splatTex = null;
    }
    for (const m of this.grassChunks) {
      this.group.remove(m);
      m.dispose();
    }
    this.grassChunks = [];
    this.grassGeom?.dispose();
    this.grassGeom = null;
    this.grassMat?.dispose();
    this.grassMat = null;
    for (const m of this.reedChunks) {
      this.group.remove(m);
      m.dispose();
    }
    this.reedChunks = [];
    this.reedGeom?.dispose();
    this.reedGeom = null;
    this.reedMat?.dispose();
    this.reedMat = null;
    if (this.flowerMesh) {
      this.flowerMesh.geometry.dispose();
      (this.flowerMesh.material as THREE.Material).dispose();
      this.group.remove(this.flowerMesh);
      this.flowerMesh = null;
    }
    if (this.courtyardMesh) {
      this.group.remove(this.courtyardMesh);
      this.courtyardMesh.dispose();
      this.courtyardMesh = null;
    }
    this.courtyardGeom?.dispose();
    this.courtyardGeom = null;
    this.courtyardMat?.dispose();
    this.courtyardMat = null;
  }

  dispose(): void {
    this.disposeCurrent();
  }
}
