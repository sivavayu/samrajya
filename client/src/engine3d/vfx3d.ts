import * as THREE from 'three';
import type { MapGrid, ProjectileState, TerrainType, VisualEffect } from '@samrajya/shared';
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
  kind: 'dust' | 'smoke' | 'spark' | 'droplet' | 'fire';
}

interface FlashLight3D {
  light: THREE.PointLight;
  age: number;
  life: number;
  baseIntensity: number;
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

/**
 * Full 3D Volumetric Particle, Projectile, Dynamic Explosion Flash & Soaring Bird VFX Engine!
 * - Ultra-soft volumetric billboarded biome-aware dust wisps & river-ford water splash droplets
 * - Billowing black-powder smoke plumes, steel sparks & dynamic PointLight explosion flashes
 * - True 3D parabolic projectiles (arrows, cannonballs, screaming Baan rockets, Manjaniq boulders)
 * - Soaring 3D Indian Kites/Eagles casting real moving shadows across the landscape!
 */
export class Vfx3DManager {
  readonly group = new THREE.Group();
  private particles: Particle3D[] = [];
  private flashes: FlashLight3D[] = [];
  private slashArcs: SlashArc3D[] = [];
  private birds: Bird3D[] = [];
  private birdsReady = false;

  private projPool = new Map<number, THREE.Mesh>();
  private fxPool = new Map<number, THREE.Object3D>();
  private arrowGeom: THREE.CylinderGeometry;
  private ballGeom: THREE.SphereGeometry;
  private ringGeom: THREE.RingGeometry;
  private slashArcGeom: THREE.BufferGeometry;

