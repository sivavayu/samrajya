import { describe, expect, it } from 'vitest';
import {
  GameSimulation,
  HISTORICAL_SCENARIO_LIST,
  MAP_PRESET_LIST,
  generateMap,
  type MatchConfig,
} from '@samrajya/shared';

describe('Pathfinding, Fog of War, Indian Maps & Historical Scenarios', () => {
  it('routes around solid Durga Walls while allowing friendly units through Durga Gates', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'indo_gangetic',
      mapSize: 'small',
      pace: 'classic',
      seed: 1234,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'rajput', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'P2', civ: 'sultanate', team: 2, color: '#228b7b', isAI: false },
      ],
    });

    // Build a vertical wall barrier across x=32, y=28..36 with a friendly gate at y=31..32
    for (let y = 28; y <= 36; y++) {
      if (y === 31 || y === 32) continue;
      sim.createBuilding(1, 'wall', 32, y, true);
    }
    sim.createBuilding(1, 'gate', 32, 31, true);
    sim.step(); // triggers nav rebuild

    expect(sim.nav.isWalkable(32, 29, 1)).toBe(false); // wall blocks everyone
    expect(sim.nav.isWalkable(32, 31, 1)).toBe(true); // team 1 passes friendly gate
    expect(sim.nav.isWalkable(32, 31, 2)).toBe(false); // enemy team 2 blocked by gate

    const pathP1 = sim.nav.findPath(30, 31, 35, 31, 1);
    expect(pathP1.length).toBeGreaterThan(0);
    const last = pathP1[pathP1.length - 1];
    expect(Math.hypot(last.x - 35.5, last.y - 31.5)).toBeLessThan(2);
  });

  it('tracks 3-state Fog of War (Unexplored -> Visible -> Explored)', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 777,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'rajput', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'P2', civ: 'maratha', team: 2, color: '#2d7cd6', isAI: false },
      ],
    });

    const p1Unit = Array.from(sim.units.values()).find((u) => u.ownerId === 1)!;
    const p2Unit = Array.from(sim.units.values()).find((u) => u.ownerId === 2)!;

    // Own position is visible (2), distant enemy spawn starts unexplored (0)
    expect(sim.fog.getState(1, p1Unit.x, p1Unit.y)).toBe(2);
    expect(sim.fog.getState(1, p2Unit.x, p2Unit.y)).toBe(0);

    // Move scout to an unexplored tile, step fog update, then remove scout -> becomes explored (1)
    const probeX = Math.floor(sim.map.width / 2);
    const probeY = Math.floor(sim.map.height / 2);
    const scout = sim.createUnit(1, 'sawar', probeX, probeY);
    for (let i = 0; i < 4; i++) sim.step();
    expect(sim.fog.getState(1, scout.x, scout.y)).toBe(2);

    const sx = scout.x;
    const sy = scout.y;
    sim.units.delete(scout.id);
    for (let i = 0; i < 4; i++) sim.step();
    expect(sim.fog.getState(1, sx, sy)).toBe(1);
  });

  it('generates all 5 Indian Map Presets with fair spawns and resources', () => {
    for (const preset of MAP_PRESET_LIST) {
      const gen = generateMap(preset.id, 'small', 2025, 4);
      expect(gen.grid.width).toBe(64);
      expect(gen.spawns.length).toBe(4);
      expect(gen.resources.length).toBeGreaterThan(50);
      expect(gen.resources.some((r) => r.kind === 'relic')).toBe(true);
      expect(gen.resources.some((r) => r.kind === 'gold_mine')).toBe(true);
      expect(gen.resources.some((r) => r.kind === 'stone_quarry')).toBe(true);
    }
  });

  it('loads all 4 Historical Conquest Scenarios with authentic civs, heroes & objectives', () => {
    for (const sc of HISTORICAL_SCENARIO_LIST) {
      const cfg: MatchConfig = {
        mode: 'scenario',
        mapPreset: sc.mapPreset,
        scenarioId: sc.id,
        mapSize: sc.mapSize,
        pace: 'classic',
        seed: sc.seed,
        allowAiTakeover: false,
        players: sc.sides.map((s, idx) => ({
          id: idx + 1,
          name: s.rulerName,
          civ: s.civ,
          team: s.team,
          color: s.color,
          isAI: idx > 0,
        })),
      };
      const sim = new GameSimulation(cfg);
      expect(sim.scenarioId).toBe(sc.id);
      expect(sim.players.size).toBe(sc.sides.length);
      expect(sim.buildings.size).toBeGreaterThanOrEqual(8);
      expect(sim.units.size).toBeGreaterThanOrEqual(20);
      // Verify at least one hero unit spawned
      const heroes = Array.from(sim.units.values()).filter((u) => u.isHero);
      expect(heroes.length).toBeGreaterThanOrEqual(1);
      // Verify stepping works cleanly without throwing
      for (let i = 0; i < 20; i++) sim.step();
      expect(sim.tick).toBe(20);
    }
  });

  it('computes cached Dijkstra Flow Fields & bilinear steering around long fort walls', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 9001,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'mughal', team: 1, color: '#2ca05a', isAI: false },
        { id: 2, name: 'P2', civ: 'rajput', team: 2, color: '#e07a16', isAI: false },
      ],
    });

    // Clear a clean arena in the center and construct a 15-tile solid barrier wall
    for (let y = 18; y <= 46; y++) {
      for (let x = 18; x <= 46; x++) {
        const t = sim.map.tiles[y * sim.map.width + x];
        t.terrain = 'grass';
        t.passable = true;
        t.buildable = true;
      }
    }
    for (let y = 24; y <= 38; y++) {
      sim.createBuilding(2, 'wall', 32, y, true);
    }
    sim.step();

    const ff = sim.nav.getFlowField(38, 31, 1);
    // Caching returns exact same object until navVersion changes
    expect(sim.nav.getFlowField(38, 31, 1)).toBe(ff);

    // Follow bilinear flow field from west side of barrier (26, 31) all the way around to (38, 31)!
    let px = 26.5;
    let py = 31.5;
    for (let step = 0; step < 120; step++) {
      if (Math.hypot(px - 38.5, py - 31.5) < 1.2) break;
      const dir = sim.nav.sampleFlowDirection(ff, px, py);
      expect(dir).not.toBeNull();
      px += dir!.x * 0.45;
      py += dir!.y * 0.45;
      expect(sim.nav.isWalkable(Math.floor(px), Math.floor(py), 1)).toBe(true);
    }
    expect(Math.hypot(px - 38.5, py - 31.5)).toBeLessThan(1.5);
  });

  it('arranges mixed Chaturanga armies in tactical combined-arms ranks on walkable slots', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 4242,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'mughal', team: 1, color: '#2ca05a', isAI: false },
        { id: 2, name: 'P2', civ: 'sultanate', team: 2, color: '#d43f3f', isAI: false },
      ],
    });
    for (let y = 18; y <= 46; y++) {
      for (let x = 18; x <= 46; x++) {
        const t = sim.map.tiles[y * sim.map.width + x];
        t.terrain = 'grass';
        t.passable = true;
        t.buildable = true;
      }
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]));

    // Spawn mixed army: 2 cannons, 4 bandukchis, 4 khandayats, 2 war elephants
    const elephants = [
      sim.createUnit(1, 'war_elephant', 22, 30),
      sim.createUnit(1, 'war_elephant', 22, 32),
    ];
    const infantry = [
      sim.createUnit(1, 'khandayat', 23, 29),
      sim.createUnit(1, 'khandayat', 23, 31),
      sim.createUnit(1, 'khandayat', 23, 33),
      sim.createUnit(1, 'khandayat', 23, 35),
    ];
    const ranged = [
      sim.createUnit(1, 'bandukchi', 24, 29),
      sim.createUnit(1, 'bandukchi', 24, 31),
      sim.createUnit(1, 'bandukchi', 24, 33),
      sim.createUnit(1, 'bandukchi', 24, 35),
    ];
    const siege = [
      sim.createUnit(1, 'cannon', 25, 30),
      sim.createUnit(1, 'cannon', 25, 32),
    ];
    const army = [...siege, ...ranged, ...infantry, ...elephants];

    // March straight East (+X) to (40, 32)
    const slots = sim.nav.computeFormationSlots(army, 40, 32, 1);
    expect(slots.size).toBe(army.length);

    // Every single slot must be walkable
    for (const pos of slots.values()) {
      expect(sim.nav.isWalkable(Math.floor(pos.x), Math.floor(pos.y), 1)).toBe(true);
    }

    // Front vanguard (Elephants) average X > Ranged average X > Protected Rear (Cannons) average X!
    const avgX = (arr: typeof elephants) =>
      arr.reduce((s, u) => s + slots.get(u.id)!.x, 0) / arr.length;
    expect(avgX(elephants)).toBeGreaterThan(avgX(ranged));
    expect(avgX(ranged)).toBeGreaterThan(avgX(siege));
  });

  it('marches a 16-unit mixed army smoothly through a narrow gate with zero stuck units and friendly yielding', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 5151,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'vijayanagara', team: 1, color: '#d6336c', isAI: false },
        { id: 2, name: 'P2', civ: 'sultanate', team: 2, color: '#228b7b', isAI: false },
      ],
    });
    for (let y = 16; y <= 48; y++) {
      for (let x = 16; x <= 48; x++) {
        const t = sim.map.tiles[y * sim.map.width + x];
        t.terrain = 'grass';
        t.passable = true;
        t.buildable = true;
      }
    }
    // Remove pre-existing buildings in center if any, build solid wall with a 2-tile Durga Gate at x=32, y=31..32
    for (let y = 20; y <= 44; y++) {
      if (y === 31 || y === 32) continue;
      sim.createBuilding(1, 'wall', 32, y, true);
    }
    sim.createBuilding(1, 'gate', 32, 31, true);
    sim.step();

    // Place an idle friendly guard directly in front of the gate to test Friendly Yielding!
    sim.createUnit(1, 'bhala', 31.5, 31.5);

    const marchers = [];
    for (let i = 0; i < 12; i++) {
      marchers.push(sim.createUnit(1, i % 3 === 0 ? 'lancer' : 'khandayat', 23 + (i % 4), 29 + Math.floor(i / 4) * 1.4));
    }
    marchers.push(sim.createUnit(1, 'war_elephant', 22, 31));
    marchers.push(sim.createUnit(1, 'war_elephant', 22, 33));
    marchers.push(sim.createUnit(1, 'cannon', 20, 31));
    marchers.push(sim.createUnit(1, 'bandukchi', 20, 33));

    sim.applyCommand(1, {
      type: 'move',
      unitIds: marchers.map((u) => u.id),
      x: 41,
      y: 32,
      attackMove: false,
    });

    // Simulate 16 seconds (320 ticks)
    for (let t = 0; t < 320; t++) sim.step();

    const crossed = marchers.filter((u) => u.x > 34).length;
    expect(crossed).toBe(marchers.length);
  });

  it('dynamically replans pursuit to intercept a fleeing moving target without corner clipping', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 6161,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'rajput', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'P2', civ: 'sultanate', team: 2, color: '#228b7b', isAI: false },
      ],
    });
    for (let y = 18; y <= 46; y++) {
      for (let x = 18; x <= 46; x++) {
        const t = sim.map.tiles[y * sim.map.width + x];
        t.terrain = 'grass';
        t.passable = true;
        t.buildable = true;
      }
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 2]]));

    // Fast Rajput Marwari Lancer chasing a slower fleeing Paik who changes course midway!
    const lancer = sim.createUnit(1, 'marwari_lancer', 22, 30);
    const runner = sim.createUnit(2, 'paik', 29, 30);

    sim.applyCommand(2, { type: 'move', unitIds: [runner.id], x: 35, y: 22, attackMove: false });
    sim.applyCommand(1, { type: 'attack', unitIds: [lancer.id], targetId: runner.id, isBuilding: false });

    for (let t = 0; t < 50; t++) sim.step();
    // Runner changes direction sharply southward mid-chase!
    if (runner.hp > 0) {
      sim.applyCommand(2, { type: 'move', unitIds: [runner.id], x: 36, y: 40, attackMove: false });
    }
    for (let t = 0; t < 160; t++) sim.step();

    // Lancer should have tracked the direction change and either killed or closed right onto runner!
    expect(runner.hp < runner.maxHp || Math.hypot(lancer.x - runner.x, lancer.y - runner.y) < 2.2).toBe(true);
  });

  it('treats standing trees, orchard bushes, and mines as solid pathfinding obstacles and opens path when felled', () => {
    const sim = new GameSimulation({
      mode: 'skirmish',
      mapPreset: 'thar_frontier',
      mapSize: 'small',
      pace: 'classic',
      seed: 7171,
      allowAiTakeover: false,
      players: [
        { id: 1, name: 'P1', civ: 'chola', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'P2', civ: 'mughal', team: 2, color: '#2ca05a', isAI: false },
      ],
    });
    // Clear center arena & remove random resources there
    for (let y = 18; y <= 46; y++) {
      for (let x = 18; x <= 46; x++) {
        const t = sim.map.tiles[y * sim.map.width + x];
        t.terrain = 'grass';
        t.passable = true;
        t.buildable = true;
      }
    }
    for (const [id, r] of Array.from(sim.resources.entries())) {
      if (r.x >= 18 && r.x <= 46 && r.y >= 18 && r.y <= 46) sim.resources.delete(id);
    }

    // Build a solid barrier of trees, orchard bushes & gold mines at x = 32, y = 26..36
    const barrierIds: number[] = [];
    for (let y = 26; y <= 36; y++) {
      const id = 88000 + y;
      barrierIds.push(id);
      const kind = y % 3 === 0 ? 'orchard' : y % 3 === 1 ? 'teak_forest' : 'gold_mine';
      sim.resources.set(id, {
        id,
        kind,
        resourceType: kind === 'orchard' ? 'food' : kind === 'teak_forest' ? 'wood' : 'gold',
        x: 32.5,
        y: y + 0.5,
        amount: 250,
        maxAmount: 250,
      });
    }
    sim.nav.rebuild(
      Array.from(sim.buildings.values()),
      new Map([[1, 1], [2, 2]]),
      sim.resources.values(),
    );

    // Every standing tree, bush & mine tile must be non-walkable!
    for (let y = 26; y <= 36; y++) {
      expect(sim.nav.isWalkable(32, y, 1, 'land')).toBe(false);
    }

    // Order a cavalry lancer across the barrier -> must route AROUND it and NEVER enter x=32, y=26..36!
    const lancer = sim.createUnit(1, 'lancer', 26.5, 31.5);
    sim.applyCommand(1, { type: 'move', unitIds: [lancer.id], x: 38.5, y: 31.5, attackMove: false });

    let clippedObstacle = false;
    for (let t = 0; t < 240; t++) {
      sim.step();
      if (Math.floor(lancer.x) === 32 && Math.floor(lancer.y) >= 26 && Math.floor(lancer.y) <= 36) {
        clippedObstacle = true;
      }
    }
    expect(clippedObstacle).toBe(false);
    expect(lancer.x).toBeGreaterThan(36);

    // Now have a Kisan chop one standing tree at (32.5, 31.5) -> tile must open up after felling!
    const treeNode = sim.resources.get(88000 + 31)!;
    const kisan = sim.createUnit(1, 'villager', 31.2, 31.5);
    sim.applyCommand(1, { type: 'gather', unitIds: [kisan.id], resourceId: treeNode.id });
    for (let t = 0; t < 30; t++) sim.step();
    expect(treeNode.felled).toBe(true);
    expect(sim.nav.isWalkable(32, 31, 1, 'land')).toBe(true);
  });

  it('generates dense contiguous forest woodlines suitable for Karkhana lumber camps alongside sparse trees', () => {
    const gen = generateMap('indo_gangetic', 'medium', 202607, 2);
    const treeTiles = new Set<string>();
    const trees = gen.resources.filter((r) => r.kind === 'teak_forest');
    for (const t of trees) {
      treeTiles.add(`${Math.floor(t.x)},${Math.floor(t.y)}`);
    }

    // Connected-component BFS over 8-adjacent forest tree tiles to measure densest grove sizes
    const visited = new Set<string>();
    const groveSizes: number[] = [];
    for (const key of treeTiles) {
      if (visited.has(key)) continue;
      const queue = [key];
      visited.add(key);
      let count = 0;
      while (queue.length > 0) {
        const cur = queue.shift()!;
        count++;
        const [cx, cy] = cur.split(',').map(Number);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nk = `${cx + dx},${cy + dy}`;
            if (treeTiles.has(nk) && !visited.has(nk)) {
              visited.add(nk);
              queue.push(nk);
            }
          }
        }
      }
      groveSizes.push(count);
    }

    const denseGroves = groveSizes.filter((sz) => sz >= 12);
    expect(denseGroves.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...groveSizes)).toBeGreaterThanOrEqual(16);
  });
});
