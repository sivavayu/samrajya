import type { BuildingState, FormationType, MapGrid, ResourceNode, UnitState, Vec2 } from '../types.js';
import { BUILDINGS } from '../data/buildings.js';
import { UNITS } from '../data/units.js';

/**
 * High-Performance Zero-Allocation Binary Min-Heap backed by TypedArrays.
 * Eliminates per-node object allocations and GC pauses during large army battles.
 */
class TypedMinHeap {
  private idxs: Int32Array;
  private keys: Float32Array;
  private count = 0;

  constructor(initialCapacity = 4096) {
    this.idxs = new Int32Array(initialCapacity);
    this.keys = new Float32Array(initialCapacity);
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
  }

  push(idx: number, key: number): void {
    if (this.count >= this.idxs.length) {
      const nextCap = this.idxs.length * 2;
      const nextIdxs = new Int32Array(nextCap);
      const nextKeys = new Float32Array(nextCap);
      nextIdxs.set(this.idxs);
      nextKeys.set(this.keys);
      this.idxs = nextIdxs;
      this.keys = nextKeys;
    }
    let i = this.count++;
    const idxs = this.idxs;
    const keys = this.keys;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      idxs[i] = idxs[p];
      keys[i] = keys[p];
      i = p;
    }
    idxs[i] = idx;
    keys[i] = key;
  }

  pop(): number {
    const idxs = this.idxs;
    const keys = this.keys;
    const top = idxs[0];
    const n = --this.count;
    if (n > 0) {
      const lastIdx = idxs[n];
      const lastKey = keys[n];
      let i = 0;
      const half = n >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < n && keys[right] < keys[child]) child = right;
        if (lastKey <= keys[child]) break;
        idxs[i] = idxs[child];
        keys[i] = keys[child];
        i = child;
      }
      idxs[i] = lastIdx;
      keys[i] = lastKey;
    }
    return top;
  }
}

export type NavDomain = 'land' | 'water';

export interface FlowField {
  readonly key: string;
  readonly goalX: number;
  readonly goalY: number;
  readonly team: number;
  readonly domain: NavDomain;
  navVersion: number;
  readonly integration: Int32Array;
  readonly dirX: Float32Array;
  readonly dirY: Float32Array;
  lastUsedTick: number;
}

const SQRT2 = Math.SQRT2;
const INV_SQRT2 = Math.SQRT1_2;
const OCTILE_K = SQRT2 - 2;

// Flat typed direction tables for zero-overhead inner loops
const DIR_DX = new Int8Array([1, -1, 0, 0, 1, -1, 1, -1]);
const DIR_DY = new Int8Array([0, 0, 1, -1, 1, 1, -1, -1]);
const DIR_COST = new Float32Array([1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2]);
const DIR_INV_COST = new Float32Array([1, 1, 1, 1, INV_SQRT2, INV_SQRT2, INV_SQRT2, INV_SQRT2]);
const DIR_NORM_X = new Float32Array([1, -1, 0, 0, INV_SQRT2, -INV_SQRT2, INV_SQRT2, -INV_SQRT2]);
const DIR_NORM_Y = new Float32Array([0, 0, 1, -1, INV_SQRT2, INV_SQRT2, -INV_SQRT2, -INV_SQRT2]);

/**
 * AAA RTS Navigation Engine combining:
 * 1. Connected-Component Region Map (O(1) unreachable island / sealed-wall rejection & frontier clamping)
 * 2. Multi-Source Clearance Distance Field + Prebaked Tile Penalty LUTs
 * 3. Cached Multi-Unit Dijkstra Integration + Zero-Alloc Bilinear Continuous Flow Fields
 * 4. Zero-Allocation Stamp-Based A* with Adaptive Stride + Binary-Refine Corridor String-Pulling
 * 5. Tactical Combined-Arms Formation Generator (Chaturanga rank ordering + spiral walkable slot snapping)
 */
export class NavigationGrid {
  readonly width: number;
  readonly height: number;
  /** 0 = passable, -1 = permanently blocked (water/mountain/building), >0 = teamId of passable gate */
  private blocked: Int16Array;
  /** 0 = navigable water (water/shallow), -1 = land/blocked for ships */
  private waterBlocked: Int8Array;
  /** Chebyshev clearance distance (0 = blocked, 1 = wall-adjacent, 2..6 = open terrain) */
  private clearance: Uint8Array;
  private waterClearance: Uint8Array;
  /** 1 if any solid tree/mine/quarry/orchard lies within 1 tile of `(tx, ty)` — O(1) guard for solid push-out! */
  private solidResNear: Uint8Array;
  /** Precomputed move penalties baked once per rebuild() */
  private landPenalty: Float32Array;
  private landWidePenalty: Float32Array;
  private waterPenalty: Float32Array;
  /** Quantized integer move penalties (*8) for O(V) Dial's Bucketed Dijkstra Flow Fields! */
  private landPenInt: Uint8Array;
  private waterPenInt: Uint8Array;
  /** Connected-component region IDs (0 = unwalkable, >=1 = component ID) for O(1) reachability! */
  private baseLandRegion: Int16Array;
  private waterRegion: Int16Array;
  private teamLandRegions = new Map<number, Int16Array>();
  private hasGates = false;
  private waterBaked = false;
  /** Monotonic version incremented every time buildings/trees change */
  private version = 0;

  // Reusable zero-allocation search buffers for A*, BFS, Dial's Bucket Queue, and Flow Fields
  private readonly total: number;
  private gScore: Float32Array;
  private cameFrom: Int32Array;
  private visitedStamp: Uint32Array;
  private closedStamp: Uint32Array;
  private currentStamp = 1;
  private heap: TypedMinHeap;
  private bfsQueue: Int32Array;
  private rawPathBuf: Int32Array;
  private dialBuckets: Int32Array[];
  private dialLen: Int32Array;

  // LRU cache of Dijkstra Flow Fields keyed by `${domain}:${team}:${gx}:${gy}`
  private flowCache = new Map<string, FlowField>();
  private readonly maxFlowCache = 28;
  private accessCounter = 0;

  constructor(private readonly map: MapGrid) {
    this.width = map.width;
    this.height = map.height;
    this.total = this.width * this.height;
    this.blocked = new Int16Array(this.total);
    this.waterBlocked = new Int8Array(this.total);
    this.clearance = new Uint8Array(this.total);
    this.waterClearance = new Uint8Array(this.total);
    this.solidResNear = new Uint8Array(this.total);
    this.landPenalty = new Float32Array(this.total);
    this.landWidePenalty = new Float32Array(this.total);
    this.waterPenalty = new Float32Array(this.total);
    this.landPenInt = new Uint8Array(this.total);
    this.waterPenInt = new Uint8Array(this.total);
    this.baseLandRegion = new Int16Array(this.total);
    this.waterRegion = new Int16Array(this.total);
    this.gScore = new Float32Array(this.total);
    this.cameFrom = new Int32Array(this.total);
    this.visitedStamp = new Uint32Array(this.total);
    this.closedStamp = new Uint32Array(this.total);
    this.heap = new TypedMinHeap(Math.min(16384, this.total));
    this.bfsQueue = new Int32Array(this.total);
    this.rawPathBuf = new Int32Array(this.total);
    this.dialBuckets = Array.from({ length: 16 }, () => new Int32Array(Math.max(256, this.width * 4)));
    this.dialLen = new Int32Array(16);
    this.rebuild([], new Map());
  }

  get navVersion(): number {
    return this.version;
  }

  hasSolidResourceNear(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return false;
    return this.solidResNear[ty * this.width + tx] !== 0;
  }

  rebuild(
    buildings: BuildingState[],
    playerTeams: Map<number, number>,
    resources?: Iterable<ResourceNode>,
  ): void {
    const { width, height, tiles } = this.map;
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;

    for (let i = 0, len = tiles.length; i < len; i++) {
      blocked[i] = tiles[i].passable ? 0 : -1;
    }
    if (!this.waterBaked) {
      for (let i = 0, len = tiles.length; i < len; i++) {
        const t = tiles[i].terrain;
        waterBlocked[i] = t === 'water' || t === 'shallow' ? 0 : -1;
      }
    }

    // Solid natural obstacles: standing trees, orchard bushes, gold mines & stone quarries block units!
    const srNear = this.solidResNear;
    srNear.fill(0);
    if (resources) {
      for (const r of resources) {
        if (r.amount <= 0) continue;
        const kind = r.kind;
        const isSolid =
          (kind === 'teak_forest' && !r.felled) ||
          kind === 'orchard' ||
          kind === 'gold_mine' ||
          kind === 'stone_quarry';
        if (!isSolid) continue;
        const tx = Math.floor(r.x);
        const ty = Math.floor(r.y);
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
        blocked[ty * width + tx] = -1;
        const y0 = ty > 1 ? ty - 2 : 0;
        const y1 = ty + 2 < height ? ty + 2 : height - 1;
        const x0 = tx > 1 ? tx - 2 : 0;
        const x1 = tx + 2 < width ? tx + 2 : width - 1;
        for (let ny = y0; ny <= y1; ny++) {
          const row = ny * width;
          for (let nx = x0; nx <= x1; nx++) srNear[row + nx] = 1;
        }
      }
    }

    let anyGate = false;
    let waterChanged = !this.waterBaked;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      if (def.isFarm) continue; // units walk freely across farms
      const team = playerTeams.get(b.ownerId) ?? 0;
      if (def.isGate) anyGate = true;
      const val = def.isGate ? team : -1;
      const blockWater = !def.isDock;
      for (let dy = 0; dy < b.size; dy++) {
        const ty = b.tileY + dy;
        if (ty < 0 || ty >= height) continue;
        const row = ty * width;
        for (let dx = 0; dx < b.size; dx++) {
          const tx = b.tileX + dx;
          if (tx < 0 || tx >= width) continue;
          const idx = row + tx;
          blocked[idx] = val;
          if (blockWater && waterBlocked[idx] === 0) {
            waterBlocked[idx] = -1;
            waterChanged = true;
          }
        }
      }
    }

