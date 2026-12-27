import { UNITS, type PlayerState, type UnitState } from '@samrajya/shared';
import { UnitSprite3DBaker, type UnitPoseKey } from './unitSprite3d';

export interface UnitVisualTracker {
  x: number;
  y: number;
  displayFacing: number;
  walkCycle: number;
  lastSparkAt: number;
  lastDustAt: number;
}

const baker3D = new UnitSprite3DBaker();

/**
 * Ensemble Studios–style 3D Pre-Rendered Volumetric Unit Renderer!
 * Uses our 8-directional Z-buffered Phong-shaded 3D sprite baker so every horse,
 * war elephant, camel, armored knight, spearman, archer, cannon, and villager
 * renders with genuine 3D mass, specular steel/gold glints, and directional shadows!
 */
export function drawArticulatedUnit(
  ctx: CanvasRenderingContext2D,
  u: UnitState,
  owner: PlayerState | undefined,
  sx: number,
  sy: number,
  z: number,
  animTime: number,
  simTime: number,
  walkCycle: number,
  selected: boolean,
  hovered: boolean,
  isAttackTargetHighlight: boolean,
  displayFacing?: number,
): void {
  const def = UNITS[u.type];
  const isShip = def.domain === 'water';
  const teamColor = u.ownerId === 0 ? '#d8cfb8' : (owner?.color ?? '#e07a16');
  const speed = Math.hypot(u.vx, u.vy);
  const isMoving = speed > 0.12 || u.animState === 'move';
  const abilityOn = u.abilityActiveUntil > simTime;

  const attackAge = u.lastAttackTime !== undefined ? simTime - u.lastAttackTime : 99;
  const isAttacking = attackAge >= 0 && attackAge < 0.46;
  const atkT = isAttacking ? attackAge / 0.46 : 0;

  const hitAge = u.lastHitTime !== undefined ? simTime - u.lastHitTime : 99;
  const isHitFlash = hitAge >= 0 && hitAge < 0.14;
  const isWorking = u.animState === 'gather' || u.animState === 'build';

  // Smooth 8-directional facing + 8-frame biomechanical stride / 4-frame attack / 4-frame work!
  const smoothAngle = displayFacing ?? u.facing;
  const octant = baker3D.getOctant(smoothAngle);
  let pose: UnitPoseKey = 'idle';
  if (isAttacking) {
    const aIdx = Math.min(3, Math.floor(atkT * 4));
    pose = `atk${aIdx}` as UnitPoseKey;
  } else if (isWorking) {
    const wIdx = Math.floor(((animTime * 4.8 + u.id * 0.37) % 1) * 4) & 3;
    pose = `work${wIdx}` as UnitPoseKey;
  } else if (isMoving) {
    const fIdx = Math.floor(walkCycle * 1.9) & 7;
    pose = `walk${fIdx}` as UnitPoseKey;
  }

  // Visual Wootz Steel / Lamellar Armor upgrade tier!
  const upgradeTier: 0 | 1 | 2 = !owner
    ? 0
    : owner.techs.includes('wootz_steel_2') || owner.techs.includes('lamellar_armor_2') || owner.era >= 4
      ? 2
      : owner.techs.includes('wootz_steel_1') || owner.techs.includes('lamellar_armor_1') || owner.era >= 3
        ? 1
        : 0;

  const carryTag =
    u.carryingRelicId !== undefined
      ? 'relic'
      : def.canGather && u.carryAmount > 0.5 && u.carryType && !isWorking
        ? u.carryType
        : '';

  const sprite = baker3D.getSprite(u.type, teamColor, octant, pose, carryTag, upgradeTier);

  ctx.save();

  // 1. Soft Directional Contact Ground Shadow OR Shimmering Water Hull Wake for Naval Vessels!
  const shadowR = def.radius * 32 * z;
  if (isShip) {
    const waveBob = Math.sin(animTime * 3.1 + u.id) * 1.6 * z;
    // Water reflection + shimmering hull ripple ring!
    ctx.strokeStyle = `rgba(210, 248, 255, ${isMoving ? 0.56 : 0.32})`;
    ctx.lineWidth = Math.max(1.2, 1.8 * z);
    ctx.beginPath();
    ctx.ellipse(sx, sy + 4 * z, shadowR * 1.15, shadowR * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Foamy V-shaped trailing wake behind moving ships!
    if (isMoving) {
      const dx = Math.cos(u.facing) - Math.sin(u.facing);
      const dy = (Math.cos(u.facing) + Math.sin(u.facing)) * 0.5;
      const dl = Math.hypot(dx, dy) || 1;
      const bx = -dx / dl;
      const by = -dy / dl;
      const px = -by;
      const py = bx;
      ctx.strokeStyle = 'rgba(232, 252, 255, 0.52)';
      ctx.lineWidth = 2.2 * z;
      ctx.beginPath();
      ctx.moveTo(sx + bx * 10 * z, sy + by * 6 * z + 3 * z);
      ctx.lineTo(sx + bx * 34 * z + px * 11 * z, sy + by * 18 * z + py * 6 * z + 4 * z);
      ctx.moveTo(sx + bx * 10 * z, sy + by * 6 * z + 3 * z);
      ctx.lineTo(sx + bx * 34 * z - px * 11 * z, sy + by * 18 * z - py * 6 * z + 4 * z);
      ctx.stroke();
    }

    // Fishing Boat active cast-net splash ripple!
    if (u.type === 'fishing_boat' && isWorking) {
      const netR = (10 + ((animTime * 14 + u.id) % 12)) * z;
      ctx.strokeStyle = 'rgba(220, 248, 255, 0.55)';
      ctx.lineWidth = 1.4 * z;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.ellipse(sx + 16 * z, sy + 8 * z, netR, netR * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.translate(0, waveBob);
  } else {
    const shGrad = ctx.createRadialGradient(
      sx + 4 * z,
      sy + 2 * z,
      shadowR * 0.15,
      sx + 4 * z,
      sy + 2 * z,
      shadowR * 1.15,
    );
    shGrad.addColorStop(0, 'rgba(10, 7, 4, 0.48)');
    shGrad.addColorStop(0.65, 'rgba(10, 7, 4, 0.24)');
    shGrad.addColorStop(1, 'rgba(10, 7, 4, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(sx + 4 * z, sy + 2 * z, shadowR * 1.15, shadowR * 0.54, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Crisp Selection / Hover / Attack-Target Ground Rings
  if (selected || hovered || isAttackTargetHighlight) {
    const ringR = shadowR + 3.5 * z;
    ctx.strokeStyle = isAttackTargetHighlight
      ? '#ff4545'
      : selected
        ? '#ffe066'
        : 'rgba(255, 244, 195, 0.72)';
    ctx.fillStyle = isAttackTargetHighlight
      ? 'rgba(255, 69, 69, 0.16)'
      : selected
        ? 'rgba(255, 224, 102, 0.12)'
        : 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = selected || isAttackTargetHighlight ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1 * z, ringR, ringR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 3. Active Tactical Ability Ground Aura!
  if (abilityOn) {
    const pulse = 0.82 + Math.sin(animTime * 9) * 0.18;
    const abColor =
      def.ability === 'chakravyuha'
        ? '#ffd54f'
        : def.ability === 'tulughma'
          ? '#57d4ff'
          : def.ability === 'stampede'
            ? '#ff7b29'
            : def.ability === 'baan_salvo'
              ? '#ff4030'
              : '#6ce882';
    ctx.strokeStyle = abColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1 * z, (shadowR + 7 * z) * pulse, (shadowR + 7 * z) * 0.52 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (def.auraMorale) {
    ctx.strokeStyle = 'rgba(242, 201, 76, 0.36)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1 * z, 28 * z, 14 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (abilityOn && def.ability === 'ganimi_kava') {
    ctx.globalAlpha = 0.62;
  }

  // Subtle breathing / impact jitter + scale boost so figures feel bold & heroic!
  const hitShift = isHitFlash ? Math.sin(hitAge * 70) * 2.5 * z : 0;
  const idleBreathe = !isMoving && !isAttacking ? Math.sin(animTime * 2.5 + u.id) * 0.7 * z : 0;
  const drawScale = z * 1.06;

  // 4. Composite the True-3D Phong-Shaded Pre-Rendered Sprite!
  ctx.drawImage(
    sprite.canvas,
    sx - sprite.anchorX * drawScale + hitShift,
    sy - sprite.anchorY * drawScale - idleBreathe,
    sprite.width * drawScale,
    sprite.height * drawScale,
  );

  // 5. Dynamic Melee Slash Arc & Gunpowder Muzzle Flash Overlays
  if (isAttacking && atkT > 0.22 && atkT < 0.78) {
    const dir = Math.cos(u.facing) - Math.sin(u.facing) >= 0 ? 1 : -1;
    if (def.isGunpowder || u.type === 'cannon') {
      const mx = sx + dir * (u.type === 'cannon' ? 24 : 18) * z;
      const my = sy - 16 * z;
      const fg = ctx.createRadialGradient(mx, my, 1, mx, my, (u.type === 'cannon' ? 14 : 9) * z);
      fg.addColorStop(0, '#ffffff');
      fg.addColorStop(0.5, 'rgba(255, 204, 80, 0.85)');
      fg.addColorStop(1, 'rgba(255, 90, 20, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(mx, my, (u.type === 'cannon' ? 14 : 9) * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (!def.projectileKind) {
      // Gleaming Wootz steel weapon arc streak!
      ctx.strokeStyle = `rgba(255, 248, 210, ${(1 - atkT) * 0.9})`;
      ctx.lineWidth = 2.6 * z;
      ctx.beginPath();
      ctx.arc(sx + dir * 6 * z, sy - 16 * z, (def.branch === 'ashvarohi' ? 18 : 13) * z, dir > 0 ? -1.1 : 2.0, dir > 0 ? 0.65 : 3.7);
      ctx.stroke();
    }
  }

  // Carry-fill progress halo on actively harvesting Kisan villagers!
  if (isWorking && u.carryAmount > 0.2) {
    const frac = Math.min(1, u.carryAmount / 12);
    ctx.strokeStyle = '#ffd94a';
    ctx.lineWidth = 2.2 * z;
    ctx.beginPath();
    ctx.arc(sx, sy - 34 * z, 4.8 * z, -Math.PI * 0.5, -Math.PI * 0.5 + frac * Math.PI * 2);
    ctx.stroke();
  }

  // Crisp Hit-Flash
  if (isHitFlash) {
    ctx.fillStyle = 'rgba(255, 235, 200, 0.35)';
    ctx.beginPath();
    ctx.arc(sx, sy - 15 * z, def.radius * 26 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hero Sovereign Crown Nameplate
  if (u.isHero) {
    const labelY = sy - (def.branch === 'gajabala' ? 60 : 42) * z;
    ctx.font = `700 ${Math.max(10, Math.round(10.5 * z))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(10, 7, 4, 0.92)';
    ctx.lineWidth = 3.2;
    const text = `♛ ${u.heroName ?? def.name}`;
    ctx.strokeText(text, sx, labelY);
    ctx.fillStyle = '#ffd966';
    ctx.fillText(text, sx, labelY);
  }

  // Beveled Health Bar
  if (selected || hovered || u.hp < u.maxHp) {
    const barW = (def.branch === 'gajabala' ? 42 : def.branch === 'ashvarohi' ? 30 : 24) * z;
    const barY = sy - (def.branch === 'gajabala' ? 52 : def.branch === 'ashvarohi' ? 38 : 34) * z;
    const ratio = Math.max(0, Math.min(1, u.hp / u.maxHp));
    ctx.fillStyle = 'rgba(8, 6, 4, 0.88)';
    ctx.fillRect(sx - barW * 0.5 - 1, barY - 1, barW + 2, 5.5);
    ctx.fillStyle = ratio > 0.55 ? '#54d46c' : ratio > 0.25 ? '#f2c94c' : '#e84848';
    ctx.fillRect(sx - barW * 0.5, barY, barW * ratio, 3.5);
  }

  ctx.restore();
}
