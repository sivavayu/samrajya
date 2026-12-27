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
import { UNITS } from '../data/units.js';
import type {
  AIDifficulty,
  BuildingTypeId,
  EraNumber,
  PlayerState,
  ResourceType,
  TechId,
  UnitTypeId,
} from '../types.js';
import type { GameSimulation } from './gameState.js';

interface AIState {
  nextDecisionTime: number;
  lastWaveTime: number;
  waveCount: number;
}

/**
 * Strategic, civ-aware RTS AI opponent supporting Easy, Medium, and Hard difficulty
 * as well as optional AI takeover for disconnected multiplayer players.
 */
export class AIController {
  private states = new Map<number, AIState>();

  update(sim: GameSimulation): void {
    if (sim.winnerTeam !== null) return;

    for (const player of sim.players.values()) {
      if (player.defeated) continue;
      if (!player.isAI && !player.aiTakeover) continue;

      let st = this.states.get(player.id);
      if (!st) {
        st = { nextDecisionTime: 0.8 + (player.id % 4) * 0.25, lastWaveTime: 0, waveCount: 0 };
        this.states.set(player.id, st);
      }

      if (sim.timeSec < st.nextDecisionTime) continue;

      const diff: AIDifficulty = player.aiDifficulty ?? 'medium';
      const interval = diff === 'hard' ? 1.4 : diff === 'medium' ? 2.4 : 4.0;
      st.nextDecisionTime = sim.timeSec + interval;

      this.runPlayerAI(sim, player, diff, st);
    }
  }

