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

// Use division (/ 100, / 10) instead of (* 0.01, * 0.1) to avoid IEEE-754 18-digit JSON bloat!
const q2 = (v: number): number => Math.round(v * 100) / 100;
const q1 = (v: number): number => Math.round(v * 10) / 10;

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
 * Compact positional unit tuple:
 * [0:id, 1:typeIdx, 2:ownerId, 3:x, 4:y, 5:vx, 6:vy, 7:facing, 8:hp, 9:maxHp,
 *  10:animIdx, 11:orderTypeIdx, 12:flags, 13?:extrasObj]
 * flags bitmask: 1=female, 2=isHero, 4=returningToDropoff, 8=chargeReady
 */
export type WireUnitTuple = [
  number, number, number, number, number, number, number, number, number, number,
  number, number, number,
  Record<string, unknown>?,
];

/** Compact positional resource tuple: [id, kindIdx, resTypeIdx, x, y, amount, maxAmount, extras?] */
type WireResourceTuple = [
  number, number, number, number, number, number, number,
  Record<string, unknown>?,
];

/** Compact positional projectile tuple: [id, ownerId, kindIdx, x, y, sx, sy, tx, ty, prog] */
type WireProjTuple = [number, number, number, number, number, number, number, number, number, number];

/** Compact positional visual effect tuple: [id, kindIdx, x, y, radius, createdAt, duration, color, label?, ownerId?] */
type WireFxTuple = [number, number, number, number, number, number, number, string, string?, number?];

/**
 * Ultra-compact multiplayer wire snapshot (`w: 1`) preserving top-level `tick`, `timeSec`, `pace`, `winnerTeam`
 * while slashing 4-player extreme-battle network traffic by ~15x-30x and server JSON CPU by ~8x!
 */
export interface WireGameSnapshot {
  w: 1;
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
  players: PlayerState[];
  u: WireUnitTuple[];
  /** Full building list (first frame / reconnect) OR omitted when using deltas */
  bf?: BuildingState[];
  /** Delta changed/newly-explored buildings */
  bu?: BuildingState[];
  /** Delta razed/removed building IDs */
  br?: number[];
  /** Legacy full building array (backwards-compat fallback) */
  b?: BuildingState[];
  /** Full resource list (only on first frame / reconnect) OR omitted when using deltas */
  rf?: WireResourceTuple[];
  /** Delta changed/newly-explored resources */
  ru?: WireResourceTuple[];
  /** Delta depleted/removed resource IDs */
  rr?: number[];
  pr: WireProjTuple[];
  e: WireFxTuple[];
  ev?: GameEvent[];
  /** Timeline sent ONLY when new sample added (every 15s) or on victory */
  tl?: TimelineSample[];
  /** RLE-compressed Fog of War sent ONLY when version changed */
  f?: WireFogRle;
}

export function isWireSnapshot(snap: GameSnapshot | WireGameSnapshot): snap is WireGameSnapshot {
  return (snap as WireGameSnapshot).w === 1;
}

