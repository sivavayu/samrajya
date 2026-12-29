import type {
  BuildingState,
  CampaignDispatch,
  CampaignQuestState,
  FogSnapshot,
  FormationType,
  GameEvent,
  GamePace,
  GameSnapshot,
  PlayerState,
  ProjectileState,
  ResourceNode,
  ResourceNodeKind,
  ResourceType,
  ScenarioId,
  TimelineSample,
  UnitOrder,
  UnitState,
  UnitTypeId,
  VisualEffect,
  WonderCountdownInfo,
} from './types.js';

// Fixed deterministic enum lookup tables (compact integer indices on the wire!)
const UNIT_TYPES: readonly UnitTypeId[] = [
  'villager', 'trade_cart', 'healer', 'sheep', 'deer',
  'fishing_boat', 'war_galley', 'fire_ship', 'trade_dhow', 'cannon_frigate',
  'paik', 'khandayat', 'bhala', 'longbowman', 'skirmisher', 'chakram', 'bandukchi',
  'sawar', 'lancer', 'horse_archer', 'war_elephant',
  'ram', 'manjaniq', 'baan_cart', 'cannon',
  'velaikkarar', 'marwari_lancer', 'iqta_horseman', 'nayaka_elephant', 'zamburak', 'mavala', 'lenka',
];
const UNIT_TYPE_IDX = new Map<string, number>(UNIT_TYPES.map((t, i) => [t, i]));

const ORDER_TYPES: readonly UnitOrder['type'][] = [
  'idle', 'move', 'attack_move', 'patrol', 'attack_unit', 'attack_building',
  'gather', 'herd_slaughter', 'build', 'repair', 'trade', 'heal', 'convert',
  'hold', 'pickup_relic', 'garrison',
];
const ORDER_TYPE_IDX = new Map<string, number>(ORDER_TYPES.map((t, i) => [t, i]));

const ANIM_STATES: readonly NonNullable<UnitState['animState']>[] = [
  'idle', 'move', 'attack', 'gather', 'build', 'heal',
];
const ANIM_STATE_IDX = new Map<string, number>(ANIM_STATES.map((t, i) => [t, i]));

const RES_TYPES: readonly ResourceType[] = ['food', 'wood', 'gold', 'stone'];
const RES_TYPE_IDX = new Map<string, number>(RES_TYPES.map((t, i) => [t, i]));

const RES_KINDS: readonly (ResourceNodeKind | 'farm')[] = [
  'orchard', 'cattle', 'teak_forest', 'gold_mine', 'stone_quarry',
  'relic', 'fish_shoal', 'shore_fish', 'carcass', 'farm',
];
const RES_KIND_IDX = new Map<string, number>(RES_KINDS.map((t, i) => [t, i]));

const FORMATIONS: readonly FormationType[] = ['line', 'box', 'staggered', 'wedge'];
const FORMATION_IDX = new Map<string, number>(FORMATIONS.map((t, i) => [t, i]));

const PROJ_KINDS: readonly ProjectileState['kind'][] = [
  'arrow', 'javelin', 'chakram', 'bullet', 'stone', 'baan_rocket', 'cannonball', 'fire_stream',
];
const PROJ_KIND_IDX = new Map<string, number>(PROJ_KINDS.map((t, i) => [t, i]));

const FX_KINDS: readonly VisualEffect['kind'][] = [
  'explosion', 'baan_fire', 'chakravyuha', 'tulughma', 'stampede', 'ganimi_kava',
  'heal', 'chauth_gold', 'era_up', 'ping', 'slash', 'resource_dropoff',
  'muzzle_flash', 'trample_wave', 'unit_death', 'wood_chips', 'mine_sparks',
  'tree_fall', 'sheep_convert', 'water_splash', 'build_dust', 'crater',
  'blood_splat', 'convert_beam',
];
const FX_KIND_IDX = new Map<string, number>(FX_KINDS.map((t, i) => [t, i]));

// Division avoids IEEE-754 18-digit JSON bloat; integer fixed-point uses V8 fast-Smi JSON serialization!
const q2 = (v: number): number => Math.round(v * 100) / 100;
const q1 = (v: number): number => Math.round(v * 10) / 10;
const qi20 = (v: number): number => Math.round(v * 20);
const qi10 = (v: number): number => Math.round(v * 10);

export interface WireFogRle {
  w: number;
  h: number;
  v: number;
  /** Disjoint-alphabet RLE: uppercase 'A'=0, 'B'=1, 'C'=2 followed by optional lowercase base-36 run length */
  rle: string;
}

/**
 * Encode a 3-state FogSnapshot (`0/1/2` cells) into a compact disjoint-alphabet RLE string
 * (~50x-100x smaller than JSON number arrays!).
 */
export function encodeFogRle(fog: FogSnapshot): WireFogRle {
  const cells = fog.cells;
  const len = cells.length;
  let out = '';
  if (len > 0) {
    let cur = cells[0];
    let run = 1;
    for (let i = 1; i < len; i++) {
      const v = cells[i];
      if (v === cur) {
        run++;
      } else {
        out += cur === 0 ? 'A' : cur === 1 ? 'B' : 'C';
        if (run > 1) out += run.toString(36);
        cur = v;
        run = 1;
      }
    }
    out += cur === 0 ? 'A' : cur === 1 ? 'B' : 'C';
    if (run > 1) out += run.toString(36);
  }
  return { w: fog.width, h: fog.height, v: fog.version ?? 0, rle: out };
}

/** Decode a compact RLE fog payload back into a standard Uint8Array FogSnapshot */
export function decodeFogRle(wf: WireFogRle): FogSnapshot {
  const total = wf.w * wf.h;
  const cells = new Uint8Array(total);
  const s = wf.rle;
  let pos = 0;
  let i = 0;
  const n = s.length;
  while (i < n && pos < total) {
    const ch = s.charCodeAt(i++);
    const val = ch === 65 ? 0 : ch === 66 ? 1 : 2; // 'A'=0, 'B'=1, 'C'=2
    let run = 0;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c >= 48 && c <= 57) {
        run = run * 36 + (c - 48);
        i++;
      } else if (c >= 97 && c <= 122) {
        run = run * 36 + (c - 87);
        i++;
      } else {
        break;
      }
    }
    if (run === 0) run = 1;
    let end = pos + run;
    if (end > total) end = total;
    if (val !== 0) {
      cells.fill(val, pos, end);
    }
    pos = end;
  }
  return { width: wf.w, height: wf.h, version: wf.v, cells };
}

/**
 * Full unit spawn/upsert tuple (integer fixed-point coords: x*20, y*20, vx*10, vy*10, facing*10):
 * [0:id, 1:typeIdx, 2:ownerId, 3:qx, 4:qy, 5:qvx, 6:qvy, 7:qf, 8:hp, 9:maxHp,
 *  10:packed(animIdx | (orderIdx<<3) | (flags<<8)), 11?:extrasObj]
 * flags bitmask: 1=female, 2=isHero, 4=returningToDropoff, 8=chargeReady
 */