  private runPlayerAI(
    sim: GameSimulation,
    player: PlayerState,
    diff: AIDifficulty,
    st: AIState,
  ): void {
    const myBuildings: import('../types.js').BuildingState[] = [];
    let citadel: import('../types.js').BuildingState | undefined;
    for (const b of sim.buildings.values()) {
      if (b.ownerId === player.id && b.hp > 0) {
        myBuildings.push(b);
        if (!citadel && b.type === 'rajadhani' && b.built) citadel = b;
      }
    }
    const villagers: import('../types.js').UnitState[] = [];
    const idleVillagers: import('../types.js').UnitState[] = [];
    const mySheep: import('../types.js').UnitState[] = [];
    const myFishingBoats: import('../types.js').UnitState[] = [];
    const military: import('../types.js').UnitState[] = [];
    let firstUnit: import('../types.js').UnitState | undefined;
    for (const u of sim.units.values()) {
      if (u.ownerId !== player.id || u.hp <= 0) continue;
      if (!firstUnit) firstUnit = u;
      if (u.type === 'villager') {
        villagers.push(u);
        if (u.order.type === 'idle') idleVillagers.push(u);
      } else if (u.type === 'fishing_boat') {
        myFishingBoats.push(u);
      } else {
        const d = UNITS[u.type];
        if (d.isHerdable) mySheep.push(u);
        else if (!d.canGather && !d.canTrade && !d.isHuntable && d.domain !== 'water') military.push(u);
      }
    }
    const anchorX = citadel ? citadel.tileX + 1.5 : firstUnit?.x ?? sim.map.width / 2;
    const anchorY = citadel ? citadel.tileY + 1.5 : firstUnit?.y ?? sim.map.height / 2;
    const civ = CIVILIZATIONS[player.civ];

    // 0. Herd owned sheep right beneath our Rajadhani Citadel (authentic AoE II economy!)
    if (citadel && mySheep.length > 0) {
      const straySheep = mySheep.filter(
        (s) => s.order.type === 'idle' && Math.hypot(s.x - anchorX, s.y - anchorY) > 4.0,
      );
      if (straySheep.length > 0) {
        sim.applyCommand(player.id, {
          type: 'move',
          unitIds: straySheep.map((s) => s.id),
          x: anchorX + 1.8,
          y: anchorY + 1.8,
          attackMove: false,
        });
      }
    }

    // 1. Train Villagers up to target eco count
    const targetVillagers = diff === 'hard' ? 18 : diff === 'medium' ? 13 : 8;
    if (citadel && citadel.queue.length < 2 && villagers.length < targetVillagers) {
      sim.applyCommand(player.id, {
        type: 'train',
        buildingId: citadel.id,
        unitType: 'villager',
      });
    }

    // 2. Build Houses (Grama) when near pop cap
    const unfinishedGrama = myBuildings.some((b) => b.type === 'grama' && !b.built);
    if (player.pop >= player.popCap - 3 && !unfinishedGrama && villagers.length > 0) {
      this.tryBuildNear(sim, player, 'grama', anchorX, anchorY, 4, 10, villagers[0].id);
    }

    // 3. Assign idle villagers with balanced resource quotas (Food / Wood / Gold / Stone)
    if (idleVillagers.length > 0) {
      const counts: Record<ResourceType, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
      for (const v of villagers) {
        if (v.order.type === 'gather' && v.lastGatherResource) {
          counts[v.lastGatherResource]++;
        }
      }
      for (const v of idleVillagers) {
        let wanted: ResourceType = 'food';
        if (counts.food <= counts.wood) wanted = 'food';
        else if (counts.wood <= counts.gold * 1.4 + 2) wanted = 'wood';
        else if (counts.gold <= counts.stone * 2 + 1) wanted = 'gold';
        else wanted = 'stone';

        // Prefer herding/butchering owned sheep near TC or built farm if food!
        if (wanted === 'food') {
          const nearSheep = mySheep.find((s) => Math.hypot(s.x - anchorX, s.y - anchorY) < 7.5);
          if (nearSheep) {
            sim.applyCommand(player.id, {
              type: 'gather',
              unitIds: [v.id],
              animalUnitId: nearSheep.id,
            });
            counts.food++;
            continue;
          }
          const farm = myBuildings.find(
            (b) => b.built && b.type === 'farm' && (b.farmFoodLeft ?? 0) > 20,
          );
          if (farm) {
            sim.applyCommand(player.id, {
              type: 'gather',
              unitIds: [v.id],
              farmBuildingId: farm.id,
            });
            counts.food++;
            continue;
          }
        }
        const node = this.findNearestResource(sim, v.x, v.y, wanted);
        if (node) {
          sim.applyCommand(player.id, {
            type: 'gather',
            unitIds: [v.id],
            resourceId: node.id,
          });
          counts[wanted]++;
        }
      }
    }

    // 4. Construct key infrastructure progressively
    const hasBuilding = (t: BuildingTypeId) => myBuildings.some((b) => b.type === t);
    const builder = idleVillagers[0] ?? villagers[0];
    if (builder) {
      const farms = myBuildings.filter((b) => b.type === 'farm').length;
      if (!hasBuilding('bandar') && player.resources.wood >= 155 && villagers.length >= 5) {
        this.tryBuildNear(sim, player, 'bandar', anchorX, anchorY, 6, 22, builder.id);
      }
      if (!hasBuilding('baoli') && villagers.length >= 6) {
        this.tryBuildNear(sim, player, 'baoli', anchorX, anchorY, 4, 9, builder.id);
      } else if (farms < (diff === 'easy' ? 2 : 5) && player.resources.wood >= 120) {
        const baoli = myBuildings.find((b) => b.type === 'baoli');
        this.tryBuildNear(
          sim,
          player,
          'farm',
          baoli ? baoli.tileX : anchorX,
          baoli ? baoli.tileY : anchorY,
          2,
          6,
          builder.id,
        );
      } else if (!hasBuilding('sainik_shala')) {
        this.tryBuildNear(sim, player, 'sainik_shala', anchorX, anchorY, 5, 11, builder.id);
      } else if (!hasBuilding('dhanush_shala') && player.resources.wood >= 180) {
        this.tryBuildNear(sim, player, 'dhanush_shala', anchorX, anchorY, 5, 11, builder.id);
      } else if (!hasBuilding('ashvashala') && player.resources.wood >= 200) {
        this.tryBuildNear(sim, player, 'ashvashala', anchorX, anchorY, 5, 12, builder.id);
      } else if (player.era >= 2 && !hasBuilding('lohakara')) {
        this.tryBuildNear(sim, player, 'lohakara', anchorX, anchorY, 4, 10, builder.id);
      } else if (player.era >= 2 && !hasBuilding('bazaar') && (player.civ === 'chola' || player.civ === 'sultanate' || player.civ === 'vijayanagara' || player.civ === 'kakatiya')) {
        this.tryBuildNear(sim, player, 'bazaar', anchorX, anchorY, 5, 11, builder.id);
      } else if (player.era >= 2 && !hasBuilding('burj') && (player.civ === 'rajput' || player.civ === 'maratha' || player.civ === 'kakatiya')) {
        this.tryBuildNear(sim, player, 'burj', anchorX, anchorY, 6, 12, builder.id);
      } else if (player.era >= 3 && !hasBuilding('castle') && player.resources.stone >= 550) {
        this.tryBuildNear(sim, player, 'castle', anchorX, anchorY, 6, 13, builder.id);
      } else if (
        player.era >= 3 &&
        !hasBuilding('pilkhana') &&
        isBuildingAvailableForCiv(player.civ, 'pilkhana') &&
        (player.civ === 'vijayanagara' || player.civ === 'chola' || diff === 'hard')
      ) {
        this.tryBuildNear(sim, player, 'pilkhana', anchorX, anchorY, 6, 12, builder.id);
      } else if (player.era >= 2 && !hasBuilding('topkhana') && (player.civ === 'mughal' || player.civ === 'sultanate' || player.era >= 3)) {
        this.tryBuildNear(sim, player, 'topkhana', anchorX, anchorY, 6, 12, builder.id);
      }
    }

    // 5. Advance Historical Eras when affordable
    if (citadel && player.era < 4 && citadel.queue.length < 2) {
      const nextEra = (player.era + 1) as EraNumber;
      const eCost = ERAS[nextEra].cost;
      if (sim.canAfford(player, eCost) && (villagers.length >= 6 || sim.scenarioId)) {
        sim.applyCommand(player.id, { type: 'advance_era', buildingId: citadel.id });
      }
    }

    // 6. Research key technologies
    if (diff !== 'easy') {
      const priorityTechs: TechId[] = [
        'wootz_steel_1',
        'lamellar_armor_1',
        'eri_hydraulics',
        'composite_bowcraft',
        'wootz_steel_2',
        'stirrup_barding',
        'saltpeter_corning',
      ];
      for (const tid of priorityTechs) {
        if (player.techs.includes(tid)) continue;
        if (!isTechAvailableForCiv(player.civ, tid)) continue;
        const tDef = TECHS[tid];
        if (tDef.era > player.era) continue;
        if (tDef.requires && !player.techs.includes(tDef.requires)) continue;
        const b = myBuildings.find((mb) => mb.built && mb.type === tDef.building && mb.queue.length === 0);
        if (b && sim.canAfford(player, sim.getTechCost(player, tid))) {
          sim.applyCommand(player.id, { type: 'research', buildingId: b.id, techId: tid });
          break;
        }
      }
    }

    // 7. Train Civ-flavored Chaturanga + Gunpowder Army
    const maxMilitary = diff === 'hard' ? 42 : diff === 'medium' ? 24 : 12;
    if (military.length < maxMilitary) {
      for (const b of myBuildings) {
        if (!b.built || b.queue.length >= 2) continue;
        const bDef = BUILDINGS[b.type];
        if (!bDef.trains || b.type === 'rajadhani') continue;

        const preferred =
          b.type === 'bandar' && myFishingBoats.length < (diff === 'easy' ? 1 : 3)
            ? 'fishing_boat'
            : this.pickUnitForBuilding(player, b.type, civ.uniqueUnit);
        if (preferred) {
          sim.applyCommand(player.id, {
            type: 'train',
            buildingId: b.id,
            unitType: preferred,
          });
        }
      }
    }

    // 8. Defend base or launch coordinated attack waves + trigger Tactical Abilities!
    let enemyNearBase: import('../types.js').UnitState | undefined;
    for (const eu of sim.units.values()) {
      if (eu.hp <= 0 || eu.ownerId <= 0 || sim.isAlly(player.id, eu.ownerId)) continue;
      const eDef = UNITS[eu.type];
      if (eDef.isHerdable || eDef.isHuntable) continue;
      const dx = eu.x - anchorX;
      const dy = eu.y - anchorY;
      if (dx * dx + dy * dy < 256) {
        enemyNearBase = eu;
        break;
      }
    }

    if (enemyNearBase && military.length > 0) {
      const defenders = military.filter((m) => m.order.type === 'idle' || Math.hypot(m.x - anchorX, m.y - anchorY) < 22);
      if (defenders.length > 0) {
        sim.applyCommand(player.id, {
          type: 'move',
          unitIds: defenders.map((u) => u.id),
          x: enemyNearBase.x,
          y: enemyNearBase.y,
          attackMove: true,
        });
        this.maybeTriggerAbility(sim, player, defenders);
      }
      return;
    }

    const scenario = sim.scenarioId ? SCENARIOS[sim.scenarioId] : undefined;
    const aggressionDelay = scenario?.aiAggressionDelaySec ?? 0;
    const waveThreshold = sim.scenarioId
      ? 6
      : diff === 'hard'
        ? 9
        : diff === 'medium'
          ? 7
          : 5;
    const waveCooldown = diff === 'hard' ? 28 : diff === 'medium' ? 42 : 60;
    const idleMil = military.filter((m) => m.order.type === 'idle');

    if (
      sim.timeSec >= aggressionDelay &&
      idleMil.length >= waveThreshold &&
      sim.timeSec - st.lastWaveTime >= waveCooldown
    ) {
      const target = this.findEnemyTarget(sim, player.id, anchorX, anchorY);
      if (target) {
        st.lastWaveTime = sim.timeSec;
        st.waveCount++;
        sim.applyCommand(player.id, {
          type: 'move',
          unitIds: idleMil.map((u) => u.id),
          x: target.x,
          y: target.y,
          attackMove: true,
        });
      }
    }

    // Trigger tactical ability for units already engaged in combat
    const fighting = military.filter(
      (m) => m.order.type === 'attack_unit' || m.order.type === 'attack_move',
    );
    if (fighting.length >= 4 && diff !== 'easy') {
      this.maybeTriggerAbility(sim, player, fighting);
    }
  }

