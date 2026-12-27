import {
  BUILDINGS,
  CIVILIZATIONS,
  type ArchitectureStyle,
  type BuildingState,
  type BuildingTypeId,
  type PlayerState,
} from '@samrajya/shared';
import { TILE_H, TILE_W } from './iso';
import { building3DBaker } from './buildingArt3d';

interface CachedSprite {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
}

/** Safe color shading supporting both #rrggbb and rgb(r,g,b) strings (prevents black NaN fills!) */
function shadeColor(color: string, delta: number): string {
  let r = 150;
  let g = 130;
  let b = 105;
  if (color.startsWith('#')) {
    const num = parseInt(color.slice(1), 16);
    if (!Number.isNaN(num)) {
      r = (num >> 16) & 0xff;
      g = (num >> 8) & 0xff;
      b = num & 0xff;
    }
  } else {
    const m = color.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) {
      r = Number(m[1]);
      g = Number(m[2]);
      b = Number(m[3]);
    }
  }
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v + delta)));
  return `rgb(${cl(r)},${cl(g)},${cl(b)})`;
}

/**
 * High-Craft Medieval Indian Architectural Sprite Engine:
 * - Multi-part asymmetrical Indian palaces, pillared arcades, carved Chajja drip-eaves,
 *   Mughal Pietra Dura white-marble onion domes, Chola Thanjavur granite Gopurams,
 *   Rajput sandstone Chhatris & Jharokha alcoves, Sultanate turquoise Iwans,
 *   Vijayanagara Hampi Mandapas & Elephant Stables, and Maratha Sahyadri basalt bastions.
 */
export class BuildingArtEngine {
  private spriteCache = new Map<string, CachedSprite>();
  private stonePattern: CanvasPattern | null = null;

