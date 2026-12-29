import { BUILDINGS } from '../data/buildings.js';
import {
  CIVILIZATIONS,
  isBuildingAvailableForCiv,
  isTechAvailableForCiv,
  isUnitAvailableForCiv,
} from '../data/civilizations.js';
import { ERAS } from '../data/eras.js';
import { SCENARIOS } from '../data/scenarios.js';
import { TECHS } from '../data/techs.js';
import { ABILITIES, UNITS } from '../data/units.js';
import { generateMap } from '../map/generator.js';
import { SeededRNG } from '../rng.js';
import type {
  AbilityId,
  ArmorClass,
  BuildingState,
  BuildingTypeId,
  CampaignDispatch,
  CampaignQuestState,
  EraNumber,
  FormationType,
  GameCommand,
  GameEvent,
  GamePace,
  GameSnapshot,
  MapGrid,
  MatchConfig,
  PlayerState,
  ProjectileState,
  ResourceNode,
  ResourceStock,
  ResourceType,
  ScenarioId,
  TechId,
  TimelineSample,
  UnitState,
  UnitTypeId,
  Vec2,
  VisualEffect,
  WonderCountdownInfo,
} from '../types.js';
import { FogOfWar } from './fogOfWar.js';
import { NavigationGrid, SpatialHash, UnitSpatialGrid, type FlowField } from './pathfinding.js';

export const SIM_TICK_HZ = 20;
export const SIM_DT = 1 / SIM_TICK_HZ;
const MAX_POP_CAP = 250;

const TECH_BIT: Record<TechId, number> = {
  wootz_steel_1: 1 << 0,
  wootz_steel_2: 1 << 1,
  lamellar_armor_1: 1 << 2,
  lamellar_armor_2: 1 << 3,
  composite_bowcraft: 1 << 4,
  stirrup_barding: 1 << 5,
  eri_hydraulics: 1 << 6,
  ayyavole_guilds: 1 << 7,
  shilpa_masonry: 1 << 8,
  shoora_medicine: 1 << 9,
  dharma_devotion: 1 << 10,
  saltpeter_corning: 1 << 11,
  araba_doctrine: 1 << 12,
};

// Precomputed static SoA spatial-grid flags per unit type (eliminates 7 branches per unit per tick!)
const UNIT_BASE_FLAGS: Record<UnitTypeId, number> = {} as Record<UnitTypeId, number>;
for (const uType of Object.keys(UNITS) as UnitTypeId[]) {
  const def = UNITS[uType];
  UNIT_BASE_FLAGS[uType] =
    (def.isHerdable || def.isHuntable ? 1 : 0) |
    (def.auraMorale ? 2 : 0) |
    (def.branch === 'yantra' ? 4 : 0) |
    (def.domain === 'water' ? 8 : 0) |
    (uType === 'villager' ? 16 : 0) |
    (def.isHerdable ? 32 : 0);
}

interface UnitNavMeta {
  pathGoalX: number;
  pathGoalY: number;
  navVersion: number;
  flowGoalX?: number;
  flowGoalY?: number;
  flowFieldRef?: FlowField;
  groupId?: number;
  smoothVx: number;
  smoothVy: number;
  lastCheckX: number;
  lastCheckY: number;
  stuckTicks: number;
  detourSide: number;
  lastRepathTick: number;
  chaseTargetId?: number;
  chaseScanTick?: number;
  directClearTick?: number;
  directClearGoalX?: number;
  directClearGoalY?: number;
  directClearNavVer?: number;
  lastOrcaX?: number;
  lastOrcaY?: number;
  lastOrcaAllies?: number;
  lastOrcaTick?: number;
  lastWallX?: number;
  lastWallY?: number;
}

interface ArmyGroupMeta {
  id: number;
  destX: number;
  destY: number;
  cx: number;
  cy: number;
  dirX: number;
  dirY: number;
  minSpeed: number;
  activeCount: number;
}

export class GameSimulation {
  readonly map: MapGrid;
  readonly nav: NavigationGrid;
  readonly fog: FogOfWar;
  readonly rng: SeededRNG;
  readonly pace: GamePace;
  readonly scenarioId?: ScenarioId;
  readonly scenarioObjective?: string;

  tick = 0;
  timeSec = 0;
  winnerTeam: number | null = null;
  victoryReason?: string;
  wonderCountdown: WonderCountdownInfo | null = null;
  campaignQuests: CampaignQuestState[] = [];
  campaignDispatch: CampaignDispatch | null = null;

  players = new Map<number, PlayerState>();
  units = new Map<number, UnitState>();
  buildings = new Map<number, BuildingState>();
  resources = new Map<number, ResourceNode>();
  projectiles: ProjectileState[] = [];
  effects: VisualEffect[] = [];
  timeline: TimelineSample[] = [];

  private nextEntityId = 1;
  private nextEventId = 1;
  private nextDispatchId = 1;
  private nextGroupId = 1;
  private campaignProtagonistId = 1;
  private firedTimedEvents = new Set<string>();
  private pendingEvents: GameEvent[] = [];
  private unitHash = new UnitSpatialGrid(8);
  private solidResourceHash = new SpatialHash<ResourceNode>(4);
  private buildingHash = new SpatialHash<{ id: number; x: number; y: number; b: BuildingState }>(6);
  private scratchUnits: UnitState[] = [];
  private scratchUnits2: UnitState[] = [];
  private scratchRes: ResourceNode[] = [];
  private scratchBlds: Array<{ id: number; x: number; y: number; b: BuildingState }> = [];
  private playerTeamArr = new Int16Array(64);
  private playerTechMask = new Int32Array(64);
  private playerTechLen = new Int16Array(64);
  private playerById: Array<PlayerState | undefined> = new Array(64);
  private playerTeamMap = new Map<number, number>();
  private playersList: PlayerState[] = [];
  private activeUnitsBuf: UnitState[] = [];
  private activeDefsBuf: Array<(typeof UNITS)[UnitTypeId]> = [];
  private activeBuildingsBuf: BuildingState[] = [];
  private unitsDense: UnitState[] = [];
  private buildingsDense: BuildingState[] = [];
  private tmpFlowDir: Vec2 = { x: 0, y: 0 };
  private tmpWallRep: Vec2 = { x: 0, y: 0 };
  private tmpSepPush: Vec2 = { x: 0, y: 0 };
  private tmpOrcaSteer: Vec2 = { x: 0, y: 0 };
  private tmpFlank: { x: number; y: number; id?: number } = { x: 0, y: 0 };
  private resourceVersion = 1;
  private cachedExploredRes = new Map<number, { fogVer: number; resVer: number; resMapSize: number; list: ResourceNode[] }>();
  private cachedTeamUnitsTick = -1;
  private cachedTeamUnits = new Map<number, { fogVer: number; unitMapSize: number; list: UnitState[] }>();
  private repathsThisTick = 0;
  private sepForceUntilTick = 4;
  private unitNav = new Map<number, UnitNavMeta>();
  private unitNavArr: Array<UnitNavMeta | undefined> = [];
  private armyGroups = new Map<number, ArmyGroupMeta>();
  private navDirty = false;
  private lastAttackAlertByPlayer = new Map<number, number>();
  private lastRallyTickByPlayer = new Int32Array(64);
  private lastTimelineSec = -15;

