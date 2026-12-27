import * as THREE from 'three';
import {
  BUILDINGS,
  CIVILIZATIONS,
  type BuildingState,
  type CivId,
  type EraNumber,
  type PlayerState,
} from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

interface BuildingInstance3D {
  id: number;
  key: string;
  root: THREE.Group;
  monumentGroup: THREE.Group;
  scaffoldGroup: THREE.Group | null;
  clipPlane: THREE.Plane;
  banners: THREE.Mesh[];
  hoistBlock: THREE.Mesh | null;
  torchLights: THREE.PointLight[];
  baseY: number;
  maxHeight: number;
  wasBuilt: boolean;
}

/**
 * Full 3D PBR Medieval Indian Architecture Engine:
 * - All 18 building types across 6 authentic Indian civilization architectural styles
 *   (Chola Dravidian Vimana, Rajput Mewar Chhatri, Mughal Marble Onion Dome & Minarets,
 *   Vijayanagara Mandapa, Sultanate Ribbed Dome, Maratha Basalt Hill-Fort).
 * - True Era 1 -> Era 4 + Tech (shilpa_masonry, eri_hydraulics) visual evolution with real
 *   metallic gilded domes, bronze parapet cannons & flickering PointLight entrance braziers!
 * - Real 3D brick-by-brick rising construction via hardware clipping plane + 3D bamboo scaffolding,
 *   leaning ladders & live animated pulley stone hoist!
 */
export class Buildings3DManager {
  readonly group = new THREE.Group();
  private instances = new Map<number, BuildingInstance3D>();
  private sharedMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private sharedGeoms = new Map<string, THREE.BufferGeometry>();

  constructor(private readonly pbr: PbrTextureLibrary) {}

  private getMat(key: string, factory: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    let m = this.sharedMaterials.get(key);
    if (!m) {
      m = factory();
      this.sharedMaterials.set(key, m);
    }
    return m;
  }

