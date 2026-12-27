import * as THREE from 'three';
import type { MapPresetId, ResourceNode } from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

interface PropInstance3D {
  id: number;
  key: string;
  root: THREE.Group;
  kind: ResourceNode['kind'];
  treePivot?: THREE.Group; // Standing/falling 3D tree pivot above cut stump for chop-shudder & gravity timber fall!
  fishMeshes?: Array<{ mesh: THREE.Group; tail: THREE.Mesh; idx: number; isShore: boolean }>;
  fishRings?: THREE.Mesh[];
  relicCore?: THREE.Mesh;
}

function hash1(n: number, salt = 0): number {
  let x = Math.imul(n + 37, 374761393) + Math.imul(salt, 668265263);
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Full 3D PBR Natural World Props Engine:
 * - Dense Wind-Swaying Indian Banyan/Teak Forests (branching trunks, aerial prop roots & 10-card
 *   individual pointed-leaf botanical canopies casting real dappled shadows across the forest floor!)
 * - Arched Feathery Date Palms, Kaveri Bamboo Groves & Physical Felled Timber Logs
 * - Craggy Multi-Boulder PBR Granite Stone Quarries & Gleaming Metallic Suvarna Gold Mines (3 depletion stages!)
 * - Fruit-Laden Mango/Pomegranate Orchard Bushes & Radiant Golden Sacred Relics
 * - Genuine Articulated 3D Swimming & Breaching Fish Schools gliding beneath our refracted water!
 */
export class Props3DManager {
  readonly group = new THREE.Group();
  private instances = new Map<number, PropInstance3D>();
  private windUniform = { value: 0 };

  private barkMat: THREE.MeshStandardMaterial;
  private cutWoodMat: THREE.MeshStandardMaterial;
  private leafCardMat: THREE.MeshStandardMaterial;
  private palmCardMat: THREE.MeshStandardMaterial;
  private bambooMat: THREE.MeshStandardMaterial;
  private graniteMat: THREE.MeshStandardMaterial;
  private graniteLightMat: THREE.MeshStandardMaterial;
  private goldHostRockMat: THREE.MeshStandardMaterial;
  private goldCrystalMat: THREE.MeshStandardMaterial;
  private goldOreVeinMat: THREE.MeshStandardMaterial;
  private mangoMat: THREE.MeshStandardMaterial;
  private pomMat: THREE.MeshStandardMaterial;
  private relicGoldMat: THREE.MeshStandardMaterial;
  private fishBodyMat: THREE.MeshStandardMaterial;
  private fishSilverMat: THREE.MeshStandardMaterial;

  private craggyRockGeoms: THREE.BufferGeometry[] = [];
  private leafCardGeom: THREE.BufferGeometry;
  private palmFrondGeom: THREE.BufferGeometry;

  constructor(pbr: PbrTextureLibrary) {
    this.barkMat = new THREE.MeshStandardMaterial({
      map: pbr.carvedTeak.map,
      normalMap: pbr.carvedTeak.normalMap,
      color: '#c29e76',
      roughness: 0.92,
    });
    this.cutWoodMat = new THREE.MeshStandardMaterial({ color: '#d8b47c', roughness: 0.85 });
    this.bambooMat = new THREE.MeshStandardMaterial({ color: '#6b9a3c', roughness: 0.62 });

    // GPU-animated wind sway shader on all 3D leaf canopies & palm fronds!
    const attachCanopyWind = (mat: THREE.MeshStandardMaterial, amp: number) => {
      const uT = this.windUniform;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = uT;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec4 wPos0 = modelMatrix * vec4(transformed, 1.0);
            float hMask = clamp((wPos0.y - 0.72) * 0.48, 0.0, 1.0);
            transformed.x += sin(uWindTime * 1.85 + wPos0.x * 0.45 + wPos0.z * 0.35) * ${amp.toFixed(3)} * hMask;
            transformed.z += cos(uWindTime * 1.45 - wPos0.x * 0.3 + wPos0.z * 0.45) * ${(amp * 0.7).toFixed(3)} * hMask;`,
          );
      };
    };

    this.leafCardMat = new THREE.MeshStandardMaterial({
      map: pbr.leafClusterTex,
      color: '#d8e8b8',
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });
    attachCanopyWind(this.leafCardMat, 0.085);

    this.palmCardMat = new THREE.MeshStandardMaterial({
      map: pbr.palmFrondTex,
      color: '#dce8ba',
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });
    attachCanopyWind(this.palmCardMat, 0.14);

    this.graniteMat = new THREE.MeshStandardMaterial({
      map: pbr.terrainRock.map,
      normalMap: pbr.terrainRock.normalMap,
      color: '#d4d0c8',
      roughness: 0.78,
      metalness: 0.08,
      flatShading: true,
    });
    this.graniteLightMat = new THREE.MeshStandardMaterial({
      map: pbr.terrainRock.map,
      normalMap: pbr.terrainRock.normalMap,
      color: '#ece8df',
      roughness: 0.68,
      metalness: 0.12,
      flatShading: true,
    });
    // Sunlit Warm Ochre-Quartz Host Cliff Rock for Suvarna Gold Mines (AoE II:DE / AoE IV clarity — ZERO dark mud!)
    this.goldHostRockMat = new THREE.MeshStandardMaterial({
      map: pbr.terrainRock.map,
      normalMap: pbr.terrainRock.normalMap,
      color: '#d6b67c',
      roughness: 0.72,
      metalness: 0.14,
      flatShading: true,
    });
    // Gleaming 24k Pure Metallic Gold Ore Slabs & Crystalline Veins!
    this.goldCrystalMat = new THREE.MeshStandardMaterial({
      color: '#ffda44',
      roughness: 0.16,
      metalness: 0.96,
      emissive: '#6e4700',
      emissiveIntensity: 0.28,
      flatShading: true,
    });
    this.goldOreVeinMat = new THREE.MeshStandardMaterial({
      color: '#f5be2c',
      roughness: 0.24,
      metalness: 0.90,
      emissive: '#4f3200',
      emissiveIntensity: 0.20,
      flatShading: true,
    });

    this.mangoMat = new THREE.MeshStandardMaterial({ color: '#f5a623', roughness: 0.38 });
    this.pomMat = new THREE.MeshStandardMaterial({ color: '#d43632', roughness: 0.4 });
    this.relicGoldMat = new THREE.MeshStandardMaterial({
      color: '#ffe052',
      roughness: 0.16,
      metalness: 0.96,
      emissive: '#8f5e00',
      emissiveIntensity: 0.4,
    });
    this.fishBodyMat = new THREE.MeshStandardMaterial({
      color: '#347486',
      roughness: 0.30,
      metalness: 0.44,
    });
    this.fishSilverMat = new THREE.MeshStandardMaterial({
      color: '#c4e6ea',
      roughness: 0.24,
      metalness: 0.55,
    });

    // Pre-build 4 distinct sculpted faceted craggy rock polyhedra (ZERO cubes!)
    for (let v = 0; v < 4; v++) {
      const g = new THREE.IcosahedronGeometry(0.42, 1);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const k = 0.72 + hash1(Math.round((vx + 2) * 19) * 31 + Math.round((vy + 2) * 23) * 17 + Math.round((vz + 2) * 13), v * 41) * 0.48;
        pos.setXYZ(i, vx * k * 1.15, vy * k * 0.82, vz * k * 1.05);
      }
      g.computeVertexNormals();
      this.craggyRockGeoms.push(g);
    }

    this.leafCardGeom = new THREE.PlaneGeometry(1.42, 1.42);

    // Curved arched palm frond geometry!
    const pf = new THREE.PlaneGeometry(0.62, 1.45, 2, 6);
    pf.translate(0, 0.72, 0);
    const pPos = pf.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const y = pPos.getY(i);
      const t = y / 1.45;
      pPos.setZ(i, t * t * 0.65);
    }
    pf.computeVertexNormals();
    this.palmFrondGeom = pf;
  }

  sync(
    resources: ResourceNode[],
    preset: MapPresetId,
    terrain3d: Terrain3D,
    animTime: number,
    simTime: number,
  ): void {
    this.windUniform.value = animTime;
    const aliveIds = new Set<number>();

    for (const r of resources) {
      aliveIds.add(r.id);
      const ratio = r.amount / Math.max(1, r.maxAmount);
      const stage = ratio > 0.62 ? 0 : ratio > 0.28 ? 1 : 2;
      // Keep the full standing 3D tree mounted during its 0.95s gravity-driven timber fall!
      const fallAge = r.felled && r.fellTime !== undefined ? simTime - r.fellTime : 99;
      const isFalling = r.kind === 'teak_forest' && !!r.felled && fallAge >= 0 && fallAge < 0.95;
      const showLog = r.kind === 'teak_forest' && !!r.felled && !isFalling;

      const key = `${r.kind}|${preset}|s${stage}|f${showLog ? 1 : 0}`;
      let inst = this.instances.get(r.id);

      if (!inst || inst.key !== key) {
        if (inst) this.removeInstance(inst);
        const y = r.kind === 'fish_shoal' || r.kind === 'shore_fish' ? WATER_Y : terrain3d.sampleHeight(r.x, r.y);
        inst = this.createProp3D(r, preset, stage, y, key, showLog);
        this.instances.set(r.id, inst);
        this.group.add(inst.root);
      }

      // Live Tree Chop-Shudder & Smooth Gravity-Driven 3D Tree Topple Animation!
      if (inst.treePivot) {
        if (isFalling) {
          const ft = Math.min(1, fallAge / 0.85);
          // Realistic gravity acceleration (t^2.3) + subtle ground bounce on touchdown!
          const fallRad =
            ft < 0.84
              ? Math.pow(ft / 0.84, 2.3) * (Math.PI * 0.48)
              : Math.PI * 0.48 - Math.abs(Math.sin(((ft - 0.84) / 0.16) * Math.PI)) * 0.08;
          const fa = r.fallAngle ?? 0.5;
          inst.treePivot.rotation.order = 'YXZ';
          inst.treePivot.rotation.y = -fa;
          inst.treePivot.rotation.z = -fallRad;
          inst.treePivot.rotation.x = 0;
        } else {
          const hitAge = r.lastHitTime !== undefined ? simTime - r.lastHitTime : 99;
          if (hitAge >= 0 && hitAge < 0.36) {
            // Sharp damped trunk & canopy shudder on every axe blow!
            const shake = Math.sin(hitAge * 46) * Math.exp(-hitAge * 9.5) * 0.095;
            inst.treePivot.rotation.set(shake * 0.6, 0, shake);
          } else {
            inst.treePivot.rotation.set(0, 0, 0);
          }
        }
      }

      // Live animation: Natural graceful UNDERWATER swimming fish schools + subtle surface ripple rings!
      // (ZERO unnatural flying/leaping silver fish!)
      if (inst.fishMeshes) {
        for (let i = 0; i < inst.fishMeshes.length; i++) {
          const fm = inst.fishMeshes[i];
          const spd = fm.isShore ? 0.62 + (i % 3) * 0.12 : 0.72 + (i % 3) * 0.14;
          const t = animTime * spd + i * 1.48 + (r.id % 11);
          const rx = fm.isShore ? 0.32 + (i % 2) * 0.14 : 0.52 + (i % 3) * 0.18;
          const rz = fm.isShore ? 0.26 + (i % 3) * 0.10 : 0.38 + (i % 2) * 0.16;
          const fx = Math.cos(t) * rx;
          const fz = Math.sin(t * 1.5) * rz;
          const vx = -Math.sin(t) * rx;
          const vz = 1.5 * Math.cos(t * 1.5) * rz;
          // Gentle natural depth bobbing strictly UNDER the water surface (clearly readable, ZERO jumping!)
          const depthY = fm.isShore
            ? -0.042 + Math.sin(t * 1.8 + i) * 0.014
            : -0.072 + Math.sin(t * 1.4 + i * 1.7) * 0.022;
          fm.mesh.visible = true;
          fm.mesh.position.set(fx, depthY, fz);
          fm.mesh.rotation.set(0, Math.atan2(vx, vz), Math.sin(animTime * 4.5 + i) * 0.06);
          fm.tail.rotation.y = Math.sin(animTime * 7.8 + i * 2.1) * 0.38;
        }
      }
      if (inst.fishRings) {
        for (let i = 0; i < inst.fishRings.length; i++) {
          const ring = inst.fishRings[i];
          const cyc = (animTime * 0.42 + i * 0.5 + (r.id % 5) * 0.17) % 1;
          ring.scale.setScalar(0.32 + cyc * 1.05);
          (ring.material as THREE.MeshBasicMaterial).opacity = (1 - cyc) * (1 - cyc) * 0.34;
        }
      }
      if (inst.relicCore) {
        inst.relicCore.rotation.y = animTime * 1.25;
        inst.relicCore.position.y = 0.85 + Math.sin(animTime * 2.8 + r.id) * 0.08;
      }
    }

    for (const [id, inst] of this.instances) {
      if (!aliveIds.has(id)) {
        this.removeInstance(inst);
        this.instances.delete(id);
      }
    }
  }

  private createProp3D(
    r: ResourceNode,
    preset: MapPresetId,
    stage: number,
    baseY: number,
    key: string,
    showLog: boolean,
  ): PropInstance3D {
    const root = new THREE.Group();
    root.position.set(r.x, baseY, r.y);
    const v1 = hash1(r.id, 1);
    const v2 = hash1(r.id, 2);
    const v3 = hash1(r.id, 3);

    if (r.kind === 'teak_forest') {
      // Uniform 25% smaller trees (0.75x) so dense forests frame buildings & villagers with crisp AoE II/IV proportion!
      const TREE_SCALE = 0.75;
      if (showLog) {
        const logGroup = new THREE.Group();
        logGroup.scale.setScalar(TREE_SCALE);
        root.add(logGroup);

        // Freshly felled 3D cut stump + fallen horizontal timber log + resting leafy bough!
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.30, 8), this.barkMat);
        stump.position.y = 0.14;
        stump.castShadow = true;
        logGroup.add(stump);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.025, 8), this.cutWoodMat);
        cap.position.y = 0.295;
        logGroup.add(cap);

        const len = stage === 0 ? 1.38 : stage === 1 ? 0.94 : 0.52;
        const fa = r.fallAngle ?? v1 * 6.28;
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, len, 9), this.barkMat);
        log.rotation.z = Math.PI * 0.5;
        log.rotation.y = -fa;
        log.position.set(Math.cos(fa) * (len * 0.5 + 0.18), 0.15, Math.sin(fa) * (len * 0.5 + 0.18));
        log.castShadow = true;
        log.receiveShadow = true;
        logGroup.add(log);

        // Fresh pale cut ends on fallen log
        const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 8), this.cutWoodMat);
        endCap.rotation.z = Math.PI * 0.5;
        endCap.rotation.y = -fa;
        endCap.position.set(Math.cos(fa) * 0.18, 0.15, Math.sin(fa) * 0.18);
        logGroup.add(endCap);

        // Resting leafy green branch crown at the fallen tip on full logs!
        if (stage === 0) {
          const tipX = Math.cos(fa) * (len + 0.22);
          const tipZ = Math.sin(fa) * (len + 0.22);
          for (let c = 0; c < 2; c++) {
            const card = new THREE.Mesh(this.leafCardGeom, this.leafCardMat);
            card.position.set(tipX, 0.32, tipZ);
            card.rotation.y = fa + c * 1.4;
            card.rotation.x = 0.72;
            card.scale.setScalar(0.76);
            card.castShadow = true;
            logGroup.add(card);
          }
        }
        return { id: r.id, key, root, kind: r.kind };
      } else {
        // Stationary cut-base stump anchored in ground + treePivot group that shudders on hits & topples over!
        const baseStump = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.24, 0.26, 8), this.barkMat);
        baseStump.position.y = 0.12 * TREE_SCALE;
        baseStump.scale.setScalar(TREE_SCALE);
        baseStump.castShadow = true;
        root.add(baseStump);
        const treePivot = new THREE.Group();
        treePivot.position.y = 0.18 * TREE_SCALE;
        treePivot.scale.setScalar(TREE_SCALE);
        root.add(treePivot);

        const isPalm = preset === 'thar_frontier' || (preset === 'kaveri_delta' && r.id % 5 === 0);
        const isBamboo = preset === 'kaveri_delta' && r.id % 5 === 2;

        if (isPalm) {
          // Graceful Arched Date Palm with 8 Feathery Swaying 3D Palm Fronds!
          const h = 2.1 + v1 * 0.55;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.17, h, 7), this.barkMat);
          trunk.position.set(0.08, h * 0.44, 0.05);
          trunk.rotation.z = -0.1;
          trunk.castShadow = true;
          treePivot.add(trunk);

          for (let f = 0; f < 8; f++) {
            const ang = (f / 8) * Math.PI * 2 + v2 * 2;
            const frond = new THREE.Mesh(this.palmFrondGeom, this.palmCardMat);
            frond.position.set(0.16, h - 0.14, 0.06);
            frond.rotation.order = 'YXZ';
            frond.rotation.y = ang;
            frond.rotation.x = 0.92 + (f % 2) * 0.22;
            frond.scale.setScalar(0.82 + v3 * 0.22);
            frond.castShadow = true;
            treePivot.add(frond);
          }
        } else if (isBamboo) {
          // Clustered Kaveri Bamboo Grove!
          for (let b = 0; b < 5; b++) {
            const a = (b / 5) * Math.PI * 2 + v1;
            const rOff = 0.12 + (b % 2) * 0.16;
            const bh = 1.9 + hash1(r.id + b, 7) * 0.7;
            const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.052, bh, 6), this.bambooMat);
            stalk.position.set(Math.cos(a) * rOff, bh * 0.44, Math.sin(a) * rOff);
            stalk.rotation.z = (hash1(r.id, b + 9) - 0.5) * 0.14;
            stalk.castShadow = true;
            treePivot.add(stalk);

            const crown = new THREE.Mesh(this.leafCardGeom, this.leafCardMat);
            crown.position.set(stalk.position.x, bh - 0.06, stalk.position.z);
            crown.rotation.y = a;
            crown.scale.setScalar(0.75);
            crown.castShadow = true;
            treePivot.add(crown);
          }
        } else {
          // Lush Indian Banyan / Teak Tree: Gnarled Trunk + Branching Limbs + Aerial Roots + 14 Intersecting 3D Botanical Leaf Cards!
          const scale = 0.92 + v1 * 0.34;
          const trunkH = 1.15 * scale;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * scale, 0.22 * scale, trunkH, 8), this.barkMat);
          trunk.position.y = trunkH * 0.42;
          trunk.castShadow = true;
          trunk.receiveShadow = true;
          treePivot.add(trunk);

          for (let l = 0; l < 3; l++) {
            const a = (l / 3) * Math.PI * 2 + v2 * 2;
            const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * scale, 0.1 * scale, 0.78 * scale, 6), this.barkMat);
            bough.position.set(Math.cos(a) * 0.24 * scale, trunkH * 0.85, Math.sin(a) * 0.24 * scale);
            bough.rotation.z = -Math.cos(a) * 0.65;
            bough.rotation.x = Math.sin(a) * 0.65;
            bough.castShadow = true;
            treePivot.add(bough);
          }
          if (r.id % 2 === 0) {
            const propRoot = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, trunkH * 1.0, 5), this.barkMat);
            propRoot.position.set(0.36 * scale, trunkH * 0.44, 0.18 * scale);
            treePivot.add(propRoot);
          }

          const crownOffsets: Array<[number, number, number, number]> = [
            [0, trunkH + 0.54 * scale, 0, 1.38],
            [0, trunkH + 0.18 * scale, 0, 1.25],
            [0.46, trunkH + 0.22 * scale, 0.22, 1.14],
            [-0.48, trunkH + 0.24 * scale, -0.2, 1.14],
            [0.2, trunkH + 0.16 * scale, -0.46, 1.12],
            [-0.22, trunkH + 0.18 * scale, 0.46, 1.12],
            [0.05, trunkH + 0.80 * scale, -0.05, 1.08],
          ];
          for (let c = 0; c < crownOffsets.length; c++) {
            const [cx, cy, cz, cs] = crownOffsets[c];
            for (let cross = 0; cross < 2; cross++) {
              const card = new THREE.Mesh(this.leafCardGeom, this.leafCardMat);
              card.position.set(cx * scale, cy, cz * scale);
              card.rotation.y = v3 * 3.14 + c * 0.7 + cross * Math.PI * 0.5;
              card.rotation.x = cross === 0 ? 0.32 : -0.26;
              card.scale.setScalar(cs * scale);
              card.castShadow = true;
              card.receiveShadow = true;
              treePivot.add(card);
            }
          }
        }
        return { id: r.id, key, root, kind: r.kind, treePivot };
      }
    } else if (r.kind === 'gold_mine') {
      // === TREASURE-RICH CRYSTALLINE SUVARNA GOLD MINE (AoE II:DE / AoE IV Clarity — ZERO Mud!) ===
      // Warm sunlit golden-ochre fractured quartz cliff boulders richly fused with MASSIVE gleaming 24k gold ore slabs!
      const sMult = stage === 0 ? 1.05 : stage === 1 ? 0.84 : 0.62;
      const hostLayout: Array<[number, number, number, number, number, number]> = [
        [ 0.00, 0.32,  0.00, 1.26, 1.08, 1.18],
        [-0.42, 0.22,  0.22, 0.92, 0.84, 0.88],
        [ 0.44, 0.24, -0.18, 0.88, 0.88, 0.82],
        [ 0.16, 0.18,  0.42, 0.72, 0.72, 0.74],
        [-0.28, 0.16, -0.38, 0.68, 0.70, 0.68],
      ];
      const hostCnt = stage === 0 ? 5 : stage === 1 ? 3 : 2;
      for (let i = 0; i < hostCnt; i++) {
        const [rx, ry, rz, sx, sy, sz] = hostLayout[i];
        const m = new THREE.Mesh(this.craggyRockGeoms[(r.id + i) & 3], this.goldHostRockMat);
        m.position.set(rx * sMult, ry * sMult, rz * sMult);
        m.rotation.set(v1 * 2.2 + i * 0.7, v2 * 4 + i * 1.4, v3 * 1.5);
        m.scale.set(sx * sMult, sy * sMult, sz * sMult);
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
      }

      // MASSIVE Interlocking Faceted 24k Gold Ore Veins & Metallic Crystal Slabs (~50% visual coverage!)
      const goldSlabs: Array<[number, number, number, number, number, number]> = [
        [ 0.04, 0.48,  0.04, 0.95, 0.92, 0.85], // central gleaming gold crown ridge!
        [-0.24, 0.38,  0.24, 0.74, 0.78, 0.66], // rich west ore seam
        [ 0.30, 0.36, -0.06, 0.76, 0.74, 0.68], // rich east ore seam
        [ 0.02, 0.26,  0.38, 0.64, 0.62, 0.58], // south projecting vein
        [-0.36, 0.22, -0.14, 0.62, 0.60, 0.56], // northwest nugget mass
        [ 0.38, 0.20,  0.24, 0.54, 0.52, 0.50], // southeast gleaming outcrop
        [-0.08, 0.22, -0.36, 0.58, 0.56, 0.52], // north facet
      ];
      const veinCnt = stage === 0 ? 7 : stage === 1 ? 5 : 3;
      for (let i = 0; i < veinCnt; i++) {
        const [gx, gy, gz, sx, sy, sz] = goldSlabs[i];
        const slab = new THREE.Mesh(
          this.craggyRockGeoms[(r.id + i + 2) & 3],
          i % 2 === 0 ? this.goldCrystalMat : this.goldOreVeinMat,
        );
        slab.position.set(gx * sMult, gy * sMult, gz * sMult);
        slab.rotation.set(i * 0.9 + v2, i * 1.3 + v1 * 3, 0.35 * (i % 3));
        slab.scale.set(sx * sMult, sy * sMult, sz * sMult);
        slab.castShadow = true;
        slab.receiveShadow = true;
        root.add(slab);
      }

      // Scattered sparkling raw gold ore nuggets around the sandy base!
      for (let n = 0; n < (stage === 0 ? 5 : 3); n++) {
        const a = (n / 5) * Math.PI * 2 + v3 * 2;
        const nug = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11 * sMult, 0), this.goldCrystalMat);
        nug.position.set(Math.cos(a) * 0.64 * sMult, 0.08, Math.sin(a) * 0.64 * sMult);
        nug.rotation.set(n, a, n * 0.5);
        nug.castShadow = true;
        root.add(nug);
      }

      // Charming leaning miner's timber prop & ore basket on fresh mines!
      if (stage === 0) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.68, 6), this.barkMat);
        post.position.set(-0.56, 0.28, 0.42);
        post.rotation.z = -0.45;
        post.castShadow = true;
        root.add(post);
      }
    } else if (r.kind === 'stone_quarry') {
      // === CHISELED STRATIFIED INDIAN GRANITE & MARBLE STONE QUARRY ===
      const sMult = stage === 0 ? 1.06 : stage === 1 ? 0.84 : 0.62;
      const strata: Array<[number, number, number, number, number, number, boolean]> = [
        [ 0.00, 0.34,  0.00, 1.32, 1.05, 1.15, true],
        [-0.42, 0.22,  0.22, 0.98, 0.82, 0.92, false],
        [ 0.42, 0.25, -0.16, 0.94, 0.88, 0.84, true],
        [ 0.12, 0.18,  0.40, 0.78, 0.68, 0.74, false],
        [-0.24, 0.17, -0.36, 0.76, 0.72, 0.70, true],
        [ 0.46, 0.14,  0.26, 0.64, 0.56, 0.60, false],
      ];
      const cnt = stage === 0 ? 6 : stage === 1 ? 4 : 2;
      for (let i = 0; i < cnt; i++) {
        const [rx, ry, rz, sx, sy, sz, bright] = strata[i];
        const m = new THREE.Mesh(
          this.craggyRockGeoms[(r.id + i) & 3],
          bright ? this.graniteLightMat : this.graniteMat,
        );
        m.position.set(rx * sMult, ry * sMult, rz * sMult);
        m.rotation.set(v1 * 1.4 + i * 0.4, v2 * 4 + i * 1.2, v3 * 0.8);
        m.scale.set(sx * sMult, sy * sMult, sz * sMult);
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
      }
      // Chiseled quarried granite ashlar blocks stacked at quarry edge!
      if (stage <= 1) {
        for (let b = 0; b < 2; b++) {
          const blk = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.20), this.graniteLightMat);
          blk.position.set(0.56 * sMult - b * 0.16, 0.08 + b * 0.15, 0.44 * sMult);
          blk.rotation.y = 0.4 + b * 0.3;
          blk.castShadow = true;
          blk.receiveShadow = true;
          root.add(blk);
        }
      }
    } else if (r.kind === 'orchard') {
      // === FRUIT-LADEN MANGO & POMEGRANATE ORCHARD BUSHES ===
      const bushCoords: Array<[number, number, number]> = [
        [-0.22, 0.38, -0.14],
        [0.24, 0.36, 0.16],
        [0.02, 0.52, 0.02],
      ];
      for (let i = 0; i < bushCoords.length; i++) {
        const [bx, by, bz] = bushCoords[i];
        for (let c = 0; c < 2; c++) {
          const card = new THREE.Mesh(this.leafCardGeom, this.leafCardMat);
          card.position.set(bx, by, bz);
          card.rotation.y = i * 1.1 + c * Math.PI * 0.5;
          card.rotation.x = 0.25;
          card.scale.setScalar(0.76);
          card.castShadow = true;
          card.receiveShadow = true;
          root.add(card);
        }
      }
      for (let f = 0; f < 6; f++) {
        const a = (f / 6) * Math.PI * 2 + v1;
        const fruit = new THREE.Mesh(
          new THREE.SphereGeometry(0.072, 8, 6),
          f % 2 === 0 ? this.mangoMat : this.pomMat,
        );
        fruit.position.set(Math.cos(a) * 0.32, 0.42 + (f % 3) * 0.14, Math.sin(a) * 0.32);
        root.add(fruit);
      }
    } else if (r.kind === 'cattle') {
      // Smooth Sculpted Anatomical Indian Zebu Cattle Pair (Contoured Body, Zebu Shoulder Hump, Dewlap & Curved Lyre Horns!)
      const zebuCream = new THREE.MeshStandardMaterial({ color: '#e2d7c2', roughness: 0.78 });
      const zebuTan = new THREE.MeshStandardMaterial({ color: '#bc9566', roughness: 0.78 });
      const hornMat = new THREE.MeshStandardMaterial({ color: '#382c22', roughness: 0.65 });
      const hoofMat = new THREE.MeshStandardMaterial({ color: '#261e18', roughness: 0.85 });

      const cowBodyPts = [
        new THREE.Vector2(0.01, -0.32),
        new THREE.Vector2(0.14, -0.24),
        new THREE.Vector2(0.17, -0.06),
        new THREE.Vector2(0.175, 0.12),
        new THREE.Vector2(0.15, 0.25),
        new THREE.Vector2(0.02, 0.31),
      ];
      const cowBodyG = new THREE.LatheGeometry(cowBodyPts, 12);
      cowBodyG.rotateZ(-Math.PI * 0.5);
      cowBodyG.scale(1.0, 1.02, 0.86);

      const cowHeadPts = [
        new THREE.Vector2(0.02, -0.11),
        new THREE.Vector2(0.075, -0.05),
        new THREE.Vector2(0.062, 0.04),
        new THREE.Vector2(0.042, 0.11),
        new THREE.Vector2(0.015, 0.13),
      ];
      const cowHeadG = new THREE.LatheGeometry(cowHeadPts, 10);
      cowHeadG.rotateZ(-Math.PI * 0.5);

      for (let c = 0; c < 2; c++) {
        const zMat = c === 0 ? zebuCream : zebuTan;
        const zG = new THREE.Group();
        zG.position.set(c === 0 ? -0.30 : 0.32, 0, c === 0 ? 0.18 : -0.20);
        zG.rotation.y = c === 0 ? 0.75 : -2.15;

        // 4 tapered sculpted legs with dark hooves!
        for (const [lx, lz] of [[-0.17, -0.08], [-0.17, 0.08], [0.16, -0.08], [0.16, 0.08]]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.022, 0.30, 8), zMat);
          leg.position.set(lx, 0.16, lz);
          leg.castShadow = true;
          zG.add(leg);
          const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.028, 0.045, 7), hoofMat);
          hoof.position.set(lx, 0.022, lz);
          zG.add(hoof);
        }

        const body = new THREE.Mesh(cowBodyG, zMat);
        body.position.y = 0.38;
        body.castShadow = true;
        body.receiveShadow = true;
        zG.add(body);

        // Iconic Indian Zebu hump + curved dewlap neck
        const hump = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), zMat);
        hump.scale.set(1.15, 1.05, 0.85);
        hump.position.set(0.11, 0.52, 0);
        hump.castShadow = true;
        zG.add(hump);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.105, 0.22, 9), zMat);
        neck.position.set(0.27, 0.42, 0);
        neck.rotation.z = -0.68;
        neck.castShadow = true;
        zG.add(neck);

        const head = new THREE.Mesh(cowHeadG, zMat);
        head.position.set(0.38, 0.42, 0);
        head.rotation.z = -0.45;
        head.castShadow = true;
        zG.add(head);

        // Gracefully curved upturned Indian Zebu lyre horns + drooping ears!
        for (const hs of [-1, 1]) {
          const hCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.35, 0.48, hs * 0.04),
            new THREE.Vector3(0.34, 0.55, hs * 0.09),
            new THREE.Vector3(0.37, 0.62, hs * 0.07),
          ]);
          const horn = new THREE.Mesh(new THREE.TubeGeometry(hCurve, 8, 0.012, 6, false), hornMat);
          zG.add(horn);
        }
        // Slender tail
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.008, 0.28, 5), zMat);
        tail.position.set(-0.31, 0.28, 0);
        tail.rotation.z = 0.22;
        zG.add(tail);

        root.add(zG);
      }
    } else if (r.kind === 'carcass') {
      // Sculpted 3D Fallen Animal Carcass (Chital Spotted Deer with Antlers OR Fallen Woolly Goshala Sheep!)
      const isDeer = r.sourceAnimal === 'deer';
      const hideCol = stage === 2 ? '#8f3028' : isDeer ? '#b8763e' : '#e4dcc8';
      const hideMat = new THREE.MeshStandardMaterial({ color: hideCol, roughness: 0.82 });
      const legMat = new THREE.MeshStandardMaterial({ color: isDeer ? '#7a4b25' : '#3a3028', roughness: 0.86 });
      const cg = new THREE.Group();
      cg.rotation.y = v1 * Math.PI * 2;

      // Subtle crimson hunting ground mark beneath freshly downed carcass
      const stain = new THREE.Mesh(
        new THREE.CircleGeometry(0.28, 10).rotateX(-Math.PI * 0.5),
        new THREE.MeshBasicMaterial({ color: '#6b120e', transparent: true, opacity: 0.42, depthWrite: false }),
      );
      stain.position.y = 0.015;
      cg.add(stain);

      // Animal body lying naturally on its side!
      const body = new THREE.Mesh(new THREE.SphereGeometry(isDeer ? 0.22 : 0.21, 10, 8), hideMat);
      body.scale.set(1.48, 0.54, 0.92);
      body.position.set(0, 0.11, 0);
      body.castShadow = true;
      cg.add(body);

      const head = new THREE.Mesh(new THREE.SphereGeometry(isDeer ? 0.085 : 0.095, 8, 7), isDeer ? hideMat : legMat);
      head.scale.set(1.35, 0.78, 0.88);
      head.position.set(0.34, 0.09, 0.06);
      cg.add(head);

      // Tucked fallen legs extended slightly to one side
      for (let l = 0; l < 4; l++) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.015, isDeer ? 0.28 : 0.20, 6), legMat);
        leg.rotation.x = Math.PI * 0.45;
        leg.rotation.z = (l < 2 ? 0.25 : -0.25);
        leg.position.set(l < 2 ? 0.16 : -0.16, 0.04, 0.18 + (l % 2) * 0.05);
        cg.add(leg);
      }

      if (isDeer && stage < 2) {
        // White spotted Chital coat marks + graceful branched antlers resting on the grass!
        const spotMat = new THREE.MeshStandardMaterial({ color: '#f5e8cf', roughness: 0.78 });
        for (let s = 0; s < 5; s++) {
          const sp = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 5), spotMat);
          sp.position.set(-0.14 + s * 0.075, 0.21, (s % 2 === 0 ? 0.06 : -0.05));
          cg.add(sp);
        }
        const antlerMat = new THREE.MeshStandardMaterial({ color: '#cbb997', roughness: 0.72 });
        for (const side of [-1, 1]) {
          const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.24, 5), antlerMat);
          ant.rotation.z = 0.95;
          ant.rotation.y = side * 0.45;
          ant.position.set(0.36, 0.14, 0.06 + side * 0.08);
          cg.add(ant);
        }
      }
      root.add(cg);
    } else if (r.kind === 'relic') {
      // === RADIANT GOLDEN SACRED TEMPLE RELIC ===
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 0.55), this.graniteMat);
      ped.position.y = 0.12;
      ped.castShadow = true;
      ped.receiveShadow = true;
      root.add(ped);

      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), this.relicGoldMat);
      core.position.y = 0.85;
      core.scale.set(0.85, 1.35, 0.85);
      core.castShadow = true;
      root.add(core);

      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 2.8, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#ffe072',
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      beam.position.y = 1.4;
      root.add(beam);
      return { id: r.id, key, root, kind: r.kind, relicCore: core };
    } else if (r.kind === 'fish_shoal' || r.kind === 'shore_fish') {
      // === NATURAL UNDERWATER SWIMMING INDIAN RIVER FISH (Deep Fish Shoals & Gatherable Riverbank Shore Fish!) ===
      const isShore = r.kind === 'shore_fish';
      const fishCount = isShore ? 5 : 6;
      const fishMeshes: Array<{ mesh: THREE.Group; tail: THREE.Mesh; idx: number; isShore: boolean }> = [];
      for (let i = 0; i < fishCount; i++) {
        const fg = new THREE.Group();
        const fScale = isShore ? 0.72 + (i % 2) * 0.16 : 0.92 + (i % 3) * 0.16;
        const fMat = isShore ? (i % 2 === 0 ? this.fishSilverMat : this.fishBodyMat) : (i % 3 === 0 ? this.fishSilverMat : this.fishBodyMat);
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 7), fMat);
        body.scale.set(0.40, 0.54, 2.25);
        fg.add(body);

        const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.10, 4), fMat);
        dorsal.position.set(0, 0.052, -0.02);
        dorsal.rotation.x = -0.35;
        dorsal.scale.set(0.35, 1.0, 1.35);
        fg.add(dorsal);

        for (const side of [-1, 1]) {
          const pec = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.085, 4), fMat);
          pec.position.set(side * 0.042, -0.01, 0.04);
          pec.rotation.z = side * 1.1;
          pec.rotation.x = -0.5;
          pec.scale.set(0.35, 1.0, 1.2);
          fg.add(pec);
        }

        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.16, 4), fMat);
        tail.rotation.x = Math.PI * 0.5;
        tail.scale.set(0.32, 1.0, 1.0);
        tail.position.z = -0.22;
        fg.add(tail);

        fg.scale.setScalar(fScale);
        root.add(fg);
        fishMeshes.push({ mesh: fg, tail, idx: i, isShore });
      }

      // Subtle concentric expanding water surface ripple rings so deep & shore fish are crisply readable!
      const fishRings: THREE.Mesh[] = [];
      const rGeom = new THREE.RingGeometry(isShore ? 0.22 : 0.34, isShore ? 0.28 : 0.41, 24);
      rGeom.rotateX(-Math.PI * 0.5);
      for (let k = 0; k < 2; k++) {
        const rMesh = new THREE.Mesh(
          rGeom,
          new THREE.MeshBasicMaterial({
            color: isShore ? '#e8faf8' : '#d2f0f8',
            transparent: true,
            opacity: 0.36,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        rMesh.position.y = 0.032;
        root.add(rMesh);
        fishRings.push(rMesh);
      }

      return { id: r.id, key, root, kind: r.kind, fishMeshes, fishRings };
    }

    return { id: r.id, key, root, kind: r.kind };
  }

  private removeInstance(inst: PropInstance3D): void {
    this.group.remove(inst.root);
  }

  dispose(): void {
    for (const inst of this.instances.values()) this.removeInstance(inst);
    this.instances.clear();
    for (const g of this.craggyRockGeoms) g.dispose();
    this.leafCardGeom.dispose();
    this.palmFrondGeom.dispose();
    this.graniteMat.dispose();
    this.graniteLightMat.dispose();
    this.goldHostRockMat.dispose();
    this.goldCrystalMat.dispose();
    this.goldOreVeinMat.dispose();
  }
}