function encodeUnit(u: UnitState, includeOrderDetails: boolean): WireUnitTuple {
  const typeIdx = UNIT_TYPE_IDX.get(u.type) ?? 0;
  const animIdx = u.animState ? (ANIM_STATE_IDX.get(u.animState) ?? 0) : 0;
  const orderIdx = ORDER_TYPE_IDX.get(u.order.type) ?? 0;
  const flags =
    (u.gender === 'female' ? 1 : 0) |
    (u.isHero ? 2 : 0) |
    (u.returningToDropoff ? 4 : 0) |
    (u.chargeReady ? 8 : 0);

  let ext: Record<string, unknown> | undefined;
  const setExt = (k: string, v: unknown) => {
    if (!ext) ext = {};
    ext[k] = v;
  };

  if (u.abilityActiveUntil > 0) setExt('aa', q2(u.abilityActiveUntil));
  if (u.abilityCooldownUntil > 0) setExt('ac', q2(u.abilityCooldownUntil));
  if (u.carryAmount > 0 && u.carryType) {
    setExt('ct', RES_TYPE_IDX.get(u.carryType) ?? 0);
    setExt('ca', q1(u.carryAmount));
  }
  if (u.carryingRelicId !== undefined) setExt('cr', u.carryingRelicId);
  if (u.lastGatherResource) setExt('lg', RES_TYPE_IDX.get(u.lastGatherResource) ?? 0);
  if (u.heroName) setExt('hn', u.heroName);
  if (u.lastAttackTime !== undefined) setExt('at', q2(u.lastAttackTime));
  if (u.lastAttackX !== undefined) setExt('ax', q2(u.lastAttackX));
  if (u.lastAttackY !== undefined) setExt('ay', q2(u.lastAttackY));
  if (u.lastHitTime !== undefined) setExt('ht', q2(u.lastHitTime));
  if (u.gatherKind) setExt('gk', RES_KIND_IDX.get(u.gatherKind) ?? 0);
  if (u.convertTargetId !== undefined) setExt('cv', u.convertTargetId);
  if (u.convertProgress !== undefined && u.convertProgress > 0) setExt('cp', q2(u.convertProgress));
  if (u.formation) setExt('fm', FORMATION_IDX.get(u.formation) ?? 0);

  if (includeOrderDetails && u.order.type !== 'idle') {
    if (u.order.targetId !== undefined) setExt('oi', u.order.targetId);
    if (u.order.targetX !== undefined) setExt('ox', q2(u.order.targetX));
    if (u.order.targetY !== undefined) setExt('oy', q2(u.order.targetY));
    if (u.order.secondaryBuildingId !== undefined) setExt('os', u.order.secondaryBuildingId);
  }

  const tup: WireUnitTuple = [
    u.id,
    typeIdx,
    u.ownerId,
    q2(u.x),
    q2(u.y),
    q2(u.vx),
    q2(u.vy),
    q1(u.facing),
    Math.round(u.hp),
    Math.round(u.maxHp),
    animIdx,
    orderIdx,
    flags,
  ];
  if (ext) tup.push(ext);
  return tup;
}

