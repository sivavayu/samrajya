import * as THREE from 'three';
import {
  BUILDINGS,
  CIVILIZATIONS,
  UNITS,
  type BuildingState,
  type FogSnapshot,
  type GameSnapshot,
  type MapGrid,
  type PlayerState,
  type ResourceNode,
} from '@samrajya/shared';
import { soundEngine } from '../audio/soundEngine';
import type { CameraState } from '../engine/iso';
import type { RenderOverlayState } from '../engine/renderer';
import type { OrderIndicatorKind } from '../engine/vfxSystem';
import { Buildings3DManager } from './buildings3d';
import { RtsCamera3D, WATER_Y } from './camera3d';
import { Environment3D } from './environment3d';
import { Fog3D } from './fog3d';
import { PbrTextureLibrary } from './pbrTextures';
import { Props3DManager } from './props3d';
import { Terrain3D } from './terrain3d';
import { Units3DManager } from './units3d';
import { Vfx3DManager } from './vfx3d';
import { Water3D } from './water3d';

interface OrderIndicator3D {
  kind: OrderIndicatorKind;
  x: number;
  y: number;
  createdAt: number;
  duration: number;
}

/**
 * Full Three.js WebGL2 PBR 3D Isometric RTS World Renderer + Crisp 2D Tactical HUD Overlay!
 * - Real-time 2048x2048 PCFSoftShadowMap sun shadows + Procedural Golden-Hour Indian Sky PMREM IBL
 * - Height-blended PBR 3D terrain mesh + 5,500 GPU-instanced wind-swaying 3D grass blades & reeds
 * - Real 3D physics water plane with 2D Shallow-Water PDE ship wakes, Snell refraction & caustics
 * - Full Era 1 -> Era 4 3D Indian architecture + real clipped 3D construction & scaffolding
 * - Dense wind-swaying 3D botanical forests, metallic gold mines, articulated 3D swimming fish
 * - 60 FPS articulated 3D skeletal units, mounts, War Elephants, ships & volumetric battle VFX
 * - ACES Filmic tone mapping + crisp Retina 2D tactical overlay for drag-box, health bars & tooltips!
 */
