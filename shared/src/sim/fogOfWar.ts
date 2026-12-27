import type { BuildingState, FogSnapshot, UnitState } from '../types.js';
import { BUILDINGS } from '../data/buildings.js';
import { UNITS } from '../data/units.js';

/**
 * Precomputed horizontal scanline spans per integer vision radius:
 * packed triples [dy, minDx, maxDxExclusive].
 */
const spanCache = new Map<number, Int16Array>();

interface StepDelta {
  add: Int16Array;
  sub: Int16Array;
  addFlat: Int32Array;
  subFlat: Int32Array;
}

const stepDeltaCache = new Map<number, StepDelta>();

function getCircleSpans(radius: number): Int16Array {
  const r = Math.max(1, Math.round(radius));
  let cached = spanCache.get(r);
  if (cached) return cached;
  const r2 = r * r + r * 0.5;
  const spans: number[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const rem = r2 - dy * dy;
    if (rem < 0) continue;
    const halfW = Math.floor(Math.sqrt(rem));
    spans.push(dy, -halfW, halfW + 1);
  }
  cached = new Int16Array(spans);
  spanCache.set(r, cached);
  return cached;
}

/**
 * Precomputed exact 1-tile step crescent delta (only ~19-34 tiles touched vs ~508 for full disk!),
 * with flat 1D index offsets for branchless interior updates — 100% bit-identical to full-disk updates!
 */
function getStepDelta(radius: number, dx: number, dy: number, mapW: number): StepDelta {
  const r = Math.max(1, Math.round(radius));
  const key = (mapW << 12) | (r << 4) | ((dx + 1) << 2) | (dy + 1);
  let cached = stepDeltaCache.get(key);
  if (cached) return cached;

  const r2 = r * r + r * 0.5;
  const add: number[] = [];
  const sub: number[] = [];
  const addF: number[] = [];
  const subF: number[] = [];
  const pad = r + 1;
  for (let oy = -pad; oy <= pad; oy++) {
    for (let ox = -pad; ox <= pad; ox++) {
      const inOld = ox * ox + oy * oy <= r2;
      const nx = ox - dx;
      const ny = oy - dy;
      const inNew = nx * nx + ny * ny <= r2;
      if (inNew && !inOld) {
        add.push(ox, oy);
        addF.push(oy * mapW + ox);
      } else if (inOld && !inNew) {
        sub.push(ox, oy);
        subF.push(oy * mapW + ox);
      }
    }
  }
  cached = {
    add: new Int16Array(add),
    sub: new Int16Array(sub),
    addFlat: new Int32Array(addF),
    subFlat: new Int32Array(subF),
  };
  stepDeltaCache.set(key, cached);
  return cached;
}

interface TeamFogGrid {
  bytes: Uint8Array;
  visCount: Uint16Array;
  version: number;
  cachedVersion: number;
  cachedSnap: FogSnapshot | null;
}

interface TrackedVision {
  id: number;
  tx: number;
  ty: number;
  r: number;
  team: number;
  gen: number;
  built?: boolean;
}

/**
 * AAA Incremental Reference-Counted 3-State Fog of War (StarCraft II / AoE IV architecture):
 * 0 = Unexplored (shroud)
 * 1 = Explored (dimmed static memory, visCount === 0)
 * 2 = Visible (live vision, visCount > 0)
 *
 * Key Algorithmic Breakthroughs:
 * - Zero full-map demotion pass! Tracks each unit/building's last stamped integer `(tx, ty, radius, team)`.
 * - Static buildings & stationary units cost O(1) (literally 3 integer comparisons — ZERO stamping!).
 * - Moving units only touch tiles on the exact tick they cross an integer tile boundary.
 * - Per-team dirty version numbers skip snapshot rebuilds completely when nothing in that team's vision moved!
 */
export class FogOfWar {
  readonly width: number;
  readonly height: number;
  private readonly total: number;
  private grids = new Map<number, TeamFogGrid>();
  private gridByTeam: Array<TeamFogGrid | undefined> = [];
  private trackedUById: Array<TrackedVision | undefined> = [];
  private trackedUList: TrackedVision[] = [];
  private trackedBById: Array<TrackedVision | undefined> = [];
  private trackedBList: TrackedVision[] = [];
  private ownerToTeam = new Int16Array(64);
  private updateGen = 0;