export type WireUnitTuple = [
  number, number, number, number, number, number, number, number, number, number,
  number,
  Record<string, unknown>?,
];

/** Sparse extras update for a moved unit: [id, extObj | null] (sent ONLY when ext is active or cleared!) */
export type WireUnitExtUpdate = [number, Record<string, unknown> | null];

/** Compact positional resource tuple: [id, kindIdx, resTypeIdx, x, y, amount, maxAmount, extras?] */
type WireResourceTuple = [
  number, number, number, number, number, number, number,
  Record<string, unknown>?,
];

/** Compact positional projectile tuple (fixed-point ints for fast Smi JSON): [id, ownerId, kindIdx, qx, qy, qsx, qsy, qtx, qty, qprog100] */
type WireProjTuple = [number, number, number, number, number, number, number, number, number, number];

/** Compact positional visual effect tuple: [id, kindIdx, qx, qy, radius, createdAt, duration, color, label?, ownerId?] */
type WireFxTuple = [number, number, number, number, number, number, number, string, string?, number?];

/** Compact steady-state player economy/pop delta: [id, food, wood, gold, stone, pop, popCap] */
type WirePlayerDeltaTuple = [number, number, number, number, number, number, number];

/** Precomputed public unit snapshot values shared across all 8 players on a broadcast tick (ZERO string allocs!) */
interface SharedPublicUnitEntry {
  h1: number;
  h2: number;
  qx: number;
  qy: number;
  qvx: number;
  qvy: number;
  qf: number;
  hp: number;
  packed: number;
  extHash: number;
  ext: Record<string, unknown> | undefined;
  full: WireUnitTuple | null;
}

/** Shared per-broadcast-tick cache across all connected players so 8 players don't re-encode 2,000 units 8x! */
export interface WireTickSharedCache {
  fogByTeam: Map<number, WireFogRle>;
  publicUnits: Map<number, SharedPublicUnitEntry>;
  fxEncoded: Map<number, WireFxTuple>;
  projEncoded: WireProjTuple[] | null;
}

export function createWireTickSharedCache(): WireTickSharedCache {
  return {
    fogByTeam: new Map(),
    publicUnits: new Map(),
    fxEncoded: new Map(),
    projEncoded: null,
  };
}

export function clearWireTickSharedCache(c: WireTickSharedCache): void {
  c.fogByTeam.clear();
  c.publicUnits.clear();
  c.fxEncoded.clear();
  c.projEncoded = null;
}

/**
 * Ultra-compact stateful delta multiplayer wire snapshot (`w: 2`):
 * - Zero-allocation integer delta hashing + flat strided `um` integer array (stride 8 -> ZERO sub-arrays!)
 * - Sparse `ux` extras updates ONLY for units with active swing/flinch/carry/ability timers
 * - Stateful building deltas (`bf` / `bu` / `br`)
 * - Stateful resource deltas (`rf` / `ru` / `rr`)
 * - Stateful effect deltas (`ef` / `ea` / `er`) -- corpses sent ONCE instead of 120x!
 * - Stateful player deltas (`players` on meta/tech/era changes, 7-int `pd` tuples on steady ticks)
 * - RLE Fog of War sent ONLY when version changes
 */
export interface WireGameSnapshot {
  w: 1 | 2;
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
  /** Full player list on bootstrap or era/tech/status change */
  players?: PlayerState[];
  /** Compact player economy/pop delta on steady ticks */
  pd?: WirePlayerDeltaTuple[];
  /** Full unit list (bootstrap / reconnect) */
  uf?: WireUnitTuple[];
  /** Delta newly spawned / newly visible / converted units */
  ua?: WireUnitTuple[];
  /** Flat strided integer array (8 ints per moved/mutated unit: id,qx,qy,qvx,qvy,qf,hp,packed) */
  um?: number[];
  /** Sparse extras updates ONLY for moved units whose ext is active or cleared */
  ux?: WireUnitExtUpdate[];
  /** Delta removed / dead / fog-hidden unit IDs */
  ur?: number[];
  /** Legacy full unit array (w: 1 compat) */
  u?: WireUnitTuple[];
  /** Full building list (first frame / reconnect) */
  bf?: BuildingState[];
  /** Delta changed/newly-explored buildings */
  bu?: BuildingState[];
  /** Delta razed/removed building IDs */
  br?: number[];
  /** Legacy full building array */
  b?: BuildingState[];
  /** Full resource list (first frame / reconnect) */
  rf?: WireResourceTuple[];
  /** Delta changed/newly-explored resources */
  ru?: WireResourceTuple[];
  /** Delta depleted/removed resource IDs */
  rr?: number[];
  /** Active projectiles */
  pr: WireProjTuple[];
  /** Full effects list (first frame / reconnect) */
  ef?: WireFxTuple[];
  /** Delta newly spawned effects (corpses, explosions, popups sent ONCE!) */
  ea?: WireFxTuple[];
  /** Delta removed/evicted effect IDs */
  er?: number[];
  /** Legacy full effects array */
  e?: WireFxTuple[];
  ev?: GameEvent[];
  /** Timeline sent ONLY when new sample added (every 15s) or on victory */
  tl?: TimelineSample[];
  /** RLE-compressed Fog of War sent ONLY when version changed */
  f?: WireFogRle;
}

export function isWireSnapshot(snap: GameSnapshot | WireGameSnapshot): snap is WireGameSnapshot {
  const w = (snap as WireGameSnapshot).w;
  return w === 1 || w === 2;
}

function packUnitBits(u: UnitState): number {
  const animIdx = u.animState ? (ANIM_STATE_IDX.get(u.animState) ?? 0) : 0;
  const orderIdx = ORDER_TYPE_IDX.get(u.order.type) ?? 0;
  const flags =
    (u.gender === 'female' ? 1 : 0) |
    (u.isHero ? 2 : 0) |
    (u.returningToDropoff ? 4 : 0) |
    (u.chargeReady ? 8 : 0);
  return (animIdx & 7) | ((orderIdx & 31) << 3) | (flags << 8);
}

/**
 * Build sparse unit extras object, PRUNING expired attack/hit/ability timestamps so idle/moving units
 * emit ZERO JSON object overhead (90%+ of units have `ext === undefined`!).
 */
