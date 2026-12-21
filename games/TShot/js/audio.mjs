/**
 * Процедурные звуковые эффекты через Web Audio API.
 * Никаких внешних mp3 и «пустых» base64-WAV: короткие синтезированные звуки работают сразу и офлайн.
 */

const RATE_LIMIT_MS = {
  shoot: 38,
  shotgun: 80,
  rpg: 120,
  minigun: 36,
  bolt: 90,
  enemyShot: 85,
  hit: 55,
  hurt: 140,
  explosion: 110,
  coin: 70,
  reload: 180,
  heal: 200,
  ui: 45,
  buy: 120,
  error: 200,
  wave: 400,
  boss: 900,
  gameover: 1000,
};

export class SoundEngine {
  constructor({ enabled = true } = {}) {
    this.enabled = Boolean(enabled);
    this.context = null;
    this.master = null;
    this.noiseBuffer = null;
    this.lastPlayed = new Map();
    this.userActivated = false;
  }

  markUserActivation() {
    this.userActivated = true;
    this.unlock();
  }

  unlock() {
    if (!this.userActivated && !this.context) return;
    try {
      if (!this.context) {
        const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioContextClass) return;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = this.enabled ? 0.24 : 0;
        this.master.connect(this.context.destination);

        const length = Math.floor(this.context.sampleRate * 0.8);
        this.noiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      }
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
    } catch {
      this.context = null;
      this.master = null;
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.master && this.context) {
      try {
        this.master.gain.setTargetAtTime(this.enabled ? 0.24 : 0, this.context.currentTime, 0.015);
      } catch {
        // Некоторые мобильные браузеры могут закрыть контекст в фоне.
      }
    }
    if (this.enabled) this.unlock();
  }

  _tone({ type = 'sine', from = 440, to = 220, duration = 0.1, gain = 0.1, delay = 0 }) {
    const ctx = this.context;
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, from), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(gain, start + Math.min(0.012, duration * 0.25));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(envelope);
    envelope.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
    osc.onended = () => {
      try {
        osc.disconnect();
        envelope.disconnect();
      } catch {
        // Узел уже отключён.
      }
    };
  }

  _noise({ duration = 0.2, gain = 0.15, frequency = 1200, endFrequency = 200, type = 'lowpass', delay = 0 }) {
    const ctx = this.context;
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(40, frequency), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, endFrequency), start + duration);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.02);
    source.onended = () => {
      try {
        source.disconnect();
        filter.disconnect();
        envelope.disconnect();
      } catch {
        // Уже отключено.
      }
    };
  }

  play(name, { volume = 1, pitch = 1 } = {}) {
    if (!this.enabled || volume <= 0.02) return;
    const now = performance.now();
    const limit = RATE_LIMIT_MS[name] || 40;
    const last = this.lastPlayed.get(name) ?? -Infinity;
    if (now - last < limit) return;
    this.lastPlayed.set(name, now);

    if (!this.context) this.unlock();
    if (!this.context || !this.enabled) return;
    const v = Math.max(0, Math.min(1.4, volume));
    const p = Math.max(0.5, Math.min(2, pitch));

    switch (name) {
      case 'shoot':
        this._tone({ type: 'square', from: 210 * p, to: 75, duration: 0.065, gain: 0.075 * v });
        this._noise({ duration: 0.05, gain: 0.07 * v, frequency: 1900, endFrequency: 500 });
        break;
      case 'shotgun':
        this._noise({ duration: 0.17, gain: 0.22 * v, frequency: 1500, endFrequency: 210 });
        this._tone({ type: 'triangle', from: 135 * p, to: 42, duration: 0.18, gain: 0.2 * v });
        break;
      case 'rpg':
        this._tone({ type: 'sawtooth', from: 115, to: 42, duration: 0.24, gain: 0.14 * v });
        this._noise({ duration: 0.24, gain: 0.14 * v, frequency: 950, endFrequency: 160 });
        break;
      case 'minigun':
        this._tone({ type: 'square', from: (230 + Math.random() * 30) * p, to: 90, duration: 0.045, gain: 0.06 * v });
        break;
      case 'bolt':
        this._tone({ type: 'triangle', from: 620 * p, to: 190, duration: 0.1, gain: 0.13 * v });
        this._noise({ duration: 0.045, gain: 0.04 * v, frequency: 2600, endFrequency: 1200, type: 'bandpass' });
        break;
      case 'enemyShot':
        this._tone({ type: 'sine', from: 330 * p, to: 150, duration: 0.08, gain: 0.045 * v });
        break;
      case 'hit':
        this._tone({ type: 'triangle', from: 320 * p, to: 170, duration: 0.035, gain: 0.035 * v });
        break;
      case 'hurt':
        this._tone({ type: 'sawtooth', from: 165, to: 62, duration: 0.17, gain: 0.14 * v });
        this._noise({ duration: 0.1, gain: 0.08 * v, frequency: 700, endFrequency: 140 });
        break;
      case 'explosion':
        this._noise({ duration: 0.5, gain: 0.3 * v, frequency: 820, endFrequency: 70 });
        this._tone({ type: 'sine', from: 92, to: 27, duration: 0.46, gain: 0.28 * v });
        break;
      case 'coin':
        this._tone({ type: 'sine', from: 880 * p, to: 920 * p, duration: 0.055, gain: 0.07 * v });
        this._tone({ type: 'sine', from: 1320 * p, to: 1380 * p, duration: 0.09, gain: 0.065 * v, delay: 0.05 });
        break;
      case 'reload':
        this._tone({ type: 'square', from: 720, to: 420, duration: 0.035, gain: 0.045 * v });
        this._tone({ type: 'square', from: 980, to: 560, duration: 0.045, gain: 0.045 * v, delay: 0.12 });
        break;
      case 'heal':
        this._tone({ type: 'sine', from: 420, to: 690, duration: 0.22, gain: 0.09 * v });
        break;
      case 'ui':
        this._tone({ type: 'sine', from: 520, to: 660, duration: 0.06, gain: 0.06 * v });
        break;
      case 'buy':
        this._tone({ type: 'triangle', from: 520, to: 660, duration: 0.09, gain: 0.1 * v });
        this._tone({ type: 'triangle', from: 660, to: 880, duration: 0.13, gain: 0.1 * v, delay: 0.08 });
        break;
      case 'error':
        this._tone({ type: 'sawtooth', from: 170, to: 115, duration: 0.12, gain: 0.07 * v });
        break;
      case 'wave':
        [330, 440, 660].forEach((note, index) => {
          this._tone({ type: 'triangle', from: note, to: note * 1.03, duration: 0.17, gain: 0.09 * v, delay: index * 0.09 });
        });
        break;
      case 'boss':
        this._tone({ type: 'sawtooth', from: 105, to: 58, duration: 0.65, gain: 0.16 * v });
        this._tone({ type: 'square', from: 155, to: 120, duration: 0.45, gain: 0.05 * v, delay: 0.12 });
        break;
      case 'gameover':
        this._tone({ type: 'sawtooth', from: 260, to: 65, duration: 0.75, gain: 0.14 * v });
        break;
      default:
        break;
    }
  }

  vibrate(pattern) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Вибрация необязательна.
    }
  }
}
