import { clamp } from '../../shared/rules/timing';

/**
 * Procedural Web Audio synthesizer covering all 12 PodiumIQ sporting events.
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
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
    this.tone(520, 0.14, 'sine', 0.12);
  }

  public playFootstep(speedRatio = 1): void {
    this.noiseBurst(650 + speedRatio * 260, 0.055, 'lowpass', 0.09);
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
    this.tone(587.33, 0.20, 'sine', 0.18, 0);
    this.tone(880, 0.22, 'sine', 0.18, 0.045);
  }

  public playHurdleCrash(): void {
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    [0, 0.09, 0.21].forEach((offset, i) => {
      this.noiseBurst(540 - i * 110, 0.14, 'bandpass', 0.45 / (i + 1), offset);
    });
    const { ctx, out } = audio;
    const now = ctx.currentTime;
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
    this.noiseBurst(1800, 0.085, 'highpass', 0.55);
    const norm = clamp((scoreDecimal - 5) / 5.9, 0, 1);
    this.tone(360 + norm * 620, 0.27, 'sine', 0.22, 0.09);
  }

  public playWaterSplash(heavy = false): void {
    this.noiseBurst(heavy ? 620 : 1200, heavy ? 0.35 : 0.16, 'bandpass', heavy ? 0.45 : 0.22);
  }

  public playGateSuccess(): void {
    this.tone(659.25, 0.14, 'sine', 0.16, 0);
    this.tone(987.77, 0.18, 'sine', 0.15, 0.05);
  }

  public playJavelinLaunch(): void {
    this.noiseBurst(1400, 0.24, 'bandpass', 0.32);
    this.tone(340, 0.22, 'triangle', 0.15);
  }

  public playVelodromeBell(): void {
    this.tone(1180, 0.42, 'sine', 0.22, 0);
    this.tone(1760, 0.38, 'sine', 0.14, 0.06);
  }

  public playBarbellResult(success: boolean): void {
    if (success) {
      this.tone(523.25, 0.2, 'sine', 0.18, 0);
      this.tone(659.25, 0.2, 'sine', 0.18, 0.08);
      this.tone(783.99, 0.28, 'sine', 0.20, 0.16);
    } else {
      this.noiseBurst(260, 0.28, 'lowpass', 0.55);
      this.tone(110, 0.24, 'sawtooth', 0.22);
    }
  }

  public playBladeClash(playerTouch: boolean): void {
    this.tone(2400, 0.09, 'square', 0.10, 0);
    this.tone(playerTouch ? 1046.5 : 320, 0.24, 'triangle', 0.2, 0.04);
  }

  public playSwordClash(parryWin = true): void {
    this.unlock();
    this.tone(1980, 0.09, 'triangle', 0.22, 0);
    this.tone(2840, 0.12, 'sine', 0.16, 0.02);
    this.noiseBurst(2600, 0.06, 'highpass', 0.18);
    if (parryWin) {
      this.tone(880, 0.14, 'sine', 0.15, 0.08);
    } else {
      this.tone(240, 0.18, 'sawtooth', 0.14, 0.08);
    }
  }

  public playChalkClap(): void {
    this.unlock();
    this.noiseBurst(1100, 0.12, 'bandpass', 0.28);
    this.tone(440, 0.1, 'sine', 0.1, 0.03);
  }

  public playDiveRip(isRip: boolean): void {
    this.unlock();
    if (isRip) {
      this.noiseBurst(2200, 0.11, 'bandpass', 0.22);
      this.tone(698.46, 0.22, 'sine', 0.16, 0.05);
    } else {
      this.noiseBurst(540, 0.38, 'lowpass', 0.48);
    }
  }

  public playChalkBuzzer(topReached: boolean): void {
    if (topReached) {
      this.tone(880, 0.3, 'triangle', 0.22, 0);
      this.tone(1318.5, 0.36, 'triangle', 0.22, 0.08);
    } else {
      this.noiseBurst(1600, 0.08, 'highpass', 0.15);
    }
  }

  public playFinishFanfare(isGoldOrSilver: boolean): void {
    const notes = isGoldOrSilver ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((f, idx) => this.tone(f, 0.34, 'triangle', 0.18, idx * 0.09));
  }

  private tone(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    vol: number,
    delaySec = 0
  ): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + durationSec);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + durationSec + 0.02);
  }

  private noiseBurst(
    freq: number,
    durationSec: number,
    filterType: BiquadFilterType,
    vol: number,
    delaySec = 0
  ): void {
    const audio = this.ready();
    if (!audio || !this.noiseBuffer) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + durationSec);
    src.connect(filter).connect(gain).connect(out);
    src.start(t);
    src.stop(t + durationSec + 0.02);
  }
}
