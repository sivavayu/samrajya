export type CivId =
  | 'chola'
  | 'rajput'
  | 'sultanate'
  | 'vijayanagara'
  | 'mughal'
  | 'maratha'
  | 'kakatiya';

export type EraNumber = 1 | 2 | 3 | 4;

export type ResourceType = 'food' | 'wood' | 'gold' | 'stone';

export interface ResourceStock {
  food: number;
  wood: number;
  gold: number;
  stone: number;
}

export type ArmyBranch =
  | 'economy'
  | 'padati'
  | 'dhanurdhar'
  | 'ashvarohi'
  | 'gajabala'
  | 'yantra'
  | 'nauka';

export type AbilityId =
  | 'chakravyuha'
  | 'tulughma'
  | 'stampede'
  | 'baan_salvo'
  | 'ganimi_kava';

export type MapPresetId =
  | 'indo_gangetic'
  | 'deccan_plateau'
  | 'sahyadri_ghats'
  | 'kaveri_delta'
  | 'thar_frontier';

export type ScenarioId =
  | 'tarain_1192'
  | 'raichur_1520'
  | 'panipat_1526'
  | 'pratapgad_1659'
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

export type CampaignTrack = 'historical' | 'beginner' | 'veteran';

export interface CampaignQuestState {
  id: string;
  title: string;
  description: string;
  hint?: string;
  optional?: boolean;
  completed: boolean;
  failed?: boolean;
  current: number;
  target: number;
  unitLabel?: string;
}

export interface CampaignDispatch {
  id: number;
  speaker: string;
  role: string;
  text: string;
  tone: 'guide' | 'victory' | 'warning' | 'lore';
  createdAt: number;
}

export type GamePace = 'classic' | 'blitz';
export type AIDifficulty = 'easy' | 'medium' | 'hard';
export type FormationType = 'line' | 'box' | 'staggered' | 'wedge';

export type TerrainType =
  | 'grass'
  | 'fertile'
  | 'forest'
  | 'desert'
  | 'sandstone'
  | 'hill'
  | 'mountain'
  | 'water'
  | 'shallow';

export type ResourceNodeKind =
  | 'orchard'
  | 'cattle'
  | 'teak_forest'
  | 'gold_mine'
  | 'stone_quarry'
  | 'relic'
  | 'fish_shoal'
  | 'shore_fish'
  | 'carcass';

export type UnitTypeId =
  | 'villager'
  | 'trade_cart'
  | 'healer'
  | 'sheep'
  | 'deer'
  | 'fishing_boat'
  | 'war_galley'
  | 'fire_ship'
  | 'trade_dhow'
  | 'cannon_frigate'
  | 'paik'
  | 'khandayat'
  | 'bhala'
  | 'longbowman'
  | 'skirmisher'
  | 'chakram'
  | 'bandukchi'
  | 'sawar'
  | 'lancer'
  | 'horse_archer'
  | 'war_elephant'
  | 'ram'
  | 'manjaniq'
  | 'baan_cart'
  | 'cannon'
  | 'velaikkarar'
  | 'marwari_lancer'
  | 'iqta_horseman'
  | 'nayaka_elephant'
  | 'zamburak'
  | 'mavala'
  | 'lenka';

export type BuildingTypeId =
  | 'rajadhani'
  | 'grama'
  | 'dhanagar'
  | 'farm'
  | 'baoli'
  | 'karkhana'
  | 'bandar'
  | 'sainik_shala'
  | 'dhanush_shala'
  | 'ashvashala'
  | 'pilkhana'
  | 'topkhana'
  | 'lohakara'
  | 'bazaar'
  | 'mandir'
  | 'burj'
  | 'castle'
  | 'wonder'
  | 'wall'
  | 'gate';

export type TechId =
  | 'wootz_steel_1'
  | 'wootz_steel_2'
  | 'lamellar_armor_1'
  | 'lamellar_armor_2'
  | 'composite_bowcraft'
  | 'stirrup_barding'
  | 'eri_hydraulics'
  | 'ayyavole_guilds'
  | 'shilpa_masonry'
  | 'shoora_medicine'
  | 'dharma_devotion'
  | 'saltpeter_corning'
  | 'araba_doctrine';

