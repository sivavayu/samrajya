import {
  BUILDINGS,
  UNITS,
  type BuildingState,
  type BuildingTypeId,
  type GameCommand,
  type GameSnapshot,
  type MapGrid,
  type ResourceNode,
  type UnitState,
} from '@samrajya/shared';
import { clampCamera, screenToWorld, worldToScreen, type CameraState } from './iso';
import { soundEngine } from '../audio/soundEngine';
import type { OrderIndicatorKind } from './vfxSystem';

export type RtsCursorKind =
  | 'default'
  | 'attack'
  | 'chop'
  | 'mine'
  | 'gather'
  | 'fish'
  | 'build'
  | 'garrison'
  | 'heal';

export interface SelectionSnapshot {
  unitIds: number[];
  buildingId: number | null;
  buildMode: BuildingTypeId | null;
  attackMoveMode: boolean;
}

export interface InputCallbacks {
  onCommand: (cmd: GameCommand) => void;
  onSelectionChange: (sel: SelectionSnapshot) => void;
  onOrderIndicator?: (kind: OrderIndicatorKind, x: number, y: number, targetEntityId?: number) => void;
  onToast?: (msg: string) => void;
  projectToScreen?: (wx: number, wy: number, elev: number, cam: CameraState) => { x: number; y: number };
  unprojectToWorld?: (sx: number, sy: number, cam: CameraState) => { x: number; y: number };
}

/**
 * Full modern RTS input & camera controller:
 * - Drag-box select, Shift-select, double-click select same type
 * - Smart right-click context actions (move, gather, build/repair, attack, relic, trade, rally)
 * - Attack-Move (A), Stop (S), Hold (G), Citadel (H), Idle Villager (.), Tactical Ability (Q)
 * - Control Groups (Ctrl+1..9 assign, 1..9 recall, double-tap center camera)
 * - WASD / Arrow / Middle-drag / Edge panning + smooth Mouse-Wheel zoom
 */
export class RTSInputController {
  selectedUnitIds = new Set<number>();
  selectedBuildingId: number | null = null;
  buildMode: BuildingTypeId | null = null;
  attackMoveMode = false;
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  hoverWorld: { x: number; y: number } | null = null;
  hoveredUnitId: number | null = null;
  hoveredBuildingId: number | null = null;
  hoveredResourceId: number | null = null;
  mouseScreen: { x: number; y: number } | null = null;
  edgePanEnabled = false;

  private keysDown = new Set<string>();
  private controlGroups = new Map<number, number[]>();
  private lastGroupTap: { num: number; time: number } = { num: -1, time: 0 };
  private lastClickUnit: { id: number; time: number } = { id: -1, time: 0 };
  private idleVillagerCycleIdx = 0;

  private isLeftDragging = false;
  private isMiddleDragging = false;
  private dragStart = { x: 0, y: 0 };
  private lastMouse = { x: 0, y: 0 };
  private mousePos = { x: -1, y: -1 };

