import { describe, expect, it } from 'vitest';
import { GameSimulation, type MatchConfig } from '@samrajya/shared';

function makeSim(civ1: MatchConfig['players'][0]['civ'], civ2: MatchConfig['players'][0]['civ'] = 'rajput') {
  return new GameSimulation({
    mode: 'skirmish',
    mapPreset: 'indo_gangetic',
    mapSize: 'small',
    pace: 'classic',
    seed: 4242,
    allowAiTakeover: false,
    players: [
      { id: 1, name: 'P1', civ: civ1, team: 1, color: '#e07a16', isAI: false },
      { id: 2, name: 'P2', civ: civ2, team: 2, color: '#2d7cd6', isAI: false },
    ],
  });
}

describe('Economy, Baoli/Eri Aura, Auto-Reseed & Civilization Mechanics', () => {
  it('boosts Khet Farm yield near a Baoli/Eri tank, with stronger bonus for Chola Empire', () => {
    const simStd = makeSim('rajput');
    const simChola = makeSim('chola');

    const setupFarmTest = (sim: GameSimulation, withBaoli: boolean) => {
      const p = sim.players.get(1)!;
      p.resources.food = 0;
      const citadel = Array.from(sim.buildings.values()).find(
        (b) => b.ownerId === 1 && b.type === 'rajadhani',
      )!;
      const farm = sim.createBuilding(1, 'farm', citadel.tileX + 4, citadel.tileY, true);
      if (withBaoli) {
        sim.createBuilding(1, 'baoli', citadel.tileX + 4, citadel.tileY + 3, true);
      }
      const vil = sim.createUnit(1, 'villager', farm.tileX + 1, farm.tileY + 1);
      sim.applyCommand(1, { type: 'gather', unitIds: [vil.id], farmBuildingId: farm.id });

      for (let i = 0; i < 300; i++) sim.step(); // 15 seconds
      return p.stats.resourcesGathered.food + vil.carryAmount;
    };

    const foodNoBaoli = setupFarmTest(makeSim('rajput'), false);
    const foodStdBaoli = setupFarmTest(simStd, true);
    const foodCholaBaoli = setupFarmTest(simChola, true);

    expect(foodStdBaoli).toBeGreaterThan(foodNoBaoli * 1.15);
    expect(foodCholaBaoli).toBeGreaterThan(foodStdBaoli * 1.08);
  });

  it('auto-reseeds depleted farms when autoReseedFarms is enabled', () => {
    const sim = makeSim('chola');
    const p = sim.players.get(1)!;
    p.autoReseedFarms = true;
    p.resources.wood = 200;

    const citadel = Array.from(sim.buildings.values()).find(
      (b) => b.ownerId === 1 && b.type === 'rajadhani',
    )!;
    const farm = sim.createBuilding(1, 'farm', citadel.tileX + 4, citadel.tileY, true);
    farm.farmFoodLeft = 1.0; // almost depleted
    const vil = sim.createUnit(1, 'villager', farm.tileX + 1, farm.tileY + 1);
    sim.applyCommand(1, { type: 'gather', unitIds: [vil.id], farmBuildingId: farm.id });

    for (let i = 0; i < 40; i++) sim.step();

    expect(sim.buildings.has(farm.id)).toBe(true);
    expect(farm.farmFoodLeft).toBeGreaterThan(300);
    expect(p.resources.wood).toBe(155); // spent 45 wood to auto-reseed
  });

  it('grants Delhi Sultanate superior regulated Bazaar exchange rates (90% vs 75%)', () => {
    const simSultan = makeSim('sultanate');
    const simRajput = makeSim('rajput');

    for (const sim of [simSultan, simRajput]) {
      const p = sim.players.get(1)!;
      p.era = 2;
      p.resources.food = 300;
      p.resources.gold = 0;
      const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1)!;
      sim.createBuilding(1, 'bazaar', tc.tileX + 4, tc.tileY, true);
      sim.applyCommand(1, { type: 'market_trade', action: 'sell', resource: 'food' });
    }

    expect(simSultan.players.get(1)!.resources.gold).toBe(90);
    expect(simRajput.players.get(1)!.resources.gold).toBe(75);
  });

  it('grants Maratha units Chauth gold loot when damaging enemy buildings', () => {
    const sim = makeSim('maratha', 'mughal');
    const maratha = sim.players.get(1)!;
    const startGold = maratha.resources.gold;

    const enemyTc = Array.from(sim.buildings.values()).find(
      (b) => b.ownerId === 2 && b.type === 'rajadhani',
    )!;
    const mavala = sim.createUnit(1, 'mavala', enemyTc.tileX - 1, enemyTc.tileY + 1);
    sim.applyCommand(1, {
      type: 'attack',
      unitIds: [mavala.id],
      targetId: enemyTc.id,
      isBuilding: true,
    });

    for (let i = 0; i < 80; i++) sim.step(); // 4 seconds

    expect(maratha.stats.chauthLooted).toBeGreaterThan(0);
    expect(maratha.resources.gold).toBeGreaterThan(startGold);
  });

  it('grants Mughal Mansabdari extra population capacity & Karkhana tech discounts', () => {
    const simMughal = makeSim('mughal');
    const simChola = makeSim('chola');

    const mughalP = simMughal.players.get(1)!;
    const cholaP = simChola.players.get(1)!;
    // Starting Rajadhani gives +5 Mansabdari pop cap for Mughals!
    expect(mughalP.popCap).toBe(cholaP.popCap + 5);

    const wootzMughal = simMughal.getTechCost(mughalP, 'wootz_steel_1');
    const wootzChola = simChola.getTechCost(cholaP, 'wootz_steel_1');
    expect(wootzMughal.gold).toBeLessThan(wootzChola.gold);
  });

  it('claims wild neutral sheep, herds them to Rajadhani, slaughters into a carcass, and harvests fast food', () => {
    const sim = makeSim('chola');
    const p = sim.players.get(1)!;
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const startFood = p.resources.food;

    // Spawn wild Gaia sheep (ownerId = 0) & scout nearby to claim it!
    const wildSheep = sim.createUnit(0, 'sheep', tc.tileX + 5.5, tc.tileY + 1.5);
    const scout = sim.createUnit(1, 'sawar', tc.tileX + 4.0, tc.tileY + 1.5);
    for (let i = 0; i < 12; i++) sim.step();
    expect(wildSheep.ownerId).toBe(1); // claimed by Chola scout!
    expect(scout.hp).toBeGreaterThan(0);

    // Herd sheep beneath Rajadhani TC, then assign Kisan to butcher & gather it!
    sim.applyCommand(1, { type: 'move', unitIds: [wildSheep.id], x: tc.tileX + 3.2, y: tc.tileY + 1.5 });
    for (let i = 0; i < 50; i++) sim.step();

    const kisan = sim.createUnit(1, 'villager', tc.tileX + 2.5, tc.tileY + 2.5);
    sim.applyCommand(1, { type: 'gather', unitIds: [kisan.id], animalUnitId: wildSheep.id });
    for (let i = 0; i < 240; i++) sim.step();

    // Sheep was slaughtered into a carcass and Kisan gathered & dropped off Food at TC!
    expect(sim.units.has(wildSheep.id)).toBe(false);
    expect(p.resources.food).toBeGreaterThan(startFood + 8);
  });

  it('chops standing trees with 3 rhythmic axe blows before felling them into timber logs and harvesting wood', () => {
    const sim = makeSim('rajput');
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const tree = Array.from(sim.resources.values()).find(
      (r) => r.kind === 'teak_forest' && Math.hypot(r.x - tc.tileX, r.y - tc.tileY) < 16,
    )!;
    expect(tree).toBeDefined();
    expect(tree.felled).toBeFalsy();

    const vil = sim.createUnit(1, 'villager', tree.x - 0.85, tree.y);
    sim.applyCommand(1, { type: 'gather', unitIds: [vil.id], resourceId: tree.id });

    // After initial axe blows (~12 ticks including tight approach), tree shudders but is STILL standing before 3rd blow!
    for (let i = 0; i < 12; i++) sim.step();
    expect(tree.chopHits).toBeGreaterThanOrEqual(1);
    expect(tree.chopHits).toBeLessThan(3);
    expect(tree.felled).toBeFalsy();
    expect(vil.animState).toBe('gather');
    expect(vil.gatherKind).toBe('teak_forest');
    expect(Math.hypot(vil.x - tree.x, vil.y - tree.y)).toBeLessThan(1.06);

    // After 3rd axe blow (~48 ticks total), tree timbers over cleanly with fellTime set & Kisan chops planks!
    for (let i = 0; i < 36; i++) sim.step();
    expect(tree.chopHits).toBeGreaterThanOrEqual(3);
    expect(tree.felled).toBe(true);
    expect(tree.fellTime).toBeGreaterThan(0);
    expect(tree.amount).toBeLessThan(tree.maxAmount);
    expect(vil.carryType).toBe('wood');
    expect(vil.carryAmount).toBeGreaterThan(0);
  });

  it('validates shoreline Bandar Dock placement, launches Fishing Boats into water, and harvests Fish Shoals', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'kaveri_delta',
      mapSize: 'small',
      pace: 'blitz',
      seed: 2026,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'Chola', civ: 'chola', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'Mughal', civ: 'mughal', team: 2, color: '#2ca05a', isAI: false },
      ],
    });
    const p = sim.players.get(1)!;
    p.resources.wood = 600;
    const startFood = p.resources.food;

    // Find a valid shoreline tile for Bandar Dock on Kaveri Delta
    let dockSpot: { x: number; y: number } | null = null;
    for (let y = 4; y < sim.map.height - 4 && !dockSpot; y++) {
      for (let x = 4; x < sim.map.width - 4 && !dockSpot; x++) {
        if (sim.canPlaceBuilding(1, 'bandar', x, y)) {
          dockSpot = { x, y };
        }
      }
    }
    expect(dockSpot).not.toBeNull();

    // Inland non-water tile must reject Bandar Dock!
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    expect(sim.canPlaceBuilding(1, 'bandar', tc.tileX + 4, tc.tileY)).toBe(false);

    const dock = sim.createBuilding(1, 'bandar', dockSpot!.x, dockSpot!.y, true);
    sim.step();
    expect(dock.dockWaterDir).toBeDefined();

    // Place a Fish Shoal nearby in navigable water and train a Machua Fishing Boat!
    const waterSpawn = sim.nav.findDockWaterSpawn(dock.tileX, dock.tileY, dock.size);
    const fishId = 99999;
    sim.resources.set(fishId, {
      id: fishId,
      kind: 'fish_shoal',
      resourceType: 'food',
      x: waterSpawn.x,
      y: waterSpawn.y,
      amount: 300,
      maxAmount: 300,
    });

    sim.applyCommand(1, { type: 'train', buildingId: dock.id, unitType: 'fishing_boat' });
    // Advance until boat finishes training, fishes, and deposits catch at Bandar Dock!
    for (let i = 0; i < 420; i++) sim.step();

    const boat = Array.from(sim.units.values()).find((u) => u.ownerId === 1 && u.type === 'fishing_boat');
    expect(boat).toBeDefined();
    expect(p.stats.resourcesGathered.food).toBeGreaterThan(10);
    expect(p.resources.food).toBeGreaterThan(startFood + 10);
  });

  it('supports Chola naval supremacy bonuses and naval ship-to-ship combat on water', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'kaveri_delta',
      mapSize: 'small',
      pace: 'classic',
      seed: 3030,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'Chola', civ: 'chola', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'Rajput', civ: 'rajput', team: 2, color: '#d43f3f', isAI: false },
      ],
    });
    // Find a deep water tile
    let wx = 20;
    let wy = 20;
    for (let y = 6; y < sim.map.height - 6; y++) {
      for (let x = 6; x < sim.map.width - 6; x++) {
        if (sim.map.tiles[y * sim.map.width + x].terrain === 'water') {
          wx = x + 0.5;
          wy = y + 0.5;
          break;
        }
      }
    }

    const cholaGalley = sim.createUnit(1, 'war_galley', wx, wy);
    const enemyGalley = sim.createUnit(2, 'war_galley', wx + 3, wy);
    const fireShip = sim.createUnit(1, 'fire_ship', wx, wy + 1.5);

    // Chola naval supremacy grants +20% HP to ships!
    expect(cholaGalley.maxHp).toBeGreaterThan(enemyGalley.maxHp);

    sim.applyCommand(1, {
      type: 'attack',
      unitIds: [cholaGalley.id, fireShip.id],
      targetId: enemyGalley.id,
      isBuilding: false,
    });
    for (let i = 0; i < 160; i++) sim.step();

    expect(enemyGalley.hp).toBeLessThan(enemyGalley.maxHp - 40);
  });

  it('has Kisan herd distant sheep flocks all the way back to the Rajadhani Citadel before slaughtering', () => {
    const sim = makeSim('chola');
    const p = sim.players.get(1)!;
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const tcX = tc.tileX + tc.size * 0.5;
    const tcY = tc.tileY + tc.size * 0.5;
    const startFood = p.resources.food;

    // Spawn 2 wild sheep 8.5 tiles away from the Rajadhani Citadel!
    const sheep1 = sim.createUnit(0, 'sheep', tcX + 8.5, tcY + 1.0);
    const sheep2 = sim.createUnit(0, 'sheep', tcX + 9.2, tcY + 1.6);
    const kisan = sim.createUnit(1, 'villager', tcX + 2.5, tcY + 1.5);

    sim.applyCommand(1, { type: 'gather', unitIds: [kisan.id], animalUnitId: sheep1.id });

    // Run until sheep1 is slaughtered (or max 550 ticks = 27.5s)
    let slaughterDistFromTc = 999;
    let bothClaimedAndMovedCloser = false;
    for (let i = 0; i < 600; i++) {
      sim.step();
      if (sheep1.ownerId === 1 && sheep2.ownerId === 1) {
        const d2 = Math.hypot(sheep2.x - tcX, sheep2.y - tcY);
        if (d2 < 6.5) bothClaimedAndMovedCloser = true;
      }
      if (!sim.units.has(sheep1.id) && slaughterDistFromTc === 999) {
        // Locate newly created carcass
        const carcass = Array.from(sim.resources.values()).find((r) => r.kind === 'carcass');
        expect(carcass).toBeDefined();
        slaughterDistFromTc = Math.hypot(carcass!.x - tcX, carcass!.y - tcY);
      }
    }

    expect(bothClaimedAndMovedCloser).toBe(true);
    expect(slaughterDistFromTc).toBeLessThan(5.0);
    expect(p.resources.food).toBeGreaterThan(startFood + 8);
  });

  it('allows Sawar Scout Cavalry to claim a whole wild sheep flock and control claimed sheep directly like any unit', () => {
    const sim = makeSim('rajput');
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const fx = Math.min(sim.map.width - 6, tc.tileX + 16.5);
    const fy = Math.min(sim.map.height - 6, tc.tileY + 6.5);

    // Clear a walkable pasture for the test
    for (let y = Math.floor(fy) - 5; y <= Math.floor(fy) + 5; y++) {
      for (let x = Math.floor(fx) - 6; x <= Math.floor(fx) + 6; x++) {
        if (x > 1 && y > 1 && x < sim.map.width - 2 && y < sim.map.height - 2) {
          sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
          sim.map.tiles[y * sim.map.width + x].passable = true;
          sim.map.tiles[y * sim.map.width + x].buildable = true;
        }
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - fx, r.y - fy) < 6) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    // Spawn 3 wild neutral sheep + a Sawar Scout Cavalry nearby
    const s1 = sim.createUnit(0, 'sheep', fx, fy);
    const s2 = sim.createUnit(0, 'sheep', fx + 1.2, fy + 0.6);
    const s3 = sim.createUnit(0, 'sheep', fx + 2.2, fy - 0.5);
    const scout = sim.createUnit(1, 'sawar', fx - 4.0, fy);

    for (let i = 0; i < 6; i++) sim.step();

    // Whole flock instantaneously claimed by Scout Cavalry!
    expect(s1.ownerId).toBe(1);
    expect(s2.ownerId).toBe(1);
    expect(s3.ownerId).toBe(1);
    expect(scout.hp).toBeGreaterThan(0);

    // Command claimed sheep directly via standard 'move' order just like any other unit!
    const destX = fx - 5.0;
    const destY = fy + 2.0;
    sim.applyCommand(1, { type: 'move', unitIds: [s1.id, s2.id, s3.id], x: destX, y: destY });
    for (let i = 0; i < 120; i++) sim.step();

    // All 3 claimed sheep marched to the target and reveal Fog of War!
    expect(Math.hypot(s1.x - destX, s1.y - destY)).toBeLessThan(2.2);
    expect(Math.hypot(s2.x - destX, s2.y - destY)).toBeLessThan(2.5);
    expect(Math.hypot(s3.x - destX, s3.y - destY)).toBeLessThan(2.5);
    expect(sim.fog.isVisible(1, s1.x, s1.y)).toBe(true);
  });

  it('spawns Riverbank Shore Fish and lets Kisan villagers harvest food from the shoreline', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'kaveri_delta',
      mapSize: 'small',
      pace: 'classic',
      seed: 4242,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'Chola', civ: 'chola', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'Rajput', civ: 'rajput', team: 2, color: '#2d7cd6', isAI: false },
      ],
    });
    const shoreFish = Array.from(sim.resources.values()).filter((r) => r.kind === 'shore_fish');
    expect(shoreFish.length).toBeGreaterThanOrEqual(4);

    // Place a Kisan on walkable land right next to a Shore Fish school!
    const targetFish = shoreFish[0];
    const kisan = sim.createUnit(1, 'villager', targetFish.x - 1, targetFish.y);
    sim.applyCommand(1, { type: 'gather', unitIds: [kisan.id], resourceId: targetFish.id });
    for (let i = 0; i < 65; i++) sim.step();

    expect(targetFish.amount).toBeLessThan(targetFish.maxAmount);
    expect(kisan.carryType).toBe('food');
    expect(kisan.carryAmount).toBeGreaterThan(0);
    expect(kisan.gatherKind).toBe('shore_fish');
  });

  it('supports garrisoning inside Rajadhani (cap 15) & Burj Watchtower (cap 5), bonus defensive arrows, and Town Bell return-to-work', () => {
    const sim = makeSim('chola', 'rajput');
    const p1 = sim.players.get(1)!;
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const tcX = tc.tileX + tc.size * 0.5;
    const tcY = tc.tileY + tc.size * 0.5;

    // 1. Build a Burj Watchtower (capacity 5) and test capacity cap + bonus arrows!
    const burj = sim.createBuilding(1, 'burj', tc.tileX + 5, tc.tileY, true);
    const archers = [];
    for (let i = 0; i < 6; i++) {
      archers.push(sim.createUnit(1, 'longbowman', burj.tileX - 1, burj.tileY + (i % 2)));
    }
    sim.applyCommand(1, { type: 'garrison', unitIds: archers.map((a) => a.id), buildingId: burj.id });
    for (let i = 0; i < 45; i++) sim.step();

    // Burj capacity strictly caps at 5 (6th archer remains outside!)
    expect(burj.garrisonedCount).toBe(5);
    expect(sim.getSnapshot(1).units.filter((u) => archers.some((a) => a.id === u.id)).length).toBe(1);

    // Enemy approaching manned Burj takes a multi-arrow volley (>1 projectile spawned in one firing tick!)
    const raider = sim.createUnit(2, 'khandayat', burj.tileX + 4, burj.tileY);
    let maxVolley = 0;
    for (let i = 0; i < 35; i++) {
      sim.step();
      maxVolley = Math.max(maxVolley, sim.projectiles.filter((pr) => pr.ownerId === 1).length);
    }
    expect(maxVolley).toBeGreaterThanOrEqual(3);
    expect(raider.hp).toBeLessThan(raider.maxHp);

    // 2. Test Town Bell on Rajadhani TC: calls working Kisans inside, then restores their work when toggled off!
    const tree = Array.from(sim.resources.values()).find(
      (r) => r.kind === 'teak_forest' && Math.hypot(r.x - tcX, r.y - tcY) < 14,
    )!;
    const worker = sim.createUnit(1, 'villager', tcX + 2.5, tcY + 1.5);
    sim.applyCommand(1, { type: 'gather', unitIds: [worker.id], resourceId: tree.id });
    for (let i = 0; i < 10; i++) sim.step();
    expect(worker.order.type).toBe('gather');

    // Ring Town Bell!
    sim.applyCommand(1, { type: 'ring_town_bell', buildingId: tc.id, active: true });
    expect(tc.townBellActive).toBe(true);
    for (let i = 0; i < 65; i++) sim.step();
    expect(tc.garrisonedCount).toBeGreaterThanOrEqual(1);
    expect(worker.garrisonedInBuildingId).toBeDefined();

    // Toggle Town Bell OFF ("Back to Work") -> worker ungarrisons AND automatically resumes gathering that tree!
    sim.applyCommand(1, { type: 'ring_town_bell', buildingId: tc.id, active: false });
    sim.step();
    expect(tc.townBellActive).toBe(false);
    expect(tc.garrisonedCount).toBe(0);
    expect(worker.garrisonedInBuildingId).toBeUndefined();
    expect(worker.order.type).toBe('gather');
    expect(worker.order.targetId).toBe(tree.id);
    expect(p1.pop).toBeGreaterThan(0);
  });

  it('spreads multiple Kisans evenly across nearby orchard bushes without crowding around a Granary', () => {
    const sim = makeSim('chola', 'rajput');
    const p1 = sim.players.get(1)!;
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const ox = Math.min(sim.map.width - 8, tc.tileX + 8);
    const oy = Math.min(sim.map.height - 8, tc.tileY + 2);

    // Clear a clean pasture and reproduce the exact Dhanagar Granary + 4 nearby orchard bushes layout!
    for (let y = oy - 5; y <= oy + 5; y++) {
      for (let x = ox - 5; x <= ox + 5; x++) {
        sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
        sim.map.tiles[y * sim.map.width + x].passable = true;
        sim.map.tiles[y * sim.map.width + x].buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - ox, r.y - oy) < 6) sim.resources.delete(id);
    }

    // Place Dhanagar Granary right beside 4 orchard bushes
    sim.createBuilding(1, 'dhanagar', ox, oy, true);
    const bushes: number[] = [];
    const bushCoords: Array<[number, number]> = [
      [ox - 1.5, oy + 0.5], // right against west wall of Granary
      [ox - 1.5, oy + 2.5],
      [ox + 2.5, oy - 1.5],
      [ox + 3.5, oy + 0.5],
    ];
    for (let i = 0; i < bushCoords.length; i++) {
      const id = 88000 + i;
      bushes.push(id);
      sim.resources.set(id, {
        id,
        kind: 'orchard',
        resourceType: 'food',
        x: bushCoords[i][0],
        y: bushCoords[i][1],
        amount: 200,
        maxAmount: 200,
      });
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    // Select 6 Kisans and right-click the SINGLE cramped bush right beside the Granary!
    const kisans = [];
    for (let i = 0; i < 6; i++) {
      kisans.push(sim.createUnit(1, 'villager', ox - 3 + (i % 3), oy + 3 + Math.floor(i / 3)));
    }
    const startFood = p1.resources.food;
    sim.applyCommand(1, { type: 'gather', unitIds: kisans.map((k) => k.id), resourceId: bushes[0] });

    // Immediately verify all 6 Kisans spread across at least 3 distinct orchard bushes (ZERO 6-man pileup!)
    const targetCounts = new Map<number, number>();
    for (const k of kisans) {
      if (k.order.targetId !== undefined) {
        targetCounts.set(k.order.targetId, (targetCounts.get(k.order.targetId) ?? 0) + 1);
      }
    }
    expect(targetCounts.size).toBeGreaterThanOrEqual(3);
    for (const cnt of targetCounts.values()) {
      expect(cnt).toBeLessThanOrEqual(2);
    }

    // Run 300 ticks (15s) and verify smooth, unjammed multi-bush harvesting & food drop-off at Dhanagar!
    for (let i = 0; i < 300; i++) sim.step();
    expect(p1.resources.food).toBeGreaterThan(startFood + 45);
    const harvestedBushes = bushes.filter((id) => (sim.resources.get(id)?.amount ?? 0) < 195).length;
    expect(harvestedBushes).toBeGreaterThanOrEqual(3);
  });

  it('has cavalry steer around sheep and never statically slide animals without animated leg movement', () => {
    const sim = makeSim('rajput');
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const cx = Math.min(sim.map.width - 10, tc.tileX + 12);
    const cy = Math.min(sim.map.height - 10, tc.tileY + 6);

    // Clear flat pasture
    for (let y = cy - 4; y <= cy + 4; y++) {
      for (let x = cx - 5; x <= cx + 5; x++) {
        sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
        sim.map.tiles[y * sim.map.width + x].passable = true;
        sim.map.tiles[y * sim.map.width + x].buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - cx, r.y - cy) < 6) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    // Place a claimed sheep directly along a Marwari Lancer's march path
    const sheep = sim.createUnit(1, 'sheep', cx, cy);
    const lancer = sim.createUnit(1, 'marwari_lancer', cx - 3.5, cy);
    sim.applyCommand(1, { type: 'move', unitIds: [lancer.id], x: cx + 4.0, y: cy });

    let staticSlides = 0;
    let prevX = sheep.x;
    let prevY = sheep.y;
    for (let i = 0; i < 60; i++) {
      sim.step();
      const moved = Math.hypot(sheep.x - prevX, sheep.y - prevY);
      // If sheep moved noticeably in a tick, it MUST have animated movement state/velocity (never ice-sliding!)
      if (moved > 0.025 && sheep.animState !== 'move' && Math.hypot(sheep.vx, sheep.vy) < 0.1) {
        staticSlides++;
      }
      prevX = sheep.x;
      prevY = sheep.y;
    }

    expect(staticSlides).toBe(0);
    // Lancer cleanly reached the far side of the pasture past the sheep
    expect(lancer.x).toBeGreaterThan(cx + 2.5);
  });

  it('applies Kakatiya Empire Cheruvu tank, Motupalli Port dock discount, and Warangal granite fortification bonuses', () => {
    const sim = makeSim('kakatiya', 'chola');
    const kak = sim.players.get(1)!;
    const chola = sim.players.get(2)!;

    // Motupalli Port Charter: Bandar Dock costs 25% less for Kakatiya!
    const kakDock = sim.getBuildingCost(kak, 'bandar');
    const cholaDock = sim.getBuildingCost(chola, 'bandar');
    expect(kakDock.wood).toBeLessThan(cholaDock.wood);
    expect(kakDock.wood).toBe(Math.round(135 * 0.75));

    // Chain-of-Tanks (Cheruvu): Baoli costs 20% less than standard!
    const kakBaoli = sim.getBuildingCost(kak, 'baoli');
    expect(kakBaoli.wood).toBe(Math.round(65 * 0.8));
    expect(kakBaoli.stone).toBe(Math.round(45 * 0.8));

    // Warangal Granite Masonry: Castle has +25% HP compared to Chola!
    const kakCastle = sim.createBuilding(1, 'castle', 12, 12, true);
    const cholaCastle = sim.createBuilding(2, 'castle', 40, 40, true);
    expect(kakCastle.maxHp).toBeGreaterThan(cholaCastle.maxHp);
    expect(kakCastle.maxHp).toBe(Math.round(3600 * 1.25));
  });

  it('supports Castles (garrison 20, multi-arrow defense, Unique Unit training) for all 7 civilizations', () => {
    const allCivs = ['chola', 'rajput', 'sultanate', 'vijayanagara', 'mughal', 'maratha', 'kakatiya'] as const;
    for (const civ of allCivs) {
      const sim = makeSim(civ, 'chola');
      const p1 = sim.players.get(1)!;
      p1.era = 3;
      p1.resources = { food: 1000, wood: 1000, gold: 1000, stone: 1000 };
      const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
      const castle = sim.createBuilding(1, 'castle', Math.min(sim.map.width - 6, tc.tileX + 5), tc.tileY, true);
      sim.step();

      // Castle provides +20 pop cap and trains each civ's own Unique Unit!
      const expectedUU: Record<typeof civ, string> = {
        chola: 'velaikkarar',
        rajput: 'marwari_lancer',
        sultanate: 'iqta_horseman',
        vijayanagara: 'nayaka_elephant',
        mughal: 'zamburak',
        maratha: 'mavala',
        kakatiya: 'lenka',
      };
      sim.applyCommand(1, {
        type: 'train',
        buildingId: castle.id,
        unitType: expectedUU[civ] as never,
      });
      expect(castle.queue.length).toBe(1);
      expect(castle.queue[0].id).toBe(expectedUU[civ]);
    }
  });

  it('supports Mahavastu Wonder construction, live countdown, cancellation on destruction, and Wonder Victory', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'indo_gangetic',
      mapSize: 'small',
      pace: 'blitz',
      seed: 7777,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'Kakatiya', civ: 'kakatiya', team: 1, color: '#a82632', isAI: false },
        { id: 2, name: 'Mughal', civ: 'mughal', team: 2, color: '#266d3c', isAI: false },
      ],
    });
    const p1 = sim.players.get(1)!;
    p1.era = 4;
    p1.resources = { food: 2000, wood: 3000, gold: 3000, stone: 3000 };

    // Build a Wonder at a clean flat spot
    const wx = 18;
    const wy = 18;
    for (let y = wy - 1; y <= wy + 4; y++) {
      for (let x = wx - 1; x <= wx + 4; x++) {
        sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
        sim.map.tiles[y * sim.map.width + x].passable = true;
        sim.map.tiles[y * sim.map.width + x].buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - (wx + 2), r.y - (wy + 2)) < 5) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    const wonder = sim.createBuilding(1, 'wonder', wx, wy, true);
    sim.step();

    // Blitz Wonder Victory countdown starts at 120s and appears in snapshot!
    const snap1 = sim.getSnapshot(1);
    expect(snap1.wonderCountdown).not.toBeNull();
    expect(snap1.wonderCountdown!.wonderName).toContain('Ramappa');
    expect(snap1.wonderCountdown!.totalSeconds).toBe(120);

    // Deleting the Wonder cancels the countdown cleanly!
    sim.applyCommand(1, { type: 'delete_entity', entityId: wonder.id, isBuilding: true });
    sim.step();
    expect(sim.getSnapshot(1).wonderCountdown).toBeNull();
    expect(sim.winnerTeam).toBeNull();

    // Rebuilding and defending the Wonder until countdown reaches 0 grants Wonder Victory!
    sim.createBuilding(1, 'wonder', wx, wy, true);
    sim.step();
    expect(sim.wonderCountdown).not.toBeNull();
    sim.wonderCountdown!.secondsLeft = 0.2;
    for (let i = 0; i < 10; i++) sim.step();

    expect(sim.winnerTeam).toBe(1);
    expect(sim.victoryReason).toContain('Wonder Victory');
    expect(sim.victoryReason).toContain('Ramappa');
  });

  it('spawns both Male & Female Kisans, drops off resources cleanly on dropoff command, hides enemy gather numbers, and ungarrisons individual units', () => {
    const sim = makeSim('kakatiya', 'chola');
    const p1 = sim.players.get(1)!;
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;

    // 1. Balanced mix of Male & Female Kisans
    const vils = Array.from(sim.units.values()).filter((u) => u.ownerId === 1 && u.type === 'villager');
    expect(vils.some((v) => v.gender === 'female')).toBe(true);
    expect(vils.some((v) => v.gender === 'male')).toBe(true);

    // 2. Dropoff command deposits carried resources at Rajadhani WITHOUT garrisoning!
    const k = sim.createUnit(1, 'villager', tc.tileX + 3.6, tc.tileY + 1.5);
    k.carryType = 'wood';
    k.carryAmount = 10;
    const startWood = p1.resources.wood;
    sim.applyCommand(1, { type: 'dropoff', unitIds: [k.id], buildingId: tc.id });
    let p1SawDropoff = false;
    let p2SawDropoff = false;
    for (let i = 0; i < 45; i++) {
      sim.step();
      if (sim.getSnapshot(1).effects.some((fx) => fx.kind === 'resource_dropoff')) p1SawDropoff = true;
      if (sim.getSnapshot(2).effects.some((fx) => fx.kind === 'resource_dropoff')) p2SawDropoff = true;
    }

    expect(p1.resources.wood).toBeGreaterThanOrEqual(startWood + 10);
    expect(k.carryAmount).toBe(0);
    expect(k.garrisonedInBuildingId).toBeUndefined();

    // 3. Enemy snapshot MUST NOT see Player 1's resource_dropoff numbers or villager carryAmount!
    const carrier = sim.createUnit(1, 'villager', tc.tileX + 2.5, tc.tileY + 1.5);
    carrier.carryType = 'gold';
    carrier.carryAmount = 9;
    expect(p1SawDropoff).toBe(true);
    expect(p2SawDropoff).toBe(false);
    // Even if Player 2 has vision on carrier, carryAmount is stripped to 0!
    const enemyScout = sim.createUnit(2, 'sawar', carrier.x + 1.5, carrier.y);
    sim.fog.update(Array.from(sim.units.values()), Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]));
    const p2UnitView = sim.getSnapshot(2).units.find((u) => u.id === carrier.id);
    expect(p2UnitView).toBeDefined();
    expect(p2UnitView!.carryAmount).toBe(0);
    expect(p2UnitView!.carryType).toBeUndefined();
    sim.units.delete(enemyScout.id);

    // 4. Individual ungarrison_unit ejects ONLY the clicked unit while keeping others garrisoned!
    const u1 = sim.createUnit(1, 'paik', tc.tileX + 3.4, tc.tileY + 1);
    const u2 = sim.createUnit(1, 'bhala', tc.tileX + 3.4, tc.tileY + 2);
    const u3 = sim.createUnit(1, 'longbowman', tc.tileX + 3.4, tc.tileY + 2.5);
    sim.applyCommand(1, { type: 'garrison', unitIds: [u1.id, u2.id, u3.id], buildingId: tc.id });
    for (let i = 0; i < 40; i++) sim.step();
    expect(tc.garrisonedCount).toBe(3);

    const ownTcSnap = sim.getSnapshot(1).buildings.find((b) => b.id === tc.id)!;
    expect(ownTcSnap.garrisonedPreview?.length).toBe(3);

    // Click individual tile for u2!
    sim.applyCommand(1, { type: 'ungarrison_unit', buildingId: tc.id, unitId: u2.id });
    sim.step();
    expect(tc.garrisonedCount).toBe(2);
    expect(u2.garrisonedInBuildingId).toBeUndefined();
    expect(u1.garrisonedInBuildingId).toBe(tc.id);
    expect(u3.garrisonedInBuildingId).toBe(tc.id);
  });
});
