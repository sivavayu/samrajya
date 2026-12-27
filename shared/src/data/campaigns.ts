import type {
  AIDifficulty,
  ArmyBranch,
  BuildingTypeId,
  CampaignTrack,
  ResourceStock,
  ScenarioId,
  TechId,
  UnitTypeId,
} from '../types.js';
import type { ScenarioDefinition, ScenarioSide } from './scenarios.js';

export type QuestMetricKind =
  | 'gather_food'
  | 'gather_wood'
  | 'gather_gold'
  | 'gather_stone'
  | 'build_type'
  | 'unit_count'
  | 'branch_unit_count'
  | 'reach_era'
  | 'has_tech'
  | 'relics_garrisoned'
  | 'garrisoned_total'
  | 'units_killed'
  | 'buildings_razed'
  | 'chauth_looted'
  | 'survive_seconds'
  | 'destroy_enemy_key';

export interface CampaignQuestDef {
  id: string;
  title: string;
  description: string;
  hint: string;
  optional?: boolean;
  metric: QuestMetricKind;
  target: number;
  buildingType?: BuildingTypeId;
  unitType?: UnitTypeId;
  branch?: ArmyBranch;
  techId?: TechId;
  unitLabel?: string;
  rewardResources?: Partial<ResourceStock>;
  rewardUnits?: Array<{ type: UnitTypeId; count: number; heroName?: string }>;
  onCompleteDispatch?: {
    speaker: string;
    role: string;
    text: string;
    tone: 'guide' | 'victory' | 'warning' | 'lore';
  };
  onCompleteSpawnEnemyWave?: Array<{ type: UnitTypeId; count: number }>;
}

export interface CampaignTimedEvent {
  id: string;
  atSec: number;
  dispatch: {
    speaker: string;
    role: string;
    text: string;
    tone: 'guide' | 'victory' | 'warning' | 'lore';
  };
  spawnFriendlyUnits?: Array<{ type: UnitTypeId; count: number; heroName?: string }>;
  spawnEnemyWave?: Array<{ type: UnitTypeId; count: number; heroName?: string }>;
  grantResources?: Partial<ResourceStock>;
}

export interface CampaignExtraFields {
  track: CampaignTrack;
  missionNumber?: number;
  difficultyBadge: 'First-Time Guide' | 'Apprentice' | 'Commander' | 'Master' | 'Grand Samrat';
  estimatedMinutes: string;
  teaches?: string[];
  enemyAiDifficulty: AIDifficulty;
  aiAggressionDelaySec?: number;
  winMode?: 'all_required_quests' | 'destroy_key_or_quests' | 'wonder_or_conquest';
  /** If true, losing your Castle/Rajadhani immediately fails the mission */
  failIfKeyLost?: boolean;
  /** Spawn extra neutral relics near the map center for Relic quests */
  extraRelics?: number;
  quests?: CampaignQuestDef[];
  timedEvents?: CampaignTimedEvent[];
}

export type CampaignScenarioId =
  | 'learn_1_orugallu'
  | 'learn_2_kaveri'
  | 'learn_3_taragarh'
  | 'learn_4_sahyadri'
  | 'learn_5_agra'
  | 'vet_1_warangal'
  | 'vet_2_srivijaya'
  | 'vet_3_chittor'
  | 'vet_4_talikota'
  | 'vet_5_surat';

