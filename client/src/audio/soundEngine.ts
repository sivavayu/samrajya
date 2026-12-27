export type SfxKind =
  | 'conch'
  | 'tabla'
  | 'bell'
  | 'nagara'
  | 'sword'
  | 'bow'
  | 'elephant'
  | 'horse'
  | 'rocket'
  | 'cannon'
  | 'coin'
  | 'build'
  | 'gather'
  | 'move'
  | 'chop'
  | 'mine'
  | 'tree_fall'
  | 'sheep'
  | 'splash'
  | 'dock_bell'
  | 'fire'
  | 'select_unit'
  | 'select_building'
  | 'denied'
  | 'click';

// Raga Bhupali / Desh scale frequencies in D (Hz): D4, E4, F#4, A4, B4, D5, E5, F#5
const RAGA_NOTES = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99];

/**
 * Ensemble Studios–inspired Layered Medieval Indian Audio Engine:
 * 1. Positional Stereo SFX (StereoPannerNode) for battle clarity & tactile RTS feedback
 * 2. Authentic Indian instruments: Shankha conch, Tabla, Nagara war drums, Ghanta bells, Shehnai chords
 * 3. Realistic layered combat & economy foley: Wootz steel clashes, Topkhana cannons, Baan rockets,
 *    war elephant trumpets, cavalry hooves, wood chopping, gold mining, stone hammering
 * 4. Dynamic Contextual Medieval Indian Soundtrack (Tanpura drone + generative Sitar & Bansuri Raga
 *    in peacetime -> smoothly layers driving Tabla & Dholak war percussion during combat!)
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private musicEnabled = true;
  private volume = 0.5;
  private musicVolume = 0.28;
  private lastPlayed = new Map<string, number>();

  // Dynamic Music State
  private musicRunning = false;
  private musicTimer: number | null = null;
  private droneGain: GainNode | null = null;
  private droneOscs: OscillatorNode[] = [];
  private combatIntensity = 0; // 0 = peaceful economy, 1 = intense battle
  private musicStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuf) {
      const len = this.ctx.sampleRate * 1.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.droneGain && this.ctx) {
      this.droneGain.gain.setTargetAtTime(
        muted || !this.musicEnabled ? 0.0001 : 0.045 * this.musicVolume,
        this.ctx.currentTime,
        0.15,
      );
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopMusic();
    } else if (!this.muted) {
      this.startMusic();
    }
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  setCombatIntensity(level: number): void {
    this.combatIntensity = Math.max(0, Math.min(1, level));
  }

  /** Start dynamic Tanpura + Sitar/Bansuri/Tabla Indian soundtrack */
  startMusic(): void {
    if (this.musicRunning || !this.musicEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.musicRunning = true;

    // Warm Tanpura Drone (D2 + A2 + D3 soft harmonic bed)
    const droneMaster = ctx.createGain();
    droneMaster.gain.value = this.muted ? 0.0001 : 0.042 * this.musicVolume;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    droneMaster.connect(lp);
    lp.connect(ctx.destination);
    this.droneGain = droneMaster;

    this.droneOscs = [73.42, 110.0, 146.83].map((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.5 : 0.25;
      osc.connect(g);
      g.connect(droneMaster);
      osc.start();
      return osc;
    });

    this.musicStep = 0;
    this.musicTimer = window.setInterval(() => this.tickMusic(), 420);
  }

  stopMusic(): void {
    this.musicRunning = false;
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    for (const o of this.droneOscs) {
      try {
        o.stop();
      } catch {}
    }
    this.droneOscs = [];
    this.droneGain = null;
  }

  private tickMusic(): void {
    if (this.muted || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const step = this.musicStep++;
    const beat = step % 16;

    // 1. Subtle rhythmic Tabla groove (soft in peacetime, driving Tintal war pulse in combat!)
    if (beat === 0 || beat === 4 || beat === 8 || beat === 12 || (this.combatIntensity > 0.35 && beat % 2 === 0)) {
      const accent = beat === 0 ? 1.0 : beat === 8 ? 0.85 : 0.55;
      const vol = (0.045 + this.combatIntensity * 0.11) * this.musicVolume * accent;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const isBass = beat === 0 || beat === 4 || beat === 12;
      osc.frequency.setValueAtTime(isBass ? 128 : 340, t);
      osc.frequency.exponentialRampToValueAtTime(isBass ? 68 : 265, t + 0.14);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.22);
    }

    // 2. Plucky Sitar / Veena Raga phrases with characteristic Indian meend glide!
    if (beat === 0 || beat === 3 || beat === 6 || beat === 10 || beat === 13) {
      if (Math.random() < (this.combatIntensity > 0.5 ? 0.55 : 0.72)) {
        const noteIdx = (step * 3 + Math.floor(Math.random() * 4)) % RAGA_NOTES.length;
        const freq = RAGA_NOTES[noteIdx];
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * 0.97, t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + 0.08); // expressive meend bend!
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(freq * 2.4, t);
        filter.frequency.exponentialRampToValueAtTime(freq * 1.1, t + 0.9);
        filter.Q.value = 2.8;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.075 * this.musicVolume, t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
        osc.connect(filter);
        filter.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 1.2);
      }
    }

    // 3. Ethereal Bansuri bamboo flute note during peacetime exploration
    if (this.combatIntensity < 0.35 && beat === 2 && Math.random() < 0.4) {
      const freq = RAGA_NOTES[3 + (step % 4)] * 1.0;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.985, t);
      osc.frequency.linearRampToValueAtTime(freq, t + 0.25);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045 * this.musicVolume, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.95);
    }

    // 4. Subtle distant Indian bird / nature ambience during calm moments
    if (this.combatIntensity < 0.2 && step % 23 === 7) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2200, t);
      osc.frequency.exponentialRampToValueAtTime(2950, t + 0.09);
      osc.frequency.exponentialRampToValueAtTime(2100, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.025 * this.musicVolume, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  /** Play positional stereo SFX (pan = -1 left .. +1 right) */
  play(kind: SfxKind, pan = 0): void {
    if (this.muted) return;
    const nowMs = performance.now();
    const minGap =
      kind === 'click' || kind === 'select_unit' || kind === 'select_building'
        ? 45
        : kind === 'sword' || kind === 'bow' || kind === 'chop' || kind === 'mine'
          ? 110
          : 170;
    if (nowMs - (this.lastPlayed.get(kind) ?? 0) < minGap) return;
    this.lastPlayed.set(kind, nowMs);

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = this.volume;

    if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      master.connect(panner);
      panner.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    switch (kind) {
      case 'conch': {
        // Resonant Shankha war conch swell with warm brassy harmonics
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        osc1.frequency.setValueAtTime(238, t);
        osc1.frequency.exponentialRampToValueAtTime(294, t + 0.28);
        osc1.frequency.setValueAtTime(291, t + 0.95);
        osc2.frequency.setValueAtTime(476, t);
        osc2.frequency.exponentialRampToValueAtTime(588, t + 0.28);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(640, t);
        filter.Q.value = 3.0;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.34, t + 0.18);
        g.gain.setValueAtTime(0.28, t + 0.9);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.45);
        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(g);
        g.connect(master);
        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + 1.5);
        osc2.stop(t + 1.5);
        break;
      }

      case 'bell': {
        // Iconic Era-Advancement / Relic Fanfare: Bronze Temple Bell + Festive Shehnai Fifth!
        const partials = [
          { freq: 528, amp: 0.25, dur: 1.7 },
          { freq: 792, amp: 0.18, dur: 1.4 },
          { freq: 1056, amp: 0.12, dur: 1.15 },
          { freq: 1584, amp: 0.07, dur: 0.85 },
        ];
        for (const p of partials) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(p.freq, t);
          g.gain.setValueAtTime(p.amp, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + p.dur);
          osc.connect(g);
          g.connect(master);
          osc.start(t);
          osc.stop(t + p.dur + 0.02);
        }
        break;
      }

      case 'tabla': {
        const hit = (off: number, f0: number, f1: number, dur: number, amp: number) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f0, t + off);
          osc.frequency.exponentialRampToValueAtTime(f1, t + off + dur * 0.55);
          g.gain.setValueAtTime(amp, t + off);
          g.gain.exponentialRampToValueAtTime(0.001, t + off + dur);
          osc.connect(g);
          g.connect(master);
          osc.start(t + off);
          osc.stop(t + off + dur + 0.02);
        };
        hit(0, 148, 76, 0.2, 0.36);
        hit(0.08, 430, 315, 0.15, 0.26);
        break;
      }

      case 'nagara': {
        // Urgent triple Nagara war kettle-drum warning roll!
        for (const [off, amp] of [[0, 0.44], [0.16, 0.38], [0.32, 0.48]] as const) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(124, t + off);
          osc.frequency.exponentialRampToValueAtTime(52, t + off + 0.24);
          g.gain.setValueAtTime(amp, t + off);
          g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.3);
          osc.connect(g);
          g.connect(master);
          osc.start(t + off);
          osc.stop(t + off + 0.32);
        }
        break;
      }

      case 'sword': {
        // Layered metallic Wootz-Steel blade ring + crisp clash noise!
        for (const [freq, amp] of [[1860, 0.12], [2740, 0.09], [4120, 0.06]] as const) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq * (0.95 + Math.random() * 0.1), t);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.88, t + 0.14);
          g.gain.setValueAtTime(amp, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
          osc.connect(g);
          g.connect(master);
          osc.start(t);
          osc.stop(t + 0.16);
        }
        this.playFilteredNoise(ctx, master, t, 3200, 2.0, 0.16, 0.07);
        break;
      }

      case 'bow': {
        // Bamboo bowstring release twang + sharp arrow air-whiz!
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(290, t);
        osc.frequency.exponentialRampToValueAtTime(140, t + 0.09);
        g.gain.setValueAtTime(0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.11);
        this.playFilteredNoise(ctx, master, t + 0.02, 2600, 3.5, 0.12, 0.09);
        break;
      }

      case 'elephant': {
        // Brassy resonant War Elephant trumpet + ground thud!
        const osc = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modG = ctx.createGain();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(195, t);
        osc.frequency.linearRampToValueAtTime(425, t + 0.18);
        osc.frequency.exponentialRampToValueAtTime(165, t + 0.72);
        mod.frequency.value = 30;
        modG.gain.value = 36;
        mod.connect(modG);
        modG.connect(osc.frequency);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.26, t + 0.09);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.76);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        mod.start(t);
        osc.stop(t + 0.78);
        mod.stop(t + 0.78);
        break;
      }

      case 'horse': {
        // Cavalry hoof triple-clatter confirm!
        for (const off of [0, 0.07, 0.13]) {
          this.playFilteredNoise(ctx, master, t + off, 780 + off * 900, 2.5, 0.18, 0.055);
        }
        break;
      }

      case 'rocket': {
        // Screaming iron-cased Indian Baan war rocket hiss + crackle burst!
        this.playFilteredNoise(ctx, master, t, 2100, 2.2, 0.3, 0.45, 420);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        osc.frequency.exponentialRampToValueAtTime(360, t + 0.35);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.38);
        break;
      }

      case 'cannon': {
        // Thunderous Topkhana Bronze Cannon Blast (sub-bass boom + roaring gunpowder tail!)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, t);
        osc.frequency.exponentialRampToValueAtTime(24, t + 0.45);
        g.gain.setValueAtTime(0.58, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.54);
        this.playFilteredNoise(ctx, master, t, 460, 0.8, 0.45, 0.52, 120);
        break;
      }

      case 'chop': {
        // Dry crisp axe-on-teak wood thwack
        this.playFilteredNoise(ctx, master, t, 620, 2.4, 0.14, 0.06);
        break;
      }

      case 'mine': {
        // High metallic pickaxe tink on Suvarna gold / granite quarry!
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2400 + Math.random() * 450, t);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.13);
        break;
      }

      case 'coin': {
        for (const [off, f] of [[0, 1320], [0.06, 1760], [0.12, 2093]] as const) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t + off);
          g.gain.setValueAtTime(0.15, t + off);
          g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.22);
          osc.connect(g);
          g.connect(master);
          osc.start(t + off);
          osc.stop(t + off + 0.24);
        }
        break;
      }

      case 'build': {
        this.playFilteredNoise(ctx, master, t, 480, 1.8, 0.22, 0.09);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(165, t);
        osc.frequency.exponentialRampToValueAtTime(78, t + 0.11);
        g.gain.setValueAtTime(0.2, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.13);
        break;
      }

      case 'gather': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(540, t);
        osc.frequency.exponentialRampToValueAtTime(810, t + 0.08);
        g.gain.setValueAtTime(0.16, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.14);
        break;
      }

      case 'move': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, t);
        osc.frequency.exponentialRampToValueAtTime(195, t + 0.075);
        g.gain.setValueAtTime(0.15, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.1);
        break;
      }

      case 'tree_fall': {
        // Dramatic cracking teak timber snap + rushing leaf canopy rustle + deep ground thud!
        this.playFilteredNoise(ctx, master, t, 1450, 3.2, 0.34, 0.14, 520);
        this.playFilteredNoise(ctx, master, t + 0.08, 720, 1.4, 0.24, 0.38, 280);
        const thud = ctx.createOscillator();
        const g = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(110, t + 0.24);
        thud.frequency.exponentialRampToValueAtTime(34, t + 0.48);
        g.gain.setValueAtTime(0.001, t);
        g.gain.setValueAtTime(0.38, t + 0.24);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
        thud.connect(g);
        g.connect(master);
        thud.start(t + 0.24);
        thud.stop(t + 0.52);
        break;
      }

      case 'sheep': {
        // Expressive organic sheep bleat with gentle vibrato!
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoG = ctx.createGain();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(310, t);
        osc.frequency.exponentialRampToValueAtTime(248, t + 0.32);
        lfo.frequency.value = 18;
        lfoG.gain.value = 14;
        lfo.connect(lfoG);
        lfoG.connect(osc.frequency);
        filt.type = 'bandpass';
        filt.frequency.value = 1150;
        filt.Q.value = 3.2;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.24, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        osc.connect(filt);
        filt.connect(g);
        g.connect(master);
        osc.start(t);
        lfo.start(t);
        osc.stop(t + 0.38);
        lfo.stop(t + 0.38);
        break;
      }

      case 'dock_bell': {
        // Resonant brass coastal ship's bell double-chime + gentle harbor splash!
        for (const off of [0, 0.22]) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(880, t + off);
          g.gain.setValueAtTime(0.22, t + off);
          g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.65);
          osc.connect(g);
          g.connect(master);
          osc.start(t + off);
          osc.stop(t + off + 0.68);
        }
        this.playFilteredNoise(ctx, master, t + 0.08, 950, 1.2, 0.16, 0.28, 340);
        break;
      }

      case 'splash': {
        this.playFilteredNoise(ctx, master, t, 1200, 1.1, 0.28, 0.34, 320);
        break;
      }

      case 'fire': {
        // Agni-Nauka sizzling incendiary flame-thrower roar
        this.playFilteredNoise(ctx, master, t, 620, 1.5, 0.32, 0.36, 1380);
        break;
      }

      case 'denied': {
        // Unmistakable low double-buzz wooden thud when clicking a red/blocked building placement!
        for (let b = 0; b < 2; b++) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 480;
          const st = t + b * 0.105;
          osc.frequency.setValueAtTime(b === 0 ? 185 : 142, st);
          osc.frequency.exponentialRampToValueAtTime(b === 0 ? 150 : 112, st + 0.085);
          g.gain.setValueAtTime(0.18, st);
          g.gain.exponentialRampToValueAtTime(0.001, st + 0.095);
          osc.connect(lp);
          lp.connect(g);
          g.connect(master);
          osc.start(st);
          osc.stop(st + 0.105);
        }
        break;
      }

      case 'select_unit':
      case 'select_building':
      case 'click': {
        // Tactile dry wooden/parchment AoE UI click
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const f0 = kind === 'select_building' ? 420 : kind === 'select_unit' ? 560 : 660;
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + 0.06);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.085);
        break;
      }
    }
  }

  private playFilteredNoise(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    freqStart: number,
    q: number,
    amp: number,
    dur: number,
    freqEnd?: number,
  ): void {
    if (!this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(startTime, Math.random() * 0.5, dur + 0.03);
  }
}

export const soundEngine = new SoundEngine();
