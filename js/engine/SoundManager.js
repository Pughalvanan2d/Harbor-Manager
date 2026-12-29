/**
 * Lightweight Web Audio synthesizer for Harbor Manager sound effects
 * (ship horns, crane mechanics, docking chime, warning alerts, and subtle water ambience).
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambienceGain = null;
    this.ambienceStarted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.#startAmbience();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.018,
        this.ctx.currentTime,
        0.1
      );
    }
    return this.muted;
  }

  playShipHorn(isEmergency = false) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const baseFreq = isEmergency ? 220 : 130;
    this.#tone(baseFreq, 'sawtooth', 0.28, 0.06, now);
    this.#tone(baseFreq * 1.25, 'triangle', 0.28, 0.04, now + 0.04);
    if (isEmergency) {
      this.#tone(260, 'sawtooth', 0.22, 0.06, now + 0.34);
    }
  }

  playDocking() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.#tone(440, 'sine', 0.14, 0.05, now);
    this.#tone(587.33, 'sine', 0.20, 0.05, now + 0.09);
  }

  playCraneMove() {
    if (this.muted || !this.ctx) return;
    this.#tone(180, 'triangle', 0.08, 0.03, this.ctx.currentTime);
  }

  playCargoComplete() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.#tone(523.25, 'sine', 0.14, 0.05, now);
    this.#tone(659.25, 'sine', 0.14, 0.05, now + 0.09);
    this.#tone(783.99, 'sine', 0.22, 0.05, now + 0.18);
  }

  playWarning() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.#tone(320, 'square', 0.12, 0.035, now);
    this.#tone(240, 'square', 0.16, 0.035, now + 0.14);
  }

  #tone(freq, type, duration, volume, startTime) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  #startAmbience() {
    if (this.ambienceStarted || !this.ctx) return;
    this.ambienceStarted = true;

    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;

    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = this.muted ? 0 : 0.018;

    noise.connect(filter);
    filter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.ctx.destination);
    noise.start();
  }
}