  private maybeTriggerAbility(
    sim: GameSimulation,
    player: PlayerState,
    units: Array<{ id: number; type: UnitTypeId }>,
  ): void {
    const firstAbility = UNITS[units[0].type].ability;
    if (!firstAbility) return;
    if (sim.timeSec >= (player.abilityCooldowns[firstAbility] ?? 0)) {
      sim.applyCommand(player.id, {
        type: 'use_ability',
        unitIds: units.map((u) => u.id),
        abilityId: firstAbility,
      });
    }
  }

  private pickUnitForBuilding(
    player: PlayerState,
    buildingType: BuildingTypeId,
    uniqueUnit: UnitTypeId,
  ): UnitTypeId | null {
    const bDef = BUILDINGS[buildingType];
    if (!bDef.trains) return null;

    // Prioritize civ unique unit when available!
    if (
      bDef.trains.includes(uniqueUnit) &&
      UNITS[uniqueUnit].era <= player.era &&
      Math.random() < 0.55
    ) {
      return uniqueUnit;
    }

    const candidates = bDef.trains.filter((uid) => {
      const u = UNITS[uid];
      return u.era <= player.era && isUnitAvailableForCiv(player.civ, uid);
    });
    if (candidates.length === 0) return null;
    // Prefer higher-era units
    const sorted = [...candidates].sort((a, b) => UNITS[b].era - UNITS[a].era);
    return sorted[Math.floor(Math.random() * Math.min(2, sorted.length))];
  }

