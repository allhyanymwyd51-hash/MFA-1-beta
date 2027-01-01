import { clamp } from './utils.js';

export const RADIO_STATIONS = ['RADIO OFF', 'VICE FM 98.4', 'OCEAN CHILL', 'LEONIDA BEATS'];

function makeNoiseBuffer(ctx, seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.muted = false;
    this.station = 0;
    this.radioTimer = null;
    this.step = 0;
  }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.noise = makeNoiseBuffer(ctx, 2);

    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // --- Engine synth ---
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 320;
    this.engOsc1 = ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc2 = ctx.createOscillator();
    this.engOsc2.type = 'triangle';
    this.engOsc1.frequency.value = 55;
    this.engOsc2.frequency.value = 27.5;
    const osc2g = ctx.createGain(); osc2g.gain.value = 0.6;
    this.engOsc1.connect(this.engFilter);
    this.engOsc2.connect(osc2g); osc2g.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.engOsc1.start(); this.engOsc2.start();

    // --- Noise channels (tire screech, wind, waves) ---
    const loopNoise = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start();
      return { g, f };
    };
    this.scream = loopNoise('bandpass', 1450, 3.2);
    this.wind = loopNoise('bandpass', 480, 0.6);
    this.waves = loopNoise('lowpass', 340, 0.8);
    this.waves.g.gain.value = 0.035;

    // --- Police siren ---
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'sawtooth';
    this.sirenOsc.frequency.value = 720;
    const sirenF = ctx.createBiquadFilter(); sirenF.type = 'bandpass'; sirenF.frequency.value = 950; sirenF.Q.value = 1.2;
    this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(sirenF); sirenF.connect(this.sirenGain); this.sirenGain.connect(this.master);
    this.sirenOsc.start();

    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0.28;
    this.radioGain.connect(this.master);

    // Wave LFO
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.14;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.022;
    this.lfo.connect(lfoG); lfoG.connect(this.waves.g.gain);
    this.lfo.start();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  _ensureRain() {
    if (this.rainGain || !this.ctx) return;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 850;
    f.Q.value = 0.3;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    src.connect(f);
    f.connect(this.rainGain);
    this.rainGain.connect(this.master);
    src.start();
  }

  setRain(v) {
    this._rain = v;
    if (!this.ctx) return;
    this._ensureRain();
    this.rainGain.gain.setTargetAtTime(v * 0.36, this.ctx.currentTime, 0.6);
  }

  thunder() {
    if (!this.ctx) return;
    this._noiseBurst(1.6, 'lowpass', 280, 0.9, 50);
    this._tone(48, 20, 1.4, 'sine', 0.45);
    setTimeout(() => this._noiseBurst(0.7, 'lowpass', 200, 0.35, 70), 430);
  }

  footstep() {
    if (!this.ctx) return;
    this._noiseBurst(0.07, 'bandpass', 300 + Math.random() * 140, 0.08, 160);
  }

  cycleRadio() {
    this.station = (this.station + 1) % RADIO_STATIONS.length;
    if (this.radioTimer) { clearInterval(this.radioTimer); this.radioTimer = null; }
    if (this.station > 0 && this.ctx) {
      const bpm = [0, 112, 82, 138][this.station];
      this.step = 0;
      this.radioTimer = setInterval(() => this._radioStep(), (60 / bpm) / 2 * 1000);
    }
    return RADIO_STATIONS[this.station];
  }

  _radioStep() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const s = this.step++;
    const st = this.station;
    const scale = st === 2 ? [261.6, 293.7, 329.6, 392, 440] : [220, 261.6, 293.7, 329.6, 392, 440];
    // kick
    if (s % 4 === 0 || (st === 3 && s % 8 === 6)) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(125, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g); g.connect(this.radioGain); o.start(t); o.stop(t + 0.22);
    }
    // snare / clap
    if (s % 8 === 4) {
      const n = this.ctx.createBufferSource(); n.buffer = this.noise;
      const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1100;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.26, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      n.connect(f); f.connect(g); g.connect(this.radioGain); n.start(t); n.stop(t + 0.15);
    }
    // bass
    if (s % 2 === 0 && st !== 2) {
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth';
      const note = scale[(Math.floor(s / 4) + (st === 3 ? 2 : 0)) % 4] / 2;
      o.frequency.value = note;
      f.type = 'lowpass'; f.frequency.setValueAtTime(520, t); f.frequency.exponentialRampToValueAtTime(140, t + 0.22);
      g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(f); f.connect(g); g.connect(this.radioGain); o.start(t); o.stop(t + 0.26);
    }
    // arpeggio / chords
    if (st === 1 || (st === 2 && s % 4 === 0) || (st === 3 && s % 2 === 1)) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = st === 2 ? 'sine' : 'square';
      const note = scale[(s * 2 + Math.floor(s / 8)) % scale.length] * (st === 2 ? 2 : 1);
      o.frequency.value = note;
      g.gain.setValueAtTime(st === 2 ? 0.09 : 0.055, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (st === 2 ? 0.7 : 0.18));
      o.connect(g); g.connect(this.radioGain); o.start(t); o.stop(t + 0.75);
    }
  }

  update(dt, { vehicle, drifting, speed, sirenProximity, nitro, paused }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (paused) {
      this.engGain.gain.setTargetAtTime(0, t, 0.08);
      this.scream.g.gain.setTargetAtTime(0, t, 0.08);
      this.sirenGain.gain.setTargetAtTime(0, t, 0.08);
      this.wind.g.gain.setTargetAtTime(0, t, 0.08);
      if (this.rainGain) this.rainGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    if (vehicle) {
      const ratio = clamp(Math.abs(vehicle.speed) / vehicle.spec.top, 0, 1.2);
      const rpm = 55 + ratio * 190 + (nitro ? 35 : 0);
      this.engOsc1.frequency.setTargetAtTime(rpm, t, 0.04);
      this.engOsc2.frequency.setTargetAtTime(rpm * 0.5, t, 0.04);
      this.engFilter.frequency.setTargetAtTime(280 + ratio * 1500 + (nitro ? 600 : 0), t, 0.05);
      this.engGain.gain.setTargetAtTime(0.11 + ratio * 0.11 + (nitro ? 0.04 : 0), t, 0.06);
      this.scream.g.gain.setTargetAtTime(drifting ? 0.16 : 0, t, 0.05);
      this.wind.g.gain.setTargetAtTime(clamp(ratio * 0.07, 0, 0.08), t, 0.08);
    } else {
      this.engGain.gain.setTargetAtTime(0, t, 0.1);
      this.scream.g.gain.setTargetAtTime(0, t, 0.1);
      this.wind.g.gain.setTargetAtTime(0, t, 0.1);
    }
    // rain ambience
    if (this.rainGain) this.rainGain.gain.setTargetAtTime((this._rain ?? 0) * 0.36, t, 0.5);
    // siren two-tone
    if (sirenProximity > 0.01) {
      const tone = Math.floor(performance.now() / 380) % 2 === 0 ? 680 : 940;
      this.sirenOsc.frequency.setTargetAtTime(tone, t, 0.01);
      this.sirenGain.gain.setTargetAtTime(clamp(sirenProximity, 0, 1) * 0.13, t, 0.1);
    } else this.sirenGain.gain.setTargetAtTime(0, t, 0.12);
  }

  _noiseBurst(duration, filterType, freq, gainVal, sweepTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource(); n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + duration);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t); n.stop(t + duration + 0.02);
  }

  _tone(freq, endFreq, duration, type = 'sine', gainVal = 0.2) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + duration + 0.02);
  }

  playGunshot() { this._noiseBurst(0.13, 'highpass', 700, 0.4, 180); this._tone(190, 55, 0.1, 'square', 0.16); }
  playCrash(i = 0.5) { this._noiseBurst(0.22, 'lowpass', 900, clamp(i * 0.35, 0.08, 0.45)); this._tone(120, 40, 0.18, 'triangle', 0.2 * i); }
  playExplosion() { this._noiseBurst(0.85, 'lowpass', 650, 0.75, 80); this._tone(95, 22, 0.7, 'sawtooth', 0.4); }
  playDoor() { this._tone(160, 90, 0.1, 'square', 0.1); }
  playHorn() { this._tone(380, 375, 0.28, 'sawtooth', 0.14); this._tone(480, 475, 0.28, 'sawtooth', 0.1); }
  playPickup() { this._tone(660, 990, 0.14, 'sine', 0.16); setTimeout(() => this._tone(990, 1320, 0.16, 'sine', 0.14), 90); }
  playWanted() { this._tone(520, 780, 0.15, 'square', 0.12); setTimeout(() => this._tone(780, 620, 0.2, 'square', 0.1), 130); }
  playMissionPass() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this._tone(f, f * 1.01, 0.3, 'triangle', 0.16), i * 110));
  }
  setNitro(on) { if (on && this.ctx && Math.random() < 0.25) this._noiseBurst(0.08, 'bandpass', 1800, 0.06, 400); }
}

export function disposeAudio(audio) {
  if (audio.radioTimer) clearInterval(audio.radioTimer);
}
