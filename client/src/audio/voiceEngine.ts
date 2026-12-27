import { UNITS, type CivId, type UnitTypeId } from '@samrajya/shared';
import { soundEngine } from './soundEngine';

export type VoiceAction =
  | 'select'
  | 'move'
  | 'attack'
  | 'chop'
  | 'mine'
  | 'farm'
  | 'hunt'
  | 'fish'
  | 'build'
  | 'repair'
  | 'heal'
  | 'convert'
  | 'relic'
  | 'patrol'
  | 'hold'
  | 'garrison';

type VoiceArchetype =
  | 'villager_m'
  | 'villager_f'
  | 'infantry'
  | 'ranged'
  | 'gunpowder'
  | 'cavalry'
  | 'elephant'
  | 'siege'
  | 'monk'
  | 'ship'
  | 'trade';

const VOICE_BASE = `${import.meta.env.BASE_URL}voices/`;

const CLIP_POOL: Record<VoiceArchetype, Partial<Record<VoiceAction, string[]>>> = {
  villager_m: {
    select: ['vil_m_select1', 'vil_m_select2'],
    move: ['vil_m_move1', 'vil_m_move2'],
    chop: ['vil_m_chop'],
    mine: ['vil_m_mine'],
    farm: ['vil_m_farm'],
    hunt: ['vil_m_hunt'],
    fish: ['vil_m_fish'],
    build: ['vil_m_build'],
    repair: ['vil_m_repair'],
    garrison: ['vil_m_garrison'],
    attack: ['vil_m_attack'],
  },
  villager_f: {
    select: ['vil_f_select1', 'vil_f_select2'],
    move: ['vil_f_move1', 'vil_f_move2'],
    chop: ['vil_f_chop'],
    mine: ['vil_f_mine'],
    farm: ['vil_f_farm'],
    hunt: ['vil_f_hunt'],
    fish: ['vil_f_fish'],
    build: ['vil_f_build'],
    repair: ['vil_f_repair'],
    garrison: ['vil_f_garrison'],
    attack: ['vil_f_attack'],
  },
  infantry: {
    select: ['inf_select1', 'inf_select2'],
    move: ['inf_move1', 'inf_move2'],
    attack: ['inf_attack1', 'inf_attack2'],
    hold: ['inf_hold'],
    patrol: ['inf_patrol'],
    garrison: ['inf_garrison'],
  },
  ranged: {
    select: ['rng_select'],
    move: ['inf_move2', 'inf_move1'],
    attack: ['rng_attack'],
    hold: ['inf_hold'],
    patrol: ['inf_patrol'],
    garrison: ['inf_garrison'],
  },
  gunpowder: {
    select: ['gun_select'],
    move: ['inf_move1'],
    attack: ['gun_attack'],
    hold: ['inf_hold'],
    patrol: ['inf_patrol'],
    garrison: ['inf_garrison'],
  },
  cavalry: {
    select: ['cav_select'],
    move: ['cav_move'],
    attack: ['cav_attack'],
    hold: ['inf_hold'],
    patrol: ['inf_patrol'],
    garrison: ['inf_garrison'],
  },
  elephant: {
    select: ['ele_select'],
    move: ['ele_move'],
    attack: ['ele_attack'],
    hold: ['inf_hold'],
    patrol: ['ele_move'],
  },
  siege: {
    select: ['sge_select'],
    move: ['sge_move'],
    attack: ['sge_attack'],
    hold: ['inf_hold'],
    patrol: ['sge_move'],
  },
  monk: {
    select: ['mnk_select'],
    move: ['mnk_move'],
    heal: ['mnk_heal'],
    convert: ['mnk_convert'],
    relic: ['mnk_relic'],
    garrison: ['mnk_move'],
  },
  ship: {
    select: ['shp_select'],
    move: ['shp_move'],
    fish: ['vil_m_fish'],
    attack: ['shp_attack'],
    hold: ['shp_select'],
    patrol: ['shp_move'],
  },
  trade: {
    select: ['trd_select'],
    move: ['trd_move'],
  },
};

/** Authentic Native Regional Neural Voice Clips (Telugu, Marathi, Tamil, Hindi!) */
const CIV_CLIP_FLAVOR: Partial<
  Record<CivId, Partial<Record<VoiceArchetype, Partial<Record<VoiceAction, string[]>>>>>
