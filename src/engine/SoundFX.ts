export type WhistleKind = 'foul' | 'halftime' | 'fulltime' | 'set_piece' | 'offside';

/**
 * Procedural Web Audio synthesizer for football impacts, woodwork clangs,
 * referee whistles, net swishes, and stadium goal swells. Zero external audio files required.
 */
export class SoundFX {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ambienceGain: GainNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private crowdIntensity = 0.25;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && !this.ambienceSource) {
      this.startCrowdAmbience(ctx);
    }
  }

  private startCrowdAmbience(ctx: AudioContext): void {
    try {
      // Seamless 3-second pink-weighted filtered noise bed for warm stadium hum
      const length = Math.floor(ctx.sampleRate * 3.0);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.025) * 0.45;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(420, ctx.currentTime);
      filter.Q.setValueAtTime(0.75, ctx.currentTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(this.muted ? 0.0001 : 0.032, ctx.currentTime);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      this.ambienceSource = source;
      this.ambienceFilter = filter;
      this.ambienceGain = gain;
    } catch {
      // Ignore Web Audio init edge cases
    }
  }

  public setCrowdIntensity(level01: number): void {
    this.crowdIntensity = Math.max(0, Math.min(1, level01));
    if (!this.ctx || !this.ambienceGain || !this.ambienceFilter) return;
    const now = this.ctx.currentTime;
    const targetGain = this.muted ? 0.0001 : 0.018 + this.crowdIntensity * 0.098;
    const targetFreq = 360 + this.crowdIntensity * 540;
    this.ambienceGain.gain.setTargetAtTime(targetGain, now, 0.22);
    this.ambienceFilter.frequency.setTargetAtTime(targetFreq, now, 0.22);
  }

  public playGoalCheer(): void {
    this.playGoalCelebration();
  }

  public playCrowdGasp(strength = 0.8): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clamped = Math.min(1, Math.max(0.2, strength));
    const dur = 0.62;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1180, now);
    filter.frequency.exponentialRampToValueAtTime(410, now + dur * 0.85);
    filter.Q.setValueAtTime(1.5, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 * clamped, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  public playCrowdApplause(strength = 0.75): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clamped = Math.min(1, Math.max(0.25, strength));
    const dur = 1.15;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1620, now);
    filter.frequency.linearRampToValueAtTime(1120, now + dur);
    filter.Q.setValueAtTime(1.1, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.115 * clamped, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  public playCrowdChantSwell(strength = 0.65): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.85 + strength * 0.45;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520 + strength * 260, now);
    filter.frequency.linearRampToValueAtTime(780 + strength * 300, now + dur * 0.4);
    filter.Q.setValueAtTime(1.15, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065 + strength * 0.055, now + dur * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  public playKick(power01 = 0.5): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const p = Math.max(0.08, Math.min(1, power01));
    const now = ctx.currentTime;

    // Low leather thump scaled by strike power
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const startFreq = 128 + p * 74;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(34 + p * 8, now + 0.12);

    const vol = 0.16 + p * 0.28;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.135);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.145);

    // Crisp boot-on-ball click transient for higher power kicks
    if (p > 0.32) {
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'sine';
      clickOsc.frequency.setValueAtTime(540 + p * 340, now);
      clickOsc.frequency.exponentialRampToValueAtTime(160, now + 0.032);
      clickGain.gain.setValueAtTime(0.045 + p * 0.08, now);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      clickOsc.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickOsc.start(now);
      clickOsc.stop(now + 0.04);
    }
  }

  public playBounce(speed: number): void {
    const ctx = this.ensureContext();
    if (!ctx || speed < 1.2) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.06);

    const vol = Math.min(0.14, speed * 0.012);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playPostClang(speed: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const freqs = [485, 748, 1185, 1690];
    const baseVol = Math.min(0.28, 0.1 + speed * 0.01);

    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.985, now + 0.52);

      const amp = (baseVol / freqs.length) * (i === 0 ? 1.3 : 0.95);
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0006, now + (i === 3 ? 0.34 : 0.54));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.56);
    }
  }

  public playWhistle(kind: WhistleKind): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const scheduleBlast = (offset: number, duration: number, pitch = 2760, vol = 0.11) => {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gain = ctx.createGain();

      // Classic referee pea-whistle trill modulation (~34 Hz FM flutter)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch, now + offset);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(34, now + offset);
      lfoGain.gain.setValueAtTime(95, now + offset);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      gain.gain.setValueAtTime(0.0008, now + offset);
      gain.gain.linearRampToValueAtTime(vol, now + offset + 0.018);
      gain.gain.setValueAtTime(vol * 0.92, now + offset + Math.max(0.03, duration - 0.05));
      gain.gain.exponentialRampToValueAtTime(0.0008, now + offset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      lfo.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
      lfo.stop(now + offset + duration + 0.02);
    };

    if (kind === 'halftime') {
      // Classic Halftime: short blast + long authoritative blast
      scheduleBlast(0, 0.2, 2740, 0.11);
      scheduleBlast(0.28, 0.52, 2790, 0.12);
    } else if (kind === 'fulltime') {
      // Classic Fulltime: short + short + long final whistle
      scheduleBlast(0, 0.18, 2740, 0.11);
      scheduleBlast(0.24, 0.18, 2760, 0.11);
      scheduleBlast(0.49, 0.64, 2820, 0.13);
    } else if (kind === 'foul') {
      // Sharp loud foul whistle
      scheduleBlast(0, 0.38, 2860, 0.13);
    } else if (kind === 'offside') {
      // Crisp double-chirp offside whistle
      scheduleBlast(0, 0.24, 2720, 0.11);
    } else {
      // Standard set-piece whistle (corner / goal kick)
      scheduleBlast(0, 0.25, 2680, 0.095);
    }
  }

  public playGoalCelebration(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Referee whistle / stadium chime burst
    const whistle = ctx.createOscillator();
    const whistleGain = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(2650, now);
    whistle.frequency.setValueAtTime(2740, now + 0.07);
    whistle.frequency.setValueAtTime(2620, now + 0.14);

    whistleGain.gain.setValueAtTime(0.001, now);
    whistleGain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    whistleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    whistle.connect(whistleGain);
    whistleGain.connect(ctx.destination);
    whistle.start(now);
    whistle.stop(now + 0.36);

    // Filtered noise crowd roar swell
    const bufferSize = Math.floor(ctx.sampleRate * 1.65);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, now);
    filter.frequency.linearRampToValueAtTime(980, now + 0.55);
    filter.Q.setValueAtTime(0.85, now);

    const crowdGain = ctx.createGain();
    crowdGain.gain.setValueAtTime(0.001, now);
    crowdGain.gain.linearRampToValueAtTime(0.17, now + 0.22);
    crowdGain.gain.exponentialRampToValueAtTime(0.001, now + 1.62);

    noise.connect(filter);
    filter.connect(crowdGain);
    crowdGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 1.65);
  }

  public dispose(): void {
    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop();
      } catch {
        // Ignore already stopped
      }
      this.ambienceSource = null;
    }
    this.ambienceGain = null;
    this.ambienceFilter = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