  constructor(private readonly pbr: PbrTextureLibrary) {
    this.arrowGeom = new THREE.CylinderGeometry(0.018, 0.022, 0.56, 5);
    this.arrowGeom.rotateX(Math.PI * 0.5);
    this.ballGeom = new THREE.SphereGeometry(0.11, 8, 6);
    this.ringGeom = new THREE.RingGeometry(0.75, 1.0, 28);
    this.ringGeom.rotateX(-Math.PI * 0.5);

    // Sweeping 140-degree curved ribbon geometry for gleaming kinetic 3D weapon slash trails!
    const segs = 14;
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

  /** Spawn a gleaming 3D curved steel sword-arc slash ribbon angled cleanly to match comboIdx! */
  emitSlashArc(x: number, y: number, z: number, yaw: number, comboIdx: number, color = '#fff2c4'): void {
    if (this.slashArcs.length >= 24) {
      const old = this.slashArcs.shift()!;
      this.group.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.pbr.slashTrailTex,
      color,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.slashArcGeom, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    // Tilt slash plane distinctively per combo move: (0) diagonal cleave, (1) flat horizontal sweep, (2) rising slash!
    mesh.rotation.z = comboIdx === 0 ? 0.85 : comboIdx === 1 ? 0.08 : -0.62;
    mesh.rotation.x = comboIdx === 0 ? 0.25 : 0.05;
    this.group.add(mesh);
    this.slashArcs.push({
      mesh,
      age: 0,
      life: 0.24,
      startRoll: mesh.rotation.y,
      spinDir: comboIdx === 1 ? -1 : 1,
    });
  }

  /** Tumbling green leaf cluster burst & ground dust puff when a chopped tree shudders or crashes! */
  emitLeafBurst(x: number, y: number, z: number, count = 8, isFall = false): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isFall ? 1.2 : 0.65) + Math.random() * 1.1;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * (isFall ? 1.1 : 0.45),
        y: y + (isFall ? 1.0 + Math.random() * 1.2 : 1.5 + Math.random() * 0.7),
        z: z + (Math.random() - 0.5) * (isFall ? 1.1 : 0.45),
        vx: Math.cos(ang) * spd,
        vy: (isFall ? 0.9 : 0.4) + Math.random() * 0.8,
        vz: Math.sin(ang) * spd,
        gravity: 2.2,
        scale: 0.22 + Math.random() * 0.14,
        growRate: 0.0,
        color: i % 3 === 0 ? '#8bc24a' : i % 3 === 1 ? '#5e9632' : '#c89c54',
        alpha: 0.88,
        life: 0.75 + Math.random() * 0.45,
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
      const cnt = Math.max(2, Math.round(3 * scale));
      for (let i = 0; i < cnt; i++) {
        this.spawnParticle({
          x: x + (Math.random() - 0.5) * 0.2,
          y: Math.max(WATER_Y + 0.04, y + 0.04),
          z: z + (Math.random() - 0.5) * 0.2,
          vx: (Math.random() - 0.5) * 0.9 - dirX * 0.2,
          vy: 1.4 + Math.random() * 1.1,
          vz: (Math.random() - 0.5) * 0.9 - dirZ * 0.2,
          gravity: 5.5,
          scale: 0.18 * scale,
          growRate: 0.05,
          color: i % 2 === 0 ? '#eefcff' : '#9ee2f2',
          alpha: 0.72,
          life: 0.36 + Math.random() * 0.16,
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
    const alpha = terrain === 'desert' || terrain === 'sandstone' ? 0.26 : 0.2;

    for (let i = 0; i < 2; i++) {
      this.spawnParticle({
        x: x - dirX * (0.18 + i * 0.14) + (Math.random() - 0.5) * 0.22,
        y: y + 0.08 + Math.random() * 0.08,
        z: z - dirZ * (0.18 + i * 0.14) + (Math.random() - 0.5) * 0.22,
        vx: -dirX * 0.35 + (Math.random() - 0.5) * 0.25 + 0.12,
        vy: 0.28 + Math.random() * 0.22,
        vz: -dirZ * 0.35 + (Math.random() - 0.5) * 0.25,
        gravity: 0.1,
        scale: (0.42 + Math.random() * 0.22) * scale,
        growRate: 0.72,
        color: col,
        alpha,
        life: 0.65 + Math.random() * 0.3,
        kind: 'dust',
      });
    }
  }

  emitGunpowderSmoke(x: number, y: number, z: number, heavy = false): void {
    const cnt = heavy ? 6 : 3;
    for (let i = 0; i < cnt; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.3,
        y: y + 0.55,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * (heavy ? 0.9 : 0.4) + 0.3,
        vy: 0.65 + Math.random() * 0.6,
        vz: (Math.random() - 0.5) * (heavy ? 0.9 : 0.4),
        gravity: -0.15,
        scale: (heavy ? 0.8 : 0.48) + Math.random() * 0.25,
        growRate: 0.9,
        color: i % 2 === 0 ? '#ded8ce' : '#969088',
        alpha: heavy ? 0.48 : 0.34,
        life: heavy ? 1.35 : 0.75,
        kind: 'smoke',
      });
    }
    if (heavy) {
      this.spawnFlashLight(x, y + 0.8, z, '#ff9832', 4.5, 0.26);
    }
  }

  emitCombatSparks(x: number, y: number, z: number, count = 6, color = '#ffe588'): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 1.8;
      this.spawnParticle({
        x,
        y: y + 0.55,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 1.6,
        vz: Math.sin(ang) * spd,
        gravity: 6.2,
        scale: 0.18 + Math.random() * 0.1,
        growRate: -0.12,
        color: i % 2 === 0 ? '#fff6c4' : color,
        alpha: 0.92,
        life: 0.32 + Math.random() * 0.2,
        kind: 'spark',
      });
    }
  }

  private spawnFlashLight(x: number, y: number, z: number, color: string, intensity: number, life: number): void {
    if (this.flashes.length >= 6) return;
    const light = new THREE.PointLight(color, intensity, 8.5, 1.5);
    light.position.set(x, y, z);
    this.group.add(light);
    this.flashes.push({ light, age: 0, life, baseIntensity: intensity });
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
    if (this.particles.length >= 260) {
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
      p.sprite.position.y = Math.max(WATER_Y + 0.03, p.sprite.position.y + p.vy * dtSec);
      p.sprite.position.z += p.vz * dtSec;
      const sc = Math.max(0.04, p.baseScale + p.growRate * p.age);
      p.sprite.scale.setScalar(sc);
      const env = (t < 0.14 ? t / 0.14 : 1) * (1 - t) * (1 - t);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.baseAlpha * env;
    }

    // 2. Update dynamic PointLight battle flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dtSec;
      if (f.age >= f.life) {
        this.group.remove(f.light);
        this.flashes.splice(i, 1);
        continue;
      }
      f.light.intensity = f.baseIntensity * (1 - f.age / f.life);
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
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (1 - t) * 0.95;
    }