  private getGeom(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.sharedGeoms.get(key);
    if (!g) {
      g = factory();
      this.sharedGeoms.set(key, g);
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

  sync(
    buildings: BuildingState[],
    playersById: Map<number, PlayerState>,
    terrain3d: Terrain3D,
    animTime: number,
  ): void {
    const aliveIds = new Set<number>();
    const baolis = buildings.filter((b) => b.built && b.type === 'baoli');

    for (const b of buildings) {
      aliveIds.add(b.id);
      const owner = playersById.get(b.ownerId);
      const civId: CivId = owner?.civ ?? 'chola';
      const teamColor = owner?.color ?? '#e07a16';
      const era: EraNumber = owner?.era ?? 1;
      const hasMasonry = !!owner?.techs.includes('shilpa_masonry');
      const hasEri = !!owner?.techs.includes('eri_hydraulics');

      const cx = b.tileX + b.size * 0.5;
      const cz = b.tileY + b.size * 0.5;
      const isIrrigated = Boolean(
        BUILDINGS[b.type].isFarm &&
          baolis.some(
            (bl) =>
              bl.ownerId === b.ownerId &&
              Math.hypot(bl.tileX + bl.size * 0.5 - cx, bl.tileY + bl.size * 0.5 - cz) <=
                (hasEri ? 9.5 : 7.5),
          ),
      );

      const variantKey = `${b.type}|${civId}|${teamColor}|e${era}|m${hasMasonry ? 1 : 0}|i${isIrrigated ? 1 : 0}|g${b.gateOpen ? 1 : 0}`;
      let inst = this.instances.get(b.id);

      if (!inst || inst.key !== variantKey) {
        if (inst) this.removeInstance(inst);
        const baseY = b.type === 'bandar' ? WATER_Y : terrain3d.sampleHeight(cx, cz);
        inst = this.createBuilding3D(b, civId, teamColor, era, hasMasonry, isIrrigated, baseY, variantKey);
        this.instances.set(b.id, inst);
        this.group.add(inst.root);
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

      // Animate fluttering 3D flags in global wind!
      for (let i = 0; i < inst.banners.length; i++) {
        const flag = inst.banners[i];
        flag.rotation.y = Math.sin(animTime * 4.4 + b.id + i * 1.3) * 0.24 + 0.25;
      }

      // Flicker Era 4 torch braziers & Topkhana/Lohakara forge glow!
      for (let i = 0; i < inst.torchLights.length; i++) {
        const lt = inst.torchLights[i];
        lt.intensity = 1.65 + Math.sin(animTime * 14 + b.id * 3 + i * 2.1) * 0.42;
      }
    }

    for (const [id, inst] of this.instances) {
      if (!aliveIds.has(id)) {
        this.removeInstance(inst);
        this.instances.delete(id);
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
    const monumentGroup = new THREE.Group();
    root.add(monumentGroup);

    const banners: THREE.Mesh[] = [];
    const torchLights: THREE.PointLight[] = [];

    // Civilization-authentic PBR materials!
    const useMarble = era >= 3 && (arch === 'mughal_pietradura' || arch === 'sultanate_dome');
    const useRedStone = arch === 'mughal_pietradura' || arch === 'sultanate_dome';
    const useBasalt = arch === 'maratha_bastion';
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
      color: era === 1 ? '#d8c3a0' : useBasalt ? '#b0aaa2' : '#ffffff',
      roughness: 0.84,
      metalness: 0.04,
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

    const addBanner = (x: number, y: number, z: number, tall = 1.1) => {
      addMesh(new THREE.CylinderGeometry(0.025, 0.032, tall, 6), woodMat, x, y + tall * 0.5, z);
      addMesh(new THREE.SphereGeometry(0.055, 8, 6), goldMat, x, y + tall + 0.03, z);
      const fGeom = new THREE.PlaneGeometry(0.56, 0.28);
      fGeom.translate(0.28, 0, 0);
      const fMat = new THREE.MeshStandardMaterial({
        color: teamColor,
        roughness: 0.58,
        side: THREE.DoubleSide,
      });
      const flag = new THREE.Mesh(fGeom, fMat);
      flag.position.set(x, y + tall - 0.16, z);
      flag.castShadow = true;
      monumentGroup.add(flag);
      banners.push(flag);
    };

    const S = b.size;
    let maxHeight = 2.8;

    // Grounded recessed stone foundation plinth extending -0.45 below ground (ZERO floating on slopes!)
    const addGroundedPlinth = (w: number, h: number, d: number) => {
      addMesh(new THREE.BoxGeometry(w, h + 0.45, d), plinthMat, 0, (h - 0.45) * 0.5, 0);
    };

    if (BUILDINGS[b.type].isFarm) {
      // === KHET FARM: 3D Plowed Soil Furrows + Swaying Rice/Wheat Crop Rows! ===
      maxHeight = 0.6;
      const farmBase = new THREE.Mesh(
        new THREE.BoxGeometry(S * 0.94, 0.12, S * 0.94),
        new THREE.MeshStandardMaterial({
          map: this.pbr.plowedFarmTex.map,
          normalMap: this.pbr.plowedFarmTex.normalMap,
          color: isIrrigated ? '#7a6946' : '#967c54',
          roughness: 0.94,
        }),
      );
      farmBase.position.y = 0.02;
      farmBase.receiveShadow = true;
      monumentGroup.add(farmBase);

      const cropMat = new THREE.MeshStandardMaterial({
        color: isIrrigated ? '#64b842' : '#d8b648',
        roughness: 0.85,
      });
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
        for (const [bx, bz] of [[-0.55, bOff], [0.55, bOff]]) {
          addMesh(new THREE.CylinderGeometry(0.08, 0.05, 0.34, 8), bronzeMat, bx, 0.5, bz);
          const flame = addMesh(
            new THREE.ConeGeometry(0.08, 0.2, 7),
            new THREE.MeshBasicMaterial({ color: '#ffbb38' }),
            bx,
            0.74,
            bz,
            false,
          );
          void flame;
          const pt = new THREE.PointLight('#ff962e', 1.7, 5.5, 1.6);
          pt.position.set(bx, 0.95, bz);
          monumentGroup.add(pt);
          torchLights.push(pt);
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
      // Glowing Brass Harbor Beacon Lantern + PointLight reflecting on the river!
      addMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.35, 6), woodMat, 0.72, deckY + 0.72, -0.58);
      addMesh(
        new THREE.SphereGeometry(0.12, 10, 8),
        new THREE.MeshBasicMaterial({ color: '#ffdf75' }),
        0.72,
        deckY + 1.44,
        -0.58,
        false,
      );
      if (b.built) {
        const lanLight = new THREE.PointLight('#ffcc55', 1.9, 6.8, 1.5);
        lanLight.position.set(0.72, deckY + 1.45, -0.58);
        monumentGroup.add(lanLight);
        torchLights.push(lanLight);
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
      const poolMat = new THREE.MeshStandardMaterial({
        color: '#126e82',
        normalMap: this.pbr.waterNormalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 0.14,
        metalness: 0.18,
      });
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
      addMesh(
        new THREE.BoxGeometry(0.48, 0.42, 0.14),
        new THREE.MeshBasicMaterial({ color: '#ff8a24' }),
        0.15,
        0.52,
        S * 0.38,
        false,
      );
      if (b.built) {
        const forgeLight = new THREE.PointLight('#ff7c24', 1.8, 5.2, 1.6);
        forgeLight.position.set(0.15, 0.65, S * 0.5);
        monumentGroup.add(forgeLight);
        torchLights.push(forgeLight);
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
        addMesh(new THREE.BoxGeometry(0.46, 0.08, 0.42), new THREE.MeshStandardMaterial({ color: sc, roughness: 0.72 }), sx, 0.74, sz);
        addMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 5), woodMat, sx - 0.18, 0.44, sz + 0.15);
        addMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 5), woodMat, sx + 0.18, 0.44, sz + 0.15);
      });
    } else {
      // === MILITARY & CIVIC HALLS (Sainik Shala, Ashvashala, Pilkhana, Dhanush Shala, Mandir, Dhanagar, Karkhana) ===
      maxHeight = b.type === 'pilkhana' || b.type === 'mandir' ? 3.5 : 2.75;
      addGroundedPlinth(S * 0.94, 0.26, S * 0.94);
      const mainM = useMarble && (b.type === 'mandir' || era >= 3) ? marbleMat : wallMat;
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

      if (b.type === 'mandir' || era >= 3) {
        const dScale = b.type === 'mandir' ? 0.65 : 0.48;
        const d = addMesh(this.getOnionDomeGeom(), b.type === 'mandir' || era >= 4 ? goldMat : roofMat, 0, 0.3 + bodyH, 0);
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
    }

    return {
      id: b.id,
      key,
      root,
      monumentGroup,
      scaffoldGroup,
      clipPlane,
      banners,
      hoistBlock,
      torchLights,
      baseY,
      maxHeight,
      wasBuilt: b.built,
    };
  }

  private removeInstance(inst: BuildingInstance3D): void {
    this.group.remove(inst.root);
    inst.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Dispose non-shared geometries cleanly
        if (!Array.from(this.sharedGeoms.values()).includes(obj.geometry)) {
          obj.geometry.dispose();
        }
      }
    });
  }

  dispose(): void {
    for (const inst of this.instances.values()) this.removeInstance(inst);
    this.instances.clear();
    for (const m of this.sharedMaterials.values()) m.dispose();
    this.sharedMaterials.clear();
    for (const g of this.sharedGeoms.values()) g.dispose();
    this.sharedGeoms.clear();
  }
}