export type ArmorClass =
  | 'unarmored'
  | 'infantry'
  | 'heavy_infantry'
  | 'archer'
  | 'cavalry'
  | 'elephant'
  | 'siege'
  | 'gunpowder'
  | 'ship'
  | 'building';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TileData {
  terrain: TerrainType;
  elevation: number; // 0 = water, 1 = flat, 2 = hill/plateau, 3 = high ridge/mountain
  passable: boolean;
  buildable: boolean;
}

export interface MapGrid {
  width: number;
  height: number;
  tiles: TileData[]; // length = width * height, indexed y * width + x
  preset: MapPresetId;
  seed: number;
}

export interface ResourceNode {
  id: number;
  kind: ResourceNodeKind;
  resourceType: ResourceType;
  x: number;
  y: number;
  amount: number;
  maxAmount: number;
  carriedByUnitId?: number; // for relics
  felled?: boolean; // felled timber log on ground after 3 axe blows
  chopHits?: number; // standing-tree axe hits accumulated before felling (3 hits to fell)
  fellTime?: number; // sim time when the tree began falling over (for smooth 3D timber fall)
  fallAngle?: number; // direction tree fell (radians)
  lastHitTime?: number; // sim time of last chop/mine hit for shudder & sparks
  sourceAnimal?: 'sheep' | 'deer'; // for harvested carcasses
}

export interface UnitOrder {
  type:
    | 'idle'
    | 'move'
    | 'attack_move'
    | 'patrol'
    | 'attack_unit'
    | 'attack_building'
    | 'gather'
    | 'herd_slaughter'
    | 'build'
    | 'repair'
    | 'trade'
    | 'heal'
    | 'convert'
    | 'hold'
    | 'pickup_relic'
    | 'garrison';
  targetX?: number;
  targetY?: number;
  targetId?: number;
  secondaryBuildingId?: number; // trade route home/target or farm building
  dropoffBuildingId?: number; // explicit drop-off building from right-click
  patrolFromX?: number;
  patrolFromY?: number;
  patrolToX?: number;
  patrolToY?: number;
  patrolLeg?: 0 | 1;
  formation?: FormationType;
}

export interface UnitState {
  id: number;
  type: UnitTypeId;
  gender?: 'male' | 'female';
  ownerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number; // radians
  hp: number;
  maxHp: number;
  order: UnitOrder;
  path: Vec2[];
  attackCooldown: number;
  abilityActiveUntil: number; // sim time in seconds
  abilityCooldownUntil: number;
  carryType?: ResourceType;
  carryAmount: number;
  carryingRelicId?: number;
  returningToDropoff?: boolean;
  lastGatherResource?: ResourceType;
  chargeReady?: boolean;
  isHero?: boolean;
  heroName?: string;
  animState?: 'idle' | 'move' | 'attack' | 'gather' | 'build' | 'heal';
  lastAttackTime?: number;
  lastAttackX?: number;
  lastAttackY?: number;
  lastHitTime?: number;
  gatherKind?: ResourceNodeKind | 'farm';
  garrisonedInBuildingId?: number;
  savedOrderBeforeBell?: UnitOrder;
  fleeUntil?: number;
  convertTargetId?: number;
  convertProgress?: number;
  formation?: FormationType;
}

export interface ProductionItem {
  kind: 'unit' | 'tech' | 'era';
  id: string; // UnitTypeId | TechId | 'era_2' | 'era_3' | 'era_4'
  progress: number;
  duration: number;
  cost: ResourceStock;
}

export interface GarrisonedUnitPreview {
  id: number;
  type: UnitTypeId;
  gender?: 'male' | 'female';
  hp: number;
  maxHp: number;
  heroName?: string;
}

