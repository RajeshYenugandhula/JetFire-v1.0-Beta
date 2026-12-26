// Procedural Web Audio API synthesizer for Jet Fire (zero external audio files)
export class FlightAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private burnerFilter: BiquadFilterNode | null = null;
  private burnerGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private lockBeepTimer = 0;
  private warnBeepTimer = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Shared white-noise buffer (2 seconds)
      const len = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // 1. Jet Turbine Core Hum
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      engineFilter.Q.value = 2.5;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 78;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.value = 42;

      osc.connect(engineFilter);
      subOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      osc.start();
      subOsc.start();
      this.engineOsc = osc;
      this.engineSubOsc = subOsc;
      this.engineGain = engineGain;

      // 2. Slipstream Wind Rush
      const windSource = ctx.createBufferSource();
      windSource.buffer = noiseBuf;
      windSource.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.8;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.0;

      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSource.start();
      this.windSource = windSource;
      this.windFilter = windFilter;
      this.windGain = windGain;

      // 3. Afterburner Roar Layer
      const burnerSource = ctx.createBufferSource();
      burnerSource.buffer = noiseBuf;
      burnerSource.loop = true;
      const burnerFilter = ctx.createBiquadFilter();
      burnerFilter.type = 'lowpass';
      burnerFilter.frequency.value = 260;
      const burnerGain = ctx.createGain();
      burnerGain.gain.value = 0.0;
      burnerSource.connect(burnerFilter);
      burnerFilter.connect(burnerGain);
      burnerGain.connect(master);
      burnerSource.start();
      this.burnerFilter = burnerFilter;
      this.burnerGain = burnerGain;

      this.initialized = true;
    } catch {
      // Ignore Web Audio failures in restricted environments
    }
  }

  public updateContinuous(
    dt: number,
    playing: boolean,
    throttle: number,
    speedNorm: number,
    afterburner: boolean,
    lockProgress: number,
    lockActive: boolean,
    incomingMissile: boolean,
    missileUrgency: number,
    pullUp: boolean,
  ): void {
    if (!this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.windGain || !this.windFilter || !this.burnerGain || !this.burnerFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!playing) {
      this.engineGain.gain.setTargetAtTime(0.015, now, 0.12);
      this.windGain.gain.setTargetAtTime(0.02, now, 0.12);
      this.burnerGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const baseFreq = 64 + throttle * 74 + (afterburner ? 26 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.085, now, 0.08);

    this.windFilter.frequency.setTargetAtTime(280 + speedNorm * 1100, now, 0.08);
    this.windGain.gain.setTargetAtTime(0.02 + speedNorm * 0.11, now, 0.08);

    this.burnerFilter.frequency.setTargetAtTime(afterburner ? 520 : 180, now, 0.1);
    this.burnerGain.gain.setTargetAtTime(afterburner ? 0.18 : 0.01, now, 0.1);

    // Radar lock chirp
    if (lockActive) {
      this.lockBeepTimer -= dt;
      if (this.lockBeepTimer <= 0) {
        this.lockBeepTimer = 0.095;
        this.playTone(1380, 0.055, 'sine', 0.08);
      }
    } else if (lockProgress > 0.18) {
      this.lockBeepTimer -= dt;
      if (this.lockBeepTimer <= 0) {
        this.lockBeepTimer = 0.28 - lockProgress * 0.16;
        this.playTone(860 + lockProgress * 320, 0.045, 'triangle', 0.06);
      }
    } else {
      this.lockBeepTimer = 0;
    }

    // Incoming missile / pull-up warning klaxon
    if (incomingMissile || pullUp) {
      this.warnBeepTimer -= dt;
      if (this.warnBeepTimer <= 0) {
        if (incomingMissile) {
          this.warnBeepTimer = Math.max(0.11, 0.34 - missileUrgency * 0.22);
          this.playTone(980, 0.06, 'square', 0.075);
        } else {
          this.warnBeepTimer = 0.32;
          this.playTone(620, 0.12, 'sawtooth', 0.065);
        }
      }
    } else {
      this.warnBeepTimer = 0;
    }
  }

  private playTone(freq: number, dur: number, type: OscillatorType, vol: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  public playCannon(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(175 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.055);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playMissileLaunch(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.55);
    filter.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.62);
  }

  public playFlare(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(460, 0.09, 'triangle', 0.14);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.36);
  }

  public playHitConfirm(): void {
    this.playTone(1240, 0.045, 'square', 0.085);
  }

  public playPlayerHit(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playExplosion(isBoss = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = isBoss ? 1.45 : 0.72;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBoss ? 680 : 520, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isBoss ? 0.52 : 0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.04);

    // Sub bass thump
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isBoss ? 92 : 76, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + dur * 0.7);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(isBoss ? 0.45 : 0.28, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.75);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + dur * 0.8);
  }

  public playBossInbound(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playTone(130.8, 0.85, 'sawtooth', 0.14);
    setTimeout(() => this.playTone(196, 0.75, 'sawtooth', 0.11), 160);
  }

  public playWaveClear(): void {
    this.playTone(523.25, 0.16, 'triangle', 0.12);
    setTimeout(() => this.playTone(659.25, 0.18, 'triangle', 0.12), 110);
    setTimeout(() => this.playTone(783.99, 0.28, 'triangle', 0.14), 220);
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.windSource?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.initialized = false;
  }
}
