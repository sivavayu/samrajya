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
  | 'villager'
  | 'infantry'
  | 'ranged'
  | 'gunpowder'
  | 'cavalry'
  | 'elephant'
  | 'siege'
  | 'monk'
  | 'ship'
  | 'trade';

interface ArchetypeStyle {
  pitch: number;
  rate: number;
  volume: number;
}

const ARCHETYPE_STYLES: Record<VoiceArchetype, ArchetypeStyle> = {
  villager: { pitch: 1.04, rate: 1.08, volume: 0.85 },
  infantry: { pitch: 0.86, rate: 1.04, volume: 0.92 },
  ranged: { pitch: 1.08, rate: 1.12, volume: 0.88 },
  gunpowder: { pitch: 0.92, rate: 1.05, volume: 0.92 },
  cavalry: { pitch: 0.94, rate: 1.15, volume: 0.92 },
  elephant: { pitch: 0.72, rate: 0.93, volume: 0.95 },
  siege: { pitch: 0.78, rate: 0.96, volume: 0.9 },
  monk: { pitch: 0.88, rate: 0.91, volume: 0.88 },
  ship: { pitch: 0.84, rate: 1.02, volume: 0.88 },
  trade: { pitch: 1.06, rate: 1.06, volume: 0.84 },
};

const BASE_LINES: Record<VoiceArchetype, Partial<Record<VoiceAction, string[]>>> = {
  villager: {
    select: ['Yes, my lord?', 'Awaiting orders.', 'Ready to serve.', 'Your command?'],
    move: ['Right away!', 'On my way!', 'At once!', 'Moving now!'],
    chop: ['Lumberjack!', 'Chopping timber!', 'To the teak woods!'],
    mine: ['Miner!', 'To the mines!', 'Quarry and gold!'],
    farm: ['Farmer!', 'Tending the fields!', 'Sowing the harvest!'],
    hunt: ['Hunter!', 'Tracking game!', 'Gathering the flock!'],
    fish: ['Fisher!', 'Casting the nets!', 'To the shore!'],
    build: ['Builder!', 'Raising the stone!', 'Constructing now!'],
    repair: ['Repairing!', 'Mending the masonry!'],
    garrison: ['To shelter!', 'Inside the fortress!'],
    attack: ['Defend the village!', 'For our homes!'],
  },
  infantry: {
    select: ['Ready for battle!', 'Shields ready!', 'Command us, Lord!', 'Swords drawn!'],
    move: ['Marching!', 'Forward!', 'In formation!', 'Double time!'],
    attack: ['Attack!', 'Charge them!', 'Strike true!', 'For the empire!'],
    patrol: ['Patrolling the frontier!', 'Keeping watch!'],
    hold: ['Hold the line!', 'Stand fast!'],
    garrison: ['Manning the battlements!', 'Into the keep!'],
  },
  ranged: {
    select: ['Bow strung!', 'Marksmen ready!', 'Arrows nocked!'],
    move: ['Taking position!', 'Swiftly!', 'On the flank!'],
    attack: ['Loose the volley!', 'Take aim!', 'Rain arrows!'],
    patrol: ['Scouting the ridge!', 'Eyes open!'],
    hold: ['Holding ground!', 'Ready to fire!'],
    garrison: ['To the ramparts!', 'Archers to the wall!'],
  },
  gunpowder: {
    select: ['Matchlock primed!', 'Powder dry!', 'Ready to fire!'],
    move: ['Advancing!', 'Moving the line!'],
    attack: ['Present and fire!', 'Thunder upon them!', 'Volley fire!'],
    patrol: ['Patrolling!', 'On guard!'],
    hold: ['Standing firm!'],
    garrison: ['Into the bastion!'],
  },
  cavalry: {
    select: ['Mounted and ready!', 'Saddles tight!', 'Riders await!'],
    move: ['Ride swift!', 'At the gallop!', 'Hooves forward!'],
    attack: ['Charge!', 'Break their ranks!', 'Sweep their flanks!'],
    patrol: ['Riding patrol!', 'Scouting ahead!'],
    hold: ['Reins held!', 'Waiting to strike!'],
    garrison: ['Into the fort!'],
  },
  elephant: {
    select: ['Mahout ready!', 'The war beasts await!', 'Gajabala stands ready!'],
    move: ['Thunder forward!', 'Clear the path!', 'Heavy march!'],
    attack: ['Trample them!', 'Crush their gates!', 'Unleash the beasts!'],
    patrol: ['Patrolling in force!'],
    hold: ['Beasts steadied!'],
  },
  siege: {
    select: ['Artillery crew ready!', 'Siege engines primed!', 'Topkhana awaits!'],
    move: ['Haul the engines!', 'Rolling into range!'],
    attack: ['Open fire!', 'Shatter their walls!', 'Bring it down!'],
    patrol: ['Advancing slow!'],
    hold: ['Bracing the guns!'],
  },
  monk: {
    select: ['Peace be upon you.', 'Dharma guides us.', 'How may I serve?'],
    move: ['Walking in peace.', 'As you wish.', 'Going gently.'],
    heal: ['Bringing healing.', 'Mending the wounded.'],
    convert: ['Om Shanti! Join the righteous path!', 'Turn to our banner!', 'Open your heart to dharma!'],
    relic: ['Securing the sacred relic!', 'Bearing the holy treasure.'],
    garrison: ['Seeking sanctuary.'],
  },
  ship: {
    select: ['Sails set, Captain!', 'Helm ready!', 'All hands on deck!'],
    move: ['Catch the wind!', 'Setting course!', 'Full sail!'],
    fish: ['Casting the nets!', 'To the fish shoals!'],
    attack: ['Broadside ready!', 'Engage the fleet!', 'Ramming speed!'],
    patrol: ['Patrolling the waters!'],
    hold: ['Dropping anchor!'],
  },
  trade: {
    select: ['Guild caravan ready!', 'Spices and silk loaded!'],
    move: ['To the Bazaar!', 'Caravan moving!'],
  },
};

