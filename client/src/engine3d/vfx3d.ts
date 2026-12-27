import * as THREE from 'three';
import { UNITS, type MapGrid, type ProjectileState, type TerrainType, type UnitTypeId, type VisualEffect } from '@samrajya/shared';
import { WATER_Y } from './camera3d';
import type { PbrTextureLibrary } from './pbrTextures';
import type { Terrain3D } from './terrain3d';

interface Particle3D {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  growRate: number;
  baseAlpha: number;
  age: number;
  life: number;
  kind: 'dust' | 'smoke' | 'spark' | 'droplet' | 'fire' | 'blood';
}

interface PooledFlashLight {
  light: THREE.PointLight;
  age: number;
  life: number;
  baseIntensity: number;
  active: boolean;
}

interface SlashArc3D {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  startRoll: number;
  spinDir: number;
}

interface Bird3D {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  x: number;
  z: number;
  vx: number;
  vz: number;
  alt: number;
  phase: number;
}

interface DeathCorpse3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  bloodPool?: THREE.Mesh;
  weaponDrop?: THREE.Object3D;
  isShip: boolean;
  isLarge: boolean;
  fallDir: number;
  mats: THREE.Material[];
}

/**
 * High-Performance Pooled 3D VFX, Projectiles, Articulated Death Animations & Tasteful Blood Engine!
 * - ZERO dynamic PointLight add/remove (2 permanently mounted pooled lights -> ZERO WebGL shader recompilation stalls!)
 * - Cached shared geometries & materials for projectiles, craters, rings, and articulated death figures
 * - Real articulated 3D falling death animation (humanoid torso/limbs/head/turban/shield, cavalry mounts,
 *   elephants, sinking ships) + tasteful subtle crimson battle blood droplets & ground decals!
 */
export class Vfx3DManager {
  readonly group = new THREE.Group();
  private particles: Particle3D[] = [];
  private flashPool: PooledFlashLight[] = [];
  private slashArcs: SlashArc3D[] = [];
  private birds: Bird3D[] = [];
  private birdsReady = false;

  private projPool = new Map<number, THREE.Mesh>();
  private projMats = new Map<string, THREE.MeshBasicMaterial>();
  private fxPool = new Map<number, THREE.Object3D>();
  private deathCorpses = new Map<number, DeathCorpse3D>();

  // Shared geometries (allocated ONCE, never leaked during skirmishes!)
  private arrowGeom: THREE.CylinderGeometry;
  private ballGeom: THREE.SphereGeometry;
  private ringGeom: THREE.RingGeometry;
  private sphereFxGeom: THREE.SphereGeometry;
  private craterGeom: THREE.CircleGeometry;
  private bloodPoolGeom: THREE.CircleGeometry;
  private slashArcGeom: THREE.BufferGeometry;

  // Shared articulated corpse limb geometries (reused across all deaths -> 0 GPU allocs!)
  private corpseTorsoGeom: THREE.CylinderGeometry;
  private corpseHeadGeom: THREE.SphereGeometry;
  private corpseTurbanGeom: THREE.SphereGeometry;
  private corpseLimbGeom: THREE.CylinderGeometry;
  private corpseShieldGeom: THREE.CylinderGeometry;
  private corpseSwordGeom: THREE.BoxGeometry;
  private corpseHorseGeom: THREE.CapsuleGeometry;
  private corpseElephantGeom: THREE.SphereGeometry;
  private corpseShipGeom: THREE.BoxGeometry;