  constructor(width: number, height: number, teams: number[]) {
    this.width = width;
    this.height = height;
    this.total = width * height;
    this.ownerToTeam.fill(-1);
    for (const t of teams) {
      this.ensureTeamGrid(t);
    }
  }

  private ensureTeamGrid(team: number): TeamFogGrid {
    let entry = team >= 0 ? this.gridByTeam[team] : this.grids.get(team);
    if (!entry) {
      entry = {
        bytes: new Uint8Array(this.total),
        visCount: new Uint16Array(this.total),
        version: 1,
        cachedVersion: -1,
        cachedSnap: null,
      };
      this.grids.set(team, entry);
      if (team >= 0 && team < 64) this.gridByTeam[team] = entry;
    }
    return entry;
  }

  ensureTeam(team: number): Uint8Array {
    return this.ensureTeamGrid(team).bytes;
  }

  getTeamVersion(team: number): number {
    return this.ensureTeamGrid(team).version;
  }

  update(
    units: UnitState[],
    buildings: BuildingState[],
    playerTeams: Map<number, number>,
  ): void {
    const gen = ++this.updateGen;
    const ownerToTeam = this.ownerToTeam;
    const gridByTeam = this.gridByTeam;
    for (const [pid, team] of playerTeams) {
      if (pid >= 0 && pid < 64) ownerToTeam[pid] = team;
      if (team >= 0 && !gridByTeam[team]) this.ensureTeamGrid(team);
    }

    const trackedUById = this.trackedUById;
    const trackedUList = this.trackedUList;
    const trackedBById = this.trackedBById;
    const trackedBList = this.trackedBList;

    // 1. Zero-Map-lookup incremental update for active units (1-tile moves use exact O(r) crescent delta!)
    let seenTrackedUnits = 0;

    for (let i = 0, len = units.length; i < len; i++) {
      const u = units[i];
      if (u.hp <= 0 || u.garrisonedInBuildingId !== undefined) continue;
      const oid = u.ownerId;
      const team = oid >= 0 && oid < 64 ? ownerToTeam[oid] : (playerTeams.get(oid) ?? -1);
      if (team < 0) continue;
      const grid = gridByTeam[team] ?? this.ensureTeamGrid(team);

      const tx = u.x | 0;
      const ty = u.y | 0;
      const uid = u.id;
      const prev = trackedUById[uid];
      if (prev !== undefined) {
        prev.gen = gen;
        seenTrackedUnits++;
        if (prev.tx === tx && prev.ty === ty && prev.team === team) {
          continue; // Stationary on same tile -> O(1) 3-int compare (skips UNITS[] lookup too!)
        }
        const r = UNITS[u.type].vision;
        const dtx = tx - prev.tx;
        const dty = ty - prev.ty;
        if (
          prev.team === team &&
          prev.r === r &&
          dtx >= -1 &&
          dtx <= 1 &&
          dty >= -1 &&
          dty <= 1
        ) {
          this.applyStepDelta(grid, prev.tx, prev.ty, r, dtx, dty);
        } else {
          const oldGrid = prev.team === team ? grid : this.ensureTeamGrid(prev.team);
          this.unmaskDelta(oldGrid, prev.tx, prev.ty, prev.r, -1);
          this.unmaskDelta(grid, tx, ty, r, 1);
        }
        prev.tx = tx;
        prev.ty = ty;
        prev.r = r;
        prev.team = team;
      } else {
        const r = UNITS[u.type].vision;
        this.unmaskDelta(grid, tx, ty, r, 1);
        const entry: TrackedVision = { id: uid, tx, ty, r, team, gen };
        trackedUById[uid] = entry;
        trackedUList.push(entry);
        seenTrackedUnits++;
      }
    }

    // Remove vision ONLY if any tracked unit died/garrisoned since last update (O(1) fast-skip!)
    if (seenTrackedUnits < trackedUList.length) {
      let write = 0;
      for (let i = 0, len = trackedUList.length; i < len; i++) {
        const prev = trackedUList[i];
        if (prev.gen !== gen) {
          this.unmaskDelta(this.ensureTeamGrid(prev.team), prev.tx, prev.ty, prev.r, -1);
          trackedUById[prev.id] = undefined;
        } else {
          if (write !== i) trackedUList[write] = prev;
          write++;
        }
      }
      trackedUList.length = write;
    }

    // 2. Zero-Map-lookup incremental update for buildings (99.9% of ticks are pure O(1) integer comparisons!)
    let seenTrackedBuildings = 0;

    for (let i = 0, len = buildings.length; i < len; i++) {
      const b = buildings[i];
      if (b.hp <= 0) continue;
      const oid = b.ownerId;
      const team = oid >= 0 && oid < 64 ? ownerToTeam[oid] : (playerTeams.get(oid) ?? -1);
      if (team < 0) continue;
      const grid = gridByTeam[team] ?? this.ensureTeamGrid(team);

      const bid = b.id;
      const prev = trackedBById[bid];
      if (prev !== undefined) {
        prev.gen = gen;
        seenTrackedBuildings++;
        if (prev.built === b.built && prev.team === team) {
          continue; // Static building unchanged -> O(1) 2-field check (ZERO BUILDINGS[] hash lookup!)
        }
        const def = BUILDINGS[b.type];
        const tx = (b.tileX + b.size * 0.5) | 0;
        const ty = (b.tileY + b.size * 0.5) | 0;
        const r = b.built ? def.vision : Math.max(3, (def.vision * 0.6) | 0);
        if (prev.tx === tx && prev.ty === ty && prev.r === r && prev.team === team) {
          prev.built = b.built;
          continue;
        }
        const oldGrid = prev.team === team ? grid : this.ensureTeamGrid(prev.team);
        this.unmaskDelta(oldGrid, prev.tx, prev.ty, prev.r, -1);
        this.unmaskDelta(grid, tx, ty, r, 1);
        prev.tx = tx;
        prev.ty = ty;
        prev.r = r;
        prev.team = team;
        prev.built = b.built;
      } else {
        const def = BUILDINGS[b.type];
        const tx = (b.tileX + b.size * 0.5) | 0;
        const ty = (b.tileY + b.size * 0.5) | 0;
        const r = b.built ? def.vision : Math.max(3, (def.vision * 0.6) | 0);
        this.unmaskDelta(grid, tx, ty, r, 1);
        const entry: TrackedVision = { id: bid, tx, ty, r, team, gen, built: b.built };
        trackedBById[bid] = entry;
        trackedBList.push(entry);
        seenTrackedBuildings++;
      }
    }

    // Remove vision ONLY if a building was destroyed
    if (seenTrackedBuildings < trackedBList.length) {
      let write = 0;
      for (let i = 0, len = trackedBList.length; i < len; i++) {
        const prev = trackedBList[i];
        if (prev.gen !== gen) {
          this.unmaskDelta(this.ensureTeamGrid(prev.team), prev.tx, prev.ty, prev.r, -1);
          trackedBById[prev.id] = undefined;
        } else {
          if (write !== i) trackedBList[write] = prev;
          write++;
        }
      }
      trackedBList.length = write;
    }
  }

