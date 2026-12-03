import type { QuestionItem, QuestionOption } from '../content/question-schema';
import {
  type AdaptiveQuestionTimingState,
  adaptiveQuestionWindowMs,
  createAdaptiveQuestionTimingState,
  updateAdaptiveQuestionTiming,
} from './adaptiveQuestionTiming';
import { buildQuestionAnswerReview, type QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import {
  computeShootingMeasurementQuality,
  medalForPoints,
  type MedalTier,
  scoreShotDecimal,
  scoreShootingPoints,
  type ShootingMeasurementQualityReport,
} from './scoring';
import { getEventById } from './dodecathlonEvents';
import {
  clamp,
  computeSpeedScore,
  type PlayerAnswerRecord,
  TIMING_PRESETS,
  type TimingPresetId,
} from './timing';

export type ShootingPhase =
  | 'focus-reading'
  | 'focus-answering'
  | 'aiming'
  | 'shot-feedback'
  | 'finished';

export type WobbleTier = 'micro' | 'moderate' | 'heavy';

export interface WobbleProfile {
  readonly tier: WobbleTier;
  readonly label: string;
  readonly amplitudeRings: number;
  readonly frequencyHz: number;
  readonly jitterRings: number;
  readonly accentColour: string;
}

export interface ShootingActiveQuestion {
  readonly shotNumber: number;
  readonly question: QuestionItem;
  readonly options: readonly QuestionOption[];
  readonly readingMs: number;
  readonly answerWindowMs: number;
  readonly untimed: boolean;
  elapsedMs: number;
}

export interface ShotRecord {
  readonly shotNumber: number;
  readonly xRings: number;
  readonly yRings: number;
  readonly radialError: number;
  readonly score: number;
  readonly wobbleTier: WobbleTier;
  readonly wobbleLabel: string;
  readonly speedScore: number;
  readonly review: QuestionAnswerReview;
}

export interface ShootingResultSummary {
  readonly totalScore: number;
  readonly maxScore: number;
  readonly points: number;
  readonly medal: MedalTier;
  readonly shots: readonly ShotRecord[];
  readonly reviews: readonly QuestionAnswerReview[];
  readonly measurementQuality: ShootingMeasurementQualityReport;
}

export interface ShootingConfig {
  readonly presetId: TimingPresetId;
  readonly adaptiveTimingEnabled: boolean;
}

export const SHOOTING_TOTAL_SHOTS = 5;
export const SHOOTING_AIM_LIMIT_SEC = 10.0;
export const SHOOTING_BREATH_MAX_SEC = 1.5;

export function computeWobbleProfile(
  isCorrect: boolean,
  speedScore: number,
  untimed: boolean
): WobbleProfile {
  if (isCorrect && (untimed || speedScore >= 0.58)) {
    return {
      tier: 'micro',
      label: 'QUICK + CORRECT · MICRO WOBBLE',
      amplitudeRings: 0.36,
      frequencyHz: 0.35,
      jitterRings: 0,
      accentColour: '#22d3ee',
    };
  }
  if (isCorrect) {
    const slowness = clamp((0.58 - speedScore) / 0.58, 0, 1);
    return {
      tier: 'moderate',
      label: 'CORRECT · MODERATE SWAY',
      amplitudeRings: 0.85 + slowness * 0.90,
      frequencyHz: 0.60 + slowness * 0.32,
      jitterRings: 0.08,
      accentColour: '#fbbf24',
    };
  }
  return {
    tier: 'heavy',
    label: 'WRONG / SLOW · HEAVY WOBBLE',
    amplitudeRings: 4.10,
    frequencyHz: 2.15,
    jitterRings: 0.52,
    accentColour: '#f43f5e',
  };
}

export class ShootingSimulation {
  public phase: ShootingPhase = 'focus-reading';
  public currentShotNumber = 1;
  public activeQuestion: ShootingActiveQuestion | null = null;
  public currentWobble: WobbleProfile | null = null;
  public lastAnswerReview: QuestionAnswerReview | null = null;
  public lastShotRecord: ShotRecord | null = null;

  public aimClockSec = 0;
  public aimRemainingSec = SHOOTING_AIM_LIMIT_SEC;
  public breathRemainingSec = SHOOTING_BREATH_MAX_SEC;
  public breathExhausted = false;

  public userAimX = 0;
  public userAimY = 0;
  public wobbleOffsetX = 0;
  public wobbleOffsetY = 0;
  public reticleX = 0;
  public reticleY = 0;
  public readonly sightTrail: Array<{ x: number; y: number }> = [];

  public readonly shots: ShotRecord[] = [];
  public readonly reviews: QuestionAnswerReview[] = [];
  public adaptiveTiming: AdaptiveQuestionTimingState;

  private pendingSpeedScore = 0;

  constructor(
    private readonly deck: QuestionDeck,
    private readonly config: ShootingConfig,
    private readonly rng: () => number = Math.random
  ) {
    this.adaptiveTiming = createAdaptiveQuestionTimingState();
    this.startShotQuestion(1);
  }

  public get runningTotalScore(): number {
    return Number(this.shots.reduce((acc, s) => acc + s.score, 0).toFixed(1));
  }

  private startShotQuestion(shotNumber: number): void {
    this.currentShotNumber = shotNumber;
    const drawn = this.deck.draw();
    const preset = TIMING_PRESETS[this.config.presetId];
    const baseReading =
      this.config.presetId === 'extended'
        ? Math.max(preset.readingMs, Math.min(4000, drawn.question.readingMs))
        : preset.readingMs;
    const baseWindow = preset.untimed
      ? preset.answerWindowMs
      : Math.max(baseReading + 6000, preset.answerWindowMs);
    const effectiveWindow =
      !preset.untimed && this.config.adaptiveTimingEnabled
        ? adaptiveQuestionWindowMs(baseWindow, baseReading, this.adaptiveTiming)
        : baseWindow;

    this.activeQuestion = {
      shotNumber,
      question: drawn.question,
      options: drawn.options,
      readingMs: baseReading,
      answerWindowMs: effectiveWindow,
      untimed: preset.untimed,
      elapsedMs: 0,
    };
    this.currentWobble = null;
    this.phase = 'focus-reading';
  }

  public step(realDtSec: number, steerX = 0, steerY = 0, holdingBreath = false): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'shot-feedback') {
      return;
    }

    if (this.phase === 'focus-reading' && this.activeQuestion) {
      this.activeQuestion.elapsedMs += dt * 1000;
      if (this.activeQuestion.elapsedMs >= this.activeQuestion.readingMs) {
        this.phase = 'focus-answering';
      }
      return;
    }

    if (this.phase === 'focus-answering' && this.activeQuestion) {
      this.activeQuestion.elapsedMs += dt * 1000;
      if (!this.activeQuestion.untimed && this.activeQuestion.elapsedMs >= this.activeQuestion.answerWindowMs) {
        this.resolveFocusQuestion(null);
      }
      return;
    }

    if (this.phase === 'aiming' && this.currentWobble) {
      this.aimClockSec += dt;
      this.aimRemainingSec = Math.max(0, this.aimRemainingSec - dt);

      // Smooth counter-steer with gentle spring toward centre.
      const steerSpeed = 3.8;
      this.userAimX = clamp(this.userAimX + clamp(steerX, -1, 1) * steerSpeed * dt, -6.2, 6.2);
      this.userAimY = clamp(this.userAimY + clamp(steerY, -1, 1) * steerSpeed * dt, -6.2, 6.2);
      const spring = Math.exp(-0.75 * dt);
      this.userAimX *= spring;
      this.userAimY *= spring;

      let breathFactor = 1.0;
      if (holdingBreath && !this.breathExhausted) {
        this.breathRemainingSec = Math.max(0, this.breathRemainingSec - dt);
        if (this.breathRemainingSec <= 0) {
          this.breathExhausted = true;
        } else {
          breathFactor = this.currentWobble.tier === 'heavy' ? 0.68 : 0.44;
        }
      } else if (this.breathExhausted) {
        breathFactor = 1.15;
      } else {
        this.breathRemainingSec = Math.min(SHOOTING_BREATH_MAX_SEC, this.breathRemainingSec + dt * 0.4);
      }

      const w = Math.PI * 2 * this.currentWobble.frequencyHz;
      const amp = this.currentWobble.amplitudeRings * breathFactor;
      const jitter = this.currentWobble.jitterRings * breathFactor;

      const t = this.aimClockSec;
      const lissajousX = amp * Math.sin(w * t);
      const lissajousY = amp * 0.72 * Math.sin(2 * w * t + 0.45);
      const tremorX = jitter * (Math.sin(t * 17.3) * 0.6 + Math.cos(t * 29.1) * 0.4);
      const tremorY = jitter * (Math.cos(t * 19.7) * 0.6 + Math.sin(t * 31.4) * 0.4);

      this.wobbleOffsetX = lissajousX + tremorX;
      this.wobbleOffsetY = lissajousY + tremorY;
      this.reticleX = this.userAimX + this.wobbleOffsetX;
      this.reticleY = this.userAimY + this.wobbleOffsetY;

      this.sightTrail.push({ x: this.reticleX, y: this.reticleY });
      if (this.sightTrail.length > 64) {
        this.sightTrail.shift();
      }

      if (this.aimRemainingSec <= 0) {
        this.fireShot();
      }
    }
  }

  public submitAnswer(optionId: string): { accepted: boolean; reason?: string } {
    if (this.phase === 'focus-reading') {
      return { accepted: false, reason: 'reading-period-protected' };
    }
    if (this.phase !== 'focus-answering' || !this.activeQuestion) {
      return { accepted: false, reason: 'no-active-question' };
    }
    const q = this.activeQuestion;
    if (!q.options.some((o) => o.id === optionId)) {
      return { accepted: false, reason: 'invalid-option' };
    }
    const record: PlayerAnswerRecord = {
      optionId,
      acceptedTimeMs: q.elapsedMs,
      isCorrect: optionId === q.question.correctOptionId,
      locked: true,
    };
    this.resolveFocusQuestion(record);
    return { accepted: true };
  }

  private resolveFocusQuestion(answer: PlayerAnswerRecord | null): void {
    const q = this.activeQuestion!;
    const speedScore = !answer
      ? 0
      : q.untimed
        ? answer.isCorrect
          ? 1
          : 0
        : computeSpeedScore(answer.acceptedTimeMs, q.readingMs, q.answerWindowMs);

    if (!q.untimed && this.config.adaptiveTimingEnabled) {
      this.adaptiveTiming = updateAdaptiveQuestionTiming(
        this.adaptiveTiming,
        answer,
        q.readingMs,
        q.answerWindowMs
      );
    }

    const review = buildQuestionAnswerReview(q.question, answer, speedScore);
    this.reviews.push(review);
    this.lastAnswerReview = review;
    this.pendingSpeedScore = speedScore;

    const wobble = computeWobbleProfile(Boolean(answer?.isCorrect), speedScore, q.untimed);
    this.currentWobble = wobble;
    this.activeQuestion = null;

    // Seed an initial slight natural offset proportional to stability tier.
    const spread = wobble.tier === 'micro' ? 0.35 : wobble.tier === 'moderate' ? 1.15 : 2.10;
    this.userAimX = (this.rng() - 0.5) * 2 * spread;
    this.userAimY = (this.rng() - 0.5) * 2 * spread;
    this.aimClockSec = 0;
    this.aimRemainingSec = SHOOTING_AIM_LIMIT_SEC;
    this.breathRemainingSec = SHOOTING_BREATH_MAX_SEC;
    this.breathExhausted = false;
    this.sightTrail.length = 0;

    // Populate first reticle coordinates right away for zero-frame jump.
    this.step(0.016, 0, 0, false);
    this.phase = 'aiming';
  }

  public fireShot(): ShotRecord | null {
    if (this.phase !== 'aiming' || !this.currentWobble || !this.lastAnswerReview) {
      return null;
    }
    const radialError = Math.hypot(this.reticleX, this.reticleY);
    const score = scoreShotDecimal(radialError);
    const shot: ShotRecord = {
      shotNumber: this.currentShotNumber,
      xRings: Number(this.reticleX.toFixed(3)),
      yRings: Number(this.reticleY.toFixed(3)),
      radialError: Number(radialError.toFixed(3)),
      score,
      wobbleTier: this.currentWobble.tier,
      wobbleLabel: this.currentWobble.label,
      speedScore: this.pendingSpeedScore,
      review: this.lastAnswerReview,
    };
    this.shots.push(shot);
    this.lastShotRecord = shot;
    this.phase = 'shot-feedback';
    return shot;
  }

  public continueAfterShot(): void {
    if (this.phase !== 'shot-feedback') return;
    if (this.currentShotNumber >= SHOOTING_TOTAL_SHOTS) {
      this.phase = 'finished';
      return;
    }
    this.startShotQuestion(this.currentShotNumber + 1);
  }

  public getResultSummary(): ShootingResultSummary {
    const spec = getEventById('air-rifle-10m');
    const totalScore = this.runningTotalScore;
    const points = scoreShootingPoints(totalScore);
    const medal = medalForPoints(points, spec.medalThresholds);
    const measurementQuality = computeShootingMeasurementQuality(this.shots);
    return {
      totalScore,
      maxScore: Number((SHOOTING_TOTAL_SHOTS * 10.9).toFixed(1)),
      points,
      medal,
      shots: [...this.shots],
      reviews: [...this.reviews],
      measurementQuality,
    };
  }
}
