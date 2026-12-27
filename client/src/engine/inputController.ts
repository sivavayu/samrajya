import {
  BUILDINGS,
  UNITS,
  type BuildingState,
  type BuildingTypeId,
  type FormationType,
  type GameCommand,
  type GameSnapshot,
  type MapGrid,
  type ResourceNode,
  type UnitState,
} from '@samrajya/shared';
import { clampCamera, screenToWorld, worldToScreen, type CameraState } from './iso';
import { soundEngine } from '../audio/soundEngine';
import { voiceEngine, type VoiceAction } from '../audio/voiceEngine';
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
  patrolMode: boolean;
  garrisonMode: boolean;
  formation: FormationType;
}

export interface InputCallbacks {
  onCommand: (cmd: GameCommand) => void;
  onSelectionChange: (sel: SelectionSnapshot) => void;
  onOrderIndicator?: (kind: OrderIndicatorKind, x: number, y: number, targetEntityId?: number) => void;
  onToast?: (msg: string) => void;
  onGridHotkey?: (key: string) => boolean;
  onToggleTechTree?: () => void;
  onToggleCodex?: () => void;
  onRequestDeleteBuilding?: (building: BuildingState) => void;
  projectToScreen?: (wx: number, wy: number, elev: number, cam: CameraState) => { x: number; y: number };
  unprojectToWorld?: (sx: number, sy: number, cam: CameraState) => { x: number; y: number };
}

/**
 * Full Age of Empires II:DE-Grade RTS Input & Camera Controller:
 * - Drag-to-build continuous Durga Stone Wall lines (with live green/red per-tile ghosts + denied SFX)
 * - Drag-box select, Shift-select, double-click select same type
 * - Smart right-click context actions (move, gather, hunt, herd, build/repair, attack, convert, garrison, relic, trade, rally)
 * - Full AoE II:DE Grid Hotkeys (Q W E R / A S D F / Z X C V) + Global Hotkeys:
 *   H (Rajadhani TC), . (Idle Kisan), , (Idle Military), Space (Last Alert), F5 (Tech Tree), F1 (Codex),
 *   Z (Patrol), A (Attack-Move), T (Garrison), B (Town Bell), G/U (Ungarrison / Hold), Ctrl+1..9 Control Groups!
 * - Arrow Keys / Middle-Drag / Edge Pan / Optional WASD Pan + smooth Mouse-Wheel zoom
 */
export class RTSInputController {
  selectedUnitIds = new Set<number>();
  selectedBuildingId: number | null = null;
  buildMode: BuildingTypeId | null = null;
  attackMoveMode = false;
  patrolMode = false;
  garrisonMode = false;
  selectedFormation: FormationType = 'line';
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  hoverWorld: { x: number; y: number } | null = null;
  hoveredUnitId: number | null = null;
  hoveredBuildingId: number | null = null;
  hoveredResourceId: number | null = null;
  mouseScreen: { x: number; y: number } | null = null;
  edgePanEnabled = true; // Smooth browser edge-of-screen auto-panning (AoE II style!)
  wasdPanEnabled = false; // Default false so full AoE II:DE Grid hotkeys (W/A/S/D) never hijack camera!

  private keysDown = new Set<string>();
  private controlGroups = new Map<number, number[]>();
  private lastGroupTap: { num: number; time: number } = { num: -1, time: 0 };
  private lastClickUnit: { id: number; time: number } = { id: -1, time: 0 };
  private idleVillagerCycleIdx = 0;
  private idleMilitaryCycleIdx = 0;
  private lastAlertPos: { x: number; y: number } | null = null;

  private isLeftDragging = false;
  private isMiddleDragging = false;
  private pointerInsideWindow = false;
  private pointerOverBlockingUi = false;
  private pointerOverHudControl = false;
  private wallDragStart: { tileX: number; tileY: number } | null = null;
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

  setLastAlertPos(x: number, y: number): void {
    this.lastAlertPos = { x, y };
  }

  setGameData(map: MapGrid, snapshot: GameSnapshot, playerId: number): void {
    this.map = map;
    this.snapshot = snapshot;
    this.playerId = playerId;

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
    this.wallDragStart = null;
    this.attackMoveMode = false;
    this.patrolMode = false;
    this.garrisonMode = false;
    this.emitSelection();
  }

