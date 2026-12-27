import type { BuildingState, FogSnapshot, MapGrid, ResourceNode, TerrainType, UnitState } from '@samrajya/shared';
import { ELEV_STEP_PX, TILE_H, TILE_W, worldToScreen, type CameraState } from './iso';
import { WaterPhysicsEngine } from './waterPhysics';

const CHUNK_TILES = 16;

interface RGB {
  r: number;
  g: number;
  b: number;
}

/** Sunlit, naturalistic Ensemble Studios / AoE II: DE Medieval India biome base colors */
const BIOME_RGB: Record<TerrainType, RGB> = {
  grass: { r: 112, g: 132, b: 68 },
  fertile: { r: 84, g: 118, b: 56 },
  forest: { r: 82, g: 106, b: 54 },
  desert: { r: 214, g: 180, b: 118 },
  sandstone: { r: 184, g: 142, b: 92 },
  hill: { r: 136, g: 140, b: 82 },
  mountain: { r: 114, g: 106, b: 96 },
  water: { r: 26, g: 90, b: 114 },
  shallow: { r: 88, g: 146, b: 142 },
};

const BIOME_CLIFF: Record<TerrainType, { l: string; r: string; top: string }> = {
  grass: { l: '#7f6749', r: '#594732', top: '#7d9352' },
  fertile: { l: '#6a563b', r: '#4a3b29', top: '#5e8441' },
  forest: { l: '#625039', r: '#453827', top: '#58713c' },
  desert: { l: '#a88452', r: '#84653c', top: '#dfbf83' },
  sandstone: { l: '#966b40', r: '#6f4e2e', top: '#c49863' },
  hill: { l: '#826a4d', r: '#5d4a35', top: '#909658' },
  mountain: { l: '#665e55', r: '#443e38', top: '#837b70' },
  water: { l: '#143d4d', r: '#0f2f3c', top: '#24667d' },
  shallow: { l: '#3d6867', r: '#2f5251', top: '#68a3a1' },
};

