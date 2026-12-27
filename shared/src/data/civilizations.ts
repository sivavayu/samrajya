import type { BuildingTypeId, CivId, TechId, UnitTypeId } from '../types.js';
import { UNITS } from './units.js';

export type ArchitectureStyle =
  | 'dravidian_gopuram'
  | 'rajput_chhatri'
  | 'sultanate_dome'
  | 'vijayanagara_mandapa'
  | 'mughal_pietradura'
  | 'maratha_bastion'
  | 'kakatiya_vesara';

export interface CivilizationBonuses {
  /** Multiplier on Baoli/Eri farm aura boost (default 0.20) */
  eriFarmBonus: number;
  /** Discount on Baoli/Eri building cost (0..1, e.g. 0.25 = 25% cheaper) */
  eriCostDiscount: number;
  /** Discount on Bandar Dock cost (0..1, e.g. 0.25 = Motupalli Port Charter) */
  dockDiscount: number;
  /** Bonus multiplier to Bazaar trade & trade cart gold */
  tradeGoldMultiplier: number;
  /** Passive gold per second per built Bazaar (Ayyavole guild / Iqta) */
  bazaarGoldTrickle: number;
  /** War Elephant HP & attack bonus multiplier */
  elephantBonus: number;
  /** Discount on Durga walls, gates, and Burj towers */
  fortificationDiscount: number;
  /** HP multiplier for walls, gates, Burj towers */
  fortificationHpMult: number;
  /** Build speed multiplier for fortifications & hill forts */
  fortificationBuildSpeed: number;
  /** Cavalry train speed multiplier */
  cavalryTrainSpeed: number;
  /** General unit cost multiplier (e.g. 0.88 for Alauddin Bazaar) */
  unitCostMultiplier: number;
  /** Market sell efficiency (default 0.75, Alauddin 0.90) */
  marketEfficiency: number;
  /** Gold mining rate multiplier */
  goldGatherMultiplier: number;
  /** Passive Iqta gold tax per 10 pop per second */
  iqtaPopTax: number;
  /** Manjaniq siege attack & range bonus */
  manjaniqBonus: number;
  /** Nayankara production speed bonus near Rajadhani or Burj */
  nayankaraAuraSpeed: number;
  /** Mansabdari extra pop cap per Rajadhani/Burj */
  mansabdariPopBonus: number;
  /** Era advance speed multiplier */
  eraAdvanceSpeed: number;
  /** Discount on Lohakara & gunpowder technologies */
  karkhanaTechDiscount: number;
  /** Gunpowder & artillery damage multiplier */
  gunpowderDamageMult: number;
  /** Topkhana artillery HP & range bonus */
  topkhanaBonus: number;
  /** Araba wagon-fort bonus armor for gunpowder units near siege */
  arabaArmorBonus: number;
  /** Maratha Chauth gold looted per attack hit on enemy buildings/traders/villagers */
  chauthLootPerHit: number;
  /** Maratha Bargir light cavalry speed bonus & cost discount */
  bargirSpeedBonus: number;
  /** Hill high-ground armor bonus */
  hillArmorBonus: number;
}

export interface CivilizationDef {
  id: CivId;
  name: string;
  region: string;
  eraSpan: string;
  motto: string;
  summary: string;
  architecture: ArchitectureStyle;
  palette: {
    primary: string;
    accent: string;
    stone: string;
    roof: string;
    banner: string;
  };
  uniqueUnit: UnitTypeId;
  uniqueUnitBuilding: 'sainik_shala' | 'ashvashala' | 'pilkhana' | 'topkhana' | 'castle';
  castleName: string;
  templeName: string;
  wonderName: string;
  wonderSubtitle: string;
  disabledBuildings?: BuildingTypeId[];
  disabledUnits?: UnitTypeId[];
  disabledTechs?: TechId[];
  highlights: string[];
  bonuses: CivilizationBonuses;
}