  setAttackMoveMode(enabled: boolean): void {
    this.attackMoveMode = enabled;
    if (enabled) {
      this.buildMode = null;
      this.wallDragStart = null;
      this.patrolMode = false;
      this.garrisonMode = false;
    }
    this.emitSelection();
  }

  setPatrolMode(enabled: boolean): void {
    this.patrolMode = enabled;
    if (enabled) {
      this.buildMode = null;
      this.wallDragStart = null;
      this.attackMoveMode = false;
      this.garrisonMode = false;
    }
    this.emitSelection();
  }

  setGarrisonMode(enabled: boolean): void {
    this.garrisonMode = enabled;
    if (enabled) {
      this.buildMode = null;
      this.wallDragStart = null;
      this.attackMoveMode = false;
      this.patrolMode = false;
    }
    this.emitSelection();
  }

  setFormation(formation: FormationType): void {
    this.selectedFormation = formation;
    if (this.selectedUnitIds.size > 0) {
      this.callbacks.onCommand({
        type: 'set_formation',
        unitIds: Array.from(this.selectedUnitIds),
        formation,
      });
    }
    this.emitSelection();
    soundEngine.play('click');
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

  cycleIdleMilitary(): void {
    if (!this.snapshot) return;
    const idleMil = this.snapshot.units.filter((u) => {
      if (u.ownerId !== this.playerId || u.order.type !== 'idle') return false;
      const def = UNITS[u.type];
      return !def.canGather && !def.canTrade && !def.isHerdable && !def.isHuntable;
    });
    if (idleMil.length === 0) {
      this.callbacks.onToast?.('No idle military units.');
      return;
    }
    const m = idleMil[this.idleMilitaryCycleIdx % idleMil.length];
    this.idleMilitaryCycleIdx++;
    this.cam.worldX = m.x;
    this.cam.worldY = m.y;
    this.selectUnits([m.id]);
    soundEngine.play('select_unit');
  }

  jumpToLastAlert(): void {
    if (!this.lastAlertPos || !this.map) return;
    this.cam.worldX = this.lastAlertPos.x;
    this.cam.worldY = this.lastAlertPos.y;
    clampCamera(this.cam, this.map.width, this.map.height);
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

  /** Compute crisp cardinal L-shaped AoE wall tile line while dragging Durga Stone Walls! */
  getWallLinePreview(): Array<{ tileX: number; tileY: number; valid: boolean }> | null {
    if (this.buildMode !== 'wall' || !this.wallDragStart || !this.hoverWorld) return null;
    const x0 = this.wallDragStart.tileX;
    const y0 = this.wallDragStart.tileY;
    const x1 = Math.floor(this.hoverWorld.x);
    const y1 = Math.floor(this.hoverWorld.y);

    const tiles: Array<{ tileX: number; tileY: number; valid: boolean }> = [];
    const seen = new Set<string>();
    const pushTile = (tx: number, ty: number) => {
      const k = `${tx},${ty}`;
      if (seen.has(k) || tiles.length >= 48) return;
      seen.add(k);
      tiles.push({ tileX: tx, tileY: ty, valid: this.canPlaceAt('wall', tx, ty) });
    };

    const dx = x1 - x0;
    const dy = y1 - y0;
    const sx = dx >= 0 ? 1 : -1;
    const sy = dy >= 0 ? 1 : -1;

    if (Math.abs(dx) >= Math.abs(dy)) {
      for (let x = x0; x !== x1 + sx; x += sx) pushTile(x, y0);
      for (let y = y0; y !== y1 + sy; y += sy) pushTile(x1, y);
    } else {
      for (let y = y0; y !== y1 + sy; y += sy) pushTile(x0, y);
      for (let x = x0; x !== x1 + sx; x += sx) pushTile(x, y1);
    }
    return tiles;
  }

  updateCamera(dtSec: number): void {
    if (!this.map) return;
    const panSpeed = (22 / this.cam.zoom) * dtSec;
    let dxScreen = 0;
    let dyScreen = 0;

    if (this.keysDown.has('arrowup') || (this.wasdPanEnabled && this.keysDown.has('w'))) dyScreen -= 1;
    if (this.keysDown.has('arrowdown') || (this.wasdPanEnabled && this.keysDown.has('s'))) dyScreen += 1;
    if (this.keysDown.has('arrowleft') || (this.wasdPanEnabled && this.keysDown.has('a'))) dxScreen -= 1;
    if (this.keysDown.has('arrowright') || (this.wasdPanEnabled && this.keysDown.has('d'))) dxScreen += 1;

    if (this.edgePanEnabled && this.pointerInsideWindow && !this.pointerOverBlockingUi && !this.isLeftDragging && !this.isMiddleDragging && this.mousePos.x >= 0) {
      // Smooth progressive browser edge-panning: 11px outer border works everywhere; 30px soft ramp pauses over HUD buttons!
      const margin = this.pointerOverHudControl ? 11 : 30;
      const ramp = (distFromEdge: number) => {
        if (distFromEdge >= margin) return 0;
        const t = Math.max(0, Math.min(1, (margin - distFromEdge) / margin));
        return 0.35 + 0.65 * t * t;
      };
      const leftF = ramp(this.mousePos.x);
      const rightF = ramp(this.cam.viewWidth - this.mousePos.x);
      const topF = ramp(this.mousePos.y);
      const botF = ramp(this.cam.viewHeight - this.mousePos.y);
      dxScreen += rightF - leftF;
      dyScreen += botF - topF;
    }

    if (dxScreen !== 0 || dyScreen !== 0) {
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
    // Check solid natural obstacles (standing trees, gold mines, stone quarries, orchards) so ghost turns RED over obstacles!
    if (!def.isDock) {
      for (const r of this.snapshot.resources) {
        if (r.amount <= 0) continue;
        if (r.kind === 'fish_shoal' || r.kind === 'shore_fish' || r.kind === 'carcass' || r.kind === 'relic') continue;
        if (r.kind === 'teak_forest' && r.felled) continue;
        if (
          r.x >= tileX - 0.15 &&
          r.x <= tileX + def.size + 0.15 &&
          r.y >= tileY - 0.15 &&
          r.y <= tileY + def.size + 0.15
        ) {
          return false;
        }
      }
    }
    return true;
  }

  private canSelectionInteractWithResource(res: ResourceNode): boolean {
    if (!this.snapshot || this.selectedUnitIds.size === 0) return false;
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId || !this.selectedUnitIds.has(u.id)) continue;
      const def = UNITS[u.type];
      if (res.kind === 'fish_shoal') {
        if (def.isFishGatherer) return true;
      } else if (res.kind === 'shore_fish') {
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
      if (def.branch !== 'yantra') return true;
    }
    return false;
  }

  private updateContextCursor(): void {
    const next = this.computeContextCursor();
    if (this.canvas.dataset.cursor !== next) {
      this.canvas.dataset.cursor = next;
    }
  }

  private computeContextCursor(): RtsCursorKind {
    if (this.buildMode) return 'build';
    if (this.attackMoveMode || this.patrolMode) return 'attack';
    if (this.garrisonMode) return 'garrison';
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

    if (this.hoveredUnitId !== null) {
      const hu = this.snapshot.units.find((u) => u.id === this.hoveredUnitId);
      if (hu) {
        const hDef = UNITS[hu.type];
        if (hu.ownerId > 0 && !isAlly(hu.ownerId)) {
          return hasHealer && ownedUnits.every((u) => UNITS[u.type].canHeal) ? 'heal' : 'attack';
        }
        if ((hDef.isHerdable || hDef.isHuntable) && (hu.ownerId === 0 || isAlly(hu.ownerId)) && hasVillager) {
          return 'gather';
        }
        if (hu.ownerId > 0 && isAlly(hu.ownerId) && hu.hp < hu.maxHp && hasHealer) {
          return 'heal';
        }
      }
    }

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
        if (
          hb.built &&
          BUILDINGS[hb.type].dropoffFor &&
          ownedUnits.some((u) => (UNITS[u.type].canGather || UNITS[u.type].isFishGatherer) && u.carryAmount > 0.1)
        ) {
          return 'gather';
        }
        if (this.garrisonMode && this.canAnySelectedUnitGarrisonIn(hb)) {
          return 'garrison';
        }
      }
    }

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
      patrolMode: this.patrolMode,
      garrisonMode: this.garrisonMode,
      formation: this.selectedFormation,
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

      // Build placement click OR Drag-to-Build continuous Durga Wall line!
      if (this.buildMode) {
        const tileX = Math.floor(world.x);
        const tileY = Math.floor(world.y);
        if (this.buildMode === 'wall') {
          this.wallDragStart = { tileX, tileY };
          return;
        }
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
          this.speakForUnitIds(builders, 'build');
          if (!e.shiftKey) {
            this.buildMode = null;
            this.emitSelection();
          }
        } else {
          soundEngine.play('denied');
          this.callbacks.onToast?.('Cannot build here — blocked by obstacle or terrain.');
        }
        return;
      }

