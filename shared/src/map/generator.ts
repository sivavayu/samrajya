import { SeededRNG } from '../rng.js';
import type { MapGrid, MapPresetId, ResourceNode, TerrainType, TileData, Vec2 } from '../types.js';

export interface MapPresetInfo {
  id: MapPresetId;
  name: string;
  region: string;
  description: string;
  tacticalNote: string;
}

export const MAP_PRESETS: Record<MapPresetId, MapPresetInfo> = {
  indo_gangetic: {
    id: 'indo_gangetic',
    name: 'Indo-Gangetic Plains',
    region: 'Hindustan & Doab',
    description:
      'Fertile river-crossed plains with shallow fords, rich farmland soil, and wide open battlefields.',
    tacticalNote: 'Ideal for grand cavalry sweeps, elephant charges, and controlling river fords.',
  },
  deccan_plateau: {
    id: 'deccan_plateau',
    name: 'Deccan Plateau',
    region: 'Tungabhadra & Telangana',
    description:
      'Elevated basalt plateaus and rocky ridges rich in Suvarna gold mines and granite quarries.',
    tacticalNote: 'Hold high-ground ridges for +20% elevation damage bonus and control gold mesas.',
  },
  sahyadri_ghats: {
    id: 'sahyadri_ghats',
    name: 'Sahyadri Ghats',
    region: 'Western Ghats',
    description:
      'Towering mountain spines split by narrow forested passes and elevated hill-fort perches.',
    tacticalNote: 'Fortify chokepoints with Durga walls and unleash forest/hill ambushes.',
  },
  kaveri_delta: {
    id: 'kaveri_delta',
    name: 'Kaveri Delta',
    region: 'Chola Heartland',
    description:
      'Lush braided river channels, shallow crossings, fertile rice soil, and treasure-rich central islands.',
    tacticalNote: 'Contest the central trade islands for gold and Relics while irrigating with Eris.',
  },
  thar_frontier: {
    id: 'thar_frontier',
    name: 'Thar Frontier',
    region: 'Marwar & Rajputana',
    description:
      'Sun-baked desert dunes dotted with fertile palm oases and dramatic sandstone fortress outcrops.',
    tacticalNote: 'Secure central oases for vital wood and food while anchoring stone Durga strongholds.',
  },
};

export const MAP_PRESET_LIST: MapPresetInfo[] = Object.values(MAP_PRESETS);

export interface MapFaunaSpawn {
  kind: 'sheep' | 'deer';
  x: number;
  y: number;
  /** Optional starting owner index (0..playerCount-1), or undefined for neutral Gaia flock */
  nearSpawnIdx?: number;
}

export interface GeneratedMapResult {
  grid: MapGrid;
  spawns: Vec2[];
  resources: ResourceNode[];
  fauna: MapFaunaSpawn[];
}

function hashNoise(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hashNoise(x0, y0, seed);
  const b = hashNoise(x0 + 1, y0, seed);
  const c = hashNoise(x0, y0 + 1, seed);
  const d = hashNoise(x0 + 1, y0 + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    smoothNoise(x, y, 14, seed) * 0.55 +
    smoothNoise(x, y, 7, seed + 17) * 0.3 +
    smoothNoise(x, y, 3.5, seed + 43) * 0.15
  );
}

function makeTile(terrain: TerrainType, elevation: number): TileData {
  const passable = terrain !== 'water' && terrain !== 'mountain';
  const buildable =
    terrain !== 'water' && terrain !== 'shallow' && terrain !== 'mountain';
  return { terrain, elevation, passable, buildable };
}

export function getMapDimensions(size: 'small' | 'medium' | 'large'): number {
  if (size === 'small') return 64;
  if (size === 'large') return 96;
  return 80;
}

export function computeSpawnPoints(
  width: number,
  height: number,
  playerCount: number,
  customAnchors?: Array<{ x: number; y: number }>,
): Vec2[] {
  if (customAnchors && customAnchors.length > 0) {
    return customAnchors.map((a) => ({
      x: Math.round(Math.max(8, Math.min(width - 9, a.x * width))),
      y: Math.round(Math.max(8, Math.min(height - 9, a.y * height))),
    }));
  }
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.35;
  const spawns: Vec2[] = [];
  for (let i = 0; i < playerCount; i++) {
    const angle = (i / playerCount) * Math.PI * 2 + Math.PI * 0.75;
    spawns.push({
      x: Math.round(cx + Math.cos(angle) * radius),
      y: Math.round(cy + Math.sin(angle) * radius),
    });
  }
  return spawns;
}