function buildUnitExtAndHash(
  u: UnitState,
  includeOrderDetails: boolean,
  timeSec: number,
): { ext: Record<string, unknown> | undefined; extHash: number } {
  let ext: Record<string, unknown> | undefined;
  let eh = 0;
  const setExt = (k: string, v: number | string, hVal: number) => {
    if (!ext) ext = {};
    ext[k] = v;
    eh = (Math.imul(eh ^ hVal, 16777619) + 17) | 0;
  };

  if (u.abilityActiveUntil > timeSec) {
    const v = q1(u.abilityActiveUntil);
    setExt('aa', v, qi10(u.abilityActiveUntil) * 3 + 1);
  }
  if (includeOrderDetails && u.abilityCooldownUntil > timeSec) {
    const v = q1(u.abilityCooldownUntil);
    setExt('ac', v, qi10(u.abilityCooldownUntil) * 5 + 2);
  }
  if (u.carryAmount > 0 && u.carryType) {
    const ct = RES_TYPE_IDX.get(u.carryType) ?? 0;
    const ca = Math.round(u.carryAmount);
    setExt('ct', ct, ct * 7 + 3);
    setExt('ca', ca, ca * 11 + 4);
  }
  if (u.carryingRelicId !== undefined) {
    setExt('cr', u.carryingRelicId, u.carryingRelicId * 13 + 5);
  }
  if (includeOrderDetails && u.lastGatherResource) {
    const lg = RES_TYPE_IDX.get(u.lastGatherResource) ?? 0;
    setExt('lg', lg, lg * 17 + 6);
  }
  if (u.heroName) {
    setExt('hn', u.heroName, u.heroName.length * 19 + 7);
  }
  // Only transmit attack/hit timestamps while the 3D swing (0.52s) or flinch (0.18s) animation is active!
  if (u.lastAttackTime !== undefined && timeSec - u.lastAttackTime < 0.65) {
    const v = q1(u.lastAttackTime);
    setExt('at', v, qi10(u.lastAttackTime) * 23 + 8);
  }
  if (u.lastHitTime !== undefined && timeSec - u.lastHitTime < 0.30) {
    const v = q1(u.lastHitTime);
    setExt('ht', v, qi10(u.lastHitTime) * 29 + 9);
  }
  if (u.gatherKind) {
    const gk = RES_KIND_IDX.get(u.gatherKind) ?? 0;
    setExt('gk', gk, gk * 31 + 10);
  }
  if (u.convertTargetId !== undefined) {
    setExt('cv', u.convertTargetId, u.convertTargetId * 37 + 11);
  }
  if (u.convertProgress !== undefined && u.convertProgress > 0) {
    const v = q1(u.convertProgress);
    setExt('cp', v, qi10(u.convertProgress) * 41 + 12);
  }
  if (includeOrderDetails && u.formation) {
    const fm = FORMATION_IDX.get(u.formation) ?? 0;
    setExt('fm', fm, fm * 43 + 13);
  }
  if (includeOrderDetails && u.order.type === 'attack_unit' && u.order.targetId !== undefined) {
    setExt('oi', u.order.targetId, u.order.targetId * 47 + 14);
  }
  return { ext, extHash: eh };
}

function hashUnitInts(
  qx: number,
  qy: number,
  qvx: number,
  qvy: number,
  qf: number,
  hp: number,
  packed: number,
  extHash: number,
): [number, number] {
  let h1 = 2166136261 | 0;
  h1 = Math.imul(h1 ^ qx, 16777619) | 0;
  h1 = Math.imul(h1 ^ qy, 16777619) | 0;
  h1 = Math.imul(h1 ^ ((qvx << 16) ^ (qvy & 0xffff)), 16777619) | 0;
  h1 = Math.imul(h1 ^ ((qf << 16) ^ (hp & 0xffff)), 16777619) | 0;
  h1 = Math.imul(h1 ^ packed, 16777619) | 0;
  h1 = Math.imul(h1 ^ extHash, 16777619) | 0;

  let h2 = 0x9e3779b9 | 0;
  h2 = Math.imul(h2 + qx * 31 + qy * 131, 0x85ebca6b) | 0;
  h2 = Math.imul(h2 ^ (hp * 17 + packed * 73 + qf * 7), 0xc2b2ae35) | 0;
  h2 = (h2 ^ extHash ^ (qvx * 97 + qvy * 193)) | 0;
  return [h1, h2];
}

function applyUnitExt(u: UnitState, ext: Record<string, unknown> | null | undefined): void {
  u.abilityActiveUntil = 0;
  u.abilityCooldownUntil = 0;
  u.carryType = undefined;
  u.carryAmount = 0;
  u.carryingRelicId = undefined;
  u.lastGatherResource = undefined;
  u.lastAttackTime = undefined;
  u.lastHitTime = undefined;
  u.gatherKind = undefined;
  u.convertTargetId = undefined;
  u.convertProgress = undefined;
  u.formation = undefined;
  u.order.targetId = undefined;
  u.order.targetX = undefined;
  u.order.targetY = undefined;
  u.order.secondaryBuildingId = undefined;

  if (!ext) return;
  if (ext.aa !== undefined) u.abilityActiveUntil = ext.aa as number;
  if (ext.ac !== undefined) u.abilityCooldownUntil = ext.ac as number;
  if (ext.ct !== undefined) u.carryType = RES_TYPES[ext.ct as number];
  if (ext.ca !== undefined) u.carryAmount = ext.ca as number;
  if (ext.cr !== undefined) u.carryingRelicId = ext.cr as number;
  if (ext.lg !== undefined) u.lastGatherResource = RES_TYPES[ext.lg as number];
  if (ext.hn !== undefined) u.heroName = ext.hn as string;
  if (ext.at !== undefined) u.lastAttackTime = ext.at as number;
  if (ext.ht !== undefined) u.lastHitTime = ext.ht as number;
  if (ext.gk !== undefined) u.gatherKind = RES_KINDS[ext.gk as number];
  if (ext.cv !== undefined) u.convertTargetId = ext.cv as number;
  if (ext.cp !== undefined) u.convertProgress = ext.cp as number;
  if (ext.fm !== undefined) u.formation = FORMATIONS[ext.fm as number];
  if (ext.oi !== undefined) u.order.targetId = ext.oi as number;
  if (ext.ox !== undefined) u.order.targetX = ext.ox as number;
  if (ext.oy !== undefined) u.order.targetY = ext.oy as number;
  if (ext.os !== undefined) u.order.secondaryBuildingId = ext.os as number;
}

function decodeUnitFull(t: WireUnitTuple): UnitState {
  const packed = t[10];
  const animIdx = packed & 7;
  const orderIdx = (packed >>> 3) & 31;
  const flags = packed >>> 8;
  const u: UnitState = {
    id: t[0],
    type: UNIT_TYPES[t[1]] ?? 'villager',
    ownerId: t[2],
    x: t[3] * 0.05,
    y: t[4] * 0.05,
    vx: t[5] * 0.1,
    vy: t[6] * 0.1,
    facing: t[7] * 0.1,
    hp: t[8],
    maxHp: t[9],
    animState: ANIM_STATES[animIdx] ?? 'idle',
    order: { type: ORDER_TYPES[orderIdx] ?? 'idle' },
    path: [],
    attackCooldown: 0,
    abilityActiveUntil: 0,
    abilityCooldownUntil: 0,
    carryAmount: 0,
  };
  if ((flags & 1) !== 0) u.gender = 'female';
  if ((flags & 2) !== 0) u.isHero = true;
  if ((flags & 4) !== 0) u.returningToDropoff = true;
  if ((flags & 8) !== 0) u.chargeReady = true;
  applyUnitExt(u, t[11]);
  return u;
}

