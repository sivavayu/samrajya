import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import {
  CIVILIZATION_LIST,
  FogOfWar,
  GameSimulation,
  isBuildingAvailableForCiv,
  isTechAvailableForCiv,
  isUnitAvailableForCiv,
  type MatchConfig,
} from '@samrajya/shared';

function makeSim(overrides?: Partial<MatchConfig>): GameSimulation {
  return new GameSimulation({
    mode: 'skirmish',
    mapPreset: 'indo_gangetic',
    mapSize: 'small',
    pace: 'classic',
    seed: 4242,
    allowAiTakeover: false,
    players: [
      { id: 1, name: 'Maratha', civ: 'maratha', team: 1, color: '#e07a16', isAI: false },
      { id: 2, name: 'Mughal', civ: 'mughal', team: 2, color: '#2d7cd6', isAI: false },
    ],
    ...overrides,
  });
}

describe('Unified Tech Tree Availability & AAA Navigation/Fog/Steering Algorithms', () => {
  it('enforces per-civilization Tech Tree disabled buildings, units, techs, and unique unit exclusivity', () => {
    // Maratha cannot build Pilkhana or train War Elephants, nor research Eri Hydraulics or Araba Doctrine
    expect(isBuildingAvailableForCiv('maratha', 'pilkhana')).toBe(false);
    expect(isUnitAvailableForCiv('maratha', 'war_elephant')).toBe(false);
    expect(isTechAvailableForCiv('maratha', 'eri_hydraulics')).toBe(false);
    expect(isTechAvailableForCiv('maratha', 'araba_doctrine')).toBe(false);
    expect(isUnitAvailableForCiv('maratha', 'mavala')).toBe(true);
    expect(isUnitAvailableForCiv('maratha', 'zamburak')).toBe(false);

    // Mughal gets Zamburak + Araba Doctrine, lacks Chakram Thrower & Eri Hydraulics
    expect(isUnitAvailableForCiv('mughal', 'zamburak')).toBe(true);
    expect(isTechAvailableForCiv('mughal', 'araba_doctrine')).toBe(true);
    expect(isUnitAvailableForCiv('mughal', 'chakram')).toBe(false);
    expect(isTechAvailableForCiv('mughal', 'eri_hydraulics')).toBe(false);

    // Every civilization has access ONLY to its own unique unit (never another civ's unique unit!)
    for (const civ of CIVILIZATION_LIST) {
      for (const other of CIVILIZATION_LIST) {
        expect(isUnitAvailableForCiv(civ.id, other.uniqueUnit)).toBe(civ.id === other.id);
      }
    }

    // Simulation command layer enforces availability rules too!
    const sim = makeSim();
    const maratha = sim.players.get(1)!;
    maratha.era = 4;
    maratha.resources = { food: 3000, wood: 3000, gold: 3000, stone: 3000 };
    const vil = Array.from(sim.units.values()).find((u) => u.ownerId === 1 && u.type === 'villager')!;
    const beforeBlds = sim.buildings.size;
    sim.applyCommand(1, {
      type: 'build',
      builderIds: [vil.id],
      buildingType: 'pilkhana',
      tileX: Math.floor(vil.x) + 3,
      tileY: Math.floor(vil.y) + 3,
    });
    expect(sim.buildings.size).toBe(beforeBlds);

    // Mughal cannot research eri_hydraulics even at a Baoli
    const mughal = sim.players.get(2)!;
    mughal.era = 4;
    mughal.resources = { food: 3000, wood: 3000, gold: 3000, stone: 3000 };
    const tc2 = Array.from(sim.buildings.values()).find((b) => b.ownerId === 2 && b.type === 'rajadhani')!;
    const baoli = sim.createBuilding(2, 'baoli', tc2.tileX + 4, tc2.tileY, true);
    sim.applyCommand(2, { type: 'research', buildingId: baoli.id, techId: 'eri_hydraulics' });
    expect(baoli.queue.length).toBe(0);
  });

  it('rejects unreachable sealed goals in O(1) via connected-component regions and clamps cleanly to frontier', () => {
    const sim = makeSim({ mapPreset: 'thar_frontier', seed: 901 });
    // Build a completely sealed 7x7 stone wall enclosure around (36..42, 36..42)
    for (let x = 36; x <= 42; x++) {
      for (let y = 36; y <= 42; y++) {
        if (x === 36 || x === 42 || y === 36 || y === 42) {
          sim.createBuilding(2, 'wall', x, y, true);
        }
      }
    }
    sim.step();

    // Asking for path from outside (28, 39) to completely enclosed interior (39, 39)
    // must quickly return a frontier path ending OUTSIDE the wall (never hanging or passing through!)
    const t0 = performance.now();
    const path = sim.nav.findPath(28.5, 39.5, 39.5, 39.5, 1);
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(15);
    expect(path.length).toBeGreaterThan(0);
    const end = path[path.length - 1];
    const insideBox = end.x > 36 && end.x < 42 && end.y > 36 && end.y < 42;
    expect(insideBox).toBe(false);
    // Clamped right next to the outer perimeter wall
    expect(Math.hypot(end.x - 39.5, end.y - 39.5)).toBeLessThan(6.5);
  });

  it('builds smooth Dial O(V) Flow Fields around barriers and supports incremental tile unblocking', () => {
    const sim = makeSim({ mapPreset: 'indo_gangetic', seed: 5512 });
    // Build a long vertical wall barrier at x = 34, y = 26..42
    for (let y = 26; y <= 42; y++) {
      sim.createBuilding(2, 'wall', 34, y, true);
    }
    sim.step();

    const ff = sim.nav.getFlowField(40.5, 34.5, 1, 'land');
    const dir = sim.nav.sampleFlowDirection(ff, 31.5, 34.5);
    expect(dir).not.toBeNull();
    // Directly behind the center of the barrier, flow must steer vertically around the wall (|y| > 0.25)
    expect(Math.abs(dir!.y)).toBeGreaterThan(0.25);

    // Incremental tree unblock immediately opens a previously blocked forest tile without full rebuild
    const tree = Array.from(sim.resources.values()).find((r) => r.kind === 'teak_forest' && !r.felled);
    if (tree) {
      const tx = Math.floor(tree.x);
      const ty = Math.floor(tree.y);
      sim.nav.unblockResourceTile(tx, ty);
      expect(sim.nav.isWalkable(tx, ty, 1, 'land')).toBe(true);
    }
  });

  it('crosses two opposing 16-unit armies smoothly with ORCA-Lite predictive steering without deadlock', () => {
    const sim = makeSim({
      mapPreset: 'indo_gangetic',
      mapSize: 'small',
      seed: 1234,
      players: [
        { id: 1, name: 'AllyA', civ: 'rajput', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'AllyB', civ: 'chola', team: 1, color: '#2d7cd6', isAI: false },
        { id: 3, name: 'Opponent', civ: 'mughal', team: 2, color: '#c93838', isAI: false },
      ],
    });
    // Ensure a clean open dry corridor at (22..46, 14..22) on the map
    for (let y = 12; y <= 24; y++) {
      for (let x = 20; x <= 48; x++) {
        const tile = sim.map.tiles[y * sim.map.width + x];
        if (tile) {
          tile.terrain = 'grass';
          tile.passable = true;
          tile.buildable = true;
        }
      }
    }
    for (const [id, r] of sim.resources) {
      if (r.x >= 20 && r.x <= 48 && r.y >= 12 && r.y <= 24) sim.resources.delete(id);
    }
    sim.nav.rebuild(Array.from(sim.buildings.values()), new Map([[1, 1], [2, 1]]), sim.resources.values());

    const leftSquad: number[] = [];
    const rightSquad: number[] = [];
    for (let i = 0; i < 16; i++) {
      const row = Math.floor(i / 4);
      const col = i % 4;
      const u1 = sim.createUnit(1, 'khandayat', 24 + col * 1.1, 16 + row * 1.1);
      const u2 = sim.createUnit(2, 'khandayat', 40 + col * 1.1, 16 + row * 1.1);
      leftSquad.push(u1.id);
      rightSquad.push(u2.id);
    }

    // Order both 16-unit squads to march straight through each other's positions!
    sim.applyCommand(1, { type: 'move', unitIds: leftSquad, x: 42, y: 18, formation: 'line' });
    sim.applyCommand(2, { type: 'move', unitIds: rightSquad, x: 24, y: 18, formation: 'line' });

    for (let t = 0; t < 260; t++) sim.step();

    const avgLeftX = leftSquad.reduce((s, id) => s + (sim.units.get(id)?.x ?? 0), 0) / leftSquad.length;
    const avgRightX = rightSquad.reduce((s, id) => s + (sim.units.get(id)?.x ?? 0), 0) / rightSquad.length;

    // Both squads cleanly passed through each other and reached their destinations!
    expect(avgLeftX).toBeGreaterThan(38);
    expect(avgRightX).toBeLessThan(28);
  });

  it('maintains exact 3-state parity in incremental reference-counted FogOfWar across move, death, and team change', () => {
    const sim = makeSim({ mapPreset: 'thar_frontier', seed: 707 });
    const fog = new FogOfWar(sim.map.width, sim.map.height, [1, 2]);
    const teamMap = new Map<number, number>([
      [1, 1],
      [2, 2],
    ]);

    const u = sim.createUnit(1, 'sawar', 30.5, 30.5);
    fog.update([u], [], teamMap);
    expect(fog.getState(1, 30, 30)).toBe(2); // visible
    expect(fog.getState(2, 30, 30)).toBe(0); // unexplored for enemy

    // Move unit 15 tiles east: old tile transitions 2 -> 1 (explored), new tile becomes 2 (visible)
    u.x = 45.5;
    u.y = 30.5;
    fog.update([u], [], teamMap);
    expect(fog.getState(1, 30, 30)).toBe(1);
    expect(fog.getState(1, 45, 30)).toBe(2);

    // Convert unit to team 2 (monk conversion): team 1 loses sight (2 -> 1), team 2 gains sight (0 -> 2)
    u.ownerId = 2;
    fog.update([u], [], teamMap);
    expect(fog.getState(1, 45, 30)).toBe(1);
    expect(fog.getState(2, 45, 30)).toBe(2);

    // Unit dies: team 2 tile transitions 2 -> 1 (explored), snapshot stays JSON serializable
    fog.update([], [], teamMap);
    expect(fog.getState(2, 45, 30)).toBe(1);
    const snap = fog.getSnapshot(2);
    expect(snap.cells[30 * sim.map.width + 45]).toBe(1);
    const json = JSON.parse(JSON.stringify(snap));
    expect(Array.isArray(json.cells)).toBe(true);
    expect(json.cells[30 * sim.map.width + 45]).toBe(1);
  });

  it('meets strict AAA simulation tick budget under heavy 160-unit combined-arms skirmish', () => {
    const sim = makeSim({
      mapPreset: 'kaveri_delta',
      mapSize: 'medium',
      seed: 202607,
      players: [
        { id: 1, name: 'Chola', civ: 'chola', team: 1, color: '#e07a16', isAI: false },
        { id: 2, name: 'Mughal', civ: 'mughal', team: 2, color: '#2d7cd6', isAI: false },
      ],
    });
    const cx = sim.map.width / 2;
    const cy = sim.map.height / 2;
    const t1: number[] = [];
    const t2: number[] = [];
    for (let i = 0; i < 80; i++) {
      const u1 = sim.createUnit(1, i % 3 === 0 ? 'longbowman' : i % 3 === 1 ? 'lancer' : 'khandayat', cx - 10 + (i % 10), cy - 4 + Math.floor(i / 10));
      const u2 = sim.createUnit(2, i % 3 === 0 ? 'bandukchi' : i % 3 === 1 ? 'lancer' : 'khandayat', cx + 2 + (i % 10), cy - 4 + Math.floor(i / 10));
      t1.push(u1.id);
      t2.push(u2.id);
    }
    sim.applyCommand(1, { type: 'move', unitIds: t1, x: cx + 6, y: cy, attackMove: true });
    sim.applyCommand(2, { type: 'move', unitIds: t2, x: cx - 6, y: cy, attackMove: true });

    // Warmup JIT
    for (let i = 0; i < 15; i++) sim.step();

    const t0 = performance.now();
    for (let i = 0; i < 60; i++) sim.step();
    const msPerTick = (performance.now() - t0) / 60;
    // Budget: 50ms per 20Hz tick; AAA target < 2.5ms even under Vitest overhead!
    expect(msPerTick).toBeLessThan(2.5);
  });
});
