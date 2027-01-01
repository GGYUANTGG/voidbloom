// All sound is synthesized with WebAudio: short shaped oscillator/filtered-noise
// effects, per-weapon & per-enemy material variants, boss phase stingers, low-HP
// cardiac heartbeat, and a warm filtered generative arpeggio for music.
// Includes per-sound rate limiting, priority-aware voice capping, dynamic density
// attenuation, and a master DynamicsCompressor limiter so dense combat never clips.

import { getSettings } from './settings.js?v=20270101d';

const MUSIC_NOTES = [0, 3, 5, 7, 10, 12, 10, 7, 5, 3];
const MUSIC_ROOT = 196; // G3
const PICKUP_SCALE = [0, 2, 4, 7, 9, 12, 14, 16]; // pentatonic streak rise

export const VOICE_LIMITS = {
  combat: 12,
  total: 16,
};

export const RATE_LIMITS = {
  shoot: 0.048,
  missile: 0.085,
  arc: 0.072,
  blade: 0.068,
  hit: 0.045,
  'mat:crystal': 0.055,
  'mat:armor': 0.060,
  'mat:organic': 0.055,
  'mat:chitin': 0.055,
  'mat:boss': 0.060,
  pickup: 0.045,
  pollen: 0.05,
  explode: 0.095,
  dash: 0.12,
  hurt: 0.18,
  shieldBreak: 0.14,
  lowHp: 0.55,
  bossRoar: 0.42,
  bossPhase: 0.55,
  confirm: 0.05,
};

const SFX_BASE_GAIN = 0.46;
const MUSIC_BASE_GAIN = 0.17;
const MASTER_HEADROOM = 0.84;

export function materialForKind(kind) {
  if (['darter', 'prism', 'void-eye'].includes(kind)) return 'crystal';
  if (['brute', 'shieldbearer', 'rooter', 'magma-beast'].includes(kind)) return 'armor';
  if (['weaver', 'healer', 'sniper'].includes(kind)) return 'chitin';
  if (['boss', 'final-bloom'].includes(kind)) return 'boss';
  return 'organic';
}

function jitter(base, spread = 0.06) {
  return base * (1 + (Math.random() * 2 - 1) * spread);
}