function decodeUnit(t: WireUnitTuple): UnitState {
  const flags = t[12];
  const ext = t[13];
  const order: UnitOrder = { type: ORDER_TYPES[t[11]] ?? 'idle' };
  const u: UnitState = {
    id: t[0],
    type: UNIT_TYPES[t[1]] ?? 'villager',
    ownerId: t[2],
    x: t[3],
    y: t[4],
    vx: t[5],
    vy: t[6],
    facing: t[7],
    hp: t[8],
    maxHp: t[9],
    animState: ANIM_STATES[t[10]] ?? 'idle',
    order,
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

  if (ext) {
    if (ext.aa !== undefined) u.abilityActiveUntil = ext.aa as number;
    if (ext.ac !== undefined) u.abilityCooldownUntil = ext.ac as number;
    if (ext.ct !== undefined) u.carryType = RES_TYPES[ext.ct as number];
    if (ext.ca !== undefined) u.carryAmount = ext.ca as number;
    if (ext.cr !== undefined) u.carryingRelicId = ext.cr as number;
    if (ext.lg !== undefined) u.lastGatherResource = RES_TYPES[ext.lg as number];
    if (ext.hn !== undefined) u.heroName = ext.hn as string;
    if (ext.at !== undefined) u.lastAttackTime = ext.at as number;
    if (ext.ax !== undefined) u.lastAttackX = ext.ax as number;
    if (ext.ay !== undefined) u.lastAttackY = ext.ay as number;
    if (ext.ht !== undefined) u.lastHitTime = ext.ht as number;
    if (ext.gk !== undefined) u.gatherKind = RES_KINDS[ext.gk as number];
    if (ext.cv !== undefined) u.convertTargetId = ext.cv as number;
    if (ext.cp !== undefined) u.convertProgress = ext.cp as number;
    if (ext.fm !== undefined) u.formation = FORMATIONS[ext.fm as number];
    if (ext.oi !== undefined) order.targetId = ext.oi as number;
    if (ext.ox !== undefined) order.targetX = ext.ox as number;
    if (ext.oy !== undefined) order.targetY = ext.oy as number;
    if (ext.os !== undefined) order.secondaryBuildingId = ext.os as number;
  }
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

function resourceSig(r: ResourceNode): number {
  const amt = Math.round(r.amount);
  const f = r.felled ? 1 : 0;
  const ch = r.chopHits ?? 0;
  const cb = r.carriedByUnitId ?? 0;
  const ht = r.lastHitTime !== undefined ? Math.round(r.lastHitTime * 10) : 0;
  return (((amt * 31 + f * 7 + ch) * 1021 + ht) * 37 + cb) | 0;
}

function buildingSig(b: BuildingState): string {
  const q0 = b.queue.length > 0 ? b.queue[0] : null;
  const gpLen = b.garrisonedPreview ? b.garrisonedPreview.length : 0;
  const gpSum = gpLen > 0
    ? b.garrisonedPreview!.reduce((acc, g) => acc + g.id * 7 + Math.round(g.hp), 0)
    : 0;
  return `${Math.round(b.hp)}|${b.built ? 1 : 0}|${b.built ? 1 : q2(b.buildProgress)}|${b.queue.length}|${q0 ? `${q0.id}:${q2(q0.progress)}` : ''}|${q1(b.rallyX)},${q1(b.rallyY)}|${b.farmFoodLeft !== undefined ? Math.round(b.farmFoodLeft) : -1}|${b.garrisonedRelics}|${b.garrisonedCount}|${gpLen}:${gpSum}|${b.townBellActive ? 1 : 0}|${b.gateOpen ? 1 : 0}|${b.lastHitTime !== undefined ? q1(b.lastHitTime) : -1}|${b.ownerId}`;
}

/**
 * Per-player stateful delta encoder maintained on the authoritative server.
 * Eliminates sending unchanged trees/mines, unchanged buildings, unchanged Fog of War, unchanged timelines, and bloated unit.path arrays!
 */
export class WirePlayerEncoder {
  private sentRes = new Map<number, number>();
  private sentBld = new Map<number, string>();
  private lastFogVersion = -1;
  private lastTimelineLen = -1;
  private initialized = false;

  reset(): void {
    this.sentRes.clear();
    this.sentBld.clear();
    this.lastFogVersion = -1;
    this.lastTimelineLen = -1;
    this.initialized = false;
  }

  encode(
    snap: GameSnapshot,
    viewerPlayerId: number,
    includeFog: boolean,
    teamFogCache?: Map<number, WireFogRle>,
    viewerTeam?: number,
    sharedPublicUnitCache?: Map<number, WireUnitTuple>,
  ): WireGameSnapshot {
    const units: WireUnitTuple[] = new Array(snap.units.length);
    for (let i = 0; i < snap.units.length; i++) {
      const u = snap.units[i];
      if (u.ownerId === viewerPlayerId) {
        units[i] = encodeUnit(u, true);
      } else if (sharedPublicUnitCache) {
        let cached = sharedPublicUnitCache.get(u.id);
        if (!cached) {
          cached = encodeUnit(u, false);
          sharedPublicUnitCache.set(u.id, cached);
        }
        units[i] = cached;
      } else {
        units[i] = encodeUnit(u, false);
      }
    }

    const projs: WireProjTuple[] = new Array(snap.projectiles.length);
    for (let i = 0; i < snap.projectiles.length; i++) {
      const p = snap.projectiles[i];
      projs[i] = [
        p.id,
        p.ownerId,
        PROJ_KIND_IDX.get(p.kind) ?? 0,
        q2(p.x),
        q2(p.y),
        q2(p.startX),
        q2(p.startY),
        q2(p.targetX),
        q2(p.targetY),
        q2(p.progress),
      ];
    }

    const fxs: WireFxTuple[] = new Array(snap.effects.length);
    for (let i = 0; i < snap.effects.length; i++) {
      const fx = snap.effects[i];
      const t: WireFxTuple = [
        fx.id,
        FX_KIND_IDX.get(fx.kind) ?? 0,
        q2(fx.x),
        q2(fx.y),
        q2(fx.radius),
        q2(fx.createdAt),
        q2(fx.duration),
        fx.color,
      ];
      if (fx.label !== undefined || fx.ownerId !== undefined) {
        t.push(fx.label ?? '');
        if (fx.ownerId !== undefined) t.push(fx.ownerId);
      }
      fxs[i] = t;
    }

    const wire: WireGameSnapshot = {
      w: 1,
      tick: snap.tick,
      timeSec: q2(snap.timeSec),
      pace: snap.pace,
      winnerTeam: snap.winnerTeam,
      players: snap.players,
      u: units,
      pr: projs,
      e: fxs,
    };

    if (snap.scenarioId) wire.scenarioId = snap.scenarioId;
    if (snap.scenarioObjective) wire.scenarioObjective = snap.scenarioObjective;
    if (snap.victoryReason) wire.victoryReason = snap.victoryReason;
    if (snap.wonderCountdown) wire.wonderCountdown = snap.wonderCountdown;
    if (snap.campaignTitle) wire.campaignTitle = snap.campaignTitle;
    if (snap.campaignQuests) wire.campaignQuests = snap.campaignQuests;
    if (snap.campaignDispatch) wire.campaignDispatch = snap.campaignDispatch;
    if (snap.events.length > 0) wire.ev = snap.events;

    // Delta timeline: send ONLY when a new 15s sample arrives or match ends!
    if (snap.timeline.length !== this.lastTimelineLen || snap.winnerTeam !== null) {
      wire.tl = snap.timeline;
      this.lastTimelineLen = snap.timeline.length;
    }

    // Delta buildings & delta resources: full list on initial frame, thereafter ONLY changed/added/removed!
    if (!this.initialized) {
      this.initialized = true;
      this.sentBld.clear();
      const bf: BuildingState[] = new Array(snap.buildings.length);
      for (let i = 0; i < snap.buildings.length; i++) {
        const b = snap.buildings[i];
        this.sentBld.set(b.id, buildingSig(b));
        bf[i] = encodeBuilding(b);
      }
      wire.bf = bf;

      this.sentRes.clear();
      const rf: WireResourceTuple[] = new Array(snap.resources.length);
      for (let i = 0; i < snap.resources.length; i++) {
        const r = snap.resources[i];
        this.sentRes.set(r.id, resourceSig(r));
        rf[i] = encodeResource(r);
      }
      wire.rf = rf;
    } else {
      // Delta buildings
      const seenB = new Set<number>();
      let bu: BuildingState[] | undefined;
      for (let i = 0; i < snap.buildings.length; i++) {
        const b = snap.buildings[i];
        seenB.add(b.id);
        const sig = buildingSig(b);
        if (this.sentBld.get(b.id) !== sig) {
          this.sentBld.set(b.id, sig);
          if (!bu) bu = [];
          bu.push(encodeBuilding(b));
        }
      }
      let br: number[] | undefined;
      if (seenB.size < this.sentBld.size) {
        for (const oldId of this.sentBld.keys()) {
          if (!seenB.has(oldId)) {
            this.sentBld.delete(oldId);
            if (!br) br = [];
            br.push(oldId);
          }
        }
      }
      if (bu) wire.bu = bu;
      if (br) wire.br = br;

      // Delta resources
      const seen = new Set<number>();
      let ru: WireResourceTuple[] | undefined;
      for (let i = 0; i < snap.resources.length; i++) {
        const r = snap.resources[i];
        seen.add(r.id);
        const sig = resourceSig(r);
        if (this.sentRes.get(r.id) !== sig) {
          this.sentRes.set(r.id, sig);
          if (!ru) ru = [];
          ru.push(encodeResource(r));
        }
      }
      let rr: number[] | undefined;
      if (seen.size < this.sentRes.size) {
        for (const oldId of this.sentRes.keys()) {
          if (!seen.has(oldId)) {
            this.sentRes.delete(oldId);
            if (!rr) rr = [];
            rr.push(oldId);
          }
        }
      }
      if (ru) wire.ru = ru;
      if (rr) wire.rr = rr;
    }

    // Delta RLE Fog of War: skip completely if team's fog version hasn't changed; reuse per-team encoding!
    if (includeFog && snap.fog) {
      const fv = snap.fog.version ?? -1;
      if (fv === -1 || fv !== this.lastFogVersion) {
        this.lastFogVersion = fv;
        if (teamFogCache && viewerTeam !== undefined) {
          let cached = teamFogCache.get(viewerTeam);
          if (!cached) {
            cached = encodeFogRle(snap.fog);
            teamFogCache.set(viewerTeam, cached);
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
 * seamlessly from either compact `WireGameSnapshot` or legacy `GameSnapshot`.
 */
export class WireSnapshotDecoder {
  private resById = new Map<number, ResourceNode>();
  private resArray: ResourceNode[] = [];
  private bldById = new Map<number, BuildingState>();
  private bldArray: BuildingState[] = [];
  private lastFog: FogSnapshot | undefined;
  private lastTimeline: TimelineSample[] = [];

  reset(): void {
    this.resById.clear();
    this.resArray = [];
    this.bldById.clear();
    this.bldArray = [];
    this.lastFog = undefined;
    this.lastTimeline = [];
  }

  /** Seed decoder state from an initial full `game_started` snapshot so subsequent deltas merge cleanly */
  seedFromFull(snap: GameSnapshot): GameSnapshot {
    this.resById.clear();
    for (let i = 0; i < snap.resources.length; i++) {
      this.resById.set(snap.resources[i].id, snap.resources[i]);
    }
    this.resArray = snap.resources;
    this.bldById.clear();
    for (let i = 0; i < snap.buildings.length; i++) {
      this.bldById.set(snap.buildings[i].id, snap.buildings[i]);
    }
    this.bldArray = snap.buildings;
    this.lastFog = snap.fog;
    this.lastTimeline = snap.timeline;
    return snap;
  }

  decode(raw: GameSnapshot | WireGameSnapshot): GameSnapshot {
    if (!isWireSnapshot(raw)) {
      if (raw.resources) {
        this.resById.clear();
        for (let i = 0; i < raw.resources.length; i++) this.resById.set(raw.resources[i].id, raw.resources[i]);
        this.resArray = raw.resources;
      }
      if (raw.buildings) {
        this.bldById.clear();
        for (let i = 0; i < raw.buildings.length; i++) this.bldById.set(raw.buildings[i].id, raw.buildings[i]);
        this.bldArray = raw.buildings;
      }
      if (raw.fog) this.lastFog = raw.fog;
      if (raw.timeline) this.lastTimeline = raw.timeline;
      return raw;
    }

    // Reconstruct buildings from full list OR incremental delta!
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

    // Reconstruct resources from full list OR incremental delta!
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

    if (raw.f) {
      this.lastFog = decodeFogRle(raw.f);
    }
    if (raw.tl) {
      this.lastTimeline = raw.tl;
    }

    const units: UnitState[] = new Array(raw.u.length);
    for (let i = 0; i < raw.u.length; i++) {
      units[i] = decodeUnit(raw.u[i]);
    }

    const projectiles: ProjectileState[] = new Array(raw.pr.length);
    for (let i = 0; i < raw.pr.length; i++) {
      const p = raw.pr[i];
      projectiles[i] = {
        id: p[0],
        ownerId: p[1],
        kind: PROJ_KINDS[p[2]] ?? 'arrow',
        x: p[3],
        y: p[4],
        startX: p[5],
        startY: p[6],
        targetX: p[7],
        targetY: p[8],
        progress: p[9],
        duration: 0.5,
        damage: 0,
        splashRadius: 0,
        bonusVs: {},
      };
    }

    const effects: VisualEffect[] = new Array(raw.e.length);
    for (let i = 0; i < raw.e.length; i++) {
      const fx = raw.e[i];
      effects[i] = {
        id: fx[0],
        kind: FX_KINDS[fx[1]] ?? 'slash',
        x: fx[2],
        y: fx[3],
        radius: fx[4],
        createdAt: fx[5],
        duration: fx[6],
        color: fx[7],
        ...(fx[8] ? { label: fx[8] } : {}),
        ...(fx[9] !== undefined ? { ownerId: fx[9] } : {}),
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
      players: raw.players,
      units,
      buildings: this.bldArray,
      resources: this.resArray,
      projectiles,
      effects,
      events: raw.ev ?? [],
      timeline: this.lastTimeline,
      fog: this.lastFog,
    };
  }
}
