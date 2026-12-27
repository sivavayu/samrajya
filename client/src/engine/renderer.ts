import {
  BUILDINGS,
  UNITS,
  type BuildingState,
  type BuildingTypeId,
  type FogSnapshot,
  type GameSnapshot,
  type MapGrid,
  type PlayerState,
  type ResourceNode,
  type UnitState,
} from '@samrajya/shared';
import { BuildingArtEngine } from './buildingArt';
import { soundEngine } from '../audio/soundEngine';
import { TILE_H, TILE_W, worldToScreen, type CameraState } from './iso';
import { drawRichResource } from './resourceArt';
import { TerrainRenderer } from './terrainRenderer';
import { drawArticulatedUnit, type UnitVisualTracker } from './unitAnimator';
import { VfxSystem, type OrderIndicatorKind } from './vfxSystem';

export interface RenderOverlayState {
  selectedUnitIds: Set<number>;
  selectedBuildingId: number | null;
  hoveredUnitId: number | null;
  hoveredBuildingId: number | null;
  hoveredResourceId: number | null;
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null;
  buildPlacement: {
    buildingType: BuildingTypeId;
    tileX: number;
    tileY: number;
    valid: boolean;
  } | null;
  attackMoveMode: boolean;
  hoverWorld: { x: number; y: number } | null;
  mouseScreen: { x: number; y: number } | null;
}

export class IsoRenderer {
  private terrain = new TerrainRenderer();
  private buildingArt = new BuildingArtEngine();
  private vfx = new VfxSystem();
  private trackers = new Map<number, UnitVisualTracker>();
  private seenEffects = new Set<number>();
  private lastFog: FogSnapshot | null = null;
  private animTime = 0;
  private shakeIntensity = 0;

  pushOrderIndicator(kind: OrderIndicatorKind, x: number, y: number, targetEntityId?: number): void {
    this.vfx.addOrderIndicator(kind, x, y, this.animTime, targetEntityId);
  }

  render(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    viewerPlayerId: number,
    cam: CameraState,
    overlay: RenderOverlayState,
    dtSec: number,
  ): void {
    this.animTime += dtSec;
    if (snapshot.fog) {
      this.lastFog = snapshot.fog;
    }

    // Smooth camera micro-shake decay (triggered by cannons & elephant stampedes!)
    if (this.shakeIntensity > 0.05) {
      cam.shakeX = (Math.random() - 0.5) * this.shakeIntensity * 2;
      cam.shakeY = (Math.random() - 0.5) * this.shakeIntensity * 2;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dtSec * 18);
    } else {
      cam.shakeX = 0;
      cam.shakeY = 0;
    }

    const playersById = new Map<number, PlayerState>();
    for (const p of snapshot.players) playersById.set(p.id, p);