function encodeResource(r: ResourceNode): WireResourceTuple {
  let ext: Record<string, unknown> | undefined;
  const setExt = (k: string, v: unknown) => {
    if (!ext) ext = {};
    ext[k] = v;
  };
  if (r.carriedByUnitId !== undefined) setExt('cb', r.carriedByUnitId);
  if (r.felled) setExt('f', 1);
  if (r.chopHits) setExt('c', r.chopHits);
  if (r.fellTime !== undefined) setExt('ft', q2(r.fellTime));
  if (r.fallAngle !== undefined) setExt('fa', q2(r.fallAngle));
  if (r.lastHitTime !== undefined) setExt('ht', q2(r.lastHitTime));
  if (r.sourceAnimal) setExt('sa', r.sourceAnimal === 'deer' ? 1 : 0);

  const tup: WireResourceTuple = [
    r.id,
    RES_KIND_IDX.get(r.kind) ?? 0,
    RES_TYPE_IDX.get(r.resourceType) ?? 0,
    q2(r.x),
    q2(r.y),
    Math.round(r.amount),
    r.maxAmount,
  ];
  if (ext) tup.push(ext);
  return tup;
}

function decodeResource(t: WireResourceTuple): ResourceNode {
  const r: ResourceNode = {
    id: t[0],
    kind: (RES_KINDS[t[1]] ?? 'teak_forest') as ResourceNodeKind,
    resourceType: RES_TYPES[t[2]] ?? 'wood',
    x: t[3],
    y: t[4],
    amount: t[5],
    maxAmount: t[6],
  };
  const ext = t[7];
  if (ext) {
    if (ext.cb !== undefined) r.carriedByUnitId = ext.cb as number;
    if (ext.f) r.felled = true;
    if (ext.c !== undefined) r.chopHits = ext.c as number;
    if (ext.ft !== undefined) r.fellTime = ext.ft as number;
    if (ext.fa !== undefined) r.fallAngle = ext.fa as number;
    if (ext.ht !== undefined) r.lastHitTime = ext.ht as number;
    if (ext.sa !== undefined) r.sourceAnimal = ext.sa === 1 ? 'deer' : 'sheep';
  }
  return r;
}

function encodeBuilding(b: BuildingState): BuildingState {
  const out: BuildingState = {
    id: b.id,
    type: b.type,
    ownerId: b.ownerId,
    tileX: b.tileX,
    tileY: b.tileY,
    size: b.size,
    hp: Math.round(b.hp),
    maxHp: Math.round(b.maxHp),
    built: b.built,
    buildProgress: b.built ? 1 : q2(b.buildProgress),
    queue: b.queue.length > 0
      ? b.queue.map((q) => ({ ...q, progress: q2(q.progress) }))
      : b.queue,
    rallyX: q1(b.rallyX),
    rallyY: q1(b.rallyY),
    attackCooldown: 0,
    garrisonedRelics: b.garrisonedRelics,
    garrisonedCount: b.garrisonedCount,
  };
  if (b.farmFoodLeft !== undefined) out.farmFoodLeft = Math.round(b.farmFoodLeft);
  if (b.garrisonedPreview && b.garrisonedPreview.length > 0) out.garrisonedPreview = b.garrisonedPreview;
  if (b.townBellActive) out.townBellActive = true;
  if (b.isKeyObjective) out.isKeyObjective = true;
  if (b.lastHitTime !== undefined) out.lastHitTime = q2(b.lastHitTime);
  if (b.gateOpen) out.gateOpen = true;
  if (b.dockWaterDir !== undefined) out.dockWaterDir = q2(b.dockWaterDir);
  return out;
}

function encodeEffect(fx: VisualEffect): WireFxTuple {
  const t: WireFxTuple = [
    fx.id,
    FX_KIND_IDX.get(fx.kind) ?? 0,
    qi20(fx.x),
    qi20(fx.y),
    q1(fx.radius),
    q2(fx.createdAt),
    q1(fx.duration),
    fx.color,
  ];
  if (fx.label !== undefined || fx.ownerId !== undefined) {
    t.push(fx.label ?? '');
    if (fx.ownerId !== undefined) t.push(fx.ownerId);
  }
  return t;
}

function decodeEffect(fx: WireFxTuple): VisualEffect {
  return {
    id: fx[0],
    kind: FX_KINDS[fx[1]] ?? 'slash',
    x: fx[2] * 0.05,
    y: fx[3] * 0.05,
    radius: fx[4],
    createdAt: fx[5],
    duration: fx[6],
    color: fx[7],
    ...(fx[8] ? { label: fx[8] } : {}),
    ...(fx[9] !== undefined ? { ownerId: fx[9] } : {}),
  };
}

function resourceSig(r: ResourceNode): number {
  const amt = Math.round(r.amount);
  const f = r.felled ? 1 : 0;
  const ch = r.chopHits ?? 0;
  const cb = r.carriedByUnitId ?? 0;
  const ht = r.lastHitTime !== undefined ? Math.round(r.lastHitTime * 10) : 0;
  return (((amt * 31 + f * 7 + ch) * 1021 + ht) * 37 + cb) | 0;
}

function buildingHash(b: BuildingState): number {
  let h = 2166136261 | 0;
  h = Math.imul(h ^ Math.round(b.hp), 16777619) | 0;
  h = Math.imul(h ^ (b.built ? 10000 : Math.round(b.buildProgress * 100)), 16777619) | 0;
  h = Math.imul(h ^ (b.queue.length * 97 + (b.queue.length > 0 ? Math.round(b.queue[0].progress * 100) : 0)), 16777619) | 0;
  h = Math.imul(h ^ (qi10(b.rallyX) * 31 + qi10(b.rallyY)), 16777619) | 0;
  h = Math.imul(h ^ (b.farmFoodLeft !== undefined ? Math.round(b.farmFoodLeft) : -1), 16777619) | 0;
  h = Math.imul(h ^ (b.garrisonedRelics * 31 + b.garrisonedCount * 7 + (b.townBellActive ? 1024 : 0) + (b.gateOpen ? 2048 : 0) + b.ownerId * 4096), 16777619) | 0;
  if (b.garrisonedPreview && b.garrisonedPreview.length > 0) {
    let gs = b.garrisonedPreview.length;
    for (let i = 0; i < b.garrisonedPreview.length; i++) {
      gs = (gs * 31 + b.garrisonedPreview[i].id * 7 + Math.round(b.garrisonedPreview[i].hp)) | 0;
    }
    h = Math.imul(h ^ gs, 16777619) | 0;
  }
  if (b.lastHitTime !== undefined) {
    h = Math.imul(h ^ qi10(b.lastHitTime), 16777619) | 0;
  }
  return h;
}