      // Garrison-mode click (Hotkey T + Click friendly Rajadhani / Castle / Burj!)
      if (this.garrisonMode && this.selectedUnitIds.size > 0) {
        const hb = this.pickBuildingAt(sx, sy);
        if (hb && this.canAnySelectedUnitGarrisonIn(hb)) {
          this.callbacks.onCommand({
            type: 'garrison',
            unitIds: Array.from(this.selectedUnitIds),
            buildingId: hb.id,
          });
          this.callbacks.onOrderIndicator?.('rally', hb.tileX + hb.size * 0.5, hb.tileY + hb.size * 0.5, hb.id);
          soundEngine.play('click');
          this.speakForUnitIds(Array.from(this.selectedUnitIds), 'garrison');
          this.garrisonMode = false;
          this.emitSelection();
        } else {
          soundEngine.play('denied');
          this.callbacks.onToast?.('Click a friendly Rajadhani, Castle, or Burj Watchtower with open capacity.');
        }
        return;
      }

      // Patrol click (AoE II:DE Hotkey Z + Click!)
      if (this.patrolMode && this.selectedUnitIds.size > 0) {
        this.callbacks.onCommand({
          type: 'patrol',
          unitIds: Array.from(this.selectedUnitIds),
          x: world.x,
          y: world.y,
          formation: this.selectedFormation,
        });
        this.callbacks.onOrderIndicator?.('attack_move', world.x, world.y);
        this.patrolMode = false;
        this.emitSelection();
        soundEngine.play('move');
        this.speakForUnitIds(Array.from(this.selectedUnitIds), 'patrol');
        return;
      }

