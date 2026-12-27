import type { MapPresetId, ResourceNode } from '@samrajya/shared';
import { VolumetricCanvas3D, type MaterialProps } from './volumetric3d';

interface BakedProp {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
}

const BARK_MAT: MaterialProps = { color: { r: 102, g: 72, b: 44 }, kind: 'wood' };
const DARK_BARK_MAT: MaterialProps = { color: { r: 68, g: 48, b: 30 }, kind: 'wood' };
const LEAF_DEEP: MaterialProps = { color: { r: 38, g: 82, b: 30 }, kind: 'foliage' };
const LEAF_MID: MaterialProps = { color: { r: 66, g: 118, b: 42 }, kind: 'foliage' };
const LEAF_WARM: MaterialProps = { color: { r: 106, g: 148, b: 54 }, kind: 'foliage' };
const PALM_LEAF_DARK: MaterialProps = { color: { r: 52, g: 98, b: 38 }, kind: 'foliage' };
const PALM_LEAF_HI: MaterialProps = { color: { r: 96, g: 142, b: 52 }, kind: 'foliage' };
const BAMBOO_MAT: MaterialProps = { color: { r: 116, g: 152, b: 64 }, kind: 'wood' };
const GOLD_ROCK_MAT: MaterialProps = { color: { r: 112, g: 92, b: 68 }, kind: 'stone' };
const GOLD_DARK_MAT: MaterialProps = { color: { r: 78, g: 64, b: 48 }, kind: 'stone' };
const GOLD_VEIN_MAT: MaterialProps = { color: { r: 255, g: 214, b: 64 }, kind: 'gold', emissive: 0.2 };
const GRANITE_LIGHT_MAT: MaterialProps = { color: { r: 172, g: 166, b: 154 }, kind: 'stone' };
const GRANITE_MID_MAT: MaterialProps = { color: { r: 136, g: 130, b: 120 }, kind: 'stone' };
const GRANITE_DARK_MAT: MaterialProps = { color: { r: 94, g: 90, b: 84 }, kind: 'stone' };
const MOSS_MAT: MaterialProps = { color: { r: 68, g: 96, b: 42 }, kind: 'foliage' };
const MANGO_MAT: MaterialProps = { color: { r: 244, g: 168, b: 34 }, kind: 'skin' };
const POMEGRANATE_MAT: MaterialProps = { color: { r: 218, g: 62, b: 48 }, kind: 'skin' };
const ZEBU_WHITE: MaterialProps = { color: { r: 234, g: 224, b: 204 }, kind: 'hide' };
const ZEBU_TAN: MaterialProps = { color: { r: 202, g: 184, b: 156 }, kind: 'hide' };
const RELIC_GOLD: MaterialProps = { color: { r: 248, g: 204, b: 68 }, kind: 'gold', emissive: 0.25 };
const PEDESTAL_STONE: MaterialProps = { color: { r: 174, g: 158, b: 132 }, kind: 'stone' };
const CUT_WOOD_MAT: MaterialProps = { color: { r: 222, g: 186, b: 126 }, kind: 'wood' };
const MEAT_MAT: MaterialProps = { color: { r: 184, g: 76, b: 62 }, kind: 'skin' };
const BONE_MAT: MaterialProps = { color: { r: 238, g: 230, b: 212 }, kind: 'marble' };
const FLEECE_MAT: MaterialProps = { color: { r: 234, g: 226, b: 206 }, kind: 'cloth' };

/**
 * High-Fidelity True-3D Realistic Natural Environment & Mineral Ore Prop Baker:
 * - REAL LEAFY TREES: Forked wooden branches clothed in 220+ crisp angled 3D leaf blades
 *   with sunlit golden-emerald crowns, interior branch gaps & hanging Banyan roots!
 * - REAL FACETED ORE & GRANITE FORMATIONS: Craggy polyhedral boulders with cleavage planes,
 *   dark fracture fissures, mossy base scree, and protruding angular gold/granite mineral seams (ZERO cubes!)
 * - 3-Stage Depleting Mines, Physical Felled Timber Logs & Stumps, Leafy Orchards, Zebu & Carcasses!
 */