  constructor(private readonly pbr: PbrTextureLibrary) {
    this.arrowGeom = new THREE.CylinderGeometry(0.018, 0.022, 0.56, 5);
    this.arrowGeom.rotateX(Math.PI * 0.5);
    this.ballGeom = new THREE.SphereGeometry(0.11, 8, 6);
    this.ringGeom = new THREE.RingGeometry(0.75, 1.0, 24);
    this.ringGeom.rotateX(-Math.PI * 0.5);
    this.sphereFxGeom = new THREE.SphereGeometry(0.45, 9, 7);
    this.craterGeom = new THREE.CircleGeometry(0.65, 14);
    this.craterGeom.rotateX(-Math.PI * 0.5);
    this.bloodPoolGeom = new THREE.CircleGeometry(0.36, 12);
    this.bloodPoolGeom.rotateX(-Math.PI * 0.5);

    // Pre-allocate articulated corpse limb geometries
    this.corpseTorsoGeom = new THREE.CylinderGeometry(0.12, 0.10, 0.34, 8);
    this.corpseHeadGeom = new THREE.SphereGeometry(0.088, 8, 7);
    this.corpseTurbanGeom = new THREE.SphereGeometry(0.102, 8, 6);
    this.corpseLimbGeom = new THREE.CylinderGeometry(0.036, 0.028, 0.30, 6);
    this.corpseShieldGeom = new THREE.CylinderGeometry(0.14, 0.14, 0.03, 10);
    this.corpseSwordGeom = new THREE.BoxGeometry(0.03, 0.42, 0.025);
    this.corpseHorseGeom = new THREE.CapsuleGeometry(0.19, 0.48, 4, 8);
    this.corpseHorseGeom.rotateZ(Math.PI * 0.5);
    this.corpseElephantGeom = new THREE.SphereGeometry(0.44, 10, 8);
    this.corpseShipGeom = new THREE.BoxGeometry(0.42, 0.22, 1.15);

    // Pre-allocate 2 permanent PointLights (intensity = 0 when idle) so shader count NEVER changes!
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight('#ff9832', 0, 8.5, 1.5);
      light.position.set(0, -50, 0);
      this.group.add(light);
      this.flashPool.push({ light, age: 0, life: 0.25, baseIntensity: 0, active: false });
    }