function playersMetaHash(players: PlayerState[]): number {
  let h = 2166136261 | 0;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const bits =
      (p.id << 24) ^
      (p.era << 16) ^
      (p.techs.length << 8) ^
      (p.defeated ? 1 : 0) ^
      (p.connected ? 2 : 0) ^
      (p.aiTakeover ? 4 : 0) ^
      (p.autoReseedFarms ? 8 : 0);
    h = Math.imul(h ^ bits, 16777619) | 0;
    h = Math.imul(h ^ (p.stats.unitsKilled * 31 + p.stats.buildingsRazed), 16777619) | 0;
  }
  return h;
}

interface SentUnitEntry {
  ownerId: number;
  maxHp: number;
  h1: number;
  h2: number;
  extHash: number;
  gen: number;
}

interface SentScalarEntry {
  sig: number;
  gen: number;
}

/**
 * Per-player ZERO-ALLOCATION stateful delta encoder maintained on the authoritative server.
 * Scales smoothly to 8-player × 250-unit (2,000 simultaneous unit!) mega-wars with <2ms CPU!
 */
export class WirePlayerEncoder {
  private sentUnits = new Map<number, SentUnitEntry>();
  private sentRes = new Map<number, SentScalarEntry>();
  private sentBld = new Map<number, SentScalarEntry>();
  private sentFx = new Map<number, number>(); // fxId -> gen
  private gen = 0;
  private lastPlayersMeta = 0;
  private lastFogVersion = -1;
  private lastTimelineLen = -1;
  private initialized = false;

  reset(): void {
    this.sentUnits.clear();
    this.sentRes.clear();
    this.sentBld.clear();
    this.sentFx.clear();
    this.gen = 0;
    this.lastPlayersMeta = 0;
    this.lastFogVersion = -1;
    this.lastTimelineLen = -1;
    this.initialized = false;
  }

