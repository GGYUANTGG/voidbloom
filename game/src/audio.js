// All sound is synthesized with WebAudio: short shaped oscillator blips for
// effects and a slow generative arpeggio for music. No audio files, so the
// game stays fully offline. Sound starts on the first user gesture, as
// browsers require, and M or the title toggle mutes it.

const MUSIC_NOTES = [0, 3, 5, 7, 10, 12, 10, 7, 5, 3];
const MUSIC_ROOT = 196; // G3

import { getSettings } from './settings.js?v=20261225l';

export class SoundEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.muted = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.activeVoices = 0;
    this.biomeRoot = MUSIC_ROOT;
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
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55 * getSettings().sfxVolume;
    this.master.connect(this.context.destination);
    this.musicGain = this.context.createGain();
    this.musicGain.gain.value = 0.23 * getSettings().musicVolume;
    this.musicGain.connect(this.context.destination);
    this.startMusic();
  }

  suspend() {
    if (this.context && this.context.state === 'running') this.context.suspend();
  }

  refreshVolumes() {
    if (this.master && !this.muted) this.master.gain.value = 0.55 * getSettings().sfxVolume;
    if (this.musicGain && !this.muted) this.musicGain.gain.value = 0.23 * getSettings().musicVolume;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.55 * getSettings().sfxVolume;
    if (this.musicGain) this.musicGain.gain.value = muted ? 0 : 0.23 * getSettings().musicVolume;
  }

  tone({ frequency = 440, end = null, type = 'square', duration = 0.12, volume = 0.2, when = 0, destination = null }) {
    if (!this.context || this.muted) return;
    if (!destination && this.activeVoices >= 24) return; // concurrency cap: no clipping pile-up
    if (!destination) this.activeVoices += 1;
    const start = this.context.currentTime + when;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (end !== null) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, end), start + duration);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain);
    gain.connect(destination || this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    if (!destination) oscillator.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
  }

  noise({ duration = 0.2, volume = 0.25, when = 0 }) {
    if (!this.context || this.muted) return;
    if (this.activeVoices >= 24) return;
    this.activeVoices += 1;
    const start = this.context.currentTime + when;
    if (!this._noiseBuffer || this._noiseBuffer.sampleRate !== this.context.sampleRate) {
      const length = Math.max(1, Math.floor(this.context.sampleRate * 0.5));
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buffer;
    }
    const source = this.context.createBufferSource();
    source.buffer = this._noiseBuffer;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    source.connect(gain);
    gain.connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.02);
    source.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
  }

  confirm() { this.tone({ frequency: 660, end: 990, type: 'triangle', duration: 0.09, volume: 0.09 }); }

  shoot() { this.tone({ frequency: 720, end: 240, type: 'square', duration: 0.07, volume: 0.05 }); }
  missile() { this.tone({ frequency: 300, end: 900, type: 'sawtooth', duration: 0.16, volume: 0.05 }); }
  arc() { this.tone({ frequency: 1200, end: 300, type: 'sawtooth', duration: 0.08, volume: 0.05 }); }
  hit() { this.tone({ frequency: 200, end: 90, type: 'triangle', duration: 0.05, volume: 0.06 }); }
  hitMaterial(kind) {
    // Crystal rings, armor clanks, soft bodies thud.
    if (['darter', 'prism', 'boss'].includes(kind)) this.tone({ frequency: 1560, end: 1180, type: 'sine', duration: 0.09, volume: 0.05 });
    else if (['brute', 'shieldbearer', 'rooter'].includes(kind)) { this.noise({ duration: 0.06, volume: 0.1 }); this.tone({ frequency: 320, end: 180, type: 'square', duration: 0.06, volume: 0.05 }); }
    else this.tone({ frequency: 150, end: 70, type: 'sine', duration: 0.09, volume: 0.09 });
  }
  shieldBreak() { this.tone({ frequency: 1900, end: 500, type: 'sawtooth', duration: 0.18, volume: 0.1 }); }
  lowHp() { this.tone({ frequency: 440, end: 415, type: 'sine', duration: 0.22, volume: 0.08 }); }
  evolve() { [392, 587, 880, 1174].forEach((f, i) => this.tone({ frequency: f, type: 'triangle', duration: 0.28, volume: 0.12, when: i * 0.09 })); }
  fusion() { [523, 784, 1046, 1568].forEach((f, i) => this.tone({ frequency: f, type: 'sine', duration: 0.24, volume: 0.11, when: i * 0.06 })); }
  explode() {
    this.noise({ duration: 0.25, volume: 0.2 });
    this.tone({ frequency: 140, end: 40, type: 'sine', duration: 0.25, volume: 0.22 });
  }
  pickup() { this.tone({ frequency: 880, end: 1320, type: 'sine', duration: 0.08, volume: 0.07 }); }
  hurt() { this.tone({ frequency: 160, end: 60, type: 'sawtooth', duration: 0.2, volume: 0.2 }); }
  dash() { this.noise({ duration: 0.12, volume: 0.08 }); }
  levelUp() {
    [523, 659, 784, 1046].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.16, volume: 0.12, when: i * 0.07 }));
  }
  bossRoar() {
    this.tone({ frequency: 70, end: 38, type: 'sawtooth', duration: 0.7, volume: 0.3 });
    this.tone({ frequency: 105, end: 55, type: 'square', duration: 0.7, volume: 0.14, when: 0.05 });
  }
  victory() {
    [392, 523, 659, 784, 1046].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.3, volume: 0.12, when: i * 0.11 }));
  }
  defeat() {
    [392, 330, 262, 196].forEach((frequency, i) =>
      this.tone({ frequency, type: 'triangle', duration: 0.3, volume: 0.12, when: i * 0.13 }));
  }

  startMusic() {
    if (this.musicTimer !== null) return;
    const tick = () => {
      if (!this.context || this.context.state !== 'running') return;
      const step = this.musicStep++;
      const note = MUSIC_NOTES[step % MUSIC_NOTES.length];
      const frequency = this.biomeRoot * Math.pow(2, note / 12);
      this.tone({ frequency, type: 'sine', duration: 0.42, volume: 0.5, destination: this.musicGain });
      if (step % 4 === 0) {
        this.tone({ frequency: this.biomeRoot / 2, type: 'triangle', duration: 0.8, volume: 0.5, destination: this.musicGain });
      }
    };
    tick();
    this.musicTimer = window.setInterval(tick, 340);
  }
}

export const sound = new SoundEngine();