  constructor(config: MatchConfig) {
    this.pace = config.pace;
    this.rng = new SeededRNG(config.seed);
    this.scenarioId = config.mode === 'scenario' ? config.scenarioId : undefined;

    const scenario = this.scenarioId ? SCENARIOS[this.scenarioId] : undefined;
    this.scenarioObjective = scenario?.objectiveSummary;

    const mapPreset = scenario ? scenario.mapPreset : config.mapPreset;
    const mapSize = scenario ? scenario.mapSize : config.mapSize;
    const mapSeed = scenario ? scenario.seed : config.seed;
    const customAnchors = scenario
      ? scenario.sides.map((s) => ({ x: s.anchorX, y: s.anchorY }))
      : undefined;

    const generated = generateMap(
      mapPreset,
      mapSize,
      mapSeed,
      config.players.length,
      customAnchors,
    );
    this.map = generated.grid;
    this.nav = new NavigationGrid(this.map);

    const teams = Array.from(new Set(config.players.map((p) => p.team)));
    this.fog = new FogOfWar(this.map.width, this.map.height, teams);

    for (const r of generated.resources) {
      this.resources.set(r.id, r);
      if (r.id >= this.nextEntityId) this.nextEntityId = r.id + 1;
    }
    // Bake initial natural obstacles (standing trees, bushes, ore veins) before spawning starting units/fauna
    this.nav.rebuild([], new Map(), this.resources.values());

    const startRes: ResourceStock =
      config.pace === 'blitz'
        ? { food: 450, wood: 450, gold: 250, stone: 180 }
        : { food: 250, wood: 250, gold: 120, stone: 100 };

    config.players.forEach((pCfg, idx) => {
      const scSide = scenario?.sides[idx % (scenario?.sides.length || 1)];
      const civ = scSide ? scSide.civ : pCfg.civ;
      const startEra: EraNumber = scSide ? scSide.startEra : 1;
      const res: ResourceStock = scSide ? { ...scSide.startResources } : { ...startRes };
      if (config.pace === 'blitz' && scSide) {
        res.food += 180;
        res.wood += 180;
        res.gold += 140;
      }

      const player: PlayerState = {
        id: pCfg.id,
        name: pCfg.name,
        civ,
        team: scSide ? scSide.team : pCfg.team,
        color: pCfg.color || scSide?.color || '#e07a16',
        isAI: pCfg.isAI,
        aiDifficulty: pCfg.aiDifficulty ?? 'medium',
        connected: !pCfg.isAI,
        aiTakeover: false,
        era: startEra,
        resources: res,
        pop: 0,
        popCap: 0,
        techs: [],
        autoReseedFarms: true,
        defeated: false,
        abilityCooldowns: {
          chakravyuha: 0,
          tulughma: 0,
          stampede: 0,
          baan_salvo: 0,
          ganimi_kava: 0,
        },
        marketPrices: { food: 100, wood: 100, stone: 130 },
        stats: {
          resourcesGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
          unitsTrained: 0,
          unitsKilled: 0,
          unitsLost: 0,
          buildingsBuilt: 0,
          buildingsRazed: 0,
          chauthLooted: 0,
          tradeGoldEarned: 0,
          peakPop: 0,
          eraReached: startEra,
        },
      };
      this.players.set(player.id, player);
      if (player.id >= 0 && player.id < this.playerTeamArr.length) {
        this.playerTeamArr[player.id] = player.team;
        this.playerById[player.id] = player;
      }
      this.playerTeamMap.set(player.id, player.team);
      this.playersList.push(player);

      const spawn = generated.spawns[idx % generated.spawns.length];
      if (scSide) {
        this.spawnScenarioSide(player, spawn.x, spawn.y, scSide);
      } else {
        this.spawnStandardStart(player, spawn.x, spawn.y);
      }
    });

    // Spawn living herdable Goshala Sheep flocks & wild Chital Deer herds!
    for (const f of generated.fauna) {
      const ownerId =
        f.kind === 'sheep' && f.nearSpawnIdx !== undefined
          ? (config.players[f.nearSpawnIdx]?.id ?? 0)
          : 0;
      this.createUnit(ownerId, f.kind, f.x, f.y);
    }

    // Initialize Campaign Quest Tracker & Extra Campaign Relics
    this.campaignProtagonistId =
      config.players.find((p) => !p.isAI)?.id ?? config.players[0]?.id ?? 1;
    if (scenario?.quests && scenario.quests.length > 0) {
      this.campaignQuests = scenario.quests.map((q) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        hint: q.hint,
        optional: q.optional,
        completed: false,
        current: 0,
        target: q.target,
        unitLabel: q.unitLabel,
      }));
    }
    if (scenario?.extraRelics && scenario.extraRelics > 0) {
      this.spawnExtraCampaignRelics(scenario.extraRelics);
    }
    // Display opening campaign chronicle dispatch right away on mission launch!
    const openingEv = scenario?.timedEvents?.find((ev) => ev.atSec <= 1);
    if (openingEv) {
      this.firedTimedEvents.add(openingEv.id);
      this.campaignDispatch = {
        id: this.nextDispatchId++,
        ...openingEv.dispatch,
        createdAt: 0,
      };
    }

    this.rebuildNav();
    this.recomputePopulations();
    this.fog.update(
      Array.from(this.units.values()),
      Array.from(this.buildings.values()),
      this.getPlayerTeamMap(),
    );
    this.recordTimelineSample();

    this.pushEvent({
      kind: 'scenario_note',
      sfx: 'conch',
      message: scenario
        ? `${scenario.title} (${scenario.year}): ${scenario.objectiveSummary}`
        : 'The conch sounds! Build your Samrajya and command the Chaturanga.',
    });
  }

  get paceMult(): number {
    return this.pace === 'blitz' ? 1.75 : 1.0;
  }

  private getPlayerTeamMap(): Map<number, number> {
    return this.playerTeamMap;
  }

  private spawnStandardStart(player: PlayerState, cx: number, cy: number): void {
    this.createBuilding(player.id, 'rajadhani', cx - 1, cy - 1, true, true);
    this.createBuilding(player.id, 'grama', cx - 5, cy - 2, true);
    const vilCount = this.pace === 'blitz' ? 6 : 4;
    for (let i = 0; i < vilCount; i++) {
      const ang = (i / vilCount) * Math.PI * 2;
      this.createUnit(player.id, 'villager', cx + 0.5 + Math.cos(ang) * 2.8, cy + 0.5 + Math.sin(ang) * 2.8);
    }
    const scoutCount = this.pace === 'blitz' ? 2 : 1;
    for (let i = 0; i < scoutCount; i++) {
      this.createUnit(player.id, 'sawar', cx + 3.5 + i * 1.1, cy + 2.5);
    }
  }

  private spawnScenarioSide(
    player: PlayerState,
    cx: number,
    cy: number,
    side: (typeof SCENARIOS)[ScenarioId]['sides'][number],
  ): void {
    let spawnedDock: BuildingState | null = null;
    for (const bSpec of side.buildings) {
      const def = BUILDINGS[bSpec.type];
      let tx = Math.max(
        2,
        Math.min(this.map.width - def.size - 2, Math.round(cx + bSpec.offsetX)),
      );
      let ty = Math.max(
        2,
        Math.min(this.map.height - def.size - 2, Math.round(cy + bSpec.offsetY)),
      );
      // Snap coastal Bandar Docks to shoreline, and snap land buildings cleanly onto dry buildable ground!
      if (def.isDock) {
        let bestD = Infinity;
        let bestPos: { x: number; y: number } | null = null;
        for (let r = 0; r <= 12 && !bestPos; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const nx = tx + dx;
              const ny = ty + dy;
              if (!this.canPlaceBuilding(player.id, 'bandar', nx, ny)) continue;
              const d = dx * dx + dy * dy;
              if (d < bestD) {
                bestD = d;
                bestPos = { x: nx, y: ny };
              }
            }
          }
        }
        if (bestPos) {
          tx = bestPos.x;
          ty = bestPos.y;
        }
      } else {
        const footprintDry = (bx: number, by: number): boolean => {
          for (let dy = 0; dy < def.size; dy++) {
            for (let dx = 0; dx < def.size; dx++) {
              const t = this.map.tiles[(by + dy) * this.map.width + (bx + dx)];
              if (!t || !t.buildable) return false;
            }
          }
          return true;
        };
        if (!footprintDry(tx, ty)) {
          let found: { x: number; y: number } | null = null;
          for (let r = 1; r <= 8 && !found; r++) {
            for (let dy = -r; dy <= r && !found; dy++) {
              for (let dx = -r; dx <= r && !found; dx++) {
                const nx = tx + dx;
                const ny = ty + dy;
                if (nx < 2 || ny < 2 || nx + def.size >= this.map.width - 2 || ny + def.size >= this.map.height - 2) continue;
                if (footprintDry(nx, ny)) found = { x: nx, y: ny };
              }
            }
          }
          if (found) {
            tx = found.x;
            ty = found.y;
          }
        }
      }
      // Clear any resource nodes blocking scenario buildings
      this.clearResourcesInBox(tx - 0.5, ty - 0.5, def.size + 1, def.size + 1);
      const b = this.createBuilding(player.id, bSpec.type, tx, ty, true, bSpec.isKeyObjective);
      if (def.isDock) spawnedDock = b;
    }
    for (const uSpec of side.units) {
      const uDef = UNITS[uSpec.type];
      if (uDef.domain !== 'water') {
        const scx = Math.max(2, Math.min(this.map.width - 3, cx + uSpec.offsetX));
        const scy = Math.max(2, Math.min(this.map.height - 3, cy + uSpec.offsetY));
        this.clearResourcesInBox(scx - 1.8, scy - 1.8, 3.6, 3.6);
      }
      for (let i = 0; i < uSpec.count; i++) {
        const angle = (i / Math.max(1, uSpec.count)) * Math.PI * 2;
        const spread = uSpec.count > 1 ? 0.8 + (i % 3) * 0.55 : 0;
        let ux = Math.max(
          2,
          Math.min(this.map.width - 3, cx + uSpec.offsetX + Math.cos(angle) * spread),
        );
        let uy = Math.max(
          2,
          Math.min(this.map.height - 3, cy + uSpec.offsetY + Math.sin(angle) * spread),
        );
        if (uDef.domain === 'water' && spawnedDock) {
          const wPos = this.nav.findDockWaterSpawn(spawnedDock.tileX, spawnedDock.tileY, spawnedDock.size);
          ux = wPos.x + Math.cos(angle) * (1.2 + i * 0.6);
          uy = wPos.y + Math.sin(angle) * (1.2 + i * 0.6);
        }
        const unit = this.createUnit(player.id, uSpec.type, ux, uy);
        if (uSpec.type === 'fishing_boat') {
          const fish = this.findNearestResourceByKind(unit.x, unit.y, 26, 'fish_shoal');
          if (fish) {
            unit.order = { type: 'gather', targetId: fish.id };
            unit.lastGatherResource = 'food';
          }
        }
        if (uSpec.heroName && i === 0) {
          unit.isHero = true;
          unit.heroName = uSpec.heroName;
          unit.maxHp = Math.round(unit.maxHp * 1.65);
          unit.hp = unit.maxHp;
        }
      }
    }
  }

  private clearResourcesInBox(x: number, y: number, w: number, h: number): void {
    let removed = false;
    for (const [id, r] of this.resources) {
      if (r.kind === 'relic') continue;
      if (r.x >= x && r.x <= x + w && r.y >= y && r.y <= y + h) {
        this.resources.delete(id);
        removed = true;
      }
    }
    if (removed) {
      this.navDirty = true;
      this.resourceVersion++;
    }
  }

  private pushEvent(partial: Omit<GameEvent, 'id' | 'tick'>): void {
    this.pendingEvents.push({
      id: this.nextEventId++,
      tick: this.tick,
      ...partial,
    });
  }

  private addEffect(partial: Omit<VisualEffect, 'id' | 'createdAt'>): void {
    const fxs = this.effects;
    // O(1) bounded battle VFX cap in 1,000-2,000 unit mega-wars so sim, network & 3D stay buttery smooth!
    const k = partial.kind;
    if (fxs.length >= 140) {
      if (
        k !== 'era_up' &&
        k !== 'ping' &&
        k !== 'sheep_convert' &&
        k !== 'explosion' &&
        k !== 'baan_fire' &&
        k !== 'unit_death'
      ) {
        return;
      }
      if (fxs.length >= 180) {
        // Evict oldest non-critical slot in O(1) via swap-pop (or head overwrite) when extreme carnage hits 180!
        if (k === 'unit_death') {
          for (let i = 0; i < 32 && i < fxs.length; i++) {
            if (fxs[i].kind === 'unit_death') {
              fxs[i] = { id: this.nextEventId++, createdAt: this.timeSec, ...partial };
              return;
            }
          }
          return;
        }
      }
    }
    fxs.push({
      id: this.nextEventId++,
      createdAt: this.timeSec,
      ...partial,
    });
  }

  getUnitMaxHp(player: PlayerState, type: UnitTypeId): number {
    const def = UNITS[type];
    const civ = CIVILIZATIONS[player.civ];
    let hp = def.hp;
    if (def.branch === 'gajabala') {
      hp *= civ.bonuses.elephantBonus;
    }
    if (def.branch === 'nauka' && player.civ === 'chola') {
      hp *= 1.2; // Chola Maritime Thalassocracy naval supremacy
    }
    if (type === 'cannon' || type === 'baan_cart') {
      hp *= civ.bonuses.topkhanaBonus;
    }
    if (
      player.techs.includes('stirrup_barding') &&
      (def.branch === 'ashvarohi' || def.branch === 'gajabala')
    ) {
      hp *= 1.2;
    }
    if (player.techs.includes('shoora_medicine') && def.branch === 'padati') {
      hp *= 1.1;
    }
    if (player.techs.includes('dharma_devotion') && type === 'healer') {
      hp += 20;
    }
    if (
      player.techs.includes('araba_doctrine') &&
      (def.branch === 'yantra' || def.isGunpowder)
    ) {
      hp *= 1.2;
    }
    return Math.round(hp);
  }

  getBuildingMaxHp(player: PlayerState, type: BuildingTypeId): number {
    const def = BUILDINGS[type];
    const civ = CIVILIZATIONS[player.civ];
    let hp = def.hp;
    if (def.isFortification) {
      hp *= civ.bonuses.fortificationHpMult;
    }
    if (player.techs.includes('shilpa_masonry')) {
      hp *= 1.25;
    }
    return Math.round(hp);
  }

  getBuildingCost(player: PlayerState, type: BuildingTypeId): ResourceStock {
    const def = BUILDINGS[type];
    const civ = CIVILIZATIONS[player.civ];
    const cost: ResourceStock = { ...def.cost };
    let mult = 1;
    if (type === 'baoli') mult *= 1 - civ.bonuses.eriCostDiscount;
    if (type === 'bandar') mult *= 1 - civ.bonuses.dockDiscount;
    if (def.isFortification) mult *= 1 - civ.bonuses.fortificationDiscount;
    cost.food = Math.round(cost.food * mult);
    cost.wood = Math.round(cost.wood * mult);
    cost.gold = Math.round(cost.gold * mult);
    cost.stone = Math.round(cost.stone * mult);
    return cost;
  }

  getUnitCost(player: PlayerState, type: UnitTypeId): ResourceStock {
    const def = UNITS[type];
    const civ = CIVILIZATIONS[player.civ];
    const mult = civ.bonuses.unitCostMultiplier;
    return {
      food: Math.round(def.cost.food * mult),
      wood: Math.round(def.cost.wood * mult),
      gold: Math.round(def.cost.gold * mult),
      stone: Math.round(def.cost.stone * mult),
    };
  }

  getTechCost(player: PlayerState, techId: TechId): ResourceStock {
    const def = TECHS[techId];
    const civ = CIVILIZATIONS[player.civ];
    const mult = def.isKarkhanaTech ? 1 - civ.bonuses.karkhanaTechDiscount : 1;
    return {
      food: Math.round(def.cost.food * mult),
      wood: Math.round(def.cost.wood * mult),
      gold: Math.round(def.cost.gold * mult),
      stone: Math.round(def.cost.stone * mult),
    };
  }

  canAfford(player: PlayerState, cost: ResourceStock): boolean {
    return (
      player.resources.food >= cost.food &&
      player.resources.wood >= cost.wood &&
      player.resources.gold >= cost.gold &&
      player.resources.stone >= cost.stone
    );
  }

  spend(player: PlayerState, cost: ResourceStock): boolean {
    if (!this.canAfford(player, cost)) return false;
    player.resources.food -= cost.food;
    player.resources.wood -= cost.wood;
    player.resources.gold -= cost.gold;
    player.resources.stone -= cost.stone;
    return true;
  }

  refund(player: PlayerState, cost: ResourceStock): void {
    player.resources.food += cost.food;
    player.resources.wood += cost.wood;
    player.resources.gold += cost.gold;
    player.resources.stone += cost.stone;
  }

  createUnit(ownerId: number, type: UnitTypeId, x: number, y: number): UnitState {
    const player = this.players.get(ownerId);
    const def = UNITS[type];
    const maxHp = player ? this.getUnitMaxHp(player, type) : def.hp;
    const team = player?.team ?? 0;
    const domain = def.domain ?? 'land';
    const safe = this.nav.findNearestWalkable(x, y, team, 5, false, domain);
    const id = this.nextEntityId++;
    const unit: UnitState = {
      id,
      type,
      gender: type === 'villager' ? (id % 2 === 0 ? 'female' : 'male') : undefined,
      ownerId,
      x: Math.max(0.5, Math.min(this.map.width - 0.5, safe.x + 0.5)),
      y: Math.max(0.5, Math.min(this.map.height - 0.5, safe.y + 0.5)),
      vx: 0,
      vy: 0,
      facing: 0,
      hp: maxHp,
      maxHp,
      order: { type: 'idle' },
      path: [],
      attackCooldown: 0,
      abilityActiveUntil: 0,
      abilityCooldownUntil: 0,
      carryAmount: 0,
      chargeReady: type === 'marwari_lancer' || type === 'lancer',
    };
    this.units.set(unit.id, unit);
    this.unitsDense.push(unit);
    this.activeUnitsBuf.push(unit);
    this.sepForceUntilTick = this.tick + 3;
    return unit;
  }

  createBuilding(
    ownerId: number,
    type: BuildingTypeId,
    tileX: number,
    tileY: number,
    built: boolean,
    isKeyObjective = false,
  ): BuildingState {
    const player = this.players.get(ownerId)!;
    const def = BUILDINGS[type];
    const maxHp = this.getBuildingMaxHp(player, type);
    const dockDir = def.isDock ? this.nav.computeDockWaterDir(tileX, tileY, def.size) : undefined;
    const waterRally = def.isDock ? this.nav.findDockWaterSpawn(tileX, tileY, def.size) : null;
    const b: BuildingState = {
      id: this.nextEntityId++,
      type,
      ownerId,
      tileX,
      tileY,
      size: def.size,
      hp: built ? maxHp : Math.max(25, Math.round(maxHp * 0.15)),
      maxHp,
      built,
      buildProgress: built ? 1 : 0,
      queue: [],
      rallyX: waterRally ? waterRally.x : Math.min(this.map.width - 2, tileX + def.size + 1.2),
      rallyY: waterRally ? waterRally.y : Math.min(this.map.height - 2, tileY + def.size + 1.2),
      attackCooldown: 0,
      farmFoodLeft: def.isFarm ? def.farmFoodAmount : undefined,
      garrisonedRelics: 0,
      garrisonedCount: 0,
      garrisonedUnitIds: [],
      townBellActive: false,
      isKeyObjective,
      dockWaterDir: dockDir,
    };
    this.buildings.set(b.id, b);
    this.buildingsDense.push(b);
    this.activeBuildingsBuf.push(b);
    this.buildingHash.insert({ id: b.id, x: b.tileX + b.size * 0.5, y: b.tileY + b.size * 0.5, b });
    if (!def.isFarm) {
      // Incremental O(1) nav update for normal land buildings (avoids full 96x96 rebuild + solidResourceHash churn!)
      if (!this.nav.blockBuildingIncremental(b, player.team)) {
        this.navDirty = true;
      }
    }
    return b;
  }

  canPlaceBuilding(
    ownerId: number,
    type: BuildingTypeId,
    tileX: number,
    tileY: number,
  ): boolean {
    const def = BUILDINGS[type];
    if (
      tileX < 1 ||
      tileY < 1 ||
      tileX + def.size >= this.map.width - 1 ||
      tileY + def.size >= this.map.height - 1
    ) {
      return false;
    }
    if (def.isDock) {
      // Bandar Dock MUST sit along a shoreline: touching navigable water/shallow AND passable land (no mountains!)
      let touchesWater = false;
      let touchesLand = false;
      for (let dy = -1; dy <= def.size; dy++) {
        for (let dx = -1; dx <= def.size; dx++) {
          const tx = tileX + dx;
          const ty = tileY + dy;
          if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) continue;
          const t = this.map.tiles[ty * this.map.width + tx];
          const inside = dx >= 0 && dy >= 0 && dx < def.size && dy < def.size;
          if (inside && t.terrain === 'mountain') return false;
          if (t.terrain === 'water' || t.terrain === 'shallow') {
            if (inside || dx === -1 || dy === -1 || dx === def.size || dy === def.size) {
              touchesWater = true;
            }
          } else if (t.passable) {
            touchesLand = true;
          }
        }
      }
      if (!touchesWater || !touchesLand) return false;
    } else {
      for (let dy = 0; dy < def.size; dy++) {
        for (let dx = 0; dx < def.size; dx++) {
          const tile = this.map.tiles[(tileY + dy) * this.map.width + (tileX + dx)];
          if (!tile || !tile.buildable) return false;
        }
      }
    }
    // Check overlap with existing buildings
    for (const b of this.buildings.values()) {
      if (b.hp <= 0) continue;
      if (
        tileX < b.tileX + b.size &&
        tileX + def.size > b.tileX &&
        tileY < b.tileY + b.size &&
        tileY + def.size > b.tileY
      ) {
        return false;
      }
    }
    // Check overlap with non-relic, non-fish resources
    for (const r of this.resources.values()) {
      if (r.kind === 'relic' || r.kind === 'fish_shoal' || r.kind === 'shore_fish' || r.kind === 'carcass') continue;
      if (
        r.x >= tileX &&
        r.x <= tileX + def.size &&
        r.y >= tileY &&
        r.y <= tileY + def.size
      ) {
        return false;
      }
    }
    const player = this.players.get(ownerId);
    if (!player || player.era < def.era) return false;
    return true;
  }

  // === COMMAND HANDLING ===
  applyCommand(playerId: number, cmd: GameCommand): void {
    const player = this.players.get(playerId);
    if (!player || player.defeated || this.winnerTeam !== null) return;

    switch (cmd.type) {
      case 'move': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        if (units.length === 0) break;

        // Tactical Chaturanga Combined-Arms Formation (Line / Box / Staggered / Wedge) oriented to march direction!
        const formation: FormationType = cmd.formation ?? units[0].formation ?? 'line';
        const slots = this.nav.computeFormationSlots(units, cmd.x, cmd.y, player.team, 'land', formation);

        let groupId: number | undefined;
        let useSharedFlow = false;
        let minSpeed = Infinity;
        let sumX = 0;
        let sumY = 0;
        for (const u of units) {
          if (cmd.formation) u.formation = cmd.formation;
          sumX += u.x;
          sumY += u.y;
          const sp = this.getEffectiveSpeed(player, u);
          if (sp < minSpeed) minSpeed = sp;
        }
        const gcx = sumX / units.length;
        const gcy = sumY / units.length;
        const marchDist = Math.hypot(cmd.x - gcx, cmd.y - gcy);

        if (units.length >= 2) {
          groupId = this.nextGroupId++;
          const norm = Math.max(0.001, marchDist);
          this.armyGroups.set(groupId, {
            id: groupId,
            destX: cmd.x,
            destY: cmd.y,
            cx: gcx,
            cy: gcy,
            dirX: (cmd.x - gcx) / norm,
            dirY: (cmd.y - gcy) / norm,
            minSpeed,
            activeCount: units.length,
          });
          // Pre-warm a single shared Dijkstra Flow Field ONLY for multi-unit squads (>=3 units)!
          // Single units & pairs use fast bounded point-to-point A* (10x cheaper, never thrashes flow LRU).
          const majorityWater =
            units.filter((u) => UNITS[u.type].domain === 'water').length > units.length * 0.5;
          const groupDomain = majorityWater ? 'water' : 'land';
          if (units.length >= 3 && marchDist > 6) {
            this.nav.getFlowField(cmd.x, cmd.y, player.team, groupDomain);
            useSharedFlow = true;
          }
        }

        for (const u of units) {
          const uDomain = UNITS[u.type].domain ?? 'land';
          const slot = slots.get(u.id) ?? { x: cmd.x, y: cmd.y };
          u.order = {
            type: cmd.attackMove ? 'attack_move' : 'move',
            targetX: slot.x,
            targetY: slot.y,
            formation,
          };
          u.returningToDropoff = false;
          u.fleeUntil = undefined;
          const meta = this.getOrCreateNavMeta(u);
          meta.groupId = groupId;
          meta.flowGoalX = useSharedFlow ? cmd.x : undefined;
          meta.flowGoalY = useSharedFlow ? cmd.y : undefined;
          meta.flowFieldRef = undefined;
          meta.stuckTicks = 0;
          meta.lastCheckX = u.x;
          meta.lastCheckY = u.y;
          meta.navVersion = this.nav.navVersion;
          meta.pathGoalX = slot.x;
          meta.pathGoalY = slot.y;
          meta.lastRepathTick = -99;

          // If using Flow Field for a long group march, skip per-unit A* upfront (O(1) steering!)
          if (useSharedFlow && Math.hypot(slot.x - u.x, slot.y - u.y) > 7.5) {
            u.path = [];
          } else {
            const wide = UNITS[u.type].radius >= 0.55;
            u.path = this.nav.findPath(u.x, u.y, slot.x, slot.y, player.team, 6000, wide, uDomain);
          }
        }
        break;
      }

      case 'set_formation': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        if (units.length === 0) break;
        let cx = 0;
        let cy = 0;
        for (const u of units) {
          u.formation = cmd.formation;
          cx += u.x;
          cy += u.y;
        }
        cx /= units.length;
        cy /= units.length;
        // Reform idle/moving army cleanly in place into the selected formation!
        if (units.length >= 2) {
          const slots = this.nav.computeFormationSlots(units, cx + 0.01, cy, player.team, 'land', cmd.formation);
          for (const u of units) {
            if (u.order.type === 'idle' || u.order.type === 'move' || u.order.type === 'hold') {
              const slot = slots.get(u.id) ?? { x: u.x, y: u.y };
              u.order = { type: 'move', targetX: slot.x, targetY: slot.y, formation: cmd.formation };
              u.path = [{ x: slot.x, y: slot.y }];
            }
          }
        }
        break;
      }

      case 'patrol': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        if (units.length === 0) break;
        const formation: FormationType = cmd.formation ?? units[0].formation ?? 'line';
        const slots = this.nav.computeFormationSlots(units, cmd.x, cmd.y, player.team, 'land', formation);
        for (const u of units) {
          if (cmd.formation) u.formation = cmd.formation;
          const slot = slots.get(u.id) ?? { x: cmd.x, y: cmd.y };
          const uDomain = UNITS[u.type].domain ?? 'land';
          u.order = {
            type: 'patrol',
            patrolFromX: u.x,
            patrolFromY: u.y,
            patrolToX: slot.x,
            patrolToY: slot.y,
            patrolLeg: 1,
            targetX: slot.x,
            targetY: slot.y,
            formation,
          };
          u.returningToDropoff = false;
          u.fleeUntil = undefined;
          u.path = this.nav.findPath(u.x, u.y, slot.x, slot.y, player.team, 6000, UNITS[u.type].radius >= 0.55, uDomain);
        }
        break;
      }

      case 'attack': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          this.clearUnitNavGroup(u.id);
          u.fleeUntil = undefined;
          if (UNITS[u.type].canHeal && !cmd.isBuilding) {
            const target = this.units.get(cmd.targetId);
            if (target && this.isAlly(playerId, target.ownerId)) {
              u.order = { type: 'heal', targetId: cmd.targetId };
              u.path = [];
              continue;
            }
            if (target && target.ownerId > 0 && !this.isAlly(playerId, target.ownerId) && !target.isHero && UNITS[target.type].domain !== 'water') {
              u.order = { type: 'convert', targetId: cmd.targetId };
              u.convertTargetId = cmd.targetId;
              u.convertProgress = 0;
              u.path = [];
              continue;
            }
          }
          u.order = {
            type: cmd.isBuilding ? 'attack_building' : 'attack_unit',
            targetId: cmd.targetId,
          };
          u.returningToDropoff = false;
          u.path = [];
        }
        break;
      }

      case 'gather': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canGather,
        );
        // Track live per-node assignments during this batch command so multiple Kisans spread cleanly
        // across adjacent orchard bushes, forest trees, gold veins, stone boulders & shore fish!
        const batchReserved = new Map<number, number>();
        for (const u of units) {
          this.clearUnitNavGroup(u.id);
          const uDef = UNITS[u.type];
          const uDomain = uDef.domain ?? 'land';

          if (cmd.animalUnitId !== undefined && !uDef.isFishGatherer) {
            const animal = this.units.get(cmd.animalUnitId);
            const aDef = animal ? UNITS[animal.type] : undefined;
            if (
              animal &&
              animal.hp > 0 &&
              aDef &&
              (aDef.isHerdable || aDef.isHuntable) &&
              (animal.ownerId === 0 || this.isAlly(playerId, animal.ownerId))
            ) {
              u.order = { type: 'herd_slaughter', targetId: animal.id };
              u.returningToDropoff = false;
              u.lastGatherResource = 'food';
              u.path = this.nav.findPath(u.x, u.y, animal.x, animal.y, player.team, 4000, false, 'land');
            }
          } else if (cmd.farmBuildingId !== undefined && !uDef.isFishGatherer) {
            const farm = this.buildings.get(cmd.farmBuildingId);
            if (farm && farm.ownerId === playerId && BUILDINGS[farm.type].isFarm) {
              u.order = { type: 'gather', targetId: farm.id, secondaryBuildingId: farm.id };
              u.returningToDropoff = false;
              u.lastGatherResource = 'food';
              u.path = this.nav.findPath(
                u.x,
                u.y,
                farm.tileX + farm.size / 2,
                farm.tileY + farm.size / 2,
                player.team,
              );
            }
          } else if (cmd.resourceId !== undefined) {
            const anchor = this.resources.get(cmd.resourceId);
            if (!anchor || anchor.kind === 'relic') continue;
            // Deep Fish Shoals -> Fishing Boats ONLY; Shore Fish -> BOTH Kisans & Fishing Boats; Land resources -> Kisans ONLY!
            if (uDef.isFishGatherer && anchor.kind !== 'fish_shoal' && anchor.kind !== 'shore_fish') continue;
            if (!uDef.isFishGatherer && anchor.kind === 'fish_shoal') continue;

            const chosen =
              !uDef.isFishGatherer && anchor.kind !== 'carcass'
                ? this.pickBalancedGatherNode(player, u, anchor, batchReserved)
                : anchor;
            batchReserved.set(chosen.id, (batchReserved.get(chosen.id) ?? 0) + 1);

            const slot = !uDef.isFishGatherer
              ? this.computeGatherWorkSlot(chosen, u, player.team)
              : { x: chosen.x, y: chosen.y };
            u.order = { type: 'gather', targetId: chosen.id, targetX: slot.x, targetY: slot.y };
            u.returningToDropoff = false;
            u.lastGatherResource = chosen.resourceType;
            u.path = this.nav.findPath(u.x, u.y, slot.x, slot.y, player.team, 6000, false, uDomain);
          }
        }
        break;
      }

      case 'pickup_relic': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canPickupRelic,
        );
        const node = this.resources.get(cmd.relicId);
        if (!node || node.kind !== 'relic') break;
        for (const u of units) {
          u.order = { type: 'pickup_relic', targetId: node.id };
          u.path = this.nav.findPath(u.x, u.y, node.x, node.y, player.team);
        }
        break;
      }

      case 'trade_route': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canTrade,
        );
        const targetB = this.buildings.get(cmd.targetBuildingId);
        if (!targetB) break;
        const homeBazaar = this.findNearestFriendlyBuilding(
          playerId,
          targetB.tileX,
          targetB.tileY,
          (b) => b.built && (BUILDINGS[b.type].isMarket || b.type === 'rajadhani') && b.id !== targetB.id,
        );
        for (const u of units) {
          u.order = {
            type: 'trade',
            targetId: targetB.id,
            secondaryBuildingId: homeBazaar?.id ?? targetB.id,
          };
          u.path = this.nav.findPath(
            u.x,
            u.y,
            targetB.tileX + targetB.size / 2,
            targetB.tileY + targetB.size / 2,
            player.team,
          );
        }
        break;
      }

      case 'build': {
        const def = BUILDINGS[cmd.buildingType];
        if (!def || player.era < def.era) break;
        if (!isBuildingAvailableForCiv(player.civ, cmd.buildingType)) break;
        if (!this.canPlaceBuilding(playerId, cmd.buildingType, cmd.tileX, cmd.tileY)) break;
        const cost = this.getBuildingCost(player, cmd.buildingType);
        if (!this.spend(player, cost)) break;

        const b = this.createBuilding(playerId, cmd.buildingType, cmd.tileX, cmd.tileY, false);
        const builders = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canBuild,
        );
        const cx = b.tileX + b.size / 2;
        const cy = b.tileY + b.size / 2;
        for (const u of builders) {
          u.order = { type: 'build', targetId: b.id };
          u.returningToDropoff = false;
          u.path = this.nav.findPath(u.x, u.y, cx, cy, player.team);
        }
        if (def.isWonder) {
          const civ = CIVILIZATIONS[player.civ];
          this.pushEvent({
            kind: 'era_advance',
            sfx: 'conch',
            message: `${player.name} has begun constructing the ${civ.wonderName}!`,
            x: cx,
            y: cy,
          });
          this.addEffect({
            kind: 'era_up',
            x: cx,
            y: cy,
            radius: 3.4,
            duration: 1.8,
            color: '#ffd65c',
            label: `🏛 ${civ.wonderName}`,
          });
        } else {
          this.pushEvent({ playerId, kind: 'sfx', sfx: 'build', x: cx, y: cy });
        }
        break;
      }

      case 'build_wall_line': {
        const def = BUILDINGS[cmd.buildingType];
        if (!def || player.era < def.era || cmd.tiles.length === 0) break;
        const costPerTile = this.getBuildingCost(player, cmd.buildingType);
        const placed: BuildingState[] = [];
        const seen = new Set<string>();
        for (const t of cmd.tiles.slice(0, 60)) {
          const key = `${t.tileX},${t.tileY}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!this.canPlaceBuilding(playerId, cmd.buildingType, t.tileX, t.tileY)) continue;
          if (!this.spend(player, costPerTile)) break;
          placed.push(this.createBuilding(playerId, cmd.buildingType, t.tileX, t.tileY, false));
        }
        if (placed.length === 0) {
          this.pushEvent({ playerId, kind: 'sfx', sfx: 'denied' });
          break;
        }
        const builders = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canBuild,
        );
        // Assign each builder to their nearest newly placed wall segment (they auto-chain through the whole wall!)
        for (let i = 0; i < builders.length; i++) {
          const u = builders[i];
          const chosen = placed[Math.min(placed.length - 1, Math.floor((i * placed.length) / Math.max(1, builders.length)))];
          const cx = chosen.tileX + chosen.size / 2;
          const cy = chosen.tileY + chosen.size / 2;
          u.order = { type: 'build', targetId: chosen.id };
          u.returningToDropoff = false;
          u.path = this.nav.findPath(u.x, u.y, cx, cy, player.team);
        }
        this.pushEvent({
          playerId,
          kind: 'sfx',
          sfx: 'build',
          x: placed[0].tileX + 0.5,
          y: placed[0].tileY + 0.5,
        });
        break;
      }

      case 'repair': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || !this.isAlly(playerId, b.ownerId)) break;
        const builders = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].canBuild,
        );
        const cx = b.tileX + b.size / 2;
        const cy = b.tileY + b.size / 2;
        for (const u of builders) {
          u.order = { type: b.built ? 'repair' : 'build', targetId: b.id };
          u.path = this.nav.findPath(u.x, u.y, cx, cy, player.team);
        }
        break;
      }

      case 'stop': {
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          this.clearUnitNavGroup(u.id);
          u.order = { type: cmd.hold ? 'hold' : 'idle' };
          u.path = [];
        }
        break;
      }

      case 'train': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || !b.built || b.queue.length >= 6) break;
        const bDef = BUILDINGS[b.type];
        const uDef = UNITS[cmd.unitType];
        if (!bDef.trains?.includes(cmd.unitType)) break;
        if (uDef.era > player.era) break;
        if (!isUnitAvailableForCiv(player.civ, cmd.unitType)) break;
        const cost = this.getUnitCost(player, cmd.unitType);
        if (!this.spend(player, cost)) break;

        b.queue.push({
          kind: 'unit',
          id: cmd.unitType,
          progress: 0,
          duration: uDef.trainTime,
          cost,
        });
        break;
      }

      case 'research': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || !b.built || b.queue.length >= 6) break;
        const tDef = TECHS[cmd.techId];
        if (!tDef || tDef.building !== b.type || tDef.era > player.era) break;
        if (!isTechAvailableForCiv(player.civ, cmd.techId)) break;
        if (player.techs.includes(cmd.techId)) break;
        if (tDef.requires && !player.techs.includes(tDef.requires)) break;
        if (this.isTechQueued(playerId, cmd.techId)) break;

        const cost = this.getTechCost(player, cmd.techId);
        if (!this.spend(player, cost)) break;

        b.queue.push({
          kind: 'tech',
          id: cmd.techId,
          progress: 0,
          duration: tDef.researchTime,
          cost,
        });
        break;
      }

      case 'advance_era': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || !b.built || !BUILDINGS[b.type].canAdvanceEra) break;
        if (player.era >= 4) break;
        const nextEra = (player.era + 1) as EraNumber;
        const eraKey = `era_${nextEra}`;
        if (this.isEraQueued(playerId)) break;
        const eDef = ERAS[nextEra];
        if (!this.spend(player, eDef.cost)) break;

        b.queue.push({
          kind: 'era',
          id: eraKey,
          progress: 0,
          duration: eDef.researchTime,
          cost: { ...eDef.cost },
        });
        break;
      }

      case 'cancel_queue': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId) break;
        if (cmd.index < 0 || cmd.index >= b.queue.length) break;
        const [removed] = b.queue.splice(cmd.index, 1);
        this.refund(player, removed.cost);
        break;
      }

      case 'set_rally': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId) break;
        b.rallyX = Math.max(1, Math.min(this.map.width - 2, cmd.x));
        b.rallyY = Math.max(1, Math.min(this.map.height - 2, cmd.y));
        break;
      }

      case 'use_ability': {
        const ability = ABILITIES[cmd.abilityId];
        if (!ability) break;
        if (this.timeSec < (player.abilityCooldowns[cmd.abilityId] ?? 0)) break;
        const units = this.getOwnedUnits(playerId, cmd.unitIds).filter(
          (u) => UNITS[u.type].ability === cmd.abilityId,
        );
        if (units.length === 0) break;

        const duration = ability.durationSec;
        const cooldown = ability.cooldownSec / (this.pace === 'blitz' ? 1.25 : 1);
        player.abilityCooldowns[cmd.abilityId] = this.timeSec + cooldown;

        let sumX = 0;
        let sumY = 0;
        for (const u of units) {
          u.abilityActiveUntil = this.timeSec + duration;
          u.abilityCooldownUntil = this.timeSec + cooldown;
          sumX += u.x;
          sumY += u.y;
        }
        const cx = sumX / units.length;
        const cy = sumY / units.length;
        const fxKind =
          cmd.abilityId === 'baan_salvo'
            ? 'baan_fire'
            : (cmd.abilityId as VisualEffect['kind']);
        this.addEffect({
          kind: fxKind,
          x: cx,
          y: cy,
          radius: 3.4,
          duration: 1.4,
          color: ability.color,
          label: ability.name,
        });
        this.pushEvent({
          playerId,
          kind: 'ability',
          sfx: cmd.abilityId === 'baan_salvo' ? 'rocket' : 'conch',
          message: `${ability.name} activated!`,
          x: cx,
          y: cy,
        });
        break;
      }

      case 'market_trade': {
        const hasBazaar = Array.from(this.buildings.values()).some(
          (b) => b.ownerId === playerId && b.built && BUILDINGS[b.type].isMarket,
        );
        if (!hasBazaar) break;
        const civ = CIVILIZATIONS[player.civ];
        const basePrice = player.marketPrices[cmd.resource];
        if (cmd.action === 'sell') {
          if (player.resources[cmd.resource] < 100) break;
          player.resources[cmd.resource] -= 100;
          const gain = Math.round(basePrice * civ.bonuses.marketEfficiency);
          player.resources.gold += gain;
          player.stats.tradeGoldEarned += gain;
          player.marketPrices[cmd.resource] = Math.max(35, basePrice - 3);
        } else {
          const buyCost = Math.round(basePrice / civ.bonuses.marketEfficiency);
          if (player.resources.gold < buyCost) break;
          player.resources.gold -= buyCost;
          player.resources[cmd.resource] += 100;
          player.marketPrices[cmd.resource] = Math.min(240, basePrice + 4);
        }
        this.pushEvent({ playerId, kind: 'sfx', sfx: 'coin' });
        break;
      }

      case 'toggle_auto_reseed': {
        player.autoReseedFarms = cmd.enabled;
        break;
      }

      case 'delete_entity': {
        if (cmd.isBuilding) {
          const b = this.buildings.get(cmd.entityId);
          if (b && b.ownerId === playerId) {
            this.ejectAllGarrisoned(b, false);
            this.buildings.delete(b.id);
            this.navDirty = true;
          }
        } else {
          const u = this.units.get(cmd.entityId);
          if (u && u.ownerId === playerId) {
            this.dropRelicIfCarried(u);
            this.units.delete(u.id);
          }
        }
        break;
      }

      case 'garrison': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.hp <= 0 || !b.built || !this.isAlly(playerId, b.ownerId)) break;
        const cap = BUILDINGS[b.type].garrisonCapacity ?? 0;
        if (cap <= 0) break;
        const units = this.getOwnedUnits(playerId, cmd.unitIds).filter((u) => this.canUnitGarrisonIn(u, b));
        const bx = b.tileX + b.size * 0.5;
        const by = b.tileY + b.size * 0.5;
        for (const u of units) {
          u.order = { type: 'garrison', targetId: b.id };
          u.returningToDropoff = false;
          u.path = this.nav.findPath(u.x, u.y, bx, by, player.team, 6000, false, 'land');
        }
        break;
      }

      case 'ungarrison': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || b.hp <= 0) break;
        const restoreWork = !!b.townBellActive;
        b.townBellActive = false;
        this.ejectAllGarrisoned(b, restoreWork);
        break;
      }

      case 'ungarrison_unit': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || b.hp <= 0) break;
        this.ejectSingleGarrisoned(b, cmd.unitId, false);
        if ((b.garrisonedCount ?? 0) === 0) b.townBellActive = false;
        break;
      }

      case 'dropoff': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.hp <= 0 || !b.built || !this.isAlly(playerId, b.ownerId)) break;
        const bDef = BUILDINGS[b.type];
        if (!bDef.dropoffFor || bDef.dropoffFor.length === 0) break;
        const bx = b.tileX + b.size * 0.5;
        const by = b.tileY + b.size * 0.5;
        const units = this.getOwnedUnits(playerId, cmd.unitIds);
        for (const u of units) {
          const uDef = UNITS[u.type];
          if (!uDef.canGather && !uDef.isFishGatherer) continue;
          const domain = uDef.domain ?? 'land';
          if (u.carryAmount > 0 && u.carryType && bDef.dropoffFor.includes(u.carryType)) {
            u.returningToDropoff = true;
            if (u.order.type === 'gather') {
              u.order.dropoffBuildingId = b.id;
            } else {
              u.order = { type: 'gather', dropoffBuildingId: b.id };
            }
            u.path = this.nav.findPath(u.x, u.y, bx, by, player.team, 6000, false, domain);
          } else {
            // Walk close to the dropoff building cleanly
            u.order = { type: 'move', targetX: bx, targetY: by };
            u.returningToDropoff = false;
            u.path = this.nav.findPath(u.x, u.y, bx, by, player.team, 6000, false, domain);
          }
        }
        break;
      }

      case 'ring_town_bell': {
        const b = this.buildings.get(cmd.buildingId);
        if (!b || b.ownerId !== playerId || b.hp <= 0 || !b.built || b.type !== 'rajadhani') break;
        const nextActive = cmd.active !== undefined ? cmd.active : !b.townBellActive;
        b.townBellActive = nextActive;
        const cx = b.tileX + b.size * 0.5;
        const cy = b.tileY + b.size * 0.5;

        if (nextActive) {
          // Ring the alarm bell! Shelter all nearby Kisans inside this Rajadhani or nearest open Burj/Rajadhani!
          const shelters = Array.from(this.buildings.values()).filter(
            (sb) =>
              sb.ownerId === playerId &&
              sb.built &&
              sb.hp > 0 &&
              (BUILDINGS[sb.type].garrisonCapacity ?? 0) > 0 &&
              Math.hypot(sb.tileX + sb.size * 0.5 - cx, sb.tileY + sb.size * 0.5 - cy) <= 28,
          );
          const reserved = new Map<number, number>();
          for (const sb of shelters) reserved.set(sb.id, sb.garrisonedCount);

          let called = 0;
          for (const u of this.units.values()) {
            if (u.ownerId !== playerId || u.hp <= 0 || u.type !== 'villager') continue;
            if (u.garrisonedInBuildingId !== undefined) continue;
            if (Math.hypot(u.x - cx, u.y - cy) > 26) continue;

            // Pick closest shelter with remaining capacity
            let bestShelter: BuildingState | null = null;
            let bestDist = Infinity;
            for (const sb of shelters) {
              const cap = BUILDINGS[sb.type].garrisonCapacity ?? 0;
              if ((reserved.get(sb.id) ?? 0) >= cap) continue;
              const d = Math.hypot(sb.tileX + sb.size * 0.5 - u.x, sb.tileY + sb.size * 0.5 - u.y);
              if (d < bestDist) {
                bestDist = d;
                bestShelter = sb;
              }
            }
            if (!bestShelter) continue;
            reserved.set(bestShelter.id, (reserved.get(bestShelter.id) ?? 0) + 1);
            if (u.order.type !== 'garrison') {
              u.savedOrderBeforeBell = { ...u.order };
            }
            u.order = { type: 'garrison', targetId: bestShelter.id };
            u.returningToDropoff = false;
            u.path = this.nav.findPath(
              u.x,
              u.y,
              bestShelter.tileX + bestShelter.size * 0.5,
              bestShelter.tileY + bestShelter.size * 0.5,
              player.team,
              6000,
              false,
              'land',
            );
            called++;
          }
          this.addEffect({
            kind: 'ping',
            x: cx,
            y: cy,
            radius: 2.8,
            duration: 1.05,
            color: '#ffd266',
            label: called > 0 ? `🔔 Town Bell! (${called} Seeking Shelter)` : '🔔 Town Bell!',
          });
          this.pushEvent({
            playerId,
            kind: 'under_attack',
            sfx: 'bell',
            message:
              called > 0
                ? `Town Bell rung! ${called} Kisan villager${called > 1 ? 's' : ''} sprinting to shelter.`
                : 'Town Bell rung!',
            x: cx,
            y: cy,
          });
        } else {
          // Back to Work! Ungarrison sheltered citizens from this Rajadhani & nearby Burj towers & resume jobs!
          for (const sb of this.buildings.values()) {
            if (
              sb.ownerId === playerId &&
              sb.hp > 0 &&
              sb.garrisonedCount > 0 &&
              Math.hypot(sb.tileX + sb.size * 0.5 - cx, sb.tileY + sb.size * 0.5 - cy) <= 28
            ) {
              sb.townBellActive = false;
              this.ejectAllGarrisoned(sb, true);
            }
          }
          // Also cancel any Kisans still running toward shelter and send them back to work!
          for (const u of this.units.values()) {
            if (u.ownerId === playerId && u.hp > 0 && u.order.type === 'garrison' && u.savedOrderBeforeBell) {
              u.order = { ...u.savedOrderBeforeBell };
              u.savedOrderBeforeBell = undefined;
              u.path = [];
            }
          }
          this.pushEvent({
            playerId,
            kind: 'sfx',
            sfx: 'click',
            message: 'All clear! Citizens returning to work.',
            x: cx,
            y: cy,
          });
        }
        break;
      }

      case 'resign': {
        player.defeated = true;
        this.pushEvent({
          kind: 'player_defeated',
          sfx: 'nagara',
          message: `${player.name} has resigned.`,
        });
        this.checkVictoryConditions();
        break;
      }
    }
  }

  private getOwnedUnits(playerId: number, ids: number[]): UnitState[] {
    const out: UnitState[] = [];
    for (const id of ids) {
      const u = this.units.get(id);
      if (u && u.ownerId === playerId && u.hp > 0) out.push(u);
    }
    return out;
  }

  private isTechQueued(playerId: number, techId: TechId): boolean {
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      if (b.queue.some((q) => q.kind === 'tech' && q.id === techId)) return true;
    }
    return false;
  }

  private isEraQueued(playerId: number): boolean {
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      if (b.queue.some((q) => q.kind === 'era')) return true;
    }
    return false;
  }

  isAlly(playerA: number, playerB: number): boolean {
    if (playerA <= 0 || playerB <= 0) return false;
    if (playerA === playerB) return true;
    const ta = this.playerTeamArr[playerA];
    return ta > 0 && ta === this.playerTeamArr[playerB];
  }

  // === MAIN FIXED-TIMESTEP TICK (20 Hz) ===
  step(): void {
    if (this.winnerTeam !== null) return;

    this.tick++;
    this.timeSec = this.tick * SIM_DT;
    this.repathsThisTick = 0;

    if (this.navDirty) {
      this.rebuildNav();
    }

    // Build contiguous dense caches of active units & buildings ONCE per tick (zero GC churn!)
    // Also compute populations & sync per-player tech bitmasks inline!
    const pList = this.playersList;
    const pById = this.playerById;
    for (let i = 0; i < pList.length; i++) {
      const p = pList[i];
      p.pop = 0;
      p.popCap = 0;
      if (p.techs.length !== this.playerTechLen[p.id]) {
        let mask = 0;
        for (let k = 0; k < p.techs.length; k++) mask |= TECH_BIT[p.techs[k]] ?? 0;
        this.playerTechMask[p.id] = mask;
        this.playerTechLen[p.id] = p.techs.length;
      }
    }
    const activeUnits = this.activeUnitsBuf;
    const activeDefs = this.activeDefsBuf;
    activeUnits.length = 0;
    activeDefs.length = 0;
    this.unitHash.clear();
    const teamArr = this.playerTeamArr;

    // Maintain compact dense unit list (0 Map.values() iterator allocations; self-heals if external code mutates Map)
    const uDense = this.unitsDense;
    if (this.units.size > uDense.length) {
      uDense.length = 0;
      for (const u of this.units.values()) uDense.push(u);
    }
    const checkUnitMap = this.units.size < uDense.length;
    let uWrite = 0;
    for (let i = 0, len = uDense.length; i < len; i++) {
      const u = uDense[i];
      if (u.hp <= 0 || (checkUnitMap && !this.units.has(u.id))) {
        this.units.delete(u.id);
        this.unitNav.delete(u.id);
        this.unitNavArr[u.id] = undefined;
        continue;
      }
      if (uWrite !== i) uDense[uWrite] = u;
      uWrite++;
      const def = UNITS[u.type];
      if (u.ownerId > 0) {
        const p = pById[u.ownerId];
        if (p) p.pop += def.popCost;
      }
      if (u.garrisonedInBuildingId === undefined) {
        activeUnits.push(u);
        activeDefs.push(def);
        const ot = u.order.type;
        let flags = UNIT_BASE_FLAGS[u.type];
        if (u.animState === 'move') flags |= 64;
        if (ot === 'idle') flags |= 128;
        else if ((flags & 16) !== 0) {
          if (ot === 'gather' || ot === 'build') flags |= 256;
          if (u.returningToDropoff) flags |= 512;
        }
        this.unitHash.insert(u, u.ownerId > 0 ? teamArr[u.ownerId] : 0, flags, def.radius);
      }
    }
    uDense.length = uWrite;

    const activeBuildings = this.activeBuildingsBuf;
    activeBuildings.length = 0;
    const bDense = this.buildingsDense;
    if (this.buildings.size > bDense.length) {
      bDense.length = 0;
      for (const b of this.buildings.values()) bDense.push(b);
    }
    const checkBldMap = this.buildings.size < bDense.length;
    let bWrite = 0;
    for (let i = 0, len = bDense.length; i < len; i++) {
      const b = bDense[i];
      if (b.hp <= 0 || (checkBldMap && !this.buildings.has(b.id))) continue;
      if (bWrite !== i) bDense[bWrite] = b;
      bWrite++;
      activeBuildings.push(b);
      if (b.built) {
        const p = pById[b.ownerId];
        if (p) {
          const bDef = BUILDINGS[b.type];
          p.popCap += bDef.popProvided;
          const mBonus = CIVILIZATIONS[p.civ].bonuses.mansabdariPopBonus;
          if (mBonus > 0 && (b.type === 'rajadhani' || b.type === 'burj' || b.type === 'castle')) {
            p.popCap += mBonus;
          }
        }
      }
    }
    bDense.length = bWrite;
    for (let i = 0; i < pList.length; i++) {
      const p = pList[i];
      if (p.popCap > MAX_POP_CAP) p.popCap = MAX_POP_CAP;
      if (p.pop > p.stats.peakPop) p.stats.peakPop = p.pop;
    }

    this.updatePassiveIncome();
    this.updateBuildings();
    this.updateUnits();
    this.updateProjectiles();
    this.updateWonderCountdown();
    if (this.tick % 10 === 0) {
      this.updateCampaignQuests();
    }

    // In-place compaction of expired visual effects (ZERO array allocation!)
    const fxArr = this.effects;
    let fxWrite = 0;
    const now = this.timeSec;
    for (let i = 0, len = fxArr.length; i < len; i++) {
      const fx = fxArr[i];
      if (now - fx.createdAt < fx.duration) {
        if (fxWrite !== i) fxArr[fxWrite] = fx;
        fxWrite++;
      }
    }
    fxArr.length = fxWrite;

    // Refresh Fog of War at 5 Hz (every 4 ticks) with ZERO temporary Array.from allocations!
    if (this.tick % 4 === 0) {
      this.fog.update(activeUnits, activeBuildings, this.playerTeamMap);
    }

    // Check victory & timeline every second
    if (this.tick % SIM_TICK_HZ === 0) {
      this.checkVictoryConditions();
    }
    if (this.timeSec - this.lastTimelineSec >= 15) {
      this.recordTimelineSample();
      this.lastTimelineSec = this.timeSec;
    }
  }

  private rebuildNav(): void {
    const bArr = this.activeBuildingsBuf;
    bArr.length = 0;
    this.buildingHash.clear();
    for (const b of this.buildings.values()) {
      if (b.hp <= 0) continue;
      bArr.push(b);
      this.buildingHash.insert({
        id: b.id,
        x: b.tileX + b.size * 0.5,
        y: b.tileY + b.size * 0.5,
        b,
      });
    }
    this.nav.rebuild(bArr, this.playerTeamMap, this.resources.values());
    // Rebuild O(1) solid-resource spatial hash ONLY when resources/buildings change (eliminates O(U*R) skirmish lag!)
    this.solidResourceHash.clear();
    for (const r of this.resources.values()) {
      if (r.amount <= 0) continue;
      if (
        (r.kind === 'teak_forest' && !r.felled) ||
        r.kind === 'orchard' ||
        r.kind === 'gold_mine' ||
        r.kind === 'stone_quarry'
      ) {
        this.solidResourceHash.insert(r);
      }
    }
    this.navDirty = false;
  }

  private recomputePopulations(): void {
    const pList = this.playersList;
    for (let i = 0; i < pList.length; i++) {
      pList[i].pop = 0;
      pList[i].popCap = 0;
    }
    for (const u of this.units.values()) {
      if (u.hp <= 0) {
        this.units.delete(u.id);
        this.unitNav.delete(u.id);
        continue;
      }
      const p = this.players.get(u.ownerId);
      if (p) p.pop += UNITS[u.type].popCost;
    }
    const bArr = this.activeBuildingsBuf;
    for (let i = 0; i < bArr.length; i++) {
      const b = bArr[i];
      if (!b.built) continue;
      const p = this.players.get(b.ownerId);
      if (!p) continue;
      const def = BUILDINGS[b.type];
      p.popCap += def.popProvided;
      const civ = CIVILIZATIONS[p.civ];
      if (civ.bonuses.mansabdariPopBonus > 0 && (b.type === 'rajadhani' || b.type === 'burj' || b.type === 'castle')) {
        p.popCap += civ.bonuses.mansabdariPopBonus;
      }
    }
    for (let i = 0; i < pList.length; i++) {
      const p = pList[i];
      if (p.popCap > MAX_POP_CAP) p.popCap = MAX_POP_CAP;
      if (p.pop > p.stats.peakPop) p.stats.peakPop = p.pop;
    }
  }

  private updatePassiveIncome(): void {
    const dtPace = SIM_DT * this.paceMult;
    const pList = this.playersList;
    // 1. O(P) Sultanate Iqta population tax
    for (let i = 0; i < pList.length; i++) {
      const p = pList[i];
      if (p.defeated) continue;
      const tax = CIVILIZATIONS[p.civ].bonuses.iqtaPopTax;
      if (tax > 0) {
        const gain = tax * (p.pop * 0.1) * dtPace;
        p.resources.gold += gain;
        p.stats.resourcesGathered.gold += gain;
      }
    }

    // 2. Single O(B) pass for Chola Bazaar trickle, Mandir Relics & Mandir healing aura!
    const doHealTick = this.tick % 10 === 0;
    const bArr = this.activeBuildingsBuf;
    const pById = this.playerById;
    for (let i = 0; i < bArr.length; i++) {
      const b = bArr[i];
      if (!b.built) continue;
      const p = pById[b.ownerId];
      if (!p || p.defeated) continue;
      const def = BUILDINGS[b.type];
      let goldGain = 0;
      if (def.isMarket) {
        const trickle = CIVILIZATIONS[p.civ].bonuses.bazaarGoldTrickle;
        if (trickle > 0) goldGain += trickle * dtPace;
      }
      if (b.garrisonedRelics > 0) {
        goldGain += b.garrisonedRelics * 1.8 * dtPace;
      }
      if (goldGain > 0) {
        p.resources.gold += goldGain;
        p.stats.resourcesGathered.gold += goldGain;
      }
      if (doHealTick && def.isTemple) {
        const cx = b.tileX + b.size * 0.5;
        const cy = b.tileY + b.size * 0.5;
        const healRate = p.techs.includes('shoora_medicine') ? 2.2 : 1.3;
        const pid = p.id;
        const n = this.unitHash.queryInto(cx, cy, 6.2, this.scratchUnits);
        for (let k = 0; k < n; k++) {
          const u = this.scratchUnits[k];
          if (u.hp > 0 && u.hp < u.maxHp && this.isAlly(pid, u.ownerId)) {
            u.hp = Math.min(u.maxHp, u.hp + healRate);
          }
        }
      }
    }
  }

  private updateBuildings(): void {
    const bArr = this.activeBuildingsBuf;
    const pById = this.playerById;
    for (let bi = 0, bLen = bArr.length; bi < bLen; bi++) {
      const b = bArr[bi];
      if (b.hp <= 0 || !b.built) continue;
      const player = pById[b.ownerId];
      if (!player || player.defeated) continue;
      const def = BUILDINGS[b.type];
      const civ = CIVILIZATIONS[player.civ];

      // Production queue
      if (b.queue.length > 0) {
        const item = b.queue[0];
        let speed = this.paceMult;
        if (item.kind === 'unit') {
          const uDef = UNITS[item.id as UnitTypeId];
          if (uDef.branch === 'ashvarohi') speed *= civ.bonuses.cavalryTrainSpeed;
          if (def.isDock && player.civ === 'chola') speed *= 1.15; // Chola maritime dock training bonus
          // Vijayanagara & Kakatiya Nayankara Aura near Rajadhani, Castle, or Burj
          if (civ.bonuses.nayankaraAuraSpeed > 1 && (def.category === 'military' || def.isCastle)) {
            if (this.hasNearbyBuilding(player.id, b.tileX + b.size / 2, b.tileY + b.size / 2, 10.0, (nb) => nb.built && (nb.type === 'rajadhani' || nb.type === 'burj' || nb.type === 'castle'))) {
              speed *= civ.bonuses.nayankaraAuraSpeed;
            }
          }
          // Pause at 99% if pop-capped
          if (player.pop + uDef.popCost <= player.popCap) {
            item.progress += SIM_DT * speed;
          }
        } else if (item.kind === 'era') {
          item.progress += SIM_DT * speed * civ.bonuses.eraAdvanceSpeed;
        } else {
          item.progress += SIM_DT * speed;
        }

        if (item.progress >= item.duration) {
          b.queue.shift();
          this.completeProductionItem(player, b, item);
        }
      }

      // Defensive tower / Castle / Rajadhani fire (garrisoned citizens/troops fire BONUS arrow volleys + heal inside!)
      if (b.garrisonedUnitIds && b.garrisonedUnitIds.length > 0 && this.tick % 10 === 0) {
        const healTick = b.type === 'rajadhani' || b.type === 'castle' ? 1.5 : 0.85;
        for (const gid of b.garrisonedUnitIds) {
          const gu = this.units.get(gid);
          if (gu && gu.hp > 0 && gu.hp < gu.maxHp) {
            gu.hp = Math.min(gu.maxHp, gu.hp + healTick);
          }
        }
      }
      if (def.isGate && this.tick % 4 === 0) {
        const cx = b.tileX + b.size * 0.5;
        const cy = b.tileY + b.size * 0.5;
        b.gateOpen = this.unitHash.hasTeamInRadius(player.team, cx, cy, 2.4);
      }
      if (def.attack && def.attackRange && def.attackSpeed) {
        b.attackCooldown = Math.max(0, b.attackCooldown - SIM_DT);
        if (b.attackCooldown <= 0) {
          const cx = b.tileX + b.size / 2;
          const cy = b.tileY + b.size / 2;
          const target = this.findNearestEnemyUnit(player.id, cx, cy, def.attackRange);
          if (!target) {
            // Re-scan idle defensive towers at 4 Hz when no enemy is in range (5x fewer spatial scans!)
            b.attackCooldown = 0.25;
          } else {
            b.attackCooldown = def.attackSpeed;
            const baseArrows = def.isCastle ? 2 : 1;
            const maxExtra = def.isCastle ? 8 : 6;
            const extraVolley = Math.min(maxExtra, Math.ceil((b.garrisonedCount ?? 0) * 0.65));
            const totalArrows = baseArrows + extraVolley;
            for (let a = 0; a < totalArrows; a++) {
              const jitterX = a === 0 ? 0 : ((a % 3) - 1) * 0.28;
              const jitterY = a === 0 ? 0 : (Math.floor(a / 3) - 0.5) * 0.24;
              this.spawnProjectile({
                ownerId: player.id,
                kind: 'arrow',
                startX: cx + jitterX,
                startY: cy + jitterY,
                targetX: target.x,
                targetY: target.y,
                targetEntityId: target.id,
                targetIsBuilding: false,
                speed: 14 + (a % 2) * 1.2,
                damage: a === 0 ? def.attack : Math.max(5, Math.round(def.attack * 0.65)),
                splashRadius: 0,
                bonusVs: {},
              });
            }
          }
        }
      }
    }
  }

  private completeProductionItem(
    player: PlayerState,
    b: BuildingState,
    item: BuildingState['queue'][number],
  ): void {
    const cx = b.tileX + b.size / 2;
    const cy = b.tileY + b.size / 2;
    if (item.kind === 'unit') {
      const unitType = item.id as UnitTypeId;
      const uDef = UNITS[unitType];
      const isWaterUnit = uDef.domain === 'water';
      const spawnPos = isWaterUnit
        ? this.nav.findDockWaterSpawn(b.tileX, b.tileY, b.size)
        : { x: b.tileX + b.size + 0.5, y: cy };
      const unit = this.createUnit(player.id, unitType, spawnPos.x, spawnPos.y);
      player.stats.unitsTrained++;

      // Smart auto-dispatch for Trade Carts, Trade Dhows & Machua Fishing Boats!
      if (unitType === 'trade_cart' || unitType === 'trade_dhow') {
        const partner = this.findNearestFriendlyBuilding(
          player.id,
          cx,
          cy,
          (other) =>
            Boolean(
              other.built &&
                other.id !== b.id &&
                (unitType === 'trade_dhow'
                  ? BUILDINGS[other.type].isDock
                  : other.type === 'rajadhani' || BUILDINGS[other.type].isMarket),
            ),
        );
        if (partner) {
          unit.order = { type: 'trade', targetId: partner.id, secondaryBuildingId: b.id };
          unit.path = this.nav.findPath(
            unit.x,
            unit.y,
            partner.tileX + partner.size / 2,
            partner.tileY + partner.size / 2,
            player.team,
            6000,
            false,
            isWaterUnit ? 'water' : 'land',
          );
        }
      } else if (unitType === 'fishing_boat') {
        // Automatically sail to the nearest leaping Fish Shoal!
        let bestFish: ResourceNode | null = null;
        let bestD = 32;
        for (const r of this.resources.values()) {
          if (r.kind !== 'fish_shoal' || r.amount <= 0) continue;
          const d = Math.hypot(r.x - unit.x, r.y - unit.y);
          if (d < bestD) {
            bestD = d;
            bestFish = r;
          }
        }
        if (bestFish) {
          unit.order = { type: 'gather', targetId: bestFish.id };
          unit.lastGatherResource = 'food';
          unit.path = this.nav.findPath(unit.x, unit.y, bestFish.x, bestFish.y, player.team, 6000, false, 'water');
        }
      } else if (Math.hypot(b.rallyX - unit.x, b.rallyY - unit.y) > 1.2) {
        // AoE II/IV Smart Rally: if Rajadhani rally sits on a resource node, newly trained Kisans auto-gather it!
        let rallyAssigned = false;
        if (uDef.canGather && !isWaterUnit) {
          for (const r of this.resources.values()) {
            if (r.amount <= 0 || r.kind === 'relic' || r.kind === 'fish_shoal') continue;
            if (Math.hypot(r.x - b.rallyX, r.y - b.rallyY) <= 1.35) {
              const best = r.kind !== 'carcass' ? this.pickBalancedGatherNode(player, unit, r) : r;
              const slot = this.computeGatherWorkSlot(best, unit, player.team);
              unit.order = { type: 'gather', targetId: best.id, targetX: slot.x, targetY: slot.y };
              unit.lastGatherResource = best.resourceType;
              unit.path = this.nav.findPath(unit.x, unit.y, slot.x, slot.y, player.team, 6000, false, 'land');
              rallyAssigned = true;
              break;
            }
          }
        }
        if (!rallyAssigned) {
          unit.order = { type: 'move', targetX: b.rallyX, targetY: b.rallyY };
          unit.path = this.nav.findPath(
            unit.x,
            unit.y,
            b.rallyX,
            b.rallyY,
            player.team,
            6000,
            uDef.radius >= 0.55,
            isWaterUnit ? 'water' : 'land',
          );
        }
      }
      this.pushEvent({
        playerId: player.id,
        kind: 'unit_trained',
        sfx: isWaterUnit
          ? 'dock_bell'
          : unitType === 'war_elephant' || unitType === 'nayaka_elephant'
            ? 'elephant'
            : 'tabla',
        x: unit.x,
        y: unit.y,
      });
    } else if (item.kind === 'tech') {
      const techId = item.id as TechId;
      if (!player.techs.includes(techId)) {
        player.techs.push(techId);
        // Apply retroactive maxHP updates for HP-boosting techs
        if (
          techId === 'stirrup_barding' ||
          techId === 'shoora_medicine' ||
          techId === 'araba_doctrine' ||
          techId === 'dharma_devotion'
        ) {
          for (const u of this.units.values()) {
            if (u.ownerId === player.id) {
              const oldMax = u.maxHp;
              const newMax = this.getUnitMaxHp(player, u.type);
              if (newMax > oldMax) {
                u.maxHp = newMax;
                u.hp += newMax - oldMax;
              }
            }
          }
        }
        if (techId === 'shilpa_masonry') {
          for (const bl of this.buildings.values()) {
            if (bl.ownerId === player.id) {
              const oldMax = bl.maxHp;
              const newMax = this.getBuildingMaxHp(player, bl.type);
              if (newMax > oldMax) {
                bl.maxHp = newMax;
                bl.hp += newMax - oldMax;
              }
            }
          }
        }
        this.pushEvent({
          playerId: player.id,
          kind: 'building_complete',
          sfx: 'bell',
          message: `Technology researched: ${TECHS[techId].name}`,
          x: cx,
          y: cy,
        });
      }
    } else if (item.kind === 'era') {
      const nextEra = Number(item.id.replace('era_', '')) as EraNumber;
      if (nextEra > player.era) {
        player.era = nextEra;
        player.stats.eraReached = nextEra;
        // Celebratory golden architectural upgrade wave across EVERY friendly monument!
        for (const bl of this.buildings.values()) {
          if (bl.ownerId === player.id && bl.hp > 0 && bl.built) {
            this.addEffect({
              kind: 'era_up',
              x: bl.tileX + bl.size * 0.5,
              y: bl.tileY + bl.size * 0.5,
              radius: bl.id === b.id ? 4.8 : bl.size * 0.95,
              duration: 2.2,
              color: '#f2c94c',
              label: bl.id === b.id ? ERAS[nextEra].name : undefined,
            });
          }
        }
        this.pushEvent({
          kind: 'era_advance',
          sfx: 'bell',
          message: `${player.name} has entered the ${ERAS[nextEra].name} (${ERAS[nextEra].period}) — architecture upgraded!`,
          x: cx,
          y: cy,
        });
      }
    }
  }

  private updateUnits(): void {
    const toDelete: number[] = [];

    // Update live group formation centroids at 5 Hz for cohesive combined-arms march pacing
    if (this.armyGroups.size > 0 && (this.tick & 3) === 0) {
      for (const g of this.armyGroups.values()) {
        g.cx = 0;
        g.cy = 0;
        g.activeCount = 0;
      }
      const act = this.activeUnitsBuf;
      const navArr = this.unitNavArr;
      for (let i = 0, len = act.length; i < len; i++) {
        const u = act[i];
        if (u.hp <= 0) continue;
        if (u.order.type !== 'move' && u.order.type !== 'attack_move') continue;
        const meta = navArr[u.id];
        if (meta?.groupId === undefined) continue;
        const g = this.armyGroups.get(meta.groupId);
        if (!g) {
          meta.groupId = undefined;
          continue;
        }
        g.cx += u.x;
        g.cy += u.y;
        g.activeCount++;
      }
      for (const [gid, g] of this.armyGroups) {
        if (g.activeCount <= 1) {
          this.armyGroups.delete(gid);
        } else {
          g.cx /= g.activeCount;
          g.cy /= g.activeCount;
          const dx = g.destX - g.cx;
          const dy = g.destY - g.cy;
          const dSq = dx * dx + dy * dy;
          if (dSq > 0.25) {
            const invD = 1 / Math.sqrt(dSq);
            g.dirX = dx * invD;
            g.dirY = dy * invD;
          }
        }
      }
    }

    const active = this.activeUnitsBuf;
    const defs = this.activeDefsBuf;
    const pById = this.playerById;
    for (let ui = 0, uLen = active.length; ui < uLen; ui++) {
      const u = active[ui];
      if (u.hp <= 0) {
        toDelete.push(u.id);
        continue;
      }
      if (u.garrisonedInBuildingId !== undefined) continue;
      const def = defs[ui] ?? UNITS[u.type];

      // Living Fauna & Herdable Sheep / Wild Deer AI (handles Gaia ownerId === 0 and owned sheep capture!)
      if (def.isHerdable || def.isHuntable) {
        this.updateFaunaUnit(u, def);
      }
      if (u.ownerId === 0) continue;

      const player = pById[u.ownerId];
      if (!player || player.defeated) continue;

      u.attackCooldown = Math.max(0, u.attackCooldown - SIM_DT);
      u.vx = 0;
      u.vy = 0;
      u.animState = 'idle';
      u.gatherKind = undefined;

      // Special: Vijayanagara Nayaka Howdah Elephant fires arrows WHILE MOVING!
      if (def.firesWhileMoving && u.attackCooldown <= 0 && (u.order.type === 'move' || u.order.type === 'attack_move')) {
        const nearbyEnemy = this.findNearestEnemyUnit(player.id, u.x, u.y, def.range);
        if (nearbyEnemy) {
          this.performUnitAttack(player, u, nearbyEnemy, false);
        }
      }

      switch (u.order.type) {
        case 'idle': {
          this.handleIdleUnit(player, u);
          break;
        }
        case 'hold': {
          if (def.attack > 0) {
            const enemy = this.findNearestEnemyUnit(player.id, u.x, u.y, Math.max(def.range, 1.3));
            if (enemy && u.attackCooldown <= 0) {
              this.performUnitAttack(player, u, enemy, false);
            }
          }
          break;
        }
        case 'move': {
          const tx = u.order.targetX ?? u.x;
          const ty = u.order.targetY ?? u.y;
          this.followPathOrMove(player, u, tx, ty, 0.35, undefined, def);
          if (u.path.length === 0) {
            const dx = tx - u.x;
            const dy = ty - u.y;
            if (dx * dx + dy * dy < 0.4225) {
              u.order = { type: 'idle' };
            }
          }
          break;
        }
        case 'attack_move': {
          const aggroR = Math.max(def.vision + 2, def.range + 3.5, 10.5);
          const meta = this.getOrCreateNavMeta(u);
          let enemyU: UnitState | null = null;
          const scanAge = this.tick - (meta.chaseScanTick ?? -99);
          // Fast O(1) target lock persistence (10 ticks when engaged, 3 ticks scan cooldown when clear!)
          if (meta.chaseTargetId !== undefined && scanAge < 10) {
            const cached = this.units.get(meta.chaseTargetId);
            if (cached && cached.hp > 0 && !this.isAlly(player.id, cached.ownerId)) {
              const dx = cached.x - u.x;
              const dy = cached.y - u.y;
              if (dx * dx + dy * dy <= aggroR * aggroR) {
                enemyU = cached;
              }
            }
          }
          if (!enemyU && (meta.chaseTargetId !== undefined || scanAge >= 3)) {
            enemyU = this.findNearestEnemyUnit(player.id, u.x, u.y, aggroR);
            meta.chaseTargetId = enemyU?.id;
            meta.chaseScanTick = this.tick;
          }
          if (enemyU) {
            this.engageUnit(player, u, enemyU, def);
          } else {
            // Buildings are stationary -> scan for enemy buildings at 5 Hz while marching (4x fewer buildingHash queries!)
            const enemyB =
              ((this.tick + u.id) & 3) === 0
                ? this.findNearestEnemyBuilding(player.id, u.x, u.y, Math.max(def.vision, def.range + 2))
                : null;
            if (enemyB) {
              this.engageBuilding(player, u, enemyB);
            } else {
              const tx = u.order.targetX ?? u.x;
              const ty = u.order.targetY ?? u.y;
              this.followPathOrMove(player, u, tx, ty, 0.45, undefined, def);
              if (u.path.length === 0) {
                const dx = tx - u.x;
                const dy = ty - u.y;
                if (dx * dx + dy * dy < 0.64) {
                  u.order = { type: 'idle' };
                }
              }
            }
          }
          break;
        }
        case 'patrol': {
          this.handlePatrolUnit(player, u);
          break;
        }
        case 'attack_unit': {
          const target = u.order.targetId ? this.units.get(u.order.targetId) : undefined;
          if (!target || target.hp <= 0 || this.isAlly(player.id, target.ownerId)) {
            const nextEnemy = this.findNearestEnemyUnit(player.id, u.x, u.y, Math.max(def.vision + 3, 12.5));
            if (nextEnemy) {
              u.order.targetId = nextEnemy.id;
            } else {
              u.order = { type: 'idle' };
            }
          } else {
            this.engageUnit(player, u, target, def);
          }
          break;
        }
        case 'attack_building': {
          const target = u.order.targetId ? this.buildings.get(u.order.targetId) : undefined;
          if (!target || target.hp <= 0 || this.isAlly(player.id, target.ownerId)) {
            u.order = { type: 'idle' };
          } else {
            this.engageBuilding(player, u, target);
          }
          break;
        }
        case 'gather': {
          this.handleGatherUnit(player, u, def);
          break;
        }
        case 'herd_slaughter': {
          this.handleHerdSlaughter(player, u);
          break;
        }
        case 'build':
        case 'repair': {
          this.handleBuildOrRepair(player, u);
          break;
        }
        case 'heal': {
          this.handleHealer(player, u);
          break;
        }
        case 'convert': {
          this.handleConvertUnit(player, u);
          break;
        }
        case 'pickup_relic': {
          this.handleRelicCarrier(player, u);
          break;
        }
        case 'trade': {
          this.handleTradeCart(player, u);
          break;
        }
        case 'garrison': {
          this.handleGarrisonUnit(player, u);
          break;
        }
      }
    }

    // Mass-weighted soft separation so armies maintain crisp rank spacing without clumping
    this.applyUnitSeparation();

    // Clean up any units killed/slaughtered during this tick immediately
    for (let ui = 0, uLen = active.length; ui < uLen; ui++) {
      const u = active[ui];
      if (u.hp <= 0) {
        this.units.delete(u.id);
        this.unitNav.delete(u.id);
        this.unitNavArr[u.id] = undefined;
      }
    }
    for (const id of toDelete) {
      this.units.delete(id);
      this.unitNav.delete(id);
      this.unitNavArr[id] = undefined;
    }
  }

  private handleIdleUnit(player: PlayerState, u: UnitState): void {
    const def = UNITS[u.type];
    if (def.canHeal && this.tick % 6 === 0) {
      const wounded = this.findNearestWoundedAlly(player.id, u.x, u.y, 8.5);
      if (wounded) {
        u.order = { type: 'heal', targetId: wounded.id };
      }
      return;
    }
    if (def.canGather || def.canTrade || def.attack <= 0) return;

    // Responsive AoE-grade vicinity aggro at 5 Hz (alertNearbyAllies wakes instantly on any hit!)
    if (((this.tick + u.id) & 3) === 0) {
      const aggro = Math.max(def.range + 4.5, def.vision + 2.5, 11.5);
      const enemy = this.findNearestEnemyUnit(player.id, u.x, u.y, aggro);
      if (enemy) {
        u.order = { type: 'attack_unit', targetId: enemy.id };
        this.engageUnit(player, u, enemy);
        return;
      }
      const enemyB = this.findNearestEnemyBuilding(player.id, u.x, u.y, Math.max(def.range + 1.5, 6.0));
      if (enemyB) {
        this.engageBuilding(player, u, enemyB);
      }
    }
  }

  private handlePatrolUnit(player: PlayerState, u: UnitState): void {
    const def = UNITS[u.type];
    const enemyU = this.findNearestEnemyUnit(player.id, u.x, u.y, Math.max(def.vision + 1.5, def.range + 3, 10.5));
    if (enemyU && def.attack > 0) {
      this.engageUnit(player, u, enemyU);
      return;
    }
    const enemyB = this.findNearestEnemyBuilding(player.id, u.x, u.y, Math.max(def.range + 1, 5.5));
    if (enemyB && def.attack > 0) {
      this.engageBuilding(player, u, enemyB);
      return;
    }
    const leg = u.order.patrolLeg ?? 1;
    const gx = leg === 1 ? (u.order.patrolToX ?? u.x) : (u.order.patrolFromX ?? u.x);
    const gy = leg === 1 ? (u.order.patrolToY ?? u.y) : (u.order.patrolFromY ?? u.y);
    if (Math.hypot(gx - u.x, gy - u.y) <= 0.85) {
      u.order.patrolLeg = leg === 1 ? 0 : 1;
      u.path = [];
      return;
    }
    this.followPathOrMove(player, u, gx, gy, 0.55);
  }

  /** Monastery Vaidya Monk Conversion: chants with golden lotus aura to persuade an enemy unit to join your empire! */
  private handleConvertUnit(player: PlayerState, u: UnitState): void {
    const target = u.order.targetId ? this.units.get(u.order.targetId) : undefined;
    if (
      !target ||
      target.hp <= 0 ||
      target.ownerId === 0 ||
      this.isAlly(player.id, target.ownerId) ||
      target.isHero ||
      UNITS[target.type].domain === 'water'
    ) {
      u.convertProgress = 0;
      u.convertTargetId = undefined;
      u.order = { type: 'idle' };
      return;
    }
    const hasDevotion = player.techs.includes('dharma_devotion');
    const convRange = hasDevotion ? 9.5 : 7.5;
    const dist = Math.hypot(target.x - u.x, target.y - u.y);
    if (dist > convRange) {
      this.followPathOrMove(player, u, target.x, target.y, convRange - 0.8);
      return;
    }
    u.animState = 'heal';
    u.facing = Math.atan2(target.y - u.y, target.x - u.x);
    if (u.convertTargetId !== target.id) {
      u.convertTargetId = target.id;
      u.convertProgress = 0;
    }
    // Faster conversion with Dharma Devotion; Scouts/Light Cavalry resist conversion longer (classic AoE counter!)
    const isScoutResistant = target.type === 'sawar' || target.type === 'mavala';
    const baseSec = (hasDevotion ? 3.8 : 5.4) * (isScoutResistant ? 1.55 : 1.0);
    u.convertProgress = (u.convertProgress ?? 0) + SIM_DT / baseSec;

    if (this.tick % 16 === u.id % 16) {
      this.addEffect({
        kind: 'convert_beam',
        x: target.x,
        y: target.y,
        radius: 0.9,
        duration: 0.7,
        color: '#ffe066',
      });
      this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'bell', x: u.x, y: u.y });
    }

    if ((u.convertProgress ?? 0) >= 1.0) {
      target.ownerId = player.id;
      target.order = { type: 'idle' };
      target.path = [];
      u.convertProgress = 0;
      u.convertTargetId = undefined;
      u.order = { type: 'idle' };
      this.addEffect({
        kind: 'era_up',
        x: target.x,
        y: target.y,
        radius: 1.5,
        duration: 1.2,
        color: '#ffe066',
        label: `Converted ${UNITS[target.type].name}!`,
      });
      this.pushEvent({
        playerId: player.id,
        kind: 'relic_captured',
        sfx: 'bell',
        message: `Vaidya Monk converted an enemy ${UNITS[target.type].name}!`,
        x: target.x,
        y: target.y,
      });
    }
  }

  /** Rally ALL nearby idle or guarding allied soldiers within radius when an ally or building is attacked! */
  private alertNearbyAllies(
    defenderPlayerId: number,
    attackerPlayer: PlayerState,
    hitX: number,
    hitY: number,
    radius = 13.5,
  ): void {
    // Throttle redundant 27x27 rally scans per defender during intense skirmishes (still responds within 0.25s!)
    if (defenderPlayerId > 0 && defenderPlayerId < 64) {
      if (this.tick - this.lastRallyTickByPlayer[defenderPlayerId] < 5) return;
      this.lastRallyTickByPlayer[defenderPlayerId] = this.tick;
    }
    const defender = this.playerById[defenderPlayerId];
    if (!defender) return;
    const buf = this.scratchUnits2;
    const n = this.unitHash.queryInto(hitX, hitY, radius, buf);
    let attackerUnit: UnitState | null = null;
    let bestAttD2 = 11.5 * 11.5;
    const attId = attackerPlayer.id;
    for (let i = 0; i < n; i++) {
      const c = buf[i];
      if (c.hp <= 0 || c.ownerId !== attId) continue;
      const dx = c.x - hitX;
      const dy = c.y - hitY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestAttD2) {
        bestAttD2 = d2;
        attackerUnit = c;
      }
    }
    if (!attackerUnit) return;
    const targetId = attackerUnit.id;

    for (let i = 0; i < n; i++) {
      const ally = buf[i];
      if (ally.hp <= 0 || ally.order.type !== 'idle' || !this.isAlly(defenderPlayerId, ally.ownerId)) continue;
      const aDef = UNITS[ally.type];
      if (aDef.canGather || aDef.canTrade || aDef.isHerdable || aDef.isHuntable || aDef.attack <= 0) continue;
      ally.order = { type: 'attack_unit', targetId };
    }
  }

  /**
   * Living Herdable Sheep & Wild Chital Deer Simulation:
   * - Wild Gaia sheep convert to whichever empire scouts within 4.8 tiles (classic AoE II!)
   * - Unguarded owned sheep can be captured by enemy scouts!
   * - Wild Chital deer gently graze and bolt swiftly if startled by approaching troops!
   */
  private updateFaunaUnit(u: UnitState, def = UNITS[u.type]): void {
    u.vx = 0;
    u.vy = 0;
    u.animState = 'idle';

    // 1. Sheep Discovery / Capture Check (5 Hz -> snappy 0.2s Scout Cavalry claiming!)
    if (def.isHerdable && ((this.tick + u.id) & 3) === 0) {
      const nbBuf = this.scratchUnits;
      const nbLen = this.unitHash.queryInto(u.x, u.y, 6.4, nbBuf);
      if (u.ownerId === 0) {
        let closestOwner = 0;
        let closestD2 = 6.2 * 6.2;
        for (let i = 0; i < nbLen; i++) {
          const other = nbBuf[i];
          if (other.ownerId === 0 || other.hp <= 0) continue;
          const oDef = UNITS[other.type];
          if (oDef.isHerdable || oDef.isHuntable) continue;
          const dx = other.x - u.x;
          const dy = other.y - u.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < closestD2) {
            closestD2 = d2;
            closestOwner = other.ownerId;
          }
        }
        if (closestOwner > 0) {
          const newOwner = this.playerById[closestOwner];
          // Chain-claim this sheep AND all adjacent neutral sheep in the same flock (within 5.5 tiles)!
          let claimedCount = 0;
          for (let i = 0; i < nbLen; i++) {
            const member = nbBuf[i];
            if (member.hp <= 0 || member.ownerId !== 0 || !UNITS[member.type].isHerdable) continue;
            const dx = member.x - u.x;
            const dy = member.y - u.y;
            if (dx * dx + dy * dy > 30.25) continue;
            member.ownerId = closestOwner;
            member.order = { type: 'idle' };
            member.path = [];
            claimedCount++;
          }
          if (u.ownerId === 0) {
            u.ownerId = closestOwner;
            u.order = { type: 'idle' };
            u.path = [];
            claimedCount++;
          }
          this.addEffect({
            kind: 'sheep_convert',
            x: u.x,
            y: u.y,
            radius: 1.25,
            duration: 1.3,
            color: newOwner?.color ?? '#ffe066',
            label: claimedCount > 1 ? `Flock of ${claimedCount} Claimed!` : 'Sheep Claimed!',
          });
          this.pushEvent({
            playerId: closestOwner,
            kind: 'sfx',
            sfx: 'sheep',
            x: u.x,
            y: u.y,
            message:
              claimedCount > 1
                ? `Claimed ${claimedCount} Goshala Sheep! Select and move them anywhere like any unit.`
                : 'Claimed a Goshala Sheep! Select and move it anywhere like any unit.',
          });
        }
      } else {
        // Owned sheep can be stolen if enemy unit is within 3.3 tiles and NO ally/citadel guards within 5.2 tiles
        let allyGuarding = false;
        let thiefId = 0;
        let thiefD2 = 3.3 * 3.3;
        for (let i = 0; i < nbLen; i++) {
          const other = nbBuf[i];
          if (other.ownerId === 0 || other.hp <= 0 || other.id === u.id) continue;
          const oDef = UNITS[other.type];
          if (oDef.isHerdable || oDef.isHuntable) continue;
          if (this.isAlly(u.ownerId, other.ownerId)) {
            allyGuarding = true;
            break;
          }
          const dx = other.x - u.x;
          const dy = other.y - u.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < thiefD2) {
            thiefD2 = d2;
            thiefId = other.ownerId;
          }
        }
        if (!allyGuarding && thiefId > 0) {
          const nearAllyTC = this.hasNearbyBuilding(u.ownerId, u.x, u.y, 6.0, () => true);
          if (!nearAllyTC) {
            u.ownerId = thiefId;
            u.order = { type: 'idle' };
            u.path = [];
            this.addEffect({
              kind: 'sheep_convert',
              x: u.x,
              y: u.y,
              radius: 1.1,
              duration: 1.0,
              color: this.playerById[thiefId]?.color ?? '#ffe066',
              label: 'Flock Captured!',
            });
            this.pushEvent({ playerId: thiefId, kind: 'sfx', sfx: 'sheep', x: u.x, y: u.y });
          }
        }
      }
    }

    // 2. Wild Gaia Grazing & Startled Deer Fleeing
    if (u.ownerId === 0) {
      if (def.isHuntable && ((this.tick + u.id) & 3) === 0 && u.order.type === 'idle' && u.hp >= u.maxHp) {
        const nbBuf = this.scratchUnits;
        const nbLen = this.unitHash.queryInto(u.x, u.y, 3.3, nbBuf);
        let scarer: UnitState | null = null;
        for (let i = 0; i < nbLen; i++) {
          const o = nbBuf[i];
          if (o.ownerId > 0 && o.hp > 0 && !UNITS[o.type].isHerdable && !UNITS[o.type].isHuntable) {
            scarer = o;
            break;
          }
        }
        if (scarer) {
          const ang = Math.atan2(u.y - scarer.y, u.x - scarer.x);
          const fx = Math.max(2, Math.min(this.map.width - 2, u.x + Math.cos(ang) * 4.8));
          const fy = Math.max(2, Math.min(this.map.height - 2, u.y + Math.sin(ang) * 4.8));
          u.order = { type: 'move', targetX: fx, targetY: fy };
          u.path = [{ x: fx, y: fy }];
        }
      }
      if (u.order.type === 'idle' && this.tick % 90 === u.id % 90) {
        const ang = ((u.id * 73 + this.tick * 19) % 360) * (Math.PI / 180);
        const gx = Math.max(2, Math.min(this.map.width - 2, u.x + Math.cos(ang) * 1.4));
        const gy = Math.max(2, Math.min(this.map.height - 2, u.y + Math.sin(ang) * 1.4));
        if (this.nav.isWalkable(Math.floor(gx), Math.floor(gy), 0, 'land')) {
          u.order = { type: 'move', targetX: gx, targetY: gy };
          u.path = [{ x: gx, y: gy }];
        }
      }
      if (u.order.type === 'move' && u.order.targetX !== undefined && u.order.targetY !== undefined) {
        const dx = u.order.targetX - u.x;
        const dy = u.order.targetY - u.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.35) {
          u.order = { type: 'idle' };
          u.path = [];
        } else {
          const moveSpd = def.isHuntable && u.hp < u.maxHp ? def.speed * 0.82 : def.speed;
          const step = Math.min(d, moveSpd * SIM_DT);
          const nx = u.x + (dx / d) * step;
          const ny = u.y + (dy / d) * step;
          if (this.nav.isWalkable(Math.floor(nx), Math.floor(ny), 0, 'land')) {
            u.vx = (nx - u.x) / SIM_DT;
            u.vy = (ny - u.y) / SIM_DT;
            u.x = nx;
            u.y = ny;
            u.facing = Math.atan2(dy, dx);
            u.animState = 'move';
          } else {
            u.order = { type: 'idle' };
          }
        }
      }
    }
  }

  /**
   * True Kisan Sheep Herding & Hunting:
   * - If the target is a Sheep farther than 4.4 tiles from your nearest Rajadhani Town Center,
   *   the Kisan runs over, calls the entire nearby flock, and HERDS them smoothly all the way
   *   beneath the Rajadhani TC before slaughtering/butchering for fast zero-walk Food!
   * - Once under the TC (<= 4.4 tiles), or for wild Chital Deer, converts cleanly into a harvestable Carcass!
   */
  private handleHerdSlaughter(player: PlayerState, u: UnitState): void {
    const animal = u.order.targetId ? this.units.get(u.order.targetId) : undefined;
    if (!animal || animal.hp <= 0) {
      const carcass = this.findNearestResourceByKind(u.x, u.y, 4.8, 'carcass');
      if (carcass) {
        u.order = { type: 'gather', targetId: carcass.id };
        u.lastGatherResource = 'food';
        return;
      }
      this.assignSmartNextResource(player, u, 'food');
      return;
    }

    const aDef = UNITS[animal.type];
    const dist = Math.hypot(animal.x - u.x, animal.y - u.y);

    // === TRUE SHEPHERD HERDING TO TOWN CENTER ===
    if (aDef.isHerdable) {
      const tc = this.findNearestFriendlyBuilding(
        player.id,
        animal.x,
        animal.y,
        (b) => b.built && b.type === 'rajadhani',
      );
      if (tc) {
        const tcX = tc.tileX + tc.size * 0.5;
        const tcY = tc.tileY + tc.size * 0.5;
        const penX = tcX + 1.85;
        const penY = tcY + 1.85;
        const sheepDistToTc = Math.hypot(animal.x - tcX, animal.y - tcY);

        if (sheepDistToTc > 4.4) {
          // 1. Kisan runs up to the flock first
          if (dist > 2.35) {
            this.followPathOrMove(player, u, animal.x, animal.y, 1.8);
            return;
          }
          // 2. Claim neutral sheep if needed, then herd this sheep + nearby flock smoothly to the Rajadhani TC!
          if (animal.ownerId === 0) {
            animal.ownerId = player.id;
          }
          const alreadyHeadingHome =
            animal.order.type === 'move' &&
            animal.order.targetX !== undefined &&
            animal.order.targetY !== undefined &&
            Math.hypot(animal.order.targetX - tcX, animal.order.targetY - tcY) <= 4.0;

          if (!alreadyHeadingHome) {
            const flock: UnitState[] = [animal];
            const nearby = this.unitHash.queryRadius(animal.x, animal.y, 4.2);
            for (const other of nearby) {
              if (
                other.id !== animal.id &&
                other.hp > 0 &&
                UNITS[other.type].isHerdable &&
                (other.ownerId === 0 || other.ownerId === player.id) &&
                other.order.type === 'idle'
              ) {
                other.ownerId = player.id;
                flock.push(other);
              }
            }
            const slots = this.nav.computeFormationSlots(flock, penX, penY, player.team, 'land');
            for (const sh of flock) {
              const slot = slots.get(sh.id) ?? { x: penX, y: penY };
              sh.order = { type: 'move', targetX: slot.x, targetY: slot.y };
              sh.path = this.nav.findPath(sh.x, sh.y, slot.x, slot.y, player.team, 4000, false, 'land');
            }
            this.addEffect({
              kind: 'sheep_convert',
              x: animal.x,
              y: animal.y,
              radius: 1.25,
              duration: 1.2,
              color: '#ffe88a',
              label: flock.length > 1 ? `Herding ${flock.length} Sheep to Citadel` : 'Herding to Citadel',
            });
            this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'sheep', x: animal.x, y: animal.y });
          }

          // 3. Kisan escorts the flock steadily back toward the Rajadhani TC!
          this.followPathOrMove(player, u, animal.x, animal.y, 1.35);
          return;
        }
      }
    }

    const killRange = aDef.isHuntable ? 4.6 : 1.15;
    if (dist > killRange) {
      this.followPathOrMove(player, u, animal.x, animal.y, killRange * 0.85);
      return;
    }

    // === AUTHENTIC MULTI-SHOT CHITAL DEER HUNTING ===
    // Wild deer take 2 throwing javelin shots (9 dmg vs 18 HP) and bolt ~4.2 tiles after the first hit before dropping!
    if (aDef.isHuntable && animal.hp > 9) {
      u.facing = Math.atan2(animal.y - u.y, animal.x - u.x);
      if (u.attackCooldown <= 0) {
        u.attackCooldown = 0.9;
        u.animState = 'attack';
        u.lastAttackTime = this.timeSec;
        u.lastAttackX = animal.x;
        u.lastAttackY = animal.y;
        animal.hp = Math.max(0, animal.hp - 9);
        animal.lastHitTime = this.timeSec;
        this.spawnProjectile({
          ownerId: player.id,
          kind: 'javelin',
          startX: u.x,
          startY: u.y,
          targetX: animal.x,
          targetY: animal.y,
          speed: 14.5,
          damage: 0,
          splashRadius: 0,
          bonusVs: {},
        });
        this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'bow', x: u.x, y: u.y });
        this.addEffect({
          kind: 'blood_splat',
          x: animal.x,
          y: animal.y,
          radius: 0.32,
          duration: 0.55,
          color: '#9e1c16',
        });
        // Startled wounded deer bounds ~4.2 tiles away across the clearing before hunter lands the 2nd shot!
        const fleeAng = Math.atan2(animal.y - u.y, animal.x - u.x) + ((animal.id % 3) - 1) * 0.35;
        const fx = Math.max(2, Math.min(this.map.width - 2, animal.x + Math.cos(fleeAng) * 4.2));
        const fy = Math.max(2, Math.min(this.map.height - 2, animal.y + Math.sin(fleeAng) * 4.2));
        animal.order = { type: 'move', targetX: fx, targetY: fy };
        animal.path = [{ x: fx, y: fy }];
      }
      return;
    }

    // Final hunting shot or sheep slaughter -> convert cleanly into a sculpted fallen carcass!
    if (aDef.isHuntable) {
      u.facing = Math.atan2(animal.y - u.y, animal.x - u.x);
      if (u.attackCooldown > 0) return;
      u.attackCooldown = 0.9;
      u.animState = 'attack';
      u.lastAttackTime = this.timeSec;
      this.spawnProjectile({
        ownerId: player.id,
        kind: 'javelin',
        startX: u.x,
        startY: u.y,
        targetX: animal.x,
        targetY: animal.y,
        speed: 14.5,
        damage: 0,
        splashRadius: 0,
        bonusVs: {},
      });
    }
    const foodAmount = aDef.carcassFood ?? 120;
    const carcassId = this.nextEntityId++;
    const carcass: ResourceNode = {
      id: carcassId,
      kind: 'carcass',
      resourceType: 'food',
      x: animal.x,
      y: animal.y,
      amount: foodAmount,
      maxAmount: foodAmount,
      sourceAnimal: animal.type === 'deer' ? 'deer' : 'sheep',
    };
    this.resources.set(carcassId, carcass);
    this.resourceVersion++;
    animal.hp = 0;

    // Retarget this Kisan AND any other friendly Kisans heading for this same sheep/deer!
    for (const ally of this.units.values()) {
      if (
        ally.ownerId === player.id &&
        ally.order.type === 'herd_slaughter' &&
        ally.order.targetId === animal.id
      ) {
        ally.order = { type: 'gather', targetId: carcassId };
        ally.lastGatherResource = 'food';
        ally.path = [];
      }
    }

    if (aDef.isHuntable) {
      this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'bow', x: u.x, y: u.y });
    }
    this.addEffect({
      kind: 'slash',
      x: carcass.x,
      y: carcass.y,
      radius: 0.45,
      duration: 0.3,
      color: '#ffded0',
    });
  }

  private findNearestResourceByKind(
    x: number,
    y: number,
    radius: number,
    kind: ResourceNode['kind'],
  ): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = radius;
    for (const r of this.resources.values()) {
      if (r.kind !== kind || r.amount <= 0) continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private handleGatherUnit(player: PlayerState, u: UnitState, uDef = UNITS[u.type]): void {
    const isBoat = !!uDef.isFishGatherer;
    const carryCap = isBoat
      ? 18
      : (this.playerTechMask[player.id] & TECH_BIT.ayyavole_guilds) !== 0
        ? 16
        : 12;

    // Returning to drop-off (Bandar Dock for Fishing Boats, Rajadhani/Dhanagar/Baoli/Karkhana for Kisans!)
    if (u.returningToDropoff || u.carryAmount >= carryCap) {
      u.returningToDropoff = true;
      const rType = u.carryType ?? u.lastGatherResource ?? 'food';
      const explicitDropoff =
        u.order.dropoffBuildingId !== undefined
          ? this.buildings.get(u.order.dropoffBuildingId)
          : undefined;
      const dropoff =
        explicitDropoff &&
        explicitDropoff.hp > 0 &&
        explicitDropoff.built &&
        this.isAlly(player.id, explicitDropoff.ownerId)
          ? explicitDropoff
          : isBoat
            ? this.findNearestFriendlyBuilding(
                player.id,
                u.x,
                u.y,
                (b) => b.built && !!BUILDINGS[b.type].isDock,
              )
            : this.findNearestDropoff(player.id, u.x, u.y, rType);
      if (!dropoff) {
        u.order = { type: 'idle' };
        return;
      }
      // Cache chosen dropoff building so returning villagers don't re-scan every building every tick!
      u.order.dropoffBuildingId = dropoff.id;
      const dx = dropoff.tileX + dropoff.size / 2;
      const dy = dropoff.tileY + dropoff.size / 2;
      // Drop off smoothly at the NEAREST wall perimeter of the Granary/Citadel/Karkhana (ZERO corner jam!)
      const nearX = Math.max(dropoff.tileX, Math.min(dropoff.tileX + dropoff.size, u.x));
      const nearY = Math.max(dropoff.tileY, Math.min(dropoff.tileY + dropoff.size, u.y));
      const ex = nearX - u.x;
      const ey = nearY - u.y;
      const dropEdgeRange = isBoat ? 1.65 : 0.72;
      if (ex * ex + ey * ey <= dropEdgeRange * dropEdgeRange) {
        if (u.carryAmount > 0 && u.carryType) {
          const deposited = Math.round(u.carryAmount);
          const depType = u.carryType;
          player.resources[depType] += u.carryAmount;
          player.stats.resourcesGathered[depType] += u.carryAmount;
          u.carryAmount = 0;
          if (deposited >= 1) {
            const resMeta: Record<ResourceType, { color: string; tag: string }> = {
              food: { color: '#f6c85f', tag: isBoat ? 'Fish' : 'Anna' },
              wood: { color: '#9ee070', tag: 'Wood' },
              gold: { color: '#ffd94a', tag: 'Gold' },
              stone: { color: '#d8d4cc', tag: 'Stone' },
            };
            this.addEffect({
              kind: 'resource_dropoff',
              ownerId: player.id,
              x: dx,
              y: dy,
              radius: 0.5,
              duration: 1.25,
              color: resMeta[depType].color,
              label: `+${deposited} ${resMeta[depType].tag}`,
            });
          }
        }
        u.returningToDropoff = false;
        u.order.dropoffBuildingId = undefined;
        u.path = [];
        if (u.order.targetId === undefined && u.order.secondaryBuildingId === undefined) {
          u.order = { type: 'idle' };
          return;
        }
        // Refresh clean open perimeter slot when heading back out to work!
        if (!isBoat && u.order.secondaryBuildingId === undefined && u.order.targetId !== undefined) {
          const prevNode = this.resources.get(u.order.targetId);
          if (prevNode && prevNode.amount > 0 && prevNode.kind !== 'carcass') {
            const bestNode = this.pickBalancedGatherNode(player, u, prevNode);
            const slot = this.computeGatherWorkSlot(bestNode, u, player.team);
            u.order.targetId = bestNode.id;
            u.order.targetX = slot.x;
            u.order.targetY = slot.y;
          }
        }
      } else {
        this.followPathOrMove(player, u, nearX, nearY, Math.max(0.35, dropEdgeRange - 0.15));
      }
      return;
    }

    // Farming a Khet Farm building — Kisan walks directly ONTO the plowed crop rows to hoe & reap!
    if (u.order.secondaryBuildingId !== undefined) {
      const farm = this.buildings.get(u.order.secondaryBuildingId);
      if (!farm || farm.hp <= 0 || !farm.built) {
        u.order = { type: 'idle' };
        return;
      }
      const fx = farm.tileX + farm.size / 2;
      const fy = farm.tileY + farm.size / 2;
      // Gently patrol between two spots inside the plowed furrows every ~7 seconds like AoE II/IV!
      const furrowPhase = Math.floor((this.timeSec + (u.id % 5)) / 7.2) % 2;
      const workX = fx + (furrowPhase === 0 ? -0.32 : 0.32);
      const workY = fy + (furrowPhase === 0 ? -0.22 : 0.22);
      if (Math.hypot(workX - u.x, workY - u.y) > 0.72) {
        this.followPathOrMove(player, u, workX, workY, 0.45);
        return;
      }

      const civ = CIVILIZATIONS[player.civ];
      const hasEri = (this.playerTechMask[player.id] & TECH_BIT.eri_hydraulics) !== 0;
      const auraRadius = hasEri ? 9.5 : 7.5;
      let hasBaoli = false;
      const bCount = this.buildingHash.queryInto(fx, fy, auraRadius, this.scratchBlds);
      for (let bi = 0; bi < bCount; bi++) {
        const b = this.scratchBlds[bi].b;
        if (b.built && b.hp > 0 && b.type === 'baoli' && this.isAlly(player.id, b.ownerId)) {
          hasBaoli = true;
          break;
        }
      }
      let rate = 1.05 * this.paceMult;
      if (hasBaoli) rate *= 1 + civ.bonuses.eriFarmBonus;
      if (hasEri) rate *= 1.25;

      const harvested = Math.min(rate * SIM_DT, farm.farmFoodLeft ?? 0);
      u.animState = 'gather';
      u.gatherKind = 'farm';
      u.facing = Math.atan2(fy - u.y, fx - u.x);
      if (harvested > 0) {
        u.carryType = 'food';
        u.carryAmount += harvested;
        farm.farmFoodLeft = (farm.farmFoodLeft ?? 0) - harvested;
      }

      if ((farm.farmFoodLeft ?? 0) <= 0.1) {
        if (player.autoReseedFarms && player.resources.wood >= 45) {
          player.resources.wood -= 45;
          farm.farmFoodLeft = BUILDINGS.farm.farmFoodAmount ?? 350;
        } else {
          this.buildings.delete(farm.id);
          u.returningToDropoff = u.carryAmount > 0;
          if (!u.returningToDropoff) {
            this.assignSmartNextResource(player, u, 'food');
          }
        }
      }
      return;
    }

    // Gathering a wild resource node (Tree, Gold Mine, Stone Quarry, Orchard, Carcass, or Fish Shoal!)
    const node = u.order.targetId ? this.resources.get(u.order.targetId) : undefined;
    if (!node || node.amount <= 0) {
      if (u.carryAmount > 0) {
        u.returningToDropoff = true;
      } else {
        this.assignSmartNextResource(player, u, u.lastGatherResource ?? (isBoat ? 'food' : 'wood'));
      }
      return;
    }

    // Tight physical contact radii so Kisans stand FLUSH against tree trunks, rock faces, shore fish & orchards!
    const gatherDist = isBoat
      ? 1.75
      : node.kind === 'shore_fish'
        ? 1.34
        : node.kind === 'gold_mine' || node.kind === 'stone_quarry'
          ? 1.15
          : node.kind === 'teak_forest'
            ? (node.felled ? 0.96 : 1.02)
            : node.kind === 'orchard'
              ? 1.00
              : node.kind === 'carcass'
                ? 0.88
                : 1.12;
    const gdx = node.x - u.x;
    const gdy = node.y - u.y;
    if (gdx * gdx + gdy * gdy > gatherDist * gatherDist) {
      // Navigate to this worker's assigned open perimeter work-slot around the resource (ZERO same-side crowding!)
      if (!isBoat && (u.order.targetX === undefined || u.order.targetY === undefined)) {
        const slot = this.computeGatherWorkSlot(node, u, player.team);
        u.order.targetX = slot.x;
        u.order.targetY = slot.y;
      }
      const hasSlot = !isBoat && u.order.targetX !== undefined && u.order.targetY !== undefined;
      let farFromSlot = false;
      if (hasSlot) {
        const sdx = u.order.targetX! - u.x;
        const sdy = u.order.targetY! - u.y;
        farFromSlot = sdx * sdx + sdy * sdy > 0.0256;
      }
      // Guarantee zero deadlock: if already standing on the slot yet still slightly outside gatherDist, step straight in!
      const gx = farFromSlot ? u.order.targetX! : node.x;
      const gy = farFromSlot ? u.order.targetY! : node.y;
      const stopR = farFromSlot ? 0.12 : Math.max(0.42, gatherDist - 0.18);
      this.followPathOrMove(player, u, gx, gy, stopR, undefined, uDef);
      return;
    }

    u.facing = Math.atan2(node.y - u.y, node.x - u.x);
    u.animState = 'gather';
    u.gatherKind = node.kind;
    u.lastGatherResource = node.resourceType;

    // AUTHENTIC MULTI-HIT TREE FELLING (AoE II / IV):
    // Standing trees take 3 rhythmic axe blows (~1.15s) that visibly shudder the 3D tree & spray woodchips,
    // before the entire towering tree topples over into a felled horizontal timber log!
    if (node.kind === 'teak_forest' && !node.felled) {
      const hitInterval = 0.52;
      if (node.lastHitTime === undefined || this.timeSec - node.lastHitTime >= hitInterval) {
        node.chopHits = (node.chopHits ?? 0) + 1;
        node.lastHitTime = this.timeSec;
        this.addEffect({
          kind: 'wood_chips',
          x: node.x - Math.cos(u.facing) * 0.18,
          y: node.y - Math.sin(u.facing) * 0.18,
          radius: 0.72,
          duration: 0.48,
          color: '#c98c4a',
        });
        if (node.chopHits >= 3) {
          node.felled = true;
          node.fellTime = this.timeSec;
          node.fallAngle = u.facing + 0.35;
          // O(1) incremental tile unblock — ZERO full-map nav rebuild or flow-field flush!
          this.nav.unblockResourceTile(Math.floor(node.x), Math.floor(node.y));
          this.addEffect({
            kind: 'tree_fall',
            x: node.x,
            y: node.y,
            radius: 1.45,
            duration: 1.05,
            color: '#6ca848',
          });
          this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'tree_fall', x: node.x, y: node.y });
        } else {
          this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'chop', x: node.x, y: node.y });
        }
      }
      return;
    }

    // Periodic physical work feedback: flying woodchips, metallic pickaxe sparks, or net water splashes!
    if (this.tick % 14 === u.id % 14) {
      node.lastHitTime = this.timeSec;
      if (node.kind === 'teak_forest') {
        this.addEffect({
          kind: 'wood_chips',
          x: node.x,
          y: node.y,
          radius: 0.65,
          duration: 0.45,
          color: '#c98c4a',
        });
      } else if (node.kind === 'gold_mine' || node.kind === 'stone_quarry') {
        this.addEffect({
          kind: 'mine_sparks',
          x: node.x - Math.cos(u.facing) * 0.25,
          y: node.y - Math.sin(u.facing) * 0.25,
          radius: 0.72,
          duration: 0.42,
          color: node.kind === 'gold_mine' ? '#ffe56b' : '#eef2f5',
        });
      } else if (node.kind === 'fish_shoal' || node.kind === 'shore_fish') {
        this.addEffect({
          kind: 'water_splash',
          x: node.x,
          y: node.y,
          radius: node.kind === 'shore_fish' ? 0.72 : 1.0,
          duration: 0.75,
          color: '#d8f6ff',
        });
      }
    }

    const civ = CIVILIZATIONS[player.civ];
    let rate =
      node.kind === 'carcass'
        ? 1.48 // Herdable sheep & hunted deer butcher fastest (authentic AoE II!)
        : node.kind === 'fish_shoal'
          ? 1.38
          : node.kind === 'shore_fish'
            ? 1.34 // Authentic AoE II fast riverbank shore-fishing!
            : node.resourceType === 'food'
              ? 1.1
              : node.resourceType === 'wood'
                ? 0.95
                : node.resourceType === 'gold'
                  ? 0.9 * civ.bonuses.goldGatherMultiplier
                  : 0.85;
    rate *= this.paceMult;

    const amount = Math.min(rate * SIM_DT, node.amount);
    if (u.carryType && u.carryType !== node.resourceType) {
      u.carryAmount = 0;
    }
    u.carryType = node.resourceType;
    u.carryAmount += amount;
    node.amount -= amount;

    if (node.amount <= 0.1) {
      this.resources.delete(node.id);
      this.resourceVersion++;
      if (
        node.kind === 'teak_forest' ||
        node.kind === 'orchard' ||
        node.kind === 'gold_mine' ||
        node.kind === 'stone_quarry'
      ) {
        this.nav.unblockResourceTile(Math.floor(node.x), Math.floor(node.y));
      }
      if (u.carryAmount > 0) {
        u.returningToDropoff = true;
      } else {
        this.assignSmartNextResource(player, u, node.resourceType);
      }
    }
  }

  private assignSmartNextResource(
    player: PlayerState,
    u: UnitState,
    preferredType: ResourceType,
  ): void {
    const isBoat = !!UNITS[u.type].isFishGatherer;
    if (isBoat) {
      const fish =
        this.findNearestResourceByKind(u.x, u.y, 26, 'fish_shoal') ??
        this.findNearestResourceByKind(u.x, u.y, 26, 'shore_fish');
      if (fish) {
        u.order = { type: 'gather', targetId: fish.id };
        u.lastGatherResource = 'food';
        u.path = this.nav.findPath(u.x, u.y, fish.x, fish.y, player.team, 6000, false, 'water');
      } else {
        u.order = { type: 'idle' };
      }
      return;
    }

    if (preferredType === 'food') {
      // 1. Check nearby unharvested carcass first!
      const carcass = this.findNearestResourceByKind(u.x, u.y, 6.5, 'carcass');
      if (carcass) {
        u.order = { type: 'gather', targetId: carcass.id };
        u.path = this.nav.findPath(u.x, u.y, carcass.x, carcass.y, player.team);
        return;
      }
      // 2. Auto-chain to next friendly herdable Sheep waiting right beneath the Rajadhani TC!
      let nextSheep: UnitState | null = null;
      let sheepD = 7.5;
      for (const other of this.units.values()) {
        if (other.hp <= 0 || other.ownerId !== player.id || !UNITS[other.type].isHerdable) continue;
        const d = Math.hypot(other.x - u.x, other.y - u.y);
        if (d < sheepD) {
          sheepD = d;
          nextSheep = other;
        }
      }
      if (nextSheep) {
        u.order = { type: 'herd_slaughter', targetId: nextSheep.id };
        u.lastGatherResource = 'food';
        u.path = this.nav.findPath(u.x, u.y, nextSheep.x, nextSheep.y, player.team);
        return;
      }
      // 3. Check nearby friendly farms
      const farm = this.findNearestFriendlyBuilding(
        player.id,
        u.x,
        u.y,
        (b) => Boolean(b.built && BUILDINGS[b.type].isFarm && (b.farmFoodLeft ?? 0) > 10),
      );
      if (farm && Math.hypot(farm.tileX - u.x, farm.tileY - u.y) < 10) {
        u.order = { type: 'gather', targetId: farm.id, secondaryBuildingId: farm.id };
        u.path = this.nav.findPath(
          u.x,
          u.y,
          farm.tileX + farm.size / 2,
          farm.tileY + farm.size / 2,
          player.team,
        );
        return;
      }
    }

    // Load-balanced next resource selection so Kisans fan out cleanly across adjacent bushes/trees/veins!
    const candidates: ResourceNode[] = [];
    for (const r of this.resources.values()) {
      if (r.kind === 'relic' || r.kind === 'fish_shoal' || r.amount <= 0) continue;
      if (r.resourceType !== preferredType) continue;
      if (Math.hypot(r.x - u.x, r.y - u.y) < 11) {
        candidates.push(r);
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y));
      const best = this.pickBalancedGatherNode(player, u, candidates[0]);
      const slot = this.computeGatherWorkSlot(best, u, player.team);
      u.order = { type: 'gather', targetId: best.id, targetX: slot.x, targetY: slot.y };
      u.path = this.nav.findPath(u.x, u.y, slot.x, slot.y, player.team);
    } else {
      u.order = { type: 'idle' };
    }
  }

  /** Estimate how many workers can comfortably stand around a resource without crowding boxed walls. */
  private getResourceWorkerCapacity(r: ResourceNode, team: number): number {
    if (r.kind === 'carcass' || r.kind === 'cattle') return 4;
    const probeR = r.kind === 'gold_mine' || r.kind === 'stone_quarry' ? 0.92 : r.kind === 'shore_fish' ? 1.1 : 0.82;
    let openSlots = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = r.x + Math.cos(a) * probeR;
      const py = r.y + Math.sin(a) * probeR;
      if (this.nav.isWalkable(Math.floor(px), Math.floor(py), team, 'land')) {
        openSlots++;
      }
    }
    if (openSlots <= 2) return 1;
    if (openSlots <= 5) return 2;
    return r.kind === 'gold_mine' || r.kind === 'stone_quarry' ? 3 : 2;
  }

  /**
   * Smart AoE II:DE / AoE IV Multi-Node Gather Load Balancer:
   * Automatically distributes groups of villagers across nearby sibling bushes, trees, gold veins,
   * stone boulders, or shore fish so 6 Kisans NEVER dogpile onto a single cramped node!
   */
  private pickBalancedGatherNode(
    player: PlayerState,
    unit: UnitState,
    anchor: ResourceNode,
    extraReserved?: Map<number, number>,
  ): ResourceNode {
    // Count current friendly gatherers assigned to each resource node (excluding this unit)
    const assigned = new Map<number, number>();
    const active = this.activeUnitsBuf;
    if (active.length === this.units.size && active.length > 0) {
      for (let i = 0, len = active.length; i < len; i++) {
        const other = active[i];
        if (
          other.id === unit.id ||
          other.hp <= 0 ||
          other.ownerId !== player.id ||
          other.garrisonedInBuildingId !== undefined ||
          other.order.type !== 'gather' ||
          other.order.secondaryBuildingId !== undefined ||
          other.order.targetId === undefined
        ) {
          continue;
        }
        assigned.set(other.order.targetId, (assigned.get(other.order.targetId) ?? 0) + 1);
      }
    } else {
      for (const other of this.units.values()) {
        if (
          other.id === unit.id ||
          other.hp <= 0 ||
          other.ownerId !== player.id ||
          other.garrisonedInBuildingId !== undefined ||
          other.order.type !== 'gather' ||
          other.order.secondaryBuildingId !== undefined ||
          other.order.targetId === undefined
        ) {
          continue;
        }
        assigned.set(other.order.targetId, (assigned.get(other.order.targetId) ?? 0) + 1);
      }
    }
    if (extraReserved) {
      for (const [rid, cnt] of extraReserved) {
        assigned.set(rid, (assigned.get(rid) ?? 0) + cnt);
      }
    }

    const searchRadius = anchor.kind === 'teak_forest' ? 6.8 : 7.5;
    let bestNode = anchor;
    let bestScore = Infinity;

    const isSolidKind =
      anchor.kind === 'teak_forest' ||
      anchor.kind === 'gold_mine' ||
      anchor.kind === 'stone_quarry' ||
      anchor.kind === 'orchard';

    const evaluateCandidate = (cand: ResourceNode) => {
      if (cand.amount <= 0 || cand.kind !== anchor.kind) return;
      const dax = cand.x - anchor.x;
      const day = cand.y - anchor.y;
      const dAnchorSq = dax * dax + day * day;
      if (dAnchorSq > searchRadius * searchRadius) return;

      const cap = this.getResourceWorkerCapacity(cand, player.team);
      const count = assigned.get(cand.id) ?? 0;
      const dux = cand.x - unit.x;
      const duy = cand.y - unit.y;
      const dAnchor = Math.sqrt(dAnchorSq);
      const dUnit = Math.sqrt(dux * dux + duy * duy);
      const overCapPenalty = count >= cap ? 24 + (count - cap) * 14 : 0;
      const loadPenalty = (count / cap) * 5.2;
      const anchorBonus = cand.id === anchor.id && count < cap ? -0.9 : 0;
      const score = overCapPenalty + loadPenalty + dAnchor * 0.65 + dUnit * 0.25 + anchorBonus;

      if (score < bestScore) {
        bestScore = score;
        bestNode = cand;
      }
    };

    if (isSolidKind && !this.navDirty && this.tick > 0) {
      // O(1) spatial hash lookup (~6 local nodes instead of scanning 600+ map resources!)
      const rCnt = this.solidResourceHash.queryInto(anchor.x, anchor.y, searchRadius, this.scratchRes);
      if (rCnt > 1) {
        for (let i = 0; i < rCnt; i++) {
          const cand = this.scratchRes[i];
          if (this.resources.has(cand.id)) evaluateCandidate(cand);
        }
        evaluateCandidate(anchor);
      } else {
        for (const cand of this.resources.values()) evaluateCandidate(cand);
      }
    } else {
      for (const cand of this.resources.values()) {
        evaluateCandidate(cand);
      }
    }
    return bestNode;
  }

  /**
   * Compute an evenly-spaced walkable perimeter work-slot around a resource node so
   * workers sharing a bush, tree, vein, or carcass fan out cleanly around its open sides!
   */
  private computeGatherWorkSlot(node: ResourceNode, unit: UnitState, team: number): { x: number; y: number } {
    const slotR =
      node.kind === 'shore_fish'
        ? 1.02
        : node.kind === 'gold_mine' || node.kind === 'stone_quarry'
          ? 0.86
          : node.kind === 'carcass'
            ? 0.56
            : node.kind === 'teak_forest' && !node.felled
              ? 0.76
              : 0.74;

    const nbBuf = this.scratchUnits2;
    const nbCount = this.unitHash.queryInto(node.x, node.y, slotR + 1.1, nbBuf);
    let bestSlot: { x: number; y: number } | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + (node.id % 4) * 0.19;
      const sx = Math.max(0.5, Math.min(this.map.width - 0.5, node.x + Math.cos(ang) * slotR));
      const sy = Math.max(0.5, Math.min(this.map.height - 0.5, node.y + Math.sin(ang) * slotR));
      if (!this.nav.isWalkable(Math.floor(sx), Math.floor(sy), team, 'land')) continue;

      let crowdPenalty = 0;
      for (let j = 0; j < nbCount; j++) {
        const other = nbBuf[j];
        if (other.id === unit.id || other.hp <= 0) continue;
        const dOther = Math.hypot(other.x - sx, other.y - sy);
        if (dOther < 0.72) {
          crowdPenalty += (0.72 - dOther) * 14;
        }
        // Also penalize if another worker already reserved this exact slot!
        if (
          other.order.type === 'gather' &&
          other.order.targetId === node.id &&
          other.order.targetX !== undefined &&
          other.order.targetY !== undefined
        ) {
          const dSlot = Math.hypot(other.order.targetX - sx, other.order.targetY - sy);
          if (dSlot < 0.62) crowdPenalty += 10;
        }
      }

      const dUnit = Math.hypot(sx - unit.x, sy - unit.y);
      const score = crowdPenalty + dUnit * 0.55;
      if (score < bestScore) {
        bestScore = score;
        bestSlot = { x: sx, y: sy };
      }
    }
    return bestSlot ?? { x: node.x, y: node.y };
  }

  private handleBuildOrRepair(player: PlayerState, u: UnitState): void {
    const b = u.order.targetId ? this.buildings.get(u.order.targetId) : undefined;
    if (!b || b.hp <= 0) {
      u.order = { type: 'idle' };
      return;
    }
    const cx = b.tileX + b.size / 2;
    const cy = b.tileY + b.size / 2;
    // Exact perimeter contact distance so Kisans hammer RIGHT AGAINST the timber scaffolding & walls!
    const nearX = Math.max(b.tileX, Math.min(b.tileX + b.size, u.x));
    const nearY = Math.max(b.tileY, Math.min(b.tileY + b.size, u.y));
    const edgeDist = Math.hypot(nearX - u.x, nearY - u.y);
    if (edgeDist > 0.56) {
      this.followPathOrMove(player, u, nearX, nearY, 0.38);
      return;
    }

    const def = BUILDINGS[b.type];
    const civ = CIVILIZATIONS[player.civ];
    u.animState = 'build';
    u.facing = Math.atan2(nearY - u.y, nearX - u.x);
    const buildSpeed =
      this.paceMult * (def.isFortification ? civ.bonuses.fortificationBuildSpeed : 1);

    if (!b.built) {
      const delta = (SIM_DT * buildSpeed) / Math.max(1, def.buildTime);
      b.buildProgress = Math.min(1, b.buildProgress + delta);
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * delta);
      if (this.tick % 16 === u.id % 16) {
        this.addEffect({
          kind: 'build_dust',
          x: cx + ((u.id % 3) - 1) * 0.45,
          y: cy + (((u.id + 1) % 3) - 1) * 0.45,
          radius: 0.75,
          duration: 0.65,
          color: '#d8c5a2',
        });
      }
      if (b.buildProgress >= 1) {
        b.built = true;
        b.hp = b.maxHp;
        player.stats.buildingsBuilt++;
        if (def.isWonder) {
          const totalSec = this.pace === 'blitz' ? 120 : 200;
          if (!this.wonderCountdown) {
            this.wonderCountdown = {
              playerId: player.id,
              playerName: player.name,
              team: player.team,
              buildingId: b.id,
              civ: player.civ,
              wonderName: civ.wonderName,
              secondsLeft: totalSec,
              totalSeconds: totalSec,
            };
          }
          this.pushEvent({
            kind: 'era_advance',
            sfx: 'bell',
            message: `${player.name} completed the ${civ.wonderName}! Wonder Victory in ${totalSec}s!`,
            x: cx,
            y: cy,
          });
          this.addEffect({
            kind: 'era_up',
            x: cx,
            y: cy,
            radius: 4.5,
            duration: 2.2,
            color: '#ffe066',
            label: `🏛 ${civ.wonderName} Stands!`,
          });
        } else {
          this.pushEvent({
            playerId: player.id,
            kind: 'building_complete',
            sfx: 'build',
            message: `${def.name} completed.`,
            x: cx,
            y: cy,
          });
        }
        // Modern QoL: Smart villagers auto-gather & spread evenly after completing farm, granary, baoli, or resource camp!
        const allBuilders = Array.from(this.units.values()).filter(
          (ally) =>
            ally.ownerId === player.id &&
            ally.hp > 0 &&
            (ally.id === u.id || (ally.order.type === 'build' && ally.order.targetId === b.id)),
        );
        for (const builder of allBuilders) {
          if (def.isFarm) {
            if (builder.id === u.id) {
              builder.order = { type: 'gather', targetId: b.id, secondaryBuildingId: b.id };
              builder.lastGatherResource = 'food';
            } else {
              this.assignSmartNextResource(player, builder, 'food');
            }
          } else if (b.type === 'dhanagar' || b.type === 'baoli') {
            this.assignSmartNextResource(player, builder, 'food');
          } else if (b.type === 'karkhana') {
            const nearestRes = this.findNearestAnyResource(builder.x, builder.y, 12, ['wood', 'gold', 'stone']);
            if (nearestRes) {
              const best = this.pickBalancedGatherNode(player, builder, nearestRes);
              const slot = this.computeGatherWorkSlot(best, builder, player.team);
              builder.order = { type: 'gather', targetId: best.id, targetX: slot.x, targetY: slot.y };
              builder.lastGatherResource = best.resourceType;
              builder.path = this.nav.findPath(builder.x, builder.y, slot.x, slot.y, player.team);
            } else {
              builder.order = { type: 'idle' };
            }
          } else if (def.isWall || def.isGate) {
            // Auto-chain Kisans smoothly along continuous dragged Durga Wall / Gate lines!
            const nextWall = this.findNearestFriendlyBuilding(
              player.id,
              builder.x,
              builder.y,
              (nb) => Boolean(!nb.built && nb.hp > 0 && nb.id !== b.id && (BUILDINGS[nb.type].isWall || BUILDINGS[nb.type].isGate)),
            );
            if (nextWall && Math.hypot(nextWall.tileX + 0.5 - builder.x, nextWall.tileY + 0.5 - builder.y) <= 10.5) {
              builder.order = { type: 'build', targetId: nextWall.id };
              builder.path = this.nav.findPath(
                builder.x,
                builder.y,
                nextWall.tileX + nextWall.size * 0.5,
                nextWall.tileY + nextWall.size * 0.5,
                player.team,
              );
            } else {
              builder.order = { type: 'idle' };
            }
          } else {
            builder.order = { type: 'idle' };
          }
        }
      }
    } else {
      // Repairing damaged building
      if (b.hp >= b.maxHp) {
        u.order = { type: 'idle' };
        return;
      }
      b.hp = Math.min(b.maxHp, b.hp + 16 * SIM_DT * this.paceMult);
    }
  }

  private handleHealer(player: PlayerState, u: UnitState): void {
    const target = u.order.targetId ? this.units.get(u.order.targetId) : undefined;
    if (!target || target.hp <= 0 || target.hp >= target.maxHp || !this.isAlly(player.id, target.ownerId)) {
      const next = this.findNearestWoundedAlly(player.id, u.x, u.y, 8);
      if (next) {
        u.order.targetId = next.id;
      } else {
        u.order = { type: 'idle' };
      }
      return;
    }
    const dist = Math.hypot(target.x - u.x, target.y - u.y);
    if (dist > 4.5) {
      this.followPathOrMove(player, u, target.x, target.y, 3.8);
      return;
    }
    const rate = player.techs.includes('shoora_medicine') ? 13 : 8.5;
    u.animState = 'heal';
    u.facing = Math.atan2(target.y - u.y, target.x - u.x);
    target.hp = Math.min(target.maxHp, target.hp + rate * SIM_DT);
    if (this.tick % 20 === 0) {
      this.addEffect({
        kind: 'heal',
        x: target.x,
        y: target.y,
        radius: 0.7,
        duration: 0.6,
        color: '#6ce07a',
      });
    }
  }

  private handleRelicCarrier(player: PlayerState, u: UnitState): void {
    if (u.carryingRelicId !== undefined) {
      const temple = this.findNearestFriendlyBuilding(
        player.id,
        u.x,
        u.y,
        (b) => Boolean(b.built && BUILDINGS[b.type].isTemple),
      );
      if (!temple) {
        u.order = { type: 'idle' };
        return;
      }
      const tx = temple.tileX + temple.size / 2;
      const ty = temple.tileY + temple.size / 2;
      if (Math.hypot(tx - u.x, ty - u.y) <= temple.size * 0.65 + 1.1) {
        temple.garrisonedRelics++;
        this.resources.delete(u.carryingRelicId);
        this.resourceVersion++;
        u.carryingRelicId = undefined;
        u.order = { type: 'idle' };
        this.pushEvent({
          playerId: player.id,
          kind: 'relic_captured',
          sfx: 'bell',
          message: `${player.name} enshrined a Sacred Relic (+1.8 Gold/s)!`,
          x: tx,
          y: ty,
        });
      } else {
        this.followPathOrMove(player, u, tx, ty, 1.4);
      }
      return;
    }

    const node = u.order.targetId ? this.resources.get(u.order.targetId) : undefined;
    if (!node || node.kind !== 'relic' || node.carriedByUnitId !== undefined) {
      u.order = { type: 'idle' };
      return;
    }
    if (Math.hypot(node.x - u.x, node.y - u.y) <= 1.2) {
      node.carriedByUnitId = u.id;
      this.resourceVersion++;
      u.carryingRelicId = node.id;
      u.path = [];
    } else {
      this.followPathOrMove(player, u, node.x, node.y, 0.8);
    }
  }

  private handleTradeCart(player: PlayerState, u: UnitState): void {
    const targetB = u.order.targetId ? this.buildings.get(u.order.targetId) : undefined;
    const homeB = u.order.secondaryBuildingId
      ? this.buildings.get(u.order.secondaryBuildingId)
      : undefined;
    if (!targetB || targetB.hp <= 0 || !homeB || homeB.hp <= 0 || targetB.id === homeB.id) {
      u.order = { type: 'idle' };
      return;
    }
    const tx = targetB.tileX + targetB.size / 2;
    const ty = targetB.tileY + targetB.size / 2;
    if (Math.hypot(tx - u.x, ty - u.y) <= targetB.size * 0.65 + 1.1) {
      const hx = homeB.tileX + homeB.size / 2;
      const hy = homeB.tileY + homeB.size / 2;
      const routeDist = Math.hypot(tx - hx, ty - hy);
      const civ = CIVILIZATIONS[player.civ];
      const guildMult = player.techs.includes('ayyavole_guilds') ? 1.25 : 1.0;
      const gold = Math.max(
        12,
        Math.round(routeDist * 1.45 * civ.bonuses.tradeGoldMultiplier * guildMult),
      );
      player.resources.gold += gold;
      player.stats.resourcesGathered.gold += gold;
      player.stats.tradeGoldEarned += gold;
      this.addEffect({
        kind: 'chauth_gold',
        x: u.x,
        y: u.y,
        radius: 0.7,
        duration: 1.1,
        color: '#f2c94c',
        label: `+${gold}g`,
      });
      // Swap endpoints
      u.order.targetId = homeB.id;
      u.order.secondaryBuildingId = targetB.id;
      u.path = this.nav.findPath(u.x, u.y, hx, hy, player.team);
    } else {
      this.followPathOrMove(player, u, tx, ty, targetB.size * 0.55 + 0.8);
    }
  }

  private engageUnit(player: PlayerState, u: UnitState, target: UnitState, def = UNITS[u.type]): void {
    const effRange = this.getEffectiveRange(player, u, def);
    const dx = target.x - u.x;
    const dy = target.y - u.y;
    const maxR = effRange + UNITS[target.type].radius;
    const distSq = dx * dx + dy * dy;
    if (distSq > maxR * maxR) {
      const isMelee = !def.projectileKind || (def.meleeBackupAttack !== undefined && distSq < 10.24);
      if (isMelee) {
        this.tmpFlank.x = target.x;
        this.tmpFlank.y = target.y;
        this.tmpFlank.id = target.id;
        this.followPathOrMove(player, u, target.x, target.y, Math.max(0.55, effRange * 0.85), this.tmpFlank, def);
      } else {
        this.followPathOrMove(player, u, target.x, target.y, Math.max(0.55, effRange * 0.85), undefined, def);
      }
      return;
    }
    u.facing = Math.atan2(dy, dx);
    if (u.attackCooldown <= 0) {
      this.performUnitAttack(player, u, target, false);
    }
  }

  private engageBuilding(player: PlayerState, u: UnitState, target: BuildingState): void {
    const def = UNITS[u.type];
    const effRange = this.getEffectiveRange(player, u);
    const cx = target.tileX + target.size * 0.5;
    const cy = target.tileY + target.size * 0.5;
    const dx = cx - u.x;
    const dy = cy - u.y;
    const maxR = effRange + target.size * 0.58;
    if (dx * dx + dy * dy > maxR * maxR) {
      if (!def.projectileKind) {
        this.tmpFlank.x = cx;
        this.tmpFlank.y = cy;
        this.tmpFlank.id = undefined;
        this.followPathOrMove(player, u, cx, cy, effRange + target.size * 0.45, this.tmpFlank);
      } else {
        this.followPathOrMove(player, u, cx, cy, effRange + target.size * 0.45);
      }
      return;
    }
    u.facing = Math.atan2(dy, dx);
    if (u.attackCooldown <= 0) {
      this.performUnitAttack(player, u, target, true);
    }
  }

  private getEffectiveRange(player: PlayerState, u: UnitState, def = UNITS[u.type]): number {
    let range = def.range;
    const tMask = this.playerTechMask[player.id];
    if (
      (tMask & TECH_BIT.composite_bowcraft) !== 0 &&
      (def.projectileKind === 'arrow' || def.projectileKind === 'javelin')
    ) {
      range += 1.0;
    }
    if (u.type === 'manjaniq') {
      const mb = CIVILIZATIONS[player.civ].bonuses.manjaniqBonus;
      if (mb > 1) range *= 1.2;
    } else if (u.type === 'cannon' || u.type === 'baan_cart') {
      range *= CIVILIZATIONS[player.civ].bonuses.topkhanaBonus;
    }
    return range;
  }

  private getEffectiveSpeed(player: PlayerState, u: UnitState, def = UNITS[u.type]): number {
    let speed = def.speed;
    const tMask = this.playerTechMask[player.id];

    if (
      (tMask & TECH_BIT.stirrup_barding) !== 0 &&
      (def.branch === 'ashvarohi' || def.branch === 'gajabala')
    ) {
      speed *= 1.1;
    }
    if (u.type === 'sawar' || u.type === 'horse_archer') {
      speed *= CIVILIZATIONS[player.civ].bonuses.bargirSpeedBonus;
    }
    if (def.forestHillAmbush) {
      const tile = this.getTileAt(u.x, u.y);
      if (tile && (tile.terrain === 'forest' || tile.terrain === 'hill' || tile.elevation >= 2)) {
        speed *= 1.3;
      }
    }
    if (u.abilityActiveUntil > this.timeSec) {
      if (def.ability === 'chakravyuha') speed *= 0.8;
      else if (def.ability === 'tulughma') speed *= 1.45;
      else if (def.ability === 'stampede') speed *= 1.4;
      else if (def.ability === 'ganimi_kava') speed *= 1.35;
    }
    return speed;
  }

  private performUnitAttack(
    player: PlayerState,
    u: UnitState,
    target: UnitState | BuildingState,
    isBuilding: boolean,
  ): void {
    const def = UNITS[u.type];
    const civ = CIVILIZATIONS[player.civ];
    const abilityActive = u.abilityActiveUntil > this.timeSec;

    // Determine melee vs ranged mode (handles dual-role Iqta Horseman & Nayaka Elephant!)
    const tx = isBuilding
      ? (target as BuildingState).tileX + (target as BuildingState).size / 2
      : (target as UnitState).x;
    const ty = isBuilding
      ? (target as BuildingState).tileY + (target as BuildingState).size / 2
      : (target as UnitState).y;
    const dist = Math.hypot(tx - u.x, ty - u.y);
    const useMelee = !def.projectileKind || (def.meleeBackupAttack !== undefined && dist <= 1.75);

    let dmg = useMelee && def.meleeBackupAttack ? def.meleeBackupAttack : def.attack;
    if (def.branch === 'gajabala') dmg *= civ.bonuses.elephantBonus;
    if (def.isGunpowder) dmg *= civ.bonuses.gunpowderDamageMult;
    if (u.type === 'manjaniq') dmg *= civ.bonuses.manjaniqBonus;

    // Tech upgrades
    const pTechMask = this.playerTechMask[player.id];
    if (useMelee) {
      if ((pTechMask & TECH_BIT.wootz_steel_1) !== 0) dmg += 2;
      if ((pTechMask & TECH_BIT.wootz_steel_2) !== 0) dmg += 3;
    } else if (def.projectileKind === 'arrow' || def.projectileKind === 'javelin') {
      if ((pTechMask & TECH_BIT.composite_bowcraft) !== 0) dmg += 2;
    }
    if (def.isGunpowder && (pTechMask & TECH_BIT.saltpeter_corning) !== 0) {
      dmg *= 1.25;
    }

    // Chola Velaikkarar Morale Aura (+15% attack for nearby friendly infantry)
    if (def.branch === 'padati' && this.unitHash.hasOwnerFlagInRadius(player.id, 2, u.x, u.y, 4.2)) {
      dmg *= 1.15;
    }

    // Rajput Marwari Lancer opening charge & outnumbered fury!
    if (u.chargeReady && useMelee) {
      dmg += u.type === 'marwari_lancer' ? 12 : 6;
      u.chargeReady = false;
    }
    if (def.outnumberedFury) {
      let friendlyCnt = 0;
      let enemyCnt = 0;
      const n = this.unitHash.queryInto(u.x, u.y, 5.2, this.scratchUnits);
      for (let i = 0; i < n; i++) {
        const other = this.scratchUnits[i];
        if (other.hp <= 0) continue;
        if (this.isAlly(player.id, other.ownerId)) friendlyCnt++;
        else enemyCnt++;
      }
      if (enemyCnt > friendlyCnt) dmg *= 1.25;
    }

    // Elevation high-ground bonus (+20% damage when attacking downhill!)
    const attackerTile = this.getTileAt(u.x, u.y);
    const targetTile = this.getTileAt(tx, ty);
    if (attackerTile && targetTile && attackerTile.elevation > targetTile.elevation) {
      dmg *= 1.2;
    }

    // Active tactical ability buffs
    let attackSpeed = def.attackSpeed;
    let splash = def.splashRadius ?? 0;
    if (abilityActive) {
      if (def.ability === 'chakravyuha') dmg *= 1.25;
      if (def.ability === 'tulughma') dmg *= 1.35;
      if (def.ability === 'stampede') {
        splash = Math.max(splash * 2, 2.4);
        if (isBuilding) dmg *= 1.35;
      }
      if (def.ability === 'baan_salvo') {
        attackSpeed *= 0.64;
        splash = Math.max(splash * 1.35, 1.5);
      }
      if (def.ability === 'ganimi_kava') dmg *= 1.4;
    }

    u.attackCooldown = attackSpeed;
    u.animState = 'attack';
    u.lastAttackTime = this.timeSec;
    u.lastAttackX = tx;
    u.lastAttackY = ty;
    const lootsChauth = civ.bonuses.chauthLootPerHit > 0;

    if (!useMelee && def.projectileKind) {
      if (def.isGunpowder || def.projectileKind === 'cannonball' || def.projectileKind === 'baan_rocket') {
        this.addEffect({
          kind: 'muzzle_flash',
          x: u.x + Math.cos(u.facing) * 0.45,
          y: u.y + Math.sin(u.facing) * 0.45,
          radius: def.projectileKind === 'cannonball' ? 1.1 : 0.65,
          duration: 0.35,
          color: def.projectileKind === 'baan_rocket' ? '#ff6a2b' : '#ffe299',
        });
      }
      const speedMap: Record<NonNullable<typeof def.projectileKind>, number> = {
        arrow: 14,
        javelin: 13,
        chakram: 13,
        bullet: 24,
        stone: 9.5,
        baan_rocket: 13.5,
        cannonball: 17,
        fire_stream: 12.5,
      };
      this.spawnProjectile({
        ownerId: player.id,
        kind: def.projectileKind,
        startX: u.x,
        startY: u.y,
        targetX: tx,
        targetY: ty,
        targetEntityId: target.id,
        targetIsBuilding: isBuilding,
        speed: speedMap[def.projectileKind],
        damage: dmg,
        splashRadius: splash,
        bonusVs: def.bonusVs,
        sourceUnitId: u.id,
        lootsChauth,
      });
      if (def.projectileKind === 'baan_rocket') {
        this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'rocket', x: u.x, y: u.y });
      } else if (def.projectileKind === 'cannonball' || def.projectileKind === 'bullet') {
        this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'cannon', x: u.x, y: u.y });
      } else if (def.projectileKind === 'fire_stream' && this.tick % 6 === 0) {
        this.pushEvent({ playerId: player.id, kind: 'sfx', sfx: 'fire', x: u.x, y: u.y });
      }
    } else {
      // Immediate melee hit (+ optional trample splash)
      if (isBuilding) {
        this.applyDamageToBuilding(player, target as BuildingState, dmg, def.bonusVs, true, lootsChauth);
      } else {
        this.applyDamageToUnit(player, target as UnitState, dmg, def.bonusVs, true, lootsChauth);
      }
      if (splash > 0) {
        const n = this.unitHash.queryInto(tx, ty, splash, this.scratchUnits);
        for (let i = 0; i < n; i++) {
          const v = this.scratchUnits[i];
          if (v.id === target.id || v.hp <= 0 || this.isAlly(player.id, v.ownerId)) continue;
          this.applyDamageToUnit(player, v, dmg * 0.55, def.bonusVs, true, false);
        }
      }
      if (def.branch === 'gajabala') {
        this.addEffect({
          kind: 'trample_wave',
          x: tx,
          y: ty,
          radius: Math.max(1.3, splash),
          duration: 0.45,
          color: '#d9b578',
        });
      }
      this.addEffect({
        kind: 'slash',
        x: tx,
        y: ty,
        radius: splash > 0 ? splash * 0.7 : 0.48,
        duration: 0.28,
        color: '#fff0b8',
      });
    }
  }

  private spawnProjectile(opts: {
    ownerId: number;
    kind: ProjectileState['kind'];
    startX: number;
    startY: number;
    targetX: number;
    targetY: number;
    targetEntityId?: number;
    targetIsBuilding?: boolean;
    speed: number;
    damage: number;
    splashRadius: number;
    bonusVs: Partial<Record<ArmorClass, number>>;
    sourceUnitId?: number;
    lootsChauth?: boolean;
  }): void {
    const dist = Math.max(0.2, Math.hypot(opts.targetX - opts.startX, opts.targetY - opts.startY));
    const duration = Math.max(0.12, dist / opts.speed);
    this.projectiles.push({
      id: this.nextEntityId++,
      ownerId: opts.ownerId,
      kind: opts.kind,
      x: opts.startX,
      y: opts.startY,
      startX: opts.startX,
      startY: opts.startY,
      targetX: opts.targetX,
      targetY: opts.targetY,
      targetEntityId: opts.targetEntityId,
      targetIsBuilding: opts.targetIsBuilding,
      progress: 0,
      duration,
      damage: opts.damage,
      splashRadius: opts.splashRadius,
      bonusVs: opts.bonusVs,
      sourceUnitId: opts.sourceUnitId,
      lootsChauth: opts.lootsChauth,
    });
  }

  private updateProjectiles(): void {
    const projs = this.projectiles;
    let write = 0;
    for (let i = 0, len = projs.length; i < len; i++) {
      const p = projs[i];
      p.progress += SIM_DT / p.duration;
      // Gently home onto moving target for crisp hit feel
      if (p.targetEntityId && !p.targetIsBuilding) {
        const tgt = this.units.get(p.targetEntityId);
        if (tgt && tgt.hp > 0) {
          p.targetX = tgt.x;
          p.targetY = tgt.y;
        }
      }
      const t = p.progress > 1 ? 1 : p.progress;
      p.x = p.startX + (p.targetX - p.startX) * t;
      p.y = p.startY + (p.targetY - p.startY) * t;

      if (p.progress >= 1) {
        this.resolveProjectileImpact(p);
      } else {
        if (write !== i) projs[write] = p;
        write++;
      }
    }
    projs.length = write;
  }

  private resolveProjectileImpact(p: ProjectileState): void {
    const attacker = this.playerById[p.ownerId];
    if (!attacker) return;

    if (p.targetIsBuilding && p.targetEntityId) {
      const b = this.buildings.get(p.targetEntityId);
      if (b && b.hp > 0 && !this.isAlly(p.ownerId, b.ownerId)) {
        this.applyDamageToBuilding(attacker, b, p.damage, p.bonusVs, false, !!p.lootsChauth);
      }
    } else if (p.targetEntityId) {
      const u = this.units.get(p.targetEntityId);
      if (u && u.hp > 0 && !this.isAlly(p.ownerId, u.ownerId)) {
        this.applyDamageToUnit(attacker, u, p.damage, p.bonusVs, false, !!p.lootsChauth);
      }
    }

    if (p.splashRadius > 0) {
      // Query slightly wider so large targets (War Elephants) whose body intersects the blast radius take splash!
      const n = this.unitHash.queryInto(p.targetX, p.targetY, p.splashRadius + 0.75, this.scratchUnits);
      for (let i = 0; i < n; i++) {
        const v = this.scratchUnits[i];
        if (v.id === p.targetEntityId || v.hp <= 0 || this.isAlly(p.ownerId, v.ownerId)) continue;
        const dx = v.x - p.targetX;
        const dy = v.y - p.targetY;
        const maxR = p.splashRadius + UNITS[v.type].radius * 0.7;
        if (dx * dx + dy * dy > maxR * maxR) continue;
        this.applyDamageToUnit(attacker, v, p.damage * 0.65, p.bonusVs, false, false);
      }
      this.addEffect({
        kind: p.kind === 'baan_rocket' ? 'baan_fire' : 'explosion',
        x: p.targetX,
        y: p.targetY,
        radius: p.splashRadius,
        duration: p.kind === 'baan_rocket' ? 0.85 : 0.55,
        color: p.kind === 'baan_rocket' ? '#ff5926' : '#ffaa3b',
      });
      if (p.kind === 'cannonball') {
        const impTile = this.getTileAt(p.targetX, p.targetY);
        const onWater = impTile && (impTile.terrain === 'water' || impTile.terrain === 'shallow');
        this.addEffect({
          kind: onWater ? 'water_splash' : 'crater',
          x: p.targetX,
          y: p.targetY,
          radius: onWater ? 1.55 : 1.05,
          duration: onWater ? 0.8 : 9.0,
          color: onWater ? '#e6faff' : '#2a2016',
        });
      }
    } else if (p.kind === 'fire_stream') {
      this.addEffect({
        kind: 'baan_fire',
        x: p.targetX,
        y: p.targetY,
        radius: 0.75,
        duration: 0.32,
        color: '#ff6a1f',
      });
    }
  }

  private applyDamageToUnit(
    attacker: PlayerState,
    victim: UnitState,
    baseDamage: number,
    bonusVs: Partial<Record<ArmorClass, number>>,
    isMelee: boolean,
    lootsChauth: boolean,
  ): void {
    const vDef = UNITS[victim.type];
    const vPlayer = this.playerById[victim.ownerId];
    if (!vPlayer) return;

    // Bonus damage by armor class
    let bonus = 0;
    for (let ci = 0; ci < vDef.armorClasses.length; ci++) {
      bonus += bonusVs[vDef.armorClasses[ci]] ?? 0;
    }

    // Calculate effective armor using O(1) tech bitmask!
    const vTechMask = this.playerTechMask[vPlayer.id];
    let armor = isMelee ? vDef.meleeArmor : vDef.pierceArmor;
    if (
      (vTechMask & TECH_BIT.lamellar_armor_1) !== 0 &&
      (vDef.branch === 'padati' || vDef.branch === 'ashvarohi')
    ) {
      armor += 2;
    }
    if ((vTechMask & TECH_BIT.lamellar_armor_2) !== 0) {
      armor += 2;
    }
    // Chakravyuha shield-wall (+6 armor)
    if (victim.abilityActiveUntil > this.timeSec && vDef.ability === 'chakravyuha') {
      armor += 6;
    }
    // Chola Velaikkarar morale aura (+2 armor for friendly infantry)
    if (vDef.branch === 'padati' && this.unitHash.hasOwnerFlagInRadius(vPlayer.id, 2, victim.x, victim.y, 4.2)) {
      armor += 2;
    }
    // Rajput / Maratha hill armor bonus
    const vCiv = CIVILIZATIONS[vPlayer.civ];
    const tile = this.getTileAt(victim.x, victim.y);
    if (tile && tile.elevation >= 2 && vCiv.bonuses.hillArmorBonus > 0) {
      armor += vCiv.bonuses.hillArmorBonus;
    }
    // Mughal Araba wagon-fort bonus armor for gunpowder units near friendly siege
    const hasArabaTech = (vTechMask & TECH_BIT.araba_doctrine) !== 0;
    if (
      vDef.isGunpowder &&
      (vCiv.bonuses.arabaArmorBonus > 0 || hasArabaTech) &&
      this.unitHash.hasOwnerFlagInRadius(vPlayer.id, 4, victim.x, victim.y, 5.2)
    ) {
      armor += vCiv.bonuses.arabaArmorBonus + (hasArabaTech ? 2 : 0);
    }

    // Ganimi Kava ambush evasion shimmer reduces incoming ranged damage by 30%
    let rawDmg = baseDamage + bonus;
    if (!isMelee && victim.abilityActiveUntil > this.timeSec && vDef.ability === 'ganimi_kava') {
      rawDmg *= 0.7;
    }

    const finalDmg = Math.max(1, rawDmg - armor);
    victim.hp -= finalDmg;
    victim.lastHitTime = this.timeSec;

    // Subtle battle blood burst on living land hits (never on ships or wooden siege engines!)
    if (
      vDef.domain !== 'water' &&
      vDef.branch !== 'yantra' &&
      finalDmg >= 3 &&
      (this.tick + victim.id) % 2 === 0
    ) {
      this.addEffect({
        kind: 'blood_splat',
        x: victim.x,
        y: victim.y,
        radius: vDef.branch === 'gajabala' ? 0.52 : 0.34,
        duration: 0.48,
        color: '#9c1814',
      });
    }

    // Maratha Chauth looting on enemy villagers or trade carts!
    if (lootsChauth && (vDef.canGather || vDef.canTrade)) {
      const loot = CIVILIZATIONS[attacker.civ].bonuses.chauthLootPerHit;
      this.grantChauthLoot(attacker, loot, victim.x, victim.y);
    }

    this.notifyUnderAttack(vPlayer.id, victim.x, victim.y);

    // Rally ENTIRE nearby allied army in the vicinity to fight back!
    this.alertNearbyAllies(vPlayer.id, attacker, victim.x, victim.y, 13.5);

    // Villager Self-Preservation: Idle/gathering Kisans flee to safety when raided,
    // BUT Kisans explicitly commanded to ATTACK stand their ground and fight!
    if (
      victim.hp > 0 &&
      victim.type === 'villager' &&
      victim.order.type !== 'garrison' &&
      victim.order.type !== 'attack_unit' &&
      victim.order.type !== 'attack_building' &&
      victim.order.type !== 'attack_move' &&
      (victim.fleeUntil ?? 0) < this.timeSec
    ) {
      victim.fleeUntil = this.timeSec + 3.2;
      const shelter = this.findNearestFriendlyBuilding(
        vPlayer.id,
        victim.x,
        victim.y,
        (sb) => this.canUnitGarrisonIn(victim, sb),
      );
      if (shelter && Math.hypot(shelter.tileX + shelter.size * 0.5 - victim.x, shelter.tileY + shelter.size * 0.5 - victim.y) <= 15) {
        victim.order = { type: 'garrison', targetId: shelter.id };
        victim.returningToDropoff = false;
        victim.path = this.nav.findPath(
          victim.x,
          victim.y,
          shelter.tileX + shelter.size * 0.5,
          shelter.tileY + shelter.size * 0.5,
          vPlayer.team,
          4000,
          false,
          'land',
        );
      } else {
        // Sprint 8 tiles directly away from nearby enemy attackers!
        const threat = this.findNearestEnemyUnit(vPlayer.id, victim.x, victim.y, 10);
        const awayAng = threat
          ? Math.atan2(victim.y - threat.y, victim.x - threat.x)
          : Math.atan2((shelter?.tileY ?? this.map.height * 0.5) - victim.y, (shelter?.tileX ?? this.map.width * 0.5) - victim.x);
        const runX = Math.max(2, Math.min(this.map.width - 2, victim.x + Math.cos(awayAng) * 8.2));
        const runY = Math.max(2, Math.min(this.map.height - 2, victim.y + Math.sin(awayAng) * 8.2));
        victim.order = { type: 'move', targetX: runX, targetY: runY };
        victim.returningToDropoff = false;
        victim.path = this.nav.findPath(victim.x, victim.y, runX, runY, vPlayer.team, 3000, false, 'land');
      }
    }

    if (victim.hp <= 0) {
      this.dropRelicIfCarried(victim);
      attacker.stats.unitsKilled++;
      vPlayer.stats.unitsLost++;
      this.addEffect({
        kind: 'unit_death',
        x: victim.x,
        y: victim.y,
        radius: vDef.radius * 1.45,
        duration: vDef.domain === 'water' ? 3.2 : 12.0,
        color: vPlayer.color,
        label: `${victim.type}|${victim.facing.toFixed(2)}`,
      });
    }
  }

  private applyDamageToBuilding(
    attacker: PlayerState,
    building: BuildingState,
    baseDamage: number,
    bonusVs: Partial<Record<ArmorClass, number>>,
    isMelee: boolean,
    lootsChauth: boolean,
  ): void {
    const bDef = BUILDINGS[building.type];
    const owner = this.players.get(building.ownerId);
    const armor = isMelee ? bDef.meleeArmor : bDef.pierceArmor;
    const bonus = bonusVs.building ?? 0;
    const finalDmg = Math.max(1, baseDamage + bonus - armor);
    building.hp -= finalDmg;
    building.lastHitTime = this.timeSec;

    const cx = building.tileX + building.size / 2;
    const cy = building.tileY + building.size / 2;

    // Maratha Chauth gold loot on enemy buildings!
    if (lootsChauth) {
      const loot = CIVILIZATIONS[attacker.civ].bonuses.chauthLootPerHit;
      this.grantChauthLoot(attacker, loot, cx, cy);
    }

    if (owner) {
      this.notifyUnderAttack(owner.id, cx, cy);
      this.alertNearbyAllies(owner.id, attacker, cx, cy, 14.5);
    }

    if (building.hp <= 0) {
      // Safely eject any garrisoned villagers/troops onto the ruins before destruction!
      this.ejectAllGarrisoned(building, false);
      // Release any garrisoned relics back onto the battlefield
      for (let i = 0; i < building.garrisonedRelics; i++) {
        const rid = this.nextEntityId++;
        this.resources.set(rid, {
          id: rid,
          kind: 'relic',
          resourceType: 'gold',
          x: cx + (i - 0.5) * 0.8,
          y: cy,
          amount: 1,
          maxAmount: 1,
        });
      }
      this.buildings.delete(building.id);
      this.navDirty = true;
      attacker.stats.buildingsRazed++;
      this.addEffect({
        kind: 'explosion',
        x: cx,
        y: cy,
        radius: building.size * 0.9,
        duration: 0.9,
        color: '#ff6e2e',
      });
    }
  }

  private grantChauthLoot(attacker: PlayerState, loot: number, x: number, y: number): void {
    attacker.resources.gold += loot;
    attacker.stats.resourcesGathered.gold += loot;
    attacker.stats.chauthLooted += loot;
    if (this.tick % 4 === 0) {
      this.addEffect({
        kind: 'chauth_gold',
        ownerId: attacker.id,
        x,
        y,
        radius: 0.6,
        duration: 0.9,
        color: '#ffd066',
        label: `+${loot} Chauth`,
      });
      this.pushEvent({ playerId: attacker.id, kind: 'sfx', sfx: 'coin', x, y });
    }
  }

  private notifyUnderAttack(playerId: number, x: number, y: number): void {
    const last = this.lastAttackAlertByPlayer.get(playerId) ?? -99;
    if (this.timeSec - last >= 10) {
      this.lastAttackAlertByPlayer.set(playerId, this.timeSec);
      this.pushEvent({
        playerId,
        kind: 'under_attack',
        sfx: 'nagara',
        message: 'Your forces are under attack!',
        x,
        y,
      });
      this.addEffect({
        kind: 'ping',
        x,
        y,
        radius: 2.5,
        duration: 2.0,
        color: '#ff4242',
      });
    }
  }

  private dropRelicIfCarried(u: UnitState): void {
    if (u.carryingRelicId === undefined) return;
    const node = this.resources.get(u.carryingRelicId);
    if (node) {
      node.carriedByUnitId = undefined;
      this.resourceVersion++;
      node.x = u.x;
      node.y = u.y;
    }
    u.carryingRelicId = undefined;
  }

  private getOrCreateNavMeta(u: UnitState): UnitNavMeta {
    let meta = this.unitNavArr[u.id];
    if (!meta) {
      meta = {
        pathGoalX: u.x,
        pathGoalY: u.y,
        navVersion: -1,
        smoothVx: 0,
        smoothVy: 0,
        lastCheckX: u.x,
        lastCheckY: u.y,
        stuckTicks: 0,
        detourSide: (u.id & 1) === 0 ? 1 : -1,
        lastRepathTick: -99,
      };
      this.unitNavArr[u.id] = meta;
      this.unitNav.set(u.id, meta);
    }
    return meta;
  }

  private clearUnitNavGroup(unitId: number): void {
    const meta = this.unitNavArr[unitId];
    if (meta) {
      meta.groupId = undefined;
      meta.flowGoalX = undefined;
      meta.flowGoalY = undefined;
      meta.stuckTicks = 0;
    }
  }

  /**
   * AAA RTS Navigation & Local Steering Controller:
   *  - Shared Dijkstra Flow Field sampling for multi-unit army marches (O(1) steering, zero dead-ends!)
   *  - Zero-Allocation Clearance-Aware A* + Supercover String-Pulling for individual/close paths
   *  - Predictive RVO Tangent-Flow Collision Avoidance + Deterministic Lane Splitting
   *  - Friendly Yielding (idle allies smoothly step out of gates & narrow passes)
   *  - Melee Combat Encirclement / Flank Orbiting around crowded targets
   *  - Cohesive Combined-Arms March Pacing + Axis-Decomposed Wall Sliding + Anti-Stuck Escalation
   */
  private followPathOrMove(
    player: PlayerState,
    u: UnitState,
    goalX: number,
    goalY: number,
    stopDist: number,
    flankTarget?: { x: number; y: number; id?: number },
    def = UNITS[u.type],
  ): void {
    const meta = this.getOrCreateNavMeta(u);
    const domain = def.domain ?? 'land';
    const rU = def.radius;
    const wide = rU >= 0.55;

    const dxGoal = goalX - u.x;
    const dyGoal = goalY - u.y;
    const distGoalSq = dxGoal * dxGoal + dyGoal * dyGoal;
    if (distGoalSq <= stopDist * stopDist) {
      u.path = [];
      meta.smoothVx *= 0.5;
      meta.smoothVy *= 0.5;
      meta.stuckTicks = 0;
      meta.groupId = undefined;
      meta.flowGoalX = undefined;
      meta.flowGoalY = undefined;
      meta.flowFieldRef = undefined;
      return;
    }
    const distGoal = Math.sqrt(distGoalSq);

    // Arrival flocking termination: if a move-ordered unit is already inside a crowded
    // destination cluster and blocked for >0.8s, gracefully settle into formation instead of shoving forever!
    if (u.order.type === 'move' && distGoal <= 1.85 && meta.stuckTicks >= 16) {
      u.path = [];
      u.order = { type: 'idle' };
      meta.stuckTicks = 0;
      meta.groupId = undefined;
      meta.flowGoalX = undefined;
      meta.flowGoalY = undefined;
      meta.flowFieldRef = undefined;
      return;
    }

    // 1. Resolve global navigation direction (Cached Flow Field ref vs. Zero-Alloc Clearance A*)
    let dirX = 0;
    let dirY = 0;
    let usedFlow = false;
    let hasDirectClear = false;

    const useFlow =
      !flankTarget &&
      meta.flowGoalX !== undefined &&
      meta.flowGoalY !== undefined &&
      distGoal > 5.2 &&
      meta.stuckTicks < 12;

    if (useFlow) {
      let ff = meta.flowFieldRef;
      if (
        !ff ||
        ff.navVersion !== this.nav.navVersion ||
        ff.team !== player.team ||
        ff.domain !== domain
      ) {
        ff = this.nav.getFlowField(meta.flowGoalX!, meta.flowGoalY!, player.team, domain);
        meta.flowFieldRef = ff;
      }
      if (this.nav.sampleFlowDirectionOut(ff, u.x, u.y, this.tmpFlowDir) && (this.tmpFlowDir.x !== 0 || this.tmpFlowDir.y !== 0)) {
        dirX = this.tmpFlowDir.x;
        dirY = this.tmpFlowDir.y;
        usedFlow = true;
      }
    }

    if (!usedFlow) {
      // Close-range direct approach (<= 1.65 tiles) or cached open-field corridor skips A*!
      const checkCorridorTick = u.path.length === 0 || ((this.tick + u.id) & 3) === 0;
      if (distGoal <= 1.65 && (u.order.type === 'gather' || u.order.type === 'build')) {
        hasDirectClear = true;
      } else if (distGoal <= 14) {
        const gdx = goalX - (meta.directClearGoalX ?? -999);
        const gdy = goalY - (meta.directClearGoalY ?? -999);
        if (
          meta.directClearNavVer === this.nav.navVersion &&
          this.tick - (meta.directClearTick ?? -99) < 8 &&
          gdx * gdx + gdy * gdy < 2.25
        ) {
          hasDirectClear = true;
        } else if (
          checkCorridorTick &&
          this.nav.hasClearCorridor(u.x, u.y, goalX, goalY, Math.max(0.32, rU), player.team, domain)
        ) {
          hasDirectClear = true;
          meta.directClearTick = this.tick;
          meta.directClearGoalX = goalX;
          meta.directClearGoalY = goalY;
          meta.directClearNavVer = this.nav.navVersion;
        }
      }

      if (hasDirectClear) {
        u.path = [];
        dirX = dxGoal / distGoal;
        dirY = dyGoal / distGoal;
      } else {
        let navChanged = meta.navVersion !== this.nav.navVersion;
        if (navChanged && u.path.length > 0) {
          // Verify whether any upcoming waypoint in u.path was actually obstructed by the map edit!
          // Prevents map-wide repath storms when an AI places a house 40 tiles away.
          let pathBlocked = false;
          const checkLimit = Math.min(u.path.length, 6);
          for (let wi = 0; wi < checkLimit; wi++) {
            const wp = u.path[wi];
            if (!this.nav.isWalkable(wp.x | 0, wp.y | 0, player.team, domain)) {
              pathBlocked = true;
              break;
            }
          }
          if (!pathBlocked) {
            meta.navVersion = this.nav.navVersion;
            navChanged = false;
          }
        }
        const gxDiff = goalX - meta.pathGoalX;
        const gyDiff = goalY - meta.pathGoalY;
        const goalShifted = gxDiff * gxDiff + gyDiff * gyDiff > 5.76;
        const repathInterval =
          u.path.length === 0 && meta.lastRepathTick >= 0
            ? 24
            : distGoal > 10
              ? 20
              : distGoal > 6
                ? 14
                : 9;
        const canRepath = this.tick - meta.lastRepathTick >= repathInterval;

        if (
          ((u.path.length === 0 && (canRepath || goalShifted)) || navChanged || (goalShifted && canRepath)) &&
          this.repathsThisTick < 4
        ) {
          // Verify straight corridor BEFORE launching full A* (eliminates ~60% of chase repaths on open plains!)
          if (
            distGoal <= 20 &&
            this.nav.hasClearCorridor(u.x, u.y, goalX, goalY, Math.max(0.32, rU), player.team, domain)
          ) {
            u.path = [];
            meta.directClearTick = this.tick;
            meta.directClearGoalX = goalX;
            meta.directClearGoalY = goalY;
            meta.directClearNavVer = this.nav.navVersion;
            dirX = dxGoal / distGoal;
            dirY = dyGoal / distGoal;
            hasDirectClear = true;
          } else {
            this.repathsThisTick++;
            const maxExp = distGoal < 12 ? 900 : distGoal < 26 ? 2400 : 6000;
            u.path = this.nav.findPath(u.x, u.y, goalX, goalY, player.team, maxExp, wide, domain);
            meta.pathGoalX = goalX;
            meta.pathGoalY = goalY;
            meta.navVersion = this.nav.navVersion;
            meta.lastRepathTick = this.tick;
          }
        }

        if (!hasDirectClear) {
          // Smooth waypoint lookahead & staggered corner skipping
          const allowSkipCheck = ((this.tick + u.id) & 3) === 0;
          while (u.path.length > 1) {
            const w0 = u.path[0];
            const d0x = w0.x - u.x;
            const d0y = w0.y - u.y;
            if (d0x * d0x + d0y * d0y < 0.3364) {
              u.path.shift();
              continue;
            }
            if (!allowSkipCheck) break;
            const w1 = u.path[1];
            const d1x = w1.x - u.x;
            const d1y = w1.y - u.y;
            if (
              d1x * d1x + d1y * d1y < 100 &&
              this.nav.hasClearCorridor(u.x, u.y, w1.x, w1.y, Math.max(0.32, rU), player.team, domain)
            ) {
              u.path.shift();
            } else {
              break;
            }
          }

          if (u.path.length === 1) {
            const d0x = u.path[0].x - u.x;
            const d0y = u.path[0].y - u.y;
            if (d0x * d0x + d0y * d0y < 0.1225) u.path.shift();
          }

          const wp = u.path[0];
          const dx = (wp ? wp.x : goalX) - u.x;
          const dy = (wp ? wp.y : goalY) - u.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1e-6) {
            const invD = 1 / Math.sqrt(dSq);
            dirX = dx * invD;
            dirY = dy * invD;
          } else {
            return;
          }
        }
      }
    }

    // 2. Direct SoA AAA ORCA-Lite Predictive Relative-Velocity Collision Avoidance + Friendly Yielding!
    // Recomputes at 5 Hz while cruising, 10 Hz while close-flanking, and full 20 Hz if stuck,
    // while 20 Hz velocity damping + 20 Hz pairwise separation keep motion razor-smooth!
    const orcaAge = meta.lastOrcaTick === undefined ? 99 : this.tick - meta.lastOrcaTick;
    const orcaPeriod =
      meta.stuckTicks >= 10 ? 1 : flankTarget !== undefined && distGoal < 3.0 ? 2 : 4;
    const needFreshOrca = orcaAge >= orcaPeriod;

    let alliesBlockingFront: number;
    let steerX: number;
    let steerY: number;
    if (needFreshOrca) {
      const selfIsAnimal = !!(def.isHerdable || def.isHuntable);
      const selfSpeed = def.speed;
      const selfVx = u.vx !== 0 || u.vy !== 0 ? u.vx : dirX * selfSpeed;
      const selfVy = u.vx !== 0 || u.vy !== 0 ? u.vy : dirY * selfSpeed;
      const selfIsWorkingVil =
        u.type === 'villager' && (u.order.type === 'gather' || u.order.type === 'build');

      alliesBlockingFront = this.unitHash.computeOrcaSteeringOut(
        u,
        player.team,
        rU,
        domain === 'water',
        selfIsAnimal,
        selfIsWorkingVil,
        dirX,
        dirY,
        selfVx,
        selfVy,
        flankTarget?.id ?? -1,
        this.nav,
        this.map.width,
        this.map.height,
        SIM_DT,
        this.tmpOrcaSteer,
      );
      let wx = 0;
      let wy = 0;
      if (this.nav.getClearance(u.x | 0, u.y | 0, domain) <= 1) {
        this.nav.getWallRepulsionOut(u.x, u.y, rU, player.team, domain, this.tmpWallRep);
        wx = this.tmpWallRep.x * 0.68;
        wy = this.tmpWallRep.y * 0.68;
      }
      meta.lastOrcaX = this.tmpOrcaSteer.x;
      meta.lastOrcaY = this.tmpOrcaSteer.y;
      meta.lastWallX = wx;
      meta.lastWallY = wy;
      meta.lastOrcaAllies = alliesBlockingFront;
      meta.lastOrcaTick = this.tick;
      steerX = dirX + this.tmpOrcaSteer.x + wx;
      steerY = dirY + this.tmpOrcaSteer.y + wy;
    } else {
      alliesBlockingFront = meta.lastOrcaAllies ?? 0;
      steerX = dirX + (meta.lastOrcaX ?? 0) + (meta.lastWallX ?? 0);
      steerY = dirY + (meta.lastOrcaY ?? 0) + (meta.lastWallY ?? 0);
    }

    // Combat Surround / Flank Orbiting: melee units fan around crowded enemy arcs!
    if (flankTarget && alliesBlockingFront > 0 && distGoal < 3.8) {
      const tx = flankTarget.x - u.x;
      const ty = flankTarget.y - u.y;
      const td = Math.sqrt(tx * tx + ty * ty) || 1;
      const orbitX = (-ty / td) * meta.detourSide;
      const orbitY = (tx / td) * meta.detourSide;
      const orbitW = Math.min(1.15, alliesBlockingFront * 0.55);
      steerX += orbitX * orbitW;
      steerY += orbitY * orbitW;
    }

    // Gentle anti-stuck tangential nudge if temporarily wedged
    if (meta.stuckTicks >= 10) {
      steerX += -dirY * meta.detourSide * 0.65;
      steerY += dirX * meta.detourSide * 0.65;
    }

    const sLenSq = steerX * steerX + steerY * steerY;
    if (sLenSq > 1e-6) {
      const invS = 1 / Math.sqrt(sLenSq);
      steerX *= invS;
      steerY *= invS;
    } else {
      steerX = dirX;
      steerY = dirY;
    }

    // 3. Cohesive Combined-Arms Formation Speed Pacing!
    let speed = this.getEffectiveSpeed(player, u, def);
    if (
      meta.groupId !== undefined &&
      !flankTarget &&
      u.abilityActiveUntil <= this.timeSec &&
      (u.order.type === 'move' || u.order.type === 'attack_move')
    ) {
      const grp = this.armyGroups.get(meta.groupId);
      if (grp && grp.activeCount >= 2 && distGoal > 3.5) {
        const leadAlongMarch = (u.x - grp.cx) * grp.dirX + (u.y - grp.cy) * grp.dirY;
        if (leadAlongMarch > 3.0) {
          const paced = Math.max(grp.minSpeed * 1.12, speed * 0.62);
          speed = Math.min(speed, paced);
        }
      }
    }

    // Smooth turn-rate velocity damping eliminates choppy 1-tick snapping (using fast sqrt instead of Math.hypot!)
    const targetVx = steerX * speed;
    const targetVy = steerY * speed;
    meta.smoothVx = meta.smoothVx * 0.48 + targetVx * 0.52;
    meta.smoothVy = meta.smoothVy * 0.48 + targetVy * 0.52;

    const curSpeedSq = meta.smoothVx * meta.smoothVx + meta.smoothVy * meta.smoothVy;
    const maxStep = Math.min(distGoal, speed * SIM_DT);
    let vx: number;
    let vy: number;
    if (curSpeedSq > 1e-6) {
      const curSpeed = Math.sqrt(curSpeedSq);
      if (curSpeed > speed) {
        const sc = speed / curSpeed;
        vx = meta.smoothVx * sc;
        vy = meta.smoothVy * sc;
      } else {
        vx = meta.smoothVx;
        vy = meta.smoothVy;
      }
    } else {
      vx = targetVx;
      vy = targetVy;
    }

    const vLen = Math.sqrt(vx * vx + vy * vy);
    const stepLen = vLen * SIM_DT;
    const stepScale = stepLen > maxStep && stepLen > 1e-4 ? maxStep / stepLen : 1;
    const dxStep = vx * SIM_DT * stepScale;
    const dyStep = vy * SIM_DT * stepScale;

    // 4. Axis-Decomposed Wall Sliding (never freezes diagonally against walls/cliffs!)
    // Same-tile fast path skips redundant isWalkable() calls ~75% of ticks!
    const tryX = Math.max(0.5, Math.min(this.map.width - 0.5, u.x + dxStep));
    const tryY = Math.max(0.5, Math.min(this.map.height - 0.5, u.y + dyStep));
    const curTx = u.x | 0;
    const curTy = u.y | 0;
    const tryTx = tryX | 0;
    const tryTy = tryY | 0;

    let moved = false;
    if (
      (tryTx === curTx && tryTy === curTy) ||
      this.nav.isWalkable(tryTx, tryTy, player.team, domain)
    ) {
      u.vx = (tryX - u.x) / SIM_DT;
      u.vy = (tryY - u.y) / SIM_DT;
      u.x = tryX;
      u.y = tryY;
      moved = true;
    } else {
      const canX = tryTx === curTx || this.nav.isWalkable(tryTx, curTy, player.team, domain);
      const canY = tryTy === curTy || this.nav.isWalkable(curTx, tryTy, player.team, domain);
      if (canX && canY) {
        const progX = Math.abs(dxStep * dirX);
        const progY = Math.abs(dyStep * dirY);
        if (progX >= progY) {
          u.vx = (tryX - u.x) / SIM_DT;
          u.vy = 0;
          u.x = tryX;
        } else {
          u.vx = 0;
          u.vy = (tryY - u.y) / SIM_DT;
          u.y = tryY;
        }
        moved = true;
      } else if (canX && Math.abs(dxStep) > 0.002) {
        u.vx = (tryX - u.x) / SIM_DT;
        u.vy = 0;
        u.x = tryX;
        moved = true;
      } else if (canY && Math.abs(dyStep) > 0.002) {
        u.vx = 0;
        u.vy = (tryY - u.y) / SIM_DT;
        u.y = tryY;
        moved = true;
      }
    }

    if (moved) {
      if (u.vx * u.vx + u.vy * u.vy > 0.0025) {
        u.facing = Math.atan2(u.vy, u.vx);
      } else {
        u.facing = Math.atan2(dirY, dirX);
      }
      u.animState = 'move';
    } else {
      meta.directClearTick = -99;
    }

    // 5. Anti-Stuck Progress Monitor + Budgeted Automatic Escalation
    if (this.tick % 10 === u.id % 10) {
      const mdx = u.x - meta.lastCheckX;
      const mdy = u.y - meta.lastCheckY;
      meta.lastCheckX = u.x;
      meta.lastCheckY = u.y;
      if (mdx * mdx + mdy * mdy < 0.0256) {
        meta.stuckTicks += 10;
        meta.detourSide = -meta.detourSide;
        // Skip redundant A* spam when straight terrain corridor is already clear (unit simply waiting behind allies!)
        if (!hasDirectClear && meta.stuckTicks >= 20 && this.repathsThisTick < 8) {
          this.repathsThisTick++;
          const maxExp = distGoal < 12 ? 900 : distGoal < 26 ? 2400 : 6000;
          u.path = this.nav.findPath(u.x, u.y, goalX, goalY, player.team, maxExp, wide, domain);
          meta.pathGoalX = goalX;
          meta.pathGoalY = goalY;
          meta.navVersion = this.nav.navVersion;
          meta.lastRepathTick = this.tick;
        }

        // If a villager is blocked trying to squeeze onto a crowded bush/tree/mine, immediately hop to an open sibling node!
        if (
          domain === 'land' &&
          meta.stuckTicks >= 10 &&
          u.order.type === 'gather' &&
          !u.returningToDropoff &&
          u.order.secondaryBuildingId === undefined
        ) {
          const curNode = u.order.targetId !== undefined ? this.resources.get(u.order.targetId) : undefined;
          if (curNode && curNode.kind !== 'carcass') {
            const alt = this.pickBalancedGatherNode(player, u, curNode);
            const slot = this.computeGatherWorkSlot(alt, u, player.team);
            u.order.targetId = alt.id;
            u.order.targetX = slot.x;
            u.order.targetY = slot.y;
            u.path = this.nav.findPath(u.x, u.y, slot.x, slot.y, player.team, 4000, false, 'land');
            meta.stuckTicks = 0;
          }
        }
      } else {
        meta.stuckTicks = Math.max(0, meta.stuckTicks - 10);
      }
    }
  }

  private applyUnitSeparation(): void {
    const active = this.activeUnitsBuf;
    const defs = this.activeDefsBuf;
    const mapW = this.map.width;
    const mapH = this.map.height;
    const resBuf = this.scratchRes;
    const sepPush = this.tmpSepPush;
    const teamArr = this.playerTeamArr;
    const forceSep = this.tick <= this.sepForceUntilTick;
    for (let idx = 0, len = active.length; idx < len; idx++) {
      const u = active[idx];
      if (u.hp <= 0 || u.garrisonedInBuildingId !== undefined) continue;
      // Sleep stationary units whose 3x3 fine-cell neighborhood has ZERO moving units this tick,
      // and run stationary-unit separation at 5 Hz while keeping full 20 Hz for all moving units!
      if (!forceSep && u.animState !== 'move') {
        if (((this.tick + u.id) & 3) !== 0 || !this.unitHash.hasNearbyMover(u.x, u.y)) continue;
      }
      const uDef = defs[idx] ?? UNITS[u.type];
      const uIsAnimal = !!(uDef.isHerdable || uDef.isHuntable);
      const domain = uDef.domain ?? 'land';
      const isWater = domain === 'water';
      const rU = uDef.radius;

      // Direct SoA separation push — ZERO buffer copies & ZERO neighbor UNITS[] lookups!
      const bumpedAnimal = this.unitHash.computeSeparationOut(
        u,
        rU,
        isWater,
        uIsAnimal,
        u.type === 'villager',
        sepPush,
      );
      let pushX = sepPush.x;
      let pushY = sepPush.y;

      if (bumpedAnimal && uDef.isHerdable && u.order.type === 'idle' && (pushX !== 0 || pushY !== 0)) {
        const pLen = Math.hypot(pushX, pushY);
        if (pLen > 0.0001) {
          const stepX = Math.max(1.2, Math.min(mapW - 1.2, u.x + (pushX / pLen) * 1.15));
          const stepY = Math.max(1.2, Math.min(mapH - 1.2, u.y + (pushY / pLen) * 1.15));
          const uTeam = u.ownerId > 0 ? teamArr[u.ownerId] : 0;
          if (this.nav.isWalkable(stepX | 0, stepY | 0, uTeam, 'land')) {
            u.order = { type: 'move', targetX: stepX, targetY: stepY };
            u.path = [{ x: stepX, y: stepY }];
          }
        }
      }

      if (uIsAnimal && (pushX !== 0 || pushY !== 0)) {
        const maxAnimalShift = uDef.speed * SIM_DT * 0.52;
        const pLenSq = pushX * pushX + pushY * pushY;
        if (pLenSq > maxAnimalShift * maxAnimalShift) {
          const sc = maxAnimalShift / Math.sqrt(pLenSq);
          pushX *= sc;
          pushY *= sc;
        }
      }

      // Exact O(1) solid-resource neighborhood guard: skips 100% of units near rivers/buildings with no trees/mines!
      if (!isWater && this.nav.hasSolidResourceNear(u.x | 0, u.y | 0)) {
        const rCount = this.solidResourceHash.queryInto(u.x, u.y, 1.35, resBuf);
        for (let i = 0; i < rCount; i++) {
          const r = resBuf[i];
          if (r.amount <= 0 || (r.kind === 'teak_forest' && r.felled) || !this.resources.has(r.id)) continue;
          const obsR = r.kind === 'gold_mine' || r.kind === 'stone_quarry' ? 0.50 : 0.40;
          const minR = rU + obsR;
          const dx = u.x - r.x;
          const dy = u.y - r.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minR * minR) continue;
          const d = Math.sqrt(d2);
          const nx = d > 0.001 ? dx / d : 1;
          const ny = d > 0.001 ? dy / d : 0;
          const push = (minR - d) * 0.65;
          pushX += nx * push;
          pushY += ny * push;
        }
      }

      if (pushX !== 0 || pushY !== 0) {
        const oldX = u.x;
        const oldY = u.y;
        const nx = Math.max(0.5, Math.min(mapW - 0.5, oldX + pushX));
        const ny = Math.max(0.5, Math.min(mapH - 0.5, oldY + pushY));
        const otx = Math.floor(oldX);
        const oty = Math.floor(oldY);
        const ntx = Math.floor(nx);
        const nty = Math.floor(ny);
        if (ntx === otx && nty === oty) {
          // Stayed inside same already-walkable tile -> ZERO nav check!
          u.x = nx;
          u.y = ny;
        } else {
          const team = u.ownerId > 0 ? teamArr[u.ownerId] : 0;
          if (this.nav.isWalkable(ntx, nty, team, domain)) {
            u.x = nx;
            u.y = ny;
          } else if (this.nav.isWalkable(ntx, oty, team, domain)) {
            u.x = nx;
          } else if (this.nav.isWalkable(otx, nty, team, domain)) {
            u.y = ny;
          }
        }
        const mdx = u.x - oldX;
        const mdy = u.y - oldY;
        if (mdx * mdx + mdy * mdy > 0.000144 && u.animState === 'idle') {
          u.vx = mdx / SIM_DT;
          u.vy = mdy / SIM_DT;
          if (uIsAnimal) {
            u.facing = Math.atan2(mdy, mdx);
          }
          u.animState = 'move';
        }
      }
    }
  }

  private canUnitGarrisonIn(u: UnitState, b: BuildingState): boolean {
    if (!b.built || b.hp <= 0) return false;
    const cap = BUILDINGS[b.type].garrisonCapacity ?? 0;
    if (cap <= 0 || b.garrisonedCount >= cap) return false;
    const def = UNITS[u.type];
    if (def.domain === 'water' || def.isHerdable || def.isHuntable || def.canTrade) return false;
    // Allow ALL walking land units (Kisans, Infantry, Archers, Cavalry, Elephants, Monks — everything except wheeled siege!)
    return def.branch !== 'yantra';
  }

  private handleGarrisonUnit(player: PlayerState, u: UnitState): void {
    let b = u.order.targetId ? this.buildings.get(u.order.targetId) : undefined;
    if (!b || b.hp <= 0 || !b.built || !this.isAlly(player.id, b.ownerId) || !this.canUnitGarrisonIn(u, b)) {
      // During Town Bell emergencies, divert overflow villagers to another open nearby Rajadhani or Burj!
      if (u.savedOrderBeforeBell !== undefined) {
        const alt = this.findNearestFriendlyBuilding(
          player.id,
          u.x,
          u.y,
          (cand) => this.canUnitGarrisonIn(u, cand),
        );
        if (alt && Math.hypot(alt.tileX + alt.size * 0.5 - u.x, alt.tileY + alt.size * 0.5 - u.y) <= 22) {
          b = alt;
          u.order.targetId = alt.id;
          u.path = [];
        } else {
          u.order = { type: 'idle' };
          return;
        }
      } else {
        u.order = { type: 'idle' };
        return;
      }
    }

    const nearX = Math.max(b.tileX, Math.min(b.tileX + b.size, u.x));
    const nearY = Math.max(b.tileY, Math.min(b.tileY + b.size, u.y));
    const edgeDist = Math.hypot(nearX - u.x, nearY - u.y);
    if (edgeDist > 0.72) {
      this.followPathOrMove(player, u, nearX, nearY, 0.45);
      return;
    }

    // Enter building shelter cleanly! Auto-deposit any carried resources if drop-off compatible.
    const bDef = BUILDINGS[b.type];
    if (u.carryAmount > 0 && u.carryType && bDef.dropoffFor?.includes(u.carryType)) {
      player.resources[u.carryType] += u.carryAmount;
      player.stats.resourcesGathered[u.carryType] += u.carryAmount;
      u.carryAmount = 0;
    }
    u.garrisonedInBuildingId = b.id;
    u.vx = 0;
    u.vy = 0;
    u.path = [];
    u.animState = 'idle';
    if (!b.garrisonedUnitIds) b.garrisonedUnitIds = [];
    if (!b.garrisonedUnitIds.includes(u.id)) {
      b.garrisonedUnitIds.push(u.id);
    }
    b.garrisonedCount = b.garrisonedUnitIds.length;
  }

  private ejectSingleGarrisoned(
    b: BuildingState,
    unitId: number,
    resumeSavedWork: boolean,
    slotIdx = 0,
    slotCount = 1,
  ): void {
    if (!b.garrisonedUnitIds) return;
    const idxInArr = b.garrisonedUnitIds.indexOf(unitId);
    if (idxInArr < 0) return;
    b.garrisonedUnitIds.splice(idxInArr, 1);
    b.garrisonedCount = b.garrisonedUnitIds.length;

    const u = this.units.get(unitId);
    if (!u || u.hp <= 0) return;
    const owner = this.players.get(b.ownerId);
    const team = owner?.team ?? 1;
    const cx = b.tileX + b.size * 0.5;
    const cy = b.tileY + b.size * 0.5;
    const baseAng = Math.atan2(b.rallyY - cy, b.rallyX - cx);
    const ang = baseAng + (slotIdx - (slotCount - 1) * 0.5) * 0.42;
    const spawnX = cx + Math.cos(ang) * (b.size * 0.5 + 0.75);
    const spawnY = cy + Math.sin(ang) * (b.size * 0.5 + 0.75);
    const safe = this.nav.findNearestWalkable(spawnX, spawnY, team, 5, false, 'land');
    u.garrisonedInBuildingId = undefined;
    u.x = Math.max(0.5, Math.min(this.map.width - 0.5, safe.x + 0.5));
    u.y = Math.max(0.5, Math.min(this.map.height - 0.5, safe.y + 0.5));
    u.path = [];

    if (resumeSavedWork && u.savedOrderBeforeBell && u.savedOrderBeforeBell.type !== 'idle') {
      u.order = { ...u.savedOrderBeforeBell };
      u.savedOrderBeforeBell = undefined;
    } else {
      u.savedOrderBeforeBell = undefined;
      if (Math.hypot(b.rallyX - u.x, b.rallyY - u.y) > 1.6) {
        u.order = { type: 'move', targetX: b.rallyX, targetY: b.rallyY };
        u.path = this.nav.findPath(u.x, u.y, b.rallyX, b.rallyY, team, 4000, false, 'land');
      } else {
        u.order = { type: 'idle' };
      }
    }
  }

  private ejectAllGarrisoned(b: BuildingState, resumeSavedWork: boolean): void {
    const ids = b.garrisonedUnitIds ? [...b.garrisonedUnitIds] : [];
    if (ids.length === 0) {
      b.garrisonedUnitIds = [];
      b.garrisonedCount = 0;
      return;
    }
    ids.forEach((uid, idx) => {
      this.ejectSingleGarrisoned(b, uid, resumeSavedWork, idx, ids.length);
    });
  }

  private getTileAt(x: number, y: number) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) return undefined;
    return this.map.tiles[ty * this.map.width + tx];
  }

  private findNearestDropoff(
    playerId: number,
    x: number,
    y: number,
    resType: ResourceType,
  ): BuildingState | null {
    return this.findNearestFriendlyBuilding(
      playerId,
      x,
      y,
      (b) => b.built && !BUILDINGS[b.type].isDock && !!BUILDINGS[b.type].dropoffFor?.includes(resType),
    );
  }

  private findNearestFriendlyBuilding(
    playerId: number,
    x: number,
    y: number,
    pred: (b: BuildingState) => boolean,
  ): BuildingState | null {
    let best: BuildingState | null = null;
    let bestD2 = Infinity;
    const bArr = this.activeBuildingsBuf;
    for (let i = 0, len = bArr.length; i < len; i++) {
      const b = bArr[i];
      if (b.hp <= 0 || !this.isAlly(playerId, b.ownerId) || !pred(b)) continue;
      const dx = b.tileX + b.size * 0.5 - x;
      const dy = b.tileY + b.size * 0.5 - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = b;
      }
    }
    return best;
  }

  private hasNearbyBuilding(
    playerId: number,
    x: number,
    y: number,
    radius: number,
    pred: (b: BuildingState) => boolean,
  ): boolean {
    const r2 = radius * radius;
    const bArr = this.activeBuildingsBuf;
    for (let i = 0, len = bArr.length; i < len; i++) {
      const b = bArr[i];
      if (b.ownerId !== playerId || b.hp <= 0 || !pred(b)) continue;
      const dx = b.tileX + b.size * 0.5 - x;
      const dy = b.tileY + b.size * 0.5 - y;
      if (dx * dx + dy * dy <= r2) {
        return true;
      }
    }
    return false;
  }

  private findNearestEnemyUnit(
    playerId: number,
    x: number,
    y: number,
    radius: number,
  ): UnitState | null {
    const myTeam = playerId > 0 ? this.playerTeamArr[playerId] : 0;
    return this.unitHash.findNearestEnemy(myTeam, x, y, radius);
  }

  private findNearestEnemyBuilding(
    playerId: number,
    x: number,
    y: number,
    radius: number,
  ): BuildingState | null {
    const buf = this.scratchBlds;
    const n = this.buildingHash.queryInto(x, y, radius, buf);
    let best: BuildingState | null = null;
    let bestD2 = radius * radius;
    for (let i = 0; i < n; i++) {
      const entry = buf[i];
      const b = entry.b;
      if (b.hp <= 0 || this.isAlly(playerId, b.ownerId)) continue;
      const dx = entry.x - x;
      const dy = entry.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = b;
      }
    }
    return best;
  }

  private findNearestWoundedAlly(
    playerId: number,
    x: number,
    y: number,
    radius: number,
  ): UnitState | null {
    const myTeam = playerId > 0 ? this.playerTeamArr[playerId] : 0;
    return this.unitHash.findNearestWoundedAlly(myTeam, x, y, radius);
  }

  private findNearestAnyResource(
    x: number,
    y: number,
    radius: number,
    types: ResourceType[],
  ): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = radius;
    for (const r of this.resources.values()) {
      if (r.kind === 'relic' || r.amount <= 0 || !types.includes(r.resourceType)) continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private updateWonderCountdown(): void {
    if (this.winnerTeam !== null) return;
    if (this.wonderCountdown) {
      const wb = this.buildings.get(this.wonderCountdown.buildingId);
      const owner = this.players.get(this.wonderCountdown.playerId);
      if (!wb || wb.hp <= 0 || !wb.built || !owner || owner.defeated) {
        const fallenName = this.wonderCountdown.wonderName;
        this.wonderCountdown = null;
        this.pushEvent({
          kind: 'under_attack',
          sfx: 'nagara',
          message: `The ${fallenName} has fallen! Wonder countdown cancelled.`,
        });
      } else {
        this.wonderCountdown.secondsLeft = Math.max(0, this.wonderCountdown.secondsLeft - SIM_DT);
        if (this.wonderCountdown.secondsLeft <= 0) {
          this.winnerTeam = this.wonderCountdown.team;
          this.victoryReason = `${this.wonderCountdown.playerName} achieved Wonder Victory with the ${this.wonderCountdown.wonderName}!`;
          this.recordTimelineSample();
          this.pushEvent({
            kind: 'victory',
            sfx: 'bell',
            message: this.victoryReason,
          });
          return;
        }
      }
    }
    // If no active countdown, check if any built Wonder is standing (e.g., if a second Wonder stood when the first fell)
    if (!this.wonderCountdown) {
      for (const b of this.buildings.values()) {
        if (b.hp > 0 && b.built && BUILDINGS[b.type].isWonder) {
          const owner = this.players.get(b.ownerId);
          if (!owner || owner.defeated) continue;
          const totalSec = this.pace === 'blitz' ? 120 : 200;
          const civ = CIVILIZATIONS[owner.civ];
          this.wonderCountdown = {
            playerId: owner.id,
            playerName: owner.name,
            team: owner.team,
            buildingId: b.id,
            civ: owner.civ,
            wonderName: civ.wonderName,
            secondsLeft: totalSec,
            totalSeconds: totalSec,
          };
          break;
        }
      }
    }
  }

  private spawnExtraCampaignRelics(count: number): void {
    const hero = this.players.get(this.campaignProtagonistId);
    const tc = hero
      ? Array.from(this.buildings.values()).find((b) => b.ownerId === hero.id && b.type === 'rajadhani')
      : undefined;
    const baseX = tc ? tc.tileX + 1.5 : this.map.width * 0.35;
    const baseY = tc ? tc.tileY + 1.5 : this.map.height * 0.5;
    const midX = this.map.width * 0.5;
    const midY = this.map.height * 0.5;

    let placed = 0;
    const anchors = [
      { x: (baseX + midX) * 0.5, y: (baseY + midY) * 0.5 },
      { x: midX, y: midY - 6 },
      { x: midX + 5, y: midY + 6 },
      { x: baseX + 11, y: baseY - 5 },
    ];
    for (let i = 0; i < anchors.length && placed < count; i++) {
      const target = anchors[i];
      let spot: { x: number; y: number } | null = null;
      for (let r = 0; r <= 10 && !spot; r++) {
        for (let dy = -r; dy <= r && !spot; dy++) {
          for (let dx = -r; dx <= r && !spot; dx++) {
            const tx = Math.round(target.x + dx);
            const ty = Math.round(target.y + dy);
            if (tx < 3 || ty < 3 || tx >= this.map.width - 3 || ty >= this.map.height - 3) continue;
            const tile = this.map.tiles[ty * this.map.width + tx];
            if (tile && tile.passable && tile.buildable) {
              spot = { x: tx + 0.5, y: ty + 0.5 };
            }
          }
        }
      }
      if (spot) {
        const rid = this.nextEntityId++;
        this.resources.set(rid, {
          id: rid,
          kind: 'relic',
          resourceType: 'gold',
          x: spot.x,
          y: spot.y,
          amount: 1,
          maxAmount: 1,
        });
        placed++;
      }
    }
  }

  private spawnCampaignWave(
    ownerId: number,
    specs: Array<{ type: UnitTypeId; count: number; heroName?: string }>,
    attackHeroBase: boolean,
  ): void {
    const owner = this.players.get(ownerId);
    if (!owner) return;
    const ownerBase = Array.from(this.buildings.values()).find(
      (b) => b.ownerId === ownerId && b.hp > 0 && (b.type === 'rajadhani' || b.type === 'castle' || b.isKeyObjective),
    );
    const sx = ownerBase ? ownerBase.tileX + ownerBase.size + 1.2 : this.map.width * (attackHeroBase ? 0.8 : 0.25);
    const sy = ownerBase ? ownerBase.tileY + ownerBase.size * 0.5 : this.map.height * 0.5;

    const spawnedIds: number[] = [];
    for (const sp of specs) {
      const isWater = UNITS[sp.type].domain === 'water';
      const dock = isWater
        ? Array.from(this.buildings.values()).find((b) => b.ownerId === ownerId && b.hp > 0 && BUILDINGS[b.type].isDock)
        : undefined;
      for (let i = 0; i < sp.count; i++) {
        let ux = Math.max(2, Math.min(this.map.width - 3, sx + ((i % 4) - 1.5) * 0.85));
        let uy = Math.max(2, Math.min(this.map.height - 3, sy + Math.floor(i / 4) * 0.85));
        if (isWater && dock) {
          const wp = this.nav.findDockWaterSpawn(dock.tileX, dock.tileY, dock.size);
          ux = wp.x + ((i % 3) - 1) * 0.9;
          uy = wp.y + Math.floor(i / 3) * 0.9;
        } else if (isWater) {
          continue;
        }
        const u = this.createUnit(ownerId, sp.type, ux, uy);
        if (sp.heroName && i === 0) {
          u.isHero = true;
          u.heroName = sp.heroName;
          u.maxHp = Math.round(u.maxHp * 1.5);
          u.hp = u.maxHp;
        }
        spawnedIds.push(u.id);
      }
    }

    if (spawnedIds.length === 0) return;
    if (attackHeroBase) {
      const heroBase = Array.from(this.buildings.values()).find(
        (b) => b.ownerId === this.campaignProtagonistId && b.hp > 0 && (b.type === 'castle' || b.type === 'rajadhani'),
      );
      if (heroBase) {
        this.applyCommand(ownerId, {
          type: 'move',
          unitIds: spawnedIds,
          x: heroBase.tileX + heroBase.size * 0.5,
          y: heroBase.tileY + heroBase.size * 0.5,
          attackMove: true,
        });
      }
      this.pushEvent({
        kind: 'under_attack',
        sfx: 'nagara',
        x: sx,
        y: sy,
      });
    } else {
      this.addEffect({
        kind: 'era_up',
        x: sx,
        y: sy,
        radius: 2.8,
        duration: 1.6,
        color: '#ffd866',
        label: '★ Reinforcements Arrived!',
      });
    }
  }

  private updateCampaignQuests(): void {
    if (!this.scenarioId || this.winnerTeam !== null) return;
    const scenario = SCENARIOS[this.scenarioId];
    if (!scenario) return;
    const hero = this.players.get(this.campaignProtagonistId);
    if (!hero || hero.defeated) return;
    const enemyPlayer = Array.from(this.players.values()).find(
      (p) => !p.defeated && p.team !== hero.team,
    );

    // 1. Trigger scripted timed story dispatches, reinforcements & enemy siege waves!
    for (const ev of scenario.timedEvents ?? []) {
      if (this.timeSec >= ev.atSec && !this.firedTimedEvents.has(ev.id)) {
        this.firedTimedEvents.add(ev.id);
        this.campaignDispatch = {
          id: this.nextDispatchId++,
          ...ev.dispatch,
          createdAt: this.timeSec,
        };
        if (ev.grantResources) {
          hero.resources.food += ev.grantResources.food ?? 0;
          hero.resources.wood += ev.grantResources.wood ?? 0;
          hero.resources.gold += ev.grantResources.gold ?? 0;
          hero.resources.stone += ev.grantResources.stone ?? 0;
        }
        if (ev.spawnFriendlyUnits && ev.spawnFriendlyUnits.length > 0) {
          this.spawnCampaignWave(hero.id, ev.spawnFriendlyUnits, false);
        }
        if (ev.spawnEnemyWave && ev.spawnEnemyWave.length > 0 && enemyPlayer) {
          this.spawnCampaignWave(enemyPlayer.id, ev.spawnEnemyWave, true);
        }
        this.pushEvent({
          playerId: hero.id,
          kind: 'scenario_note',
          sfx: ev.dispatch.tone === 'warning' ? 'nagara' : ev.dispatch.tone === 'victory' ? 'bell' : 'conch',
          message: `${ev.dispatch.speaker}: ${ev.dispatch.text}`,
        });
      }
    }

    // 2. Check failIfKeyLost (e.g., Queen Rudrama Devi's Orugallu Warangal Fort or Chittorgarh falls!)
    if (scenario.failIfKeyLost) {
      const keyBuildings = Array.from(this.buildings.values()).filter(
        (b) => b.ownerId === hero.id && b.hp > 0 && b.isKeyObjective,
      );
      if (keyBuildings.length === 0) {
        hero.defeated = true;
        const enemyTeam = enemyPlayer?.team ?? 2;
        this.winnerTeam = enemyTeam;
        this.victoryReason = `Defeat — Your key stronghold in ${scenario.title} has fallen! Regroup and try again.`;
        this.recordTimelineSample();
        this.pushEvent({
          kind: 'victory',
          sfx: 'nagara',
          message: this.victoryReason,
        });
        return;
      }
    }

    // 3. Evaluate every live campaign quest & trigger quest rewards/dispatches!
    const questDefs = scenario.quests ?? [];
    if (questDefs.length === 0) return;

    const heroBuildings = Array.from(this.buildings.values()).filter(
      (b) => b.ownerId === hero.id && b.hp > 0,
    );
    const heroUnits = Array.from(this.units.values()).filter(
      (u) => u.ownerId === hero.id && u.hp > 0,
    );
    const enemyHasKey = Array.from(this.buildings.values()).some(
      (b) =>
        b.hp > 0 &&
        !this.isAlly(hero.id, b.ownerId) &&
        (b.type === 'rajadhani' || b.isKeyObjective),
    );

    for (let i = 0; i < questDefs.length; i++) {
      const qDef = questDefs[i];
      const qState = this.campaignQuests[i];
      if (!qState) continue;

      let cur = 0;
      switch (qDef.metric) {
        case 'gather_food':
          cur = Math.floor(hero.stats.resourcesGathered.food);
          break;
        case 'gather_wood':
          cur = Math.floor(hero.stats.resourcesGathered.wood);
          break;
        case 'gather_gold':
          cur = Math.floor(hero.stats.resourcesGathered.gold);
          break;
        case 'gather_stone':
          cur = Math.floor(hero.stats.resourcesGathered.stone);
          break;
        case 'build_type':
          cur = heroBuildings.filter((b) => b.built && b.type === qDef.buildingType).length;
          break;
        case 'unit_count':
          cur = heroUnits.filter((u) => u.type === qDef.unitType).length;
          break;
        case 'branch_unit_count':
          cur = heroUnits.filter((u) => UNITS[u.type].branch === qDef.branch).length;
          break;
        case 'reach_era':
          cur = hero.era;
          break;
        case 'has_tech':
          cur = qDef.techId && hero.techs.includes(qDef.techId) ? 1 : 0;
          break;
        case 'relics_garrisoned':
          cur = heroBuildings.reduce((acc, b) => acc + b.garrisonedRelics, 0);
          break;
        case 'garrisoned_total':
          cur = heroBuildings.reduce((acc, b) => acc + b.garrisonedCount, 0);
          break;
        case 'units_killed':
          cur = hero.stats.unitsKilled;
          break;
        case 'buildings_razed':
          cur = hero.stats.buildingsRazed;
          break;
        case 'chauth_looted':
          cur = Math.floor(hero.stats.chauthLooted);
          break;
        case 'survive_seconds':
          cur = Math.floor(this.timeSec);
          break;
        case 'destroy_enemy_key':
          cur = enemyHasKey ? 0 : 1;
          break;
      }

      if (qState.completed) {
        qState.current = qDef.target;
        continue;
      }
      qState.current = Math.min(qDef.target, cur);
      if (cur >= qDef.target) {
        qState.completed = true;
        qState.current = qDef.target;

        if (qDef.rewardResources) {
          hero.resources.food += qDef.rewardResources.food ?? 0;
          hero.resources.wood += qDef.rewardResources.wood ?? 0;
          hero.resources.gold += qDef.rewardResources.gold ?? 0;
          hero.resources.stone += qDef.rewardResources.stone ?? 0;
        }
        if (qDef.rewardUnits && qDef.rewardUnits.length > 0) {
          this.spawnCampaignWave(hero.id, qDef.rewardUnits, false);
        }
        if (qDef.onCompleteSpawnEnemyWave && qDef.onCompleteSpawnEnemyWave.length > 0 && enemyPlayer) {
          this.spawnCampaignWave(enemyPlayer.id, qDef.onCompleteSpawnEnemyWave, true);
        }
        if (qDef.onCompleteDispatch) {
          this.campaignDispatch = {
            id: this.nextDispatchId++,
            ...qDef.onCompleteDispatch,
            createdAt: this.timeSec,
          };
        }
        this.pushEvent({
          playerId: hero.id,
          kind: 'era_advance',
          sfx: 'bell',
          message: `✓ Quest Complete: ${qDef.title}!`,
        });
      }
    }

    // 4. Campaign Victory when all required quests are completed!
    const requiredQuests = this.campaignQuests.filter((q) => !q.optional);
    const allReqDone = requiredQuests.length > 0 && requiredQuests.every((q) => q.completed);
    if (
      allReqDone &&
      (scenario.winMode === 'all_required_quests' || scenario.winMode === 'destroy_key_or_quests')
    ) {
      this.winnerTeam = hero.team;
      this.victoryReason = `${scenario.title} Complete! ${scenario.historicalOutcome}`;
      this.recordTimelineSample();
      this.pushEvent({
        kind: 'victory',
        sfx: 'bell',
        message: `Campaign Victory — ${scenario.title}!`,
      });
    }
  }

  private checkVictoryConditions(): void {
    if (this.winnerTeam !== null) return;
    const scenario = this.scenarioId ? SCENARIOS[this.scenarioId] : undefined;
    // In guided beginner missions with winMode='all_required_quests', don't end the mission before the player completes their quests!
    if (scenario?.winMode === 'all_required_quests') {
      const hero = this.players.get(this.campaignProtagonistId);
      if (hero && !hero.defeated) {
        const hasCitadel = Array.from(this.buildings.values()).some(
          (b) => b.ownerId === hero.id && b.hp > 0 && (b.type === 'rajadhani' || b.isKeyObjective),
        );
        if (!hasCitadel) {
          hero.defeated = true;
          this.winnerTeam = 2;
          this.victoryReason = 'Your Rajadhani Citadel has fallen! Try the mission again.';
          this.recordTimelineSample();
        }
      }
      return;
    }
    for (const p of this.players.values()) {
      if (p.defeated) continue;
      const hasCitadel = Array.from(this.buildings.values()).some(
        (b) => b.ownerId === p.id && b.hp > 0 && (b.type === 'rajadhani' || b.isKeyObjective),
      );
      const hasAnyBuilding = Array.from(this.buildings.values()).some(
        (b) => b.ownerId === p.id && b.hp > 0,
      );
      const hasAnyUnit = Array.from(this.units.values()).some(
        (u) => u.ownerId === p.id && u.hp > 0,
      );

      // In scenarios, losing your Rajadhani / key objective defeats you; in skirmish, losing all buildings & units (or Rajadhani + all villagers)
      const eliminated = this.scenarioId
        ? !hasCitadel
        : !hasAnyBuilding && !hasAnyUnit;

      if (eliminated) {
        p.defeated = true;
        this.pushEvent({
          kind: 'player_defeated',
          sfx: 'nagara',
          message: `${p.name}’s realm has fallen!`,
        });
      }
    }

    const aliveTeams = new Set<number>();
    for (const p of this.players.values()) {
      if (!p.defeated) aliveTeams.add(p.team);
    }

    if (aliveTeams.size <= 1 && this.players.size > 1) {
      this.winnerTeam = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : 0;
      this.victoryReason = this.scenarioId
        ? 'Historical Conquest Objective Achieved!'
        : 'All opposing empires have been vanquished!';
      this.recordTimelineSample();
      this.pushEvent({
        kind: 'victory',
        sfx: 'bell',
        message: `Victory for Team ${this.winnerTeam}! ${this.victoryReason}`,
      });
    }
  }

  computePlayerScores(player: PlayerState): {
    ecoScore: number;
    armyScore: number;
    totalScore: number;
  } {
    const g = player.stats.resourcesGathered;
    const totalGathered = g.food + g.wood + g.gold + g.stone;
    let buildingVal = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId === player.id && b.built) buildingVal += 35;
    }
    let armyVal = 0;
    for (const u of this.units.values()) {
      if (u.ownerId === player.id && !UNITS[u.type].canGather) {
        armyVal += UNITS[u.type].popCost * 40 + (u.isHero ? 100 : 0);
      }
    }
    const ecoScore = Math.round(
      totalGathered * 0.25 + buildingVal + player.techs.length * 90 + (player.era - 1) * 200,
    );
    const armyScore = Math.round(
      armyVal + player.stats.unitsKilled * 35 + player.stats.buildingsRazed * 90,
    );
    return { ecoScore, armyScore, totalScore: ecoScore + armyScore };
  }

  private recordTimelineSample(): void {
    const sample: TimelineSample = {
      timeSec: Math.round(this.timeSec),
      players: {},
    };
    for (const p of this.players.values()) {
      const scores = this.computePlayerScores(p);
      const g = p.stats.resourcesGathered;
      sample.players[p.id] = {
        ...scores,
        pop: p.pop,
        resourcesTotal: Math.round(g.food + g.wood + g.gold + g.stone),
      };
    }
    this.timeline.push(sample);
  }

  consumeEvents(): GameEvent[] {
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  /** Produce snapshot tailored to a viewer player (with Fog of War filtering of enemy units!) */
  getSnapshot(viewerPlayerId?: number, eventsForTick: GameEvent[] = []): GameSnapshot {
    const viewer = viewerPlayerId ? this.playerById[viewerPlayerId] ?? this.players.get(viewerPlayerId) : undefined;
    const revealAll = !viewer || this.winnerTeam !== null;
    const viewerTeam = viewer?.team ?? 0;
    const viewerId = viewer?.id ?? 0;
    const mapW = this.map.width;
    const mapH = this.map.height;
    const fogBytes = !revealAll ? this.fog.ensureTeam(viewerTeam) : null;
    const teamArr = this.playerTeamArr;

    // Per-tick team-shared visible units list (cuts 8-player snapshot unit filtering 4x, O(1) invalidated on fog/unit changes!)
    if (this.cachedTeamUnitsTick !== this.tick) {
      this.cachedTeamUnitsTick = this.tick;
      this.cachedTeamUnits.clear();
    }
    const unitTeamKey = revealAll ? -1 : viewerTeam;
    const uFogVer = revealAll ? 0 : this.fog.getTeamVersion(viewerTeam);
    const cachedTU = this.cachedTeamUnits.get(unitTeamKey);
    let unitsOut: UnitState[];
    if (cachedTU && cachedTU.fogVer === uFogVer && cachedTU.unitMapSize === this.units.size) {
      unitsOut = cachedTU.list;
    } else {
      unitsOut = [];
      const uSource =
        this.activeUnitsBuf.length === this.units.size
          ? this.activeUnitsBuf
          : Array.from(this.units.values());
      for (let i = 0, len = uSource.length; i < len; i++) {
        const u = uSource[i];
        if (u.hp <= 0 || u.garrisonedInBuildingId !== undefined) continue;
        const allied = !revealAll && u.ownerId > 0 && teamArr[u.ownerId] === viewerTeam;
        let visible = revealAll || allied;
        if (!visible && fogBytes) {
          let tx = Math.floor(u.x);
          let ty = Math.floor(u.y);
          if (tx < 0) tx = 0; else if (tx >= mapW) tx = mapW - 1;
          if (ty < 0) ty = 0; else if (ty >= mapH) ty = mapH - 1;
          visible = fogBytes[ty * mapW + tx] === 2;
        }
        if (visible) {
          // Only clone unit if enemy is actively carrying resources (zero GC on 98% of units!)
          const hideCarry = !revealAll && !allied && (u.carryAmount > 0 || u.carryType !== undefined);
          if (hideCarry) {
            unitsOut.push({ ...u, path: [], carryAmount: 0, carryType: undefined });
          } else {
            unitsOut.push(u);
          }
        }
      }
      this.cachedTeamUnits.set(unitTeamKey, {
        fogVer: uFogVer,
        unitMapSize: this.units.size,
        list: unitsOut,
      });
    }

    const buildingsOut: BuildingState[] = [];
    const bSource = this.activeBuildingsBuf.length > 0 ? this.activeBuildingsBuf : Array.from(this.buildings.values());
    for (let i = 0, len = bSource.length; i < len; i++) {
      const b = bSource[i];
      if (b.hp <= 0) continue;
      const allied = viewerId > 0 && b.ownerId > 0 && teamArr[b.ownerId] === viewerTeam;
      let explored = revealAll || allied;
      if (!explored && fogBytes) {
        let tx = Math.floor(b.tileX + b.size * 0.5);
        let ty = Math.floor(b.tileY + b.size * 0.5);
        if (tx < 0) tx = 0; else if (tx >= mapW) tx = mapW - 1;
        if (ty < 0) ty = 0; else if (ty >= mapH) ty = mapH - 1;
        explored = fogBytes[ty * mapW + tx] >= 1;
      }
      if (explored) {
        if (
          (!viewer || b.ownerId === viewerId || teamArr[b.ownerId] === viewerTeam) &&
          b.garrisonedUnitIds &&
          b.garrisonedUnitIds.length > 0
        ) {
          const garrisonedPreview: NonNullable<BuildingState['garrisonedPreview']> = [];
          for (let k = 0; k < b.garrisonedUnitIds.length; k++) {
            const gu = this.units.get(b.garrisonedUnitIds[k]);
            if (gu && gu.hp > 0) {
              garrisonedPreview.push({
                id: gu.id,
                type: gu.type,
                gender: gu.gender,
                hp: gu.hp,
                maxHp: gu.maxHp,
                heroName: gu.heroName,
              });
            }
          }
          buildingsOut.push({ ...b, garrisonedPreview });
        } else {
          buildingsOut.push(b);
        }
      }
    }

    // Version-cached explored resources list: skips 450-node scan whenever fog & resource list didn't change!
    const cacheKey = revealAll ? -1 : viewerTeam;
    const fogVer = revealAll ? 0 : this.fog.getTeamVersion(viewerTeam);
    const cachedRes = this.cachedExploredRes.get(cacheKey);
    let resourcesOut: ResourceNode[];
    if (
      cachedRes &&
      cachedRes.fogVer === fogVer &&
      cachedRes.resVer === this.resourceVersion &&
      cachedRes.resMapSize === this.resources.size
    ) {
      resourcesOut = cachedRes.list;
    } else {
      resourcesOut = [];
      for (const r of this.resources.values()) {
        if (r.carriedByUnitId !== undefined) continue;
        if (revealAll) {
          resourcesOut.push(r);
        } else if (fogBytes) {
          let tx = Math.floor(r.x);
          let ty = Math.floor(r.y);
          if (tx < 0) tx = 0; else if (tx >= mapW) tx = mapW - 1;
          if (ty < 0) ty = 0; else if (ty >= mapH) ty = mapH - 1;
          if (fogBytes[ty * mapW + tx] >= 1) resourcesOut.push(r);
        }
      }
      this.cachedExploredRes.set(cacheKey, {
        fogVer,
        resVer: this.resourceVersion,
        resMapSize: this.resources.size,
        list: resourcesOut,
      });
    }

    // Never expose enemy resource dropoff numbers (+12 Anna / Wood) or enemy Chauth popups!
    // Teammate dropoffs carry ownerId and client strictly filters `fx.ownerId === viewerPlayerId`.
    let filteredEffects = this.effects;
    if (viewerId > 0 && !revealAll) {
      let needsFilter = false;
      for (let i = 0; i < this.effects.length; i++) {
        const oid = this.effects[i].ownerId;
        if (oid !== undefined && teamArr[oid] !== viewerTeam) {
          needsFilter = true;
          break;
        }
      }
      if (needsFilter) {
        filteredEffects = [];
        for (let i = 0; i < this.effects.length; i++) {
          const fx = this.effects[i];
          if (fx.ownerId === undefined || teamArr[fx.ownerId] === viewerTeam) {
            filteredEffects.push(fx);
          }
        }
      }
    }

    const filteredEvents =
      eventsForTick.length === 0
        ? eventsForTick
        : eventsForTick.filter((ev) => !ev.playerId || revealAll || teamArr[ev.playerId] === viewerTeam);

    return {
      tick: this.tick,
      timeSec: this.timeSec,
      pace: this.pace,
      scenarioId: this.scenarioId,
      scenarioObjective: this.scenarioObjective,
      winnerTeam: this.winnerTeam,
      victoryReason: this.victoryReason,
      wonderCountdown: this.wonderCountdown ? { ...this.wonderCountdown } : null,
      campaignTitle: this.scenarioId ? SCENARIOS[this.scenarioId]?.title : undefined,
      campaignQuests:
        this.campaignQuests.length > 0
          ? this.campaignQuests.map((q) => ({ ...q }))
          : undefined,
      campaignDispatch: this.campaignDispatch ? { ...this.campaignDispatch } : null,
      players: this.playersList,
      units: unitsOut,
      buildings: buildingsOut,
      resources: resourcesOut,
      projectiles: this.projectiles,
      effects: filteredEffects,
      events: filteredEvents,
      timeline: this.timeline,
      fog: viewer ? this.fog.getSnapshot(viewerTeam) : undefined,
    };
  }
}
