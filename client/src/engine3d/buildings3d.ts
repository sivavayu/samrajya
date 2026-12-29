import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BUILDINGS,
  CIVILIZATIONS,
  type BuildingState,
  type CivId,
  type EraNumber,
  type PlayerState,
} from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import { mergeArchitecturalMeshesByTexture, mergeStaticMeshesByMaterial } from './meshMerge3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

interface BuildingInstance3D {
  id: number;
  key: string;
  root: THREE.Group;
  monumentGroup: THREE.Group;
  scaffoldGroup: THREE.Group | null;
  clipPlane: THREE.Plane;
  bannerOffsets: Array<{ x: number; y: number; z: number }>;
  teamColor: string;
  hoistBlock: THREE.Mesh | null;
  glowHalos: THREE.Mesh[];
  baseY: number;
  maxHeight: number;
  wasBuilt: boolean;
}

interface BuiltBuildingTemplate {
  monumentTemplate: THREE.Group;
  bannerOffsets: Array<{ x: number; y: number; z: number }>;
  maxHeight: number;
}

/**
 * Full 3D PBR Medieval Indian Architecture Engine:
 * - All 20 building types across 7 authentic Indian civilization architectural styles
 *   (Chola Dravidian Vimana, Rajput Mewar Chhatri, Mughal Marble Onion Dome & Minarets,
 *   Vijayanagara Mandapa, Sultanate Ribbed Dome, Maratha Basalt Hill-Fort, and
 *   Kakatiya Star-Plan Granite & Kala Thoranam).
 * - 7 Historically Accurate Regional Temples (Mandir/Madrasa), 7 Civilization Castles,
 *   and 7 Iconic Historical Wonders (Brihadeeswarar, Vijaya Stambha, Qutb Minar,
 *   Vittala Stone Chariot, Taj Mahal, Raigad Nagarkhana, Ramappa Temple & Kala Thoranam).
 * - True Era 1 -> Era 4 + Tech (shilpa_masonry, eri_hydraulics) visual evolution.
 * - Real 3D brick-by-brick rising construction via hardware clipping plane + 3D bamboo scaffolding.
 */