class PropSprite3DBaker {
  private cache = new Map<string, BakedProp>();

  getProp(
    kind: ResourceNode['kind'],
    preset: MapPresetId,
    variant: number,
    stage = 0,
    felled = false,
  ): BakedProp {
    let style: string = kind;
    if (kind === 'teak_forest') {
      const baseTree =
        preset === 'thar_frontier'
          ? 'palm'
          : preset === 'kaveri_delta' && variant % 3 === 0
            ? 'bamboo'
            : 'banyan';
      style = felled ? `felled_${baseTree}` : baseTree;
    }
    const key = `v2|${style}|${variant % 4}|s${stage}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const baked = this.bakeProp(style, variant % 4, stage);
    this.cache.set(key, baked);
    return baked;
  }

  private bakeProp(style: string, vIdx: number, stage: number): BakedProp {
    const isTallTree = style === 'banyan' || style === 'palm' || style === 'bamboo';
    const hiW = isTallTree ? 176 : 144;
    const hiH = isTallTree ? 186 : 128;
    const origY = hiH - 32;
    const scale = style === 'banyan' || style === 'palm' ? 27.5 : 26;

    const v = new VolumetricCanvas3D(hiW, hiH, hiW * 0.5, origY, scale);
    v.setYaw(vIdx * 1.45);

    if (style === 'banyan') {
      // === REALISTIC LEAFY INDIAN BANYAN / TEAK TREE ===
      const h = 1.65 + (vIdx % 3) * 0.16;
      // Gnarled flared buttress roots gripping the soil!
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + vIdx * 0.4;
        v.drawCapsule(
          Math.cos(a) * 0.48,
          Math.sin(a) * 0.48,
          0.02,
          Math.cos(a) * 0.12,
          Math.sin(a) * 0.12,
          0.52,
          0.14,
          0.19,
          DARK_BARK_MAT,
          0.8,
        );
      }
      // Sculpted tapering bark trunk + 4 spreading woody canopy limbs!
      v.drawCapsule(0, 0, 0.12, 0.06, -0.04, h, 0.27, 0.17, BARK_MAT, 0.92);
      const limbs: Array<[number, number, number]> = [
        [0.64, 0.28, h + 0.58],
        [-0.6, -0.24, h + 0.52],
        [-0.28, 0.58, h + 0.48],
        [0.34, -0.56, h + 0.54],
      ];
      for (const [lx, ly, lz] of limbs) {
        v.drawCapsule(0.04, 0, h * 0.72, lx, ly, lz, 0.13, 0.06, BARK_MAT, 0.9);
      }
      // Hanging Banyan aerial prop roots
      if (vIdx % 2 === 0) {
        v.drawCapsule(0.62, 0.22, h + 0.36, 0.68, 0.24, 0.04, 0.045, 0.038, DARK_BARK_MAT, 0.8);
        v.drawCapsule(-0.56, -0.2, h + 0.3, -0.62, -0.24, 0.04, 0.042, 0.035, DARK_BARK_MAT, 0.8);
      }

      // 280+ INDIVIDUAL POINTED 3D LEAVES clustered organically around each woody limb!
      const crownZ = h + 0.68;
      v.drawLeafCluster(-0.66, -0.28, crownZ - 0.06, 0.86, 0.8, 0.62, 56, LEAF_DEEP, LEAF_MID, LEAF_WARM, 11 + vIdx * 13);
      v.drawLeafCluster(0.7, 0.32, crownZ - 0.04, 0.86, 0.78, 0.62, 56, LEAF_DEEP, LEAF_MID, LEAF_WARM, 29 + vIdx * 13);
      v.drawLeafCluster(-0.3, 0.64, crownZ - 0.08, 0.78, 0.76, 0.58, 48, LEAF_DEEP, LEAF_MID, LEAF_WARM, 47 + vIdx * 13);
      v.drawLeafCluster(0.38, -0.58, crownZ - 0.02, 0.8, 0.76, 0.6, 48, LEAF_DEEP, LEAF_MID, LEAF_WARM, 63 + vIdx * 13);
      v.drawLeafCluster(0.02, 0.02, crownZ + 0.36, 0.98, 0.94, 0.68, 76, LEAF_DEEP, LEAF_MID, LEAF_WARM, 89 + vIdx * 13);
      v.bakeGroundContactShadow(0.34, 0.44, 0.74);
    } else if (style === 'palm') {
      // === REALISTIC SERRATED FEATHER-FROND DATE PALM ===
      const h = 2.42 + (vIdx % 2) * 0.22;
      v.drawCapsule(0, 0, 0.05, 0.24, 0.08, h * 0.52, 0.21, 0.16, BARK_MAT);
      v.drawCapsule(0.24, 0.08, h * 0.52, 0.16, 0.04, h, 0.16, 0.12, BARK_MAT);
      // Golden date fruit clusters under crown
      v.drawEllipsoid(0.32, 0.12, h - 0.16, 0.15, 0.15, 0.17, MANGO_MAT);
      v.drawEllipsoid(0.02, -0.14, h - 0.18, 0.15, 0.15, 0.17, MANGO_MAT);
      // 9 Radiating Arched Palm Ribs with Individual Drooping Feather Leaflets!
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + vIdx * 0.3;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const midX = 0.16 + cosA * 0.76;
        const midY = 0.04 + sinA * 0.76;
        const tipX = 0.16 + cosA * 1.56;
        const tipY = 0.04 + sinA * 1.56;
        v.drawCapsule(0.16, 0.04, h + 0.06, midX, midY, h + 0.42, 0.06, 0.045, PALM_LEAF_DARK);
        v.drawCapsule(midX, midY, h + 0.42, tipX, tipY, h - 0.34, 0.045, 0.02, PALM_LEAF_DARK);
        // Individual feathery palm frond leaf sprays along each arched spine!
        v.drawLeafCluster(midX, midY, h + 0.32, 0.38, 0.34, 0.24, 16, PALM_LEAF_DARK, LEAF_MID, PALM_LEAF_HI, 100 + i * 17 + vIdx);
        v.drawLeafCluster((midX + tipX) * 0.5, (midY + tipY) * 0.5, h + 0.02, 0.34, 0.3, 0.24, 14, PALM_LEAF_DARK, LEAF_MID, PALM_LEAF_HI, 210 + i * 17 + vIdx);
      }
      v.bakeGroundContactShadow(0.3, 0.42, 0.76);
    } else if (style === 'bamboo') {
      // === REALISTIC FEATHERY KAVERI BAMBOO GROVE ===
      const stalks: Array<[number, number, number]> = [
        [-0.38, -0.22, 2.25],
        [0.36, 0.18, 2.48],
        [0, 0.02, 2.68],
        [-0.2, 0.38, 2.08],
        [0.28, -0.34, 2.18],
      ];
      stalks.forEach(([bx, by, bh], idx) => {
        v.drawCapsule(bx, by, 0.04, bx + 0.14, by + 0.06, bh, 0.08, 0.055, BAMBOO_MAT);
        v.drawLeafCluster(bx + 0.16, by + 0.08, bh + 0.04, 0.48, 0.44, 0.3, 24, LEAF_DEEP, LEAF_MID, LEAF_WARM, 300 + idx * 19 + vIdx);
        v.drawLeafCluster(bx + 0.06, by - 0.04, bh - 0.42, 0.38, 0.36, 0.24, 16, LEAF_DEEP, LEAF_MID, LEAF_WARM, 400 + idx * 19 + vIdx);
      });
      v.bakeGroundContactShadow(0.3, 0.42, 0.74);
    } else if (style.startsWith('felled_')) {
      // === PHYSICAL FELLED TREE: Freshly Carved Stump + Fallen Timber Log + Leafy Fallen Crown! ===
      v.drawCylinder(-0.36, 0, 0.02, 0.34, 0.28, 0.24, BARK_MAT);
      v.drawEllipsoid(-0.36, 0, 0.36, 0.23, 0.23, 0.05, CUT_WOOD_MAT);
      const logLen = stage === 0 ? 1.48 : stage === 1 ? 1.02 : 0.56;
      v.drawCapsule(-0.02, 0.06, 0.22, logLen, 0.14, 0.2, 0.22, 0.17, BARK_MAT);
      v.drawEllipsoid(-0.04, 0.06, 0.22, 0.07, 0.19, 0.19, CUT_WOOD_MAT);
      if (stage === 0) {
        v.drawLeafCluster(logLen + 0.14, 0.16, 0.34, 0.56, 0.48, 0.32, 34, LEAF_DEEP, LEAF_MID, LEAF_WARM, 512 + vIdx);
      } else if (stage === 1) {
        v.drawLeafCluster(logLen + 0.05, 0.12, 0.22, 0.32, 0.28, 0.2, 16, LEAF_DEEP, LEAF_MID, LEAF_WARM, 524 + vIdx);
      }
      v.drawBox(-0.18, -0.34, 0.07, 0.1, 0.06, 0.04, CUT_WOOD_MAT);
      v.drawBox(0.24, -0.26, 0.07, 0.08, 0.06, 0.04, CUT_WOOD_MAT);
    } else if (style === 'gold_mine') {
      // === RICH MULTI-BOULDER FACETED SUVARNA GOLD ORE OUTCROP (3 DEPLETION STAGES!) ===
      if (stage === 0) {
        // Interlocking craggy basalt & quartz host rock cluster
        v.drawFacetedRock(-0.46, -0.2, 0.44, 0.96, 0.82, 0.66, GOLD_ROCK_MAT, 11 + vIdx);
        v.drawFacetedRock(0.5, 0.28, 0.38, 0.86, 0.74, 0.58, GOLD_DARK_MAT, 23 + vIdx);
        v.drawFacetedRock(0.06, -0.1, 0.72, 0.76, 0.68, 0.68, GOLD_ROCK_MAT, 37 + vIdx);
        v.drawFacetedRock(-0.8, 0.38, 0.24, 0.52, 0.44, 0.34, GOLD_DARK_MAT, 41 + vIdx);
        v.drawFacetedRock(0.78, -0.34, 0.22, 0.48, 0.42, 0.3, GOLD_ROCK_MAT, 47 + vIdx);
        // Protruding gleaming metallic Suvarna gold mineral veins & crystalline nuggets!
        v.drawFacetedRock(-0.34, 0.32, 0.66, 0.48, 0.42, 0.56, GOLD_VEIN_MAT, 53 + vIdx);
        v.drawFacetedRock(0.38, -0.18, 0.78, 0.46, 0.42, 0.62, GOLD_VEIN_MAT, 67 + vIdx);
        v.drawFacetedRock(0.04, 0.46, 0.48, 0.4, 0.36, 0.42, GOLD_VEIN_MAT, 79 + vIdx);
        v.drawFacetedRock(0.72, 0.16, 0.34, 0.36, 0.32, 0.36, GOLD_VEIN_MAT, 83 + vIdx);
        v.drawFacetedRock(-0.68, -0.14, 0.3, 0.34, 0.3, 0.32, GOLD_VEIN_MAT, 97 + vIdx);
        v.drawFacetedRock(-0.1, -0.58, 0.26, 0.32, 0.28, 0.28, GOLD_VEIN_MAT, 107 + vIdx);
      } else if (stage === 1) {
        v.drawFacetedRock(-0.32, -0.14, 0.32, 0.78, 0.66, 0.48, GOLD_ROCK_MAT, 11 + vIdx);
        v.drawFacetedRock(0.4, 0.22, 0.26, 0.66, 0.56, 0.38, GOLD_DARK_MAT, 23 + vIdx);
        v.drawFacetedRock(-0.22, 0.26, 0.48, 0.38, 0.34, 0.42, GOLD_VEIN_MAT, 53 + vIdx);
        v.drawFacetedRock(0.28, -0.12, 0.46, 0.36, 0.32, 0.4, GOLD_VEIN_MAT, 67 + vIdx);
      } else {
        v.drawFacetedRock(-0.24, 0.08, 0.18, 0.52, 0.44, 0.24, GOLD_DARK_MAT, 11 + vIdx);
        v.drawFacetedRock(0.32, -0.12, 0.16, 0.44, 0.38, 0.22, GOLD_ROCK_MAT, 23 + vIdx);
        v.drawFacetedRock(0.04, 0.16, 0.24, 0.3, 0.28, 0.28, GOLD_VEIN_MAT, 53 + vIdx);
      }
      v.bakeGroundContactShadow(0.34, 0.4, 0.72);
    } else if (style === 'stone_quarry') {
      // === RICH MULTI-BOULDER FACETED GRANITE & SLATE ORE FORMATION (ZERO CUBES — 3 DEPLETION STAGES!) ===
      if (stage === 0) {
        v.drawFacetedRock(-0.36, -0.16, 0.46, 0.98, 0.84, 0.64, GRANITE_LIGHT_MAT, 101 + vIdx);
        v.drawFacetedRock(0.48, 0.3, 0.38, 0.84, 0.72, 0.54, GRANITE_DARK_MAT, 113 + vIdx);
        v.drawFacetedRock(0.1, -0.08, 0.82, 0.7, 0.62, 0.64, GRANITE_MID_MAT, 127 + vIdx);
        v.drawFacetedRock(-0.78, 0.4, 0.26, 0.54, 0.46, 0.34, GRANITE_DARK_MAT, 139 + vIdx);
        v.drawFacetedRock(0.76, -0.36, 0.24, 0.5, 0.42, 0.32, GRANITE_LIGHT_MAT, 149 + vIdx);
        v.drawFacetedRock(-0.1, 0.68, 0.18, 0.42, 0.36, 0.24, GRANITE_MID_MAT, 163 + vIdx);
        // Subtle moss patches & loose quarry scree stones grounding the outcrop!
        v.drawEllipsoid(-0.56, 0.58, 0.1, 0.28, 0.22, 0.12, MOSS_MAT);
        v.drawFacetedRock(0.56, 0.62, 0.12, 0.24, 0.2, 0.16, GRANITE_LIGHT_MAT, 173 + vIdx);
      } else if (stage === 1) {
        v.drawFacetedRock(-0.28, -0.1, 0.32, 0.76, 0.64, 0.44, GRANITE_LIGHT_MAT, 101 + vIdx);
        v.drawFacetedRock(0.38, 0.26, 0.26, 0.64, 0.54, 0.36, GRANITE_DARK_MAT, 113 + vIdx);
        v.drawFacetedRock(-0.52, 0.36, 0.18, 0.4, 0.34, 0.24, GRANITE_MID_MAT, 139 + vIdx);
        v.drawFacetedRock(0.5, -0.26, 0.16, 0.34, 0.3, 0.2, GRANITE_LIGHT_MAT, 149 + vIdx);
      } else {
        v.drawFacetedRock(-0.2, 0.08, 0.16, 0.48, 0.4, 0.22, GRANITE_DARK_MAT, 101 + vIdx);
        v.drawFacetedRock(0.32, -0.12, 0.14, 0.4, 0.34, 0.2, GRANITE_MID_MAT, 113 + vIdx);
        v.drawFacetedRock(0.08, 0.38, 0.12, 0.28, 0.24, 0.16, GRANITE_LIGHT_MAT, 149 + vIdx);
      }
      v.bakeGroundContactShadow(0.34, 0.4, 0.72);
    } else if (style === 'orchard') {
      // === REALISTIC LEAFY FRUIT-LADEN MANGO & POMEGRANATE ORCHARD SHRUBS ===
      v.drawCapsule(-0.36, -0.14, 0.04, -0.36, -0.14, 0.44, 0.11, 0.08, DARK_BARK_MAT);
      v.drawCapsule(0.36, 0.18, 0.04, 0.36, 0.18, 0.42, 0.11, 0.08, DARK_BARK_MAT);
      v.drawLeafCluster(-0.38, -0.16, 0.52, 0.64, 0.6, 0.5, 42, LEAF_DEEP, LEAF_MID, LEAF_WARM, 601 + vIdx);
      v.drawLeafCluster(0.38, 0.2, 0.5, 0.62, 0.58, 0.48, 42, LEAF_DEEP, LEAF_MID, LEAF_WARM, 619 + vIdx);
      v.drawLeafCluster(0, 0.02, 0.72, 0.66, 0.62, 0.52, 46, LEAF_DEEP, LEAF_MID, LEAF_WARM, 637 + vIdx);
      const fruits: Array<[number, number, number, MaterialProps]> = [
        [-0.45, 0.18, 0.66, MANGO_MAT],
        [0.42, -0.12, 0.62, POMEGRANATE_MAT],
        [0.05, 0.38, 0.78, MANGO_MAT],
        [-0.18, -0.32, 0.85, POMEGRANATE_MAT],
        [0.24, 0.28, 0.56, MANGO_MAT],
        [-0.12, 0.08, 1.02, MANGO_MAT],
      ];
      for (const [fx, fy, fz, fm] of fruits) {
        v.drawEllipsoid(fx, fy, fz, 0.13, 0.13, 0.14, fm);
      }
      v.bakeGroundContactShadow(0.3, 0.36, 0.72);
    } else if (style === 'cattle') {
      const drawZebu = (ox: number, oy: number, mat: MaterialProps, facingSign: number) => {
        v.drawCapsule(ox - 0.26, oy - 0.14, 0.44, ox - 0.26, oy - 0.14, 0.05, 0.08, 0.06, mat);
        v.drawCapsule(ox + 0.26, oy - 0.14, 0.44, ox + 0.26, oy - 0.14, 0.05, 0.08, 0.06, mat);
        v.drawCapsule(ox - 0.26, oy + 0.14, 0.44, ox - 0.26, oy + 0.14, 0.05, 0.08, 0.06, mat);
        v.drawCapsule(ox + 0.26, oy + 0.14, 0.44, ox + 0.26, oy + 0.14, 0.05, 0.08, 0.06, mat);
        v.drawEllipsoid(ox, oy, 0.54, 0.44, 0.24, 0.24, mat);
        v.drawEllipsoid(ox + 0.16 * facingSign, oy, 0.78, 0.2, 0.18, 0.18, mat);
        v.drawEllipsoid(ox + 0.5 * facingSign, oy, 0.58, 0.18, 0.15, 0.16, mat);
        v.drawCapsule(ox + 0.48 * facingSign, oy - 0.1, 0.68, ox + 0.58 * facingSign, oy - 0.18, 0.86, 0.035, 0.02, DARK_BARK_MAT);
        v.drawCapsule(ox + 0.48 * facingSign, oy + 0.1, 0.68, ox + 0.58 * facingSign, oy + 0.18, 0.86, 0.035, 0.02, DARK_BARK_MAT);
      };
      drawZebu(-0.42, 0.16, ZEBU_WHITE, 1);
      drawZebu(0.46, -0.24, ZEBU_TAN, -1);
    } else if (style === 'carcass') {
      if (stage <= 1) {
        v.drawEllipsoid(0, 0, 0.18, 0.42, 0.28, 0.16, stage === 0 ? FLEECE_MAT : MEAT_MAT);
        v.drawEllipsoid(0.08, 0.06, 0.24, 0.24, 0.18, 0.12, MEAT_MAT);
      }
      v.drawCapsule(-0.22, -0.12, 0.14, 0.22, -0.12, 0.14, 0.05, 0.05, BONE_MAT);
      v.drawCapsule(-0.12, -0.2, 0.16, -0.12, 0.2, 0.16, 0.04, 0.04, BONE_MAT);
      v.drawCapsule(0.06, -0.18, 0.16, 0.06, 0.18, 0.16, 0.04, 0.04, BONE_MAT);
    } else if (style === 'relic') {
      v.drawMasonryBox(0, 0, 0.16, 0.56, 0.56, 0.16, PEDESTAL_STONE, 0.12);
      v.drawMasonryBox(0, 0, 0.42, 0.36, 0.36, 0.16, PEDESTAL_STONE, 0.1);
      v.drawDome(0, 0, 0.64, 0.32, 0.56, RELIC_GOLD, true);
      v.drawCapsule(0, 0, 1.18, 0, 0, 1.56, 0.05, 0.02, RELIC_GOLD);
      v.bakeGroundContactShadow(0.32, 0.38, 0.72);
    }

    const canvas = v.toCanvas(2);
    return {
      canvas,
      anchorX: hiW * 0.25,
      anchorY: origY * 0.5,
    };
  }
}

export const propSprite3D = new PropSprite3DBaker();
