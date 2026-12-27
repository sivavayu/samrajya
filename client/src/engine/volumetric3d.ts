/**
 * True 3D Z-Buffered Volumetric Phong Renderer for Isometric Pre-Rendered Sprites
 * (Inspired directly by Ensemble Studios' Age of Empires II: Definitive Edition pipeline!)
 *
 * Projects real 3D anatomy, armor, horses, war elephants, cannons, domes, and foliage
 * from a true orthographic isometric camera with:
 *  - Per-pixel Float32Array Z-buffer for exact 3D self-occlusion
 *  - Analytical 3D surface normals (nx, ny, nz) for ellipsoids, tapered capsules, domes, & boxes
 *  - Warm golden Indian sun key light + cool sky fill + terracotta ground bounce + specular metallic highlights
 *  - Procedural micro-grain material bump textures (stone, fabric, leather, bronze, steel, elephant hide, foliage)
 *  - 2x supersampled crisp downsampling for razor-sharp, non-paper, true-3D miniature sprites at 60 FPS!
 */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export type MaterialKind =
  | 'matte'
  | 'cloth'
  | 'skin'
  | 'hide'
  | 'wood'
  | 'steel'
  | 'gold'
  | 'bronze'
  | 'stone'
  | 'marble'
  | 'foliage';