    // Sweeping 140-degree curved ribbon geometry for gleaming kinetic 3D weapon slash trails!
    const segs = 12;
    const rIn = 0.28;
    const rOut = 0.68;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = -Math.PI * 0.38 + t * Math.PI * 0.78;
      const sx = Math.sin(ang);
      const sz = Math.cos(ang);
      pos.push(sx * rIn, 0, sz * rIn, sx * rOut, 0, sz * rOut);
      uv.push(t, 0, t, 1);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.slashArcGeom = new THREE.BufferGeometry();
    this.slashArcGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.slashArcGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.slashArcGeom.setIndex(idx);
  }

  private getProjectileMaterial(kind: ProjectileState['kind']): THREE.MeshBasicMaterial {
    let mat = this.projMats.get(kind);
    if (!mat) {
      const col =
        kind === 'baan_rocket' || kind === 'fire_stream'
          ? '#ff9830'
          : kind === 'cannonball'
            ? '#24211d'
            : kind === 'stone'
              ? '#9e9588'
              : kind === 'bullet'
                ? '#ffe878'
                : '#f2e0be';
      mat = new THREE.MeshBasicMaterial({ color: col });
      this.projMats.set(kind, mat);
    }
    return mat;
  }

  /** Spawn a gleaming 3D curved steel sword-arc slash ribbon angled cleanly to match comboIdx! */
  emitSlashArc(x: number, y: number, z: number, yaw: number, comboIdx: number, color = '#fff2c4'): void {
    if (this.slashArcs.length >= 16) {
      const old = this.slashArcs.shift()!;
      this.group.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.pbr.slashTrailTex,
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.slashArcGeom, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.z = comboIdx === 0 ? 0.85 : comboIdx === 1 ? 0.08 : -0.62;
    mesh.rotation.x = comboIdx === 0 ? 0.25 : 0.05;
    this.group.add(mesh);
    this.slashArcs.push({
      mesh,
      age: 0,
      life: 0.22,
      startRoll: mesh.rotation.y,
      spinDir: comboIdx === 1 ? -1 : 1,
    });
  }

  /** Tasteful, grounded dark-crimson battle blood droplets on weapon hits & fatal blows! */
  emitBloodBurst(x: number, y: number, z: number, count = 4, heavy = false): void {
    const n = Math.min(heavy ? 7 : 4, count);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (heavy ? 0.95 : 0.65) + Math.random() * (heavy ? 1.1 : 0.75);
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.16,
        y: y + (heavy ? 0.55 : 0.62) + Math.random() * 0.18,
        z: z + (Math.random() - 0.5) * 0.16,
        vx: Math.cos(ang) * spd,
        vy: (heavy ? 1.35 : 0.95) + Math.random() * 0.85,
        vz: Math.sin(ang) * spd,
        gravity: 6.4,
        scale: (heavy ? 0.16 : 0.12) + Math.random() * 0.07,
        growRate: -0.04,
        color: i % 2 === 0 ? '#8c1512' : '#b2221a',
        alpha: heavy ? 0.86 : 0.78,
        life: 0.34 + Math.random() * 0.18,
        kind: 'blood',
      });
    }
  }

  /** Tumbling green leaf cluster burst & ground dust puff when a chopped tree shudders or crashes! */
  emitLeafBurst(x: number, y: number, z: number, count = 6, isFall = false): void {
    const capped = Math.min(isFall ? 10 : 4, count);
    for (let i = 0; i < capped; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isFall ? 1.1 : 0.6) + Math.random() * 0.9;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * (isFall ? 0.95 : 0.4),
        y: y + (isFall ? 0.85 + Math.random() * 0.9 : 1.2 + Math.random() * 0.5),
        z: z + (Math.random() - 0.5) * (isFall ? 0.95 : 0.4),
        vx: Math.cos(ang) * spd,
        vy: (isFall ? 0.8 : 0.35) + Math.random() * 0.7,
        vz: Math.sin(ang) * spd,
        gravity: 2.2,
        scale: 0.19 + Math.random() * 0.12,
        growRate: 0.0,
        color: i % 3 === 0 ? '#8bc24a' : i % 3 === 1 ? '#5e9632' : '#c89c54',
        alpha: 0.85,
        life: 0.68 + Math.random() * 0.35,
        kind: 'dust',
      });
    }
  }

  /** Biome-aware subtle volumetric ground dust wisps OR sparkling water splashes in river fords! */
  emitMovementDust(
    x: number,
    y: number,
    z: number,
    scale: number,
    terrain: TerrainType,
    dirX: number,
    dirZ: number,
  ): void {
    if (terrain === 'shallow' || terrain === 'water') {
      const cnt = Math.min(3, Math.max(1, Math.round(2 * scale)));
      for (let i = 0; i < cnt; i++) {
        this.spawnParticle({
          x: x + (Math.random() - 0.5) * 0.2,
          y: Math.max(WATER_Y + 0.04, y + 0.04),
          z: z + (Math.random() - 0.5) * 0.2,
          vx: (Math.random() - 0.5) * 0.85 - dirX * 0.2,
          vy: 1.3 + Math.random() * 0.9,
          vz: (Math.random() - 0.5) * 0.85 - dirZ * 0.2,
          gravity: 5.5,
          scale: 0.17 * scale,
          growRate: 0.04,
          color: i % 2 === 0 ? '#eefcff' : '#9ee2f2',
          alpha: 0.68,
          life: 0.34 + Math.random() * 0.14,
          kind: 'droplet',
        });
      }
      return;
    }

    const col =
      terrain === 'desert' || terrain === 'sandstone'
        ? '#c6ab7a'
        : terrain === 'forest'
          ? '#75644a'
          : '#9e8e68';
    const alpha = terrain === 'desert' || terrain === 'sandstone' ? 0.24 : 0.18;

    this.spawnParticle({
      x: x - dirX * 0.2 + (Math.random() - 0.5) * 0.2,
      y: y + 0.08 + Math.random() * 0.06,
      z: z - dirZ * 0.2 + (Math.random() - 0.5) * 0.2,
      vx: -dirX * 0.32 + (Math.random() - 0.5) * 0.22 + 0.1,
      vy: 0.26 + Math.random() * 0.2,
      vz: -dirZ * 0.32 + (Math.random() - 0.5) * 0.22,
      gravity: 0.1,
      scale: (0.4 + Math.random() * 0.2) * scale,
      growRate: 0.65,
      color: col,
      alpha,
      life: 0.6 + Math.random() * 0.25,
      kind: 'dust',
    });
  }

  emitGunpowderSmoke(x: number, y: number, z: number, heavy = false): void {
    const cnt = heavy ? 4 : 2;
    for (let i = 0; i < cnt; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.28,
        y: y + 0.52,
        z: z + (Math.random() - 0.5) * 0.28,
        vx: (Math.random() - 0.5) * (heavy ? 0.85 : 0.38) + 0.28,
        vy: 0.6 + Math.random() * 0.55,
        vz: (Math.random() - 0.5) * (heavy ? 0.85 : 0.38),
        gravity: -0.14,
        scale: (heavy ? 0.78 : 0.46) + Math.random() * 0.22,
        growRate: 0.85,
        color: i % 2 === 0 ? '#ded8ce' : '#969088',
        alpha: heavy ? 0.45 : 0.32,
        life: heavy ? 1.2 : 0.7,
        kind: 'smoke',
      });
    }
    if (heavy) {
      this.triggerFlashLight(x, y + 0.85, z, '#ff9832', 4.2, 0.24);
    }
  }

  emitCombatSparks(x: number, y: number, z: number, count = 4, color = '#ffe588'): void {
    const n = Math.min(6, count);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.95 + Math.random() * 1.6;
      this.spawnParticle({
        x,
        y: y + 0.55,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.3 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        gravity: 6.2,
        scale: 0.16 + Math.random() * 0.08,
        growRate: -0.1,
        color: i % 2 === 0 ? '#fff6c4' : color,
        alpha: 0.88,
        life: 0.28 + Math.random() * 0.16,
        kind: 'spark',
      });
    }
  }

  /** Reuse one of the 2 pre-mounted PointLights -> ZERO shader recompilation lag spikes! */
  private triggerFlashLight(x: number, y: number, z: number, color: string, intensity: number, life: number): void {
    const slot = this.flashPool.find((f) => !f.active) ?? this.flashPool[0];
    slot.light.color.set(color);
    slot.light.position.set(x, y, z);
    slot.light.intensity = intensity;
    slot.baseIntensity = intensity;
    slot.age = 0;
    slot.life = life;
    slot.active = true;
  }

  private spawnParticle(cfg: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    gravity: number;
    scale: number;
    growRate: number;
    color: string;
    alpha: number;
    life: number;
    kind: Particle3D['kind'];
  }): void {
    if (this.particles.length >= 150) {
      const oldest = this.particles.shift()!;
      this.group.remove(oldest.sprite);
      (oldest.sprite.material as THREE.SpriteMaterial).dispose();
    }
    const mat = new THREE.SpriteMaterial({
      map: this.pbr.softParticleTex,
      color: cfg.color,
      transparent: true,
      opacity: cfg.alpha,
      depthWrite: false,
      blending: cfg.kind === 'spark' || cfg.kind === 'fire' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(cfg.x, cfg.y, cfg.z);
    sprite.scale.setScalar(cfg.scale);
    this.group.add(sprite);
    this.particles.push({
      sprite,
      vx: cfg.vx,
      vy: cfg.vy,
      vz: cfg.vz,
      gravity: cfg.gravity,
      baseScale: cfg.scale,
      growRate: cfg.growRate,
      baseAlpha: cfg.alpha,
      age: 0,
      life: cfg.life,
      kind: cfg.kind,
    });
  }

  /**
   * Build an articulated 3D dying warrior, cavalry mount, war elephant, or sinking ship
   * (ZERO falling cylinders!) + subtle dark-crimson ground bloodstain decal!
   */
  private buildFallenUnit3D(fx: VisualEffect): DeathCorpse3D {
    const parts = (fx.label ?? '').split('|');
    const uType = parts[0] as UnitTypeId;
    const facing = Number(parts[1]) || 0;
    const uDef = UNITS[uType];
    const isShip = uDef?.domain === 'water';
    const isElephant = uDef?.branch === 'gajabala';
    const isCavalry = uDef?.branch === 'ashvarohi' || uType === 'zamburak';
    const isSiege = uDef?.branch === 'yantra';

    const root = new THREE.Group();
    root.rotation.y = Math.atan2(Math.cos(facing), Math.sin(facing));
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const mats: THREE.Material[] = [];
    const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ ...params, transparent: true, opacity: 1 });
      mats.push(m);
      return m;
    };

    const teamMat = makeMat({ color: fx.color || '#c85a24', roughness: 0.72 });
    const skinMat = makeMat({ color: '#b98258', roughness: 0.76 });
    const clothMat = makeMat({ color: '#e6dcc8', roughness: 0.85 });
    const steelMat = makeMat({ color: '#aeb8c2', metalness: 0.72, roughness: 0.34 });
    const brassMat = makeMat({ color: '#a8843e', metalness: 0.65, roughness: 0.36 });

    let weaponDrop: THREE.Object3D | undefined;
    let bloodPool: THREE.Mesh | undefined;

    if (isShip) {
      const hullMat = makeMat({ color: '#6b4426', roughness: 0.84 });
      const hull = new THREE.Mesh(this.corpseShipGeom, hullMat);
      hull.position.y = 0.08;
      bodyPivot.add(hull);
      const sail = new THREE.Mesh(this.corpseSwordGeom, clothMat);
      sail.scale.set(5, 2.2, 4);
      sail.position.set(0, 0.35, 0);
      sail.rotation.z = 0.4;
      bodyPivot.add(sail);
    } else if (isElephant) {
      const hideMat = makeMat({ color: '#6d6966', roughness: 0.88 });
      const body = new THREE.Mesh(this.corpseElephantGeom, hideMat);
      body.scale.set(0.95, 1.05, 1.38);
      body.position.y = 0.65;
      bodyPivot.add(body);
      const howdah = new THREE.Mesh(this.corpseTorsoGeom, teamMat);
      howdah.scale.set(2.2, 1.1, 2.2);
      howdah.position.y = 1.05;
      bodyPivot.add(howdah);
      const head = new THREE.Mesh(this.corpseHeadGeom, hideMat);
      head.scale.setScalar(2.6);
      head.position.set(0, 0.78, 0.62);
      bodyPivot.add(head);
    } else if (isSiege) {
      const woodMat = makeMat({ color: '#6e4928', roughness: 0.88 });
      const frame = new THREE.Mesh(this.corpseShipGeom, woodMat);
      frame.scale.set(1.2, 0.9, 0.75);
      frame.position.y = 0.24;
      bodyPivot.add(frame);
    } else {
      // Sculpted articulated humanoid body (torso, head, turban/helmet, 2 arms, 2 legs!)
      const torso = new THREE.Mesh(this.corpseTorsoGeom, teamMat);
      torso.position.y = 0.44;
      bodyPivot.add(torso);

      const head = new THREE.Mesh(this.corpseHeadGeom, skinMat);
      head.position.y = 0.70;
      bodyPivot.add(head);

      const helm = new THREE.Mesh(this.corpseTurbanGeom, uDef?.branch === 'padati' || isCavalry ? steelMat : teamMat);
      helm.scale.set(1.05, 0.75, 1.05);
      helm.position.y = 0.74;
      bodyPivot.add(helm);

      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(this.corpseLimbGeom, clothMat);
        leg.position.set(side * 0.068, 0.16, side * 0.02);
        leg.rotation.z = side * 0.16;
        bodyPivot.add(leg);

        const arm = new THREE.Mesh(this.corpseLimbGeom, skinMat);
        arm.scale.set(0.82, 0.86, 0.82);
        arm.position.set(side * 0.155, 0.46, 0.04);
        arm.rotation.z = side * 0.58;
        arm.rotation.x = -0.35;
        bodyPivot.add(arm);
      }

      if (isCavalry) {
        const horseMat = makeMat({ color: '#6f4a2e', roughness: 0.78 });
        const horse = new THREE.Mesh(this.corpseHorseGeom, horseMat);
        horse.position.set(-0.28, 0.22, -0.18);
        horse.rotation.y = 0.45;
        bodyPivot.add(horse);
      }

      if (!uDef?.canGather) {
        const dropGroup = new THREE.Group();
        const shield = new THREE.Mesh(this.corpseShieldGeom, brassMat);
        shield.position.set(0.28, 0.03, 0.18);
        dropGroup.add(shield);
        const blade = new THREE.Mesh(this.corpseSwordGeom, steelMat);
        blade.rotation.z = Math.PI * 0.5;
        blade.rotation.y = 0.7;
        blade.position.set(-0.26, 0.03, 0.25);
        dropGroup.add(blade);
        root.add(dropGroup);
        weaponDrop = dropGroup;
      }
    }

    // Subtle dark-crimson ground bloodstain decal beneath fallen living warriors/mounts (never ships/siege!)
    if (!isShip && !isSiege) {
      const bMat = new THREE.MeshBasicMaterial({
        color: '#6b100d',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      mats.push(bMat);
      bloodPool = new THREE.Mesh(this.bloodPoolGeom, bMat);
      bloodPool.position.set(0.05, 0.025, -0.12);
      bloodPool.scale.setScalar(isElephant ? 2.1 : isCavalry ? 1.35 : 0.92);
      root.add(bloodPool);
    }

    return {
      root,
      bodyPivot,
      bloodPool,
      weaponDrop,
      isShip,
      isLarge: isElephant || isCavalry,
      fallDir: (fx.id & 1) === 0 ? 1 : -1,
      mats,
    };
  }

  syncProjectilesAndEffects(
    projectiles: ProjectileState[],
    effects: VisualEffect[],
    terrain3d: Terrain3D,
    map: MapGrid,
    simTime: number,
    dtSec: number,
  ): void {
    // 1. Update live volumetric 3D particles!
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dtSec;
      if (p.age >= p.life) {
        this.group.remove(p.sprite);
        (p.sprite.material as THREE.SpriteMaterial).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.vy -= p.gravity * dtSec;
      p.sprite.position.x += p.vx * dtSec;
      p.sprite.position.y = Math.max(WATER_Y + 0.02, p.sprite.position.y + p.vy * dtSec);
      p.sprite.position.z += p.vz * dtSec;
      const sc = Math.max(0.04, p.baseScale + p.growRate * p.age);
      p.sprite.scale.setScalar(sc);
      const env = (t < 0.14 ? t / 0.14 : 1) * (1 - t) * (1 - t);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.baseAlpha * env;
    }

    // 2. Update 2 permanently mounted pooled PointLight battle flashes (ZERO scene graph churn!)
    for (let i = 0; i < this.flashPool.length; i++) {
      const f = this.flashPool[i];
      if (!f.active) continue;
      f.age += dtSec;
      if (f.age >= f.life) {
        f.active = false;
        f.light.intensity = 0;
        f.light.position.y = -50;
      } else {
        f.light.intensity = f.baseIntensity * (1 - f.age / f.life);
      }
    }

    // 2b. Update kinetic 3D curved steel sword-arc slash ribbons!
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const s = this.slashArcs[i];
      s.age += dtSec;
      if (s.age >= s.life) {
        this.group.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.slashArcs.splice(i, 1);
        continue;
      }
      const t = s.age / s.life;
      s.mesh.rotation.y = s.startRoll + s.spinDir * t * 0.95;
      s.mesh.scale.setScalar(0.85 + t * 0.42);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (1 - t) * 0.9;
    }

    // 3. Sync 3D Parabolic Projectiles (zero material allocation per arrow!)
    const aliveP = new Set<number>();
    for (const pr of projectiles) {
      aliveP.add(pr.id);
      let m = this.projPool.get(pr.id);
      if (!m) {
        const isBall = pr.kind === 'cannonball' || pr.kind === 'stone';
        m = new THREE.Mesh(
          isBall ? this.ballGeom : this.arrowGeom,
          this.getProjectileMaterial(pr.kind),
        );
        this.projPool.set(pr.id, m);
        this.group.add(m);
      }
      const arcH = pr.kind === 'stone' ? 3.8 : pr.kind === 'baan_rocket' ? 2.1 : pr.kind === 'arrow' ? 1.5 : 0.45;
      const baseH = terrain3d.sampleHeight(pr.x, pr.y);
      const py = baseH + 0.65 + Math.sin(pr.progress * Math.PI) * arcH;
      m.position.set(pr.x, py, pr.y);
      const prevT = Math.max(0, pr.progress - 0.05);
      const px0 = pr.startX + (pr.targetX - pr.startX) * prevT;
      const pz0 = pr.startY + (pr.targetY - pr.startY) * prevT;
      const py0 = baseH + 0.65 + Math.sin(prevT * Math.PI) * arcH;
      m.lookAt(pr.x + (pr.x - px0), py + (py - py0), pr.y + (pr.y - pz0));

      if (pr.kind === 'baan_rocket' && Math.random() < 0.45) {
        this.spawnParticle({
          x: pr.x,
          y: py,
          z: pr.y,
          vx: (Math.random() - 0.5) * 0.25,
          vy: 0.2,
          vz: (Math.random() - 0.5) * 0.25,
          gravity: 0.4,
          scale: 0.26,
          growRate: 0.28,
          color: '#ff902a',
          alpha: 0.8,
          life: 0.24,
          kind: 'fire',
        });
      }
    }
    for (const [id, m] of this.projPool) {
      if (!aliveP.has(id)) {
        this.group.remove(m);
        this.projPool.delete(id);
      }
    }

    // 4. Sync 3D World Visual Effects (Shockwaves, Craters, Conversion Halos & Articulated Falling Deaths!)
    const aliveFx = new Set<number>();
    for (const fx of effects) {
      const age = simTime - fx.createdAt;
      if (age < 0 || age > fx.duration) continue;
      if (
        fx.kind === 'resource_dropoff' ||
        fx.kind === 'chauth_gold' ||
        fx.kind === 'blood_splat' ||
        fx.kind === 'slash'
      ) {
        continue;
      }
      aliveFx.add(fx.id);
      const t = age / fx.duration;
      const h = terrain3d.sampleHeight(fx.x, fx.y);

      if (fx.kind === 'unit_death') {
        let corpse = this.deathCorpses.get(fx.id);
        if (!corpse) {
          corpse = this.buildFallenUnit3D(fx);
          corpse.root.position.set(fx.x, corpse.isShip ? WATER_Y : h + 0.02, fx.y);
          this.deathCorpses.set(fx.id, corpse);
          this.group.add(corpse.root);
        }
        if (corpse.isShip) {
          // Graceful listing and sinking into the river!
          const sinkT = Math.min(1, age / Math.max(1.2, fx.duration));
          corpse.bodyPivot.rotation.z = sinkT * 0.65 * corpse.fallDir;
          corpse.bodyPivot.rotation.x = sinkT * 0.45;
          corpse.bodyPivot.position.y = -sinkT * 0.85;
          const a = Math.max(0, 1 - sinkT * 1.05);
          for (const m of corpse.mats) (m as THREE.MeshStandardMaterial).opacity = a;
        } else {
          // Real 0.62s staggered knee-buckle -> collapse onto turf animation!
          const fallT = Math.min(1, age / 0.62);
          // Ease-in quadratic gravity collapse with subtle impact settle
          const fallEase = fallT < 0.85 ? Math.pow(fallT / 0.85, 2.0) : 1.0 - Math.sin(((fallT - 0.85) / 0.15) * Math.PI) * 0.04;
          corpse.bodyPivot.rotation.x = -fallEase * (Math.PI * 0.48);
          corpse.bodyPivot.rotation.z = fallEase * 0.24 * corpse.fallDir;
          corpse.bodyPivot.position.y = (1 - fallEase) * 0.04 + 0.06;
          corpse.bodyPivot.position.z = -fallEase * 0.18;

          if (corpse.weaponDrop) {
            corpse.weaponDrop.visible = fallT > 0.35;
          }

          const hold = Math.max(1.5, fx.duration - 3.2);
          const fadeAlpha = age <= hold ? 1 : Math.max(0, 1 - (age - hold) / 3.2);
          for (const m of corpse.mats) {
            if (corpse.bloodPool && m === corpse.bloodPool.material) {
              // Bloodstain gently spreads onto grass right as the body hits the ground!
              const spread = Math.max(0, Math.min(1, (age - 0.22) / 0.65));
              (m as THREE.MeshBasicMaterial).opacity = spread * 0.54 * fadeAlpha;
              corpse.bloodPool.scale.setScalar((corpse.isLarge ? 1.55 : 0.88) * (0.45 + spread * 0.55));
            } else {
              (m as THREE.MeshStandardMaterial).opacity = fadeAlpha;
            }
          }
        }
        continue;
      }

      let obj = this.fxPool.get(fx.id);
      if (!obj) {
        if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
          obj = new THREE.Mesh(
            this.sphereFxGeom,
            new THREE.MeshBasicMaterial({ color: '#ffae38', transparent: true, opacity: 0.9 }),
          );
        } else if (fx.kind === 'crater') {
          obj = new THREE.Mesh(
            this.craterGeom,
            new THREE.MeshBasicMaterial({ color: '#1a140e', transparent: true, opacity: 0.55, depthWrite: false }),
          );
          obj.scale.setScalar(fx.radius);
        } else if (fx.kind === 'convert_beam') {
          obj = new THREE.Mesh(
            this.ringGeom,
            new THREE.MeshBasicMaterial({ color: '#ffe570', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
          );
        } else {
          obj = new THREE.Mesh(
            this.ringGeom,
            new THREE.MeshBasicMaterial({ color: fx.color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
          );
        }
        obj.position.set(fx.x, h + 0.08, fx.y);
        this.fxPool.set(fx.id, obj);
        this.group.add(obj);
      }

      if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
        obj.scale.setScalar(0.5 + t * fx.radius * 1.5);
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      } else if (fx.kind === 'crater') {
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
      } else if (fx.kind === 'convert_beam') {
        obj.position.y = h + 0.18 + t * 1.25;
        obj.scale.setScalar(0.65 + Math.sin(t * Math.PI) * 0.35);
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.92;
      } else {
        obj.scale.setScalar(Math.max(0.3, fx.radius * (0.35 + t * 0.9)));
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      }
    }

    // Properly dispose expired FX & Death Corpses (ZERO WebGL buffer/material leaks!)
    for (const [id, obj] of this.fxPool) {
      if (!aliveFx.has(id)) {
        this.group.remove(obj);
        if (obj instanceof THREE.Mesh) (obj.material as THREE.Material).dispose();
        this.fxPool.delete(id);
      }
    }
    for (const [id, corpse] of this.deathCorpses) {
      if (!aliveFx.has(id)) {
        this.group.remove(corpse.root);
        for (const m of corpse.mats) m.dispose();
        this.deathCorpses.delete(id);
      }
    }

    // 5. High-Soaring Ambient 3D Indian Kites/Eagles casting moving shadows!
    if (!this.birdsReady) {
      this.birdsReady = true;
      const bMat = new THREE.MeshStandardMaterial({ color: '#382a1e', roughness: 0.8 });
      for (let i = 0; i < 4; i++) {
        const bg = new THREE.Group();
        const wL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.03, 0.16), bMat);
        wL.position.x = -0.22;
        wL.castShadow = true;
        const wR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.03, 0.16), bMat);
        wR.position.x = 0.22;
        wR.castShadow = true;
        bg.add(wL, wR);
        this.group.add(bg);
        this.birds.push({
          group: bg,
          wingL: wL,
          wingR: wR,
          x: Math.random() * map.width,
          z: Math.random() * map.height,
          vx: 1.4 + Math.random() * 0.8,
          vz: 0.7 + Math.random() * 0.6,
          alt: 7.5 + Math.random() * 2.5,
          phase: Math.random() * 6.28,
        });
      }
    }
    for (const b of this.birds) {
      b.x += b.vx * dtSec;
      b.z += b.vz * dtSec;
      b.phase += dtSec * 5.0;
      if (b.x > map.width + 6) b.x = -6;
      if (b.z > map.height + 6) b.z = -6;
      b.group.position.set(b.x, b.alt, b.z);
      b.group.rotation.y = Math.atan2(b.vx, b.vz);
      const flap = Math.sin(b.phase) * 0.35;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }
  }

  dispose(): void {
    for (const p of this.particles) {
      this.group.remove(p.sprite);
      (p.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.particles = [];
    for (const m of this.projMats.values()) m.dispose();
    this.projMats.clear();
    for (const obj of this.fxPool.values()) {
      this.group.remove(obj);
      if (obj instanceof THREE.Mesh) (obj.material as THREE.Material).dispose();
    }
    this.fxPool.clear();
    for (const c of this.deathCorpses.values()) {
      this.group.remove(c.root);
      for (const m of c.mats) m.dispose();
    }
    this.deathCorpses.clear();
    this.arrowGeom.dispose();
    this.ballGeom.dispose();
    this.ringGeom.dispose();
    this.sphereFxGeom.dispose();
    this.craterGeom.dispose();
    this.bloodPoolGeom.dispose();
    this.slashArcGeom.dispose();
    this.corpseTorsoGeom.dispose();
    this.corpseHeadGeom.dispose();
    this.corpseTurbanGeom.dispose();
    this.corpseLimbGeom.dispose();
    this.corpseShieldGeom.dispose();
    this.corpseSwordGeom.dispose();
    this.corpseHorseGeom.dispose();
    this.corpseElephantGeom.dispose();
    this.corpseShipGeom.dispose();
  }
}
