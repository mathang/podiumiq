import { clamp } from '../../shared/rules/timing';

/**
 * Procedural Web Audio synthesizer for PodiumIQ events.
 * Zero external audio assets required; unlocks cleanly on first user interaction.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') {
      return null;
    }
    return { ctx: this.ctx, out: this.master };
  }

  public playStarterGun(): void {
    this.unlock();
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.32);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.95, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.36);

    src.connect(filter).connect(gain).connect(out);
    src.start(now);
    src.stop(now + 0.38);
  }

  public playSetTone(): void {
    this.unlock();
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playFootstep(speedRatio = 1): void {
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 650 + speedRatio * 260;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(filter).connect(gain).connect(out);
    src.start(now);
    src.stop(now + 0.06);
  }

  public playFocusEnter(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.25);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + 0.30);
  }

  public playHurdleSnap(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.18, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.22);
      osc.connect(gain).connect(out);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.24);
    });
  }

  public playHurdleCrash(): void {
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Multi-bounce wooden/aluminium topple clatter
    [0, 0.09, 0.21].forEach((offset, i) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer!;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 540 - i * 110;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.45 / (i + 1), now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
      src.connect(filter).connect(gain).connect(out);
      src.start(now + offset);
      src.stop(now + offset + 0.15);
    });

    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sawtooth';
    thud.frequency.setValueAtTime(140, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.22);
    tGain.gain.setValueAtTime(0.24, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(tGain).connect(out);
    thud.start(now);
    thud.stop(now + 0.25);
  }

  public playAirRifleShot(scoreDecimal: number): void {
    this.unlock();
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Crisp compressed-air pellet snap
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    src.connect(hp).connect(g).connect(out);
    src.start(now);
    src.stop(now + 0.095);

    // Electronic target confirmation chime pitched by score
    const osc = ctx.createOscillator();
    const cGain = ctx.createGain();
    osc.type = 'sine';
    const norm = clamp((scoreDecimal - 5) / 5.9, 0, 1);
    osc.frequency.setValueAtTime(360 + norm * 620, now + 0.09);
    cGain.gain.setValueAtTime(0.22, now + 0.09);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(cGain).connect(out);
    osc.start(now + 0.09);
    osc.stop(now + 0.38);
  }

  public playFinishFanfare(isGoldOrSilver: boolean): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const notes = isGoldOrSilver ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + 0.37);
    });
  }
}
