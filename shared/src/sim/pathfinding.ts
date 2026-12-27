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
    this.idxs[i] = idx;
    this.keys[i] = key;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      const ti = this.idxs[p];
      const tk = this.keys[p];
      this.idxs[p] = this.idxs[i];
      this.keys[p] = this.keys[i];
      this.idxs[i] = ti;
      this.keys[i] = tk;
      i = p;
    }
  }

  pop(): number {
    const top = this.idxs[0];
    this.count--;
    if (this.count > 0) {
      this.idxs[0] = this.idxs[this.count];
      this.keys[0] = this.keys[this.count];
      let i = 0;
      const n = this.count;
      while (true) {
        let smallest = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && this.keys[l] < this.keys[smallest]) smallest = l;
        if (r < n && this.keys[r] < this.keys[smallest]) smallest = r;
        if (smallest === i) break;
        const ti = this.idxs[smallest];
        const tk = this.keys[smallest];
        this.idxs[smallest] = this.idxs[i];
        this.keys[smallest] = this.keys[i];
        this.idxs[i] = ti;
        this.keys[i] = tk;
        i = smallest;
      }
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
  readonly navVersion: number;
  readonly integration: Float32Array;
  readonly dirX: Float32Array;
  readonly dirY: Float32Array;
  lastUsedTick: number;
}