export class SoundEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.limiter = null;
    this.outputGain = null;
    this.muted = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.activeVoices = 0;
    this.biomeRoot = MUSIC_ROOT;
    this.lastPlayed = new Map();
    this._pickupStreak = 0;
    this._pickupLastAt = -10;
    this._variantIdx = 0;
  }

  _now() {
    if (this.context && Number.isFinite(this.context.currentTime)) return this.context.currentTime;
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now() / 1000;
    return Date.now() / 1000;
  }

  /** Per-sound rate limiter: returns true and stamps timestamp when allowed. */
  canPlay(key, minIntervalSec = RATE_LIMITS[key] ?? 0) {
    if (minIntervalSec <= 0) return true;
    const now = this._now();
    const prev = this.lastPlayed.get(key);
    if (prev !== undefined && now - prev < minIntervalSec) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  /** Priority-aware voice cap: reserves top 4 voices for high-priority cues. */
  _canAllocateVoice(priority = 'normal') {
    const cap = priority === 'high' ? VOICE_LIMITS.total : VOICE_LIMITS.combat;
    return this.activeVoices < cap;
  }

  /** Dynamic density attenuation so crowded fights stay punchy without mud or clipping. */
  _densityScale(priority = 'normal') {
    if (priority === 'high') return 1;
    const over = Math.max(0, this.activeVoices - 5);
    return 1 / (1 + over * 0.14);
  }

  setBiome(index) {
    // Each ecosystem hums at its own root: violet G, azure A, crimson F, garden Eb.
    this.biomeRoot = [196, 220, 174.61, 155.56][index % 4] || MUSIC_ROOT;
  }

  ensure() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    const AudioContextClass = typeof window !== 'undefined'
      && (window.AudioContext || window.webkitAudioContext);
    if (!AudioContextClass) return;
    this.context = new AudioContextClass();

    // Master output headroom + DynamicsCompressor limiter to guarantee zero clipping.
    this.outputGain = this.context.createGain();
    this.outputGain.gain.value = MASTER_HEADROOM;
    this.outputGain.connect(this.context.destination);

    if (typeof this.context.createDynamicsCompressor === 'function') {
      const comp = this.context.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 10;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;
      comp.connect(this.outputGain);
      this.limiter = comp;
    } else {
      this.limiter = this.outputGain;
    }

    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : SFX_BASE_GAIN * getSettings().sfxVolume;
    this.master.connect(this.limiter);

    this.musicGain = this.context.createGain();
    this.musicGain.gain.value = this.muted ? 0 : MUSIC_BASE_GAIN * getSettings().musicVolume;
    if (typeof this.context.createBiquadFilter === 'function') {
      this.musicFilter = this.context.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 1150;
      this.musicFilter.Q.value = 0.7;
      this.musicGain.connect(this.musicFilter);
      this.musicFilter.connect(this.limiter);
    } else {
      this.musicGain.connect(this.limiter);
    }

    this.startMusic();
  }

  suspend() {
    if (this.context && this.context.state === 'running') this.context.suspend();
  }

  refreshVolumes() {
    if (this.master && !this.muted) this.master.gain.value = SFX_BASE_GAIN * getSettings().sfxVolume;
    if (this.musicGain && !this.muted) this.musicGain.gain.value = MUSIC_BASE_GAIN * getSettings().musicVolume;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : SFX_BASE_GAIN * getSettings().sfxVolume;
    if (this.musicGain) this.musicGain.gain.value = muted ? 0 : MUSIC_BASE_GAIN * getSettings().musicVolume;
  }

  /** Briefly duck background music under big stingers so they cut through cleanly. */
  _duckMusic(amount = 0.45, holdSec = 0.55) {
    if (!this.context || !this.musicGain || this.muted) return;
    const base = MUSIC_BASE_GAIN * getSettings().musicVolume;
    if (base <= 0.001) return;
    const now = this.context.currentTime;
    const g = this.musicGain.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.001, g.value), now);
      g.linearRampToValueAtTime(Math.max(0.001, base * amount), now + 0.03);
      g.linearRampToValueAtTime(base, now + holdSec);
    } catch {
      // Ignore if test mock lacks AudioParam ramps.
    }
  }

  tone({
    frequency = 440,
    end = null,
    type = 'square',
    duration = 0.12,
    volume = 0.2,
    when = 0,
    destination = null,
    priority = 'normal',
    filterFreq = null,
    filterType = 'lowpass',
    filterQ = 1,
    attack = 0.004,
  }) {
    if (!this.context || this.muted) return false;
    const isMusic = Boolean(destination);
    if (!isMusic && !this._canAllocateVoice(priority)) return false;
    if (!isMusic) this.activeVoices += 1;

    const start = this.context.currentTime + when;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    const scaledVol = isMusic ? volume : volume * this._densityScale(priority);

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), start);
    if (end !== null) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, end), start + duration);
    }

    const peak = Math.max(0.0015, scaledVol);
    if (attack > 0.002 && duration > attack * 2) {
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    } else {
      gain.gain.setValueAtTime(peak, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    }

    let tailNode = oscillator;
    if (filterFreq && typeof this.context.createBiquadFilter === 'function') {
      const filt = this.context.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.setValueAtTime(filterFreq, start);
      filt.Q.value = filterQ;
      tailNode.connect(filt);
      tailNode = filt;
    }

    tailNode.connect(gain);
    gain.connect(destination || this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.025);
    if (!isMusic) {
      oscillator.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
    }
    return true;
  }

  noise({
    duration = 0.2,
    volume = 0.25,
    when = 0,
    priority = 'normal',
    filterFreq = null,
    filterType = 'bandpass',
    filterQ = 1.2,
  }) {
    if (!this.context || this.muted) return false;
    if (!this._canAllocateVoice(priority)) return false;
    this.activeVoices += 1;

    const start = this.context.currentTime + when;
    if (!this._noiseBuffer || this._noiseBuffer.sampleRate !== this.context.sampleRate) {
      const length = Math.max(1, Math.floor(this.context.sampleRate * 0.6));
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buffer;
    }
    const source = this.context.createBufferSource();
    source.buffer = this._noiseBuffer;
    const gain = this.context.createGain();
    const scaledVol = Math.max(0.0015, volume * this._densityScale(priority));
    gain.gain.setValueAtTime(scaledVol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

    let tailNode = source;
    if (filterFreq && typeof this.context.createBiquadFilter === 'function') {
      const filt = this.context.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.setValueAtTime(filterFreq, start);
      filt.Q.value = filterQ;
      tailNode.connect(filt);
      tailNode = filt;
    }

    tailNode.connect(gain);
    gain.connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.025);
    source.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
    return true;
  }

  // ---- UI / Feedback ----
  confirm() {
    if (!this.canPlay('confirm')) return;
    this.tone({ frequency: 660, end: 990, type: 'triangle', duration: 0.09, volume: 0.11, priority: 'high' });
  }

  // ---- Per-Weapon SFX with Pitch & Timbre Variants ----
  shoot(opts = {}) {
    if (!this.canPlay('shoot')) return;
    const lv = Math.max(1, Number(opts?.level) || 1);
    const v = (this._variantIdx++) % 3;
    const base = jitter(710 + lv * 22 + v * 28, 0.06);
    const wave = v === 2 ? 'triangle' : 'square';
    this.tone({
      frequency: base,
      end: base * 0.31,
      type: wave,
      duration: 0.068,
      volume: 0.072,
      filterFreq: 2550 + lv * 180,
    });
    // Crisp low-mid recoil thump on every shot (richer as Pulse levels up).
    this.tone({
      frequency: base * (lv >= 3 ? 0.48 : 0.44),
      end: base * 0.19,
      type: 'triangle',
      duration: lv >= 3 ? 0.06 : 0.048,
      volume: lv >= 3 ? 0.052 : 0.038,
    });
  }

  missile(opts = {}) {
    if (!this.canPlay('missile')) return;
    const lv = Math.max(1, Number(opts?.level) || 1);
    const base = jitter(290 + lv * 15, 0.08);
    this.noise({ duration: 0.14, volume: 0.055, filterFreq: jitter(1400, 0.15), filterType: 'bandpass', filterQ: 1.8 });
    this.tone({
      frequency: base,
      end: base * 2.8,
      type: 'sawtooth',
      duration: 0.15,
      volume: 0.048,
      filterFreq: 1900,
    });
  }

  arc(opts = {}) {
    if (!this.canPlay('arc')) return;
    const base = jitter(opts?.high ? 1480 : 1180, 0.10);
    this.tone({
      frequency: base,
      end: base * 0.28,
      type: 'sawtooth',
      duration: 0.075,
      volume: 0.046,
      filterFreq: 3200,
      filterType: 'bandpass',
      filterQ: 2.2,
    });
    this.noise({ duration: 0.045, volume: 0.045, filterFreq: jitter(3600, 0.18), filterType: 'highpass', filterQ: 1.4 });
  }

  blade(opts = {}) {
    if (!this.canPlay('blade')) return;
    const crit = Boolean(opts?.crit);
    const base = jitter(crit ? 1320 : 940, 0.09);
    this.tone({
      frequency: base,
      end: base * 1.45,
      type: 'triangle',
      duration: 0.065,
      volume: crit ? 0.072 : 0.052,
      filterFreq: 3400,
    });
    this.noise({ duration: 0.045, volume: 0.04, filterFreq: jitter(2800, 0.14), filterType: 'bandpass', filterQ: 2.4 });
  }

  hit(opts = {}) {
    if (!this.canPlay('hit')) return;
    const crit = Boolean(opts?.crit);
    const weapon = opts?.weapon || 'pulse';
    if (weapon === 'blades') {
      this.blade(opts);
      return;
    }
    const base = jitter(crit ? 290 : weapon === 'nova' ? 185 : 215, 0.09);
    this.tone({
      frequency: base,
      end: base * 0.42,
      type: crit ? 'sawtooth' : 'triangle',
      duration: crit ? 0.08 : 0.055,
      volume: crit ? 0.092 : 0.068,
      filterFreq: crit ? 2350 : 1550,
    });
    if (crit) {
      this.tone({ frequency: jitter(1360, 0.07), end: 1780, type: 'sine', duration: 0.075, volume: 0.062 });
    }
  }

  // ---- Per-Enemy Material Impact Variants ----
  hitMaterial(kind, opts = {}) {
    const mat = materialForKind(kind);
    if (!this.canPlay(`mat:${mat}`)) return;
    const crit = Boolean(opts?.crit);
    const boost = crit ? 1.25 : 1.0;

    if (mat === 'crystal') {
      const f = jitter(kind === 'prism' ? 1720 : 1500, 0.09);
      const endF = kind === 'prism' ? f * 1.22 : f * 0.76;
      this.tone({ frequency: f, end: endF, type: 'sine', duration: 0.095, volume: 0.055 * boost });
      this.tone({ frequency: f * 1.498, end: endF * 1.498, type: 'triangle', duration: 0.065, volume: 0.028 * boost });
    } else if (mat === 'armor') {
      const f = jitter(kind === 'magma-beast' ? 255 : 330, 0.09);
      this.noise({ duration: 0.055, volume: 0.085 * boost, filterFreq: jitter(1150, 0.18), filterType: 'bandpass', filterQ: 2.6 });
      this.tone({ frequency: f, end: f * 0.56, type: 'square', duration: 0.068, volume: 0.052 * boost, filterFreq: 1100 });
    } else if (mat === 'chitin') {
      const f = jitter(640, 0.11);
      this.tone({ frequency: f, end: f * 0.45, type: 'triangle', duration: 0.055, volume: 0.058 * boost, filterFreq: 2100 });
      this.noise({ duration: 0.032, volume: 0.045 * boost, filterFreq: 2600, filterType: 'bandpass', filterQ: 3.0 });
    } else if (mat === 'boss') {
      const f = jitter(1280, 0.07);
      this.tone({ frequency: f, end: f * 0.72, type: 'sine', duration: 0.10, volume: 0.055 * boost });
      this.tone({ frequency: jitter(135, 0.07), end: 68, type: 'triangle', duration: 0.09, volume: 0.075 * boost, filterFreq: 420 });
    } else {
      // Organic / gelatinous soft body thud
      const f = jitter(155, 0.11);
      this.tone({ frequency: f, end: f * 0.46, type: 'sine', duration: 0.09, volume: 0.082 * boost, filterFreq: 520 });
    }
  }

  shieldBreak() {
    if (!this.canPlay('shieldBreak')) return;
    this.tone({ frequency: jitter(1920, 0.05), end: 480, type: 'sawtooth', duration: 0.20, volume: 0.11, priority: 'high', filterFreq: 3200 });
    this.noise({ duration: 0.14, volume: 0.11, priority: 'high', filterFreq: 2800, filterType: 'highpass' });
  }

  /** Visceral lub-dub cardiac heartbeat for critical HP (< 28%). */
  lowHp(hpRatio = 0.2) {
    if (!this.canPlay('lowHp')) return;
    const danger = Math.max(0, Math.min(1, 1 - hpRatio / 0.28));
    const vol = 0.16 + danger * 0.10;
    // Lub (primary low ventricular thump)
    this.tone({
      frequency: 66 + danger * 8,
      end: 34,
      type: 'sine',
      duration: 0.14,
      volume: vol,
      priority: 'high',
      filterFreq: 180,
      attack: 0.012,
    });
    // Dub (secondary valve thump ~165ms later)
    this.tone({
      frequency: 54 + danger * 6,
      end: 30,
      type: 'sine',
      duration: 0.12,
      volume: vol * 0.74,
      when: 0.165,
      priority: 'high',
      filterFreq: 160,
      attack: 0.01,
    });
    // Subtle high warning harmonic pulse when dangerously close to death
    if (hpRatio < 0.16) {
      this.tone({
        frequency: 420,
        end: 392,
        type: 'triangle',
        duration: 0.14,
        volume: 0.045,
        when: 0.02,
        priority: 'high',
        filterFreq: 900,
      });
    }
  }

  evolve() {
    this._duckMusic(0.45, 0.7);
    [392, 587, 880, 1174].forEach((f, i) =>
      this.tone({ frequency: f, type: 'triangle', duration: 0.28, volume: 0.11, when: i * 0.085, priority: 'high' }));
  }

  fusion() {
    this._duckMusic(0.45, 0.65);
    [523, 784, 1046, 1568].forEach((f, i) =>
      this.tone({ frequency: f, type: 'sine', duration: 0.25, volume: 0.10, when: i * 0.06, priority: 'high' }));
  }

  explode(opts = {}) {
    if (!this.canPlay('explode')) return;
    const big = Boolean(opts?.big);
    this.noise({
      duration: big ? 0.34 : 0.23,
      volume: big ? 0.18 : 0.13,
      priority: big ? 'high' : 'normal',
      filterFreq: jitter(big ? 580 : 820, 0.14),
      filterType: 'lowpass',
      filterQ: 0.9,
    });
    this.tone({
      frequency: jitter(big ? 120 : 145, 0.10),
      end: 36,
      type: 'sine',
      duration: big ? 0.32 : 0.22,
      volume: big ? 0.20 : 0.15,
      priority: big ? 'high' : 'normal',
    });
  }

  pickup() {
    if (!this.canPlay('pickup')) return;
    const now = this._now();
    if (now - this._pickupLastAt < 0.55) {
      this._pickupStreak = Math.min(PICKUP_SCALE.length - 1, this._pickupStreak + 1);
    } else {
      this._pickupStreak = 0;
    }
    this._pickupLastAt = now;
    const semi = PICKUP_SCALE[this._pickupStreak];
    const f = jitter(740 * Math.pow(2, semi / 12), 0.025);
    this.tone({ frequency: f, end: f * 1.38, type: 'sine', duration: 0.08, volume: 0.062 });
  }

  pollen(count = 1) {
    if (!this.canPlay('pollen')) return;
    const idx = Math.max(0, Math.min(PICKUP_SCALE.length - 1, Math.floor(Number(count) || 1) - 1));
    const semi = PICKUP_SCALE[idx];
    const base = 587.33 * Math.pow(2, semi / 12);
    this.tone({
      frequency: base,
      end: base * 1.04,
      type: 'triangle',
      duration: 0.16,
      volume: 0.10,
      priority: 'high',
      filterFreq: 3200,
    });
    this.tone({
      frequency: base * 2,
      end: base * 2.5,
      type: 'sine',
      duration: 0.14,
      volume: 0.065,
      when: 0.04,
      priority: 'high',
    });
    this.tone({
      frequency: base * 3,
      end: base * 3.06,
      type: 'sine',
      duration: 0.10,
      volume: 0.038,
      when: 0.075,
    });
  }

  hurt() {
    if (!this.canPlay('hurt')) return;
    this.tone({ frequency: jitter(165, 0.08), end: 56, type: 'sawtooth', duration: 0.19, volume: 0.17, priority: 'high', filterFreq: 750 });
    this.noise({ duration: 0.09, volume: 0.09, priority: 'high', filterFreq: 900, filterType: 'bandpass' });
  }

  dash() {
    if (!this.canPlay('dash')) return;
    this.noise({ duration: 0.12, volume: 0.085, filterFreq: jitter(1800, 0.14), filterType: 'bandpass', filterQ: 1.5 });
    this.tone({ frequency: jitter(420, 0.08), end: 880, type: 'sine', duration: 0.09, volume: 0.04 });
  }

  levelUp() {
    this._duckMusic(0.4, 0.7);
    [523, 659, 784, 1046].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.18, volume: 0.11, when: i * 0.07, priority: 'high' }));
  }

  bossRoar(bossKind = null) {
    if (!this.canPlay('bossRoar')) return;
    this._duckMusic(0.45, 0.85);
    const root = bossKind === 'magma-beast' ? 58
      : bossKind === 'abyss-mother' ? 66
      : bossKind === 'void-eye' ? 82 : 70;
    this.tone({ frequency: root, end: root * 0.52, type: 'sawtooth', duration: 0.65, volume: 0.20, priority: 'high', filterFreq: 480 });
    this.tone({ frequency: root * 1.5, end: root * 0.78, type: 'square', duration: 0.62, volume: 0.10, when: 0.04, priority: 'high', filterFreq: 680 });
    this.noise({ duration: 0.35, volume: 0.09, when: 0.02, priority: 'high', filterFreq: 380, filterType: 'lowpass' });
  }

  /** Dramatic multi-layered boss phase transition stinger tailored per boss kind & phase. */
  bossPhase(phase = 2, bossKind = 'final-bloom') {
    if (!this.canPlay('bossPhase')) return;
    this._duckMusic(0.32, 1.05);

    // Sub impact drop
    this.tone({ frequency: 92, end: 34, type: 'sine', duration: 0.55, volume: 0.22, priority: 'high', attack: 0.008 });
    this.noise({ duration: 0.26, volume: 0.11, priority: 'high', filterFreq: 950, filterType: 'bandpass', filterQ: 1.4 });

    // Boss-specific harmonic stinger motif
    let notes;
    let wave = 'sawtooth';
    let filterFreq = 1600;
    if (bossKind === 'void-eye') {
      // Eerie tritone-to-minor crystalline swell
      notes = [293.66, 415.30, 587.33, 622.25];
      wave = 'triangle';
      filterFreq = 2600;
    } else if (bossKind === 'magma-beast') {
      // Heavy volcanic brass anvil fifths
      notes = [110, 164.81, 220, 329.63];
      wave = 'sawtooth';
      filterFreq = 1100;
    } else if (bossKind === 'abyss-mother') {
      // Deep resonant aquatic minor swell
      notes = [146.83, 220, 261.63, 349.23];
      wave = 'triangle';
      filterFreq = 1400;
    } else {
      // Final Bloom: imperial escalating triad/octave stinger (Phase 3 climbs higher)
      notes = phase >= 3
        ? [220, 261.63, 329.63, 440, 659.25]
        : [196, 233.08, 293.66, 392];
      wave = 'sawtooth';
      filterFreq = 1900;
    }

    notes.forEach((f, idx) => {
      this.tone({
        frequency: f,
        end: f * (idx === notes.length - 1 ? 1.02 : 1.0),
        type: wave,
        duration: idx === notes.length - 1 ? 0.52 : 0.24,
        volume: idx === notes.length - 1 ? 0.13 : 0.095,
        when: 0.05 + idx * 0.085,
        priority: 'high',
        filterFreq,
        attack: 0.012,
      });
    });
  }

  victory() {
    this._duckMusic(0.35, 1.0);
    [392, 523, 659, 784, 1046].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.32, volume: 0.11, when: i * 0.11, priority: 'high' }));
  }

  defeat() {
    this._duckMusic(0.35, 1.0);
    [392, 330, 262, 196].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.32, volume: 0.11, when: i * 0.13, priority: 'high' }));
  }

  startMusic() {
    if (this.musicTimer !== null) return;
    const tick = () => {
      if (!this.context || this.context.state !== 'running') return;
      const step = this.musicStep++;
      const note = MUSIC_NOTES[step % MUSIC_NOTES.length];
      const frequency = this.biomeRoot * Math.pow(2, note / 12);
      this.tone({ frequency, type: 'sine', duration: 0.42, volume: 0.42, destination: this.musicGain, attack: 0.025 });
      if (step % 4 === 0) {
        this.tone({ frequency: this.biomeRoot / 2, type: 'triangle', duration: 0.82, volume: 0.44, destination: this.musicGain, attack: 0.04 });
      }
    };
    tick();
    this.musicTimer = window.setInterval(tick, 340);
  }
}

export const sound = new SoundEngine();
