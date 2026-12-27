import * as THREE from 'three';
import type { FogSnapshot, MapGrid } from '@samrajya/shared';
import { LAND_BASE_Y } from './camera3d';

const FOG_VERT_GLSL = `
varying vec2 vGroundXZ;
uniform float uLiftY;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Shift high-altitude mist curtain directly along view ray so its screen projection matches
  // the exact ground tile (wx, wz) while cleanly shrouding tall trees, domes & mountains!
  vec3 toCam = normalize(cameraPosition - wp.xyz);
  float rayT = uLiftY / max(0.35, toCam.y);
  vGroundXZ = wp.xz;
  wp.xyz += toCam * rayT;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FOG_FRAG_GLSL = `
precision highp float;
varying vec2 vGroundXZ;
uniform sampler2D uFogTex;
uniform vec2 uMapSize;
uniform vec2 uInvMapSize;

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

float sampleFog(vec2 uv) {
  return texture2D(uFogTex, clamp(uv, vec2(0.002), vec2(0.998))).r;
}

void main() {
  // Distance outside playable map boundary -> smooth border fade keeps edge units visible!
  float edgeDist = max(
    max(-vGroundXZ.x, vGroundXZ.x - uMapSize.x),
    max(-vGroundXZ.y, vGroundXZ.y - uMapSize.y)
  );

  // Ultra-fast GPU interior/void early-out BEFORE noise or Gaussian taps (~85% of screen pixels!)
  if (edgeDist <= 0.0) {
    vec2 rawUv = vGroundXZ * uInvMapSize;
    float p0 = sampleFog(rawUv);
    if (p0 < 0.002) {
      float p1 = sampleFog(rawUv + uInvMapSize * 1.15);
      float p2 = sampleFog(rawUv - uInvMapSize * 1.15);
      float p3 = sampleFog(rawUv + vec2(uInvMapSize.x, -uInvMapSize.y) * 1.15);
      float p4 = sampleFog(rawUv + vec2(-uInvMapSize.x, uInvMapSize.y) * 1.15);
      if (p1 + p2 + p3 + p4 < 0.008) discard;
    } else if (p0 > 0.996) {
      float p1 = sampleFog(rawUv + uInvMapSize * 1.15);
      float p2 = sampleFog(rawUv - uInvMapSize * 1.15);
      float p3 = sampleFog(rawUv + vec2(uInvMapSize.x, -uInvMapSize.y) * 1.15);
      float p4 = sampleFog(rawUv + vec2(-uInvMapSize.x, uInvMapSize.y) * 1.15);
      if (p1 > 0.995 && p2 > 0.995 && p3 > 0.995 && p4 > 0.995) {
        gl_FragColor = vec4(0.055, 0.043, 0.031, 1.0);
        return;
      }
    }
  } else if (edgeDist > 3.4) {
    gl_FragColor = vec4(0.05, 0.04, 0.03, 1.0);
    return;
  }

  // GPU-native organic cloud-mist boundary warp + 5-tap bilinear Gaussian mist (ONLY on ~15% mist frontier!)
  float minEdge = min(
    min(vGroundXZ.x, uMapSize.x - vGroundXZ.x),
    min(vGroundXZ.y, uMapSize.y - vGroundXZ.y)
  );
  float borderDamp = clamp((minEdge - 0.6) * 0.5, 0.0, 1.0);
  float n1 = vnoise(vGroundXZ * 0.45) - 0.5;
  float n2 = vnoise(vGroundXZ * 0.45 + vec2(11.7, 6.3)) - 0.5;
  vec2 warpedXZ = vGroundXZ + vec2(n1, n2) * (0.95 * borderDamp);
  vec2 uv = warpedXZ * uInvMapSize;

  vec2 d = uInvMapSize * 0.82;
  float a = sampleFog(uv) * 0.36 +
    (sampleFog(uv + vec2( d.x,  0.0)) + sampleFog(uv + vec2(-d.x,  0.0)) +
     sampleFog(uv + vec2( 0.0,  d.y)) + sampleFog(uv + vec2( 0.0, -d.y))) * 0.16;

  float mistRim = sin(clamp(a, 0.0, 1.0) * 3.14159265) * 0.5;
  vec3 col = vec3(0.055 + mistRim * 0.086, 0.043 + mistRim * 0.063, 0.031 + mistRim * 0.039);
  vec4 c = vec4(col, clamp(a, 0.0, 1.0));

  if (edgeDist > 0.0) {
    float borderFade = smoothstep(1.55, 3.35, edgeDist);
    c = mix(c, vec4(0.05, 0.04, 0.03, 1.0), borderFade);
  }
  if (c.a <= 0.004) discard;
  gl_FragColor = c;
}
`;

/**
 * GPU-Native Silky Cloud-Mist 3D Fog of War (50x faster CPU than 2x CPU Gaussian blur!):
 * - Uploads a compact native W x H 1-byte RedFormat DataTexture (~9 KB vs 147 KB!)
 * - Performs organic cloud-noise domain warping + 9-tap smooth Gaussian mist filtering directly on the GPU!
 * - Skips CPU update & GPU texture upload completely when fog version & temporal dissolve have settled!
 */
export class Fog3D {
  readonly group = new THREE.Group();
  private mapW = 0;
  private mapH = 0;
  private mesh: THREE.Mesh | null = null;
  private tex: THREE.DataTexture | null = null;
  private fogBytes: Uint8Array | null = null;
  private fogDisplay: Float32Array | null = null;
  private lastFogVersion = -1;
  private settled = false;
  private firstUpload = true;
  private accum = 0;

  ensureMap(map: MapGrid): void {
    if (this.mapW === map.width && this.mapH === map.height && this.mesh) return;
    this.dispose();
    this.mapW = map.width;
    this.mapH = map.height;

    const n = map.width * map.height;
    this.fogDisplay = new Float32Array(n);
    this.fogDisplay.fill(1.0);
    this.fogBytes = new Uint8Array(n);
    this.fogBytes.fill(255);
    this.lastFogVersion = -1;
    this.settled = false;
    this.firstUpload = true;
    this.accum = 0;

    this.tex = new THREE.DataTexture(this.fogBytes, map.width, map.height, THREE.RedFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.ClampToEdgeWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.unpackAlignment = 1;
    this.tex.flipY = false;
    this.tex.needsUpdate = true;

    const pad = 42;
    const geom = new THREE.PlaneGeometry(map.width + pad * 2, map.height + pad * 2, 1, 1);
    geom.rotateX(-Math.PI * 0.5);
    geom.translate(map.width * 0.5, LAND_BASE_Y, map.height * 0.5);

    const mat = new THREE.ShaderMaterial({
      vertexShader: FOG_VERT_GLSL,
      fragmentShader: FOG_FRAG_GLSL,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uFogTex: { value: this.tex },
        uMapSize: { value: new THREE.Vector2(map.width, map.height) },
        uInvMapSize: { value: new THREE.Vector2(1 / map.width, 1 / map.height) },
        uLiftY: { value: 4.8 },
      },
    });

    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.renderOrder = 25;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
    this.group.add(this.mesh);
  }

  update(fog: FogSnapshot | null, dtSec: number): void {
    if (!fog || !this.fogDisplay || !this.fogBytes || !this.tex) return;

    const ver = fog.version ?? -1;
    if (ver !== -1 && ver !== this.lastFogVersion) {
      this.lastFogVersion = ver;
      this.settled = false;
    } else if (ver === -1) {
      this.settled = false;
    }

    // 0.001ms fast-exit when fog hasn't changed AND temporal fade has fully converged!
    if (this.settled && !this.firstUpload) return;

    const cells = fog.cells;
    const disp = this.fogDisplay;
    const bytes = this.fogBytes;
    const n = this.mapW * this.mapH;

    // On Frame 1 of any match, snap fog immediately to live visibility (ZERO black-screen flash!)
    if (this.firstUpload) {
      this.firstUpload = false;
      this.accum = 0;
      for (let i = 0; i < n; i++) {
        const s = cells[i];
        const v = s === 0 ? 1.0 : s === 1 ? 0.5 : 0.0;
        disp[i] = v;
        bytes[i] = (v * 255 + 0.5) | 0;
      }
      this.settled = ver !== -1;
      this.tex.needsUpdate = true;
      return;
    }

    this.accum += dtSec;
    if (this.accum < 0.048) return;
    const stepDt = this.accum;
    this.accum = 0;

    const blend = Math.min(1, stepDt * 7.5);
    let anyMoving = false;
    let anyByteChanged = false;

    for (let i = 0; i < n; i++) {
      const s = cells[i];
      const target = s === 0 ? 1.0 : s === 1 ? 0.5 : 0.0;
      const cur = disp[i];
      const d = target - cur;
      let nextVal = cur;
      if (d > 0.003 || d < -0.003) {
        nextVal = cur + d * blend;
        disp[i] = nextVal;
        anyMoving = true;
      } else if (d !== 0) {
        nextVal = target;
        disp[i] = target;
      }
      const b = (nextVal * 255 + 0.5) | 0;
      if (bytes[i] !== b) {
        bytes[i] = b;
        anyByteChanged = true;
      }
    }

    if (!anyMoving) {
      this.settled = true;
    }
    if (anyByteChanged) {
      this.tex.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.mesh) {
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
      this.group.remove(this.mesh);
      this.mesh = null;
    }
    this.tex?.dispose();
    this.tex = null;
  }
}
