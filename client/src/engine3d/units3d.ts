import * as THREE from 'three';
import { UNITS, type PlayerState, type UnitState } from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import {
  InstancedBoneAtlas,
  bakeHierarchyToSkinnedTemplate,
  createInstancedSkinnedDepthMaterial,
  createInstancedSkinnedPbrMaterial,
  createInstancedSkinnedTexturedMaterial,
  instantiateAtlasBones,
  type SkinnedRigTemplate,
} from './meshMerge3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';
import { UnitMeshLibrary } from './unitMeshes3d';

const TOOL_HIDDEN_SCALE = 0.0001;
const _instWorldMat = new THREE.Matrix4();
const _ringDummy = new THREE.Object3D();
const _ringCol = new THREE.Color();

interface UnitBatchPool {
  key: string;
  template: SkinnedRigTemplate;
  meshes: THREE.InstancedMesh[];
  rowAttrs: THREE.InstancedBufferAttribute[];
  capacity: number;
  matricesBuf: Float32Array;
  rowsBuf: Float32Array;
  count: number;
}

export interface UnitRig3D {
  id: number;
  key: string;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  upperTorso?: THREE.Object3D;
  // 2-segment articulated limbs (lightweight off-scene bone nodes driving GPU Bone-Atlas InstancedMesh!)
  legFL?: THREE.Object3D;
  kneeFL?: THREE.Object3D;
  legFR?: THREE.Object3D;
  kneeFR?: THREE.Object3D;
  legBL?: THREE.Object3D;
  kneeBL?: THREE.Object3D;
  legBR?: THREE.Object3D;
  kneeBR?: THREE.Object3D;
  armR?: THREE.Object3D;
  elbowR?: THREE.Object3D;
  armL?: THREE.Object3D;
  elbowL?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  tail?: THREE.Object3D;
  trunkUpper?: THREE.Object3D;
  trunkLower?: THREE.Object3D;
  earL?: THREE.Object3D;
  earR?: THREE.Object3D;
  cape?: THREE.Object3D;
  wheels?: THREE.Object3D[];
  barrel?: THREE.Object3D;
  barrelBaseZ: number;
  sail?: THREE.Object3D;
  sailBaseScaleZ: number;
  oarsL?: THREE.Object3D[];
  oarsR?: THREE.Object3D[];
  // 7 Swap-Instant Bespoke Kisan Villager Tool Bones (including Shore Fishing Spear!)
  tools?: {
    axe: THREE.Object3D;
    pick: THREE.Object3D;
    hoe: THREE.Object3D;
    mallet: THREE.Object3D;
    knife: THREE.Object3D;
    basket: THREE.Object3D;
    spear: THREE.Object3D;
  };
  // Smooth interpolated state + cached variant tags (ZERO per-frame string allocation!)
  x: number;
  z: number;
  displayYaw: number;
  walkCycle: number;
  lastDustAt: number;
  lastSparkAt: number;
  lastSlashAt: number;
  lastType: string;
  lastTeamColor: string;
  lastTier: number;
  lastCarry: string;
  lastOwned: boolean;
  lastToolMask: number;
  atlasRow: number;
  bonesDirty: boolean;
  batch?: UnitBatchPool;
  writeAtlasRow: (atlas: InstancedBoneAtlas, row: number) => void;
}

/**
 * World-Class Sculpted 3D Articulated Skeletal Units, Mounts, War Elephants, Ships & Fauna Engine!
 * - ZERO Minecraft boxes: every human, Marwari horse, Asian elephant, Indian dhow ship & fauna
 *   is assembled from smooth anatomical Lathe/Loft/Tube meshes in UnitMeshLibrary!
 * - Full 2-segment knee/elbow/trunk/neck articulation + separate upper-torso waist twist!
 * - 6 distinct held villager tools & interactive contact animations (chopping, overhead mining,
 *   basket fruit foraging, furrow hoeing, crouching carcass carving, scaffolding mallet work)!
 * - 3-move kinetic combat combos (overhead cleave, horizontal reverse sweep, shield-bash lunge,
 *   braced spear thrust, archery draw-and-release, matchlock recoil, rearing cavalry charge,
 *   elephant trunk slam & tusk gore) + hit-stagger flinch!
 */
export class Units3DManager {
  readonly group = new THREE.Group();
  readonly rigs = new Map<number, UnitRig3D>();
  private readonly meshes = new UnitMeshLibrary();
  private readonly libGeomSet = new Set<THREE.BufferGeometry>();
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private instTexMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private rigTemplates = new Map<string, SkinnedRigTemplate>();
  private batches = new Map<string, UnitBatchPool>();
  private readonly boneAtlas = new InstancedBoneAtlas();
  private readonly skinnedPbrMat: THREE.MeshStandardMaterial;
  private readonly skinnedDepthMat: THREE.MeshDepthMaterial;

  // Batched GPU InstancedMesh rings & ability auras (0 draw calls when idle, 1-2 draw calls for 100 selected units!)
  private ringGeom: THREE.RingGeometry;
  private auraGeom: THREE.RingGeometry;
  private ringMat: THREE.MeshBasicMaterial;
  private auraMat: THREE.MeshBasicMaterial;
  private ringPool: THREE.InstancedMesh;
  private auraPool: THREE.InstancedMesh;

  // Reusable per-frame scratch buffers (zero GC allocations!)
  private aliveIds = new Set<number>();
  readonly visibleUnitIds = new Set<number>();
  private playerTierCache = new Map<number, 0 | 1 | 2>();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMat = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();
  private syncFrame = 0;
  private lastVisibleCount = 0;

  constructor(private readonly pbr: PbrTextureLibrary) {
    for (const val of Object.values(this.meshes)) {
      if (val instanceof THREE.BufferGeometry) this.libGeomSet.add(val);
    }
    this.skinnedPbrMat = createInstancedSkinnedPbrMaterial(this.boneAtlas, this.pbr.brocadeNormal);
    this.skinnedDepthMat = createInstancedSkinnedDepthMaterial(this.boneAtlas);
    this.ringGeom = new THREE.RingGeometry(0.76, 1.0, 24);
    this.ringGeom.rotateX(-Math.PI * 0.5);
    this.auraGeom = new THREE.RingGeometry(1.12, 1.32, 24);
    this.auraGeom.rotateX(-Math.PI * 0.5);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.auraMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.ringPool = new THREE.InstancedMesh(this.ringGeom, this.ringMat, 512);
    this.ringPool.visible = false;
    this.ringPool.frustumCulled = false;
    this.ringPool.matrixAutoUpdate = false;
    this.ringPool.updateMatrix();
    this.group.add(this.ringPool);

    this.auraPool = new THREE.InstancedMesh(this.auraGeom, this.auraMat, 512);
    this.auraPool.visible = false;
    this.auraPool.frustumCulled = false;
    this.auraPool.matrixAutoUpdate = false;
    this.auraPool.updateMatrix();
    this.group.add(this.auraPool);
  }

