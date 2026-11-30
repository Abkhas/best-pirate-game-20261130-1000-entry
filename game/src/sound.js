// SALTCHART — sound.js. Generated WebAudio, no external files.
// One job: cannon boom, sail flap, hull creak, water wash, gull cry,
// storm rumble — all synthesized in code. Silent when muted (capture)
// or when the browser has no AudioContext yet (created on first gesture).

import { mulberry32 } from './util.js';

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.washGain = null;
    this._washStarted = false;
  }

  /** Create the context on a user gesture (browsers require it). */
  ensure() {
    if (this.ctx || this.muted) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }

  _noiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    // seeded noise (mulberry32, fixed seed) — no Math.random() anywhere in
    // the game, not even in the audio: the same seed sounds the same.
    const rng = mulberry32(0xC0FFEE);
    for (let i = 0; i < len; i++) d[i] = rng() * 2 - 1;
    return buf;
  }

  /** Cannon boom: a noise burst through a lowpass + a low sine thump. */
  boom() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.5);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.5);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine'; osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.7, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(og); og.connect(this.master);
    osc.start(t); osc.stop(t + 0.35);
  }

  /** Sail flap on a tack: a short bandpassed noise swish. */
  flap() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.25);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.25);
  }

  /** Hull creak: a slow sawtooth wobble through a bandpass. */
  creak() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.linearRampToValueAtTime(55, t + 0.4);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 220; bp.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    osc.connect(bp); bp.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.45);
  }

  /** Gull cry: two descending sine blips. */
  gull() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const t0 = t + i * 0.16;
      osc.frequency.setValueAtTime(1900 - i * 250, t0);
      osc.frequency.exponentialRampToValueAtTime(1200 - i * 200, t0 + 0.12);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + 0.14);
    }
  }

  /** Water wash: a looped filtered noise whose gain follows the speed. */
  wash(level) {
    if (!this.ctx || this.muted) return;
    if (!this._washStarted) {
      this._washStarted = true;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuffer(2);
      src.loop = true;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 420;
      this.washGain = this.ctx.createGain();
      this.washGain.gain.value = 0;
      src.connect(lp); lp.connect(this.washGain); this.washGain.connect(this.master);
      src.start();
    }
    if (this.washGain) this.washGain.gain.setTargetAtTime(level * 0.14, this.ctx.currentTime, 0.3);
  }

  /** Storm rumble: low brown noise, only when the front is near. */
  rumble(level) {
    if (!this.ctx || this.muted || level <= 0) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(1.2);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 140;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2 * level, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 1.25);
  }
}
