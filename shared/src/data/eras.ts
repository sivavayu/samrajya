import type { EraNumber, ResourceStock } from '../types.js';

export interface EraDefinition {
  era: EraNumber;
  name: string;
  sanskritName: string;
  period: string;
  tagline: string;
  cost: ResourceStock;
  researchTime: number; // seconds (in Classic pace)
  unlocksSummary: string;
}

export const ERAS: Record<EraNumber, EraDefinition> = {
  1: {
    era: 1,
    name: 'Samanta Era',
    sanskritName: 'सामन्त युग',
    period: 'c. 750–1000 CE',
    tagline: 'Early Medieval Foundations — Gramas, Irrigation Tanks & Feudal Levies',
    cost: { food: 0, wood: 0, gold: 0, stone: 0 },
    researchTime: 0,
    unlocksSummary:
      'Rajadhani Citadel, Grama Houses, Farms, Baoli/Eri Tanks, Sainik Shala, Paik Levy, Bhala Spearman, Bamboo Longbowman, Sawar Scout.',
  },
  2: {
    era: 2,
    name: 'Mandala & Temple Era',
    sanskritName: 'मण्डल एवं मन्दिर युग',
    period: 'c. 1000–1200 CE',
    tagline: 'Classical Kingdoms, Wootz Steel Forges, Trade Guilds & Stone Fortresses',
    cost: { food: 400, wood: 100, gold: 0, stone: 0 },
    researchTime: 40,
    unlocksSummary:
      'Khandayat Swordsman, Composite Skirmisher, Chakram Thrower, Battering Ram, Lohakara (Wootz Steel), Bazaar, Mandir/Madrasa, Durga Stone Walls & Burj Towers.',
  },
  3: {
    era: 3,
    name: 'Sultanate & Deccan Era',
    sanskritName: 'सल्तनत एवं दक्कन युग',
    period: 'c. 1200–1526 CE',
    tagline: 'Armored Cavalry, War Elephant Corps, Counterweight Siege & Empire Unique Units',
    cost: { food: 700, wood: 0, gold: 350, stone: 100 },
    researchTime: 55,
    unlocksSummary:
      'Pilkhana (War Elephants), Armored Lancer, Horse Archer, Manjaniq Trebuchet, Baan Rocket Cart, Civilization Unique Units, Advanced Guild & Steel Techs.',
  },
  4: {
    era: 4,
    name: 'Gunpowder Sovereign Era',
    sanskritName: 'तोपखाना सम्राट युग',
    period: 'c. 1526–1700 CE',
    tagline: 'Topkhana Artillery, Bandukchi Matchlocks & Grand Imperial Campaigns',
    cost: { food: 950, wood: 0, gold: 700, stone: 200 },
    researchTime: 65,
    unlocksSummary:
      'Topkhana Foundry Mastery, Heavy Topkhana Cannon, Bandukchi Matchlock Musketeer, Saltpeter Corning, Araba Wagon-Fort Doctrine & Imperial Upgrades.',
  },
};

export const ERA_LIST: EraDefinition[] = [ERAS[1], ERAS[2], ERAS[3], ERAS[4]];
