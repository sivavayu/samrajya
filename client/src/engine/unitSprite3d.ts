import { UNITS, type UnitTypeId } from '@samrajya/shared';
import {
  VolumetricCanvas3D,
  hexToRgb,
  mixRgb,
  tintRgb,
  type MaterialProps,
  type RGB,
} from './volumetric3d';

export type UnitPoseKey =
  | 'idle'
  | 'walk0'
  | 'walk1'
  | 'walk2'
  | 'walk3'
  | 'walk4'
  | 'walk5'
  | 'walk6'
  | 'walk7'
  | 'atk0'
  | 'atk1'
  | 'atk2'
  | 'atk3'
  | 'work0'
  | 'work1'
  | 'work2'
  | 'work3';

export interface BakedUnitSprite {
  canvas: HTMLCanvasElement;
  anchorX: number; // draw anchor in 1x screen pixels
  anchorY: number;
  width: number;
  height: number;
}

const SKIN_MAT: MaterialProps = { color: { r: 196, g: 138, b: 96 }, kind: 'skin' };
const STEEL_MAT: MaterialProps = { color: { r: 196, g: 208, b: 220 }, kind: 'steel' };
const DARK_IRON_MAT: MaterialProps = { color: { r: 92, g: 98, b: 108 }, kind: 'steel' };
const GOLD_MAT: MaterialProps = { color: { r: 232, g: 186, b: 64 }, kind: 'gold' };
const BRONZE_MAT: MaterialProps = { color: { r: 204, g: 150, b: 56 }, kind: 'bronze' };
const WOOD_MAT: MaterialProps = { color: { r: 132, g: 86, b: 46 }, kind: 'wood' };
const DARK_WOOD_MAT: MaterialProps = { color: { r: 84, g: 52, b: 28 }, kind: 'wood' };
const IVORY_MAT: MaterialProps = { color: { r: 244, g: 236, b: 212 }, kind: 'marble' };
const CREAM_CLOTH_MAT: MaterialProps = { color: { r: 235, g: 224, b: 198 }, kind: 'cloth' };
const LEATHER_MAT: MaterialProps = { color: { r: 108, g: 68, b: 40 }, kind: 'hide' };
const ELEPHANT_HIDE_MAT: MaterialProps = { color: { r: 122, g: 118, b: 112 }, kind: 'hide' };
const ELEPHANT_DARK_MAT: MaterialProps = { color: { r: 96, g: 92, b: 87 }, kind: 'hide' };
const CAMEL_HIDE_MAT: MaterialProps = { color: { r: 204, g: 162, b: 98 }, kind: 'hide' };
const WHITE_HORSE_MAT: MaterialProps = { color: { r: 228, g: 222, b: 210 }, kind: 'hide' };
const BAY_HORSE_MAT: MaterialProps = { color: { r: 142, g: 84, b: 46 }, kind: 'hide' };
const CHESTNUT_HORSE_MAT: MaterialProps = { color: { r: 112, g: 64, b: 36 }, kind: 'hide' };
const OX_HIDE_MAT: MaterialProps = { color: { r: 230, g: 220, b: 198 }, kind: 'hide' };
const EMBER_MAT: MaterialProps = { color: { r: 255, g: 118, b: 32 }, kind: 'matte', emissive: 0.7 };
const HEAL_ORB_MAT: MaterialProps = { color: { r: 108, g: 242, b: 142 }, kind: 'gold', emissive: 0.5 };

/**
 * Lazy-cached 8-Directional True-3D Phong-Lit Volumetric Unit Sprite Baker.
 * Mirrors Ensemble Studios' AoE II: Definitive Edition pre-rendered 3D sprite pipeline:
 * Every horse, war elephant, camel, knight, spearman, archer, cannon, and villager is
 * sculpted from 3D anatomy & armor with per-pixel Z-buffering and 2x supersampling!
 */
export class UnitSprite3DBaker {
  private cache = new Map<string, BakedUnitSprite>();