const BASE_BONUSES: CivilizationBonuses = {
  eriFarmBonus: 0.2,
  eriCostDiscount: 0,
  dockDiscount: 0,
  tradeGoldMultiplier: 1.0,
  bazaarGoldTrickle: 0,
  elephantBonus: 1.0,
  fortificationDiscount: 0,
  fortificationHpMult: 1.0,
  fortificationBuildSpeed: 1.0,
  cavalryTrainSpeed: 1.0,
  unitCostMultiplier: 1.0,
  marketEfficiency: 0.75,
  goldGatherMultiplier: 1.0,
  iqtaPopTax: 0,
  manjaniqBonus: 1.0,
  nayankaraAuraSpeed: 1.0,
  mansabdariPopBonus: 0,
  eraAdvanceSpeed: 1.0,
  karkhanaTechDiscount: 0,
  gunpowderDamageMult: 1.0,
  topkhanaBonus: 1.0,
  arabaArmorBonus: 0,
  chauthLootPerHit: 0,
  bargirSpeedBonus: 1.0,
  hillArmorBonus: 0,
};

export const CIVILIZATIONS: Record<CivId, CivilizationDef> = {
  chola: {
    id: 'chola',
    name: 'Chola Empire',
    region: 'Tamilakam & Maritime South',
    eraSpan: 'c. 848–1279 CE',
    motto: 'Masters of the Kaveri & the Bay of Bengal',
    summary:
      'Agrarian and maritime thalassocracy renowned for Eri irrigation tanks, Ayyavole merchant guilds, grand granite temples, and oath-bound Velaikkarar royal guards.',
    architecture: 'dravidian_gopuram',
    palette: {
      primary: '#c98a2b',
      accent: '#e8b954',
      stone: '#b89f7d',
      roof: '#8f4726',
      banner: '#d49424',
    },
    uniqueUnit: 'velaikkarar',
    uniqueUnitBuilding: 'sainik_shala',
    castleName: 'Gangaikonda Stone Fortress',
    templeName: 'Dravidian Vimana Mandir',
    wonderName: 'Brihadeeswarar Grand Temple',
    wonderSubtitle: 'Great Living Chola Granite Vimana of Thanjavur (1010 CE)',
    disabledUnits: ['horse_archer'],
    disabledTechs: ['araba_doctrine', 'stirrup_barding'],
    highlights: [
      'Eri Irrigation: Baoli/Eri tanks cost 25% less and boost nearby farms by +35% (vs +20%).',
      'Ayyavole Guilds: +30% Bazaar trade gold and +0.6 passive Gold/s per Bazaar.',
      'Elite War Elephants: +15% War Elephant HP and attack.',
      'Unique Unit — Velaikkarar: Oath-bound royal heavy infantry with morale aura (+15% nearby infantry attack & armor).',
    ],
    bonuses: {
      ...BASE_BONUSES,
      eriFarmBonus: 0.35,
      eriCostDiscount: 0.25,
      tradeGoldMultiplier: 1.3,
      bazaarGoldTrickle: 0.6,
      elephantBonus: 1.15,
    },
  },
  rajput: {
    id: 'rajput',
    name: 'Rajput Kingdoms',
    region: 'Mewar, Ajmer & Gurjara-Pratihara Heartland',
    eraSpan: 'c. 750–1700 CE',
    motto: 'Unbroken Citadels of Sandstone and Steel',
    summary:
      'Confederated martial dynasties famous for impregnable Durga hill-forts, Wootz-steel cavalry charges, and fierce warrior ethos from Chittorgarh to Ajmer.',
    architecture: 'rajput_chhatri',
    palette: {
      primary: '#c84b2c',
      accent: '#f2b84b',
      stone: '#d2a679',
      roof: '#a63820',
      banner: '#e05324',
    },
    uniqueUnit: 'marwari_lancer',
    uniqueUnitBuilding: 'ashvashala',
    castleName: 'Chittorgarh Durga Castle',
    templeName: 'Nagara Shikhara Mandir',
    wonderName: 'Vijaya Stambha',
    wonderSubtitle: 'Nine-Story Tower of Victory at Chittorgarh (1448 CE)',
    disabledUnits: ['fire_ship', 'cannon_frigate'],
    disabledTechs: ['araba_doctrine', 'ayyavole_guilds'],
    highlights: [
      'Durga Hill-Forts: Stone Walls, Gates, and Burj Towers cost 25% less and have +35% HP.',
      'Kshatriya Horsemanship: Cavalry train 25% faster at Ashvashalas.',
      'Highland Steadfastness: +2 armor when fighting on hills or ridges.',
      'Unique Unit — Marwari Lancer: Heavy lance cavalry with devastating charge & +25% fury damage when outnumbered.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      fortificationDiscount: 0.25,
      fortificationHpMult: 1.35,
      cavalryTrainSpeed: 1.25,
      hillArmorBonus: 2,
    },
  },
  sultanate: {
    id: 'sultanate',
    name: 'Delhi Sultanate',
    region: 'Indo-Gangetic North (Khalji & Tughlaq)',
    eraSpan: 'c. 1206–1526 CE',
    motto: 'Iron Cavalry, Regulated Bazaars & Imperial Siege',
    summary:
      'Centralized cavalry empire combining Turkic-Persian horse-archery with Indian war elephants, Iqta revenue estates, Alauddin Khalji’s price-controlled bazaars, and counterweight Manjaniq siege.',
    architecture: 'sultanate_dome',
    palette: {
      primary: '#1f7a6e',
      accent: '#63d2c0',
      stone: '#c9bfa8',
      roof: '#1b5f56',
      banner: '#228b7b',
    },
    uniqueUnit: 'iqta_horseman',
    uniqueUnitBuilding: 'ashvashala',
    castleName: 'Tughlaqabad Citadel Qila',
    templeName: 'Alai Darwaza Madrasa',
    wonderName: 'Qutb Minar Victory Tower',
    wonderSubtitle: 'Fluted Red Sandstone Victory Minaret of Delhi (1199 CE)',
    disabledUnits: ['cannon_frigate'],
    disabledTechs: ['eri_hydraulics', 'araba_doctrine'],
    highlights: [
      'Alauddin’s Regulated Bazaar: Market returns 90% value (vs 75%) and all units cost 12% less.',
      'Iqta Administration: +15% Gold mining and passive tax trickle scaling with population.',
      'Siege Mastery: Manjaniq Trebuchets gain +25% attack damage and +20% range.',
      'Unique Unit — Iqta Heavy Horseman: Armored dual-role cavalry firing composite bows and charging with lances.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      unitCostMultiplier: 0.88,
      marketEfficiency: 0.9,
      goldGatherMultiplier: 1.15,
      iqtaPopTax: 0.14,
      manjaniqBonus: 1.25,
    },
  },
  vijayanagara: {
    id: 'vijayanagara',
    name: 'Vijayanagara Empire',
    region: 'Deccan & Tungabhadra (Hampi)',
    eraSpan: 'c. 1336–1646 CE',
    motto: 'City of Victory, Splendor & Armored Howdahs',
    summary:
      'Prosperous Deccan empire organized under Nayankara military-agrarian chiefs, famed for diamond & spice commerce, fortified boulder citadels, and combined-arms elephant divisions.',
    architecture: 'vijayanagara_mandapa',
    palette: {
      primary: '#b92b49',
      accent: '#f0c44d',
      stone: '#a89a87',
      roof: '#8c2238',
      banner: '#d63356',
    },
    uniqueUnit: 'nayaka_elephant',
    uniqueUnitBuilding: 'pilkhana',
    castleName: 'Hampi Raya Fortress',
    templeName: 'Raya Gopuram & Mandapa',
    wonderName: 'Vittala Stone Chariot & Gopuram',
    wonderSubtitle: 'Granite Temple Chariot & Musical Pillars of Hampi (1513 CE)',
    disabledUnits: ['horse_archer'],
    disabledTechs: ['araba_doctrine'],
    highlights: [
      'Nayankara Network: Military buildings near a Rajadhani or Burj train units 30% faster.',
      'Spice & Diamond Trade: +20% Gold mining and +20% Bazaar trade income.',
      'Imperial Elephant Corps: +10% War Elephant HP and attack.',
      'Unique Unit — Nayaka Howdah Elephant: Armored war elephant carrying archers/musketeers that fires while moving.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      nayankaraAuraSpeed: 1.3,
      goldGatherMultiplier: 1.2,
      tradeGoldMultiplier: 1.2,
      elephantBonus: 1.1,
    },
  },
  mughal: {
    id: 'mughal',
    name: 'Mughal Empire',
    region: 'Indo-Gangetic Imperial Heartland',
    eraSpan: 'c. 1526–1707 CE',
    motto: 'Mansabdari Order, Karkhana Craft & Thunder of the Topkhana',
    summary:
      'Gunpowder empire uniting Persian-Central Asian Tulughma tactics with Indian wealth through ranked Mansabdari administration, imperial Karkhana workshops, and overwhelming field artillery.',
    architecture: 'mughal_pietradura',
    palette: {
      primary: '#266d3c',
      accent: '#e2b84a',
      stone: '#c97b63',
      roof: '#e8e4da',
      banner: '#2a7d43',
    },
    uniqueUnit: 'zamburak',
    uniqueUnitBuilding: 'topkhana',
    castleName: 'Lal Qila Imperial Fortress',
    templeName: 'Imperial Marble Madrasa',
    wonderName: 'Taj Mahal',
    wonderSubtitle: 'White Makrana Marble Mausoleum & Charbagh of Agra (1648 CE)',
    disabledUnits: ['chakram'],
    disabledTechs: ['eri_hydraulics', 'ayyavole_guilds'],
    highlights: [
      'Mansabdari Administration: +5 population capacity per Rajadhani & Burj; Era advancement 20% faster.',
      'Imperial Karkhanas: Lohakara & Gunpowder technologies cost 25% less; gunpowder units deal +15% damage.',
      'Topkhana & Araba Doctrine: Cannons/Rockets gain +20% HP & range; gunpowder troops near siege gain +3 armor.',
      'Unique Unit — Zamburak: Fast camel-mounted swivel-gunner shredding armor on the move.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      mansabdariPopBonus: 5,
      eraAdvanceSpeed: 1.2,
      karkhanaTechDiscount: 0.25,
      gunpowderDamageMult: 1.15,
      topkhanaBonus: 1.2,
      arabaArmorBonus: 3,
    },
  },
  maratha: {
    id: 'maratha',
    name: 'Maratha Confederacy',
    region: 'Sahyadri / Western Ghats (Swarajya)',
    eraSpan: 'c. 1645–1818 CE',
    motto: 'Swift as the Monsoon, Unconquered in the Sahyadris',
    summary:
      'Agile Deccan mountain power forged by Chhatrapati Shivaji Maharaj, mastering Ganimi Kava guerrilla mobility, rapid hill-fort networks, Chauth raiding tribute, and Bargir light cavalry.',
    architecture: 'maratha_bastion',
    palette: {
      primary: '#e07a16',
      accent: '#ffd066',
      stone: '#7b746c',
      roof: '#b3550d',
      banner: '#f08218',
    },
    uniqueUnit: 'mavala',
    uniqueUnitBuilding: 'sainik_shala',
    castleName: 'Pratapgad Sahyadri Qila',
    templeName: 'Hemadpanti Mandir & Deepamala',
    wonderName: 'Raigad Coronation Nagarkhana',
    wonderSubtitle: 'Mountain Sovereign Citadel & Throne Canopy of Swarajya (1674 CE)',
    disabledBuildings: ['pilkhana'],
    disabledUnits: ['war_elephant'],
    disabledTechs: ['araba_doctrine', 'eri_hydraulics'],
    highlights: [
      'Ganimi Kava & Chauth: Damaging enemy buildings, villagers, or trade carts loots 6 Gold per strike.',
      'Sahyadri Hill-Forts: Walls, Gates, and Burj Towers build 40% faster and units gain +2 armor on hills.',
      'Bargir Light Cavalry: Sawar Scouts & Horse Archers move 15% faster.',
      'Unique Unit — Mavala Guerrilla: Swift mountain infantry with +30% speed in forests/hills & bonus vs heavy armor/elephants.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      chauthLootPerHit: 6,
      fortificationBuildSpeed: 1.4,
      hillArmorBonus: 2,
      bargirSpeedBonus: 1.15,
    },
  },
  kakatiya: {
    id: 'kakatiya',
    name: 'Kakatiya Empire',
    region: 'Telugu Deccan (Orugallu / Warangal & Coastal Andhra)',
    eraSpan: 'c. 1083–1323 CE',
    motto: 'Chain of Tanks, Black Granite & the Kakatiya Kala Thoranam',
    summary:
      'Celebrated Telugu dynasty of Warangal led by Ganapati Deva, Queen Rudrama Devi, and Prataparudra II. Renowned for cascading Cheruvu irrigation tanks, concentric granite forts with iconic Kala Thoranam arches, Motupalli maritime commerce, and oath-bound Lenka warriors.',
    architecture: 'kakatiya_vesara',
    palette: {
      primary: '#a82632',
      accent: '#f0b844',
      stone: '#6e6a64',
      roof: '#8f2228',
      banner: '#d43838',
    },
    uniqueUnit: 'lenka',
    uniqueUnitBuilding: 'sainik_shala',
    castleName: 'Orugallu Warangal Fort',
    templeName: 'Thousand Pillar Trikuta Mandir',
    wonderName: 'Ramappa Temple & Kala Thoranam',
    wonderSubtitle: 'UNESCO Floating-Brick Star Temple & Stone Archways (1213 CE)',
    disabledUnits: ['horse_archer'],
    disabledTechs: ['araba_doctrine', 'saltpeter_corning'],
    highlights: [
      'Chain-of-Tanks (Cheruvu): Baoli/Eri reservoirs cost 20% less and boost nearby farms by +30%.',
      'Warangal Granite Masonry: Castles, Walls, Gates, and Burj Towers have +25% HP and build 25% faster.',
      'Motupalli Abhaya Charter: Bandar Docks cost 25% less; +25% Bazaar & Dhow trade gold; +15% faster military training near Forts & Citadels (Nayankara roots).',
      'Unique Unit — Kakatiya Lenka: Oath-bound Telugu royal shock warrior with bonus vs cavalry & heavy infantry and fierce fury when outnumbered.',
    ],
    bonuses: {
      ...BASE_BONUSES,
      eriFarmBonus: 0.3,
      eriCostDiscount: 0.2,
      dockDiscount: 0.25,
      fortificationHpMult: 1.25,
      fortificationBuildSpeed: 1.25,
      tradeGoldMultiplier: 1.25,
      nayankaraAuraSpeed: 1.15,
    },
  },
};