  private map: MapGrid | null = null;
  private snapshot: GameSnapshot | null = null;
  private playerId = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cam: CameraState,
    private readonly callbacks: InputCallbacks,
  ) {
    this.bindEvents();
  }

  setGameData(map: MapGrid, snapshot: GameSnapshot, playerId: number): void {
    this.map = map;
    this.snapshot = snapshot;
    this.playerId = playerId;

    // Prune dead units / destroyed building from selection
    const liveUnits = new Set(snapshot.units.map((u) => u.id));
    let changed = false;
    for (const id of Array.from(this.selectedUnitIds)) {
      if (!liveUnits.has(id)) {
        this.selectedUnitIds.delete(id);
        changed = true;
      }
    }
    if (
      this.selectedBuildingId !== null &&
      !snapshot.buildings.some((b) => b.id === this.selectedBuildingId)
    ) {
      this.selectedBuildingId = null;
      changed = true;
    }
    if (changed) this.emitSelection();
  }

  setBuildMode(buildingType: BuildingTypeId | null): void {
    this.buildMode = buildingType;
    this.attackMoveMode = false;
    this.emitSelection();
  }

  setAttackMoveMode(enabled: boolean): void {
    this.attackMoveMode = enabled;
    if (enabled) this.buildMode = null;
    this.emitSelection();
  }

  selectUnits(ids: number[]): void {
    this.selectedUnitIds = new Set(ids);
    this.selectedBuildingId = null;
    this.emitSelection();
  }

  selectBuilding(buildingId: number): void {
    this.selectedUnitIds.clear();
    this.selectedBuildingId = buildingId;
    this.emitSelection();
  }

  focusCitadel(): void {
    if (!this.snapshot) return;
    const citadel = this.snapshot.buildings.find(
      (b) => b.ownerId === this.playerId && b.type === 'rajadhani',
    );
    if (!citadel) return;
    this.cam.worldX = citadel.tileX + citadel.size * 0.5;
    this.cam.worldY = citadel.tileY + citadel.size * 0.5;
    this.selectBuilding(citadel.id);
    soundEngine.play('click');
  }

  cycleIdleVillager(): void {
    if (!this.snapshot) return;
    const idleVils = this.snapshot.units.filter(
      (u) => u.ownerId === this.playerId && u.type === 'villager' && u.order.type === 'idle',
    );
    if (idleVils.length === 0) {
      this.callbacks.onToast?.('No idle Kisan villagers.');
      return;
    }
    const v = idleVils[this.idleVillagerCycleIdx % idleVils.length];
    this.idleVillagerCycleIdx++;
    this.cam.worldX = v.x;
    this.cam.worldY = v.y;
    this.selectUnits([v.id]);
    soundEngine.play('click');
  }

  triggerSelectedAbility(): void {
    if (!this.snapshot || this.selectedUnitIds.size === 0) return;
    const selectedUnits = this.snapshot.units.filter(
      (u) => this.selectedUnitIds.has(u.id) && u.ownerId === this.playerId,
    );
    const firstWithAbility = selectedUnits.find((u) => UNITS[u.type].ability);
    if (!firstWithAbility) return;
    const abilityId = UNITS[firstWithAbility.type].ability!;
    this.callbacks.onCommand({
      type: 'use_ability',
      unitIds: selectedUnits.map((u) => u.id),
      abilityId,
    });
  }

  updateCamera(dtSec: number): void {
    if (!this.map) return;
    const panSpeed = (22 / this.cam.zoom) * dtSec;
    let dxScreen = 0;
    let dyScreen = 0;

    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) dyScreen -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) dyScreen += 1;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) dxScreen -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) dxScreen += 1;

    if (this.edgePanEnabled && this.mousePos.x >= 0) {
      const margin = 16;
      if (this.mousePos.x < margin) dxScreen -= 1;
      if (this.mousePos.x > this.cam.viewWidth - margin) dxScreen += 1;
      if (this.mousePos.y < margin) dyScreen -= 1;
      if (this.mousePos.y > this.cam.viewHeight - margin) dyScreen += 1;
    }

    if (dxScreen !== 0 || dyScreen !== 0) {
      // Translate screen-space pan directions cleanly into isometric world coords
      this.cam.worldX += (dxScreen * 0.7 + dyScreen * 1.1) * panSpeed;
      this.cam.worldY += (-dxScreen * 0.7 + dyScreen * 1.1) * panSpeed;
      clampCamera(this.cam, this.map.width, this.map.height);
    }
  }

  canPlaceAt(buildingType: BuildingTypeId, tileX: number, tileY: number): boolean {
    if (!this.map || !this.snapshot) return false;
    const def = BUILDINGS[buildingType];
    if (
      tileX < 1 ||
      tileY < 1 ||
      tileX + def.size >= this.map.width - 1 ||
      tileY + def.size >= this.map.height - 1
    ) {
      return false;
    }
    if (def.isDock) {
      let touchesWater = false;
      let touchesLand = false;
      for (let dy = -1; dy <= def.size; dy++) {
        for (let dx = -1; dx <= def.size; dx++) {
          const tx = tileX + dx;
          const ty = tileY + dy;
          if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) continue;
          const t = this.map.tiles[ty * this.map.width + tx];
          const inside = dx >= 0 && dy >= 0 && dx < def.size && dy < def.size;
          if (inside && t.terrain === 'mountain') return false;
          if (t.terrain === 'water' || t.terrain === 'shallow') {
            touchesWater = true;
          } else if (t.passable) {
            touchesLand = true;
          }
        }
      }
      if (!touchesWater || !touchesLand) return false;
    } else {
      for (let dy = 0; dy < def.size; dy++) {
        for (let dx = 0; dx < def.size; dx++) {
          const tile = this.map.tiles[(tileY + dy) * this.map.width + (tileX + dx)];
          if (!tile || !tile.buildable) return false;
        }
      }
    }
    for (const b of this.snapshot.buildings) {
      if (
        tileX < b.tileX + b.size &&
        tileX + def.size > b.tileX &&
        tileY < b.tileY + b.size &&
        tileY + def.size > b.tileY
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * Only allow highlighting / targeting resources when the current selection actually
   * contains a unit capable of interacting with that resource:
   * - Land resources (trees, bushes, mines, quarries, carcasses, cattle) -> Kisan villagers ONLY!
   * - Fish shoals -> Machua Fishing Boats ONLY!
   * - Sacred Relics -> Vaidya Healers ONLY!
   * Army units will NEVER highlight or target resources on hover.
   */
  private canSelectionInteractWithResource(res: ResourceNode): boolean {
    if (!this.snapshot || this.selectedUnitIds.size === 0) return false;
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId || !this.selectedUnitIds.has(u.id)) continue;
      const def = UNITS[u.type];
      if (res.kind === 'fish_shoal') {
        if (def.isFishGatherer) return true;
      } else if (res.kind === 'shore_fish') {
        // Authentic AoE II/IV: BOTH Kisan villagers on land AND Machua Fishing Boats can harvest Shore Fish!
        if (def.canGather) return true;
      } else if (res.kind === 'relic') {
        if (def.canPickupRelic) return true;
      } else {
        if (def.canGather && !def.isFishGatherer) return true;
      }
    }
    return false;
  }

  private canAnySelectedUnitGarrisonIn(b: BuildingState): boolean {
    if (!this.snapshot || !b.built || b.hp <= 0) return false;
    const cap = BUILDINGS[b.type].garrisonCapacity ?? 0;
    if (cap <= 0 || b.garrisonedCount >= cap) return false;
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId || !this.selectedUnitIds.has(u.id)) continue;
      const def = UNITS[u.type];
      if (def.domain === 'water' || def.isHerdable || def.isHuntable || def.canTrade) continue;
      if (u.type === 'villager' || u.type === 'healer' || def.branch === 'padati' || def.branch === 'dhanurdhar') {
        return true;
      }
    }
    return false;
  }

  /** Compute crisp Age of Empires context-sensitive cursor based on current selection & hovered target! */
  private updateContextCursor(): void {
    const next = this.computeContextCursor();
    if (this.canvas.dataset.cursor !== next) {
      this.canvas.dataset.cursor = next;
    }
  }

  private computeContextCursor(): RtsCursorKind {
    if (this.buildMode) return 'build';
    if (this.attackMoveMode) return 'attack';
    if (!this.snapshot || this.selectedUnitIds.size === 0) return 'default';

    const ownedUnits = this.snapshot.units.filter(
      (u) => this.selectedUnitIds.has(u.id) && u.ownerId === this.playerId,
    );
    if (ownedUnits.length === 0) return 'default';

    const myTeam = this.snapshot.players.find((p) => p.id === this.playerId)?.team ?? 1;
    const isAlly = (ownerId: number) =>
      this.snapshot!.players.find((p) => p.id === ownerId)?.team === myTeam;
    const hasVillager = ownedUnits.some((u) => UNITS[u.type].canGather && !UNITS[u.type].isFishGatherer);
    const hasHealer = ownedUnits.some((u) => UNITS[u.type].canHeal);

    // 1. Hovered unit: enemy -> Attack Knife/Dagger, wounded ally + Vaidya -> Heal, sheep/deer + Kisan -> Gather!
    if (this.hoveredUnitId !== null) {
      const hu = this.snapshot.units.find((u) => u.id === this.hoveredUnitId);
      if (hu) {
        const hDef = UNITS[hu.type];
        if (hu.ownerId > 0 && !isAlly(hu.ownerId)) {
          return 'attack';
        }
        if ((hDef.isHerdable || hDef.isHuntable) && (hu.ownerId === 0 || isAlly(hu.ownerId)) && hasVillager) {
          return 'gather';
        }
        if (hu.ownerId > 0 && isAlly(hu.ownerId) && hu.hp < hu.maxHp && hasHealer) {
          return 'heal';
        }
      }
    }

    // 2. Hovered building: enemy -> Attack Dagger, friendly damaged/unbuilt -> Build, friendly Farm -> Gather, Rajadhani/Burj -> Garrison!
    if (this.hoveredBuildingId !== null) {
      const hb = this.snapshot.buildings.find((b) => b.id === this.hoveredBuildingId);
      if (hb) {
        if (!isAlly(hb.ownerId)) return 'attack';
        if ((!hb.built || hb.hp < hb.maxHp) && ownedUnits.some((u) => UNITS[u.type].canBuild)) {
          return 'build';
        }
        if (BUILDINGS[hb.type].isFarm && hb.built && hasVillager) {
          return 'gather';
        }
        if (this.canAnySelectedUnitGarrisonIn(hb)) {
          return 'garrison';
        }
      }
    }

    // 3. Hovered resource (already filtered by canSelectionInteractWithResource!)
    if (this.hoveredResourceId !== null) {
      const hr = this.snapshot.resources.find((r) => r.id === this.hoveredResourceId);
      if (hr) {
        if (hr.kind === 'teak_forest') return 'chop';
        if (hr.kind === 'gold_mine' || hr.kind === 'stone_quarry') return 'mine';
        if (hr.kind === 'fish_shoal' || hr.kind === 'shore_fish') return 'fish';
        return 'gather';
      }
    }

    return 'default';
  }

  private emitSelection(): void {
    // Immediately clear stale resource highlight if the new selection cannot gather it!
    if (this.hoveredResourceId !== null && this.snapshot) {
      const hr = this.snapshot.resources.find((r) => r.id === this.hoveredResourceId);
      if (!hr || !this.canSelectionInteractWithResource(hr)) {
        this.hoveredResourceId = null;
      }
    }
    this.callbacks.onSelectionChange({
      unitIds: Array.from(this.selectedUnitIds),
      buildingId: this.selectedBuildingId,
      buildMode: this.buildMode,
      attackMoveMode: this.attackMoveMode,
    });
    this.updateContextCursor();
  }

  private toScreen(wx: number, wy: number, elev: number): { x: number; y: number } {
    return this.callbacks.projectToScreen
      ? this.callbacks.projectToScreen(wx, wy, elev, this.cam)
      : worldToScreen(wx, wy, elev, this.cam);
  }

  private toWorld(sx: number, sy: number): { x: number; y: number } {
    return this.callbacks.unprojectToWorld
      ? this.callbacks.unprojectToWorld(sx, sy, this.cam)
      : screenToWorld(sx, sy, this.cam);
  }

  private onMouseDown = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1) {
      e.preventDefault();
      this.isMiddleDragging = true;
      this.lastMouse = { x: sx, y: sy };
      return;
    }

    if (e.button === 0) {
      const world = this.toWorld(sx, sy);

      // Build placement click
      if (this.buildMode) {
        const tileX = Math.floor(world.x);
        const tileY = Math.floor(world.y);
        if (this.canPlaceAt(this.buildMode, tileX, tileY)) {
          const builders = this.getSelectedBuildersOrNearestVillager(tileX, tileY);
          this.callbacks.onCommand({
            type: 'build',
            unitIds: builders,
            buildingType: this.buildMode,
            tileX,
            tileY,
          });
          const bSize = BUILDINGS[this.buildMode].size;
          this.callbacks.onOrderIndicator?.('build', tileX + bSize * 0.5, tileY + bSize * 0.5);
          soundEngine.play('build');
          if (!e.shiftKey) {
            this.buildMode = null;
            this.emitSelection();
          }
        } else {
          this.callbacks.onToast?.('Cannot place building there.');
        }
        return;
      }

      // Attack-Move click
      if (this.attackMoveMode && this.selectedUnitIds.size > 0) {
        this.callbacks.onCommand({
          type: 'move',
          unitIds: Array.from(this.selectedUnitIds),
          x: world.x,
          y: world.y,
          attackMove: true,
        });
        this.callbacks.onOrderIndicator?.('attack_move', world.x, world.y);
        this.attackMoveMode = false;
        this.emitSelection();
        soundEngine.play('click');
        return;
      }

      this.isLeftDragging = true;
      this.dragStart = { x: sx, y: sy };
      this.dragBox = null;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.mousePos = { x: sx, y: sy };
    this.mouseScreen = { x: sx, y: sy };
    this.hoverWorld = this.toWorld(sx, sy);

    if (!this.isLeftDragging && !this.isMiddleDragging) {
      const hu = this.pickUnitAt(sx, sy);
      this.hoveredUnitId = hu?.id ?? null;
      const hb = hu ? null : this.pickBuildingAt(sx, sy);
      this.hoveredBuildingId = hb?.id ?? null;
      const hr = hu || hb ? null : this.pickResourceAt(sx, sy);
      this.hoveredResourceId = hr && this.canSelectionInteractWithResource(hr) ? hr.id : null;
      this.updateContextCursor();
    }

    if (this.isMiddleDragging && this.map) {
      const dx = sx - this.lastMouse.x;
      const dy = sy - this.lastMouse.y;
      this.lastMouse = { x: sx, y: sy };
      const scale = 0.036 / this.cam.zoom;
      this.cam.worldX -= (dx * 0.65 + dy * 1.15) * scale;
      this.cam.worldY -= (-dx * 0.65 + dy * 1.15) * scale;
      clampCamera(this.cam, this.map.width, this.map.height);
      return;
    }

    if (this.isLeftDragging) {
      if (Math.hypot(sx - this.dragStart.x, sy - this.dragStart.y) > 6) {
        this.dragBox = { x0: this.dragStart.x, y0: this.dragStart.y, x1: sx, y1: sy };
      }
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 1) {
      this.isMiddleDragging = false;
      return;
    }
    if (e.button !== 0 || !this.isLeftDragging) return;
    this.isLeftDragging = false;

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (this.dragBox) {
      this.finishBoxSelect(this.dragBox, e.shiftKey);
      this.dragBox = null;
    } else {
      this.finishSingleClickSelect(sx, sy, e.shiftKey);
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (this.buildMode || this.attackMoveMode) {
      this.buildMode = null;
      this.attackMoveMode = false;
      this.emitSelection();
      return;
    }
    if (!this.snapshot || !this.map) return;

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = this.toWorld(sx, sy);

    // If a building is selected, right-click sets its rally point!
    if (this.selectedBuildingId !== null && this.selectedUnitIds.size === 0) {
      const b = this.snapshot.buildings.find((bl) => bl.id === this.selectedBuildingId);
      if (b && b.ownerId === this.playerId) {
        this.callbacks.onCommand({
          type: 'set_rally',
          buildingId: b.id,
          x: world.x,
          y: world.y,
        });
        this.callbacks.onOrderIndicator?.('rally', world.x, world.y);
        soundEngine.play('click');
      }
      return;
    }

    if (this.selectedUnitIds.size === 0) return;
    const unitIds = Array.from(this.selectedUnitIds);
    const ownedUnits = this.snapshot.units.filter(
      (u) => this.selectedUnitIds.has(u.id) && u.ownerId === this.playerId,
    );
    if (ownedUnits.length === 0) return;

    const myTeam = this.snapshot.players.find((p) => p.id === this.playerId)?.team ?? 1;
    const isAlly = (ownerId: number) =>
      this.snapshot!.players.find((p) => p.id === ownerId)?.team === myTeam;

    // 1. Check unit under cursor
    const hitUnit = this.pickUnitAt(sx, sy);
    if (hitUnit) {
      const hitDef = UNITS[hitUnit.type];
      // Herdable Sheep or Wild Deer + Kisan Villagers -> Herd/Slaughter & Butcher for fast Food!
      if (
        (hitDef.isHerdable || hitDef.isHuntable) &&
        (hitUnit.ownerId === 0 || isAlly(hitUnit.ownerId)) &&
        ownedUnits.some((u) => UNITS[u.type].canGather && !UNITS[u.type].isFishGatherer)
      ) {
        this.callbacks.onCommand({
          type: 'gather',
          unitIds,
          animalUnitId: hitUnit.id,
        });
        this.callbacks.onOrderIndicator?.('gather', hitUnit.x, hitUnit.y, hitUnit.id);
        soundEngine.play('gather');
        return;
      }
      // Friendly unit/sheep right-click with Scout/Army: if clicking neutral sheep, walk right onto it to claim the flock!
      if (hitDef.isHerdable && hitUnit.ownerId === 0) {
        this.callbacks.onCommand({
          type: 'move',
          unitIds,
          x: hitUnit.x,
          y: hitUnit.y,
        });
        this.callbacks.onOrderIndicator?.('move', hitUnit.x, hitUnit.y, hitUnit.id);
        soundEngine.play('sheep');
        return;
      }
      if (hitUnit.ownerId > 0 && !isAlly(hitUnit.ownerId)) {
        this.callbacks.onCommand({
          type: 'attack',
          unitIds,
          targetId: hitUnit.id,
          isBuilding: false,
        });
        this.callbacks.onOrderIndicator?.('attack_target', hitUnit.x, hitUnit.y, hitUnit.id);
        soundEngine.play('sword');
        return;
      } else if (hitUnit.ownerId > 0 && ownedUnits.some((u) => UNITS[u.type].canHeal)) {
        this.callbacks.onCommand({
          type: 'attack',
          unitIds,
          targetId: hitUnit.id,
          isBuilding: false,
        });
        this.callbacks.onOrderIndicator?.('move', hitUnit.x, hitUnit.y, hitUnit.id);
        soundEngine.play('click');
        return;
      }
    }

    // 2. Check building under cursor
    const hitBuilding = this.pickBuildingAt(sx, sy);
    if (hitBuilding) {
      const bcx = hitBuilding.tileX + hitBuilding.size * 0.5;
      const bcy = hitBuilding.tileY + hitBuilding.size * 0.5;
      if (!isAlly(hitBuilding.ownerId)) {
        this.callbacks.onCommand({
          type: 'attack',
          unitIds,
          targetId: hitBuilding.id,
          isBuilding: true,
        });
        this.callbacks.onOrderIndicator?.('attack_target', bcx, bcy, hitBuilding.id);
        soundEngine.play('sword');
        return;
      }
      // Herding Sheep directly to ANY friendly Citadel / Granary / Building (just like AoE II!)
      if (ownedUnits.every((u) => UNITS[u.type].isHerdable)) {
        const destX = bcx + hitBuilding.size * 0.45 + 0.65;
        const destY = bcy + hitBuilding.size * 0.45 + 0.65;
        this.callbacks.onCommand({
          type: 'move',
          unitIds,
          x: destX,
          y: destY,
        });
        this.callbacks.onOrderIndicator?.('move', destX, destY);
        soundEngine.play('sheep');
        return;
      }
      // Friendly Farm -> gather
      if (BUILDINGS[hitBuilding.type].isFarm && hitBuilding.built && ownedUnits.some((u) => UNITS[u.type].canGather)) {
        this.callbacks.onCommand({
          type: 'gather',
          unitIds,
          farmBuildingId: hitBuilding.id,
        });
        this.callbacks.onOrderIndicator?.('gather', bcx, bcy, hitBuilding.id);
        soundEngine.play('gather');
        return;
      }
      // Friendly damaged or unfinished building -> build / repair
      if ((!hitBuilding.built || hitBuilding.hp < hitBuilding.maxHp) && ownedUnits.some((u) => UNITS[u.type].canBuild)) {
        this.callbacks.onCommand({
          type: 'repair',
          unitIds,
          buildingId: hitBuilding.id,
        });
        this.callbacks.onOrderIndicator?.('build', bcx, bcy, hitBuilding.id);
        soundEngine.play('build');
        return;
      }
      // Friendly Bazaar/Rajadhani/Bandar Dock + Trade Cart/Trade Dhow -> set trade route
      if (
        (BUILDINGS[hitBuilding.type].isMarket ||
          hitBuilding.type === 'rajadhani' ||
          BUILDINGS[hitBuilding.type].isDock) &&
        ownedUnits.some((u) => UNITS[u.type].canTrade)
      ) {
        this.callbacks.onCommand({
          type: 'trade_route',
          unitIds,
          targetBuildingId: hitBuilding.id,
        });
        this.callbacks.onOrderIndicator?.('gather', bcx, bcy, hitBuilding.id);
        soundEngine.play('coin');
        return;
      }
      // Friendly Rajadhani Town Center / Burj Watchtower with Garrison Capacity -> Garrison units inside!
      if (this.canAnySelectedUnitGarrisonIn(hitBuilding)) {
        this.callbacks.onCommand({
          type: 'garrison',
          unitIds,
          buildingId: hitBuilding.id,
        });
        this.callbacks.onOrderIndicator?.('rally', bcx, bcy, hitBuilding.id);
        soundEngine.play('click');
        return;
      }
    }

    // 3. Check resource node / Relic under cursor (ONLY when selection can legally gather/pickup it!)
    const hitRes = this.pickResourceAt(sx, sy);
    if (hitRes && this.canSelectionInteractWithResource(hitRes)) {
      if (hitRes.kind === 'relic') {
        this.callbacks.onCommand({ type: 'pickup_relic', unitIds, relicId: hitRes.id });
        this.callbacks.onOrderIndicator?.('gather', hitRes.x, hitRes.y, hitRes.id);
        soundEngine.play('bell');
        return;
      }
      this.callbacks.onCommand({ type: 'gather', unitIds, resourceId: hitRes.id });
      this.callbacks.onOrderIndicator?.('gather', hitRes.x, hitRes.y, hitRes.id);
      soundEngine.play('gather');
      return;
    }

    // 4. Default smart right-click: move formation
    this.callbacks.onCommand({
      type: 'move',
      unitIds,
      x: world.x,
      y: world.y,
    });
    this.callbacks.onOrderIndicator?.('move', world.x, world.y);
    soundEngine.play('move');
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.map) return;
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    this.cam.zoom += delta;
    clampCamera(this.cam, this.map.width, this.map.height);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    // Ignore hotkeys when typing in an input / search / chat box
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const k = e.key.toLowerCase();
    this.keysDown.add(k);

    if (k === 'escape') {
      this.buildMode = null;
      this.attackMoveMode = false;
      this.emitSelection();
      return;
    }

    if (k === 'h') {
      this.focusCitadel();
      return;
    }

    if (k === '.') {
      this.cycleIdleVillager();
      return;
    }

    if (k === 'a' && this.selectedUnitIds.size > 0 && !e.ctrlKey && !e.metaKey) {
      this.setAttackMoveMode(true);
      return;
    }

    if (k === 'q' && this.selectedUnitIds.size > 0) {
      this.triggerSelectedAbility();
      return;
    }

    if (k === 'b' && this.selectedBuildingId !== null && this.snapshot) {
      const sb = this.snapshot.buildings.find((b) => b.id === this.selectedBuildingId && b.ownerId === this.playerId);
      if (sb && sb.type === 'rajadhani' && sb.built) {
        this.callbacks.onCommand({ type: 'ring_town_bell', buildingId: sb.id });
        soundEngine.play('bell');
        return;
      }
    }

    if (k === 'u' && this.selectedBuildingId !== null && this.snapshot) {
      const sb = this.snapshot.buildings.find((b) => b.id === this.selectedBuildingId && b.ownerId === this.playerId);
      if (sb && sb.garrisonedCount > 0) {
        this.callbacks.onCommand({ type: 'ungarrison', buildingId: sb.id });
        soundEngine.play('click');
        return;
      }
    }

    if (k === 'g' && this.selectedUnitIds.size > 0) {
      this.callbacks.onCommand({
        type: 'stop',
        unitIds: Array.from(this.selectedUnitIds),
        hold: true,
      });
      return;
    }

    if (k === 'delete' || k === 'backspace') {
      if (this.selectedBuildingId !== null) {
        this.callbacks.onCommand({
          type: 'delete_entity',
          entityId: this.selectedBuildingId,
          isBuilding: true,
        });
      } else if (this.selectedUnitIds.size === 1) {
        const id = Array.from(this.selectedUnitIds)[0];
        this.callbacks.onCommand({ type: 'delete_entity', entityId: id, isBuilding: false });
      }
      return;
    }

    // Control groups 1..9
    if (k >= '1' && k <= '9') {
      const num = Number(k);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (this.selectedUnitIds.size > 0) {
          this.controlGroups.set(num, Array.from(this.selectedUnitIds));
          this.callbacks.onToast?.(`Control Group ${num} assigned (${this.selectedUnitIds.size} units).`);
        }
      } else {
        const group = this.controlGroups.get(num);
        if (group && group.length > 0 && this.snapshot) {
          const live = group.filter((id) => this.snapshot!.units.some((u) => u.id === id));
          if (live.length > 0) {
            this.selectUnits(live);
            const now = performance.now();
            if (this.lastGroupTap.num === num && now - this.lastGroupTap.time < 350) {
              const first = this.snapshot.units.find((u) => u.id === live[0]);
              if (first) {
                this.cam.worldX = first.x;
                this.cam.worldY = first.y;
              }
            }
            this.lastGroupTap = { num, time: now };
          }
        }
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private finishBoxSelect(
    box: { x0: number; y0: number; x1: number; y1: number },
    additive: boolean,
  ): void {
    if (!this.snapshot || !this.map) return;
    const minX = Math.min(box.x0, box.x1);
    const maxX = Math.max(box.x0, box.x1);
    const minY = Math.min(box.y0, box.y1);
    const maxY = Math.max(box.y0, box.y1);

    const found: UnitState[] = [];
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId) continue;
      const elev = this.getElev(u.x, u.y);
      const sp = this.toScreen(u.x, u.y, elev);
      if (sp.x >= minX && sp.x <= maxX && sp.y >= minY && sp.y <= maxY) {
        found.push(u);
      }
    }

    // Modern AoE QoL: if box contains military, prioritize military; otherwise villagers over sheep!
    const military = found.filter((u) => !UNITS[u.type].canGather && !UNITS[u.type].isHerdable);
    const workers = found.filter((u) => !UNITS[u.type].isHerdable);
    const chosen = military.length > 0 ? military : workers.length > 0 ? workers : found;

    if (!additive) this.selectedUnitIds.clear();
    for (const u of chosen) this.selectedUnitIds.add(u.id);
    if (chosen.length > 0) this.selectedBuildingId = null;
    this.emitSelection();
  }

  private finishSingleClickSelect(sx: number, sy: number, additive: boolean): void {
    if (!this.snapshot) return;

    const unit = this.pickUnitAt(sx, sy);
    if (unit && unit.ownerId === this.playerId) {
      const now = performance.now();
      // Double-click selects all visible owned units of the same type!
      if (this.lastClickUnit.id === unit.id && now - this.lastClickUnit.time < 380) {
        const sameType = this.snapshot.units.filter((u) => {
          if (u.ownerId !== this.playerId || u.type !== unit.type) return false;
          const sp = this.toScreen(u.x, u.y, this.getElev(u.x, u.y));
          return sp.x >= 0 && sp.x <= this.cam.viewWidth && sp.y >= 0 && sp.y <= this.cam.viewHeight;
        });
        this.selectUnits(sameType.map((u) => u.id));
        soundEngine.play('click');
        return;
      }
      this.lastClickUnit = { id: unit.id, time: now };

      if (!additive) this.selectedUnitIds.clear();
      if (additive && this.selectedUnitIds.has(unit.id)) {
        this.selectedUnitIds.delete(unit.id);
      } else {
        this.selectedUnitIds.add(unit.id);
      }
      this.selectedBuildingId = null;
      this.emitSelection();
      const branch = UNITS[unit.type].branch;
      soundEngine.play(
        branch === 'gajabala'
          ? 'elephant'
          : branch === 'ashvarohi' || unit.type === 'zamburak'
            ? 'horse'
            : 'select_unit',
      );
      return;
    }

    const building = this.pickBuildingAt(sx, sy);
    if (building && building.ownerId === this.playerId) {
      this.selectBuilding(building.id);
      soundEngine.play('select_building');
      return;
    }

    if (!additive) {
      this.selectedUnitIds.clear();
      this.selectedBuildingId = null;
      this.emitSelection();
    }
  }

  private pickUnitAt(sx: number, sy: number): UnitState | null {
    if (!this.snapshot) return null;
    let best: UnitState | null = null;
    let bestDist = 28 * this.cam.zoom;
    for (const u of this.snapshot.units) {
      const sp = this.toScreen(u.x, u.y, this.getElev(u.x, u.y));
      const yOff = UNITS[u.type].isHerdable || UNITS[u.type].isHuntable ? 5 : 10;
      const d = Math.hypot(sp.x - sx, sp.y - yOff * this.cam.zoom - sy);
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  private pickBuildingAt(sx: number, sy: number): BuildingState | null {
    if (!this.snapshot) return null;
    let best: BuildingState | null = null;
    let bestDist = Infinity;
    for (const b of this.snapshot.buildings) {
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.size * 0.5;
      const sp = this.toScreen(cx, cy, this.getElev(cx, cy));
      const hitR = b.size * 24 * this.cam.zoom;
      const d = Math.hypot(sp.x - sx, sp.y - 12 * this.cam.zoom - sy);
      if (d < hitR && d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  private pickResourceAt(sx: number, sy: number): ResourceNode | null {
    if (!this.snapshot) return null;
    let best: ResourceNode | null = null;
    let bestDist = 26 * this.cam.zoom;
    for (const r of this.snapshot.resources) {
      const sp = this.toScreen(r.x, r.y, this.getElev(r.x, r.y));
      const d = Math.hypot(sp.x - sx, sp.y - 8 * this.cam.zoom - sy);
      if (d < bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  private getSelectedBuildersOrNearestVillager(tileX: number, tileY: number): number[] {
    if (!this.snapshot) return [];
    const selectedVils = this.snapshot.units
      .filter(
        (u) =>
          this.selectedUnitIds.has(u.id) &&
          u.ownerId === this.playerId &&
          UNITS[u.type].canBuild,
      )
      .map((u) => u.id);
    if (selectedVils.length > 0) return selectedVils;

    // Smart QoL fallback: auto-pick nearest idle or working villager
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId || !UNITS[u.type].canBuild) continue;
      const d = Math.hypot(u.x - tileX, u.y - tileY) - (u.order.type === 'idle' ? 8 : 0);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best ? [best.id] : [];
  }

  private getElev(x: number, y: number): number {
    if (!this.map) return 1;
    const tx = Math.max(0, Math.min(this.map.width - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(this.map.height - 1, Math.floor(y)));
    return this.map.tiles[ty * this.map.width + tx]?.elevation ?? 1;
  }

  private bindEvents(): void {
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}
