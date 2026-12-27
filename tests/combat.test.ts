import { describe, expect, it } from 'vitest';
import { GameSimulation } from '@samrajya/shared';

function createDuelSim(civ1: 'chola' | 'rajput' | 'vijayanagara' | 'mughal' | 'maratha' | 'sultanate' = 'chola', civ2: 'chola' | 'rajput' | 'vijayanagara' | 'mughal' | 'maratha' | 'sultanate' = 'sultanate') {
  const sim = new GameSimulation({
    mode: 'skirmish',
    mapPreset: 'indo_gangetic',
    mapSize: 'small',
    pace: 'classic',
    seed: 999,
    allowAiTakeover: false,
    players: [
      { id: 1, name: 'P1', civ: civ1, team: 1, color: '#e07a16', isAI: false },
      { id: 2, name: 'P2', civ: civ2, team: 2, color: '#2d7cd6', isAI: false },
    ],
  });
  // Clear starting units so duels are isolated
  sim.units.clear();
  return sim;
}

describe('Chaturanga Combat Counters, Unique Units & Tactical Abilities', () => {
  it('Bhala Spearmen counter War Elephants far more effectively than Paik Levies', () => {
    const runMatchup = (infantryType: 'bhala' | 'paik') => {
      const sim = createDuelSim('rajput', 'sultanate');
      const ele = sim.createUnit(2, 'war_elephant', 32, 32);
      const squad: number[] = [];
      for (let i = 0; i < 4; i++) {
        const u = sim.createUnit(1, infantryType, 30.2, 30.5 + i * 0.9);
        squad.push(u.id);
      }
      sim.applyCommand(1, { type: 'attack', unitIds: squad, targetId: ele.id, isBuilding: false });
      for (let t = 0; t < 120; t++) sim.step(); // 6s
      return ele.hp;
    };

    const eleHpVsBhala = runMatchup('bhala');
    const eleHpVsPaik = runMatchup('paik');
    expect(eleHpVsBhala).toBeLessThan(eleHpVsPaik - 80);
  });

  it('Baan Rocket Carts deal heavy splash & bonus damage against War Elephants', () => {
    const sim = createDuelSim('mughal', 'sultanate');
    const cart = sim.createUnit(1, 'baan_cart', 26, 32);
    const ele1 = sim.createUnit(2, 'war_elephant', 32, 32);
    const ele2 = sim.createUnit(2, 'war_elephant', 32.8, 32.2);

    sim.applyCommand(1, { type: 'attack', unitIds: [cart.id], targetId: ele1.id, isBuilding: false });
    for (let t = 0; t < 160; t++) sim.step(); // 8s

    expect(ele1.hp).toBeLessThan(ele1.maxHp - 60);
    expect(ele2.hp).toBeLessThan(ele2.maxHp); // splash hit neighboring elephant!
  });

  it('Composite Skirmishers beat Bamboo Longbowmen in an even ranged duel', () => {
    const sim = createDuelSim('chola', 'rajput');
    const skirms: number[] = [];
    const bows: number[] = [];
    for (let i = 0; i < 4; i++) {
      skirms.push(sim.createUnit(1, 'skirmisher', 28, 30 + i).id);
      bows.push(sim.createUnit(2, 'longbowman', 32.5, 30 + i).id);
    }
    sim.applyCommand(1, { type: 'move', unitIds: skirms, x: 32, y: 31, attackMove: true });
    sim.applyCommand(2, { type: 'move', unitIds: bows, x: 28, y: 31, attackMove: true });

    for (let t = 0; t < 260; t++) sim.step();

    const aliveSkirms = skirms.filter((id) => (sim.units.get(id)?.hp ?? 0) > 0).length;
    const aliveBows = bows.filter((id) => (sim.units.get(id)?.hp ?? 0) > 0).length;
    expect(aliveSkirms).toBeGreaterThan(aliveBows);
  });

  it('Vijayanagara Nayaka Howdah Elephant fires arrows while moving', () => {
    const sim = createDuelSim('vijayanagara', 'sultanate');
    const nayaka = sim.createUnit(1, 'nayaka_elephant', 28, 32);
    const enemy = sim.createUnit(2, 'paik', 32, 32);

    // Order pure move (not attack) past the enemy
    sim.applyCommand(1, { type: 'move', unitIds: [nayaka.id], x: 36, y: 32, attackMove: false });
    for (let t = 0; t < 60; t++) sim.step();

    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });

  it('Tactical abilities (Chakravyuha Shield-Wall & Tulughma Flank) activate and enforce cooldowns', () => {
    const sim = createDuelSim('mughal', 'rajput');
    const lancer = sim.createUnit(1, 'lancer', 30, 30);
    const bhala = sim.createUnit(2, 'bhala', 36, 30);

    sim.applyCommand(1, { type: 'use_ability', unitIds: [lancer.id], abilityId: 'tulughma' });
    sim.applyCommand(2, { type: 'use_ability', unitIds: [bhala.id], abilityId: 'chakravyuha' });

    expect(lancer.abilityActiveUntil).toBeGreaterThan(sim.timeSec);
    expect(bhala.abilityActiveUntil).toBeGreaterThan(sim.timeSec);
    expect(sim.players.get(1)!.abilityCooldowns.tulughma).toBeGreaterThan(sim.timeSec + 10);
  });

  it('rallies the ENTIRE nearby army when one ally is attacked in the vicinity', () => {
    const sim = createDuelSim('chola', 'sultanate');
    const scoutTarget = sim.createUnit(1, 'paik', 30, 30);
    // Station 5 friendly soldiers 7-10 tiles away standing idle
    const reinforcements = [
      sim.createUnit(1, 'khandayat', 22, 30),
      sim.createUnit(1, 'khandayat', 22, 32),
      sim.createUnit(1, 'bhala', 23, 28),
      sim.createUnit(1, 'lancer', 21, 31),
      sim.createUnit(1, 'longbowman', 22, 29),
    ];
    const raider = sim.createUnit(2, 'khandayat', 31.2, 30);
    sim.applyCommand(2, { type: 'attack', unitIds: [raider.id], targetId: scoutTarget.id, isBuilding: false });

    for (let t = 0; t < 35; t++) sim.step();

    // Every single nearby soldier should have moved / engaged to assist!
    const responded = reinforcements.filter(
      (u) => u.order.type === 'attack_unit' || Math.hypot(u.x - 22, u.y - 30) > 1.0,
    ).length;
    expect(responded).toBe(reinforcements.length);
  });

  it('makes attacked Kisan villagers flee to safety or shelter instead of standing still to die', () => {
    const sim = createDuelSim('rajput', 'sultanate');
    const kisan = sim.createUnit(1, 'villager', 32, 32);
    const startX = kisan.x;
    const startY = kisan.y;
    const raider = sim.createUnit(2, 'paik', 33.2, 32);

    sim.applyCommand(2, { type: 'attack', unitIds: [raider.id], targetId: kisan.id, isBuilding: false });
    for (let t = 0; t < 45; t++) sim.step();

    // Kisan must have reacted (fleeing or running to garrison) and moved well away from start!
    expect(kisan.order.type === 'move' || kisan.order.type === 'garrison' || kisan.garrisonedInBuildingId !== undefined).toBe(true);
    expect(Math.hypot(kisan.x - startX, kisan.y - startY) > 1.2 || kisan.garrisonedInBuildingId !== undefined).toBe(true);
  });

  it('allows ALL walking land army units (including cavalry & elephants) to garrison in Rajadhani & Burj', () => {
    const sim = createDuelSim('rajput', 'sultanate');
    const tc = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'rajadhani')!;
    const lancer = sim.createUnit(1, 'marwari_lancer', tc.tileX - 1, tc.tileY);
    const elephant = sim.createUnit(1, 'war_elephant', tc.tileX - 1, tc.tileY + 1);
    const sword = sim.createUnit(1, 'khandayat', tc.tileX - 1, tc.tileY + 2);

    sim.applyCommand(1, {
      type: 'garrison',
      unitIds: [lancer.id, elephant.id, sword.id],
      buildingId: tc.id,
    });
    for (let t = 0; t < 50; t++) sim.step();

    expect(tc.garrisonedCount).toBe(3);
  });

  it('supports drag-to-build continuous Durga Stone Wall lines and builder auto-chaining', () => {
    const sim = createDuelSim('rajput', 'sultanate');
    const p1 = sim.players.get(1)!;
    p1.era = 2;
    p1.resources.stone = 200;
    const wx = 30;
    const wy = 30;
    for (let x = wx - 2; x <= wx + 8; x++) {
      for (let y = wy - 2; y <= wy + 2; y++) {
        sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
        sim.map.tiles[y * sim.map.width + x].passable = true;
        sim.map.tiles[y * sim.map.width + x].buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - (wx + 2), r.y - wy) < 6) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    const kisan = sim.createUnit(1, 'villager', wx, wy + 1.5);
    const line = [0, 1, 2, 3, 4].map((dx) => ({ tileX: wx + dx, tileY: wy }));
    sim.applyCommand(1, { type: 'build_wall_line', unitIds: [kisan.id], buildingType: 'wall', tiles: line });

    const walls = Array.from(sim.buildings.values()).filter((b) => b.ownerId === 1 && b.type === 'wall');
    expect(walls.length).toBe(5);

    // Kisan finishes the first wall and automatically chains onto subsequent walls!
    for (let t = 0; t < 340; t++) sim.step();
    const builtCount = walls.filter((w) => w.built).length;
    expect(builtCount).toBeGreaterThanOrEqual(2);
  });

  it('supports Patrol (Z) and 4 Military Formations (Line, Box, Staggered, Wedge)', () => {
    const sim = createDuelSim('chola', 'sultanate');
    const squad: number[] = [];
    for (let i = 0; i < 6; i++) {
      squad.push(sim.createUnit(1, i < 3 ? 'khandayat' : 'longbowman', 26 + (i % 3), 30 + Math.floor(i / 3)).id);
    }
    sim.applyCommand(1, { type: 'set_formation', unitIds: squad, formation: 'staggered' });
    expect(sim.units.get(squad[0])!.formation).toBe('staggered');

    sim.applyCommand(1, { type: 'patrol', unitIds: squad, x: 35, y: 30, formation: 'box' });
    expect(sim.units.get(squad[0])!.order.type).toBe('patrol');
    let maxX = 0;
    let sawReturnLeg = false;
    for (let t = 0; t < 110; t++) {
      sim.step();
      const lead = sim.units.get(squad[0])!;
      if (lead.x > maxX) maxX = lead.x;
      if (lead.order.patrolLeg === 0) sawReturnLeg = true;
    }
    expect(maxX).toBeGreaterThan(33);
    expect(sawReturnLeg).toBe(true);
  });

  it('allows Mandir Vaidya Monks to convert enemy soldiers to your empire', () => {
    const sim = createDuelSim('chola', 'sultanate');
    const monk = sim.createUnit(1, 'healer', 28, 32);
    const enemyKnight = sim.createUnit(2, 'lancer', 33, 32);
    // Keep enemy knight holding ground so monk completes chant cleanly
    sim.applyCommand(2, { type: 'stop', unitIds: [enemyKnight.id], hold: true });
    sim.applyCommand(1, { type: 'attack', unitIds: [monk.id], targetId: enemyKnight.id, isBuilding: false });

    for (let t = 0; t < 150; t++) sim.step(); // 7.5s

    expect(enemyKnight.ownerId).toBe(1);
  });

  it('hunts wild Chital Deer organically with multi-shot javelins, fleeing bursts & fallen carcass', () => {
    const sim = createDuelSim('chola', 'sultanate');
    for (let y = 26; y <= 38; y++) {
      for (let x = 26; x <= 44; x++) {
        sim.map.tiles[y * sim.map.width + x].terrain = 'grass';
        sim.map.tiles[y * sim.map.width + x].passable = true;
        sim.map.tiles[y * sim.map.width + x].buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (Math.hypot(r.x - 34, r.y - 32) < 9) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]), sim.resources.values());

    const deer = sim.createUnit(0, 'deer', 33, 32);
    const kisan = sim.createUnit(1, 'villager', 30.2, 32);
    sim.applyCommand(1, { type: 'gather', unitIds: [kisan.id], animalUnitId: deer.id });

    let deerBolted = false;
    let deerDamagedBeforeDeath = false;
    for (let t = 0; t < 240; t++) {
      sim.step();
      if (deer.hp > 0 && deer.hp < deer.maxHp) {
        deerDamagedBeforeDeath = true;
        if (Math.hypot(deer.x - 33, deer.y - 32) > 1.2) deerBolted = true;
      }
    }
    const deerCarcass = Array.from(sim.resources.values()).find((r) => r.kind === 'carcass' && r.sourceAnimal === 'deer');
    expect(deerDamagedBeforeDeath).toBe(true);
    expect(deerBolted).toBe(true);
    expect(deerCarcass).toBeDefined();
  });

  it('simulates a massive 80-unit pitched skirmish well within the 20Hz frame budget (zero sim lag)', () => {
    const sim = createDuelSim('mughal', 'vijayanagara');
    const a1: number[] = [];
    const a2: number[] = [];
    for (let i = 0; i < 40; i++) {
      const t1 = i < 16 ? 'khandayat' : i < 28 ? 'longbowman' : i < 36 ? 'lancer' : 'war_elephant';
      const t2 = i < 16 ? 'bhala' : i < 28 ? 'bandukchi' : i < 36 ? 'marwari_lancer' : 'nayaka_elephant';
      a1.push(sim.createUnit(1, t1, 24 + (i % 8) * 0.9, 26 + Math.floor(i / 8) * 1.1).id);
      a2.push(sim.createUnit(2, t2, 36 + (i % 8) * 0.9, 26 + Math.floor(i / 8) * 1.1).id);
    }
    sim.applyCommand(1, { type: 'move', unitIds: a1, x: 38, y: 30, attackMove: true });
    sim.applyCommand(2, { type: 'move', unitIds: a2, x: 25, y: 30, attackMove: true });

    const t0 = performance.now();
    for (let t = 0; t < 100; t++) sim.step();
    const avgMs = (performance.now() - t0) / 100;
    // Must stay way under 15ms/tick even during an intense 80-unit battle!
    expect(avgMs).toBeLessThan(15);
  });

  it('validates Kakatiya Lenka unique unit combat effectiveness vs heavy cavalry & Castle multi-arrow defense', () => {
    const sim = createDuelSim('kakatiya', 'rajput');
    const lenkas = [
      sim.createUnit(1, 'lenka', 26, 30),
      sim.createUnit(1, 'lenka', 26, 31.2),
      sim.createUnit(1, 'lenka', 26, 32.4),
    ];
    const lancers = [
      sim.createUnit(2, 'lancer', 30, 30.5),
      sim.createUnit(2, 'lancer', 30, 31.8),
    ];
    sim.applyCommand(1, { type: 'move', unitIds: lenkas.map((u) => u.id), x: 30, y: 31, attackMove: true });
    sim.applyCommand(2, { type: 'move', unitIds: lancers.map((u) => u.id), x: 26, y: 31, attackMove: true });
    for (let t = 0; t < 180; t++) sim.step();

    // 3 Kakatiya Lenkas with bonus vs cavalry decisively defeat 2 Armored Lancers!
    expect(lancers.every((l) => l.hp <= 0)).toBe(true);
    expect(lenkas.some((l) => l.hp > 0)).toBe(true);

    // Castle fires base 2-arrow volley + bonus arrows from garrisoned troops!
    const castle = sim.createBuilding(1, 'castle', 14, 14, true);
    const enemy = sim.createUnit(2, 'khandayat', 19, 15.5);
    let maxProjectiles = 0;
    for (let t = 0; t < 35; t++) {
      sim.step();
      maxProjectiles = Math.max(maxProjectiles, sim.projectiles.filter((p) => p.ownerId === 1).length);
    }
    expect(castle.hp).toBeGreaterThan(4000); // +25% Kakatiya granite fort HP!
    expect(maxProjectiles).toBeGreaterThanOrEqual(2);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });

  it('keeps Kisans fighting when explicitly commanded to attack (never auto-flees upon taking damage)', () => {
    const sim = createDuelSim('kakatiya', 'chola');
    const braveKisan = sim.createUnit(1, 'villager', 26, 30);
    const enemy = sim.createUnit(2, 'paik', 27.2, 30);

    sim.applyCommand(1, {
      type: 'attack',
      unitIds: [braveKisan.id],
      targetId: enemy.id,
      isBuilding: false,
    });
    sim.applyCommand(2, {
      type: 'attack',
      unitIds: [enemy.id],
      targetId: braveKisan.id,
      isBuilding: false,
    });

    for (let t = 0; t < 35; t++) sim.step();

    // Kisan took damage from the enemy Paik, yet stayed on 'attack_unit' and hit back instead of fleeing!
    expect(braveKisan.hp).toBeLessThan(braveKisan.maxHp);
    expect(braveKisan.order.type).toBe('attack_unit');
    expect(braveKisan.fleeUntil).toBeUndefined();
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });
});
