import type { ArchitectureStyle, BuildingTypeId, EraNumber } from '@samrajya/shared';
import {
  VolumetricCanvas3D,
  hexToRgb,
  mixRgb,
  tintRgb,
  type MaterialProps,
} from './volumetric3d';

export interface BakedBuilding3D {
  canvas: HTMLCanvasElement;
  anchorX: number; // draw anchor in 1x screen pixels
  anchorY: number;
}

const GOLD_MAT: MaterialProps = { color: { r: 242, g: 196, b: 68 }, kind: 'gold' };
const BRONZE_MAT: MaterialProps = { color: { r: 212, g: 158, b: 62 }, kind: 'bronze' };
const WOOD_MAT: MaterialProps = { color: { r: 126, g: 82, b: 44 }, kind: 'wood' };
const DARK_WOOD_MAT: MaterialProps = { color: { r: 82, g: 50, b: 26 }, kind: 'wood' };
const BAMBOO_MAT: MaterialProps = { color: { r: 178, g: 152, b: 84 }, kind: 'wood' };
const MARBLE_MAT: MaterialProps = { color: { r: 244, g: 238, b: 224 }, kind: 'marble' };
const TURQUOISE_MAT: MaterialProps = { color: { r: 42, g: 162, b: 148 }, kind: 'marble' };
const DARK_ARCH_MAT: MaterialProps = { color: { r: 38, g: 24, b: 16 }, kind: 'matte' };
const WARM_GLOW_MAT: MaterialProps = { color: { r: 255, g: 166, b: 56 }, kind: 'matte', emissive: 0.75 };
const FORGE_FIRE_MAT: MaterialProps = { color: { r: 255, g: 112, b: 26 }, kind: 'matte', emissive: 0.85 };
const WATER_POOL_MAT: MaterialProps = { color: { r: 44, g: 178, b: 174 }, kind: 'marble', emissive: 0.14 };
const HAY_MAT: MaterialProps = { color: { r: 222, g: 184, b: 78 }, kind: 'cloth' };
const IRON_MAT: MaterialProps = { color: { r: 78, g: 82, b: 92 }, kind: 'steel' };
const CLAY_POT_MAT: MaterialProps = { color: { r: 184, g: 94, b: 56 }, kind: 'stone' };
const BRICK_MAT: MaterialProps = { color: { r: 158, g: 82, b: 54 }, kind: 'stone' };
const EARTH_TRENCH_MAT: MaterialProps = { color: { r: 78, g: 58, b: 36 }, kind: 'matte' };
const GRASS_TUFT_MAT: MaterialProps = { color: { r: 86, g: 118, b: 48 }, kind: 'foliage' };
const MOSS_STONE_MAT: MaterialProps = { color: { r: 102, g: 98, b: 74 }, kind: 'stone' };

interface ArchMaterials {
  stone: MaterialProps;
  stoneDark: MaterialProps;
  stoneLight: MaterialProps;
  roof: MaterialProps;
  accent: MaterialProps;
  team: MaterialProps;
  dome: MaterialProps;
  era: EraNumber;
  masonryUp: boolean;
  eriUp: boolean;
}

function makeArchMaterials(
  arch: ArchitectureStyle,
  palette: { primary: string; accent: string; stone: string; roof: string },
  teamHex: string,
  era: EraNumber,
  masonryUp: boolean,
  eriUp: boolean,
): ArchMaterials {
  let rawStone =
    arch === 'mughal_pietradura'
      ? { r: 184, g: 94, b: 70 } // Agra Red Sandstone!
      : arch === 'maratha_bastion'
        ? { r: 118, g: 112, b: 106 } // Sahyadri Deccan Basalt!
        : arch === 'rajput_chhatri'
          ? { r: 214, g: 168, b: 120 } // Jaisalmer / Amber Golden Sandstone!
          : arch === 'dravidian_gopuram'
            ? { r: 196, g: 172, b: 138 } // Thanjavur Carved Granite!
            : hexToRgb(palette.stone);

  // Authentic Historical Era Material Evolution (Era 1 earthy mud-brick/timber -> Era 4 luminous dressed marble/stone!)
  if (era === 1) {
    rawStone = mixRgb(rawStone, { r: 156, g: 120, b: 84 }, 0.45);
  } else if (era === 2) {
    rawStone = mixRgb(rawStone, { r: 198, g: 174, b: 138 }, 0.16);
  } else if (era === 4) {
    rawStone = mixRgb(rawStone, { r: 242, g: 228, b: 196 }, 0.14);
  }

  let rawRoof = hexToRgb(palette.roof);
  if (era === 1) {
    // Era 1 Samanta: rustic warm thatch & sun-baked terracotta roofs
    rawRoof = mixRgb(rawRoof, { r: 158, g: 104, b: 56 }, 0.48);
  }

  const rawAccent = hexToRgb(palette.accent);
  const rawTeam = hexToRgb(teamHex);

  const domeMat: MaterialProps =
    era === 4 && arch !== 'mughal_pietradura' && arch !== 'sultanate_dome'
      ? { color: mixRgb(rawRoof, { r: 242, g: 196, b: 68 }, 0.42), kind: 'gold' } // Era 4 imperial gilded domes!
      : arch === 'mughal_pietradura'
        ? era === 1
          ? { color: { r: 194, g: 134, b: 92 }, kind: 'stone' }
          : MARBLE_MAT
        : arch === 'sultanate_dome'
          ? era === 1
            ? { color: { r: 156, g: 136, b: 106 }, kind: 'stone' }
            : TURQUOISE_MAT
          : { color: mixRgb(rawRoof, rawAccent, 0.28), kind: 'stone' };

  return {
    stone: { color: rawStone, kind: 'stone' },
    stoneDark: { color: tintRgb(rawStone, 0.74), kind: 'stone' },
    stoneLight: { color: mixRgb(rawStone, { r: 248, g: 238, b: 216 }, era >= 3 ? 0.42 : 0.28), kind: 'stone' },
    roof: { color: rawRoof, kind: 'stone' },
    accent: { color: rawAccent, kind: 'gold' },
    team: { color: rawTeam, kind: 'cloth' },
    dome: domeMat,
    era,
    masonryUp,
    eriUp,
  };
}

/**
 * Ensemble Studios–Grade True-3D Z-Buffered Medieval Indian Architecture Engine:
 * - Ground-embedded stone skirts, overlapping turf blades, deep base AO & exact sun-projected
 *   cast shadows (ZERO floating buildings!)
 * - Full Historical Era 1 -> 2 -> 3 -> 4 + Tech (Shilpa Masonry / Eri Hydraulics) visual evolution!
 * - 6-Stage Real Rising-Masonry Construction with multi-tier bamboo scaffolding & stone pulley hoists!
 */
export class Building3DBaker {
  private cache = new Map<string, BakedBuilding3D>();

