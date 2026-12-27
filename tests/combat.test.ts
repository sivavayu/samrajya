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
});
