import type { MapGrid, TerrainType } from '@samrajya/shared';
import { worldToScreen, type CameraState } from './iso';

export type OrderIndicatorKind =
  | 'move'
  | 'attack_move'
  | 'attack_target'
  | 'gather'
  | 'build'
  | 'rally';

export interface OrderIndicator {
  id: number;
  kind: OrderIndicatorKind;
  x: number;
  y: number;
  targetEntityId?: number;
  createdAt: number;
  duration: number;
}

export interface Particle {
  x: number;
  y: number;
  zHeight: number; // elevation height above ground in pixels (at zoom 1)
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  color: string;
  rgb?: [number, number, number];
  seed?: number;
  alpha: number;
  age: number;
  life: number;
  kind: 'spark' | 'chip' | 'smoke' | 'dust' | 'ember' | 'leaf' | 'droplet';
}

interface StuckArrow {
  x: number;
  y: number;
  angle: number;
  age: number;
  life: number;
}

interface AmbientBird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wingPhase: number;
  altitude: number;
}

/**
 * Full tactical indicator, combat choreography particle system & ambient atmosphere engine.
 * - Zero-latency right-click indicators (Move chevrons, Attack crosshairs, Gather rings, Build rings)
 * - Wood chips, gold sparks, stone dust, steel clash sparks, crimson skirmish bursts, gunpowder smoke,
 *   hoof dust, Baan rocket embers, water spray, flying timber splinters, and briefly stuck battlefield arrows!
 * - Ambient high-soaring Indian kites casting soft moving ground shadows!
 */
export class VfxSystem {
  private indicators: OrderIndicator[] = [];
  private particles: Particle[] = [];
  private stuckArrows: StuckArrow[] = [];
  private birds: AmbientBird[] = [];
  private nextId = 1;
  private birdsInitialized = false;

  addOrderIndicator(
    kind: OrderIndicatorKind,
    x: number,
    y: number,
    nowSec: number,
    targetEntityId?: number,
  ): void {
    this.indicators.push({
      id: this.nextId++,
      kind,
      x,
      y,
      targetEntityId,
      createdAt: nowSec,
      duration: kind === 'attack_target' || kind === 'gather' ? 1.05 : 0.78,
    });
  }