function hash2d(x: number, y: number, salt = 0): number {
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 19, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Fast continuous value noise in [0, 1] for organic coastline curves & painterly meadow mottling */
function valueNoise(x: number, y: number, seed: number): number {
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

/** Fast 3-octave fBm for rich natural terrain height-blended material splatting */
function fbm3(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.56 +
    valueNoise(x * 2.07 + 13.4, y * 2.07 + 7.9, seed + 53) * 0.29 +
    valueNoise(x * 4.21 + 29.1, y * 4.21 + 19.3, seed + 109) * 0.15
  );
}

/** Fast cellular Worley distance (0 at pebble/stone center -> 1 at crack edge) for rocky outcrops & cobbles */
function worleyFast(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let minD2 = 9.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx + hash2d(xi + dx, yi + dy, seed) * 0.85;
      const cy = yi + dy + hash2d(xi + dx, yi + dy, seed + 97) * 0.85;
      const ddx = x - cx;
      const ddy = y - cy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.sqrt(minD2);
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface TerrainChunk {
  cx: number;
  cy: number;
  canvas: HTMLCanvasElement;
  originX: number;
  originY: number;
}

/**
 * AAA Continuous Sub-Pixel Organic Coastline & Hand-Painted Terrain Renderer:
 * - Evaluates a continuous domain-warped Signed-Distance Water Field & Biome Blend per pixel!
 * - Produces real curved golden sandy beaches, wet shoreline earth, lapping surf foam,
 *   translucent turquoise shallows with submerged ford pebbles, and deep sapphire channels —
 *   COMPLETELY eliminating boxy isometric diamond water & biome grid seams!
 * - Layers stratified 3D Deccan plateaus, jagged Sahyadri mountain peaks, lush cattail reeds,
 *   marigold wildflowers, animated caustics, floating lotus blossoms, and bilinear-feathered Fog of War!
 */
export class TerrainRenderer {
  private mapSeed = -1;
  private mapPreset = '';
  private chunks = new Map<string, TerrainChunk>();
  private fogCanvas: HTMLCanvasElement | null = null;
  private fogCtx: CanvasRenderingContext2D | null = null;
  private fogImageData: ImageData | null = null;
  private fogDisplay: Float32Array | null = null;
  private fogUpBuf: Float32Array | null = null;
  private fogTmpBuf: Float32Array | null = null;
  private fogDirty = true;
  private fogUpdateAccum = 0;

  // Precomputed per-tile continuous lookup arrays for blazing-fast O(1) sub-pixel chunk baking
  private waterField: Float32Array | null = null;
  private elevField: Float32Array | null = null;
  private landR: Float32Array | null = null;
  private landG: Float32Array | null = null;
  private landB: Float32Array | null = null;
  private desertField: Float32Array | null = null;
  private forestField: Float32Array | null = null;
  private rockField: Float32Array | null = null;

  // Real-Time 2D Shallow-Water PDE + GPU WebGL2 Physically-Based Optical Water Engine!
  readonly waterPhysics = new WaterPhysicsEngine();

  clear(): void {
    this.chunks.clear();
    this.mapSeed = -1;
    this.fogCanvas = null;
    this.fogCtx = null;
    this.fogImageData = null;
    this.fogDisplay = null;
    this.fogUpBuf = null;
    this.fogTmpBuf = null;
    this.fogDirty = true;
    this.waterField = null;
    this.elevField = null;
    this.rockField = null;
    this.waterPhysics.clear();
  }

  private ensureMap(map: MapGrid): void {
    if (this.mapSeed !== map.seed || this.mapPreset !== map.preset || !this.waterField) {
      this.chunks.clear();
      this.mapSeed = map.seed;
      this.mapPreset = map.preset;
      this.fogCanvas = null;
      this.fogCtx = null;
      this.fogImageData = null;
      this.fogDisplay = null;
      this.fogUpBuf = null;
      this.fogTmpBuf = null;
      this.fogDirty = true;
      this.precomputeFields(map);
      this.waterPhysics.ensureMap(map, (wx, wy) => this.sampleWarpedWater(map, wx, wy));
    }
  }

  /** Continuous domain-warped water SDF shared identically by TerrainRenderer & WaterPhysicsEngine */
  sampleWarpedWater(map: MapGrid, wx: number, wy: number): number {
    const mw = map.width;
    const mh = map.height;
    const seed = map.seed;
    const nWarp1 = valueNoise(wx * 0.55, wy * 0.55, seed + 101) - 0.5;
    const nWarp2 = valueNoise(wx * 1.25 + 11.3, wy * 1.25 + 7.1, seed + 211) - 0.5;
    const nWarp3 = valueNoise(wx * 0.55 + 31.7, wy * 0.55 + 19.4, seed + 307) - 0.5;
    const nWarp4 = valueNoise(wx * 1.25 + 5.2, wy * 1.25 + 23.8, seed + 409) - 0.5;
    const warpX = (nWarp1 * 0.65 + nWarp2 * 0.35) * 0.64;
    const warpY = (nWarp3 * 0.65 + nWarp4 * 0.35) * 0.64;
    const swx = Math.max(0.01, Math.min(mw - 0.01, wx + warpX));
    const swy = Math.max(0.01, Math.min(mh - 0.01, wy + warpY));
    return this.sampleField(this.waterField!, mw, mh, swx, swy);
  }

  private precomputeFields(map: MapGrid): void {
    const n = map.width * map.height;
    const w = map.width;
    const h = map.height;
    const wf = new Float32Array(n);
    const ef = new Float32Array(n);
    const lr = new Float32Array(n);
    const lg = new Float32Array(n);
    const lb = new Float32Array(n);
    const df = new Float32Array(n);
    const ff = new Float32Array(n);
    const rf = new Float32Array(n);

    // Default coastal land color for water tiles so land-water biome interpolation stays warm & lush!
    const fallbackLand =
      map.preset === 'thar_frontier' ? BIOME_RGB.desert : BIOME_RGB.fertile;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const tile = map.tiles[i];
        const t = tile.terrain;
        wf[i] = t === 'water' ? 1.0 : t === 'shallow' ? 0.14 : -1.0;
        ef[i] = tile.elevation;
        df[i] = t === 'desert' ? 1.0 : 0.0;
        ff[i] = t === 'forest' ? 1.0 : 0.0;
        rf[i] = t === 'mountain' || t === 'sandstone' ? 1.0 : t === 'hill' ? 0.45 : 0.0;

        if (t === 'water' || t === 'shallow') {
          // Inherit average surrounding land color so coastal grass never tints blue!
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let cnt = 0;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
              const nt = map.tiles[ny * w + nx].terrain;
              if (nt !== 'water' && nt !== 'shallow') {
                const c = BIOME_RGB[nt];
                sr += c.r;
                sg += c.g;
                sb += c.b;
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            lr[i] = sr / cnt;
            lg[i] = sg / cnt;
            lb[i] = sb / cnt;
          } else {
            lr[i] = fallbackLand.r;
            lg[i] = fallbackLand.g;
            lb[i] = fallbackLand.b;
          }
        } else {
          const c = BIOME_RGB[t];
          lr[i] = c.r;
          lg[i] = c.g;
          lb[i] = c.b;
        }
      }
    }

    this.waterField = wf;
    this.elevField = ef;
    this.landR = lr;
    this.landG = lg;
    this.landB = lb;
    this.desertField = df;
    this.forestField = ff;
    this.rockField = rf;
  }

  /** Smoothstep-bilinear sample of a precomputed tile-centered field at continuous world (wx, wy) */
  private sampleField(arr: Float32Array, w: number, h: number, wx: number, wy: number): number {
    const fx = Math.max(0, Math.min(w - 1.001, wx - 0.5));
    const fy = Math.max(0, Math.min(h - 1.001, wy - 0.5));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0;
    const y1 = y0 + 1 < h ? y0 + 1 : y0;
    let tx = fx - x0;
    let ty = fy - y0;
    // Cubic Hermite smoothstep eliminates square bilinear axis creases completely!
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const row0 = y0 * w;
    const row1 = y1 * w;
    const v00 = arr[row0 + x0];
    const v10 = arr[row0 + x1];
    const v01 = arr[row1 + x0];
    const v11 = arr[row1 + x1];
    const top = v00 + (v10 - v00) * tx;
    const bot = v01 + (v11 - v01) * tx;
    return top + (bot - top) * ty;
  }

  private getOrBakeChunk(map: MapGrid, cx: number, cy: number): TerrainChunk {
    const key = `${cx},${cy}`;
    const existing = this.chunks.get(key);
    if (existing) return existing;

    const startTx = cx * CHUNK_TILES;
    const startTy = cy * CHUNK_TILES;
    const spanX = Math.min(CHUNK_TILES, map.width - startTx);
    const spanY = Math.min(CHUNK_TILES, map.height - startTy);
    const endTx = startTx + spanX - 1;
    const endTy = startTy + spanY - 1;

    const hw = TILE_W * 0.5;
    const hh = TILE_H * 0.5;

    // Exact bounding box for world rectangle [startTx, startTx+spanX] x [startTy, startTy+spanY]
    const padX = TILE_W * 1.4;
    const padTop = ELEV_STEP_PX * 4 + 62;
    const padBottom = ELEV_STEP_PX * 3 + 40;
    const minLocalIsoX = -spanY * hw;
    const maxLocalIsoX = spanX * hw;
    const maxLocalIsoY = (spanX + spanY) * hh;

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(maxLocalIsoX - minLocalIsoX + padX * 2);
    canvas.height = Math.ceil(maxLocalIsoY + padTop + padBottom);
    const ctx = canvas.getContext('2d')!;

    // Chunk anchor pixel corresponds EXACTLY to world corner (startTx, startTy) at elevation 1!
    const originX = -minLocalIsoX + padX;
    const originY = padTop;

    // === PASS 1: CONTINUOUS SUB-PIXEL ORGANIC SDF COASTLINE & HAND-PAINTED BIOME RASTER ===
    const img = ctx.createImageData(canvas.width, canvas.height);
    const data = img.data;
    const cw = canvas.width;
    const ch = canvas.height;
    const mw = map.width;
    const mh = map.height;
    const seed = map.seed;
    const wf = this.waterField!;
    const ef = this.elevField!;
    const lr = this.landR!;
    const lg = this.landG!;
    const lb = this.landB!;
    const df = this.desertField!;
    const ff = this.forestField!;
    const rf = this.rockField!;

    const invHw = 1 / hw;
    const invHh = 1 / hh;
    const eps = 0.025; // tiny sub-pixel overlap prevents any 1px chunk seam

    for (let py = 0; py < ch; py++) {
      const ry = (py - originY) * invHh;
      const rowOff = py * cw;
      for (let px = 0; px < cw; px++) {
        const rx = (px - originX) * invHw;
        const localX = (rx + ry) * 0.5;
        const localY = (ry - rx) * 0.5;
        if (localX < -eps || localY < -eps || localX > spanX + eps || localY > spanY + eps) {
          continue;
        }

        const wx = startTx + localX;
        const wy = startTy + localY;
        if (wx < 0 || wy < 0 || wx >= mw || wy >= mh) continue;

        // Multi-octave organic domain warp -> curves coastlines into natural coves, headlands & river bends!
        const nWarp1 = valueNoise(wx * 0.55, wy * 0.55, seed + 101) - 0.5;
        const nWarp2 = valueNoise(wx * 1.25 + 11.3, wy * 1.25 + 7.1, seed + 211) - 0.5;
        const nWarp3 = valueNoise(wx * 0.55 + 31.7, wy * 0.55 + 19.4, seed + 307) - 0.5;
        const nWarp4 = valueNoise(wx * 1.25 + 5.2, wy * 1.25 + 23.8, seed + 409) - 0.5;
        const warpX = (nWarp1 * 0.65 + nWarp2 * 0.35) * 0.64;
        const warpY = (nWarp3 * 0.65 + nWarp4 * 0.35) * 0.64;

        const swx = Math.max(0.01, Math.min(mw - 0.01, wx + warpX));
        const swy = Math.max(0.01, Math.min(mh - 0.01, wy + warpY));

        const wVal = this.sampleField(wf, mw, mh, swx, swy);

        // Multi-octave fBm + anisotropic grass-blade grain + Worley stone grain!
        const macroFbm = fbm3(wx * 0.17, wy * 0.17, seed + 521);
        const mesoFbm = fbm3(wx * 0.85, wy * 0.85, seed + 613);
        const fineNoise = valueNoise(wx * 3.8, wy * 3.8, seed + 701);
        const micro = hash2d((wx * 13.0) | 0, (wy * 13.0) | 0, seed + 733);

        let r: number;
        let g: number;
        let b: number;

        if (wVal > -0.02) {
          // Submerged riverbed backdrop (rendered beneath WaterPhysicsEngine WebGL2/PDE surface!)
          const peb = worleyFast(wx * 3.6, wy * 3.6, seed + 811);
          const sandT = smoothstep(-0.02, 0.5, wVal);
          const pebShade = (1 - smoothstep(0.08, 0.38, peb)) * 24;
          r = 152 - sandT * 110 + (mesoFbm - 0.5) * 20 - pebShade * 0.5;
          g = 148 - sandT * 62 + (mesoFbm - 0.5) * 18 - pebShade * 0.3;
          b = 114 + sandT * 8 + (micro - 0.5) * 12;
        } else {
          // === AAA HEIGHT-BLENDED PBR-LIT MULTI-MATERIAL REALISTIC TERRAIN ===
          let baseR = this.sampleField(lr, mw, mh, swx, swy);
          let baseG = this.sampleField(lg, mw, mh, swx, swy);
          let baseB = this.sampleField(lb, mw, mh, swx, swy);

          const desertAmt = this.sampleField(df, mw, mh, swx, swy);
          const forestAmt = this.sampleField(ff, mw, mh, swx, swy);
          const rockAmt = this.sampleField(rf, mw, mh, swx, swy);

          // 1. Anisotropic sunlit grass-blade micro-fiber texture & micro-relief normal!
          const grassFiber =
            valueNoise(wx * 11.5 + wy * 3.2, wy * 5.2 - wx * 2.1, seed + 853) * 0.6 +
            valueNoise(wx * 21.0, wy * 14.0, seed + 887) * 0.4;
          const grassFiberNW = valueNoise((wx - 0.04) * 11.5 + (wy - 0.04) * 3.2, (wy - 0.04) * 5.2 - (wx - 0.04) * 2.1, seed + 853);
          const microRelief = (grassFiber - grassFiberNW) * 44; // directional afternoon-sun relief!

          // 2. Height-Blended Organic Biome Patchwork (Lush Clover <-> Sunlit Golden Savanna <-> Exposed Indian Soil!)
          const meadowMask = smoothstep(0.32, 0.72, macroFbm * 0.72 + mesoFbm * 0.28);
          const drySavannaMask = smoothstep(0.56, 0.84, fbm3(wx * 0.26 + 9.2, wy * 0.26 - 4.7, seed + 919));
          const soilNoise = fbm3(wx * 0.42 - 7.1, wy * 0.42 + 12.8, seed + 977);
          const soilMask = smoothstep(0.64, 0.83, soilNoise + (1 - grassFiber) * 0.14) * (1 - desertAmt) * (1 - forestAmt * 0.6);

          // Rich monsoon-clover deep emerald vs sunlit warm olive meadow variation
          const cloverR = baseR * 0.78 - 6;
          const cloverG = baseG * 0.92 + 4;
          const cloverB = baseB * 0.76 - 6;
          const warmR = baseR * 1.14 + 10;
          const warmG = baseG * 1.07 + 4;
          const warmB = baseB * 0.86 - 6;
          baseR = cloverR + (warmR - cloverR) * meadowMask;
          baseG = cloverG + (warmG - cloverG) * meadowMask;
          baseB = cloverB + (warmB - cloverB) * meadowMask;

          // Sunlit golden dry-grass meadow glades (eliminates uniform flat green!)
          if (drySavannaMask > 0.01 && desertAmt < 0.6) {
            const ds = drySavannaMask * (1 - desertAmt * 0.8) * (1 - forestAmt * 0.7) * 0.58;
            baseR += (152 - baseR) * ds;
            baseG += (142 - baseG) * ds;
            baseB += (74 - baseB) * ds;
          }

          // Height-blended Indian Laterite / Warm Ochre Beaten Earth peeking through worn soil pockets!
          if (soilMask > 0.01) {
            const dirtGrain = (fineNoise - 0.5) * 24 + (micro - 0.5) * 18;
            const dirtR = 136 + dirtGrain;
            const dirtG = 104 + dirtGrain * 0.85;
            const dirtB = 68 + dirtGrain * 0.6;
            baseR += (dirtR - baseR) * soilMask;
            baseG += (dirtG - baseG) * soilMask;
            baseB += (dirtB - baseB) * soilMask;
          }

          // 3. Woodland Moss, Dark Damp Humus & Fallen Amber Leaf Litter under Forests!
          if (forestAmt > 0.08) {
            const mossT = smoothstep(0.35, 0.72, mesoFbm);
            const leafLitter = smoothstep(0.62, 0.88, fineNoise + (micro - 0.5) * 0.25);
            const humusR = 62 + mossT * 12 + leafLitter * 46;
            const humusG = 72 + mossT * 22 + leafLitter * 26;
            const humusB = 34 + mossT * 6 + leafLitter * 6;
            const fBlend = Math.min(0.82, forestAmt * 0.78);
            baseR += (humusR - baseR) * fBlend;
            baseG += (humusG - baseG) * fBlend;
            baseB += (humusB - baseB) * fBlend;
          }

          // 4. Stratified Exposed Rock / Sandstone Outcrops punching through on Hills & Steep Slopes!
          const eX0 = this.sampleField(ef, mw, mh, Math.max(0.01, wx - 0.35), wy);
          const eX1 = this.sampleField(ef, mw, mh, Math.min(mw - 0.01, wx + 0.35), wy);
          const eY0 = this.sampleField(ef, mw, mh, wx, Math.max(0.01, wy - 0.35));
          const eY1 = this.sampleField(ef, mw, mh, wx, Math.min(mh - 0.01, wy + 0.35));
          const slopeX = (eX1 - eX0) * 1.4;
          const slopeY = (eY1 - eY0) * 1.4;
          const slopeMag = Math.hypot(slopeX, slopeY);

          const rockBlend = smoothstep(0.32, 0.72, rockAmt * 0.75 + slopeMag * 1.2 + (mesoFbm - 0.5) * 0.35);
          if (rockBlend > 0.02) {
            const strata = Math.sin((wx * 1.9 - wy * 1.4) * 3.2 + mesoFbm * 5.0) * 12;
            const crack = smoothstep(0.28, 0.04, worleyFast(wx * 3.4, wy * 3.4, seed + 1031));
            const stoneR = 148 + strata - crack * 38 + (micro - 0.5) * 14;
            const stoneG = 132 + strata * 0.85 - crack * 35 + (micro - 0.5) * 12;
            const stoneB = 108 + strata * 0.7 - crack * 28 + (micro - 0.5) * 10;
            baseR += (stoneR - baseR) * rockBlend * 0.78;
            baseG += (stoneG - baseG) * rockBlend * 0.78;
            baseB += (stoneB - baseB) * rockBlend * 0.78;
          }

          // 5. Wind-Carved Thar Desert Sand Dunes with Sunlit Crests & Shaded Slip-Faces
          if (desertAmt > 0.12) {
            const dunePhase = (wx * 0.85 + wy * 0.65) * 4.8 + macroFbm * 3.4;
            const duneShade = Math.sin(dunePhase) * 18 * desertAmt;
            const fineRipple = Math.sin(dunePhase * 3.8 + fineNoise * 2.0) * 6 * desertAmt;
            baseR += duneShade + fineRipple;
            baseG += (duneShade + fineRipple) * 0.84;
            baseB += (duneShade + fineRipple) * 0.52;
          }

          // 6. Macro Topographic Hillslope Sun Shading + Grass-Blade Micro-Relief + Dappled Cloud Shadows!
          const cloudDapple = (valueNoise(wx * 0.095 + 4.1, wy * 0.095 - 2.3, seed + 1103) - 0.5) * 20;
          // Sun shines from NW (-x, -y) -> NW slopes brighten warm gold, SE slopes deepen into rich shadow!
          const topoLight = (-slopeX * 0.65 - slopeY * 0.65) * 42;
          const texDetail = (grassFiber - 0.5) * 26 + microRelief * 0.55 + (micro - 0.5) * 12;
          const totalLight = topoLight + cloudDapple + texDetail;
          baseR += totalLight * 0.96 + (topoLight > 0 ? topoLight * 0.15 : 0);
          baseG += totalLight * 1.02;
          baseB += totalLight * 0.72 - (topoLight < 0 ? topoLight * 0.14 : 0);

          // 7. Realistic Pebbled Golden Beach & Capillary-Wet Darkened Shoreline Bank (-0.42 .. -0.02)!
          if (wVal > -0.42) {
            const beachT = smoothstep(-0.42, -0.02, wVal + (mesoFbm - 0.5) * 0.1);
            const wetT = smoothstep(-0.17, -0.02, wVal);
            const shorePebbles = smoothstep(0.24, 0.07, worleyFast(wx * 5.2, wy * 5.2, seed + 1213));
            const sandGrain = (fineNoise - 0.5) * 20 + (micro - 0.5) * 16;
            // Dry sunlit coastal sand -> wet darkened reflective shoreline earth + smooth river stones!
            const beachR = 198 - wetT * 52 - shorePebbles * 28 + sandGrain;
            const beachG = 176 - wetT * 46 - shorePebbles * 24 + sandGrain * 0.88;
            const beachB = 128 - wetT * 36 - shorePebbles * 18 + sandGrain * 0.62;
            r = baseR + (beachR - baseR) * beachT;
            g = baseG + (beachG - baseG) * beachT;
            b = baseB + (beachB - baseB) * beachT;
          } else {
            r = baseR;
            g = baseG;
            b = baseB;
          }
        }

        const idx = (rowOff + px) * 4;
        data[idx] = clamp255(r);
        data[idx + 1] = clamp255(g);
        data[idx + 2] = clamp255(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // === PASS 2: 3D ELEVATED PLATEAU CLIFFS, SAHYADRI PEAKS, REEDS, COBBLES & WILDFLOWERS ===
    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const lx = tx - startTx + 0.5;
        const ly = ty - startTy + 0.5;
        const tile = map.tiles[ty * mw + tx];
        const px = originX + (lx - ly) * hw;
        const py = originY + (lx + ly) * hh - (tile.elevation - 1) * ELEV_STEP_PX;

        const r1 = hash2d(tx, ty, seed);
        const r2 = hash2d(tx, ty, seed + 77);
        const r3 = hash2d(tx, ty, seed + 193);

        // Stratified 3D Deccan / Sahyadri elevated plateau cliff faces & raised plateau tops!
        if (tile.elevation >= 2 && tile.terrain !== 'mountain') {
          const cliff = BIOME_CLIFF[tile.terrain];
          const elevS = this.getElevSafe(map, tx, ty + 1);
          const elevE = this.getElevSafe(map, tx + 1, ty);
          const dropL = Math.max(0, tile.elevation - elevS) * ELEV_STEP_PX;
          const dropR = Math.max(0, tile.elevation - elevE) * ELEV_STEP_PX;

          if (dropL > 1) {
            const gradL = ctx.createLinearGradient(px - hw, py, px, py + hh + dropL);
            gradL.addColorStop(0, cliff.l);
            gradL.addColorStop(1, '#31261b');
            ctx.fillStyle = gradL;
            ctx.beginPath();
            ctx.moveTo(px - hw - 1, py);
            ctx.lineTo(px + 1, py + hh);
            ctx.lineTo(px + 1, py + hh + dropL + 3);
            ctx.lineTo(px - hw - 1, py + dropL + 3);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(248, 224, 178, 0.18)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(px - hw * 0.9, py + dropL * 0.45);
            ctx.lineTo(px, py + hh + dropL * 0.45);
            ctx.stroke();
          }
          if (dropR > 1) {
            const gradR = ctx.createLinearGradient(px, py + hh, px + hw, py + dropR);
            gradR.addColorStop(0, cliff.r);
            gradR.addColorStop(1, '#231c14');
            ctx.fillStyle = gradR;
            ctx.beginPath();
            ctx.moveTo(px + hw + 1, py);
            ctx.lineTo(px - 1, py + hh);
            ctx.lineTo(px - 1, py + hh + dropR + 3);
            ctx.lineTo(px + hw + 1, py + dropR + 3);
            ctx.closePath();
            ctx.fill();
          }
          // Elevated sunlit plateau top cap
          ctx.fillStyle = cliff.top;
          ctx.beginPath();
          ctx.moveTo(px, py - hh - 0.8);
          ctx.lineTo(px + hw + 1, py);
          ctx.lineTo(px, py + hh + 1);
          ctx.lineTo(px - hw - 1, py);
          ctx.closePath();
          ctx.fill();

          if (dropL > 1 || dropR > 1) {
            ctx.strokeStyle = 'rgba(248, 228, 175, 0.34)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (dropL > 1) {
              ctx.moveTo(px - hw, py);
              ctx.lineTo(px, py + hh);
            }
            if (dropR > 1) {
              ctx.moveTo(px, py + hh);
              ctx.lineTo(px + hw, py);
            }
            ctx.stroke();
          }
        }

        // Monumental 3D Jagged Sahyadri Mountain Peaks
        if (tile.terrain === 'mountain') {
          const peakH = 38 + r1 * 24;
          const peakX = px + (r2 - 0.5) * 10;

          const pGradL = ctx.createLinearGradient(peakX, py - peakH, px - hw, py + hh);
          pGradL.addColorStop(0, '#c0b4a0');
          pGradL.addColorStop(0.5, '#82786a');
          pGradL.addColorStop(1, '#554f46');
          ctx.fillStyle = pGradL;
          ctx.beginPath();
          ctx.moveTo(peakX, py - peakH);
          ctx.lineTo(px - hw * 1.1, py + 6);
          ctx.lineTo(px - 1, py + hh * 1.08);
          ctx.closePath();
          ctx.fill();

          const pGradR = ctx.createLinearGradient(peakX, py - peakH, px + hw, py + hh);
          pGradR.addColorStop(0, '#72695e');
          pGradR.addColorStop(1, '#34302b');
          ctx.fillStyle = pGradR;
          ctx.beginPath();
          ctx.moveTo(peakX, py - peakH);
          ctx.lineTo(px + hw * 1.1, py + 6);
          ctx.lineTo(px - 1, py + hh * 1.08);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = 'rgba(250, 238, 214, 0.36)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(peakX, py - peakH);
          ctx.lineTo(px - 1, py + hh * 0.92);
          ctx.stroke();

          ctx.fillStyle = '#3d5e2c';
          ctx.beginPath();
          ctx.arc(px - hw * 0.34, py + 4, 6, 0, Math.PI * 2);
          ctx.arc(px + hw * 0.3, py + 6, 4.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (tile.terrain === 'grass' || tile.terrain === 'fertile' || tile.terrain === 'forest' || tile.terrain === 'hill') {
          const nearWater =
            !this.isLand(this.getTileSafe(map, tx + 1, ty)) ||
            !this.isLand(this.getTileSafe(map, tx - 1, ty)) ||
            !this.isLand(this.getTileSafe(map, tx, ty + 1)) ||
            !this.isLand(this.getTileSafe(map, tx, ty - 1));
          if (nearWater && r1 > 0.28) {
            // Smooth damp shoreline cobbles + lush riverside cattail reed clusters!
            const rx2 = px + (r2 - 0.5) * 18;
            const ry2 = py + (r3 - 0.5) * 8;
            ctx.fillStyle = 'rgba(118, 108, 92, 0.72)';
            ctx.beginPath();
            ctx.ellipse(rx2 - 6, ry2 + 2, 4.2, 2.2, 0.2, 0, Math.PI * 2);
            ctx.ellipse(rx2 + 5, ry2 + 3, 3.0, 1.6, -0.15, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(20, 32, 16, 0.32)';
            ctx.beginPath();
            ctx.ellipse(rx2, ry2 + 1, 7.5, 3.0, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#335d24';
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            ctx.moveTo(rx2 - 4, ry2);
            ctx.lineTo(rx2 - 7, ry2 - 12);
            ctx.moveTo(rx2 - 1, ry2);
            ctx.lineTo(rx2 + 1, ry2 - 14);
            ctx.moveTo(rx2 + 2, ry2);
            ctx.lineTo(rx2 + 5, ry2 - 11);
            ctx.moveTo(rx2 + 4, ry2);
            ctx.lineTo(rx2 + 8, ry2 - 8);
            ctx.stroke();
            ctx.fillStyle = '#5e3b1b';
            ctx.beginPath();
            ctx.ellipse(rx2 + 1, ry2 - 12, 1.4, 2.8, 0.08, 0, Math.PI * 2);
            ctx.ellipse(rx2 - 6.5, ry2 - 10, 1.2, 2.3, -0.22, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Natural layered meadow grass tufts (dark root base + curved olive/sunlit blades!)
            if (r2 > 0.22) {
              const gx = px + (r1 - 0.5) * 28;
              const gy = py + (r3 - 0.5) * 12;
              ctx.fillStyle = 'rgba(26, 40, 16, 0.24)';
              ctx.beginPath();
              ctx.ellipse(gx, gy + 1, 5.2, 2.1, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle =
                tile.terrain === 'fertile' || tile.terrain === 'forest'
                  ? 'rgba(42, 74, 26, 0.78)'
                  : 'rgba(66, 86, 36, 0.68)';
              ctx.lineWidth = 1.15;
              ctx.beginPath();
              ctx.moveTo(gx - 2, gy);
              ctx.quadraticCurveTo(gx - 4.2, gy - 4, gx - 5.2, gy - 6.2);
              ctx.moveTo(gx, gy);
              ctx.quadraticCurveTo(gx - 0.4, gy - 4.5, gx + 0.8, gy - 7.6);
              ctx.moveTo(gx + 2, gy);
              ctx.quadraticCurveTo(gx + 4.4, gy - 3.5, gx + 5.4, gy - 5.4);
              ctx.stroke();
              // Sunlit golden-lime tip highlights on NW blades
              ctx.strokeStyle = 'rgba(154, 174, 86, 0.52)';
              ctx.lineWidth = 0.85;
              ctx.beginPath();
              ctx.moveTo(gx - 1, gy - 2);
              ctx.lineTo(gx - 2.6, gy - 6.8);
              ctx.moveTo(gx + 1, gy - 2);
              ctx.lineTo(gx + 2.8, gy - 6.0);
              ctx.stroke();
            }
            // Woodland ferns & small river/hill pebbles for natural topographic variety!
            if (tile.terrain === 'forest' && r1 > 0.52) {
              const fx = px + (r3 - 0.5) * 24;
              const fy = py + (r2 - 0.5) * 10;
              ctx.fillStyle = 'rgba(42, 82, 32, 0.74)';
              for (let fl = 0; fl < 5; fl++) {
                const fa = -Math.PI * 0.9 + (fl / 4) * Math.PI * 0.85;
                ctx.beginPath();
                ctx.ellipse(fx + Math.cos(fa) * 4, fy + Math.sin(fa) * 2.4 - 1, 3.8, 1.3, fa, 0, Math.PI * 2);
                ctx.fill();
              }
            } else if ((tile.terrain === 'hill' || r1 > 0.84) && r3 > 0.55) {
              // Subtle weathered fieldstones embedded in the turf
              const sx2 = px + (r2 - 0.5) * 24;
              const sy2 = py + (r1 - 0.5) * 10;
              ctx.fillStyle = 'rgba(128, 118, 100, 0.75)';
              ctx.beginPath();
              ctx.ellipse(sx2, sy2, 3.2, 1.8, 0.25, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = 'rgba(196, 186, 162, 0.45)';
              ctx.beginPath();
              ctx.ellipse(sx2 - 0.8, sy2 - 0.5, 1.4, 0.8, 0.2, 0, Math.PI * 2);
              ctx.fill();
            }
            // Natural wildflower clusters (organic patches of golden marigolds, tiny crimson poppies & jasmine!)
            const flowerPatch = valueNoise(tx * 0.22, ty * 0.22, seed + 1423);
            if (flowerPatch > 0.64 && r3 > 0.55 && tile.terrain !== 'forest') {
              const bx = px + (r2 - 0.5) * 22;
              const by = py + (r1 - 0.5) * 9;
              const petalCol = r1 > 0.52 ? '#eab032' : r1 > 0.24 ? '#f2ebd4' : '#d65b3a';
              ctx.fillStyle = petalCol;
              ctx.beginPath();
              ctx.arc(bx, by, 1.4, 0, Math.PI * 2);
              ctx.arc(bx + 3.4, by + 1.5, 1.15, 0, Math.PI * 2);
              ctx.arc(bx - 2.6, by + 2.1, 1.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }

    const chunk: TerrainChunk = { cx, cy, canvas, originX, originY };
    this.chunks.set(key, chunk);
    return chunk;
  }

  private getElevSafe(map: MapGrid, tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 1;
    return map.tiles[ty * map.width + tx].elevation;
  }

  private getTileSafe(map: MapGrid, tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return undefined;
    return map.tiles[ty * map.width + tx];
  }

  private isLand(tile: ReturnType<TerrainRenderer['getTileSafe']>): boolean {
    return !!tile && tile.terrain !== 'water' && tile.terrain !== 'shallow';
  }

  drawTerrain(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    buildings: BuildingState[],
    cam: CameraState,
    animTime: number,
    dtSec = 0.016,
    units: UnitState[] = [],
    resources: ResourceNode[] = [],
  ): void {
    this.ensureMap(map);

    const chunksX = Math.ceil(map.width / CHUNK_TILES);
    const chunksY = Math.ceil(map.height / CHUNK_TILES);
    const z = cam.zoom;

    const visibleChunks: TerrainChunk[] = [];
    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const anchorScreen = worldToScreen(cx * CHUNK_TILES, cy * CHUNK_TILES, 1, cam);
        const approxW = (CHUNK_TILES * TILE_W + TILE_W * 4) * z;
        const approxH = (CHUNK_TILES * TILE_H + 260) * z;
        if (
          anchorScreen.x + approxW * 0.65 < -140 ||
          anchorScreen.x - approxW * 0.65 > cam.viewWidth + 140 ||
          anchorScreen.y + approxH < -140 ||
          anchorScreen.y - 180 * z > cam.viewHeight + 140
        ) {
          continue;
        }
        visibleChunks.push(this.getOrBakeChunk(map, cx, cy));
      }
    }

    visibleChunks.sort((a, b) => a.cx + a.cy - (b.cx + b.cy));

    for (const chunk of visibleChunks) {
      const anchor = worldToScreen(chunk.cx * CHUNK_TILES, chunk.cy * CHUNK_TILES, 1, cam);
      ctx.drawImage(
        chunk.canvas,
        anchor.x - chunk.originX * z,
        anchor.y - chunk.originY * z,
        chunk.canvas.width * z,
        chunk.canvas.height * z,
      );
    }

    // === REAL-TIME PHYSICS WATER PASS (2D Shallow-Water PDE + WebGL2 Gerstner/Snell/Beer-Lambert/Fresnel Shader!) ===
    this.waterPhysics.stepSimulation(dtSec, animTime, map, units, resources);
    this.waterPhysics.render(ctx, cam, animTime);

    // Subtle floating Indian pink/ivory lotus blossoms bobbing gently on calm deep river pockets
    const span = Math.ceil(Math.max(cam.viewWidth / (TILE_W * z), cam.viewHeight / (TILE_H * z))) + 4;
    const minX = Math.max(0, Math.floor(cam.worldX - span));
    const maxX = Math.min(map.width - 1, Math.ceil(cam.worldX + span));
    const minY = Math.max(0, Math.floor(cam.worldY - span));
    const maxY = Math.min(map.height - 1, Math.ceil(cam.worldY + span));

    ctx.save();
    if (map.preset !== 'thar_frontier') {
      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const tile = map.tiles[ty * map.width + tx];
          if (tile.terrain !== 'water') continue;
          if (hash2d(tx, ty, 505) <= 0.935) continue;
          const p = worldToScreen(tx + 0.5, ty + 0.5, 1, cam);
          if (p.x < -40 || p.x > cam.viewWidth + 40 || p.y < -40 || p.y > cam.viewHeight + 40) continue;
          const bob = Math.sin(animTime * 1.9 + tx + ty) * 1.4 * z;
          ctx.fillStyle = 'rgba(24, 62, 34, 0.82)';
          ctx.beginPath();
          ctx.ellipse(p.x + 5 * z, p.y + 1 * z + bob, 5.2 * z, 2.6 * z, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f29cb8';
          ctx.beginPath();
          ctx.arc(p.x + 5 * z, p.y - 0.5 * z + bob, 2.0 * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Natural beaten-earth & worn sandstone-cobble settlement yards beneath land buildings (NOT flat ovals!)
    for (const b of buildings) {
      if (b.type === 'farm' || b.type === 'wall' || b.type === 'bandar') continue;
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.size * 0.5;
      const elev = this.getElevSafe(map, Math.floor(cx), Math.floor(cy));
      const sp = worldToScreen(cx, cy, elev, cam);
      if (sp.x < -200 || sp.x > cam.viewWidth + 200 || sp.y < -200 || sp.y > cam.viewHeight + 200) {
        continue;
      }
      const rx = (b.size * 0.58 + 0.48) * TILE_W * 0.5 * z;
      const ry = (b.size * 0.58 + 0.48) * TILE_H * 0.5 * z;
      const grad = ctx.createRadialGradient(sp.x, sp.y, rx * 0.18, sp.x, sp.y, rx);
      grad.addColorStop(0, 'rgba(132, 104, 70, 0.54)');
      grad.addColorStop(0.65, 'rgba(122, 96, 66, 0.24)');
      grad.addColorStop(1, 'rgba(122, 96, 66, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle scattered worn paving flagstones around major monuments
      if (b.size >= 2) {
        ctx.fillStyle = 'rgba(162, 144, 114, 0.34)';
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2 + (b.id % 5) * 0.4;
          const dist = 0.72 + hash2d(b.tileX + k, b.tileY, 777) * 0.22;
          const fx = sp.x + Math.cos(ang) * rx * dist;
          const fy = sp.y + Math.sin(ang) * ry * dist;
          ctx.beginPath();
          ctx.ellipse(fx, fy, 4.5 * z, 2.2 * z, ang * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /**
   * Truly Fluid Cloud-Mist 3-State Fog of War!
   * - Temporally dissolves smoothly over time as scouts advance (no popping squares!)
   * - 2x upscaled cubic smoothstep interpolation + organic cloud-noise edge warp
   * - Fast 2-pass separable Gaussian feather blur eliminates ALL geometric grid corners!
   */
  drawFogOverlay(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    fog: FogSnapshot | null,
    cam: CameraState,
    dtSec = 0.016,
  ): void {
    if (!fog) return;

    const mw = map.width;
    const mh = map.height;
    const n = mw * mh;
    const fw = mw * 2;
    const fh = mh * 2;

    if (!this.fogCanvas || !this.fogDisplay || this.fogDisplay.length !== n) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = fw;
      this.fogCanvas.height = fh;
      this.fogCtx = this.fogCanvas.getContext('2d')!;
      this.fogImageData = this.fogCtx.createImageData(fw, fh);
      this.fogDisplay = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = fog.cells[i];
        this.fogDisplay[i] = s === 0 ? 1.0 : s === 1 ? 0.52 : 0.0;
      }
      this.fogUpBuf = new Float32Array(fw * fh);
      this.fogTmpBuf = new Float32Array(fw * fh);
      this.fogDirty = true;
    }

    // 1. Temporal mist dissolve: smoothly ease current fog alpha toward latest sim state!
    const disp = this.fogDisplay;
    const blend = Math.min(1, dtSec * 7.5);
    let maxDiff = 0;
    for (let i = 0; i < n; i++) {
      const s = fog.cells[i];
      const target = s === 0 ? 1.0 : s === 1 ? 0.52 : 0.0;
      const d = target - disp[i];
      if (Math.abs(d) > 0.002) {
        disp[i] += d * blend;
        if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
      } else if (d !== 0) {
        disp[i] = target;
      }
    }

    this.fogUpdateAccum += dtSec;
    if (this.fogDirty || (maxDiff > 0.002 && this.fogUpdateAccum >= 0.032)) {
      this.fogDirty = false;
      this.fogUpdateAccum = 0;

      const up = this.fogUpBuf!;
      const tmp = this.fogTmpBuf!;

      // 2. 2x Upscale with cubic Hermite smoothstep + organic cloud-mist edge warp!
      for (let py = 0; py < fh; py++) {
        const wy = (py + 0.5) * 0.5;
        const rowOff = py * fw;
        for (let px = 0; px < fw; px++) {
          const wx = (px + 0.5) * 0.5;
          // Organic cloud-like boundary perturbation (eliminates straight diagonal grid walls!)
          const n1 = valueNoise(wx * 0.42, wy * 0.42, 991) - 0.5;
          const n2 = valueNoise(wx * 0.95 + 17.3, wy * 0.95 + 9.1, 1217) - 0.5;
          const swx = wx + (n1 * 0.85 + n2 * 0.35);
          const swy = wy + (n2 * 0.85 - n1 * 0.35);
          up[rowOff + px] = this.sampleField(disp, mw, mh, swx, swy);
        }
      }

      // 3. Fast 2-pass separable 5-tap Gaussian feather blur (radius=2 on 2x grid = velvety cloud rim!)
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

      const data = this.fogImageData!.data;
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
          // Slightly warm smoky mist along reveal rim transitioning into deep medieval ink black
          const mistRim = Math.sin(Math.min(1, a) * Math.PI) * 0.5;
          const p = (y0 + px) * 4;
          data[p] = (14 + mistRim * 22) | 0;
          data[p + 1] = (11 + mistRim * 16) | 0;
          data[p + 2] = (8 + mistRim * 10) | 0;
          data[p + 3] = clamp255(a * 255);
        }
      }
      this.fogCtx!.putImageData(this.fogImageData!, 0, 0);
    }

    const z = cam.zoom;
    const hw = TILE_W * 0.5 * z;
    const hh = TILE_H * 0.5 * z;
    const origin = worldToScreen(0, 0, 1, cam);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.transform(hw, hh, -hw, hh, origin.x, origin.y);
    ctx.fillStyle = '#0e0b08';
    ctx.fillRect(-20, -20, map.width + 40, 20.6);
    ctx.fillRect(-20, map.height - 0.6, map.width + 40, 20.6);
    ctx.fillRect(-20, -0.6, 20.6, map.height + 1.2);
    ctx.fillRect(map.width - 0.6, -0.6, 20.6, map.height + 1.2);
    ctx.drawImage(this.fogCanvas, 0, 0, map.width, map.height);
    ctx.restore();
  }
}