    // Trigger particle bursts once for newly arrived simulation effects
    for (const fx of snapshot.effects) {
      if (this.seenEffects.has(fx.id)) continue;
      this.seenEffects.add(fx.id);
      if (fx.kind === 'slash') {
        this.vfx.emitCombatSparks(fx.x, fx.y, 9);
        this.vfx.emitSkirmishHit(fx.x, fx.y, 0.85);
        if (Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY) < 18) {
          const pan = Math.max(-0.85, Math.min(0.85, (fx.x - cam.worldX - (fx.y - cam.worldY)) * 0.06));
          soundEngine.play('sword', pan);
        }
      } else if (fx.kind === 'unit_death') {
        const uType = (fx.label ?? '').split('|')[0] as keyof typeof UNITS;
        const uDef = UNITS[uType];
        const isShip = uDef?.domain === 'water';
        const isElephant = uDef?.branch === 'gajabala';
        const isSiege = uDef?.branch === 'yantra';
        if (isShip) {
          this.vfx.emitGunpowderSmoke(fx.x, fx.y, true);
          this.vfx.emitDebrisSplinters(fx.x, fx.y, '#8c5628', 12);
          this.vfx.emitWaterSpray(fx.x, fx.y, 10);
          this.terrain.waterPhysics.injectImpulse(fx.x, fx.y, 0.85, 1.8);
        } else if (isElephant) {
          const eTile = this.getTerrainAt(map, fx.x, fx.y);
          this.vfx.emitDustPuff(fx.x, fx.y, 1.9, eTile);
          this.vfx.emitDustPuff(fx.x + 0.3, fx.y - 0.2, 1.5, eTile);
          this.vfx.emitDebrisSplinters(fx.x, fx.y, fx.color, 10);
          if (Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY) < 22) {
            this.shakeIntensity = Math.max(this.shakeIntensity, 4.8);
          }
        } else if (isSiege) {
          this.vfx.emitGunpowderSmoke(fx.x, fx.y, true);
          this.vfx.emitDebrisSplinters(fx.x, fx.y, '#7a4b22', 11);
        } else {
          this.vfx.emitSkirmishHit(fx.x, fx.y, 1.3);
          this.vfx.emitDustPuff(fx.x, fx.y, 0.9, this.getTerrainAt(map, fx.x, fx.y));
        }
      } else if (fx.kind === 'muzzle_flash') {
        this.vfx.emitGunpowderSmoke(fx.x, fx.y, fx.radius > 0.8);
        if (fx.radius > 0.8 && Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY) < 22) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 4.2);
        }
      } else if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
        this.vfx.emitGunpowderSmoke(fx.x, fx.y, true);
        this.vfx.emitCombatSparks(fx.x, fx.y, 14);
        this.vfx.emitDebrisSplinters(fx.x, fx.y, '#5a3d24', 7);
        this.terrain.waterPhysics.injectImpulse(fx.x, fx.y, 0.72, 1.45);
        if (Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY) < 24) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 5.5);
        }
      } else if (fx.kind === 'water_splash') {
        this.terrain.waterPhysics.injectImpulse(fx.x, fx.y, 0.45, 1.1);
      } else if (fx.kind === 'trample_wave') {
        const tTerr = this.getTerrainAt(map, fx.x, fx.y);
        for (let i = 0; i < 4; i++) this.vfx.emitDustPuff(fx.x, fx.y, 1.3, tTerr);
        if (Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY) < 20) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 3.0);
        }
      }
    }
    if (this.seenEffects.size > 600) {
      this.seenEffects.clear();
      for (const fx of snapshot.effects) this.seenEffects.add(fx.id);
    }

    // Track gathered resource IDs & attack target IDs for active visual highlights
    const activelyGatheredResources = new Set<number>();
    const selectedAttackTargets = new Set<number>();
    const baolis = snapshot.buildings.filter((b) => b.built && b.type === 'baoli');

    // Update smooth 60 FPS unit position interpolation + stride cycles + dust/gather particle emissions
    const activeUnitIds = new Set<number>();
    const lerpFactor = Math.min(1, dtSec * 15);

    for (const u of snapshot.units) {
      activeUnitIds.add(u.id);
      if (u.animState === 'gather' && u.order.targetId) {
        activelyGatheredResources.add(u.order.targetId);
      }
      if (
        overlay.selectedUnitIds.has(u.id) &&
        (u.order.type === 'attack_unit' || u.order.type === 'attack_building') &&
        u.order.targetId
      ) {
        selectedAttackTargets.add(u.order.targetId);
      }

      let tr = this.trackers.get(u.id);
      if (!tr || Math.hypot(u.x - tr.x, u.y - tr.y) > 4.5) {
        tr = {
          x: u.x,
          y: u.y,
          displayFacing: u.facing,
          walkCycle: u.id * 1.1,
          lastSparkAt: 0,
          lastDustAt: 0,
        };
        this.trackers.set(u.id, tr);
      } else {
        const prevX = tr.x;
        const prevY = tr.y;
        tr.x += (u.x - tr.x) * lerpFactor;
        tr.y += (u.y - tr.y) * lerpFactor;

        // Smooth shortest-arc angular turn slerp so horses, elephants & warriors curve organically!
        let angDiff = ((u.facing - tr.displayFacing + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        tr.displayFacing += angDiff * Math.min(1, dtSec * 12);

        const moved = Math.hypot(tr.x - prevX, tr.y - prevY);
        const def = UNITS[u.type];
        // Biomechanical stride cadence scaled cleanly per creature type!
        const strideScale =
          def.branch === 'gajabala'
            ? 3.8
            : def.branch === 'ashvarohi' || u.type === 'zamburak'
              ? 4.6
              : u.type === 'sheep' || u.type === 'deer'
                ? 5.8
                : 6.2;
        tr.walkCycle += moved * strideScale;

        // Emit biome-aware volumetric hoof dust wisps / shallow-ford water splashes / ship bow spray!
        if (moved > 0.014) {
          const dirX = Math.cos(tr.displayFacing);
          const dirY = Math.sin(tr.displayFacing);
          const localTerr = this.getTerrainAt(map, tr.x, tr.y);
          if (def.domain === 'water') {
            if (this.animTime - tr.lastDustAt > 0.24) {
              tr.lastDustAt = this.animTime;
              this.vfx.emitWaterSpray(tr.x - dirX * 0.4, tr.y - dirY * 0.4, 2);
            }
          } else if (def.branch === 'ashvarohi' || def.branch === 'gajabala' || u.type === 'zamburak') {
            if (this.animTime - tr.lastDustAt > (def.branch === 'gajabala' ? 0.28 : 0.19)) {
              tr.lastDustAt = this.animTime;
              this.vfx.emitDustPuff(
                tr.x,
                tr.y,
                def.branch === 'gajabala' ? 1.35 : 0.9,
                localTerr,
                dirX,
                dirY,
              );
            }
          } else if (moved > 0.032 && !def.isHerdable && this.animTime - tr.lastDustAt > 0.42) {
            tr.lastDustAt = this.animTime;
            this.vfx.emitDustPuff(tr.x, tr.y, 0.55, localTerr, dirX, dirY);
          }
        }

        // Emit flying wood chips / gold sparks / stone chips / hammer dust + positional gathering foley!
        if (
          (u.animState === 'gather' || u.animState === 'build') &&
          this.animTime - tr.lastSparkAt > 0.55
        ) {
          tr.lastSparkAt = this.animTime;
          const fxX = tr.x + Math.cos(u.facing) * 0.45;
          const fxY = tr.y + Math.sin(u.facing) * 0.45;
          this.vfx.emitGatherParticles(fxX, fxY, u.gatherKind ?? 'teak_forest');
          if (Math.hypot(tr.x - cam.worldX, tr.y - cam.worldY) < 14) {
            const pan = Math.max(-0.8, Math.min(0.8, (tr.x - cam.worldX - (tr.y - cam.worldY)) * 0.06));
            if (u.animState === 'build') soundEngine.play('build', pan);
            else if (u.gatherKind === 'gold_mine' || u.gatherKind === 'stone_quarry') soundEngine.play('mine', pan);
            else if (u.gatherKind === 'teak_forest') soundEngine.play('chop', pan);
          }
        }
      }
    }
    for (const id of this.trackers.keys()) {
      if (!activeUnitIds.has(id)) this.trackers.delete(id);
    }

    // Update particles & soaring birds
    this.vfx.update(dtSec, this.animTime, map);

    // === BEGIN FRAME COMPOSITING ===
    ctx.fillStyle = '#0f0c09';
    ctx.fillRect(0, 0, cam.viewWidth, cam.viewHeight);

    // 1. Pre-baked Photorealistic Terrain Chunks + Real-Time Physics Water (WebGL2 + 2D Shallow-Water PDE)!
    this.terrain.drawTerrain(
      ctx,
      map,
      snapshot.buildings,
      cam,
      this.animTime,
      dtSec,
      snapshot.units,
      snapshot.resources,
    );

    // 2. Ground Layer: Baoli Irrigation Auras, Khet Farms, Rally Flags, Selected Order Lines
    this.drawGroundLayer(ctx, map, snapshot, playersById, viewerPlayerId, cam, overlay, baolis);

    // 3. Zero-Latency Right-Click Order Indicators!
    this.vfx.drawOrderIndicators(ctx, map, cam, this.animTime);

    // 4. Depth-Sorted 2.5D World Entities (Resources, Buildings, Articulated Units)
    type DrawItem = { depth: number; draw: () => void };
    const items: DrawItem[] = [];

    for (const r of snapshot.resources) {
      const elev = r.kind === 'fish_shoal' || r.kind === 'shore_fish' ? 1 : this.getElev(map, r.x, r.y);
      const sp = worldToScreen(r.x, r.y, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 110)) continue;
      const isHovered = overlay.hoveredResourceId === r.id;
      const isGathered = activelyGatheredResources.has(r.id);
      items.push({
        depth: r.kind === 'fish_shoal' || r.kind === 'shore_fish' ? r.x + r.y - 0.5 : r.x + r.y,
        draw: () =>
          drawRichResource(
            ctx,
            r,
            map.preset,
            sp.x,
            sp.y,
            cam.zoom,
            this.animTime,
            isHovered,
            isGathered,
            snapshot.timeSec,
          ),
      });
    }

    for (const b of snapshot.buildings) {
      if (BUILDINGS[b.type].isFarm) continue;
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.size * 0.5;
      const elev = b.type === 'bandar' ? 1 : this.getElev(map, cx, cy);
      const sp = worldToScreen(cx, cy, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 220)) continue;
      const owner = playersById.get(b.ownerId);
      const selected = overlay.selectedBuildingId === b.id;
      const hovered = overlay.hoveredBuildingId === b.id || selectedAttackTargets.has(b.id);
      items.push({
        depth: cx + cy + b.size * 0.36,
        draw: () =>
          this.buildingArt.drawBuilding(
            ctx,
            b,
            owner,
            sp.x,
            sp.y,
            cam.zoom,
            this.animTime,
            selected,
            hovered,
            snapshot.timeSec,
          ),
      });
    }

    for (const u of snapshot.units) {
      const tr = this.trackers.get(u.id);
      const ux = tr ? tr.x : u.x;
      const uy = tr ? tr.y : u.y;
      const elev = UNITS[u.type].domain === 'water' ? 1 : this.getElev(map, ux, uy);
      const sp = worldToScreen(ux, uy, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 95)) continue;
      const owner = playersById.get(u.ownerId);
      const selected = overlay.selectedUnitIds.has(u.id);
      const hovered = overlay.hoveredUnitId === u.id;
      const atkHighlight = selectedAttackTargets.has(u.id);
      items.push({
        depth: ux + uy + 0.12,
        draw: () =>
          drawArticulatedUnit(
            ctx,
            u,
            owner,
            sp.x,
            sp.y,
            cam.zoom,
            this.animTime,
            snapshot.timeSec,
            tr?.walkCycle ?? 0,
            selected,
            hovered,
            atkHighlight,
            tr?.displayFacing ?? u.facing,
          ),
      });
    }

    items.sort((a, b) => a.depth - b.depth);
    for (let i = 0; i < items.length; i++) {
      items[i].draw();
    }

    // 5. Projectiles (Arrows, Spinning Chakrams, Screaming Baan War Rockets, Cannonballs)
    this.drawProjectiles(ctx, map, snapshot, cam);

    // 6. Combat & Economy Visual Effects (Drop-off numbers, Trample Shockwaves, Explosions, Falling Units)
    this.drawSimEffects(ctx, map, snapshot, cam);

    // 7. Dynamic Particles & High-Soaring Ambient Birds
    this.vfx.drawParticlesAndAtmosphere(ctx, map, cam);

    // 8. Fluid Temporally-Dissolving Mist 3-State Fog of War Overlay
    this.terrain.drawFogOverlay(ctx, map, this.lastFog, cam, dtSec);

    // 8b. Post-entity crisp Citadel & Objective labels (never occluded behind neighboring buildings!)
    this.drawPostEntityLabels(ctx, map, snapshot, cam, overlay);

    // 9. Building Placement Preview Ghost
    if (overlay.buildPlacement) {
      this.drawBuildGhost(ctx, map, overlay.buildPlacement, cam);
    }

    // 10. Subtle Warm Atmospheric Vignette
    this.drawAtmosphericVignette(ctx, cam);

    // 11. World Hover Context Tooltip (Resource amount, Irrigated Farm bonus, Enemy info)
    this.drawHoverTooltip(ctx, snapshot, playersById, viewerPlayerId, overlay, baolis);

    // 12. Selection Drag-Box
    if (overlay.dragBox) {
      const { x0, y0, x1, y1 } = overlay.dragBox;
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      ctx.save();
      ctx.fillStyle = 'rgba(242, 201, 76, 0.15)';
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.6;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }

  private drawGroundLayer(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    playersById: Map<number, PlayerState>,
    viewerPlayerId: number,
    cam: CameraState,
    overlay: RenderOverlayState,
    baolis: BuildingState[],
  ): void {
    const z = cam.zoom;

    // Baoli / Eri irrigation rings + Rich Khet Farms + Rally Flags
    for (const b of snapshot.buildings) {
      const def = BUILDINGS[b.type];
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.size * 0.5;
      const elev = this.getElev(map, cx, cy);
      const sp = worldToScreen(cx, cy, elev, cam);

      if (b.type === 'baoli' && b.built && b.ownerId === viewerPlayerId) {
        const owner = playersById.get(b.ownerId);
        const auraR = owner?.techs.includes('eri_hydraulics') ? 9.5 : 7.5;
        const rx = auraR * TILE_W * 0.5 * z;
        const ry = auraR * TILE_H * 0.5 * z;
        const selected = overlay.selectedBuildingId === b.id;
        ctx.save();
        ctx.strokeStyle = selected ? 'rgba(78, 224, 224, 0.82)' : 'rgba(78, 224, 224, 0.26)';
        ctx.fillStyle = selected ? 'rgba(78, 224, 224, 0.08)' : 'rgba(78, 224, 224, 0.02)';
        ctx.lineWidth = selected ? 2.2 : 1.1;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (def.isFarm) {
        if (!this.inViewport(sp.x, sp.y, cam, 140)) continue;
        const owner = playersById.get(b.ownerId);
        const auraR = owner?.techs.includes('eri_hydraulics') ? 9.5 : 7.5;
        const isIrrigated = baolis.some(
          (bl) =>
            bl.ownerId === b.ownerId &&
            Math.hypot(bl.tileX + bl.size * 0.5 - cx, bl.tileY + bl.size * 0.5 - cy) <= auraR,
        );
        this.buildingArt.drawBuilding(
          ctx,
          b,
          owner,
          sp.x,
          sp.y,
          z,
          this.animTime,
          overlay.selectedBuildingId === b.id,
          overlay.hoveredBuildingId === b.id,
          snapshot.timeSec,
          isIrrigated,
        );
      }

      if (overlay.selectedBuildingId === b.id && b.ownerId === viewerPlayerId && def.trains) {
        const re = this.getElev(map, b.rallyX, b.rallyY);
        const rp = worldToScreen(b.rallyX, b.rallyY, re, cam);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 217, 102, 0.72)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(rp.x, rp.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#fff0c4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rp.x, rp.y);
        ctx.lineTo(rp.x, rp.y - 20 * z);
        ctx.stroke();
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.moveTo(rp.x, rp.y - 20 * z);
        ctx.lineTo(rp.x + 14 * z, rp.y - 16 * z);
        ctx.lineTo(rp.x, rp.y - 11 * z);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Subtle Active Order Lines for Selected Units (Move / Gather / Attack tethers!)
    if (overlay.selectedUnitIds.size > 0 && overlay.selectedUnitIds.size <= 16) {
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.3;
      for (const u of snapshot.units) {
        if (!overlay.selectedUnitIds.has(u.id) || u.ownerId !== viewerPlayerId) continue;
        const tr = this.trackers.get(u.id);
        const ux = tr ? tr.x : u.x;
        const uy = tr ? tr.y : u.y;
        const uSp = worldToScreen(ux, uy, this.getElev(map, ux, uy), cam);

        let dest: { x: number; y: number } | null = null;
        let lineColor = 'rgba(115, 232, 138, 0.48)';

        if (u.order.type === 'move' || u.order.type === 'attack_move') {
          if (u.order.targetX !== undefined && u.order.targetY !== undefined) {
            dest = { x: u.order.targetX, y: u.order.targetY };
            lineColor =
              u.order.type === 'attack_move'
                ? 'rgba(255, 110, 80, 0.55)'
                : 'rgba(115, 232, 138, 0.45)';
          }
        } else if (u.order.type === 'gather') {
          if (u.order.secondaryBuildingId !== undefined) {
            const fm = snapshot.buildings.find((b) => b.id === u.order.secondaryBuildingId);
            if (fm) dest = { x: fm.tileX + fm.size * 0.5, y: fm.tileY + fm.size * 0.5 };
          } else if (u.order.targetId !== undefined) {
            const r = snapshot.resources.find((rn) => rn.id === u.order.targetId);
            if (r) dest = { x: r.x, y: r.y };
          }
          lineColor = 'rgba(255, 217, 102, 0.52)';
        } else if (u.order.type === 'attack_unit' && u.order.targetId) {
          const tgt = snapshot.units.find((eu) => eu.id === u.order.targetId);
          if (tgt) dest = { x: tgt.x, y: tgt.y };
          lineColor = 'rgba(255, 76, 76, 0.6)';
        } else if (u.order.type === 'attack_building' && u.order.targetId) {
          const tb = snapshot.buildings.find((eb) => eb.id === u.order.targetId);
          if (tb) dest = { x: tb.tileX + tb.size * 0.5, y: tb.tileY + tb.size * 0.5 };
          lineColor = 'rgba(255, 76, 76, 0.6)';
        }

        if (dest && Math.hypot(dest.x - ux, dest.y - uy) > 1.2) {
          const dSp = worldToScreen(dest.x, dest.y, this.getElev(map, dest.x, dest.y), cam);
          ctx.strokeStyle = lineColor;
          ctx.beginPath();
          ctx.moveTo(uSp.x, uSp.y);
          ctx.lineTo(dSp.x, dSp.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    cam: CameraState,
  ): void {
    const z = cam.zoom;
    for (const p of snapshot.projectiles) {
      const elev = this.getElev(map, p.x, p.y);
      const sp = worldToScreen(p.x, p.y, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 70)) continue;

      const arcH =
        p.kind === 'stone'
          ? 56
          : p.kind === 'baan_rocket'
            ? 32
            : p.kind === 'arrow' || p.kind === 'javelin'
              ? 22
              : 9;
      const yLift = Math.sin(p.progress * Math.PI) * arcH * z;
      const py = sp.y - 12 * z - yLift;

      // Compute screen-space velocity angle for crisp arrow/rocket alignment!
      const prevT = Math.max(0, p.progress - 0.08);
      const prevX = p.startX + (p.targetX - p.startX) * prevT;
      const prevY = p.startY + (p.targetY - p.startY) * prevT;
      const prevSp = worldToScreen(prevX, prevY, elev, cam);
      const prevPy = prevSp.y - 12 * z - Math.sin(prevT * Math.PI) * arcH * z;
      const ang = Math.atan2(py - prevPy, sp.x - prevSp.x);

      ctx.save();
      if (p.kind === 'baan_rocket') {
        // Screaming iron-cased Indian Baan War Rocket with glowing fiery tail & live ember particles!
        if (Math.random() < 0.75) {
          this.vfx.emitRocketEmber(p.x, p.y, 12 + Math.sin(p.progress * Math.PI) * arcH);
        }
        const grad = ctx.createLinearGradient(prevSp.x, prevPy, sp.x, py);
        grad.addColorStop(0, 'rgba(255, 120, 30, 0)');
        grad.addColorStop(0.5, 'rgba(255, 115, 30, 0.85)');
        grad.addColorStop(1, '#fff4b0');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4 * z;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prevSp.x, prevPy);
        ctx.lineTo(sp.x, py);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sp.x, py, 3 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'cannonball') {
        // Heavy iron Topkhana cannonball + trailing black-powder smoke streak!
        ctx.strokeStyle = 'rgba(210, 204, 196, 0.5)';
        ctx.lineWidth = 3.5 * z;
        ctx.beginPath();
        ctx.moveTo(prevSp.x, prevPy);
        ctx.lineTo(sp.x, py);
        ctx.stroke();
        ctx.fillStyle = '#24211e';
        ctx.beginPath();
        ctx.arc(sp.x, py, 4 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff9d3b';
        ctx.beginPath();
        ctx.arc(sp.x - 1 * z, py - 1 * z, 1.5 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'stone') {
        // Ground shadow under soaring Manjaniq boulder
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, 5 * z, 2.5 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9c9385';
        ctx.beginPath();
        ctx.arc(sp.x, py, 5.2 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9c0b0';
        ctx.beginPath();
        ctx.arc(sp.x - 1.5 * z, py - 1.5 * z, 2 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'chakram') {
        const spin = this.animTime * 28;
        ctx.strokeStyle = '#eef7ff';
        ctx.lineWidth = 2.2 * z;
        ctx.beginPath();
        ctx.arc(sp.x, py, 5 * z, spin, spin + Math.PI * 1.7);
        ctx.stroke();
      } else if (p.kind === 'bullet') {
        // Blazing matchlock / Zamburak tracer
        ctx.strokeStyle = 'rgba(255, 232, 130, 0.9)';
        ctx.lineWidth = 2.2 * z;
        ctx.beginPath();
        ctx.moveTo(prevSp.x, prevPy);
        ctx.lineTo(sp.x, py);
        ctx.stroke();
      } else if (p.kind === 'fire_stream') {
        // Agni-Nauka Fire Ship roaring stream of liquid incendiary flame!
        const fg = ctx.createLinearGradient(prevSp.x, prevPy, sp.x, py);
        fg.addColorStop(0, 'rgba(255, 92, 18, 0.2)');
        fg.addColorStop(0.6, 'rgba(255, 165, 38, 0.92)');
        fg.addColorStop(1, '#fff6b8');
        ctx.strokeStyle = fg;
        ctx.lineWidth = 6.5 * z;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prevSp.x, prevPy);
        ctx.lineTo(sp.x, py);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 230, 120, 0.95)';
        ctx.beginPath();
        ctx.arc(sp.x, py, 4.2 * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Feathered Bamboo Arrow / Javelin aligned cleanly along flight tangent!
        if (p.progress > 0.86 && Math.random() < 0.25) {
          this.vfx.addStuckArrow(p.targetX, p.targetY, ang);
        }
        ctx.translate(sp.x, py);
        ctx.rotate(ang);
        ctx.strokeStyle = p.kind === 'javelin' ? '#c99c58' : '#f2dfba';
        ctx.lineWidth = (p.kind === 'javelin' ? 2.2 : 1.7) * z;
        ctx.beginPath();
        ctx.moveTo(-7 * z, 0);
        ctx.lineTo(5 * z, 0);
        ctx.stroke();
        // Steel arrowhead
        ctx.fillStyle = '#eef5ff';
        ctx.beginPath();
        ctx.moveTo(5 * z, -1.6 * z);
        ctx.lineTo(9 * z, 0);
        ctx.lineTo(5 * z, 1.6 * z);
        ctx.closePath();
        ctx.fill();
        // White fletching feathers
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.1 * z;
        ctx.beginPath();
        ctx.moveTo(-7 * z, 0);
        ctx.lineTo(-9 * z, -2 * z);
        ctx.moveTo(-7 * z, 0);
        ctx.lineTo(-9 * z, 2 * z);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawSimEffects(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    cam: CameraState,
  ): void {
    const z = cam.zoom;
    for (const fx of snapshot.effects) {
      const age = snapshot.timeSec - fx.createdAt;
      if (age < 0 || age > fx.duration) continue;
      const t = age / fx.duration;
      const elev = this.getElev(map, fx.x, fx.y);
      const sp = worldToScreen(fx.x, fx.y, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 180)) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);

      if ((fx.kind === 'chauth_gold' || fx.kind === 'resource_dropoff') && fx.label) {
        // Floating Economy / Chauth Drop-off Popup!
        ctx.font = `800 ${Math.max(11, Math.round(13.5 * z))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const fy = sp.y - 26 * z - t * 30 * z;
        ctx.strokeStyle = 'rgba(12, 8, 5, 0.92)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(fx.label, sp.x, fy);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.label, sp.x, fy);
      } else if (fx.kind === 'muzzle_flash') {
        const r = fx.radius * 22 * z * (1 - t * 0.6);
        const g = ctx.createRadialGradient(sp.x, sp.y - 14 * z, 1, sp.x, sp.y - 14 * z, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, fx.color);
        g.addColorStop(1, 'rgba(255, 110, 20, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y - 14 * z, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'trample_wave') {
        const rx = fx.radius * TILE_W * 0.42 * z * (0.35 + t * 0.8);
        const ry = fx.radius * TILE_H * 0.42 * z * (0.35 + t * 0.8);
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = (4 - t * 2.5) * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.kind === 'unit_death') {
        // === MULTI-ARCHETYPE DRAMATIC DEATH COLLAPSE & BATTLEFIELD AFTERMATH ===
        const [uTypeRaw, faceStr] = (fx.label ?? '').split('|');
        const uType = (uTypeRaw || 'paik') as keyof typeof UNITS;
        const uDef = UNITS[uType];
        const face = faceStr ? Number.parseFloat(faceStr) : 0.4;
        const dirSign = Math.cos(face) >= 0 ? 1 : -1;

        const isShip = uDef?.domain === 'water';
        const isElephant = uDef?.branch === 'gajabala';
        const isCavalry = uDef?.branch === 'ashvarohi' || uType === 'zamburak';
        const isSiege = uDef?.branch === 'yantra';

        if (isShip) {
          // Fiery sinking hull, listing mast & sail, expanding foam rings, floating teak planks!
          const sinkT = Math.min(1, age / Math.max(1.5, fx.duration));
          ctx.globalAlpha = Math.max(0, 1 - sinkT * 0.92);

          // Expanding concentric white foam rings
          ctx.strokeStyle = `rgba(225, 250, 255, ${(1 - sinkT) * 0.78})`;
          ctx.lineWidth = Math.max(1.2, 2.2 * z);
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y + 2 * z, (14 + sinkT * 26) * z, (7 + sinkT * 13) * z, 0, 0, Math.PI * 2);
          ctx.stroke();

          // Listing timber hull dipping under the waterline
          const listAngle = dirSign * sinkT * 0.95;
          const sinkDrop = sinkT * 16 * z;
          ctx.save();
          ctx.translate(sp.x, sp.y + sinkDrop);
          ctx.rotate(listAngle);
          ctx.fillStyle = '#5c381c';
          ctx.beginPath();
          ctx.ellipse(0, 0, 19 * z * (1 - sinkT * 0.35), 7 * z * (1 - sinkT * 0.4), 0, 0, Math.PI * 2);
          ctx.fill();
          // Snapping mast & dipping lateen sail
          ctx.strokeStyle = '#3d2410';
          ctx.lineWidth = 2.4 * z;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(dirSign * 6 * z, -24 * z * (1 - sinkT * 0.65));
          ctx.stroke();
          ctx.fillStyle = fx.color;
          ctx.beginPath();
          ctx.moveTo(dirSign * 5 * z, -22 * z * (1 - sinkT * 0.65));
          ctx.lineTo(dirSign * 18 * z, -8 * z * (1 - sinkT * 0.5));
          ctx.lineTo(0, -5 * z * (1 - sinkT * 0.5));
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          // Drifting splintered floating deck planks
          for (let k = 0; k < 5; k++) {
            const pa = (k / 5) * Math.PI * 2 + (fx.id % 7);
            const pd = (8 + sinkT * 22) * z;
            ctx.save();
            ctx.translate(sp.x + Math.cos(pa) * pd, sp.y + Math.sin(pa) * pd * 0.5);
            ctx.rotate(pa + sinkT * 1.6);
            ctx.fillStyle = k % 2 === 0 ? '#8c5a2c' : '#b8864c';
            ctx.fillRect(-4.5 * z, -1.4 * z, 9 * z, 2.8 * z);
            ctx.restore();
          }

          // Initial burst fireball on ship destruction
          if (age < 0.7) {
            const ft = age / 0.7;
            const fg = ctx.createRadialGradient(sp.x, sp.y - 10 * z, 1, sp.x, sp.y - 10 * z, (12 + ft * 18) * z);
            fg.addColorStop(0, '#fff4b8');
            fg.addColorStop(0.5, 'rgba(255, 118, 28, 0.85)');
            fg.addColorStop(1, 'rgba(255, 90, 20, 0)');
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y - 10 * z, (12 + ft * 18) * z, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Ground unit / Elephant / Cavalry / Siege: stay fully solid for aftermath, then gracefully fade!
          const holdSec = Math.max(1.0, fx.duration - 4.5);
          const aftermathAlpha = age <= holdSec ? 1 : Math.max(0, 1 - (age - holdSec) / 4.5);
          ctx.globalAlpha = aftermathAlpha;

          if (isElephant) {
            const fallT = Math.min(1, age / 0.92);
            const ease = 1 - (1 - fallT) * (1 - fallT);
            // Expanding earth-impact dust shockwave
            if (age < 1.3) {
              const dt2 = age / 1.3;
              ctx.fillStyle = `rgba(190, 168, 128, ${(1 - dt2) * 0.42})`;
              ctx.beginPath();
              ctx.ellipse(sp.x, sp.y + 4 * z, (16 + dt2 * 28) * z, (8 + dt2 * 14) * z, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            // Shadow underneath toppled war elephant
            ctx.fillStyle = 'rgba(12, 9, 6, 0.34)';
            ctx.beginPath();
            ctx.ellipse(sp.x + dirSign * 6 * z, sp.y + 3 * z, 23 * z, 10 * z, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.save();
            ctx.translate(sp.x, sp.y + 2 * z);
            ctx.rotate(dirSign * ease * Math.PI * 0.44);
            // Slate-grey elephant flank & shoulder
            ctx.fillStyle = '#5c5a57';
            ctx.beginPath();
            ctx.ellipse(0, -14 * z, 15 * z, 11 * z, 0, 0, Math.PI * 2);
            ctx.fill();
            // War caparison cloth in team color
            ctx.fillStyle = fx.color;
            ctx.beginPath();
            ctx.ellipse(0, -16 * z, 11 * z, 7 * z, 0, 0, Math.PI * 2);
            ctx.fill();
            // Ivory tusks & curved trunk
            ctx.strokeStyle = '#f4ecd4';
            ctx.lineWidth = 2.4 * z;
            ctx.beginPath();
            ctx.moveTo(dirSign * 10 * z, -12 * z);
            ctx.lineTo(dirSign * 19 * z, -15 * z);
            ctx.stroke();
            ctx.strokeStyle = '#4e4c49';
            ctx.lineWidth = 3.2 * z;
            ctx.beginPath();
            ctx.moveTo(dirSign * 11 * z, -11 * z);
            ctx.quadraticCurveTo(dirSign * 18 * z, -6 * z, dirSign * 15 * z, -2 * z);
            ctx.stroke();
            ctx.restore();

            // Splintered teak howdah canopy tumbled beside the body
            const hx = sp.x + dirSign * (14 + ease * 10) * z;
            const hy = sp.y + 4 * z;
            ctx.fillStyle = '#7a4b22';
            ctx.fillRect(hx - 6 * z, hy - 3 * z, 12 * z, 5 * z);
            ctx.fillStyle = '#d4a644';
            ctx.fillRect(hx - 4 * z, hy - 4.5 * z, 8 * z, 2 * z);
          } else if (isCavalry) {
            const fallT = Math.min(1, age / 0.56);
            const ease = 1 - (1 - fallT) * (1 - fallT);
            if (age < 0.85) {
              const dt2 = age / 0.85;
              ctx.fillStyle = `rgba(196, 174, 134, ${(1 - dt2) * 0.44})`;
              ctx.beginPath();
              ctx.ellipse(sp.x, sp.y + 2 * z, (10 + dt2 * 18) * z, (5 + dt2 * 9) * z, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            // Ground stain/shadow
            ctx.fillStyle = 'rgba(28, 16, 10, 0.28)';
            ctx.beginPath();
            ctx.ellipse(sp.x + dirSign * 4 * z, sp.y + 2 * z, 15 * z, 6.5 * z, 0, 0, Math.PI * 2);
            ctx.fill();

            // Collapsing warhorse
            ctx.save();
            ctx.translate(sp.x - dirSign * 2 * z, sp.y + 1 * z);
            ctx.rotate(dirSign * ease * Math.PI * 0.48);
            ctx.fillStyle = uType === 'zamburak' ? '#b8945e' : '#6c4424';
            ctx.beginPath();
            ctx.ellipse(0, -9 * z, 10 * z, 5.5 * z, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = fx.color;
            ctx.fillRect(-5 * z, -12 * z, 10 * z, 5 * z);
            ctx.restore();

            // Unhorsed rider tumbling slightly forward with lance & round dhal shield!
            const rx = sp.x + dirSign * (6 + ease * 10) * z;
            const ry = sp.y + 3 * z - Math.sin(fallT * Math.PI) * 5 * z;
            ctx.save();
            ctx.translate(rx, ry);
            ctx.rotate(dirSign * (0.6 + ease * 0.95));
            ctx.fillStyle = fx.color;
            ctx.fillRect(-3 * z, -8 * z, 6 * z, 9 * z);
            ctx.fillStyle = '#c99364';
            ctx.beginPath();
            ctx.arc(0, -10 * z, 2.5 * z, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Dropped gleaming lance on the turf
            ctx.strokeStyle = '#d4c8b4';
            ctx.lineWidth = 1.4 * z;
            ctx.beginPath();
            ctx.moveTo(rx - 8 * z, ry + 2 * z);
            ctx.lineTo(rx + 10 * z, ry - 2 * z);
            ctx.stroke();
          } else if (isSiege) {
            // Shattered wooden spoked wheel + charred siege timbers & glowing ember core!
            ctx.fillStyle = 'rgba(18, 12, 8, 0.45)';
            ctx.beginPath();
            ctx.ellipse(sp.x, sp.y + 2 * z, 16 * z, 7.5 * z, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#5c381a';
            ctx.lineWidth = 2.6 * z;
            ctx.beginPath();
            ctx.moveTo(sp.x - 12 * z, sp.y - 2 * z);
            ctx.lineTo(sp.x + 11 * z, sp.y + 4 * z);
            ctx.moveTo(sp.x - 9 * z, sp.y + 5 * z);
            ctx.lineTo(sp.x + 9 * z, sp.y - 4 * z);
            ctx.stroke();
            // Fallen spoked wheel
            ctx.strokeStyle = '#7a4d24';
            ctx.lineWidth = 1.8 * z;
            ctx.beginPath();
            ctx.ellipse(sp.x + dirSign * 11 * z, sp.y + 3 * z, 6.5 * z, 3.4 * z, 0.2, 0, Math.PI * 2);
            ctx.stroke();
            // Glowing smoldering embers early on
            if (age < 4.0) {
              ctx.fillStyle = `rgba(255, 118, 32, ${(1 - age / 4.0) * 0.72})`;
              ctx.beginPath();
              ctx.arc(sp.x - 2 * z, sp.y, 3.5 * z, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            // === DETAILED FALLEN WARRIOR / ARCHER / VILLAGER WITH DROPPED SHIELD & WEAPON ===
            const fallT = Math.min(1, age / 0.44);
            const ease = 1 - (1 - fallT) * (1 - fallT);
            const bounce = fallT > 0.75 ? Math.sin(((fallT - 0.75) / 0.25) * Math.PI) * 1.8 * z : 0;

            // Subtle crimson/earth impact mark on ground
            ctx.fillStyle = 'rgba(92, 22, 18, 0.34)';
            ctx.beginPath();
            ctx.ellipse(sp.x + dirSign * 4 * z, sp.y + 1.5 * z, 7.5 * z * ease, 3.5 * z * ease, 0, 0, Math.PI * 2);
            ctx.fill();

            // Articulated falling warrior silhouette
            ctx.save();
            ctx.translate(sp.x, sp.y + 1 * z - bounce);
            ctx.rotate(dirSign * ease * Math.PI * 0.48);
            // Legs / dhoti
            ctx.fillStyle = '#3b3228';
            ctx.fillRect(-2.4 * z, -5 * z, 2 * z, 5 * z);
            ctx.fillRect(0.6 * z, -5 * z, 2 * z, 5 * z);
            // Armored tunic in team color + Wootz chestplate glint
            ctx.fillStyle = fx.color;
            ctx.beginPath();
            ctx.roundRect(-3.6 * z, -12.5 * z, 7.2 * z, 8.2 * z, 1.8 * z);
            ctx.fill();
            ctx.fillStyle = 'rgba(220, 226, 232, 0.42)';
            ctx.fillRect(-2.2 * z, -11.5 * z, 4.4 * z, 3.8 * z);
            // Head & turban/helmet
            ctx.fillStyle = '#cf9668';
            ctx.beginPath();
            ctx.arc(0, -15 * z, 2.5 * z, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = fx.color;
            ctx.beginPath();
            ctx.arc(0, -16.2 * z, 2.6 * z, Math.PI, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Spinning dropped steel weapon + brass-bossed Indian Dhal shield resting beside them!
            const shX = sp.x + dirSign * (6 + ease * 7) * z;
            const shY = sp.y + 2.5 * z - Math.sin(fallT * Math.PI) * 6 * z;
            ctx.fillStyle = '#5c4028';
            ctx.strokeStyle = '#d4a644';
            ctx.lineWidth = 1.1 * z;
            ctx.beginPath();
            ctx.ellipse(shX, shY, 3.4 * z, 2.1 * z, ease * 0.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            ctx.strokeStyle = '#dfe8f2';
            ctx.lineWidth = 1.3 * z;
            ctx.beginPath();
            ctx.moveTo(sp.x - dirSign * (4 + ease * 5) * z, sp.y + 3 * z);
            ctx.lineTo(sp.x - dirSign * (11 + ease * 6) * z, sp.y - 1 * z);
            ctx.stroke();
          }
        }
      } else if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
        const r = fx.radius * 32 * z * (0.35 + t * 0.92);
        // Expanding fiery blast shockwave ring
        ctx.strokeStyle = `rgba(255, 198, 92, ${(1 - t) * 0.85})`;
        ctx.lineWidth = (3.5 - t * 2.2) * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, r * 1.15, r * 0.56, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Luminous core fireball
        const g = ctx.createRadialGradient(sp.x, sp.y - 9 * z, 2, sp.x, sp.y - 9 * z, r);
        g.addColorStop(0, '#fff9d0');
        g.addColorStop(0.38, fx.color);
        g.addColorStop(0.82, 'rgba(110, 35, 12, 0.45)');
        g.addColorStop(1, 'rgba(30, 20, 15, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y - 9 * z, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'slash') {
        // Gleaming curved Wootz-steel sword slash crescent + bright contact flash!
        const r = fx.radius * 20 * z * (0.55 + t * 0.65);
        const startA = -1.2 + (fx.id % 5) * 0.45;
        ctx.strokeStyle = '#fff9d6';
        ctx.lineWidth = (3.4 - t * 1.8) * z;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y - 12 * z, r, startA, startA + 1.85);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 182, 72, 0.72)';
        ctx.lineWidth = 1.6 * z;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y - 12 * z, r * 0.78, startA + 0.2, startA + 1.6);
        ctx.stroke();
      } else if (fx.kind === 'wood_chips') {
        // Flying golden-brown timber splinters from lumberjack axe strikes!
        for (let k = 0; k < 6; k++) {
          const ang = -Math.PI * 0.88 + (k / 5) * Math.PI * 0.76 + (fx.id % 5) * 0.1;
          const dist = (6 + t * 24) * z;
          const cx = sp.x + Math.cos(ang) * dist;
          const cy = sp.y - 10 * z + Math.sin(ang) * dist + t * t * 18 * z;
          ctx.fillStyle = k % 2 === 0 ? '#e0b068' : '#9c6632';
          ctx.fillRect(cx - 2 * z, cy - 1.2 * z, 4 * z, 2.2 * z);
        }
      } else if (fx.kind === 'mine_sparks') {
        // Bright metallic pickaxe impact sparks & stone chips!
        for (let k = 0; k < 7; k++) {
          const ang = -Math.PI * 0.95 + (k / 6) * Math.PI * 0.9 + (fx.id % 7) * 0.12;
          const dist = (5 + t * 28) * z;
          const cx = sp.x + Math.cos(ang) * dist;
          const cy = sp.y - 12 * z + Math.sin(ang) * dist + t * t * 14 * z;
          ctx.strokeStyle = k % 2 === 0 ? '#ffffff' : fx.color;
          ctx.lineWidth = 1.8 * z;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx - Math.cos(ang) * 4.5 * z, cy - Math.sin(ang) * 4.5 * z);
          ctx.stroke();
        }
      } else if (fx.kind === 'tree_fall') {
        // Dramatic toppling tree dust cloud & bursting green foliage leaves!
        const dustR = (10 + t * 26) * z;
        ctx.fillStyle = `rgba(182, 162, 122, ${(1 - t) * 0.36})`;
        ctx.beginPath();
        ctx.ellipse(sp.x + t * 16 * z, sp.y + 2 * z, dustR, dustR * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2 + t * 1.4;
          const lx = sp.x + Math.cos(a) * (10 + t * 32) * z;
          const ly = sp.y - 26 * z * (1 - t) + Math.sin(a) * 10 * z + t * t * 22 * z;
          ctx.fillStyle = k % 2 === 0 ? '#78b848' : '#4a8532';
          ctx.beginPath();
          ctx.ellipse(lx, ly, 3.6 * z, 2 * z, a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (fx.kind === 'water_splash') {
        // Foamy towering water splash plume & expanding ripple rings!
        const r = fx.radius * 22 * z * (0.3 + t * 0.9);
        ctx.strokeStyle = 'rgba(225, 252, 255, 0.85)';
        ctx.lineWidth = 2.4 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, r, r * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
        const plumeH = Math.sin(t * Math.PI) * fx.radius * 26 * z;
        ctx.fillStyle = 'rgba(232, 252, 255, 0.72)';
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y - plumeH * 0.5, 6 * z * (1 - t * 0.4), plumeH * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'build_dust') {
        // Rising mortar & timber dust puffs at construction site!
        for (let k = 0; k < 3; k++) {
          const ox = (k - 1) * 12 * z;
          const cy = sp.y - 8 * z - t * 20 * z;
          ctx.fillStyle = `rgba(218, 198, 162, ${(1 - t) * 0.42})`;
          ctx.beginPath();
          ctx.arc(sp.x + ox, cy, (5 + t * 9) * z, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (fx.kind === 'crater') {
        // Scorched earth cannonball impact crater fading gradually into the turf!
        const rx = fx.radius * 18 * z;
        const ry = fx.radius * 9 * z;
        const cg = ctx.createRadialGradient(sp.x, sp.y, 1, sp.x, sp.y, rx);
        cg.addColorStop(0, 'rgba(22, 16, 12, 0.62)');
        cg.addColorStop(0.65, 'rgba(62, 46, 30, 0.35)');
        cg.addColorStop(1, 'rgba(62, 46, 30, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Expanding Tactical Ability / Era Advance / Ping Shockwave!
        const rx = fx.radius * TILE_W * 0.44 * z * (0.35 + t * 0.85);
        const ry = fx.radius * TILE_H * 0.44 * z * (0.35 + t * 0.85);
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3.2 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (fx.label) {
          ctx.font = `800 ${Math.max(12, Math.round(15 * z))}px Georgia, serif`;
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(10, 7, 4, 0.92)';
          ctx.lineWidth = 3.5;
          ctx.strokeText(fx.label, sp.x, sp.y - 34 * z - t * 20 * z);
          ctx.fillStyle = fx.color;
          ctx.fillText(fx.label, sp.x, sp.y - 34 * z - t * 20 * z);
        }
      }
      ctx.restore();
    }
  }

  private drawBuildGhost(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    placement: NonNullable<RenderOverlayState['buildPlacement']>,
    cam: CameraState,
  ): void {
    const def = BUILDINGS[placement.buildingType];
    const cx = placement.tileX + def.size * 0.5;
    const cy = placement.tileY + def.size * 0.5;
    const elev = this.getElev(map, cx, cy);
    const sp = worldToScreen(cx, cy, elev, cam);
    const z = cam.zoom;
    const hw = TILE_W * def.size * 0.5 * z;
    const hh = TILE_H * def.size * 0.5 * z;

    ctx.save();
    ctx.fillStyle = placement.valid ? 'rgba(92, 224, 120, 0.34)' : 'rgba(235, 72, 72, 0.42)';
    ctx.strokeStyle = placement.valid ? '#73f08a' : '#ff5a5a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - hh);
    ctx.lineTo(sp.x + hw, sp.y);
    ctx.lineTo(sp.x, sp.y + hh);
    ctx.lineTo(sp.x - hw, sp.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (placement.buildingType === 'baoli') {
      ctx.strokeStyle = 'rgba(78, 224, 224, 0.85)';
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, 7.5 * TILE_W * 0.5 * z, 7.5 * TILE_H * 0.5 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHoverTooltip(
    ctx: CanvasRenderingContext2D,
    snapshot: GameSnapshot,
    playersById: Map<number, PlayerState>,
    viewerPlayerId: number,
    overlay: RenderOverlayState,
    baolis: BuildingState[],
  ): void {
    if (!overlay.mouseScreen || overlay.dragBox || overlay.buildPlacement) return;
    let title = '';
    let sub = '';

    if (overlay.hoveredResourceId !== null) {
      const r = snapshot.resources.find((rn) => rn.id === overlay.hoveredResourceId);
      if (r) {
        const names: Record<ResourceNode['kind'], string> = {
          teak_forest: r.felled ? 'Felled Timber Log' : 'Teak & Banyan Grove',
          gold_mine: 'Suvarna Gold Vein',
          stone_quarry: 'Shila Granite Quarry',
          orchard: 'Mango & Fruit Orchard',
          cattle: 'Zebu Cattle Herd',
          relic: 'Sacred Temple Relic',
          fish_shoal: 'Deep River Fish Shoal',
          shore_fish: 'Riverbank Shore Fish',
          carcass: r.sourceAnimal === 'deer' ? 'Hunted Chital Venison' : 'Butchered Sheep Carcass',
        };
        title = names[r.kind];
        sub =
          r.kind === 'relic'
            ? 'Send a Vaidya Scholar to enshrine (+1.8 Gold/s)'
            : r.kind === 'fish_shoal'
              ? `${Math.ceil(r.amount)} FOOD · Right-click with Machua Fishing Boat`
              : r.kind === 'shore_fish'
                ? `${Math.ceil(r.amount)} FOOD · Right-click with Kisan or Fishing Boat`
                : `${Math.ceil(r.amount)} ${r.resourceType.toUpperCase()} remaining · Right-click with Kisan to gather`;
      }
    } else if (overlay.hoveredUnitId !== null) {
      const u = snapshot.units.find((un) => un.id === overlay.hoveredUnitId);
      if (u) {
        const uDef = UNITS[u.type];
        if (uDef.isHerdable) {
          title = u.ownerId === 0 ? 'Wild Goshala Sheep' : 'Claimed Goshala Sheep';
          sub =
            u.ownerId === 0
              ? 'Send Scout Cavalry or any unit nearby to claim this flock!'
              : 'Click to select & move anywhere like any unit · Or right-click with Kisan to harvest (120 Food)';
        } else if (uDef.isHuntable) {
          title = 'Wild Chital Spotted Deer';
          sub = 'Right-click with Kisan to hunt for 150 Venison Food';
        } else if (u.ownerId !== viewerPlayerId) {
          const owner = playersById.get(u.ownerId);
          title = `${u.heroName ? `♛ ${u.heroName}` : uDef.name} (${owner?.name ?? 'Enemy'})`;
          sub = `HP ${Math.ceil(u.hp)}/${u.maxHp} · Right-click to attack`;
        }
      }
    } else if (overlay.hoveredBuildingId !== null) {
      const b = snapshot.buildings.find((bl) => bl.id === overlay.hoveredBuildingId);
      if (b) {
        const def = BUILDINGS[b.type];
        if (def.isFarm && b.ownerId === viewerPlayerId) {
          const cx = b.tileX + b.size * 0.5;
          const cy = b.tileY + b.size * 0.5;
          const irrigated = baolis.some(
            (bl) => bl.ownerId === b.ownerId && Math.hypot(bl.tileX + 1 - cx, bl.tileY + 1 - cy) <= 9.5,
          );
          title = `Khet Farm ${irrigated ? '(Eri Irrigated ★)' : ''}`;
          sub = `${Math.ceil(b.farmFoodLeft ?? 0)} Anna food remaining`;
        } else if (b.ownerId !== viewerPlayerId) {
          const owner = playersById.get(b.ownerId);
          title = `${def.name} (${owner?.name ?? 'Enemy'})`;
          sub = `HP ${Math.ceil(b.hp)}/${b.maxHp} · Right-click to siege`;
        }
      }
    }

    if (!title) return;
    const mx = Math.min(overlay.mouseScreen.x + 18, ctx.canvas.clientWidth - 260);
    const my = Math.max(54, overlay.mouseScreen.y - 36);

    ctx.save();
    ctx.font = '700 12px system-ui, sans-serif';
    const w1 = ctx.measureText(title).width;
    ctx.font = '11px system-ui, sans-serif';
    const w2 = ctx.measureText(sub).width;
    const boxW = Math.max(w1, w2) + 20;
    const boxH = 40;

    ctx.fillStyle = 'rgba(20, 15, 11, 0.92)';
    ctx.strokeStyle = 'rgba(230, 184, 76, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(mx, my, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#ffd96b';
    ctx.fillText(title, mx + 10, my + 16);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#e2d6c0';
    ctx.fillText(sub, mx + 10, my + 31);
    ctx.restore();
  }

  private drawPostEntityLabels(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    cam: CameraState,
    overlay: RenderOverlayState,
  ): void {
    const z = cam.zoom;
    ctx.save();
    ctx.font = `700 ${Math.max(10, Math.round(11 * z))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    for (const b of snapshot.buildings) {
      const selected = overlay.selectedBuildingId === b.id;
      if (!selected && !b.isKeyObjective) continue;
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.size * 0.5;
      const elev = this.getElev(map, cx, cy);
      const sp = worldToScreen(cx, cy, elev, cam);
      if (!this.inViewport(sp.x, sp.y, cam, 180)) continue;
      const hh = TILE_H * b.size * 0.48 * z;
      const label = b.isKeyObjective ? `★ ${BUILDINGS[b.type].name}` : BUILDINGS[b.type].name;
      ctx.strokeStyle = 'rgba(10, 7, 4, 0.92)';
      ctx.lineWidth = 3.2;
      ctx.strokeText(label, sp.x, sp.y + hh + 14 * z);
      ctx.fillStyle = b.isKeyObjective ? '#ffd96b' : '#fff5d6';
      ctx.fillText(label, sp.x, sp.y + hh + 14 * z);
    }
    ctx.restore();
  }

  private drawAtmosphericVignette(ctx: CanvasRenderingContext2D, cam: CameraState): void {
    const rad = Math.max(cam.viewWidth, cam.viewHeight) * 0.72;
    const grad = ctx.createRadialGradient(
      cam.viewWidth * 0.5,
      cam.viewHeight * 0.45,
      rad * 0.45,
      cam.viewWidth * 0.5,
      cam.viewHeight * 0.5,
      rad,
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(10, 7, 4, 0.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cam.viewWidth, cam.viewHeight);
  }

  private getElev(map: MapGrid, x: number, y: number): number {
    const tx = Math.max(0, Math.min(map.width - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(map.height - 1, Math.floor(y)));
    return map.tiles[ty * map.width + tx]?.elevation ?? 1;
  }

  private getTerrainAt(map: MapGrid, x: number, y: number) {
    const tx = Math.max(0, Math.min(map.width - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(map.height - 1, Math.floor(y)));
    return map.tiles[ty * map.width + tx]?.terrain ?? 'grass';
  }

  private inViewport(sx: number, sy: number, cam: CameraState, pad: number): boolean {
    return (
      sx >= -pad &&
      sx <= cam.viewWidth + pad &&
      sy >= -pad &&
      sy <= cam.viewHeight + pad
    );
  }
}