      // Attack-Move click (Hotkey A + Click)
      if (this.attackMoveMode && this.selectedUnitIds.size > 0) {
        this.callbacks.onCommand({
          type: 'move',
          unitIds: Array.from(this.selectedUnitIds),
          x: world.x,
          y: world.y,
          attackMove: true,
          formation: this.selectedFormation,
        });
        this.callbacks.onOrderIndicator?.('attack_move', world.x, world.y);
        this.attackMoveMode = false;
        this.emitSelection();
        soundEngine.play('click');
        this.speakForUnitIds(Array.from(this.selectedUnitIds), 'attack');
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
    this.pointerInsideWindow = true;
    const el = e.target as HTMLElement | null;
    this.pointerOverBlockingUi = Boolean(el?.closest?.('.modal-backdrop, .confirm-modal'));
    this.pointerOverHudControl = Boolean(
      el?.closest?.('.hud-btn, .cmd-btn, .build-btn, .mini-btn, .minimap-panel, .bottom-hud, .top-hud, .quest-tracker, .campaign-dispatch'),
    );
    this.mousePos = { x: sx, y: sy };
    this.mouseScreen = { x: sx, y: sy };
    this.hoverWorld = this.toWorld(sx, sy);

    if (!this.isLeftDragging && !this.isMiddleDragging && !this.wallDragStart) {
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

    // Complete continuous Drag-to-Build Durga Stone Wall line!
    if (e.button === 0 && this.wallDragStart && this.buildMode === 'wall') {
      const preview = this.getWallLinePreview() ?? [];
      const validTiles = preview.filter((t) => t.valid).map(({ tileX, tileY }) => ({ tileX, tileY }));
      this.wallDragStart = null;
      if (validTiles.length > 0) {
        const builders = this.getSelectedBuildersOrNearestVillager(validTiles[0].tileX, validTiles[0].tileY);
        this.callbacks.onCommand({
          type: 'build_wall_line',
          unitIds: builders,
          buildingType: 'wall',
          tiles: validTiles,
        });
        this.callbacks.onOrderIndicator?.('build', validTiles[0].tileX + 0.5, validTiles[0].tileY + 0.5);
        soundEngine.play('build');
        this.speakForUnitIds(builders, 'build');
        if (!e.shiftKey) {
          this.buildMode = null;
          this.emitSelection();
        }
      } else {
        soundEngine.play('denied');
        this.callbacks.onToast?.('Cannot build wall there — path blocked.');
      }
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
    if (this.buildMode || this.attackMoveMode || this.patrolMode || this.garrisonMode) {
      this.buildMode = null;
      this.wallDragStart = null;
      this.attackMoveMode = false;
      this.patrolMode = false;
      this.garrisonMode = false;
      this.emitSelection();
      return;
    }
    if (!this.snapshot || !this.map) return;

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = this.toWorld(sx, sy);

    // Selected building -> set rally point!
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

    // 1. Unit under cursor
    const hitUnit = this.pickUnitAt(sx, sy);
    if (hitUnit) {
      const hitDef = UNITS[hitUnit.type];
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
        this.speakForUnitIds(unitIds, 'hunt');
        return;
      }
      if (hitDef.isHerdable && hitUnit.ownerId === 0) {
        this.callbacks.onCommand({
          type: 'move',
          unitIds,
          x: hitUnit.x,
          y: hitUnit.y,
          formation: this.selectedFormation,
        });
        this.callbacks.onOrderIndicator?.('move', hitUnit.x, hitUnit.y, hitUnit.id);
        soundEngine.play('sheep');
        this.speakForUnitIds(unitIds, 'move');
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
        const allMonks = ownedUnits.every((u) => UNITS[u.type].canHeal);
        soundEngine.play(allMonks ? 'bell' : 'sword');
        this.speakForUnitIds(unitIds, allMonks ? 'convert' : 'attack');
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
        this.speakForUnitIds(unitIds, 'heal');
        return;
      }
    }

    // 2. Building under cursor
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
        this.speakForUnitIds(unitIds, 'attack');
        return;
      }
      if (ownedUnits.every((u) => UNITS[u.type].isHerdable)) {
        const destX = bcx + hitBuilding.size * 0.45 + 0.65;
        const destY = bcy + hitBuilding.size * 0.45 + 0.65;
        this.callbacks.onCommand({ type: 'move', unitIds, x: destX, y: destY });
        this.callbacks.onOrderIndicator?.('move', destX, destY);
        soundEngine.play('sheep');
        return;
      }
      if (BUILDINGS[hitBuilding.type].isFarm && hitBuilding.built && ownedUnits.some((u) => UNITS[u.type].canGather)) {
        this.callbacks.onCommand({ type: 'gather', unitIds, farmBuildingId: hitBuilding.id });
        this.callbacks.onOrderIndicator?.('gather', bcx, bcy, hitBuilding.id);
        soundEngine.play('gather');
        this.speakForUnitIds(unitIds, 'farm');
        return;
      }
      if ((!hitBuilding.built || hitBuilding.hp < hitBuilding.maxHp) && ownedUnits.some((u) => UNITS[u.type].canBuild)) {
        this.callbacks.onCommand({ type: 'repair', unitIds, buildingId: hitBuilding.id });
        this.callbacks.onOrderIndicator?.('build', bcx, bcy, hitBuilding.id);
        soundEngine.play('build');
        this.speakForUnitIds(unitIds, hitBuilding.built ? 'repair' : 'build');
        return;
      }
      if (
        (BUILDINGS[hitBuilding.type].isMarket ||
          hitBuilding.type === 'rajadhani' ||
          BUILDINGS[hitBuilding.type].isDock) &&
        ownedUnits.some((u) => UNITS[u.type].canTrade)
      ) {
        this.callbacks.onCommand({ type: 'trade_route', unitIds, targetBuildingId: hitBuilding.id });
        this.callbacks.onOrderIndicator?.('gather', bcx, bcy, hitBuilding.id);
        soundEngine.play('coin');
        this.speakForUnitIds(unitIds, 'move');
        return;
      }
      // Shift + Right-Click garrisons walking land units inside friendly Rajadhani / Castle / Burj!
      if (e.shiftKey && this.canAnySelectedUnitGarrisonIn(hitBuilding)) {
        this.callbacks.onCommand({ type: 'garrison', unitIds, buildingId: hitBuilding.id });
        this.callbacks.onOrderIndicator?.('rally', bcx, bcy, hitBuilding.id);
        soundEngine.play('click');
        this.speakForUnitIds(unitIds, 'garrison');
        return;
      }
      // Normal Right-Click on any friendly drop-off building (Rajadhani, Dhanagar, Baoli, Karkhana, Bandar) deposits carried resources!
      if (
        hitBuilding.built &&
        BUILDINGS[hitBuilding.type].dropoffFor &&
        BUILDINGS[hitBuilding.type].dropoffFor!.length > 0 &&
        ownedUnits.some((u) => UNITS[u.type].canGather || UNITS[u.type].isFishGatherer)
      ) {
        this.callbacks.onCommand({ type: 'dropoff', unitIds, buildingId: hitBuilding.id });
        this.callbacks.onOrderIndicator?.('gather', bcx, bcy, hitBuilding.id);
        soundEngine.play('gather');
        this.speakForUnitIds(unitIds, 'move');
        return;
      }
    }