> = {
  kakatiya: {
    villager_m: {
      select: ['kak_m_select', 'vil_m_select1'],
      move: ['kak_m_move', 'vil_m_move1'],
    },
    villager_f: {
      select: ['kak_f_select', 'vil_f_select1'],
      move: ['kak_f_move', 'vil_f_move1'],
    },
    infantry: {
      select: ['kak_inf_select', 'inf_select1'],
      attack: ['kak_inf_attack', 'inf_attack1'],
    },
    cavalry: {
      attack: ['kak_inf_attack', 'cav_attack'],
    },
  },
  maratha: {
    villager_m: { select: ['mar_select', 'vil_m_select1'] },
    villager_f: { select: ['mar_f_select', 'vil_f_select1'] },
    infantry: {
      select: ['mar_select', 'inf_select1'],
      attack: ['mar_attack', 'inf_attack1'],
    },
    cavalry: { attack: ['mar_attack', 'cav_attack'] },
  },
  chola: {
    villager_m: { select: ['cho_select', 'vil_m_select1'] },
    villager_f: { select: ['cho_f_select', 'vil_f_select1'] },
    infantry: {
      select: ['cho_select', 'inf_select1'],
      attack: ['cho_attack', 'inf_attack1'],
    },
  },
  rajput: {
    infantry: { attack: ['raj_attack', 'inf_attack1'] },
    cavalry: { attack: ['raj_attack', 'cav_attack'] },
  },
  mughal: {
    villager_m: { select: ['mug_select', 'vil_m_select1'] },
    villager_f: { select: ['mug_f_select', 'vil_f_select1'] },
  },
  sultanate: {
    villager_m: { select: ['mug_select', 'vil_m_select1'] },
    villager_f: { select: ['mug_f_select', 'vil_f_select1'] },
  },
};

function classifyArchetype(unitType: UnitTypeId, gender?: 'male' | 'female'): VoiceArchetype {
  const def = UNITS[unitType];
  if (def.canHeal) return 'monk';
  if (def.branch === 'nauka') return 'ship';
  if (def.canTrade) return 'trade';
  if (def.canGather) return gender === 'female' ? 'villager_f' : 'villager_m';
  if (def.branch === 'gajabala') return 'elephant';
  if (def.branch === 'yantra') return 'siege';
  if (def.branch === 'ashvarohi') return 'cavalry';
  if (def.isGunpowder) return 'gunpowder';
  if (def.branch === 'dhanurdhar') return 'ranged';
  return 'infantry';
}

/**
 * Studio-Grade Natural Neural Voice Response Engine (Zero Robotic OS TTS!):
 * Plays pre-rendered human-quality neural Indian English, Telugu, Marathi, Tamil & Hindi
 * voice clips (both Male & Female Kisan voices + every military branch) with instant
 * cached HTMLAudio playback and clean non-overlapping interruption just like Age of Empires II.
 */
class VoiceEngine {
  private enabled = true;
  private lastSpokenAt = 0;
  private pickCursor = 0;
  private cache = new Map<string, HTMLAudioElement>();
  private currentAudio: HTMLAudioElement | null = null;
  lastClip: { id: string; archetype: VoiceArchetype; time: number } | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {}
      this.currentAudio = null;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  speak(
    unitType: UnitTypeId,
    action: VoiceAction,
    civ?: CivId,
    gender?: 'male' | 'female',
  ): void {
    if (!this.enabled || soundEngine.isMuted()) return;
    const def = UNITS[unitType];
    if (!def || def.isHerdable || def.isHuntable) return;

    const now = performance.now();
    const minGap = action === 'select' ? 680 : 540;
    if (now - this.lastSpokenAt < minGap) return;

    const archetype = classifyArchetype(unitType, gender);
    const civPool = civ ? CIV_CLIP_FLAVOR[civ]?.[archetype]?.[action] : undefined;
    const basePool = CLIP_POOL[archetype]?.[action] ?? CLIP_POOL[archetype]?.move;
    const pool = civPool && civPool.length > 0 ? civPool : basePool;
    if (!pool || pool.length === 0) return;

    const clipId = pool[this.pickCursor++ % pool.length];
    this.lastSpokenAt = now;
    this.lastClip = { id: clipId, archetype, time: now };

    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;

    try {
      if (this.currentAudio) {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      }
      let audio = this.cache.get(clipId);
      if (!audio) {
        audio = new Audio(`${VOICE_BASE}${clipId}.mp3`);
        audio.preload = 'auto';
        this.cache.set(clipId, audio);
      }
      audio.volume = 0.88;
      audio.currentTime = 0;
      this.currentAudio = audio;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Ignore autoplay restriction before user gesture or in headless tests
        });
      }
    } catch {
      // Never block RTS input if audio element is unavailable
    }
  }
}

export const voiceEngine = new VoiceEngine();