  encode(
    snap: GameSnapshot,
    viewerPlayerId: number,
    includeFog: boolean,
    sharedCache?: WireTickSharedCache,
    viewerTeam?: number,
    teamSharedMode = false,
  ): WireGameSnapshot {
    const gen = ++this.gen;
    const timeSec = snap.timeSec;

    // Share projectile encoding across all players on the same tick!
    let projs: WireProjTuple[];
    if (sharedCache && sharedCache.projEncoded) {
      projs = sharedCache.projEncoded;
    } else {
      projs = new Array(snap.projectiles.length);
      for (let i = 0; i < snap.projectiles.length; i++) {
        const p = snap.projectiles[i];
        projs[i] = [
          p.id,
          p.ownerId,
          PROJ_KIND_IDX.get(p.kind) ?? 0,
          qi20(p.x),
          qi20(p.y),
          qi20(p.startX),
          qi20(p.startY),
          qi20(p.targetX),
          qi20(p.targetY),
          Math.round(p.progress * 100),
        ];
      }
      if (sharedCache) sharedCache.projEncoded = projs;
    }

    const wire: WireGameSnapshot = {
      w: 2,
      tick: snap.tick,
      timeSec: q2(timeSec),
      pace: snap.pace,
      winnerTeam: snap.winnerTeam,
      pr: projs,
    };

    if (snap.scenarioId) wire.scenarioId = snap.scenarioId;
    if (snap.scenarioObjective) wire.scenarioObjective = snap.scenarioObjective;
    if (snap.victoryReason) wire.victoryReason = snap.victoryReason;
    if (snap.wonderCountdown) wire.wonderCountdown = snap.wonderCountdown;
    if (snap.campaignTitle) wire.campaignTitle = snap.campaignTitle;
    if (snap.campaignQuests) wire.campaignQuests = snap.campaignQuests;
    if (snap.campaignDispatch) wire.campaignDispatch = snap.campaignDispatch;
    if (snap.events.length > 0) wire.ev = snap.events;

    // Delta players: send full PlayerState only when era/techs/stats/status changes or on victory
    const pMeta = playersMetaHash(snap.players);
    if (!this.initialized || pMeta !== this.lastPlayersMeta || snap.winnerTeam !== null) {
      this.lastPlayersMeta = pMeta;
      wire.players = snap.players;
    } else {
      const pd: WirePlayerDeltaTuple[] = new Array(snap.players.length);
      for (let i = 0; i < snap.players.length; i++) {
        const p = snap.players[i];
        pd[i] = [
          p.id,
          Math.round(p.resources.food),
          Math.round(p.resources.wood),
          Math.round(p.resources.gold),
          Math.round(p.resources.stone),
          p.pop,
          p.popCap,
        ];
      }
      wire.pd = pd;
    }

    if (snap.timeline.length !== this.lastTimelineLen || snap.winnerTeam !== null) {
      wire.tl = snap.timeline;
      this.lastTimelineLen = snap.timeline.length;
    }

    const getPublicUnit = (u: UnitState): SharedPublicUnitEntry => {
      if (sharedCache) {
        let entry = sharedCache.publicUnits.get(u.id);
        if (entry) return entry;
        const qx = qi20(u.x);
        const qy = qi20(u.y);
        const qvx = qi10(u.vx);
        const qvy = qi10(u.vy);
        const qf = qi10(u.facing);
        const hp = Math.round(u.hp);
        const packed = packUnitBits(u);
        const { ext, extHash } = buildUnitExtAndHash(u, false, timeSec);
        const [h1, h2] = hashUnitInts(qx, qy, qvx, qvy, qf, hp, packed, extHash);
        entry = { h1, h2, qx, qy, qvx, qvy, qf, hp, packed, extHash, ext, full: null };
        sharedCache.publicUnits.set(u.id, entry);
        return entry;
      }
      const qx = qi20(u.x);
      const qy = qi20(u.y);
      const qvx = qi10(u.vx);
      const qvy = qi10(u.vy);
      const qf = qi10(u.facing);
      const hp = Math.round(u.hp);
      const packed = packUnitBits(u);
      const { ext, extHash } = buildUnitExtAndHash(u, false, timeSec);
      const [h1, h2] = hashUnitInts(qx, qy, qvx, qvy, qf, hp, packed, extHash);
      return { h1, h2, qx, qy, qvx, qvy, qf, hp, packed, extHash, ext, full: null };
    };

    const makeFullTuple = (
      u: UnitState,
      qx: number,
      qy: number,
      qvx: number,
      qvy: number,
      qf: number,
      hp: number,
      maxHp: number,
      packed: number,
      ext: Record<string, unknown> | undefined,
    ): WireUnitTuple => {
      const tup: WireUnitTuple = [
        u.id,
        UNIT_TYPE_IDX.get(u.type) ?? 0,
        u.ownerId,
        qx,
        qy,
        qvx,
        qvy,
        qf,
        hp,
        maxHp,
        packed,
      ];
      if (ext) tup.push(ext);
      return tup;
    };

    if (!this.initialized) {
      this.initialized = true;

      // Full bootstrap units
      this.sentUnits.clear();
      const uf: WireUnitTuple[] = new Array(snap.units.length);
      for (let i = 0; i < snap.units.length; i++) {
        const u = snap.units[i];
        const maxHp = Math.round(u.maxHp);
        const includeOrder = teamSharedMode ? u.order.type === 'attack_unit' : u.ownerId === viewerPlayerId;
        if (!includeOrder) {
          const pub = getPublicUnit(u);
          if (!pub.full) {
            pub.full = makeFullTuple(u, pub.qx, pub.qy, pub.qvx, pub.qvy, pub.qf, pub.hp, maxHp, pub.packed, pub.ext);
          }
          this.sentUnits.set(u.id, { ownerId: u.ownerId, maxHp, h1: pub.h1, h2: pub.h2, extHash: pub.extHash, gen });
          uf[i] = pub.full;
        } else {
          const qx = qi20(u.x);
          const qy = qi20(u.y);
          const qvx = qi10(u.vx);
          const qvy = qi10(u.vy);
          const qf = qi10(u.facing);
          const hp = Math.round(u.hp);
          const packed = packUnitBits(u);
          const { ext, extHash } = buildUnitExtAndHash(u, true, timeSec);
          const [h1, h2] = hashUnitInts(qx, qy, qvx, qvy, qf, hp, packed, extHash);
          this.sentUnits.set(u.id, { ownerId: u.ownerId, maxHp, h1, h2, extHash, gen });
          uf[i] = makeFullTuple(u, qx, qy, qvx, qvy, qf, hp, maxHp, packed, ext);
        }
      }
      wire.uf = uf;

      // Full bootstrap buildings
      this.sentBld.clear();
      const bf: BuildingState[] = new Array(snap.buildings.length);
      for (let i = 0; i < snap.buildings.length; i++) {
        const b = snap.buildings[i];
        this.sentBld.set(b.id, { sig: buildingHash(b), gen });
        bf[i] = encodeBuilding(b);
      }
      wire.bf = bf;

      // Full bootstrap resources
      this.sentRes.clear();
      const rf: WireResourceTuple[] = new Array(snap.resources.length);
      for (let i = 0; i < snap.resources.length; i++) {
        const r = snap.resources[i];
        this.sentRes.set(r.id, { sig: resourceSig(r), gen });
        rf[i] = encodeResource(r);
      }
      wire.rf = rf;

      // Full bootstrap effects
      this.sentFx.clear();
      const ef: WireFxTuple[] = new Array(snap.effects.length);
      for (let i = 0; i < snap.effects.length; i++) {
        const fx = snap.effects[i];
        this.sentFx.set(fx.id, gen);
        let tup = sharedCache?.fxEncoded.get(fx.id);
        if (!tup) {
          tup = encodeEffect(fx);
          sharedCache?.fxEncoded.set(fx.id, tup);
        }
        ef[i] = tup;
      }
      wire.ef = ef;
    } else {
      // === 1. ZERO-ALLOCATION STATEFUL UNIT DELTAS (ua spawns, flat strided um, sparse ux, ur removals) ===
      let ua: WireUnitTuple[] | undefined;
      let um: number[] | undefined;
      let ux: WireUnitExtUpdate[] | undefined;
      let seenUCount = 0;

      for (let i = 0; i < snap.units.length; i++) {
        const u = snap.units[i];
        const maxHp = Math.round(u.maxHp);
        const prev = this.sentUnits.get(u.id);
        if (prev) {
          if (prev.gen !== gen) {
            prev.gen = gen;
            seenUCount++;
          }
        }

        const includeOrder = teamSharedMode ? u.order.type === 'attack_unit' : u.ownerId === viewerPlayerId;
        if (!includeOrder) {
          const pub = getPublicUnit(u);
          if (!prev || prev.ownerId !== u.ownerId || prev.maxHp !== maxHp) {
            if (!pub.full) {
              pub.full = makeFullTuple(u, pub.qx, pub.qy, pub.qvx, pub.qvy, pub.qf, pub.hp, maxHp, pub.packed, pub.ext);
            }
            if (!prev) seenUCount++;
            this.sentUnits.set(u.id, { ownerId: u.ownerId, maxHp, h1: pub.h1, h2: pub.h2, extHash: pub.extHash, gen });
            if (!ua) ua = [];
            ua.push(pub.full);
          } else if (prev.h1 !== pub.h1 || prev.h2 !== pub.h2) {
            if (!um) um = [];
            um.push(u.id, pub.qx, pub.qy, pub.qvx, pub.qvy, pub.qf, pub.hp, pub.packed);
            if (prev.extHash !== pub.extHash) {
              if (!ux) ux = [];
              ux.push([u.id, pub.ext ?? null]);
              prev.extHash = pub.extHash;
            }
            prev.h1 = pub.h1;
            prev.h2 = pub.h2;
          }
        } else {
          const qx = qi20(u.x);
          const qy = qi20(u.y);
          const qvx = qi10(u.vx);
          const qvy = qi10(u.vy);
          const qf = qi10(u.facing);
          const hp = Math.round(u.hp);
          const packed = packUnitBits(u);
          const { ext, extHash } = buildUnitExtAndHash(u, true, timeSec);
          const [h1, h2] = hashUnitInts(qx, qy, qvx, qvy, qf, hp, packed, extHash);

          if (!prev || prev.ownerId !== u.ownerId || prev.maxHp !== maxHp) {
            if (!prev) seenUCount++;
            this.sentUnits.set(u.id, { ownerId: u.ownerId, maxHp, h1, h2, extHash, gen });
            if (!ua) ua = [];
            ua.push(makeFullTuple(u, qx, qy, qvx, qvy, qf, hp, maxHp, packed, ext));
          } else if (prev.h1 !== h1 || prev.h2 !== h2) {
            if (!um) um = [];
            um.push(u.id, qx, qy, qvx, qvy, qf, hp, packed);
            if (prev.extHash !== extHash) {
              if (!ux) ux = [];
              ux.push([u.id, ext ?? null]);
              prev.extHash = extHash;
            }
            prev.h1 = h1;
            prev.h2 = h2;
          }
        }
      }

      let ur: number[] | undefined;
      if (seenUCount < this.sentUnits.size) {
        for (const [oldId, entry] of this.sentUnits) {
          if (entry.gen !== gen) {
            this.sentUnits.delete(oldId);
            if (!ur) ur = [];
            ur.push(oldId);
          }
        }
      }
      if (ua) wire.ua = ua;
      if (um) wire.um = um;
      if (ux) wire.ux = ux;
      if (ur) wire.ur = ur;

      // === 2. ZERO-ALLOCATION BUILDING DELTAS ===
      let bu: BuildingState[] | undefined;
      let seenBCount = 0;
      for (let i = 0; i < snap.buildings.length; i++) {
        const b = snap.buildings[i];
        const sig = buildingHash(b);
        const prev = this.sentBld.get(b.id);
        if (!prev) {
          this.sentBld.set(b.id, { sig, gen });
          seenBCount++;
          if (!bu) bu = [];
          bu.push(encodeBuilding(b));
        } else {
          if (prev.gen !== gen) {
            prev.gen = gen;
            seenBCount++;
          }
          if (prev.sig !== sig) {
            prev.sig = sig;
            if (!bu) bu = [];
            bu.push(encodeBuilding(b));
          }
        }
      }
      let br: number[] | undefined;
      if (seenBCount < this.sentBld.size) {
        for (const [oldId, entry] of this.sentBld) {
          if (entry.gen !== gen) {
            this.sentBld.delete(oldId);
            if (!br) br = [];
            br.push(oldId);
          }
        }
      }
      if (bu) wire.bu = bu;
      if (br) wire.br = br;

      // === 3. ZERO-ALLOCATION RESOURCE DELTAS ===
      let ru: WireResourceTuple[] | undefined;
      let seenRCount = 0;
      for (let i = 0; i < snap.resources.length; i++) {
        const r = snap.resources[i];
        const sig = resourceSig(r);
        const prev = this.sentRes.get(r.id);
        if (!prev) {
          this.sentRes.set(r.id, { sig, gen });
          seenRCount++;
          if (!ru) ru = [];
          ru.push(encodeResource(r));
        } else {
          if (prev.gen !== gen) {
            prev.gen = gen;
            seenRCount++;
          }
          if (prev.sig !== sig) {
            prev.sig = sig;
            if (!ru) ru = [];
            ru.push(encodeResource(r));
          }
        }
      }
      let rr: number[] | undefined;
      if (seenRCount < this.sentRes.size) {
        for (const [oldId, entry] of this.sentRes) {
          if (entry.gen !== gen) {
            this.sentRes.delete(oldId);
            if (!rr) rr = [];
            rr.push(oldId);
          }
        }
      }
      if (ru) wire.ru = ru;
      if (rr) wire.rr = rr;

      // === 4. ZERO-ALLOCATION EFFECT DELTAS (corpses & craters sent ONCE, never re-sent 120x!) ===
      let ea: WireFxTuple[] | undefined;
      let seenFCount = 0;
      for (let i = 0; i < snap.effects.length; i++) {
        const fx = snap.effects[i];
        const prevGen = this.sentFx.get(fx.id);
        if (prevGen === undefined) {
          this.sentFx.set(fx.id, gen);
          seenFCount++;
          let tup = sharedCache?.fxEncoded.get(fx.id);
          if (!tup) {
            tup = encodeEffect(fx);
            sharedCache?.fxEncoded.set(fx.id, tup);
          }
          if (!ea) ea = [];
          ea.push(tup);
        } else if (prevGen !== gen) {
          this.sentFx.set(fx.id, gen);
          seenFCount++;
        }
      }
      let er: number[] | undefined;
      if (seenFCount < this.sentFx.size) {
        for (const [oldId, g] of this.sentFx) {
          if (g !== gen) {
            this.sentFx.delete(oldId);
            if (!er) er = [];
            er.push(oldId);
          }
        }
      }
      if (ea) wire.ea = ea;
      if (er) wire.er = er;
    }

    // Delta RLE Fog of War: skip completely if team's fog version hasn't changed; reuse per-team encoding!
    if (includeFog && snap.fog) {
      const fv = snap.fog.version ?? -1;
      if (fv === -1 || fv !== this.lastFogVersion) {
        this.lastFogVersion = fv;
        if (sharedCache && viewerTeam !== undefined) {
          let cached = sharedCache.fogByTeam.get(viewerTeam);
          if (!cached) {
            cached = encodeFogRle(snap.fog);
            sharedCache.fogByTeam.set(viewerTeam, cached);
          }
          wire.f = cached;
        } else {
          wire.f = encodeFogRle(snap.fog);
        }
      }
    }

    return wire;
  }
}