  getBuilding(
    type: BuildingTypeId,
    size: number,
    arch: ArchitectureStyle,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamHex: string,
    stage: number, // 0..5 = construction stages, 6 = completed monument!
    gateOpen: boolean,
    dockOctant = 0,
    era: EraNumber = 2,
    masonryUp = false,
    eriUp = false,
  ): BakedBuilding3D {
    const key = `${type}|${arch}|${teamHex}|s${stage}|g${gateOpen ? 1 : 0}|d${dockOctant}|e${era}|m${masonryUp ? 1 : 0}|i${eriUp ? 1 : 0}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (this.cache.size > 640) this.cache.clear();

    const baked = this.bake(type, size, arch, palette, teamHex, stage, gateOpen, dockOctant, era, masonryUp, eriUp);
    this.cache.set(key, baked);
    return baked;
  }

  private bake(
    type: BuildingTypeId,
    size: number,
    arch: ArchitectureStyle,
    palette: { primary: string; accent: string; stone: string; roof: string },
    teamHex: string,
    stage: number,
    gateOpen: boolean,
    dockOctant: number,
    era: EraNumber,
    masonryUp: boolean,
    eriUp: boolean,
  ): BakedBuilding3D {
    const scale = 86;
    const hiW = size >= 3 ? 480 : size === 2 ? 360 : 240;
    const hiH = size >= 3 ? 450 : size === 2 ? 350 : 270;
    const origY = Math.round(hiH * 0.67);

    const v = new VolumetricCanvas3D(hiW, hiH, hiW * 0.5, origY, scale);
    const baseYaw = Math.PI / 4;
    if (type === 'bandar') {
      v.setYaw(baseYaw + (dockOctant % 4) * (Math.PI / 2));
    } else {
      v.setYaw(baseYaw);
    }

    const m = makeArchMaterials(arch, palette, teamHex, era, masonryUp, eriUp);
    const half = size * 0.48;

    const sculptMonument = () => {
      switch (type) {
        case 'rajadhani':
          this.sculptRajadhani(v, arch, m);
          break;
        case 'bandar':
          this.sculptBandarDock(v, arch, m);
          break;
        case 'grama':
          this.sculptGramaHouse(v, arch, m);
          break;
        case 'baoli':
          this.sculptBaoliStepwell(v, arch, m);
          break;
        case 'pilkhana':
          this.sculptPilkhana(v, arch, m);
          break;
        case 'topkhana':
          this.sculptTopkhana(v, arch, m);
          break;
        case 'bazaar':
          this.sculptBazaar(v, arch, m);
          break;
        case 'mandir':
          this.sculptMandir(v, arch, m);
          break;
        case 'burj':
          this.sculptBurjTower(v, arch, m);
          break;
        case 'wall':
          this.sculptDurgaWall(v, arch, m);
          break;
        case 'gate':
          this.sculptDurgaGate(v, arch, m, gateOpen);
          break;
        case 'sainik_shala':
        case 'dhanush_shala':
        case 'ashvashala':
        case 'lohakara':
        case 'dhanagar':
        case 'karkhana':
          this.sculptCompoundHall(v, type, arch, m);
          break;
        default:
          this.sculptGramaHouse(v, arch, m);
          break;
      }
    };

    // === 6-STAGE PROGRESSIVE REAL RISING-MASONRY CONSTRUCTION ===
    if (stage < 6) {
      this.sculptGroundAnchoring(v, half, type === 'bandar', m);
      if (stage === 0) {
        this.sculptFoundationSite(v, half, m, type === 'bandar');
      } else {
        // Clip the REAL 3D building cleanly at rising construction height!
        const maxH = size >= 3 ? 2.55 : type === 'burj' || type === 'mandir' ? 2.3 : 1.75;
        const clipZ = 0.24 + (stage / 5.2) * maxH;
        v.setClipZ(clipZ);
        sculptMonument();
        v.setClipZ(1e9);
        // Overlay multi-tier lashed bamboo scaffolding, ladders & A-frame pulley hoist!
        this.sculptScaffoldingOverlay(v, half, clipZ, stage, m);
      }
      if (type !== 'bandar') {
        v.bakeGroundContactShadow(0.32, 0.36, 0.72);
      }
      const canvas = v.toCanvas(2);
      return { canvas, anchorX: hiW * 0.25, anchorY: origY * 0.5 };
    }

    // === COMPLETED MONUMENT + GROUND ANCHORING + EXACT PROJECTED SUN SHADOW ===
    this.sculptGroundAnchoring(v, half, type === 'bandar', m);
    sculptMonument();
    if (type !== 'bandar') {
      v.bakeGroundContactShadow(0.36, 0.42, 0.74);
    }

    const canvas = v.toCanvas(2);
    return {
      canvas,
      anchorX: hiW * 0.25,
      anchorY: origY * 0.5,
    };
  }

  /**
   * Plant the building solidly into the ground (ZERO floating illusion!):
   * Stepped embedded cobble skirt + natural base stones + small green turf tufts overlapping masonry seam!
   */
  private sculptGroundAnchoring(
    v: VolumetricCanvas3D,
    half: number,
    isDock: boolean,
    m: ArchMaterials,
  ): void {
    if (isDock) return;
    // Recessed ground-hugging dark earth/stone foundation bevel right at z = 0..0.05
    v.drawMasonryBox(0, 0, 0.025, half * 1.04, half * 1.04, 0.025, MOSS_STONE_MAT, 0, 0.72);

    // Small organic mossy corner boulders & grass tufts hugging the bottom SE & SW seams!
    const rim = half * 1.01;
    for (let i = -2; i <= 2; i++) {
      const f = i * 0.38;
      // SE edge (+X) grass tufts & border pebbles overlapping plinth seam
      v.drawEllipsoid(rim + 0.03, half * f, 0.05, 0.09, 0.11, 0.07, i % 2 === 0 ? GRASS_TUFT_MAT : m.stoneDark, 0.78);
      // SW edge (+Y) grass tufts & border pebbles overlapping plinth seam
      v.drawEllipsoid(half * f, rim + 0.03, 0.05, 0.11, 0.09, 0.07, i % 2 === 0 ? m.stoneDark : GRASS_TUFT_MAT, 0.78);
    }
  }

  /** Stage 0 Construction: Dug foundation trench, chalk perimeter lines, survey stakes & stone/timber supply piles */
  private sculptFoundationSite(
    v: VolumetricCanvas3D,
    half: number,
    m: ArchMaterials,
    isDock: boolean,
  ): void {
    // Dug earthen foundation trench
    v.drawBox(0, 0, 0.04, half * 0.94, half * 0.94, 0.04, isDock ? DARK_WOOD_MAT : EARTH_TRENCH_MAT);
    // Corner timber surveyor stakes + stretched rope guidelines
    const r = half * 0.92;
    for (const [sx, sy] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
      v.drawCylinder(sx, sy, 0, 0.56, 0.045, 0.038, BAMBOO_MAT);
    }
    v.drawCapsule(-r, r, 0.36, r, r, 0.36, 0.02, 0.02, HAY_MAT);
    v.drawCapsule(r, -r, 0.36, r, r, 0.36, 0.02, 0.02, HAY_MAT);
    // Stacked freshly dressed ashlar stone blocks & teak beam pile awaiting masons!
    v.drawMasonryBox(-half * 0.42, half * 0.35, 0.18, 0.28, 0.22, 0.14, m.stoneLight, 0.1);
    v.drawMasonryBox(-half * 0.42, half * 0.35, 0.36, 0.2, 0.16, 0.09, m.stone, 0.1);
    v.drawCapsule(half * 0.05, half * 0.45, 0.15, half * 0.65, half * 0.45, 0.15, 0.08, 0.08, WOOD_MAT);
    v.drawCapsule(half * 0.05, half * 0.28, 0.15, half * 0.65, half * 0.28, 0.15, 0.08, 0.08, DARK_WOOD_MAT);
    // Wooden lime-mortar mixing tub
    v.drawCylinder(half * 0.35, -half * 0.32, 0.06, 0.24, 0.2, 0.22, DARK_WOOD_MAT);
    v.drawEllipsoid(half * 0.35, -half * 0.32, 0.24, 0.17, 0.17, 0.03, MARBLE_MAT);
  }

  /** Stages 1..5 Construction Overlay: Multi-tier Lashed Bamboo Scaffolding, Walkways, Ladders & Pulley Stone Hoist! */
  private sculptScaffoldingOverlay(
    v: VolumetricCanvas3D,
    half: number,
    clipZ: number,
    stage: number,
    m: ArchMaterials,
  ): void {
    const scR = half * 0.96;
    const poleH = Math.min(2.6, clipZ + 0.52);

    // Vertical bamboo scaffolding poles hugging SE & SW visible work faces
    for (const [px, py] of [
      [-scR, scR],
      [0, scR],
      [scR, scR],
      [scR, 0],
      [scR, -scR],
    ]) {
      v.drawCylinder(px, py, 0.02, poleH, 0.042, 0.036, BAMBOO_MAT);
    }

    // Horizontal bamboo decks & diagonal bracing per tier!
    const deckLevels = stage >= 3 ? [0.55, Math.min(clipZ + 0.06, 1.18)] : [Math.min(0.55, clipZ + 0.05)];
    for (const dz of deckLevels) {
      v.drawCapsule(-scR, scR, dz, scR, scR, dz, 0.036, 0.036, BAMBOO_MAT);
      v.drawCapsule(scR, -scR, dz, scR, scR, dz, 0.036, 0.036, BAMBOO_MAT);
      // Timber plank walkway boards
      v.drawBox(0, scR - 0.06, dz + 0.04, scR * 0.92, 0.1, 0.03, WOOD_MAT);
      v.drawBox(scR - 0.06, 0, dz + 0.04, 0.1, scR * 0.92, 0.03, WOOD_MAT);
    }
    // Diagonal structural X-bracing
    v.drawCapsule(-scR, scR, 0.15, 0, scR, poleH * 0.72, 0.028, 0.028, DARK_WOOD_MAT);
    v.drawCapsule(scR, -scR, 0.15, scR, 0, poleH * 0.72, 0.028, 0.028, DARK_WOOD_MAT);

    // Leaning wooden mason ladder with rungs!
    const ladX = -half * 0.25;
    v.drawCapsule(ladX - 0.1, scR + 0.28, 0.04, ladX - 0.1, scR - 0.06, poleH - 0.08, 0.035, 0.035, DARK_WOOD_MAT);
    v.drawCapsule(ladX + 0.1, scR + 0.28, 0.04, ladX + 0.1, scR - 0.06, poleH - 0.08, 0.035, 0.035, DARK_WOOD_MAT);
    for (let r = 1; r <= 4; r++) {
      const f = r / 5;
      const ly = scR + 0.28 - f * 0.34;
      const lz = 0.04 + f * (poleH - 0.12);
      v.drawCapsule(ladX - 0.1, ly, lz, ladX + 0.1, ly, lz, 0.022, 0.022, WOOD_MAT);
    }

    // Overhead Timber A-Frame Pulley Crane Hoisting a Cut Stone Block (Stages 2..4)!
    if (stage >= 2 && stage <= 4) {
      const hx = half * 0.36;
      const hy = half * 0.26;
      v.drawCapsule(hx - 0.28, hy, clipZ - 0.1, hx, hy, poleH + 0.34, 0.045, 0.04, WOOD_MAT);
      v.drawCapsule(hx + 0.28, hy, clipZ - 0.1, hx, hy, poleH + 0.34, 0.045, 0.04, WOOD_MAT);
      v.drawCapsule(hx, hy, poleH + 0.34, hx, hy, clipZ + 0.14, 0.02, 0.02, HAY_MAT);
      v.drawMasonryBox(hx, hy, clipZ + 0.08, 0.14, 0.12, 0.1, m.stoneLight, 0);
    }
  }

  /** Sculpt a Civ & Era-Upgraded Architectural Crown (evolves visibly from Era 1 Timber/Brick -> Era 4 Gold-Leaf Imperial Splendor!) */
  private sculptCivCrown(
    v: VolumetricCanvas3D,
    cx: number,
    cy: number,
    baseZ: number,
    rad: number,
    arch: ArchitectureStyle,
    m: ArchMaterials,
  ): void {
    // Era 1 Samanta: Modest rustic timber-and-terracotta pavilion roof before grand Era 2-4 stone domes/spires!
    if (m.era === 1) {
      v.drawPyramidRoof(cx, cy, baseZ, rad * 1.05, rad * 1.05, rad * 1.05, m.roof, rad * 0.2, true);
      v.drawEllipsoid(cx, cy, baseZ + rad * 1.1, 0.08, 0.08, 0.1, BRONZE_MAT);
      return;
    }

    if (arch === 'dravidian_gopuram') {
      const tiers = m.era >= 4 ? 5 : m.era === 3 ? 4 : 3;
      const spireH = rad * (m.era >= 4 ? 2.25 : m.era === 3 ? 1.95 : 1.55);
      v.drawGopuramSpire(cx, cy, baseZ, rad * 1.05, tiers, spireH, m.stone, m.era >= 4 ? GOLD_MAT : m.stoneLight, GOLD_MAT);
    } else if (arch === 'mughal_pietradura') {
      v.drawCylinder(cx, cy, baseZ, baseZ + rad * 0.36, rad * 0.86, rad * 0.84, MARBLE_MAT, true);
      v.drawDome(cx, cy, baseZ + rad * 0.32, rad * 0.96, rad * (m.era >= 4 ? 1.38 : 1.2), MARBLE_MAT, true);
      if (m.era >= 4) {
        // Era 4 Imperial Golden Lotus Cap on the Taj Marble Dome!
        v.drawEllipsoid(cx, cy, baseZ + rad * 1.5, rad * 0.32, rad * 0.32, rad * 0.14, GOLD_MAT);
      }
      v.drawCapsule(cx, cy, baseZ + rad * 1.52, cx, cy, baseZ + rad * 2.1, 0.042, 0.015, GOLD_MAT);
      v.drawEllipsoid(cx, cy, baseZ + rad * 1.78, 0.095, 0.095, 0.095, GOLD_MAT);
    } else if (arch === 'sultanate_dome') {
      v.drawCylinder(cx, cy, baseZ, baseZ + rad * 0.34, rad * 0.88, rad * 0.86, m.stoneLight, false);
      v.drawDome(cx, cy, baseZ + rad * 0.3, rad * 0.94, rad * (m.era >= 4 ? 1.3 : 1.15), TURQUOISE_MAT, true);
      if (m.era >= 4) {
        v.drawEllipsoid(cx, cy, baseZ + rad * 1.44, rad * 0.28, rad * 0.28, rad * 0.12, GOLD_MAT);
      }
      v.drawCapsule(cx, cy, baseZ + rad * 1.44, cx, cy, baseZ + rad * 1.95, 0.04, 0.015, GOLD_MAT);
    } else if (arch === 'rajput_chhatri') {
      const pOff = rad * 0.62;
      for (const [px, py] of [[-pOff, -pOff], [pOff, -pOff], [-pOff, pOff], [pOff, pOff]]) {
        v.drawCylinder(cx + px, cy + py, baseZ, baseZ + rad * 0.72, 0.08, 0.07, m.stoneLight, true);
      }
      v.drawMasonryBox(cx, cy, baseZ + rad * 0.74, rad * 0.95, rad * 0.95, 0.08, m.era >= 4 ? GOLD_MAT : m.stoneLight, 0);
      v.drawDome(cx, cy, baseZ + rad * 0.8, rad * 0.78, rad * 0.9, m.era >= 4 ? GOLD_MAT : m.roof, true);
      v.drawEllipsoid(cx, cy, baseZ + rad * 1.72, 0.1, 0.1, 0.12, GOLD_MAT);
    } else if (arch === 'vijayanagara_mandapa') {
      v.drawCurvedBanglaRoof(cx, cy, baseZ, rad * 1.08, rad * 1.08, rad * (m.era >= 4 ? 1.46 : 1.28), m.roof);
      if (m.era >= 3) {
        v.drawMasonryBox(cx, cy, baseZ + 0.04, rad * 1.12, rad * 1.12, 0.05, GOLD_MAT, 0);
      }
      v.drawEllipsoid(cx, cy, baseZ + rad * (m.era >= 4 ? 1.5 : 1.36), 0.11, 0.11, 0.14, GOLD_MAT);
    } else {
      v.drawCylinder(cx, cy, baseZ, baseZ + rad * 0.62, rad * 0.84, rad * 0.84, m.stoneDark, false);
      v.drawPyramidRoof(cx, cy, baseZ + rad * 0.6, rad * 0.94, rad * 0.94, rad * 0.84, m.roof, 0, true);
      if (m.era >= 4) {
        v.drawEllipsoid(cx, cy, baseZ + rad * 1.48, 0.12, 0.12, 0.14, GOLD_MAT);
      } else {
        v.drawEllipsoid(cx, cy, baseZ + rad * 1.46, 0.09, 0.09, 0.11, GOLD_MAT);
      }
    }
  }

  /** Sculpt a Real Recessed Dark-Warm Arched Indian Portal on the SE (+X) or SW (+Y) Facade */
  private sculptArchedDoorway(
    v: VolumetricCanvas3D,
    cx: number,
    cy: number,
    baseZ: number,
    halfW: number,
    h: number,
    axis: 'x' | 'y',
    warmGlow = true,
  ): void {
    const thick = 0.08;
    if (axis === 'x') {
      v.drawBox(cx, cy, baseZ + h * 0.45, thick, halfW, h * 0.45, DARK_ARCH_MAT);
      v.drawEllipsoid(cx + 0.01, cy, baseZ + h * 0.86, thick, halfW, halfW * 0.85, DARK_ARCH_MAT);
      if (warmGlow) {
        v.drawEllipsoid(cx + 0.02, cy, baseZ + h * 0.4, 0.06, halfW * 0.45, h * 0.25, WARM_GLOW_MAT);
      }
    } else {
      v.drawBox(cx, cy, baseZ + h * 0.45, halfW, thick, h * 0.45, DARK_ARCH_MAT);
      v.drawEllipsoid(cx, cy + 0.01, baseZ + h * 0.86, halfW, thick, halfW * 0.85, DARK_ARCH_MAT);
      if (warmGlow) {
        v.drawEllipsoid(cx, cy + 0.02, baseZ + h * 0.4, halfW * 0.45, 0.06, h * 0.25, WARM_GLOW_MAT);
      }
    }
  }

  /** Sculpt Progressive Bamboo Scaffolding & Rising Masonry for Buildings Under Construction */
  private sculptConstructionSite(
    v: VolumetricCanvas3D,
    half: number,
    stage: number,
    m: ArchMaterials,
    isDock: boolean,
  ): void {
    // 1. Stone/Timber Foundation Plinth
    v.drawMasonryBox(0, 0, 0.08, half * 0.96, half * 0.96, 0.08, isDock ? WOOD_MAT : m.stoneDark, 0.16);
    if (stage === 0) {
      // Corner surveyor stakes & stacked ashlar stone/log supply piles!
      for (const [sx, sy] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
        v.drawCylinder(sx * 0.9, sy * 0.9, 0, 0.6, 0.05, 0.04, BAMBOO_MAT);
      }
      v.drawMasonryBox(-half * 0.4, half * 0.35, 0.22, 0.24, 0.18, 0.14, m.stone, 0.1);
      v.drawCapsule(half * 0.1, half * 0.4, 0.2, half * 0.6, half * 0.4, 0.2, 0.09, 0.09, WOOD_MAT);
      return;
    }

    const wallH = stage === 1 ? 0.55 : stage === 2 ? 0.95 : 1.2;
    // Rising masonry core
    v.drawMasonryBox(0, 0, 0.12 + wallH * 0.5, half * 0.78, half * 0.78, wallH * 0.5, m.stone, 0.22);

    // 3D Lashed Indian Bamboo Scaffolding Poles & Cross-Braces around exterior!
    const scR = half * 0.92;
    const poleH = wallH + 0.55;
    for (const [px, py] of [
      [-scR, scR],
      [0, scR],
      [scR, scR],
      [scR, 0],
      [scR, -scR],
    ]) {
      v.drawCylinder(px, py, 0.05, poleH, 0.045, 0.04, BAMBOO_MAT);
    }
    v.drawCapsule(-scR, scR, wallH * 0.55, scR, scR, wallH * 0.55, 0.04, 0.04, BAMBOO_MAT);
    v.drawCapsule(scR, -scR, wallH * 0.55, scR, scR, wallH * 0.55, 0.04, 0.04, BAMBOO_MAT);
    // Leaning wooden mason ladder
    v.drawCapsule(-0.15, scR + 0.25, 0.05, -0.15, scR - 0.1, poleH - 0.1, 0.04, 0.04, DARK_WOOD_MAT);
    v.drawCapsule(0.15, scR + 0.25, 0.05, 0.15, scR - 0.1, poleH - 0.1, 0.04, 0.04, DARK_WOOD_MAT);

    if (stage >= 2) {
      // Exposed wooden roof rafters & partial dome/roof framing!
      for (const rx of [-half * 0.5, 0, half * 0.5]) {
        v.drawCapsule(rx, -half * 0.72, wallH + 0.12, rx, 0, wallH + 0.52, 0.05, 0.05, WOOD_MAT);
        v.drawCapsule(rx, half * 0.72, wallH + 0.12, rx, 0, wallH + 0.52, 0.05, 0.05, WOOD_MAT);
      }
    }
    if (stage >= 3) {
      v.drawPyramidRoof(0, 0, wallH + 0.12, half * 0.72, half * 0.72, 0.48, m.roof, 0.15, true);
    }
  }

  /**
   * 1. RAJADHANI — Monumental Imperial Indian Palace Citadel (3×3):
   * Multi-level carved sandstone plinth, grand front stair ghat, open pillared Mandapa colonnade,
   * twin asymmetrical bastion towers, arched golden-lit grand portal, Mughal minarets / Chola Gopuram /
   * Rajput Chhatris / Hampi Lotus roofs, and crimson-saffron royal courtyard banners!
   */
  private sculptRajadhani(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Tier 0: Broad Carved Stepped Foundation Plinth + Front Ceremonial Steps!
    v.drawMasonryBox(0, 0, 0.12, 1.38, 1.38, 0.12, m.stoneDark, 0.18);
    // Grand Front Ghat Ceremonial Steps descending on SE (+X) and SW (+Y) sides
    v.drawMasonryBox(1.42, 0.08, 0.07, 0.14, 0.42, 0.07, m.stoneLight, 0.08);
    v.drawMasonryBox(0.08, 1.42, 0.07, 0.42, 0.14, 0.07, m.stoneLight, 0.08);

    // Tier 1: Main Palace Citadel Sanctuary (Asymmetrical Grand Hall + Open Pillared Veranda!)
    v.drawMasonryBox(-0.18, -0.18, 0.58, 0.96, 0.96, 0.36, m.stone, 0.22);
    // Overhanging carved Chajja drip-eave cornice
    v.drawMasonryBox(-0.18, -0.18, 0.96, 1.06, 1.06, 0.06, arch === 'mughal_pietradura' ? MARBLE_MAT : m.stoneLight, 0);

    // Open Pillared Front Mandapa / Diwan-i-Am Colonnade Wing (SE & SW front courtyard!)
    for (const [px, py] of [
      [1.1, -0.4],
      [1.1, 0.25],
      [1.1, 0.9],
      [0.45, 1.1],
      [-0.2, 1.1],
      [-0.8, 1.1],
    ]) {
      v.drawCylinder(px, py, 0.22, 0.82, 0.09, 0.075, arch === 'mughal_pietradura' ? MARBLE_MAT : m.stoneLight, true);
    }
    // Pillared Veranda Roof Canopy (sculpted sloped eave!)
    v.drawMasonryBox(0.96, 0.25, 0.85, 0.22, 0.72, 0.06, m.roof, 0);
    v.drawMasonryBox(0.15, 0.96, 0.85, 0.88, 0.22, 0.06, m.roof, 0);
    // Royal Team-Colored Canopy Fascia Trim
    v.drawBox(1.16, 0.25, 0.84, 0.04, 0.7, 0.07, m.team);
    v.drawBox(0.15, 1.16, 0.84, 0.85, 0.04, 0.07, m.team);

    // Recessed Shadowed Grand Archways glowing softly with interior palace oil lamps!
    this.sculptArchedDoorway(v, 0.78, -0.12, 0.24, 0.28, 0.54, 'x', true);
    this.sculptArchedDoorway(v, -0.12, 0.78, 0.24, 0.28, 0.54, 'y', true);

    // Tier 2: Upper Royal Durbar Audience Pavilion + Carved Parapet Merlons!
    v.drawMasonryBox(-0.2, -0.2, 1.24, 0.64, 0.64, 0.26, m.stoneLight, 0.2);
    this.sculptArchedDoorway(v, 0.44, -0.2, 1.0, 0.2, 0.34, 'x', true);
    this.sculptArchedDoorway(v, -0.2, 0.44, 1.0, 0.2, 0.34, 'y', true);
    // Upper Cornice & Crown Monument!
    this.sculptCivCrown(v, -0.2, -0.2, 1.5, 0.56, arch, m);

    // Corner Bastion Towers / Slender Mughal Minarets (Evolve across Era 1 -> Era 4 + Shilpa Masonry!)
    if (m.era === 1) {
      // Era 1 Samanta: Sturdy timber-and-stone corner watchposts
      for (const [tx, ty] of [[0.92, -0.96], [-0.96, 0.92]]) {
        v.drawMasonryBox(tx, ty, 0.45, 0.24, 0.24, 0.26, m.stoneDark, 0.18);
        v.drawPyramidRoof(tx, ty, 0.71, 0.3, 0.3, 0.3, m.roof, 0, true);
      }
    } else if (arch === 'mughal_pietradura' || arch === 'sultanate_dome') {
      // Era 2-4: Iconic Slender Fluted Marble/Sandstone Corner Minarets topped with Chhatris!
      const minH = m.era >= 4 ? 1.66 : m.era === 3 ? 1.48 : 1.24;
      for (const [mx, my] of [[-1.12, -1.12], [1.05, -1.08], [-1.08, 1.05]]) {
        v.drawCylinder(mx, my, 0.22, minH, 0.14, 0.1, arch === 'mughal_pietradura' ? MARBLE_MAT : m.stoneLight, true);
        v.drawCylinder(mx, my, minH * 0.58, minH * 0.64, 0.18, 0.18, m.era >= 4 ? GOLD_MAT : m.stone, false);
        v.drawDome(mx, my, minH, 0.16, 0.24, m.dome, true);
        v.drawEllipsoid(mx, my, minH + 0.27, 0.055, 0.055, 0.075, GOLD_MAT);
      }
    } else if (arch === 'maratha_bastion') {
      for (const [bx, by] of [[-1.08, -1.08], [1.08, -1.05], [-1.05, 1.08]]) {
        v.drawCylinder(bx, by, 0.12, m.era >= 3 ? 1.24 : 1.0, 0.34, 0.3, m.stoneDark, false);
        v.drawCylinder(bx, by, m.era >= 3 ? 1.2 : 0.96, m.era >= 3 ? 1.3 : 1.06, 0.36, 0.36, m.era >= 4 ? GOLD_MAT : m.stoneLight, false);
      }
    } else {
      for (const [tx, ty] of [[0.92, -0.96], [-0.96, 0.92]]) {
        v.drawMasonryBox(tx, ty, 0.68, 0.3, 0.3, 0.44, m.stone, 0.2);
        this.sculptCivCrown(v, tx, ty, 1.12, 0.28, arch, m);
      }
    }

    // Shilpa Masonry Tech Visual Upgrade: Heavy Carved Corner Buttresses & Gilded Merlons!
    if (m.masonryUp || m.era >= 4) {
      for (const [cx, cy] of [[1.26, 0.85], [0.85, 1.26], [-1.26, 0.85], [0.85, -1.26]]) {
        v.drawMasonryBox(cx, cy, 0.28, 0.12, 0.12, 0.24, m.stoneLight, 0.12);
      }
    }
    // Era 4 Gunpowder Sovereign Visual Upgrade: Mounted Brass Citadel Parapet Cannons & Entrance Braziers!
    if (m.era >= 4) {
      v.drawCapsule(0.84, 0.72, 0.94, 1.22, 0.72, 0.98, 0.07, 0.05, BRONZE_MAT);
      v.drawCapsule(0.72, 0.84, 0.94, 0.72, 1.22, 0.98, 0.07, 0.05, BRONZE_MAT);
      v.drawCylinder(1.24, -0.45, 0.18, 0.52, 0.07, 0.09, BRONZE_MAT);
      v.drawEllipsoid(1.24, -0.45, 0.56, 0.09, 0.09, 0.1, FORGE_FIRE_MAT);
      v.drawCylinder(-0.45, 1.24, 0.18, 0.52, 0.07, 0.09, BRONZE_MAT);
      v.drawEllipsoid(-0.45, 1.24, 0.56, 0.09, 0.09, 0.1, FORGE_FIRE_MAT);
    }
  }

  /**
   * 2. BANDAR DOCK — Authentic Medieval Indian Timber-Piling Harbor & Shipyard (2×2):
   * Local +X points directly out into the river/sea!
   * Rear (-X): Carved stone shoreline quay wall, terracotta-roofed harbor warehouse & spice crates.
   * Front (+X): Heavy weathered teak plank pier jutting out over water on 10 vertical timber pilings,
   * wooden hoisting crane with cargo net, brass harbor lantern post, and a moored wooden skiff!
   */
  private sculptBandarDock(v: VolumetricCanvas3D, _arch: ArchitectureStyle, m: ArchMaterials): void {
    // 1. Shoreline Sandstone Quay Wall & Embankment (-X land side)
    v.drawMasonryBox(-0.62, 0, 0.18, 0.42, 0.96, 0.22, m.stoneDark, 0.18);
    // Harbor Master's Timber & Plaster Warehouse Shed on Shore Quay
    v.drawMasonryBox(-0.66, -0.26, 0.62, 0.34, 0.56, 0.28, m.stone, 0.2);
    v.drawPyramidRoof(-0.66, -0.26, 0.9, 0.44, 0.66, 0.42, m.roof, 0.1, true);
    // Team-colored woven harbor awning over warehouse door
    v.drawBox(-0.26, -0.26, 0.68, 0.14, 0.38, 0.05, m.team);
    v.drawCylinder(-0.18, -0.58, 0.36, 0.68, 0.04, 0.04, WOOD_MAT);
    v.drawCylinder(-0.18, 0.06, 0.36, 0.68, 0.04, 0.04, WOOD_MAT);

    // 2. Heavy Teak Wooden Pier Deck Extending Over the Water (+X sea/river side!)
    // Twin jetty arms forming a real medieval Indian ship-slipway berth!
    v.drawBox(0.32, -0.52, 0.26, 0.68, 0.28, 0.06, WOOD_MAT);
    v.drawBox(0.28, 0.5, 0.26, 0.64, 0.28, 0.06, WOOD_MAT);
    v.drawBox(-0.14, 0, 0.26, 0.22, 0.78, 0.06, WOOD_MAT); // cross-wharf bridge

    // 10 Sturdy Vertical Timber Pilings Plunging Down Into the Water!
    for (const [px, py] of [
      [-0.12, -0.74],
      [0.36, -0.74],
      [0.88, -0.74],
      [0.88, -0.3],
      [-0.12, 0.72],
      [0.36, 0.72],
      [0.82, 0.72],
      [0.82, 0.28],
    ]) {
      v.drawCylinder(px, py, -0.18, 0.44, 0.075, 0.068, DARK_WOOD_MAT);
      // Coiled mooring rope ring on outer bollards
      if (px > 0.75) {
        v.drawEllipsoid(px, py, 0.38, 0.1, 0.1, 0.05, HAY_MAT);
      }
    }

    // 3. Tall Timber Cargo-Hoisting Crane Arm + Hanging Spice Cargo Bundle!
    v.drawCylinder(0.42, -0.52, 0.28, 1.24, 0.08, 0.065, DARK_WOOD_MAT);
    v.drawCapsule(0.42, -0.52, 1.18, 0.94, -0.1, 1.46, 0.06, 0.05, WOOD_MAT);
    v.drawCapsule(0.94, -0.1, 1.46, 0.94, -0.1, 0.85, 0.025, 0.025, HAY_MAT);
    v.drawBox(0.94, -0.1, 0.72, 0.15, 0.15, 0.14, m.team);

    // 4. Glowing Brass Harbor Beacon Lantern on Seaward Pier Post!
    v.drawCylinder(0.84, 0.68, 0.28, 1.05, 0.05, 0.04, DARK_WOOD_MAT);
    v.drawEllipsoid(0.84, 0.68, 1.1, 0.11, 0.11, 0.12, WARM_GLOW_MAT);

    // 5. Moored Little Teak Skiff & Stacked Trade Barrels/Crates on the Wharf!
    v.drawEllipsoid(0.45, 0.02, 0.08, 0.38, 0.15, 0.1, WOOD_MAT);
    v.drawEllipsoid(0.45, 0.02, 0.12, 0.26, 0.1, 0.06, DARK_WOOD_MAT);
    v.drawBox(-0.42, 0.56, 0.46, 0.16, 0.16, 0.14, WOOD_MAT);
    v.drawEllipsoid(-0.18, 0.56, 0.44, 0.12, 0.12, 0.13, CLAY_POT_MAT);
  }

  /**
   * 3. GRAMA — Charming Asymmetrical Medieval Indian Village Dwelling (2×2):
   * Raised earthen stone veranda, timber pillars, shaded doorway, curved-eave sculpted terracotta roof,
   * side thatched lean-to courtyard shed, and terracotta water matka pots!
   */
  private sculptGramaHouse(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Raised stone & mud-plaster plinth
    v.drawMasonryBox(0, 0, 0.08, 0.88, 0.86, 0.08, m.stoneDark, 0.14);
    // Main living wing offset asymmetrically toward NW
    v.drawMasonryBox(-0.14, -0.1, 0.44, 0.62, 0.58, 0.3, m.stone, 0.22);
    this.sculptArchedDoorway(v, 0.48, -0.08, 0.16, 0.18, 0.38, 'x', true);

    // Shaded timber veranda posts along the sunny SE front porch!
    for (const py of [-0.52, -0.08, 0.36]) {
      v.drawCylinder(0.72, py, 0.14, 0.64, 0.055, 0.05, WOOD_MAT);
    }
    // Overhanging sculpted hipped terracotta clay-tile roof with ridge crest!
    const gramaRoof: MaterialProps =
      arch === 'mughal_pietradura'
        ? { color: { r: 176, g: 84, b: 56 }, kind: 'stone' } // warm Agra clay tiles so marble Rajadhani dome rules!
        : m.roof;
    if (arch === 'vijayanagara_mandapa' || arch === 'rajput_chhatri') {
      v.drawCurvedBanglaRoof(-0.02, -0.08, 0.72, 0.86, 0.76, 0.68, gramaRoof);
    } else {
      v.drawPyramidRoof(-0.02, -0.08, 0.72, 0.88, 0.78, 0.66, gramaRoof, 0.28, true);
    }
    // Gilded clay ridge finials + team eave cloth
    v.drawEllipsoid(-0.24, -0.08, 1.4, 0.07, 0.07, 0.08, GOLD_MAT);
    v.drawEllipsoid(0.2, -0.08, 1.4, 0.07, 0.07, 0.08, GOLD_MAT);
    v.drawBox(0.76, -0.08, 0.72, 0.05, 0.62, 0.06, m.team);

    // Small adjoining courtyard granary wing + earthen terracotta matka water pots!
    v.drawMasonryBox(-0.2, 0.6, 0.34, 0.46, 0.24, 0.2, m.stoneLight, 0.18);
    v.drawPyramidRoof(-0.2, 0.6, 0.54, 0.52, 0.3, 0.28, m.roof, 0.14, true);
    v.drawEllipsoid(0.56, 0.58, 0.26, 0.11, 0.11, 0.13, CLAY_POT_MAT);
    v.drawEllipsoid(0.36, 0.7, 0.24, 0.09, 0.09, 0.11, CLAY_POT_MAT);
  }

  /**
   * 4. BAOLI / ERI — Iconic Sculpted Indian Stepwell & Irrigation Tank (2×2):
   * Inspired by Rani ki Vav & Chand Baori: terraced carved sandstone walls framing a
   * shimmering sunken turquoise reservoir with stepped ghat stairs & corner stone pavilions!
   */
  private sculptBaoliStepwell(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Stepped outer stone apron & luminous sunken turquoise Chand-Baori reservoir pool!
    v.drawMasonryBox(0, 0, 0.06, 0.96, 0.96, 0.06, m.stoneDark, 0.14);
    // Outer raised carved sandstone parapet walls enclosing the turquoise reservoir!
    v.drawMasonryBox(0, -0.84, 0.24, 0.94, 0.12, 0.22, m.stone, 0.16); // NW wall
    v.drawMasonryBox(-0.84, 0, 0.24, 0.12, 0.94, 0.22, m.stone, 0.16); // NE wall
    v.drawMasonryBox(0, 0.84, 0.16, 0.94, 0.12, 0.14, m.stoneLight, 0.14); // SW low parapet
    v.drawMasonryBox(0.84, 0, 0.16, 0.12, 0.94, 0.14, m.stoneLight, 0.14); // SE low parapet

    // Stepped ghat descent ledges framing the sunken water basin!
    v.drawMasonryBox(0, -0.66, 0.18, 0.74, 0.09, 0.12, m.stoneLight, 0.1);
    v.drawMasonryBox(-0.66, 0, 0.18, 0.09, 0.74, 0.12, m.stoneLight, 0.1);
    v.drawMasonryBox(0, 0.68, 0.12, 0.74, 0.08, 0.08, m.stoneLight, 0.1);
    v.drawMasonryBox(0.68, 0, 0.12, 0.08, 0.74, 0.08, m.stoneLight, 0.1);

    // Sparkling Luminous Turquoise Sacred Reservoir Pool (clearly visible above base slab!)
    v.drawBox(0, 0, 0.14, 0.62, 0.62, 0.04, WATER_POOL_MAT);
    // Bright sunlit turquoise reflection sheen at center of reservoir
    v.drawEllipsoid(-0.08, -0.06, 0.18, 0.34, 0.26, 0.02, {
      color: { r: 108, g: 224, b: 222 },
      kind: 'marble',
      emissive: 0.28,
    });

    // Sculpted Corner Stepwell Pillared Pavilions (Chhatris)!
    for (const [cx, cy] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8]]) {
      v.drawCylinder(cx, cy, 0.24, 0.7, 0.09, 0.08, m.stoneLight, true);
      v.drawDome(cx, cy, 0.68, 0.19, 0.28, arch === 'mughal_pietradura' ? MARBLE_MAT : m.roof, true);
      v.drawEllipsoid(cx, cy, 0.98, 0.06, 0.06, 0.07, GOLD_MAT);
    }
    // Era 4 & Eri Hydraulics Tech Visual Upgrade: Carved Fountain Pillar & Gilded Water Spouts!
    if (m.eriUp || m.era >= 3) {
      v.drawCylinder(0, 0, 0.14, 0.44, 0.08, 0.06, m.stoneLight, true);
      v.drawEllipsoid(0, 0, 0.48, 0.16, 0.16, 0.08, {
        color: { r: 148, g: 244, b: 248 },
        kind: 'marble',
        emissive: 0.35,
      });
    }
    // Carved stone irrigation sluice channel feeding surrounding Khet Farms!
    v.drawBox(0.88, 0, 0.15, 0.16, 0.2, 0.06, WATER_POOL_MAT);
  }

  /**
   * 5. PILKHANA — Monumental Vijayanagara Hampi–Style Royal Elephant Stables (3×3):
   * Grand arched three-bay stone elephant pavilion topped by 3 alternating sculpted domes!
   */
  private sculptPilkhana(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    v.drawMasonryBox(0, 0, 0.1, 1.38, 1.3, 0.1, m.stoneDark, 0.18);
    // Massive arched stable hall with 3 grand cavernous bays
    v.drawMasonryBox(-0.15, 0, 0.64, 1.12, 0.92, 0.46, m.stone, 0.24);
    v.drawMasonryBox(-0.15, 0, 1.12, 1.2, 1.0, 0.07, m.stoneLight, 0);

    // 3 Grand Tall Arched Elephant Portal Bays!
    for (const by of [-0.56, 0, 0.56]) {
      this.sculptArchedDoorway(v, 0.97, by, 0.2, 0.22, 0.72, 'x', true);
    }
    // Flanking fluted engaged stone pilasters
    for (const by of [-0.86, -0.28, 0.28, 0.86]) {
      v.drawCylinder(1.0, by, 0.2, 1.1, 0.08, 0.075, m.stoneLight, true);
    }

    // 3 Monumental Alternating Crown Domes (Central Grand Dome + Twin Flanking Domes!)
    this.sculptCivCrown(v, -0.15, -0.62, 1.18, 0.34, arch, m);
    this.sculptCivCrown(v, -0.15, 0, 1.18, 0.48, arch, m);
    this.sculptCivCrown(v, -0.15, 0.62, 1.18, 0.34, arch, m);

    // Front wooden elephant feeding enclosure & golden hay stacks
    v.drawBox(1.18, -0.45, 0.26, 0.16, 0.26, 0.14, HAY_MAT);
    v.drawBox(1.18, 0.48, 0.24, 0.15, 0.24, 0.12, WOOD_MAT);
  }

  /**
   * 6. TOPKHANA — Imperial Siege & Gunpowder Foundry (3×3):
   * Heavy brick & stone foundry hall, towering tapering blast-furnace chimney, blazing forge arch,
   * 3D bronze cannon barrel mounted on a yard rack, and stacked pyramids of iron cannonballs!
   */
  private sculptTopkhana(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    v.drawMasonryBox(0, 0, 0.1, 1.36, 1.36, 0.1, m.stoneDark, 0.18);
    // Main vaulted foundry workshop
    v.drawMasonryBox(-0.24, -0.16, 0.58, 0.92, 0.94, 0.4, BRICK_MAT, 0.2);
    v.drawPyramidRoof(-0.24, -0.16, 0.98, 1.0, 1.02, 0.44, m.roof, 0.35, true);

    // Blazing Open Smelting Furnace Archway!
    this.sculptArchedDoorway(v, 0.68, -0.16, 0.2, 0.3, 0.56, 'x', false);
    v.drawEllipsoid(0.64, -0.16, 0.42, 0.16, 0.24, 0.24, FORGE_FIRE_MAT);

    // Towering Cylindrical Brick Blast-Furnace Smokestack Chimney!
    v.drawCylinder(-0.82, 0.78, 0.2, 2.08, 0.32, 0.19, BRICK_MAT, false);
    v.drawCylinder(-0.82, 0.78, 2.04, 2.16, 0.24, 0.24, m.stoneDark, false);

    // Courtyard Assembly Yard: Cast-Bronze Cannon Barrel + Timber Carriage + Iron Shot Pyramid!
    v.drawCapsule(0.32, 0.76, 0.42, 1.18, 0.76, 0.48, 0.13, 0.09, BRONZE_MAT);
    v.drawBox(0.68, 0.76, 0.28, 0.3, 0.18, 0.08, WOOD_MAT);
    // Pyramid of black iron cannonballs
    for (const [bx, by, bz] of [
      [1.04, 0.22, 0.25],
      [1.18, 0.22, 0.25],
      [1.11, 0.34, 0.25],
      [1.11, 0.26, 0.37],
    ]) {
      v.drawEllipsoid(bx, by, bz, 0.08, 0.08, 0.08, IRON_MAT);
    }

    // Side domed powder-magazine pavilion
    v.drawMasonryBox(0.84, -0.82, 0.48, 0.34, 0.34, 0.3, m.stone, 0.18);
    this.sculptCivCrown(v, 0.84, -0.82, 0.78, 0.3, arch, m);
  }

  /**
   * 7. BAZAAR / CARAVANSERAI — Bustling Indian Trade Guild Courtyard (3×3):
   * Arched sandstone Caravanserai gatehouse + 3 vibrant striped silk market stalls + spice sacks!
   */
  private sculptBazaar(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Cobblestone market plaza plinth
    v.drawMasonryBox(0, 0, 0.08, 1.38, 1.38, 0.08, m.stoneLight, 0.16);
    // Rear Caravanserai vaulted trade hall & dome
    v.drawMasonryBox(-0.46, -0.44, 0.52, 0.74, 0.74, 0.38, m.stone, 0.2);
    this.sculptArchedDoorway(v, 0.28, -0.44, 0.16, 0.22, 0.48, 'x', true);
    this.sculptCivCrown(v, -0.46, -0.44, 0.9, 0.44, arch, m);

    // 3 Vibrant Silk-Canopy Market Stalls (Saffron, Indigo, Royal Team Crimson!)
    const stalls: Array<[number, number, MaterialProps]> = [
      [0.72, -0.64, { color: { r: 224, g: 112, b: 28 }, kind: 'cloth' }],
      [0.76, 0.38, { color: { r: 34, g: 112, b: 148 }, kind: 'cloth' }],
      [-0.44, 0.74, m.team],
    ];
    for (const [sx, sy, canopy] of stalls) {
      for (const [px, py] of [[-0.32, -0.26], [0.32, -0.26], [-0.32, 0.26], [0.32, 0.26]]) {
        v.drawCylinder(sx + px, sy + py, 0.14, 0.66, 0.045, 0.04, WOOD_MAT);
      }
      v.drawPyramidRoof(sx, sy, 0.64, 0.42, 0.36, 0.24, canopy, 0.12, false);
      // Spice & silk sacks beneath awning!
      v.drawEllipsoid(sx - 0.12, sy, 0.26, 0.14, 0.12, 0.14, HAY_MAT);
      v.drawEllipsoid(sx + 0.14, sy + 0.06, 0.24, 0.12, 0.12, 0.12, GOLD_MAT);
    }
  }

  /**
   * 8. MANDIR / MADRASA — Sacred Temple Shikhara or Grand Domed Madrasa (2×2):
   */
  private sculptMandir(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Stepped sacred platform & entrance stairs
    v.drawMasonryBox(0, 0, 0.12, 0.94, 0.94, 0.12, m.stoneDark, 0.16);
    v.drawMasonryBox(0, 0, 0.28, 0.78, 0.78, 0.08, m.stoneLight, 0.14);
    v.drawMasonryBox(0.95, 0, 0.08, 0.12, 0.32, 0.08, m.stoneLight, 0.08);

    // Sanctum Sanctorum Hall + Golden Lit Entrance
    v.drawMasonryBox(0, 0, 0.64, 0.62, 0.62, 0.3, m.stone, 0.18);
    this.sculptArchedDoorway(v, 0.62, 0, 0.34, 0.22, 0.44, 'x', true);
    this.sculptArchedDoorway(v, 0, 0.62, 0.34, 0.22, 0.44, 'y', true);

    if (arch === 'mughal_pietradura' || arch === 'sultanate_dome') {
      // Grand Domed Mosque-Madrasa flanked by twin slender soaring Minarets!
      this.sculptCivCrown(v, 0, 0, 0.94, 0.56, arch, m);
      for (const [mx, my] of [[-0.74, -0.74], [0.74, -0.74], [-0.74, 0.74]]) {
        v.drawCylinder(mx, my, 0.22, 1.56, 0.11, 0.08, arch === 'mughal_pietradura' ? MARBLE_MAT : m.stoneLight, true);
        v.drawDome(mx, my, 1.54, 0.13, 0.2, m.dome, true);
        v.drawEllipsoid(mx, my, 1.78, 0.05, 0.05, 0.07, GOLD_MAT);
      }
    } else {
      // Towering Multi-Tiered Sculpted Indian Temple Shikhara / Gopuram Spire + Gold Kalasha!
      v.drawGopuramSpire(0, 0, 0.94, 0.58, 5, 1.28, m.stone, m.stoneLight, GOLD_MAT);
      // Four carved Mandapa entrance pillars
      for (const py of [-0.34, 0.34]) {
        v.drawCylinder(0.78, py, 0.24, 0.84, 0.075, 0.065, m.stoneLight, true);
      }
    }
  }

  /**
   * 9. BURJ WATCHTOWER — Tall Cylindrical/Octagonal Bastion Tower (1×1):
   */
  private sculptBurjTower(v: VolumetricCanvas3D, arch: ArchitectureStyle, m: ArchMaterials): void {
    // Flared fortified stone plinth
    v.drawCylinder(0, 0, 0, 0.34, 0.54, 0.46, m.stoneDark, false);
    // Tall tapering stone bastion shaft
    v.drawCylinder(0, 0, 0.32, 1.48, 0.44, 0.38, m.stone, false);
    // Arrow slit recesses
    v.drawBox(0.39, 0, 0.96, 0.05, 0.05, 0.16, DARK_ARCH_MAT);
    v.drawBox(0, 0.39, 0.96, 0.05, 0.05, 0.16, DARK_ARCH_MAT);
    // Cantilevered overhanging battlement parapet gallery!
    v.drawCylinder(0, 0, 1.46, 1.66, 0.48, 0.48, m.masonryUp || m.era >= 4 ? GOLD_MAT : m.stoneLight, true);
    if (m.era >= 4) {
      // Era 4 Brass Bastion Cannon protruding from Burj watchtower!
      v.drawCapsule(0.25, 0, 1.54, 0.68, 0, 1.56, 0.075, 0.055, BRONZE_MAT);
    }
    // Crowning Chhatri / Dome / Gopuram cap
    this.sculptCivCrown(v, 0, 0, 1.66, 0.34, arch, m);
  }

  /** 10. DURGA STONE WALL — Heavy Crenellated Indian Fort Rampart (1×1) */
  private sculptDurgaWall(v: VolumetricCanvas3D, _arch: ArchitectureStyle, m: ArchMaterials): void {
    v.drawMasonryBox(0, 0, 0.42, 0.49, 0.49, 0.42, m.stone, 0.2);
    // Scalloped Indian lotus parapet merlons along top rampart walk
    for (const [mx, my] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36], [0, 0.38], [0.38, 0]]) {
      v.drawEllipsoid(mx, my, 0.92, 0.11, 0.11, 0.14, m.stoneLight);
    }
    v.drawBox(0, 0, 0.84, 0.49, 0.49, 0.04, m.team);
  }

  /** 11. DURGA GATE — Twin Cylindrical Bastion Gatehouse + Brass-Studded Anti-Elephant Doors (2×2) */
  private sculptDurgaGate(
    v: VolumetricCanvas3D,
    arch: ArchitectureStyle,
    m: ArchMaterials,
    open: boolean,
  ): void {
    // Twin massive flanking gatehouse bastion towers
    v.drawCylinder(-0.62, 0.62, 0, 1.24, 0.38, 0.34, m.stone, false);
    v.drawCylinder(0.62, -0.62, 0, 1.24, 0.38, 0.34, m.stone, false);
    this.sculptCivCrown(v, -0.62, 0.62, 1.24, 0.26, arch, m);
    this.sculptCivCrown(v, 0.62, -0.62, 1.24, 0.26, arch, m);
    // Overhead fortified arch bridge spanning the passage
    v.drawMasonryBox(0, 0, 0.96, 0.66, 0.66, 0.22, m.stoneLight, 0.18);
    v.drawBox(0, 0, 1.18, 0.68, 0.68, 0.05, m.team);

    if (!open) {
      // Heavy iron-spiked teak anti-elephant fortress doors!
      v.drawBox(0, 0, 0.42, 0.46, 0.16, 0.42, DARK_WOOD_MAT);
      for (const sx of [-0.24, 0, 0.24]) {
        for (const sz of [0.28, 0.56]) {
          v.drawEllipsoid(sx, 0.17, sz, 0.04, 0.04, 0.04, GOLD_MAT);
        }
      }
    } else {
      // Swung-open wooden gate leaves tucked against gatehouse flanks
      v.drawBox(-0.44, 0.22, 0.42, 0.1, 0.28, 0.4, DARK_WOOD_MAT);
      v.drawBox(0.44, -0.22, 0.42, 0.1, 0.28, 0.4, DARK_WOOD_MAT);
    }
  }

  /**
   * 12. ASYMMETRICAL MILITARY & CIVIC COMPOUND HALLS (2×2):
   * Sainik Shala (Barracks), Dhanush Shala (Archery Range), Ashvashala (Stables),
   * Lohakara (Wootz Blacksmith), Dhanagar (Granary), Karkhana (Resource Workshop).
   * Every hall has a distinct L-shaped / courtyard silhouette + unmistakable storytelling props!
   */
  private sculptCompoundHall(
    v: VolumetricCanvas3D,
    type: BuildingTypeId,
    arch: ArchitectureStyle,
    m: ArchMaterials,
  ): void {
    // Stepped courtyard stone terrace
    v.drawMasonryBox(0, 0, 0.08, 0.94, 0.94, 0.08, m.stoneDark, 0.16);
    // Main vaulted hall wing shifted slightly NW so SE/SW courtyard breathes!
    v.drawMasonryBox(-0.18, -0.18, 0.48, 0.68, 0.68, 0.34, m.stone, 0.2);
    this.sculptArchedDoorway(v, 0.5, -0.18, 0.16, 0.2, 0.42, 'x', type !== 'lohakara');

    // Roof crown + asymmetric corner turret!
    if (type === 'dhanagar' || type === 'karkhana') {
      v.drawPyramidRoof(-0.18, -0.18, 0.82, 0.78, 0.78, 0.48, m.roof, 0.2, true);
      v.drawEllipsoid(-0.18, -0.18, 1.32, 0.08, 0.08, 0.1, GOLD_MAT);
    } else {
      v.drawMasonryBox(-0.18, -0.18, 0.84, 0.76, 0.76, 0.06, m.stoneLight, 0);
      this.sculptCivCrown(v, -0.18, -0.18, 0.88, 0.42, arch, m);
    }

    // Flanking corner watch-turret / workshop chimney
    if (type === 'lohakara') {
      v.drawCylinder(-0.68, 0.62, 0.16, 1.38, 0.2, 0.14, BRICK_MAT, false);
    } else {
      v.drawCylinder(0.66, -0.68, 0.14, 0.96, 0.24, 0.21, m.stoneLight, false);
      v.drawDome(0.66, -0.68, 0.94, 0.24, 0.3, m.dome, true);
    }

    // Team-colored front veranda awning
    v.drawBox(-0.18, 0.62, 0.66, 0.54, 0.16, 0.05, m.team);
    v.drawCylinder(-0.62, 0.72, 0.14, 0.64, 0.05, 0.045, WOOD_MAT);
    v.drawCylinder(0.26, 0.72, 0.14, 0.64, 0.05, 0.045, WOOD_MAT);

    // Unmistakable 3D Courtyard Storytelling Props!
    if (type === 'sainik_shala') {
      // Weapon rack + gilded bossed royal Dhal shields!
      v.drawBox(0.68, 0.44, 0.38, 0.12, 0.3, 0.22, DARK_WOOD_MAT);
      v.drawEllipsoid(0.76, 0.34, 0.42, 0.08, 0.15, 0.15, m.team);
      v.drawEllipsoid(0.78, 0.34, 0.42, 0.05, 0.06, 0.06, GOLD_MAT);
      v.drawEllipsoid(0.76, 0.56, 0.42, 0.08, 0.15, 0.15, IRON_MAT);
    } else if (type === 'dhanush_shala') {
      // Twin 3D straw archery bullseye targets on wooden easels!
      for (const ty of [0.22, 0.64]) {
        v.drawCylinder(0.72, ty, 0.12, 0.46, 0.05, 0.04, WOOD_MAT);
        v.drawEllipsoid(0.72, ty, 0.46, 0.08, 0.18, 0.18, HAY_MAT);
        v.drawEllipsoid(0.76, ty, 0.46, 0.05, 0.09, 0.09, { color: { r: 214, g: 52, b: 44 }, kind: 'cloth' });
      }
    } else if (type === 'ashvashala') {
      // Timber horse corral paddock + golden hay bales + water trough!
      v.drawCapsule(0.6, 0.1, 0.32, 0.82, 0.78, 0.32, 0.045, 0.045, WOOD_MAT);
      v.drawCylinder(0.82, 0.78, 0.12, 0.44, 0.05, 0.05, DARK_WOOD_MAT);
      v.drawBox(0.68, 0.52, 0.28, 0.2, 0.18, 0.14, HAY_MAT);
      v.drawBox(0.28, 0.72, 0.22, 0.24, 0.12, 0.1, WATER_POOL_MAT);
    } else if (type === 'lohakara') {
      // Blazing Wootz Steel Crucible Hearth + Heavy Iron Anvil!
      v.drawEllipsoid(0.5, -0.18, 0.34, 0.16, 0.18, 0.18, FORGE_FIRE_MAT);
      v.drawBox(0.68, 0.48, 0.26, 0.18, 0.12, 0.14, IRON_MAT);
      v.drawBox(0.68, 0.48, 0.4, 0.24, 0.12, 0.06, IRON_MAT);
    } else if (type === 'karkhana') {
      // Stacked timber teak logs + gleaming gold ore crate + stone blocks!
      v.drawCapsule(0.54, 0.18, 0.22, 0.54, 0.76, 0.22, 0.1, 0.1, WOOD_MAT);
      v.drawCapsule(0.72, 0.18, 0.22, 0.72, 0.76, 0.22, 0.1, 0.1, DARK_WOOD_MAT);
      v.drawCapsule(0.63, 0.18, 0.36, 0.63, 0.76, 0.36, 0.1, 0.1, WOOD_MAT);
      v.drawEllipsoid(0.18, 0.72, 0.26, 0.18, 0.16, 0.14, GOLD_MAT);
    } else if (type === 'dhanagar') {
      // Overflowing golden grain sacks & clay grain storage amphorae!
      v.drawEllipsoid(0.68, 0.32, 0.26, 0.18, 0.16, 0.18, HAY_MAT);
      v.drawEllipsoid(0.72, 0.58, 0.24, 0.16, 0.16, 0.16, HAY_MAT);
      v.drawEllipsoid(0.32, 0.72, 0.26, 0.14, 0.14, 0.18, CLAY_POT_MAT);
    }
  }
}

export const building3DBaker = new Building3DBaker();