export interface MaterialProps {
  color: RGB;
  kind: MaterialKind;
  roughness?: number; // 0..1 (lower = shinier)
  metallic?: number; // 0..1
  emissive?: number; // 0..1
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return { r: 180, g: 140, b: 90 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function tintRgb(c: RGB, factor: number): RGB {
  return {
    r: Math.max(0, Math.min(255, Math.round(c.r * factor))),
    g: Math.max(0, Math.min(255, Math.round(c.g * factor))),
    b: Math.max(0, Math.min(255, Math.round(c.b * factor))),
  };
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

// Sunlit Ensemble-Studios 3-point lighting rig in isometric camera space
// Camera looks along (-1, -1, -1) in world space -> screen X right, screen Y up, Z toward camera
const KEY_LX = -0.56;
const KEY_LY = 0.62;
const KEY_LZ = 0.55;

const FILL_LX = 0.65;
const FILL_LY = 0.35;
const FILL_LZ = 0.35;

// Fast deterministic procedural micro-grain hash for stone/cloth/hide/foliage texture
function microGrain(x: number, y: number, z: number): number {
  let n =
    Math.imul((x * 13) | 0, 374761393) +
    Math.imul((y * 13) | 0, 668265263) +
    Math.imul((z * 13) | 0, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/**
 * Software 3D Isometric Rasterizer with Z-buffer and Blinn-Phong Shading.
 * Local model coordinates:
 *  - X: forward (facing direction, before yaw rotation)
 *  - Y: right (model's right side)
 *  - Z: vertical up (0 = ground plane)
 */
export class VolumetricCanvas3D {
  readonly width: number;
  readonly height: number;
  readonly originX: number;
  readonly originY: number;
  readonly scale: number;
  private zBuf: Float32Array;
  private rgba: Uint8ClampedArray;
  private yawCos = 1;
  private yawSin = 0;
  private clipZ = 1e9;

  constructor(width: number, height: number, originX: number, originY: number, scale: number) {
    this.width = width;
    this.height = height;
    this.originX = originX;
    this.originY = originY;
    this.scale = scale;
    this.zBuf = new Float32Array(width * height);
    this.zBuf.fill(-1e9);
    this.rgba = new Uint8ClampedArray(width * height * 4);
  }

  /** Set model yaw rotation around world Z axis (radians; 0 = facing screen-right-down) */
  setYaw(radians: number): void {
    this.yawCos = Math.cos(radians);
    this.yawSin = Math.sin(radians);
  }

  /** Set optional vertical Z height clipping plane (used for realistic rising stone construction!) */
  setClipZ(maxZ: number): void {
    this.clipZ = maxZ;
  }

  /**
   * Transform model local (lx, ly, lz) -> isometric screen pixel (sx, sy) and camera depth (depth).
   * Isometric view: 30° elevation tilt (classic 2:1 dimetric AoE II projection!).
   */
  private project(lx: number, ly: number, lz: number): { sx: number; sy: number; depth: number } {
    const wx = lx * this.yawCos - ly * this.yawSin;
    const wy = lx * this.yawSin + ly * this.yawCos;
    // Camera screen axes: screenX = wx, screenY_up = -wy * 0.5 + lz * 0.88, depth = wy * 0.86 + lz * 0.45
    const sx = this.originX + wx * this.scale;
    const sy = this.originY + (wy * 0.5 - lz * 0.88) * this.scale;
    const depth = wy * 0.86 + lz * 0.48;
    return { sx, sy, depth };
  }

  /** Shade a surface point with camera-space normal (nx, ny_up, nz_cam) using 3-point Blinn-Phong + material micro-texture */
  private shadePixel(
    nx: number,
    ny: number,
    nz: number,
    mat: MaterialProps,
    wx: number,
    wy: number,
    wz: number,
    ao = 1.0,
  ): [number, number, number] {
    // Normalize normal
    const len = Math.hypot(nx, ny, nz) || 1;
    let N_x = nx / len;
    let N_y = ny / len;
    let N_z = nz / len;

    // Subtle procedural material surface grain / bump perturbation
    let grain = 0;
    if (mat.kind === 'stone' || mat.kind === 'hide' || mat.kind === 'foliage' || mat.kind === 'wood') {
      grain = microGrain(wx, wy, wz);
      const bump = mat.kind === 'foliage' ? 0.24 : mat.kind === 'stone' ? 0.16 : 0.11;
      N_x += grain * bump;
      N_y += microGrain(wx + 7, wy + 3, wz) * bump;
      const nl = Math.hypot(N_x, N_y, N_z) || 1;
      N_x /= nl;
      N_y /= nl;
      N_z /= nl;
    }

    // 1. Warm Golden-Hour Indian Sun Key Light
    const ndl = Math.max(0, N_x * KEY_LX + N_y * KEY_LY + N_z * KEY_LZ);
    // Soft wrap diffuse so shadowed sides retain lush readable form
    const diffuseKey = Math.pow(ndl * 0.85 + 0.15, 1.15);

    // 2. Cool Sky Fill Light from opposite upper side
    const fill = Math.max(0, N_x * FILL_LX + N_y * FILL_LY + N_z * FILL_LZ) * 0.32;

    // 3. Warm Terracotta Earth Bounce from below
    const bounce = Math.max(0, -N_y) * 0.18;

    // 4. Rim Highlight along silhouette edge for razor-sharp 3D figure separation (NO cartoon black lines needed!)
    const rim = Math.pow(Math.max(0, 1 - Math.max(0, N_z)), 2.5) * 0.22 * (ndl + 0.35);

    // 5. Blinn-Phong Specular Highlight (crisp glints on Wootz steel, gold, bronze, marble!)
    const isMetal = mat.kind === 'steel' || mat.kind === 'gold' || mat.kind === 'bronze';
    const shininess =
      mat.kind === 'steel'
        ? 44
        : mat.kind === 'gold' || mat.kind === 'bronze'
          ? 34
          : mat.kind === 'marble'
            ? 24
            : mat.kind === 'skin' || mat.kind === 'cloth'
              ? 10
              : 6;
    const specStrength =
      mat.kind === 'steel'
        ? 0.92
        : mat.kind === 'gold'
          ? 0.85
          : mat.kind === 'bronze'
            ? 0.72
            : mat.kind === 'marble'
              ? 0.36
              : mat.kind === 'hide' || mat.kind === 'skin'
                ? 0.16
                : 0.06;

    // Half-vector between Key Light and Camera View (0, 0, 1)
    let hx = KEY_LX;
    let hy = KEY_LY;
    let hz = KEY_LZ + 1;
    const hl = Math.hypot(hx, hy, hz) || 1;
    hx /= hl;
    hy /= hl;
    hz /= hl;
    const spec = Math.pow(Math.max(0, N_x * hx + N_y * hy + N_z * hz), shininess) * specStrength;

    // Subtle material grain albedo variance
    const texAmp =
      mat.kind === 'stone'
        ? 0.08
        : mat.kind === 'foliage'
          ? 0.14
          : mat.kind === 'wood' || mat.kind === 'hide'
            ? 0.06
            : 0.025;
    const texMod = 1 + grain * texAmp;

    const baseAmb = 0.24;
    const em = mat.emissive ?? 0;

    // Warm sun color (1.08, 1.01, 0.88), cool sky fill (0.76, 0.86, 1.04), warm earth bounce (0.95, 0.72, 0.48)
    const lightR = (baseAmb + diffuseKey * 0.94 + fill * 0.76 + bounce * 0.95 + rim * 1.05) * ao + em;
    const lightG = (baseAmb + diffuseKey * 0.88 + fill * 0.86 + bounce * 0.72 + rim * 0.95) * ao + em;
    const lightB = (baseAmb + diffuseKey * 0.78 + fill * 1.02 + bounce * 0.48 + rim * 0.82) * ao + em;

    // Metallic specular takes tint of metal; dielectric specular is sunlit ivory
    const specR = isMetal ? (mat.color.r * 0.65 + 100) * spec : 255 * spec;
    const specG = isMetal ? (mat.color.g * 0.65 + 95) * spec : 244 * spec;
    const specB = isMetal ? (mat.color.b * 0.65 + 75) * spec : 216 * spec;

    const r = Math.max(0, Math.min(255, mat.color.r * texMod * lightR + specR));
    const g = Math.max(0, Math.min(255, mat.color.g * texMod * lightG + specG));
    const b = Math.max(0, Math.min(255, mat.color.b * texMod * lightB + specB));
    return [r, g, b];
  }

  /**
   * Draw a true 3D Phong-shaded Ellipsoid (head, torso, horse barrel, elephant body, dome, shield, bush!)
   */
  drawEllipsoid(
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    mat: MaterialProps,
    ao = 1.0,
  ): void {
    const c = this.project(lx, ly, lz);
    // Compute approximate screen radii taking yaw into account
    const effRx = Math.hypot(rx * this.yawCos, ry * this.yawSin) * this.scale;
    const effRyFlat = Math.hypot(rx * this.yawSin, ry * this.yawCos) * 0.5 * this.scale;
    const sRx = Math.max(1.2, effRx);
    const sRy = Math.max(1.2, Math.hypot(effRyFlat, rz * 0.88 * this.scale));
    const zSpan = Math.max(rx, ry, rz) * 0.88;

    const minX = Math.max(0, Math.floor(c.sx - sRx - 1));
    const maxX = Math.min(this.width - 1, Math.ceil(c.sx + sRx + 1));
    const minY = Math.max(0, Math.floor(c.sy - sRy - 1));
    const maxY = Math.min(this.height - 1, Math.ceil(c.sy + sRy + 1));

    const w = this.width;
    const invRx = 1 / sRx;
    const invRy = 1 / sRy;

    for (let py = minY; py <= maxY; py++) {
      const ny = (c.sy - py) * invRy; // +1 at top, -1 at bottom
      const ny2 = ny * ny;
      if (ny2 > 1) continue;
      if (lz + ny * rz > this.clipZ) continue;
      for (let px = minX; px <= maxX; px++) {
        const nx = (px - c.sx) * invRx;
        const r2 = nx * nx + ny2;
        if (r2 > 1) continue;
        const nz = Math.sqrt(1 - r2);
        const depth = c.depth + nz * zSpan;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;

        this.zBuf[idx] = depth;
        // Ground-contact AO darkening near lz=0
        const vertAo = lz < rz * 1.1 ? ao * (0.82 + 0.18 * (ny * 0.5 + 0.5)) : ao;
        const [r, g, b] = this.shadePixel(nx, ny, nz, mat, lx + nx * rx, ly + nz * ry, lz + ny * rz, vertAo);
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  /**
   * Draw a true 3D Phong-shaded Tapered Capsule / Limb / Lance / Cannon Barrel / Horse Leg / Elephant Trunk!
   * Interpolates exact 3D centerline, radius taper, cylindrical normal, and hemispherical end-caps!
   */
  drawCapsule(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    r0: number,
    r1: number,
    mat: MaterialProps,
    ao = 1.0,
  ): void {
    const p0 = this.project(x0, y0, z0);
    const p1 = this.project(x1, y1, z1);
    const sr0 = Math.max(0.85, r0 * this.scale);
    const sr1 = Math.max(0.85, r1 * this.scale);
    const maxR = Math.max(sr0, sr1);

    const minX = Math.max(0, Math.floor(Math.min(p0.sx, p1.sx) - maxR - 1));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(p0.sx, p1.sx) + maxR + 1));
    const minY = Math.max(0, Math.floor(Math.min(p0.sy, p1.sy) - maxR - 1));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(p0.sy, p1.sy) + maxR + 1));

    const abx = p1.sx - p0.sx;
    const aby = p1.sy - p0.sy;
    const abLen2 = abx * abx + aby * aby;
    const w = this.width;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        let t = 0;
        if (abLen2 > 0.0001) {
          t = Math.max(0, Math.min(1, ((px - p0.sx) * abx + (py - p0.sy) * aby) / abLen2));
        }
        const cx = p0.sx + abx * t;
        const cy = p0.sy + aby * t;
        const rad = sr0 + (sr1 - sr0) * t;
        const dx = px - cx;
        const dy = cy - py; // screen-up positive
        const d2 = dx * dx + dy * dy;
        const rad2 = rad * rad;
        if (d2 > rad2) continue;

        const invR = 1 / rad;
        const nx = dx * invR;
        const ny = dy * invR;
        const nz = Math.sqrt(Math.max(0, 1 - d2 / rad2));
        const depth = p0.depth + (p1.depth - p0.depth) * t + nz * (r0 + (r1 - r0) * t) * 0.85;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;

        this.zBuf[idx] = depth;
        const wx = x0 + (x1 - x0) * t;
        const wy = y0 + (y1 - y0) * t;
        const wz = z0 + (z1 - z0) * t;
        const [r, g, b] = this.shadePixel(nx, ny, nz, mat, wx, wy, wz, ao);
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  /**
   * Draw a true 3D Shaded Box / Pavilion / Howdah / Wagon Bed / Shield Plate!
   * Rasterizes the 3 visible faces (top, front-left, front-right) with exact planar normals & Z-buffer!
   */
  drawBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    mat: MaterialProps,
    ao = 1.0,
  ): void {
    // 8 local corners
    const corners: Array<[number, number, number]> = [
      [cx - hx, cy - hy, cz - hz], // 0
      [cx + hx, cy - hy, cz - hz], // 1
      [cx + hx, cy + hy, cz - hz], // 2
      [cx - hx, cy + hy, cz - hz], // 3
      [cx - hx, cy - hy, cz + hz], // 4
      [cx + hx, cy - hy, cz + hz], // 5
      [cx + hx, cy + hy, cz + hz], // 6
      [cx - hx, cy + hy, cz + hz], // 7
    ];
    const proj = corners.map(([x, y, z]) => this.project(x, y, z));

    // Faces with local outward normals (nx, ny, nz)
    const faces: Array<{ idx: [number, number, number, number]; n: [number, number, number] }> = [
      { idx: [4, 5, 6, 7], n: [0, 0, 1] }, // top
      { idx: [3, 2, 6, 7], n: [0, 1, 0] }, // +y
      { idx: [0, 1, 5, 4], n: [0, -1, 0] }, // -y
      { idx: [1, 2, 6, 5], n: [1, 0, 0] }, // +x
      { idx: [0, 3, 7, 4], n: [-1, 0, 0] }, // -x
    ];

    for (const f of faces) {
      // Rotate local normal into camera space
      const wnx = f.n[0] * this.yawCos - f.n[1] * this.yawSin;
      const wny = f.n[0] * this.yawSin + f.n[1] * this.yawCos;
      const wnz = f.n[2];
      // Camera-space normal components:
      // screenX = wnx, screenY_up = -wny*0.5 + wnz*0.88, camZ = wny*0.86 + wnz*0.48
      const cnx = wnx;
      const cny = -wny * 0.5 + wnz * 0.88;
      const cnz = wny * 0.86 + wnz * 0.48;
      if (cnz <= 0.02) continue; // back-face cull!

      const [a, b, c, d] = f.idx;
      this.rasterTriangle(proj[a], proj[b], proj[c], cnx, cny, cnz, mat, cx, cy, cz, ao);
      this.rasterTriangle(proj[a], proj[c], proj[d], cnx, cny, cnz, mat, cx, cy, cz, ao);
    }
  }

  /** Draw a 3D Curved Indian Onion/Bulbous Dome (for Howdahs, Helmets, Domes!) */
  drawDome(
    lx: number,
    ly: number,
    baseZ: number,
    rad: number,
    height: number,
    mat: MaterialProps,
    bulbous = true,
  ): void {
    const slices = 7;
    for (let i = 0; i < slices; i++) {
      const f = i / (slices - 1);
      const rScale = bulbous
        ? Math.sin(f * Math.PI * 0.86 + 0.24) * (1 - f * 0.18)
        : Math.cos(f * Math.PI * 0.49);
      const r = Math.max(rad * 0.14, rad * rScale);
      const z = baseZ + f * height * 0.84;
      this.drawEllipsoid(lx, ly, z, r, r, height * 0.25, mat);
    }
  }

  /**
   * Draw a 3D Architectural Masonry Block with carved horizontal ashlar stone courses,
   * vertical staggered block mortar grooves, and natural ground-to-eave ambient occlusion!
   */
  drawMasonryBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    mat: MaterialProps,
    courseSpacing = 0.24,
    ao = 1.0,
  ): void {
    const corners: Array<[number, number, number]> = [
      [cx - hx, cy - hy, cz - hz],
      [cx + hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz - hz],
      [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz],
      [cx + hx, cy - hy, cz + hz],
      [cx + hx, cy + hy, cz + hz],
      [cx - hx, cy + hy, cz + hz],
    ];
    const proj = corners.map(([x, y, z]) => this.project(x, y, z));

    const faces: Array<{
      idx: [number, number, number, number];
      n: [number, number, number];
      isWall: boolean;
    }> = [
      { idx: [4, 5, 6, 7], n: [0, 0, 1], isWall: false }, // top terrace
      { idx: [3, 2, 6, 7], n: [0, 1, 0], isWall: true }, // +y
      { idx: [0, 1, 5, 4], n: [0, -1, 0], isWall: true }, // -y
      { idx: [1, 2, 6, 5], n: [1, 0, 0], isWall: true }, // +x
      { idx: [0, 3, 7, 4], n: [-1, 0, 0], isWall: true }, // -x
    ];

    for (const f of faces) {
      const wnx = f.n[0] * this.yawCos - f.n[1] * this.yawSin;
      const wny = f.n[0] * this.yawSin + f.n[1] * this.yawCos;
      const wnz = f.n[2];
      const cnx = wnx;
      const cny = -wny * 0.5 + wnz * 0.88;
      const cnz = wny * 0.86 + wnz * 0.48;
      if (cnz <= 0.02) continue;

      const [a, b, c, d] = f.idx;
      this.rasterArchitecturalTri(
        proj[a],
        proj[b],
        proj[c],
        corners[a],
        corners[b],
        corners[c],
        cnx,
        cny,
        cnz,
        mat,
        ao,
        f.isWall ? courseSpacing : 0,
        false,
      );
      this.rasterArchitecturalTri(
        proj[a],
        proj[c],
        proj[d],
        corners[a],
        corners[c],
        corners[d],
        cnx,
        cny,
        cnz,
        mat,
        ao,
        f.isWall ? courseSpacing : 0,
        false,
      );
    }
  }

  /**
   * Draw a True 3D Sculpted Hipped / Pyramidal Indian Terracotta Tiled Roof!
   * Supports overhanging eaves, optional ridge beam, and overlapping clay roof-tile grooves!
   */
  drawPyramidRoof(
    cx: number,
    cy: number,
    baseZ: number,
    hx: number,
    hy: number,
    height: number,
    mat: MaterialProps,
    ridgeHalfX = 0,
    tileGrooves = true,
  ): void {
    const b0: [number, number, number] = [cx - hx, cy - hy, baseZ];
    const b1: [number, number, number] = [cx + hx, cy - hy, baseZ];
    const b2: [number, number, number] = [cx + hx, cy + hy, baseZ];
    const b3: [number, number, number] = [cx - hx, cy + hy, baseZ];
    const topL: [number, number, number] = [cx - ridgeHalfX, cy, baseZ + height];
    const topR: [number, number, number] = [cx + ridgeHalfX, cy, baseZ + height];

    const emitSlope = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
    ) => {
      // Cross product for exact analytical 3D slope normal!
      const ux = p1[0] - p0[0];
      const uy = p1[1] - p0[1];
      const uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0];
      const vy = p2[1] - p0[1];
      const vz = p2[2] - p0[2];
      let lnx = uy * vz - uz * vy;
      let lny = uz * vx - ux * vz;
      let lnz = ux * vy - uy * vx;
      if (lnz < 0) {
        lnx = -lnx;
        lny = -lny;
        lnz = -lnz;
      }
      const nLen = Math.hypot(lnx, lny, lnz) || 1;
      lnx /= nLen;
      lny /= nLen;
      lnz /= nLen;

      const wnx = lnx * this.yawCos - lny * this.yawSin;
      const wny = lnx * this.yawSin + lny * this.yawCos;
      const cnx = wnx;
      const cny = -wny * 0.5 + lnz * 0.88;
      const cnz = wny * 0.86 + lnz * 0.48;
      if (cnz <= 0.01) return;

      this.rasterArchitecturalTri(
        this.project(p0[0], p0[1], p0[2]),
        this.project(p1[0], p1[1], p1[2]),
        this.project(p2[0], p2[1], p2[2]),
        p0,
        p1,
        p2,
        cnx,
        cny,
        cnz,
        mat,
        1.0,
        tileGrooves ? 0.14 : 0,
        tileGrooves,
      );
    };

    if (ridgeHalfX > 0.02) {
      // Hipped Indian palace/veranda roof with horizontal ridge!
      emitSlope(b0, b1, topR);
      emitSlope(b0, topR, topL);
      emitSlope(b2, b3, topL);
      emitSlope(b2, topL, topR);
      emitSlope(b1, b2, topR);
      emitSlope(b3, b0, topL);
    } else {
      emitSlope(b0, b1, topL);
      emitSlope(b1, b2, topL);
      emitSlope(b2, b3, topL);
      emitSlope(b3, b0, topL);
    }
  }

  /**
   * Draw an Iconic Curved-Eave Indian Bangla / Mughal / Hampi Pavilion Roof!
   * Multi-tiered convex drooping roof silhouette seen in Agra Fort, Amber Palace & Lotus Mahal.
   */
  drawCurvedBanglaRoof(
    cx: number,
    cy: number,
    baseZ: number,
    hx: number,
    hy: number,
    height: number,
    mat: MaterialProps,
  ): void {
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
      const f0 = i / tiers;
      const f1 = (i + 1) / tiers;
      // Convex Bangla droop curve
      const s0 = Math.pow(1 - f0, 0.72);
      const s1 = Math.pow(1 - f1, 0.72);
      const z0 = baseZ + Math.pow(f0, 0.85) * height;
      const z1 = baseZ + Math.pow(f1, 0.85) * height;
      const midZ = (z0 + z1) * 0.5;
      const th = (z1 - z0) * 0.56;
      const curHx = Math.max(0.08, hx * ((s0 + s1) * 0.5));
      const curHy = Math.max(0.08, hy * ((s0 + s1) * 0.5));
      if (i === tiers - 1) {
        this.drawPyramidRoof(cx, cy, z0, Math.max(0.12, hx * s0), Math.max(0.12, hy * s0), z1 - z0 + 0.08, mat, 0, true);
      } else {
        this.drawMasonryBox(cx, cy, midZ, curHx, curHy, th, mat, 0.16, 1.0);
      }
    }
  }

