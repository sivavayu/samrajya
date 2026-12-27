import * as THREE from 'three';
import type { FogSnapshot, MapGrid } from '@samrajya/shared';
import { LAND_BASE_Y } from './camera3d';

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

void main() {
  vec2 uv = vGroundXZ / uMapSize;
  // Measure how far outside the playable map boundary this pixel lies!
  // Keeping a smooth 1.6..3.4 tile border transition prevents tall units/elephants near
  // map edges from EVER getting clipped behind solid black shroud!
  float edgeDist = max(
    max(-vGroundXZ.x, vGroundXZ.x - uMapSize.x),
    max(-vGroundXZ.y, vGroundXZ.y - uMapSize.y)
  );
  vec4 c = texture2D(uFogTex, clamp(uv, 0.002, 0.998));
  if (edgeDist > 0.0) {
    float borderFade = smoothstep(1.55, 3.35, edgeDist);
    c = mix(c, vec4(0.05, 0.04, 0.03, 1.0), borderFade);
  }
  if (c.a <= 0.004) discard;
  gl_FragColor = c;
}
`;

/**
 * Silky Temporally-Dissolving 3D Cloud-Mist Fog of War:
 * - 2x upscaled cubic smoothstep interpolation + organic cloud-noise boundary warp
 * - Fast 2-pass 5-tap separable Gaussian blur eliminates ALL square edges!
 * - View-ray projected high curtain cleanly shrouds trees, monuments & hills with zero poke-through!
 */
export class Fog3D {
  readonly group = new THREE.Group();
  private mapW = 0;
  private mapH = 0;
  private mesh: THREE.Mesh | null = null;
  private tex: THREE.DataTexture | null = null;
  private fogBytes: Uint8Array | null = null;
  private fogDisplay: Float32Array | null = null;
  private upBuf: Float32Array | null = null;
  private tmpBuf: Float32Array | null = null;
  private warpX: Float32Array | null = null;
  private warpY: Float32Array | null = null;
  private dirty = true;
  private accum = 0;

  ensureMap(map: MapGrid): void {
    if (this.mapW === map.width && this.mapH === map.height && this.mesh) return;
    this.dispose();
    this.mapW = map.width;
    this.mapH = map.height;

    const fw = map.width * 2;
    const fh = map.height * 2;
    this.fogDisplay = new Float32Array(map.width * map.height);
    this.fogDisplay.fill(1.0);
    this.upBuf = new Float32Array(fw * fh);
    this.tmpBuf = new Float32Array(fw * fh);
    this.warpX = new Float32Array(fw * fh);
    this.warpY = new Float32Array(fw * fh);
    this.fogBytes = new Uint8Array(fw * fh * 4);
    this.dirty = true;

    // Pre-bake organic cloud-mist warp coordinates ONCE per map (10x faster Fog updates during big battles!)
    for (let py = 0; py < fh; py++) {
      const wy = (py + 0.5) * 0.5;
      const row = py * fw;
      // Damp noise warp near map borders so map-edge vision stays crisp & clear!
      const edgeY = Math.min(wy, map.height - wy);
      for (let px = 0; px < fw; px++) {
        const wx = (px + 0.5) * 0.5;
        const edgeX = Math.min(wx, map.width - wx);
        const borderDamp = Math.max(0, Math.min(1, (Math.min(edgeX, edgeY) - 0.6) * 0.5));
        const n1 = vnoise(wx * 0.42, wy * 0.42, 991) - 0.5;
        const n2 = vnoise(wx * 0.95 + 17.3, wy * 0.95 + 9.1, 1217) - 0.5;
        this.warpX[row + px] = wx + (n1 * 0.85 + n2 * 0.35) * borderDamp;
        this.warpY[row + px] = wy + (n2 * 0.85 - n1 * 0.35) * borderDamp;
      }
    }

    this.tex = new THREE.DataTexture(this.fogBytes, fw, fh, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.ClampToEdgeWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.flipY = false;

    // Cover map + generous dark margin outside map bounds!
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
        uLiftY: { value: 4.8 },
      },
    });

    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.renderOrder = 25;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  private sampleField(arr: Float32Array, w: number, h: number, wx: number, wy: number): number {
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

  update(fog: FogSnapshot | null, dtSec: number): void {
    if (!fog || !this.fogDisplay || !this.upBuf || !this.tmpBuf || !this.fogBytes || !this.tex) return;

    const mw = this.mapW;
    const mh = this.mapH;
    const n = mw * mh;
    const disp = this.fogDisplay;
    const blend = Math.min(1, dtSec * 7.5);
    let maxDiff = 0;

    for (let i = 0; i < n; i++) {
      const s = fog.cells[i];
      const target = s === 0 ? 1.0 : s === 1 ? 0.5 : 0.0;
      const d = target - disp[i];
      if (Math.abs(d) > 0.002) {
        disp[i] += d * blend;
        if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
      } else if (d !== 0) {
        disp[i] = target;
      }
    }

    this.accum += dtSec;
    if (!this.dirty && (maxDiff <= 0.002 || this.accum < 0.035)) return;
    this.dirty = false;
    this.accum = 0;

    const fw = mw * 2;
    const fh = mh * 2;
    const up = this.upBuf;
    const tmp = this.tmpBuf;
    const wxArr = this.warpX!;
    const wyArr = this.warpY!;

    for (let i = 0, len = fw * fh; i < len; i++) {
      up[i] = this.sampleField(disp, mw, mh, wxArr[i], wyArr[i]);
    }

    // 2-pass separable Gaussian blur
    for (let py = 0; py < fh; py++) {
      const row = py * fw;
      for (let px = 0; px < fw; px++) {
        const x_2 = px > 1 ? px - 2 : 0;
        const x_1 = px > 0 ? px - 1 : 0;
        const x1 = px + 1 < fw ? px + 1 : fw - 1;
        const x2 = px + 2 < fw ? px + 2 : fw - 1;
        tmp[row + px] =
          up[row + x_2] * 0.08 +
          up[row + x_1] * 0.24 +
          up[row + px] * 0.36 +
          up[row + x1] * 0.24 +
          up[row + x2] * 0.08;
      }
    }

    const bytes = this.fogBytes;
    for (let py = 0; py < fh; py++) {
      const y_2 = (py > 1 ? py - 2 : 0) * fw;
      const y_1 = (py > 0 ? py - 1 : 0) * fw;
      const y0 = py * fw;
      const y1 = (py + 1 < fh ? py + 1 : fh - 1) * fw;
      const y2 = (py + 2 < fh ? py + 2 : fh - 1) * fw;
      for (let px = 0; px < fw; px++) {
        const a =
          tmp[y_2 + px] * 0.08 +
          tmp[y_1 + px] * 0.24 +
          tmp[y0 + px] * 0.36 +
          tmp[y1 + px] * 0.24 +
          tmp[y2 + px] * 0.08;
        const mistRim = Math.sin(Math.min(1, a) * Math.PI) * 0.5;
        const p = (y0 + px) * 4;
        bytes[p] = (14 + mistRim * 22) | 0;
        bytes[p + 1] = (11 + mistRim * 16) | 0;
        bytes[p + 2] = (8 + mistRim * 10) | 0;
        bytes[p + 3] = Math.max(0, Math.min(255, (a * 255) | 0));
      }
    }
    this.tex.needsUpdate = true;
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