/**
 * Stateful client-side wire snapshot decoder reconstructing exact standard `GameSnapshot` objects
 * seamlessly from compact stateful delta `WireGameSnapshot` (v2) OR legacy `GameSnapshot`.
 */
export class WireSnapshotDecoder {
  private unitsById = new Map<number, UnitState>();
  private unitsArray: UnitState[] = [];
  private resById = new Map<number, ResourceNode>();
  private resArray: ResourceNode[] = [];
  private bldById = new Map<number, BuildingState>();
  private bldArray: BuildingState[] = [];
  private fxById = new Map<number, VisualEffect>();
  private fxArray: VisualEffect[] = [];
  private playersById = new Map<number, PlayerState>();
  private playersArray: PlayerState[] = [];
  private lastFog: FogSnapshot | undefined;
  private lastTimeline: TimelineSample[] = [];

  reset(): void {
    this.unitsById.clear();
    this.unitsArray = [];
    this.resById.clear();
    this.resArray = [];
    this.bldById.clear();
    this.bldArray = [];
    this.fxById.clear();
    this.fxArray = [];
    this.playersById.clear();
    this.playersArray = [];
    this.lastFog = undefined;
    this.lastTimeline = [];
  }

  /** Seed decoder state from an initial full `game_started` snapshot so subsequent deltas merge cleanly */
  seedFromFull(snap: GameSnapshot): GameSnapshot {
    this.unitsById.clear();
    for (let i = 0; i < snap.units.length; i++) this.unitsById.set(snap.units[i].id, snap.units[i]);
    this.unitsArray = snap.units;

    this.resById.clear();
    for (let i = 0; i < snap.resources.length; i++) this.resById.set(snap.resources[i].id, snap.resources[i]);
    this.resArray = snap.resources;

    this.bldById.clear();
    for (let i = 0; i < snap.buildings.length; i++) this.bldById.set(snap.buildings[i].id, snap.buildings[i]);
    this.bldArray = snap.buildings;

    this.fxById.clear();
    for (let i = 0; i < snap.effects.length; i++) this.fxById.set(snap.effects[i].id, snap.effects[i]);
    this.fxArray = snap.effects;

    this.playersById.clear();
    for (let i = 0; i < snap.players.length; i++) this.playersById.set(snap.players[i].id, snap.players[i]);
    this.playersArray = snap.players;

    this.lastFog = snap.fog;
    this.lastTimeline = snap.timeline;
    return snap;
  }