  private tryBuildNear(
    sim: GameSimulation,
    player: PlayerState,
    type: BuildingTypeId,
    cx: number,
    cy: number,
    minR: number,
    maxR: number,
    builderId: number,
  ): boolean {
    const cost = sim.getBuildingCost(player, type);
    if (!sim.canAfford(player, cost)) return false;

    for (let attempt = 0; attempt < 22; attempt++) {
      const ang = (attempt / 22) * Math.PI * 2 + sim.rng.range(0, 0.4);
      const r = minR + (attempt % 4) * ((maxR - minR) / 4);
      const tx = Math.round(cx + Math.cos(ang) * r);
      const ty = Math.round(cy + Math.sin(ang) * r);
      if (sim.canPlaceBuilding(player.id, type, tx, ty)) {
        sim.applyCommand(player.id, {
          type: 'build',
          unitIds: [builderId],
          buildingType: type,
          tileX: tx,
          tileY: ty,
        });
        return true;
      }
    }
    return false;
  }

  private findNearestResource(
    sim: GameSimulation,
    x: number,
    y: number,
    type: ResourceType,
  ) {
    let best = null;
    let bestD = Infinity;
    for (const r of sim.resources.values()) {
      if (r.kind === 'relic' || r.amount <= 0 || r.resourceType !== type) continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private findEnemyTarget(
    sim: GameSimulation,
    playerId: number,
    x: number,
    y: number,
  ): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const b of sim.buildings.values()) {
      if (b.hp <= 0 || sim.isAlly(playerId, b.ownerId)) continue;
      const bx = b.tileX + b.size / 2;
      const by = b.tileY + b.size / 2;
      const d = Math.hypot(bx - x, by - y) - (b.type === 'rajadhani' ? 6 : 0);
      if (d < bestD) {
        bestD = d;
        best = { x: bx, y: by };
      }
    }
    if (best) return best;
    for (const u of sim.units.values()) {
      if (u.hp <= 0 || sim.isAlly(playerId, u.ownerId)) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = { x: u.x, y: u.y };
      }
    }
    return best;
  }
}