export interface BuildingState {
  id: number;
  type: BuildingTypeId;
  ownerId: number;
  tileX: number; // top-left tile
  tileY: number;
  size: number; // footprint in tiles (1, 2, or 3)
  hp: number;
  maxHp: number;
  built: boolean;
  buildProgress: number; // 0..1
  queue: ProductionItem[];
  rallyX: number;
  rallyY: number;
  attackCooldown: number;
  farmFoodLeft?: number;
  garrisonedRelics: number;
  garrisonedCount: number;
  garrisonedUnitIds?: number[];
  garrisonedPreview?: GarrisonedUnitPreview[];
  townBellActive?: boolean;
  isKeyObjective?: boolean;
  lastHitTime?: number;
  gateOpen?: boolean;
  dockWaterDir?: number; // radian angle from shore out into deep water for Bandar Docks
}

export interface ProjectileState {
  id: number;
  ownerId: number;
  kind:
    | 'arrow'
    | 'javelin'
    | 'chakram'
    | 'bullet'
    | 'stone'
    | 'baan_rocket'
    | 'cannonball'
    | 'fire_stream';
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetEntityId?: number;
  targetIsBuilding?: boolean;
  progress: number; // 0..1
  duration: number;
  damage: number;
  splashRadius: number;
  bonusVs: Partial<Record<ArmorClass, number>>;
  sourceUnitId?: number;
  lootsChauth?: boolean;
}

export interface VisualEffect {
  id: number;
  kind:
    | 'explosion'
    | 'baan_fire'
    | 'chakravyuha'
    | 'tulughma'
    | 'stampede'
    | 'ganimi_kava'
    | 'heal'
    | 'chauth_gold'
    | 'era_up'
    | 'ping'
    | 'slash'
    | 'resource_dropoff'
    | 'muzzle_flash'
    | 'trample_wave'
    | 'unit_death'
    | 'wood_chips'
    | 'mine_sparks'
    | 'tree_fall'
    | 'sheep_convert'
    | 'water_splash'
    | 'build_dust'
    | 'crater'
    | 'blood_splat'
    | 'convert_beam';
  x: number;
  y: number;
  radius: number;
  createdAt: number;
  duration: number;
  color: string;
  label?: string;
  ownerId?: number;
}

export interface PlayerStats {
  resourcesGathered: ResourceStock;
  unitsTrained: number;
  unitsKilled: number;
  unitsLost: number;
  buildingsBuilt: number;
  buildingsRazed: number;
  chauthLooted: number;
  tradeGoldEarned: number;
  peakPop: number;
  eraReached: EraNumber;
}

export interface TimelineSample {
  timeSec: number;
  players: Record<
    number,
    {
      ecoScore: number;
      armyScore: number;
      totalScore: number;
      pop: number;
      resourcesTotal: number;
    }
  >;
}

export interface PlayerState {
  id: number;
  name: string;
  civ: CivId;
  team: number;
  color: string;
  isAI: boolean;
  aiDifficulty?: AIDifficulty;
  connected: boolean;
  aiTakeover: boolean;
  era: EraNumber;
  resources: ResourceStock;
  pop: number;
  popCap: number;
  techs: TechId[];
  autoReseedFarms: boolean;
  defeated: boolean;
  abilityCooldowns: Record<AbilityId, number>; // sim time until ready
  marketPrices: { food: number; wood: number; stone: number }; // gold per 100
  stats: PlayerStats;
}

export interface GameEvent {
  id: number;
  tick: number;
  playerId?: number; // undefined = global
  team?: number;
  kind:
    | 'under_attack'
    | 'era_advance'
    | 'ability'
    | 'unit_trained'
    | 'building_complete'
    | 'relic_captured'
    | 'chauth_loot'
    | 'player_defeated'
    | 'victory'
    | 'chat'
    | 'scenario_note'
    | 'sfx';
  sfx?:
    | 'conch'
    | 'tabla'
    | 'bell'
    | 'nagara'
    | 'sword'
    | 'bow'
    | 'elephant'
    | 'rocket'
    | 'cannon'
    | 'coin'
    | 'build'
    | 'click'
    | 'tree_fall'
    | 'sheep'
    | 'splash'
    | 'dock_bell'
    | 'fire'
    | 'chop'
    | 'mine'
    | 'denied';
  message?: string;
  x?: number;
  y?: number;
}