  private applyStepDelta(
    entry: TeamFogGrid,
    oldCx: number,
    oldCy: number,
    radius: number,
    dx: number,
    dy: number,
  ): void {
    const w = this.width;
    const h = this.height;
    const delta = getStepDelta(radius, dx, dy, w);
    const bytes = entry.bytes;
    const vis = entry.visCount;
    let changed = false;

    const pad = radius + 1;
    if (oldCx >= pad && oldCx < w - pad && oldCy >= pad && oldCy < h - pad) {
      // Branchless interior fast path: flat 1D offsets, ZERO bounds checks, ZERO multiplies!
      const base = oldCy * w + oldCx;
      const subF = delta.subFlat;
      for (let i = 0, len = subF.length; i < len; i++) {
        const idx = base + subF[i];
        const next = vis[idx] - 1;
        vis[idx] = next;
        if (next === 0) {
          bytes[idx] = 1;
          changed = true;
        }
      }
      const addF = delta.addFlat;
      for (let i = 0, len = addF.length; i < len; i++) {
        const idx = base + addF[i];
        const prev = vis[idx];
        vis[idx] = prev + 1;
        if (prev === 0) {
          bytes[idx] = 2;
          changed = true;
        }
      }
      if (changed) entry.version++;
      return;
    }

    const sub = delta.sub;
    for (let i = 0, len = sub.length; i < len; i += 2) {
      const tx = oldCx + sub[i];
      const ty = oldCy + sub[i + 1];
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
      const idx = ty * w + tx;
      const next = vis[idx] - 1;
      vis[idx] = next;
      if (next === 0) {
        bytes[idx] = 1;
        changed = true;
      }
    }

    const add = delta.add;
    for (let i = 0, len = add.length; i < len; i += 2) {
      const tx = oldCx + add[i];
      const ty = oldCy + add[i + 1];
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
      const idx = ty * w + tx;
      const prev = vis[idx];
      vis[idx] = prev + 1;
      if (prev === 0) {
        bytes[idx] = 2;
        changed = true;
      }
    }

    if (changed) entry.version++;
  }

