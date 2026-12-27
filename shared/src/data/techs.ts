import type { BuildingTypeId, EraNumber, ResourceStock, TechId } from '../types.js';

export interface TechDefinition {
  id: TechId;
  name: string;
  era: EraNumber;
  building: BuildingTypeId;
  cost: ResourceStock;
  researchTime: number;
  requires?: TechId;
  isKarkhanaTech?: boolean; // gets Mughal discount
  shortEffect: string;
  description: string;
}

export const TECHS: Record<TechId, TechDefinition> = {
  wootz_steel_1: {
    id: 'wootz_steel_1',
    name: 'Wootz Crucible Forging',
    era: 2,
    building: 'lohakara',
    cost: { food: 120, wood: 0, gold: 75, stone: 0 },
    researchTime: 26,
    isKarkhanaTech: true,
    shortEffect: '+2 Melee Attack (Infantry, Cavalry, Elephants)',
    description:
      'High-carbon Indian crucible steel (Ukku / Wootz) yields razor-sharp Khanda blades, spearheads, and lance tips.',
  },
  wootz_steel_2: {
    id: 'wootz_steel_2',
    name: 'Damascened Wootz Mastery',
    era: 3,
    building: 'lohakara',
    cost: { food: 220, wood: 0, gold: 165, stone: 0 },
    researchTime: 34,
    requires: 'wootz_steel_1',
    isKarkhanaTech: true,
    shortEffect: '+3 Melee Attack (Infantry, Cavalry, Elephants)',
    description:
      'Master guild tempering produces legendary watered-steel weaponry capable of cleaving mail and shields.',
  },
  lamellar_armor_1: {
    id: 'lamellar_armor_1',
    name: 'Chiltha & Lamellar Armor',
    era: 2,
    building: 'lohakara',
    cost: { food: 125, wood: 0, gold: 70, stone: 0 },
    researchTime: 26,
    isKarkhanaTech: true,
    shortEffect: '+2 Melee & Pierce Armor (Infantry & Cavalry)',
    description:
      'Layered iron-scale and quilted cotton chiltha armor deflects arrows and sword blows in scorching monsoon campaigns.',
  },
  lamellar_armor_2: {
    id: 'lamellar_armor_2',
    name: 'Char-Aina Four-Mirror Plate',
    era: 3,
    building: 'lohakara',
    cost: { food: 230, wood: 0, gold: 160, stone: 0 },
    researchTime: 34,
    requires: 'lamellar_armor_1',
    isKarkhanaTech: true,
    shortEffect: '+2 Melee & Pierce Armor (All Military Units)',
    description:
      'Polished steel breastplates strapped over mail protect elite warriors and war elephants.',
  },
  composite_bowcraft: {
    id: 'composite_bowcraft',
    name: 'Horn & Bamboo Bowcraft',
    era: 2,
    building: 'lohakara',
    cost: { food: 110, wood: 90, gold: 60, stone: 0 },
    researchTime: 26,
    isKarkhanaTech: true,
    shortEffect: '+2 Ranged Attack & +1 Range (Archers & Horse Archers)',
    description:
      'Sinew-backed horn bows and seasoned longbows extend effective volley range across river crossings.',
  },
  stirrup_barding: {
    id: 'stirrup_barding',
    name: 'Kshatriya Barding & Stirrups',
    era: 3,
    building: 'lohakara',
    cost: { food: 180, wood: 0, gold: 130, stone: 0 },
    researchTime: 30,
    isKarkhanaTech: true,
    shortEffect: '+20% HP & +10% Speed (Cavalry & Elephants)',
    description:
      'Heavy horse & elephant armor paired with deep saddles maximizes shock impact during charges.',
  },
  eri_hydraulics: {
    id: 'eri_hydraulics',
    name: 'Eri Hydraulic Engineering',
    era: 2,
    building: 'dhanagar',
    cost: { food: 100, wood: 110, gold: 50, stone: 0 },
    researchTime: 26,
    shortEffect: '+25% Farm Yield & +2 Baoli/Eri Aura Radius',
    description:
      'Interconnected sluice-gates and stepped canal tanks sustain double-cropped rice and millet harvests.',
  },
  ayyavole_guilds: {
    id: 'ayyavole_guilds',
    name: 'Ayyavole Five-Hundred Guilds',
    era: 3,
    building: 'bazaar',
    cost: { food: 140, wood: 100, gold: 90, stone: 0 },
    researchTime: 28,
    shortEffect: '+25% Trade Cart Gold & +15% Villager Carry Capacity',
    description:
      'Trans-regional merchant charters connect inland caravanserais with maritime ports for lucrative Suvarna revenue.',
  },
  shilpa_masonry: {
    id: 'shilpa_masonry',
    name: 'Shilpa Shastra Masonry',
    era: 2,
    building: 'mandir',
    cost: { food: 100, wood: 80, gold: 0, stone: 90 },
    researchTime: 28,
    shortEffect: '+25% Building & Fortification HP',
    description:
      'Interlocking dry-stone granite and sandstone engineering derived from classical architectural treatises.',
  },
  shoora_medicine: {
    id: 'shoora_medicine',
    name: 'Ayurveda & Unani Field Medicine',
    era: 3,
    building: 'mandir',
    cost: { food: 140, wood: 0, gold: 110, stone: 0 },
    researchTime: 28,
    shortEffect: '+50% Healing Rate & +10% Infantry HP',
    description:
      'Trained Vaidyas and Hakims keep veteran armies fighting through prolonged sieges and campaigns.',
  },
  dharma_devotion: {
    id: 'dharma_devotion',
    name: 'Bhakti & Dharma Devotion',
    era: 3,
    building: 'mandir',
    cost: { food: 0, wood: 0, gold: 165, stone: 0 },
    researchTime: 30,
    shortEffect: '+35% Faster Conversion, +2 Monk Range & +20 Monk HP',
    description:
      'Deep spiritual discipline empowers Mandir Vaidya Monks to persuade enemy warriors and elephants from greater distance.',
  },
  saltpeter_corning: {
    id: 'saltpeter_corning',
    name: 'Bengal Saltpeter Corning',
    era: 4,
    building: 'topkhana',
    cost: { food: 180, wood: 0, gold: 210, stone: 0 },
    researchTime: 34,
    isKarkhanaTech: true,
    shortEffect: '+25% Gunpowder & Baan Rocket Damage',
    description:
      'High-purity Bihar & Bengal saltpeter dramatically boosts muzzle velocity for Bandukchis, Zamburaks, Baan rockets, and Topkhana cannons.',
  },
  araba_doctrine: {
    id: 'araba_doctrine',
    name: 'Araba Wagon-Fort Doctrine',
    era: 4,
    building: 'topkhana',
    cost: { food: 150, wood: 150, gold: 160, stone: 0 },
    researchTime: 32,
    isKarkhanaTech: true,
    shortEffect: '+20% Siege & Gunpowder HP, +2 Armor for Gunpowder near Siege',
    description:
      'Chained artillery carts create improvised field bastions from which matchlocks and cannons fire safely against cavalry charges.',
  },
};

export const TECH_LIST: TechDefinition[] = Object.values(TECHS);