    // 3. Sync 3D Parabolic Projectiles!
    const aliveP = new Set<number>();
    for (const pr of projectiles) {
      aliveP.add(pr.id);
      let m = this.projPool.get(pr.id);
      if (!m) {
        const isBall = pr.kind === 'cannonball' || pr.kind === 'stone';
        const col =
          pr.kind === 'baan_rocket' || pr.kind === 'fire_stream'
            ? '#ff9830'
            : pr.kind === 'cannonball'
              ? '#24211d'
              : pr.kind === 'stone'
                ? '#9e9588'
                : pr.kind === 'bullet'
                  ? '#ffe878'
                  : '#f2e0be';
        m = new THREE.Mesh(
          isBall ? this.ballGeom : this.arrowGeom,
          new THREE.MeshBasicMaterial({ color: col }),
        );
        m.castShadow = true;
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

      if (pr.kind === 'baan_rocket' && Math.random() < 0.65) {
        this.spawnParticle({
          x: pr.x,
          y: py,
          z: pr.y,
          vx: (Math.random() - 0.5) * 0.3,
          vy: 0.2,
          vz: (Math.random() - 0.5) * 0.3,
          gravity: 0.4,
          scale: 0.28,
          growRate: 0.3,
          color: '#ff902a',
          alpha: 0.85,
          life: 0.28,
          kind: 'fire',
        });
      }
    }
    for (const [id, m] of this.projPool) {
      if (!aliveP.has(id)) {
        this.group.remove(m);
        (m.material as THREE.Material).dispose();
        this.projPool.delete(id);
      }
    }

    // 4. Sync 3D World Visual Effects (Shockwaves, Craters, Fallen Warriors!)
    const aliveFx = new Set<number>();
    for (const fx of effects) {
      const age = simTime - fx.createdAt;
      if (age < 0 || age > fx.duration) continue;
      if (fx.kind === 'resource_dropoff' || fx.kind === 'chauth_gold') continue; // crisp 2D HUD text handles floating numbers
      aliveFx.add(fx.id);
      const t = age / fx.duration;
      const h = terrain3d.sampleHeight(fx.x, fx.y);

      let obj = this.fxPool.get(fx.id);
      if (!obj) {
        if (fx.kind === 'explosion' || fx.kind === 'baan_fire') {
          obj = new THREE.Mesh(
            new THREE.SphereGeometry(0.45, 10, 8),
            new THREE.MeshBasicMaterial({ color: '#ffae38', transparent: true, opacity: 0.9 }),
          );
        } else if (fx.kind === 'crater') {
          const cg = new THREE.CircleGeometry(fx.radius * 0.65, 14);
          cg.rotateX(-Math.PI * 0.5);
          obj = new THREE.Mesh(
            cg,
            new THREE.MeshBasicMaterial({ color: '#1a140e', transparent: true, opacity: 0.6, depthWrite: false }),
          );
        } else if (fx.kind === 'unit_death') {
          // Fallen 3D warrior/mount silhouette resting on the battlefield turf!
          const g = new THREE.Group();
          const body = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.14, 0.34, 4, 7),
            new THREE.MeshStandardMaterial({ color: fx.color, roughness: 0.72, transparent: true, opacity: 1 }),
          );
          body.rotation.z = Math.PI * 0.5;
          body.position.y = 0.1;
          g.add(body);
          const shield = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 0.03, 10),
            new THREE.MeshStandardMaterial({ color: '#9c7d3c', metalness: 0.65, roughness: 0.35, transparent: true, opacity: 1 }),
          );
          shield.position.set(0.32, 0.04, 0.14);
          g.add(shield);
          g.rotation.y = (fx.id * 1.7) % 6.28;
          obj = g;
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
        obj.scale.setScalar(0.5 + t * fx.radius * 1.6);
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      } else if (fx.kind === 'unit_death') {
        const hold = Math.max(1, fx.duration - 4.0);
        const alpha = age <= hold ? 1 : Math.max(0, 1 - (age - hold) / 4.0);
        obj.traverse((c) => {
          if (c instanceof THREE.Mesh) (c.material as THREE.MeshStandardMaterial).opacity = alpha;
        });
      } else if (fx.kind === 'crater') {
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
      } else {
        obj.scale.setScalar(Math.max(0.3, fx.radius * (0.35 + t * 0.9)));
        ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      }
    }
    for (const [id, obj] of this.fxPool) {
      if (!aliveFx.has(id)) {
        this.group.remove(obj);
        this.fxPool.delete(id);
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
    this.arrowGeom.dispose();
    this.ballGeom.dispose();
    this.ringGeom.dispose();
  }
}