export function generateMap(
  preset: MapPresetId,
  size: 'small' | 'medium' | 'large',
  seed: number,
  playerCount: number,
  customAnchors?: Array<{ x: number; y: number }>,
): GeneratedMapResult {
  const width = getMapDimensions(size);
  const height = width;
  const rng = new SeededRNG(seed);
  const tiles: TileData[] = new Array(width * height);
  const spawns = computeSpawnPoints(width, height, playerCount, customAnchors);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const nx = x / width;
      const ny = y / height;
      const n = fbm(x, y, seed);
      const n2 = fbm(x + 131, y + 79, seed + 99);

      if (preset === 'indo_gangetic') {
        // Grand meandering Ganga-Yamuna river with navigable deep water, organic coves & generous shallow fords
        const riverCenter =
          0.5 +
          Math.sin(nx * Math.PI * 2.15) * 0.12 +
          Math.cos(nx * Math.PI * 4.3) * 0.025 +
          (nx - 0.5) * 0.34;
        const distRiver = Math.abs(ny - riverCenter);
        const fordBand =
          Math.abs(nx - 0.25) < 0.048 ||
          Math.abs(nx - 0.5) < 0.052 ||
          Math.abs(nx - 0.75) < 0.048;
        if (distRiver < 0.048) {
          tiles[idx] = fordBand ? makeTile('shallow', 1) : makeTile('water', 0);
        } else if (distRiver < 0.062) {
          tiles[idx] = makeTile('shallow', 1);
        } else if (distRiver < 0.13) {
          tiles[idx] = makeTile('fertile', 1);
        } else if (n > 0.67) {
          tiles[idx] = makeTile('forest', 1);
        } else if (n < 0.25) {
          tiles[idx] = makeTile('fertile', 1);
        } else {
          tiles[idx] = makeTile('grass', 1);
        }
      } else if (preset === 'deccan_plateau') {
        // Rocky mesas, elevated ridges + winding Tungabhadra River along eastern basin for docks & fishing!
        const riverX = 0.52 + Math.sin(ny * Math.PI * 2.0) * 0.14;
        const distRiv = Math.abs(nx - riverX);
        const isFord = Math.abs(ny - 0.3) < 0.06 || Math.abs(ny - 0.7) < 0.06;
        if (distRiv < 0.036) {
          tiles[idx] = isFord ? makeTile('shallow', 1) : makeTile('water', 0);
        } else if (n > 0.72) {
          tiles[idx] = makeTile('hill', 2);
        } else if (n > 0.56) {
          tiles[idx] = makeTile('sandstone', 2);
        } else if (n2 > 0.71) {
          tiles[idx] = makeTile('forest', 1);
        } else if (n < 0.28 || distRiv < 0.09) {
          tiles[idx] = makeTile('fertile', 1);
        } else {
          tiles[idx] = makeTile('grass', 1);
        }
      } else if (preset === 'sahyadri_ghats') {
        // Dramatic mountain spine dividing the map + Konkan coastal inlet along southern rim!
        const spine = 0.5 + Math.sin(ny * Math.PI * 2.4) * 0.09 + (ny - 0.5) * 0.28;
        const distSpine = Math.abs(nx - spine);
        const isPass =
          Math.abs(ny - 0.22) < 0.075 ||
          Math.abs(ny - 0.5) < 0.08 ||
          Math.abs(ny - 0.78) < 0.075;
        const coastCurve = 0.89 + Math.sin(nx * Math.PI * 3.1) * 0.035;
        if (ny > coastCurve) {
          tiles[idx] = makeTile('water', 0);
        } else if (ny > coastCurve - 0.025) {
          tiles[idx] = makeTile('shallow', 1);
        } else if (distSpine < 0.055 && !isPass) {
          tiles[idx] = makeTile('mountain', 3);
        } else if (distSpine < 0.12) {
          tiles[idx] = n2 > 0.5 ? makeTile('forest', 2) : makeTile('hill', 2);
        } else if (n > 0.6) {
          tiles[idx] = makeTile('forest', 1);
        } else if (n > 0.48) {
          tiles[idx] = makeTile('hill', 2);
        } else {
          tiles[idx] = makeTile('grass', 1);
        }
      } else if (preset === 'kaveri_delta') {
        // Wide navigable braided delta waterways + organic island coastlines packed with fish shoals!
        const dx = nx - 0.5;
        const dy = ny - 0.5;
        const angle = Math.atan2(dy, dx);
        const organicR = 0.23 + Math.sin(angle * 3 + seed) * 0.022 + Math.cos(angle * 5) * 0.014;
        const distCenter = Math.hypot(dx, dy);
        const ringWater = Math.abs(distCenter - organicR) < 0.052;
        const isFord =
          Math.abs(Math.sin(angle * 2)) < 0.18 || Math.abs(Math.cos(angle * 2)) < 0.16;
        if (ringWater) {
          tiles[idx] = isFord ? makeTile('shallow', 1) : makeTile('water', 0);
        } else if (distCenter < organicR - 0.052) {
          tiles[idx] = n > 0.68 ? makeTile('forest', 1) : makeTile('fertile', 1);
        } else if (n > 0.67) {
          tiles[idx] = makeTile('forest', 1);
        } else if (n < 0.45) {
          tiles[idx] = makeTile('fertile', 1);
        } else {
          tiles[idx] = makeTile('grass', 1);
        }
      } else {
        // thar_frontier: arid dunes, sandstone outcrops, fertile lush oasis lakes with fishing waters
        const dCenter = Math.hypot(nx - 0.5, ny - 0.5);
        const dOasis1 = Math.hypot(nx - 0.32, ny - 0.32);
        const dOasis2 = Math.hypot(nx - 0.68, ny - 0.68);
        const minOasis = Math.min(dCenter, dOasis1, dOasis2);
        if (minOasis < 0.056) {
          tiles[idx] = makeTile('water', 0);
        } else if (minOasis < 0.115) {
          tiles[idx] = makeTile('fertile', 1);
        } else if (n > 0.72) {
          tiles[idx] = makeTile('hill', 2);
        } else if (n > 0.56) {
          tiles[idx] = makeTile('sandstone', 1);
        } else {
          tiles[idx] = makeTile('desert', 1);
        }
      }
    }
  }

  // Flatten and guarantee buildable clearings around each player's starting Citadel
  for (const sp of spawns) {
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const tx = sp.x + dx;
        const ty = sp.y + dy;
        if (tx < 1 || ty < 1 || tx >= width - 1 || ty >= height - 1) continue;
        const d = Math.hypot(dx, dy);
        if (d <= 7.5) {
          const baseTerrain: TerrainType =
            preset === 'thar_frontier'
              ? 'sandstone'
              : preset === 'sahyadri_ghats'
                ? 'hill'
                : 'grass';
          const elev = preset === 'sahyadri_ghats' || preset === 'deccan_plateau' ? 2 : 1;
          tiles[ty * width + tx] = makeTile(baseTerrain, elev);
        }
      }
    }
  }

  // Place guaranteed starting resources + wild map resources & relics
  const resources: ResourceNode[] = [];
  let nextResId = 1;
  const occupied = new Set<string>();

  const tryAddResource = (
    kind: ResourceNode['kind'],
    x: number,
    y: number,
    amount: number,
    allowForestOnly = false,
  ): boolean => {
    const tx = Math.round(x);
    const ty = Math.round(y);
    if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) return false;
    const tile = tiles[ty * width + tx];
    if (!tile.buildable) return false;
    if (allowForestOnly && tile.terrain !== 'forest' && tile.terrain !== 'fertile') return false;
    const key = `${tx},${ty}`;
    if (occupied.has(key)) return false;
    // Keep immediate Rajadhani footprint clear
    for (const sp of spawns) {
      if (Math.hypot(tx - sp.x, ty - sp.y) < 4.3) return false;
    }
    occupied.add(key);
    const resourceType =
      kind === 'orchard' ||
      kind === 'cattle' ||
      kind === 'fish_shoal' ||
      kind === 'shore_fish' ||
      kind === 'carcass'
        ? 'food'
        : kind === 'teak_forest'
          ? 'wood'
          : kind === 'stone_quarry'
            ? 'stone'
            : 'gold';
    resources.push({
      id: nextResId++,
      kind,
      resourceType,
      x: tx + 0.5,
      y: ty + 0.5,
      amount,
      maxAmount: amount,
    });
    return true;
  };

  // Helper: ensure dense woodlines never accidentally seal off shallow river fords or immediate spawns
  const isNearFordOrSpawn = (tx: number, ty: number, spawnPad = 5.6): boolean => {
    for (const sp of spawns) {
      if (Math.hypot(tx - sp.x, ty - sp.y) < spawnPad) return true;
    }
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
          if (tiles[ny * width + nx].terrain === 'shallow') return true;
        }
      }
    }
    return false;
  };

  /**
   * Grow a true contiguous Age of Empires–style DENSE FOREST GROVE (tightly packed adjacent trees
   * where players build a Karkhana Lumber Camp right along the woodline!)
   */
  const growDenseForestPatch = (
    cx: number,
    cy: number,
    targetTrees: number,
    maxRadius: number,
    spawnPad = 6.2,
  ): number => {
    const startX = Math.max(3, Math.min(width - 4, Math.round(cx)));
    const startY = Math.max(3, Math.min(height - 4, Math.round(cy)));
    const frontier: Array<[number, number]> = [[startX, startY]];
    const seen = new Set<string>([`${startX},${startY}`]);
    let placed = 0;

    while (frontier.length > 0 && placed < targetTrees) {
      // Pick organic biased frontier cell to create natural curved woodline silhouettes (never square blocks!)
      const pickIdx = Math.min(frontier.length - 1, Math.floor(rng.next() * Math.min(4, frontier.length)));
      const [tx, ty] = frontier.splice(pickIdx, 1)[0];
      if (tx < 3 || ty < 3 || tx >= width - 3 || ty >= height - 3) continue;
      if (Math.hypot(tx - startX, ty - startY) > maxRadius) continue;
      if (isNearFordOrSpawn(tx, ty, spawnPad)) continue;

      const tile = tiles[ty * width + tx];
      if (!tile.buildable) continue;

      if (tryAddResource('teak_forest', tx, ty, 240)) {
        // Tint dense forest floor underneath so humus, moss & ferns naturally carpet the woodline!
        if (tile.terrain === 'grass' || tile.terrain === 'fertile') {
          tile.terrain = 'forest';
        }
        placed++;
        const dirs: Array<[number, number]> = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, -1],
        ];
        for (const [dx, dy] of dirs) {
          const nx = tx + dx;
          const ny = ty + dy;
          const k = `${nx},${ny}`;
          if (!seen.has(k) && rng.next() < 0.82) {
            seen.add(k);
            frontier.push([nx, ny]);
          }
        }
      }
    }
    return placed;
  };

  // Starting economy clusters around every spawn (Classic AoE II opening!)
  for (const sp of spawns) {
    const baseAngle = rng.range(0, Math.PI * 2);
    const clusters: Array<{
      kind: ResourceNode['kind'];
      angleOffset: number;
      dist: number;
      count: number;
      amount: number;
    }> = [
      { kind: 'orchard', angleOffset: 0.0, dist: 6.2, count: 6, amount: 200 },
      { kind: 'gold_mine', angleOffset: 3.1, dist: 8.0, count: 4, amount: 750 },
      { kind: 'stone_quarry', angleOffset: 4.5, dist: 8.4, count: 4, amount: 650 },
    ];
    for (const cl of clusters) {
      const cx = sp.x + Math.cos(baseAngle + cl.angleOffset) * cl.dist;
      const cy = sp.y + Math.sin(baseAngle + cl.angleOffset) * cl.dist;
      for (let i = 0; i < cl.count; i++) {
        const ox = cx + rng.range(-1.6, 1.6);
        const oy = cy + rng.range(-1.6, 1.6);
        tryAddResource(cl.kind, ox, oy, cl.amount);
      }
    }

    // 4 Scenic Starting Straggler Trees near the Rajadhani (for immediate first-minute timber!)
    for (let s = 0; s < 4; s++) {
      const sa = baseAngle + 0.4 + s * 1.52;
      const sd = 5.4 + rng.range(0, 1.4);
      tryAddResource('teak_forest', sp.x + Math.cos(sa) * sd, sp.y + Math.sin(sa) * sd, 200);
    }

    // 2 Genuine DENSE STARTING WOODLINES (18-24 tightly packed trees each — ideal for Karkhana Lumber Camps!)
    const woodAngles = [baseAngle + 1.85, baseAngle + 5.25];
    for (const wa of woodAngles) {
      const wx = sp.x + Math.cos(wa) * 10.6;
      const wy = sp.y + Math.sin(wa) * 10.6;
      growDenseForestPatch(wx, wy, rng.int(18, 25), 4.6, 6.2);
    }
  }

  // Contested neutral gold mines & stone quarries across map (placed BEFORE wild forests so mines stay clear!)
  const goldClusters = preset === 'deccan_plateau' ? 11 : 8;
  for (let c = 0; c < goldClusters; c++) {
    const cx = rng.int(8, width - 9);
    const cy = rng.int(8, height - 9);
    for (let i = 0; i < 3; i++) {
      tryAddResource('gold_mine', cx + rng.range(-1.5, 1.5), cy + rng.range(-1.5, 1.5), 900);
    }
  }

  const stoneClusters = preset === 'deccan_plateau' || preset === 'thar_frontier' ? 9 : 6;
  for (let c = 0; c < stoneClusters; c++) {
    const cx = rng.int(8, width - 9);
    const cy = rng.int(8, height - 9);
    for (let i = 0; i < 3; i++) {
      tryAddResource('stone_quarry', cx + rng.range(-1.5, 1.5), cy + rng.range(-1.5, 1.5), 750);
    }
  }

  // Neutral wild fruit orchards (living sheep & deer herds provide dynamic animal food instead of static statues!)
  for (let c = 0; c < 6; c++) {
    const cx = rng.int(8, width - 9);
    const cy = rng.int(8, height - 9);
    for (let i = 0; i < 3; i++) {
      tryAddResource('orchard', cx + rng.range(-1.5, 1.5), cy + rng.range(-1.5, 1.5), 180);
    }
  }

  // Sacred Relics (3–5 contested neutral relics near center & flanks)
  const relicSpots: Vec2[] = [
    { x: Math.floor(width * 0.5), y: Math.floor(height * 0.5) },
    { x: Math.floor(width * 0.36), y: Math.floor(height * 0.64) },
    { x: Math.floor(width * 0.64), y: Math.floor(height * 0.36) },
    { x: Math.floor(width * 0.5), y: Math.floor(height * 0.22) },
    { x: Math.floor(width * 0.5), y: Math.floor(height * 0.78) },
  ];
  for (const spot of relicSpots) {
    for (let r = 0; r <= 6; r++) {
      if (tryAddResource('relic', spot.x + r, spot.y, 1)) break;
      if (tryAddResource('relic', spot.x, spot.y + r, 1)) break;
      if (tryAddResource('relic', spot.x - r, spot.y, 1)) break;
    }
  }

  // Dense Wild Indian Forests across natural forest biomes (6–11 thick contiguous groves for Lumber Camps!)
  const denseGroveTarget =
    preset === 'thar_frontier'
      ? 4
      : preset === 'sahyadri_ghats' || preset === 'kaveri_delta'
        ? Math.max(8, Math.floor((width * height) / 720))
        : Math.max(7, Math.floor((width * height) / 860));

  let grovesGrown = 0;
  for (let tries = 0; tries < denseGroveTarget * 10 && grovesGrown < denseGroveTarget; tries++) {
    const tx = rng.int(5, width - 6);
    const ty = rng.int(5, height - 6);
    const tile = tiles[ty * width + tx];
    const prefersForest =
      tile.terrain === 'forest' ||
      (preset === 'thar_frontier' && tile.terrain === 'fertile') ||
      (tries > denseGroveTarget * 4 && (tile.terrain === 'grass' || tile.terrain === 'fertile'));
    if (!prefersForest || isNearFordOrSpawn(tx, ty, 9.5)) continue;
    const count = growDenseForestPatch(tx, ty, rng.int(20, 34), 5.2, 8.2);
    if (count >= 10) grovesGrown++;
  }

  // Plus a light scattering of picturesque solitary trees along meadows & ridges
  const sparseTrees = Math.floor((width * height) / 170);
  for (let i = 0; i < sparseTrees * 2; i++) {
    const tx = rng.int(3, width - 4);
    const ty = rng.int(3, height - 4);
    const tile = tiles[ty * width + tx];
    if ((tile.terrain === 'forest' || tile.terrain === 'fertile' || tile.terrain === 'grass') && !isNearFordOrSpawn(tx, ty, 7.5)) {
      tryAddResource('teak_forest', tx, ty, 200);
    }
  }

  // Spawn Deep-Water Fish Shoals (Fishing Boats) AND Shallow Riverbank Shore Fish (Kisans & Boats!)
  const waterTiles: Array<{ x: number; y: number }> = [];
  const shoreTiles: Array<{ x: number; y: number }> = [];
  for (let ty = 3; ty < height - 3; ty++) {
    for (let tx = 3; tx < width - 3; tx++) {
      const terr = tiles[ty * width + tx].terrain;
      if (terr === 'water') {
        waterTiles.push({ x: tx, y: ty });
        const adjLand =
          (tiles[ty * width + (tx - 1)].passable && tiles[ty * width + (tx - 1)].terrain !== 'water' && tiles[ty * width + (tx - 1)].terrain !== 'shallow') ||
          (tiles[ty * width + (tx + 1)].passable && tiles[ty * width + (tx + 1)].terrain !== 'water' && tiles[ty * width + (tx + 1)].terrain !== 'shallow') ||
          (tiles[(ty - 1) * width + tx].passable && tiles[(ty - 1) * width + tx].terrain !== 'water' && tiles[(ty - 1) * width + tx].terrain !== 'shallow') ||
          (tiles[(ty + 1) * width + tx].passable && tiles[(ty + 1) * width + tx].terrain !== 'water' && tiles[(ty + 1) * width + tx].terrain !== 'shallow');
        if (adjLand) shoreTiles.push({ x: tx, y: ty });
      } else if (terr === 'shallow') {
        shoreTiles.push({ x: tx, y: ty });
      }
    }
  }
  const fishTarget = Math.min(28, Math.max(8, Math.floor(waterTiles.length / 18)));
  const placedFish: Vec2[] = [];
  for (let tries = 0; tries < fishTarget * 8 && placedFish.length < fishTarget && waterTiles.length > 0; tries++) {
    const wt = waterTiles[rng.int(0, waterTiles.length - 1)];
    if (placedFish.some((p) => Math.hypot(p.x - wt.x, p.y - wt.y) < 3.6)) continue;
    placedFish.push({ x: wt.x + 0.5, y: wt.y + 0.5 });
    resources.push({
      id: nextResId++,
      kind: 'fish_shoal',
      resourceType: 'food',
      x: wt.x + 0.5,
      y: wt.y + 0.5,
      amount: 320,
      maxAmount: 320,
    });
  }

  // Authentic Age of Empires Shore Fish along walkable riverbanks & shallows so Kisans can fish from land!
  // Uses a dedicated deterministic sub-RNG so existing seeded map layouts & spawns remain 100% stable!
  const shoreRng = new SeededRNG((seed ^ 0x5f154) >>> 0);
  const shoreTarget = Math.min(24, Math.max(8, Math.floor(shoreTiles.length / 10)));
  const placedShore: Vec2[] = [];

  // Guarantee 2 reachable Shore Fish schools along the closest riverbank/coastline near each player's base!
  for (const sp of spawns) {
    const nearShore = shoreTiles
      .filter((st) => Math.hypot(st.x - sp.x, st.y - sp.y) <= 18)
      .sort((a, b) => Math.hypot(a.x - sp.x, a.y - sp.y) - Math.hypot(b.x - sp.x, b.y - sp.y));
    let addedForSpawn = 0;
    for (const st of nearShore) {
      if (addedForSpawn >= 2) break;
      if (placedShore.some((p) => Math.hypot(p.x - st.x, p.y - st.y) < 3.0)) continue;
      placedShore.push({ x: st.x + 0.5, y: st.y + 0.5 });
      resources.push({
        id: nextResId++,
        kind: 'shore_fish',
        resourceType: 'food',
        x: st.x + 0.5,
        y: st.y + 0.5,
        amount: 220,
        maxAmount: 220,
      });
      addedForSpawn++;
    }
  }

  for (let tries = 0; tries < shoreTarget * 10 && placedShore.length < shoreTarget && shoreTiles.length > 0; tries++) {
    const st = shoreTiles[shoreRng.int(0, shoreTiles.length - 1)];
    if (placedShore.some((p) => Math.hypot(p.x - st.x, p.y - st.y) < 3.2)) continue;
    if (placedFish.some((p) => Math.hypot(p.x - st.x, p.y - st.y) < 2.2)) continue;
    placedShore.push({ x: st.x + 0.5, y: st.y + 0.5 });
    resources.push({
      id: nextResId++,
      kind: 'shore_fish',
      resourceType: 'food',
      x: st.x + 0.5,
      y: st.y + 0.5,
      amount: 220,
      maxAmount: 220,
    });
  }

  // Living Fauna Spawns: Starting Herdable Goshala Sheep flocks near each Citadel + Wild Scoutable Sheep + Chital Deer!
  const fauna: MapFaunaSpawn[] = [];
  const trySpawnFauna = (kind: 'sheep' | 'deer', x: number, y: number, nearSpawnIdx?: number): boolean => {
    const tx = Math.round(x);
    const ty = Math.round(y);
    if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) return false;
    const t = tiles[ty * width + tx];
    if (!t.passable || t.terrain === 'water' || t.terrain === 'shallow') return false;
    fauna.push({ kind, x: tx + 0.5 + rng.range(-0.25, 0.25), y: ty + 0.5 + rng.range(-0.25, 0.25), nearSpawnIdx });
    return true;
  };

  spawns.forEach((sp, spIdx) => {
    // 4 Starting Herdable Sheep grazing right outside each player's Rajadhani (classic AoE II opening!)
    const herdAng = rng.range(0, Math.PI * 2);
    const hx = sp.x + Math.cos(herdAng) * 5.2;
    const hy = sp.y + Math.sin(herdAng) * 5.2;
    for (let i = 0; i < 4; i++) {
      trySpawnFauna('sheep', hx + rng.range(-1.3, 1.3), hy + rng.range(-1.3, 1.3), spIdx);
    }
    // 2 Scoutable Neutral Flocks (2 sheep each) within scouting distance to reward early exploration!
    for (let fl = 0; fl < 2; fl++) {
      const a = herdAng + (fl === 0 ? 2.1 : -2.1);
      const sx = sp.x + Math.cos(a) * 11.5;
      const sy = sp.y + Math.sin(a) * 11.5;
      for (let i = 0; i < 2; i++) {
        trySpawnFauna('sheep', sx + rng.range(-1.2, 1.2), sy + rng.range(-1.2, 1.2));
      }
    }
    // 2 Wild Chital Spotted Deer herds (4 + 3 deer) near the outskirts for dynamic bow/javelin hunting!
    const da = herdAng + Math.PI;
    const dx = sp.x + Math.cos(da) * 11.5;
    const dy = sp.y + Math.sin(da) * 11.5;
    for (let i = 0; i < 4; i++) {
      trySpawnFauna('deer', dx + rng.range(-1.6, 1.6), dy + rng.range(-1.6, 1.6));
    }
    const da2 = herdAng + 0.9;
    const dx2 = sp.x + Math.cos(da2) * 8.6;
    const dy2 = sp.y + Math.sin(da2) * 8.6;
    for (let i = 0; i < 3; i++) {
      trySpawnFauna('deer', dx2 + rng.range(-1.4, 1.4), dy2 + rng.range(-1.4, 1.4));
    }
  });

  return {
    grid: { width, height, tiles, preset, seed },
    spawns,
    resources,
    fauna,
  };
}
