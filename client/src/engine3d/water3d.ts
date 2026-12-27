import * as THREE from 'three';
import { UNITS, type MapGrid, type ResourceNode, type UnitState } from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

const PDE_RES_PER_TILE = 2;
const BATH_RES_PER_TILE = 4;

const WATER_VERT_GLSL = `
varying vec3 vWorldPos;
varying vec2 vMapUv;
uniform vec2 uMapSize;
uniform float uTime;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Ultra-gentle broad river swell (keeps shoreline intersections completely rock-steady!)
  float swell =
    sin(wp.x * 0.65 + wp.z * 0.42 - uTime * 0.72) * 0.0055 +
    cos(wp.x * 0.45 - wp.z * 0.78 - uTime * 0.85) * 0.0040;
  wp.y += swell;
  vWorldPos = wp.xyz;
  vMapUv = wp.xz / uMapSize;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG_GLSL = `
precision highp float;

varying vec3 vWorldPos;
varying vec2 vMapUv;

uniform sampler2D uDepthTex;    // R: normalized depth [0..1] derived from real 3D terrain mesh!
uniform sampler2D uPdeTex;      // R: PDE height, G: PDE velocity (live ship wakes & splashes!)
uniform sampler2D uWaterNormal; // 512x512 GPU-mipmapped seamless liquid wave normal map!
uniform vec2 uPdeTexel;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uZoom;
uniform float uDesertBiome;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 evalSkyReflection(vec3 R, vec3 L) {
  // Serene, smooth atmospheric Indian afternoon sky gradient — ZERO blotchy white cloud streaks or flickering bands!
  float elev = clamp(R.y, 0.0, 1.0);
  vec3 zenith = vec3(0.08, 0.26, 0.46);
  vec3 midSky = vec3(0.20, 0.44, 0.60);
  vec3 horizon = vec3(0.56, 0.67, 0.69);
  vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.36, elev));
  sky = mix(sky, zenith, smoothstep(0.32, 0.90, elev));
  // Subtle warm golden atmospheric glow toward the sun direction (smooth broad halo, never blinding white!)
  float sunAlign = pow(max(dot(normalize(R), L), 0.0), 6.0);
  sky += vec3(0.24, 0.18, 0.09) * sunAlign;
  return sky;
}