  /** Emit particles for gathering (chopping wood chips, gold sparks, stone dust, wheat chaff) */
  emitGatherParticles(x: number, y: number, gatherKind: string): void {
    const count = gatherKind === 'gold_mine' ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.4;
      const color =
        gatherKind === 'teak_forest'
          ? i % 2 === 0
            ? '#a67542'
            : '#5c8c38'
          : gatherKind === 'gold_mine'
            ? i % 2 === 0
              ? '#ffe052'
              : '#fff7c2'
            : gatherKind === 'stone_quarry'
              ? '#cbc4b8'
              : gatherKind === 'farm'
                ? '#e6c852'
                : '#f5b041';
      this.particles.push({
        x,
        y,
        zHeight: 10 + Math.random() * 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 24 + Math.random() * 24,
        gravity: 95,
        size: gatherKind === 'gold_mine' ? 2.4 : 2.8,
        color,
        alpha: 1,
        age: 0,
        life: 0.42 + Math.random() * 0.25,
        kind: gatherKind === 'gold_mine' ? 'spark' : 'chip',
      });
    }
  }

  /** Emit metallic Wootz-steel sparks on melee clash */
  emitCombatSparks(x: number, y: number, count = 7): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.2;
      this.particles.push({
        x,
        y,
        zHeight: 14 + Math.random() * 5,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 22 + Math.random() * 34,
        gravity: 110,
        size: 2.2 + Math.random() * 1.4,
        color: i % 2 === 0 ? '#fff2b0' : '#ff9436',
        alpha: 1,
        age: 0,
        life: 0.28 + Math.random() * 0.22,
        kind: 'spark',
      });
    }
  }

  /**
   * Emit physically grounded, biome-aware volumetric hoof/footstep dust wisps + kicked soil clods!
   * On shallow water fords, emits crisp sparkling water splash droplets instead of dirt!
   */
  emitDustPuff(
    x: number,
    y: number,
    scale = 1,
    terrain: TerrainType = 'grass',
    moveDirX = 0,
    moveDirY = 0,
  ): void {
    if (terrain === 'shallow' || terrain === 'water') {
      // Wading across a river ford -> sparkling translucent water splash droplets!
      const dropCount = Math.max(2, Math.round(3.5 * scale));
      for (let i = 0; i < dropCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.45 + Math.random() * 0.95) * scale;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 0.18,
          y: y + (Math.random() - 0.5) * 0.18,
          zHeight: 2 + Math.random() * 3,
          vx: Math.cos(ang) * spd - moveDirX * 0.25,
          vy: Math.sin(ang) * spd - moveDirY * 0.25,
          vz: (14 + Math.random() * 18) * Math.min(1.4, scale),
          gravity: 88,
          size: (1.5 + Math.random() * 1.2) * Math.min(1.3, scale),
          color: i % 2 === 0 ? '#f0fdff' : '#a8e6f2',
          alpha: 0.78,
          age: 0,
          life: 0.34 + Math.random() * 0.18,
          kind: 'droplet',
        });
      }
      return;
    }

    // Biome-accurate sunlit earth dust palette (muted translucent wisps, NEVER cartoon dots!)
    const dustRgb: [number, number, number] =
      terrain === 'desert' || terrain === 'sandstone'
        ? [194, 166, 118]
        : terrain === 'forest'
          ? [114, 98, 72]
          : terrain === 'hill' || terrain === 'mountain'
            ? [148, 134, 108]
            : [152, 136, 102]; // grass / fertile muted dry earth

    const baseAlpha =
      terrain === 'desert' || terrain === 'sandstone'
        ? 0.28
        : terrain === 'forest'
          ? 0.2
          : 0.23;

    // 2 soft overlapping ground-hugging volumetric dust wisps drifting gently downwind!
    for (let i = 0; i < 2; i++) {
      const jitterX = (Math.random() - 0.5) * 0.22 - moveDirX * (0.14 + i * 0.12);
      const jitterY = (Math.random() - 0.5) * 0.22 - moveDirY * (0.14 + i * 0.12);
      this.particles.push({
        x: x + jitterX,
        y: y + jitterY,
        zHeight: 1.2 + Math.random() * 2.0,
        vx: -moveDirX * 0.38 + (Math.random() - 0.5) * 0.28 + 0.14,
        vy: -moveDirY * 0.38 + (Math.random() - 0.5) * 0.28 - 0.06,
        vz: 3.5 + Math.random() * 4.5,
        gravity: 1.5,
        size: (5.2 + Math.random() * 3.4) * scale,
        color: `rgb(${dustRgb[0]}, ${dustRgb[1]}, ${dustRgb[2]})`,
        rgb: dustRgb,
        seed: Math.random() * 6.28,
        alpha: baseAlpha,
        age: 0,
        life: 0.62 + Math.random() * 0.34,
        kind: 'dust',
      });
    }

    // 2 tiny kicked-up soil/turf micro-grains arcing sharply off hooves/elephant feet!
    if (scale >= 0.8) {
      for (let k = 0; k < 2; k++) {
        const ang = Math.random() * Math.PI * 2;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 0.15,
          y: y + (Math.random() - 0.5) * 0.15,
          zHeight: 1.5,
          vx: -moveDirX * 0.6 + Math.cos(ang) * 0.45,
          vy: -moveDirY * 0.6 + Math.sin(ang) * 0.45,
          vz: 12 + Math.random() * 14,
          gravity: 96,
          size: 1.4 + Math.random() * 0.8,
          color: terrain === 'desert' ? '#c8a86e' : '#6e5538',
          alpha: 0.72,
          age: 0,
          life: 0.28 + Math.random() * 0.14,
          kind: 'chip',
        });
      }
    }
  }

  /** Emit black-powder smoke cloud (Bandukchi, Zamburak, Topkhana Cannon, Baan Rocket) */
  emitGunpowderSmoke(x: number, y: number, heavy = false): void {
    const count = heavy ? 7 : 3;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (heavy ? 0.85 : 0.4) * Math.random();
      const shade = i % 3 === 0 ? 214 : i % 3 === 1 ? 164 : 132;
      const rgb: [number, number, number] = [shade, shade - 4, shade - 10];
      this.particles.push({
        x,
        y,
        zHeight: heavy ? 14 : 12,
        vx: Math.cos(ang) * spd + 0.36,
        vy: Math.sin(ang) * spd - 0.14,
        vz: 12 + Math.random() * 14,
        gravity: -4,
        size: (heavy ? 11.5 : 7.0) + Math.random() * 4.5,
        color: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
        rgb,
        seed: Math.random() * 6.28,
        alpha: heavy ? 0.52 : 0.38,
        age: 0,
        life: heavy ? 1.35 : 0.78,
        kind: 'smoke',
      });
    }
  }

  /** Emit fiery Baan rocket / explosion ember trail */
  emitRocketEmber(x: number, y: number, zHeight: number): void {
    this.particles.push({
      x,
      y,
      zHeight,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.5) * 0.4,
      vz: 4 + Math.random() * 8,
      gravity: 12,
      size: 2.8 + Math.random() * 2,
      color: Math.random() > 0.4 ? '#ff7b24' : '#ffe066',
      alpha: 0.85,
      age: 0,
      life: 0.36,
      kind: 'ember',
    });
  }

  /** Emit visceral skirmish hit burst (dust + crimson ochre grit + Wootz glint) */
  emitSkirmishHit(x: number, y: number, scale = 1): void {
    const count = Math.round(5 * scale);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 1.6 * scale;
      this.particles.push({
        x,
        y,
        zHeight: 10 + Math.random() * 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 16 + Math.random() * 24,
        gravity: 92,
        size: (2.2 + Math.random() * 1.8) * scale,
        color: i % 3 === 0 ? '#a8221c' : i % 3 === 1 ? '#d4b482' : '#7a1914',
        alpha: 0.88,
        age: 0,
        life: 0.35 + Math.random() * 0.25,
        kind: 'chip',
      });
    }
  }

  /** Emit flying splintered wood / armor debris on siege, elephant, or ship kills */
  emitDebrisSplinters(x: number, y: number, color = '#9c6834', count = 9): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.4;
      this.particles.push({
        x,
        y,
        zHeight: 12 + Math.random() * 10,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 26 + Math.random() * 34,
        gravity: 98,
        size: 3.0 + Math.random() * 2.4,
        color: i % 3 === 0 ? '#d8b478' : i % 3 === 1 ? color : '#5a3a1e',
        alpha: 0.95,
        age: 0,
        life: 0.55 + Math.random() * 0.35,
        kind: 'chip',
      });
    }
  }

  /** Emit crisp white water wake/splash droplets behind sailing or sinking ships */
  emitWaterSpray(x: number, y: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.1;
      this.particles.push({
        x,
        y,
        zHeight: 3 + Math.random() * 4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 14 + Math.random() * 18,
        gravity: 78,
        size: 1.8 + Math.random() * 1.4,
        color: i % 2 === 0 ? '#eefcff' : '#b2e8f2',
        alpha: 0.72,
        age: 0,
        life: 0.36 + Math.random() * 0.22,
        kind: 'droplet',
      });
    }
  }

  /** Plant a spent battlefield arrow/javelin in the turf for a few seconds! */
  addStuckArrow(x: number, y: number, angle: number): void {
    this.stuckArrows.push({
      x: x + (Math.random() - 0.5) * 0.35,
      y: y + (Math.random() - 0.5) * 0.35,
      angle,
      age: 0,
      life: 5.5 + Math.random() * 2.5,
    });
    if (this.stuckArrows.length > 70) {
      this.stuckArrows.shift();
    }
  }

  update(dt: number, nowSec: number, map: MapGrid): void {
    this.indicators = this.indicators.filter((ind) => nowSec - ind.createdAt < ind.duration);

    // Update particles (capped at 450 for rock-solid 60 FPS)
    const nextParticles: Particle[] = [];
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= p.gravity * dt;
      p.zHeight = Math.max(0, p.zHeight + p.vz * dt);
      if (p.kind === 'smoke') {
        p.size += dt * 10.5;
        p.vx *= 1 - dt * 0.7;
        p.vy *= 1 - dt * 0.7;
      } else if (p.kind === 'dust') {
        p.size += dt * 11.5;
        p.vx *= 1 - dt * 1.6;
        p.vy *= 1 - dt * 1.6;
      }
      nextParticles.push(p);
    }
    this.particles = nextParticles.length > 520 ? nextParticles.slice(-520) : nextParticles;

    if (this.stuckArrows.length > 0) {
      const nextArrows: StuckArrow[] = [];
      for (let i = 0; i < this.stuckArrows.length; i++) {
        const a = this.stuckArrows[i];
        a.age += dt;
        if (a.age < a.life) nextArrows.push(a);
      }
      this.stuckArrows = nextArrows;
    }

    // Gentle high-soaring ambient Indian kites/eagles
    if (!this.birdsInitialized) {
      this.birdsInitialized = true;
      this.birds = [];
      for (let i = 0; i < 4; i++) {
        this.birds.push({
          x: Math.random() * map.width,
          y: Math.random() * map.height,
          vx: 1.4 + Math.random() * 0.9,
          vy: 0.6 + Math.random() * 0.7,
          wingPhase: Math.random() * Math.PI * 2,
          altitude: 85 + Math.random() * 40,
        });
      }
    }
    for (const b of this.birds) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.wingPhase += dt * 5.2;
      if (b.x > map.width + 6) b.x = -6;
      if (b.y > map.height + 6) b.y = -6;
    }
  }

  /** Draw ground-level Right-Click Command Indicators! */
  drawOrderIndicators(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    cam: CameraState,
    nowSec: number,
  ): void {
    const z = cam.zoom;
    for (const ind of this.indicators) {
      const t = Math.min(1, (nowSec - ind.createdAt) / ind.duration);
      const tx = Math.max(0, Math.min(map.width - 1, Math.floor(ind.x)));
      const ty = Math.max(0, Math.min(map.height - 1, Math.floor(ind.y)));
      const elev = map.tiles[ty * map.width + tx]?.elevation ?? 1;
      const sp = worldToScreen(ind.x, ind.y, elev, cam);

      ctx.save();
      const fade = 1 - t * t;
      ctx.globalAlpha = fade;

      if (ind.kind === 'move' || ind.kind === 'rally') {
        // Bold AoE-style converging emerald/gold isometric ground rings + double chevron!
        const col = ind.kind === 'rally' ? '#ffd54f' : '#64f288';
        const rOuter = (28 * (1 - t * 0.62) + 4) * z;
        const rInner = (14 * (1 - t * 0.4) + 2) * z;

        ctx.fillStyle = ind.kind === 'rally' ? 'rgba(255, 213, 79, 0.14)' : 'rgba(100, 242, 136, 0.14)';
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rOuter, rOuter * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.lineWidth = 2.8 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rOuter, rOuter * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#fff9d6';
        ctx.lineWidth = 1.8 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rInner, rInner * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Double animated directional chevron dropping into target point!
        const dropY = (1 - t) * 20 * z;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.8 * z;
        ctx.lineCap = 'round';
        for (const off of [0, 7]) {
          ctx.beginPath();
          ctx.moveTo(sp.x - 8 * z, sp.y - (11 + off) * z - dropY);
          ctx.lineTo(sp.x, sp.y - (3 + off) * z - dropY);
          ctx.lineTo(sp.x + 8 * z, sp.y - (11 + off) * z - dropY);
          ctx.stroke();
        }
      } else if (ind.kind === 'gather') {
        // Unmistakable luminous golden-emerald Harvest Ring + animated sparkle ticks!
        const r = (22 + Math.sin(t * Math.PI * 3) * 4) * z;
        ctx.strokeStyle = '#ffd94a';
        ctx.fillStyle = 'rgba(255, 217, 74, 0.22)';
        ctx.lineWidth = 3 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#73f590';
        ctx.lineWidth = 2.2 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, (12 + t * 28) * z, (6 + t * 14) * z, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Downward golden harvest diamond marker
        const bounce = (1 - t) * 16 * z;
        ctx.fillStyle = '#ffe052';
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 24 * z - bounce);
        ctx.lineTo(sp.x + 6 * z, sp.y - 16 * z - bounce);
        ctx.lineTo(sp.x, sp.y - 8 * z - bounce);
        ctx.lineTo(sp.x - 6 * z, sp.y - 16 * z - bounce);
        ctx.closePath();
        ctx.fill();
      } else if (ind.kind === 'attack_move' || ind.kind === 'attack_target') {
        // Dramatic pulsing Crimson War-Target Reticle + Crossed Swords!
        const r = (26 * (1 - t * 0.5) + 6) * z;
        ctx.fillStyle = 'rgba(255, 64, 64, 0.18)';
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ff4242';
        ctx.lineWidth = 3 * z;
        ctx.stroke();
        const tick = 11 * z;
        ctx.strokeStyle = '#ffd6d6';
        ctx.lineWidth = 2.4 * z;
        ctx.beginPath();
        ctx.moveTo(sp.x - tick, sp.y - tick * 0.55);
        ctx.lineTo(sp.x + tick, sp.y + tick * 0.55);
        ctx.moveTo(sp.x + tick, sp.y - tick * 0.55);
        ctx.lineTo(sp.x - tick, sp.y + tick * 0.55);
        ctx.stroke();
      } else if (ind.kind === 'build') {
        const r = (14 + t * 20) * z;
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 2.2 * z;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  /** Draw all active particles, stuck battlefield arrows & ambient soaring birds */
  drawParticlesAndAtmosphere(
    ctx: CanvasRenderingContext2D,
    map: MapGrid,
    cam: CameraState,
  ): void {
    const z = cam.zoom;
    ctx.save();

    // Spent arrows stuck into the battlefield grass!
    for (let i = 0; i < this.stuckArrows.length; i++) {
      const a = this.stuckArrows[i];
      const tx = Math.max(0, Math.min(map.width - 1, Math.floor(a.x)));
      const ty = Math.max(0, Math.min(map.height - 1, Math.floor(a.y)));
      const elev = map.tiles[ty * map.width + tx]?.elevation ?? 1;
      const sp = worldToScreen(a.x, a.y, elev, cam);
      if (sp.x < -30 || sp.x > cam.viewWidth + 30 || sp.y < -30 || sp.y > cam.viewHeight + 30) {
        continue;
      }
      const fade = a.age > a.life - 1.5 ? Math.max(0, (a.life - a.age) / 1.5) : 1;
      ctx.globalAlpha = 0.82 * fade;
      const len = 8.5 * z;
      const dx = Math.cos(a.angle) * len;
      const dy = -Math.abs(Math.sin(a.angle) * len * 0.65) - 4.5 * z;
      ctx.strokeStyle = '#d4bc8c';
      ctx.lineWidth = Math.max(1, 1.3 * z);
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x - dx, sp.y + dy);
      ctx.stroke();
      ctx.fillStyle = '#f5f0e2';
      ctx.beginPath();
      ctx.arc(sp.x - dx, sp.y + dy, 1.3 * z, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const tx = Math.max(0, Math.min(map.width - 1, Math.floor(p.x)));
      const ty = Math.max(0, Math.min(map.height - 1, Math.floor(p.y)));
      const elev = map.tiles[ty * map.width + tx]?.elevation ?? 1;
      const sp = worldToScreen(p.x, p.y, elev, cam);
      if (sp.x < -40 || sp.x > cam.viewWidth + 40 || sp.y < -40 || sp.y > cam.viewHeight + 40) {
        continue;
      }
      const t = p.age / p.life;
      const py = sp.y - p.zHeight * z;

      if (p.kind === 'dust' || p.kind === 'smoke') {
        // Volumetric soft multi-lobe radial-gradient cloud/dust wisp (ZERO sharp circle edges!)
        const rgb = p.rgb ?? [165, 148, 118];
        // Smooth fade-in over first 12% of life, gentle quadratic dissipation over remainder!
        const env = (t < 0.12 ? t / 0.12 : 1) * (1 - t) * (1 - t);
        const a = p.alpha * env;
        if (a <= 0.006) continue;

        const r = Math.max(2, p.size * z);
        const flatY = p.kind === 'dust' ? 0.56 : 0.82;
        const sd = p.seed ?? 0;

        ctx.save();
        ctx.translate(sp.x, py);
        ctx.scale(1.25, flatY);
        // Primary volumetric soft cloud core
        const g = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`);
        g.addColorStop(0.5, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(a * 0.48).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        // Secondary offset curl lobe breaks up symmetry into organic billowing mist!
        const lx = Math.cos(sd + t * 1.4) * r * 0.36;
        const ly = Math.sin(sd + t * 1.4) * r * 0.28;
        const r2 = r * 0.72;
        const g2 = ctx.createRadialGradient(lx, ly, r2 * 0.08, lx, ly, r2);
        g2.addColorStop(0, `rgba(${Math.min(255, rgb[0] + 14)}, ${Math.min(255, rgb[1] + 12)}, ${Math.min(255, rgb[2] + 8)}, ${(a * 0.65).toFixed(3)})`);
        g2.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.arc(lx, ly, r2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'chip') {
        ctx.globalAlpha = p.alpha * (1 - t);
        ctx.fillStyle = p.color;
        ctx.fillRect(sp.x - p.size * 0.5 * z, py - p.size * 0.5 * z, p.size * z, p.size * 0.7 * z);
      } else if (p.kind === 'droplet') {
        ctx.globalAlpha = p.alpha * (1 - t);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(sp.x, py, p.size * 0.85 * z, p.size * 1.15 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = p.alpha * (1 - t);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(sp.x, py, p.size * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // High-soaring Indian kites/eagles & their soft moving shadows!
    ctx.globalAlpha = 1;
    for (const b of this.birds) {
      const sp = worldToScreen(b.x, b.y, 1, cam);
      if (sp.x < -80 || sp.x > cam.viewWidth + 80 || sp.y < -80 || sp.y > cam.viewHeight + 80) {
        continue;
      }
      const flap = Math.sin(b.wingPhase) * 4 * z;
      // Soft ground shadow
      ctx.fillStyle = 'rgba(10, 8, 5, 0.16)';
      ctx.beginPath();
      ctx.ellipse(sp.x + 28 * z, sp.y + 18 * z, 7 * z, 3 * z, 0.2, 0, Math.PI * 2);
      ctx.fill();
      // Soaring silhouette high overhead
      const by = sp.y - b.altitude * z;
      ctx.strokeStyle = '#3b2b1d';
      ctx.lineWidth = Math.max(1.2, 1.8 * z);
      ctx.beginPath();
      ctx.moveTo(sp.x - 8 * z, by + flap);
      ctx.quadraticCurveTo(sp.x - 3 * z, by - 3 * z, sp.x, by);
      ctx.quadraticCurveTo(sp.x + 3 * z, by - 3 * z, sp.x + 8 * z, by + flap);
      ctx.stroke();
    }

    ctx.restore();
  }
}
