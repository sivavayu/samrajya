import { describe, expect, it } from 'vitest';
import {
  AIController,
  BEGINNER_CAMPAIGNS,
  GameSimulation,
  SCENARIOS,
  VETERAN_CAMPAIGNS,
  type ScenarioDefinition,
} from '@samrajya/shared';

function makeCampaignSim(scenario: ScenarioDefinition): GameSimulation {
  return new GameSimulation({
    mode: 'scenario',
    mapPreset: scenario.mapPreset,
    scenarioId: scenario.id,
    mapSize: scenario.mapSize,
    pace: scenario.track === 'beginner' ? 'blitz' : 'classic',
    seed: scenario.seed,
    allowAiTakeover: false,
    players: scenario.sides.map((s, i) => ({
      id: i + 1,
      name: s.rulerName,
      civ: s.civ,
      team: s.team,
      color: s.color,
      isAI: i !== 0,
      aiDifficulty: scenario.enemyAiDifficulty ?? 'medium',
    })),
  });
}

describe('10 Quest Campaigns (5 Learning + 5 Veteran)', () => {
  it('loads all 5 Beginner and 5 Veteran campaigns cleanly with live quests, opening dispatches, and stable AI', () => {
    expect(BEGINNER_CAMPAIGNS).toHaveLength(5);
    expect(VETERAN_CAMPAIGNS).toHaveLength(5);

    const all10 = [...BEGINNER_CAMPAIGNS, ...VETERAN_CAMPAIGNS];
    for (const sc of all10) {
      const sim = makeCampaignSim(sc);
      const ai = new AIController();
      expect(sim.campaignQuests.length).toBeGreaterThanOrEqual(3);

      // Step 25 ticks (1.25s) so opening narrator dispatch triggers!
      for (let t = 0; t < 25; t++) {
        sim.step();
        ai.update(sim);
      }

      const snap = sim.getSnapshot(1);
      expect(snap.campaignTitle).toBe(sc.title);
      expect(snap.campaignQuests?.length).toBe(sc.quests?.length);
      expect(snap.campaignDispatch).not.toBeNull();
      expect(snap.units.length).toBeGreaterThan(0);
      expect(snap.buildings.length).toBeGreaterThan(0);
      for (const u of snap.units) {
        expect(Number.isFinite(u.x)).toBe(true);
        expect(Number.isFinite(u.y)).toBe(true);
      }
    }
  });

  it('tracks Beginner Mission 1 (Awakening of Orugallu) quests, grants village elder rewards, and triggers Campaign Victory', () => {
    const sim = makeCampaignSim(SCENARIOS.learn_1_orugallu);
    const hero = sim.players.get(1)!;
    const startFood = hero.resources.food;

    // 1. Gather 120 Food -> completes Q1
    hero.stats.resourcesGathered.food = 130;
    for (let t = 0; t < 12; t++) sim.step();
    expect(sim.campaignQuests.find((q) => q.id === 'q1_food')?.completed).toBe(true);

    // 2. Build second Grama House -> completes Q2
    sim.createBuilding(1, 'grama', 10, 10, true);
    // 3. Train villagers up to 7 -> completes Q3 & grants +120F +120W!
    for (let i = 0; i < 3; i++) sim.createUnit(1, 'villager', 12 + i, 12);
    for (let t = 0; t < 12; t++) sim.step();
    expect(sim.campaignQuests.find((q) => q.id === 'q2_wood_house')?.completed).toBe(true);
    expect(sim.campaignQuests.find((q) => q.id === 'q3_kisans')?.completed).toBe(true);
    expect(hero.resources.food).toBeGreaterThanOrEqual(startFood + 120);

    // 4. Train 4 Paiks + Raze 1 Bandit Outpost -> completes all required quests -> Campaign Victory!
    for (let i = 0; i < 4; i++) sim.createUnit(1, 'paik', 14 + i, 14);
    hero.stats.buildingsRazed = 1;
    for (let t = 0; t < 12; t++) sim.step();

    expect(sim.campaignQuests.every((q) => q.completed)).toBe(true);
    expect(sim.winnerTeam).toBe(1);
    expect(sim.victoryReason).toContain('Awakening of Orugallu');
  });

  it('triggers Veteran Mission 1 (Queen Rudrama Devi) Relic Relief Corps, timed siege wave, and stronghold-loss defeat', () => {
    const sim = makeCampaignSim(SCENARIOS.vet_1_warangal);
    const hero = sim.players.get(1)!;

    // Extra campaign relics spawned on map!
    const relics = Array.from(sim.resources.values()).filter((r) => r.kind === 'relic');
    expect(relics.length).toBeGreaterThanOrEqual(3);

    // Enshrining 2 Relics in Thousand Pillar Mandir summons 8 Royal Kakatiya Lenkas + 400 Gold!
    const mandir = Array.from(sim.buildings.values()).find((b) => b.ownerId === 1 && b.type === 'mandir')!;
    const lenkasBefore = Array.from(sim.units.values()).filter((u) => u.ownerId === 1 && u.type === 'lenka').length;
    const goldBefore = hero.resources.gold;
    mandir.garrisonedRelics = 2;
    for (let t = 0; t < 12; t++) sim.step();

    expect(sim.campaignQuests.find((q) => q.id === 'v1_relics_bonus')?.completed).toBe(true);
    const lenkasAfter = Array.from(sim.units.values()).filter((u) => u.ownerId === 1 && u.type === 'lenka').length;
    expect(lenkasAfter).toBe(lenkasBefore + 8);
    expect(hero.resources.gold).toBeGreaterThanOrEqual(goldBefore + 400);

    // Scripted Wave 1 triggers at t >= 75s
    const enemiesBefore = Array.from(sim.units.values()).filter((u) => u.ownerId === 2).length;
    sim.tick = 76 * 20;
    sim.timeSec = 76;
    for (let t = 0; t < 12; t++) sim.step();
    const enemiesAfter = Array.from(sim.units.values()).filter((u) => u.ownerId === 2).length;
    expect(enemiesAfter).toBeGreaterThan(enemiesBefore + 5);

    // If both key strongholds (Rajadhani & Orugallu Castle) fall, failIfKeyLost declares Defeat!
    for (const b of sim.buildings.values()) {
      if (b.ownerId === 1 && b.isKeyObjective) b.hp = 0;
    }
    for (let t = 0; t < 12; t++) sim.step();
    expect(sim.winnerTeam).toBe(2);
    expect(sim.victoryReason).toContain('Defeat');
  });

  it('executes Veteran Mission 5 (Swarajya: Raid on Surat & Raigad Coronation) two-act Chauth heist and Wonder retaliation', () => {
    const sim = makeCampaignSim(SCENARIOS.vet_5_surat);
    const hero = sim.players.get(1)!;

    // Starts with ZERO Gold!
    expect(hero.resources.gold).toBe(0);

    // Completing Act I Chauth raid delivers Surat treasury (+850 W/G/S + 5 Mavalas + 3 Sawars)!
    const mavalasBefore = Array.from(sim.units.values()).filter((u) => u.ownerId === 1 && u.type === 'mavala').length;
    hero.stats.chauthLooted = 225;
    for (let t = 0; t < 12; t++) sim.step();

    expect(sim.campaignQuests.find((q) => q.id === 'v5_chauth')?.completed).toBe(true);
    expect(hero.resources.gold).toBeGreaterThanOrEqual(850);
    const mavalasAfter = Array.from(sim.units.values()).filter((u) => u.ownerId === 1 && u.type === 'mavala').length;
    expect(mavalasAfter).toBe(mavalasBefore + 5);

    // Constructing Raigad Coronation Nagarkhana (Wonder) completes Act II quest and launches Mughal retaliation wave!
    const enemiesBefore = Array.from(sim.units.values()).filter((u) => u.ownerId === 2).length;
    sim.createBuilding(1, 'wonder', 14, 14, true);
    for (let t = 0; t < 12; t++) sim.step();

    expect(sim.campaignQuests.find((q) => q.id === 'v5_coronation')?.completed).toBe(true);
    expect(sim.wonderCountdown).not.toBeNull();
    expect(sim.wonderCountdown!.wonderName).toContain('Raigad');
    const enemiesAfter = Array.from(sim.units.values()).filter((u) => u.ownerId === 2).length;
    expect(enemiesAfter).toBeGreaterThan(enemiesBefore + 10);
  });
});