void main() {
  if (vMapUv.x < 0.0 || vMapUv.y < 0.0 || vMapUv.x > 1.0 || vMapUv.y > 1.0) discard;

  float depth = texture2D(uDepthTex, vMapUv).r;
  if (depth <= 0.003) discard;

  vec2 wp = vWorldPos.xz;

  // 1. Live 2D Shallow-Water PDE heightfield gradient (real ship Kelvin wakes & wading splashes!)
  vec2 pdeC = texture2D(uPdeTex, vMapUv).rg * 2.0 - 1.0;
  vec2 st = uPdeTexel * 1.45;
  float hTL = texture2D(uPdeTex, vMapUv + vec2(-st.x, -st.y)).r * 2.0 - 1.0;
  float hT  = texture2D(uPdeTex, vMapUv + vec2( 0.0,  -st.y)).r * 2.0 - 1.0;
  float hTR = texture2D(uPdeTex, vMapUv + vec2( st.x, -st.y)).r * 2.0 - 1.0;
  float hL  = texture2D(uPdeTex, vMapUv + vec2(-st.x,  0.0 )).r * 2.0 - 1.0;
  float hR  = texture2D(uPdeTex, vMapUv + vec2( st.x,  0.0 )).r * 2.0 - 1.0;
  float hBL = texture2D(uPdeTex, vMapUv + vec2(-st.x,  st.y)).r * 2.0 - 1.0;
  float hB  = texture2D(uPdeTex, vMapUv + vec2( 0.0,   st.y)).r * 2.0 - 1.0;
  float hBR = texture2D(uPdeTex, vMapUv + vec2( st.x,  st.y)).r * 2.0 - 1.0;
  vec2 pdeSlope = vec2(
    (hTR + 2.0 * hR + hBR) - (hTL + 2.0 * hL + hBL),
    (hBL + 2.0 * hB + hBR) - (hTL + 2.0 * hT + hTR)
  ) * 0.24;
  float pdeHeight = abs(pdeC.r);

  // 2. Silky Band-Limited Dual-Scrolling Liquid Wave Normal Maps (ZERO Shimmering or Specular Glitter!)
  vec2 uv1 = wp * 0.082 + vec2(uTime * 0.0085, uTime * 0.0045);
  vec2 uv2 = wp * 0.118 + vec2(-uTime * 0.0065, uTime * 0.0075) + vec2(0.41, 0.73);
  vec3 n1 = texture2D(uWaterNormal, uv1).rgb * 2.0 - 1.0;
  vec3 n2 = texture2D(uWaterNormal, uv2).rgb * 2.0 - 1.0;

  float shoalDamp = mix(0.24, 1.0, smoothstep(0.03, 0.34, depth));
  vec2 rippleSlope = (n1.xy * 0.56 + n2.xy * 0.44) * 0.095 * shoalDamp;
  vec2 totalSlope = rippleSlope + pdeSlope * 0.42;
  vec3 N = normalize(vec3(-totalSlope.x, 1.0, -totalSlope.y));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  // 3. Crystal-Clear Calm Shallows + Optical Beer-Lambert Deep Jewel River Absorption!
  // Uses strictly GPU-mipmapped broad swell shading (ZERO flickering procedural Worley caustic blobs!)
  float gentleCaustic = clamp(0.5 + (n1.x - n2.y) * 0.38, 0.0, 1.0) * exp(-depth * 2.8) * smoothstep(0.02, 0.16, depth);

  vec3 shallowJewel = mix(vec3(0.11, 0.45, 0.44), vec3(0.15, 0.52, 0.49), uDesertBiome);
  vec3 deepRoyal = mix(vec3(0.03, 0.17, 0.31), vec3(0.04, 0.22, 0.34), uDesertBiome);

  float optDepth = 1.0 - exp(-depth * 3.0);
  // Subtle serene subsurface emerald depth modulation
  float sss = clamp((n1.x + n2.y) * 0.5 + 0.5, 0.0, 1.0) * smoothstep(0.18, 0.74, depth);
  vec3 bodyCol = mix(shallowJewel, deepRoyal, smoothstep(0.06, 0.65, depth));
  bodyCol += vec3(0.02, 0.12, 0.15) * sss * 0.32;
  bodyCol += vec3(0.16, 0.26, 0.24) * gentleCaustic * 0.32;

  // Subtle ambient bank-shadow darkening near shorelines grounds the river naturally into terrain!
  float bankAO = mix(0.84, 1.0, smoothstep(0.0, 0.20, depth));
  bodyCol *= bankAO;

  // 4. Serene Satin Fresnel Reflection (Calm Indian Afternoon Sky — ZERO Harsh White Glare!)
  float ndotv = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 skyCol = evalSkyReflection(R, L);

  float ndotl = max(dot(N, L), 0.0);
  vec3 waterCol = mix(bodyCol * (0.78 + ndotl * 0.32), skyCol, clamp(fresnel * 0.20, 0.03, 0.16));

  // 5. Ultra-Broad Matte-Satin Golden Sunlight Warmth (ZERO Sharp Specular Sparkles or Shimmering!)
  vec3 H = normalize(L + V);
  float ndoth = max(dot(N, H), 0.0);
  float sunSheen = pow(ndoth, 7.5) * 0.055;
  waterCol += vec3(1.0, 0.94, 0.80) * sunSheen * smoothstep(0.05, 0.25, depth);

  // 6. Calm Low-Frequency Shoreline Whisper & Dynamic Ship Kelvin Wake Foam (ZERO High-Frequency Noise!)
  float softWave = vnoise(wp * 0.85 + vec2(uTime * 0.035, -uTime * 0.025));
  float shoreLap = smoothstep(0.55, 0.96, sin(depth * 26.0 - uTime * 0.9 + softWave * 2.4) * 0.5 + 0.5)
                 * smoothstep(0.09, 0.015, depth) * (0.45 + softWave * 0.55);
  float wakeFoam = smoothstep(0.24, 0.65, pdeHeight) * (0.55 + softWave * 0.45) * 0.52;
  float totalFoam = clamp(shoreLap * 0.22 + wakeFoam, 0.0, 0.58);
  waterCol = mix(waterCol, vec3(0.88, 0.94, 0.95), totalFoam);

  // Glass-clear shallow water transition fading smoothly to 0.0 right at the wet shoreline!
  float alpha = clamp(
    smoothstep(0.004, 0.095, depth) * mix(0.32, 0.93, optDepth) +
    totalFoam * 0.44 +
    fresnel * 0.16 * smoothstep(0.01, 0.08, depth),
    0.0,
    0.95
  );
  gl_FragColor = vec4(waterCol, alpha);
}
`;

/**
 * Real-Time 3D Physics Water Surface (2D Shallow-Water Wave PDE + Custom GLSL Optical Shader):
 * - Intersects naturally with the real 3D riverbed terrain at y = WATER_Y!
 * - Sailing ships carve real V-shaped Kelvin wakes; wading elephants & soldiers ripple river fords!
 */
export class Water3D {
  readonly group = new THREE.Group();
  private mapSeed = -1;
  private mapPreset = '';

  private pdeW = 0;
  private pdeH = 0;
  private hPrev: Float32Array | null = null;
  private hCurr: Float32Array | null = null;
  private hNext: Float32Array | null = null;
  private depthGrid: Float32Array | null = null;
  private pdeBytes: Uint8Array | null = null;
  private simAccum = 0;

  private waterMesh: THREE.Mesh | null = null;
  private waterMat: THREE.ShaderMaterial | null = null;
  private depthTex: THREE.DataTexture | null = null;
  private pdeTex: THREE.DataTexture | null = null;
  private lotusMesh: THREE.InstancedMesh | null = null;

  constructor(private readonly pbr: PbrTextureLibrary) {}

  ensureMap(map: MapGrid, terrain3d: Terrain3D, sunDir: THREE.Vector3): void {
    if (this.mapSeed === map.seed && this.mapPreset === map.preset && this.waterMesh) return;
    this.disposeCurrent();
    this.mapSeed = map.seed;
    this.mapPreset = map.preset;

    const mw = map.width;
    const mh = map.height;
    const bw = mw * BATH_RES_PER_TILE;
    const bh = mh * BATH_RES_PER_TILE;
    this.pdeW = mw * PDE_RES_PER_TILE;
    this.pdeH = mh * PDE_RES_PER_TILE;

    const pdeN = this.pdeW * this.pdeH;
    this.hPrev = new Float32Array(pdeN);
    this.hCurr = new Float32Array(pdeN);
    this.hNext = new Float32Array(pdeN);
    this.depthGrid = new Float32Array(pdeN);
    this.pdeBytes = new Uint8Array(pdeN * 4);
    for (let i = 0; i < pdeN; i++) {
      this.pdeBytes[i * 4] = 128;
      this.pdeBytes[i * 4 + 1] = 128;
      this.pdeBytes[i * 4 + 2] = 0;
      this.pdeBytes[i * 4 + 3] = 255;
    }

    // Bake true 3D bathymetric depth texture directly from Terrain3D's submerged riverbed!
    const depthBytes = new Uint8Array(bw * bh * 4);
    for (let y = 0; y < bh; y++) {
      const wy = (y + 0.5) / BATH_RES_PER_TILE;
      for (let x = 0; x < bw; x++) {
        const wx = (x + 0.5) / BATH_RES_PER_TILE;
        const dMeters = terrain3d.sampleWaterDepth(wx, wy); // 0..1.38 world units
        const dNorm = Math.max(0, Math.min(1, dMeters / 1.32));
        const p = (y * bw + x) * 4;
        depthBytes[p] = Math.round(dNorm * 255);
        depthBytes[p + 1] = 0;
        depthBytes[p + 2] = 0;
        depthBytes[p + 3] = 255;

        if ((x & 1) === 0 && (y & 1) === 0) {
          this.depthGrid[(y >> 1) * this.pdeW + (x >> 1)] = dNorm;
        }
      }
    }

    this.depthTex = new THREE.DataTexture(depthBytes, bw, bh, THREE.RGBAFormat);
    this.depthTex.magFilter = THREE.LinearFilter;
    this.depthTex.minFilter = THREE.LinearFilter;
    this.depthTex.flipY = false;
    this.depthTex.needsUpdate = true;

    this.pdeTex = new THREE.DataTexture(this.pdeBytes, this.pdeW, this.pdeH, THREE.RGBAFormat);
    this.pdeTex.magFilter = THREE.LinearFilter;
    this.pdeTex.minFilter = THREE.LinearFilter;
    this.pdeTex.flipY = false;
    this.pdeTex.needsUpdate = true;

    const geom = new THREE.PlaneGeometry(mw, mh, Math.min(160, mw * 2), Math.min(160, mh * 2));
    geom.rotateX(-Math.PI * 0.5);
    geom.translate(mw * 0.5, WATER_Y, mh * 0.5);

    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT_GLSL,
      fragmentShader: WATER_FRAG_GLSL,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uDepthTex: { value: this.depthTex },
        uPdeTex: { value: this.pdeTex },
        uWaterNormal: { value: this.pbr.waterNormalMap },
        uMapSize: { value: new THREE.Vector2(mw, mh) },
        uPdeTexel: { value: new THREE.Vector2(1 / this.pdeW, 1 / this.pdeH) },
        uSunDir: { value: sunDir.clone() },
        uTime: { value: 0 },
        uZoom: { value: 1.0 },
        uDesertBiome: { value: map.preset === 'thar_frontier' ? 1.0 : 0.0 },
      },
    });

    this.waterMesh = new THREE.Mesh(geom, this.waterMat);
    this.waterMesh.renderOrder = 2;
    this.group.add(this.waterMesh);

    // Floating 3D Indian Pink Lotus Blossoms & Lily Pads on calm river bays!
    if (map.preset !== 'thar_frontier') {
      const spots: Array<[number, number]> = [];
      for (let ty = 3; ty < mh - 3; ty++) {
        for (let tx = 3; tx < mw - 3; tx++) {
          if (map.tiles[ty * mw + tx].terrain !== 'water') continue;
          const h = (((tx * 73856093) ^ (ty * 19349663) ^ 505) >>> 0) / 4294967296;
          if (h > 0.94 && spots.length < 90) {
            spots.push([tx + 0.5, ty + 0.5]);
          }
        }
      }
      if (spots.length > 0) {
        const padGeom = new THREE.CylinderGeometry(0.18, 0.18, 0.02, 10);
        const padMat = new THREE.MeshStandardMaterial({ color: '#2b6a35', roughness: 0.65 });
        this.lotusMesh = new THREE.InstancedMesh(padGeom, padMat, spots.length);
        const dummy = new THREE.Object3D();
        spots.forEach(([lx, lz], i) => {
          dummy.position.set(lx, WATER_Y + 0.02, lz);
          dummy.rotation.set(0, i * 1.1, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this.lotusMesh!.setMatrixAt(i, dummy.matrix);
        });
        this.lotusMesh.instanceMatrix.needsUpdate = true;
        this.group.add(this.lotusMesh);
      }
    }
  }

  injectImpulse(wx: number, wy: number, strength: number, radiusTiles = 0.85): void {
    if (!this.hCurr || !this.depthGrid) return;
    const cx = wx * PDE_RES_PER_TILE;
    const cy = wy * PDE_RES_PER_TILE;
    const rCells = Math.max(1, Math.ceil(radiusTiles * PDE_RES_PER_TILE));
    const minX = Math.max(1, Math.floor(cx - rCells));
    const maxX = Math.min(this.pdeW - 2, Math.ceil(cx + rCells));
    const minY = Math.max(1, Math.floor(cy - rCells));
    const maxY = Math.min(this.pdeH - 2, Math.ceil(cy + rCells));
    for (let y = minY; y <= maxY; y++) {
      const row = y * this.pdeW;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (this.depthGrid[idx] <= 0.01) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / rCells;
        if (d >= 1) continue;
        const w = (1 - d * d) * (1 - d * d);
        this.hCurr[idx] = Math.max(-1, Math.min(1, this.hCurr[idx] + strength * w));
      }
    }
  }

  update(
    dtSec: number,
    animTime: number,
    zoom: number,
    map: MapGrid,
    units: UnitState[],
    resources: ResourceNode[],
  ): void {
    if (!this.waterMat || !this.hCurr || !this.hPrev || !this.hNext || !this.depthGrid) return;

    this.waterMat.uniforms.uTime.value = animTime;
    this.waterMat.uniforms.uZoom.value = zoom;

    // Couple live ships, wading armies & breaching fish directly into the 2D Shallow-Water PDE!
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const def = UNITS[u.type];
      const spd = Math.hypot(u.vx, u.vy);
      if (def.domain === 'water') {
        if (spd > 0.15) {
          const nx = u.vx / spd;
          const ny = u.vy / spd;
          const wake = Math.min(1.0, spd * 0.28) * Math.min(1.4, def.radius * 1.5);
          this.injectImpulse(u.x + nx * 0.45, u.y + ny * 0.45, 0.26 * wake, 0.82);
          this.injectImpulse(u.x - nx * 0.45, u.y - ny * 0.45, -0.24 * wake, 0.92);
        }
      } else if (spd > 0.18) {
        const tx = Math.floor(u.x);
        const ty = Math.floor(u.y);
        if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) {
          const t = map.tiles[ty * map.width + tx].terrain;
          if (t === 'shallow' || t === 'water') {
            const mass = def.branch === 'gajabala' ? 0.32 : def.branch === 'ashvarohi' ? 0.18 : 0.1;
            this.injectImpulse(u.x, u.y, mass, def.branch === 'gajabala' ? 1.0 : 0.65);
          }
        }
      }
    }

    for (let i = 0; i < resources.length; i++) {
      const r = resources[i];
      if (r.kind !== 'fish_shoal' && r.kind !== 'shore_fish') continue;
      const cyc = (animTime * 0.28 + (r.id % 7) * 0.14) % 1;
      if (cyc < 0.025) this.injectImpulse(r.x, r.y, r.kind === 'shore_fish' ? 0.045 : 0.06, 0.55);
    }

    // Courant-stable fixed-step 2D Shallow-Water PDE integration
    this.simAccum = Math.min(0.06, this.simAccum + dtSec);
    const fixedDt = 1 / 45;
    while (this.simAccum >= fixedDt) {
      this.simAccum -= fixedDt;
      const w = this.pdeW;
      const h = this.pdeH;
      const prev: Float32Array = this.hPrev!;
      const curr: Float32Array = this.hCurr!;
      const next: Float32Array = this.hNext!;
      const dep = this.depthGrid;
      const damping = 0.968;

      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = row + x;
          const d = dep[idx];
          if (d <= 0.008) {
            next[idx] = 0;
            continue;
          }
          const c2 = 0.09 + d * 0.14;
          const lap = curr[idx - 1] + curr[idx + 1] + curr[idx - w] + curr[idx + w] - 4 * curr[idx];
          let val = (2 * curr[idx] - prev[idx] + c2 * lap) * damping;
          if (val > 1) val = 1;
          else if (val < -1) val = -1;
          next[idx] = val;
        }
      }
      this.hPrev = curr;
      this.hCurr = next;
      this.hNext = prev;
    }

    const currF = this.hCurr!;
    const prevF = this.hPrev!;
    const buf = this.pdeBytes!;
    for (let i = 0, n = this.pdeW * this.pdeH; i < n; i++) {
      const hv = currF[i];
      const vv = Math.max(-1, Math.min(1, (hv - prevF[i]) * 4.2));
      const p = i * 4;
      buf[p] = ((hv * 0.5 + 0.5) * 255) | 0;
      buf[p + 1] = ((vv * 0.5 + 0.5) * 255) | 0;
    }
    this.pdeTex!.needsUpdate = true;
  }

  private disposeCurrent(): void {
    if (this.waterMesh) {
      this.waterMesh.geometry.dispose();
      this.waterMat?.dispose();
      this.group.remove(this.waterMesh);
      this.waterMesh = null;
      this.waterMat = null;
    }
    if (this.lotusMesh) {
      this.lotusMesh.geometry.dispose();
      (this.lotusMesh.material as THREE.Material).dispose();
      this.group.remove(this.lotusMesh);
      this.lotusMesh = null;
    }
    this.depthTex?.dispose();
    this.pdeTex?.dispose();
    this.depthTex = null;
    this.pdeTex = null;
  }

  dispose(): void {
    this.disposeCurrent();
  }
}