    // 3. Resource node / Relic under cursor
    const hitRes = this.pickResourceAt(sx, sy);
    if (hitRes && this.canSelectionInteractWithResource(hitRes)) {
      if (hitRes.kind === 'relic') {
        this.callbacks.onCommand({ type: 'pickup_relic', unitIds, relicId: hitRes.id });
        this.callbacks.onOrderIndicator?.('gather', hitRes.x, hitRes.y, hitRes.id);
        soundEngine.play('bell');
        this.speakForUnitIds(unitIds, 'relic');
        return;
      }
      this.callbacks.onCommand({ type: 'gather', unitIds, resourceId: hitRes.id });
      this.callbacks.onOrderIndicator?.('gather', hitRes.x, hitRes.y, hitRes.id);
      soundEngine.play('gather');
      const vAction: VoiceAction =
        hitRes.kind === 'teak_forest'
          ? 'chop'
          : hitRes.kind === 'gold_mine' || hitRes.kind === 'stone_quarry'
            ? 'mine'
            : hitRes.kind === 'fish_shoal' || hitRes.kind === 'shore_fish'
              ? 'fish'
              : hitRes.kind === 'carcass'
                ? 'hunt'
                : 'farm';
      this.speakForUnitIds(unitIds, vAction);
      return;
    }