  private unmaskDelta(entry: TeamFogGrid, cx: number, cy: number, radius: number, delta: 1 | -1): void {
    const spans = getCircleSpans(radius);
    const w = this.width;
    const h = this.height;
    const bytes = entry.bytes;
    const vis = entry.visCount;
    let changed = false;

    if (delta === 1) {
      for (let i = 0, len = spans.length; i < len; i += 3) {
        const ty = cy + spans[i];
        if (ty < 0 || ty >= h) continue;
        let x0 = cx + spans[i + 1];
        let x1 = cx + spans[i + 2];
        if (x0 < 0) x0 = 0;
        if (x1 > w) x1 = w;
        const rowOff = ty * w;
        for (let idx = rowOff + x0, end = rowOff + x1; idx < end; idx++) {
          const prev = vis[idx];
          vis[idx] = prev + 1;
          if (prev === 0) {
            bytes[idx] = 2;
            changed = true;
          }
        }
      }
    } else {
      for (let i = 0, len = spans.length; i < len; i += 3) {
        const ty = cy + spans[i];
        if (ty < 0 || ty >= h) continue;
        let x0 = cx + spans[i + 1];
        let x1 = cx + spans[i + 2];
        if (x0 < 0) x0 = 0;
        if (x1 > w) x1 = w;
        const rowOff = ty * w;
        for (let idx = rowOff + x0, end = rowOff + x1; idx < end; idx++) {
          const next = vis[idx] - 1;
          vis[idx] = next;
          if (next === 0) {
            bytes[idx] = 1;
            changed = true;
          }
        }
      }
    }

    if (changed) {
      entry.version++;
    }
  }

  getState(team: number, tx: number, ty: number): number {
    const entry = this.grids.get(team);
    if (!entry) return 2;
    let x = Math.floor(tx);
    let y = Math.floor(ty);
    if (x < 0) x = 0;
    else if (x >= this.width) x = this.width - 1;
    if (y < 0) y = 0;
    else if (y >= this.height) y = this.height - 1;
    return entry.bytes[y * this.width + x];
  }

  isVisible(team: number, x: number, y: number): boolean {
    return this.getState(team, x, y) === 2;
  }

  isExplored(team: number, x: number, y: number): boolean {
    return this.getState(team, x, y) >= 1;
  }

  getSnapshot(team: number): FogSnapshot {
    const entry = this.ensureTeamGrid(team);
    if (entry.cachedSnap && entry.cachedVersion === entry.version) {
      return entry.cachedSnap;
    }
    const cellsCopy = new Uint8Array(entry.bytes);
    const ver = entry.version;
    const w = this.width;
    const h = this.height;
    const snap: FogSnapshot & {
      toJSON: () => { width: number; height: number; version: number; cells: number[] };
    } = {
      width: w,
      height: h,
      version: ver,
      cells: cellsCopy,
      toJSON() {
        return { width: w, height: h, version: ver, cells: Array.from(cellsCopy) };
      },
    };
    entry.cachedVersion = ver;
    entry.cachedSnap = snap;
    return snap;
  }
}
