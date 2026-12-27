import type {
  AIDifficulty,
  BuildingTypeId,
  CampaignTrack,
  CivId,
  EraNumber,
  MapPresetId,
  ResourceStock,
  ScenarioId,
  UnitTypeId,
} from '../types.js';
import {
  BEGINNER_CAMPAIGNS,
  CAMPAIGN_SCENARIOS,
  VETERAN_CAMPAIGNS,
  type CampaignQuestDef,
  type CampaignTimedEvent,
} from './campaigns.js';

export interface ScenarioPlacementBuilding {
  type: BuildingTypeId;
  offsetX: number; // relative to team anchor or absolute normalized (0..1)
  offsetY: number;
  isKeyObjective?: boolean;
}

export interface ScenarioPlacementUnit {
  type: UnitTypeId;
  count: number;
  offsetX: number;
  offsetY: number;
  heroName?: string;
}

export interface ScenarioSide {
  slotIndex: number;
  label: string;
  rulerName: string;
  civ: CivId;
  team: number;
  color: string;
  startEra: EraNumber;
  startResources: ResourceStock;
  anchorX: number; // 0..1 map fraction
  anchorY: number;
  buildings: ScenarioPlacementBuilding[];
  units: ScenarioPlacementUnit[];
}

export interface ScenarioDefinition {
  id: ScenarioId;
  track?: CampaignTrack;
  missionNumber?: number;
  difficultyBadge?: 'First-Time Guide' | 'Apprentice' | 'Commander' | 'Master' | 'Grand Samrat';
  estimatedMinutes?: string;
  teaches?: string[];
  enemyAiDifficulty?: AIDifficulty;
  aiAggressionDelaySec?: number;
  winMode?: 'all_required_quests' | 'destroy_key_or_quests' | 'wonder_or_conquest';
  failIfKeyLost?: boolean;
  extraRelics?: number;
  quests?: CampaignQuestDef[];
  timedEvents?: CampaignTimedEvent[];
  title: string;
  year: string;
  location: string;
  mapPreset: MapPresetId;
  mapSize: 'small' | 'medium';
  seed: number;
  briefing: string;
  historicalOutcome: string;
  tacticalTip: string;
  objectiveSummary: string;
  sides: ScenarioSide[];
}

export const HISTORICAL_SCENARIOS: Record<
  'tarain_1192' | 'raichur_1520' | 'panipat_1526' | 'pratapgad_1659',
  ScenarioDefinition