    // 4. Default smart right-click: move in active military formation!
    this.callbacks.onCommand({
      type: 'move',
      unitIds,
      x: world.x,
      y: world.y,
      formation: this.selectedFormation,
    });
    this.callbacks.onOrderIndicator?.('move', world.x, world.y);
    soundEngine.play('move');
    this.speakForUnitIds(unitIds, 'move');
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.map) return;
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    this.cam.zoom += delta;
    clampCamera(this.cam, this.map.width, this.map.height);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const k = e.key.toLowerCase();
    this.keysDown.add(k);

    if (k === 'escape') {
      this.buildMode = null;
      this.wallDragStart = null;
      this.attackMoveMode = false;
      this.patrolMode = false;
      this.garrisonMode = false;
      this.emitSelection();
      return;
    }

    if (k === 'f5') {
      e.preventDefault();
      this.callbacks.onToggleTechTree?.();
      return;
    }
    if (k === 'f1') {
      e.preventDefault();
      this.callbacks.onToggleCodex?.();
      return;
    }
    if (k === ' ' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.jumpToLastAlert();
      return;
    }
    if (k === 'h' && !e.ctrlKey && !e.metaKey) {
      this.focusCitadel();
      return;
    }
    if (k === '.') {
      this.cycleIdleVillager();
      return;
    }
    if (k === ',') {
      this.cycleIdleMilitary();
      return;
    }

    // Delete selected entity (protect Rajadhani Citadel & Mahavastu Wonder with confirmation!)
    if (k === 'delete' || k === 'backspace') {
      if (this.selectedBuildingId !== null && this.snapshot) {
        const sb = this.snapshot.buildings.find(
          (b) => b.id === this.selectedBuildingId && b.ownerId === this.playerId,
        );
        if (sb && (sb.type === 'rajadhani' || sb.type === 'wonder')) {
          soundEngine.play('denied');
          if (this.callbacks.onRequestDeleteBuilding) {
            this.callbacks.onRequestDeleteBuilding(sb);
          } else {
            this.callbacks.onToast?.('Rajadhani Citadel cannot be deleted without confirmation.');
          }
          return;
        }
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
      return;
    }

    // Route AoE II:DE Grid & Contextual Command Deck hotkeys (Q W E R / A S D F / Z X C V / T / B / G / U)!
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (this.callbacks.onGridHotkey?.(k)) {
        return;
      }
    }

    // Direct Building Garrison/Bell fallbacks when Rajadhani or Burj is selected
    if (this.selectedBuildingId !== null && this.snapshot) {
      const sb = this.snapshot.buildings.find((b) => b.id === this.selectedBuildingId && b.ownerId === this.playerId);
      if (sb) {
        if (k === 'b' && sb.type === 'rajadhani' && sb.built) {
          this.callbacks.onCommand({ type: 'ring_town_bell', buildingId: sb.id });
          soundEngine.play('bell');
          return;
        }
        if ((k === 'u' || k === 'g') && sb.garrisonedCount > 0) {
          this.callbacks.onCommand({ type: 'ungarrison', buildingId: sb.id });
          soundEngine.play('click');
          return;
        }
      }
    }

    // Direct Military/Unit fallbacks (AoE II:DE defaults: A Attack-Move, Z Patrol, T Garrison, F Hold, S Stop, Q Ability!)
    if (this.selectedUnitIds.size > 0 && !e.ctrlKey && !e.metaKey) {
      if (k === 'a') {
        this.setAttackMoveMode(true);
        return;
      }
      if (k === 'z') {
        this.setPatrolMode(true);
        return;
      }
      if (k === 't') {
        this.setGarrisonMode(true);
        return;
      }
      if (k === 'q') {
        this.triggerSelectedAbility();
        return;
      }
      if (k === 'f' || k === 'g') {
        const ids = Array.from(this.selectedUnitIds);
        this.callbacks.onCommand({
          type: 'stop',
          unitIds: ids,
          hold: true,
        });
        this.speakForUnitIds(ids, 'hold');
        return;
      }
      if (k === 's' && !this.wasdPanEnabled) {
        this.callbacks.onCommand({
          type: 'stop',
          unitIds: Array.from(this.selectedUnitIds),
          hold: false,
        });
        return;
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

    const military = found.filter((u) => !UNITS[u.type].canGather && !UNITS[u.type].isHerdable);
    const workers = found.filter((u) => !UNITS[u.type].isHerdable);
    const chosen = military.length > 0 ? military : workers.length > 0 ? workers : found;

    if (!additive) this.selectedUnitIds.clear();
    for (const u of chosen) this.selectedUnitIds.add(u.id);
    if (chosen.length > 0) {
      this.selectedBuildingId = null;
      this.speakForUnitIds(chosen.map((u) => u.id), 'select');
    }
    this.emitSelection();
  }

  private finishSingleClickSelect(sx: number, sy: number, additive: boolean): void {
    if (!this.snapshot) return;

    const unit = this.pickUnitAt(sx, sy);
    if (unit && unit.ownerId === this.playerId) {
      const now = performance.now();
      if (this.lastClickUnit.id === unit.id && now - this.lastClickUnit.time < 380) {
        const sameType = this.snapshot.units.filter((u) => {
          if (u.ownerId !== this.playerId || u.type !== unit.type) return false;
          const sp = this.toScreen(u.x, u.y, this.getElev(u.x, u.y));
          return sp.x >= 0 && sp.x <= this.cam.viewWidth && sp.y >= 0 && sp.y <= this.cam.viewHeight;
        });
        this.selectUnits(sameType.map((u) => u.id));
        soundEngine.play('click');
        this.speakForUnitIds([unit.id], 'select');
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
      this.speakForUnitIds([unit.id], 'select');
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

  private speakForUnitIds(unitIds: number[], action: VoiceAction): void {
    if (!this.snapshot || unitIds.length === 0) return;
    const owner = this.snapshot.players.find((p) => p.id === this.playerId);
    const idSet = new Set(unitIds);
    // Pick lead speaker: prefer hero / military unit when commanding mixed armies, or first matching unit
    let lead: UnitState | null = null;
    for (const u of this.snapshot.units) {
      if (u.ownerId !== this.playerId || !idSet.has(u.id)) continue;
      if (!lead || u.isHero || (!UNITS[u.type].canGather && UNITS[lead.type].canGather)) {
        lead = u;
        if (u.isHero) break;
      }
    }
    if (lead) {
      voiceEngine.speak(lead.type, action, owner?.civ, lead.gender);
    }
  }

  private onMouseLeaveDoc = () => {
    this.pointerInsideWindow = false;
  };

  private onWindowBlur = () => {
    this.pointerInsideWindow = false;
    this.keysDown.clear();
  };

  private bindEvents(): void {
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mouseleave', this.onMouseLeaveDoc);
    window.addEventListener('blur', this.onWindowBlur);
  }

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mouseleave', this.onMouseLeaveDoc);
    window.removeEventListener('blur', this.onWindowBlur);
  }
}
