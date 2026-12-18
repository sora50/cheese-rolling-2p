/**
 * Procedural Web Audio Synthesizer for Cooper's Hill Cheese Rolling
 * Cheerful British village jig BGM + cartoon collision/block SFX, iOS Safari safe.
 */

const JIG_MELODY = [
  587.33, 659.25, 783.99, 880.0, 783.99, 659.25,
  587.33, 493.88, 587.33, 783.99, 659.25, 587.33,
  659.25, 783.99, 880.0, 987.77, 880.0, 783.99,
  659.25, 587.33, 493.88, 440.0, 493.88, 587.33,
];

const JIG_BASS = [
  196.0, 0, 0, 293.66, 0, 0,
  196.0, 0, 0, 146.83, 0, 0,
  220.0, 0, 0, 196.0, 0, 0,
  146.83, 0, 0, 196.0, 0, 0,
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmFast = false;

    try {
      this.muted = localStorage.getItem('cheese_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem('cheese_muted', this.muted ? '1' : '0');
    } catch {}
    if (this.muted) {
      this.stopBgm();
    }
    return this.muted;
  }

  startBgm(fast = false) {
    this.bgmFast = fast;
    if (this.muted) return;
    this.unlock();
    this.stopBgm();

    const stepMs = fast ? 122 : 148;
    this.bgmTimer = setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const idx = this.bgmStep % JIG_MELODY.length;
      const now = this.ctx.currentTime;

      const melFreq = JIG_MELODY[idx] * (this.bgmFast ? 1.06 : 1.0);
      this._playTone(melFreq, 'triangle', 0.055, 0.11, now);

      const bassFreq = JIG_BASS[idx];
      if (bassFreq > 0) {
        this._playTone(bassFreq, 'sine', 0.07, 0.16, now);
      }

      if (idx % 3 === 0) {
        this._playNoiseBurst(0.03, 0.025, 2200, now);
      }

      this.bgmStep += 1;
    }, stepMs);
  }

  stopBgm() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  _playTone(freq, type, gainVal, dur, startTime) {
    if (!this.ctx) return;
    const t = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  _playNoiseBurst(dur, gainVal, filterFreq, startTime) {
    if (!this.ctx) return;
    const t = startTime ?? this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
  }

  playCountdown(count) {
    if (this.muted) return;
    this.unlock();
    this._playTone(count === 1 ? 660 : 520, 'sine', 0.14, 0.16);
  }

  playGo() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(587.33, 'triangle', 0.16, 0.12, now);
    this._playTone(880.0, 'triangle', 0.18, 0.28, now + 0.09);
  }

  playTrim(dir) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    if (dir > 0) {
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.1);
    } else {
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.1);
    }
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playRockHit() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.18);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
    this._playNoiseBurst(0.1, 0.12, 600, now);
  }

  playHayBounce() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.16);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playMud() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.16, 0.14, 380, now);
    this._playTone(130, 'triangle', 0.1, 0.15, now);
  }

  playCheeseBump() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.14);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playHumanBlock() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.08, 0.12, 950, now);
    this._playTone(523.25, 'triangle', 0.12, 0.09, now + 0.02);
    this._playTone(783.99, 'triangle', 0.15, 0.14, now + 0.09);
    this._playTone(1046.5, 'triangle', 0.14, 0.16, now + 0.17);
  }

  playCaught() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(440, 'sawtooth', 0.14, 0.14, now);
    this._playTone(349.23, 'sawtooth', 0.14, 0.16, now + 0.13);
    this._playTone(261.63, 'sawtooth', 0.16, 0.3, now + 0.26);
  }

  playCheeseChip(heavy = false) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(heavy ? 0.14 : 0.09, heavy ? 0.22 : 0.14, heavy ? 1100 : 1650, now);
    this._playTone(heavy ? 240 : 360, 'triangle', heavy ? 0.16 : 0.11, 0.08, now);
    this._playTone(heavy ? 145 : 220, 'sawtooth', 0.09, 0.11, now + 0.03);
  }

  playCheeseShatter() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.26, 0.28, 920, now);
    this._playNoiseBurst(0.18, 0.20, 2100, now + 0.04);
    this._playTone(210, 'sawtooth', 0.20, 0.16, now);
    this._playTone(110, 'triangle', 0.22, 0.28, now + 0.04);
    // Cascading tumbling crumb pops
    [480, 390, 560, 310, 440, 270].forEach((f, i) => {
      this._playTone(f, 'triangle', 0.08, 0.07, now + 0.08 + i * 0.055);
    });
  }

  playDiveWhiff() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Soft grassy thump + turf skid swish (subtle, authentic physical feedback)
    this._playNoiseBurst(0.14, 0.11, 520, now);
    this._playTone(118, 'triangle', 0.10, 0.09, now);
  }

  playVictory() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._playTone(f, 'triangle', 0.15, i === 3 ? 0.35 : 0.12, now + i * 0.1);
    });
  }
}