  /**
   * Draw a True 3D Upright Cylinder / Tapered Pillar / Minaret / Bastion Tower / Harbor Piling
   * with optional carved vertical fluting!
   */
  drawCylinder(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    rBot: number,
    rTop: number,
    mat: MaterialProps,
    fluted = false,
    ao = 1.0,
  ): void {
    const p0 = this.project(cx, cy, z0);
    const p1 = this.project(cx, cy, z1);
    const maxR = Math.max(rBot, rTop) * this.scale;
    const minX = Math.max(0, Math.floor(Math.min(p0.sx, p1.sx) - maxR - 2));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(p0.sx, p1.sx) + maxR + 2));
    const minY = Math.max(0, Math.floor(Math.min(p0.sy, p1.sy) - maxR * 0.65 - 2));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(p0.sy, p1.sy) + maxR * 0.65 + 2));

    const hPx = p0.sy - p1.sy; // positive because z1 > z0 projects higher (smaller sy)
    if (hPx < 1) return;
    const w = this.width;
    const wPos = { x: cx * this.yawCos - cy * this.yawSin, y: cx * this.yawSin + cy * this.yawCos };

    for (let py = minY; py <= maxY; py++) {
      // Parametric height t in [0, 1] along cylinder axis
      const t = (p0.sy - py) / hPx;
      if (t < -0.15 || t > 1.15) continue;
      const tc = Math.max(0, Math.min(1, t));
      const curR = (rBot + (rTop - rBot) * tc) * this.scale;
      const curZ = z0 + (z1 - z0) * tc;
      if (curZ > this.clipZ) continue;
      const baseDepth = wPos.y * 0.86 + curZ * 0.48;

      for (let px = minX; px <= maxX; px++) {
        const dx = (px - p0.sx) / Math.max(0.5, curR);
        if (Math.abs(dx) > 1) continue;

        // Top flat ellipse cap check
        if (t > 1.0) {
          const dyCap = (py - p1.sy) / Math.max(0.5, curR * 0.5);
          if (dx * dx + dyCap * dyCap > 1) continue;
          const depth = wPos.y * 0.86 + z1 * 0.48 + (1 - Math.abs(dyCap)) * rTop * 0.35;
          const idx = py * w + px;
          if (depth <= this.zBuf[idx]) continue;
          this.zBuf[idx] = depth;
          const [r, g, b] = this.shadePixel(0, 0.88, 0.48, mat, cx, cy, z1, ao);
          const p4 = idx * 4;
          this.rgba[p4] = r;
          this.rgba[p4 + 1] = g;
          this.rgba[p4 + 2] = b;
          this.rgba[p4 + 3] = 255;
          continue;
        }
        if (t < 0) {
          const dyBot = (py - p0.sy) / Math.max(0.5, curR * 0.5);
          if (dx * dx + dyBot * dyBot > 1) continue;
        }

        const nzLocal = Math.sqrt(Math.max(0, 1 - dx * dx));
        const depth = baseDepth + nzLocal * (curR / this.scale) * 0.86;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;
        this.zBuf[idx] = depth;

        // Cylindrical surface normal + optional carved Dravidian/Mughal vertical fluting!
        let nx = dx;
        let nz = nzLocal;
        let fluteAo = ao * (0.84 + tc * 0.16);
        if (fluted) {
          const ang = Math.atan2(dx, nzLocal);
          const groove = Math.cos(ang * 10);
          nx += Math.sin(ang * 10) * 0.22;
          fluteAo *= 0.92 + groove * 0.08;
        }
        const [r, g, b] = this.shadePixel(nx, 0.14, nz, mat, cx + dx, cy, curZ, fluteAo);
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  /** Draw a Sculpted Multi-Tiered Dravidian Gopuram / Nagara Temple Shikhara Spire! */
  drawGopuramSpire(
    cx: number,
    cy: number,
    baseZ: number,
    baseW: number,
    tiers: number,
    totalH: number,
    stoneMat: MaterialProps,
    accentMat: MaterialProps,
    goldMat: MaterialProps,
  ): void {
    const tierH = totalH / tiers;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const w = baseW * (1 - f * 0.64);
      const z = baseZ + t * tierH + tierH * 0.5;
      // Stepped carved granite tier
      this.drawMasonryBox(cx, cy, z, w, w * 0.85, tierH * 0.44, t % 2 === 0 ? stoneMat : accentMat, 0.16);
      // Decorative overhanging kudu cornice lip
      this.drawMasonryBox(cx, cy, z + tierH * 0.38, w * 1.08, w * 0.92, tierH * 0.12, stoneMat, 0);
    }
    // Barrel-vaulted Shala crowning dome + gilded Kalasha pots!
    const topZ = baseZ + totalH;
    this.drawEllipsoid(cx, cy, topZ + 0.14, baseW * 0.36, baseW * 0.26, 0.22, accentMat);
    this.drawEllipsoid(cx - baseW * 0.16, cy, topZ + 0.38, 0.08, 0.08, 0.11, goldMat);
    this.drawEllipsoid(cx, cy, topZ + 0.44, 0.1, 0.1, 0.14, goldMat);
    this.drawEllipsoid(cx + baseW * 0.16, cy, topZ + 0.38, 0.08, 0.08, 0.11, goldMat);
  }

  /** Rasterize an architectural triangle with per-pixel world coords for masonry courses, terracotta roof tiles & vertical AO! */
  private rasterArchitecturalTri(
    v0: { sx: number; sy: number; depth: number },
    v1: { sx: number; sy: number; depth: number },
    v2: { sx: number; sy: number; depth: number },
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    nx: number,
    ny: number,
    nz: number,
    mat: MaterialProps,
    ao: number,
    courseSpacing: number,
    isRoofTile: boolean,
  ): void {
    const minX = Math.max(0, Math.floor(Math.min(v0.sx, v1.sx, v2.sx)));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(v0.sx, v1.sx, v2.sx)));
    const minY = Math.max(0, Math.floor(Math.min(v0.sy, v1.sy, v2.sy)));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(v0.sy, v1.sy, v2.sy)));

    const denom = (v1.sy - v2.sy) * (v0.sx - v2.sx) + (v2.sx - v1.sx) * (v0.sy - v2.sy);
    if (Math.abs(denom) < 0.001) return;
    const invD = 1 / denom;
    const w = this.width;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((v1.sy - v2.sy) * (px - v2.sx) + (v2.sx - v1.sx) * (py - v2.sy)) * invD;
        const w1 = ((v2.sy - v0.sy) * (px - v2.sx) + (v0.sx - v2.sx) * (py - v2.sy)) * invD;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;

        const depth = w0 * v0.depth + w1 * v1.depth + w2 * v2.depth;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;

        this.zBuf[idx] = depth;
        const wx = w0 * p0[0] + w1 * p1[0] + w2 * p2[0];
        const wy = w0 * p0[1] + w1 * p1[1] + w2 * p2[1];
        const wz = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
        if (wz > this.clipZ) continue;

        // Strong Ground-Contact Ambient Occlusion near wz = 0 eliminates ANY "floating building" look!
        const groundAo = wz < 0.28 ? 0.56 + (wz / 0.28) * 0.44 : 1.0;
        let localAo = ao * groundAo * (0.9 + Math.min(0.12, wz * 0.08));
        if (courseSpacing > 0.01) {
          const coursePos = ((wz / courseSpacing) % 1 + 1) % 1;
          if (isRoofTile) {
            // Overlapping sculpted scalloped terracotta clay roof tiles!
            const rib = Math.sin((wx + wy) * 14) * 0.05;
            const stepEdge = coursePos < 0.16 ? -0.14 : coursePos > 0.88 ? 0.06 : 0;
            localAo *= 1 + rib + stepEdge;
          } else {
            // Ashlar stone horizontal mortar course + staggered vertical joints!
            const rowNum = Math.floor(wz / courseSpacing);
            const horiz = (wx + wy) / (courseSpacing * 1.9) + (rowNum % 2) * 0.5;
            const vertPos = ((horiz % 1) + 1) % 1;
            if (coursePos < 0.11 || vertPos < 0.07) {
              localAo *= 0.8;
            } else if (coursePos > 0.9) {
              localAo *= 1.06;
            }
          }
        }

        const [r, g, b] = this.shadePixel(nx, ny, nz, mat, wx * 2.2, wy * 2.2, wz * 2.2, localAo);
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  private rasterTriangle(
    v0: { sx: number; sy: number; depth: number },
    v1: { sx: number; sy: number; depth: number },
    v2: { sx: number; sy: number; depth: number },
    nx: number,
    ny: number,
    nz: number,
    mat: MaterialProps,
    wx: number,
    wy: number,
    wz: number,
    ao: number,
  ): void {
    const minX = Math.max(0, Math.floor(Math.min(v0.sx, v1.sx, v2.sx)));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(v0.sx, v1.sx, v2.sx)));
    const minY = Math.max(0, Math.floor(Math.min(v0.sy, v1.sy, v2.sy)));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(v0.sy, v1.sy, v2.sy)));

    const denom = (v1.sy - v2.sy) * (v0.sx - v2.sx) + (v2.sx - v1.sx) * (v0.sy - v2.sy);
    if (Math.abs(denom) < 0.001) return;
    const invD = 1 / denom;
    const w = this.width;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((v1.sy - v2.sy) * (px - v2.sx) + (v2.sx - v1.sx) * (py - v2.sy)) * invD;
        const w1 = ((v2.sy - v0.sy) * (px - v2.sx) + (v0.sx - v2.sx) * (py - v2.sy)) * invD;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;

        const depth = w0 * v0.depth + w1 * v1.depth + w2 * v2.depth;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;

        this.zBuf[idx] = depth;
        const [r, g, b] = this.shadePixel(nx, ny, nz, mat, wx + px * 0.05, wy + py * 0.05, wz, ao);
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  /**
   * Draw a True Craggy, Faceted Natural Mineral / Granite / Gold Ore Boulder!
   * Uses angular perturbed crystal/rock planes (Voronoi-style sharp normals & fissures)
   * instead of smooth ellipsoids or geometric cubes!
   */
  drawFacetedRock(
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    mat: MaterialProps,
    seed: number,
    ao = 1.0,
  ): void {
    const c = this.project(lx, ly, lz);
    const effRx = Math.hypot(rx * this.yawCos, ry * this.yawSin) * this.scale;
    const effRyFlat = Math.hypot(rx * this.yawSin, ry * this.yawCos) * 0.5 * this.scale;
    const sRx = Math.max(2, effRx * 1.18);
    const sRy = Math.max(2, Math.hypot(effRyFlat, rz * 0.88 * this.scale) * 1.18);
    const zSpan = Math.max(rx, ry, rz) * 0.9;

    const minX = Math.max(0, Math.floor(c.sx - sRx - 2));
    const maxX = Math.min(this.width - 1, Math.ceil(c.sx + sRx + 2));
    const minY = Math.max(0, Math.floor(c.sy - sRy - 2));
    const maxY = Math.min(this.height - 1, Math.ceil(c.sy + sRy + 2));
    const w = this.width;
    const invRx = 1 / sRx;
    const invRy = 1 / sRy;

    // 5 deterministic angular rock-facet cleavage planes
    const p1 = seed * 1.37;
    const p2 = seed * 2.91 + 1.1;

    for (let py = minY; py <= maxY; py++) {
      const ny = (c.sy - py) * invRy;
      for (let px = minX; px <= maxX; px++) {
        const nx = (px - c.sx) * invRx;
        // Angular multi-faceted silhouette perturbation (jagged rocky crag!)
        const ang = Math.atan2(ny, nx);
        const crag =
          1.0 +
          Math.sin(ang * 3 + p1) * 0.14 +
          Math.cos(ang * 5 - p2) * 0.1 +
          Math.sin(ang * 7 + p1 * 1.7) * 0.05;
        // Slightly flatten bottom so boulders embed heavily into the soil!
        const yMod = ny < -0.15 ? ny * 1.28 : ny;
        const r2 = (nx * nx + yMod * yMod) / (crag * crag);
        if (r2 > 0.84) continue;

        const nz = Math.sqrt(Math.max(0.02, 0.84 - r2));
        const depth = c.depth + nz * zSpan;
        const idx = py * w + px;
        if (depth <= this.zBuf[idx]) continue;

        this.zBuf[idx] = depth;

        // Quantized sharp faceted rock planes (produces crisp sunlit stone/ore crystal faces!)
        const qx = Math.round((nx + Math.sin(ny * 3.8 + p1) * 0.22) * 3.4) / 3.4;
        const qy = Math.round((ny + Math.cos(nx * 3.4 - p2) * 0.22) * 3.4) / 3.4;
        const qz = Math.max(0.2, nz);
        // Dark diagonal rock fracture cracks
        const crack = Math.abs(Math.sin((nx * 3.6 + ny * 2.8) + p1) * Math.cos(nx * 2.4 - ny * 4.1 + p2));
        const crackAo = crack < 0.08 ? 0.62 : 1.0;
        const groundAo = ny < -0.25 ? 0.62 + (ny + 0.9) * 0.55 : 1.0;

        const [r, g, b] = this.shadePixel(
          qx,
          qy,
          qz,
          mat,
          lx + nx * rx * 2,
          ly + nz * ry * 2,
          lz + ny * rz * 2,
          ao * crackAo * Math.max(0.55, Math.min(1.05, groundAo)),
        );
        const p4 = idx * 4;
        this.rgba[p4] = r;
        this.rgba[p4 + 1] = g;
        this.rgba[p4 + 2] = b;
        this.rgba[p4 + 3] = 255;
      }
    }
  }

  /**
   * Draw an Organic Individual-Leaf Clustered Foliage Spray!
   * Scatters crisp pointed angled 3D leaf blades with sunlit top crowns,
   * deep interior branch shadows, and genuine airy gaps (NO smooth cotton-ball spheres!).
   */
  drawLeafCluster(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    leafCount: number,
    darkMat: MaterialProps,
    midMat: MaterialProps,
    hiMat: MaterialProps,
    seed: number,
  ): void {
    const w = this.width;
    const h = this.height;
    let s = (seed * 2654435761) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < leafCount; i++) {
      // Distribute leaves in a hollow organic dome shell around branch tips
      const u = rand() * Math.PI * 2;
      const v = rand() * 2 - 1;
      const rad = 0.42 + Math.pow(rand(), 0.55) * 0.62;
      const sinT = Math.sqrt(Math.max(0, 1 - v * v));
      const lx = cx + Math.cos(u) * sinT * rx * rad;
      const ly = cy + Math.sin(u) * sinT * ry * rad;
      const lz = cz + v * rz * rad;
      if (lz > this.clipZ) continue;

      const p = this.project(lx, ly, lz);
      const leafAng = u + (rand() - 0.5) * 1.1;
      const cosA = Math.cos(leafAng);
      const sinA = Math.sin(leafAng);
      const lenPx = (3.4 + rand() * 3.2) * (this.scale / 25);
      const widPx = (1.6 + rand() * 1.4) * (this.scale / 25);

      // Sunlit upper-left leaves get warm golden-green; inner/lower leaves get deep emerald shadow!
      const sunBias = -Math.cos(u) * 0.45 + v * 0.72 + (rand() - 0.5) * 0.25;
      const mat = sunBias > 0.34 ? hiMat : sunBias > -0.18 ? midMat : darkMat;
      const leafAo = 0.68 + Math.max(0, Math.min(1, (v + 1) * 0.5)) * 0.38;

      const minX = Math.max(0, Math.floor(p.sx - lenPx - 1));
      const maxX = Math.min(w - 1, Math.ceil(p.sx + lenPx + 1));
      const minY = Math.max(0, Math.floor(p.sy - lenPx - 1));
      const maxY = Math.min(h - 1, Math.ceil(p.sy + lenPx + 1));

      // Outward 3D leaf normal
      const nx = Math.cos(u) * sinT * 0.7 - 0.2;
      const ny = v * 0.8 + 0.35;
      const nz = 0.65;

      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const dx = px - p.sx;
          const dy = py - p.sy;
          // Rotate into pointed diamond/almond leaf blade coordinates!
          const ax = (dx * cosA + dy * sinA) / lenPx;
          const ay = (-dx * sinA + dy * cosA) / widPx;
          // Pointed teardrop leaf shape: |ax| + ay^2 <= 1
          if (Math.abs(ax) * 0.92 + ay * ay * 1.25 > 1.0) continue;

          const depth = p.depth + (1 - Math.abs(ax)) * 0.14;
          const idx = py * w + px;
          if (depth <= this.zBuf[idx]) continue;

          this.zBuf[idx] = depth;
          // Subtle central leaf vein highlight
          const vein = Math.abs(ay) < 0.22 ? 1.08 : 1.0;
          const [r, g, b] = this.shadePixel(nx, ny, nz, mat, lx, ly, lz, leafAo * vein);
          const p4 = idx * 4;
          this.rgba[p4] = r;
          this.rgba[p4 + 1] = g;
          this.rgba[p4 + 2] = b;
          this.rgba[p4 + 3] = 255;
        }
      }
    }
  }

  /**
   * Project an exact soft afternoon sun-angle ground cast shadow + tight contact AO
   * onto transparent pixels behind/beside the sculpted 3D building/tree so it NEVER floats!
   */
  bakeGroundContactShadow(shadowOpacity = 0.36, stretchX = 0.55, stretchY = 0.22): void {
    const w = this.width;
    const h = this.height;
    const shadowMask = new Uint8Array(w * h);

    // Every opaque pixel above ground casts a ground shadow shifted SE (+X, +Y) proportional to height above base!
    for (let py = 0; py < h; py++) {
      const row = py * w;
      for (let px = 0; px < w; px++) {
        const idx = row + px;
        if (this.rgba[idx * 4 + 3] === 0) continue;
        // Approximate pixel elevation above baseline originY
        const heightPx = Math.max(0, this.originY - py);
        const sx = Math.round(px + heightPx * stretchX + 3);
        const sy = Math.round(py + heightPx * (1.0 - stretchY) + 2);
        if (sx >= 1 && sx < w - 1 && sy >= 1 && sy < h - 1) {
          shadowMask[sy * w + sx] = 255;
          shadowMask[sy * w + sx + 1] = 255;
          shadowMask[(sy + 1) * w + sx] = 255;
        }
      }
    }

    // Soft 3x3 box-blur pass on the projected ground shadow for silky penumbra edges!
    const alphaMax = Math.round(255 * shadowOpacity);
    for (let py = 1; py < h - 1; py++) {
      const row = py * w;
      for (let px = 1; px < w - 1; px++) {
        const idx = row + px;
        if (this.rgba[idx * 4 + 3] > 0) continue; // never paint over opaque 3D geometry!
        const sum =
          shadowMask[idx - w - 1] +
          shadowMask[idx - w] +
          shadowMask[idx - w + 1] +
          shadowMask[idx - 1] +
          shadowMask[idx] * 2 +
          shadowMask[idx + 1] +
          shadowMask[idx + w - 1] +
          shadowMask[idx + w] +
          shadowMask[idx + w + 1];
        if (sum > 0) {
          const p4 = idx * 4;
          this.rgba[p4] = 18;
          this.rgba[p4 + 1] = 14;
          this.rgba[p4 + 2] = 9;
          this.rgba[p4 + 3] = Math.min(alphaMax, Math.round((sum / (10 * 255)) * alphaMax));
        }
      }
    }
  }

  /** Finalize the 3D rendered pixel buffer into a crisp supersampled HTMLCanvasElement! */
  toCanvas(downsample = 1): HTMLCanvasElement {
    const raw = document.createElement('canvas');
    raw.width = this.width;
    raw.height = this.height;
    const rctx = raw.getContext('2d')!;
    const img = rctx.createImageData(this.width, this.height);
    img.data.set(this.rgba);
    rctx.putImageData(img, 0, 0);

    if (downsample <= 1) return raw;

    const out = document.createElement('canvas');
    out.width = Math.ceil(this.width / downsample);
    out.height = Math.ceil(this.height / downsample);
    const octx = out.getContext('2d')!;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(raw, 0, 0, out.width, out.height);
    return out;
  }
}