export class Renderer3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly cam3d: RtsCamera3D;
  private readonly env: Environment3D;
  private readonly pbr: PbrTextureLibrary;
  readonly terrain: Terrain3D;
  readonly water: Water3D;
  private readonly buildings: Buildings3DManager;
  private readonly props: Props3DManager;
  private readonly units: Units3DManager;
  private readonly vfx: Vfx3DManager;
  private readonly fog: Fog3D;

  private lastFog: FogSnapshot | null = null;
  private seenEffects = new Set<number>();
  private orderIndicators: OrderIndicator3D[] = [];
  private playersById = new Map<number, PlayerState>();
  private selectedAttackTargets = new Set<number>();
  private baolisBuf: BuildingState[] = [];
  private animTime = 0;
  private frameCounter = 0;

  // 3D ground-ghost mesh + crisp red/green wireframe outline for building & dragged wall line previews!
  private ghostMesh: THREE.Mesh;
  private ghostOutline: THREE.LineSegments;
  private wallGhostGroup = new THREE.Group();
  private wallGhostPool: THREE.Mesh[] = [];
  private wallGhostGeom = new THREE.BoxGeometry(0.94, 0.32, 0.94);
  private wallValidMat = new THREE.MeshBasicMaterial({ color: '#5df07d', transparent: true, opacity: 0.56 });
  private wallInvalidMat = new THREE.MeshBasicMaterial({ color: '#ff3636', transparent: true, opacity: 0.68 });
  private bldSelectMesh: THREE.LineLoop;

  constructor(glCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    // Cap 3D WebGL pixel ratio at 1.5x (cuts Retina GPU fragment load by ~44% during large skirmishes while keeping 2D HUD at 2x!)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true;

    this.scene = new THREE.Scene();
    this.cam3d = new RtsCamera3D(window.innerWidth, window.innerHeight);
    this.env = new Environment3D(this.renderer, this.scene);
    this.pbr = new PbrTextureLibrary();

    this.terrain = new Terrain3D(this.pbr);
    this.water = new Water3D(this.pbr);
    this.buildings = new Buildings3DManager(this.pbr);
    this.props = new Props3DManager(this.pbr);
    this.units = new Units3DManager(this.pbr);
    this.vfx = new Vfx3DManager(this.pbr);
    this.fog = new Fog3D();

    this.scene.add(this.terrain.group);
    this.scene.add(this.water.group);
    this.scene.add(this.buildings.group);
    this.scene.add(this.props.group);
    this.scene.add(this.units.group);
    this.scene.add(this.vfx.group);
    this.scene.add(this.fog.group);

    this.ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.24, 1),
      new THREE.MeshBasicMaterial({ color: '#6ef288', transparent: true, opacity: 0.48 }),
    );
    this.ghostMesh.visible = false;
    this.scene.add(this.ghostMesh);

    this.ghostOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 0.30, 1.02)),
      new THREE.LineBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.95 }),
    );
    this.ghostOutline.visible = false;
    this.scene.add(this.ghostOutline);
    this.scene.add(this.wallGhostGroup);

    const fPts = [
      new THREE.Vector3(-0.54, 0, -0.54),
      new THREE.Vector3(0.54, 0, -0.54),
      new THREE.Vector3(0.54, 0, 0.54),
      new THREE.Vector3(-0.54, 0, 0.54),
    ];
    this.bldSelectMesh = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(fPts),
      new THREE.LineBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.92 }),
    );
    this.bldSelectMesh.visible = false;
    this.scene.add(this.bldSelectMesh);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.cam3d.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.cam3d.camera.updateProjectionMatrix();
  }

  pushOrderIndicator(kind: OrderIndicatorKind, x: number, y: number): void {
    this.orderIndicators.push({
      kind,
      x,
      y,
      createdAt: this.animTime,
      duration: kind === 'attack_target' || kind === 'gather' ? 1.0 : 0.75,
    });
  }

  /** Exact 3D projection helper for RTSInputController hit-testing & drag-box selection */
  projectToScreen = (
    wx: number,
    wy: number,
    _elev: number,
    cam: CameraState,
  ): { x: number; y: number } => {
    const h = Math.max(WATER_Y, this.terrain.sampleHeight(wx, wy));
    const p = this.cam3d.projectWorldToScreen(wx, wy, h, cam);
    return { x: p.x, y: p.y };
  };

  /** Exact 3D raycast ground intersection for RTSInputController clicks & build placement */
  unprojectToWorld = (sx: number, sy: number, cam: CameraState): { x: number; y: number } => {
    return this.cam3d.screenToWorldGround(sx, sy, cam);
  };

  render(
    hudCtx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    viewerPlayerId: number,
    cam: CameraState,
    overlay: RenderOverlayState,
    dtSec: number,
  ): void {
    this.animTime += dtSec;
    if (snapshot.fog) this.lastFog = snapshot.fog;

    // Keep camera 100% rock-steady during skirmishes (ZERO jarring screen shake!)
    cam.shakeX = 0;
    cam.shakeY = 0;

    // 1. Ensure 3D terrain, physics water & mist fog match active map!
    this.terrain.ensureMap(map);
    this.water.ensureMap(map, this.terrain, this.env.sunDir);
    this.fog.ensureMap(map);

    // 2. Sync 3D Camera & texel-snapped Sun Shadow Frustum (15 Hz smooth shadow cadence, instant on camera pan!)
    this.cam3d.syncFromState(cam, map);
    const shadowMoved = this.env.updateShadowFocus(this.cam3d.target.x, this.cam3d.target.y, this.cam3d.target.z);
    this.frameCounter++;
    if (shadowMoved || this.frameCounter % 4 === 0 || this.frameCounter <= 2) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    const playersById = this.playersById;
    playersById.clear();
    for (let i = 0; i < snapshot.players.length; i++) {
      const p = snapshot.players[i];
      playersById.set(p.id, p);
    }

    // 3. Process newly arrived combat/economy/water effects once (skip offscreen particles for 60 FPS skirmishes!)
    for (const fx of snapshot.effects) {
      if (this.seenEffects.has(fx.id)) continue;
      this.seenEffects.add(fx.id);
      const distCam = Math.hypot(fx.x - cam.worldX, fx.y - cam.worldY);
      const nearCam = distCam < 24;
      const h = this.terrain.sampleHeight(fx.x, fx.y);
      if (fx.kind === 'slash') {
        if (nearCam) {
          this.vfx.emitCombatSparks(fx.x, h, fx.y, 4);
          if (distCam < 18) {
            const pan = Math.max(-0.85, Math.min(0.85, (fx.x - cam.worldX - (fx.y - cam.worldY)) * 0.06));
            soundEngine.play('sword', pan);
          }
        }
      } else if (fx.kind === 'blood_splat') {
        if (nearCam) this.vfx.emitBloodBurst(fx.x, h, fx.y, 3, false);
      } else if (fx.kind === 'muzzle_flash') {
        if (nearCam) this.vfx.emitGunpowderSmoke(fx.x, h, fx.y, fx.radius > 0.8);
      } else if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
        if (nearCam) {
          this.vfx.emitGunpowderSmoke(fx.x, h, fx.y, true);
          this.vfx.emitCombatSparks(fx.x, h, fx.y, 8, '#ff9832');
        }
        this.water.injectImpulse(fx.x, fx.y, 0.65, 1.35);
      } else if (fx.kind === 'water_splash') {
        this.water.injectImpulse(fx.x, fx.y, 0.42, 1.05);
      } else if (fx.kind === 'wood_chips') {
        if (nearCam) {
          this.vfx.emitCombatSparks(fx.x, h, fx.y, 4, '#d49a52');
          this.vfx.emitLeafBurst(fx.x, h, fx.y, 3, false);
        }
      } else if (fx.kind === 'tree_fall') {
        if (nearCam) {
          this.vfx.emitLeafBurst(fx.x, h, fx.y, 10, true);
          this.vfx.emitMovementDust(fx.x, h, fx.y, 1.15, this.getTerrainAt(map, fx.x, fx.y), 0, 0);
        }
      } else if (fx.kind === 'mine_sparks') {
        if (nearCam) this.vfx.emitCombatSparks(fx.x, h, fx.y, 5, fx.color);
      } else if (fx.kind === 'unit_death') {
        const uType = (fx.label ?? '').split('|')[0] as keyof typeof UNITS;
        const uDef = UNITS[uType];
        if (uDef?.domain === 'water') {
          if (nearCam) this.vfx.emitGunpowderSmoke(fx.x, WATER_Y, fx.y, true);
          this.water.injectImpulse(fx.x, fx.y, 0.78, 1.65);
        } else if (uDef?.branch === 'gajabala') {
          if (nearCam) {
            this.vfx.emitMovementDust(fx.x, h, fx.y, 1.8, this.getTerrainAt(map, fx.x, fx.y), 0, 0);
            this.vfx.emitBloodBurst(fx.x, h, fx.y, 6, true);
          }
        } else if (uDef?.branch !== 'yantra') {
          if (nearCam) this.vfx.emitBloodBurst(fx.x, h, fx.y, 5, true);
        }
      }
    }
    if (this.seenEffects.size > 600) {
      this.seenEffects.clear();
      for (const fx of snapshot.effects) this.seenEffects.add(fx.id);
    }

    const selectedAttackTargets = this.selectedAttackTargets;
    selectedAttackTargets.clear();
    if (overlay.selectedUnitIds.size > 0) {
      for (let i = 0; i < snapshot.units.length; i++) {
        const u = snapshot.units[i];
        if (
          overlay.selectedUnitIds.has(u.id) &&
          (u.order.type === 'attack_unit' || u.order.type === 'attack_building') &&
          u.order.targetId
        ) {
          selectedAttackTargets.add(u.order.targetId);
        }
      }
    }

    // 4. Update all 3D World Subsystems!
    const benchOn = Boolean((window as unknown as { __SAMRAJYA_BENCH__?: boolean }).__SAMRAJYA_BENCH__);
    const t0 = benchOn ? performance.now() : 0;
    this.terrain.update(this.animTime, snapshot.buildings);
    const t1 = benchOn ? performance.now() : 0;
    this.water.update(dtSec, this.animTime, cam.zoom, map, snapshot.units, snapshot.resources, cam.worldX, cam.worldY);
    const t2 = benchOn ? performance.now() : 0;
    this.buildings.sync(snapshot.buildings, playersById, this.terrain, this.animTime, this.cam3d.camera);
    const t3 = benchOn ? performance.now() : 0;
    this.props.sync(snapshot.resources, map.preset, this.terrain, this.animTime, snapshot.timeSec, map.width, map.height, this.cam3d.camera);
    const t4 = benchOn ? performance.now() : 0;
    this.units.sync(
      snapshot.units,
      playersById,
      this.terrain,
      overlay.selectedUnitIds,
      overlay.hoveredUnitId,
      selectedAttackTargets,
      this.animTime,
      snapshot.timeSec,
      dtSec,
      (u, ux, uz, dx, dz) => {
        const def = UNITS[u.type];
        const terr = this.getTerrainAt(map, ux, uz);
        const h = this.terrain.sampleHeight(ux, uz);
        const sc = def.branch === 'gajabala' ? 1.35 : def.branch === 'ashvarohi' || u.type === 'zamburak' ? 0.92 : 0.55;
        this.vfx.emitMovementDust(ux, h, uz, sc, def.domain === 'water' ? 'water' : terr, dx, dz);
      },
      (u, fx, fz) => {
        const h = this.terrain.sampleHeight(fx, fz);
        const col = u.gatherKind === 'gold_mine' ? '#ffe052' : u.gatherKind === 'stone_quarry' ? '#d4d0c8' : '#b88244';
        this.vfx.emitCombatSparks(fx, h, fz, 4, col);
        if (Math.hypot(fx - cam.worldX, fz - cam.worldY) < 14) {
          const pan = Math.max(-0.8, Math.min(0.8, (fx - cam.worldX - (fz - cam.worldY)) * 0.06));
          if (u.animState === 'build') soundEngine.play('build', pan);
          else if (u.gatherKind === 'gold_mine' || u.gatherKind === 'stone_quarry') soundEngine.play('mine', pan);
          else if (u.gatherKind === 'teak_forest') soundEngine.play('chop', pan);
        }
      },
      (_u, sx, sy, sz, yaw, comboIdx) => {
        this.vfx.emitSlashArc(sx, sy, sz, yaw, comboIdx);
      },
      this.cam3d.camera,
    );
    const t5 = benchOn ? performance.now() : 0;
    this.vfx.syncProjectilesAndEffects(
      snapshot.projectiles,
      snapshot.effects,
      this.terrain,
      map,
      snapshot.timeSec,
      dtSec,
      this.cam3d.camera,
    );
    const t6 = benchOn ? performance.now() : 0;
    this.fog.update(this.lastFog, dtSec);
    const t7 = benchOn ? performance.now() : 0;

    // 3D Multi-Tile Dragged Wall Line Preview OR Single Building Placement Ghost (Bright Red + Wireframe when blocked!)
    const wallLine = overlay.wallLinePreview;
    if (wallLine && wallLine.length > 0) {
      this.ghostMesh.visible = false;
      this.ghostOutline.visible = false;
      this.wallGhostGroup.visible = true;
      while (this.wallGhostPool.length < wallLine.length) {
        const m = new THREE.Mesh(this.wallGhostGeom, this.wallValidMat);
        this.wallGhostPool.push(m);
        this.wallGhostGroup.add(m);
      }
      for (let i = 0; i < this.wallGhostPool.length; i++) {
        const m = this.wallGhostPool[i];
        if (i < wallLine.length) {
          const wt = wallLine[i];
          const cx = wt.tileX + 0.5;
          const cz = wt.tileY + 0.5;
          m.visible = true;
          m.position.set(cx, this.terrain.sampleHeight(cx, cz) + 0.16, cz);
          m.material = wt.valid ? this.wallValidMat : this.wallInvalidMat;
        } else {
          m.visible = false;
        }
      }
    } else if (overlay.buildPlacement) {
      this.wallGhostGroup.visible = false;
      const def = BUILDINGS[overlay.buildPlacement.buildingType];
      const cx = overlay.buildPlacement.tileX + def.size * 0.5;
      const cz = overlay.buildPlacement.tileY + def.size * 0.5;
      const h = def.isDock ? WATER_Y + 0.12 : this.terrain.sampleHeight(cx, cz) + 0.12;
      this.ghostMesh.visible = true;
      this.ghostMesh.position.set(cx, h, cz);
      this.ghostMesh.scale.set(def.size * 0.96, 1, def.size * 0.96);
      const valid = overlay.buildPlacement.valid;
      (this.ghostMesh.material as THREE.MeshBasicMaterial).color.set(valid ? '#5df07d' : '#ff3030');
      (this.ghostMesh.material as THREE.MeshBasicMaterial).opacity = valid ? 0.46 : 0.66;

      this.ghostOutline.visible = true;
      this.ghostOutline.position.set(cx, h + 0.03, cz);
      this.ghostOutline.scale.set(def.size * 0.98, 1, def.size * 0.98);
      (this.ghostOutline.material as THREE.LineBasicMaterial).color.set(valid ? '#9affaf' : '#ff6b6b');
    } else {
      this.ghostMesh.visible = false;
      this.ghostOutline.visible = false;
      this.wallGhostGroup.visible = false;
    }

    // Grounded 3D selection/hover outline hugging the terrain around selected/hovered building!
    // Enemy building hovered with army selected glows bright crimson; friendly garrisonable TC/Burj glows azure-gold!
    const hlBldId = overlay.selectedBuildingId ?? overlay.hoveredBuildingId;
    const hlBld = hlBldId !== null ? snapshot.buildings.find((b) => b.id === hlBldId) : undefined;
    if (hlBld) {
      const cx = hlBld.tileX + hlBld.size * 0.5;
      const cz = hlBld.tileY + hlBld.size * 0.5;
      const h = hlBld.type === 'bandar' ? WATER_Y + 0.08 : this.terrain.sampleHeight(cx, cz) + 0.08;
      this.bldSelectMesh.visible = true;
      this.bldSelectMesh.position.set(cx, h, cz);
      this.bldSelectMesh.scale.set(hlBld.size, 1, hlBld.size);
      const lMat = this.bldSelectMesh.material as THREE.LineBasicMaterial;
      const viewerTeam = playersById.get(viewerPlayerId)?.team ?? 1;
      const hlTeam = playersById.get(hlBld.ownerId)?.team ?? -1;
      const isEnemy = hlTeam !== viewerTeam;
      const isGarrisonHover =
        !isEnemy &&
        overlay.selectedUnitIds.size > 0 &&
        hlBld.built &&
        (BUILDINGS[hlBld.type].garrisonCapacity ?? 0) > hlBld.garrisonedCount;
      lMat.color.set(
        isEnemy
          ? '#ff4545'
          : isGarrisonHover
            ? '#52d6ff'
            : overlay.selectedBuildingId === hlBld.id
              ? '#ffe066'
              : '#fff0c2',
      );
      lMat.opacity = overlay.selectedBuildingId === hlBld.id || isEnemy || isGarrisonHover ? 0.95 : 0.55;
    } else {
      this.bldSelectMesh.visible = false;
    }

    // 5. Render the Full 3D PBR World via WebGL2!
    const t8 = benchOn ? performance.now() : 0;
    this.renderer.render(this.scene, this.cam3d.camera);
    const t9 = benchOn ? performance.now() : 0;

    // 6. Render Crisp Retina 2D Tactical HUD Overlay (Health bars, drag-box, order rings, tooltips, popups!)
    this.drawTacticalOverlay2D(hudCtx, map, snapshot, playersById, viewerPlayerId, cam, overlay);
    if (benchOn) {
      const t10 = performance.now();
      const w = window as unknown as { __SAMRAJYA_PERF_FRAMES__?: unknown[] };
      if (!w.__SAMRAJYA_PERF_FRAMES__) w.__SAMRAJYA_PERF_FRAMES__ = [];
      w.__SAMRAJYA_PERF_FRAMES__.push({
        terrainMs: t1 - t0,
        waterMs: t2 - t1,
        buildingsMs: t3 - t2,
        propsMs: t4 - t3,
        unitsMs: t5 - t4,
        vfxMs: t6 - t5,
        fogMs: t7 - t6,
        webglRenderMs: t9 - t8,
        hud2dMs: t10 - t9,
        totalMs: t10 - t0,
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        unitsCount: snapshot.units.length,
        buildingsCount: snapshot.buildings.length,
        resourcesCount: snapshot.resources.length,
      });
    }
  }

  private drawTacticalOverlay2D(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    snapshot: GameSnapshot,
    playersById: Map<number, PlayerState>,
    viewerPlayerId: number,
    cam: CameraState,
    overlay: RenderOverlayState,
  ): void {
    ctx.clearRect(0, 0, cam.viewWidth, cam.viewHeight);
    // In-place compaction of expired order indicators (zero array allocation!)
    let oiW = 0;
    for (let i = 0; i < this.orderIndicators.length; i++) {
      const ind = this.orderIndicators[i];
      if (this.animTime - ind.createdAt < ind.duration) {
        this.orderIndicators[oiW++] = ind;
      }
    }
    this.orderIndicators.length = oiW;

    const baolis = this.baolisBuf;
    baolis.length = 0;
    for (let i = 0; i < snapshot.buildings.length; i++) {
      const b = snapshot.buildings[i];
      if (b.built && b.type === 'baoli') baolis.push(b);
    }

    // A. Right-click Order Indicators (crisp AoE green/gold/red chevrons & rings!)
    for (const ind of this.orderIndicators) {
      const t = (this.animTime - ind.createdAt) / ind.duration;
      const h = Math.max(WATER_Y, this.terrain.sampleHeight(ind.x, ind.y));
      const sp = this.cam3d.projectWorldToScreen(ind.x, ind.y, h, cam);
      if (!sp.visible) continue;
      const sc = this.cam3d.getScreenScaleAt(ind.x, ind.y, h, cam);

      ctx.save();
      ctx.globalAlpha = 1 - t * t;
      const col =
        ind.kind === 'attack_move' || ind.kind === 'attack_target'
          ? '#ff4545'
          : ind.kind === 'gather' || ind.kind === 'rally' || ind.kind === 'build'
            ? '#ffd94a'
            : '#64f288';
      const r = (24 * (1 - t * 0.55) + 5) * sc;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6 * sc;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (ind.kind === 'move' || ind.kind === 'rally') {
        const drop = (1 - t) * 18 * sc;
        ctx.beginPath();
        ctx.moveTo(sp.x - 7 * sc, sp.y - 11 * sc - drop);
        ctx.lineTo(sp.x, sp.y - 3 * sc - drop);
        ctx.lineTo(sp.x + 7 * sc, sp.y - 11 * sc - drop);
        ctx.stroke();
      }
      ctx.restore();
    }

    // B. Selected Building Rally Flag & Baoli Irrigation Aura + Building Health/Build Progress Bars & Labels!
    for (let bi = 0; bi < snapshot.buildings.length; bi++) {
      const b = snapshot.buildings[bi];
      const selected = overlay.selectedBuildingId === b.id;
      const hovered = overlay.hoveredBuildingId === b.id;
      const needsBar = selected || hovered || !b.built || b.hp < b.maxHp;
      const needsLabel = selected || b.isKeyObjective || b.type === 'wonder' || b.garrisonedCount > 0 || b.townBellActive;
      if (!needsBar && !needsLabel) continue;
      const cx = b.tileX + b.size * 0.5;
      const cz = b.tileY + b.size * 0.5;
      const baseH = b.type === 'bandar' ? WATER_Y : this.terrain.sampleHeight(cx, cz);

      if (selected && b.ownerId === viewerPlayerId && BUILDINGS[b.type].trains) {
        const p0 = this.cam3d.projectWorldToScreen(cx, cz, baseH + 0.2, cam);
        const rh = Math.max(WATER_Y, this.terrain.sampleHeight(b.rallyX, b.rallyY));
        const p1 = this.cam3d.projectWorldToScreen(b.rallyX, b.rallyY, rh + 0.1, cam);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 217, 102, 0.78)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y - 18);
        ctx.lineTo(p1.x + 12, p1.y - 14);
        ctx.lineTo(p1.x, p1.y - 9);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (selected || hovered || !b.built || b.hp < b.maxHp) {
        const topY =
          baseH +
          (b.type === 'wonder'
            ? 6.6
            : b.type === 'castle'
              ? 5.2
              : b.type === 'rajadhani' || b.type === 'burj'
                ? 4.1
                : 2.8);
        const tp = this.cam3d.projectWorldToScreen(cx, cz, topY, cam);
        if (tp.visible) {
          const barW = Math.max(44, b.size * 22);
          this.drawHealthBar2D(ctx, tp.x, tp.y, barW, b.hp / Math.max(1, b.maxHp), !b.built ? b.buildProgress : undefined);
        }
      }

      if (selected || b.isKeyObjective || b.type === 'wonder' || b.garrisonedCount > 0 || b.townBellActive) {
        const lp = this.cam3d.projectWorldToScreen(cx, cz, baseH + 0.1, cam);
        if (lp.visible) {
          const cap = BUILDINGS[b.type].garrisonCapacity ?? 0;
          const bOwner = playersById.get(b.ownerId);
          const bCiv = bOwner ? CIVILIZATIONS[bOwner.civ] : undefined;
          const displayName =
            b.type === 'wonder' && bCiv
              ? bCiv.wonderName
              : b.type === 'castle' && bCiv
                ? bCiv.castleName
                : b.type === 'mandir' && bCiv
                  ? bCiv.templeName
                  : BUILDINGS[b.type].name;
          const garrisonTag =
            cap > 0 && (b.garrisonedCount > 0 || b.townBellActive)
              ? ` ${b.townBellActive ? '🔔' : '🛡'}${b.garrisonedCount}/${cap}`
              : '';
          const label = `${b.isKeyObjective || b.type === 'wonder' ? '★ ' : ''}${displayName}${garrisonTag}`;
          ctx.save();
          ctx.font = '700 11.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(10, 7, 4, 0.94)';
          ctx.lineWidth = 3.2;
          ctx.strokeText(label, lp.x, lp.y + 24);
          ctx.fillStyle = b.townBellActive ? '#ffb84d' : b.isKeyObjective || b.type === 'wonder' ? '#ffd96b' : '#fff5d6';
          ctx.fillText(label, lp.x, lp.y + 24);
          ctx.restore();
        }
      }
    }

    // C. Hovered Resource Highlight Ring (ONLY when Kisan / Boat / Vaidya can gather it!)
    if (overlay.hoveredResourceId !== null) {
      const hr = snapshot.resources.find((r) => r.id === overlay.hoveredResourceId);
      if (hr) {
        const rh = hr.kind === 'fish_shoal' || hr.kind === 'shore_fish' ? WATER_Y : this.terrain.sampleHeight(hr.x, hr.y);
        const sp = this.cam3d.projectWorldToScreen(hr.x, hr.y, rh + 0.08, cam);
        const sc = this.cam3d.getScreenScaleAt(hr.x, hr.y, rh, cam);
        ctx.save();
        ctx.strokeStyle = hr.kind === 'shore_fish' || hr.kind === 'fish_shoal' ? '#70eef5' : '#ffe066';
        ctx.fillStyle = hr.kind === 'shore_fish' || hr.kind === 'fish_shoal' ? 'rgba(112, 238, 245, 0.16)' : 'rgba(255, 224, 102, 0.16)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, 20 * sc, 11 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // D. Unit Health Bars, Kisan Carry Readouts & Hero Nameplates (skip off-screen & cap unselected damaged clutter!)
    const visUnits = this.units.visibleUnitIds;
    let ambientBarsDrawn = 0;
    for (let ui = 0; ui < snapshot.units.length; ui++) {
      const u = snapshot.units[ui];
      const sel = overlay.selectedUnitIds.has(u.id);
      const hov = overlay.hoveredUnitId === u.id;
      const isPriority = sel || hov || Boolean(u.isHero);
      const showHp = isPriority || u.hp < u.maxHp;
      if (!showHp || !visUnits.has(u.id)) continue;
      if (!isPriority) {
        if (ambientBarsDrawn >= 90) continue;
        ambientBarsDrawn++;
      }

      const rig = this.units.rigs.get(u.id);
      const ux = rig ? rig.x : u.x;
      const uz = rig ? rig.z : u.y;
      const def = UNITS[u.type];
      const baseH = def.domain === 'water' ? WATER_Y : this.terrain.sampleHeight(ux, uz);

      const topOff = def.branch === 'gajabala' ? 2.15 : def.branch === 'ashvarohi' || u.type === 'zamburak' ? 1.55 : def.domain === 'water' ? 1.5 : 1.15;
      const sp = this.cam3d.projectWorldToScreen(ux, uz, baseH + topOff, cam);
      if (!sp.visible || sp.x < -60 || sp.x > cam.viewWidth + 60 || sp.y < -40 || sp.y > cam.viewHeight + 40) continue;

      this.drawHealthBar2D(ctx, sp.x, sp.y, def.branch === 'gajabala' ? 40 : 28, u.hp / Math.max(1, u.maxHp));

      // Show explicit resource carry bar + numeric count (e.g. "7/12 Food") on selected/hovered Kisans & Fishing Boats!
      if ((def.canGather || def.isFishGatherer) && (sel || hov) && u.ownerId === viewerPlayerId) {
        const ownerP = playersById.get(u.ownerId);
        const cap = def.isFishGatherer ? 18 : ownerP?.techs.includes('ayyavole_guilds') ? 16 : 12;
        const carryRes = u.carryAmount >= 0.05 && u.carryType ? u.carryType : u.lastGatherResource;
        if (u.carryAmount >= 0.05 || u.animState === 'gather' || u.returningToDropoff) {
          const carryCol: Record<'food' | 'wood' | 'gold' | 'stone', string> = {
            food: '#f5b841',
            wood: '#7dd45b',
            gold: '#ffe052',
            stone: '#cfd6de',
          };
          const resName: Record<'food' | 'wood' | 'gold' | 'stone', string> = {
            food: 'Food',
            wood: 'Wood',
            gold: 'Gold',
            stone: 'Stone',
          };
          const ratio = Math.max(0, Math.min(1, u.carryAmount / cap));
          const amt = Math.min(cap, Math.floor(u.carryAmount + 0.001));
          const col = carryRes ? carryCol[carryRes] : '#e8c468';
          const cw = 32;
          ctx.save();
          ctx.fillStyle = 'rgba(12, 9, 6, 0.88)';
          ctx.fillRect(sp.x - cw * 0.5 - 1, sp.y + 6, cw + 2, 5);
          ctx.fillStyle = col;
          ctx.fillRect(sp.x - cw * 0.5, sp.y + 7, cw * ratio, 3);
          const lbl = carryRes ? `${amt}/${cap} ${resName[carryRes]}` : `${amt}/${cap}`;
          ctx.font = '700 10.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(10, 7, 4, 0.95)';
          ctx.lineWidth = 3;
          ctx.strokeText(lbl, sp.x, sp.y - 4);
          ctx.fillStyle = col;
          ctx.fillText(lbl, sp.x, sp.y - 4);
          ctx.restore();
        }
      }

      if (u.heroName) {
        ctx.save();
        ctx.font = '700 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(10, 7, 4, 0.94)';
        ctx.lineWidth = 3;
        ctx.strokeText(`♛ ${u.heroName}`, sp.x, sp.y - 7);
        ctx.fillStyle = '#ffe066';
        ctx.fillText(`♛ ${u.heroName}`, sp.x, sp.y - 7);
        ctx.restore();
      }
    }

    // E. Floating Economy Drop-Off, Sheep Claim & Tactical Ability Popups (NEVER show enemy resource numbers!)
    let popupsDrawn = 0;
    for (let fi = 0; fi < snapshot.effects.length; fi++) {
      const fx = snapshot.effects[fi];
      if (!fx.label || fx.kind === 'unit_death') continue;
      if (fx.ownerId !== undefined && fx.ownerId !== viewerPlayerId) continue;
      const age = snapshot.timeSec - fx.createdAt;
      if (age < 0 || age > fx.duration) continue;
      if (popupsDrawn >= 16) break;
      const t = age / fx.duration;
      const h = this.terrain.sampleHeight(fx.x, fx.y);
      const yLift = fx.kind === 'ping' || fx.kind === 'era_up' ? 3.9 : 1.4;
      const sp = this.cam3d.projectWorldToScreen(fx.x, fx.y, h + yLift, cam);
      if (!sp.visible || sp.x < -80 || sp.x > cam.viewWidth + 80 || sp.y < -40 || sp.y > cam.viewHeight + 40) continue;
      popupsDrawn++;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.font = fx.kind === 'resource_dropoff' ? '800 13px system-ui, sans-serif' : '800 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(10, 7, 4, 0.94)';
      ctx.lineWidth = 3.4;
      ctx.strokeText(fx.label, sp.x, sp.y - t * 28);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.label, sp.x, sp.y - t * 28);
      ctx.restore();
    }

    // F. Selection Drag-Box
    if (overlay.dragBox) {
      const { x0, y0, x1, y1 } = overlay.dragBox;
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      ctx.save();
      ctx.fillStyle = 'rgba(242, 201, 76, 0.16)';
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.6;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // F2. Crisp Placement Status / Dragged Wall Cost Label near cursor!
    if (overlay.mouseScreen) {
      if (overlay.wallLinePreview && overlay.wallLinePreview.length > 0) {
        const validCnt = overlay.wallLinePreview.filter((w) => w.valid).length;
        const blockedCnt = overlay.wallLinePreview.length - validCnt;
        const label =
          validCnt > 0
            ? `Durga Wall ×${validCnt} (${validCnt * 12} Stone)${blockedCnt > 0 ? ` · ${blockedCnt} blocked` : ''}`
            : '✕ Blocked — Cannot build wall here';
        ctx.save();
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        const lx = Math.min(overlay.mouseScreen.x + 18, cam.viewWidth - 240);
        const ly = Math.max(56, overlay.mouseScreen.y - 14);
        ctx.strokeStyle = 'rgba(10, 7, 4, 0.95)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = validCnt > 0 ? '#ffe066' : '#ff5e5e';
        ctx.fillText(label, lx, ly);
        ctx.restore();
      } else if (overlay.buildPlacement && !overlay.buildPlacement.valid) {
        const lx = Math.min(overlay.mouseScreen.x + 18, cam.viewWidth - 200);
        const ly = Math.max(56, overlay.mouseScreen.y - 14);
        ctx.save();
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(10, 7, 4, 0.95)';
        ctx.lineWidth = 3.2;
        ctx.strokeText('✕ Blocked — Cannot Build Here', lx, ly);
        ctx.fillStyle = '#ff5e5e';
        ctx.fillText('✕ Blocked — Cannot Build Here', lx, ly);
        ctx.restore();
      }
    }

    // G. Hover Context Tooltip
    this.drawHoverTooltip(ctx, snapshot, playersById, viewerPlayerId, overlay, baolis);
    void map;
  }

  private drawHealthBar2D(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    ratio: number,
    buildProg?: number,
  ): void {
    const r = Math.max(0, Math.min(1, ratio));
    ctx.fillStyle = 'rgba(12, 9, 6, 0.85)';
    ctx.fillRect(x - w * 0.5 - 1, y - 1, w + 2, 6);
    ctx.fillStyle = r > 0.5 ? '#5ae06c' : r > 0.25 ? '#f5b942' : '#f24c44';
    ctx.fillRect(x - w * 0.5, y, w * r, 4);

    if (buildProg !== undefined) {
      ctx.save();
      const bp = Math.max(0, Math.min(1, buildProg));
      ctx.fillStyle = 'rgba(12, 9, 6, 0.85)';
      ctx.fillRect(x - w * 0.5 - 1, y + 6, w + 2, 5);
      ctx.fillStyle = '#57d4ff';
      ctx.fillRect(x - w * 0.5, y + 7, w * bp, 3);
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(10, 7, 4, 0.94)';
      ctx.lineWidth = 3;
      ctx.strokeText(`${Math.round(bp * 100)}%`, x, y - 5);
      ctx.fillStyle = '#8ae6ff';
      ctx.fillText(`${Math.round(bp * 100)}%`, x, y - 5);
      ctx.restore();
    }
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
        } else if (u.ownerId === viewerPlayerId && (uDef.canGather || uDef.isFishGatherer)) {
          const ownerP = playersById.get(u.ownerId);
          const cap = uDef.isFishGatherer ? 18 : ownerP?.techs.includes('ayyavole_guilds') ? 16 : 12;
          const amt = Math.min(cap, Math.floor(u.carryAmount + 0.001));
          const resNames: Record<'food' | 'wood' | 'gold' | 'stone', string> = {
            food: 'Anna (Food)',
            wood: 'Kashtha (Wood)',
            gold: 'Suvarna (Gold)',
            stone: 'Shila (Stone)',
          };
          title = uDef.name;
          sub =
            u.carryAmount >= 0.05 && u.carryType
              ? `Carrying ${amt} / ${cap} ${resNames[u.carryType]} · HP ${Math.ceil(u.hp)}/${u.maxHp}`
              : `Satchel: 0 / ${cap} · HP ${Math.ceil(u.hp)}/${u.maxHp}`;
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
        const bOwner = playersById.get(b.ownerId);
        const bCiv = bOwner ? CIVILIZATIONS[bOwner.civ] : undefined;
        const civBuildingName =
          b.type === 'wonder' && bCiv
            ? bCiv.wonderName
            : b.type === 'castle' && bCiv
              ? bCiv.castleName
              : b.type === 'mandir' && bCiv
                ? bCiv.templeName
                : def.name;
        if (def.isFarm && b.ownerId === viewerPlayerId) {
          const cx = b.tileX + b.size * 0.5;
          const cy = b.tileY + b.size * 0.5;
          const irrigated = baolis.some(
            (bl) => bl.ownerId === b.ownerId && Math.hypot(bl.tileX + 1 - cx, bl.tileY + 1 - cy) <= 9.5,
          );
          title = `Khet Farm ${irrigated ? '(Eri Irrigated ★)' : ''}`;
          sub = `${Math.ceil(b.farmFoodLeft ?? 0)} Anna food remaining`;
        } else if (b.ownerId === viewerPlayerId && (def.garrisonCapacity ?? 0) > 0 && b.built) {
          title = `${civBuildingName} (🛡 ${b.garrisonedCount}/${def.garrisonCapacity} Garrisoned)`;
          sub =
            overlay.selectedUnitIds.size > 0
              ? def.dropoffFor
                ? 'Right-click to drop off resources · Shift+Right-click (or T) to garrison inside'
                : 'Shift+Right-click (or T) to garrison units inside for shelter & extra arrows'
              : b.type === 'rajadhani'
                ? 'Click to select · Press B for Town Bell · Press G/U or click unit tiles to Ungarrison'
                : 'Click to select · Press G/U or click unit tiles to Ungarrison';
        } else if (b.ownerId !== viewerPlayerId) {
          title = `${civBuildingName} (${bOwner?.name ?? 'Enemy'})`;
          sub = `HP ${Math.ceil(b.hp)}/${b.maxHp} · Right-click to siege`;
        } else if (b.type === 'wonder' || b.type === 'mandir') {
          title = civBuildingName;
          sub = b.type === 'wonder' ? bCiv?.wonderSubtitle ?? def.subtitle : def.subtitle;
        }
      }
    }

    if (!title) return;
    const mx = Math.min(overlay.mouseScreen.x + 18, ctx.canvas.clientWidth - 280);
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

  private getTerrainAt(map: MapGrid, x: number, y: number) {
    const tx = Math.max(0, Math.min(map.width - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(map.height - 1, Math.floor(y)));
    return map.tiles[ty * map.width + tx]?.terrain ?? 'grass';
  }

  dispose(): void {
    this.terrain.dispose();
    this.water.dispose();
    this.buildings.dispose();
    this.props.dispose();
    this.units.dispose();
    this.vfx.dispose();
    this.fog.dispose();
    this.env.dispose();
    this.wallGhostGeom.dispose();
    this.wallValidMat.dispose();
    this.wallInvalidMat.dispose();
    this.ghostMesh.geometry.dispose();
    (this.ghostMesh.material as THREE.Material).dispose();
    this.ghostOutline.geometry.dispose();
    (this.ghostOutline.material as THREE.Material).dispose();
    this.renderer.dispose();
  }
}