    this.hasGates = anyGate;
    this.teamLandRegions.clear();
    this.recomputeClearanceAndPenalties(waterChanged);
    this.computeRegionsFor(0, 'land', this.baseLandRegion);
    if (waterChanged) {
      this.computeRegionsFor(0, 'water', this.waterRegion);
      this.waterBaked = true;
    }
    this.version++;
    this.flowCache.clear();
  }

  /**
   * O(1) Incremental land building insertion: blocks the building's footprint tiles,
   * updates Chebyshev clearance & penalties ONLY in a local ±7 tile patch, and checks
   * topologically whether the 1-tile perimeter around the building remains connected.
   * Returns `true` if handled incrementally; returns `false` if a full rebuild is needed (e.g. gate/dock/chokepoint split).
   */
  blockBuildingIncremental(b: BuildingState, team: number): boolean {
    const def = BUILDINGS[b.type];
    if (def.isFarm) return true;
    if (def.isGate || def.isDock) return false;

    const w = this.width;
    const h = this.height;
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;

    // Check if any tile overlaps water (rare) -> fall back to full rebuild
    for (let dy = 0; dy < b.size; dy++) {
      const ty = b.tileY + dy;
      if (ty < 0 || ty >= h) continue;
      const row = ty * w;
      for (let dx = 0; dx < b.size; dx++) {
        const tx = b.tileX + dx;
        if (tx < 0 || tx >= w) continue;
        if (waterBlocked[row + tx] === 0) return false;
      }
    }

    // Mark footprint blocked
    for (let dy = 0; dy < b.size; dy++) {
      const ty = b.tileY + dy;
      if (ty < 0 || ty >= h) continue;
      const row = ty * w;
      for (let dx = 0; dx < b.size; dx++) {
        const tx = b.tileX + dx;
        if (tx < 0 || tx >= w) continue;
        blocked[row + tx] = -1;
        this.baseLandRegion[row + tx] = 0;
      }
    }

    // Topological chokepoint test: walk the 1-tile perimeter ring around the building.
    // Count how many blocked->walkable transitions occur along the ring; if <= 1 walkable arc exists,
    // blocking the building CANNOT disconnect any two tiles on the map!
    const x0 = b.tileX - 1;
    const y0 = b.tileY - 1;
    const x1 = b.tileX + b.size;
    const y1 = b.tileY + b.size;
    let prevWalk = -1;
    let firstWalk = -1;
    let transitions = 0;
    const checkRing = (rx: number, ry: number) => {
      const wk =
        rx >= 0 && ry >= 0 && rx < w && ry < h && blocked[ry * w + rx] === 0 ? 1 : 0;
      if (firstWalk === -1) firstWalk = wk;
      else if (wk !== prevWalk) transitions++;
      prevWalk = wk;
    };
    for (let x = x0; x <= x1; x++) checkRing(x, y0);
    for (let y = y0 + 1; y <= y1; y++) checkRing(x1, y);
    for (let x = x1 - 1; x >= x0; x--) checkRing(x, y1);
    for (let y = y1 - 1; y > y0; y--) checkRing(x0, y);
    if (firstWalk !== -1 && prevWalk !== firstWalk) transitions++;

    // Local ±7 tile Chebyshev clearance + penalty update (only ~250 tiles instead of 9,216!)
    const pad = 7;
    const lx0 = Math.max(0, b.tileX - pad);
    const ly0 = Math.max(0, b.tileY - pad);
    const lx1 = Math.min(w - 1, b.tileX + b.size - 1 + pad);
    const ly1 = Math.min(h - 1, b.tileY + b.size - 1 + pad);
    const clr = this.clearance;
    const tiles = this.map.tiles;
    const lp = this.landPenalty;
    const lwp = this.landWidePenalty;
    const lpi = this.landPenInt;

    for (let y = ly0; y <= ly1; y++) {
      const row = y * w;
      const yEdge = y === 0 || y === h - 1;
      for (let x = lx0; x <= lx1; x++) {
        const idx = row + x;
        if (blocked[idx] < 0) {
          clr[idx] = 0;
        } else if (yEdge || x === 0 || x === w - 1) {
          clr[idx] = 1;
        } else {
          let m = clr[idx - 1];
          const up = clr[idx - w];
          if (up < m) m = up;
          const ul = clr[idx - w - 1];
          if (ul < m) m = ul;
          const ur = clr[idx - w + 1];
          if (ur < m) m = ur;
          if (m + 1 < clr[idx]) clr[idx] = m + 1;
        }
      }
    }
    for (let y = ly1; y >= ly0; y--) {
      const row = y * w;
      for (let x = lx1; x >= lx0; x--) {
        const idx = row + x;
        const c = clr[idx];
        if (c > 1 && x < w - 1 && y < h - 1 && x > 0 && y > 0) {
          let m = clr[idx + 1];
          const dn = clr[idx + w];
          if (dn < m) m = dn;
          const dl = clr[idx + w - 1];
          if (dl < m) m = dl;
          const dr = clr[idx + w + 1];
          if (dr < m) m = dr;
          if (m + 1 < c) clr[idx] = m + 1;
        }
        const cl = clr[idx];
        const isShallow = tiles[idx].terrain === 'shallow';
        lp[idx] = (cl <= 1 ? 0.22 : 0) + (isShallow ? 0.12 : 0);
        lwp[idx] = (cl <= 1 ? 0.65 : cl === 2 ? 0.16 : 0) + (isShallow ? 0.12 : 0);
        lpi[idx] = (cl <= 1 ? 1 : 0) + (isShallow ? 1 : 0);
      }
    }

    if (transitions > 2) {
      // Building bridged two obstacles (may have sealed a wall!) -> recompute connected regions!
      this.computeRegionsFor(0, 'land', this.baseLandRegion);
      this.teamLandRegions.clear();
    } else if (this.teamLandRegions.size > 0) {
      for (const teamReg of this.teamLandRegions.values()) {
        for (let dy = 0; dy < b.size; dy++) {
          const ty = b.tileY + dy;
          if (ty < 0 || ty >= h) continue;
          const row = ty * w;
          for (let dx = 0; dx < b.size; dx++) {
            const tx = b.tileX + dx;
            if (tx >= 0 && tx < w) teamReg[row + tx] = 0;
          }
        }
      }
    }

    this.version++;
    if (transitions > 2) {
      this.flowCache.clear();
    } else if (this.flowCache.size > 0) {
      // Only evict flow fields near the newly placed non-chokepoint building; keep distant fields valid!
      const bcx = b.tileX + b.size * 0.5;
      const bcy = b.tileY + b.size * 0.5;
      for (const [k, ff] of this.flowCache) {
        const dx = ff.goalX - bcx;
        const dy = ff.goalY - bcy;
        if (dx * dx + dy * dy < 900) {
          this.flowCache.delete(k);
        } else {
          ff.navVersion = this.version;
        }
      }
    }
    return true;
  }

  /**
   * O(1) Incremental tile unblocking when a single standing tree is felled or a mine/orchard depletes!
   * Avoids full 96x96 rebuild(), avoids flushing cached Flow Fields, and avoids mass repath storms!
   */
  unblockResourceTile(tx: number, ty: number): void {
    const w = this.width;
    const h = this.height;
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) return;
    const idx = ty * w + tx;
    if (!this.map.tiles[idx].passable) return;
    if (this.blocked[idx] === 0) return;

    this.blocked[idx] = 0;
    this.clearance[idx] = 1;
    const isShallow = this.map.tiles[idx].terrain === 'shallow';
    this.landPenalty[idx] = 0.22 + (isShallow ? 0.12 : 0);
    this.landWidePenalty[idx] = 0.65 + (isShallow ? 0.12 : 0);
    this.landPenInt[idx] = 1 + (isShallow ? 1 : 0);

    // Inherit connected-component region ID from any adjacent walkable tile;
    // only recompute regions if unblocking this tile actually bridges 2 previously disconnected components!
    const reg = this.baseLandRegion;
    let foundReg = 0;
    let bridged = false;
    if (tx + 1 < w) {
      const r = reg[idx + 1];
      if (r > 0) { if (foundReg === 0) foundReg = r; else if (foundReg !== r) bridged = true; }
    }
    if (tx > 0) {
      const r = reg[idx - 1];
      if (r > 0) { if (foundReg === 0) foundReg = r; else if (foundReg !== r) bridged = true; }
    }
    if (ty + 1 < h) {
      const r = reg[idx + w];
      if (r > 0) { if (foundReg === 0) foundReg = r; else if (foundReg !== r) bridged = true; }
    }
    if (ty > 0) {
      const r = reg[idx - w];
      if (r > 0) { if (foundReg === 0) foundReg = r; else if (foundReg !== r) bridged = true; }
    }
    if (bridged) {
      this.computeRegionsFor(0, 'land', this.baseLandRegion);
      this.teamLandRegions.clear();
    } else if (foundReg > 0) {
      reg[idx] = foundReg;
      for (const teamReg of this.teamLandRegions.values()) {
        teamReg[idx] =
          (tx + 1 < w && teamReg[idx + 1] > 0 ? teamReg[idx + 1] : 0) ||
          (tx > 0 && teamReg[idx - 1] > 0 ? teamReg[idx - 1] : 0) ||
          (ty + 1 < h && teamReg[idx + w] > 0 ? teamReg[idx + w] : 0) ||
          (ty > 0 && teamReg[idx - w] > 0 ? teamReg[idx - w] : 0);
      }
    }
  }

  /**
   * 2-Pass O(N) Linear Chebyshev Chamfer Distance Transform (exact 0..6 L_inf distance, 6x faster than BFS!)
   * + prebaked tile move penalty LUTs!
   */
  private recomputeClearanceAndPenalties(recomputeWater: boolean): void {
    const w = this.width;
    const h = this.height;
    const total = this.total;
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;
    const clrLand = this.clearance;
    const clrWater = this.waterClearance;

    const computeChamfer = (isBlk: Int16Array | Int8Array, clr: Uint8Array) => {
      // Pass 1: Top-left -> bottom-right
      for (let y = 0; y < h; y++) {
        const row = y * w;
        const yEdge = y === 0 || y === h - 1;
        for (let x = 0; x < w; x++) {
          const idx = row + x;
          if (isBlk[idx] < 0) {
            clr[idx] = 0;
          } else if (yEdge || x === 0 || x === w - 1) {
            clr[idx] = 1;
          } else {
            let m = clr[idx - 1];
            const up = clr[idx - w];
            if (up < m) m = up;
            const ul = clr[idx - w - 1];
            if (ul < m) m = ul;
            const ur = clr[idx - w + 1];
            if (ur < m) m = ur;
            clr[idx] = m < 6 ? m + 1 : 6;
          }
        }
      }
      // Pass 2: Bottom-right -> top-left
      for (let y = h - 2; y >= 1; y--) {
        const row = y * w;
        for (let x = w - 2; x >= 1; x--) {
          const idx = row + x;
          let c = clr[idx];
          if (c <= 1) continue;
          let m = clr[idx + 1];
          const dn = clr[idx + w];
          if (dn < m) m = dn;
          const dl = clr[idx + w - 1];
          if (dl < m) m = dl;
          const dr = clr[idx + w + 1];
          if (dr < m) m = dr;
          if (m + 1 < c) clr[idx] = m + 1;
        }
      }
    };

    computeChamfer(blocked, clrLand);

    const tiles = this.map.tiles;
    const lp = this.landPenalty;
    const lwp = this.landWidePenalty;
    const lpi = this.landPenInt;
    for (let i = 0; i < total; i++) {
      const isShallow = tiles[i].terrain === 'shallow';
      const cl = clrLand[i];
      lp[i] = (cl <= 1 ? 0.22 : 0) + (isShallow ? 0.12 : 0);
      lwp[i] = (cl <= 1 ? 0.65 : cl === 2 ? 0.16 : 0) + (isShallow ? 0.12 : 0);
      lpi[i] = (cl <= 1 ? 1 : 0) + (isShallow ? 1 : 0);
    }

    if (recomputeWater) {
      computeChamfer(waterBlocked, clrWater);
      const wp = this.waterPenalty;
      const wpi = this.waterPenInt;
      for (let i = 0; i < total; i++) {
        const isShallow = tiles[i].terrain === 'shallow';
        const cw = clrWater[i];
        wp[i] = (cw <= 1 ? 0.22 : 0) + (isShallow ? 0.18 : 0);
        wpi[i] = (cw <= 1 ? 1 : 0) + (isShallow ? 1 : 0);
      }
    }
  }

  /**
   * 4-connected flood fill assigning identical region IDs to mutually reachable tiles.
   * Note: Diagonal moves in our nav require BOTH cardinal neighbors to be walkable (no corner cutting),
   * so 4-connectivity is mathematically identical to 8-connectivity with strict corner-cut prevention!
   */
  private computeRegionsFor(team: number, domain: NavDomain, out: Int16Array): void {
    out.fill(0);
    const w = this.width;
    const h = this.height;
    const total = this.total;
    const q = this.bfsQueue;
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;
    let regionId = 0;

    if (domain === 'water') {
      for (let i = 0; i < total; i++) {
        if (out[i] !== 0 || waterBlocked[i] !== 0) continue;
        regionId++;
        out[i] = regionId;
        let head = 0;
        let tail = 0;
        q[tail++] = i;
        while (head < tail) {
          const cur = q[head++];
          const cx = cur % w;
          const cy = (cur - cx) / w;
          if (cx + 1 < w) {
            const ni = cur + 1;
            if (out[ni] === 0 && waterBlocked[ni] === 0) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
          if (cx > 0) {
            const ni = cur - 1;
            if (out[ni] === 0 && waterBlocked[ni] === 0) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
          if (cy + 1 < h) {
            const ni = cur + w;
            if (out[ni] === 0 && waterBlocked[ni] === 0) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
          if (cy > 0) {
            const ni = cur - w;
            if (out[ni] === 0 && waterBlocked[ni] === 0) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
        }
      }
      return;
    }

    for (let i = 0; i < total; i++) {
      if (out[i] !== 0) continue;
      const cell = blocked[i];
      if (cell !== 0 && (team <= 0 || cell !== team)) continue;
      regionId++;
      out[i] = regionId;
      let head = 0;
      let tail = 0;
      q[tail++] = i;
      while (head < tail) {
        const cur = q[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx + 1 < w) {
          const ni = cur + 1;
          if (out[ni] === 0) {
            const c = blocked[ni];
            if (c === 0 || (team > 0 && c === team)) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
        }
        if (cx > 0) {
          const ni = cur - 1;
          if (out[ni] === 0) {
            const c = blocked[ni];
            if (c === 0 || (team > 0 && c === team)) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
        }
        if (cy + 1 < h) {
          const ni = cur + w;
          if (out[ni] === 0) {
            const c = blocked[ni];
            if (c === 0 || (team > 0 && c === team)) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
        }
        if (cy > 0) {
          const ni = cur - w;
          if (out[ni] === 0) {
            const c = blocked[ni];
            if (c === 0 || (team > 0 && c === team)) {
              out[ni] = regionId;
              q[tail++] = ni;
            }
          }
        }
      }
    }
  }

  private getRegionArray(team: number, domain: NavDomain): Int16Array {
    if (domain === 'water') return this.waterRegion;
    if (!this.hasGates || team <= 0) return this.baseLandRegion;
    let arr = this.teamLandRegions.get(team);
    if (!arr) {
      arr = new Int16Array(this.total);
      this.computeRegionsFor(team, 'land', arr);
      this.teamLandRegions.set(team, arr);
    }
    return arr;
  }

  /** O(1) reachability test using connected-component region map */
  areConnected(
    tx0: number,
    ty0: number,
    tx1: number,
    ty1: number,
    team: number,
    domain: NavDomain = 'land',
  ): boolean {
    if (
      tx0 < 0 ||
      ty0 < 0 ||
      tx0 >= this.width ||
      ty0 >= this.height ||
      tx1 < 0 ||
      ty1 < 0 ||
      tx1 >= this.width ||
      ty1 >= this.height
    ) {
      return false;
    }
    const regions = this.getRegionArray(team, domain);
    const r0 = regions[ty0 * this.width + tx0];
    return r0 !== 0 && r0 === regions[ty1 * this.width + tx1];
  }

  isWalkable(tx: number, ty: number, team: number, domain: NavDomain = 'land'): boolean {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return false;
    const idx = ty * this.width + tx;
    if (domain === 'water') {
      return this.waterBlocked[idx] === 0;
    }
    const cell = this.blocked[idx];
    return cell === 0 || cell === team;
  }

  getClearance(tx: number, ty: number, domain: NavDomain = 'land'): number {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return 0;
    return domain === 'water'
      ? this.waterClearance[ty * this.width + tx]
      : this.clearance[ty * this.width + tx];
  }

  /** Compute average radian direction from a Bandar Dock out into adjacent water */
  computeDockWaterDir(tileX: number, tileY: number, size: number): number {
    const cx = tileX + size * 0.5;
    const cy = tileY + size * 0.5;
    let vx = 0;
    let vy = 0;
    for (let dy = -2; dy <= size + 1; dy++) {
      for (let dx = -2; dx <= size + 1; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) continue;
        const t = this.map.tiles[ty * this.width + tx];
        if (t.terrain === 'water' || t.terrain === 'shallow') {
          const w = t.terrain === 'water' ? 2.0 : 0.8;
          vx += (tx + 0.5 - cx) * w;
          vy += (ty + 0.5 - cy) * w;
        }
      }
    }
    if (Math.hypot(vx, vy) < 0.01) return Math.PI * 0.25;
    return Math.atan2(vy, vx);
  }

  /** Find nearest navigable water tile adjacent to a Bandar Dock for spawning ships */
  findDockWaterSpawn(tileX: number, tileY: number, size: number): Vec2 {
    const cx = tileX + size * 0.5;
    const cy = tileY + size * 0.5;
    let best: Vec2 | null = null;
    let bestScore = Infinity;
    for (let r = 1; r <= 5; r++) {
      for (let dy = -r; dy <= size + r - 1; dy++) {
        for (let dx = -r; dx <= size + r - 1; dx++) {
          const tx = tileX + dx;
          const ty = tileY + dy;
          if (!this.isWalkable(tx, ty, 0, 'water')) continue;
          const isDeep = this.map.tiles[ty * this.width + tx].terrain === 'water';
          const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy) - (isDeep ? 0.6 : 0);
          if (d < bestScore) {
            bestScore = d;
            best = { x: tx + 0.5, y: ty + 0.5 };
          }
        }
      }
      if (best) return best;
    }
    return { x: cx, y: cy };
  }

  /** Zero-allocation soft wall repulsion writing directly into `out` */
  getWallRepulsionOut(
    x: number,
    y: number,
    radius: number,
    team: number,
    domain: NavDomain,
    out: Vec2,
  ): void {
    const w = this.width;
    const h = this.height;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    let rx = 0;
    let ry = 0;
    const pad = Math.min(0.48, radius + 0.14);
    const pad2 = pad * pad;
    const isWater = domain === 'water';
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;

    for (let dy = -1; dy <= 1; dy++) {
      const ny = ty + dy;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        let walk = false;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          const idx = ny * w + nx;
          if (isWater) {
            walk = waterBlocked[idx] === 0;
          } else {
            const c = blocked[idx];
            walk = c === 0 || c === team;
          }
        }
        if (walk) continue;
        const closestX = x < nx ? nx : x > nx + 1 ? nx + 1 : x;
        const closestY = y < ny ? ny : y > ny + 1 ? ny + 1 : y;
        const vx = x - closestX;
        const vy = y - closestY;
        const d2 = vx * vx + vy * vy;
        if (d2 < pad2 && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const strength = (pad - d) / (pad * d);
          rx += vx * strength;
          ry += vy * strength;
        }
      }
    }
    out.x = rx;
    out.y = ry;
  }

  /** Soft repulsion vector pushing units slightly away from adjacent blocked tile edges */
  getWallRepulsion(x: number, y: number, radius: number, team: number, domain: NavDomain = 'land'): Vec2 {
    const out: Vec2 = { x: 0, y: 0 };
    this.getWallRepulsionOut(x, y, radius, team, domain, out);
    return out;
  }

  findNearestWalkable(
    tx: number,
    ty: number,
    team: number,
    maxRadius = 10,
    preferClearance = false,
    domain: NavDomain = 'land',
  ): { x: number; y: number } {
    const cx = Math.max(0, Math.min(this.width - 1, Math.floor(tx)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.floor(ty)));
    if (this.isWalkable(cx, cy, team, domain)) return { x: cx, y: cy };
    for (let r = 1; r <= maxRadius; r++) {
      let bestX = -1;
      let bestY = -1;
      let bestScore = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= this.height) continue;
        for (let dx = -r; dx <= r; dx++) {
          if (dx !== -r && dx !== r && dy !== -r && dy !== r) continue;
          const nx = cx + dx;
          if (!this.isWalkable(nx, ny, team, domain)) continue;
          const clrBonus = preferClearance ? Math.min(3, this.getClearance(nx, ny, domain)) * 0.25 : 0;
          const score = dx * dx + dy * dy - clrBonus;
          if (score < bestScore) {
            bestScore = score;
            bestX = nx;
            bestY = ny;
          }
        }
      }
      if (bestX !== -1) return { x: bestX, y: bestY };
    }
    return { x: cx, y: cy };
  }

  /** Fast spiral search for the closest tile to `(gx, gy)` belonging to `requiredRegion` */
  private findNearestInRegion(
    gx: number,
    gy: number,
    requiredRegion: number,
    regions: Int16Array,
    maxRadius = 24,
  ): { x: number; y: number } | null {
    const w = this.width;
    const h = this.height;
    for (let r = 1; r <= maxRadius; r++) {
      let bestX = -1;
      let bestY = -1;
      let bestD2 = Infinity;
      const minY = Math.max(0, gy - r);
      const maxY = Math.min(h - 1, gy + r);
      const minX = Math.max(0, gx - r);
      const maxX = Math.min(w - 1, gx + r);
      // Top and bottom rows of ring
      for (let nx = minX; nx <= maxX; nx++) {
        if (gy - r >= 0 && regions[(gy - r) * w + nx] === requiredRegion) {
          const d2 = (nx - gx) * (nx - gx) + r * r;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = nx;
            bestY = gy - r;
          }
        }
        if (gy + r < h && regions[(gy + r) * w + nx] === requiredRegion) {
          const d2 = (nx - gx) * (nx - gx) + r * r;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = nx;
            bestY = gy + r;
          }
        }
      }
      // Left and right columns of ring
      for (let ny = minY + 1; ny < maxY; ny++) {
        const row = ny * w;
        if (gx - r >= 0 && regions[row + gx - r] === requiredRegion) {
          const d2 = r * r + (ny - gy) * (ny - gy);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = gx - r;
            bestY = ny;
          }
        }
        if (gx + r < w && regions[row + gx + r] === requiredRegion) {
          const d2 = r * r + (ny - gy) * (ny - gy);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = gx + r;
            bestY = ny;
          }
        }
      }
      if (bestX !== -1) return { x: bestX, y: bestY };
    }
    return null;
  }

  private nextStamp(): number {
    this.currentStamp++;
    if (this.currentStamp >= 0xfffffff0) {
      this.visitedStamp.fill(0);
      this.closedStamp.fill(0);
      this.currentStamp = 1;
    }
    return this.currentStamp;
  }

  /**
   * Build or retrieve a cached full-map O(V) Dial's Bucketed Dijkstra Flow Field
   * for a target tile `(goalX, goalY)` and team.
   * Uses a 16-bucket circular ring (O(1) push/pop, ZERO heap sifts, pure integer math!)
   * -> 3x-5x faster than Binary-Heap Dijkstra while producing exact shortest paths!
   */
  getFlowField(goalX: number, goalY: number, team: number, domain: NavDomain = 'land'): FlowField {
    const rawGx = Math.max(0, Math.min(this.width - 1, Math.floor(goalX)));
    const rawGy = Math.max(0, Math.min(this.height - 1, Math.floor(goalY)));
    let gx = rawGx;
    let gy = rawGy;
    if (!this.isWalkable(gx, gy, team, domain)) {
      const goal = this.findNearestWalkable(goalX, goalY, team, 10, false, domain);
      gx = goal.x;
      gy = goal.y;
    }
    const key = `${domain}:${team}:${gx}:${gy}`;
    const cached = this.flowCache.get(key);
    if (cached && cached.navVersion === this.version) {
      cached.lastUsedTick = ++this.accessCounter;
      return cached;
    }

    // Evict least-recently-used flow field if cache is full
    if (this.flowCache.size >= this.maxFlowCache) {
      let oldestKey = '';
      let oldestTick = Infinity;
      for (const [k, ff] of this.flowCache) {
        if (ff.lastUsedTick < oldestTick) {
          oldestTick = ff.lastUsedTick;
          oldestKey = k;
        }
      }
      if (oldestKey) this.flowCache.delete(oldestKey);
    }

    const w = this.width;
    const h = this.height;
    const isWater = domain === 'water';
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;
    const penArr = isWater ? this.waterPenInt : this.landPenInt;
    const buckets = this.dialBuckets;
    const dialLen = this.dialLen;
    dialLen.fill(0);

    const INF = 0x3fffffff;
    const integration = new Int32Array(this.total);
    integration.fill(INF);
    const dirX = new Float32Array(this.total);
    const dirY = new Float32Array(this.total);

    const pushBucket = (ni: number, cost: number) => {
      const b = cost & 15;
      let arr = buckets[b];
      const len = dialLen[b];
      if (len >= arr.length) {
        const grown = new Int32Array(arr.length * 2);
        grown.set(arr);
        buckets[b] = grown;
        arr = grown;
      }
      arr[len] = ni;
      dialLen[b] = len + 1;
    };

    const goalIdx = gy * w + gx;
    integration[goalIdx] = 0;
    buckets[0][0] = goalIdx;
    dialLen[0] = 1;
    let remaining = 1;
    let curCost = 0;

    // Also track visited tiles in bfsQueue so Pass 2 ONLY computes vectors for reached tiles!
    const visitedList = this.bfsQueue;
    let visitedCount = 0;

    // 1. O(V) Dial's 16-Bucket Circular-Ring Dijkstra Wavefront!
    // Edge weights: cardinal = 8 + pen (8..10), diagonal = 11 + pen (11..13) -> max edge = 13 < 16!
    while (remaining > 0) {
      const b = curCost & 15;
      let bLen = dialLen[b];
      if (bLen === 0) {
        curCost++;
        continue;
      }
      dialLen[b] = 0;
      const arr = buckets[b];
      for (let bi = 0; bi < bLen; bi++) {
        const idx = arr[bi];
        remaining--;
        if (integration[idx] !== curCost) continue; // stale duplicate entry
        visitedList[visitedCount++] = idx;

        const cx = idx % w;
        const cy = (idx - cx) / w;
        const baseCard = curCost + 8;
        const baseDiag = curCost + 11;

        let wR = false;
        if (cx + 1 < w) {
          const ni = idx + 1;
          wR = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
          if (wR) {
            const nc = baseCard + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        let wL = false;
        if (cx > 0) {
          const ni = idx - 1;
          wL = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
          if (wL) {
            const nc = baseCard + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        let wD = false;
        if (cy + 1 < h) {
          const ni = idx + w;
          wD = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
          if (wD) {
            const nc = baseCard + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        let wU = false;
        if (cy > 0) {
          const ni = idx - w;
          wU = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
          if (wU) {
            const nc = baseCard + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }

        if (wR && wD) {
          const ni = idx + w + 1;
          if (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team) {
            const nc = baseDiag + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        if (wL && wD) {
          const ni = idx + w - 1;
          if (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team) {
            const nc = baseDiag + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        if (wR && wU) {
          const ni = idx - w + 1;
          if (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team) {
            const nc = baseDiag + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
        if (wL && wU) {
          const ni = idx - w - 1;
          if (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team) {
            const nc = baseDiag + penArr[ni];
            if (nc < integration[ni]) {
              integration[ni] = nc;
              pushBucket(ni, nc);
              remaining++;
            }
          }
        }
      }
      curCost++;
    }

    // 2. Compute smooth gradient flow vectors ONLY over visited reachable tiles!
    for (let vi = 1; vi < visitedCount; vi++) {
      const idx = visitedList[vi];
      const selfCost = integration[idx];
      const x = idx % w;
      const y = (idx - x) / w;

      let bestDx = 0;
      let bestDy = 0;
      let bestCost = selfCost;
      let gradX = 0;
      let gradY = 0;

      const cR = x + 1 < w ? integration[idx + 1] : INF;
      const cL = x > 0 ? integration[idx - 1] : INF;
      const cD = y + 1 < h ? integration[idx + w] : INF;
      const cU = y > 0 ? integration[idx - w] : INF;

      if (cR < selfCost) {
        gradX += selfCost - cR;
        if (cR < bestCost) { bestCost = cR; bestDx = 1; bestDy = 0; }
      }
      if (cL < selfCost) {
        gradX -= selfCost - cL;
        if (cL < bestCost) { bestCost = cL; bestDx = -1; bestDy = 0; }
      }
      if (cD < selfCost) {
        gradY += selfCost - cD;
        if (cD < bestCost) { bestCost = cD; bestDx = 0; bestDy = 1; }
      }
      if (cU < selfCost) {
        gradY -= selfCost - cU;
        if (cU < bestCost) { bestCost = cU; bestDx = 0; bestDy = -1; }
      }

      if (cR < INF && cD < INF) {
        const nc = integration[idx + w + 1];
        if (nc < selfCost) {
          const drop = (selfCost - nc) * 0.5;
          gradX += drop;
          gradY += drop;
          if (nc < bestCost) { bestCost = nc; bestDx = 1; bestDy = 1; }
        }
      }
      if (cL < INF && cD < INF) {
        const nc = integration[idx + w - 1];
        if (nc < selfCost) {
          const drop = (selfCost - nc) * 0.5;
          gradX -= drop;
          gradY += drop;
          if (nc < bestCost) { bestCost = nc; bestDx = -1; bestDy = 1; }
        }
      }
      if (cR < INF && cU < INF) {
        const nc = integration[idx - w + 1];
        if (nc < selfCost) {
          const drop = (selfCost - nc) * 0.5;
          gradX += drop;
          gradY -= drop;
          if (nc < bestCost) { bestCost = nc; bestDx = 1; bestDy = -1; }
        }
      }
      if (cL < INF && cU < INF) {
        const nc = integration[idx - w - 1];
        if (nc < selfCost) {
          const drop = (selfCost - nc) * 0.5;
          gradX -= drop;
          gradY -= drop;
          if (nc < bestCost) { bestCost = nc; bestDx = -1; bestDy = -1; }
        }
      }

      const vx = gradX * 0.65 + bestDx * 2.8;
      const vy = gradY * 0.65 + bestDy * 2.8;
      const lenSq = vx * vx + vy * vy;
      if (lenSq > 1e-6) {
        const inv = 1 / Math.sqrt(lenSq);
        dirX[idx] = vx * inv;
        dirY[idx] = vy * inv;
      }
    }

    const field: FlowField = {
      key,
      goalX: gx + 0.5,
      goalY: gy + 0.5,
      team,
      domain,
      navVersion: this.version,
      integration,
      dirX,
      dirY,
      lastUsedTick: ++this.accessCounter,
    };
    this.flowCache.set(key, field);
    return field;
  }

  /**
   * Zero-allocation bilinear flow vector sampler writing directly into `out`.
   * Returns `true` if a valid flow direction was written, `false` otherwise.
   */
  sampleFlowDirectionOut(field: FlowField, x: number, y: number, out: Vec2): boolean {
    const w = this.width;
    const h = this.height;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;

    const dxG = field.goalX - x;
    const dyG = field.goalY - y;
    const distSq = dxG * dxG + dyG * dyG;
    if (distSq < 144) {
      const gx = Math.floor(field.goalX);
      const gy = Math.floor(field.goalY);
      if (this.hasLineOfSight(tx, ty, gx, gy, field.team, field.domain)) {
        if (distSq > 1e-6) {
          const inv = 1 / Math.sqrt(distSq);
          out.x = dxG * inv;
          out.y = dyG * inv;
        } else {
          out.x = 0;
          out.y = 0;
        }
        return true;
      }
    }

    // Zero-alloc unrolled 4-tap bilinear sample across surrounding tile centers
    const fx = x - 0.5;
    const fy = y - 0.5;
    const x0 = fx < 0 ? 0 : fx >= w - 1 ? w - 1 : Math.floor(fx);
    const y0 = fy < 0 ? 0 : fy >= h - 1 ? h - 1 : Math.floor(fy);
    const x1 = x0 + 1 < w ? x0 + 1 : w - 1;
    const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    const u = fx < x0 ? 0 : fx > x0 + 1 ? 1 : fx - x0;
    const v = fy < y0 ? 0 : fy > y0 + 1 ? 1 : fy - y0;
    const omU = 1 - u;
    const omV = 1 - v;

    const integ = field.integration;
    const fdx = field.dirX;
    const fdy = field.dirY;
    let sumX = 0;
    let sumY = 0;
    let sumW = 0;

    const r0 = y0 * w;
    const r1 = y1 * w;

    const w00 = omU * omV;
    if (w00 > 0.001) {
      const idx = r0 + x0;
      if (integ[idx] < 1e8) {
        const vx = fdx[idx];
        const vy = fdy[idx];
        if (vx !== 0 || vy !== 0) { sumX += vx * w00; sumY += vy * w00; sumW += w00; }
      }
    }
    const w10 = u * omV;
    if (w10 > 0.001) {
      const idx = r0 + x1;
      if (integ[idx] < 1e8) {
        const vx = fdx[idx];
        const vy = fdy[idx];
        if (vx !== 0 || vy !== 0) { sumX += vx * w10; sumY += vy * w10; sumW += w10; }
      }
    }
    const w01 = omU * v;
    if (w01 > 0.001) {
      const idx = r1 + x0;
      if (integ[idx] < 1e8) {
        const vx = fdx[idx];
        const vy = fdy[idx];
        if (vx !== 0 || vy !== 0) { sumX += vx * w01; sumY += vy * w01; sumW += w01; }
      }
    }
    const w11 = u * v;
    if (w11 > 0.001) {
      const idx = r1 + x1;
      if (integ[idx] < 1e8) {
        const vx = fdx[idx];
        const vy = fdy[idx];
        if (vx !== 0 || vy !== 0) { sumX += vx * w11; sumY += vy * w11; sumW += w11; }
      }
    }

    if (sumW > 0.001) {
      const lenSq = sumX * sumX + sumY * sumY;
      if (lenSq > 1e-6) {
        const inv = 1 / Math.sqrt(lenSq);
        out.x = sumX * inv;
        out.y = sumY * inv;
        return true;
      }
    }

    // Fallback: direct cell lookup
    const idx = ty * w + tx;
    if (integ[idx] < 1e8) {
      const vx = fdx[idx];
      const vy = fdy[idx];
      const lenSq = vx * vx + vy * vy;
      if (lenSq > 1e-6) {
        const inv = 1 / Math.sqrt(lenSq);
        out.x = vx * inv;
        out.y = vy * inv;
        return true;
      }
    }
    return false;
  }

  sampleFlowDirection(field: FlowField, x: number, y: number): Vec2 | null {
    const out: Vec2 = { x: 0, y: 0 };
    return this.sampleFlowDirectionOut(field, x, y, out) ? out : null;
  }

  /**
   * Zero-Allocation Region-Pruned Clearance-Aware A* + Adaptive Corridor String-Pulling.
   * - O(1) connected-component unreachable detection clamps unreachable goals directly to the closest
   *   frontier tile in the unit's own region (zero wasted 6,000-node expansions!).
   * - Inlined direct typed-array A* inner loop with prebaked tile penalties.
   * - Adaptive-stride + local-refinement corridor string-pulling (`O(L log L)`).
   */
  findPath(
    startX: number,
    startY: number,
    goalX: number,
    goalY: number,
    team: number,
    maxExpansions = 6000,
    wideUnit = false,
    domain: NavDomain = 'land',
  ): Vec2[] {
    const w = this.width;
    const h = this.height;
    let sx = Math.max(0, Math.min(w - 1, Math.floor(startX)));
    let sy = Math.max(0, Math.min(h - 1, Math.floor(startY)));
    if (!this.isWalkable(sx, sy, team, domain)) {
      const start = this.findNearestWalkable(startX, startY, team, 4, wideUnit, domain);
      sx = start.x;
      sy = start.y;
    }
    let gx = Math.max(0, Math.min(w - 1, Math.floor(goalX)));
    let gy = Math.max(0, Math.min(h - 1, Math.floor(goalY)));
    if (!this.isWalkable(gx, gy, team, domain)) {
      const goal = this.findNearestWalkable(goalX, goalY, team, 10, wideUnit, domain);
      gx = goal.x;
      gy = goal.y;
    }
    let exactGoalReachable = true;

    const startIdx = sy * w + sx;
    let goalIdx = gy * w + gx;

    // O(1) Connected-Component Reachability Check!
    const regions = this.getRegionArray(team, domain);
    const startReg = regions[startIdx];
    const goalReg = regions[goalIdx];
    if (startReg !== 0 && startReg !== goalReg) {
      // Target is behind sealed walls or across an impassable river/island!
      // Clamp cleanly to the nearest reachable frontier tile in our own region in O(r)!
      exactGoalReachable = false;
      const frontier = this.findNearestInRegion(gx, gy, startReg, regions, 24);
      if (!frontier) {
        return [{ x: sx + 0.5, y: sy + 0.5 }];
      }
      gx = frontier.x;
      gy = frontier.y;
      goalIdx = gy * w + gx;
    }

    if (sx === gx && sy === gy) {
      const clampedX = Math.max(0.5, Math.min(w - 0.5, goalX));
      const clampedY = Math.max(0.5, Math.min(h - 0.5, goalY));
      return [
        exactGoalReachable && this.isWalkable(Math.floor(clampedX), Math.floor(clampedY), team, domain)
          ? { x: clampedX, y: clampedY }
          : { x: gx + 0.5, y: gy + 0.5 },
      ];
    }

    // Fast exact supercover line-of-sight shortcut!
    if (this.hasLineOfSight(sx, sy, gx, gy, team, domain)) {
      const canUseExact =
        exactGoalReachable && this.isWalkable(Math.floor(goalX), Math.floor(goalY), team, domain);
      return [{ x: canUseExact ? goalX : gx + 0.5, y: canUseExact ? goalY : gy + 0.5 }];
    }

    const isWater = domain === 'water';
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;
    const penArr = isWater ? this.waterPenalty : wideUnit ? this.landWidePenalty : this.landPenalty;
    const visitedStamp = this.visitedStamp;
    const closedStamp = this.closedStamp;
    const gScore = this.gScore;
    const cameFrom = this.cameFrom;
    const heap = this.heap;

    const stamp = this.nextStamp();
    heap.clear();

    visitedStamp[startIdx] = stamp;
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;

    const adx0 = sx > gx ? sx - gx : gx - sx;
    const ady0 = sy > gy ? sy - gy : gy - sy;
    const startH = adx0 + ady0 + OCTILE_K * (adx0 < ady0 ? adx0 : ady0);
    heap.push(startIdx, startH);

    let bestIdx = startIdx;
    let bestH = startH;
    let expansions = 0;

    while (heap.size > 0 && expansions < maxExpansions) {
      const idx = heap.pop();
      if (closedStamp[idx] === stamp) continue;
      closedStamp[idx] = stamp;
      expansions++;

      if (idx === goalIdx) {
        bestIdx = goalIdx;
        break;
      }

      const cx = idx % w;
      const cy = (idx - cx) / w;
      const hdx = cx > gx ? cx - gx : gx - cx;
      const hdy = cy > gy ? cy - gy : gy - cy;
      const hCurr = hdx + hdy + OCTILE_K * (hdx < hdy ? hdx : hdy);
      if (hCurr < bestH) {
        bestH = hCurr;
        bestIdx = idx;
      }

      const gCurr = gScore[idx];

      // Unrolled cardinal checks -> diagonal corner-cut booleans come for FREE!
      let wR = false;
      if (cx + 1 < w) {
        const ni = idx + 1;
        wR = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
        if (wR && closedStamp[ni] !== stamp) {
          const tent = gCurr + 1 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx + 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = cy > gy ? cy - gy : gy - cy;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      let wL = false;
      if (cx > 0) {
        const ni = idx - 1;
        wL = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
        if (wL && closedStamp[ni] !== stamp) {
          const tent = gCurr + 1 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx - 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = cy > gy ? cy - gy : gy - cy;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      let wD = false;
      if (cy + 1 < h) {
        const ni = idx + w;
        wD = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
        if (wD && closedStamp[ni] !== stamp) {
          const tent = gCurr + 1 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const ny = cy + 1;
            const ddx = cx > gx ? cx - gx : gx - cx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      let wU = false;
      if (cy > 0) {
        const ni = idx - w;
        wU = isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team;
        if (wU && closedStamp[ni] !== stamp) {
          const tent = gCurr + 1 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const ny = cy - 1;
            const ddx = cx > gx ? cx - gx : gx - cx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }

      if (wR && wD) {
        const ni = idx + w + 1;
        if (
          closedStamp[ni] !== stamp &&
          (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team)
        ) {
          const tent = gCurr + SQRT2 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx + 1;
            const ny = cy + 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      if (wL && wD) {
        const ni = idx + w - 1;
        if (
          closedStamp[ni] !== stamp &&
          (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team)
        ) {
          const tent = gCurr + SQRT2 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx - 1;
            const ny = cy + 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      if (wR && wU) {
        const ni = idx - w + 1;
        if (
          closedStamp[ni] !== stamp &&
          (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team)
        ) {
          const tent = gCurr + SQRT2 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx + 1;
            const ny = cy - 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
      if (wL && wU) {
        const ni = idx - w - 1;
        if (
          closedStamp[ni] !== stamp &&
          (isWater ? waterBlocked[ni] === 0 : blocked[ni] === 0 || blocked[ni] === team)
        ) {
          const tent = gCurr + SQRT2 + penArr[ni];
          if (visitedStamp[ni] !== stamp || tent < gScore[ni]) {
            visitedStamp[ni] = stamp;
            cameFrom[ni] = idx;
            gScore[ni] = tent;
            const nx = cx - 1;
            const ny = cy - 1;
            const ddx = nx > gx ? nx - gx : gx - nx;
            const ddy = ny > gy ? ny - gy : gy - ny;
            const hv = ddx + ddy + OCTILE_K * (ddx < ddy ? ddx : ddy);
            heap.push(ni, tent + hv * 1.26);
          }
        }
      }
    }

    // Zero-allocation reverse path reconstruction into rawPathBuf
    const rawBuf = this.rawPathBuf;
    let rawLen = 0;
    let cur = bestIdx;
    while (cur !== -1 && cur !== startIdx) {
      rawBuf[rawLen++] = cur;
      cur = cameFrom[cur];
    }
    if (rawLen === 0) {
      return [{ x: gx + 0.5, y: gy + 0.5 }];
    }
    // Reverse in-place
    for (let l = 0, r = rawLen - 1; l < r; l++, r--) {
      const tmp = rawBuf[l];
      rawBuf[l] = rawBuf[r];
      rawBuf[r] = tmp;
    }

    // Adaptive Stride + Binary-Refine Corridor String-Pulling (O(L log L) instead of O(L^2)!)
    const smoothed: Vec2[] = [];
    const corRadius = wideUnit ? 0.42 : 0.32;
    let anchorX = sx;
    let anchorY = sy;
    let i = 0;
    while (i < rawLen) {
      const last = rawLen - 1;
      let furthest = i;
      if (i < last) {
        // 1. Try direct jump to final destination first
        const endIdx = rawBuf[last];
        const endX = endIdx % w;
        const endY = (endIdx - endX) / w;
        if (
          this.hasClearCorridor(
            anchorX + 0.5,
            anchorY + 0.5,
            endX + 0.5,
            endY + 0.5,
            corRadius,
            team,
            domain,
          )
        ) {
          furthest = last;
        } else {
          // 2. Exponential gallop forward to bracket furthest visible waypoint, then binary-search refine!
          let step = 1;
          let lo = i;
          let hi = last;
          while (i + step < last) {
            const cand = rawBuf[i + step];
            const cx = cand % w;
            const cy = (cand - cx) / w;
            if (
              this.hasClearCorridor(
                anchorX + 0.5,
                anchorY + 0.5,
                cx + 0.5,
                cy + 0.5,
                corRadius,
                team,
                domain,
              )
            ) {
              lo = i + step;
              step <<= 1;
            } else {
              hi = i + step;
              break;
            }
          }
          // Binary search between (lo, hi)
          while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            const cand = rawBuf[mid];
            const cx = cand % w;
            const cy = (cand - cx) / w;
            if (
              this.hasClearCorridor(
                anchorX + 0.5,
                anchorY + 0.5,
                cx + 0.5,
                cy + 0.5,
                corRadius,
                team,
                domain,
              )
            ) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          furthest = lo;
        }
      }
      const ptIdx = rawBuf[furthest];
      const ptX = ptIdx % w;
      const ptY = (ptIdx - ptX) / w;
      smoothed.push({ x: ptX + 0.5, y: ptY + 0.5 });
      anchorX = ptX;
      anchorY = ptY;
      i = furthest + 1;
    }

    if (
      exactGoalReachable &&
      bestIdx === goalIdx &&
      smoothed.length > 0 &&
      this.isWalkable(Math.floor(goalX), Math.floor(goalY), team, domain)
    ) {
      smoothed[smoothed.length - 1] = {
        x: Math.max(0.5, Math.min(w - 0.5, goalX)),
        y: Math.max(0.5, Math.min(h - 0.5, goalY)),
      };
    }

    return smoothed;
  }

  /**
   * Inlined continuous swept-corridor raycast with clearance half-width `radius`:
   * guarantees string-pulled shortcuts NEVER graze or wedge on tree/mine/wall corners!
   */
  hasClearCorridor(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    team: number,
    domain: NavDomain = 'land',
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const distSq = dx * dx + dy * dy;
    if (distSq < 0.0025) return this.isWalkable(Math.floor(x1), Math.floor(y1), team, domain);
    const dist = Math.sqrt(distSq);
    const invD = 1 / dist;
    const nrx = -dy * invD * radius;
    const nry = dx * invD * radius;
    const steps = Math.max(2, Math.ceil(dist * 1.9));
    const invSteps = 1 / steps;
    const stepX = dx * invSteps;
    const stepY = dy * invSteps;
    const checkSide = radius > 0.05;

    const w = this.width;
    const h = this.height;
    const isWater = domain === 'water';
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;
    const clr = isWater ? this.waterClearance : this.clearance;

    let px = x0;
    let py = y0;
    if (isWater) {
      for (let s = 1; s <= steps; s++) {
        px += stepX;
        py += stepY;
        const tx = Math.floor(px);
        const ty = Math.floor(py);
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;
        const idx = ty * w + tx;
        if (waterBlocked[idx] !== 0) return false;
        // Clearance >= 2 guarantees ALL 8 neighbor tiles are walkable -> side rays CANNOT clip!
        if (checkSide && clr[idx] <= 1) {
          const lx = Math.floor(px + nrx);
          const ly = Math.floor(py + nry);
          if (lx < 0 || ly < 0 || lx >= w || ly >= h || waterBlocked[ly * w + lx] !== 0) return false;
          const rx = Math.floor(px - nrx);
          const ry = Math.floor(py - nry);
          if (rx < 0 || ry < 0 || rx >= w || ry >= h || waterBlocked[ry * w + rx] !== 0) return false;
        }
      }
      return true;
    }

    for (let s = 1; s <= steps; s++) {
      px += stepX;
      py += stepY;
      const tx = Math.floor(px);
      const ty = Math.floor(py);
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;
      const idx = ty * w + tx;
      const c0 = blocked[idx];
      if (c0 !== 0 && c0 !== team) return false;
      if (checkSide && clr[idx] <= 1) {
        const lx = Math.floor(px + nrx);
        const ly = Math.floor(py + nry);
        if (lx < 0 || ly < 0 || lx >= w || ly >= h) return false;
        const c1 = blocked[ly * w + lx];
        if (c1 !== 0 && c1 !== team) return false;
        const rx = Math.floor(px - nrx);
        const ry = Math.floor(py - nry);
        if (rx < 0 || ry < 0 || rx >= w || ry >= h) return false;
        const c2 = blocked[ry * w + rx];
        if (c2 !== 0 && c2 !== team) return false;
      }
    }
    return true;
  }

  hasLineOfSight(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    team: number,
    domain: NavDomain = 'land',
  ): boolean {
    const w = this.width;
    const h = this.height;
    let cx = x0;
    let cy = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x1 >= x0 ? 1 : -1;
    const sy = y1 >= y0 ? 1 : -1;
    const isWater = domain === 'water';
    const blocked = this.blocked;
    const waterBlocked = this.waterBlocked;

    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
    if (isWater) {
      if (waterBlocked[cy * w + cx] !== 0) return false;
    } else {
      const c = blocked[cy * w + cx];
      if (c !== 0 && c !== team) return false;
    }
    if (dx === 0 && dy === 0) return true;

    let err = dx - dy;
    let guard = (dx + dy) * 2 + 4;
    while ((cx !== x1 || cy !== y1) && guard-- > 0) {
      const e2 = err * 2;
      const stepX = e2 > -dy;
      const stepY = e2 < dx;
      if (stepX && stepY) {
        const nx = cx + sx;
        const ny = cy + sy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return false;
        if (isWater) {
          if (waterBlocked[cy * w + nx] !== 0 || waterBlocked[ny * w + cx] !== 0) return false;
        } else {
          const ca = blocked[cy * w + nx];
          const cb = blocked[ny * w + cx];
          if ((ca !== 0 && ca !== team) || (cb !== 0 && cb !== team)) return false;
        }
        cx = nx;
        cy = ny;
        err += dx - dy;
      } else if (stepX) {
        cx += sx;
        err -= dy;
      } else {
        cy += sy;
        err += dx;
      }
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
      if (isWater) {
        if (waterBlocked[cy * w + cx] !== 0) return false;
      } else {
        const c = blocked[cy * w + cx];
        if (c !== 0 && c !== team) return false;
      }
    }
    return true;
  }

  computeFormationSlots(
    units: UnitState[],
    destX: number,
    destY: number,
    team: number,
    domain: NavDomain = 'land',
    formation: FormationType = 'line',
  ): Map<number, Vec2> {
    const out = new Map<number, Vec2>();
    if (units.length === 0) return out;
    if (units.length === 1) {
      const uDom = UNITS[units[0].type].domain ?? domain;
      const w = this.findNearestWalkable(destX, destY, team, 10, UNITS[units[0].type].radius >= 0.55, uDom);
      const validDirect = this.isWalkable(Math.floor(destX), Math.floor(destY), team, uDom);
      out.set(units[0].id, {
        x: validDirect ? destX : w.x + 0.5,
        y: validDirect ? destY : w.y + 0.5,
      });
      return out;
    }

    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < units.length; i++) {
      sumX += units[i].x;
      sumY += units[i].y;
    }
    const cx = sumX / units.length;
    const cy = sumY / units.length;
    let fwdX = destX - cx;
    let fwdY = destY - cy;
    const dist = Math.hypot(fwdX, fwdY);
    if (dist < 0.25) {
      fwdX = 1;
      fwdY = 0;
    } else {
      fwdX /= dist;
      fwdY /= dist;
    }
    const rightX = -fwdY;
    const rightY = fwdX;

    const rankOf = (u: UnitState): number => {
      const def = UNITS[u.type];
      if (def.branch === 'gajabala') return 0;
      if (def.branch === 'padati') return 1;
      if (def.branch === 'ashvarohi') return 2;
      if (def.branch === 'dhanurdhar') return 3;
      if (def.branch === 'nauka') return def.isFishGatherer ? 5 : 1;
      if (def.branch === 'yantra') return 4;
      return 5;
    };

    const sorted = [...units].sort((a, b) => {
      const rDiff = rankOf(a) - rankOf(b);
      if (rDiff !== 0) return rDiff;
      return a.id - b.id;
    });

    const n = sorted.length;
    const claimed: Vec2[] = [];

    const localCoords: Array<{ lat: number; dep: number }> = [];
    if (formation === 'box') {
      const side = Math.max(2, Math.ceil(Math.sqrt(n)));
      const perim: Array<{ lat: number; dep: number }> = [];
      const core: Array<{ lat: number; dep: number }> = [];
      for (let r = 0; r < side; r++) {
        for (let c = 0; c < side; c++) {
          const lat = (c - (side - 1) * 0.5) * 1.24;
          const dep = ((side - 1) * 0.5 - r) * 1.24;
          const isEdge = r === 0 || r === side - 1 || c === 0 || c === side - 1;
          if (isEdge) perim.push({ lat, dep });
          else core.push({ lat, dep });
        }
      }
      const combined = [...perim, ...core];
      for (let i = 0; i < n; i++) {
        localCoords.push(combined[i] ?? { lat: 0, dep: 0 });
      }
    } else if (formation === 'wedge') {
      let placed = 0;
      let row = 0;
      while (placed < n) {
        const slotsInRow = row === 0 ? 1 : row * 2;
        const countHere = Math.min(slotsInRow, n - placed);
        for (let k = 0; k < countHere; k++) {
          const frac = countHere === 1 ? 0 : k / (countHere - 1) - 0.5;
          const halfWidth = Math.max(0.7, row * 1.25);
          localCoords.push({
            lat: frac * 2 * halfWidth,
            dep: 2.2 - row * 1.25,
          });
        }
        placed += countHere;
        row++;
      }
    } else {
      const isStaggered = formation === 'staggered';
      const cols = isStaggered
        ? Math.max(3, Math.min(8, Math.ceil(Math.sqrt(n * 1.65))))
        : Math.max(3, Math.min(10, Math.ceil(Math.sqrt(n * 2.2))));
      const rows = Math.ceil(n / cols);
      const baseSpacing = isStaggered ? 2.05 : 1.18;
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const rowCount = Math.min(cols, n - row * cols);
        const staggerShift = isStaggered && (row & 1) === 1 ? baseSpacing * 0.45 : 0;
        localCoords.push({
          lat: (col - (rowCount - 1) * 0.5) * baseSpacing + staggerShift,
          dep: ((rows - 1) * 0.42 - row) * (isStaggered ? 1.85 : 1.22),
        });
      }
    }

    for (let i = 0; i < n; i++) {
      const u = sorted[i];
      const def = UNITS[u.type];
      const uDom: NavDomain = def.domain ?? domain;
      const goalCenter = this.findNearestWalkable(destX, destY, team, 12, false, uDom);
      const anchorX = this.isWalkable(Math.floor(destX), Math.floor(destY), team, uDom)
        ? destX
        : goalCenter.x + 0.5;
      const anchorY = this.isWalkable(Math.floor(destX), Math.floor(destY), team, uDom)
        ? destY
        : goalCenter.y + 0.5;

      const scaleMult = def.radius >= 0.55 ? 1.26 : 1.0;
      const lateral = localCoords[i].lat * scaleMult;
      const depth = localCoords[i].dep * scaleMult;

      const rawX = Math.max(1, Math.min(this.width - 2, anchorX + rightX * lateral + fwdX * depth));
      const rawY = Math.max(1, Math.min(this.height - 2, anchorY + rightY * lateral + fwdY * depth));

      const slot = this.findUniqueWalkableSlot(rawX, rawY, team, claimed, def.radius * 1.65 + 0.18, uDom);
      claimed.push(slot);
      out.set(u.id, slot);
    }

    return out;
  }

  private findUniqueWalkableSlot(
    idealX: number,
    idealY: number,
    team: number,
    claimed: Vec2[],
    minGap: number,
    domain: NavDomain = 'land',
  ): Vec2 {
    const gap2 = minGap * minGap;
    const isFree = (px: number, py: number): boolean => {
      if (px < 0.8 || py < 0.8 || px > this.width - 0.8 || py > this.height - 0.8) return false;
      if (!this.isWalkable(Math.floor(px), Math.floor(py), team, domain)) return false;
      for (let i = 0; i < claimed.length; i++) {
        const dx = claimed[i].x - px;
        const dy = claimed[i].y - py;
        if (dx * dx + dy * dy < gap2) return false;
      }
      return true;
    };

    if (isFree(idealX, idealY)) return { x: idealX, y: idealY };

    for (let k = 1; k <= 48; k++) {
      const r = 0.55 * Math.sqrt(k);
      const angle = k * 2.3999632;
      const px = idealX + Math.cos(angle) * r;
      const py = idealY + Math.sin(angle) * r;
      if (isFree(px, py)) return { x: px, y: py };
    }

    const fallback = this.findNearestWalkable(idealX, idealY, team, 12, false, domain);
    return { x: fallback.x + 0.5, y: fallback.y + 0.5 };
  }
}

/**
 * Zero-Allocation Generation-Stamped Flat Intrusive Spatial Grid.
 * - O(1) clear() via monotonic generation stamp (ZERO Map churn or GC pauses!)
 * - O(1) insert() into flat Int32Array intrusive linked lists
 * - Zero-allocation forEachInRadius(x, y, r, cb) for ORCA collision avoidance, unit separation & targeting!
 */
export class SpatialHash<T extends { id: number; x: number; y: number }> {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly cellStamp: Uint32Array;
  private readonly cellHead: Int32Array;
  private next: Int32Array;
  private items: T[];
  private itemCount = 0;
  private stamp = 1;

  constructor(cellSize = 4, maxWorldDim = 160, initialCap = 512) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.gridW = Math.ceil(maxWorldDim / cellSize) + 2;
    this.gridH = Math.ceil(maxWorldDim / cellSize) + 2;
    const totalCells = this.gridW * this.gridH;
    this.cellStamp = new Uint32Array(totalCells);
    this.cellHead = new Int32Array(totalCells);
    this.cellHead.fill(-1);
    this.next = new Int32Array(initialCap);
    this.items = new Array<T>(initialCap);
  }

  clear(): void {
    this.itemCount = 0;
    this.stamp++;
    if (this.stamp >= 0xfffffff0) {
      this.cellStamp.fill(0);
      this.stamp = 1;
    }
  }

  insert(item: T): void {
    const idx = this.itemCount++;
    if (idx >= this.next.length) {
      const nextCap = this.next.length * 2;
      const nextArr = new Int32Array(nextCap);
      nextArr.set(this.next);
      this.next = nextArr;
      this.items.length = nextCap;
    }
    this.items[idx] = item;

    let cx = Math.floor(item.x * this.invCellSize);
    let cy = Math.floor(item.y * this.invCellSize);
    if (cx < 0) cx = 0;
    else if (cx >= this.gridW) cx = this.gridW - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.gridH) cy = this.gridH - 1;

    const cellIdx = cy * this.gridW + cx;
    if (this.cellStamp[cellIdx] !== this.stamp) {
      this.cellStamp[cellIdx] = this.stamp;
      this.next[idx] = -1;
      this.cellHead[cellIdx] = idx;
    } else {
      this.next[idx] = this.cellHead[cellIdx];
      this.cellHead[cellIdx] = idx;
    }
  }

  /**
   * Zero-closure, zero-allocation radius query writing matching items into caller-owned `outBuf`.
   * Returns exact count of matches written into `outBuf[0..count-1]` — 100% monomorphic for V8 TurboFan!
   */
  queryInto(x: number, y: number, radius: number, outBuf: T[]): number {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const r2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const items = this.items;
    let count = 0;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const item = items[cur];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= r2) {
            outBuf[count++] = item;
          }
          cur = next[cur];
        }
      }
    }
    return count;
  }

  /** Zero-allocation radius visitor passing `(item, distSq)` */
  forEachInRadius(x: number, y: number, radius: number, visit: (item: T, distSq: number) => void): void {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const r2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const items = this.items;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const item = items[cur];
          const dx = item.x - x;
          const dy = item.y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2) {
            visit(item, d2);
          }
          cur = next[cur];
        }
      }
    }
  }

  queryRadius(x: number, y: number, radius: number): T[] {
    const out: T[] = [];
    this.forEachInRadius(x, y, radius, (item) => {
      out.push(item);
    });
    return out;
  }
}

/**
 * Dual-Resolution Hierarchical Structure-of-Arrays (SoA) Spatial Grid for UnitState:
 * - Fine Grid (cellSize = 2): tight O(1) neighborhoods for separation & ORCA steering (cuts candidate checks 4x-6x!)
 * - Coarse Grid (cellSize = 8): fast 3x3 cell scans for long-range enemy acquisition (radius 10..13) & auras!
 * - Zero closures, zero allocations, L1-cache-resident Float32/Int16/Uint8 arrays!
 */
export class UnitSpatialGrid {
  // Fine grid (cellSize = 2) for local separation & ORCA avoidance
  private readonly fineInv: number;
  private readonly fineW: number;
  private readonly fineH: number;
  private readonly fineStamp: Uint32Array;
  private readonly fineHead: Int32Array;
  private readonly fineCount: Uint16Array;
  private readonly fineMoverStamp: Uint32Array;
  private fineNext: Int32Array;

  // Coarse grid (cellSize = 8) for long-range targeting, healing & auras
  private readonly invCellSize: number;
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly cellStamp: Uint32Array;
  private readonly cellHead: Int32Array;
  private readonly cellCount: Uint16Array;
  private next: Int32Array;

  private items: UnitState[];
  private uId: Int32Array;
  private ux: Float32Array;
  private uy: Float32Array;
  private uvx: Float32Array;
  private uvy: Float32Array;
  private uRadius: Float32Array;
  private uTeam: Int16Array;
  private uOwner: Int16Array;
  private uFlags: Uint16Array; // bit 0: fauna, 1: auraMorale, 2: yantra, 3: water, 4: villager, 5: herdable, 6: moving, 7: idle, 8: workingVil, 9: returning
  private itemCount = 0;
  private stamp = 1;

  constructor(coarseCellSize = 8, maxWorldDim = 160, initialCap = 512) {
    const fineCellSize = 2;
    this.fineInv = 1 / fineCellSize;
    this.fineW = Math.ceil(maxWorldDim / fineCellSize) + 2;
    this.fineH = Math.ceil(maxWorldDim / fineCellSize) + 2;
    const fineTotal = this.fineW * this.fineH;
    this.fineStamp = new Uint32Array(fineTotal);
    this.fineHead = new Int32Array(fineTotal);
    this.fineHead.fill(-1);
    this.fineCount = new Uint16Array(fineTotal);
    this.fineMoverStamp = new Uint32Array(fineTotal);
    this.fineNext = new Int32Array(initialCap);

    this.invCellSize = 1 / coarseCellSize;
    this.gridW = Math.ceil(maxWorldDim / coarseCellSize) + 2;
    this.gridH = Math.ceil(maxWorldDim / coarseCellSize) + 2;
    const totalCells = this.gridW * this.gridH;
    this.cellStamp = new Uint32Array(totalCells);
    this.cellHead = new Int32Array(totalCells);
    this.cellHead.fill(-1);
    this.cellCount = new Uint16Array(totalCells);
    this.next = new Int32Array(initialCap);

    this.items = new Array<UnitState>(initialCap);
    this.uId = new Int32Array(initialCap);
    this.ux = new Float32Array(initialCap);
    this.uy = new Float32Array(initialCap);
    this.uvx = new Float32Array(initialCap);
    this.uvy = new Float32Array(initialCap);
    this.uRadius = new Float32Array(initialCap);
    this.uTeam = new Int16Array(initialCap);
    this.uOwner = new Int16Array(initialCap);
    this.uFlags = new Uint16Array(initialCap);
  }

  clear(): void {
    this.itemCount = 0;
    this.stamp++;
    if (this.stamp >= 0xfffffff0) {
      this.cellStamp.fill(0);
      this.fineStamp.fill(0);
      this.fineMoverStamp.fill(0);
      this.stamp = 1;
    }
  }

  insert(u: UnitState, team: number, flags: number, radius: number): void {
    const idx = this.itemCount++;
    if (idx >= this.next.length) {
      const nextCap = this.next.length * 2;
      const growI32 = (a: Int32Array) => { const n = new Int32Array(nextCap); n.set(a); return n; };
      const growF32 = (a: Float32Array) => { const n = new Float32Array(nextCap); n.set(a); return n; };
      const growI16 = (a: Int16Array) => { const n = new Int16Array(nextCap); n.set(a); return n; };
      const growU16 = (a: Uint16Array) => { const n = new Uint16Array(nextCap); n.set(a); return n; };
      this.next = growI32(this.next);
      this.fineNext = growI32(this.fineNext);
      this.uId = growI32(this.uId);
      this.ux = growF32(this.ux);
      this.uy = growF32(this.uy);
      this.uvx = growF32(this.uvx);
      this.uvy = growF32(this.uvy);
      this.uRadius = growF32(this.uRadius);
      this.uTeam = growI16(this.uTeam);
      this.uOwner = growI16(this.uOwner);
      this.uFlags = growU16(this.uFlags);
      this.items.length = nextCap;
    }
    const x = u.x;
    const y = u.y;
    this.items[idx] = u;
    this.uId[idx] = u.id;
    this.ux[idx] = x;
    this.uy[idx] = y;
    this.uvx[idx] = u.vx;
    this.uvy[idx] = u.vy;
    this.uRadius[idx] = radius;
    this.uTeam[idx] = team;
    this.uOwner[idx] = u.ownerId;
    this.uFlags[idx] = flags;

    const stamp = this.stamp;

    // 1. Insert into Fine Grid (cellSize = 2)
    let fx = Math.floor(x * this.fineInv);
    let fy = Math.floor(y * this.fineInv);
    if (fx < 0) fx = 0; else if (fx >= this.fineW) fx = this.fineW - 1;
    if (fy < 0) fy = 0; else if (fy >= this.fineH) fy = this.fineH - 1;
    const fIdx = fy * this.fineW + fx;
    if (this.fineStamp[fIdx] !== stamp) {
      this.fineStamp[fIdx] = stamp;
      this.fineNext[idx] = -1;
      this.fineHead[fIdx] = idx;
      this.fineCount[fIdx] = 1;
    } else {
      this.fineNext[idx] = this.fineHead[fIdx];
      this.fineHead[fIdx] = idx;
      this.fineCount[fIdx]++;
    }
    // Stamp 3x3 fine neighborhood as active whenever this unit moved so stationary sleep-cells skip separation!
    if ((flags & 64) !== 0) {
      const mStamp = this.fineMoverStamp;
      const fw = this.fineW;
      const fh = this.fineH;
      const y0 = fy > 0 ? fy - 1 : 0;
      const y1 = fy + 1 < fh ? fy + 1 : fh - 1;
      const x0 = fx > 0 ? fx - 1 : 0;
      const x1 = fx + 1 < fw ? fx + 1 : fw - 1;
      for (let my = y0; my <= y1; my++) {
        const mRow = my * fw;
        for (let mx = x0; mx <= x1; mx++) {
          mStamp[mRow + mx] = stamp;
        }
      }
    }

    // 2. Insert into Coarse Grid (cellSize = 8)
    let cx = Math.floor(x * this.invCellSize);
    let cy = Math.floor(y * this.invCellSize);
    if (cx < 0) cx = 0; else if (cx >= this.gridW) cx = this.gridW - 1;
    if (cy < 0) cy = 0; else if (cy >= this.gridH) cy = this.gridH - 1;
    const cellIdx = cy * this.gridW + cx;
    if (this.cellStamp[cellIdx] !== stamp) {
      this.cellStamp[cellIdx] = stamp;
      this.next[idx] = -1;
      this.cellHead[cellIdx] = idx;
      this.cellCount[cellIdx] = 1;
    } else {
      this.next[idx] = this.cellHead[cellIdx];
      this.cellHead[cellIdx] = idx;
      this.cellCount[cellIdx]++;
    }
  }

  /** Returns true if any moving unit occupied this unit's 3x3 fine-cell neighborhood this tick */
  hasNearbyMover(x: number, y: number): boolean {
    let fx = Math.floor(x * this.fineInv);
    let fy = Math.floor(y * this.fineInv);
    if (fx < 0) fx = 0; else if (fx >= this.fineW) fx = this.fineW - 1;
    if (fy < 0) fy = 0; else if (fy >= this.fineH) fy = this.fineH - 1;
    return this.fineMoverStamp[fy * this.fineW + fx] === this.stamp;
  }

  /** Zero-closure, zero-alloc SoA nearest-enemy scan (ignores neutral fauna & allies!) */
  findNearestEnemy(myTeam: number, x: number, y: number, radius: number): UnitState | null {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    let bestIdx = -1;
    let bestD2 = (radius + 0.01) * (radius + 0.01);
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const ux = this.ux;
    const uy = this.uy;
    const uTeam = this.uTeam;
    const uFlags = this.uFlags;
    const items = this.items;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const t = uTeam[cur];
          if (t > 0 && t !== myTeam && (uFlags[cur] & 1) === 0) {
            const dx = ux[cur] - x;
            const dy = uy[cur] - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2 && items[cur].hp > 0) {
              bestD2 = d2;
              bestIdx = cur;
            }
          }
          cur = next[cur];
        }
      }
    }
    return bestIdx !== -1 ? items[bestIdx] : null;
  }

  /** Zero-closure, zero-alloc SoA nearest wounded ally scan */
  findNearestWoundedAlly(myTeam: number, x: number, y: number, radius: number): UnitState | null {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    let bestIdx = -1;
    let bestD2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const ux = this.ux;
    const uy = this.uy;
    const uTeam = this.uTeam;
    const items = this.items;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          if (uTeam[cur] === myTeam) {
            const dx = ux[cur] - x;
            const dy = uy[cur] - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              const u = items[cur];
              if (u.hp > 0 && u.hp < u.maxHp) {
                bestD2 = d2;
                bestIdx = cur;
              }
            }
          }
          cur = next[cur];
        }
      }
    }
    return bestIdx !== -1 ? items[bestIdx] : null;
  }

  /** Fast SoA boolean check: does owner have any live unit matching `flagBit` within `radius`? */
  hasOwnerFlagInRadius(ownerId: number, flagBit: number, x: number, y: number, radius: number): boolean {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const r2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const ux = this.ux;
    const uy = this.uy;
    const uOwner = this.uOwner;
    const uFlags = this.uFlags;
    const items = this.items;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          if ((uFlags[cur] & flagBit) !== 0 && uOwner[cur] === ownerId) {
            const dx = ux[cur] - x;
            const dy = uy[cur] - y;
            if (dx * dx + dy * dy <= r2 && items[cur].hp > 0) return true;
          }
          cur = next[cur];
        }
      }
    }
    return false;
  }

  /** Fast SoA boolean check: is any live unit of `myTeam` within `radius` (e.g. Gate auto-open)? */
  hasTeamInRadius(myTeam: number, x: number, y: number, radius: number): boolean {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const r2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const ux = this.ux;
    const uy = this.uy;
    const uTeam = this.uTeam;
    const items = this.items;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          if (uTeam[cur] === myTeam) {
            const dx = ux[cur] - x;
            const dy = uy[cur] - y;
            if (dx * dx + dy * dy <= r2 && items[cur].hp > 0) return true;
          }
          cur = next[cur];
        }
      }
    }
    return false;
  }

  /** Zero-closure, zero-alloc radius query writing matching units into caller-owned `outBuf` */
  queryInto(x: number, y: number, radius: number, outBuf: UnitState[]): number {
    const inv = this.invCellSize;
    const gw = this.gridW;
    const gh = this.gridH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const r2 = radius * radius;
    const stamp = this.stamp;
    const cellStamp = this.cellStamp;
    const cellHead = this.cellHead;
    const next = this.next;
    const ux = this.ux;
    const uy = this.uy;
    const items = this.items;
    let count = 0;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const dx = ux[cur] - x;
          const dy = uy[cur] - y;
          if (dx * dx + dy * dy <= r2) {
            outBuf[count++] = items[cur];
          }
          cur = next[cur];
        }
      }
    }
    return count;
  }

  /**
   * Direct SoA unit-separation push computation — ZERO buffer copies, ZERO `UNITS[other.type]` lookups!
   * Writes total separation push into `out` and returns whether an idle herdable animal was bumped by a non-animal.
   */
  computeSeparationOut(
    u: UnitState,
    rU: number,
    isWater: boolean,
    uIsAnimal: boolean,
    uIsVillager: boolean,
    out: Vec2,
  ): boolean {
    const x = u.x;
    const y = u.y;
    const radius = rU + 0.80; // covers max unit radius (0.72) + 0.08 gap!
    const inv = this.fineInv;
    const gw = this.fineW;
    const gh = this.fineH;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    // O(1) solo-unit fast exit when completely alone in its fine 2x2 cell!
    const stamp = this.stamp;
    const cellStamp = this.fineStamp;
    if (minCx === maxCx && minCy === maxCy) {
      const ci = minCy * gw + minCx;
      if (cellStamp[ci] !== stamp || this.fineCount[ci] <= 1) {
        out.x = 0;
        out.y = 0;
        return false;
      }
    }

    const cellHead = this.fineHead;
    const next = this.fineNext;
    const uIdArr = this.uId;
    const ux = this.ux;
    const uy = this.uy;
    const uRad = this.uRadius;
    const uOwner = this.uOwner;
    const uFlags = this.uFlags;

    const uId = u.id;
    const uOwnerId = u.ownerId;
    const uReturning = !!u.returningToDropoff;
    const massU = rU * rU;
    const domainBit = isWater ? 8 : 0;
    let pushX = 0;
    let pushY = 0;
    let bumpedByNonAnimal = false;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const flags = uFlags[cur];
          if ((flags & 8) === domainBit && uIdArr[cur] !== uId) {
            const rOther = uRad[cur];
            const minDist = rU + rOther + 0.08;
            let dx = x - ux[cur];
            let dy = y - uy[cur];
            const d2 = dx * dx + dy * dy;
            if (d2 < minDist * minDist) {
              let d: number;
              if (d2 < 1e-6) {
                dx = ((uId * 17) % 10) * 0.01 - 0.05;
                dy = ((uId * 31) % 10) * 0.01 - 0.05;
                d = Math.sqrt(dx * dx + dy * dy) || 0.01;
              } else {
                d = Math.sqrt(d2);
              }
              const otherIsAnimal = (flags & 1) !== 0;
              const otherIsVil = (flags & 16) !== 0;
              const massOther = rOther * rOther;
              const massRatio = massOther / (massU + massOther);
              const softPass =
                uIsVillager &&
                otherIsVil &&
                uOwnerId === uOwner[cur] &&
                (uReturning || (flags & 512) !== 0)
                  ? 0.48
                  : uIsAnimal && !otherIsAnimal
                    ? 0.22
                    : !uIsAnimal && otherIsAnimal
                      ? 0.72
                      : 1.0;
              const overlap = ((minDist - d) * (0.2 + 0.32 * massRatio) * softPass) / d;
              pushX += dx * overlap;
              pushY += dy * overlap;
              if (uIsAnimal && !otherIsAnimal && d < minDist * 0.92) {
                bumpedByNonAnimal = true;
              }
            }
          }
          cur = next[cur];
        }
      }
    }
    out.x = pushX;
    out.y = pushY;
    return bumpedByNonAnimal;
  }

  /**
   * Direct SoA AAA ORCA-Lite Predictive Steering + Friendly Yielding + Animal Step-Aside!
   * Runs purely over L1-cache-resident typed arrays with ZERO buffer copies & ZERO neighbor UNITS[] lookups!
   * Writes steering delta into `outSteer` and returns `alliesBlockingFront`.
   */
  computeOrcaSteeringOut(
    u: UnitState,
    myTeam: number,
    rU: number,
    isWater: boolean,
    selfIsAnimal: boolean,
    selfIsWorkingVil: boolean,
    dirX: number,
    dirY: number,
    selfVx: number,
    selfVy: number,
    flankTargetId: number,
    nav: NavigationGrid,
    mapW: number,
    mapH: number,
    simDt: number,
    outSteer: Vec2,
  ): number {
    const x = u.x;
    const y = u.y;
    const lookRadius = rU + 1.35;
    const inv = this.fineInv;
    const gw = this.fineW;
    const gh = this.fineH;
    let minCx = Math.floor((x - lookRadius) * inv);
    let maxCx = Math.floor((x + lookRadius) * inv);
    let minCy = Math.floor((y - lookRadius) * inv);
    let maxCy = Math.floor((y + lookRadius) * inv);
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const stamp = this.stamp;
    const cellStamp = this.fineStamp;
    if (minCx === maxCx && minCy === maxCy) {
      const ci = minCy * gw + minCx;
      if (cellStamp[ci] !== stamp || this.fineCount[ci] <= 1) {
        outSteer.x = 0;
        outSteer.y = 0;
        return 0;
      }
    }

    const cellHead = this.fineHead;
    const next = this.fineNext;
    const uIdArr = this.uId;
    const ux = this.ux;
    const uy = this.uy;
    const uvx = this.uvx;
    const uvy = this.uvy;
    const uRad = this.uRadius;
    const uTeam = this.uTeam;
    const uFlags = this.uFlags;
    const items = this.items;

    const uId = u.id;
    const domainBit = isWater ? 8 : 0;
    const domain: NavDomain = isWater ? 'water' : 'land';
    const lookR2 = lookRadius * lookRadius;
    let steerX = 0;
    let steerY = 0;
    let alliesBlockingFront = 0;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        if (cellStamp[cellIdx] !== stamp) continue;
        let cur = cellHead[cellIdx];
        while (cur !== -1) {
          const flags = uFlags[cur];
          if ((flags & 8) === domainBit) {
            const otherId = uIdArr[cur];
            if (otherId !== uId && otherId !== flankTargetId) {
              const rx = ux[cur] - x;
              const ry = uy[cur] - y;
              const d2 = rx * rx + ry * ry;
              if (d2 > 1e-6 && d2 <= lookR2) {
                const fwdDot = rx * dirX + ry * dirY;
                if (fwdDot > -0.14) {
                  const rOther = uRad[cur];
                  const combinedR = rU + rOther + 0.16;
                  const maxAvoidR = combinedR * 2.45;
                  if (d2 < maxAvoidR * maxAvoidR) {
                    const d = Math.sqrt(d2);
                    const otherTeam = uTeam[cur];
                    const isFriendly = myTeam > 0 && otherTeam === myTeam;
                    if (flankTargetId !== -1 && isFriendly && fwdDot > 0.1 && d < combinedR * 1.9) {
                      alliesBlockingFront++;
                    }

                    const cross = dirX * ry - dirY * rx;
                    const passSign =
                      cross > 0.08 ? -1 : cross < -0.08 ? 1 : uId < otherId ? 1 : -1;
                    const tangX = -dirY * passSign;
                    const tangY = dirX * passSign;

                    const otherIsAnimal = (flags & 1) !== 0;
                    const bothWorkingVils = selfIsWorkingVil && isFriendly && (flags & 256) !== 0;
                    const passScale = bothWorkingVils ? 0.36 : !selfIsAnimal && otherIsAnimal ? 1.65 : 1.0;

                    // ORCA-Lite Time-To-Closest-Approach (TTC) predictive velocity obstacle check!
                    const ovx = uvx[cur];
                    const ovy = uvy[cur];
                    const rvx = selfVx - ovx;
                    const rvy = selfVy - ovy;
                    const relSpdSq = rvx * rvx + rvy * rvy;
                    let predictiveBoost = 0;
                    const sameHeadingAlly = isFriendly && selfVx * ovx + selfVy * ovy > 0.5;
                    const maxTca = sameHeadingAlly ? 0.45 : 1.1;
                    if (relSpdSq > 0.25) {
                      const tca = (rx * rvx + ry * rvy) / relSpdSq;
                      if (tca > 0.04 && tca < maxTca) {
                        const mx = rx - rvx * tca;
                        const my = ry - rvy * tca;
                        const missSq = mx * mx + my * my;
                        const safeR = combinedR * 1.04;
                        if (missSq < safeR * safeR) {
                          predictiveBoost =
                            (1 - tca / maxTca) *
                            (1 - Math.sqrt(missSq) / safeR) *
                            (sameHeadingAlly ? 0.22 : 0.48);
                        }
                      }
                    }

                    const urgency = 1 - d / maxAvoidR;
                    const otherMoving = (flags & 64) !== 0;
                    const weight =
                      (urgency * (otherMoving ? 0.85 : 1.2) + predictiveBoost) * passScale;
                    steerX += tangX * weight;
                    steerY += tangY * weight;

                    if (d < combinedR) {
                      const push = ((combinedR - d) / (combinedR * d)) * 1.1 * passScale;
                      steerX -= rx * push;
                      steerY -= ry * push;
                    }

                    // Organic Animal Step-Aside & Friendly Yielding ("Excuse Me") — ZERO heap fetch unless idle!
                    if ((flags & 128) !== 0) {
                      if (!selfIsAnimal && (flags & 32) !== 0 && d < combinedR * 2.1 && fwdDot > 0.08) {
                        const other = items[cur];
                        if (other.hp > 0 && other.order.type === 'idle') {
                          const sideSign = cross >= 0 ? 1 : -1;
                          const sidX = -dirY * sideSign * 1.15 + dirX * 0.28;
                          const sidY = dirX * sideSign * 1.15 + dirY * 0.28;
                          const stepX = Math.max(1.2, Math.min(mapW - 1.2, other.x + sidX));
                          const stepY = Math.max(1.2, Math.min(mapH - 1.2, other.y + sidY));
                          if (nav.isWalkable(Math.floor(stepX), Math.floor(stepY), otherTeam, 'land')) {
                            other.order = { type: 'move', targetX: stepX, targetY: stepY };
                            other.path = [{ x: stepX, y: stepY }];
                          }
                        }
                      } else if (isFriendly && !otherIsAnimal && d < combinedR * 1.35 && fwdDot > 0.15) {
                        const other = items[cur];
                        if (other.hp > 0 && other.order.type === 'idle') {
                          const yieldSign = cross >= 0 ? 1 : -1;
                          const yx = other.x + -dirY * yieldSign * 0.085;
                          const yy = other.y + dirX * yieldSign * 0.085;
                          if (nav.isWalkable(Math.floor(yx), Math.floor(yy), myTeam, domain)) {
                            other.vx = (yx - other.x) / simDt;
                            other.vy = (yy - other.y) / simDt;
                            other.facing = Math.atan2(yy - other.y, yx - other.x);
                            other.animState = 'move';
                            other.x = yx;
                            other.y = yy;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          cur = next[cur];
        }
      }
    }

    outSteer.x = steerX;
    outSteer.y = steerY;
    return alliesBlockingFront;
  }

  queryRadius(x: number, y: number, radius: number): UnitState[] {
    const out: UnitState[] = [];
    const n = this.queryInto(x, y, radius, out);
    out.length = n;
    return out;
  }
}

// Keep unused constant names exported cleanly if ever needed
export { DIR_COST, DIR_INV_COST, DIR_NORM_X, DIR_NORM_Y };