export class Buildings3DManager {
  readonly group = new THREE.Group();
  private instances = new Map<number, BuildingInstance3D>();
  private builtTemplates = new Map<string, BuiltBuildingTemplate>();
  private sharedMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private mergedPbrMats = new Map<string, THREE.MeshStandardMaterial>();
  private sharedBasicMats = new Map<string, THREE.MeshBasicMaterial>();
  private sharedGeoms = new Map<string, THREE.BufferGeometry>();
  private sharedGeomSet = new Set<THREE.BufferGeometry>();
  private templateGeomSet = new Set<THREE.BufferGeometry>();
  private aliveIds = new Set<number>();
  private baolisBuf: BuildingState[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMat = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();

  // Single GPU InstancedMesh for ALL fluttering flags across ALL buildings (0 per-building flag draw calls!)
  private bannerWindUniform = { value: 0 };
  private bannerGeom: THREE.PlaneGeometry;
  private bannerMat: THREE.MeshStandardMaterial;
  private bannerPool: THREE.InstancedMesh | null = null;
  private bannerDummy = new THREE.Object3D();
  private bannerColor = new THREE.Color();
  private bannerCountLast = -1;
  private bannerSigLast = 0;

  // Consolidated static mesh batch across ALL built buildings on the map (50-200 buildings -> ~6 draw calls!)
  private staticBuiltBatch = new THREE.Group();
  private staticBatchDirty = false;
  private hasBuiltBatchOnce = false;
  private lastStaticBatchRebuildAt = -99;

  constructor(private readonly pbr: PbrTextureLibrary) {
    this.group.add(this.staticBuiltBatch);
    this.staticBuiltBatch.matrixAutoUpdate = false;
    this.staticBuiltBatch.updateMatrix();
    this.bannerGeom = new THREE.PlaneGeometry(0.56, 0.28, 3, 1);
    this.bannerGeom.translate(0.28, 0, 0);
    this.bannerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.58,
      side: THREE.DoubleSide,
    });
    const uTime = this.bannerWindUniform;
    this.bannerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBannerTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBannerTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 bOrg = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float tip = clamp(transformed.x / 0.56, 0.0, 1.0);
            transformed.z += sin(uBannerTime * 5.2 + bOrg.x * 1.3 + bOrg.z * 0.9 - tip * 3.2) * 0.12 * tip;
          #endif`,
        );
    };
  }

  private getMat(key: string, factory: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    let m = this.sharedMaterials.get(key);
    if (!m) {
      m = factory();
      this.sharedMaterials.set(key, m);
    }
    return m;
  }

  private getBasicMat(key: string, factory: () => THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
    let m = this.sharedBasicMats.get(key);
    if (!m) {
      m = factory();
      this.sharedBasicMats.set(key, m);
    }
    return m;
  }

  private getGeom(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.sharedGeoms.get(key);
    if (!g) {
      g = factory();
      this.sharedGeoms.set(key, g);
      this.sharedGeomSet.add(g);
    }
    return g;
  }

  /** Build a graceful sculpted Indian Lotus Onion Dome geometry via LatheGeometry */
  private getOnionDomeGeom(): THREE.BufferGeometry {
    return this.getGeom('onion_dome', () => {
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.84, 0.0),
        new THREE.Vector2(0.98, 0.24),
        new THREE.Vector2(1.02, 0.52),
        new THREE.Vector2(0.88, 0.82),
        new THREE.Vector2(0.56, 1.08),
        new THREE.Vector2(0.22, 1.28),
        new THREE.Vector2(0.05, 1.46),
        new THREE.Vector2(0.0, 1.62),
      ];
      return new THREE.LatheGeometry(pts, 20);
    });
  }

  /** Build a curved curvilinear Rajput/North-Indian Nagara Shikhara temple spire via LatheGeometry */
  private getNagaraShikharaGeom(): THREE.BufferGeometry {
    return this.getGeom('nagara_shikhara', () => {
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(1.0, 0.0),
        new THREE.Vector2(0.96, 0.35),
        new THREE.Vector2(0.88, 0.8),
        new THREE.Vector2(0.75, 1.25),
        new THREE.Vector2(0.56, 1.65),
        new THREE.Vector2(0.32, 1.98),
        new THREE.Vector2(0.16, 2.12),
        new THREE.Vector2(0.0, 2.16),
      ];
      return new THREE.LatheGeometry(pts, 12);
    });
  }

  sync(
    buildings: BuildingState[],
    playersById: Map<number, PlayerState>,
    terrain3d: Terrain3D,
    animTime: number,
    camera?: THREE.PerspectiveCamera,
  ): void {
    const aliveIds = this.aliveIds;
    aliveIds.clear();
    this.bannerWindUniform.value = animTime;
    const baolis = this.baolisBuf;
    baolis.length = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.built && b.type === 'baoli') baolis.push(b);
    }

    // Precompute per-player tech flags ONCE per frame instead of 2x Array.includes per building!
    const playerFlags = new Map<number, number>();
    for (const [pid, owner] of playersById) {
      const m = owner.techs.includes('shilpa_masonry') ? 1 : 0;
      const e = owner.techs.includes('eri_hydraulics') ? 2 : 0;
      playerFlags.set(pid, m | e);
    }

    let useFrustum = false;
    if (camera) {
      this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMat);
      useFrustum = true;
    }

    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      aliveIds.add(b.id);
      const owner = playersById.get(b.ownerId);
      const civId: CivId = owner?.civ ?? 'chola';
      const teamColor = owner?.color ?? '#e07a16';
      const era: EraNumber = owner?.era ?? 1;
      const pf = playerFlags.get(b.ownerId) ?? 0;
      const hasMasonry = (pf & 1) !== 0;
      const hasEri = (pf & 2) !== 0;

      const cx = b.tileX + b.size * 0.5;
      const cz = b.tileY + b.size * 0.5;
      let isIrrigated = false;
      if (BUILDINGS[b.type].isFarm && baolis.length > 0) {
        const radSq = hasEri ? 90.25 : 56.25;
        for (let k = 0; k < baolis.length; k++) {
          const bl = baolis[k];
          if (bl.ownerId !== b.ownerId) continue;
          const dx = bl.tileX + bl.size * 0.5 - cx;
          const dz = bl.tileY + bl.size * 0.5 - cz;
          if (dx * dx + dz * dz <= radSq) {
            isIrrigated = true;
            break;
          }
        }
      }

      const variantKey = `${b.type}|${civId}|${teamColor}|e${era}|m${hasMasonry ? 1 : 0}|i${isIrrigated ? 1 : 0}|g${b.gateOpen ? 1 : 0}|b${b.built ? 1 : 0}`;
      let inst = this.instances.get(b.id);

      if (!inst || inst.key !== variantKey) {
        if (inst) {
          if (inst.wasBuilt) this.staticBatchDirty = true;
          this.removeInstance(inst);
        }
        const baseY = b.type === 'bandar' ? WATER_Y : terrain3d.sampleHeight(cx, cz);
        inst = this.createBuilding3D(b, civId, teamColor, era, hasMasonry, isIrrigated, baseY, variantKey);
        this.instances.set(b.id, inst);
        if (b.built) {
          // Mount immediately so newly explored buildings appear on frame 0 with ZERO mergeGeometries hitch;
          // they are then cleanly consolidated into `staticBuiltBatch` on the next debounced pass!
          inst.root.updateMatrixWorld(true);
          this.group.add(inst.root);
          this.staticBatchDirty = true;
        } else {
          this.group.add(inst.root);
        }
      }

      // Shadow-safe generous frustum culling for unfinished buildings & animated glow halos!
      if (!b.built || inst.glowHalos.length > 0) {
        if (useFrustum) {
          this.cullSphere.center.set(cx, inst.baseY + inst.maxHeight * 0.4, cz);
          this.cullSphere.radius = b.size + 7.5;
          if (!this.frustum.intersectsSphere(this.cullSphere)) {
            inst.root.visible = false;
            continue;
          }
          inst.root.visible = true;
        }
      }

      // Live real-time 3D rising construction animation!
      if (!b.built) {
        const prog = Math.max(0.05, Math.min(1, b.buildProgress));
        // Smoothly raise the hardware clipping plane so real 3D masonry rises brick-by-brick!
        inst.clipPlane.constant = inst.baseY - 0.1 + prog * (inst.maxHeight + 0.35);
        if (inst.scaffoldGroup) {
          inst.scaffoldGroup.visible = true;
        }
        if (inst.hoistBlock) {
          const swing = Math.sin(animTime * 2.5 + b.id) * 0.12;
          const lift = (Math.sin(animTime * 1.4 + b.id) * 0.5 + 0.5) * 0.65;
          inst.hoistBlock.position.set(
            b.size * 0.38 + swing,
            0.55 + prog * inst.maxHeight * 0.5 + lift,
            b.size * 0.38,
          );
        }
      } else {
        if (!inst.wasBuilt) {
          inst.wasBuilt = true;
          inst.clipPlane.constant = 9999;
          if (inst.scaffoldGroup) inst.scaffoldGroup.visible = false;
        }
      }

      // Subtle flickering emissive glow halo on Era 4 torches, harbor beacons & forge hearths!
      for (let i = 0; i < inst.glowHalos.length; i++) {
        const halo = inst.glowHalos[i];
        const s = 0.92 + Math.sin(animTime * 13 + b.id * 3 + i * 2.1) * 0.14;
        halo.scale.setScalar(s);
      }
    }

    for (const [id, inst] of this.instances) {
      if (!aliveIds.has(id)) {
        if (inst.wasBuilt) this.staticBatchDirty = true;
        this.removeInstance(inst);
        this.instances.delete(id);
      }
    }

    if (
      this.staticBatchDirty &&
      (!this.hasBuiltBatchOnce || animTime - this.lastStaticBatchRebuildAt >= 1.5)
    ) {
      this.staticBatchDirty = false;
      this.hasBuiltBatchOnce = true;
      this.lastStaticBatchRebuildAt = animTime;
      this.rebuildStaticBuiltBatch();
    }

    // Batch ALL visible building banners into ONE GPU InstancedMesh (re-uploads ONLY when buildings change!)
    let bSig = 2166136261 | 0;
    let totalBanners = 0;
    for (const inst of this.instances.values()) {
      const n = inst.bannerOffsets.length;
      if (n === 0) continue;
      totalBanners += n;
      bSig = Math.imul(bSig ^ (inst.id * 31 + n), 16777619) | 0;
    }
    if (totalBanners !== this.bannerCountLast || bSig !== this.bannerSigLast) {
      this.bannerCountLast = totalBanners;
      this.bannerSigLast = bSig;
      if (totalBanners === 0) {
        if (this.bannerPool) this.bannerPool.visible = false;
      } else {
        if (!this.bannerPool || totalBanners > this.bannerPool.instanceMatrix.count) {
          if (this.bannerPool) {
            this.group.remove(this.bannerPool);
            this.bannerPool.dispose();
          }
          const cap = Math.max(32, Math.ceil(totalBanners * 1.5));
          this.bannerPool = new THREE.InstancedMesh(this.bannerGeom, this.bannerMat, cap);
          this.bannerPool.castShadow = false;
          this.bannerPool.receiveShadow = false;
          this.bannerPool.frustumCulled = false;
          this.bannerPool.matrixAutoUpdate = false;
          this.bannerPool.updateMatrix();
          this.group.add(this.bannerPool);
        }
        const dummy = this.bannerDummy;
        const col = this.bannerColor;
        let idx = 0;
        for (const inst of this.instances.values()) {
          if (inst.bannerOffsets.length === 0) continue;
          const rx = inst.root.position.x;
          const ry = inst.root.position.y;
          const rz = inst.root.position.z;
          col.set(inst.teamColor);
          for (let i = 0; i < inst.bannerOffsets.length; i++) {
            const off = inst.bannerOffsets[i];
            dummy.position.set(rx + off.x, ry + off.y, rz + off.z);
            dummy.rotation.set(0, 0.25, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            this.bannerPool.setMatrixAt(idx, dummy.matrix);
            this.bannerPool.setColorAt(idx, col);
            idx++;
          }
        }
        this.bannerPool.visible = true;
        this.bannerPool.count = idx;
        this.bannerPool.instanceMatrix.needsUpdate = true;
        if (this.bannerPool.instanceColor) this.bannerPool.instanceColor.needsUpdate = true;
      }
    }
  }

  private createBuilding3D(
    b: BuildingState,
    civId: CivId,
    teamColor: string,
    era: EraNumber,
    hasMasonry: boolean,
    isIrrigated: boolean,
    baseY: number,
    key: string,
  ): BuildingInstance3D {
    const civ = CIVILIZATIONS[civId];
    const arch = civ.architecture;
    const root = new THREE.Group();
    const cx = b.tileX + b.size * 0.5;
    const cz = b.tileY + b.size * 0.5;
    root.position.set(cx, baseY, cz);

    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), b.built ? 9999 : baseY + 0.35);

    // Fast O(1) GPU-shared template clone for built buildings (0 new geometry allocations!)
    if (b.built) {
      const cached = this.builtTemplates.get(key);
      if (cached) {
        const monumentGroup = cached.monumentTemplate.clone(true);
        root.add(monumentGroup);
        const glowHalos: THREE.Mesh[] = [];
        root.updateMatrixWorld(true);
        root.matrixAutoUpdate = false;
        monumentGroup.matrixAutoUpdate = false;
        monumentGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            if (obj.userData.isGlowHalo) glowHalos.push(obj);
            else obj.matrixAutoUpdate = false;
          } else {
            obj.matrixAutoUpdate = false;
          }
        });
        return {
          id: b.id,
          key,
          root,
          monumentGroup,
          scaffoldGroup: null,
          clipPlane,
          bannerOffsets: cached.bannerOffsets,
          teamColor,
          hoistBlock: null,
          glowHalos,
          baseY,
          maxHeight: cached.maxHeight,
          wasBuilt: true,
        };
      }
    }

    const monumentGroup = new THREE.Group();
    root.add(monumentGroup);

    const bannerOffsets: Array<{ x: number; y: number; z: number }> = [];
    const glowHalos: THREE.Mesh[] = [];

    // Civilization-authentic PBR materials!
    const useMarble = era >= 3 && (arch === 'mughal_pietradura' || arch === 'sultanate_dome');
    const useRedStone = arch === 'mughal_pietradura' || arch === 'sultanate_dome';
    const useBasalt = arch === 'maratha_bastion' || arch === 'kakatiya_vesara';
    const isKakatiya = arch === 'kakatiya_vesara';
    const wallPbr =
      era === 1
        ? this.pbr.sandstoneAshlar
        : useBasalt
          ? this.pbr.basaltFort
          : useRedStone
            ? this.pbr.redAgraStone
            : this.pbr.sandstoneAshlar;

    const makeClipped = (
      mKey: string,
      params: THREE.MeshStandardMaterialParameters,
    ): THREE.MeshStandardMaterial => {
      if (b.built) {
        return this.getMat(mKey, () => new THREE.MeshStandardMaterial(params));
      }
      return new THREE.MeshStandardMaterial({
        ...params,
        clippingPlanes: [clipPlane],
        clipShadows: true,
      });
    };

    const wallMat = makeClipped(`wall_${civId}_e${era}`, {
      map: wallPbr.map,
      normalMap: wallPbr.normalMap,
      roughnessMap: wallPbr.roughnessMap,
      color:
        era === 1
          ? '#d8c3a0'
          : isKakatiya
            ? '#8b857c'
            : useBasalt
              ? '#b0aaa2'
              : '#ffffff',
      roughness: 0.84,
      metalness: 0.04,
    });

    const darkGraniteMat = makeClipped(`dark_granite_${civId}`, {
      map: this.pbr.basaltFort.map,
      normalMap: this.pbr.basaltFort.normalMap,
      roughnessMap: this.pbr.basaltFort.roughnessMap,
      color: '#5a5652',
      roughness: 0.72,
      metalness: 0.08,
    });

    const redStoneMat = makeClipped(`red_stone_${civId}`, {
      map: this.pbr.redAgraStone.map,
      normalMap: this.pbr.redAgraStone.normalMap,
      roughnessMap: this.pbr.redAgraStone.roughnessMap,
      color: '#c96f53',
      roughness: 0.82,
      metalness: 0.04,
    });

    const buffSandstoneMat = makeClipped(`buff_sandstone_${civId}`, {
      map: this.pbr.sandstoneAshlar.map,
      normalMap: this.pbr.sandstoneAshlar.normalMap,
      roughnessMap: this.pbr.sandstoneAshlar.roughnessMap,
      color: '#dfc092',
      roughness: 0.82,
      metalness: 0.04,
    });

    const terracottaBrickMat = makeClipped(`terra_brick_${civId}`, {
      map: this.pbr.terracottaTiles.map,
      normalMap: this.pbr.terracottaTiles.normalMap,
      color: '#b84c32',
      roughness: 0.76,
      metalness: 0.05,
    });

    const marbleMat = makeClipped(`marble_${civId}_e${era}`, {
      map: this.pbr.makranaMarble.map,
      normalMap: this.pbr.makranaMarble.normalMap,
      roughnessMap: this.pbr.makranaMarble.roughnessMap,
      color: '#fbf7ee',
      roughness: 0.36,
      metalness: 0.06,
    });

    const plinthMat = makeClipped(`plinth_${civId}`, {
      map: this.pbr.basaltFort.map,
      normalMap: this.pbr.basaltFort.normalMap,
      color: '#9e9688',
      roughness: 0.92,
      metalness: 0.03,
    });

    const roofMat = makeClipped(`roof_${civId}_e${era}`, {
      map: this.pbr.terracottaTiles.map,
      normalMap: this.pbr.terracottaTiles.normalMap,
      roughnessMap: this.pbr.terracottaTiles.roughnessMap,
      color:
        era === 1
          ? '#d68f56'
          : arch === 'vijayanagara_mandapa'
            ? '#d94d66'
            : arch === 'sultanate_dome'
              ? '#429ea6'
              : '#e08b52',
      roughness: 0.78,
      metalness: 0.06,
    });

    const woodMat = makeClipped('teak_wood', {
      map: this.pbr.carvedTeak.map,
      normalMap: this.pbr.carvedTeak.normalMap,
      roughnessMap: this.pbr.carvedTeak.roughnessMap,
      roughness: 0.82,
      metalness: 0.04,
    });

    const goldMat = makeClipped('gilded_gold', {
      color: '#f2c14e',
      roughness: 0.22,
      metalness: 0.92,
    });

    const bronzeMat = makeClipped('bronze_cannon', {
      color: '#5a5040',
      roughness: 0.34,
      metalness: 0.86,
    });

    // Weathered historical pigment trim (blends empire color with warm earthy tone so stone cornices look ancient & authentic, never neon plastic!)
    const weatheredTeam = new THREE.Color(teamColor).lerp(new THREE.Color('#6b4c38'), 0.28);
    const teamMat = makeClipped(`team_${teamColor}`, {
      color: weatheredTeam,
      roughness: 0.72,
      metalness: 0.06,
    });
    const corniceStoneMat = makeClipped(`cornice_${civId}_e${era}`, {
      map: wallPbr.map,
      normalMap: wallPbr.normalMap,
      color: useMarble ? '#e8dfd0' : '#cbb694',
      roughness: 0.82,
      metalness: 0.04,
    });

    const darkArchMat = makeClipped('dark_arch', {
      color: '#2e1e12',
      map: this.pbr.carvedTeak.map,
      normalMap: this.pbr.carvedTeak.normalMap,
      roughness: 0.86,
    });

    const addArchedPortal = (w: number, h: number, x: number, y: number, z: number, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;
      // Carved sandstone portal frame + cusped arch lintel + studded teak double-door + brass bosses!
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.12, 0.10), corniceStoneMat);
      frame.castShadow = true;
      frame.receiveShadow = true;
      g.add(frame);
      const archCap = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.54, w * 0.54, 0.11, 12, 1, false, 0, Math.PI), corniceStoneMat);
      archCap.rotation.x = Math.PI * 0.5;
      archCap.rotation.z = -Math.PI * 0.5;
      archCap.position.y = h * 0.42;
      g.add(archCap);
      const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.90, 0.13), darkArchMat);
      door.position.y = -0.02;
      g.add(door);
      for (const sx of [-w * 0.16, w * 0.16]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 5, 8), goldMat);
        ring.position.set(sx, -0.04, 0.075);
        g.add(ring);
      }
      monumentGroup.add(g);
    };

    const addMesh = (
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      cast = true,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      monumentGroup.add(m);
      return m;
    };

    const addGlowHalo = (x: number, y: number, z: number, color: string, radius = 0.28) => {
      const geom = this.getGeom('glow_halo_unit', () => new THREE.SphereGeometry(1, 10, 8));
      const mat = this.getBasicMat(`halo_${color}`, () =>
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const halo = new THREE.Mesh(geom, mat);
      halo.position.set(x, y, z);
      halo.scale.setScalar(radius);
      halo.castShadow = false;
      halo.receiveShadow = false;
      halo.userData.isGlowHalo = true;
      monumentGroup.add(halo);
      glowHalos.push(halo);
    };

    const addBanner = (x: number, y: number, z: number, tall = 1.1) => {
      addMesh(new THREE.CylinderGeometry(0.025, 0.032, tall, 6), woodMat, x, y + tall * 0.5, z);
      addMesh(new THREE.SphereGeometry(0.055, 8, 6), goldMat, x, y + tall + 0.03, z);
      bannerOffsets.push({ x, y: y + tall - 0.16, z });
    };

    const S = b.size;
    let maxHeight = 2.8;

    // Grounded recessed stone foundation plinth extending -0.45 below ground (ZERO floating on slopes!)
    const addGroundedPlinth = (w: number, h: number, d: number) => {
      addMesh(new THREE.BoxGeometry(w, h + 0.45, d), plinthMat, 0, (h - 0.45) * 0.5, 0);
    };

    /**
     * Iconic Telangana Kakatiya Kala Thoranam ceremonial carved stone gateway arch:
     * Twin coupled granite pillars, stepped lotus capitals, ornate double cross-lintels,
     * and sculpted makara crest medallion crowning the lintel!
     */
    const addKalaThoranam = (x: number, y: number, z: number, sc = 1.0, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;
      g.scale.setScalar(sc);
      const stoneM = darkGraniteMat;
      const trimM = buffSandstoneMat;
      // Twin flanking pedestal bases + double carved vertical shafts on each side
      for (const sx of [-0.52, 0.52]) {
        const ped = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.28), stoneM);
        ped.position.set(sx, 0.11, 0);
        ped.castShadow = true;
        ped.receiveShadow = true;
        g.add(ped);
        for (const sub of [-0.075, 0.075]) {
          const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.095, 1.02, 0.12), trimM);
          shaft.position.set(sx + sub, 0.72, 0);
          shaft.castShadow = true;
          g.add(shaft);
        }
        // Stepped bracket capital
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.26), stoneM);
        cap.position.set(sx, 1.24, 0);
        cap.castShadow = true;
        g.add(cap);
      }
      // Twin cantilevered ornate horizontal lintels with curved ends!
      const lintel1 = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.22), trimM);
      lintel1.position.set(0, 1.38, 0);
      lintel1.castShadow = true;
      g.add(lintel1);
      const lintel2 = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.13, 0.18), stoneM);
      lintel2.position.set(0, 1.56, 0);
      lintel2.castShadow = true;
      g.add(lintel2);
      // Center carved stone arch keystone + gilded Kakatiya lotus swan crest!
      const crest = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 7, 14, Math.PI), goldMat);
      crest.position.set(0, 1.62, 0);
      g.add(crest);
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 6), goldMat);
      finial.position.set(0, 1.94, 0);
      g.add(finial);
      // Outer curled makara wing finials on the lintel tips
      for (const ex of [-0.82, 0.82]) {
        const wing = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), trimM);
        wing.position.set(ex, 1.44, 0);
        g.add(wing);
      }
      monumentGroup.add(g);
    };

    if (BUILDINGS[b.type].isFarm) {
      // === KHET FARM: 3D Plowed Soil Furrows + Swaying Rice/Wheat Crop Rows! ===
      maxHeight = 0.6;
      const farmBaseMat = this.getMat(`farm_base_${isIrrigated ? 1 : 0}`, () =>
        new THREE.MeshStandardMaterial({
          map: this.pbr.plowedFarmTex.map,
          normalMap: this.pbr.plowedFarmTex.normalMap,
          color: isIrrigated ? '#7a6946' : '#967c54',
          roughness: 0.94,
        }),
      );
      const farmBase = new THREE.Mesh(new THREE.BoxGeometry(S * 0.94, 0.12, S * 0.94), farmBaseMat);
      farmBase.position.y = 0.02;
      farmBase.receiveShadow = true;
      monumentGroup.add(farmBase);

      const cropMat = this.getMat(`farm_crop_${isIrrigated ? 1 : 0}`, () =>
        new THREE.MeshStandardMaterial({
          color: isIrrigated ? '#64b842' : '#d8b648',
          roughness: 0.85,
        }),
      );
      for (let r = -2; r <= 2; r++) {
        const row = new THREE.Mesh(new THREE.BoxGeometry(S * 0.82, 0.22, 0.14), cropMat);
        row.position.set(0, 0.16, r * 0.34);
        row.castShadow = true;
        row.receiveShadow = true;
        monumentGroup.add(row);
      }
    } else if (b.type === 'rajadhani') {
      // === RAJADHANI CITADEL / TOWN CENTER (Dramatic Era 1 -> Era 4 Architectural Evolution!) ===
      maxHeight = era >= 3 ? 4.3 : 3.2;
      addGroundedPlinth(S * 0.96, 0.34, S * 0.96);

      // Stepped approach stairs on SE front
      addMesh(new THREE.BoxGeometry(1.15, 0.2, 0.45), wallMat, 0, 0.14, S * 0.48);

      // Main colonnaded ground hall
      const mainMat = useMarble ? marbleMat : wallMat;
      addMesh(new THREE.BoxGeometry(S * 0.78, 1.05, S * 0.78), mainMat, 0, 0.84, 0);

      // Ornate carved arched sandstone entrance portals with brass-studded teak double doors!
      addArchedPortal(0.68, 0.78, 0, 0.72, S * 0.39, 0);
      addArchedPortal(0.68, 0.78, S * 0.39, 0.72, 0, Math.PI * 0.5);

      // Carved Veranda Columns wrapping the courtyard gallery
      const colR = S * 0.44;
      for (let i = -2; i <= 2; i++) {
        const off = i * 0.52;
        addMesh(new THREE.CylinderGeometry(0.065, 0.08, 0.95, 8), mainMat, off, 0.82, colR);
        addMesh(new THREE.CylinderGeometry(0.065, 0.08, 0.95, 8), mainMat, colR, 0.82, off);
      }

      // Carved overhanging stone chajja cornice + sculpted stone terrace parapet + slender pigment accent band!
      addMesh(new THREE.BoxGeometry(S * 0.96, 0.14, S * 0.96), corniceStoneMat, 0, 1.38, 0);
      addMesh(new THREE.BoxGeometry(S * 0.88, 0.09, S * 0.88), corniceStoneMat, 0, 1.48, 0);
      addMesh(new THREE.BoxGeometry(S * 0.90, 0.05, S * 0.90), teamMat, 0, 1.42, 0);

      if (era === 1) {
        // Era 1 Samanta: Rustic pyramidal terracotta tiled roof pavilion
        const rPy = new THREE.ConeGeometry(S * 0.58, 1.15, 4);
        rPy.rotateY(Math.PI * 0.25);
        addMesh(rPy, roofMat, 0, 2.02, 0);
        addMesh(new THREE.SphereGeometry(0.14, 10, 8), goldMat, 0, 2.62, 0);
      } else if (era === 2) {
        // Era 2 Mandala: Dressed sandstone upper pavilion + corner chhatris!
        addMesh(new THREE.BoxGeometry(S * 0.56, 0.85, S * 0.56), wallMat, 0, 1.85, 0);
        const rPy = new THREE.ConeGeometry(S * 0.46, 0.95, 4);
        rPy.rotateY(Math.PI * 0.25);
        addMesh(rPy, roofMat, 0, 2.72, 0);
        addMesh(new THREE.SphereGeometry(0.16, 10, 8), goldMat, 0, 3.24, 0);
      } else {
        // Era 3 & 4 Imperial Monument: Civ-Specific Grand Crown!
        addMesh(new THREE.BoxGeometry(S * 0.58, 0.92, S * 0.58), mainMat, 0, 1.9, 0);
        if (arch === 'mughal_pietradura' || arch === 'sultanate_dome') {
          // Grand Taj-style Lotus Onion Dome + 4 Tall Slender Corner Minarets!
          const domeMat = era >= 4 ? goldMat : marbleMat;
          const dome = addMesh(this.getOnionDomeGeom(), domeMat, 0, 2.34, 0);
          dome.scale.set(0.84, 0.88, 0.84);
          addMesh(new THREE.CylinderGeometry(0.03, 0.04, 0.45, 6), goldMat, 0, 3.9, 0);

          const mOff = S * 0.43;
          for (const [mx, mz] of [[-mOff, -mOff], [mOff, -mOff], [-mOff, mOff], [mOff, mOff]]) {
            addMesh(new THREE.CylinderGeometry(0.11, 0.14, 2.25, 10), mainMat, mx, 1.46, mz);
            const cap = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : marbleMat, mx, 2.58, mz);
            cap.scale.set(0.18, 0.22, 0.18);
          }
        } else if (arch === 'kakatiya_vesara') {
          // Kakatiya Warangal Imperial Citadel: Star-plan granite tiers + terracotta shikhara + iconic Kala Thoranam gateway!
          const stepMat = era >= 4 ? goldMat : terracottaBrickMat;
          const rotTier = addMesh(new THREE.BoxGeometry(S * 0.46, 0.48, S * 0.46), darkGraniteMat, 0, 2.58, 0);
          rotTier.rotation.y = Math.PI * 0.25;
          addMesh(new THREE.BoxGeometry(S * 0.34, 0.44, S * 0.34), stepMat, 0, 3.04, 0);
          const crown = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : buffSandstoneMat, 0, 3.24, 0);
          crown.scale.set(0.42, 0.48, 0.42);
          addKalaThoranam(0, 0.28, S * 0.49, 0.82, 0);
        } else {
          // Grand Stepped Dravidian Gopuram / Rajput Royal Shikhar + 4 Corner Chhatris!
          const stepMat = era >= 4 ? goldMat : roofMat;
          addMesh(new THREE.BoxGeometry(S * 0.46, 0.48, S * 0.46), wallMat, 0, 2.58, 0);
          addMesh(new THREE.BoxGeometry(S * 0.34, 0.42, S * 0.34), stepMat, 0, 3.02, 0);
          const crown = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : teamMat, 0, 3.22, 0);
          crown.scale.set(0.45, 0.52, 0.45);
          const cOff = S * 0.38;
          for (const [mx, mz] of [[-cOff, -cOff], [cOff, -cOff], [-cOff, cOff], [cOff, cOff]]) {
            addMesh(new THREE.CylinderGeometry(0.14, 0.16, 0.52, 8), wallMat, mx, 1.72, mz);
            const cd = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : teamMat, mx, 1.96, mz);
            cd.scale.set(0.2, 0.24, 0.2);
          }
        }
      }

      // Era 4 Mounted Parapet Cannons + Flickering Entrance Torch Braziers!
      if (era >= 4 && b.built) {
        const bOff = S * 0.44;
        const flameMat = this.getBasicMat('torch_flame', () => new THREE.MeshBasicMaterial({ color: '#ffbb38' }));
        for (const [bx, bz] of [[-0.55, bOff], [0.55, bOff]]) {
          addMesh(new THREE.CylinderGeometry(0.08, 0.05, 0.34, 8), bronzeMat, bx, 0.5, bz);
          addMesh(new THREE.ConeGeometry(0.08, 0.2, 7), flameMat, bx, 0.74, bz, false);
          addGlowHalo(bx, 0.8, bz, '#ff9a2e', 0.26);
        }
        // Mounted rooftop bronze parapet cannon
        const bar = addMesh(new THREE.CylinderGeometry(0.055, 0.08, 0.65, 8), bronzeMat, 0.65, 1.54, 0.65);
        bar.rotation.z = -Math.PI * 0.42;
        bar.rotation.y = Math.PI * 0.25;
      }

      if (hasMasonry) {
        const mOff = S * 0.46;
        for (const [mx, mz] of [[-mOff, -mOff], [mOff, -mOff], [-mOff, mOff], [mOff, mOff]]) {
          addMesh(new THREE.BoxGeometry(0.26, 0.9, 0.26), plinthMat, mx, 0.65, mz);
        }
      }
      addBanner(S * 0.32, era >= 3 ? 2.4 : 1.7, -S * 0.32, 1.25);
    } else if (b.type === 'bandar') {
      // === BANDAR HARBOR DOCK: 3D Teak Pilings Driven into Riverbed + Timber Pier + Harbor Lantern! ===
      maxHeight = 2.6;
      const deckY = 0.28;
      // 9 Teak timber pilings reaching all the way down into the riverbed (-1.5)
      for (const px of [-S * 0.42, 0, S * 0.42]) {
        for (const pz of [-S * 0.42, 0, S * 0.42]) {
          addMesh(new THREE.CylinderGeometry(0.09, 0.11, 2.0, 8), woodMat, px, deckY - 0.85, pz);
        }
      }
      // Heavy teak harbor deck & mooring bollards
      addMesh(new THREE.BoxGeometry(S * 0.96, 0.16, S * 0.96), woodMat, 0, deckY, 0);
      // Harbor customs pavilion
      addMesh(new THREE.BoxGeometry(S * 0.56, 0.86, S * 0.56), wallMat, -0.22, deckY + 0.5, -0.22);
      const dockRoof = new THREE.ConeGeometry(S * 0.44, 0.72, 4);
      dockRoof.rotateY(Math.PI * 0.25);
      addMesh(dockRoof, roofMat, -0.22, deckY + 1.28, -0.22);
      addMesh(new THREE.BoxGeometry(S * 0.6, 0.09, S * 0.6), teamMat, -0.22, deckY + 0.94, -0.22);
      // Trade cargo crates & wooden loading crane arm
      addMesh(new THREE.BoxGeometry(0.38, 0.34, 0.38), woodMat, 0.55, deckY + 0.24, 0.48);
      addMesh(new THREE.BoxGeometry(0.32, 0.26, 0.32), woodMat, 0.18, deckY + 0.2, 0.62);
      // Glowing Brass Harbor Beacon Lantern + Warm Emissive Halo (ZERO dynamic PointLight stutters!)
      addMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.35, 6), woodMat, 0.72, deckY + 0.72, -0.58);
      const beaconMat = this.getBasicMat('harbor_beacon', () => new THREE.MeshBasicMaterial({ color: '#ffdf75' }));
      addMesh(new THREE.SphereGeometry(0.12, 10, 8), beaconMat, 0.72, deckY + 1.44, -0.58, false);
      if (b.built) {
        addGlowHalo(0.72, deckY + 1.45, -0.58, '#ffcc55', 0.36);
      }
      addBanner(-0.22, deckY + 1.55, -0.22, 0.95);
    } else if (b.type === 'baoli') {
      // === BAOLI / ERI STEPWELL RESERVOIR: Stepped Descending Sandstone Stairs + Rippled Deep Emerald-Sapphire Pool ===
      maxHeight = 1.6;
      addGroundedPlinth(S * 0.96, 0.24, S * 0.96);
      const border = S * 0.44;
      addMesh(new THREE.BoxGeometry(S * 0.94, 0.34, 0.2), wallMat, 0, 0.36, border);
      addMesh(new THREE.BoxGeometry(S * 0.94, 0.34, 0.2), wallMat, 0, 0.36, -border);
      addMesh(new THREE.BoxGeometry(0.2, 0.34, S * 0.94), wallMat, border, 0.36, 0);
      addMesh(new THREE.BoxGeometry(0.2, 0.34, S * 0.94), wallMat, -border, 0.36, 0);
      // Inner descending carved stone stepwell ledge!
      const stepB = S * 0.34;
      addMesh(new THREE.BoxGeometry(S * 0.74, 0.22, 0.16), corniceStoneMat, 0, 0.28, stepB);
      addMesh(new THREE.BoxGeometry(S * 0.74, 0.22, 0.16), corniceStoneMat, 0, 0.28, -stepB);
      addMesh(new THREE.BoxGeometry(0.16, 0.22, S * 0.74), corniceStoneMat, stepB, 0.28, 0);
      addMesh(new THREE.BoxGeometry(0.16, 0.22, S * 0.74), corniceStoneMat, -stepB, 0.28, 0);
      // Deep glistening normal-mapped emerald-sapphire stepwell water!
      const poolMat = this.getMat('baoli_pool', () =>
        new THREE.MeshStandardMaterial({
          color: '#126e82',
          normalMap: this.pbr.waterNormalMap,
          normalScale: new THREE.Vector2(0.42, 0.42),
          roughness: 0.14,
          metalness: 0.18,
        }),
      );
      addMesh(new THREE.BoxGeometry(S * 0.58, 0.12, S * 0.58), poolMat, 0, 0.24, 0, false);
      // Center carved lotus water pavilion pillar + 4 corner sandstone chhatri finials
      addMesh(new THREE.CylinderGeometry(0.13, 0.20, 0.42, 10), wallMat, 0, 0.40, 0);
      addMesh(new THREE.SphereGeometry(0.11, 10, 8), goldMat, 0, 0.64, 0);
      for (const [cx2, cz2] of [[-border, -border], [border, -border], [-border, border], [border, border]]) {
        addMesh(new THREE.CylinderGeometry(0.08, 0.1, 0.48, 8), wallMat, cx2, 0.68, cz2);
        const cap = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : teamMat, cx2, 0.92, cz2);
        cap.scale.set(0.14, 0.16, 0.14);
      }
    } else if (b.type === 'burj') {
      // === BURJ FORTIFIED WATCHTOWER ===
      maxHeight = 4.2;
      addGroundedPlinth(S * 0.9, 0.32, S * 0.9);
      const tMat = useMarble && era >= 4 ? marbleMat : wallMat;
      addMesh(new THREE.CylinderGeometry(0.56, 0.72, 2.65, 10), tMat, 0, 1.55, 0);
      // Flared machicolation parapet balcony + crenellations
      addMesh(new THREE.CylinderGeometry(0.76, 0.62, 0.35, 10), era >= 4 ? goldMat : teamMat, 0, 2.95, 0);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addMesh(new THREE.BoxGeometry(0.22, 0.28, 0.14), tMat, Math.cos(a) * 0.68, 3.24, Math.sin(a) * 0.68);
      }
      const cap = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : roofMat, 0, 3.16, 0);
      cap.scale.set(0.52, 0.58, 0.52);
      addBanner(0.32, 3.2, -0.32, 1.0);
    } else if (b.type === 'wall' || b.type === 'gate') {
      // === DURGA STONE WALL / ARCHED FORT GATE ===
      maxHeight = 2.0;
      addGroundedPlinth(S * 0.98, 0.22, S * 0.98);
      if (b.type === 'gate') {
        addMesh(new THREE.BoxGeometry(0.42, 1.65, 0.62), wallMat, -S * 0.38, 0.95, 0);
        addMesh(new THREE.BoxGeometry(0.42, 1.65, 0.62), wallMat, S * 0.38, 0.95, 0);
        addMesh(new THREE.BoxGeometry(S * 0.98, 0.42, 0.62), wallMat, 0, 1.62, 0);
        addMesh(new THREE.BoxGeometry(S * 0.98, 0.12, 0.66), teamMat, 0, 1.86, 0);
        if (!b.gateOpen) {
          addMesh(new THREE.BoxGeometry(S * 0.54, 1.32, 0.18), woodMat, 0, 0.78, 0);
        }
      } else {
        addMesh(new THREE.BoxGeometry(S * 0.98, 1.25, S * 0.62), wallMat, 0, 0.78, 0);
        addMesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), wallMat, -0.3, 1.5, 0);
        addMesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), wallMat, 0.3, 1.5, 0);
      }
    } else if (b.type === 'grama') {
      // === GRAMA HOUSE ===
      maxHeight = 2.1;
      addGroundedPlinth(S * 0.92, 0.22, S * 0.92);
      addMesh(new THREE.BoxGeometry(S * 0.78, 0.82, S * 0.78), wallMat, 0, 0.62, 0);
      addArchedPortal(0.32, 0.54, 0, 0.48, S * 0.39, 0);
      const rPy = new THREE.ConeGeometry(S * 0.62, 0.88, 4);
      rPy.rotateY(Math.PI * 0.25);
      addMesh(rPy, roofMat, 0, 1.48, 0);
      addMesh(new THREE.BoxGeometry(S * 0.84, 0.09, S * 0.84), teamMat, 0, 1.04, 0);
    } else if (b.type === 'topkhana' || b.type === 'lohakara') {
      // === TOPKHANA GUNPOWDER FOUNDRY / LOHAKARA WOOTZ BLACKSMITH (With Glowing Forge & Chimney!) ===
      maxHeight = 3.1;
      addGroundedPlinth(S * 0.95, 0.26, S * 0.95);
      addMesh(new THREE.BoxGeometry(S * 0.8, 1.0, S * 0.76), wallMat, 0, 0.74, 0);
      const roof = new THREE.ConeGeometry(S * 0.54, 0.82, 4);
      roof.rotateY(Math.PI * 0.25);
      addMesh(roof, era >= 3 && useMarble ? marbleMat : roofMat, 0, 1.66, 0);
      // Tall brick blast-furnace chimney stack!
      addMesh(new THREE.CylinderGeometry(0.18, 0.26, 2.35, 8), wallMat, -S * 0.3, 1.42, -S * 0.24);
      // Glowing molten Wootz forge hearth!
      const hearthMat = this.getBasicMat('forge_hearth', () => new THREE.MeshBasicMaterial({ color: '#ff8a24' }));
      addMesh(new THREE.BoxGeometry(0.48, 0.42, 0.14), hearthMat, 0.15, 0.52, S * 0.38, false);
      if (b.built) {
        addGlowHalo(0.15, 0.56, S * 0.48, '#ff7c24', 0.34);
      }
      if (b.type === 'topkhana') {
        // Bronze cannon barrel displayed outside foundry
        const cBar = addMesh(new THREE.CylinderGeometry(0.08, 0.12, 0.85, 8), bronzeMat, 0.55, 0.42, 0.65);
        cBar.rotation.z = Math.PI * 0.48;
      }
      addMesh(new THREE.BoxGeometry(S * 0.86, 0.1, S * 0.82), teamMat, 0, 1.24, 0);
    } else if (b.type === 'bazaar') {
      // === BAZAAR / CARAVANSERAI MARKET (Colorful Silk Awnings + Dome Pavilion!) ===
      maxHeight = 2.6;
      addGroundedPlinth(S * 0.96, 0.24, S * 0.96);
      addMesh(new THREE.BoxGeometry(S * 0.62, 0.9, S * 0.58), useMarble ? marbleMat : wallMat, -0.2, 0.68, -0.2);
      const dome = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : teamMat, -0.2, 1.12, -0.2);
      dome.scale.set(0.46, 0.5, 0.46);
      // 3 Vibrant Indian spice/silk bazaar canopy stalls!
      const stallCols = ['#e69c24', '#2c9cb8', '#d44252'];
      stallCols.forEach((sc, idx) => {
        const sx = -0.58 + idx * 0.58;
        const sz = 0.62;
        const stMat = this.getMat(`bazaar_stall_${sc}`, () => new THREE.MeshStandardMaterial({ color: sc, roughness: 0.72 }));
        addMesh(new THREE.BoxGeometry(0.46, 0.08, 0.42), stMat, sx, 0.74, sz);
        addMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 5), woodMat, sx - 0.18, 0.44, sz + 0.15);
        addMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 5), woodMat, sx + 0.18, 0.44, sz + 0.15);
      });
    } else if (b.type === 'mandir') {
      // === 7 HISTORICALLY ACCURATE REGIONAL INDIAN TEMPLES & MONASTERIES (Mandir / Madrasa) ===
      maxHeight = 4.0;
      addGroundedPlinth(S * 0.96, 0.28, S * 0.96);

      if (arch === 'dravidian_gopuram') {
        // CHOLA: Stepped Pyramidal Granite Dravidian Vimana + Front Pillared Mandapa + Golden Stupi!
        addMesh(new THREE.BoxGeometry(S * 0.72, 0.85, S * 0.64), buffSandstoneMat, 0, 0.68, -0.14);
        // Pillared front Ardha-Mandapa porch
        addMesh(new THREE.BoxGeometry(S * 0.48, 0.56, 0.5), buffSandstoneMat, 0, 0.54, 0.52);
        addArchedPortal(0.36, 0.46, 0, 0.48, 0.77, 0);
        // 4 Receding carved Dravidian Vimana stories
        const tiers = [
          { w: S * 0.64, h: 0.42, y: 1.31 },
          { w: S * 0.50, h: 0.38, y: 1.71 },
          { w: S * 0.38, h: 0.34, y: 2.07 },
          { w: S * 0.27, h: 0.28, y: 2.38 },
        ];
        for (const t of tiers) {
          addMesh(new THREE.BoxGeometry(t.w, t.h, t.w), buffSandstoneMat, 0, t.y, -0.14);
          addMesh(new THREE.BoxGeometry(t.w + 0.09, 0.06, t.w + 0.09), teamMat, 0, t.y + t.h * 0.5, -0.14);
        }
        // Octagonal Dravidian Stupi cupola + gleaming golden Kalasha spire!
        addMesh(new THREE.CylinderGeometry(0.16, 0.28, 0.34, 8), goldMat, 0, 2.7, -0.14);
        addMesh(new THREE.ConeGeometry(0.08, 0.36, 8), goldMat, 0, 3.04, -0.14);
      } else if (arch === 'rajput_chhatri') {
        // RAJPUT: Curvilinear Nagara Shikhara Spire + Subsidiary Urushringas + Fluted Amalaka + Chhatri Porch!
        addMesh(new THREE.BoxGeometry(S * 0.74, 0.76, S * 0.72), buffSandstoneMat, 0, 0.64, -0.06);
        addArchedPortal(0.42, 0.56, 0, 0.54, S * 0.32, 0);
        // Soaring curvilinear Nagara Shikhara main tower
        const shik = addMesh(this.getNagaraShikharaGeom(), buffSandstoneMat, 0, 1.0, -0.08);
        shik.scale.set(0.56, 0.96, 0.56);
        // 4 Subsidiary miniature Urushringa spires hugging the Shikhara flanks
        for (const [ux, uz] of [[-0.36, -0.08], [0.36, -0.08], [0, -0.44], [0, 0.28]]) {
          const mini = addMesh(this.getNagaraShikharaGeom(), buffSandstoneMat, ux, 0.96, uz);
          mini.scale.set(0.22, 0.48, 0.22);
        }
        // Wide fluted Amalaka disc & golden Kalasha finial!
        addMesh(new THREE.TorusGeometry(0.20, 0.075, 8, 14), buffSandstoneMat, 0, 3.04, -0.08).rotation.x = Math.PI * 0.5;
        addMesh(new THREE.ConeGeometry(0.09, 0.34, 8), goldMat, 0, 3.3, -0.08);
        // Front sandstone Chhatri pavilion
        for (const [cx2, cz2] of [[-0.24, 0.62], [0.24, 0.62]]) {
          addMesh(new THREE.CylinderGeometry(0.045, 0.055, 0.62, 6), buffSandstoneMat, cx2, 0.56, cz2);
        }
        const ch = addMesh(this.getOnionDomeGeom(), teamMat, 0, 0.88, 0.58);
        ch.scale.set(0.26, 0.28, 0.26);
      } else if (arch === 'sultanate_dome') {
        // DELHI SULTANATE: Alai Darwaza Red-Sandstone & White-Marble Madrasa + Slender Flanking Minar!
        addMesh(new THREE.BoxGeometry(S * 0.76, 1.08, S * 0.74), redStoneMat, -0.08, 0.8, 0);
        // White Makrana marble horizontal inlay bands
        addMesh(new THREE.BoxGeometry(S * 0.78, 0.1, S * 0.76), marbleMat, -0.08, 0.55, 0);
        addMesh(new THREE.BoxGeometry(S * 0.78, 0.11, S * 0.76), marbleMat, -0.08, 1.28, 0);
        addArchedPortal(0.56, 0.74, -0.08, 0.64, S * 0.38, 0);
        // Octagonal drum + ribbed white marble Sultanate dome
        addMesh(new THREE.CylinderGeometry(0.52, 0.56, 0.26, 8), redStoneMat, -0.08, 1.46, 0);
        const dome = addMesh(this.getOnionDomeGeom(), marbleMat, -0.08, 1.56, 0);
        dome.scale.set(0.54, 0.62, 0.54);
        addMesh(new THREE.CylinderGeometry(0.02, 0.025, 0.36, 6), goldMat, -0.08, 2.66, 0);
        // Flanking slender red-sandstone Minar with white marble balcony
        addMesh(new THREE.CylinderGeometry(0.11, 0.18, 2.65, 10), redStoneMat, S * 0.38, 1.56, -S * 0.32);
        addMesh(new THREE.CylinderGeometry(0.21, 0.17, 0.12, 10), marbleMat, S * 0.38, 2.25, -S * 0.32);
        const mCap = addMesh(this.getOnionDomeGeom(), goldMat, S * 0.38, 2.86, -S * 0.32);
        mCap.scale.set(0.15, 0.2, 0.15);
      } else if (arch === 'vijayanagara_mandapa') {
        // VIJAYANAGARA: Pillared Hampi Kalyana Mandapa + Towering Barrel-Vaulted Raya Gopuram!
        // Open carved pillared hall
        for (const px of [-0.62, -0.22, 0.22, 0.62]) {
          for (const pz of [-0.55, 0.05, 0.55]) {
            addMesh(new THREE.BoxGeometry(0.11, 0.78, 0.11), buffSandstoneMat, px, 0.65, pz);
          }
        }
        addMesh(new THREE.BoxGeometry(S * 0.84, 0.14, S * 0.78), buffSandstoneMat, 0, 1.08, 0);
        // Soaring tapered Raya Gopuram gateway tower rising along the rear!
        const gTiers = [
          { w: 1.38, d: 0.64, h: 0.44, y: 1.36 },
          { w: 1.18, d: 0.54, h: 0.40, y: 1.78 },
          { w: 0.98, d: 0.44, h: 0.36, y: 2.16 },
          { w: 0.80, d: 0.36, h: 0.32, y: 2.50 },
        ];
        for (const gt of gTiers) {
          addMesh(new THREE.BoxGeometry(gt.w, gt.h, gt.d), roofMat, 0, gt.y, -0.22);
          addMesh(new THREE.BoxGeometry(gt.w + 0.06, 0.06, gt.d + 0.06), goldMat, 0, gt.y + gt.h * 0.5, -0.22);
        }
        // Iconic barrel-vaulted Shala crown + 5 golden Kalasha spires!
        const barrel = addMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.86, 10, 1, false, 0, Math.PI), teamMat, 0, 2.74, -0.22);
        barrel.rotation.z = Math.PI * 0.5;
        for (let i = -2; i <= 2; i++) {
          addMesh(new THREE.ConeGeometry(0.045, 0.24, 6), goldMat, i * 0.18, 3.06, -0.22);
        }
      } else if (arch === 'mughal_pietradura') {
        // MUGHAL: Imperial Jama Masjid / Madrasa — Red Sandstone Courtyard + Triple White Marble Onion Domes + 4 Minarets!
        addMesh(new THREE.BoxGeometry(S * 0.88, 0.92, S * 0.58), redStoneMat, 0, 0.72, -0.22);
        // Central grand white marble Pishtaqa arch framing the sanctuary
        addMesh(new THREE.BoxGeometry(0.76, 1.24, 0.62), marbleMat, 0, 0.88, -0.2);
        addArchedPortal(0.52, 0.74, 0, 0.64, 0.12, 0);
        // Triple White Makrana Marble Onion Domes (grand central + 2 flanking)
        const cDome = addMesh(this.getOnionDomeGeom(), marbleMat, 0, 1.48, -0.2);
        cDome.scale.set(0.46, 0.56, 0.46);
        addMesh(new THREE.CylinderGeometry(0.02, 0.025, 0.34, 6), goldMat, 0, 2.48, -0.2);
        for (const sx of [-0.56, 0.56]) {
          const sDome = addMesh(this.getOnionDomeGeom(), marbleMat, sx, 1.18, -0.22);
          sDome.scale.set(0.28, 0.34, 0.28);
          addMesh(new THREE.ConeGeometry(0.035, 0.18, 6), goldMat, sx, 1.78, -0.22);
        }
        // 4 Slender White Marble Minarets anchoring the courtyard corners!
        const mX = S * 0.42;
        const mZ = S * 0.42;
        for (const [mx, mz] of [[-mX, -mZ], [mX, -mZ], [-mX, mZ], [mX, mZ]]) {
          addMesh(new THREE.CylinderGeometry(0.065, 0.095, 1.95, 8), marbleMat, mx, 1.24, mz);
          const mc = addMesh(this.getOnionDomeGeom(), goldMat, mx, 2.22, mz);
          mc.scale.set(0.11, 0.14, 0.11);
        }
      } else if (arch === 'maratha_bastion') {
        // MARATHA: Dark Sahyadri Hemadpanti Basalt Temple + Iconic Tall Stone Deepamala (Oil-Lamp Tower)!
        addMesh(new THREE.BoxGeometry(S * 0.68, 0.82, S * 0.68), darkGraniteMat, -0.18, 0.68, -0.06);
        addArchedPortal(0.4, 0.54, -0.18, 0.54, 0.29, 0);
        // Tiered Hemadpanti Shikhara spire with saffron trim & golden Kalasha
        const shik = addMesh(this.getNagaraShikharaGeom(), darkGraniteMat, -0.18, 1.06, -0.06);
        shik.scale.set(0.46, 0.78, 0.46);
        addMesh(new THREE.TorusGeometry(0.16, 0.06, 7, 12), teamMat, -0.18, 2.74, -0.06).rotation.x = Math.PI * 0.5;
        addMesh(new THREE.ConeGeometry(0.08, 0.34, 8), goldMat, -0.18, 2.98, -0.06);
        // Iconic Maratha Deepamala (tapered stone oil-lamp pillar with projecting stone lamp brackets!)
        addMesh(new THREE.CylinderGeometry(0.09, 0.22, 2.45, 8), darkGraniteMat, 0.62, 1.48, 0.46);
        for (let ly = 0.72; ly <= 2.25; ly += 0.36) {
          addMesh(new THREE.CylinderGeometry(0.24 - ly * 0.04, 0.18 - ly * 0.03, 0.06, 8), buffSandstoneMat, 0.62, ly, 0.46);
        }
        addMesh(new THREE.SphereGeometry(0.09, 8, 6), goldMat, 0.62, 2.76, 0.46);
        addBanner(-0.18, 1.4, -0.45, 1.15);
      } else {
        // KAKATIYA: Thousand Pillar / Rudreshwara Star-Plan Black Granite Trikuta Temple + Kakatiya Kala Thoranam!
        // Star-plan (stellate rotated twin-square) black basalt Adhishthana platform!
        addMesh(new THREE.BoxGeometry(S * 0.76, 0.34, S * 0.76), darkGraniteMat, 0, 0.42, -0.12);
        const starBase = addMesh(new THREE.BoxGeometry(S * 0.76, 0.34, S * 0.76), darkGraniteMat, 0, 0.42, -0.12);
        starBase.rotation.y = Math.PI * 0.25;
        // Carved black-basalt Mandapa sanctum + polished pillars
        addMesh(new THREE.BoxGeometry(S * 0.56, 0.76, S * 0.56), darkGraniteMat, 0, 0.96, -0.12);
        for (const [px, pz] of [[-0.48, -0.58], [0.48, -0.58], [-0.48, 0.32], [0.48, 0.32]]) {
          addMesh(new THREE.CylinderGeometry(0.065, 0.08, 0.78, 8), buffSandstoneMat, px, 0.96, pz);
        }
        // Stepped Kakatiya Vesara terracotta-and-granite star shikhara!
        const kTiers = [
          { w: 0.92, h: 0.34, y: 1.50, m: terracottaBrickMat },
          { w: 0.72, h: 0.32, y: 1.83, m: darkGraniteMat },
          { w: 0.54, h: 0.28, y: 2.13, m: terracottaBrickMat },
          { w: 0.38, h: 0.24, y: 2.39, m: buffSandstoneMat },
        ];
        for (const kt of kTiers) {
          const m = addMesh(new THREE.BoxGeometry(kt.w, kt.h, kt.w), kt.m, 0, kt.y, -0.12);
          m.rotation.y = Math.PI * 0.25;
        }
        addMesh(new THREE.CylinderGeometry(0.14, 0.22, 0.26, 8), goldMat, 0, 2.66, -0.12);
        addMesh(new THREE.ConeGeometry(0.07, 0.32, 8), goldMat, 0, 2.94, -0.12);
        // Iconic Kakatiya Kala Thoranam stone archway framing the temple entrance!
        addKalaThoranam(0, 0.24, 0.78, 0.68, 0);
      }
      addBanner(S * 0.36, 1.35, -S * 0.36, 0.95);
    } else if (b.type === 'castle') {
      // === ERA 3 QILA CASTLE (Size 3×3): Civ-Specific Monumental Indian Fortress Stronghold! ===
      maxHeight = 5.2;
      addGroundedPlinth(S * 0.98, 0.42, S * 0.98);
      const castleWall =
        arch === 'mughal_pietradura' || arch === 'sultanate_dome'
          ? redStoneMat
          : arch === 'maratha_bastion' || arch === 'kakatiya_vesara'
            ? darkGraniteMat
            : buffSandstoneMat;
      const castleTrim =
        arch === 'mughal_pietradura' || arch === 'sultanate_dome'
          ? marbleMat
          : arch === 'kakatiya_vesara'
            ? buffSandstoneMat
            : corniceStoneMat;

      // Sloped battered outer fortress curtain walls
      addMesh(new THREE.BoxGeometry(S * 0.88, 1.48, S * 0.88), castleWall, 0, 1.12, 0);
      addMesh(new THREE.BoxGeometry(S * 0.92, 0.14, S * 0.92), castleTrim, 0, 1.88, 0);
      addMesh(new THREE.BoxGeometry(S * 0.93, 0.07, S * 0.93), teamMat, 0, 1.98, 0);

      // Crenelated stone merlons along all 4 outer battlements
      for (let i = -2; i <= 2; i++) {
        const off = i * 0.44;
        addMesh(new THREE.BoxGeometry(0.22, 0.24, 0.16), castleWall, off, 2.12, S * 0.44);
        addMesh(new THREE.BoxGeometry(0.22, 0.24, 0.16), castleWall, off, 2.12, -S * 0.44);
        addMesh(new THREE.BoxGeometry(0.16, 0.24, 0.22), castleWall, S * 0.44, 2.12, off);
        addMesh(new THREE.BoxGeometry(0.16, 0.24, 0.22), castleWall, -S * 0.44, 2.12, off);
      }

      // 4 Massive Circular/Octagonal Corner Bastion Towers!
      const bOff = S * 0.44;
      for (const [bx, bz] of [[-bOff, -bOff], [bOff, -bOff], [-bOff, bOff], [bOff, bOff]]) {
        addMesh(new THREE.CylinderGeometry(0.38, 0.48, 2.45, 10), castleWall, bx, 1.56, bz);
        addMesh(new THREE.CylinderGeometry(0.45, 0.40, 0.18, 10), castleTrim, bx, 2.82, bz);
        if (arch === 'rajput_chhatri' || arch === 'mughal_pietradura') {
          // Crowned with ornate Chhatri domed pavilions!
          const cd = addMesh(this.getOnionDomeGeom(), arch === 'mughal_pietradura' ? marbleMat : buffSandstoneMat, bx, 2.94, bz);
          cd.scale.set(0.32, 0.36, 0.32);
          addMesh(new THREE.ConeGeometry(0.04, 0.2, 6), goldMat, bx, 3.52, bz);
        } else if (arch === 'sultanate_dome') {
          const sd = addMesh(this.getOnionDomeGeom(), marbleMat, bx, 2.92, bz);
          sd.scale.set(0.34, 0.3, 0.34);
        } else {
          addMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 8), teamMat, bx, 2.98, bz);
        }
      }

      // Deep arched iron-spiked fortress gatehouse on SE front!
      addArchedPortal(0.84, 1.08, 0, 0.94, S * 0.45, 0);
      // Central Soaring Multi-Tier Citadel Keep!
      addMesh(new THREE.BoxGeometry(S * 0.52, 1.48, S * 0.52), castleWall, 0, 2.52, -0.05);
      addMesh(new THREE.BoxGeometry(S * 0.56, 0.14, S * 0.56), castleTrim, 0, 3.3, -0.05);

      if (arch === 'kakatiya_vesara') {
        // Orugallu Warangal Fort: Iconic Kakatiya Kala Thoranam front gate + star-plan granite inner keep!
        addKalaThoranam(0, 0.36, S * 0.52, 0.94, 0);
        const keepTop = addMesh(new THREE.BoxGeometry(S * 0.38, 0.65, S * 0.38), terracottaBrickMat, 0, 3.66, -0.05);
        keepTop.rotation.y = Math.PI * 0.25;
        const kCap = addMesh(this.getOnionDomeGeom(), goldMat, 0, 3.98, -0.05);
        kCap.scale.set(0.38, 0.42, 0.38);
      } else if (arch === 'mughal_pietradura') {
        // Lal Qila: White marble Diwan-i-Khas rooftop pavilion + gilded lotus dome!
        addMesh(new THREE.BoxGeometry(S * 0.38, 0.55, S * 0.38), marbleMat, 0, 3.62, -0.05);
        const ld = addMesh(this.getOnionDomeGeom(), marbleMat, 0, 3.88, -0.05);
        ld.scale.set(0.46, 0.52, 0.46);
        addMesh(new THREE.CylinderGeometry(0.025, 0.035, 0.42, 6), goldMat, 0, 4.78, -0.05);
      } else if (arch === 'dravidian_gopuram' || arch === 'vijayanagara_mandapa') {
        // Southern Gopuram Citadel Keep with barrel-vaulted Shala crown & golden finials!
        addMesh(new THREE.BoxGeometry(S * 0.42, 0.52, S * 0.32), roofMat, 0, 3.6, -0.05);
        addMesh(new THREE.BoxGeometry(S * 0.32, 0.42, S * 0.24), teamMat, 0, 4.04, -0.05);
        const barrel = addMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.92, 10, 1, false, 0, Math.PI), goldMat, 0, 4.3, -0.05);
        barrel.rotation.z = Math.PI * 0.5;
      } else if (arch === 'maratha_bastion') {
        // Pratapgad Sahyadri Hill-Fort: Tiered basalt keep + sloping terracotta Wada command roof!
        const wada = new THREE.ConeGeometry(S * 0.44, 0.95, 4);
        wada.rotateY(Math.PI * 0.25);
        addMesh(wada, roofMat, 0, 3.82, -0.05);
        addMesh(new THREE.SphereGeometry(0.14, 8, 6), goldMat, 0, 4.34, -0.05);
      } else {
        // Rajput Chittorgarh / Sultanate Tughlaqabad Crown Dome!
        const kd = addMesh(this.getOnionDomeGeom(), arch === 'sultanate_dome' ? marbleMat : goldMat, 0, 3.38, -0.05);
        kd.scale.set(0.52, 0.62, 0.52);
        addMesh(new THREE.CylinderGeometry(0.025, 0.035, 0.4, 6), goldMat, 0, 4.44, -0.05);
      }

      // Twin mounted bronze parapet cannons (visual craftsmanship, zero dynamic PointLights!)
      for (const sx of [-0.55, 0.55]) {
        const bar = addMesh(new THREE.CylinderGeometry(0.05, 0.075, 0.62, 8), bronzeMat, sx, 2.08, S * 0.38);
        bar.rotation.x = Math.PI * 0.44;
      }
      addBanner(-bOff, 2.95, -bOff, 1.35);
      addBanner(bOff, 2.95, -bOff, 1.35);
    } else if (b.type === 'wonder') {
      // === 7 ICONIC HISTORICAL WONDERS OF MEDIEVAL INDIA (Era 4, Size 4×4, Grand Monumental Silhouettes!) ===
      maxHeight = 6.6;
      addGroundedPlinth(S * 0.98, 0.48, S * 0.98);

      if (arch === 'mughal_pietradura') {
        // 1. MUGHAL WONDER: THE TAJ MAHAL (Agra, 1648 CE) — White Makrana Marble Mausoleum, 4 Minarets & Charbagh Pool!
        addMesh(new THREE.BoxGeometry(S * 0.94, 0.24, S * 0.94), marbleMat, 0, 0.58, 0);
        // Reflective turquoise Charbagh reflecting pool in front courtyard!
        const poolMat = this.getMat('taj_pool', () =>
          new THREE.MeshStandardMaterial({
            color: '#1b8ea8',
            normalMap: this.pbr.waterNormalMap,
            normalScale: new THREE.Vector2(0.3, 0.3),
            roughness: 0.12,
            metalness: 0.22,
          }),
        );
        addMesh(new THREE.BoxGeometry(0.58, 0.08, 1.25), poolMat, 0, 0.72, 1.25, false);
        // Main chamfered marble mausoleum body + tall recessed Iwan arches on all 4 facades
        addMesh(new THREE.BoxGeometry(1.96, 1.65, 1.96), marbleMat, 0, 1.52, -0.18);
        addMesh(new THREE.BoxGeometry(1.06, 2.05, 2.04), marbleMat, 0, 1.72, -0.18);
        addMesh(new THREE.BoxGeometry(2.04, 2.05, 1.06), marbleMat, 0, 1.72, -0.18);
        addArchedPortal(0.76, 1.28, 0, 1.36, 0.85, 0);
        addArchedPortal(0.76, 1.28, 0.85, 1.36, -0.18, Math.PI * 0.5);
        // Soaring central Makrana Marble Onion Dome on tall cylindrical drum!
        addMesh(new THREE.CylinderGeometry(0.72, 0.76, 0.62, 16), marbleMat, 0, 2.68, -0.18);
        const tajDome = addMesh(this.getOnionDomeGeom(), marbleMat, 0, 2.94, -0.18);
        tajDome.scale.set(0.96, 1.25, 0.96);
        addMesh(new THREE.CylinderGeometry(0.03, 0.045, 0.75, 8), goldMat, 0, 5.2, -0.18);
        // 4 Rooftop Marble Chhatri Kiosks flanking the main dome
        for (const [cx2, cz2] of [[-0.72, -0.9], [0.72, -0.9], [-0.72, 0.54], [0.72, 0.54]]) {
          addMesh(new THREE.CylinderGeometry(0.18, 0.18, 0.42, 8), marbleMat, cx2, 2.58, cz2);
          const kd = addMesh(this.getOnionDomeGeom(), marbleMat, cx2, 2.78, cz2);
          kd.scale.set(0.24, 0.28, 0.24);
        }
        // 4 Iconic Slender Corner White Marble Minarets with triple carved balconies!
        const mOff = S * 0.43;
        for (const [mx, mz] of [[-mOff, -mOff], [mOff, -mOff], [-mOff, mOff], [mOff, mOff]]) {
          addMesh(new THREE.CylinderGeometry(0.11, 0.19, 3.25, 12), marbleMat, mx, 2.32, mz);
          for (const by of [1.65, 2.48, 3.3]) {
            addMesh(new THREE.CylinderGeometry(0.22, 0.18, 0.1, 12), marbleMat, mx, by, mz);
          }
          const md = addMesh(this.getOnionDomeGeom(), marbleMat, mx, 3.94, mz);
          md.scale.set(0.16, 0.2, 0.16);
          addMesh(new THREE.ConeGeometry(0.035, 0.2, 6), goldMat, mx, 4.3, mz);
        }
      } else if (arch === 'dravidian_gopuram') {
        // 2. CHOLA WONDER: BRIHADEESWARAR GRAND TEMPLE (Thanjavur, 1010 CE) — 6-Tier Pyramidal Granite Vimana + Nandi Mandapa!
        addMesh(new THREE.BoxGeometry(S * 0.9, 0.42, S * 0.9), buffSandstoneMat, 0, 0.68, 0);
        // Front pillared Nandi Pavilion with sculpted stone Nandi!
        addMesh(new THREE.BoxGeometry(1.15, 0.72, 1.05), buffSandstoneMat, 0, 1.24, 1.12);
        addMesh(new THREE.BoxGeometry(0.45, 0.34, 0.62), darkGraniteMat, 0, 1.08, 1.24);
        // Massive Sanctum base + 6 Soaring Tapering Pyramidal Vimana Tiers!
        addMesh(new THREE.BoxGeometry(2.35, 1.05, 2.35), buffSandstoneMat, 0, 1.38, -0.35);
        addArchedPortal(0.68, 0.84, 0, 1.26, 0.84, 0);
        const tiers = [
          { w: 2.15, h: 0.56, y: 2.18 },
          { w: 1.82, h: 0.54, y: 2.72 },
          { w: 1.50, h: 0.50, y: 3.23 },
          { w: 1.20, h: 0.46, y: 3.70 },
          { w: 0.92, h: 0.42, y: 4.13 },
          { w: 0.68, h: 0.36, y: 4.52 },
        ];
        for (const t of tiers) {
          addMesh(new THREE.BoxGeometry(t.w, t.h, t.w), buffSandstoneMat, 0, t.y, -0.35);
          addMesh(new THREE.BoxGeometry(t.w + 0.14, 0.08, t.w + 0.14), teamMat, 0, t.y + t.h * 0.5, -0.35);
        }
        // Monolithic 80-ton Granite Octagonal Capstone + Golden Kalasha Spire!
        addMesh(new THREE.CylinderGeometry(0.32, 0.54, 0.62, 8), goldMat, 0, 5.02, -0.35);
        addMesh(new THREE.ConeGeometry(0.14, 0.68, 8), goldMat, 0, 5.64, -0.35);
      } else if (arch === 'kakatiya_vesara') {
        // 3. KAKATIYA WONDER: RAMAPPA TEMPLE & KAKATIYA KALA THORANAM (UNESCO World Heritage, 1213 CE)!
        // Star-plan (stellate) black granite/chlorite elevated terrace platform!
        addMesh(new THREE.BoxGeometry(S * 0.84, 0.54, S * 0.84), darkGraniteMat, 0, 0.72, -0.05);
        const starPlat = addMesh(new THREE.BoxGeometry(S * 0.84, 0.54, S * 0.84), darkGraniteMat, 0, 0.72, -0.05);
        starPlat.rotation.y = Math.PI * 0.25;
        // Carved black-basalt Maha-Mandapa with dancing-bracket pillars
        addMesh(new THREE.BoxGeometry(2.1, 1.15, 2.1), darkGraniteMat, 0, 1.54, -0.15);
        for (const px of [-1.08, -0.42, 0.42, 1.08]) {
          for (const pz of [-1.08, 0.78]) {
            addMesh(new THREE.CylinderGeometry(0.085, 0.1, 1.16, 8), buffSandstoneMat, px, 1.54, pz);
          }
        }
        // Iconic Floating-Brick Terracotta-Red & Gold Stepped Star-Plan Shikhara!
        const rTiers = [
          { w: 1.85, h: 0.54, y: 2.38, m: terracottaBrickMat },
          { w: 1.52, h: 0.50, y: 2.89, m: buffSandstoneMat },
          { w: 1.22, h: 0.48, y: 3.37, m: terracottaBrickMat },
          { w: 0.94, h: 0.44, y: 3.82, m: buffSandstoneMat },
          { w: 0.68, h: 0.38, y: 4.22, m: terracottaBrickMat },
        ];
        for (const rt of rTiers) {
          const rm = addMesh(new THREE.BoxGeometry(rt.w, rt.h, rt.w), rt.m, 0, rt.y, -0.15);
          rm.rotation.y = Math.PI * 0.25;
          addMesh(new THREE.BoxGeometry(rt.w + 0.08, 0.06, rt.w + 0.08), goldMat, 0, rt.y + rt.h * 0.5, -0.15).rotation.y = Math.PI * 0.25;
        }
        addMesh(new THREE.CylinderGeometry(0.24, 0.42, 0.48, 8), goldMat, 0, 4.66, -0.15);
        addMesh(new THREE.ConeGeometry(0.12, 0.62, 8), goldMat, 0, 5.2, -0.15);
        // Twin Monumental Kakatiya Kala Thoranam Archways flanking front & side approaches!
        addKalaThoranam(0, 0.46, 1.62, 1.08, 0);
        addKalaThoranam(1.62, 0.46, -0.1, 0.92, Math.PI * 0.5);
      } else if (arch === 'rajput_chhatri') {
        // 4. RAJPUT WONDER: VIJAYA STAMBHA — 9-Story Tower of Victory at Chittorgarh (1448 CE)!
        addMesh(new THREE.BoxGeometry(S * 0.88, 0.45, S * 0.88), buffSandstoneMat, 0, 0.68, 0);
        // 4 Corner Sandstone Chhatri Pavilions framing the grand courtyard
        const cOff = S * 0.38;
        for (const [cx2, cz2] of [[-cOff, -cOff], [cOff, -cOff], [-cOff, cOff], [cOff, cOff]]) {
          addMesh(new THREE.CylinderGeometry(0.18, 0.22, 0.95, 8), buffSandstoneMat, cx2, 1.36, cz2);
          const cd = addMesh(this.getOnionDomeGeom(), teamMat, cx2, 1.84, cz2);
          cd.scale.set(0.28, 0.32, 0.28);
        }
        // Soaring 9-Story Tapered Sandstone Victory Tower with projecting balcony cornices!
        for (let st = 0; st < 8; st++) {
          const w = 1.48 - st * 0.085;
          const y = 1.15 + st * 0.48;
          addMesh(new THREE.BoxGeometry(w, 0.42, w), buffSandstoneMat, 0, y, 0);
          addMesh(new THREE.BoxGeometry(w + 0.16, 0.08, w + 0.16), st % 2 === 0 ? teamMat : corniceStoneMat, 0, y + 0.23, 0);
        }
        // 9th-Story Open Octagonal Domed Victory Kiosk + Golden Sun Finial!
        addMesh(new THREE.CylinderGeometry(0.36, 0.42, 0.52, 8), buffSandstoneMat, 0, 5.18, 0);
        const vDome = addMesh(this.getOnionDomeGeom(), goldMat, 0, 5.44, 0);
        vDome.scale.set(0.42, 0.48, 0.42);
        addMesh(new THREE.ConeGeometry(0.08, 0.45, 6), goldMat, 0, 6.22, 0);
      } else if (arch === 'sultanate_dome') {
        // 5. DELHI SULTANATE WONDER: QUTB MINAR VICTORY TOWER & ALAI COURTYARD (1199 CE)!
        addMesh(new THREE.BoxGeometry(S * 0.92, 0.32, S * 0.92), redStoneMat, 0, 0.62, 0);
        // Side Alai Darwaza arched sandstone pavilion + Iron Pillar of Mehrauli!
        addMesh(new THREE.BoxGeometry(1.38, 1.28, 1.24), redStoneMat, -0.92, 1.4, 0.55);
        const ad = addMesh(this.getOnionDomeGeom(), marbleMat, -0.92, 2.04, 0.55);
        ad.scale.set(0.56, 0.52, 0.56);
        addMesh(new THREE.CylinderGeometry(0.06, 0.08, 1.35, 8), bronzeMat, 0.95, 1.44, 0.95);
        // Towering Fluted Tapered Red-Sandstone Qutb Minar with 4 White-Marble Cantilevered Balconies!
        const sections = [
          { rTop: 0.64, rBot: 0.78, h: 1.35, y: 1.44, m: redStoneMat },
          { rTop: 0.52, rBot: 0.64, h: 1.18, y: 2.70, m: redStoneMat },
          { rTop: 0.41, rBot: 0.52, h: 1.05, y: 3.82, m: redStoneMat },
          { rTop: 0.32, rBot: 0.41, h: 0.88, y: 4.78, m: marbleMat },
        ];
        for (const sec of sections) {
          addMesh(new THREE.CylinderGeometry(sec.rTop, sec.rBot, sec.h, 16), sec.m, 0.35, sec.y, -0.25);
          addMesh(new THREE.CylinderGeometry(sec.rTop + 0.14, sec.rTop + 0.04, 0.14, 16), marbleMat, 0.35, sec.y + sec.h * 0.5, -0.25);
        }
        const qTop = addMesh(this.getOnionDomeGeom(), goldMat, 0.35, 5.26, -0.25);
        qTop.scale.set(0.32, 0.42, 0.32);
      } else if (arch === 'vijayanagara_mandapa') {
        // 6. VIJAYANAGARA WONDER: VITTALA STONE CHARIOT & GRAND HAMPI GOPURAM (1513 CE)!
        addMesh(new THREE.BoxGeometry(S * 0.92, 0.34, S * 0.92), buffSandstoneMat, 0, 0.62, 0);
        // Centerpiece: The Iconic Sculpted Granite Vittala Stone Chariot!
        addMesh(new THREE.BoxGeometry(1.18, 0.98, 1.36), buffSandstoneMat, 0, 1.42, 0.68);
        const charRoof = addMesh(new THREE.BoxGeometry(0.86, 0.46, 0.96), goldMat, 0, 2.12, 0.68);
        void charRoof;
        const charCap = addMesh(this.getOnionDomeGeom(), teamMat, 0, 2.34, 0.68);
        charCap.scale.set(0.36, 0.42, 0.36);
        // 4 Sculpted Giant Granite Chariot Wheels!
        for (const [wx, wz] of [[-0.64, 0.24], [0.64, 0.24], [-0.64, 1.12], [0.64, 1.12]]) {
          const wheel = addMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 14), darkGraniteMat, wx, 1.08, wz);
          wheel.rotation.z = Math.PI * 0.5;
        }
        // Towering Hampi Raya Gopuram backdrop rising behind the Stone Chariot!
        const hTiers = [
          { w: 2.45, d: 0.92, h: 0.72, y: 1.16 },
          { w: 2.10, d: 0.78, h: 0.64, y: 1.84 },
          { w: 1.76, d: 0.66, h: 0.58, y: 2.45 },
          { w: 1.44, d: 0.54, h: 0.52, y: 3.00 },
          { w: 1.14, d: 0.44, h: 0.46, y: 3.49 },
        ];
        for (const ht of hTiers) {
          addMesh(new THREE.BoxGeometry(ht.w, ht.h, ht.d), roofMat, 0, ht.y, -1.02);
          addMesh(new THREE.BoxGeometry(ht.w + 0.08, 0.08, ht.d + 0.08), goldMat, 0, ht.y + ht.h * 0.5, -1.02);
        }
        const gBarrel = addMesh(new THREE.CylinderGeometry(0.34, 0.34, 1.24, 12, 1, false, 0, Math.PI), goldMat, 0, 3.82, -1.02);
        gBarrel.rotation.z = Math.PI * 0.5;
        for (let i = -2; i <= 2; i++) {
          addMesh(new THREE.ConeGeometry(0.06, 0.36, 6), goldMat, i * 0.26, 4.32, -1.02);
        }
      } else {
        // 7. MARATHA WONDER: RAIGAD CORONATION NAGARKHANA & MEGHADAMBARI THRONE CANOPY (1674 CE)!
        // Massive multi-stepped dark Sahyadri basalt citadel terrace
        addMesh(new THREE.BoxGeometry(S * 0.94, 0.62, S * 0.94), darkGraniteMat, 0, 0.74, 0);
        addMesh(new THREE.BoxGeometry(1.4, 0.32, 0.65), darkGraniteMat, 0, 0.62, 1.85);
        // Monumental Twin-Bastion Nagarkhana Ceremonial Archway!
        addMesh(new THREE.BoxGeometry(0.88, 2.55, 1.15), darkGraniteMat, -1.18, 2.28, -0.78);
        addMesh(new THREE.BoxGeometry(0.88, 2.55, 1.15), darkGraniteMat, 1.18, 2.28, -0.78);
        addMesh(new THREE.BoxGeometry(3.25, 0.85, 1.05), darkGraniteMat, 0, 3.16, -0.78);
        addMesh(new THREE.BoxGeometry(3.38, 0.16, 1.16), teamMat, 0, 3.66, -0.78);
        // Central Crowned Nagarkhana Ceremonial Pavilion!
        addMesh(new THREE.BoxGeometry(1.62, 0.72, 0.88), darkGraniteMat, 0, 4.08, -0.78);
        const nagRoof = new THREE.ConeGeometry(1.18, 0.98, 4);
        nagRoof.rotateY(Math.PI * 0.25);
        addMesh(nagRoof, roofMat, 0, 4.92, -0.78);
        addMesh(new THREE.ConeGeometry(0.1, 0.45, 8), goldMat, 0, 5.58, -0.78);
        // Foreground Elevated Royal Meghadambari Coronation Canopy over Golden Simhasana Throne!
        addMesh(new THREE.BoxGeometry(1.36, 0.34, 1.36), buffSandstoneMat, 0, 1.22, 0.72);
        for (const [tx, tz] of [[-0.5, 0.22], [0.5, 0.22], [-0.5, 1.22], [0.5, 1.22]]) {
          addMesh(new THREE.CylinderGeometry(0.06, 0.075, 1.18, 8), goldMat, tx, 1.96, tz);
        }
        const canopy = addMesh(this.getOnionDomeGeom(), goldMat, 0, 2.54, 0.72);
        canopy.scale.set(0.62, 0.62, 0.62);
        // Twin Giant Fluttering Bhagwa Saffron Sovereignty Standards!
        addBanner(-1.18, 3.65, -0.78, 1.85);
        addBanner(1.18, 3.65, -0.78, 1.85);
      }
      addBanner(-S * 0.42, 1.15, S * 0.42, 1.55);
      addBanner(S * 0.42, 1.15, S * 0.42, 1.55);
    } else {
      // === MILITARY & CIVIC HALLS (Sainik Shala, Ashvashala, Pilkhana, Dhanush Shala, Dhanagar, Karkhana) ===
      maxHeight = b.type === 'pilkhana' ? 3.5 : 2.75;
      addGroundedPlinth(S * 0.94, 0.26, S * 0.94);
      const mainM = useMarble && era >= 3 ? marbleMat : wallMat;
      const bodyH = b.type === 'pilkhana' ? 1.35 : 1.0;
      addMesh(new THREE.BoxGeometry(S * 0.8, bodyH, S * 0.8), mainM, 0, 0.24 + bodyH * 0.5, 0);
      addArchedPortal(0.62, bodyH * 0.74, 0, 0.24 + bodyH * 0.38, S * 0.40, 0);
      // Carved sandstone roof terrace + slender empire-pigment frieze band + corner merlons!
      addMesh(new THREE.BoxGeometry(S * 0.92, 0.12, S * 0.92), corniceStoneMat, 0, 0.26 + bodyH, 0);
      addMesh(new THREE.BoxGeometry(S * 0.86, 0.08, S * 0.86), corniceStoneMat, 0, 0.35 + bodyH, 0);
      addMesh(new THREE.BoxGeometry(S * 0.88, 0.045, S * 0.88), teamMat, 0, 0.31 + bodyH, 0);
      const mOff = S * 0.4;
      for (const [mx, mz] of [[-mOff, -mOff], [mOff, -mOff], [-mOff, mOff], [mOff, mOff]]) {
        addMesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), corniceStoneMat, mx, 0.44 + bodyH, mz);
      }

      if (era >= 3) {
        const dScale = 0.48;
        const d = addMesh(this.getOnionDomeGeom(), era >= 4 ? goldMat : roofMat, 0, 0.3 + bodyH, 0);
        d.scale.set(dScale, dScale * 1.15, dScale);
      } else {
        const rPy = new THREE.ConeGeometry(S * 0.56, 0.86, 4);
        rPy.rotateY(Math.PI * 0.25);
        addMesh(rPy, roofMat, 0, 0.72 + bodyH, 0);
      }
      if (BUILDINGS[b.type].trains) {
        addBanner(S * 0.34, 0.35 + bodyH, -S * 0.34, 1.0);
      }
    }

    // === 3D BAMBOO SCAFFOLDING, LEANING LADDER & ANIMATED STONE HOIST (FOR UNFINISHED BUILDINGS!) ===
    let scaffoldGroup: THREE.Group | null = null;
    let hoistBlock: THREE.Mesh | null = null;
    if (!b.built && !BUILDINGS[b.type].isFarm) {
      scaffoldGroup = new THREE.Group();
      const bamMat = this.getMat('bamboo_scaff', () => new THREE.MeshStandardMaterial({ color: '#b89452', roughness: 0.86 }));
      const half = S * 0.48;
      const scH = Math.min(2.6, maxHeight * 0.75);

      // 4 Vertical lashed bamboo scaffolding poles + horizontal plank catwalks
      for (const [px, pz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.048, scH, 6), bamMat);
        pole.position.set(px, scH * 0.5, pz);
        pole.castShadow = true;
        scaffoldGroup.add(pole);
      }
      for (const yLvl of [scH * 0.42, scH * 0.82]) {
        for (const zSide of [-half, half]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(S * 0.98, 0.06, 0.1), bamMat);
          beam.position.set(0, yLvl, zSide);
          scaffoldGroup.add(beam);
        }
        for (const xSide of [-half, half]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, S * 0.98), bamMat);
          beam.position.set(xSide, yLvl, 0);
          scaffoldGroup.add(beam);
        }
      }
      // Leaning mason ladder + stone supply pile + animated hoisted sandstone block!
      const lad = new THREE.Mesh(new THREE.BoxGeometry(0.28, scH * 0.92, 0.05), woodMat);
      lad.position.set(-0.2, scH * 0.42, half + 0.16);
      lad.rotation.x = -0.28;
      scaffoldGroup.add(lad);

      hoistBlock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.28), wallMat);
      hoistBlock.position.set(half * 0.8, scH * 0.6, half * 0.8);
      hoistBlock.castShadow = true;
      scaffoldGroup.add(hoistBlock);

      root.add(scaffoldGroup);
      mergeStaticMeshesByMaterial(scaffoldGroup, new Set<THREE.Object3D>([hoistBlock]));
    }

    // Merge all static architectural sub-meshes!
    // Built monuments merge by PBR texture trio (collapses 12 materials -> 2-4 draw calls with exact color/PBR!)
    // Unfinished buildings merge by material preserving their per-instance hardware clipPlane!
    const animatedSet = new Set<THREE.Object3D>();
    for (let i = 0; i < glowHalos.length; i++) animatedSet.add(glowHalos[i]);
    if (b.built) {
      mergeArchitecturalMeshesByTexture(monumentGroup, this.mergedPbrMats, animatedSet);
      mergeStaticMeshesByMaterial(monumentGroup, animatedSet);
    } else {
      mergeStaticMeshesByMaterial(monumentGroup, animatedSet);
    }

    // Cache merged monument as a shared GPU template for instant O(1) reuse across identical built buildings!
    if (b.built) {
      monumentGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !this.sharedGeomSet.has(obj.geometry)) {
          this.templateGeomSet.add(obj.geometry);
        }
      });
      this.builtTemplates.set(key, {
        monumentTemplate: monumentGroup.clone(true),
        bannerOffsets,
        maxHeight,
      });
      root.updateMatrixWorld(true);
      root.matrixAutoUpdate = false;
      monumentGroup.matrixAutoUpdate = false;
      monumentGroup.traverse((obj) => {
        if (!obj.userData.isGlowHalo) {
          obj.matrixAutoUpdate = false;
        }
      });
    }

    return {
      id: b.id,
      key,
      root,
      monumentGroup,
      scaffoldGroup,
      clipPlane,
      bannerOffsets,
      teamColor,
      hoistBlock,
      glowHalos,
      baseY,
      maxHeight,
      wasBuilt: b.built,
    };
  }

  /** Consolidates ALL built static monuments on the map by material into ~6 shared GPU draw calls! */
  private rebuildStaticBuiltBatch(): void {
    while (this.staticBuiltBatch.children.length > 0) {
      const m = this.staticBuiltBatch.children[0] as THREE.Mesh;
      this.staticBuiltBatch.remove(m);
      m.geometry.dispose();
    }

    const buckets = new Map<
      string,
      { mat: THREE.Material; castShadow: boolean; receiveShadow: boolean; geoms: THREE.BufferGeometry[] }
    >();
    const matIds = new Map<THREE.Material, number>();
    let nextMatId = 1;

    for (const inst of this.instances.values()) {
      if (!inst.wasBuilt) continue;
      inst.root.updateMatrixWorld(true);
      inst.monumentGroup.traverse((obj) => {
        if (
          !(obj instanceof THREE.Mesh) ||
          obj instanceof THREE.InstancedMesh ||
          Array.isArray(obj.material) ||
          obj.userData.isGlowHalo
        ) {
          return;
        }
        const mat = obj.material as THREE.Material;
        let mid = matIds.get(mat);
        if (!mid) {
          mid = nextMatId++;
          matIds.set(mat, mid);
        }
        const bKey = `${mid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`;
        let bucket = buckets.get(bKey);
        if (!bucket) {
          bucket = {
            mat,
            castShadow: obj.castShadow,
            receiveShadow: obj.receiveShadow,
            geoms: [],
          };
          buckets.set(bKey, bucket);
        }
        const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
        g.applyMatrix4(obj.matrixWorld);
        bucket.geoms.push(g);
      });
      // Once absorbed into consolidated staticBuiltBatch, detach individual monument meshes!
      if (inst.glowHalos.length > 0) {
        inst.monumentGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && !o.userData.isGlowHalo) o.visible = false;
        });
      } else if (inst.root.parent === this.group) {
        this.group.remove(inst.root);
      }
    }

    for (const bucket of buckets.values()) {
      if (bucket.geoms.length === 0) continue;
      const merged = bucket.geoms.length === 1 ? bucket.geoms[0] : mergeGeometries(bucket.geoms, false);
      if (bucket.geoms.length > 1) {
        for (const g of bucket.geoms) g.dispose();
      }
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.staticBuiltBatch.add(mesh);
    }
  }

  private removeInstance(inst: BuildingInstance3D): void {
    this.group.remove(inst.root);
    inst.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!this.sharedGeomSet.has(obj.geometry) && !this.templateGeomSet.has(obj.geometry)) {
          obj.geometry.dispose();
        }
      }
    });
  }

  dispose(): void {
    while (this.staticBuiltBatch.children.length > 0) {
      const m = this.staticBuiltBatch.children[0] as THREE.Mesh;
      this.staticBuiltBatch.remove(m);
      m.geometry.dispose();
    }
    for (const inst of this.instances.values()) this.removeInstance(inst);
    this.instances.clear();
    for (const g of this.templateGeomSet) g.dispose();
    this.templateGeomSet.clear();
    this.builtTemplates.clear();
    for (const m of this.sharedMaterials.values()) m.dispose();
    this.sharedMaterials.clear();
    for (const m of this.mergedPbrMats.values()) m.dispose();
    this.mergedPbrMats.clear();
    for (const m of this.sharedBasicMats.values()) m.dispose();
    this.sharedBasicMats.clear();
    if (this.bannerPool) {
      this.group.remove(this.bannerPool);
      this.bannerPool.dispose();
      this.bannerPool = null;
    }
    this.bannerGeom.dispose();
    this.bannerMat.dispose();
    for (const g of this.sharedGeoms.values()) g.dispose();
    this.sharedGeoms.clear();
    this.sharedGeomSet.clear();
  }
}