  /** Convert continuous world facing angle (radians) -> 8 isometric octants (0..7) */
  getOctant(worldFacing: number): number {
    // World (dx, dy) -> Screen isometric vector: sx = dx - dy, sy = dx + dy
    const dx = Math.cos(worldFacing);
    const dy = Math.sin(worldFacing);
    const screenAngle = Math.atan2(dx + dy, dx - dy); // -PI..PI
    const norm = ((screenAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.round((norm / (Math.PI * 2)) * 8) % 8;
  }

  getSprite(
    type: UnitTypeId,
    teamHex: string,
    octant: number,
    pose: UnitPoseKey,
    carryTag = '',
    upgradeTier: 0 | 1 | 2 = 0,
  ): BakedUnitSprite {
    const key = `${type}|${teamHex}|${octant}|${pose}|${carryTag}|u${upgradeTier}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    // Prevent unbounded growth across long sessions
    if (this.cache.size > 4800) {
      this.cache.clear();
    }

    const baked = this.bakeSprite(type, teamHex, octant, pose, carryTag, upgradeTier);
    this.cache.set(key, baked);
    return baked;
  }

  private bakeSprite(
    type: UnitTypeId,
    teamHex: string,
    octant: number,
    pose: UnitPoseKey,
    carryTag: string,
    upgradeTier: 0 | 1 | 2,
  ): BakedUnitSprite {
    const def = UNITS[type];
    const teamRgb = hexToRgb(teamHex);
    const teamCloth: MaterialProps = { color: teamRgb, kind: 'cloth' };
    const teamDark: MaterialProps = { color: tintRgb(teamRgb, 0.72), kind: 'cloth' };
    const yaw = (octant / 8) * Math.PI * 2;

    // 2x supersampled canvas dimensions per archetype for heroic, razor-sharp 3D miniatures!
    let hiW = 96;
    let hiH = 104;
    let origY = 82;
    let scale = 25.5;

    if (def.branch === 'gajabala') {
      hiW = 172;
      hiH = 176;
      origY = 136;
      scale = 28.5;
    } else if (def.branch === 'nauka') {
      hiW = type === 'cannon_frigate' ? 236 : type === 'fishing_boat' ? 176 : 210;
      hiH = type === 'cannon_frigate' ? 236 : type === 'fishing_boat' ? 180 : 212;
      origY = type === 'cannon_frigate' ? 174 : type === 'fishing_boat' ? 132 : 158;
      scale = type === 'cannon_frigate' ? 35 : type === 'fishing_boat' ? 28.5 : 32;
    } else if (type === 'sheep' || type === 'deer') {
      hiW = 112;
      hiH = 104;
      origY = 80;
      scale = 29;
    } else if (def.branch === 'ashvarohi' || type === 'zamburak') {
      hiW = 144;
      hiH = 144;
      origY = 112;
      scale = 26;
    } else if (def.branch === 'yantra' || type === 'trade_cart') {
      hiW = 148;
      hiH = 134;
      origY = 106;
      scale = 26.5;
    }

    const v = new VolumetricCanvas3D(hiW, hiH, hiW * 0.5, origY, scale);
    v.setYaw(yaw);

    if (def.branch === 'gajabala') {
      this.sculptWarElephant(v, type, teamCloth, teamDark, pose, upgradeTier);
    } else if (def.branch === 'nauka') {
      this.sculptNavalShip(v, type, teamCloth, teamDark, pose);
    } else if (type === 'sheep') {
      this.sculptSheep(v, teamCloth, pose);
    } else if (type === 'deer') {
      this.sculptDeer(v, pose);
    } else if (def.branch === 'ashvarohi' || type === 'zamburak') {
      this.sculptCavalry(v, type, teamCloth, teamDark, pose, upgradeTier);
    } else if (def.branch === 'yantra') {
      this.sculptSiege(v, type, teamCloth, pose);
    } else if (type === 'trade_cart') {
      this.sculptTradeCart(v, teamCloth, pose);
    } else {
      this.sculptHumanoid(v, type, teamCloth, teamDark, pose, carryTag, upgradeTier);
    }

    const canvas = v.toCanvas(2); // 2x crisp supersampled downsample!
    return {
      canvas,
      anchorX: hiW * 0.25,
      anchorY: origY * 0.5,
      width: canvas.width,
      height: canvas.height,
    };
  }

  private getWalkPhase(pose: UnitPoseKey): { moving: boolean; phase: number; atk: number; work: number } {
    switch (pose) {
      case 'walk0':
        return { moving: true, phase: 0, atk: 0, work: 0 };
      case 'walk1':
        return { moving: true, phase: Math.PI * 0.25, atk: 0, work: 0 };
      case 'walk2':
        return { moving: true, phase: Math.PI * 0.5, atk: 0, work: 0 };
      case 'walk3':
        return { moving: true, phase: Math.PI * 0.75, atk: 0, work: 0 };
      case 'walk4':
        return { moving: true, phase: Math.PI, atk: 0, work: 0 };
      case 'walk5':
        return { moving: true, phase: Math.PI * 1.25, atk: 0, work: 0 };
      case 'walk6':
        return { moving: true, phase: Math.PI * 1.5, atk: 0, work: 0 };
      case 'walk7':
        return { moving: true, phase: Math.PI * 1.75, atk: 0, work: 0 };
      case 'atk0':
        return { moving: false, phase: 0, atk: 0.25, work: 0 };
      case 'atk1':
        return { moving: false, phase: 0, atk: 0.7, work: 0 };
      case 'atk2':
        return { moving: false, phase: 0, atk: 1.0, work: 0 };
      case 'atk3':
        return { moving: false, phase: 0, atk: 0.45, work: 0 };
      case 'work0':
        return { moving: false, phase: 0, atk: 0, work: -0.85 };
      case 'work1':
        return { moving: false, phase: 0, atk: 0, work: -0.2 };
      case 'work2':
        return { moving: false, phase: 0, atk: 0, work: 1.0 };
      case 'work3':
        return { moving: false, phase: 0, atk: 0, work: 0.3 };
      default:
        return { moving: false, phase: 0, atk: 0, work: 0 };
    }
  }

  /** Sculpt a true 3D Biomechanical Medieval Indian Infantryman / Archer / Matchlock / Villager / Vaidya */
  private sculptHumanoid(
    v: VolumetricCanvas3D,
    type: UnitTypeId,
    teamCloth: MaterialProps,
    teamDark: MaterialProps,
    pose: UnitPoseKey,
    carryTag: string,
    upgradeTier: 0 | 1 | 2,
  ): void {
    const def = UNITS[type];
    const { moving, phase, atk, work } = this.getWalkPhase(pose);
    const stride = moving ? Math.sin(phase) * 0.42 : 0;
    // Athletic double-frequency vertical stride bob + natural sprint lean!
    const bounce = moving ? Math.abs(Math.sin(phase)) * 0.11 : 0;
    const torsoLean = (moving ? 0.14 : 0) + atk * 0.18;
    const torsoTwistY = moving ? Math.sin(phase) * 0.06 : 0;

    const isHeavyPlate = type === 'khandayat' || type === 'velaikkarar' || (upgradeTier >= 2 && def.branch === 'padati');
    const bladeMat: MaterialProps =
      upgradeTier >= 1 ? { color: { r: 234, g: 242, b: 252 }, kind: 'steel', emissive: 0.08 } : STEEL_MAT;
    const tunicMat: MaterialProps = def.canHeal
      ? CREAM_CLOTH_MAT
      : isHeavyPlate
        ? STEEL_MAT
        : teamCloth;
    const skirtMat: MaterialProps = def.canHeal
      ? CREAM_CLOTH_MAT
      : def.canGather
        ? { color: { r: 214, g: 196, b: 162 }, kind: 'cloth' }
        : teamDark;

    // 1. Biomechanical 8-Phase Articulated Legs (Hip -> Bent Lifting Knee -> Striding Foot!)
    const drawLeg = (sideY: number, legPhase: number) => {
      const sw = moving ? Math.sin(legPhase) * 0.44 : 0;
      const lift = moving ? Math.max(0, Math.cos(legPhase)) * 0.2 : 0;
      const kneeX = sw * 0.62 + (moving ? 0.1 : 0);
      const kneeZ = 0.44 + lift * 0.9;
      const footX = sw;
      const footZ = 0.08 + lift * 0.72;
      v.drawCapsule(0, sideY, 0.78 + bounce, kneeX, sideY, kneeZ + bounce, 0.14, 0.11, skirtMat, 0.92);
      v.drawCapsule(kneeX, sideY, kneeZ + bounce, footX, sideY, footZ + bounce, 0.11, 0.085, upgradeTier >= 2 && !def.canGather ? STEEL_MAT : SKIN_MAT, 0.88);
      v.drawEllipsoid(footX + 0.07, sideY, footZ, 0.14, 0.09, 0.08, LEATHER_MAT, 0.85);
    };
    drawLeg(-0.18, phase);
    drawLeg(0.18, phase + Math.PI);

    // 2. Sculpted Pelvis & Pleated Dhoti / Armored Tassets
    v.drawEllipsoid(0, torsoTwistY * 0.4, 0.86 + bounce, 0.28, 0.3, 0.22, skirtMat, 0.94);

    // 3. Broad Sculpted Chest & Upgraded Wootz/Lamellar Armored Pauldrons!
    const chestZ = 1.24 + bounce;
    v.drawEllipsoid(torsoLean, torsoTwistY, chestZ, 0.31, 0.36, 0.34, tunicMat);
    v.drawEllipsoid(torsoLean * 0.5, torsoTwistY * 0.6, 1.02 + bounce, 0.31, 0.34, 0.11, isHeavyPlate || upgradeTier >= 1 ? GOLD_MAT : teamCloth);
    const pauldronMat = isHeavyPlate || upgradeTier >= 1 ? GOLD_MAT : teamCloth;
    v.drawEllipsoid(torsoLean - stride * 0.14, -0.36, chestZ + 0.12, 0.17, 0.17, 0.16, pauldronMat);
    v.drawEllipsoid(torsoLean + stride * 0.14, 0.36, chestZ + 0.12, 0.17, 0.17, 0.16, pauldronMat);
    void bladeMat;

    // 4. Sculpted Neck, Head & Iconic Indian Headgear
    const headX = torsoLean * 1.2;
    const headZ = 1.72 + bounce;
    v.drawCapsule(torsoLean, 0, chestZ + 0.24, headX, 0, headZ - 0.1, 0.11, 0.1, SKIN_MAT);
    v.drawEllipsoid(headX, 0, headZ, 0.22, 0.22, 0.24, SKIN_MAT);

    if (type === 'velaikkarar' || type === 'lenka') {
      // Chola / Kakatiya Tall Gilded Conical Crown-Helmet!
      v.drawDome(headX, 0, headZ + 0.08, 0.26, 0.42, GOLD_MAT, false);
      v.drawEllipsoid(headX, 0, headZ + 0.52, 0.07, 0.07, 0.09, GOLD_MAT);
    } else if (type === 'mavala') {
      // Sculpted Maratha Pagdi Turban with trailing saffron fold!
      const bhagwa: MaterialProps = { color: { r: 236, g: 124, b: 24 }, kind: 'cloth' };
      v.drawEllipsoid(headX - 0.02, 0, headZ + 0.15, 0.28, 0.28, 0.17, bhagwa);
      v.drawCapsule(headX - 0.16, 0, headZ + 0.12, headX - 0.36, 0.12, headZ - 0.14, 0.09, 0.05, bhagwa);
    } else if (isHeavyPlate) {
      // Steel Spiked Kulah-Khud Helmet + Gold Rim
      v.drawDome(headX, 0, headZ + 0.08, 0.25, 0.3, STEEL_MAT, false);
      v.drawCapsule(headX, 0, headZ + 0.34, headX, 0, headZ + 0.52, 0.04, 0.02, GOLD_MAT);
    } else {
      // Wrapped Indian Pagri / Turban in team color + gold band
      const turbMat: MaterialProps = def.canHeal
        ? { color: { r: 224, g: 122, b: 22 }, kind: 'cloth' }
        : teamCloth;
      v.drawEllipsoid(headX, 0, headZ + 0.15, 0.26, 0.26, 0.16, turbMat);
      v.drawEllipsoid(headX + 0.12, 0, headZ + 0.2, 0.09, 0.09, 0.09, GOLD_MAT);
    }

    // 5. Articulated 3D Arms, Shields & Weapons!
    const lHandX = 0.34 + torsoLean;
    const lHandY = -0.38;
    const lHandZ = 1.12 + bounce;

    // Right Weapon Arm + Equipment
    if (def.canGather) {
      // Kisan Villager — Tool-swinging or Carrying visible 3D Resource Load!
      if (carryTag && work === 0) {
        v.drawCapsule(torsoLean, -0.36, chestZ + 0.1, 0.1, -0.32, chestZ + 0.26, 0.1, 0.09, SKIN_MAT);
        v.drawCapsule(torsoLean, 0.36, chestZ + 0.1, 0.1, 0.32, chestZ + 0.26, 0.1, 0.09, SKIN_MAT);
        if (carryTag === 'wood') {
          v.drawCapsule(-0.1, -0.45, chestZ + 0.32, -0.1, 0.45, chestZ + 0.32, 0.16, 0.16, WOOD_MAT);
        } else if (carryTag === 'gold') {
          v.drawEllipsoid(-0.08, 0, chestZ + 0.36, 0.28, 0.28, 0.22, GOLD_MAT);
        } else if (carryTag === 'stone') {
          v.drawBox(-0.08, 0, chestZ + 0.34, 0.24, 0.24, 0.18, { color: { r: 175, g: 168, b: 158 }, kind: 'stone' });
        } else {
          v.drawEllipsoid(-0.08, 0, chestZ + 0.36, 0.28, 0.26, 0.22, { color: { r: 224, g: 184, b: 78 }, kind: 'cloth' });
        }
      } else {
        const swingZ = work > 0 ? -0.32 : work < 0 ? 0.56 : 0.05;
        const swingX = work > 0 ? 0.62 : 0.38;
        v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, swingX, 0.3, chestZ + swingZ * 0.5, 0.1, 0.09, SKIN_MAT);
        v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, swingX * 0.7, -0.25, chestZ - 0.1, 0.1, 0.09, SKIN_MAT);
        // 3D Axe / Pickaxe / Hammer!
        const tipX = swingX + (work > 0 ? 0.55 : 0.25);
        const tipZ = chestZ + swingZ + 0.35;
        v.drawCapsule(swingX, 0.3, chestZ + swingZ * 0.5, tipX, 0.28, tipZ, 0.05, 0.05, WOOD_MAT);
        v.drawBox(tipX, 0.28, tipZ, 0.16, 0.07, 0.14, STEEL_MAT);
      }
    } else if (def.canHeal) {
      // Vaidya Scholar Brass Staff with Glowing Emerald Lotus Orb!
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, 0.36, 0.34, chestZ - 0.06, 0.1, 0.09, CREAM_CLOTH_MAT);
      v.drawCapsule(0.38, 0.36, 0.1, 0.42, 0.36, 2.05 + bounce, 0.05, 0.05, GOLD_MAT);
      v.drawEllipsoid(0.42, 0.36, 2.16 + bounce, 0.16, 0.16, 0.16, HEAL_ORB_MAT);
      if (carryTag === 'relic') {
        v.drawEllipsoid(0, 0, headZ + 0.55, 0.24, 0.24, 0.28, GOLD_MAT);
      }
    } else if (type === 'bhala') {
      // Braced 3D Bhala Long-Pike + Bossed Dhal Shield!
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, lHandX, lHandY, lHandZ, 0.1, 0.09, tunicMat);
      this.sculptDhalShield(v, lHandX + 0.1, lHandY - 0.08, lHandZ, 0.32, teamCloth);
      const thrust = atk * 0.72;
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, 0.42 + thrust * 0.5, 0.3, chestZ - 0.08, 0.1, 0.09, tunicMat);
      v.drawCapsule(-0.45 + thrust, 0.34, chestZ - 0.18, 1.55 + thrust, 0.28, chestZ + 0.22 - atk * 0.2, 0.05, 0.045, WOOD_MAT);
      v.drawCapsule(1.52 + thrust, 0.28, chestZ + 0.22 - atk * 0.2, 1.98 + thrust, 0.27, chestZ + 0.28 - atk * 0.22, 0.09, 0.02, STEEL_MAT);
    } else if (type === 'longbowman') {
      // Tall 3D Seasoned Bamboo Longbow!
      const pull = atk * 0.25;
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, 0.52, -0.18, chestZ + 0.05, 0.1, 0.09, tunicMat);
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, 0.28 - pull, 0.22, chestZ + 0.08, 0.1, 0.09, tunicMat);
      // Curved 3D bamboo bow limbs
      v.drawCapsule(0.46, -0.2, chestZ + 0.75, 0.62, -0.18, chestZ + 0.05, 0.05, 0.06, WOOD_MAT);
      v.drawCapsule(0.62, -0.18, chestZ + 0.05, 0.46, -0.2, chestZ - 0.65, 0.06, 0.05, WOOD_MAT);
      // Drawn arrow
      v.drawCapsule(0.28 - pull, 0.1, chestZ + 0.06, 0.85 - pull * 0.5, -0.16, chestZ + 0.06, 0.03, 0.03, STEEL_MAT);
    } else if (type === 'skirmisher') {
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, lHandX, lHandY, lHandZ, 0.1, 0.09, tunicMat);
      this.sculptDhalShield(v, lHandX + 0.1, lHandY - 0.08, lHandZ, 0.36, teamCloth);
      const thr = atk * 0.55;
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.12, 0.35 + thr * 0.4, 0.32, chestZ + 0.35, 0.1, 0.09, tunicMat);
      v.drawCapsule(-0.2 + thr, 0.32, chestZ + 0.48, 1.15 + thr, 0.28, chestZ + 0.36, 0.045, 0.035, WOOD_MAT);
      v.drawCapsule(1.12 + thr, 0.28, chestZ + 0.36, 1.4 + thr, 0.28, chestZ + 0.34, 0.07, 0.02, STEEL_MAT);
    } else if (type === 'chakram') {
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, 0.34, -0.32, chestZ, 0.1, 0.09, tunicMat);
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.12, 0.42 + atk * 0.4, 0.32, chestZ + 0.28, 0.1, 0.09, tunicMat);
      // Gleaming Metallic 3D Steel Chakram Ring!
      const cx = 0.58 + atk * 0.45;
      const cz = chestZ + 0.32;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        v.drawEllipsoid(cx + Math.cos(a) * 0.22, 0.32 + Math.sin(a) * 0.22, cz, 0.06, 0.06, 0.05, STEEL_MAT);
      }
    } else if (type === 'bandukchi') {
      // Era 4 Toradar Matchlock Musketeer!
      const rec = atk * 0.18;
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, 0.56 - rec, -0.1, chestZ + 0.02, 0.1, 0.09, tunicMat);
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, 0.3 - rec, 0.22, chestZ, 0.1, 0.09, tunicMat);
      // Wooden stock + long steel/brass matchlock barrel
      v.drawCapsule(0.1 - rec, 0.22, chestZ - 0.04, 0.58 - rec, 0.06, chestZ + 0.04, 0.07, 0.06, WOOD_MAT);
      v.drawCapsule(0.55 - rec, 0.06, chestZ + 0.04, 1.48 - rec, -0.05, chestZ + 0.1, 0.055, 0.045, DARK_IRON_MAT);
      v.drawEllipsoid(1.0 - rec, 0.0, chestZ + 0.07, 0.065, 0.065, 0.065, GOLD_MAT);
    } else {
      // Khandayat / Paik / Velaikkarar / Mavala — Sculpted 3D Khanda Broadsword & Bossed Dhal Shield!
      v.drawCapsule(torsoLean, -0.36, chestZ + 0.08, lHandX, lHandY, lHandZ, 0.1, 0.09, tunicMat);
      this.sculptDhalShield(v, lHandX + 0.12, lHandY - 0.06, lHandZ, type === 'velaikkarar' ? 0.38 : 0.32, teamCloth);

      const swing = atk > 0.6 ? 1.0 : atk > 0 ? -0.6 : 0;
      const rHandX = 0.38 + (swing > 0 ? 0.35 : 0);
      const rHandZ = chestZ + (swing < 0 ? 0.35 : swing > 0 ? -0.14 : 0.02);
      v.drawCapsule(torsoLean, 0.36, chestZ + 0.08, rHandX, 0.32, rHandZ, 0.1, 0.09, tunicMat);
      // Brass basket hilt + gleaming broad Wootz steel blade!
      v.drawEllipsoid(rHandX, 0.32, rHandZ, 0.09, 0.09, 0.09, GOLD_MAT);
      const tipX = rHandX + (swing > 0 ? 0.85 : swing < 0 ? 0.15 : 0.42);
      const tipZ = rHandZ + (swing > 0 ? -0.25 : 0.85);
      v.drawCapsule(rHandX, 0.32, rHandZ, tipX, 0.24, tipZ, 0.08, 0.055, STEEL_MAT);
    }
  }

  private sculptDhalShield(
    v: VolumetricCanvas3D,
    x: number,
    y: number,
    z: number,
    r: number,
    teamCloth: MaterialProps,
  ): void {
    v.drawEllipsoid(x, y, z, 0.12, r, r, BRONZE_MAT);
    v.drawEllipsoid(x + 0.05, y, z, 0.08, r * 0.72, r * 0.72, teamCloth);
    // Central gleaming brass shield boss!
    v.drawEllipsoid(x + 0.1, y, z, 0.07, r * 0.25, r * 0.25, GOLD_MAT);
  }

  /** Sculpt a true 3D Biomechanical Galloping Indian Warhorse / Marwari Destrier / Mughal Zamburak Camel + Armored Rider! */
  private sculptCavalry(
    v: VolumetricCanvas3D,
    type: UnitTypeId,
    teamCloth: MaterialProps,
    teamDark: MaterialProps,
    pose: UnitPoseKey,
    upgradeTier: 0 | 1 | 2,
  ): void {
    const isCamel = type === 'zamburak';
    const isHeavy =
      type === 'lancer' ||
      type === 'marwari_lancer' ||
      type === 'iqta_horseman' ||
      (upgradeTier >= 2 && type === 'sawar');
    const isBow = type === 'horse_archer' || type === 'iqta_horseman';
    const { moving, phase, atk } = this.getWalkPhase(pose);

    const coatMat = isCamel
      ? CAMEL_HIDE_MAT
      : type === 'marwari_lancer'
        ? WHITE_HORSE_MAT
        : type === 'sawar'
          ? BAY_HORSE_MAT
          : CHESTNUT_HORSE_MAT;
    const maneMat: MaterialProps = isCamel
      ? LEATHER_MAT
      : type === 'marwari_lancer'
        ? CREAM_CLOTH_MAT
        : { color: { r: 42, g: 28, b: 18 }, kind: 'cloth' };

    // TRUE 8-PHASE ROTARY GALLOP BIOMECHANICS:
    // Suspension bounce + rocking pitch (forequarters lift on lead phase, hindquarters drive on push!)
    const rear = isHeavy && !isBow && atk > 0.5 ? 0.38 : 0;
    const gallopLift = moving ? Math.sin(phase) * 0.16 : 0;
    const frontPitch = moving ? Math.sin(phase) * 0.14 : 0;
    const hindPitch = moving ? -Math.sin(phase) * 0.12 : 0;
    const bodyZ = (isCamel ? 1.18 : 1.02) + Math.max(0, gallopLift);

    // 1. Real 4-Beat Articulated Galloping Horse Legs (Shoulder/Hip -> Bent Folding Knee -> Extending Cannon & Hoof!)
    const drawMountLeg = (hipX: number, hipY: number, legPhase: number, isFront: boolean) => {
      const s = Math.sin(legPhase);
      const c = Math.cos(legPhase);
      const sw = moving ? s * (isFront ? 0.62 : 0.58) : isFront && rear > 0 ? 0.46 : 0;
      const lift = moving ? Math.max(0, c) * (isFront ? 0.34 : 0.28) : isFront && rear > 0 ? 0.48 : 0;
      const hipZ = bodyZ - 0.12 + (isFront ? rear * 0.5 + frontPitch : hindPitch);
      // Realistic horse knee bends forward on front legs and backward (hock) on hind legs!
      const kneeBend = isFront ? lift * 0.48 : -lift * 0.35;
      const kneeX = hipX + sw * 0.55 + kneeBend;
      const kneeZ = hipZ * 0.52 + lift * 0.72;
      const hoofX = hipX + sw * 1.08 - (isFront && c > 0.2 ? c * 0.24 : 0);
      const hoofZ = 0.08 + lift * 0.9;
      v.drawCapsule(hipX, hipY, hipZ, kneeX, hipY, kneeZ, 0.15, 0.1, coatMat, 0.94);
      v.drawCapsule(kneeX, hipY, kneeZ, hoofX, hipY, hoofZ, 0.1, 0.075, coatMat, 0.9);
      v.drawEllipsoid(hoofX + 0.04, hipY, hoofZ, 0.1, 0.09, 0.08, DARK_WOOD_MAT, 0.85);
    };
    // Authentic 4-beat gallop timing offsets: Left-Hind -> Right-Hind -> Left-Front -> Right-Front!
    drawMountLeg(0.56, -0.26, phase, true);
    drawMountLeg(0.56, 0.26, phase + 0.65, true);
    drawMountLeg(-0.56, -0.26, phase + Math.PI + 0.25, false);
    drawMountLeg(-0.56, 0.26, phase + Math.PI + 0.9, false);

    // 2. Sculpted 3D Mount Anatomy (Barrel Torso + Rocking Muscular Chest + Driving Hindquarters + Streaming Tail!)
    v.drawEllipsoid(0, 0, bodyZ + rear * 0.15, 0.8, 0.36, 0.36, coatMat);
    v.drawEllipsoid(0.56, 0, bodyZ + 0.05 + rear * 0.35 + frontPitch, 0.44, 0.35, 0.36, coatMat);
    v.drawEllipsoid(-0.56, 0, bodyZ + 0.02 + hindPitch, 0.44, 0.36, 0.35, coatMat);
    if (isCamel) {
      v.drawEllipsoid(-0.04, 0, bodyZ + 0.34, 0.34, 0.28, 0.28, coatMat);
    }
    // Streaming Wind-Swept Galloping Tail!
    const tailWag = moving ? Math.sin(phase * 1.5) * 0.14 : 0;
    const tailStream = moving ? -0.35 : 0;
    v.drawCapsule(-0.88, 0, bodyZ + 0.06 + hindPitch, -1.28 + tailStream, tailWag, bodyZ - (moving ? 0.14 : 0.35), 0.11, 0.055, maneMat);

    // Royal Barding / Upgraded Stirrup-Barding Caparison!
    if (isHeavy || upgradeTier >= 1) {
      v.drawEllipsoid(0, 0, bodyZ - 0.02 + rear * 0.15, 0.86, 0.4, 0.3, teamCloth);
      v.drawEllipsoid(0.58, 0, bodyZ + 0.02 + rear * 0.35 + frontPitch, 0.46, 0.39, 0.28, upgradeTier >= 2 ? GOLD_MAT : STEEL_MAT);
      v.drawEllipsoid(0, 0, bodyZ - 0.22 + rear * 0.15, 0.84, 0.41, 0.07, GOLD_MAT);
    } else {
      v.drawEllipsoid(0, 0, bodyZ + 0.15, 0.38, 0.4, 0.24, teamCloth);
    }

    // 3. Rhythmic Pumping Galloping Neck & Sculpted Horse/Camel Head!
    const neckPump = moving ? Math.cos(phase) * 0.16 : 0;
    const neckBaseX = 0.66;
    const neckBaseZ = bodyZ + 0.15 + rear * 0.4 + frontPitch;
    const headX = (isCamel ? 1.26 : 1.08) + neckPump;
    const headZ = (isCamel ? bodyZ + 0.78 : bodyZ + 0.72) + rear * 0.5 + frontPitch - neckPump * 0.35;
    if (isCamel) {
      // Classic S-curved camel neck
      v.drawCapsule(neckBaseX, 0, neckBaseZ, 1.02, 0, bodyZ + 0.05, 0.18, 0.15, coatMat);
      v.drawCapsule(1.02, 0, bodyZ + 0.05, headX, 0, headZ, 0.16, 0.14, coatMat);
    } else {
      v.drawCapsule(neckBaseX, 0, neckBaseZ, headX - 0.08, 0, headZ, 0.24, 0.16, coatMat);
      // Mane ridge
      v.drawCapsule(neckBaseX - 0.08, 0, neckBaseZ + 0.16, headX - 0.16, 0, headZ + 0.1, 0.1, 0.07, maneMat);
    }
    // Sculpted Snout & Ears
    v.drawEllipsoid(headX + 0.16, 0, headZ - 0.06, 0.28, 0.15, 0.16, coatMat);
    if (isHeavy) {
      // Steel Chamfron forehead plate + royal crest!
      v.drawEllipsoid(headX + 0.18, 0, headZ + 0.04, 0.2, 0.14, 0.11, STEEL_MAT);
      v.drawEllipsoid(headX, 0, headZ + 0.22, 0.08, 0.08, 0.14, teamCloth);
    }

    // 4. Sculpted 3D Armored Rider Seated Astride!
    const rZ = (isCamel ? bodyZ + 0.56 : bodyZ + 0.42) + rear * 0.2;
    const riderMat = isHeavy ? STEEL_MAT : teamCloth;
    // Rider legs gripping saddle
    v.drawCapsule(0, -0.36, rZ, 0.1, -0.4, rZ - 0.45, 0.12, 0.09, teamDark);
    v.drawCapsule(0, 0.36, rZ, 0.1, 0.4, rZ - 0.45, 0.12, 0.09, teamDark);
    // Broad sculpted chest + pauldrons
    v.drawEllipsoid(0.02, 0, rZ + 0.28, 0.28, 0.34, 0.34, riderMat);
    v.drawEllipsoid(0.02, -0.34, rZ + 0.42, 0.15, 0.15, 0.14, isHeavy ? GOLD_MAT : teamCloth);
    v.drawEllipsoid(0.02, 0.34, rZ + 0.42, 0.15, 0.15, 0.14, isHeavy ? GOLD_MAT : teamCloth);
    // Flowing Rider Cape
    v.drawCapsule(-0.22, 0, rZ + 0.46, -0.65 - (moving ? 0.18 : 0), 0, rZ + 0.06, 0.2, 0.26, teamCloth);
    // Head + Helmet / Royal Rajput Turban + Plume
    v.drawEllipsoid(0.06, 0, rZ + 0.74, 0.2, 0.2, 0.22, SKIN_MAT);
    if (isHeavy) {
      v.drawDome(0.06, 0, rZ + 0.82, 0.23, 0.28, STEEL_MAT, false);
      v.drawCapsule(0.06, 0, rZ + 1.08, -0.1, 0, rZ + 1.28, 0.06, 0.03, teamCloth);
    } else {
      v.drawEllipsoid(0.06, 0, rZ + 0.88, 0.25, 0.25, 0.15, teamCloth);
      v.drawEllipsoid(0.16, 0, rZ + 0.94, 0.08, 0.08, 0.08, GOLD_MAT);
    }

    // 5. Cavalry Weaponry (3D Swivel Cannon / Composite Horse-Bow / Heavy Couched Lance!)
    if (isCamel) {
      const rec = atk * 0.22;
      v.drawCapsule(0.28 - rec, 0.22, rZ + 0.22, 1.55 - rec, 0.16, rZ + 0.3, 0.11, 0.08, BRONZE_MAT);
      v.drawEllipsoid(0.75 - rec, 0.2, rZ + 0.25, 0.12, 0.12, 0.12, GOLD_MAT);
      v.drawCapsule(0.02, 0.34, rZ + 0.4, 0.42 - rec, 0.24, rZ + 0.22, 0.09, 0.08, riderMat);
    } else if (isBow) {
      const pull = atk * 0.25;
      v.drawCapsule(0.02, -0.34, rZ + 0.4, 0.56, -0.18, rZ + 0.34, 0.09, 0.08, riderMat);
      v.drawCapsule(0.02, 0.34, rZ + 0.4, 0.28 - pull, 0.2, rZ + 0.36, 0.09, 0.08, riderMat);
      v.drawCapsule(0.52, -0.2, rZ + 0.82, 0.68, -0.18, rZ + 0.34, 0.045, 0.055, WOOD_MAT);
      v.drawCapsule(0.68, -0.18, rZ + 0.34, 0.52, -0.2, rZ - 0.14, 0.055, 0.045, WOOD_MAT);
    } else {
      // Heavy Couched War Lance + Gleaming Steel Spearhead + Fluttering Pennant!
      const thrust = atk * 0.68;
      v.drawCapsule(0.02, 0.34, rZ + 0.4, 0.42 + thrust * 0.4, 0.34, rZ + 0.26, 0.1, 0.09, riderMat);
      this.sculptDhalShield(v, 0.28, -0.44, rZ + 0.26, 0.28, teamCloth);
      v.drawCapsule(-0.6 + thrust, 0.38, rZ + 0.12, 1.85 + thrust, 0.32, rZ + 0.48 - atk * 0.26, 0.055, 0.045, WOOD_MAT);
      v.drawCapsule(1.82 + thrust, 0.32, rZ + 0.48 - atk * 0.26, 2.32 + thrust, 0.31, rZ + 0.54 - atk * 0.3, 0.09, 0.02, STEEL_MAT);
      v.drawEllipsoid(1.48 + thrust, 0.34, rZ + 0.32 - atk * 0.2, 0.28, 0.06, 0.14, teamCloth);
    }
  }

  /** Sculpt a Towering, Majestic 3D Lumbering Indian War Elephant & Vijayanagara Nayaka Howdah Elephant! */
  private sculptWarElephant(
    v: VolumetricCanvas3D,
    type: UnitTypeId,
    teamCloth: MaterialProps,
    teamDark: MaterialProps,
    pose: UnitPoseKey,
    upgradeTier: 0 | 1 | 2,
  ): void {
    const isNayaka = type === 'nayaka_elephant';
    const { moving, phase, atk } = this.getWalkPhase(pose);
    // Heavy lumbering elephant amble: lateral weight shift + gentle vertical heave!
    const swayY = moving ? Math.sin(phase) * 0.11 : 0;
    const bounce = moving ? Math.abs(Math.sin(phase)) * 0.13 : 0;
    const rear = atk * 0.28;
    const bodyZ = 1.48 + bounce;
    void upgradeTier;

    // 1. Massive 4-Pillar Articulated Elephant Legs!
    const drawEleLeg = (lx: number, ly: number, lPhase: number, isFront: boolean) => {
      const sw = moving ? Math.sin(lPhase) * 0.36 : 0;
      const lift = moving ? Math.max(0, Math.cos(lPhase)) * 0.16 : isFront ? rear * 0.45 : 0;
      const hipZ = bodyZ - 0.25 + (isFront ? rear * 0.45 : 0);
      v.drawCapsule(lx, ly, hipZ, lx + sw * 0.6, ly, hipZ * 0.48 + lift * 0.6, 0.29, 0.25, ELEPHANT_HIDE_MAT, 0.94);
      v.drawCapsule(lx + sw * 0.6, ly, hipZ * 0.48 + lift * 0.6, lx + sw, ly, 0.16 + lift, 0.24, 0.25, ELEPHANT_DARK_MAT, 0.88);
    };
    drawEleLeg(0.68, -0.48, phase, true);
    drawEleLeg(0.68, 0.48, phase + Math.PI, true);
    drawEleLeg(-0.74, -0.48, phase + Math.PI, false);
    drawEleLeg(-0.74, 0.48, phase, false);

    // 2. Massive Sculpted Volumetric Elephant Torso & Hindquarters!
    v.drawEllipsoid(0, 0, bodyZ + rear * 0.18, 1.18, 0.76, 0.78, ELEPHANT_HIDE_MAT);
    v.drawEllipsoid(0.66, 0, bodyZ + 0.08 + rear * 0.32, 0.72, 0.68, 0.72, ELEPHANT_HIDE_MAT);
    v.drawEllipsoid(-0.76, 0, bodyZ - 0.06, 0.64, 0.68, 0.66, ELEPHANT_DARK_MAT);
    // Tail
    v.drawCapsule(-1.32, 0, bodyZ - 0.05, -1.56, 0.08, bodyZ - 0.65, 0.08, 0.05, ELEPHANT_DARK_MAT);

    // 3. Lavish 3D Silk & Steel Caparison Armor Blanket with Gold Trim!
    v.drawEllipsoid(0.02, 0, bodyZ + 0.04 + rear * 0.18, 1.06, 0.83, 0.64, teamCloth);
    v.drawEllipsoid(0.02, 0, bodyZ - 0.34 + rear * 0.18, 1.04, 0.84, 0.1, GOLD_MAT);
    v.drawEllipsoid(0.02, 0, bodyZ + 0.06 + rear * 0.18, 0.82, 0.85, 0.24, STEEL_MAT);

    // 4. Sculpted Elephant Head, Painted Forehead Plate, Flapping 3D Ears, Ivory Tusks & Curved Trunk!
    const hx = 1.26;
    const hz = bodyZ + 0.24 + rear * 0.45;
    v.drawEllipsoid(hx, 0, hz, 0.56, 0.52, 0.58, ELEPHANT_HIDE_MAT);
    // Ornate Gold & Crimson Forehead Chamfron Tilak!
    v.drawEllipsoid(hx + 0.36, 0, hz + 0.12, 0.24, 0.32, 0.32, GOLD_MAT);
    v.drawEllipsoid(hx + 0.44, 0, hz + 0.12, 0.18, 0.18, 0.18, teamCloth);

    // Large Sculpted Flapping Ears
    const earFlare = atk * 0.18;
    v.drawEllipsoid(hx - 0.24, -0.58 - earFlare, hz - 0.02, 0.18, 0.34, 0.48, ELEPHANT_DARK_MAT);
    v.drawEllipsoid(hx - 0.24, 0.58 + earFlare, hz - 0.02, 0.18, 0.34, 0.48, ELEPHANT_DARK_MAT);

    // 3-Segment Prehensile Curved 3D Trunk (sways naturally while lumbering & curls heroically skyward when attacking!)
    const trLift = atk * 0.85;
    const trSway = moving ? Math.sin(phase) * 0.18 : 0;
    const tx1 = hx + 0.58;
    const tz1 = hz - 0.32 + trLift * 0.3;
    const tx2 = hx + 0.68 + trLift * 0.25 + (moving ? Math.cos(phase) * 0.1 : 0);
    const tz2 = hz - 0.92 + trLift * 0.9;
    const tx3 = hx + 0.52 + trLift * 0.4;
    const tz3 = hz - 1.15 + trLift * 1.25;
    v.drawCapsule(hx + 0.36, swayY, hz - 0.06, tx1, trSway * 0.5, tz1, 0.24, 0.18, ELEPHANT_HIDE_MAT);
    v.drawCapsule(tx1, trSway * 0.5, tz1, tx2, trSway, tz2, 0.18, 0.13, ELEPHANT_HIDE_MAT);
    v.drawCapsule(tx2, trSway, tz2, tx3, trSway * 1.2, tz3, 0.13, 0.09, ELEPHANT_DARK_MAT);

    // Twin Curved Glossy Ivory War Tusks with Brass Spiked Caps!
    for (const side of [-0.28, 0.28]) {
      const mX = hx + 0.74;
      const mZ = hz - 0.34 + rear * 0.2;
      const eX = hx + 1.22;
      const eZ = hz - 0.1 + atk * 0.32;
      v.drawCapsule(hx + 0.28, side, hz - 0.28, mX, side * 1.15, mZ, 0.11, 0.09, IVORY_MAT);
      v.drawCapsule(mX, side * 1.15, mZ, eX, side * 1.22, eZ, 0.09, 0.04, IVORY_MAT);
      v.drawCapsule(eX - 0.14, side * 1.2, eZ - 0.05, eX + 0.08, side * 1.24, eZ + 0.04, 0.06, 0.03, GOLD_MAT);
    }

    // 5. Seated 3D Mahout Driver on Elephant Neck!
    const mx = 0.78;
    const mz = bodyZ + 0.8 + rear * 0.35;
    v.drawEllipsoid(mx, 0, mz, 0.22, 0.26, 0.26, teamDark);
    v.drawEllipsoid(mx + 0.02, 0, mz + 0.34, 0.16, 0.16, 0.18, SKIN_MAT);
    v.drawEllipsoid(mx + 0.02, 0, mz + 0.44, 0.2, 0.2, 0.12, CREAM_CLOTH_MAT);

    // 6. Sculpted 3D Royal Howdah Battle Turret!
    const howZ = bodyZ + 0.88 + rear * 0.18;
    v.drawBox(-0.08, 0, howZ, 0.62, 0.54, 0.28, isNayaka ? GOLD_MAT : WOOD_MAT);
    v.drawBox(-0.08, 0, howZ + 0.18, 0.56, 0.48, 0.14, teamCloth);
    // Armed Warrior(s) inside the Howdah!
    v.drawEllipsoid(-0.24, 0, howZ + 0.48, 0.22, 0.26, 0.26, STEEL_MAT);
    v.drawEllipsoid(-0.24, 0, howZ + 0.8, 0.16, 0.16, 0.18, SKIN_MAT);
    v.drawEllipsoid(-0.24, 0, howZ + 0.9, 0.2, 0.2, 0.12, teamCloth);

    if (isNayaka) {
      // Vijayanagara Gilded 4-Pillared Canopy Dome + Second Howdah Archer!
      v.drawEllipsoid(0.24, 0, howZ + 0.48, 0.2, 0.24, 0.24, teamCloth);
      v.drawEllipsoid(0.24, 0, howZ + 0.8, 0.15, 0.15, 0.17, SKIN_MAT);
      for (const [px, py] of [[-0.56, -0.46], [-0.56, 0.46], [0.42, -0.46], [0.42, 0.46]]) {
        v.drawCapsule(px, py, howZ + 0.25, px, py, howZ + 1.18, 0.05, 0.05, GOLD_MAT);
      }
      v.drawDome(-0.08, 0, howZ + 1.18, 0.62, 0.44, teamCloth, true);
      v.drawEllipsoid(-0.08, 0, howZ + 1.68, 0.11, 0.11, 0.13, GOLD_MAT);
    }
  }

  /** Sculpt 3D Topkhana Brass Cannon, Iron Baan Rocket Cart, Manjaniq Trebuchet & Battering Ram! */
  private sculptSiege(
    v: VolumetricCanvas3D,
    type: UnitTypeId,
    teamCloth: MaterialProps,
    pose: UnitPoseKey,
  ): void {
    const { moving, phase, atk } = this.getWalkPhase(pose);
    const recoil = (type === 'cannon' || type === 'baan_cart') ? -atk * 0.3 : 0;
    const wheelAng = moving ? phase : 0;

    // 3D Carved Timber Gun Carriage + 3D Spoked Wheels!
    v.drawBox(recoil, 0, 0.56, 0.88, 0.48, 0.18, WOOD_MAT);
    this.sculptWheel3D(v, -0.45 + recoil, -0.56, 0.4, 0.4, wheelAng);
    this.sculptWheel3D(v, -0.45 + recoil, 0.56, 0.4, 0.4, wheelAng);
    this.sculptWheel3D(v, 0.48 + recoil, -0.56, 0.4, 0.4, wheelAng);
    this.sculptWheel3D(v, 0.48 + recoil, 0.56, 0.4, 0.4, wheelAng);

    if (type === 'cannon') {
      // Heavy Imperial Cast-Bronze Topkhana Barrel with Metallic Specular Gleam!
      v.drawCapsule(-0.72 + recoil, 0, 0.94, 1.28 + recoil, 0, 1.06, 0.27, 0.18, BRONZE_MAT);
      // Decorative gold reinforcement bands + breech knob
      v.drawEllipsoid(-0.82 + recoil, 0, 0.92, 0.15, 0.15, 0.15, GOLD_MAT);
      v.drawEllipsoid(-0.18 + recoil, 0, 0.98, 0.27, 0.27, 0.27, GOLD_MAT);
      v.drawEllipsoid(0.55 + recoil, 0, 1.02, 0.22, 0.22, 0.22, GOLD_MAT);
      v.drawEllipsoid(1.28 + recoil, 0, 1.06, 0.16, 0.16, 0.16, DARK_IRON_MAT);
      // 3D Artillery Crewman standing beside breech
      this.sculptMiniCrew3D(v, -1.12, 0.35, teamCloth);
    } else if (type === 'baan_cart') {
      // Historically Authentic Indian Iron-Cased Baan Rocket Battery!
      v.drawBox(recoil - 0.1, 0, 0.98, 0.56, 0.46, 0.32, teamCloth);
      for (const ry of [-0.32, -0.1, 0.1, 0.32]) {
        v.drawCapsule(-0.5 + recoil, ry, 1.04, 1.05 + recoil, ry, 1.54, 0.08, 0.075, STEEL_MAT);
        v.drawEllipsoid(1.08 + recoil, ry, 1.56, 0.09, 0.09, 0.09, EMBER_MAT);
      }
      this.sculptMiniCrew3D(v, -1.08, 0.35, teamCloth);
    } else if (type === 'manjaniq') {
      // Heavy Timber A-Frame + Animated Whipping Throwing Arm + Counterweight Box!
      v.drawCapsule(-0.6, -0.4, 0.65, 0, -0.25, 1.95, 0.12, 0.1, WOOD_MAT);
      v.drawCapsule(0.6, -0.4, 0.65, 0, -0.25, 1.95, 0.12, 0.1, WOOD_MAT);
      v.drawCapsule(-0.6, 0.4, 0.65, 0, 0.25, 1.95, 0.12, 0.1, WOOD_MAT);
      v.drawCapsule(0.6, 0.4, 0.65, 0, 0.25, 1.95, 0.12, 0.1, WOOD_MAT);
      const tilt = -0.6 + atk * 1.65;
      const tipX = Math.cos(tilt) * -1.25;
      const tipZ = 1.9 + Math.sin(tilt) * -1.15;
      const cwX = Math.cos(tilt) * 0.72;
      const cwZ = 1.9 + Math.sin(tilt) * 0.72;
      v.drawCapsule(tipX, 0, tipZ, cwX, 0, cwZ, 0.1, 0.12, WOOD_MAT);
      v.drawBox(cwX, 0, cwZ - 0.32, 0.26, 0.26, 0.26, { color: { r: 132, g: 126, b: 118 }, kind: 'stone' });
      v.drawEllipsoid(tipX, 0, tipZ, 0.16, 0.16, 0.16, CREAM_CLOTH_MAT);
    } else {
      // Hide-Covered Timber Battering Ram with Lunging Iron Ram Head!
      const ramShift = atk * 0.55;
      v.drawCapsule(-0.65 + ramShift, 0, 0.72, 1.48 + ramShift, 0, 0.72, 0.18, 0.18, WOOD_MAT);
      v.drawEllipsoid(1.52 + ramShift, 0, 0.72, 0.24, 0.22, 0.22, STEEL_MAT);
      // Sloped armored timber roof
      v.drawBox(0, 0, 1.15, 0.92, 0.58, 0.32, teamCloth);
      v.drawBox(0, 0, 1.44, 0.85, 0.34, 0.16, DARK_WOOD_MAT);
    }
  }

  private sculptWheel3D(
    v: VolumetricCanvas3D,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    rot: number,
  ): void {
    // 3D wooden tire rim + rotating spokes
    const segs = 8;
    for (let i = 0; i < segs; i++) {
      const a = rot + (i / segs) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      v.drawEllipsoid(x, cy, z, 0.08, 0.07, 0.08, DARK_WOOD_MAT);
    }
    for (let i = 0; i < 2; i++) {
      const a = rot + (i * Math.PI) / 2;
      v.drawCapsule(
        cx - Math.cos(a) * r,
        cy,
        cz - Math.sin(a) * r,
        cx + Math.cos(a) * r,
        cy,
        cz + Math.sin(a) * r,
        0.045,
        0.045,
        WOOD_MAT,
      );
    }
    v.drawEllipsoid(cx, cy, cz, 0.11, 0.11, 0.11, GOLD_MAT);
  }

  private sculptMiniCrew3D(
    v: VolumetricCanvas3D,
    x: number,
    y: number,
    teamCloth: MaterialProps,
  ): void {
    v.drawCapsule(x, y - 0.12, 0.52, x, y - 0.12, 0.08, 0.09, 0.08, LEATHER_MAT);
    v.drawCapsule(x, y + 0.12, 0.52, x, y + 0.12, 0.08, 0.09, 0.08, LEATHER_MAT);
    v.drawEllipsoid(x, y, 0.9, 0.22, 0.24, 0.26, teamCloth);
    v.drawEllipsoid(x, y, 1.28, 0.16, 0.16, 0.18, SKIN_MAT);
    v.drawEllipsoid(x, y, 1.38, 0.2, 0.2, 0.12, teamCloth);
  }

  /** Sculpt 3D Ox-Drawn Vyapari Guild Spice & Silk Trade Wagon */
  private sculptTradeCart(
    v: VolumetricCanvas3D,
    teamCloth: MaterialProps,
    pose: UnitPoseKey,
  ): void {
    const { moving, phase } = this.getWalkPhase(pose);
    const sw = moving ? Math.sin(phase) * 0.26 : 0;

    // 3D Humped Indian Zebu Ox pulling in front!
    v.drawEllipsoid(0.95, 0, 0.66, 0.48, 0.28, 0.28, OX_HIDE_MAT);
    v.drawEllipsoid(1.12, 0, 0.92, 0.22, 0.2, 0.2, OX_HIDE_MAT); // hump
    v.drawEllipsoid(1.48, 0, 0.76, 0.2, 0.16, 0.18, OX_HIDE_MAT); // head
    v.drawCapsule(1.22, -0.18, 0.55, 1.22 + sw, -0.18, 0.08, 0.09, 0.07, OX_HIDE_MAT);
    v.drawCapsule(1.22, 0.18, 0.55, 1.22 - sw, 0.18, 0.08, 0.09, 0.07, OX_HIDE_MAT);
    v.drawCapsule(0.68, -0.18, 0.55, 0.68 - sw, -0.18, 0.08, 0.09, 0.07, OX_HIDE_MAT);
    v.drawCapsule(0.68, 0.18, 0.55, 0.68 + sw, 0.18, 0.08, 0.09, 0.07, OX_HIDE_MAT);

    // Wooden Wagon Bed + Arched Silk Canopy + Rotating Wheels!
    v.drawBox(-0.45, 0, 0.58, 0.72, 0.48, 0.18, WOOD_MAT);
    v.drawEllipsoid(-0.45, 0, 1.02, 0.7, 0.5, 0.44, CREAM_CLOTH_MAT);
    v.drawEllipsoid(-0.45, 0, 1.08, 0.22, 0.52, 0.46, teamCloth);
    this.sculptWheel3D(v, -0.45, -0.56, 0.42, 0.42, moving ? phase : 0);
    this.sculptWheel3D(v, -0.45, 0.56, 0.42, 0.42, moving ? phase : 0);
  }

  /** Sculpt a High-Detail Realistic Woolly Indian Goshala Sheep (Curly Fleece Tufts, Dark Tapered Muzzle & Floppy Ears!) */
  private sculptSheep(v: VolumetricCanvas3D, teamCloth: MaterialProps, pose: UnitPoseKey): void {
    const { moving, phase } = this.getWalkPhase(pose);
    const sw = moving ? Math.sin(phase) * 0.2 : 0;
    const bounce = moving ? Math.abs(Math.sin(phase)) * 0.06 : 0;
    const fleeceHi: MaterialProps = { color: { r: 242, g: 236, b: 218 }, kind: 'cloth' };
    const fleeceMid: MaterialProps = { color: { r: 224, g: 214, b: 194 }, kind: 'cloth' };
    const fleeceShade: MaterialProps = { color: { r: 198, g: 186, b: 164 }, kind: 'cloth' };
    const faceMat: MaterialProps = { color: { r: 62, g: 52, b: 44 }, kind: 'hide' };
    const hoofMat: MaterialProps = { color: { r: 38, g: 32, b: 28 }, kind: 'hide' };

    // 4 Delicate Articulated Cloven Legs & Hooves
    const drawHoof = (lx: number, ly: number, lPhase: number) => {
      const s = moving ? Math.sin(lPhase) * 0.2 : 0;
      const l = moving ? Math.max(0, Math.cos(lPhase)) * 0.1 : 0;
      v.drawCapsule(lx, ly, 0.44 + bounce, lx + s * 0.6, ly, 0.24 + l, 0.065, 0.05, faceMat);
      v.drawCapsule(lx + s * 0.6, ly, 0.24 + l, lx + s, ly, 0.04 + l, 0.05, 0.04, hoofMat);
    };
    drawHoof(0.26, -0.16, phase);
    drawHoof(0.26, 0.16, phase + Math.PI);
    drawHoof(-0.28, -0.16, phase + Math.PI);
    drawHoof(-0.28, 0.16, phase);

    // Sculpted Multi-Tuft Curly Fleece Body (9 overlapping organic wool clouds so it looks genuinely woolly!)
    const bz = 0.56 + bounce;
    v.drawEllipsoid(0, 0, bz, 0.46, 0.31, 0.28, fleeceMid);
    v.drawEllipsoid(-0.24, -0.14, bz + 0.06, 0.24, 0.21, 0.21, fleeceHi);
    v.drawEllipsoid(-0.24, 0.14, bz + 0.04, 0.24, 0.21, 0.2, fleeceShade);
    v.drawEllipsoid(0.02, -0.16, bz + 0.1, 0.24, 0.22, 0.22, fleeceHi);
    v.drawEllipsoid(0.02, 0.16, bz + 0.08, 0.24, 0.22, 0.2, fleeceMid);
    v.drawEllipsoid(0.24, -0.1, bz + 0.08, 0.22, 0.2, 0.2, fleeceHi);
    v.drawEllipsoid(0.24, 0.1, bz + 0.06, 0.22, 0.2, 0.19, fleeceMid);
    v.drawEllipsoid(-0.04, 0, bz + 0.18, 0.3, 0.22, 0.16, fleeceHi);
    // Short drooping woolly tail
    v.drawCapsule(-0.44, 0, bz + 0.02, -0.52, 0, bz - 0.18, 0.1, 0.07, fleeceShade);

    // Distinct Woven Shepherd Team-Colored Saddle-Blanket & Collar (when claimed by an empire,
    // immediately distinguishes owned sheep from plain cream wild Gaia sheep just like AoE II!)
    const isClaimed =
      Math.abs(teamCloth.color.r - 216) > 8 ||
      Math.abs(teamCloth.color.g - 207) > 8 ||
      Math.abs(teamCloth.color.b - 184) > 8;
    if (isClaimed) {
      v.drawEllipsoid(-0.02, 0, bz + 0.14, 0.26, 0.29, 0.19, teamCloth);
      v.drawEllipsoid(0.38, 0, bz + 0.04, 0.13, 0.2, 0.19, teamCloth);
    } else {
      v.drawEllipsoid(0.38, 0, bz + 0.04, 0.11, 0.16, 0.16, fleeceShade);
    }

    // Arched Woolly Neck, Distinct Tapered Dark Face/Muzzle, Curly Forelock & Floppy Horizontal Ears!
    const headX = moving ? 0.62 : 0.68;
    const headZ = moving ? bz + 0.18 : 0.34; // lowers gracefully to graze grass when idle!
    v.drawCapsule(0.36, 0, bz + 0.06, headX - 0.12, 0, headZ + 0.06, 0.15, 0.12, fleeceMid);
    v.drawEllipsoid(headX, 0, headZ, 0.2, 0.14, 0.15, faceMat);
    v.drawEllipsoid(headX + 0.15, 0, headZ - 0.05, 0.12, 0.09, 0.09, hoofMat); // tapered muzzle
    v.drawEllipsoid(headX - 0.06, 0, headZ + 0.14, 0.15, 0.13, 0.1, fleeceHi); // curly crown wool!
    // Characteristic floppy sheep ears sticking out sideways!
    v.drawCapsule(headX - 0.06, -0.12, headZ + 0.06, headX - 0.14, -0.28, headZ - 0.04, 0.05, 0.03, faceMat);
    v.drawCapsule(headX - 0.06, 0.12, headZ + 0.06, headX - 0.14, 0.28, headZ - 0.04, 0.05, 0.03, faceMat);
    void sw;
  }

  /** Sculpt a Graceful Wild Indian Chital Spotted Deer with Branching Antlers */
  private sculptDeer(v: VolumetricCanvas3D, pose: UnitPoseKey): void {
    const { moving, phase } = this.getWalkPhase(pose);
    const sw = moving ? Math.sin(phase) * 0.28 : 0;
    const fawn: MaterialProps = { color: { r: 178, g: 118, b: 64 }, kind: 'hide' };
    const belly: MaterialProps = { color: { r: 236, g: 224, b: 196 }, kind: 'hide' };

    // Long slender bounding legs
    v.drawCapsule(0.3, -0.14, 0.58, 0.3 + sw, -0.14, 0.05, 0.06, 0.04, fawn);
    v.drawCapsule(0.3, 0.14, 0.58, 0.3 - sw, 0.14, 0.05, 0.06, 0.04, fawn);
    v.drawCapsule(-0.32, -0.14, 0.58, -0.32 - sw, -0.14, 0.05, 0.06, 0.04, fawn);
    v.drawCapsule(-0.32, 0.14, 0.58, -0.32 + sw, 0.14, 0.05, 0.06, 0.04, fawn);

    // Graceful fawn torso + iconic Chital white spots!
    v.drawEllipsoid(0, 0, 0.68, 0.48, 0.22, 0.22, fawn);
    v.drawEllipsoid(-0.12, -0.19, 0.76, 0.06, 0.04, 0.05, belly);
    v.drawEllipsoid(0.1, -0.2, 0.74, 0.05, 0.04, 0.05, belly);
    v.drawEllipsoid(-0.1, 0.19, 0.76, 0.06, 0.04, 0.05, belly);
    v.drawEllipsoid(0.12, 0.2, 0.74, 0.05, 0.04, 0.05, belly);

    // Slender neck, alert head & branching antlers
    v.drawCapsule(0.34, 0, 0.74, 0.56, 0, 1.06, 0.11, 0.08, fawn);
    v.drawEllipsoid(0.66, 0, 1.12, 0.18, 0.11, 0.12, fawn);
    v.drawCapsule(0.58, -0.06, 1.2, 0.48, -0.22, 1.48, 0.03, 0.02, IVORY_MAT);
    v.drawCapsule(0.58, 0.06, 1.2, 0.48, 0.22, 1.48, 0.03, 0.02, IVORY_MAT);
  }

  /**
   * Sculpt True 3D Medieval Indian Naval Vessels:
   * - Machua Fishing Boat (curved Malabar hull, bamboo mast, fisherman & fish baskets)
   * - Chola Nauka War Galley (curved upturned prow, billowing team lateen sail, deck shields & oars)
   * - Agni-Nauka Fire Ship (bronze Makara flame-thrower prow & blazing pitch brazier)
   * - Kappal Trade Dhow (twin spice-merchant lateen sails & colorful cargo bales)
   * - Ghurab Cannon Frigate (imposing twin-masted Maratha/Mughal gunboat with broadside brass cannons!)
   */
  private sculptNavalShip(
    v: VolumetricCanvas3D,
    type: UnitTypeId,
    teamCloth: MaterialProps,
    teamDark: MaterialProps,
    pose: UnitPoseKey,
  ): void {
    const { moving, phase, atk } = this.getWalkPhase(pose);
    const oarSw = moving ? Math.sin(phase) * 0.22 : 0;
    const isFrigate = type === 'cannon_frigate';
    const isBoat = type === 'fishing_boat';

    const hullLen = isFrigate ? 1.72 : isBoat ? 1.12 : 1.48;
    const hullW = isFrigate ? 0.62 : isBoat ? 0.4 : 0.5;
    const hullMat = isFrigate || type === 'fire_ship' ? DARK_WOOD_MAT : WOOD_MAT;

    // 1. Sculpted Curved Teak Ship Hull + Upturned Indian Proa Bow & Stern!
    v.drawEllipsoid(0, 0, 0.28, hullLen, hullW, 0.28, hullMat);
    v.drawBox(0, 0, 0.42, hullLen * 0.72, hullW * 0.78, 0.08, WOOD_MAT); // timber deck planks
    // Sweeping upturned Indian bowsprit / Makara prow!
    v.drawCapsule(hullLen * 0.68, 0, 0.34, hullLen * 1.06, 0, 0.86, 0.15, 0.07, hullMat);
    v.drawEllipsoid(hullLen * 1.08, 0, 0.9, 0.11, 0.11, 0.11, GOLD_MAT);
    // Raised carved stern deck castle
    v.drawBox(-hullLen * 0.56, 0, 0.6, hullLen * 0.3, hullW * 0.74, 0.2, hullMat);
    v.drawBox(-hullLen * 0.56, 0, 0.8, hullLen * 0.32, hullW * 0.76, 0.05, teamCloth);

    if (type === 'fishing_boat') {
      // Machua Boat: Tilted bamboo mast + furled cream sail + standing fisherman + wicker fish baskets!
      v.drawCylinder(0.05, 0, 0.44, 1.85, 0.06, 0.045, BAMBOO_MAT);
      v.drawCapsule(-0.55, 0.12, 1.5, 0.75, -0.1, 1.72, 0.05, 0.04, WOOD_MAT);
      v.drawEllipsoid(0.1, 0.05, 1.38, 0.42, 0.12, 0.34, CREAM_CLOTH_MAT);
      v.drawEllipsoid(0.1, 0.05, 1.38, 0.14, 0.14, 0.35, teamCloth);
      // Fisherman on deck + woven fish catch baskets
      this.sculptMiniCrew3D(v, -0.35, 0, teamCloth);
      v.drawEllipsoid(0.48, -0.14, 0.56, 0.16, 0.14, 0.14, { color: { r: 214, g: 178, b: 92 }, kind: 'wood' });
      v.drawEllipsoid(0.48, 0.14, 0.56, 0.16, 0.14, 0.14, STEEL_MAT); // silvery fish catch!
    } else if (type === 'fire_ship') {
      // Agni-Nauka: Iron-plated ramming bow + gleaming Bronze Flame-Siphon + Blazing Deck Brazier!
      v.drawCapsule(hullLen * 0.72, 0, 0.62, hullLen * 1.24, 0, 0.74, 0.16, 0.1, BRONZE_MAT);
      v.drawEllipsoid(hullLen * 1.28, 0, 0.74, 0.14, 0.14, 0.14, EMBER_MAT);
      v.drawCylinder(0.2, 0, 0.46, 0.88, 0.24, 0.28, DARK_IRON_MAT);
      v.drawEllipsoid(0.2, 0, 0.96, 0.22, 0.22, 0.24, EMBER_MAT);
      // Curved iron-framed lateen sail
      v.drawCylinder(-0.18, 0, 0.46, 2.05, 0.07, 0.05, DARK_WOOD_MAT);
      v.drawEllipsoid(-0.08, 0.06, 1.48, 0.54, 0.16, 0.48, teamDark);
      v.drawEllipsoid(-0.08, 0.06, 1.48, 0.18, 0.18, 0.5, GOLD_MAT);
    } else if (type === 'trade_dhow') {
      // Kappal Spice Dhow: Twin billowing cream-and-saffron Indian Ocean lateen sails + cargo bales!
      v.drawCylinder(0.22, 0, 0.46, 2.25, 0.075, 0.055, WOOD_MAT);
      v.drawEllipsoid(0.32, 0.08, 1.56, 0.64, 0.18, 0.56, CREAM_CLOTH_MAT);
      v.drawEllipsoid(0.32, 0.08, 1.56, 0.22, 0.2, 0.58, teamCloth);
      // Stacked spice & silk merchant bales amidships
      v.drawBox(-0.12, -0.18, 0.64, 0.22, 0.18, 0.16, { color: { r: 228, g: 138, b: 36 }, kind: 'cloth' });
      v.drawBox(-0.12, 0.18, 0.64, 0.22, 0.18, 0.16, teamCloth);
      v.drawEllipsoid(0.45, 0, 0.62, 0.18, 0.18, 0.16, GOLD_MAT);
    } else if (type === 'cannon_frigate') {
      // Ghurab Imperial Cannon Frigate: Twin tall masts, gilded stern lantern, broadside Brass Topkhana Cannons!
      v.drawCylinder(0.36, 0, 0.48, 2.68, 0.09, 0.065, WOOD_MAT);
      v.drawCylinder(-0.46, 0, 0.48, 2.28, 0.08, 0.055, WOOD_MAT);
      // Billowing main & mizzen sails with royal gold trim
      v.drawEllipsoid(0.48, 0.08, 1.82, 0.72, 0.2, 0.66, CREAM_CLOTH_MAT);
      v.drawEllipsoid(0.48, 0.08, 1.82, 0.26, 0.22, 0.68, teamCloth);
      v.drawEllipsoid(-0.36, 0.08, 1.56, 0.52, 0.16, 0.48, CREAM_CLOTH_MAT);
      v.drawEllipsoid(-0.36, 0.08, 1.56, 0.18, 0.18, 0.5, teamCloth);
      // Twin Bow + Broadside Gleaming Cast-Bronze Topkhana Cannons!
      const rec = -atk * 0.16;
      v.drawCapsule(0.62 + rec, -0.28, 0.62, 1.24 + rec, -0.28, 0.66, 0.11, 0.08, BRONZE_MAT);
      v.drawCapsule(0.62 + rec, 0.28, 0.62, 1.24 + rec, 0.28, 0.66, 0.11, 0.08, BRONZE_MAT);
      v.drawCapsule(0.0, -0.35, 0.56, 0.0, -0.78, 0.58, 0.09, 0.07, BRONZE_MAT);
      v.drawCapsule(0.0, 0.35, 0.56, 0.0, 0.78, 0.58, 0.09, 0.07, BRONZE_MAT);
      // Gilded stern pavilion roof
      v.drawDome(-hullLen * 0.56, 0, 0.84, 0.34, 0.36, GOLD_MAT, true);
    } else {
      // Chola Nauka War Galley: Sweeping curved lateen sail, deck shields & animated rowing oars!
      v.drawCylinder(0.08, 0, 0.46, 2.34, 0.08, 0.055, WOOD_MAT);
      v.drawCapsule(-0.75, 0.12, 1.75, 0.92, -0.1, 2.1, 0.055, 0.045, WOOD_MAT);
      v.drawEllipsoid(0.16, 0.08, 1.58, 0.68, 0.18, 0.58, CREAM_CLOTH_MAT);
      v.drawEllipsoid(0.16, 0.08, 1.58, 0.24, 0.2, 0.6, teamCloth);
      // Row of gleaming round Dhal shields lining both gunwales!
      for (const sx of [-0.36, 0.04, 0.44]) {
        v.drawEllipsoid(sx, -hullW * 0.92, 0.48, 0.14, 0.05, 0.14, teamCloth);
        v.drawEllipsoid(sx, hullW * 0.92, 0.48, 0.14, 0.05, 0.14, teamCloth);
        // Animated rowing oars sweeping water!
        v.drawCapsule(sx, -hullW * 0.78, 0.34, sx - 0.18 + oarSw, -hullW * 1.48, 0.04, 0.04, 0.03, WOOD_MAT);
        v.drawCapsule(sx, hullW * 0.78, 0.34, sx - 0.18 - oarSw, hullW * 1.48, 0.04, 0.04, 0.03, WOOD_MAT);
      }
    }
  }
}

const BAMBOO_MAT: MaterialProps = { color: { r: 174, g: 150, b: 84 }, kind: 'wood' };

export function mixTeamColorRgb(hex: string, other: RGB, t: number): RGB {
  return mixRgb(hexToRgb(hex), other, t);
}