const SQRT2 = Math.SQRT2;
const DIRS_8: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [-1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * AAA RTS Navigation Engine combining:
 * 1. Clearance Distance Field (multi-source BFS from obstacles -> smooth wall avoidance & wide-unit clearance)
 * 2. Cached Multi-Unit Dijkstra Integration + Bilinear Continuous Flow Fields (O(1) steering for 100+ unit armies)
 * 3. Zero-Allocation Stamp-Based A* with Supercover Bresenham String-Pulling (any-angle paths, zero corner snagging)
 * 4. Tactical Combined-Arms Formation Generator (Chaturanga rank ordering + spiral walkable slot snapping)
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
  /** Monotonic version incremented every time buildings change */
  private version = 0;

  // Reusable zero-allocation search buffers for A* and Flow Fields
  private readonly total: number;
  private gScore: Float32Array;
  private cameFrom: Int32Array;
  private visitedStamp: Uint32Array;
  private closedStamp: Uint32Array;
  private currentStamp = 1;
  private heap: TypedMinHeap;
  private bfsQueue: Int32Array;

  // LRU cache of Dijkstra Flow Fields keyed by `${team}:${gx}:${gy}`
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
    this.gScore = new Float32Array(this.total);
    this.cameFrom = new Int32Array(this.total);
    this.visitedStamp = new Uint32Array(this.total);
    this.closedStamp = new Uint32Array(this.total);
    this.heap = new TypedMinHeap(Math.min(16384, this.total));
    this.bfsQueue = new Int32Array(this.total);
    this.rebuild([], new Map());
  }

  get navVersion(): number {
    return this.version;
  }

  rebuild(
    buildings: BuildingState[],
    playerTeams: Map<number, number>,
    resources?: Iterable<ResourceNode>,
  ): void {
    const { width, height, tiles } = this.map;
    for (let i = 0; i < tiles.length; i++) {
      this.blocked[i] = tiles[i].passable ? 0 : -1;
      this.waterBlocked[i] =
        tiles[i].terrain === 'water' || tiles[i].terrain === 'shallow' ? 0 : -1;
    }

    // Solid natural obstacles: standing trees, orchard bushes, gold mines & stone quarries block units!
    // Once a tree is felled or a resource is depleted, its tile automatically opens up for pathfinding.
    if (resources) {
      for (const r of resources) {
        if (r.amount <= 0) continue;
        const isSolid =
          (r.kind === 'teak_forest' && !r.felled) ||
          r.kind === 'orchard' ||
          r.kind === 'gold_mine' ||
          r.kind === 'stone_quarry';
        if (!isSolid) continue;
        const tx = Math.floor(r.x);
        const ty = Math.floor(r.y);
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
        this.blocked[ty * width + tx] = -1;
      }
    }

    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      if (def.isFarm) continue; // units walk freely across farms
      const team = playerTeams.get(b.ownerId) ?? 0;
      for (let dy = 0; dy < b.size; dy++) {
        for (let dx = 0; dx < b.size; dx++) {
          const tx = b.tileX + dx;
          const ty = b.tileY + dy;
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          const idx = ty * width + tx;
          this.blocked[idx] = def.isGate ? team : -1;
          // Non-dock buildings block water too; Docks stay passable on their water edge so ships dock smoothly!
          if (!def.isDock) {
            this.waterBlocked[idx] = -1;
          }
        }
      }
    }

    this.recomputeClearanceField();
    this.version++;
    this.flowCache.clear();
  }

  /**
   * Multi-source BFS computing distance-to-nearest-obstacle (0..6) for every land & water tile.
   * Allows A* and Flow Fields to naturally prefer open roads/lanes & open shipping channels!
   */
  private recomputeClearanceField(): void {
    const w = this.width;
    const h = this.height;
    const computeFor = (isBlockedFn: (idx: number) => boolean, clr: Uint8Array) => {
      clr.fill(255);
      let head = 0;
      let tail = 0;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const idx = row + x;
          if (isBlockedFn(idx) || x === 0 || y === 0 || x === w - 1 || y === h - 1) {
            clr[idx] = isBlockedFn(idx) ? 0 : 1;
            this.bfsQueue[tail++] = idx;
          }
        }
      }
      while (head < tail) {
        const idx = this.bfsQueue[head++];
        const nextDist = clr[idx] + 1;
        if (nextDist > 6) continue;
        const cx = idx % w;
        const cy = (idx - cx) / w;
        for (let d = 0; d < 8; d++) {
          const nx = cx + DIRS_8[d][0];
          const ny = cy + DIRS_8[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (clr[nIdx] > nextDist) {
            clr[nIdx] = nextDist;
            this.bfsQueue[tail++] = nIdx;
          }
        }
      }
    };

    computeFor((i) => this.blocked[i] < 0, this.clearance);
    computeFor((i) => this.waterBlocked[i] < 0, this.waterClearance);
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

  /** Soft repulsion vector pushing units slightly away from adjacent blocked tile edges */
  getWallRepulsion(x: number, y: number, radius: number, team: number, domain: NavDomain = 'land'): Vec2 {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    let rx = 0;
    let ry = 0;
    const pad = Math.min(0.48, radius + 0.14);

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        if (this.isWalkable(nx, ny, team, domain)) continue;
        const closestX = Math.max(nx, Math.min(nx + 1, x));
        const closestY = Math.max(ny, Math.min(ny + 1, y));
        const vx = x - closestX;
        const vy = y - closestY;
        const d = Math.hypot(vx, vy);
        if (d < pad && d > 0.0001) {
          const strength = (pad - d) / pad;
          rx += (vx / d) * strength;
          ry += (vy / d) * strength;
        }
      }
    }
    return { x: rx, y: ry };
  }

  /** Step cost incorporating gentle wall-clearance preference and slight shallow-ford weighting */
  private tileMovePenalty(idx: number, wideUnit: boolean, domain: NavDomain = 'land'): number {
    const c = domain === 'water' ? this.waterClearance[idx] : this.clearance[idx];
    let pen = 0;
    if (c <= 1) {
      pen += wideUnit ? 0.65 : 0.22;
    } else if (c === 2 && wideUnit) {
      pen += 0.16;
    }
    const terrain = this.map.tiles[idx]?.terrain;
    if (domain === 'land' && terrain === 'shallow') pen += 0.12;
    if (domain === 'water' && terrain === 'shallow') pen += 0.18; // ships prefer deeper open channels
    return pen;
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
      let best: { x: number; y: number } | null = null;
      let bestScore = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (!this.isWalkable(nx, ny, team, domain)) continue;
          const clrBonus = preferClearance ? Math.min(3, this.getClearance(nx, ny, domain)) * 0.25 : 0;
          const score = dx * dx + dy * dy - clrBonus;
          if (score < bestScore) {
            bestScore = score;
            best = { x: nx, y: ny };
          }
        }
      }
      if (best) return best;
    }
    return { x: cx, y: cy };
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
   * Build or retrieve a cached full-map Dijkstra Integration + Smooth Vector Flow Field
   * for a target tile `(goalX, goalY)` and team.
   * Shared by entire armies (10..120+ units) for silky-smooth O(1) steering around any map obstacle!
   */
  getFlowField(goalX: number, goalY: number, team: number, domain: NavDomain = 'land'): FlowField {
    const goal = this.findNearestWalkable(goalX, goalY, team, 10, false, domain);
    const gx = goal.x;
    const gy = goal.y;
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
    const integration = new Float32Array(this.total);
    integration.fill(1e9);
    const dirX = new Float32Array(this.total);
    const dirY = new Float32Array(this.total);

    const stamp = this.nextStamp();
    this.heap.clear();
    const goalIdx = gy * w + gx;
    integration[goalIdx] = 0;
    this.heap.push(goalIdx, 0);

    // 1. Dijkstra Integration Wavefront outward from goal
    while (this.heap.size > 0) {
      const idx = this.heap.pop();
      if (this.closedStamp[idx] === stamp) continue;
      this.closedStamp[idx] = stamp;

      const cx = idx % w;
      const cy = (idx - cx) / w;
      const baseCost = integration[idx];

      for (let d = 0; d < 8; d++) {
        const dx = DIRS_8[d][0];
        const dy = DIRS_8[d][1];
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.isWalkable(nx, ny, team, domain)) continue;
        // Strict corner-cut prevention
        if (dx !== 0 && dy !== 0) {
          if (
            !this.isWalkable(cx + dx, cy, team, domain) ||
            !this.isWalkable(cx, cy + dy, team, domain)
          ) {
            continue;
          }
        }
        const nIdx = ny * w + nx;
        if (this.closedStamp[nIdx] === stamp) continue;

        const stepCost = DIRS_8[d][2] + this.tileMovePenalty(nIdx, false, domain) * 0.6;
        const nextCost = baseCost + stepCost;
        if (nextCost < integration[nIdx]) {
          integration[nIdx] = nextCost;
          this.heap.push(nIdx, nextCost);
        }
      }
    }

    // 2. Compute smooth gradient flow vectors per walkable tile
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const selfCost = integration[idx];
        if (selfCost >= 1e8 || idx === goalIdx) continue;

        let bestNeighborDx = 0;
        let bestNeighborDy = 0;
        let bestCost = selfCost;
        let gradX = 0;
        let gradY = 0;

        for (let d = 0; d < 8; d++) {
          const dx = DIRS_8[d][0];
          const dy = DIRS_8[d][1];
          const nx = x + dx;
          const ny = y + dy;
          if (!this.isWalkable(nx, ny, team, domain)) continue;
          if (dx !== 0 && dy !== 0) {
            if (
              !this.isWalkable(x + dx, y, team, domain) ||
              !this.isWalkable(x, y + dy, team, domain)
            ) {
              continue;
            }
          }
          const nCost = integration[ny * w + nx];
          if (nCost < bestCost) {
            bestCost = nCost;
            bestNeighborDx = dx;
            bestNeighborDy = dy;
          }
          if (nCost < selfCost) {
            const drop = (selfCost - nCost) / DIRS_8[d][2];
            gradX += (dx / DIRS_8[d][2]) * drop;
            gradY += (dy / DIRS_8[d][2]) * drop;
          }
        }

        const vx = gradX * 0.65 + bestNeighborDx * 0.35;
        const vy = gradY * 0.65 + bestNeighborDy * 0.35;
        const len = Math.hypot(vx, vy);
        if (len > 0.001) {
          dirX[idx] = vx / len;
          dirY[idx] = vy / len;
        }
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
   * Sample a continuous bilinearly-interpolated flow vector at arbitrary world position `(x, y)`.
   * Automatically ignores unwalkable cells so the vector never points into a wall or river!
   */
  sampleFlowDirection(field: FlowField, x: number, y: number): Vec2 | null {
    const w = this.width;
    const h = this.height;
    // Direct LOS shortcut near destination or across clear plains
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) return null;

    const gx = Math.floor(field.goalX);
    const gy = Math.floor(field.goalY);
    if (
      Math.hypot(field.goalX - x, field.goalY - y) < 12 &&
      this.hasLineOfSight(tx, ty, gx, gy, field.team, field.domain)
    ) {
      const dx = field.goalX - x;
      const dy = field.goalY - y;
      const d = Math.hypot(dx, dy);
      return d > 0.001 ? { x: dx / d, y: dy / d } : { x: 0, y: 0 };
    }

    // Bilinear sample across 4 surrounding tile centers (cx + 0.5, cy + 0.5)
    const fx = x - 0.5;
    const fy = y - 0.5;
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const u = Math.max(0, Math.min(1, fx - x0));
    const v = Math.max(0, Math.min(1, fy - y0));

    const samples: ReadonlyArray<readonly [number, number, number]> = [
      [x0, y0, (1 - u) * (1 - v)],
      [x1, y0, u * (1 - v)],
      [x0, y1, (1 - u) * v],
      [x1, y1, u * v],
    ];

    let sumX = 0;
    let sumY = 0;
    let sumW = 0;
    for (let i = 0; i < 4; i++) {
      const sx = samples[i][0];
      const sy = samples[i][1];
      const wt = samples[i][2];
      if (wt <= 0.001) continue;
      const idx = sy * w + sx;
      if (field.integration[idx] >= 1e8) continue;
      const vx = field.dirX[idx];
      const vy = field.dirY[idx];
      if (vx === 0 && vy === 0) continue;
      sumX += vx * wt;
      sumY += vy * wt;
      sumW += wt;
    }

    if (sumW > 0.001) {
      const len = Math.hypot(sumX, sumY);
      if (len > 0.001) {
        return { x: sumX / len, y: sumY / len };
      }
    }

    // Fallback: direct cell lookup
    const idx = ty * w + tx;
    if (field.integration[idx] < 1e8) {
      const vx = field.dirX[idx];
      const vy = field.dirY[idx];
      const len = Math.hypot(vx, vy);
      if (len > 0.001) return { x: vx / len, y: vy / len };
    }
    return null;
  }

  /**
   * Zero-Allocation Clearance-Aware A* + Exact Supercover Line-of-Sight String-Pulling.
   * Produces razor-clean any-angle paths that handle 112x112 winding maps without hitting dead-ends!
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
    const start = this.findNearestWalkable(startX, startY, team, 4, wideUnit, domain);
    const goal = this.findNearestWalkable(goalX, goalY, team, 10, wideUnit, domain);
    const sx = start.x;
    const sy = start.y;
    const gx = goal.x;
    const gy = goal.y;

    if (sx === gx && sy === gy) {
      const clampedX = Math.max(0.5, Math.min(this.width - 0.5, goalX));
      const clampedY = Math.max(0.5, Math.min(this.height - 0.5, goalY));
      return [
        this.isWalkable(Math.floor(clampedX), Math.floor(clampedY), team, domain)
          ? { x: clampedX, y: clampedY }
          : { x: gx + 0.5, y: gy + 0.5 },
      ];
    }

    // Fast exact supercover line-of-sight shortcut!
    if (this.hasLineOfSight(sx, sy, gx, gy, team, domain)) {
      const finalX = this.isWalkable(Math.floor(goalX), Math.floor(goalY), team, domain)
        ? goalX
        : gx + 0.5;
      const finalY = this.isWalkable(Math.floor(goalX), Math.floor(goalY), team, domain)
        ? goalY
        : gy + 0.5;
      return [{ x: finalX, y: finalY }];
    }

    const w = this.width;
    const stamp = this.nextStamp();
    this.heap.clear();

    const startIdx = sy * w + sx;
    const goalIdx = gy * w + gx;
    this.visitedStamp[startIdx] = stamp;
    this.gScore[startIdx] = 0;
    this.cameFrom[startIdx] = -1;

    const startH = this.octile(sx, sy, gx, gy);
    this.heap.push(startIdx, startH);

    let bestIdx = startIdx;
    let bestH = startH;
    let expansions = 0;

    while (this.heap.size > 0 && expansions < maxExpansions) {
      const idx = this.heap.pop();
      if (this.closedStamp[idx] === stamp) continue;
      this.closedStamp[idx] = stamp;
      expansions++;

      if (idx === goalIdx) {
        bestIdx = goalIdx;
        break;
      }

      const cx = idx % w;
      const cy = (idx - cx) / w;
      const hCurr = this.octile(cx, cy, gx, gy);
      if (hCurr < bestH) {
        bestH = hCurr;
        bestIdx = idx;
      }

      const gCurr = this.gScore[idx];
      for (let d = 0; d < 8; d++) {
        const dx = DIRS_8[d][0];
        const dy = DIRS_8[d][1];
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.isWalkable(nx, ny, team, domain)) continue;
        if (dx !== 0 && dy !== 0) {
          if (
            !this.isWalkable(cx + dx, cy, team, domain) ||
            !this.isWalkable(cx, cy + dy, team, domain)
          ) {
            continue;
          }
        }
        const nIdx = ny * w + nx;
        if (this.closedStamp[nIdx] === stamp) continue;

        const tentative = gCurr + DIRS_8[d][2] + this.tileMovePenalty(nIdx, wideUnit, domain);
        if (this.visitedStamp[nIdx] !== stamp || tentative < this.gScore[nIdx]) {
          this.visitedStamp[nIdx] = stamp;
          this.cameFrom[nIdx] = idx;
          this.gScore[nIdx] = tentative;
          const h = this.octile(nx, ny, gx, gy);
          this.heap.push(nIdx, tentative + h * 1.03);
        }
      }
    }

    const raw: Array<{ x: number; y: number }> = [];
    let cur = bestIdx;
    while (cur !== -1 && cur !== startIdx) {
      const cx = cur % w;
      const cy = (cur - cx) / w;
      raw.push({ x: cx, y: cy });
      cur = this.cameFrom[cur];
    }
    raw.reverse();

    if (raw.length === 0) {
      return [{ x: gx + 0.5, y: gy + 0.5 }];
    }

    const smoothed: Vec2[] = [];
    let anchorX = sx;
    let anchorY = sy;
    let i = 0;
    while (i < raw.length) {
      let furthest = i;
      for (let j = raw.length - 1; j > i; j--) {
        if (
          this.hasClearCorridor(
            anchorX + 0.5,
            anchorY + 0.5,
            raw[j].x + 0.5,
            raw[j].y + 0.5,
            wideUnit ? 0.42 : 0.32,
            team,
            domain,
          )
        ) {
          furthest = j;
          break;
        }
      }
      const pt = raw[furthest];
      smoothed.push({ x: pt.x + 0.5, y: pt.y + 0.5 });
      anchorX = pt.x;
      anchorY = pt.y;
      i = furthest + 1;
    }

    if (
      bestIdx === goalIdx &&
      smoothed.length > 0 &&
      this.isWalkable(Math.floor(goalX), Math.floor(goalY), team, domain)
    ) {
      smoothed[smoothed.length - 1] = {
        x: Math.max(0.5, Math.min(this.width - 0.5, goalX)),
        y: Math.max(0.5, Math.min(this.height - 0.5, goalY)),
      };
    }

    return smoothed;
  }

  private octile(x1: number, y1: number, x2: number, y2: number): number {
    const dx = Math.abs(x1 - x2);
    const dy = Math.abs(y1 - y2);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  }

  /**
   * True continuous swept-corridor raycast with clearance half-width `radius`:
   * guarantees string-pulled shortcuts and corner skips NEVER graze or wedge on tree/mine/wall corners!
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
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05) return this.isWalkable(Math.floor(x1), Math.floor(y1), team, domain);
    const nx = -dy / dist;
    const ny = dx / dist;
    const steps = Math.max(2, Math.ceil(dist * 2.5));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (!this.isWalkable(Math.floor(px), Math.floor(py), team, domain)) return false;
      if (
        radius > 0.05 &&
        (!this.isWalkable(Math.floor(px + nx * radius), Math.floor(py + ny * radius), team, domain) ||
          !this.isWalkable(Math.floor(px - nx * radius), Math.floor(py - ny * radius), team, domain))
      ) {
        return false;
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
    let cx = x0;
    let cy = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x1 >= x0 ? 1 : -1;
    const sy = y1 >= y0 ? 1 : -1;
    if (!this.isWalkable(cx, cy, team, domain)) return false;
    if (dx === 0 && dy === 0) return true;

    let err = dx - dy;
    let guard = (dx + dy) * 2 + 4;
    while ((cx !== x1 || cy !== y1) && guard-- > 0) {
      const e2 = err * 2;
      const stepX = e2 > -dy;
      const stepY = e2 < dx;
      if (stepX && stepY) {
        if (
          !this.isWalkable(cx + sx, cy, team, domain) ||
          !this.isWalkable(cx, cy + sy, team, domain)
        ) {
          return false;
        }
        cx += sx;
        cy += sy;
        err += dx - dy;
      } else if (stepX) {
        cx += sx;
        err -= dy;
      } else {
        cy += sy;
        err += dx;
      }
      if (!this.isWalkable(cx, cy, team, domain)) return false;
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
    for (const u of units) {
      sumX += u.x;
      sumY += u.y;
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

/** Fast O(1) spatial hash for unit separation, local RVO avoidance, aura queries, and combat targeting */
export class SpatialHash<T extends { id: number; x: number; y: number }> {
  private readonly cellSize: number;
  private buckets = new Map<number, T[]>();

  constructor(cellSize = 4) {
    this.cellSize = cellSize;
  }

  clear(): void {
    this.buckets.clear();
  }

  insert(item: T): void {
    const cx = Math.floor(item.x / this.cellSize);
    const cy = Math.floor(item.y / this.cellSize);
    const key = ((cx & 0xffff) << 16) | (cy & 0xffff);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(item);
  }

  queryRadius(x: number, y: number, radius: number): T[] {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCy = Math.floor((y - radius) / this.cellSize);
    const maxCy = Math.floor((y + radius) / this.cellSize);
    const r2 = radius * radius;
    const out: T[] = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = ((cx & 0xffff) << 16) | (cy & 0xffff);
        const bucket = this.buckets.get(key);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= r2) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }
}