export const CAMPAIGN_SCENARIOS: Record<CampaignScenarioId, ScenarioDefinition> = {
  // =========================================================================
  // TRACK 1: THE ROYAL PATH — 5 GUIDED LEARNING CAMPAIGNS (FIRST-TIME PLAYERS)
  // =========================================================================

  learn_1_orugallu: {
    id: 'learn_1_orugallu',
    track: 'beginner',
    missionNumber: 1,
    difficultyBadge: 'First-Time Guide',
    estimatedMinutes: '6–10 min',
    teaches: ['Camera & Selection', 'Sheep Claiming', 'Gathering', 'Houses & Training', 'First Battle'],
    enemyAiDifficulty: 'easy',
    aiAggressionDelaySec: 360,
    winMode: 'all_required_quests',
    title: 'I. Awakening of Orugallu',
    year: '1163 CE',
    location: 'Warangal Valley, Telugu Deccan',
    mapPreset: 'indo_gangetic',
    mapSize: 'small',
    seed: 116301,
    briefing:
      'Welcome to Sāmrājya! Young Kakatiya ruler Rudradeva has just declared sovereign rule over Orugallu. Start from a humble village: send your Sawar Scout to claim stray flocks, put Kisan villagers to work on orchards and teak woods, expand your settlement, and drive off the frontier raiders.',
    historicalOutcome:
      'In 1163 CE, Rudradeva issued the Hanamkonda inscription announcing Kakatiya independence, laying the foundation of one of South India’s greatest Telugu empires.',
    tacticalTip:
      'Left-click (or drag a box) to select units, then Right-click trees, orchards, sheep, or enemies. Press "." to find idle Kisans and "H" to jump to your Rajadhani Citadel!',
    objectiveSummary: 'Complete all 5 founding quests to secure the Valley of Orugallu.',
    quests: [
      {
        id: 'q1_food',
        title: 'Harvest Anna Food',
        description: 'Right-click orchard berries, deer, or sheep with Kisan villagers to gather 120 Food.',
        hint: 'Press "." to select an idle Kisan, then right-click nearby orchard bushes or sheep.',
        metric: 'gather_food',
        target: 120,
        unitLabel: 'Food',
        onCompleteDispatch: {
          speaker: 'Chief Minister Gangadhara',
          role: 'Royal Advisor of Orugallu',
          text: 'Well done, Prabhu! Our granaries fill with Anna food. Now send Kisans to fell teak trees and raise a Grama House.',
          tone: 'guide',
        },
      },
      {
        id: 'q2_wood_house',
        title: 'Fell Teak & Build a Grama House',
        description: 'Gather 100 Wood and build 1 new Grama House (select a Kisan → Economy [Z] → Grama [W]).',
        hint: 'Grama Houses raise your Population Cap so you can train more villagers and warriors.',
        metric: 'build_type',
        buildingType: 'grama',
        target: 2, // starts with 1 Grama
        unitLabel: 'Houses',
      },
      {
        id: 'q3_kisans',
        title: 'Grow the Village (7 Kisans)',
        description: 'Select your Rajadhani Citadel (press H) and train Kisans until you command 7 villagers.',
        hint: 'A thriving economy never stops training Kisans in the early minutes!',
        metric: 'unit_count',
        unitType: 'villager',
        target: 7,
        unitLabel: 'Kisans',
        rewardResources: { food: 120, wood: 120 },
        onCompleteDispatch: {
          speaker: 'Chief Minister Gangadhara',
          role: 'Royal Advisor of Orugallu',
          text: 'Orugallu prospers! Village elders have contributed +120 Food & +120 Wood. Now erect a Sainik Shala Barracks and arm our levy!',
          tone: 'victory',
        },
      },
      {
        id: 'q4_barracks_army',
        title: 'Raise the War Banner (4 Paiks)',
        description: 'Build a Sainik Shala Barracks (Military [X]) and train 4 Paik Levy warriors.',
        hint: 'Once your Barracks completes, click it and press [Q] four times to queue Paik Levies.',
        metric: 'unit_count',
        unitType: 'paik',
        target: 4,
        unitLabel: 'Paiks',
      },
      {
        id: 'q5_clear_outpost',
        title: 'Topple the Bandit Outpost',
        description: 'March your warriors northeast and raze the Frontier Bandit Watchtower or Camp.',
        hint: 'Drag-box your Paiks & Sawar Scout, press A (Attack-Move), and click the enemy camp on the minimap!',
        metric: 'buildings_razed',
        target: 1,
        unitLabel: 'Razed',
      },
    ],
    timedEvents: [
      {
        id: 'intro_1',
        atSec: 1,
        dispatch: {
          speaker: 'Rudradeva of Kakatiya',
          role: 'Founding Sovereign',
          text: 'Welcome, Commander! Move your mouse to the screen edge (or use Arrow keys) to pan. Select Kisans with "." and right-click nearby orchards & trees to begin!',
          tone: 'guide',
        },
      },
      {
        id: 'hint_scout_1',
        atSec: 32,
        dispatch: {
          speaker: 'Scout Captain',
          role: 'Orugallu Vanguard',
          text: 'Tip: Select your Sawar horseman and ride into the dark Fog of War to claim stray Goshala Sheep—claimed sheep can be herded right under your Rajadhani!',
          tone: 'guide',
        },
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Orugallu Settlement',
        rulerName: 'Rudradeva',
        civ: 'kakatiya',
        team: 1,
        color: '#d43838',
        startEra: 1,
        startResources: { food: 250, wood: 260, gold: 100, stone: 100 },
        anchorX: 0.24,
        anchorY: 0.68,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'grama', offsetX: -4, offsetY: -2 },
        ],
        units: [
          { type: 'villager', count: 4, offsetX: 2, offsetY: 2 },
          { type: 'sawar', count: 1, offsetX: 4, offsetY: -2, heroName: 'Orugallu Scout' },
        ],
      },
      {
        slotIndex: 1,
        label: 'Frontier Raiders',
        rulerName: 'Raider Chief',
        civ: 'rajput',
        team: 2,
        color: '#2d7cd6',
        startEra: 1,
        startResources: { food: 120, wood: 100, gold: 0, stone: 0 },
        anchorX: 0.74,
        anchorY: 0.28,
        buildings: [
          { type: 'burj', offsetX: -3, offsetY: 2, isKeyObjective: true },
          { type: 'grama', offsetX: 1, offsetY: -1 },
        ],
        units: [
          { type: 'paik', count: 2, offsetX: -4, offsetY: 3 },
        ],
      },
    ] as ScenarioSide[],
  },

  learn_2_kaveri: {
    id: 'learn_2_kaveri',
    track: 'beginner',
    missionNumber: 2,
    difficultyBadge: 'First-Time Guide',
    estimatedMinutes: '8–12 min',
    teaches: ['Eri Irrigation Aura', 'Khet Farms', 'Advancing Eras', 'Bandar Docks', 'Naval Warfare'],
    enemyAiDifficulty: 'easy',
    aiAggressionDelaySec: 320,
    winMode: 'all_required_quests',
    title: 'II. Waters of the Kaveri',
    year: '1010 CE',
    location: 'Kaveri River Delta, Tamilakam',
    mapPreset: 'kaveri_delta',
    mapSize: 'small',
    seed: 101002,
    briefing:
      'Emperor Rajaraja Chola I commands you to turn the lush Kaveri Delta into an imperial breadbasket and launch a war fleet! Learn how Indian Baoli/Eri irrigation tanks supercharge surrounding Khet Farms, advance to Era II, build a shoreline Bandar Dock, and clear pirate raiders from the river.',
    historicalOutcome:
      'Chola Eri reservoirs supported multiple rice harvests per year, funding the towering Brihadeeswarar Temple and the strongest blue-water navy in medieval Asia.',
    tacticalTip:
      'Place a Baoli / Eri tank first, then build Khet Farms inside its glowing turquoise irrigation ring for +35% Chola harvest speed! Place Bandar Docks half-on-shore, half-on-water.',
    objectiveSummary: 'Irrigate farms with an Eri tank, advance to Era II, build a Chola fleet, and raze the pirate Dock.',
    quests: [
      {
        id: 'q1_eri',
        title: 'Build a Baoli / Eri Reservoir',
        description: 'Select a Kisan → Economy [Z] → build 1 Baoli / Eri irrigation tank.',
        hint: 'Notice the glowing irrigation radius when placing a Baoli! Every farm inside gets +35% yield.',
        metric: 'build_type',
        buildingType: 'baoli',
        target: 1,
        unitLabel: 'Eri Tank',
      },
      {
        id: 'q2_farms',
        title: 'Cultivate 3 Irrigated Khet Farms',
        description: 'Build 3 Khet Farms around your Baoli / Eri tank for renewable Anna food.',
        hint: 'Toggle Auto-Reseed (🌾ON) in the top HUD so depleted farms replant automatically!',
        metric: 'build_type',
        buildingType: 'farm',
        target: 3,
        unitLabel: 'Farms',
      },
      {
        id: 'q3_era2',
        title: 'Advance to Era II (Mandala & Temple)',
        description: 'Click your Rajadhani Citadel (H) and advance to the Mandala & Temple Era (400F, 100W).',
        hint: 'Advancing Eras upgrades all building architecture in 3D and unlocks warships, Monasteries, and Blacksmiths!',
        metric: 'reach_era',
        target: 2,
        unitLabel: 'Era',
        rewardResources: { wood: 220, gold: 180 },
        onCompleteDispatch: {
          speaker: 'Admiral Vallavaraiyan',
          role: 'Chola Naval Commander',
          text: 'The Mandala Era dawns! Ayyavole guilds deliver +220 Wood & +180 Gold. Build a Bandar Dock along the riverbank and launch War Galleys!',
          tone: 'victory',
        },
      },
      {
        id: 'q4_dock_fleet',
        title: 'Launch a Chola River Fleet (4 Vessels)',
        description: 'Build a shoreline Bandar Dock and train 4 ships (Machua Fishing Boats & Nauka War Galleys).',
        hint: 'Fishing Boats automatically sail to leaping Fish Shoals for rapid food income!',
        metric: 'branch_unit_count',
        branch: 'nauka',
        target: 4,
        unitLabel: 'Vessels',
      },
      {
        id: 'q5_sink_pirates',
        title: 'Raze the River Pirate Harbor',
        description: 'Sail your Nauka War Galleys across the river and destroy the enemy Bandar Dock or outpost.',
        hint: 'Chola ships boast +20% HP and train 15% faster — use flaming broadsides to burn enemy docks!',
        metric: 'buildings_razed',
        target: 1,
        unitLabel: 'Harbor',
      },
    ],
    timedEvents: [
      {
        id: 'intro_2',
        atSec: 1,
        dispatch: {
          speaker: 'Rajaraja Chola I',
          role: 'Emperor of Thanjavur',
          text: 'Water is the lifeblood of Tamilakam! Build an Eri irrigation tank, surround it with Khet Farms, then ascend to Era II and take command of the Kaveri river.',
          tone: 'guide',
        },
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Chola Delta Province',
        rulerName: 'Rajaraja Chola I',
        civ: 'chola',
        team: 1,
        color: '#d49424',
        startEra: 1,
        startResources: { food: 320, wood: 380, gold: 140, stone: 120 },
        anchorX: 0.22,
        anchorY: 0.72,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'grama', offsetX: -4, offsetY: 1 },
          { type: 'grama', offsetX: -4, offsetY: -2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: 2 },
          { type: 'sawar', count: 1, offsetX: 4, offsetY: -2 },
          { type: 'bhala', count: 2, offsetX: 3, offsetY: 3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Kaveri River Pirates',
        rulerName: 'Pirate Captain',
        civ: 'vijayanagara',
        team: 2,
        color: '#c93838',
        startEra: 2,
        startResources: { food: 180, wood: 220, gold: 80, stone: 0 },
        anchorX: 0.78,
        anchorY: 0.26,
        buildings: [
          { type: 'bandar', offsetX: -6, offsetY: 4, isKeyObjective: true },
          { type: 'burj', offsetX: -2, offsetY: 2 },
          { type: 'grama', offsetX: 2, offsetY: -2 },
        ],
        units: [
          { type: 'war_galley', count: 2, offsetX: -8, offsetY: 5 },
          { type: 'longbowman', count: 2, offsetX: -3, offsetY: 3 },
        ],
      },
    ],
  },

  learn_3_taragarh: {
    id: 'learn_3_taragarh',
    track: 'beginner',
    missionNumber: 3,
    difficultyBadge: 'Apprentice',
    estimatedMinutes: '8–12 min',
    teaches: ['Lohakara Wootz Techs', 'Mandir Monastery', 'Sacred Relics', 'Monk Conversion', 'Unit Counters'],
    enemyAiDifficulty: 'easy',
    aiAggressionDelaySec: 260,
    winMode: 'all_required_quests',
    extraRelics: 2,
    title: 'III. Steel & Dharma',
    year: '1190 CE',
    location: 'Taragarh Ridge, Mewar',
    mapPreset: 'deccan_plateau',
    mapSize: 'small',
    seed: 119003,
    briefing:
      'Raiding horsemen prowl the rocky ridges around Taragarh! Learn the heart of medieval Indian warfare: forge legendary Wootz Steel upgrades at the Lohakara Blacksmith, raise a Nagara Shikhara Mandir to enshrine a Sacred Relic for passive gold, and train Bhala Spearmen + Bamboo Longbowmen to counter enemy cavalry.',
    historicalOutcome:
      'Indian Wootz crucible steel blades and disciplined combined-arms counter-tactics allowed Rajput hill realms to hold mountain passes for centuries.',
    tacticalTip:
      'Bhala Spearmen shred Cavalry (+13 bonus)! Select your Vaidya Monk and right-click a glowing gold Relic to pick it up, then right-click your Mandir to enshrine it (+1.8 Gold/s forever!).',
    objectiveSummary: 'Forge Wootz Steel, enshrine 1 Sacred Relic, muster counter-arms, and break the raider camp.',
    quests: [
      {
        id: 'q1_wootz',
        title: 'Forge Wootz Crucible Steel',
        description: 'Build a Lohakara Blacksmith (Civic [V]) and research Wootz Steel I.',
        hint: 'Wootz Steel adds +2 melee attack to ALL infantry, cavalry, and war elephants!',
        metric: 'has_tech',
        techId: 'wootz_steel_1',
        target: 1,
        unitLabel: 'Tech',
      },
      {
        id: 'q2_relic',
        title: 'Enshrine 1 Sacred Relic in Your Mandir',
        description: 'Build a Nagara Shikhara Mandir, train a Vaidya Monk, pick up a glowing Relic, and deliver it to your Mandir.',
        hint: 'Look for gold star icons on the minimap! Right-click a Relic with a Vaidya Monk, then right-click your Mandir.',
        metric: 'relics_garrisoned',
        target: 1,
        unitLabel: 'Relic',
        rewardResources: { food: 200, gold: 200 },
        rewardUnits: [{ type: 'marwari_lancer', count: 2, heroName: 'Mewar Champion' }],
        onCompleteDispatch: {
          speaker: 'Acharya Vishwanath',
          role: 'Mandir High Scholar',
          text: 'The Sacred Relic shines within our sanctuary! Inspired by Dharma, two veteran Marwari Lancers ride to your banner (+200 Food, +200 Gold)!',
          tone: 'victory',
        },
      },
      {
        id: 'q3_spears',
        title: 'Muster 5 Anti-Cavalry Bhala Spearmen',
        description: 'Train 5 Bhala Spearmen at your Sainik Shala to counter raiding horsemen.',
        hint: 'Use Formations ([W] Line, [E] Box) and press [Q] for Chakravyuha Shield-Wall during battle!',
        metric: 'unit_count',
        unitType: 'bhala',
        target: 5,
        unitLabel: 'Spearmen',
      },
      {
        id: 'q4_defeat_raiders',
        title: 'Crush the Raider Stables',
        description: 'Defeat 6 enemy troops and raze the Raiders’ Ashvashala Stables.',
        hint: 'Right-click enemy horsemen with your Vaidya Monk to convert them to your side!',
        metric: 'buildings_razed',
        target: 1,
        unitLabel: 'Stables',
      },
    ],
    timedEvents: [
      {
        id: 'intro_3',
        atSec: 1,
        dispatch: {
          speaker: 'Rana Samar Singh',
          role: 'Lord of Taragarh',
          text: 'A wise commander wins before swords meet! Open the Tech Tree anytime with F5, forge Wootz Steel at the Lohakara, and send a Vaidya Monk to secure the golden Relic nearby.',
          tone: 'guide',
        },
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Taragarh Garrison',
        rulerName: 'Rana Samar Singh',
        civ: 'rajput',
        team: 1,
        color: '#e05324',
        startEra: 2,
        startResources: { food: 420, wood: 450, gold: 320, stone: 220 },
        anchorX: 0.24,
        anchorY: 0.64,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'sainik_shala', offsetX: 4, offsetY: -2 },
          { type: 'dhanush_shala', offsetX: 4, offsetY: 3 },
          { type: 'grama', offsetX: -4, offsetY: -2 },
          { type: 'grama', offsetX: -4, offsetY: 2 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: -1, offsetY: 3 },
          { type: 'bhala', count: 2, offsetX: 6, offsetY: 0 },
          { type: 'longbowman', count: 3, offsetX: 5, offsetY: 2 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Steppe Raiders',
        rulerName: 'Raider Beg',
        civ: 'sultanate',
        team: 2,
        color: '#1f7a6e',
        startEra: 2,
        startResources: { food: 240, wood: 200, gold: 120, stone: 50 },
        anchorX: 0.76,
        anchorY: 0.34,
        buildings: [
          { type: 'ashvashala', offsetX: -2, offsetY: 2, isKeyObjective: true },
          { type: 'burj', offsetX: -5, offsetY: 4 },
          { type: 'grama', offsetX: 2, offsetY: -2 },
        ],
        units: [
          { type: 'sawar', count: 5, offsetX: -4, offsetY: 2 },
          { type: 'paik', count: 3, offsetX: -3, offsetY: 5 },
        ],
      },
    ],
  },

  learn_4_sahyadri: {
    id: 'learn_4_sahyadri',
    track: 'beginner',
    missionNumber: 4,
    difficultyBadge: 'Apprentice',
    estimatedMinutes: '9–13 min',
    teaches: ['Drag-Build Walls & Gates', 'Era 3 Castles', 'Garrisoning & Town Bell', 'Unique Units & Chauth'],
    enemyAiDifficulty: 'easy',
    aiAggressionDelaySec: 210,
    winMode: 'all_required_quests',
    title: 'IV. Walls of Sahyadri',
    year: '1660 CE',
    location: 'Sahyadri Mountain Passes, Swarajya',
    mapPreset: 'sahyadri_ghats',
    mapSize: 'small',
    seed: 166004,
    briefing:
      'An imperial vanguard probes the forested Western Ghats! Under Chhatrapati Shivaji’s banner, learn to seal choke points with drag-built Durga Stone Walls and Gates, erect your empire’s Era III Castle (Pratapgad Sahyadri Qila), shelter troops & villagers inside for devastating bonus arrow volleys, and unleash Maratha Mavala Guerrillas!',
    historicalOutcome:
      'Over 300 mountain and coastal hill-forts formed the unbreakable spine of Maratha Swarajya across the Sahyadri ranges.',
    tacticalTip:
      'Select a Kisan → Defense [C] → click Durga Stone Wall, then CLICK & DRAG across the pass to place a whole line of walls in one motion! Press [B] on your Rajadhani to ring the Town Bell!',
    objectiveSummary: 'Wall the pass, build Pratapgad Castle, garrison 4 units, and crush 10 imperial raiders.',
    quests: [
      {
        id: 'q1_walls',
        title: 'Drag-Build 6 Durga Stone Walls',
        description: 'Select a Kisan → Defense [C] → click Durga Stone Wall, then click & drag to lay 6 stone wall tiles.',
        hint: 'Marathas build walls, gates, towers, and Castles 40% faster! Add a Durga Gate so your own troops pass freely.',
        metric: 'build_type',
        buildingType: 'wall',
        target: 6,
        unitLabel: 'Walls',
      },
      {
        id: 'q2_castle',
        title: 'Raise Pratapgad Sahyadri Qila (Castle)',
        description: 'Select a Kisan → Defense [C] → construct your civilization’s monumental Era III Castle (550 Stone).',
        hint: 'Castles shelter up to 20 troops, fire rapid multi-arrow volleys, add +20 Pop, and train Unique Units!',
        metric: 'build_type',
        buildingType: 'castle',
        target: 1,
        unitLabel: 'Castle',
        rewardResources: { food: 250, gold: 200 },
        rewardUnits: [{ type: 'mavala', count: 4, heroName: 'Tanaji Malusare' }],
        onCompleteDispatch: {
          speaker: 'Tanaji Malusare',
          role: 'Subhedar of the Mavalas',
          text: 'Pratapgad towers over the Sahyadris! Four elite Mavala Guerrillas join you. Garrison units inside the Castle (Hotkey T) or ring the Town Bell (B) when the enemy strikes!',
          tone: 'victory',
        },
      },
      {
        id: 'q3_garrison',
        title: 'Man the Battlements (Garrison 4 Units)',
        description: 'Garrison 4 villagers or foot soldiers inside your Castle, Rajadhani, or Burj Tower (select units → right-click fortress, or press B for Town Bell).',
        hint: 'Garrisoned troops heal inside and multiply your fortress arrow volleys! Press [G] or [U] to ungarrison.',
        metric: 'garrisoned_total',
        target: 4,
        unitLabel: 'Garrisoned',
      },
      {
        id: 'q4_repel',
        title: 'Break the Imperial Vanguard (10 Slain)',
        description: 'Defeat 10 enemy soldiers with your fortress volleys and Mavala Guerrillas.',
        hint: 'Press [Q] with Mavalas selected to unleash Ganimi Kava Ambush! Every hit on enemy buildings loots Chauth Gold.',
        metric: 'units_killed',
        target: 10,
        unitLabel: 'Slain',
      },
    ],
    timedEvents: [
      {
        id: 'intro_4',
        atSec: 1,
        dispatch: {
          speaker: 'Chhatrapati Shivaji Maharaj',
          role: 'Sovereign of Swarajya',
          text: 'A hill-fort is worth ten thousand horsemen! Drag-build Durga Stone Walls across the approach, erect Pratapgad Castle, and teach the invaders the sting of Maratha steel.',
          tone: 'guide',
        },
      },
      {
        id: 'vanguard_probe',
        atSec: 120,
        dispatch: {
          speaker: 'Sahyadri Lookout',
          role: 'Watchtower Scout',
          text: 'Imperial horsemen and musketeers are climbing the forest pass! Sound the Town Bell (B) or man your Castle battlements!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'lancer', count: 3 },
          { type: 'khandayat', count: 4 },
          { type: 'longbowman', count: 3 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Maratha Hill-Fort',
        rulerName: 'Chhatrapati Shivaji',
        civ: 'maratha',
        team: 1,
        color: '#f08218',
        startEra: 3,
        startResources: { food: 450, wood: 450, gold: 320, stone: 720 },
        anchorX: 0.24,
        anchorY: 0.30,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'sainik_shala', offsetX: 4, offsetY: -2 },
          { type: 'burj', offsetX: 6, offsetY: 3 },
          { type: 'grama', offsetX: -4, offsetY: -2 },
          { type: 'grama', offsetX: -4, offsetY: 1 },
        ],
        units: [
          { type: 'villager', count: 7, offsetX: -1, offsetY: 3 },
          { type: 'mavala', count: 4, offsetX: 6, offsetY: 5 },
          { type: 'bhala', count: 3, offsetX: 5, offsetY: 4 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Imperial Vanguard',
        rulerName: 'Subhedar Khan',
        civ: 'mughal',
        team: 2,
        color: '#2d7cd6',
        startEra: 3,
        startResources: { food: 350, wood: 250, gold: 250, stone: 100 },
        anchorX: 0.78,
        anchorY: 0.74,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'ashvashala', offsetX: -4, offsetY: -2 },
          { type: 'sainik_shala', offsetX: -2, offsetY: -5 },
          { type: 'grama', offsetX: 4, offsetY: 0 },
        ],
        units: [
          { type: 'villager', count: 4, offsetX: 2, offsetY: 2 },
          { type: 'lancer', count: 4, offsetX: -7, offsetY: -5 },
          { type: 'khandayat', count: 5, offsetX: -6, offsetY: -4 },
          { type: 'longbowman', count: 4, offsetX: -5, offsetY: -6 },
        ],
      },
    ],
  },

  learn_5_agra: {
    id: 'learn_5_agra',
    track: 'beginner',
    missionNumber: 5,
    difficultyBadge: 'Commander',
    estimatedMinutes: '10–15 min',
    teaches: ['Era IV Gunpowder', 'Topkhana Artillery', 'Tactical Abilities', 'Building a Wonder'],
    enemyAiDifficulty: 'easy',
    aiAggressionDelaySec: 180,
    winMode: 'all_required_quests',
    title: 'V. Crown of the Sovereign',
    year: '1648 CE',
    location: 'Agra & Yamuna Plains, Mughal Heartland',
    mapPreset: 'indo_gangetic',
    mapSize: 'medium',
    seed: 164805,
    briefing:
      'Your final graduation trial! Lead the imperial Mughal court into the Gunpowder Sovereign Era (Era IV): forge Topkhana Bronze Cannons and Bandukchi Matchlocks, demolish the rival border fortress with combined arms, and raise the gleaming white-marble Taj Mahal to claim your crown as Samrat!',
    historicalOutcome:
      'Completed in 1648 CE in Makrana white marble along the Yamuna, the Taj Mahal stands as the pinnacle of Mughal imperial craftsmanship.',
    tacticalTip:
      'Advance to Era IV at your Rajadhani, train Topkhana Cannons (massive bonus vs buildings!), smash 2 enemy forts, then send multiple Kisans together to build the Taj Mahal quickly!',
    objectiveSummary: 'Reach Era IV, field Topkhana Cannons & Bandukchis, breach enemy forts, and complete the Taj Mahal.',
    quests: [
      {
        id: 'q1_era4',
        title: 'Ascend to Era IV (Gunpowder Sovereign)',
        description: 'Click your Rajadhani Citadel (H) and advance to Era IV (950F, 700G, 200S).',
        hint: 'Mughals advance Eras 20% faster! Advancing unlocks Topkhana Cannons, Bandukchis, and the Taj Mahal.',
        metric: 'reach_era',
        target: 4,
        unitLabel: 'Era',
        rewardResources: { wood: 500, gold: 500, stone: 500 },
        onCompleteDispatch: {
          speaker: 'Ustad Ahmad Lahori',
          role: 'Imperial Chief Architect',
          text: 'The Gunpowder Sovereign Era shines upon Agra! Imperial Karkhanas deliver +500 Wood, Gold & Stone. Unleash Topkhana Cannons and prepare the marble plinth for the Taj Mahal!',
          tone: 'victory',
        },
      },
      {
        id: 'q2_gunpowder',
        title: 'Assemble the Imperial Topkhana (2 Cannons)',
        description: 'Train 2 Heavy Topkhana Cannons at your Topkhana Foundry.',
        hint: 'Pair Cannons with Bandukchi Matchlocks and Zamburaks — press [Q] for Baan Salvo rapid fire!',
        metric: 'unit_count',
        unitType: 'cannon',
        target: 2,
        unitLabel: 'Cannons',
      },
      {
        id: 'q3_breach',
        title: 'Shatter 2 Rival Defenses',
        description: 'Use your Topkhana Cannons to blast down 2 enemy towers, walls, or buildings.',
        hint: 'Cannons outrange Burj Watchtowers! Keep infantry or Zamburaks in front to guard your artillery.',
        metric: 'buildings_razed',
        target: 2,
        unitLabel: 'Razed',
      },
      {
        id: 'q4_taj_mahal',
        title: 'Raise the Taj Mahal (Wonder)',
        description: 'Select Kisans → Civic [V] → place and complete the Taj Mahal Wonder (800W, 800G, 800S)!',
        hint: 'Assign 5+ Kisans onto the Wonder site at once so the white Makrana marble dome rises swiftly!',
        metric: 'build_type',
        buildingType: 'wonder',
        target: 1,
        unitLabel: 'Wonder',
      },
    ],
    timedEvents: [
      {
        id: 'intro_5',
        atSec: 1,
        dispatch: {
          speaker: 'Shah Jahan Padshah',
          role: 'Mughal Emperor',
          text: 'You have mastered economy, fleets, steel, and stone. Now command the thunder of the Topkhana and raise the eternal Taj Mahal to complete your Royal Path!',
          tone: 'guide',
        },
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Imperial Mughal Court',
        rulerName: 'Shah Jahan',
        civ: 'mughal',
        team: 1,
        color: '#2a7d43',
        startEra: 3,
        startResources: { food: 1100, wood: 750, gold: 950, stone: 650 },
        anchorX: 0.22,
        anchorY: 0.50,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'topkhana', offsetX: 5, offsetY: -2 },
          { type: 'dhanush_shala', offsetX: 5, offsetY: 3 },
          { type: 'lohakara', offsetX: -4, offsetY: -3 },
          { type: 'bazaar', offsetX: -5, offsetY: 3 },
          { type: 'grama', offsetX: -4, offsetY: 0 },
          { type: 'grama', offsetX: -2, offsetY: -5 },
        ],
        units: [
          { type: 'villager', count: 8, offsetX: -1, offsetY: 4 },
          { type: 'zamburak', count: 4, offsetX: 8, offsetY: -1, heroName: 'Imperial Bodyguard' },
          { type: 'khandayat', count: 6, offsetX: 9, offsetY: 1 },
          { type: 'baan_cart', count: 1, offsetX: 8, offsetY: 3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Rebel Frontier Garrison',
        rulerName: 'Rebel Sardar',
        civ: 'sultanate',
        team: 2,
        color: '#c93838',
        startEra: 3,
        startResources: { food: 450, wood: 350, gold: 350, stone: 200 },
        anchorX: 0.78,
        anchorY: 0.50,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'burj', offsetX: -7, offsetY: -3 },
          { type: 'burj', offsetX: -7, offsetY: 3 },
          { type: 'ashvashala', offsetX: -4, offsetY: 0 },
          { type: 'grama', offsetX: 4, offsetY: -2 },
        ],
        units: [
          { type: 'villager', count: 5, offsetX: 2, offsetY: 2 },
          { type: 'iqta_horseman', count: 4, offsetX: -8, offsetY: 0 },
          { type: 'bhala', count: 5, offsetX: -6, offsetY: 2 },
        ],
      },
    ],
  },

  // =========================================================================
  // TRACK 2: CHRONICLES OF THE SAMRAT — 5 VETERAN MASTER CAMPAIGNS
  // =========================================================================

  vet_1_warangal: {
    id: 'vet_1_warangal',
    track: 'veteran',
    missionNumber: 1,
    difficultyBadge: 'Master',
    estimatedMinutes: '12–18 min',
    teaches: ['Multi-Wave Siege Defense', 'Relic Reinforcement Trigger', 'Castle Management'],
    enemyAiDifficulty: 'hard',
    aiAggressionDelaySec: 25,
    winMode: 'destroy_key_or_quests',
    failIfKeyLost: true,
    extraRelics: 3,
    title: 'I. Queen Rudrama Devi’s Last Stand',
    year: '1280 CE',
    location: 'Orugallu Warangal Fort, Deccan',
    mapPreset: 'deccan_plateau',
    mapSize: 'medium',
    seed: 128001,
    briefing:
      'One of India’s most formidable warrior-queens—praised by Marco Polo himself—stands atop the granite walls of Orugallu! A relentless Seuna-Sultanate siege host marches on Warangal Fort with Manjaniq trebuchets, elephants, and heavy cavalry. Hold your iconic Kakatiya Castle through escalating assault waves, or break out and raze their siege camp!',
    historicalOutcome:
      'Queen Rudrama Devi decisively repelled the Yadava Seuna invasion of Warangal, pushing them all the way back to the Godavari and solidifying Kakatiya supremacy.',
    tacticalTip:
      'Keep Orugallu Warangal Fort repaired and garrisoned! Send a Vaidya Monk from your Thousand Pillar Temple to seize 2 Relics — completing the Bonus Quest summons 8 elite Kakatiya Lenkas + 400 Gold!',
    objectiveSummary: 'Defend Orugallu Fort for 5 minutes & slay 25 invaders — OR shatter the enemy Siege Citadel!',
    quests: [
      {
        id: 'v1_slay',
        title: 'Shatter the Invading Host (25 Slain)',
        description: 'Cut down 25 enemy soldiers using Kakatiya Lenkas, Bhala Spearmen, and Castle arrow volleys.',
        hint: 'Use Chakravyuha Shield-Wall (Q) when enemy lancers charge your Lenkas!',
        metric: 'units_killed',
        target: 25,
        unitLabel: 'Slain',
      },
      {
        id: 'v1_hold',
        title: 'Hold Orugallu Fort (300s)',
        description: 'Keep Orugallu Warangal Fort standing for 5 minutes against escalating siege waves (or raze the enemy Citadel!).',
        hint: 'Assign Kisans to repair your Castle between waves and train Manjaniqs to snipe enemy siege!',
        metric: 'survive_seconds',
        target: 300,
        unitLabel: 'Sec',
      },
      {
        id: 'v1_relics_bonus',
        title: 'Bonus: Blessings of Rudreshwara (2 Relics)',
        description: 'Enshrine 2 Sacred Relics in your Thousand Pillar Temple to rally the Royal Lenka Relief Corps!',
        hint: 'Optional — grants +8 elite Kakatiya Lenkas, +400 Gold, and +300 Food immediately!',
        optional: true,
        metric: 'relics_garrisoned',
        target: 2,
        unitLabel: 'Relics',
        rewardResources: { food: 300, gold: 400 },
        rewardUnits: [{ type: 'lenka', count: 8, heroName: 'Royal Lenka Captain' }],
        onCompleteDispatch: {
          speaker: 'Queen Rudrama Devi',
          role: 'Sovereign of the Kakatiyas',
          text: 'The drums of Thousand Pillar Temple roar! Eight sworn Kakatiya Lenka champions burst from the Kala Thoranam gate to crush the besiegers!',
          tone: 'victory',
        },
      },
    ],
    timedEvents: [
      {
        id: 'v1_open',
        atSec: 1,
        dispatch: {
          speaker: 'Queen Rudrama Devi',
          role: 'Rani of Warangal',
          text: 'Let the enemy see the granite of Orugallu! Hold the Castle, counter their trebuchets with swift sorties, and send Monks for the Sacred Relics!',
          tone: 'lore',
        },
      },
      {
        id: 'v1_wave1',
        atSec: 75,
        dispatch: {
          speaker: 'Warangal Rampart Guard',
          role: 'Kala Thoranam Watch',
          text: 'ALARM! First Seuna cavalry & battering ram wave charging the outer bastion!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'lancer', count: 5 },
          { type: 'ram', count: 2 },
          { type: 'horse_archer', count: 4 },
        ],
      },
      {
        id: 'v1_wave2',
        atSec: 165,
        dispatch: {
          speaker: 'Warangal Rampart Guard',
          role: 'Kala Thoranam Watch',
          text: 'SECOND ASSAULT! War Elephants and Manjaniq trebuchets sighted on the ridge — sally forth and destroy their siege!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'war_elephant', count: 2 },
          { type: 'manjaniq', count: 2 },
          { type: 'iqta_horseman', count: 5 },
          { type: 'khandayat', count: 6 },
        ],
      },
      {
        id: 'v1_wave3',
        atSec: 245,
        dispatch: {
          speaker: 'Queen Rudrama Devi',
          role: 'Rani of Warangal',
          text: 'Their final desperate push! Hold the line for one last minute and victory is ours!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'war_elephant', count: 3 },
          { type: 'lancer', count: 6 },
          { type: 'baan_cart', count: 2 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Kakatiya Warangal Defense',
        rulerName: 'Queen Rudrama Devi',
        civ: 'kakatiya',
        team: 1,
        color: '#d43838',
        startEra: 3,
        startResources: { food: 650, wood: 550, gold: 500, stone: 420 },
        anchorX: 0.24,
        anchorY: 0.52,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: 7, offsetY: 0, isKeyObjective: true },
          { type: 'mandir', offsetX: -4, offsetY: -4 },
          { type: 'sainik_shala', offsetX: 4, offsetY: -5 },
          { type: 'ashvashala', offsetX: 4, offsetY: 5 },
          { type: 'baoli', offsetX: -4, offsetY: 4 },
          { type: 'farm', offsetX: -7, offsetY: 4 },
          { type: 'farm', offsetX: -7, offsetY: 1 },
          { type: 'grama', offsetX: -5, offsetY: -1 },
          { type: 'grama', offsetX: -2, offsetY: -6 },
        ],
        units: [
          { type: 'villager', count: 8, offsetX: -2, offsetY: 3 },
          { type: 'lenka', count: 1, offsetX: 11, offsetY: 0, heroName: 'Queen Rudrama Devi' },
          { type: 'lenka', count: 7, offsetX: 10, offsetY: -2 },
          { type: 'bhala', count: 6, offsetX: 10, offsetY: 2 },
          { type: 'longbowman', count: 5, offsetX: 8, offsetY: 3 },
          { type: 'sawar', count: 3, offsetX: 9, offsetY: -4 },
          { type: 'healer', count: 2, offsetX: 2, offsetY: -3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Invading Siege Host',
        rulerName: 'Mahadeva Seuna',
        civ: 'sultanate',
        team: 2,
        color: '#1f7a6e',
        startEra: 3,
        startResources: { food: 900, wood: 700, gold: 800, stone: 350 },
        anchorX: 0.80,
        anchorY: 0.48,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: -7, offsetY: 0 },
          { type: 'topkhana', offsetX: -4, offsetY: -4 },
          { type: 'ashvashala', offsetX: -4, offsetY: 4 },
          { type: 'pilkhana', offsetX: 4, offsetY: 3 },
          { type: 'grama', offsetX: 5, offsetY: -2 },
          { type: 'grama', offsetX: 5, offsetY: 1 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: -3 },
          { type: 'iqta_horseman', count: 6, offsetX: -11, offsetY: -2 },
          { type: 'war_elephant', count: 2, offsetX: -11, offsetY: 2 },
          { type: 'manjaniq', count: 2, offsetX: -9, offsetY: 0 },
          { type: 'khandayat', count: 6, offsetX: -10, offsetY: 3 },
        ],
      },
    ],
  },

  vet_2_srivijaya: {
    id: 'vet_2_srivijaya',
    track: 'veteran',
    missionNumber: 2,
    difficultyBadge: 'Master',
    estimatedMinutes: '14–20 min',
    teaches: ['Amphibious Naval Invasion', 'Fire Ship & Frigate Micro', 'Island Relic Heist'],
    enemyAiDifficulty: 'hard',
    aiAggressionDelaySec: 35,
    winMode: 'all_required_quests',
    extraRelics: 3,
    title: 'II. Rajendra Chola’s Srivijaya Armada',
    year: '1025 CE',
    location: 'Strait & River Isles of the Bay of Bengal',
    mapPreset: 'kaveri_delta',
    mapSize: 'medium',
    seed: 102502,
    briefing:
      'In one of medieval history’s boldest overseas expeditions, Emperor Rajendra Chola I sails across the Bay of Bengal to smash a rival maritime empire blocking Ayyavole spice lanes! Command a combined armada of War Galleys, Agni-Nauka Fire Ships, Velaikkarar royal marines, and Elephants across contested straits.',
    historicalOutcome:
      'Rajendra Chola’s 1025 CE naval raid struck Kedah and Palembang in swift succession, earning him the immortal title Kadaram Kondan ("Conqueror of Kedah").',
    tacticalTip:
      'Use Agni-Nauka Fire Ships to incinerate enemy Galleys up close, escort Vaidya Monks across fords to seize 2 Relics (summoning 2 Ghurab Cannon Frigates!), and shatter their coastal fortress!',
    objectiveSummary: 'Command 8 warships, capture 2 Maritime Relics, and raze the Rival Naval Citadel!',
    quests: [
      {
        id: 'v2_armada',
        title: 'Assemble the Chola Armada (8 Ships)',
        description: 'Build and maintain an unstoppable fleet of 8 naval vessels from your Bandar Docks.',
        hint: 'Mix Nauka War Galleys, Agni-Nauka Fire Ships, and Era IV Ghurab Cannon Frigates!',
        metric: 'branch_unit_count',
        branch: 'nauka',
        target: 8,
        unitLabel: 'Ships',
      },
      {
        id: 'v2_relics',
        title: 'Claim 2 Maritime Relics',
        description: 'Seize 2 Sacred Relics from the contested river islands and enshrine them in your Dravidian Vimana Mandir.',
        hint: 'Completing this unlocks an Ayyavole Spice Convoy (+500 Gold, +300 Wood, +2 Ghurab Cannon Frigates)!',
        metric: 'relics_garrisoned',
        target: 2,
        unitLabel: 'Relics',
        rewardResources: { wood: 300, gold: 500 },
        rewardUnits: [{ type: 'velaikkarar', count: 6, heroName: 'Ayyavole Marine Captain' }],
        onCompleteDispatch: {
          speaker: 'Ayyavole Guild Master',
          role: 'Bay of Bengal Trade Fleet',
          text: 'The maritime relics are ours! Six elite Velaikkarar marines and +500 Gold arrive from Thanjavur — burn their fortress to the waterline!',
          tone: 'victory',
        },
      },
      {
        id: 'v2_raze',
        title: 'Burn the Strait Defenses (4 Buildings Razed)',
        description: 'Demolish 4 enemy docks, watchtowers, or coastal forts across the straits.',
        hint: 'Ghurab Cannon Frigates bombard shoreline towers from afar!',
        metric: 'buildings_razed',
        target: 4,
        unitLabel: 'Razed',
      },
      {
        id: 'v2_citadel',
        title: 'Topple the Maritime Overlord’s Citadel',
        description: 'Storm the opposing shore with Velaikkarar & War Elephants and destroy the Rival Rajadhani Citadel!',
        hint: 'Trigger Elephant Stampede (Q) as your Gajabala surge across the ford!',
        metric: 'destroy_enemy_key',
        target: 1,
        unitLabel: 'Citadel',
      },
    ],
    timedEvents: [
      {
        id: 'v2_open',
        atSec: 1,
        dispatch: {
          speaker: 'Rajendra Chola I',
          role: 'Gangaikonda & Kadaram Kondan',
          text: 'Hoist the tiger banner over every mast! Rule the water with Fire Ships and Galleys, seize the island Relics, and carry Chola steel onto their beaches!',
          tone: 'lore',
        },
      },
      {
        id: 'v2_ambush',
        atSec: 110,
        dispatch: {
          speaker: 'Lookout Crow’s Nest',
          role: 'Chola Flagship',
          text: 'Enemy counter-armada emerging from the northern coves! Ready flaming arrows and Fire Ships!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'war_galley', count: 3 },
          { type: 'fire_ship', count: 2 },
          { type: 'khandayat', count: 5 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Chola Overseas Armada',
        rulerName: 'Rajendra Chola I',
        civ: 'chola',
        team: 1,
        color: '#d49424',
        startEra: 3,
        startResources: { food: 700, wood: 850, gold: 650, stone: 350 },
        anchorX: 0.20,
        anchorY: 0.74,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'bandar', offsetX: 8, offsetY: -5 },
          { type: 'mandir', offsetX: -4, offsetY: 3 },
          { type: 'sainik_shala', offsetX: 4, offsetY: 3 },
          { type: 'pilkhana', offsetX: -5, offsetY: -3 },
          { type: 'baoli', offsetX: -1, offsetY: -5 },
          { type: 'bazaar', offsetX: 4, offsetY: -4 },
          { type: 'grama', offsetX: -5, offsetY: 1 },
          { type: 'grama', offsetX: -3, offsetY: 5 },
        ],
        units: [
          { type: 'villager', count: 7, offsetX: -2, offsetY: -3 },
          { type: 'velaikkarar', count: 1, offsetX: 7, offsetY: 1, heroName: 'Rajendra Chola I' },
          { type: 'velaikkarar', count: 6, offsetX: 6, offsetY: 2 },
          { type: 'war_elephant', count: 2, offsetX: 5, offsetY: 0 },
          { type: 'healer', count: 2, offsetX: -2, offsetY: 4 },
          { type: 'war_galley', count: 3, offsetX: 11, offsetY: -6 },
          { type: 'fire_ship', count: 2, offsetX: 12, offsetY: -5 },
          { type: 'fishing_boat', count: 2, offsetX: 10, offsetY: -7 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Srivijaya Maritime League',
        rulerName: 'Sangrama Vijayatunggavarman',
        civ: 'vijayanagara',
        team: 2,
        color: '#d63356',
        startEra: 4,
        startResources: { food: 800, wood: 900, gold: 750, stone: 450 },
        anchorX: 0.80,
        anchorY: 0.24,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: -7, offsetY: 4 },
          { type: 'bandar', offsetX: -9, offsetY: 6 },
          { type: 'burj', offsetX: -5, offsetY: 8 },
          { type: 'burj', offsetX: -10, offsetY: 2 },
          { type: 'pilkhana', offsetX: 4, offsetY: 3 },
          { type: 'grama', offsetX: 5, offsetY: -2 },
          { type: 'grama', offsetX: 5, offsetY: 1 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: -3 },
          { type: 'war_galley', count: 4, offsetX: -12, offsetY: 6 },
          { type: 'fire_ship', count: 2, offsetX: -11, offsetY: 7 },
          { type: 'cannon_frigate', count: 1, offsetX: -13, offsetY: 5 },
          { type: 'nayaka_elephant', count: 2, offsetX: -7, offsetY: 2 },
          { type: 'khandayat', count: 6, offsetX: -6, offsetY: 5 },
          { type: 'longbowman', count: 5, offsetX: -8, offsetY: 4 },
        ],
      },
    ],
  },

  vet_3_chittor: {
    id: 'vet_3_chittor',
    track: 'veteran',
    missionNumber: 3,
    difficultyBadge: 'Master',
    estimatedMinutes: '14–20 min',
    teaches: ['Countering Era IV Artillery', 'Cavalry Gate Sorties', 'Under-Fire Wonder Construction'],
    enemyAiDifficulty: 'hard',
    aiAggressionDelaySec: 20,
    winMode: 'wonder_or_conquest',
    failIfKeyLost: true,
    title: 'III. Siege of Chittorgarh: Fire & Stone',
    year: '1568 CE',
    location: 'Chittorgarh Plateau, Thar Frontier',
    mapPreset: 'thar_frontier',
    mapSize: 'medium',
    seed: 156803,
    briefing:
      'Imperial Mughal siege trains ring the arid sandstone ramparts of Chittorgarh! Command Jaimal Rathore and Patta Sisodia’s Rajput defenders against relentless Topkhana Cannons, Baan Rocket Carts, and Zamburak gunners. Launch bold Marwari Lancer cavalry sorties to silence their artillery, then raise the soaring Vijaya Stambha (Wonder) OR raze the Mughal Siege Camp!',
    historicalOutcome:
      'Though vastly outnumbered against Emperor Akbar’s siege cannons and mines, the defenders of Chittorgarh became an undying symbol of Rajput courage.',
    tacticalTip:
      'Never let enemy Topkhana Cannons shell your Castle unopposed! Use fast Marwari Lancers with Tulughma Flank (Q) to sweep around flanks and smash cannons (Lancers deal +12 bonus vs Siege!).',
    objectiveSummary: 'Hold Chittorgarh, slay 30 besiegers, and win via Vijaya Stambha Wonder OR razing the Mughal Citadel!',
    quests: [
      {
        id: 'v3_slay',
        title: 'Shatter the Imperial Siege Lines (30 Slain)',
        description: 'Cut down 30 Mughal troops and gunners assaulting Chittorgarh.',
        hint: 'Exploit Rajput +2 hill armor & Marwari Lancer +25% outnumbered fury!',
        metric: 'units_killed',
        target: 30,
        unitLabel: 'Slain',
      },
      {
        id: 'v3_counter_bonus',
        title: 'Bonus: Desert Counter-Raid (3 Buildings Razed)',
        description: 'Break out of your fortress and torch 3 imperial siege tents, towers, or foundries!',
        hint: 'Optional — summons 6 elite Mewar Marwari Lancers and +450 Stone for fortifications or the Vijaya Stambha!',
        optional: true,
        metric: 'buildings_razed',
        target: 3,
        unitLabel: 'Razed',
        rewardResources: { food: 300, stone: 450 },
        rewardUnits: [{ type: 'marwari_lancer', count: 6, heroName: 'Patta Sisodia' }],
        onCompleteDispatch: {
          speaker: 'Patta Sisodia',
          role: 'Commander of Mewar',
          text: 'Their forward siege train burns! Six Marwari Lancer clansmen ride through the dunes with +450 Stone — raise the Vijaya Stambha or finish their camp!',
          tone: 'victory',
        },
      },
      {
        id: 'v3_victory',
        title: 'Claim Mewar’s Triumph (Wonder OR Conquest)',
        description: 'Defend Chittorgarh to Wonder Victory with Vijaya Stambha — OR smash the Mughal Siege Citadel!',
        hint: 'You already start in Era IV with strong Stone reserves — build Vijaya Stambha behind Chittorgarh Castle or go all-in on offense!',
        metric: 'destroy_enemy_key',
        target: 1,
        unitLabel: 'Citadel / Wonder',
      },
    ],
    timedEvents: [
      {
        id: 'v3_open',
        atSec: 1,
        dispatch: {
          speaker: 'Jaimal Rathore',
          role: 'Defender of Chittorgarh',
          text: 'Hear the Mughal bronze cannons rolling across the sand! Ride out with Marwari Lancers to silence their Topkhana before they crumble our sandstone bastions!',
          tone: 'lore',
        },
      },
      {
        id: 'v3_battery1',
        atSec: 105,
        dispatch: {
          speaker: 'Chittor Watchtower',
          role: 'Rampart Lookout',
          text: 'MUGHAL SIEGE BATTERY ARRIVING! Heavy Topkhana Cannons and Zamburaks advancing from the east!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'cannon', count: 2 },
          { type: 'zamburak', count: 4 },
          { type: 'bandukchi', count: 5 },
        ],
      },
      {
        id: 'v3_battery2',
        atSec: 215,
        dispatch: {
          speaker: 'Chittor Watchtower',
          role: 'Rampart Lookout',
          text: 'IMPERIAL WAR ELEPHANTS & BAAN ROCKETS! Brace Bhala Spearmen and unleash Marwari Lancers!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'war_elephant', count: 2 },
          { type: 'baan_cart', count: 2 },
          { type: 'cannon', count: 2 },
          { type: 'lancer', count: 4 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Chittorgarh Defenders',
        rulerName: 'Jaimal Rathore',
        civ: 'rajput',
        team: 1,
        color: '#e05324',
        startEra: 4,
        startResources: { food: 750, wood: 750, gold: 750, stone: 700 },
        anchorX: 0.22,
        anchorY: 0.50,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: 7, offsetY: 0, isKeyObjective: true },
          { type: 'burj', offsetX: 9, offsetY: -5 },
          { type: 'burj', offsetX: 9, offsetY: 5 },
          { type: 'ashvashala', offsetX: 3, offsetY: -5 },
          { type: 'sainik_shala', offsetX: 3, offsetY: 5 },
          { type: 'mandir', offsetX: -4, offsetY: -4 },
          { type: 'lohakara', offsetX: -4, offsetY: 4 },
          { type: 'grama', offsetX: -5, offsetY: 0 },
          { type: 'grama', offsetX: -2, offsetY: -6 },
        ],
        units: [
          { type: 'villager', count: 8, offsetX: -2, offsetY: 2 },
          { type: 'marwari_lancer', count: 1, offsetX: 11, offsetY: -2, heroName: 'Jaimal Rathore' },
          { type: 'marwari_lancer', count: 6, offsetX: 10, offsetY: -3 },
          { type: 'bhala', count: 6, offsetX: 11, offsetY: 2 },
          { type: 'khandayat', count: 6, offsetX: 10, offsetY: 1 },
          { type: 'chakram', count: 4, offsetX: 8, offsetY: 3 },
          { type: 'healer', count: 2, offsetX: 2, offsetY: -2 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Imperial Mughal Siege Train',
        rulerName: 'Emperor Akbar',
        civ: 'mughal',
        team: 2,
        color: '#2a7d43',
        startEra: 4,
        startResources: { food: 1000, wood: 900, gold: 1000, stone: 400 },
        anchorX: 0.80,
        anchorY: 0.50,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: -7, offsetY: 0 },
          { type: 'topkhana', offsetX: -4, offsetY: -4 },
          { type: 'topkhana', offsetX: -4, offsetY: 4 },
          { type: 'dhanush_shala', offsetX: 4, offsetY: -3 },
          { type: 'grama', offsetX: 5, offsetY: 1 },
          { type: 'grama', offsetX: 5, offsetY: 4 },
        ],
        units: [
          { type: 'villager', count: 6, offsetX: 2, offsetY: 2 },
          { type: 'cannon', count: 3, offsetX: -10, offsetY: 0 },
          { type: 'baan_cart', count: 2, offsetX: -10, offsetY: 3 },
          { type: 'zamburak', count: 5, offsetX: -11, offsetY: -3 },
          { type: 'bandukchi', count: 7, offsetX: -9, offsetY: -1 },
          { type: 'lancer', count: 4, offsetX: -9, offsetY: 4 },
        ],
      },
    ],
  },

  vet_4_talikota: {
    id: 'vet_4_talikota',
    track: 'veteran',
    missionNumber: 4,
    difficultyBadge: 'Grand Samrat',
    estimatedMinutes: '15–22 min',
    teaches: ['High-Ground Gold Control', 'Mass Howdah Elephant Micro', 'Combined-Arms Breakthrough'],
    enemyAiDifficulty: 'hard',
    aiAggressionDelaySec: 25,
    winMode: 'all_required_quests',
    title: 'IV. Hampi’s Golden Treasury',
    year: '1565 CE',
    location: 'Krishna-Tungabhadra Plateau, Hampi',
    mapPreset: 'deccan_plateau',
    mapSize: 'medium',
    seed: 156504,
    briefing:
      'Rewrite the fateful battle of Talikota! The Deccan Sultanate Coalition marches across the rocky mesas toward the jewel-studded markets of Hampi. Seize the central diamond-gold plateaus, expand your Pilkhana stables with Vijayanagara’s Nayankara aura to field 6 armored Nayaka Howdah Elephants, and shatter the Coalition’s fortress citadel!',
    historicalOutcome:
      'At Talikota in 1565 CE, a sudden cavalry betrayal fractured the Vijayanagara center — here, disciplined combined arms and mobile Nayaka Howdahs can save the City of Victory.',
    tacticalTip:
      'Build Pilkhanas & Barracks within 10 tiles of your Hampi Raya Fortress / Rajadhani for +30% Nayankara train speed! Nayaka Howdah Elephants fire arrows WHILE MOVING — kite enemy Bhala Spearmen!',
    objectiveSummary: 'Gather 1,500 Gold, field 6 Nayaka Howdah Elephants, and crush the Coalition Citadel!',
    quests: [
      {
        id: 'v4_gold',
        title: 'Fill the Hampi Treasury (1,500 Gold Gathered)',
        description: 'Mine the central Deccan gold mesas and run Vyapari Trade Carts to gather 1,500 Suvarna Gold.',
        hint: 'Vijayanagara enjoys +20% Gold mining AND +20% Bazaar trade income!',
        metric: 'gather_gold',
        target: 1500,
        unitLabel: 'Gold',
      },
      {
        id: 'v4_elephants',
        title: 'Muster 6 Nayaka Howdah Elephants',
        description: 'Train Nayaka Howdah Elephants at your Pilkhana or Hampi Raya Fortress until 6 march together.',
        hint: 'Fielding 6 Nayaka Elephants rallies loyal provincial Nayakas (+6 Khandayats, +4 Bandukchis, +400 Food & Gold)!',
        metric: 'unit_count',
        unitType: 'nayaka_elephant',
        target: 6,
        unitLabel: 'Elephants',
        rewardResources: { food: 400, gold: 400 },
        rewardUnits: [
          { type: 'khandayat', count: 6, heroName: 'Nayaka Field Marshal' },
          { type: 'bandukchi', count: 4 },
        ],
        onCompleteDispatch: {
          speaker: 'Nayaka Provincial Marshal',
          role: 'Vijayanagara Relief Column',
          text: 'The thunder of six armored Howdahs shakes the Tungabhadra! Provincial Nayakas rally with swordsmen, matchlocks, and +400 Food & Gold — march on the Coalition Citadel!',
          tone: 'victory',
        },
      },
      {
        id: 'v4_slay',
        title: 'Break the Coalition Wings (35 Slain)',
        description: 'Slay 35 Coalition horsemen, gunners, and pikemen across the Deccan ridges.',
        hint: 'Use Stampede (Q) to smash enemy lines, and guard elephants from Baan Rockets with Lancers!',
        metric: 'units_killed',
        target: 35,
        unitLabel: 'Slain',
      },
      {
        id: 'v4_citadel',
        title: 'Raze the Coalition Fortress Citadel',
        description: 'Storm the northeastern plateau and destroy the Coalition’s Rajadhani Citadel!',
        hint: 'Pair Topkhana Cannons or Manjaniqs with your Howdah Elephants to crack their Castle and Citadel.',
        metric: 'destroy_enemy_key',
        target: 1,
        unitLabel: 'Citadel',
      },
    ],
    timedEvents: [
      {
        id: 'v4_open',
        atSec: 1,
        dispatch: {
          speaker: 'Aliya Rama Raya',
          role: 'Regent of Vijayanagara',
          text: 'Hampi must never fall! Secure the gold plateaus, rally six armored Nayaka Howdah Elephants using our Nayankara fortresses, and break the Coalition across the ridges!',
          tone: 'lore',
        },
      },
      {
        id: 'v4_flank1',
        atSec: 90,
        dispatch: {
          speaker: 'Deccan Ridge Scout',
          role: 'Vijayanagara Outpost',
          text: 'Coalition Iqta Horsemen and Horse Archers sweeping down from the central gold ridge!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'iqta_horseman', count: 5 },
          { type: 'horse_archer', count: 5 },
          { type: 'baan_cart', count: 2 },
        ],
      },
      {
        id: 'v4_flank2',
        atSec: 185,
        dispatch: {
          speaker: 'Deccan Ridge Scout',
          role: 'Vijayanagara Outpost',
          text: 'Heavy Coalition Elephant & Cannon division marching on Hampi! Intercept them on the high ground!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'war_elephant', count: 3 },
          { type: 'cannon', count: 2 },
          { type: 'bhala', count: 6 },
          { type: 'iqta_horseman', count: 4 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'City of Victory (Hampi)',
        rulerName: 'Rama Raya',
        civ: 'vijayanagara',
        team: 1,
        color: '#d63356',
        startEra: 4,
        startResources: { food: 800, wood: 650, gold: 600, stone: 400 },
        anchorX: 0.20,
        anchorY: 0.74,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: 7, offsetY: -3 },
          { type: 'pilkhana', offsetX: 5, offsetY: 3 },
          { type: 'sainik_shala', offsetX: -4, offsetY: -3 },
          { type: 'bazaar', offsetX: -5, offsetY: 3 },
          { type: 'mandir', offsetX: -1, offsetY: -6 },
          { type: 'grama', offsetX: -6, offsetY: 0 },
          { type: 'grama', offsetX: -3, offsetY: 6 },
        ],
        units: [
          { type: 'villager', count: 8, offsetX: -2, offsetY: 3 },
          { type: 'nayaka_elephant', count: 1, offsetX: 10, offsetY: -2, heroName: 'Rama Raya' },
          { type: 'nayaka_elephant', count: 2, offsetX: 9, offsetY: 0 },
          { type: 'khandayat', count: 6, offsetX: 9, offsetY: 3 },
          { type: 'bandukchi', count: 5, offsetX: 8, offsetY: -4 },
          { type: 'lancer', count: 4, offsetX: 11, offsetY: -4 },
          { type: 'healer', count: 2, offsetX: 4, offsetY: -2 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Deccan Sultanate Coalition',
        rulerName: 'Hussain Nizam Shah',
        civ: 'sultanate',
        team: 2,
        color: '#1f7a6e',
        startEra: 4,
        startResources: { food: 1100, wood: 850, gold: 1050, stone: 450 },
        anchorX: 0.80,
        anchorY: 0.24,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: -7, offsetY: 3 },
          { type: 'topkhana', offsetX: -4, offsetY: -4 },
          { type: 'ashvashala', offsetX: -5, offsetY: 6 },
          { type: 'pilkhana', offsetX: 4, offsetY: 4 },
          { type: 'grama', offsetX: 5, offsetY: -2 },
          { type: 'grama', offsetX: 5, offsetY: 1 },
        ],
        units: [
          { type: 'villager', count: 7, offsetX: 2, offsetY: -3 },
          { type: 'iqta_horseman', count: 7, offsetX: -10, offsetY: 1 },
          { type: 'cannon', count: 2, offsetX: -9, offsetY: 4 },
          { type: 'baan_cart', count: 2, offsetX: -8, offsetY: 5 },
          { type: 'war_elephant', count: 2, offsetX: -10, offsetY: 5 },
          { type: 'bhala', count: 6, offsetX: -9, offsetY: 2 },
        ],
      },
    ],
  },

  vet_5_surat: {
    id: 'vet_5_surat',
    track: 'veteran',
    missionNumber: 5,
    difficultyBadge: 'Grand Samrat',
    estimatedMinutes: '16–24 min',
    teaches: ['Zero-Gold Chauth Guerrilla Heist', 'Two-Act Campaign Twist', 'Defending a Wonder Under Fire'],
    enemyAiDifficulty: 'hard',
    aiAggressionDelaySec: 45,
    winMode: 'wonder_or_conquest',
    failIfKeyLost: true,
    title: 'V. Swarajya: Raid on Surat & Raigad Coronation',
    year: '1664–1674 CE',
    location: 'Surat Coast & Raigad Heights, Sahyadris',
    mapPreset: 'sahyadri_ghats',
    mapSize: 'medium',
    seed: 167405,
    briefing:
      'The ultimate Grand Samrat challenge in two dramatic acts! Your mountain treasury starts with ZERO GOLD. Act I: Lead Chhatrapati Shivaji Maharaj’s swift Mavala Guerrillas and Bargir riders down the wooded passes to raid the Mughal port of Surat—looting 220 Chauth Gold directly from enemy Bazaars and outposts! Act II: Return with the spoils to raise Raigad Coronation Nagarkhana (Wonder) and defend it against the Emperor’s full wrath!',
    historicalOutcome:
      'Funded by audacious raids on imperial treasuries, Shivaji Maharaj was crowned Chhatrapati beneath the towering Nagarkhana of Raigad Fort in June 1674.',
    tacticalTip:
      'Every single melee strike by Maratha troops on enemy buildings, villagers, or trade carts loots +6 Chauth Gold! Use Ganimi Kava Ambush (Q) to hit exposed Bazaars, vanish into the forests, then unleash the Wonder race!',
    objectiveSummary: 'Act I: Loot 220 Chauth Gold & raze 4 outposts. Act II: Win via Raigad Coronation Wonder OR smash the Mughal Qila!',
    quests: [
      {
        id: 'v5_chauth',
        title: 'Act I: Plunder 220 Chauth Gold from Surat',
        description: 'Strike enemy Bazaars, outposts, and infrastructure with Maratha raiders to loot 220 Chauth Gold!',
        hint: 'Mavalas sprint +30% faster through Sahyadri forests & hills! Completes Act I and delivers Surat’s treasury (+850 W/G/S + 5 Mavalas)!',
        metric: 'chauth_looted',
        target: 220,
        unitLabel: 'Chauth',
        rewardResources: { wood: 850, gold: 850, stone: 850 },
        rewardUnits: [
          { type: 'mavala', count: 5, heroName: 'Baji Prabhu Guard' },
          { type: 'sawar', count: 3 },
        ],
        onCompleteDispatch: {
          speaker: 'Chhatrapati Shivaji Maharaj',
          role: 'Sovereign of Swarajya',
          text: 'Har Har Mahadev! The treasure chests of Surat reach Raigad (+850 Wood, Gold & Stone)! Begin Act II: raise the Raigad Coronation Nagarkhana Wonder!',
          tone: 'victory',
        },
      },
      {
        id: 'v5_torch',
        title: 'Act I: Torch 4 Imperial Outposts & Bazaars',
        description: 'Burn 4 Mughal buildings to cripple their supply lines across the Ghats.',
        hint: 'Hit outer Bazaars and Watchtowers before their heavy cannons reposition!',
        metric: 'buildings_razed',
        target: 4,
        unitLabel: 'Torched',
      },
      {
        id: 'v5_coronation',
        title: 'Act II: Crown of Swarajya (Wonder OR Conquest)',
        description: 'Raise Raigad Coronation Nagarkhana (Wonder) and hold it to Victory — OR raze the Imperial Mughal Citadel!',
        hint: 'Building Raigad Nagarkhana triggers an imperial retaliation wave — fortify the hilltop approaches with Castles and Walls!',
        metric: 'build_type',
        buildingType: 'wonder',
        target: 1,
        unitLabel: 'Wonder',
        onCompleteDispatch: {
          speaker: 'Imperial Herald',
          role: 'Mughal Deccan Command',
          text: 'The Marathas have raised the Coronation Nagarkhana atop Raigad! All imperial cannons, elephants, and Zamburaks — STORM THE MOUNTAIN!',
          tone: 'warning',
        },
        onCompleteSpawnEnemyWave: [
          { type: 'war_elephant', count: 3 },
          { type: 'cannon', count: 3 },
          { type: 'zamburak', count: 5 },
          { type: 'bandukchi', count: 6 },
        ],
      },
    ],
    timedEvents: [
      {
        id: 'v5_open',
        atSec: 1,
        dispatch: {
          speaker: 'Chhatrapati Shivaji Maharaj',
          role: 'Founder of Swarajya',
          text: 'Our coffers hold zero gold, yet Surat overflows with imperial wealth! Strike fast with Ganimi Kava, loot 220 Chauth Gold, and bring the glory of Raigad to the Sahyadris!',
          tone: 'lore',
        },
      },
      {
        id: 'v5_pursuit',
        atSec: 130,
        dispatch: {
          speaker: 'Sahyadri Spy',
          role: 'Bahirji Naik’s Scouts',
          text: 'Mughal Zamburak hunters are combing the forest ravines for our raiders — strike and vanish!',
          tone: 'warning',
        },
        spawnEnemyWave: [
          { type: 'zamburak', count: 5 },
          { type: 'lancer', count: 4 },
          { type: 'bandukchi', count: 4 },
        ],
      },
    ],
    sides: [
      {
        slotIndex: 0,
        label: 'Maratha Swarajya Raiders',
        rulerName: 'Chhatrapati Shivaji',
        civ: 'maratha',
        team: 1,
        color: '#f08218',
        startEra: 4,
        startResources: { food: 600, wood: 550, gold: 0, stone: 420 },
        anchorX: 0.20,
        anchorY: 0.24,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: 6, offsetY: 4 },
          { type: 'sainik_shala', offsetX: 4, offsetY: -2 },
          { type: 'ashvashala', offsetX: -4, offsetY: 4 },
          { type: 'mandir', offsetX: -4, offsetY: -3 },
          { type: 'grama', offsetX: -5, offsetY: 1 },
          { type: 'grama', offsetX: -2, offsetY: -5 },
        ],
        units: [
          { type: 'villager', count: 7, offsetX: -2, offsetY: 2 },
          { type: 'mavala', count: 1, offsetX: 9, offsetY: 5, heroName: 'Chhatrapati Shivaji' },
          { type: 'mavala', count: 10, offsetX: 8, offsetY: 6 },
          { type: 'sawar', count: 6, offsetX: 10, offsetY: 3 },
          { type: 'horse_archer', count: 5, offsetX: 7, offsetY: 8 },
          { type: 'bhala', count: 5, offsetX: 6, offsetY: 6 },
          { type: 'healer', count: 2, offsetX: 2, offsetY: 3 },
        ],
      },
      {
        slotIndex: 1,
        label: 'Mughal Surat Garrison',
        rulerName: 'Inayat Khan',
        civ: 'mughal',
        team: 2,
        color: '#2a7d43',
        startEra: 4,
        startResources: { food: 1100, wood: 950, gold: 1400, stone: 500 },
        anchorX: 0.80,
        anchorY: 0.78,
        buildings: [
          { type: 'rajadhani', offsetX: 0, offsetY: 0, isKeyObjective: true },
          { type: 'castle', offsetX: -7, offsetY: -5 },
          { type: 'bazaar', offsetX: -12, offsetY: -4 },
          { type: 'bazaar', offsetX: -5, offsetY: -12 },
          { type: 'burj', offsetX: -11, offsetY: -8 },
          { type: 'burj', offsetX: -8, offsetY: -11 },
          { type: 'topkhana', offsetX: -3, offsetY: -6 },
          { type: 'dhanush_shala', offsetX: 4, offsetY: -4 },
          { type: 'grama', offsetX: 5, offsetY: 0 },
          { type: 'grama', offsetX: 5, offsetY: 3 },
        ],
        units: [
          { type: 'villager', count: 8, offsetX: -10, offsetY: -5 },
          { type: 'trade_cart', count: 3, offsetX: -9, offsetY: -7 },
          { type: 'bandukchi', count: 7, offsetX: -8, offsetY: -6 },
          { type: 'zamburak', count: 5, offsetX: -10, offsetY: -9 },
          { type: 'lancer', count: 5, offsetX: -6, offsetY: -9 },
          { type: 'cannon', count: 2, offsetX: -6, offsetY: -5 },
          { type: 'war_elephant', count: 2, offsetX: -5, offsetY: -7 },
        ],
      },
    ],
  },
};

export const BEGINNER_CAMPAIGNS: ScenarioDefinition[] = [
  CAMPAIGN_SCENARIOS.learn_1_orugallu,
  CAMPAIGN_SCENARIOS.learn_2_kaveri,
  CAMPAIGN_SCENARIOS.learn_3_taragarh,
  CAMPAIGN_SCENARIOS.learn_4_sahyadri,
  CAMPAIGN_SCENARIOS.learn_5_agra,
];

export const VETERAN_CAMPAIGNS: ScenarioDefinition[] = [
  CAMPAIGN_SCENARIOS.vet_1_warangal,
  CAMPAIGN_SCENARIOS.vet_2_srivijaya,
  CAMPAIGN_SCENARIOS.vet_3_chittor,
  CAMPAIGN_SCENARIOS.vet_4_talikota,
  CAMPAIGN_SCENARIOS.vet_5_surat,
];