export const CIVILIZATION_LIST: CivilizationDef[] = Object.values(CIVILIZATIONS);

export function isBuildingAvailableForCiv(civId: CivId, buildingId: BuildingTypeId): boolean {
  const civ = CIVILIZATIONS[civId];
  return !(civ.disabledBuildings?.includes(buildingId) ?? false);
}

export function isUnitAvailableForCiv(civId: CivId, unitId: UnitTypeId): boolean {
  const civ = CIVILIZATIONS[civId];
  const uDef = UNITS[unitId];
  if (!uDef) return false;
  if (uDef.civOnly && uDef.civOnly !== civId) return false;
  if (civ.disabledUnits?.includes(unitId)) return false;
  return true;
}

export function isTechAvailableForCiv(civId: CivId, techId: TechId): boolean {
  const civ = CIVILIZATIONS[civId];
  return !(civ.disabledTechs?.includes(techId) ?? false);
}

export const PLAYER_COLORS = [
  '#e07a16', // Bhagwa Saffron
  '#2d7cd6', // Indigo Royal
  '#c93838', // Crimson Vermilion
  '#2a9d5c', // Imperial Emerald
  '#9e4bc9', // Deccan Amethyst
  '#d4a520', // Chola Gold
  '#1ea8a8', // Sultanate Turquoise
  '#d65c96', // Lotus Rose
];
