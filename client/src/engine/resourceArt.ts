import type { MapPresetId, ResourceNode } from '@samrajya/shared';
import { propSprite3D } from './propSprite3d';

/**
 * Ensemble Studios–style 3D Phong-Shaded Living Natural Resources Renderer:
 * - Standing Banyan/Teak/Palm/Bamboo trees that visibly SHUDDER & TOPPLE into felled timber logs + stumps!
 * - 3-Stage depleting Suvarna Gold mines & Granite quarries with specular glints!
 * - Animated Leaping Fish Shoals with shimmering concentric water rings & darting silvery fish!
 * - Harvestable Sheep & Deer Carcasses right under your Citadel!
 * - Fruit-laden Orchards, Zebu Cattle, and radiant Sacred Relics!
 */
export function drawRichResource(
  ctx: CanvasRenderingContext2D,
  r: ResourceNode,
  preset: MapPresetId,
  sx: number,
  sy: number,
  z: number,
  animTime: number,
  hovered: boolean,
  beingGathered: boolean,
  simTime = 0,
): void {
  const ratio = Math.max(0, Math.min(1, r.amount / Math.max(1, r.maxAmount)));
  const stage = ratio > 0.62 ? 0 : ratio > 0.28 ? 1 : 2;

  ctx.save();

  // === NATURAL UNDERWATER SWIMMING INDIAN FISH SHOAL & RIVERBANK SHORE FISH ===
  if (r.kind === 'fish_shoal' || r.kind === 'shore_fish') {
    if (hovered || beingGathered) {
      const pulse = 0.72 + Math.sin(animTime * 6.5) * 0.28;
      ctx.strokeStyle = hovered
        ? `rgba(255, 224, 102, ${0.92 * pulse})`
        : `rgba(124, 240, 224, ${0.75 * pulse})`;
      ctx.lineWidth = hovered ? 2.4 : 1.7;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 24 * z, 12 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Soft dark submerged shoal depth cloud beneath the crystal surface
    const schoolGrad = ctx.createRadialGradient(sx, sy, 2 * z, sx, sy, 24 * z);
    schoolGrad.addColorStop(0, 'rgba(8, 36, 52, 0.44)');
    schoolGrad.addColorStop(1, 'rgba(8, 36, 52, 0)');
    ctx.fillStyle = schoolGrad;
    ctx.beginPath();
    ctx.ellipse(sx, sy, 24 * z, 12 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Helper: draw an articulated sinuous fish with curved silvery-teal dorsal body, fins & wiggling forked tail!
    const drawSinuousFish = (
      fx: number,
      fy: number,
      heading: number,
      tailWag: number,
      scaleF: number,
      breaching: boolean,
    ) => {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(heading);
      const s = scaleF * z;
      // Subtle submerged shadow under breaching fish
      ctx.fillStyle = breaching ? '#d8eef8' : 'rgba(28, 86, 104, 0.82)';
      // Sleek tapered fusiform body (head at +x, tail at -x)
      ctx.beginPath();
      ctx.moveTo(6.2 * s, 0);
      ctx.quadraticCurveTo(2.4 * s, -2.5 * s, -3.4 * s, -1.1 * s + tailWag * 0.9 * s);
      ctx.lineTo(-5.8 * s, tailWag * 1.6 * s);
      ctx.lineTo(-3.4 * s, 1.1 * s + tailWag * 0.9 * s);
      ctx.quadraticCurveTo(2.4 * s, 2.5 * s, 6.2 * s, 0);
      ctx.closePath();
      ctx.fill();

      // Sunlit silvery-gold flank sheen
      ctx.fillStyle = breaching ? '#ffffff' : 'rgba(176, 226, 236, 0.58)';
      ctx.beginPath();
      ctx.ellipse(1.6 * s, -0.4 * s, 3.2 * s, 0.95 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Articulated forked caudal tail fin wagging rhythmically!
      ctx.fillStyle = breaching ? '#8ecae6' : 'rgba(20, 66, 84, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-4.6 * s, tailWag * 1.3 * s);
      ctx.lineTo(-8.4 * s, (-2.6 + tailWag * 2.2) * s);
      ctx.lineTo(-6.6 * s, tailWag * 1.6 * s);
      ctx.lineTo(-8.4 * s, (2.6 + tailWag * 2.2) * s);
      ctx.closePath();
      ctx.fill();

      // Delicate pectoral fins
      ctx.strokeStyle = breaching ? 'rgba(220, 245, 255, 0.9)' : 'rgba(42, 108, 126, 0.65)';
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.beginPath();
      ctx.moveTo(1.5 * s, -1.3 * s);
      ctx.lineTo(-0.8 * s, -3.1 * s);
      ctx.moveTo(1.5 * s, 1.3 * s);
      ctx.lineTo(-0.8 * s, 3.1 * s);
      ctx.stroke();

      // Dark eye glint on breaching silver fish
      if (breaching) {
        ctx.fillStyle = '#18242e';
        ctx.beginPath();
        ctx.arc(4.2 * s, -0.4 * s, 0.7 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // 5 Underwater Sinuous Indian Hilsa / Carp Swimming in Organic Figure-8 School!
    for (let i = 0; i < 5; i++) {
      const t = animTime * (1.1 + (i % 3) * 0.22) + i * 1.35 + (r.id % 11);
      const rx = (12 + (i % 3) * 5.0) * z;
      const ry = (5.6 + (i % 2) * 2.6) * z;
      const fx = sx + Math.cos(t) * rx;
      const fy = sy + Math.sin(t * 1.5) * ry;
      const vx = -Math.sin(t) * rx;
      const vy = 1.5 * Math.cos(t * 1.5) * ry;
      const heading = Math.atan2(vy, vx);
      const wag = Math.sin(animTime * 11 + i * 2.1) * 0.75;
      drawSinuousFish(fx, fy, heading, wag, 1.12 + (i % 2) * 0.26, false);
    }

    // 2 Occasional Breaching Silvery Fish leaping above the surface with sparkling spray & subtle ripples!
    for (let b = 0; b < 2; b++) {
      const cyc = (animTime * 0.55 + b * 0.5 + (r.id % 7) * 0.14) % 1;
      const bx = sx + Math.cos(r.id + b * 2.8) * 9 * z;
      const by = sy + Math.sin(r.id + b * 2.8) * 4.2 * z;
      // Subtle translucent expanding splash ripple ring
      ctx.strokeStyle = `rgba(224, 252, 255, ${(1 - cyc) * 0.36})`;
      ctx.lineWidth = Math.max(0.9, 1.2 * z);
      ctx.beginPath();
      ctx.ellipse(bx, by, (2.5 + cyc * 11) * z, (1.2 + cyc * 5.5) * z, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (cyc < 0.4) {
        const lt = cyc / 0.4;
        const arcY = Math.sin(lt * Math.PI) * 12.5 * z;
        const dxL = (lt - 0.5) * 15 * z;
        const pitch = (lt - 0.5) * 1.4;
        drawSinuousFish(bx + dxL, by - arcY, pitch, Math.sin(lt * 16) * 0.6, 1.28, true);
        // Sparkling sunlit water droplets trailing off the leaping fish!
        ctx.fillStyle = `rgba(235, 252, 255, ${(1 - lt) * 0.85})`;
        ctx.beginPath();
        ctx.arc(bx + dxL - 4 * z, by - arcY + 3 * z, 1.5 * z, 0, Math.PI * 2);
        ctx.arc(bx + dxL - 7 * z, by - arcY + 5 * z, 1.15 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  const isFelledTree = r.kind === 'teak_forest' && !!r.felled;
  const sprite = propSprite3D.getProp(r.kind, preset, r.id, stage, isFelledTree);

  // Luminous hover / active-gather ground highlight ring
  if (hovered || beingGathered) {
    const pulse = 0.72 + Math.sin(animTime * 6.5) * 0.28;
    ctx.strokeStyle = hovered
      ? `rgba(255, 224, 102, ${0.92 * pulse})`
      : `rgba(124, 240, 138, ${0.65 * pulse})`;
    ctx.fillStyle = hovered
      ? 'rgba(255, 224, 102, 0.16)'
      : 'rgba(124, 240, 138, 0.10)';
    ctx.lineWidth = hovered ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2 * z, 22 * z, 11 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Soft Directional Contact Ground Shadow
  const isStandingTree = r.kind === 'teak_forest' && !isFelledTree;
  const sc = (isStandingTree ? 1.04 : r.kind === 'carcass' ? 0.92 : 1.02) * z;
  const shR = (isStandingTree ? 25 : r.kind === 'carcass' ? 15 : 22) * sc;
  const shGrad = ctx.createRadialGradient(sx + 7 * z, sy + 3 * z, shR * 0.12, sx + 7 * z, sy + 3 * z, shR);
  shGrad.addColorStop(0, 'rgba(12, 9, 5, 0.42)');
  shGrad.addColorStop(0.65, 'rgba(12, 9, 5, 0.18)');
  shGrad.addColorStop(1, 'rgba(12, 9, 5, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(sx + 7 * z, sy + 3 * z, shR, shR * 0.48, 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Radiant light pillar behind Sacred Relics
  if (r.kind === 'relic') {
    const pulse = 0.78 + Math.sin(animTime * 3.5) * 0.22;
    const beam = ctx.createLinearGradient(sx, sy - 54 * z, sx, sy + 4 * z);
    beam.addColorStop(0, 'rgba(255, 224, 110, 0)');
    beam.addColorStop(0.5, `rgba(255, 214, 80, ${0.26 * pulse})`);
    beam.addColorStop(1, `rgba(255, 224, 110, ${0.48 * pulse})`);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(sx - 12 * z, sy - 54 * z);
    ctx.lineTo(sx + 12 * z, sy - 54 * z);
    ctx.lineTo(sx + 16 * z, sy + 4 * z);
    ctx.lineTo(sx - 16 * z, sy + 4 * z);
    ctx.closePath();
    ctx.fill();
  }

  // Physical impact shudder when struck by axe / pickaxe!
  const hitAge = r.lastHitTime !== undefined ? simTime - r.lastHitTime : 99;
  const impactShake = hitAge >= 0 && hitAge < 0.2 ? Math.sin(hitAge * 68) * 2.4 * z : 0;
  const swayAngle = isStandingTree
    ? Math.sin(animTime * 1.8 + r.id * 1.3) * 0.025 +
      (beingGathered ? Math.sin(animTime * 22 + r.id) * 0.038 : 0)
    : 0;
  const relicFloat = r.kind === 'relic' ? Math.sin(animTime * 3) * 2.5 * z : 0;

  ctx.translate(sx + impactShake, sy - relicFloat);
  if (swayAngle !== 0) ctx.rotate(swayAngle);

  ctx.drawImage(
    sprite.canvas,
    -sprite.anchorX * sc,
    -sprite.anchorY * sc,
    sprite.canvas.width * sc,
    sprite.canvas.height * sc,
  );

  // Gleaming metallic star glint on Suvarna Gold Veins!
  if (r.kind === 'gold_mine') {
    const glint = Math.sin(animTime * 4.2 + r.id * 2.1);
    if (glint > 0.42) {
      const gx = -4 * sc;
      const gy = (stage === 0 ? -15 : stage === 1 ? -10 : -6) * sc;
      const sz = (glint - 0.42) * 12 * z;
      ctx.strokeStyle = '#fffbd6';
      ctx.lineWidth = 1.8 * z;
      ctx.beginPath();
      ctx.moveTo(gx - sz, gy);
      ctx.lineTo(gx + sz, gy);
      ctx.moveTo(gx, gy - sz);
      ctx.lineTo(gx, gy + sz);
      ctx.stroke();
    }
  }

  ctx.restore();
}