  private getMat(key: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial(params);
      this.mats.set(key, m);
    }
    return m;
  }

  sync(
    units: UnitState[],
    playersById: Map<number, PlayerState>,
    terrain3d: Terrain3D,
    selectedIds: Set<number>,
    hoveredId: number | null,
    attackTargetIds: Set<number>,
    animTime: number,
    simTime: number,
    dtSec: number,
    onStepDust: (u: UnitState, x: number, z: number, dirX: number, dirZ: number) => void,
    onGatherSpark: (u: UnitState, x: number, z: number) => void,
    onSlashArc?: (u: UnitState, x: number, y: number, z: number, yaw: number, comboIdx: number) => void,
    camera?: THREE.PerspectiveCamera,
  ): void {
    const alive = this.aliveIds;
    alive.clear();
    const visibleIds = this.visibleUnitIds;
    visibleIds.clear();
    const lerpF = Math.min(1, dtSec * 14);
    this.syncFrame++;
    const poseStride = this.lastVisibleCount > 220 ? 4 : this.lastVisibleCount > 90 ? 2 : 1;
    let curVisibleCount = 0;

    let useFrustum = false;
    if (camera) {
      this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMat);
      useFrustum = true;
    }

    // Precompute armor/weapon tier ONCE per player per frame (eliminates 4x Array.includes per unit!)
    const tierCache = this.playerTierCache;
    tierCache.clear();
    for (const [pid, owner] of playersById) {
      const t: 0 | 1 | 2 =
        owner.era >= 4 || owner.techs.includes('wootz_steel_2') || owner.techs.includes('lamellar_armor_2')
          ? 2
          : owner.era >= 3 || owner.techs.includes('wootz_steel_1') || owner.techs.includes('lamellar_armor_1')
            ? 1
            : 0;
      tierCache.set(pid, t);
    }

    let boneChanged = false;
    const setRotX = (o: THREE.Object3D | undefined, v: number) => {
      if (o && Math.abs(o.rotation.x - v) > 1e-4) {
        o.rotation.x = v;
        boneChanged = true;
      }
    };
    const setRotXYZ = (o: THREE.Object3D | undefined, x: number, y: number, z: number) => {
      if (
        o &&
        (Math.abs(o.rotation.x - x) > 1e-4 || Math.abs(o.rotation.y - y) > 1e-4 || Math.abs(o.rotation.z - z) > 1e-4)
      ) {
        o.rotation.set(x, y, z);
        boneChanged = true;
      }
    };

    // Reset per-template instance packing counters (ZERO allocations!)
    for (const batch of this.batches.values()) {
      batch.count = 0;
    }
    let ringCount = 0;
    let auraCount = 0;

    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui];
      alive.add(u.id);

      // Early fast frustum cull BEFORE rig creation, terrain height sampling, Math.sqrt & bone trig!
      // Keeps 2,000-unit 8-player battles super fast & avoids allocating bone-atlas rows for off-screen armies!
      let rig = this.rigs.get(u.id);
      if (useFrustum) {
        const cx = rig ? rig.x : u.x;
        const cz = rig ? rig.z : u.y;
        this.cullSphere.center.set(cx, 1.1, cz);
        this.cullSphere.radius = 4.6;
        if (!this.frustum.intersectsSphere(this.cullSphere)) {
          if (rig) {
            rig.x = u.x;
            rig.z = u.y;
          }
          continue;
        }
      }

      visibleIds.add(u.id);
      curVisibleCount++;

      const def = UNITS[u.type];
      const owner = playersById.get(u.ownerId);
      const teamColor = u.ownerId === 0 ? '#dcd4be' : (owner?.color ?? '#e07a16');
      const upgradeTier: 0 | 1 | 2 = owner ? (tierCache.get(u.ownerId) ?? 0) : 0;
      const carryTag =
        u.carryingRelicId !== undefined
          ? 'relic'
          : def.canGather && u.carryAmount > 0.5 && u.carryType
            ? u.carryType
            : '';
      const ownedFlag = u.ownerId > 0;

      if (
        !rig ||
        rig.lastType !== u.type ||
        rig.lastTeamColor !== teamColor ||
        rig.lastTier !== upgradeTier ||
        rig.lastOwned !== ownedFlag
      ) {
        const coatTag = def.branch === 'ashvarohi' ? `h${u.id & 3}` : '';
        const key = `${u.type}|${teamColor}|t${upgradeTier}|c${carryTag}|g${u.gender === 'female' ? 'f' : 'm'}|o${ownedFlag ? 1 : 0}${coatTag}`;
        const prevX = rig?.x ?? u.x;
        const prevZ = rig?.z ?? u.y;
        const prevYaw = rig?.displayYaw ?? Math.atan2(Math.cos(u.facing), Math.sin(u.facing));
        const prevWalk = rig?.walkCycle ?? u.id * 1.1;
        if (rig) this.boneAtlas.freeRow(rig.atlasRow);
        rig = this.instantiateRig(u, teamColor, upgradeTier, carryTag, key, prevX, prevZ, prevYaw, prevWalk);
        this.rigs.set(u.id, rig);
      } else if (rig.lastCarry !== carryTag) {
        // Zero-allocation carry-bundle swap: villager keeps its live 20-bone skeleton & atlasRow, only switching GPU batch!
        const coatTag = def.branch === 'ashvarohi' ? `h${u.id & 3}` : '';
        const key = `${u.type}|${teamColor}|t${upgradeTier}|c${carryTag}|g${u.gender === 'female' ? 'f' : 'm'}|o${ownedFlag ? 1 : 0}${coatTag}`;
        rig.key = key;
        rig.lastCarry = carryTag;
        rig.batch = this.ensureTemplateAndBatch(u, teamColor, upgradeTier, carryTag, key);
      }

      // Smooth 60 FPS position & shortest-arc yaw interpolation!
      let frameMoved = 0;
      let moveDx = 0;
      let moveDz = 0;
      const dux = u.x - rig.x;
      const duz = u.y - rig.z;
      if (dux * dux + duz * duz > 20.25) {
        rig.x = u.x;
        rig.z = u.y;
      } else {
        const px = rig.x;
        const pz = rig.z;
        rig.x += dux * lerpF;
        rig.z += duz * lerpF;
        moveDx = rig.x - px;
        moveDz = rig.z - pz;
        const moved = Math.sqrt(moveDx * moveDx + moveDz * moveDz);
        frameMoved = moved;
        const cadence =
          def.branch === 'gajabala'
            ? 3.8
            : u.type === 'sheep'
              ? 8.2
              : u.type === 'deer'
                ? 6.6
                : def.branch === 'ashvarohi' || u.type === 'zamburak'
                  ? 4.9
                  : 6.4;
        rig.walkCycle += moved * cadence;
      }

      const isWater = def.domain === 'water';
      const groundY = isWater ? WATER_Y : Math.max(WATER_Y - 0.16, terrain3d.sampleHeight(rig.x, rig.z));

      if (frameMoved > 0.014) {
        const dustInterval =
          isWater
            ? 0.24
            : def.branch === 'gajabala'
              ? 0.28
              : def.branch === 'ashvarohi' || u.type === 'zamburak'
                ? 0.19
                : 0.42;
        if (
          (isWater ||
            def.branch === 'ashvarohi' ||
            def.branch === 'gajabala' ||
            u.type === 'zamburak' ||
            (frameMoved > 0.032 && !def.isHerdable)) &&
          animTime - rig.lastDustAt > dustInterval
        ) {
          rig.lastDustAt = animTime;
          onStepDust(u, rig.x, rig.z, Math.cos(u.facing), Math.sin(u.facing));
        }
      }

      const frameSpeed = frameMoved / Math.max(0.005, dtSec);
      // If a sheep or deer is moving, face smoothly into its real travel vector (never sideways skating!)
      const effectiveFacing =
        (def.isHerdable || def.isHuntable) && frameSpeed > 0.35
          ? Math.atan2(moveDz, moveDx)
          : u.facing;
      const targetYaw = Math.atan2(Math.cos(effectiveFacing), Math.sin(effectiveFacing));
      const diff = ((targetYaw - rig.displayYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      rig.displayYaw += diff * Math.min(1, dtSec * 14);

      boneChanged = false;

      // === BESPOKE 60 FPS PROCEDURAL SKELETAL ANIMATION ===
      const spd = Math.sqrt(u.vx * u.vx + u.vy * u.vy);
      const isMoving = spd > 0.12 || u.animState === 'move' || frameSpeed > 0.28;
      const isWorking = u.animState === 'gather' || u.animState === 'build';
      const attackAge = u.lastAttackTime !== undefined ? simTime - u.lastAttackTime : 99;
      const isAttacking = attackAge >= 0 && attackAge < 0.52;
      const atkT = isAttacking ? attackAge / 0.52 : 0;
      const comboIdx = (Math.floor((u.lastAttackTime ?? 0) * 1.9) + u.id) % 3;
      const hitAge = u.lastHitTime !== undefined ? simTime - u.lastHitTime : 99;
      const hitFlinch = hitAge >= 0 && hitAge < 0.18 ? Math.sin((hitAge / 0.18) * Math.PI) : 0;

      // Idle units update ambient breathing at 15 Hz; in massive 90-240+ visible-unit battles, stagger
      // active limb choreography cleanly at 30 Hz / 20 Hz while keeping full 60 Hz movement & yaw interpolation!
      const isActivePose = isMoving || isWorking || isAttacking || hitFlinch > 0 || isWater;
      const runPoseThisFrame = isActivePose
        ? poseStride === 1 || (this.syncFrame + u.id) % poseStride === 0
        : ((this.syncFrame + u.id) & 3) === 0;

      // Spawn gleaming 3D steel sword-arc slash mesh once per melee strike!
      if (
        onSlashArc &&
        isAttacking &&
        attackAge < 0.14 &&
        u.lastAttackTime !== undefined &&
        Math.abs(u.lastAttackTime - rig.lastSlashAt) > 0.08 &&
        !def.isGunpowder &&
        def.range <= 2.2 &&
        !def.canGather &&
        def.branch !== 'yantra' &&
        def.domain !== 'water'
      ) {
        rig.lastSlashAt = u.lastAttackTime;
        const slashH = def.branch === 'ashvarohi' ? 1.12 : def.branch === 'gajabala' ? 1.05 : 0.72;
        onSlashArc(u, rig.x, groundY + slashH, rig.z, rig.displayYaw, comboIdx);
      }

      if (isWorking && animTime - rig.lastSparkAt > 0.52) {
        rig.lastSparkAt = animTime;
        onGatherSpark(u, rig.x + Math.cos(u.facing) * 0.55, rig.z + Math.sin(u.facing) * 0.55);
      }

      const ph = rig.walkCycle;
      if (!runPoseThisFrame) {
        // Stationary idle unit between ambient breathing ticks -> skip bone trig & keep GPU boneTexture cached!
      } else if (isWater) {
        boneChanged = true;
        // Real Ocean Wave Pitch/Roll + Animated Rowing Oars on War Galleys!
        rig.bodyGroup.position.set(0, Math.sin(animTime * 2.5 + u.id) * 0.038, 0);
        rig.bodyGroup.rotation.z = Math.sin(animTime * 2.0 + u.id * 1.7) * 0.055;
        rig.bodyGroup.rotation.x = Math.cos(animTime * 1.85 + u.id) * 0.04;
        if (rig.sail) {
          rig.sail.scale.z = rig.sailBaseScaleZ * (1 + Math.sin(animTime * 3.6 + u.id) * 0.1);
        }
        if (rig.oarsL && rig.oarsR) {
          const oarT = animTime * (isMoving ? 5.8 : 1.4) + u.id;
          for (let i = 0; i < rig.oarsL.length; i++) {
            const p = oarT + i * 0.42;
            const sweep = Math.sin(p) * (isMoving ? 0.52 : 0.12);
            const dip = Math.cos(p) * (isMoving ? 0.24 : 0.05);
            rig.oarsL[i].rotation.y = sweep;
            rig.oarsL[i].rotation.z = 1.28 + dip;
            rig.oarsR[i].rotation.y = -sweep;
            rig.oarsR[i].rotation.z = -1.28 - dip;
          }
        }
      } else if (def.branch === 'gajabala') {
        boneChanged = true;
        // Monumental Asian War Elephant: 2-Segment Bending Pillar Legs, Flapping Ears, Multi-Move Trunk/Tusk/Stomp!
        const sw = isMoving ? Math.sin(ph) * 0.36 : 0;
        if (rig.legFL) rig.legFL.rotation.x = sw;
        if (rig.kneeFL) rig.kneeFL.rotation.x = isMoving ? Math.max(0, -Math.cos(ph)) * 0.42 : 0;
        if (rig.legFR) rig.legFR.rotation.x = -sw;
        if (rig.kneeFR) rig.kneeFR.rotation.x = isMoving ? Math.max(0, Math.cos(ph)) * 0.42 : 0;
        if (rig.legBL) rig.legBL.rotation.x = -sw * 0.85;
        if (rig.kneeBL) rig.kneeBL.rotation.x = isMoving ? Math.max(0, Math.cos(ph)) * 0.35 : 0;
        if (rig.legBR) rig.legBR.rotation.x = sw * 0.85;
        if (rig.kneeBR) rig.kneeBR.rotation.x = isMoving ? Math.max(0, -Math.cos(ph)) * 0.35 : 0;

        let pitchX = isMoving ? Math.sin(ph * 2) * 0.025 : 0;
        let liftY = isMoving ? Math.abs(Math.cos(ph)) * 0.04 : 0;

        if (isAttacking) {
          if (comboIdx === 0) {
            // Move 0: Mighty curling trunk slam!
            const whip = Math.sin(atkT * Math.PI);
            if (rig.trunkUpper) rig.trunkUpper.rotation.x = -1.05 * Math.sin(atkT * Math.PI * 1.15);
            if (rig.trunkLower) rig.trunkLower.rotation.x = -0.75 * whip;
            if (rig.head) rig.head.rotation.x = -0.22 * whip;
          } else if (comboIdx === 1) {
            // Move 1: Sweeping upward ivory tusk gore!
            const gore = Math.sin(atkT * Math.PI);
            if (rig.head) {
              rig.head.rotation.x = -0.36 * gore;
              rig.head.rotation.y = Math.sin(atkT * Math.PI * 2) * 0.34;
            }
            if (rig.trunkUpper) rig.trunkUpper.rotation.x = -0.9 * gore;
            if (rig.trunkLower) rig.trunkLower.rotation.x = -0.6 * gore;
          } else {
            // Move 2: Earth-shaking rearing front-leg stomp!
            const rear = Math.sin(atkT * Math.PI);
            pitchX = -0.18 * rear;
            liftY = 0.14 * rear;
            if (rig.legFL) rig.legFL.rotation.x = -0.78 * rear;
            if (rig.kneeFL) rig.kneeFL.rotation.x = 0.65 * rear;
            if (rig.legFR) rig.legFR.rotation.x = -0.72 * rear;
            if (rig.kneeFR) rig.kneeFR.rotation.x = 0.6 * rear;
            if (rig.trunkUpper) rig.trunkUpper.rotation.x = -0.75 * rear;
          }
        } else {
          if (rig.head) {
            rig.head.rotation.set(Math.sin(animTime * 1.4 + u.id) * 0.04, 0, 0);
          }
          if (rig.trunkUpper) {
            rig.trunkUpper.rotation.x = Math.sin(animTime * 2.1 + u.id) * 0.18 + (isMoving ? Math.sin(ph) * 0.14 : 0);
          }
          if (rig.trunkLower) {
            rig.trunkLower.rotation.x = 0.15 + Math.sin(animTime * 2.8 + u.id + 0.8) * 0.24;
          }
        }

        // Gentle Asian elephant ear fanning!
        const earFlap = Math.sin(animTime * (isAttacking ? 8.5 : 2.6) + u.id) * (isAttacking ? 0.35 : 0.14);
        if (rig.earL) rig.earL.rotation.y = -0.15 - earFlap;
        if (rig.earR) rig.earR.rotation.y = 0.15 + earFlap;

        rig.bodyGroup.rotation.z = isMoving ? Math.sin(ph) * 0.055 : 0;
        rig.bodyGroup.rotation.x = pitchX;
        rig.bodyGroup.position.set(0, liftY, 0);
      } else if (def.branch === 'ashvarohi' || u.type === 'zamburak' || u.type === 'sheep' || u.type === 'deer') {
        boneChanged = true;
        // 4-Beat Rotary Horse Gallop with 2-Segment Bending Knees/Hocks + Multi-Move Mounted Combat!
        const isSheep = u.type === 'sheep';
        const amp = isSheep ? 0.38 : 0.66;
        if (isMoving) {
          const fl = Math.sin(ph);
          const fr = Math.sin(ph + 1.05);
          const bl = Math.sin(ph + Math.PI);
          const br = Math.sin(ph + Math.PI + 1.05);
          if (rig.legFL) rig.legFL.rotation.x = fl * amp;
          if (rig.kneeFL) rig.kneeFL.rotation.x = Math.max(0, -fl) * (isSheep ? 0.35 : 0.88);
          if (rig.legFR) rig.legFR.rotation.x = fr * amp;
          if (rig.kneeFR) rig.kneeFR.rotation.x = Math.max(0, -fr) * (isSheep ? 0.35 : 0.88);
          if (rig.legBL) rig.legBL.rotation.x = bl * amp;
          if (rig.kneeBL) rig.kneeBL.rotation.x = Math.max(0, bl) * (isSheep ? 0.3 : 0.72);
          if (rig.legBR) rig.legBR.rotation.x = br * amp;
          if (rig.kneeBR) rig.kneeBR.rotation.x = Math.max(0, br) * (isSheep ? 0.3 : 0.72);

          rig.bodyGroup.position.set(0, Math.max(0, Math.sin(ph * 2)) * (isSheep ? 0.035 : 0.11), 0);
          rig.bodyGroup.rotation.x = Math.cos(ph) * (isSheep ? 0.035 : 0.09);
        } else {
          setRotX(rig.legFL, 0);
          setRotX(rig.kneeFL, 0);
          setRotX(rig.legFR, 0);
          setRotX(rig.kneeFR, 0);
          setRotX(rig.legBL, 0);
          setRotX(rig.kneeBL, 0);
          setRotX(rig.legBR, 0);
          setRotX(rig.kneeBR, 0);
          rig.bodyGroup.position.set(0, 0, 0);
          setRotX(rig.bodyGroup, 0);
        }

        if (rig.tail) {
          rig.tail.rotation.x = isMoving ? 0.45 + Math.sin(ph * 2) * 0.25 : 0.08 + Math.sin(animTime * 2.2 + u.id) * 0.08;
          rig.tail.rotation.z = Math.sin(animTime * 3.1 + u.id) * 0.14;
        }
        if (rig.neck) {
          rig.neck.rotation.x =
            isSheep && !isMoving
              ? 0.56 + Math.sin(animTime * 2.3 + u.id) * 0.1
              : isMoving
                ? Math.sin(ph) * 0.16
                : Math.sin(animTime * 1.7 + u.id) * 0.05;
        }

        // Multi-Move Mounted Cavalry Attack Choreography!
        if (rig.upperTorso && rig.armR) {
          if (isAttacking) {
            const swing = Math.sin(atkT * Math.PI);
            if (u.type === 'horse_archer') {
              // Parthian / Steppe Composite Bow Draw & Release on Horseback!
              rig.upperTorso.rotation.y = -0.58;
              rig.armR.rotation.set(-1.35, -0.35 * swing, 0.2);
              if (rig.elbowR) rig.elbowR.rotation.x = -1.2 * swing;
              if (rig.armL) rig.armL.rotation.set(-1.45, 0.35, 0);
            } else if (u.type === 'zamburak') {
              // Camel swivel gun firing kickback!
              rig.upperTorso.rotation.x = -0.22 * swing;
              rig.armR.rotation.set(-0.35 - 0.35 * swing, 0, 0);
            } else if (comboIdx === 0) {
              // Move 0: Couched Lance Charge + Slight Horse Half-Rear!
              rig.bodyGroup.rotation.x -= 0.16 * swing;
              rig.bodyGroup.position.y += 0.09 * swing;
              if (rig.legFL) rig.legFL.rotation.x = -0.82 * swing;
              if (rig.kneeFL) rig.kneeFL.rotation.x = 0.85 * swing;
              if (rig.legFR) rig.legFR.rotation.x = -0.68 * swing;
              if (rig.kneeFR) rig.kneeFR.rotation.x = 0.72 * swing;
              rig.upperTorso.rotation.set(0.24 * swing, 0.22 * swing, 0);
              rig.armR.rotation.set(-1.32 * swing, 0, -0.18 * swing);
              if (rig.elbowR) rig.elbowR.rotation.x = -0.25 * (1 - swing);
            } else if (comboIdx === 1) {
              // Move 1: High Overhand Cavalry Downward Cleave!
              const wind = atkT < 0.35 ? atkT / 0.35 : 1 - (atkT - 0.35) / 0.65;
              const cleave = atkT < 0.35 ? 0 : Math.sin(((atkT - 0.35) / 0.65) * Math.PI);
              rig.upperTorso.rotation.set(0.18 * cleave, -0.45 * wind + 0.55 * cleave, 0);
              rig.armR.rotation.set(-2.25 * wind + 0.65 * cleave, 0, -0.35 * wind);
              if (rig.elbowR) rig.elbowR.rotation.x = -0.7 * wind - 0.15 * cleave;
            } else {
              // Move 2: Cross-Body Left-Side Sweeping Cavalry Arc!
              const sweep = Math.cos(atkT * Math.PI);
              rig.upperTorso.rotation.set(0.12, -0.58 * sweep, 0);
              rig.armR.rotation.set(-1.15, -0.85 * sweep, -0.65);
              if (rig.elbowR) rig.elbowR.rotation.x = -0.35;
            }
          } else {
            setRotXYZ(rig.upperTorso, isMoving ? 0.14 - hitFlinch * 0.2 : -hitFlinch * 0.22, 0, 0);
            setRotXYZ(rig.armR, isMoving ? -0.42 : -0.18, 0, 0);
            setRotX(rig.elbowR, -0.32);
            setRotXYZ(rig.armL, isMoving ? -0.52 : -0.28, 0, 0);
          }
        }
      } else if (def.branch === 'yantra') {
        if (isMoving || isAttacking) boneChanged = true;
        if (rig.wheels) {
          for (const wh of rig.wheels) wh.rotation.x = ph * 0.85;
        }
        if (rig.barrel) {
          rig.barrel.position.z = rig.barrelBaseZ - (isAttacking ? Math.sin(atkT * Math.PI) * 0.18 : 0);
        }
      } else {
        // === SCULPTED HUMANOID ANIMATION: 2-SEGMENT KNEES/ELBOWS + 6 VILLAGER JOBS + 3-MOVE COMBAT COMBOS! ===
        // 1. Update Kisan Bespoke Tool Bone Scales ONLY when tool state changes (ZERO redundant writes!)
        if (rig.tools) {
          const gk = u.gatherKind;
          const mask =
            u.animState === 'build'
              ? 64
              : u.animState === 'gather'
                ? gk === 'teak_forest'
                  ? 1
                  : gk === 'gold_mine' || gk === 'stone_quarry'
                    ? 2
                    : gk === 'farm'
                      ? 4
                      : gk === 'orchard'
                        ? 8
                        : gk === 'carcass'
                          ? 16
                          : gk === 'shore_fish'
                            ? 32
                            : 0
                : 0;
          if (mask !== rig.lastToolMask) {
            rig.lastToolMask = mask;
            boneChanged = true;
            rig.tools.axe.scale.setScalar((mask & 1) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.pick.scale.setScalar((mask & 2) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.hoe.scale.setScalar((mask & 4) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.basket.scale.setScalar((mask & 8) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.knife.scale.setScalar((mask & 16) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.spear.scale.setScalar((mask & 32) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
            rig.tools.mallet.scale.setScalar((mask & 64) !== 0 ? 1 : TOOL_HIDDEN_SCALE);
          }
        }

        // Default natural athletic humanoid stance (relaxed slight outward arm hang — ZERO stiff pawn arms!)
        let bodyY = 0;
        let bodyZ = 0;
        let bodyPitch = 0;
        let torsoX = -hitFlinch * 0.25;
        let torsoY = 0;
        let torsoZ = 0;
        let armRX = -0.14;
        let armRY = 0;
        let armRZ = -0.11;
        let elbRX = -0.24;
        let armLX = -0.14;
        let armLY = 0;
        let armLZ = 0.11;
        let elbLX = -0.24;
        let legLX = 0;
        let kneeLX = 0;
        let legRX = 0;
        let kneeRX = 0;

        if (isMoving) {
          const s = Math.sin(ph);
          legLX = s * 0.66;
          kneeLX = Math.max(0, -s) * 0.78;
          legRX = -s * 0.66;
          kneeRX = Math.max(0, s) * 0.78;
          bodyY = Math.abs(s) * 0.048;
          bodyPitch = 0.09;
          torsoY = -s * 0.14;
          armRX = -s * 0.48 - 0.18;
          elbRX = -0.35 - Math.max(0, -s) * 0.35;
          armLX = s * 0.44 - 0.15;
          elbLX = -0.35 - Math.max(0, s) * 0.35;
        } else {
          // Subtle breathing idle!
          bodyY = Math.sin(animTime * 2.4 + u.id) * 0.012;
        }

        if (isWorking && def.canGather) {
          // === 6 BESPOKE INTERACTIVE VILLAGER WORK ANIMATIONS ===
          const gk = u.gatherKind;
          if (u.animState === 'build') {
            // MASONRY / CARPENTRY MALLET WORK RIGHT AGAINST SCAFFOLDING!
            const w = (animTime * 3.1 + (u.id % 7) * 0.4) % 1;
            const strike = w < 0.45 ? w / 0.45 : Math.pow(1 - (w - 0.45) / 0.55, 2);
            torsoX = 0.18 + (1 - strike) * 0.1;
            torsoY = -0.15 + strike * 0.22;
            armRX = -0.55 - strike * 1.15;
            elbRX = -0.65 - strike * 0.45;
            armLX = -0.78; // left hand steadying timber beam!
            elbLX = -0.55;
            bodyZ = 0.08;
          } else if (gk === 'teak_forest') {
            // TWO-HANDED WOODCUTTER AXE CHOP WITH FULL WAIST TWIST!
            const w = (animTime * 1.9 + (u.id % 7) * 0.35) % 1;
            const wind = w < 0.52 ? Math.sin((w / 0.52) * Math.PI * 0.5) : Math.max(0, 1 - (w - 0.52) / 0.22);
            const impact = w >= 0.52 && w < 0.8 ? Math.sin(((w - 0.52) / 0.28) * Math.PI) : 0;
            torsoY = -0.62 * wind + 0.55 * impact;
            torsoX = 0.10 + 0.22 * impact;
            armRX = -1.65 * wind - 0.35 * impact;
            armRZ = -0.55 * wind + 0.35 * impact;
            elbRX = -0.65 * wind - 0.2 * impact;
            armLX = -1.35 * wind - 0.55 * impact;
            armLY = 0.48; // left hand reaches across gripping lower axe shaft!
            elbLX = -0.75;
            legLX = -0.22;
            legRX = 0.24;
            kneeLX = 0.18;
            bodyZ = 0.10 * impact;
          } else if (gk === 'gold_mine' || gk === 'stone_quarry') {
            // POWERFUL TWO-HANDED OVERHEAD CURVED PICKAXE SLAM INTO ORE ROCK!
            const w = (animTime * 1.75 + (u.id % 7) * 0.37) % 1;
            const lift = w < 0.56 ? Math.sin((w / 0.56) * Math.PI * 0.5) : 0;
            const slam = w >= 0.56 && w < 0.82 ? Math.sin(((w - 0.56) / 0.26) * Math.PI) : 0;
            torsoX = -0.24 * lift + 0.42 * slam;
            torsoY = -0.18 * lift + 0.14 * slam;
            armRX = -2.55 * lift - 0.25 * slam;
            elbRX = -0.75 * lift - 0.18 * slam;
            armLX = -2.35 * lift - 0.35 * slam;
            armLY = 0.32;
            elbLX = -0.72 * lift - 0.25 * slam;
            legLX = -0.25;
            legRX = 0.22;
            kneeRX = 0.25 * slam;
            bodyZ = 0.12 * slam;
          } else if (gk === 'orchard') {
            // ORCHARD FRUIT PICKING INTO WOVEN CANE BASKET!
            const w = animTime * 3.8 + u.id * 1.3;
            const reach = Math.sin(w) * 0.5 + 0.5;
            torsoX = 0.12;
            torsoY = -0.12 + reach * 0.26;
            armLX = -0.82; // cradles woven fruit basket on left hip/chest!
            elbLX = -0.95;
            armRX = -1.35 - reach * 0.65; // right hand reaches up into berry/mango branches!
            elbRX = -0.25 - (1 - reach) * 0.95; // pulls plucked mango down into basket!
            bodyZ = 0.08;
          } else if (gk === 'farm') {
            // BENT-FORWARD FARMER HOEING / REAPING PLOWED CROP FURROWS!
            const w = animTime * 4.2 + u.id * 1.1;
            const hoe = Math.sin(w);
            torsoX = 0.44 + hoe * 0.14;
            torsoY = hoe * 0.24;
            armRX = -0.95 - hoe * 0.52;
            elbRX = -0.35;
            armLX = -0.85 - hoe * 0.45;
            armLY = 0.35;
            elbLX = -0.45;
            kneeLX = 0.22;
            kneeRX = 0.22;
          } else if (gk === 'shore_fish') {
            // RIVERBANK SHORE FISHING WITH TWO-HANDED BAMBOO FISHING SPEAR!
            const w = (animTime * 1.65 + (u.id % 5) * 0.4) % 1;
            const poise = w < 0.65 ? Math.sin((w / 0.65) * Math.PI * 0.5) : 0;
            const thrust = w >= 0.65 && w < 0.88 ? Math.sin(((w - 0.65) / 0.23) * Math.PI) : 0;
            torsoX = 0.24 + 0.28 * thrust;
            torsoY = -0.25 * poise + 0.30 * thrust;
            armRX = -1.62 * poise - 0.72 * thrust;
            elbRX = -0.68 * poise - 0.14 * thrust;
            armLX = -1.15 * poise - 0.85 * thrust;
            armLY = 0.42;
            elbLX = -0.52;
            legLX = 0.24;
            legRX = -0.26;
            kneeLX = 0.22;
            bodyZ = 0.14 * thrust;
          } else if (gk === 'carcass') {
            // LOW CROUCHING BUTCHER CARVING SHEEP/DEER CARCASS!
            const w = animTime * 6.2 + u.id;
            bodyY = -0.15;
            legLX = -0.68;
            kneeLX = 1.25;
            legRX = -0.52;
            kneeRX = 1.1;
            torsoX = 0.55;
            armRX = -0.95 + Math.sin(w) * 0.35;
            elbRX = -0.75 + Math.cos(w) * 0.25;
            armLX = -0.95;
            elbLX = -0.65;
          }
        } else if (isAttacking) {
          // === MULTI-MOVE KINETIC COMBAT COMBOS! ===
          if (def.isGunpowder) {
            // Bandukchi Matchlock Aim + Sharp Muzzle Recoil!
            const recoil = atkT < 0.32 ? Math.sin((atkT / 0.32) * Math.PI) : 0;
            torsoY = -0.38;
            torsoX = -0.24 * recoil;
            armRX = -1.38 - 0.32 * recoil;
            elbRX = -0.55;
            armLX = -1.35 - 0.24 * recoil;
            armLY = 0.42;
            elbLX = -0.35;
            legLX = -0.22;
            legRX = 0.24;
          } else if (def.range > 2) {
            // Authentic Composite Bow Draw-to-Cheek & Release Follow-Through!
            const draw = atkT < 0.62 ? Math.sin((atkT / 0.62) * Math.PI * 0.5) : Math.max(0, 1 - (atkT - 0.62) / 0.2);
            const rel = atkT >= 0.62 ? Math.sin(((atkT - 0.62) / 0.38) * Math.PI) : 0;
            torsoY = -0.72;
            armLX = -1.48; // left arm locks bow forward!
            armLY = 0.65;
            elbLX = -0.12;
            armRX = -1.42 + rel * 0.42; // right arm pulls string to cheek then snaps back!
            armRY = -0.35 * draw;
            elbRX = -1.35 * draw - 0.25;
            legLX = -0.25;
            legRX = 0.28;
          } else if (u.type === 'bhala') {
            // Bhala Spearman 3-Move Pike Technique!
            const thrust = Math.sin(atkT * Math.PI);
            if (comboIdx === 0) {
              // Braced horizontal pike thrust + lunge!
              torsoY = -0.45 + thrust * 0.72;
              torsoX = 0.22 * thrust;
              bodyZ = 0.18 * thrust;
              armRX = -1.42 * thrust - 0.25;
              elbRX = -0.15;
              armLX = -1.25 * thrust - 0.35;
              armLY = 0.38;
              legLX = -0.38 * thrust;
              legRX = 0.32 * thrust;
            } else if (comboIdx === 1) {
              // High anti-cavalry / anti-elephant upward spear jab!
              torsoX = -0.18 * thrust;
              armRX = -2.05 * thrust - 0.25;
              elbRX = -0.2;
              armLX = -1.75 * thrust - 0.2;
              bodyZ = 0.14 * thrust;
            } else {
              // Sweeping shaft deflect & thrust!
              torsoY = Math.cos(atkT * Math.PI) * 0.55;
              armRX = -1.18;
              armRZ = -0.55 * Math.cos(atkT * Math.PI);
              armLX = -1.05;
            }
          } else {
            // Swordsman / Elite Infantry 3-Move Talwar & Dhal Shield Combos!
            if (comboIdx === 0) {
              // Move 0: Diagonal Overhead Cleave with Full Waist Twist & Lunge!
              const wind = atkT < 0.34 ? atkT / 0.34 : Math.max(0, 1 - (atkT - 0.34) / 0.26);
              const slash = atkT >= 0.32 ? Math.sin(((atkT - 0.32) / 0.68) * Math.PI) : 0;
              torsoY = -0.52 * wind + 0.68 * slash;
              torsoX = -0.12 * wind + 0.26 * slash;
              bodyZ = 0.16 * slash;
              armRX = -2.35 * wind + 0.45 * slash;
              armRZ = -0.42 * wind + 0.32 * slash;
              elbRX = -0.72 * wind - 0.18 * slash;
              armLX = -0.55 - 0.45 * wind; // shield guards chest then flares
              elbLX = -0.65;
              legLX = 0.34 * slash;
              legRX = -0.32 * slash;
              kneeLX = 0.28 * slash;
            } else if (comboIdx === 1) {
              // Move 1: Whipping Horizontal Reverse Backhand Sweep!
              const sweep = Math.cos(atkT * Math.PI); // +1 -> -1
              const mag = Math.sin(atkT * Math.PI);
              torsoY = 0.72 * sweep;
              torsoX = 0.16 * mag;
              bodyZ = 0.12 * mag;
              armRX = -1.28;
              armRY = 0.85 * sweep;
              armRZ = -0.82 * mag;
              elbRX = -0.25;
              armLX = -0.75;
              armLZ = 0.48 * mag;
              elbLX = -0.55;
              legLX = -0.28 * mag;
              legRX = 0.3 * mag;
            } else {
              // Move 2: Dhal Shield-Bash + Low Forward Talwar Stab!
              const bash = atkT < 0.45 ? Math.sin((atkT / 0.45) * Math.PI) : 0;
              const stab = atkT >= 0.38 ? Math.sin(((atkT - 0.38) / 0.62) * Math.PI) : 0;
              torsoY = -0.55 * bash + 0.58 * stab;
              torsoX = 0.22 * (bash + stab);
              bodyZ = 0.14 * bash + 0.20 * stab;
              armLX = -1.48 * bash - 0.35;
              elbLX = -0.25;
              armRX = -0.45 * bash - 1.38 * stab;
              elbRX = -0.95 * bash - 0.12 * stab;
              legLX = 0.32 * stab;
              legRX = -0.32 * stab;
            }
          }
        }

        // bodyGroup transform lives in instanceMatrix (NOT the bone atlas -> ZERO bone-atlas rewrite!)
        rig.bodyGroup.position.set(0, bodyY, bodyZ);
        if (Math.abs(rig.bodyGroup.rotation.x - bodyPitch) > 1e-4) {
          rig.bodyGroup.rotation.x = bodyPitch;
        }
        setRotXYZ(rig.upperTorso, torsoX, torsoY, torsoZ);
        setRotX(rig.legFL, legLX);
        setRotX(rig.kneeFL, kneeLX);
        setRotX(rig.legFR, legRX);
        setRotX(rig.kneeFR, kneeRX);
        setRotXYZ(rig.armR, armRX, armRY, armRZ);
        setRotX(rig.elbowR, elbRX);
        setRotXYZ(rig.armL, armLX, armLY, armLZ);
        setRotX(rig.elbowL, elbLX);
        if (rig.cape) {
          setRotX(rig.cape, (isMoving ? 0.32 : 0.06) + Math.sin(animTime * 4.5 + u.id) * 0.08);
        }
      }

      if (boneChanged || rig.bonesDirty) {
        rig.bonesDirty = false;
        rig.writeAtlasRow(this.boneAtlas, rig.atlasRow);
      }

      // Pack this visible unit directly into its cached template GPU batch (ZERO string Map lookup per frame!)
      const batch = rig.batch ?? this.batches.get(rig.key);
      if (batch) {
        const idx = batch.count;
        if (idx >= batch.capacity) {
          this.growBatchPool(batch, Math.max(idx + 16, Math.ceil(batch.capacity * 1.5)));
        }
        const bgPos = rig.bodyGroup.position;
        const bgRot = rig.bodyGroup.rotation;
        const dst = batch.matricesBuf;
        const base = idx * 16;
        if (bgRot.x === 0 && bgRot.z === 0) {
          // Fast zero-alloc pure yaw + local offset matrix (skips 2x Euler->Quat->Compose + multiplyMatrices!)
          const cy = Math.cos(rig.displayYaw);
          const sy = Math.sin(rig.displayYaw);
          dst[base] = cy; dst[base + 1] = 0; dst[base + 2] = -sy; dst[base + 3] = 0;
          dst[base + 4] = 0; dst[base + 5] = 1; dst[base + 6] = 0; dst[base + 7] = 0;
          dst[base + 8] = sy; dst[base + 9] = 0; dst[base + 10] = cy; dst[base + 11] = 0;
          dst[base + 12] = rig.x + bgPos.x;
          dst[base + 13] = groundY + bgPos.y;
          dst[base + 14] = rig.z + bgPos.z;
          dst[base + 15] = 1;
        } else {
          rig.root.position.set(rig.x, groundY, rig.z);
          rig.bodyGroup.rotation.y = rig.displayYaw;
          rig.root.updateMatrix();
          rig.bodyGroup.updateMatrix();
          _instWorldMat.multiplyMatrices(rig.root.matrix, rig.bodyGroup.matrix);
          const e = _instWorldMat.elements;
          for (let k = 0; k < 16; k++) dst[base + k] = e[k];
        }
        batch.rowsBuf[idx] = rig.atlasRow;
        batch.count = idx + 1;
      }

      // === BATCHED SELECTION, HOVER, ATTACK TARGET & TACTICAL ABILITY GROUND RINGS ===
      const sel = selectedIds.has(u.id);
      const hov = hoveredId === u.id;
      const atkH = attackTargetIds.has(u.id);
      if ((sel || hov || atkH) && ringCount < 512) {
        const sc = Math.max(0.38, def.radius * 1.48);
        _ringDummy.position.set(rig.x, groundY + 0.04, rig.z);
        _ringDummy.rotation.set(0, 0, 0);
        _ringDummy.scale.set(sc, 1, sc);
        _ringDummy.updateMatrix();
        this.ringPool.setMatrixAt(ringCount, _ringDummy.matrix);
        _ringCol.set(atkH ? '#ff4242' : sel ? '#ffe066' : '#fff5cf');
        this.ringPool.setColorAt(ringCount, _ringCol);
        ringCount++;
      }

      if (u.abilityActiveUntil > simTime && auraCount < 512) {
        const pulse = 0.92 + Math.sin(animTime * 9) * 0.1;
        const sc = def.radius * 1.6 * pulse;
        _ringDummy.position.set(rig.x, groundY + 0.05, rig.z);
        _ringDummy.rotation.set(0, 0, 0);
        _ringDummy.scale.set(sc, 1, sc);
        _ringDummy.updateMatrix();
        this.auraPool.setMatrixAt(auraCount, _ringDummy.matrix);
        _ringCol.set(
          def.ability === 'stampede'
            ? '#ff7a28'
            : def.ability === 'tulughma'
              ? '#52d6ff'
              : def.ability === 'baan_salvo'
                ? '#ff3b2e'
                : '#ffd54f',
        );
        this.auraPool.setColorAt(auraCount, _ringCol);
        auraCount++;
      }
    }

    this.lastVisibleCount = curVisibleCount;

    // Free bone-atlas slots for despawned/dead units
    for (const [id, rig] of this.rigs) {
      if (!alive.has(id)) {
        this.boneAtlas.freeRow(rig.atlasRow);
        this.rigs.delete(id);
      }
    }

    // Upload ONE single shared bone-atlas texture if any visible unit animated this frame!
    if (this.boneAtlas.dirty) {
      this.boneAtlas.dirty = false;
      this.boneAtlas.texture.needsUpdate = true;
    }

    // Upload per-template GPU InstancedMesh transforms & bone-row attributes via native TypedArray.set()!
    for (const batch of this.batches.values()) {
      const count = batch.count;
      if (count === 0) {
        for (let p = 0; p < batch.meshes.length; p++) batch.meshes[p].visible = false;
        continue;
      }
      const mSrc = batch.matricesBuf.subarray(0, count * 16);
      const rSrc = batch.rowsBuf.subarray(0, count);
      for (let p = 0; p < batch.meshes.length; p++) {
        const im = batch.meshes[p];
        im.visible = true;
        im.count = count;
        (im.instanceMatrix.array as Float32Array).set(mSrc);
        im.instanceMatrix.needsUpdate = true;

        const rAttr = batch.rowAttrs[p];
        (rAttr.array as Float32Array).set(rSrc);
        rAttr.needsUpdate = true;
      }
    }

    // Upload selection/hover rings & tactical ability auras (0 draw calls when empty!)
    this.ringPool.visible = ringCount > 0;
    if (ringCount > 0) {
      this.ringPool.count = ringCount;
      this.ringPool.instanceMatrix.needsUpdate = true;
      if (this.ringPool.instanceColor) this.ringPool.instanceColor.needsUpdate = true;
    }
    this.auraPool.visible = auraCount > 0;
    if (auraCount > 0) {
      this.auraPool.count = auraCount;
      this.auraPool.instanceMatrix.needsUpdate = true;
      if (this.auraPool.instanceColor) this.auraPool.instanceColor.needsUpdate = true;
    }
  }

  private ensureBatchPool(key: string, template: SkinnedRigTemplate): UnitBatchPool {
    let batch = this.batches.get(key);
    if (!batch) {
      batch = {
        key,
        template,
        meshes: [],
        rowAttrs: [],
        capacity: 0,
        matricesBuf: new Float32Array(24 * 16),
        rowsBuf: new Float32Array(24),
        count: 0,
      };
      this.growBatchPool(batch, 24);
      this.batches.set(key, batch);
    }
    return batch;
  }

  private growBatchPool(batch: UnitBatchPool, newCap: number): void {
    const nextMats = new Float32Array(newCap * 16);
    if (batch.count > 0) nextMats.set(batch.matricesBuf.subarray(0, batch.count * 16));
    batch.matricesBuf = nextMats;
    const nextRows = new Float32Array(newCap);
    if (batch.count > 0) nextRows.set(batch.rowsBuf.subarray(0, batch.count));
    batch.rowsBuf = nextRows;

    for (let i = 0; i < batch.meshes.length; i++) {
      this.group.remove(batch.meshes[i]);
      batch.meshes[i].dispose();
    }
    batch.meshes = [];
    batch.rowAttrs = [];
    batch.capacity = newCap;

    for (let i = 0; i < batch.template.parts.length; i++) {
      const part = batch.template.parts[i];
      const rowAttr = new THREE.InstancedBufferAttribute(new Float32Array(newCap), 1);
      rowAttr.setUsage(THREE.DynamicDrawUsage);
      part.geometry.setAttribute('aBoneRow', rowAttr);

      let mat = part.material;
      if (mat !== this.skinnedPbrMat && mat instanceof THREE.MeshStandardMaterial) {
        let wrapped = this.instTexMats.get(mat);
        if (!wrapped) {
          wrapped = createInstancedSkinnedTexturedMaterial(mat, this.boneAtlas, `m${this.instTexMats.size}`);
          this.instTexMats.set(mat, wrapped);
        }
        mat = wrapped;
      }

      const im = new THREE.InstancedMesh(part.geometry, mat, newCap);
      im.castShadow = part.castShadow;
      im.receiveShadow = part.receiveShadow;
      im.customDepthMaterial = this.skinnedDepthMat;
      im.frustumCulled = false; // Exact per-unit world frustum culling runs in sync()!
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      im.visible = false;
      this.group.add(im);
      batch.meshes.push(im);
      batch.rowAttrs.push(rowAttr);
    }
  }

  /**
   * Instantiate a unit rig from the cached single-draw-call GPU SkinnedMesh template!
   * Builds & bakes the procedural hierarchy ONLY ONCE per unique `key`, sharing all
   * merged BufferGeometries & inverse bind matrices across every identical unit!
   */
  private ensureTemplateAndBatch(
    u: UnitState,
    teamColor: string,
    upgradeTier: 0 | 1 | 2,
    carryTag: string,
    key: string,
  ): UnitBatchPool {
    let tmpl = this.rigTemplates.get(key);
    if (!tmpl) {
      const proto = this.buildRig(u, teamColor, upgradeTier, carryTag, key, u.x, u.y, 0, 0);
      const namedPivots = new Map<THREE.Object3D, string>();
      const forceInclude = new Set<THREE.Object3D>();
      const reg = (obj: THREE.Object3D | undefined, name: string, forced = false) => {
        if (!obj) return;
        namedPivots.set(obj, name);
        if (forced) forceInclude.add(obj);
      };
      reg(proto.upperTorso, 'upperTorso');
      reg(proto.legFL, 'legFL');
      reg(proto.kneeFL, 'kneeFL');
      reg(proto.legFR, 'legFR');
      reg(proto.kneeFR, 'kneeFR');
      reg(proto.legBL, 'legBL');
      reg(proto.kneeBL, 'kneeBL');
      reg(proto.legBR, 'legBR');
      reg(proto.kneeBR, 'kneeBR');
      reg(proto.armR, 'armR');
      reg(proto.elbowR, 'elbowR');
      reg(proto.armL, 'armL');
      reg(proto.elbowL, 'elbowL');
      reg(proto.neck, 'neck');
      reg(proto.head, 'head');
      reg(proto.tail, 'tail');
      reg(proto.trunkUpper, 'trunkUpper');
      reg(proto.trunkLower, 'trunkLower');
      reg(proto.earL, 'earL');
      reg(proto.earR, 'earR');
      reg(proto.cape, 'cape');
      reg(proto.barrel, 'barrel');
      reg(proto.sail, 'sail');
      if (proto.wheels) proto.wheels.forEach((w, idx) => reg(w, `wheel_${idx}`));
      if (proto.oarsL) proto.oarsL.forEach((o, idx) => reg(o, `oarL_${idx}`));
      if (proto.oarsR) proto.oarsR.forEach((o, idx) => reg(o, `oarR_${idx}`));
      if (proto.tools) {
        reg(proto.tools.axe, 'tool_axe', true);
        reg(proto.tools.pick, 'tool_pick', true);
        reg(proto.tools.hoe, 'tool_hoe', true);
        reg(proto.tools.mallet, 'tool_mallet', true);
        reg(proto.tools.knife, 'tool_knife', true);
        reg(proto.tools.basket, 'tool_basket', true);
        reg(proto.tools.spear, 'tool_spear', true);
      }

      const def = UNITS[u.type];
      tmpl = bakeHierarchyToSkinnedTemplate(
        proto.bodyGroup,
        namedPivots,
        this.skinnedPbrMat,
        def.domain === 'water',
        forceInclude,
      );
      this.rigTemplates.set(key, tmpl);

      proto.bodyGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !this.libGeomSet.has(obj.geometry)) {
          obj.geometry.dispose();
        }
      });
    }
    this.ensureBatchPool(key, tmpl);
    return this.batches.get(key)!;
  }

  private instantiateRig(
    u: UnitState,
    teamColor: string,
    upgradeTier: 0 | 1 | 2,
    carryTag: string,
    key: string,
    x: number,
    z: number,
    displayYaw: number,
    walkCycle: number,
  ): UnitRig3D {
    const batch = this.ensureTemplateAndBatch(u, teamColor, upgradeTier, carryTag, key);
    const tmpl = this.rigTemplates.get(key)!;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);
    const { boneByName, writeAtlasRow } = instantiateAtlasBones(tmpl);
    const atlasRow = this.boneAtlas.allocRow();

    const wheels: THREE.Object3D[] = [];
    for (let i = 0; boneByName.has(`wheel_${i}`); i++) wheels.push(boneByName.get(`wheel_${i}`)!);
    const oarsL: THREE.Object3D[] = [];
    for (let i = 0; boneByName.has(`oarL_${i}`); i++) oarsL.push(boneByName.get(`oarL_${i}`)!);
    const oarsR: THREE.Object3D[] = [];
    for (let i = 0; boneByName.has(`oarR_${i}`); i++) oarsR.push(boneByName.get(`oarR_${i}`)!);

    const tAxe = boneByName.get('tool_axe');
    const tPick = boneByName.get('tool_pick');
    const tHoe = boneByName.get('tool_hoe');
    const tMallet = boneByName.get('tool_mallet');
    const tKnife = boneByName.get('tool_knife');
    const tBasket = boneByName.get('tool_basket');
    const tSpear = boneByName.get('tool_spear');
    let tools: UnitRig3D['tools'];
    if (tAxe && tPick && tHoe && tMallet && tKnife && tBasket && tSpear) {
      tAxe.scale.setScalar(TOOL_HIDDEN_SCALE);
      tPick.scale.setScalar(TOOL_HIDDEN_SCALE);
      tHoe.scale.setScalar(TOOL_HIDDEN_SCALE);
      tMallet.scale.setScalar(TOOL_HIDDEN_SCALE);
      tKnife.scale.setScalar(TOOL_HIDDEN_SCALE);
      tBasket.scale.setScalar(TOOL_HIDDEN_SCALE);
      tSpear.scale.setScalar(TOOL_HIDDEN_SCALE);
      tools = {
        axe: tAxe,
        pick: tPick,
        hoe: tHoe,
        mallet: tMallet,
        knife: tKnife,
        basket: tBasket,
        spear: tSpear,
      };
    }

    const barrel = boneByName.get('barrel');
    const sail = boneByName.get('sail');

    return {
      id: u.id,
      key,
      root,
      bodyGroup,
      upperTorso: boneByName.get('upperTorso'),
      legFL: boneByName.get('legFL'),
      kneeFL: boneByName.get('kneeFL'),
      legFR: boneByName.get('legFR'),
      kneeFR: boneByName.get('kneeFR'),
      legBL: boneByName.get('legBL'),
      kneeBL: boneByName.get('kneeBL'),
      legBR: boneByName.get('legBR'),
      kneeBR: boneByName.get('kneeBR'),
      armR: boneByName.get('armR'),
      elbowR: boneByName.get('elbowR'),
      armL: boneByName.get('armL'),
      elbowL: boneByName.get('elbowL'),
      neck: boneByName.get('neck'),
      head: boneByName.get('head'),
      tail: boneByName.get('tail'),
      trunkUpper: boneByName.get('trunkUpper'),
      trunkLower: boneByName.get('trunkLower'),
      earL: boneByName.get('earL'),
      earR: boneByName.get('earR'),
      cape: boneByName.get('cape'),
      wheels: wheels.length > 0 ? wheels : undefined,
      barrel,
      barrelBaseZ: barrel ? barrel.position.z : 0,
      sail,
      sailBaseScaleZ: sail ? sail.scale.z : 1,
      oarsL: oarsL.length > 0 ? oarsL : undefined,
      oarsR: oarsR.length > 0 ? oarsR : undefined,
      tools,
      x,
      z,
      displayYaw,
      walkCycle,
      lastDustAt: 0,
      lastSparkAt: 0,
      lastSlashAt: -10,
      lastType: u.type,
      lastTeamColor: teamColor,
      lastTier: upgradeTier,
      lastCarry: carryTag,
      lastOwned: u.ownerId > 0,
      lastToolMask: 0,
      atlasRow,
      bonesDirty: true,
      batch,
      writeAtlasRow,
    };
  }

  private buildRig(
    u: UnitState,
    teamColor: string,
    upgradeTier: 0 | 1 | 2,
    carryTag: string,
    key: string,
    x: number,
    z: number,
    displayYaw: number,
    walkCycle: number,
  ): UnitRig3D {
    const def = UNITS[u.type];
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // Rich PBR Materials with Procedural Normal Maps (Brocade Silk, Wootz Damascus Steel, Wrinkled Elephant Hide!)
    const teamMat = this.getMat(`u_team_${teamColor}`, {
      color: teamColor,
      normalMap: this.pbr.brocadeNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.56,
      metalness: 0.08,
    });
    const teamDoubleMat = this.getMat(`u_team2_${teamColor}`, {
      color: teamColor,
      normalMap: this.pbr.brocadeNormal,
      roughness: 0.58,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const linenMat = this.getMat('u_linen', {
      color: '#e8dec5',
      normalMap: this.pbr.brocadeNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.84,
    });
    const leatherMat = this.getMat('u_leather', { color: '#6b4426', roughness: 0.72 });
    const skinMat = this.getMat('u_skin', { color: '#a86d42', roughness: 0.68 });
    const steelMat = this.getMat(`u_steel_${upgradeTier}`, {
      color: upgradeTier === 2 ? '#eef5fb' : '#c6d2dc',
      normalMap: this.pbr.wootzSteelNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: upgradeTier === 2 ? 0.18 : 0.28,
      metalness: 0.92,
    });
    const goldMat = this.getMat('u_gold', {
      color: '#f5c74c',
      roughness: 0.2,
      metalness: 0.94,
    });
    const bronzeMat = this.getMat('u_bronze', {
      color: '#78623d',
      roughness: 0.32,
      metalness: 0.86,
    });
    const woodMat = this.getMat('u_wood', {
      map: this.pbr.carvedTeak.map,
      normalMap: this.pbr.carvedTeak.normalMap,
      color: '#b88652',
      roughness: 0.76,
    });
    const darkMat = this.getMat('u_dark', { color: '#2b241d', roughness: 0.84 });
    const caneMat = this.getMat('u_cane', {
      color: '#caa464',
      normalMap: this.pbr.brocadeNormal,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });

    const rig: UnitRig3D = {
      id: u.id,
      key,
      root,
      bodyGroup,
      barrelBaseZ: 0,
      sailBaseScaleZ: 1,
      x,
      z,
      displayYaw,
      walkCycle,
      lastDustAt: 0,
      lastSparkAt: 0,
      lastSlashAt: -10,
      lastType: u.type,
      lastTeamColor: teamColor,
      lastTier: upgradeTier,
      lastCarry: carryTag,
      lastOwned: u.ownerId > 0,
      lastToolMask: 0,
      atlasRow: 0,
      bonesDirty: true,
      writeAtlasRow: () => {},
    };

    const add = (
      parent: THREE.Object3D,
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      px = 0,
      py = 0,
      pz = 0,
    ) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // =========================================================================
    // 1. LOFTED CURVED INDIAN TEAK NAVAL VESSELS (ZERO BOXES!)
    // =========================================================================
    if (def.domain === 'water') {
      const isBig = u.type === 'cannon_frigate' || u.type === 'war_galley';
      const sc = isBig ? 1.22 : 0.95;
      const hullGroup = new THREE.Group();
      hullGroup.scale.setScalar(sc);
      bodyGroup.add(hullGroup);

      const deckWood = this.getMat('u_deck', {
        map: this.pbr.carvedTeak.map,
        normalMap: this.pbr.carvedTeak.normalMap,
        color: '#c4945e',
        roughness: 0.78,
      });
      const hullMat = this.getMat('u_hull', {
        map: this.pbr.carvedTeak.map,
        normalMap: this.pbr.carvedTeak.normalMap,
        color: '#8f5e32',
        roughness: 0.76,
        side: THREE.DoubleSide,
      });

      add(hullGroup, this.meshes.shipHull, hullMat, 0, 0, 0);
      add(hullGroup, this.meshes.shipDeck, deckWood, 0, 0, 0);
      // Carved gilded bow figurehead finial & colored stern banner canopy!
      add(hullGroup, new THREE.SphereGeometry(0.055, 8, 6), goldMat, 0, 0.5, 0.87);
      const cabin = add(hullGroup, this.meshes.howdahDome, teamMat, 0, 0.34, -0.44);
      cabin.scale.set(0.56, 0.65, 0.56);

      // Tapered Teak Mast + Diagonal Lateen Yardarm Spar + Billowing Lateen Sail!
      add(hullGroup, new THREE.CylinderGeometry(0.026, 0.042, 1.48, 8), woodMat, 0, 0.88, 0.04);
      const yard = add(hullGroup, new THREE.CylinderGeometry(0.018, 0.024, 1.44, 7), woodMat, 0, 1.18, 0.08);
      yard.rotation.x = 0.68;

      const sailMat = this.getMat(`sail_${u.type}_${teamColor}`, {
        color: u.type === 'fishing_boat' ? '#f3e7cb' : '#faf1dc',
        normalMap: this.pbr.brocadeNormal,
        roughness: 0.66,
        side: THREE.DoubleSide,
      });
      const sail = add(hullGroup, this.meshes.shipLateenSail, sailMat, 0, 0.94, 0.14);
      // Team stripe pennant & masthead finial
      const penn = add(hullGroup, this.meshes.capeFlow, teamDoubleMat, 0, 1.56, -0.08);
      penn.scale.set(0.32, 0.65, 0.5);
      penn.rotation.y = Math.PI * 0.5;
      rig.sail = sail;

      // Animated Rowing Oars on War Galleys & Trade Dhows!
      if (u.type === 'war_galley' || u.type === 'trade_dhow') {
        const oarsL: THREE.Object3D[] = [];
        const oarsR: THREE.Object3D[] = [];
        const oarCount = u.type === 'war_galley' ? 4 : 2;
        for (let i = 0; i < oarCount; i++) {
          const oz = -0.28 + (i / Math.max(1, oarCount - 1)) * 0.62;
          const oL = new THREE.Group();
          oL.position.set(-0.27, 0.22, oz);
          const mL = add(oL, this.meshes.shipOar, woodMat, 0, 0, 0);
          mL.rotation.z = 0;
          oL.rotation.z = 1.28;
          hullGroup.add(oL);
          oarsL.push(oL);

          const oR = new THREE.Group();
          oR.position.set(0.27, 0.22, oz);
          add(oR, this.meshes.shipOar, woodMat, 0, 0, 0);
          oR.rotation.z = -1.28;
          hullGroup.add(oR);
          oarsR.push(oR);
        }
        rig.oarsL = oarsL;
        rig.oarsR = oarsR;
      }

      if (u.type === 'cannon_frigate') {
        const cb = add(hullGroup, this.meshes.cannonBarrel, bronzeMat, 0, 0.36, 0.58);
        cb.scale.setScalar(0.68);
      } else if (u.type === 'fire_ship') {
        const braz = add(hullGroup, this.meshes.caneBasket, bronzeMat, 0, 0.34, 0.66);
        braz.scale.setScalar(0.8);
        add(hullGroup, new THREE.ConeGeometry(0.11, 0.28, 8), new THREE.MeshBasicMaterial({ color: '#ff8a1f' }), 0, 0.52, 0.66);
      }
      return rig;
    }

    // =========================================================================
    // 2. MONUMENTAL SCULPTED ASIAN WAR ELEPHANT + PILLARED CHHATRI HOWDAH!
    // =========================================================================
    if (def.branch === 'gajabala') {
      const eleMat = this.getMat('u_elephant_pbr', {
        color: '#736d66',
        normalMap: this.pbr.elephantHideNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.86,
      });
      const ivoryMat = this.getMat('u_ivory', { color: '#faf3df', roughness: 0.26, metalness: 0.05 });

      const makeEleLeg = (lx: number, lz: number) => {
        const hip = new THREE.Group();
        hip.position.set(lx, 0.60, lz);
        add(hip, this.meshes.elephantLegUpper, eleMat, 0, 0, 0);
        const knee = new THREE.Group();
        knee.position.set(0, -0.29, 0);
        add(knee, this.meshes.elephantLegLower, eleMat, 0, 0, 0);
        hip.add(knee);
        bodyGroup.add(hip);
        return { hip, knee };
      };
      const fl = makeEleLeg(-0.26, 0.32);
      const fr = makeEleLeg(0.26, 0.32);
      const bl = makeEleLeg(-0.25, -0.34);
      const br = makeEleLeg(0.25, -0.34);
      rig.legFL = fl.hip; rig.kneeFL = fl.knee;
      rig.legFR = fr.hip; rig.kneeFR = fr.knee;
      rig.legBL = bl.hip; rig.kneeBL = bl.knee;
      rig.legBR = br.hip; rig.kneeBR = br.knee;

      // Smooth sculpted elephant torso + draped royal caparison blanket!
      add(bodyGroup, this.meshes.elephantTorso, eleMat, 0, 0.78, 0);
      add(bodyGroup, this.meshes.elephantCaparison, teamDoubleMat, 0, 0.85, -0.02);
      const goldTrim = add(bodyGroup, this.meshes.elephantCaparison, goldMat, 0, 0.84, -0.02);
      goldTrim.scale.set(1.015, 0.99, 1.04);

      // Articulated Twin-Domed Asian Elephant Head Group (flapping ears, curved ivory tusks, 2-segment trunk!)
      const headG = new THREE.Group();
      headG.position.set(0, 0.94, 0.56);
      add(headG, this.meshes.elephantHead, eleMat, 0, 0, 0);
      // Gilded forehead *pakhar* war armor plate!
      const pakhar = add(headG, this.meshes.dhalShield, goldMat, 0, 0.09, 0.25);
      pakhar.scale.set(0.68, 0.82, 0.45);
      pakhar.rotation.x = -0.22;

      const earLPiv = new THREE.Group();
      earLPiv.position.set(-0.25, 0.05, -0.04);
      const eL = add(earLPiv, this.meshes.elephantEar, eleMat, 0, 0, 0);
      eL.scale.x = -1;
      headG.add(earLPiv);
      rig.earL = earLPiv;

      const earRPiv = new THREE.Group();
      earRPiv.position.set(0.25, 0.05, -0.04);
      add(earRPiv, this.meshes.elephantEar, eleMat, 0, 0, 0);
      headG.add(earRPiv);
      rig.earR = earRPiv;

      // Sweeping upturned curved ivory tusks with bronze war-bands!
      for (const side of [-1, 1]) {
        const tusk = add(headG, this.meshes.elephantTusk, ivoryMat, side * 0.14, -0.08, 0.18);
        tusk.scale.x = side;
        add(headG, new THREE.TorusGeometry(0.032, 0.012, 6, 10), goldMat, side * 0.17, -0.08, 0.44);
      }

      // 2-Segment Articulated Muscular Trunk!
      const trUp = new THREE.Group();
      trUp.position.set(0, -0.06, 0.24);
      add(trUp, this.meshes.elephantTrunkUpper, eleMat, 0, 0, 0);
      const trLo = new THREE.Group();
      trLo.position.set(0, -0.39, 0.08);
      add(trLo, this.meshes.elephantTrunkLower, eleMat, 0, 0, 0);
      trUp.add(trLo);
      headG.add(trUp);
      rig.trunkUpper = trUp;
      rig.trunkLower = trLo;
      bodyGroup.add(headG);
      rig.head = headG;

      // Carved Pillared Royal Howdah Pavilion + Domed Chhatri Canopy + Mahout & Armored Rider!
      const baseH = add(bodyGroup, this.meshes.caneBasket, woodMat, 0, 1.24, -0.08);
      baseH.scale.set(2.35, 1.85, 2.25);
      for (const [px, pz] of [[-0.27, -0.34], [0.27, -0.34], [-0.27, 0.18], [0.27, 0.18]]) {
        add(bodyGroup, new THREE.CylinderGeometry(0.022, 0.026, 0.50, 7), goldMat, px, 1.72, pz);
      }
      add(bodyGroup, this.meshes.howdahDome, teamMat, 0, 1.94, -0.08);
      add(bodyGroup, new THREE.SphereGeometry(0.055, 8, 6), goldMat, 0, 2.34, -0.08);

      // Mahout seated on neck
      const mah = new THREE.Group();
      mah.position.set(0, 1.28, 0.36);
      mah.scale.setScalar(0.84);
      add(mah, this.meshes.torsoKisan, linenMat, 0, 0, 0);
      add(mah, this.meshes.headSculpt, skinMat, 0, 0.46, 0);
      add(mah, this.meshes.pagriTurban, teamMat, 0, 0.47, 0);
      bodyGroup.add(mah);
      return rig;
    }

    // =========================================================================
    // 3. SCULPTED MARWARI WARHORSE / ZAMBURAK CAMEL + ARMORED RIDER!
    // =========================================================================
    if (def.branch === 'ashvarohi' || u.type === 'zamburak') {
      const isCamel = u.type === 'zamburak';
      const horsePalette = ['#5e381d', '#8c552c', '#d8d0c2', '#36271d'];
      const hideMat = this.getMat(isCamel ? 'u_camel' : `u_horse_${u.id % 4}`, {
        color: isCamel ? '#c79f62' : horsePalette[u.id % 4],
        roughness: 0.62,
        metalness: 0.04,
      });
      const maneMat = this.getMat(`u_mane_${u.id % 4}`, {
        color: u.id % 4 === 2 ? '#e6e0d2' : '#241a12',
        roughness: 0.85,
      });

      const makeHorseLeg = (lx: number, lz: number) => {
        const hip = new THREE.Group();
        hip.position.set(lx, 0.50, lz);
        add(hip, this.meshes.horseUpperLeg, hideMat, 0, 0, 0);
        const knee = new THREE.Group();
        knee.position.set(0, -0.24, 0);
        add(knee, this.meshes.horseLowerLeg, hideMat, 0, 0, 0);
        hip.add(knee);
        bodyGroup.add(hip);
        return { hip, knee };
      };
      const fl = makeHorseLeg(-0.13, 0.30);
      const fr = makeHorseLeg(0.13, 0.30);
      const bl = makeHorseLeg(-0.13, -0.30);
      const br = makeHorseLeg(0.13, -0.30);
      rig.legFL = fl.hip; rig.kneeFL = fl.knee;
      rig.legFR = fr.hip; rig.kneeFR = fr.knee;
      rig.legBL = bl.hip; rig.kneeBL = bl.knee;
      rig.legBR = br.hip; rig.kneeBR = br.knee;

      // Sculpted Equine Barrel + Draped Jhul Saddle Cloth + Flowing Curved Tail!
      add(bodyGroup, this.meshes.horseTorso, hideMat, 0, 0.62, 0);
      if (isCamel) {
        add(bodyGroup, this.meshes.camelHump, hideMat, 0, 0.78, -0.02);
      }
      add(bodyGroup, this.meshes.horseSaddleCloth, upgradeTier >= 1 ? steelMat : teamDoubleMat, 0, 0.64, 0.0);
      const tailPiv = new THREE.Group();
      tailPiv.position.set(0, 0.68, -0.40);
      add(tailPiv, this.meshes.horseTail, maneMat, 0, 0, 0);
      bodyGroup.add(tailPiv);
      rig.tail = tailPiv;

      // Arched S-Curved Equine Neck, Sculpted Head, Marwari Inward-Curving Ears & Chamfron Armor!
      const neckPiv = new THREE.Group();
      neckPiv.position.set(0, 0.66, 0.30);
      add(neckPiv, this.meshes.horseNeck, hideMat, 0, 0, 0);
      if (!isCamel) {
        add(neckPiv, this.meshes.horseMane, maneMat, 0, 0, 0);
      }
      const headG = new THREE.Group();
      headG.position.set(0, 0.41, 0.21);
      headG.rotation.x = 0.34;
      add(headG, this.meshes.horseHead, hideMat, 0, 0, 0);
      const eL = add(headG, this.meshes.horseEar, hideMat, -0.048, 0.08, -0.02);
      eL.scale.x = -1;
      add(headG, this.meshes.horseEar, hideMat, 0.048, 0.08, -0.02);
      if (upgradeTier >= 1 && !isCamel) {
        add(headG, this.meshes.horseChamfron, upgradeTier === 2 ? goldMat : steelMat, 0, 0.02, 0.01);
      }
      neckPiv.add(headG);
      bodyGroup.add(neckPiv);
      rig.neck = neckPiv;

      // Sculpted Articulated Indian Cavalry Rider (waist-twisting torso + 2-segment arms!)
      const rY = isCamel ? 0.94 : 0.76;
      const riderTorso = new THREE.Group();
      riderTorso.position.set(0, rY, -0.02);
      add(riderTorso, this.meshes.jamaSkirt, linenMat, 0, 0.06, 0);
      add(riderTorso, this.meshes.torsoArmored, teamMat, 0, 0, 0);
      if (upgradeTier >= 1) {
        add(riderTorso, this.meshes.chestPlate, steelMat, 0, 0, 0);
        add(riderTorso, this.meshes.pauldron, upgradeTier === 2 ? goldMat : steelMat, -0.17, 0.31, 0);
        add(riderTorso, this.meshes.pauldron, upgradeTier === 2 ? goldMat : steelMat, 0.17, 0.31, 0);
      }
      add(riderTorso, this.meshes.waistSash, leatherMat, 0, 0, 0);
      add(riderTorso, this.meshes.headSculpt, skinMat, 0, 0.46, 0);
      if (upgradeTier === 0) {
        add(riderTorso, this.meshes.pagriTurban, teamMat, 0, 0.47, 0);
        add(riderTorso, this.meshes.kalgiPlume, goldMat, 0, 0.62, 0.08);
      } else {
        add(riderTorso, this.meshes.khulaKhudHelm, upgradeTier === 2 ? goldMat : steelMat, 0, 0.47, 0);
      }
      if (u.type === 'marwari_lancer' || u.type === 'iqta_horseman') {
        const cape = add(riderTorso, this.meshes.capeFlow, teamDoubleMat, 0, 0.12, -0.12);
        rig.cape = cape;
      }

      // Rider 2-segment Right Weapon Arm
      const armR = new THREE.Group();
      armR.position.set(0.17, 0.31, 0.01);
      add(armR, this.meshes.upperArm, teamMat, 0, 0, 0);
      const elbR = new THREE.Group();
      elbR.position.set(0, -0.16, 0);
      add(elbR, this.meshes.forearmHand, skinMat, 0, 0, 0);
      if (isCamel) {
        add(elbR, this.meshes.musketStock, woodMat, 0, -0.14, 0.14);
        add(elbR, this.meshes.musketBarrel, bronzeMat, 0, -0.14, 0.14);
      } else if (u.type === 'horse_archer') {
        // Right hand draws string; bow lives on left arm!
      } else {
        // Couched Marwari Steel-Tipped Lance with silk pennant!
        const ln = add(elbR, this.meshes.lanceShaft, woodMat, 0, -0.15, 0.45);
        ln.rotation.x = Math.PI * 0.48;
        const tip = add(elbR, this.meshes.lanceTip, steelMat, 0, -0.10, 1.24);
        tip.rotation.x = Math.PI * 0.5;
        const pen = add(elbR, this.meshes.capeFlow, teamDoubleMat, 0, -0.18, 0.96);
        pen.scale.set(0.28, 0.45, 0.4);
      }
      armR.add(elbR);
      riderTorso.add(armR);
      rig.armR = armR;
      rig.elbowR = elbR;

      // Rider Left Reins / Shield / Bow Arm
      const armL = new THREE.Group();
      armL.position.set(-0.17, 0.31, 0.01);
      add(armL, this.meshes.upperArm, teamMat, 0, 0, 0);
      const elbL = new THREE.Group();
      elbL.position.set(0, -0.16, 0);
      add(elbL, this.meshes.forearmHand, skinMat, 0, 0, 0);
      if (u.type === 'horse_archer') {
        add(elbL, this.meshes.recurveBow, woodMat, 0, -0.16, 0.08);
        add(elbL, this.meshes.bowString, linenMat, 0, -0.16, 0.08);
      } else if (!isCamel) {
        const sh = add(elbL, this.meshes.dhalShield, upgradeTier >= 1 ? bronzeMat : teamMat, -0.05, -0.12, 0.06);
        sh.scale.setScalar(0.88);
      }
      armL.add(elbL);
      riderTorso.add(armL);
      rig.armL = armL;
      rig.elbowL = elbL;

      bodyGroup.add(riderTorso);
      rig.upperTorso = riderTorso;
      return rig;
    }

    // =========================================================================
    // 4. ORGANIC WOOLLY SHEEP & GRACEFUL CHITAL DEER!
    // =========================================================================
    if (u.type === 'sheep') {
      const fleeceHi = this.getMat('u_fleece_hi', { color: '#f5efdc', roughness: 0.95 });
      const fleeceMid = this.getMat('u_fleece_mid', { color: '#e2dac2', roughness: 0.96 });
      const makeSheepLeg = (lx: number, lz: number) => {
        const piv = new THREE.Group();
        piv.position.set(lx, 0.24, lz);
        add(piv, new THREE.CylinderGeometry(0.032, 0.025, 0.24, 7), darkMat, 0, -0.12, 0);
        bodyGroup.add(piv);
        return piv;
      };
      rig.legFL = makeSheepLeg(-0.095, 0.15);
      rig.legFR = makeSheepLeg(0.095, 0.15);
      rig.legBL = makeSheepLeg(-0.095, -0.15);
      rig.legBR = makeSheepLeg(0.095, -0.15);

      add(bodyGroup, this.meshes.sheepBody, fleeceMid, 0, 0.34, 0);
      // Organic wool tufts hugging the lofted sheep body
      for (const [wx, wy, wz, wr] of [
        [-0.09, 0.39, 0.08, 0.12],
        [0.09, 0.39, -0.05, 0.12],
        [0, 0.43, 0.12, 0.11],
        [0, 0.37, -0.17, 0.115],
      ]) {
        add(bodyGroup, new THREE.SphereGeometry(wr, 9, 7), fleeceHi, wx, wy, wz);
      }
      if (u.ownerId > 0) {
        add(bodyGroup, this.meshes.sheepBlanket, teamDoubleMat, 0, 0.37, -0.01);
      }
      const nk = new THREE.Group();
      nk.position.set(0, 0.36, 0.22);
      add(nk, this.meshes.sheepHead, darkMat, 0, 0.01, 0.06);
      const earL = add(nk, this.meshes.horseEar, darkMat, -0.065, 0.03, 0.04);
      earL.rotation.z = 1.65;
      const earR = add(nk, this.meshes.horseEar, darkMat, 0.065, 0.03, 0.04);
      earR.rotation.z = -1.65;
      add(nk, new THREE.SphereGeometry(0.068, 8, 6), fleeceHi, 0, 0.085, 0.04);
      bodyGroup.add(nk);
      rig.neck = nk;
      return rig;
    }

    if (u.type === 'deer') {
      const fawnMat = this.getMat('u_deer', { color: '#ba7a40', roughness: 0.74 });
      add(bodyGroup, this.meshes.deerBody, fawnMat, 0, 0.46, 0);
      const makeDeerLeg = (lx: number, lz: number) => {
        const piv = new THREE.Group();
        piv.position.set(lx, 0.42, lz);
        add(piv, this.meshes.horseUpperLeg, fawnMat, 0, 0, 0).scale.set(0.58, 0.85, 0.58);
        const kn = new THREE.Group();
        kn.position.set(0, -0.21, 0);
        add(kn, this.meshes.horseLowerLeg, fawnMat, 0, 0, 0).scale.set(0.55, 0.8, 0.55);
        piv.add(kn);
        bodyGroup.add(piv);
        return { piv, kn };
      };
      const dfl = makeDeerLeg(-0.08, 0.18);
      const dfr = makeDeerLeg(0.08, 0.18);
      const dbl = makeDeerLeg(-0.08, -0.18);
      const dbr = makeDeerLeg(0.08, -0.18);
      rig.legFL = dfl.piv; rig.kneeFL = dfl.kn;
      rig.legFR = dfr.piv; rig.kneeFR = dfr.kn;
      rig.legBL = dbl.piv; rig.kneeBL = dbl.kn;
      rig.legBR = dbr.piv; rig.kneeBR = dbr.kn;

      const nk = new THREE.Group();
      nk.position.set(0, 0.50, 0.20);
      add(nk, this.meshes.deerNeck, fawnMat, 0, 0, 0);
      const dh = add(nk, this.meshes.horseHead, fawnMat, 0, 0.28, 0.08);
      dh.scale.setScalar(0.65);
      const aL = add(nk, this.meshes.deerAntler, darkMat, -0.03, 0.34, 0.04);
      aL.scale.x = -1;
      add(nk, this.meshes.deerAntler, darkMat, 0.03, 0.34, 0.04);
      bodyGroup.add(nk);
      rig.neck = nk;
      return rig;
    }

    // =========================================================================
    // 5. TOPKHANA SIEGE ARTILLERY (SCULPTED MUGHAL BRONZE CANNONS & ROCKET CARTS)
    // =========================================================================
    if (def.branch === 'yantra') {
      const wheels: THREE.Object3D[] = [];
      for (const side of [-1, 1]) {
        const wG = new THREE.Group();
        wG.position.set(side * 0.34, 0.26, 0);
        add(wG, this.meshes.spokedWheel, woodMat, 0, 0, 0);
        for (let s = 0; s < 4; s++) {
          const sp = add(wG, new THREE.CylinderGeometry(0.015, 0.015, 0.48, 5), woodMat, 0, 0, 0);
          sp.rotation.x = (s / 4) * Math.PI;
        }
        add(wG, new THREE.CylinderGeometry(0.055, 0.055, 0.09, 8), bronzeMat, 0, 0, 0).rotation.z = Math.PI * 0.5;
        bodyGroup.add(wG);
        wheels.push(wG);
      }
      rig.wheels = wheels;

      // Sculpted teak gun carriage cheeks & iron axle
      add(bodyGroup, new THREE.CylinderGeometry(0.045, 0.045, 0.68, 8), woodMat, 0, 0.26, 0).rotation.z = Math.PI * 0.5;
      add(bodyGroup, new THREE.BoxGeometry(0.11, 0.2, 0.86), woodMat, -0.18, 0.32, -0.08);
      add(bodyGroup, new THREE.BoxGeometry(0.11, 0.2, 0.86), woodMat, 0.18, 0.32, -0.08);
      add(bodyGroup, new THREE.BoxGeometry(0.42, 0.09, 0.56), teamMat, 0, 0.38, -0.08);

      if (u.type === 'cannon') {
        const bar = add(bodyGroup, this.meshes.cannonBarrel, bronzeMat, 0, 0.48, 0.14);
        bar.rotation.x = -0.06;
        rig.barrel = bar;
      } else if (u.type === 'baan_cart') {
        for (let r = -1; r <= 1; r++) {
          const tube = add(bodyGroup, new THREE.CylinderGeometry(0.042, 0.048, 0.72, 8), steelMat, r * 0.13, 0.58, 0.08);
          tube.rotation.x = Math.PI * 0.36;
          add(bodyGroup, new THREE.ConeGeometry(0.052, 0.14, 7), goldMat, r * 0.13, 0.74, 0.38).rotation.x = Math.PI * 0.36;
        }
      } else if (u.type === 'manjaniq') {
        add(bodyGroup, new THREE.CylinderGeometry(0.045, 0.055, 0.92, 7), woodMat, -0.22, 0.70, 0);
        add(bodyGroup, new THREE.CylinderGeometry(0.045, 0.055, 0.92, 7), woodMat, 0.22, 0.70, 0);
        const arm = add(bodyGroup, new THREE.CylinderGeometry(0.036, 0.055, 1.42, 7), woodMat, 0, 0.95, -0.1);
        arm.rotation.x = 0.65;
        rig.barrel = arm;
      } else {
        const roof = add(bodyGroup, this.meshes.howdahDome, woodMat, 0, 0.48, 0);
        roof.scale.set(1.2, 1.4, 1.6);
        const head = add(bodyGroup, this.meshes.cannonBarrel, bronzeMat, 0, 0.34, 0.18);
        rig.barrel = head;
      }
      return rig;
    }

    // =========================================================================
    // 6. SCULPTED ANATOMICAL HUMANOID WARRIORS, ARCHERS, BANDUKCHIS & KISANS!
    // =========================================================================
    const legMat = def.canGather ? linenMat : darkMat;
    const makeHumanLeg = (lx: number) => {
      const hip = new THREE.Group();
      hip.position.set(lx, 0.46, 0);
      add(hip, this.meshes.thigh, legMat, 0, 0, 0);
      const knee = new THREE.Group();
      knee.position.set(0, -0.22, 0);
      add(knee, this.meshes.shinBoot, def.canGather ? skinMat : leatherMat, 0, 0, 0);
      // Pointed curved Indian Mojari shoe / leather sandal foot extending forward!
      const foot = add(knee, new THREE.SphereGeometry(0.036, 7, 5), leatherMat, 0, -0.225, 0.038);
      foot.scale.set(0.95, 0.58, 1.75);
      hip.add(knee);
      bodyGroup.add(hip);
      return { hip, knee };
    };
    const hl = makeHumanLeg(-0.088);
    const hr = makeHumanLeg(0.088);
    rig.legFL = hl.hip; rig.kneeFL = hl.knee;
    rig.legFR = hr.hip; rig.kneeFR = hr.knee;

    // Waist-Pivoted Upper Torso (heroic proportions & kinetic waist twist!)
    const upperTorso = new THREE.Group();
    upperTorso.position.set(0, 0.44, 0);
    bodyGroup.add(upperTorso);
    rig.upperTorso = upperTorso;

    const isFemaleKisan = Boolean(def.canGather && u.gender === 'female');

    if (def.canGather) {
      if (isFemaleKisan) {
        // Historical Indian Female Kisan (Kisani): graceful pleated silk Saree skirt with golden zari hem, fitted choli blouse & diagonal pallu drape!
        const sareeSkirt = add(upperTorso, new THREE.CylinderGeometry(0.115, 0.215, 0.44, 12), teamMat, 0, -0.15, 0);
        void sareeSkirt;
        add(upperTorso, new THREE.TorusGeometry(0.205, 0.016, 6, 14), goldMat, 0, -0.35, 0).rotation.x = Math.PI * 0.5;
        const choli = add(upperTorso, this.meshes.torsoKisan, linenMat, 0, 0.01, 0);
        choli.scale.set(0.86, 0.94, 0.86);
        add(upperTorso, this.meshes.waistSash, goldMat, 0, 0.02, 0).scale.set(0.92, 0.72, 0.92);
        // Diagonal draped Saree pallu across torso & over left shoulder!
        const pallu = add(upperTorso, new THREE.BoxGeometry(0.22, 0.34, 0.19), teamMat, -0.02, 0.19, 0.01);
        pallu.rotation.z = 0.28;
      } else {
        // Historical Indian Male Kisan: natural off-white draped dhoti/kurta, leather kamarband sash, diagonal silk uttariya shawl & Pagri turban!
        add(upperTorso, this.meshes.jamaSkirt, linenMat, 0, 0.05, 0);
        add(upperTorso, this.meshes.torsoKisan, linenMat, 0, 0, 0);
        add(upperTorso, this.meshes.waistSash, leatherMat, 0, 0, 0);
        const shawl = add(upperTorso, this.meshes.chestPlate, teamMat, 0, 0.02, 0);
        shawl.scale.set(0.92, 0.68, 0.96);
      }
    } else {
      // Historical Medieval Indian Warrior: flared Jama tunic, contoured Wootz breastplate, pauldrons & flowing cape!
      add(upperTorso, this.meshes.jamaSkirt, linenMat, 0, 0.06, 0);
      add(upperTorso, this.meshes.torsoArmored, teamMat, 0, 0, 0);
      add(upperTorso, this.meshes.waistSash, leatherMat, 0, 0, 0);
      if (upgradeTier >= 1 || u.type === 'velaikkarar' || u.type === 'lenka') {
        add(upperTorso, this.meshes.chestPlate, steelMat, 0, 0, 0);
      }
      if (upgradeTier === 2 || u.type === 'velaikkarar' || u.type === 'lenka') {
        add(upperTorso, this.meshes.pauldron, goldMat, -0.188, 0.34, 0);
        add(upperTorso, this.meshes.pauldron, goldMat, 0.188, 0.34, 0);
      } else if (upgradeTier === 1) {
        add(upperTorso, this.meshes.pauldron, steelMat, -0.185, 0.34, 0);
        add(upperTorso, this.meshes.pauldron, steelMat, 0.185, 0.34, 0);
      }
      if (u.type === 'velaikkarar' || u.type === 'mavala' || u.type === 'lenka' || u.type === 'healer') {
        rig.cape = add(upperTorso, this.meshes.capeFlow, teamDoubleMat, 0, 0.16, -0.12);
      }
    }

    // Sculpted Anatomical Head + Facial Features + Headgear / Braided Juda Hair Bun!
    const headBaseY = 0.50;
    add(upperTorso, this.meshes.headSculpt, skinMat, 0, headBaseY, 0);
    // Subtle dark brows
    add(upperTorso, new THREE.BoxGeometry(0.064, 0.011, 0.02), darkMat, 0, headBaseY + 0.016, 0.072);
    if (isFemaleKisan) {
      // Female Kisan: glossy dark hair crown, traditional Indian braided juda bun + white jasmine gajra garland + crimson bindi!
      const hairCap = add(upperTorso, new THREE.SphereGeometry(0.095, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), darkMat, 0, headBaseY + 0.012, -0.01);
      void hairCap;
      add(upperTorso, new THREE.SphereGeometry(0.062, 10, 8), darkMat, 0, headBaseY - 0.012, -0.095);
      add(upperTorso, new THREE.TorusGeometry(0.056, 0.014, 6, 12), linenMat, 0, headBaseY - 0.012, -0.088);
      // Traditional tiny vermilion forehead bindi
      add(upperTorso, new THREE.SphereGeometry(0.012, 6, 5), new THREE.MeshBasicMaterial({ color: '#d92b2b' }), 0, headBaseY + 0.028, 0.084);
    } else {
      const beard = add(upperTorso, new THREE.SphereGeometry(0.056, 8, 6), darkMat, 0, headBaseY - 0.044, 0.036);
      beard.scale.set(1.05, 0.72, 0.85);
      if (def.canGather || upgradeTier === 0 || u.type === 'healer') {
        add(upperTorso, this.meshes.pagriTurban, teamMat, 0, headBaseY + 0.008, 0);
        if (!def.canGather) {
          add(upperTorso, this.meshes.kalgiPlume, goldMat, 0, headBaseY + 0.145, 0.07);
        }
      } else {
        add(upperTorso, this.meshes.khulaKhudHelm, upgradeTier === 2 ? goldMat : steelMat, 0, headBaseY + 0.01, 0);
        add(upperTorso, this.meshes.kalgiPlume, teamMat, 0, headBaseY + 0.16, 0.05);
      }
    }

    // === 2-SEGMENT ARTICULATED RIGHT ARM + BESPOKE WEAPONS / 6 VILLAGER TOOLS ===
    const armR = new THREE.Group();
    armR.position.set(0.192, 0.34, 0.01);
    add(armR, this.meshes.upperArm, def.canGather ? linenMat : teamMat, 0, 0, 0);
    const elbR = new THREE.Group();
    elbR.position.set(0, -0.18, 0);
    add(elbR, this.meshes.forearmHand, skinMat, 0, 0, 0);
    armR.add(elbR);
    upperTorso.add(armR);
    rig.armR = armR;
    rig.elbowR = elbR;

    // === 2-SEGMENT ARTICULATED LEFT ARM + CONVEX DHAL SHIELD / BOW / CANE BASKET ===
    const armL = new THREE.Group();
    armL.position.set(-0.192, 0.34, 0.01);
    add(armL, this.meshes.upperArm, def.canGather ? linenMat : teamMat, 0, 0, 0);
    const elbL = new THREE.Group();
    elbL.position.set(0, -0.18, 0);
    add(elbL, this.meshes.forearmHand, skinMat, 0, 0, 0);
    armL.add(elbL);
    upperTorso.add(armL);
    rig.armL = armL;
    rig.elbowL = elbL;

    if (def.canGather) {
      // Mount all 6 Bespoke Villager Tools on right/left hands for zero-rebuild instant switching!
      const toolAxe = new THREE.Group();
      toolAxe.position.set(0, -0.16, 0.05);
      const axH = add(toolAxe, this.meshes.toolHandleLong, woodMat, 0, 0, 0.24);
      axH.rotation.x = Math.PI * 0.5;
      const axB = add(toolAxe, this.meshes.axeBlade, steelMat, 0, 0.04, 0.50);
      axB.rotation.z = Math.PI * 0.5;
      axB.rotation.y = Math.PI * 0.5;
      elbR.add(toolAxe);

      const toolPick = new THREE.Group();
      toolPick.position.set(0, -0.16, 0.05);
      const pkH = add(toolPick, this.meshes.toolHandleLong, woodMat, 0, 0, 0.24);
      pkH.rotation.x = Math.PI * 0.5;
      const pkB = add(toolPick, this.meshes.pickaxeHead, steelMat, 0, 0.02, 0.52);
      pkB.rotation.x = Math.PI * 0.5;
      elbR.add(toolPick);

      const toolHoe = new THREE.Group();
      toolHoe.position.set(0, -0.16, 0.05);
      const hoH = add(toolHoe, this.meshes.toolHandleLong, woodMat, 0, 0, 0.24);
      hoH.rotation.x = Math.PI * 0.5;
      add(toolHoe, this.meshes.hoeBlade, steelMat, 0, -0.02, 0.52);
      elbR.add(toolHoe);

      const toolMallet = new THREE.Group();
      toolMallet.position.set(0, -0.16, 0.04);
      const maH = add(toolMallet, this.meshes.toolHandleShort, woodMat, 0, 0, 0.14);
      maH.rotation.x = Math.PI * 0.5;
      add(toolMallet, this.meshes.malletHead, woodMat, 0, 0, 0.30);
      elbR.add(toolMallet);

      const toolKnife = new THREE.Group();
      toolKnife.position.set(0, -0.16, 0.04);
      const knB = add(toolKnife, this.meshes.knifeBlade, steelMat, 0, 0, 0.05);
      knB.rotation.x = Math.PI * 0.45;
      elbR.add(toolKnife);

      // Left-hand Woven Cane Harvesting Basket filled with sunlit mangoes & pomegranates!
      const toolBasket = new THREE.Group();
      toolBasket.position.set(0.06, -0.16, 0.14);
      add(toolBasket, this.meshes.caneBasket, caneMat, 0, -0.06, 0);
      add(toolBasket, new THREE.SphereGeometry(0.045, 7, 5), this.getMat('u_mango', { color: '#f5a623', roughness: 0.4 }), -0.04, 0.07, 0.02);
      add(toolBasket, new THREE.SphereGeometry(0.045, 7, 5), this.getMat('u_pom', { color: '#d43632', roughness: 0.4 }), 0.04, 0.07, -0.02);
      add(toolBasket, new THREE.SphereGeometry(0.042, 7, 5), this.getMat('u_mango', { color: '#f5a623', roughness: 0.4 }), 0.0, 0.08, 0.05);
      elbL.add(toolBasket);

      // Bamboo Riverbank Fishing Spear with double steel prong for Shore Fish gathering!
      const toolSpear = new THREE.Group();
      toolSpear.position.set(0, -0.16, 0.05);
      const spShaft = add(toolSpear, this.meshes.bhalaShaft, woodMat, 0, 0, 0.36);
      spShaft.rotation.x = Math.PI * 0.52;
      const prongL = add(toolSpear, new THREE.ConeGeometry(0.014, 0.16, 5), steelMat, -0.024, -0.02, 1.06);
      prongL.rotation.x = Math.PI * 0.52;
      const prongR = add(toolSpear, new THREE.ConeGeometry(0.014, 0.16, 5), steelMat, 0.024, -0.02, 1.06);
      prongR.rotation.x = Math.PI * 0.52;
      elbR.add(toolSpear);

      toolAxe.visible = false;
      toolPick.visible = false;
      toolHoe.visible = false;
      toolKnife.visible = false;
      toolBasket.visible = false;
      toolSpear.visible = false;
      toolMallet.visible = false; // Idle villagers relax empty-handed until working!
      rig.tools = {
        axe: toolAxe,
        pick: toolPick,
        hoe: toolHoe,
        mallet: toolMallet,
        knife: toolKnife,
        basket: toolBasket,
        spear: toolSpear,
      };
    } else if (def.isGunpowder) {
      // Mughal Toradar Matchlock Musket!
      add(elbR, this.meshes.musketStock, woodMat, 0, -0.14, 0.16);
      add(elbR, this.meshes.musketBarrel, darkMat, 0, -0.14, 0.16);
      add(elbR, new THREE.TorusGeometry(0.02, 0.006, 5, 8), goldMat, 0, -0.12, 0.44);
    } else if (u.type === 'chakram') {
      add(elbR, this.meshes.chakramRing, steelMat, 0, -0.18, 0.14);
    } else if (def.range > 2) {
      // Double-Recurve Indian Composite Bow held in left hand!
      add(elbL, this.meshes.recurveBow, woodMat, 0, -0.16, 0.10);
      add(elbL, this.meshes.bowString, linenMat, 0, -0.16, 0.10);
      // Bamboo quiver of feathered arrows across back!
      const quiv = add(upperTorso, new THREE.CylinderGeometry(0.045, 0.036, 0.38, 7), leatherMat, -0.08, 0.22, -0.14);
      quiv.rotation.z = -0.35;
    } else if (u.type === 'bhala') {
      // Long Leaf-Tipped Bhala Pike with crimson tassel!
      const sp = add(elbR, this.meshes.bhalaShaft, woodMat, 0, -0.14, 0.35);
      sp.rotation.x = Math.PI * 0.46;
      const tip = add(elbR, this.meshes.bhalaHead, steelMat, 0, -0.06, 1.02);
      tip.rotation.x = Math.PI * 0.46;
      add(elbR, new THREE.SphereGeometry(0.036, 7, 5), teamMat, 0, -0.07, 0.96);
      const sh = add(elbL, this.meshes.dhalShield, bronzeMat, -0.04, -0.10, 0.08);
      sh.scale.setScalar(0.82);
    } else if (u.type === 'healer') {
      // Royal Vaidya Healer holding sacred golden lotus staff!
      const st = add(elbR, new THREE.CylinderGeometry(0.018, 0.022, 1.12, 7), woodMat, 0, 0.12, 0.14);
      st.rotation.x = 0.18;
      add(elbR, new THREE.OctahedronGeometry(0.07, 1), goldMat, 0, 0.68, 0.24);
    } else {
      // Curved Indian Talwar Saber + Embossed Convex Brass-Bossed Dhal Shield!
      const sw = new THREE.Group();
      sw.position.set(0, -0.16, 0.06);
      sw.rotation.x = Math.PI * 0.42;
      add(sw, this.meshes.talwarHilt, goldMat, 0, 0, 0);
      add(sw, this.meshes.talwarBlade, steelMat, 0, 0, 0);
      elbR.add(sw);

      const sh = add(elbL, this.meshes.dhalShield, upgradeTier >= 1 ? bronzeMat : teamMat, -0.05, -0.12, 0.08);
      // 4 Traditional Raised Golden Dhal Bosses!
      for (const [bx, by] of [[-0.055, 0.055], [0.055, 0.055], [-0.055, -0.055], [0.055, -0.055]]) {
        add(sh, new THREE.SphereGeometry(0.022, 6, 4), goldMat, bx, by, 0.08);
      }
    }

    // === AUTHENTIC CARRIED RESOURCE BUNDLES (ZERO COLORED CUBES!) ===
    if (carryTag) {
      if (carryTag === 'wood') {
        // 3 Bound Teak Timber Logs carried across shoulder!
        const logs = new THREE.Group();
        logs.position.set(0.14, 0.38, 0.02);
        logs.rotation.x = Math.PI * 0.48;
        logs.rotation.z = 0.22;
        add(logs, this.meshes.carryLogBundle, woodMat, 0, 0, 0);
        add(logs, this.meshes.carryLogBundle, woodMat, 0.08, 0, -0.04);
        add(logs, this.meshes.carryLogBundle, woodMat, 0.04, 0, 0.06);
        upperTorso.add(logs);
      } else if (carryTag === 'gold' || carryTag === 'stone') {
        // Overflowing Woven Ore Basket carried in front with gleaming gold nuggets or chiseled stone!
        const oreG = new THREE.Group();
        oreG.position.set(0, 0.16, 0.24);
        add(oreG, this.meshes.caneBasket, caneMat, 0, -0.06, 0);
        const nuggetMat = carryTag === 'gold'
          ? goldMat
          : this.getMat('carry_stone_chunk', { color: '#d6d2c8', roughness: 0.78, flatShading: true });
        for (const [nx, ny, nz] of [[-0.05, 0.09, 0.02], [0.05, 0.09, -0.02], [0, 0.12, 0.03], [0, 0.08, -0.05]]) {
          add(oreG, new THREE.DodecahedronGeometry(0.052, 0), nuggetMat, nx, ny, nz);
        }
        upperTorso.add(oreG);
      } else if (carryTag === 'relic') {
        const rel = add(upperTorso, new THREE.OctahedronGeometry(0.16, 1), goldMat, 0, 0.22, 0.26);
        rel.scale.set(0.85, 1.35, 0.85);
      } else {
        // Tied Woven Jute Anna Grain / Food Sack!
        add(upperTorso, this.meshes.carrySack, caneMat, 0, 0.08, 0.22);
      }
    }

    return rig;
  }

  dispose(): void {
    this.rigs.clear();
    for (const batch of this.batches.values()) {
      for (const m of batch.meshes) {
        this.group.remove(m);
        m.dispose();
      }
    }
    this.batches.clear();
    for (const tmpl of this.rigTemplates.values()) {
      for (const p of tmpl.parts) p.geometry.dispose();
    }
    this.rigTemplates.clear();
    this.boneAtlas.dispose();
    this.skinnedPbrMat.dispose();
    this.skinnedDepthMat.dispose();
    for (const m of this.instTexMats.values()) m.dispose();
    this.instTexMats.clear();
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
    this.meshes.dispose();
    this.group.remove(this.ringPool);
    this.ringPool.dispose();
    this.group.remove(this.auraPool);
    this.auraPool.dispose();
    this.ringGeom.dispose();
    this.auraGeom.dispose();
    this.ringMat.dispose();
    this.auraMat.dispose();
  }
}