> = {
  tarain_1192: {
    id: 'tarain_1192',
    title: 'Second Battle of Tarain',
    year: '1192 CE',
    location: 'Plains of Taraori, Haryana',
    mapPreset: 'indo_gangetic',
    mapSize: 'medium',
    seed: 119201,
    briefing:
      'One year after Prithviraj Chauhan’s victory at First Tarain, the Sultanate-Ghurid cavalry returns to the open Indo-Gangetic plain with horse-archers and armored lancers. Command the Rajput Confederacy’s stone hill-forts, Marwari Lancers, and war elephants—or lead the swift Sultanate cavalry flanks to seize the plains.',
    historicalOutcome:
      'Historically, feigned retreats by light horse-archers drew out Rajput heavy forces before a decisive armored reserve strike turned the tide, opening North India to the Delhi Sultanate.',
    tacticalTip:
      'Rajputs: anchor your flanks with Burj towers and use Marwari Lancers + Bhala Spearmen to trap raiding horse-archers. Sultanate: use Tulughma Flank (Q) with Iqta Horsemen and Horse Archers to kite elephants.',
    objectiveSummary: 'Destroy the opposing empire’s Rajadhani Citadel to claim the Plains of Tarain.',
    sides: [
      {
        slotIndex: 0,
        label: 'Rajput Confederacy',
        rulerName: 'Prithviraj Chauhan',
        civ: 'rajput',
        team: 1,
        color: '#e05324',
        startEra: 3,
        startResources: { food: 550, wood: 450, gold: 400, stone: 300 },
        anchorX: 0.22,
        anchorY: 0.52,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'ashvashala', offsetX: 5, offsetY: -3 },
          { type: 'sainik_shala', offsetX: 5, offsetY: 3 },
          { type: 'pilkhana', offsetX: -4, offsetY: 4 },
          { type: 'burj', offsetX: 9, offsetY: -5 },
          { type: 'burj', offsetX: 9, offsetY: 5 },
          { type: 'grama', offsetX: -5, offsetY: -3 },
          { type: 'grama', offsetX: -5, offsetY: 0 },
          { type: 'baoli', offsetX: -2, offsetY: -5 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: -1, offsetY: 4 },
          { type: 'marwari_lancer', count: 1, offsetX: 11, offsetY: 0, heroName: 'Prithviraj Chauhan' },
          { type: 'marwari_lancer', count: 5, offsetX: 10, offsetY: -2 },
          { type: 'khandayat', count: 6, offsetX: 11, offsetY: 2 },
          { type: 'bhala', count: 5, offsetX: 9, offsetY: 3 },
          { type: 'war_elephant', count: 2, offsetX: 12, offsetY: 0 },
          { type: 'longbowman', count: 5, offsetX: 8, offsetY: -3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Sultanate Cavalry Host',
        rulerName: 'Mu’izz al-Din',
        civ: 'sultanate',
        team: 2,
        color: '#228b7b',
        startEra: 3,
        startResources: { food: 550, wood: 450, gold: 450, stone: 200 },
        anchorX: 0.78,
        anchorY: 0.48,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'ashvashala', offsetX: -5, offsetY: -3 },
          { type: 'ashvashala', offsetX: -5, offsetY: 3 },
          { type: 'topkhana', offsetX: 4, offsetY: 3 },
          { type: 'bazaar', offsetX: 4, offsetY: -4 },
          { type: 'grama', offsetX: 5, offsetY: 0 },
          { type: 'grama', offsetX: 5, offsetY: -2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 1, offsetY: -4 },
          { type: 'iqta_horseman', count: 1, offsetX: -11, offsetY: 0, heroName: 'Ghurid Vanguard' },
          { type: 'iqta_horseman', count: 5, offsetX: -10, offsetY: -3 },
          { type: 'horse_archer', count: 7, offsetX: -11, offsetY: 3 },
          { type: 'lancer', count: 4, offsetX: -9, offsetY: 0 },
          { type: 'bhala', count: 4, offsetX: -8, offsetY: 2 },
          { type: 'manjaniq', count: 1, offsetX: -7, offsetY: -2 },
        ],
      },
    ],
  },

  raichur_1520: {
    id: 'raichur_1520',
    title: 'Battle of Raichur Doab',
    year: '1520 CE',
    location: 'Krishna–Tungabhadra Doab, Deccan',
    mapPreset: 'kaveri_delta',
    mapSize: 'medium',
    seed: 152002,
    briefing:
      'Emperor Krishnadevaraya marches Vijayanagara’s grand combined-arms army—armored Nayaka Howdah Elephants, musketeers, and cavalry—across the fortified river crossings to seize the strategic Raichur fortress from the Bijapur Sultanate’s entrenched artillery and cavalry.',
    historicalOutcome:
      'Krishnadevaraya’s disciplined counter-attack crushed the river-bank artillery battery and captured Raichur Fort, marking the zenith of Vijayanagara power in the Deccan.',
    tacticalTip:
      'Cross the river fords under cover of Nayaka Howdah Elephants firing on the move; train reinforcements rapidly using Vijayanagara’s Nayankara aura near Burj towers!',
    objectiveSummary: 'Cross the Doab river crossings and raze the opposing Fortress Citadel.',
    sides: [
      {
        slotIndex: 0,
        label: 'Vijayanagara Empire',
        rulerName: 'Krishnadevaraya',
        civ: 'vijayanagara',
        team: 1,
        color: '#d63356',
        startEra: 3,
        startResources: { food: 650, wood: 500, gold: 550, stone: 250 },
        anchorX: 0.2,
        anchorY: 0.72,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'pilkhana', offsetX: 5, offsetY: -2 },
          { type: 'sainik_shala', offsetX: 4, offsetY: 3 },
          { type: 'dhanush_shala', offsetX: -4, offsetY: -3 },
          { type: 'bazaar', offsetX: -5, offsetY: 3 },
          { type: 'burj', offsetX: 7, offsetY: -4 },
          { type: 'bandar', offsetX: 10, offsetY: -5 },
          { type: 'baoli', offsetX: -1, offsetY: -5 },
          { type: 'grama', offsetX: -4, offsetY: 0 },
          { type: 'grama', offsetX: -2, offsetY: 4 },
          { type: 'grama', offsetX: -6, offsetY: -2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: -2, offsetY: -4 },
          { type: 'nayaka_elephant', count: 1, offsetX: 9, offsetY: -3, heroName: 'Krishnadevaraya' },
          { type: 'nayaka_elephant', count: 3, offsetX: 8, offsetY: -1 },
          { type: 'khandayat', count: 6, offsetX: 9, offsetY: 2 },
          { type: 'longbowman', count: 6, offsetX: 7, offsetY: 2 },
          { type: 'lancer', count: 4, offsetX: 10, offsetY: -4 },
          { type: 'healer', count: 2, offsetX: 6, offsetY: 0 },
          { type: 'fishing_boat', count: 2, offsetX: 12, offsetY: -6 },
          { type: 'war_galley', count: 2, offsetX: 13, offsetY: -5 },
          { type: 'fire_ship', count: 1, offsetX: 13, offsetY: -7 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Raichur Garrison',
        rulerName: 'Ismail Adil Shah',
        civ: 'sultanate',
        team: 2,
        color: '#1f7a6e',
        startEra: 4,
        startResources: { food: 550, wood: 450, gold: 500, stone: 350 },
        anchorX: 0.78,
        anchorY: 0.26,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'topkhana', offsetX: -5, offsetY: 2 },
          { type: 'ashvashala', offsetX: -4, offsetY: -4 },
          { type: 'burj', offsetX: -9, offsetY: 3 },
          { type: 'burj', offsetX: -7, offsetY: 7 },
          { type: 'burj', offsetX: -3, offsetY: 8 },
          { type: 'bandar', offsetX: -10, offsetY: 5 },
          { type: 'grama', offsetX: 5, offsetY: -2 },
          { type: 'grama', offsetX: 5, offsetY: 2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: -4 },
          { type: 'cannon', count: 2, offsetX: -8, offsetY: 5 },
          { type: 'baan_cart', count: 2, offsetX: -7, offsetY: 4 },
          { type: 'iqta_horseman', count: 5, offsetX: -9, offsetY: 0 },
          { type: 'bhala', count: 6, offsetX: -6, offsetY: 6 },
          { type: 'bandukchi', count: 4, offsetX: -5, offsetY: 5 },
          { type: 'fishing_boat', count: 2, offsetX: -12, offsetY: 6 },
          { type: 'war_galley', count: 2, offsetX: -13, offsetY: 5 },
          { type: 'cannon_frigate', count: 1, offsetX: -13, offsetY: 7 },
        ],
      },
    ],
  },

  panipat_1526: {
    id: 'panipat_1526',
    title: 'First Battle of Panipat',
    year: '1526 CE',
    location: 'Panipat Plains, North India',
    mapPreset: 'indo_gangetic',
    mapSize: 'medium',
    seed: 152603,
    briefing:
      'Outnumbered on the plains north of Delhi, Zahir-ud-din Babur faces Ibrahim Lodi’s colossal Sultanate army of armored war elephants. Deploy the Mughal Topkhana artillery, Bandukchi matchlocks, Zamburak camel guns, and sweeping Tulughma cavalry flanks to shatter the elephant charge!',
    historicalOutcome:
      'Babur’s chained Araba wagon-fort, Ustad Ali’s cannons, and Tulughma pincer encirclement panicked the Sultanate war elephants, ushering in the Gunpowder Sovereign Era of the Mughal Empire.',
    tacticalTip:
      'Mughals: trigger Baan Salvo (Q) on your Topkhana Cannons & Baan Rockets to break Lodi’s War Elephants while Zamburaks and Horse Archers flank. Sultanate: overwhelm the gun line before it reloads!',
    objectiveSummary: 'Defeat the opposing sovereign’s Rajadhani Citadel on the fields of Panipat.',
    sides: [
      {
        slotIndex: 0,
        label: 'Mughal Expedition',
        rulerName: 'Babur Padshah',
        civ: 'mughal',
        team: 1,
        color: '#2a7d43',
        startEra: 4,
        startResources: { food: 600, wood: 500, gold: 650, stone: 250 },
        anchorX: 0.2,
        anchorY: 0.45,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'topkhana', offsetX: 5, offsetY: 0 },
          { type: 'dhanush_shala', offsetX: 4, offsetY: -4 },
          { type: 'ashvashala', offsetX: 4, offsetY: 4 },
          { type: 'lohakara', offsetX: -4, offsetY: -3 },
          { type: 'burj', offsetX: 9, offsetY: -3 },
          { type: 'burj', offsetX: 9, offsetY: 3 },
          { type: 'grama', offsetX: -4, offsetY: 2 },
          { type: 'grama', offsetX: -4, offsetY: 5 },
        ],
        units: [
          { type: 'villager', count: 5, offsetX: -2, offsetY: -1 },
          { type: 'zamburak', count: 1, offsetX: 10, offsetY: 0, heroName: 'Babur Padshah' },
          { type: 'cannon', count: 3, offsetX: 10, offsetY: -1 },
          { type: 'baan_cart', count: 2, offsetX: 10, offsetY: 2 },
          { type: 'bandukchi', count: 7, offsetX: 11, offsetY: 0 },
          { type: 'zamburak', count: 4, offsetX: 9, offsetY: -5 },
          { type: 'horse_archer', count: 5, offsetX: 9, offsetY: 5 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Lodi Sultanate Host',
        rulerName: 'Sultan Ibrahim Lodi',
        civ: 'sultanate',
        team: 2,
        color: '#c93838',
        startEra: 3,
        startResources: { food: 800, wood: 550, gold: 600, stone: 200 },
        anchorX: 0.8,
        anchorY: 0.55,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'pilkhana', offsetX: -5, offsetY: 0 },
          { type: 'sainik_shala', offsetX: -4, offsetY: -4 },
          { type: 'ashvashala', offsetX: -4, offsetY: 4 },
          { type: 'grama', offsetX: 4, offsetY: -3 },
          { type: 'grama', offsetX: 4, offsetY: 0 },
          { type: 'grama', offsetX: 4, offsetY: 3 },
          { type: 'grama', offsetX: 7, offsetY: -2 },
          { type: 'grama', offsetX: 7, offsetY: 2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: 2 },
          { type: 'war_elephant', count: 1, offsetX: -11, offsetY: 0, heroName: 'Ibrahim Lodi' },
          { type: 'war_elephant', count: 5, offsetX: -10, offsetY: -2 },
          { type: 'khandayat', count: 8, offsetX: -11, offsetY: 3 },
          { type: 'bhala', count: 6, offsetX: -9, offsetY: 2 },
          { type: 'iqta_horseman', count: 5, offsetX: -9, offsetY: -4 },
          { type: 'longbowman', count: 5, offsetX: -8, offsetY: 0 },
        ],
      },
    ],
  },

  pratapgad_1659: {
    id: 'pratapgad_1659',
    title: 'Defense of Pratapgad',
    year: '1659 CE',
    location: 'Jawali Passes, Sahyadri Western Ghats',
    mapPreset: 'sahyadri_ghats',
    mapSize: 'medium',
    seed: 165904,
    briefing:
      'Deep in the misty Sahyadri mountain passes, Chhatrapati Shivaji Maharaj’s Maratha Mavala infantry and Bargir light cavalry prepare a Ganimi Kava ambush from the heights of Pratapgad against a massive invading imperial army marching up the forested valleys.',
    historicalOutcome:
      'Drawing the heavy imperial columns into the dense Jawali ravines, Maratha forces sprang their Ganimi Kava trap, shattering a far larger army and securing Maratha Swarajya.',
    tacticalTip:
      'Marathas: exploit Mavala Guerrillas’ +30% forest/hill speed, Ganimi Kava Ambush (Q), and Chauth gold looting to bleed the larger imperial force in the narrow passes!',
    objectiveSummary: 'Hold Pratapgad’s hill-fort and destroy the invading Imperial Camp Citadel.',
    sides: [
      {
        slotIndex: 0,
        label: 'Maratha Swarajya',
        rulerName: 'Chhatrapati Shivaji',
        civ: 'maratha',
        team: 1,
        color: '#f08218',
        startEra: 4,
        startResources: { food: 550, wood: 500, gold: 450, stone: 350 },
        anchorX: 0.22,
        anchorY: 0.26,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'sainik_shala', offsetX: 5, offsetY: 1 },
          { type: 'ashvashala', offsetX: -4, offsetY: 4 },
          { type: 'burj', offsetX: 7, offsetY: 5 },
          { type: 'burj', offsetX: 2, offsetY: 8 },
          { type: 'burj', offsetX: 9, offsetY: -1 },
          { type: 'grama', offsetX: -5, offsetY: -2 },
          { type: 'grama', offsetX: -5, offsetY: 1 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: -2, offsetY: -4 },
          { type: 'mavala', count: 1, offsetX: 8, offsetY: 4, heroName: 'Netaji Palkar' },
          { type: 'mavala', count: 10, offsetX: 7, offsetY: 6 },
          { type: 'sawar', count: 5, offsetX: 10, offsetY: 2 },
          { type: 'horse_archer', count: 4, offsetX: 5, offsetY: 8 },
          { type: 'bhala', count: 5, offsetX: 4, offsetY: 6 },
          { type: 'baan_cart', count: 1, offsetX: 6, offsetY: 3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Imperial Deccan Expedition',
        rulerName: 'Afzal Khan',
        civ: 'mughal',
        team: 2,
        color: '#2d7cd6',
        startEra: 4,
        startResources: { food: 750, wood: 550, gold: 650, stone: 250 },
        anchorX: 0.78,
        anchorY: 0.76,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'topkhana', offsetX: -5, offsetY: -1 },
          { type: 'ashvashala', offsetX: -3, offsetY: -5 },
          { type: 'pilkhana', offsetX: 3, offsetY: -5 },
          { type: 'grama', offsetX: 5, offsetY: 0 },
          { type: 'grama', offsetX: 5, offsetY: 3 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 3, offsetY: 3 },
          { type: 'lancer', count: 1, offsetX: -9, offsetY: -4, heroName: 'Imperial Commander' },
          { type: 'lancer', count: 6, offsetX: -8, offsetY: -5 },
          { type: 'war_elephant', count: 3, offsetX: -7, offsetY: -3 },
          { type: 'bandukchi', count: 6, offsetX: -9, offsetY: -2 },
          { type: 'zamburak', count: 4, offsetX: -6, offsetY: -6 },
          { type: 'cannon', count: 2, offsetX: -5, offsetY: -4 },
        ],
      },
    ],
  },
};

export const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  ...HISTORICAL_SCENARIOS,
  ...CAMPAIGN_SCENARIOS,
};

export const HISTORICAL_SCENARIO_LIST: ScenarioDefinition[] = Object.values(HISTORICAL_SCENARIOS);
export const SCENARIO_LIST: ScenarioDefinition[] = Object.values(SCENARIOS);
export { BEGINNER_CAMPAIGNS, VETERAN_CAMPAIGNS, CAMPAIGN_SCENARIOS };
export type { CampaignQuestDef, CampaignTimedEvent };