  private getStoneGrain(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (this.stonePattern) return this.stonePattern;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const img = g.createImageData(64, 64);
    const d = img.data;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        let n = Math.imul(x + 17, 374761393) + Math.imul(y + 41, 668265263);
        n = (n ^ (n >>> 13)) * 1274126177;
        const v = ((n ^ (n >>> 16)) >>> 0) / 4294967296;
        const i = (y * 64 + x) * 4;
        // Weathered sandstone / carved granite micro-pitting!
        if (v > 0.65) {
          d[i] = 255;
          d[i + 1] = 242;
          d[i + 2] = 212;
          d[i + 3] = Math.round((v - 0.65) * 78);
        } else if (v < 0.35) {
          d[i] = 32;
          d[i + 1] = 22;
          d[i + 2] = 14;
          d[i + 3] = Math.round((0.35 - v) * 92);
        } else {
          d[i + 3] = 0;
        }
      }
    }
    g.putImageData(img, 0, 0);
    this.stonePattern = ctx.createPattern(c, 'repeat');
    return this.stonePattern;
  }

  drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: BuildingState,
    owner: PlayerState | undefined,
    sx: number,
    sy: number,
    z: number,
    animTime: number,
    selected: boolean,
    hovered: boolean,
    simTime: number,
    isIrrigatedFarm = false,
  ): void {
    const def = BUILDINGS[b.type];
    const civ = owner ? CIVILIZATIONS[owner.civ] : CIVILIZATIONS.chola;
    const teamColor = owner?.color ?? '#e07a16';

    if (def.isFarm) {
      this.drawRichFarm(ctx, b, sx, sy, z, animTime, selected, hovered, isIrrigatedFarm);
      return;
    }

    const hw = TILE_W * b.size * 0.48 * z;
    const hh = TILE_H * b.size * 0.48 * z;

    ctx.save();

    if (selected || hovered) {
      ctx.strokeStyle = selected ? '#ffe066' : 'rgba(255, 240, 175, 0.78)';
      ctx.fillStyle = selected ? 'rgba(255, 224, 102, 0.14)' : 'rgba(255, 240, 175, 0.08)';
      ctx.lineWidth = selected ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy - hh - 4 * z);
      ctx.lineTo(sx + hw + 5 * z, sy);
      ctx.lineTo(sx, sy + hh + 4 * z);
      ctx.lineTo(sx - hw - 5 * z, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const stage = b.built ? 6 : Math.min(5, Math.floor(b.buildProgress * 6));
    const gateFlag = def.isGate && b.gateOpen;
    const dockOctant =
      b.type === 'bandar' && b.dockWaterDir !== undefined
        ? ((Math.round((b.dockWaterDir / (Math.PI * 2)) * 4) % 4) + 4) % 4
        : 0;
    const ownerEra = owner?.era ?? 2;
    const masonryUp = !!owner?.techs.includes('shilpa_masonry');
    const eriUp = !!owner?.techs.includes('eri_hydraulics');

    // Tight Ground-Contact Isometric Diamond Skirt Shadow (eliminates ANY floating illusion!)
    if (b.type !== 'bandar') {
      ctx.fillStyle = 'rgba(14, 10, 6, 0.34)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - hh * 1.06);
      ctx.lineTo(sx + hw * 1.12, sy + 2 * z);
      ctx.lineTo(sx, sy + hh * 1.1 + 3 * z);
      ctx.lineTo(sx - hw * 1.06, sy + 1 * z);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10, 26, 36, 0.32)';
      ctx.beginPath();
      ctx.ellipse(sx + 6 * z, sy + 5 * z, hw * 1.04, hh * 0.9, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    // True Z-Buffered Blinn-Phong 3D Sculpted Era-Upgrading Indian Architecture!
    const sprite = building3DBaker.getBuilding(
      b.type,
      b.size,
      civ.architecture,
      civ.palette,
      teamColor,
      stage,
      !!gateFlag,
      dockOctant,
      ownerEra,
      masonryUp,
      eriUp,
    );

    const hitAge = b.lastHitTime !== undefined ? simTime - b.lastHitTime : 99;
    const hitShake = hitAge >= 0 && hitAge < 0.16 ? Math.sin(hitAge * 75) * 2.5 * z : 0;

    ctx.drawImage(
      sprite.canvas,
      sx - sprite.anchorX * z + hitShake,
      sy - sprite.anchorY * z,
      sprite.canvas.width * z,
      sprite.canvas.height * z,
    );

    // === LIVE ANIMATED CONSTRUCTION HOIST, SPARKS & RISING DUST ===
    if (!b.built) {
      const pct = Math.round(b.buildProgress * 100);
      const liftBob = Math.sin(animTime * 4.2 + b.id) * 6 * z;
      const hx = sx + 8 * z;
      const hy = sy - (18 + b.buildProgress * 32) * z + liftBob;
      // Swinging stone hoist block + rope motion on active scaffold
      if (stage >= 2 && stage <= 4) {
        ctx.strokeStyle = 'rgba(232, 206, 148, 0.85)';
        ctx.lineWidth = 1.4 * z;
        ctx.beginPath();
        ctx.moveTo(hx, hy - 18 * z);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.fillStyle = '#d4c2a2';
        ctx.fillRect(hx - 4.5 * z, hy, 9 * z, 6.5 * z);
      }
      // Subtle hammering wood/stone sparkles & dust clouds
      for (let i = 0; i < 2; i++) {
        const cyc = (animTime * 1.1 + i * 0.5 + b.id * 0.2) % 1;
        const dx = sx + (i === 0 ? -12 : 14) * z + Math.sin(cyc * 4) * 5 * z;
        const dy = sy - (8 + cyc * 22) * z;
        ctx.fillStyle = `rgba(222, 204, 168, ${(1 - cyc) * 0.36})`;
        ctx.beginPath();
        ctx.arc(dx, dy, (4 + cyc * 8) * z, 0, Math.PI * 2);
        ctx.fill();
      }
      const topH = b.type === 'rajadhani' || b.type === 'burj' ? 96 : b.type === 'wall' ? 42 : 70;
      ctx.font = `700 ${Math.max(10, Math.round(11 * z))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(10, 7, 4, 0.94)';
      ctx.lineWidth = 3.2;
      ctx.strokeText(`${pct}%`, sx, sy - (topH + 8) * z);
      ctx.fillStyle = '#8ae6ff';
      ctx.fillText(`${pct}%`, sx, sy - (topH + 8) * z);
    }

    if (hitAge >= 0 && hitAge < 0.14) {
      ctx.fillStyle = 'rgba(255, 225, 165, 0.28)';
      ctx.beginPath();
      ctx.ellipse(sx, sy - 24 * z, hw * 0.75, hh * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // === LIVE ANIMATED OVERLAYS ===
    if (b.built) {
      if (b.type === 'rajadhani' && ownerEra >= 4) {
        // Era 4 Gunpowder Sovereign flickering entrance torch braziers!
        const fl = 0.8 + Math.sin(animTime * 16 + b.id) * 0.2;
        for (const [bx, by] of [[-26, 16], [26, 16]]) {
          const glow = ctx.createRadialGradient(sx + bx * z, sy + by * z, 1, sx + bx * z, sy + by * z, 11 * z * fl);
          glow.addColorStop(0, 'rgba(255, 224, 110, 0.85)');
          glow.addColorStop(0.55, 'rgba(255, 120, 28, 0.35)');
          glow.addColorStop(1, 'rgba(255, 80, 10, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(sx + bx * z, sy + by * z, 11 * z * fl, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (b.type === 'baoli') {
        const wPulse = Math.sin(animTime * 3.1 + b.id);
        ctx.strokeStyle = `rgba(185, 250, 248, ${0.46 + wPulse * 0.22})`;
        ctx.lineWidth = 1.5 * z;
        ctx.beginPath();
        ctx.ellipse(sx, sy - 4 * z, 15 * z + wPulse * 2 * z, 7.5 * z + wPulse * z, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (b.type === 'bandar') {
        // Warm harbor beacon lantern halo (real physics water laps around pilings beneath!)
        const lanGlow = ctx.createRadialGradient(sx, sy - 34 * z, 1, sx, sy - 34 * z, 18 * z);
        lanGlow.addColorStop(0, 'rgba(255, 224, 128, 0.55)');
        lanGlow.addColorStop(1, 'rgba(255, 160, 48, 0)');
        ctx.fillStyle = lanGlow;
        ctx.beginPath();
        ctx.arc(sx, sy - 34 * z, 18 * z, 0, Math.PI * 2);
        ctx.fill();
      }

      if (
        b.type === 'rajadhani' ||
        b.type === 'burj' ||
        b.type === 'sainik_shala' ||
        b.type === 'ashvashala' ||
        b.type === 'pilkhana' ||
        b.type === 'dhanush_shala' ||
        b.type === 'bandar'
      ) {
        const topOff =
          b.type === 'rajadhani'
            ? 98
            : b.type === 'burj'
              ? 88
              : b.type === 'pilkhana'
                ? 76
                : b.type === 'bandar'
                  ? 56
                  : 66;
        this.drawFlutteringBanner(
          ctx,
          sx + (b.type === 'rajadhani' ? 18 : 10) * z,
          sy - topOff * z,
          z,
          teamColor,
          civ.palette.accent,
          animTime,
          b.id,
          civ.architecture === 'maratha_bastion',
        );
      }

      if (b.type === 'topkhana' || b.type === 'lohakara') {
        const flicker = 0.78 + Math.sin(animTime * 15 + b.id) * 0.22;
        const fx = sx - 12 * z;
        const fy = sy - (b.type === 'topkhana' ? 20 : 14) * z;
        const glow = ctx.createRadialGradient(fx, fy, 1, fx, fy, 15 * z * flicker);
        glow.addColorStop(0, 'rgba(255, 220, 100, 0.8)');
        glow.addColorStop(0.5, 'rgba(255, 110, 30, 0.35)');
        glow.addColorStop(1, 'rgba(255, 80, 10, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(fx, fy, 15 * z * flicker, 0, Math.PI * 2);
        ctx.fill();

        for (let i = 0; i < 3; i++) {
          const cycle = (animTime * 0.45 + i * 0.33 + b.id * 0.17) % 1;
          const smX = sx + 14 * z + Math.sin(cycle * 5 + i) * 6 * z + cycle * 10 * z;
          const smY = sy - (b.type === 'topkhana' ? 62 : 46) * z - cycle * 28 * z;
          ctx.fillStyle = `rgba(195, 188, 178, ${(1 - cycle) * 0.36})`;
          ctx.beginPath();
          ctx.arc(smX, smY, (4.5 + cycle * 9.5) * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (b.garrisonedRelics > 0) {
        for (let i = 0; i < b.garrisonedRelics; i++) {
          const rx = sx + (i - (b.garrisonedRelics - 1) / 2) * 11 * z;
          const ry = sy - 76 * z + Math.sin(animTime * 3 + i) * 2.5 * z;
          ctx.fillStyle = 'rgba(255, 224, 96, 0.38)';
          ctx.beginPath();
          ctx.arc(rx, ry, 7 * z, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffe56b';
          ctx.beginPath();
          ctx.arc(rx, ry, 3.5 * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const hpRatio = b.hp / Math.max(1, b.maxHp);
      if (hpRatio < 0.55) {
        const flames = hpRatio < 0.3 ? 3 : 1;
        for (let i = 0; i < flames; i++) {
          const cycle = (animTime * 0.9 + i * 0.37 + b.id * 0.11) % 1;
          const fx = sx + (i - 1) * 15 * z;
          const fy = sy - 22 * z - cycle * 28 * z;
          ctx.fillStyle = `rgba(34, 30, 26, ${(1 - cycle) * 0.55})`;
          ctx.beginPath();
          ctx.arc(fx + cycle * 10 * z, fy, (5.5 + cycle * 10) * z, 0, Math.PI * 2);
          ctx.fill();
          if (hpRatio < 0.42) {
            const flH = (10 + Math.sin(animTime * 19 + i * 3) * 3.5) * z;
            ctx.fillStyle = '#ff6b1a';
            ctx.beginPath();
            ctx.moveTo(fx - 5.5 * z, sy - 18 * z);
            ctx.quadraticCurveTo(fx, sy - 18 * z - flH * 1.4, fx + 5.5 * z, sy - 18 * z);
            ctx.fill();
            ctx.fillStyle = '#ffe566';
            ctx.beginPath();
            ctx.moveTo(fx - 2.8 * z, sy - 18 * z);
            ctx.quadraticCurveTo(fx, sy - 18 * z - flH * 0.85, fx + 2.8 * z, sy - 18 * z);
            ctx.fill();
          }
        }
      }
    }

    // Building labels drawn on post-entity pass in renderer.ts so never occluded behind roofs
    if (selected || hovered || !b.built || b.hp < b.maxHp) {
      const barW = Math.max(38, hw * 1.1);
      const topH = b.type === 'rajadhani' || b.type === 'burj' ? 96 : b.type === 'wall' ? 42 : 70;
      this.drawHealthBar(ctx, sx, sy - topH * z, barW, b.hp / b.maxHp, !b.built ? b.buildProgress : undefined);
    }

    ctx.restore();
  }

  private drawRichFarm(
    ctx: CanvasRenderingContext2D,
    b: BuildingState,
    sx: number,
    sy: number,
    z: number,
    animTime: number,
    selected: boolean,
    hovered: boolean,
    isIrrigated: boolean,
  ): void {
    const hw = TILE_W * 0.94 * z;
    const hh = TILE_H * 0.94 * z;
    ctx.save();

    ctx.fillStyle = '#6c502b';
    ctx.beginPath();
    ctx.moveTo(sx, sy - hh);
    ctx.lineTo(sx + hw, sy);
    ctx.lineTo(sx, sy + hh);
    ctx.lineTo(sx - hw, sy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffe066' : hovered ? '#d9f2a8' : '#4a351c';
    ctx.lineWidth = selected ? 2.4 : 1.5;
    ctx.stroke();

    ctx.fillStyle = isIrrigated ? '#425627' : '#5c4424';
    ctx.beginPath();
    ctx.moveTo(sx, sy - hh * 0.86);
    ctx.lineTo(sx + hw * 0.86, sy);
    ctx.lineTo(sx, sy + hh * 0.86);
    ctx.lineTo(sx - hw * 0.86, sy);
    ctx.closePath();
    ctx.fill();

    if (b.built) {
      const fullness = Math.max(0.18, (b.farmFoodLeft ?? 350) / 350);
      const sway = Math.sin(animTime * 2.2 + b.id) * 1.6 * z;

      if (isIrrigated) {
        ctx.strokeStyle = 'rgba(78, 212, 218, 0.78)';
        ctx.lineWidth = Math.max(1.3, 2.3 * z);
        ctx.beginPath();
        ctx.moveTo(sx - hw * 0.42, sy - hh * 0.42);
        ctx.lineTo(sx + hw * 0.42, sy + hh * 0.42);
        ctx.moveTo(sx + hw * 0.42, sy - hh * 0.42);
        ctx.lineTo(sx - hw * 0.42, sy + hh * 0.42);
        ctx.stroke();
      }

      for (let row = -3; row <= 3; row++) {
        const frac = row * 0.21;
        const x0 = sx + hw * (-0.42 + frac * 0.52);
        const y0 = sy + hh * (frac * 0.52 - 0.36);
        const x1 = sx + hw * (0.42 + frac * 0.52);
        const y1 = sy + hh * (frac * 0.52 + 0.36);

        ctx.strokeStyle = isIrrigated ? '#88c840' : '#bc9f3b';
        ctx.lineWidth = Math.max(1.5, 3.2 * z * fullness);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        ctx.strokeStyle = isIrrigated ? '#d8ec68' : '#ebd062';
        ctx.lineWidth = Math.max(1, 1.5 * z);
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4;
          const gx = x0 + (x1 - x0) * t;
          const gy = y0 + (y1 - y0) * t;
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + sway, gy - 5.5 * z * fullness);
          ctx.stroke();
        }
      }
    }

    if (selected || b.hp < b.maxHp) {
      this.drawHealthBar(ctx, sx, sy - hh - 8 * z, 40 * z, b.hp / b.maxHp);
    }
    ctx.restore();
  }

  private bakeBuildingSprite(
    type: BuildingTypeId,
    size: number,
    arch: ArchitectureStyle,
    palette: { primary: string; accent: string; stone: string; roof: string; banner: string },
    teamColor: string,
    stage: number,
    gateOpen: boolean,
  ): CachedSprite {
    const padX = 86;
    const padTop = 132;
    const padBot = 62;
    const w = Math.ceil(TILE_W * size + padX * 2);
    const h = Math.ceil(TILE_H * size + padTop + padBot);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const cx = w * 0.5;
    const cy = padTop + TILE_H * size * 0.45;
    const hw = TILE_W * size * 0.46;
    const hh = TILE_H * size * 0.46;

    // Ground directional cast drop-shadow
    ctx.fillStyle = 'rgba(12, 8, 5, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx + 15, cy + 6, hw * 1.08, hh * 0.94, 0.14, 0, Math.PI * 2);
    ctx.fill();

    if (stage < 4) {
      const frac = 0.25 + stage * 0.22;
      const baseH = (type === 'rajadhani' ? 48 : type === 'burj' ? 52 : 28) * frac;
      this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, baseH, palette.stone, arch);
      ctx.strokeStyle = '#c89b52';
      ctx.lineWidth = 2.4;
      for (const ox of [-hw * 0.85, -hw * 0.25, hw * 0.25, hw * 0.85]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox, cy + hh * 0.3);
        ctx.lineTo(cx + ox, cy - baseH - 24);
        ctx.stroke();
      }
      ctx.strokeStyle = '#a87d38';
      ctx.lineWidth = 1.6;
      for (let row = 0; row < 2; row++) {
        const ry = cy - baseH * 0.5 - row * 12;
        ctx.beginPath();
        ctx.moveTo(cx - hw * 0.88, ry);
        ctx.lineTo(cx + hw * 0.88, ry);
        ctx.stroke();
      }
      // Apply subtle weathered stone/terracotta micro-grain across the entire baked building!
    const grain = this.getStoneGrain(ctx);
    if (grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    return { canvas, anchorX: cx, anchorY: cy };
    }

    if (type === 'baoli') {
      this.bakeBaoliStepwell(ctx, cx, cy, hw, hh, palette, teamColor);
    } else if (type === 'wall') {
      this.bakeDurgaWall(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'gate') {
      this.bakeDurgaGate(ctx, cx, cy, hw, hh, palette, teamColor, arch, gateOpen);
    } else if (type === 'burj') {
      this.bakeBurjTower(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'rajadhani') {
      this.bakeRajadhaniCitadel(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'pilkhana') {
      this.bakePilkhana(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'bazaar') {
      this.bakeBazaar(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'topkhana') {
      this.bakeTopkhana(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else if (type === 'mandir') {
      this.bakeMandir(ctx, cx, cy, hw, hh, palette, teamColor, arch);
    } else {
      this.bakeCivicOrMilitaryHall(ctx, type, cx, cy, hw, hh, palette, teamColor, arch);
    }

    // Apply subtle weathered stone/terracotta micro-grain across the entire baked building!
    const grain = this.getStoneGrain(ctx);
    if (grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    return { canvas, anchorX: cx, anchorY: cy };
  }

  private drawMasonryIsoBox(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    height: number,
    stoneColor: string,
    arch: ArchitectureStyle,
  ): void {
    // Rich architectural stone tones (Mughals use deep Agra Red Sandstone!)
    const baseStone = arch === 'mughal_pietradura' ? '#b85b44' : stoneColor;

    // Sunlit Left Wall
    const gradL = ctx.createLinearGradient(cx - hw, cy - height, cx, cy + hh);
    gradL.addColorStop(0, shadeColor(baseStone, 14));
    gradL.addColorStop(1, shadeColor(baseStone, -18));
    ctx.fillStyle = gradL;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx, cy + hh - height);
    ctx.lineTo(cx - hw, cy - height);
    ctx.closePath();
    ctx.fill();

    // Shaded Right Wall
    const gradR = ctx.createLinearGradient(cx, cy - height, cx + hw, cy + hh);
    gradR.addColorStop(0, shadeColor(baseStone, -24));
    gradR.addColorStop(1, shadeColor(baseStone, -52));
    ctx.fillStyle = gradR;
    ctx.beginPath();
    ctx.moveTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx, cy + hh - height);
    ctx.lineTo(cx + hw, cy - height);
    ctx.closePath();
    ctx.fill();

    // Ashlar stone masonry horizontal & staggered vertical block courses!
    ctx.strokeStyle = 'rgba(24, 16, 10, 0.26)';
    ctx.lineWidth = 0.9;
    const courses = Math.max(2, Math.floor(height / 7.2));
    for (let i = 1; i < courses; i++) {
      const yOff = (i / courses) * height;
      ctx.beginPath();
      ctx.moveTo(cx - hw, cy - yOff);
      ctx.lineTo(cx, cy + hh - yOff);
      ctx.lineTo(cx + hw, cy - yOff);
      ctx.stroke();

      // Subtle staggered vertical ashlar joints for real carved stonework feel
      const yNext = ((i - 1) / courses) * height;
      const cols = Math.max(2, Math.floor(hw / 14));
      for (let c = 1; c < cols; c++) {
        const f = (c + (i % 2 === 0 ? 0.25 : -0.25)) / cols;
        if (f <= 0.08 || f >= 0.92) continue;
        // Left sunlit wall joint
        const lx = cx - hw + hw * f;
        const lyTop = cy - yOff + hh * f;
        const lyBot = cy - yNext + hh * f;
        ctx.beginPath();
        ctx.moveTo(lx, lyTop);
        ctx.lineTo(lx, lyBot);
        ctx.stroke();
        // Right shaded wall joint
        const rx = cx + hw * f;
        const ryTop = cy + hh - yOff - hh * f;
        const ryBot = cy + hh - yNext - hh * f;
        ctx.beginPath();
        ctx.moveTo(rx, ryTop);
        ctx.lineTo(rx, ryBot);
        ctx.stroke();
      }
    }

    // Sunlit bevel edge along the front vertical corner (crisp 3D architectural edge!)
    ctx.strokeStyle = 'rgba(255, 240, 206, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + hh - height);
    ctx.lineTo(cx, cy + hh);
    ctx.stroke();

    // Dark recessed shadow directly under overhanging roof Chajja eave!
    ctx.fillStyle = 'rgba(16, 10, 6, 0.34)';
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - height);
    ctx.lineTo(cx, cy + hh - height);
    ctx.lineTo(cx + hw, cy - height);
    ctx.lineTo(cx + hw, cy - height + 4.5);
    ctx.lineTo(cx, cy + hh - height + 4.5);
    ctx.lineTo(cx - hw, cy - height + 4.5);
    ctx.closePath();
    ctx.fill();

    // Top Roof Terrace with carved geometric stone inlay & subtle parapet border
    ctx.fillStyle = shadeColor(baseStone, 18);
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh - height);
    ctx.lineTo(cx + hw, cy - height);
    ctx.lineTo(cx, cy + hh - height);
    ctx.lineTo(cx - hw, cy - height);
    ctx.closePath();
    ctx.fill();

    // Inner recessed roof terrace courtyard tile border (breaks up flat roofs cleanly!)
    if (hw >= 28) {
      ctx.fillStyle = shadeColor(baseStone, 6);
      ctx.beginPath();
      ctx.moveTo(cx, cy - hh * 0.78 - height);
      ctx.lineTo(cx + hw * 0.78, cy - height);
      ctx.lineTo(cx, cy + hh * 0.78 - height);
      ctx.lineTo(cx - hw * 0.78, cy - height);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 22, 14, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Carved lotus parapet merlons along front eaves on grand roofs
      ctx.fillStyle = shadeColor(baseStone, 28);
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        const lx = cx - hw + hw * t;
        const ly = cy - height + hh * t;
        const rx = cx + hw * t;
        const ry = cy + hh - height - hh * t;
        ctx.fillRect(lx - 2, ly - 3.5, 4, 3.5);
        ctx.fillRect(rx - 2, ry - 3.5, 4, 3.5);
      }
    }

    // Subtle soft ambient occlusion rim instead of harsh cartoon black lines!
    ctx.strokeStyle = 'rgba(32, 22, 14, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx + hw, cy);
    ctx.stroke();

    // Base ground contact ambient-occlusion moss/weathering gradient along foundation plinth!
    const baseAo = ctx.createLinearGradient(cx, cy + hh - 7, cx, cy + hh + 2);
    baseAo.addColorStop(0, 'rgba(38, 36, 22, 0)');
    baseAo.addColorStop(1, 'rgba(32, 28, 16, 0.42)');
    ctx.fillStyle = baseAo;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - 6);
    ctx.lineTo(cx, cy + hh - 6);
    ctx.lineTo(cx + hw, cy - 6);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fill();

    // Mughal white Makrana marble Pietra Dura trim vs carved sandstone Chajja eave!
    ctx.strokeStyle =
      arch === 'mughal_pietradura' ? '#f5efe2' : shadeColor(baseStone, 34);
    ctx.lineWidth = arch === 'mughal_pietradura' ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - hw - 1.5, cy - height);
    ctx.lineTo(cx, cy + hh - height + 1);
    ctx.lineTo(cx + hw + 1.5, cy - height);
    ctx.stroke();
  }

  /** Draw row of recessed Indian cusped/pointed arches or warm lit Jali windows along a wall */
  private drawWallArcade(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    count: number,
    archH: number,
    trimColor: string,
    warmGlow = false,
  ): void {
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const ax = x0 + (x1 - x0) * f;
      const ay = y0 + (y1 - y0) * f;
      const w = Math.max(6, (Math.hypot(x1 - x0, y1 - y0) / count) * 0.52);
      ctx.fillStyle = warmGlow ? '#d48224' : '#21160f';
      ctx.beginPath();
      ctx.moveTo(ax - w * 0.5, ay);
      ctx.lineTo(ax - w * 0.5, ay - archH * 0.6);
      ctx.quadraticCurveTo(ax, ay - archH * 1.15, ax + w * 0.5, ay - archH * 0.6);
      ctx.lineTo(ax + w * 0.5, ay);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  private drawArchedPortal(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    trimColor: string,
    pointed = true,
  ): void {
    // Decorative sandstone spandrel arch frame
    ctx.fillStyle = 'rgba(255, 240, 200, 0.16)';
    ctx.fillRect(x - w * 0.62, y - h * 1.12, w * 1.24, h * 1.12);
    // Deep recessed alcove with subtle warm interior brass-lamp bounce!
    const archGrad = ctx.createLinearGradient(x, y - h, x, y);
    archGrad.addColorStop(0, '#140c08');
    archGrad.addColorStop(0.65, '#2b1a10');
    archGrad.addColorStop(1, '#5c3318');
    ctx.fillStyle = archGrad;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.5, y);
    ctx.lineTo(x - w * 0.5, y - h * 0.56);
    if (pointed) {
      ctx.quadraticCurveTo(x - w * 0.35, y - h, x, y - h * 1.1);
      ctx.quadraticCurveTo(x + w * 0.35, y - h, x + w * 0.5, y - h * 0.56);
    } else {
      ctx.arc(x, y - h * 0.56, w * 0.5, Math.PI, 0);
    }
    ctx.lineTo(x + w * 0.5, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  private drawCivDomeOrSpire(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    radius: number,
    arch: ArchitectureStyle,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
  ): void {
    if (arch === 'dravidian_gopuram') {
      // Sculpted Thanjavur Granite Pyramidal Vimana / Gopuram (authentic warm carved stone tiers!)
      for (let t = 0; t < 4; t++) {
        const w = radius * (1.28 - t * 0.25);
        const h = w * 0.48;
        const y = baseY - t * 7.2;
        const tierCol = shadeColor(palette.stone, t % 2 === 0 ? 4 : -14);
        this.drawMasonryIsoBox(ctx, cx, y + 3, w, h, 5.5, tierCol, 'rajput_chhatri');
      }
      // Barrel-vaulted Shala crown + golden Kalasha pots
      ctx.fillStyle = '#d4a037';
      ctx.strokeStyle = '#5e3c08';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, baseY - 29, radius * 0.45, radius * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.arc(cx, baseY - 34, 3.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (arch === 'mughal_pietradura' || arch === 'sultanate_dome') {
      // Bulbous white Makrana Marble or ribbed Sultanate Turquoise Dome!
      const domeGrad = ctx.createRadialGradient(
        cx - radius * 0.35,
        baseY - radius * 0.92,
        2,
        cx,
        baseY - radius * 0.5,
        radius * 1.25,
      );
      if (arch === 'mughal_pietradura') {
        domeGrad.addColorStop(0, '#ffffff');
        domeGrad.addColorStop(0.62, '#efe7d6');
        domeGrad.addColorStop(1, '#b5aa96');
      } else {
        domeGrad.addColorStop(0, '#6be0ce');
        domeGrad.addColorStop(0.58, palette.roof);
        domeGrad.addColorStop(1, '#0e3b35');
      }
      // Circular stone drum base
      ctx.fillStyle = arch === 'mughal_pietradura' ? '#e6decb' : shadeColor(palette.stone, -10);
      ctx.fillRect(cx - radius * 0.82, baseY - 4, radius * 1.64, 6);

      ctx.fillStyle = domeGrad;
      ctx.strokeStyle = 'rgba(34, 24, 16, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - radius * 0.84, baseY - 2);
      ctx.quadraticCurveTo(cx - radius * 1.22, baseY - radius * 0.9, cx, baseY - radius * 1.48);
      ctx.quadraticCurveTo(cx + radius * 1.22, baseY - radius * 0.9, cx + radius * 0.84, baseY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden lotus-crest finial spire
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - radius * 1.46);
      ctx.lineTo(cx, baseY - radius * 2.02);
      ctx.stroke();
      ctx.fillStyle = '#ffe169';
      ctx.beginPath();
      ctx.arc(cx, baseY - radius * 1.74, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (arch === 'rajput_chhatri') {
      // Pillared Sandstone Chhatri Pavilion with fluted dome & curved eaves!
      ctx.strokeStyle = '#ebd0a0';
      ctx.lineWidth = 2.2;
      for (const ox of [-radius * 0.58, 0, radius * 0.58]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox, baseY + 1);
        ctx.lineTo(cx + ox, baseY - 11);
        ctx.stroke();
      }
      ctx.fillStyle = palette.roof;
      ctx.beginPath();
      ctx.ellipse(cx, baseY - 11, radius * 0.98, radius * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      const chGrad = ctx.createRadialGradient(cx - 3, baseY - 18, 2, cx, baseY - 12, radius);
      chGrad.addColorStop(0, '#f5d6a0');
      chGrad.addColorStop(1, '#b5844c');
      ctx.fillStyle = chGrad;
      ctx.strokeStyle = '#5c3c18';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, baseY - 12, radius * 0.68, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath();
      ctx.arc(cx, baseY - 13 - radius * 0.72, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (arch === 'maratha_bastion') {
      // Sloped terracotta Maratha Wada pitched timber roof with carved ridge & finial!
      ctx.fillStyle = palette.roof;
      ctx.strokeStyle = '#401e0a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - radius * 1.12);
      ctx.lineTo(cx + radius * 1.24, baseY + 2);
      ctx.lineTo(cx, baseY + radius * 0.56);
      ctx.lineTo(cx - radius * 1.24, baseY + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Shaded right roof slope
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.beginPath();
      ctx.moveTo(cx, baseY - radius * 1.12);
      ctx.lineTo(cx + radius * 1.24, baseY + 2);
      ctx.lineTo(cx, baseY + radius * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.arc(cx, baseY - radius * 1.16, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Vijayanagara Hampi Lotus-Mahal Stepped Pavilion!
      ctx.fillStyle = palette.roof;
      ctx.strokeStyle = '#3c141d';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - radius * 1.25);
      ctx.lineTo(cx + radius * 1.12, baseY + 1);
      ctx.lineTo(cx, baseY + radius * 0.48);
      ctx.lineTo(cx - radius * 1.12, baseY + 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - radius * 1.52);
      ctx.lineTo(cx + radius * 0.52, baseY - radius * 0.62);
      ctx.lineTo(cx - radius * 0.52, baseY - radius * 0.62);
      ctx.closePath();
      ctx.fill();
    }
  }

  private bakeRajadhaniCitadel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    // Broad grand citadel podium with pillared lower arcades!
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 18, palette.stone, arch);
    this.drawWallArcade(ctx, cx - hw * 0.9, cy + hh * 0.08, cx - hw * 0.1, cy + hh * 0.9, 3, 10, palette.accent, false);
    this.drawWallArcade(ctx, cx + hw * 0.1, cy + hh * 0.9, cx + hw * 0.9, cy + hh * 0.08, 3, 10, palette.accent, false);

    // Upper central imperial durbar hall!
    this.drawMasonryIsoBox(ctx, cx, cy - 18, hw * 0.66, hh * 0.66, 30, palette.stone, arch);
    this.drawWallArcade(ctx, cx - hw * 0.58, cy - 16, cx - hw * 0.06, cy + hh * 0.58 - 16, 2, 11, palette.accent, true);
    this.drawWallArcade(ctx, cx + hw * 0.06, cy + hh * 0.58 - 16, cx + hw * 0.58, cy - 16, 2, 11, palette.accent, false);

    // Grand Arched Royal Gateway with crimson ceremonial steps
    this.drawArchedPortal(ctx, cx - hw * 0.45, cy + hh * 0.5, 19, 24, '#ffd54f', true);
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.53, cy + hh * 0.5);
    ctx.lineTo(cx - hw * 0.37, cy + hh * 0.5);
    ctx.lineTo(cx - hw * 0.32, cy + hh * 0.66);
    ctx.lineTo(cx - hw * 0.58, cy + hh * 0.66);
    ctx.closePath();
    ctx.fill();

    // Flanking slender corner minarets / sandstone chhatri towers!
    for (const [ox, oy] of [[-hw * 0.78, -6], [hw * 0.78, -6]]) {
      this.drawMasonryIsoBox(ctx, cx + ox, cy + oy, 11, 6, 38, palette.stone, arch);
      this.drawCivDomeOrSpire(ctx, cx + ox, cy + oy - 38, 8.5, arch, palette, teamColor);
    }

    // Majestic Imperial Central Crown!
    this.drawCivDomeOrSpire(ctx, cx, cy - 48, 22, arch, palette, teamColor);

    // Team-color imperial frieze ribbon
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.66, cy - 47);
    ctx.lineTo(cx, cy + hh * 0.66 - 47);
    ctx.lineTo(cx + hw * 0.66, cy - 47);
    ctx.stroke();
  }

  private bakeBaoliStepwell(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { stone: string; accent: string; roof: string },
    teamColor: string,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 9, palette.stone, 'rajput_chhatri');

    const tiers = [0.85, 0.68, 0.52];
    for (let i = 0; i < tiers.length; i++) {
      const f = tiers[i];
      ctx.fillStyle = shadeColor(palette.stone, -16 * (i + 1));
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8 - hh * f);
      ctx.lineTo(cx + hw * f, cy - 8);
      ctx.lineTo(cx, cy - 8 + hh * f);
      ctx.lineTo(cx - hw * f, cy - 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(26, 18, 12, 0.42)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const poolGrad = ctx.createRadialGradient(cx, cy - 6, 3, cx, cy - 6, hw * 0.48);
    poolGrad.addColorStop(0, '#54ebe8');
    poolGrad.addColorStop(0.62, '#1ea0a8');
    poolGrad.addColorStop(1, '#0f5c68');
    ctx.fillStyle = poolGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7 - hh * 0.44);
    ctx.lineTo(cx + hw * 0.44, cy - 7);
    ctx.lineTo(cx, cy - 7 + hh * 0.44);
    ctx.lineTo(cx - hw * 0.44, cy - 7);
    ctx.closePath();
    ctx.fill();

    // Crisscrossing Chand Baori staircase geometry
    ctx.strokeStyle = shadeColor(palette.stone, 8);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.6, cy - 8);
    ctx.lineTo(cx - hw * 0.22, cy - 8 - hh * 0.28);
    ctx.moveTo(cx + hw * 0.6, cy - 8);
    ctx.lineTo(cx + hw * 0.22, cy - 8 - hh * 0.28);
    ctx.stroke();

    // Corner domed sandstone Chhatri kiosks
    for (const [ox, oy] of [[0, -hh * 0.86], [hw * 0.86, 0], [-hw * 0.86, 0]]) {
      ctx.fillStyle = shadeColor(palette.stone, 12);
      ctx.fillRect(cx + ox - 4, cy + oy - 19, 8, 12);
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy - 19, 5.2, Math.PI, 0);
      ctx.fill();
    }
  }

  private bakePilkhana(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 34, palette.stone, arch);
    this.drawArchedPortal(ctx, cx - hw * 0.52, cy + hh * 0.44, 21, 25, teamColor, false);
    this.drawArchedPortal(ctx, cx - hw * 0.12, cy + hh * 0.74, 21, 25, teamColor, false);
    this.drawArchedPortal(ctx, cx + hw * 0.44, cy + hh * 0.5, 21, 25, teamColor, false);

    this.drawCivDomeOrSpire(ctx, cx - hw * 0.36, cy - 35, 13, arch, palette, teamColor);
    this.drawCivDomeOrSpire(ctx, cx, cy - 38, 18, arch, palette, teamColor);
    this.drawCivDomeOrSpire(ctx, cx + hw * 0.36, cy - 35, 13, arch, palette, teamColor);
  }

  private bakeBazaar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 10, palette.stone, arch);
    this.drawMasonryIsoBox(ctx, cx - hw * 0.2, cy - hh * 0.25 - 10, hw * 0.52, hh * 0.48, 22, palette.stone, arch);
    this.drawCivDomeOrSpire(ctx, cx - hw * 0.2, cy - hh * 0.25 - 32, 12, arch, palette, teamColor);

    const stalls: Array<[number, number, string, string]> = [
      [-hw * 0.4, 6, '#d94c26', '#ffd257'],
      [hw * 0.34, 2, '#1e6e8c', '#f5e1b8'],
      [0, hh * 0.34, teamColor, '#fff0c2'],
    ];
    for (const [ox, oy, c1, c2] of stalls) {
      const sx = cx + ox;
      const sy = cy + oy - 10;
      ctx.strokeStyle = '#5c3c1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx - 13, sy);
      ctx.lineTo(sx - 13, sy - 15);
      ctx.moveTo(sx + 13, sy);
      ctx.lineTo(sx + 13, sy - 15);
      ctx.stroke();

      ctx.fillStyle = c1;
      ctx.strokeStyle = '#331d0c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 24);
      ctx.lineTo(sx + 17, sy - 12);
      ctx.lineTo(sx, sy - 5);
      ctx.lineTo(sx - 17, sy - 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = c2;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx - 8, sy - 18);
      ctx.lineTo(sx + 8, sy - 9);
      ctx.stroke();

      ctx.fillStyle = '#d4a65a';
      ctx.beginPath();
      ctx.arc(sx - 5, sy - 2, 3.8, 0, Math.PI * 2);
      ctx.arc(sx + 3, sy - 1, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private bakeTopkhana(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    // Rich warm brick & foundry stone walls (now properly shaded, never black!)
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 28, shadeColor(palette.stone, -14), arch);
    this.drawArchedPortal(ctx, cx - hw * 0.36, cy + hh * 0.46, 19, 20, '#ff9d3b', false);
    ctx.fillStyle = '#ff7b1c';
    ctx.beginPath();
    ctx.arc(cx - hw * 0.36, cy + hh * 0.46 - 7, 6.5, 0, Math.PI * 2);
    ctx.fill();

    // Tall brick foundry blast-furnace chimney!
    ctx.fillStyle = '#8b4a30';
    ctx.strokeStyle = '#3a1d11';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + 5, cy - 26);
    ctx.lineTo(cx + 24, cy - 26);
    ctx.lineTo(cx + 20, cy - 64);
    ctx.lineTo(cx + 9, cy - 64);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2d2621';
    ctx.beginPath();
    ctx.ellipse(cx + 14.5, cy - 64, 5.5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brass cannon barrel + pyramid of iron cannonballs in yard!
    ctx.strokeStyle = '#e0b044';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(cx + 10, cy + hh * 0.56);
    ctx.lineTo(cx + 29, cy + hh * 0.46);
    ctx.stroke();
    ctx.fillStyle = '#2b2826';
    for (const [bx, by] of [[10, 12], [16, 12], [13, 8]]) {
      ctx.beginPath();
      ctx.arc(cx + bx, cy + hh * 0.42 + by, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    this.drawCivDomeOrSpire(ctx, cx - 15, cy - 30, 14, arch, palette, teamColor);
  }

  private bakeMandir(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw, hh, 12, palette.stone, arch);
    this.drawMasonryIsoBox(ctx, cx, cy - 12, hw * 0.72, hh * 0.72, 22, palette.stone, arch);
    this.drawArchedPortal(ctx, cx - hw * 0.34, cy + hh * 0.34 - 12, 14, 18, '#ffd54f', true);

    if (arch === 'sultanate_dome' || arch === 'mughal_pietradura') {
      this.drawCivDomeOrSpire(ctx, cx, cy - 34, 19, arch, palette, teamColor);
      for (const ox of [-hw * 0.65, hw * 0.65]) {
        ctx.fillStyle = palette.stone;
        ctx.strokeStyle = '#382a1e';
        ctx.lineWidth = 1;
        ctx.fillRect(cx + ox - 3.5, cy - 54, 7, 38);
        ctx.strokeRect(cx + ox - 3.5, cy - 54, 7, 38);
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.arc(cx + ox, cy - 56, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      for (let t = 0; t < 5; t++) {
        const w = 23 - t * 3.8;
        const y = cy - 34 - t * 7.5;
        ctx.fillStyle = t % 2 === 0 ? shadeColor(palette.stone, 12) : palette.accent;
        ctx.strokeStyle = 'rgba(42, 28, 12, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, y - w * 0.48);
        ctx.lineTo(cx + w, y);
        ctx.lineTo(cx, y + w * 0.48);
        ctx.lineTo(cx - w, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#ffe052';
      ctx.beginPath();
      ctx.arc(cx, cy - 73, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private bakeBurjTower(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw * 1.05, hh * 1.05, 16, palette.stone, arch);
    this.drawMasonryIsoBox(ctx, cx, cy - 16, hw * 0.78, hh * 0.78, 42, palette.stone, arch);
    // Warm sandstone/basalt cantilevered parapet (fixed: never black!)
    this.drawMasonryIsoBox(ctx, cx, cy - 58, hw * 0.98, hh * 0.98, 9, shadeColor(palette.stone, 12), arch);
    ctx.fillStyle = '#1d140e';
    ctx.fillRect(cx - hw * 0.42, cy - 42, 3.2, 10);
    ctx.fillRect(cx + hw * 0.35, cy - 42, 3.2, 10);
    this.drawCivDomeOrSpire(ctx, cx, cy - 67, 11.5, arch, palette, teamColor);
  }

  private bakeDurgaWall(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { stone: string; accent: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    this.drawMasonryIsoBox(ctx, cx, cy, hw * 0.96, hh * 0.96, 26, palette.stone, arch);
    ctx.fillStyle = shadeColor(palette.stone, 14);
    ctx.strokeStyle = '#33261a';
    ctx.lineWidth = 1;
    for (const [ox, oy] of [[-hw * 0.52, -3], [0, hh * 0.48], [hw * 0.52, -3]]) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy - 28 + oy, 4.5, Math.PI, 0);
      ctx.lineTo(cx + ox + 4.5, cy - 24 + oy);
      ctx.lineTo(cx + ox - 4.5, cy - 24 + oy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.9, cy - 24);
    ctx.lineTo(cx, cy + hh * 0.9 - 24);
    ctx.lineTo(cx + hw * 0.9, cy - 24);
    ctx.stroke();
  }

  private bakeDurgaGate(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { stone: string; accent: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
    open: boolean,
  ): void {
    this.drawMasonryIsoBox(ctx, cx - hw * 0.52, cy, hw * 0.42, hh * 0.48, 36, palette.stone, arch);
    this.drawMasonryIsoBox(ctx, cx + hw * 0.52, cy, hw * 0.42, hh * 0.48, 36, palette.stone, arch);
    this.drawMasonryIsoBox(ctx, cx, cy - 24, hw * 0.66, hh * 0.42, 12, shadeColor(palette.stone, 8), arch);

    if (!open) {
      ctx.fillStyle = '#4e2e18';
      ctx.fillRect(cx - 14, cy - 22, 28, 25);
      for (let gx = -9; gx <= 9; gx += 6) {
        for (let gy = -17; gy <= -2; gy += 6) {
          ctx.fillStyle = '#e5dcc8';
          ctx.beginPath();
          ctx.arc(cx + gx, cy + gy, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.strokeStyle = teamColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 14, cy - 22, 28, 25);
    } else {
      ctx.fillStyle = 'rgba(20, 14, 10, 0.35)';
      ctx.fillRect(cx - 13, cy - 19, 26, 20);
      ctx.fillStyle = '#4e2e18';
      ctx.fillRect(cx - 16, cy - 21, 5, 22);
      ctx.fillRect(cx + 11, cy - 21, 5, 22);
    }
  }

  private bakeCivicOrMilitaryHall(
    ctx: CanvasRenderingContext2D,
    type: BuildingTypeId,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamColor: string,
    arch: ArchitectureStyle,
  ): void {
    if (type === 'grama') {
      // Multi-part picturesque Indian village Grama house with shaded timber veranda & sculpted terracotta roof!
      this.drawMasonryIsoBox(ctx, cx, cy, hw * 0.88, hh * 0.88, 19, palette.stone, arch);
      this.drawArchedPortal(ctx, cx - hw * 0.36, cy + hh * 0.4, 11, 13, palette.accent, false);
      this.drawWallArcade(ctx, cx + hw * 0.1, cy + hh * 0.72, cx + hw * 0.75, cy + hh * 0.12, 2, 8, palette.accent, true);

      // Deep overhanging roof drop-shadow cast onto plaster walls
      ctx.fillStyle = 'rgba(18, 10, 6, 0.38)';
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.92, cy - 15);
      ctx.lineTo(cx, cy - 14 + hh * 0.94);
      ctx.lineTo(cx + hw * 0.92, cy - 15);
      ctx.lineTo(cx + hw * 0.92, cy - 11);
      ctx.lineTo(cx, cy - 10 + hh * 0.94);
      ctx.lineTo(cx - hw * 0.92, cy - 11);
      ctx.closePath();
      ctx.fill();

      // Sunlit Left & Shaded Right Terracotta Tiled Slopes (rich 3D volumetric hipped roof!)
      const apexY = cy - 19 - hh - 11;
      const roofLeft = ctx.createLinearGradient(cx - hw, cy - 17, cx, apexY);
      roofLeft.addColorStop(0, shadeColor(palette.roof, -10));
      roofLeft.addColorStop(0.65, shadeColor(palette.roof, 18));
      roofLeft.addColorStop(1, shadeColor(palette.roof, 28));
      ctx.fillStyle = roofLeft;
      ctx.beginPath();
      ctx.moveTo(cx, apexY);
      ctx.lineTo(cx, cy - 17 + hh * 1.04);
      ctx.lineTo(cx - hw * 1.04, cy - 17);
      ctx.closePath();
      ctx.fill();

      const roofRight = ctx.createLinearGradient(cx, apexY, cx + hw, cy - 17);
      roofRight.addColorStop(0, shadeColor(palette.roof, -6));
      roofRight.addColorStop(1, shadeColor(palette.roof, -42));
      ctx.fillStyle = roofRight;
      ctx.beginPath();
      ctx.moveTo(cx, apexY);
      ctx.lineTo(cx + hw * 1.04, cy - 17);
      ctx.lineTo(cx, cy - 17 + hh * 1.04);
      ctx.closePath();
      ctx.fill();

      // Sculpted terracotta tile courses & sun-caught roof ribs!
      ctx.strokeStyle = 'rgba(34, 16, 8, 0.28)';
      ctx.lineWidth = 0.95;
      for (let t = 1; t <= 4; t++) {
        const f = t / 5;
        const rxL = cx - hw * 1.04 * f;
        const rxR = cx + hw * 1.04 * f;
        const rySide = apexY + (cy - 17 - apexY) * f;
        const ryFront = apexY + (cy - 17 + hh * 1.04 - apexY) * f;
        ctx.beginPath();
        ctx.moveTo(rxL, rySide);
        ctx.lineTo(cx, ryFront);
        ctx.lineTo(rxR, rySide);
        ctx.stroke();
      }

      // Sunlit carved timber ridge + golden Kalasha roof finial + team eave trim!
      ctx.strokeStyle = 'rgba(255, 224, 168, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, apexY);
      ctx.lineTo(cx, cy - 17 + hh * 1.04);
      ctx.stroke();

      ctx.fillStyle = '#f2c94c';
      ctx.beginPath();
      ctx.arc(cx, apexY - 2, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = teamColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 1.02, cy - 17);
      ctx.lineTo(cx, cy - 17 + hh * 1.02);
      ctx.lineTo(cx + hw * 1.02, cy - 17);
      ctx.stroke();
      return;
    }

    // Military & Civic Halls — asymmetrical main pavilion + courtyard wall + side turret/awning!
    this.drawMasonryIsoBox(ctx, cx - hw * 0.12, cy - hh * 0.1, hw * 0.86, hh * 0.86, 26, palette.stone, arch);
    this.drawArchedPortal(ctx, cx - hw * 0.45, cy + hh * 0.36, 15, 18, palette.accent, true);
    this.drawWallArcade(ctx, cx - hw * 0.04, cy + hh * 0.62, cx + hw * 0.68, cy - hh * 0.02, 2, 11, palette.accent, type === 'lohakara');

    // Roof parapet trim + Civilization architectural crown
    this.drawCivDomeOrSpire(ctx, cx - hw * 0.12, cy - hh * 0.1 - 26, 15, arch, palette, teamColor);

    // Side corner chhatri / turret bastion for rich silhouette!
    this.drawMasonryIsoBox(ctx, cx + hw * 0.48, cy - hh * 0.25, 11, 6, 30, palette.stone, arch);
    this.drawCivDomeOrSpire(ctx, cx + hw * 0.48, cy - hh * 0.25 - 30, 8, arch, palette, teamColor);

    // Rich functional storytelling props in courtyard!
    if (type === 'dhanush_shala') {
      // Twin straw archery bullseyes + bow awning
      for (const ox of [0.36, 0.56]) {
        ctx.fillStyle = '#e5c678';
        ctx.strokeStyle = '#5c441c';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx + hw * ox, cy + hh * (0.64 - ox * 0.4), 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#d9382e';
        ctx.beginPath();
        ctx.arc(cx + hw * ox, cy + hh * (0.64 - ox * 0.4), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (type === 'sainik_shala') {
      // Weapon rack & gleaming royal Dhal shields!
      ctx.fillStyle = teamColor;
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx + hw * 0.38, cy + hh * 0.44 - 5, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (type === 'ashvashala') {
      // Corral wooden rail + golden hay bales + water trough
      ctx.strokeStyle = '#7c532c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + hw * 0.08, cy + hh * 0.74);
      ctx.lineTo(cx + hw * 0.68, cy + hh * 0.4);
      ctx.stroke();
      ctx.fillStyle = '#e0b84b';
      ctx.fillRect(cx + hw * 0.28, cy + hh * 0.5, 11, 7);
    } else if (type === 'karkhana') {
      ctx.fillStyle = '#754b24';
      ctx.fillRect(cx + hw * 0.24, cy + hh * 0.46, 15, 6);
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(cx + hw * 0.42, cy + hh * 0.54, 7, 6);
    } else if (type === 'dhanagar') {
      ctx.fillStyle = '#dfb55c';
      ctx.beginPath();
      ctx.arc(cx + hw * 0.34, cy + hh * 0.5, 5.5, 0, Math.PI * 2);
      ctx.arc(cx + hw * 0.48, cy + hh * 0.44, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'lohakara') {
      ctx.fillStyle = '#ff7b1c';
      ctx.beginPath();
      ctx.arc(cx - hw * 0.45, cy + hh * 0.36 - 6, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3b3c40';
      ctx.fillRect(cx + hw * 0.34, cy + hh * 0.46, 10, 6);
    }
  }

  private drawFlutteringBanner(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    z: number,
    teamColor: string,
    accentColor: string,
    animTime: number,
    seed: number,
    isBhagwaSwallowtail: boolean,
  ): void {
    const w1 = Math.sin(animTime * 6 + seed) * 2.5 * z;
    const w2 = Math.sin(animTime * 6 + seed - 1.3) * 3.5 * z;
    ctx.strokeStyle = '#efe0b8';
    ctx.lineWidth = Math.max(1.4, 2 * z);
    ctx.beginPath();
    ctx.moveTo(x, y + 20 * z);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.arc(x, y, 2.3 * z, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(x, y + 1 * z);
    ctx.quadraticCurveTo(x + 9 * z, y + 2 * z + w1, x + 20 * z, y + 3 * z + w2);
    if (isBhagwaSwallowtail) {
      ctx.lineTo(x + 14 * z, y + 7 * z + w1);
      ctx.lineTo(x + 20 * z, y + 12 * z + w2);
    } else {
      ctx.lineTo(x + 17 * z, y + 7.5 * z + w2 * 0.8);
      ctx.lineTo(x + 20 * z, y + 11 * z + w2);
    }
    ctx.quadraticCurveTo(x + 9 * z, y + 11 * z + w1, x, y + 12 * z);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(0.8, 1.2 * z);
    ctx.stroke();
  }

  private drawHealthBar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    width: number,
    hpRatio: number,
    buildProgress?: number,
  ): void {
    const clamped = Math.max(0, Math.min(1, hpRatio));
    const h = 5;
    ctx.fillStyle = 'rgba(10, 8, 6, 0.88)';
    ctx.fillRect(cx - width / 2 - 1, cy - 1, width + 2, h + 2);
    ctx.fillStyle = clamped > 0.55 ? '#54d46c' : clamped > 0.25 ? '#f2c94c' : '#e84848';
    ctx.fillRect(cx - width / 2, cy, width * clamped, h);

    if (buildProgress !== undefined) {
      ctx.fillStyle = 'rgba(10, 8, 6, 0.88)';
      ctx.fillRect(cx - width / 2 - 1, cy + h + 2, width + 2, 4);
      ctx.fillStyle = '#5ec8ff';
      ctx.fillRect(cx - width / 2, cy + h + 3, width * buildProgress, 2.5);
    }
  }
}