export type GameCommand =
  | { type: 'move'; unitIds: number[]; x: number; y: number; attackMove?: boolean; formation?: FormationType }
  | { type: 'patrol'; unitIds: number[]; x: number; y: number; formation?: FormationType }
  | { type: 'set_formation'; unitIds: number[]; formation: FormationType }
  | { type: 'attack'; unitIds: number[]; targetId: number; isBuilding: boolean }
  | { type: 'gather'; unitIds: number[]; resourceId?: number; farmBuildingId?: number; animalUnitId?: number }
  | { type: 'build'; unitIds: number[]; buildingType: BuildingTypeId; tileX: number; tileY: number }
  | {
      type: 'build_wall_line';
      unitIds: number[];
      buildingType: 'wall' | 'gate';
      tiles: Array<{ tileX: number; tileY: number }>;
    }
  | { type: 'repair'; unitIds: number[]; buildingId: number }
  | { type: 'stop'; unitIds: number[]; hold?: boolean }
  | { type: 'train'; buildingId: number; unitType: UnitTypeId }
  | { type: 'research'; buildingId: number; techId: TechId }
  | { type: 'advance_era'; buildingId: number }
  | { type: 'cancel_queue'; buildingId: number; index: number }
  | { type: 'set_rally'; buildingId: number; x: number; y: number }
  | { type: 'use_ability'; unitIds: number[]; abilityId: AbilityId }
  | { type: 'market_trade'; action: 'buy' | 'sell'; resource: 'food' | 'wood' | 'stone' }
  | { type: 'toggle_auto_reseed'; enabled: boolean }
  | { type: 'delete_entity'; entityId: number; isBuilding: boolean }
  | { type: 'pickup_relic'; unitIds: number[]; relicId: number }
  | { type: 'trade_route'; unitIds: number[]; targetBuildingId: number }
  | { type: 'garrison'; unitIds: number[]; buildingId: number }
  | { type: 'ungarrison'; buildingId: number }
  | { type: 'ungarrison_unit'; buildingId: number; unitId: number }
  | { type: 'dropoff'; unitIds: number[]; buildingId: number }
  | { type: 'ring_town_bell'; buildingId: number; active?: boolean }
  | { type: 'resign' };

export interface MatchConfig {
  mode: 'skirmish' | 'scenario';
  mapPreset: MapPresetId;
  scenarioId?: ScenarioId;
  pace: GamePace;
  seed: number;
  mapSize: 'small' | 'medium' | 'large';
  allowAiTakeover: boolean;
  players: Array<{
    id: number;
    name: string;
    civ: CivId;
    team: number;
    color: string;
    isAI: boolean;
    aiDifficulty?: AIDifficulty;
  }>;
}

export interface FogSnapshot {
  width: number;
  height: number;
  /** Monotonic fog revision so renderers skip redundant GPU texture rebuilds */
  version?: number;
  // 0 = unexplored, 1 = explored, 2 = visible
  cells: Uint8Array | number[];
}

export interface WonderCountdownInfo {
  playerId: number;
  playerName: string;
  team: number;
  buildingId: number;
  civ: CivId;
  wonderName: string;
  secondsLeft: number;
  totalSeconds: number;
}

export interface GameSnapshot {
  tick: number;
  timeSec: number;
  pace: GamePace;
  scenarioId?: ScenarioId;
  scenarioObjective?: string;
  winnerTeam: number | null;
  victoryReason?: string;
  wonderCountdown?: WonderCountdownInfo | null;
  campaignTitle?: string;
  campaignQuests?: CampaignQuestState[];
  campaignDispatch?: CampaignDispatch | null;
  players: PlayerState[];
  units: UnitState[];
  buildings: BuildingState[];
  resources: ResourceNode[];
  projectiles: ProjectileState[];
  effects: VisualEffect[];
  events: GameEvent[];
  timeline: TimelineSample[];
  fog?: FogSnapshot; // per-viewer fog of war
}