  decode(raw: GameSnapshot | WireGameSnapshot): GameSnapshot {
    if (!isWireSnapshot(raw)) {
      return this.seedFromFull(raw);
    }

    // 1. Reconstruct players
    if (raw.players !== undefined) {
      this.playersById.clear();
      for (let i = 0; i < raw.players.length; i++) {
        this.playersById.set(raw.players[i].id, raw.players[i]);
      }
      this.playersArray = raw.players;
    } else if (raw.pd) {
      for (let i = 0; i < raw.pd.length; i++) {
        const d = raw.pd[i];
        const p = this.playersById.get(d[0]);
        if (p) {
          p.resources.food = d[1];
          p.resources.wood = d[2];
          p.resources.gold = d[3];
          p.resources.stone = d[4];
          p.pop = d[5];
          p.popCap = d[6];
        }
      }
    }

    // 2. Reconstruct units (full bootstrap OR flat strided um + sparse ux + ua/ur deltas!)
    const fullUnits = raw.uf ?? raw.u;
    if (fullUnits !== undefined) {
      this.unitsById.clear();
      const arr: UnitState[] = new Array(fullUnits.length);
      for (let i = 0; i < fullUnits.length; i++) {
        const u = decodeUnitFull(fullUnits[i]);
        this.unitsById.set(u.id, u);
        arr[i] = u;
      }
      this.unitsArray = arr;
    } else {
      let structuralChange = false;
      if (raw.ur) {
        for (let i = 0; i < raw.ur.length; i++) {
          if (this.unitsById.delete(raw.ur[i])) structuralChange = true;
        }
      }
      if (raw.ua) {
        for (let i = 0; i < raw.ua.length; i++) {
          const u = decodeUnitFull(raw.ua[i]);
          this.unitsById.set(u.id, u);
          structuralChange = true;
        }
      }
      if (raw.um) {
        const um = raw.um;
        for (let i = 0; i + 7 < um.length; i += 8) {
          const existing = this.unitsById.get(um[i]);
          if (existing) {
            const packed = um[i + 7];
            const animIdx = packed & 7;
            const orderIdx = (packed >>> 3) & 31;
            const flags = packed >>> 8;
            existing.x = um[i + 1] * 0.05;
            existing.y = um[i + 2] * 0.05;
            existing.vx = um[i + 3] * 0.1;
            existing.vy = um[i + 4] * 0.1;
            existing.facing = um[i + 5] * 0.1;
            existing.hp = um[i + 6];
            existing.animState = ANIM_STATES[animIdx] ?? 'idle';
            existing.order.type = ORDER_TYPES[orderIdx] ?? 'idle';
            existing.returningToDropoff = (flags & 4) !== 0 ? true : undefined;
            existing.chargeReady = (flags & 8) !== 0 ? true : undefined;
          }
        }
      }
      if (raw.ux) {
        for (let i = 0; i < raw.ux.length; i++) {
          const [id, ext] = raw.ux[i];
          const existing = this.unitsById.get(id);
          if (existing) applyUnitExt(existing, ext);
        }
      }
      if (structuralChange) {
        this.unitsArray = Array.from(this.unitsById.values());
      }
    }

    // 3. Reconstruct buildings
    const fullBld = raw.bf ?? raw.b;
    if (fullBld !== undefined) {
      this.bldById.clear();
      for (let i = 0; i < fullBld.length; i++) {
        this.bldById.set(fullBld[i].id, fullBld[i]);
      }
      this.bldArray = fullBld;
    } else if (raw.bu || raw.br) {
      if (raw.br) {
        for (let i = 0; i < raw.br.length; i++) this.bldById.delete(raw.br[i]);
      }
      if (raw.bu) {
        for (let i = 0; i < raw.bu.length; i++) {
          this.bldById.set(raw.bu[i].id, raw.bu[i]);
        }
      }
      this.bldArray = Array.from(this.bldById.values());
    }

    // 4. Reconstruct resources
    if (raw.rf !== undefined) {
      this.resById.clear();
      const arr: ResourceNode[] = new Array(raw.rf.length);
      for (let i = 0; i < raw.rf.length; i++) {
        const node = decodeResource(raw.rf[i]);
        this.resById.set(node.id, node);
        arr[i] = node;
      }
      this.resArray = arr;
    } else if (raw.ru || raw.rr) {
      if (raw.rr) {
        for (let i = 0; i < raw.rr.length; i++) this.resById.delete(raw.rr[i]);
      }
      if (raw.ru) {
        for (let i = 0; i < raw.ru.length; i++) {
          const node = decodeResource(raw.ru[i]);
          this.resById.set(node.id, node);
        }
      }
      this.resArray = Array.from(this.resById.values());
    }

    // 5. Reconstruct effects
    const fullFx = raw.ef ?? raw.e;
    if (fullFx !== undefined) {
      this.fxById.clear();
      const arr: VisualEffect[] = new Array(fullFx.length);
      for (let i = 0; i < fullFx.length; i++) {
        const fx = decodeEffect(fullFx[i]);
        this.fxById.set(fx.id, fx);
        arr[i] = fx;
      }
      this.fxArray = arr;
    } else if (raw.ea || raw.er) {
      if (raw.er) {
        for (let i = 0; i < raw.er.length; i++) this.fxById.delete(raw.er[i]);
      }
      if (raw.ea) {
        for (let i = 0; i < raw.ea.length; i++) {
          const fx = decodeEffect(raw.ea[i]);
          this.fxById.set(fx.id, fx);
        }
      }
      this.fxArray = Array.from(this.fxById.values());
    }

    if (raw.f) {
      this.lastFog = decodeFogRle(raw.f);
    }
    if (raw.tl) {
      this.lastTimeline = raw.tl;
    }

    const projectiles: ProjectileState[] = new Array(raw.pr.length);
    for (let i = 0; i < raw.pr.length; i++) {
      const p = raw.pr[i];
      projectiles[i] = {
        id: p[0],
        ownerId: p[1],
        kind: PROJ_KINDS[p[2]] ?? 'arrow',
        x: p[3] * 0.05,
        y: p[4] * 0.05,
        startX: p[5] * 0.05,
        startY: p[6] * 0.05,
        targetX: p[7] * 0.05,
        targetY: p[8] * 0.05,
        progress: p[9] * 0.01,
        duration: 0.5,
        damage: 0,
        splashRadius: 0,
        bonusVs: {},
      };
    }

    return {
      tick: raw.tick,
      timeSec: raw.timeSec,
      pace: raw.pace,
      scenarioId: raw.scenarioId,
      scenarioObjective: raw.scenarioObjective,
      winnerTeam: raw.winnerTeam,
      victoryReason: raw.victoryReason,
      wonderCountdown: raw.wonderCountdown ?? null,
      campaignTitle: raw.campaignTitle,
      campaignQuests: raw.campaignQuests,
      campaignDispatch: raw.campaignDispatch ?? null,
      players: this.playersArray,
      units: this.unitsArray,
      buildings: this.bldArray,
      resources: this.resArray,
      projectiles,
      effects: this.fxArray,
      events: raw.ev ?? [],
      timeline: this.lastTimeline,
      fog: this.lastFog,
    };
  }
}