/** Authentic regional Indian language flavor blended with crisp English responses (AoE II style!) */
const CIV_FLAVOR: Partial<Record<CivId, Partial<Record<VoiceArchetype, Partial<Record<VoiceAction, string[]>>>>>> = {
  kakatiya: {
    villager: {
      select: ['Cheppandi Prabhu?', 'Aagnya, Raju?', 'Yes, my lord?'],
      move: ['Veltunnaanu!', 'Aagnya!', 'Right away!'],
      chop: ['Lumberjack! Kattelu narukutaanu!', 'Chopping timber!'],
      mine: ['Miner! Gani thavvutaanu!', 'To the granite mines!'],
      farm: ['Farmer! Cheruvu fields ready!', 'Tending the rice fields!'],
      build: ['Builder! Nirmaanam chestaanu!', 'Raising Warangal stone!'],
      hunt: ['Hunter! Tracking the flock!'],
    },
    infantry: {
      select: ['Lenka siddham!', 'Orugallu rakshana!', 'Swords ready!'],
      move: ['Munduku nadavandi!', 'Forward for Warangal!'],
      attack: ['Yuddhaaniki! Charge!', 'Victory to Kakatiya!', 'Strike for Orugallu!'],
    },
    cavalry: {
      select: ['Ashva siddham!', 'Riders of Warangal!'],
      attack: ['Yuddhaaniki! Ride!', 'Charge for the Queen!'],
    },
    monk: {
      select: ['Shubham astu.', 'Peace of Rudreshwara.'],
      convert: ['Om Namah Shivaya! Join us!', 'Turn to dharma!'],
    },
  },
  chola: {
    villager: {
      select: ['Kattalai enna?', 'Yes, my lord?'],
      move: ['Udaney! Right away!', 'On my way!'],
      farm: ['Eri fields flourish!', 'Farmer!'],
    },
    infantry: {
      select: ['Velaikkarar ready!', 'By royal oath!'],
      attack: ['Vetri Vel! Attack!', 'For the Chola Crown!'],
    },
    ship: {
      select: ['Chola fleet ready!', 'Sails for the Bay of Bengal!'],
      attack: ['Rule the waves! Fire!'],
    },
  },
  maratha: {
    villager: {
      select: ['Hukum, Maharaj?', 'Ready to serve!'],
      move: ['Ji, Maharaj!', 'On my way!'],
      build: ['Builder! Raising the hill-fort!'],
    },
    infantry: {
      select: ['Mavala ready!', 'For Swarajya!'],
      attack: ['Har Har Mahadev! Attack!', 'Strike from the hills!'],
    },
    cavalry: {
      select: ['Bargir riders ready!', 'Swift as the monsoon!'],
      attack: ['Har Har Mahadev! Charge!'],
    },
  },
  rajput: {
    infantry: {
      select: ['Jai Bhavani! Ready!', 'Steel of Mewar!'],
      attack: ['Jai Rajputana! Charge!', 'No surrender!'],
    },
    cavalry: {
      select: ['Marwari lances ready!', 'Honor and steel!'],
      attack: ['Charge for Chittor!', 'Break them!'],
    },
  },
  mughal: {
    villager: {
      select: ['Huzoor?', 'At your service!'],
      move: ['Ji Huzoor!', 'At once!'],
    },
    gunpowder: {
      select: ['Topkhana primed, Huzoor!', 'Matchlocks ready!'],
      attack: ['Fire the imperial volley!', 'Thunder of the Mughals!'],
    },
    siege: {
      select: ['Imperial cannons ready!'],
      attack: ['Unleash the Topkhana!', 'Light the Baan rockets!'],
    },
  },
  sultanate: {
    villager: {
      select: ['Huzoor?', 'Command us!'],
      move: ['At once, Huzoor!'],
    },
    cavalry: {
      select: ['Iqta horsemen ready!', 'Bows and lances ready!'],
      attack: ['Forward! Strike like lightning!'],
    },
  },
  vijayanagara: {
    villager: {
      select: ['Aagnya, Raya?', 'Ready to serve!'],
      move: ['At once, my lord!'],
    },
    elephant: {
      select: ['Nayaka howdahs ready!', 'Hampi war beasts await!'],
      attack: ['Trample them for Vijayanagara!', 'Forward!'],
    },
  },
};

