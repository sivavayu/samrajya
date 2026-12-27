import type { BuildingState, FogSnapshot, UnitState } from '../types.js';
import { BUILDINGS } from '../data/buildings.js';
import { UNITS } from '../data/units.js';

const circleCache = new Map<number, Array<[number, number]>>();

function getCircleOffsets(radius: number): Array<[number, number]> {
  const r = Math.max(1, Math.round(radius));
  let cached = circleCache.get(r);
  if (cached) return cached;
  cached = [];
  const r2 = r * r + r * 0.5;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= r2) {
        cached.push([dx, dy]);
      }
    }
  }
  circleCache.set(r, cached);
  return cached;
}

/**
 * 3-State Fog of War per team:
 * 0 = Unexplored (shroud)
 * 1 = Explored (dimmed static memory)
 * 2 = Visible (live vision)
 */
export class FogOfWar {
  readonly width: number;
  readonly height: number;
  private grids = new Map<number, Uint8Array>();

  constructor(width: number, height: number, teams: number[]) {
    this.width = width;
    this.height = height;
    for (const t of teams) {
      if (!this.grids.has(t)) {
        this.grids.set(t, new Uint8Array(width * height));
      }
    }
  }

  ensureTeam(team: number): Uint8Array {
    let grid = this.grids.get(team);
    if (!grid) {
      grid = new Uint8Array(this.width * this.height);
      this.grids.set(team, grid);
    }
    return grid;
  }

  update(
    units: UnitState[],
    buildings: BuildingState[],
    playerTeams: Map<number, number>,
  ): void {
    // Demote visible (2) -> explored (1)
    for (const grid of this.grids.values()) {
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === 2) grid[i] = 1;
      }
    }

    for (const u of units) {
      if (u.hp <= 0) continue;
      const team = playerTeams.get(u.ownerId);
      if (team === undefined) continue;
      const def = UNITS[u.type];
      this.stamp(this.ensureTeam(team), Math.floor(u.x), Math.floor(u.y), def.vision);
    }

    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const team = playerTeams.get(b.ownerId);
      if (team === undefined) continue;
      const def = BUILDINGS[b.type];
      const cx = Math.floor(b.tileX + b.size / 2);
      const cy = Math.floor(b.tileY + b.size / 2);
      this.stamp(
        this.ensureTeam(team),
        cx,
        cy,
        b.built ? def.vision : Math.max(3, Math.floor(def.vision * 0.6)),
      );
    }
  }

  private stamp(grid: Uint8Array, cx: number, cy: number, radius: number): void {
    const offsets = getCircleOffsets(radius);
    const w = this.width;
    const h = this.height;
    for (let i = 0; i < offsets.length; i++) {
      const tx = cx + offsets[i][0];
      const ty = cy + offsets[i][1];
      if (tx >= 0 && ty >= 0 && tx < w && ty < h) {
        grid[ty * w + tx] = 2;
      }
    }
  }

  getState(team: number, tx: number, ty: number): number {
    const grid = this.grids.get(team);
    if (!grid) return 2;
    const x = Math.max(0, Math.min(this.width - 1, Math.floor(tx)));
    const y = Math.max(0, Math.min(this.height - 1, Math.floor(ty)));
    return grid[y * this.width + x];
  }

  isVisible(team: number, x: number, y: number): boolean {
    return this.getState(team, x, y) === 2;
  }

  isExplored(team: number, x: number, y: number): boolean {
    return this.getState(team, x, y) >= 1;
  }

  getSnapshot(team: number): FogSnapshot {
    const grid = this.ensureTeam(team);
    return {
      width: this.width,
      height: this.height,
      cells: Array.from(grid),
    };
  }
}