function classifyArchetype(unitType: UnitTypeId): VoiceArchetype {
  const def = UNITS[unitType];
  if (def.canHeal) return 'monk';
  if (def.branch === 'nauka') return 'ship';
  if (def.canTrade) return 'trade';
  if (def.canGather) return 'villager';
  if (def.branch === 'gajabala') return 'elephant';
  if (def.branch === 'yantra') return 'siege';
  if (def.branch === 'ashvarohi') return 'cavalry';
  if (def.isGunpowder) return 'gunpowder';
  if (def.branch === 'dhanurdhar') return 'ranged';
  return 'infantry';
}

/**
 * Age of Empires II–inspired Spoken Unit Voice Response Engine:
 * Gives every unit class (Kisan, Infantry, Archers, Matchlocks, Cavalry, War Elephants,
 * Siege, Vaidya Monks, Ships, Trade Carts) authentic contextual spoken feedback on
 * selection and commands, with civilization-authentic Indian / Telugu / Tamil / Marathi flavor!
 */
class VoiceEngine {
  private enabled = true;
  private lastSpokenAt = 0;
  private pickCursor = 0;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private initialized = false;
  lastLine: { text: string; archetype: VoiceArchetype; time: number } | null = null;

  private initVoices(): void {
    if (this.initialized || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.initialized = true;
    const pickBest = () => {
      try {
        const voices = window.speechSynthesis.getVoices();
        if (!voices || voices.length === 0) return;
        // Prefer authentic Indian English voice first, then clear resonant English voice!
        this.preferredVoice =
          voices.find((v) => /^en[-_]IN/i.test(v.lang)) ??
          voices.find((v) => /rishi|veena|neerja|prabhat|india/i.test(v.name)) ??
          voices.find((v) => /^en[-_](GB|US|AU)/i.test(v.lang) && !/whisper|trinoids|boing|bubbles/i.test(v.name)) ??
          voices.find((v) => /^en/i.test(v.lang)) ??
          voices[0] ??
          null;
      } catch {
        // Ignore browser voice enumeration errors
      }
    };
    pickBest();
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', pickBest);
    } catch {
      // Some browsers only support onvoiceschanged
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  speak(unitType: UnitTypeId, action: VoiceAction, civ?: CivId): void {
    if (!this.enabled || soundEngine.isMuted()) return;
    const def = UNITS[unitType];
    if (!def || def.isHerdable || def.isHuntable) return;

    const now = performance.now();
    const minGap = action === 'select' ? 750 : 620;
    if (now - this.lastSpokenAt < minGap) return;

    const archetype = classifyArchetype(unitType);
    const civPool = civ ? CIV_FLAVOR[civ]?.[archetype]?.[action] : undefined;
    const basePool = BASE_LINES[archetype]?.[action] ?? BASE_LINES[archetype]?.move;
    const pool =
      civPool && civPool.length > 0 && (this.pickCursor % 3 !== 2 || !basePool)
        ? civPool
        : basePool;
    if (!pool || pool.length === 0) return;

    const text = pool[this.pickCursor++ % pool.length];
    this.lastSpokenAt = now;
    this.lastLine = { text, archetype, time: now };

    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return;
    }

    this.initVoices();
    try {
      const style = ARCHETYPE_STYLES[archetype];
      const utt = new SpeechSynthesisUtterance(text);
      if (this.preferredVoice) utt.voice = this.preferredVoice;
      utt.lang = this.preferredVoice?.lang || 'en-IN';
      // Slight organic pitch variation so repeated commands feel alive like AoE II
      const jitter = ((this.pickCursor % 5) - 2) * 0.025;
      utt.pitch = Math.max(0.5, Math.min(1.6, style.pitch + jitter));
      utt.rate = style.rate;
      utt.volume = style.volume;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utt);
    } catch {
      // Never block RTS gameplay if speech synthesis is unavailable
    }
  }
}

export const voiceEngine = new VoiceEngine();
