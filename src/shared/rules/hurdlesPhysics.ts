import type { QuestionItem, QuestionOption } from '../content/question-schema';
import {
  type AdaptiveQuestionTimingState,
  adaptiveQuestionWindowMs,
  createAdaptiveQuestionTimingState,
  updateAdaptiveQuestionTiming,
} from './adaptiveQuestionTiming';
import { buildQuestionAnswerReview, type QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { medalForPoints, type MedalTier, scoreHurdlesPoints } from './scoring';
import { getEventById } from './dodecathlonEvents';
import {
  clamp,
  computeSpeedScore,
  type PlayerAnswerRecord,
  TIMING_PRESETS,
  type TimingPresetId,
} from './timing';

export type HurdlesPhase =
  | 'countdown-ready'
  | 'countdown-set'
  | 'running'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'hurdle-clear'
  | 'hurdle-crash'
  | 'finished';

export type HurdleClearanceOutcome = 'snap' | 'clear' | 'hit';

export interface HurdleObjectState {
  readonly index: number;
  readonly zMetres: number;
  knocked: boolean;
  fallAngleRad: number;
  fallVelRad: number;
  outcome: HurdleClearanceOutcome | null;
}

export interface HurdleSplitRecord {
  readonly hurdleIndex: number;
  readonly zMetres: number;
  readonly splitTimeSec: number;
  readonly outcome: HurdleClearanceOutcome;
  readonly takeoffVelocityMs: number;
  readonly peakHeightMetres: number;
  readonly speedScore: number;
  readonly review: QuestionAnswerReview;
}

export interface HurdleRivalState {
  readonly id: string;
  readonly name: string;
  readonly lane: number;
  readonly targetTimeSec: number;
  zMetres: number;
  yMetres: number;
  speedMs: number;
}

export interface HurdlesActiveQuestion {
  readonly hurdleIndex: number;
  readonly question: QuestionItem;
  readonly options: readonly QuestionOption[];
  readonly readingMs: number;
  readonly answerWindowMs: number;
  readonly untimed: boolean;
  elapsedMs: number;
  focusEntryZ: number;
}

export interface HurdlesVerdictFlash {
  readonly outcome: HurdleClearanceOutcome;
  readonly title: string;
  readonly detail: string;
  readonly isCorrect: boolean;
  remainingSec: number;
}

export interface HurdlesResultSummary {
  readonly rawClockSec: number;
  readonly penaltySec: number;
  readonly dipBonusSec: number;
  readonly officialTimeSec: number;
  readonly points: number;
  readonly medal: MedalTier;
  readonly snappedCount: number;
  readonly clearedCount: number;
  readonly knockedCount: number;
  readonly velocityPreservedPct: number;
  readonly blockReactionSec: number | null;
  readonly splits: readonly HurdleSplitRecord[];
  readonly reviews: readonly QuestionAnswerReview[];
  readonly pbSplitsSec: readonly number[];
  readonly pbFinalTimeSec: number;
}

export interface HurdlesConfig {
  readonly presetId: TimingPresetId;
  readonly adaptiveTimingEnabled: boolean;
  readonly studyPauseInRaces: boolean;
  readonly pbSplitsSec?: readonly number[];
}

export const HURDLES_TRACK_FINISH_METRES = 90.0;
export const HURDLES_DISPLAY_DISTANCE_METRES = 110.0;
export const HURDLES_COUNT = 8;
export const HURDLE_FIRST_Z = 13.72;
export const HURDLE_SPACING_Z = 9.14;
export const HURDLE_TRIGGER_DISTANCE_M = 2.95;
export const HURDLE_CRASH_PENALTY_SEC = 0.80;

export function buildHurdlePositions(): number[] {
  return Array.from({ length: HURDLES_COUNT }, (_, i) => HURDLE_FIRST_Z + i * HURDLE_SPACING_Z);
}

export class HurdlesSimulation {
  public phase: HurdlesPhase = 'countdown-ready';
  public raceClockSec = 0;
  public penaltySec = 0;
  public dipBonusSec = 0;
  public falseStartFlashSec = 0;
  public countdownElapsedSec = 0;
  public setTriggerDelaySec = 1.15;

  public playerZ = 0;
  public playerY = 0;
  public velocityMs = 0;
  public dipProgress = 0;
  public dipTriggered = false;
  public blockReactionSec: number | null = null;
  public startBonusMs = 0;

  public cadencePhase = 0;
  public cadenceBoostSec = 0;
  public cadenceHits = 0;

  public nextHurdleIndex = 0;
  public hurdleFlightElapsed = 0;
  public hurdleFlightDuration = 0.36;
  public hurdleFlightStartZ = 0;
  public hurdleFlightEndZ = 0;
  public hurdleFlightPeakY = 1.10;
  public hurdleCurrentOutcome: HurdleClearanceOutcome | null = null;

  public readonly hurdles: HurdleObjectState[];
  public readonly rivals: HurdleRivalState[];
  public readonly splits: HurdleSplitRecord[] = [];
  public readonly reviews: QuestionAnswerReview[] = [];
  public activeQuestion: HurdlesActiveQuestion | null = null;
  public verdictFlash: HurdlesVerdictFlash | null = null;

  public ghostZ = 0;
  private readonly pbSplitsSec: readonly number[];
  public adaptiveTiming: AdaptiveQuestionTimingState;
  private startGunElapsedSec = 0;
  private pendingStartPhase: {
    outcome: HurdleClearanceOutcome;
    flightDuration: number;
    peakY: number;
    endOffset: number;
  } | null = null;

  constructor(
    private readonly deck: QuestionDeck,
    private readonly config: HurdlesConfig,
    rng: () => number = Math.random
  ) {
    this.hurdles = buildHurdlePositions().map((z, index) => ({
      index,
      zMetres: z,
      knocked: false,
      fallAngleRad: 0,
      fallVelRad: 0,
      outcome: null,
    }));

    this.rivals = [
      { id: 'rival-gold', name: 'Pace Gold', lane: 2, targetTimeSec: 13.35, zMetres: 0, yMetres: 0, speedMs: 0 },
      { id: 'rival-silver', name: 'Pace Silver', lane: 3, targetTimeSec: 14.55, zMetres: 0, yMetres: 0, speedMs: 0 },
      { id: 'rival-bronze', name: 'Pace Bronze', lane: 5, targetTimeSec: 15.95, zMetres: 0, yMetres: 0, speedMs: 0 },
    ];

    this.pbSplitsSec = config.pbSplitsSec && config.pbSplitsSec.length === HURDLES_COUNT + 1
      ? [...config.pbSplitsSec]
      : [];
    this.setTriggerDelaySec = 0.95 + rng() * 0.45;
    this.adaptiveTiming = createAdaptiveQuestionTimingState();
  }

  public get displayedTimeSec(): number {
    const scale = HURDLES_DISPLAY_DISTANCE_METRES / HURDLES_TRACK_FINISH_METRES;
    return Math.max(0, this.raceClockSec * scale + this.penaltySec - this.dipBonusSec);
  }

  public get canDipNow(): boolean {
    return (
      this.phase === 'running' &&
      !this.dipTriggered &&
      this.nextHurdleIndex >= HURDLES_COUNT &&
      this.playerZ >= HURDLES_TRACK_FINISH_METRES - 4.5 &&
      this.playerZ < HURDLES_TRACK_FINISH_METRES
    );
  }

  public get canPulseCadence(): boolean {
    return this.phase === 'running' && this.playerZ > 2 && !this.canDipNow;
  }

  public get cadenceWindowActive(): boolean {
    return this.cadencePhase >= 0.62 || this.cadencePhase <= 0.28;
  }

  public handlePrimaryAction(): 'started' | 'false-start' | 'cadence-boost' | 'cadence-miss' | 'dipped' | 'ignored' {
    if (this.phase === 'countdown-ready') {
      this.falseStartFlashSec = 1.25;
      this.countdownElapsedSec = 0;
      return 'false-start';
    }
    if (this.phase === 'countdown-set') {
      if (this.countdownElapsedSec < this.setTriggerDelaySec) {
        this.falseStartFlashSec = 1.25;
        this.countdownElapsedSec = 0;
        return 'false-start';
      }
      const rxn = clamp(this.startGunElapsedSec, 0.08, 0.85);
      this.launchFromBlocks(rxn);
      return 'started';
    }
    if (this.canDipNow) {
      this.triggerFinishDip();
      return 'dipped';
    }
    if (this.canPulseCadence) {
      if (this.cadenceWindowActive) {
        this.cadenceBoostSec = 1.4;
        this.cadenceHits++;
        this.velocityMs = clamp(this.velocityMs + 0.34, 6.2, 10.75);
        return 'cadence-boost';
      }
      return 'cadence-miss';
    }
    return 'ignored';
  }

  private launchFromBlocks(reactionSec: number): void {
    this.blockReactionSec = reactionSec;
    this.startBonusMs = clamp((0.45 - reactionSec) * 1.15, 0, 0.45);
    this.velocityMs = 6.95 + this.startBonusMs;
    this.phase = 'running';
  }

  public triggerFinishDip(): void {
    if (!this.canDipNow) return;
    this.dipTriggered = true;
    const distLeft = HURDLES_TRACK_FINISH_METRES - this.playerZ;
    this.dipBonusSec = distLeft <= 2.2 ? 0.12 : 0.06;
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.falseStartFlashSec > 0) {
      this.falseStartFlashSec = Math.max(0, this.falseStartFlashSec - dt);
    }
    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) {
        this.verdictFlash = null;
      }
    }

    // Animate knocked hurdles falling cleanly even while racing continues.
    for (const h of this.hurdles) {
      if (h.knocked && h.fallAngleRad < Math.PI * 0.49) {
        h.fallVelRad += 18.0 * dt;
        h.fallAngleRad = Math.min(Math.PI * 0.49, h.fallAngleRad + h.fallVelRad * dt);
      }
    }

    if (this.phase === 'countdown-ready') {
      this.countdownElapsedSec += dt;
      if (this.countdownElapsedSec >= 0.95) {
        this.phase = 'countdown-set';
        this.countdownElapsedSec = 0;
        this.startGunElapsedSec = 0;
      }
      return;
    }

    if (this.phase === 'countdown-set') {
      this.countdownElapsedSec += dt;
      if (this.countdownElapsedSec >= this.setTriggerDelaySec) {
        this.startGunElapsedSec += dt;
        if (this.startGunElapsedSec >= 0.85) {
          this.launchFromBlocks(0.55);
        }
      }
      return;
    }

    if (this.phase === 'focus-reading' && this.activeQuestion) {
      this.activeQuestion.elapsedMs += dt * 1000;
      // Gentle cinematic micro-drift during protected reading window.
      this.playerZ = Math.min(
        this.hurdles[this.activeQuestion.hurdleIndex].zMetres - 2.35,
        this.playerZ + 0.12 * dt
      );
      if (this.activeQuestion.elapsedMs >= this.activeQuestion.readingMs) {
        this.phase = 'focus-answering';
      }
      return;
    }

    if (this.phase === 'focus-answering' && this.activeQuestion) {
      this.activeQuestion.elapsedMs += dt * 1000;
      const q = this.activeQuestion;
      const hurdleZ = this.hurdles[q.hurdleIndex].zMetres;

      if (!q.untimed) {
        const answerDuration = Math.max(1, q.answerWindowMs - q.readingMs);
        const fraction = clamp((q.elapsedMs - q.readingMs) / answerDuration, 0, 1);
        const startZ = q.focusEntryZ + 0.15;
        const limitZ = hurdleZ - 0.55;
        this.playerZ = Math.max(this.playerZ, startZ + (limitZ - startZ) * fraction);

        if (q.elapsedMs >= q.answerWindowMs) {
          this.resolveQuestion(null);
        }
      } else {
        this.playerZ = Math.min(hurdleZ - 2.0, this.playerZ + 0.08 * dt);
      }
      return;
    }

    if (this.phase === 'study-pause') {
      return;
    }

    // Active running or hurdle flight advances the official stopwatch and rivals.
    this.raceClockSec += dt;
    this.stepRivals(dt);
    this.stepGhost();

    if (this.phase === 'hurdle-clear' || this.phase === 'hurdle-crash') {
      this.hurdleFlightElapsed += dt;
      const u = clamp(this.hurdleFlightElapsed / Math.max(0.05, this.hurdleFlightDuration), 0, 1);
      this.playerZ =
        this.hurdleFlightStartZ + (this.hurdleFlightEndZ - this.hurdleFlightStartZ) * u;
      this.playerY = 4 * this.hurdleFlightPeakY * u * (1 - u);

      if (u >= 1) {
        this.playerY = 0;
        this.hurdleCurrentOutcome = null;
        this.phase = 'running';
      }
      return;
    }

    if (this.phase === 'running') {
      const targetSpeed = this.cadenceBoostSec > 0 ? 8.35 : 7.80;
      if (this.cadenceBoostSec > 0) {
        this.cadenceBoostSec = Math.max(0, this.cadenceBoostSec - dt);
      }
      // Smoothly converge velocity toward current stride target.
      const accel = this.velocityMs < targetSpeed ? 3.2 : 1.5;
      if (this.velocityMs < targetSpeed) {
        this.velocityMs = Math.min(targetSpeed, this.velocityMs + accel * dt);
      } else if (this.velocityMs > targetSpeed) {
        this.velocityMs = Math.max(targetSpeed, this.velocityMs - accel * dt);
      }

      this.cadencePhase = (this.cadencePhase + dt * 2.75) % 1;
      this.playerZ += this.velocityMs * dt;
      if (this.dipTriggered) {
        this.dipProgress = Math.min(1, this.dipProgress + dt * 5.0);
      }

      if (this.nextHurdleIndex < HURDLES_COUNT) {
        const nextHurdle = this.hurdles[this.nextHurdleIndex];
        if (nextHurdle.zMetres - this.playerZ <= HURDLE_TRIGGER_DISTANCE_M) {
          this.enterFocusForHurdle(this.nextHurdleIndex);
          return;
        }
      }

      if (this.playerZ >= HURDLES_TRACK_FINISH_METRES) {
        this.playerZ = HURDLES_TRACK_FINISH_METRES;
        this.phase = 'finished';
      }
    }
  }

  private enterFocusForHurdle(hurdleIndex: number): void {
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
      hurdleIndex,
      question: drawn.question,
      options: drawn.options,
      readingMs: baseReading,
      answerWindowMs: effectiveWindow,
      untimed: preset.untimed,
      elapsedMs: 0,
      focusEntryZ: this.playerZ,
    };
    this.phase = 'focus-reading';
  }

  public submitAnswer(optionId: string): { accepted: boolean; reason?: string } {
    if (this.phase === 'focus-reading') {
      return { accepted: false, reason: 'reading-period-protected' };
    }
    if (this.phase !== 'focus-answering' || !this.activeQuestion) {
      return { accepted: false, reason: 'no-active-question' };
    }
    const q = this.activeQuestion;
    const isValid = q.options.some((o) => o.id === optionId);
    if (!isValid) {
      return { accepted: false, reason: 'invalid-option' };
    }
    const record: PlayerAnswerRecord = {
      optionId,
      acceptedTimeMs: q.elapsedMs,
      isCorrect: optionId === q.question.correctOptionId,
      locked: true,
    };
    this.resolveQuestion(record);
    return { accepted: true };
  }

  private resolveQuestion(answer: PlayerAnswerRecord | null): void {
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

    const hurdle = this.hurdles[q.hurdleIndex];
    let outcome: HurdleClearanceOutcome;
    let flightDuration: number;
    let peakY: number;
    let endOffset: number;

    if (answer?.isCorrect && (q.untimed || speedScore >= 0.50)) {
      outcome = 'snap';
      flightDuration = 0.34;
      peakY = 1.08;
      endOffset = 2.05;
      this.velocityMs = clamp(this.velocityMs + 0.95, 8.20, 9.65);
      this.verdictFlash = {
        outcome,
        title: 'SNAP CLEARANCE · +12% SURGE',
        detail: review.explanation,
        isCorrect: true,
        remainingSec: 1.75,
      };
    } else if (answer?.isCorrect) {
      outcome = 'clear';
      flightDuration = 0.49;
      peakY = 1.32;
      endOffset = 1.95;
      this.velocityMs = clamp(this.velocityMs - 0.15, 7.65, 9.05);
      this.verdictFlash = {
        outcome,
        title: 'SAFE CLEARANCE',
        detail: review.explanation,
        isCorrect: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'hit';
      hurdle.knocked = true;
      hurdle.fallVelRad = 5.5;
      flightDuration = 0.56;
      peakY = 0.88;
      endOffset = 1.80;
      this.penaltySec += HURDLE_CRASH_PENALTY_SEC;
      this.velocityMs = clamp(this.velocityMs - 3.05, 4.75, 6.10);
      this.verdictFlash = {
        outcome,
        title: answer
          ? `HURDLE TOPPLED · +${HURDLE_CRASH_PENALTY_SEC.toFixed(2)}s PENALTY`
          : `TIME EXPIRED · +${HURDLE_CRASH_PENALTY_SEC.toFixed(2)}s PENALTY`,
        detail: review.answer.reason,
        isCorrect: false,
        remainingSec: 2.0,
      };
    }

    hurdle.outcome = outcome;
    this.splits.push({
      hurdleIndex: q.hurdleIndex,
      zMetres: hurdle.zMetres,
      splitTimeSec: this.displayedTimeSec,
      outcome,
      takeoffVelocityMs: this.velocityMs,
      peakHeightMetres: peakY,
      speedScore,
      review,
    });

    this.nextHurdleIndex++;
    this.activeQuestion = null;

    if (this.config.studyPauseInRaces) {
      this.phase = 'study-pause';
      this.pendingStartPhase = { outcome, flightDuration, peakY, endOffset };
    } else {
      this.beginHurdleFlight(hurdle.zMetres, outcome, flightDuration, peakY, endOffset);
    }
  }

  public continueStudyPause(): void {
    if (this.phase !== 'study-pause' || !this.pendingStartPhase) return;
    const p = this.pendingStartPhase;
    this.pendingStartPhase = null;
    const hurdleZ = this.hurdles[Math.max(0, this.nextHurdleIndex - 1)].zMetres;
    this.beginHurdleFlight(hurdleZ, p.outcome, p.flightDuration, p.peakY, p.endOffset);
  }

  private beginHurdleFlight(
    hurdleZ: number,
    outcome: HurdleClearanceOutcome,
    flightDuration: number,
    peakY: number,
    endOffset: number
  ): void {
    this.hurdleCurrentOutcome = outcome;
    this.hurdleFlightElapsed = 0;
    this.hurdleFlightDuration = flightDuration;
    this.hurdleFlightStartZ = this.playerZ;
    this.hurdleFlightEndZ = hurdleZ + endOffset;
    this.hurdleFlightPeakY = peakY;
    this.phase = outcome === 'hit' ? 'hurdle-crash' : 'hurdle-clear';
  }

  private stepRivals(dt: number): void {
    const scale = HURDLES_DISPLAY_DISTANCE_METRES / HURDLES_TRACK_FINISH_METRES;
    const displayedBaseClock = this.raceClockSec * scale;

    for (const r of this.rivals) {
      const avgSpeed = HURDLES_TRACK_FINISH_METRES / (r.targetTimeSec / scale);
      r.speedMs = avgSpeed;
      r.zMetres = clamp((displayedBaseClock / r.targetTimeSec) * HURDLES_TRACK_FINISH_METRES, 0, HURDLES_TRACK_FINISH_METRES);

      let jumpY = 0;
      for (const h of this.hurdles) {
        const dist = Math.abs(r.zMetres - h.zMetres);
        if (dist < 1.35) {
          const u = 1 - dist / 1.35;
          jumpY = Math.max(jumpY, 1.12 * Math.sin(u * Math.PI * 0.5));
        }
      }
      r.yMetres = jumpY;
      void dt;
    }
  }

  private stepGhost(): void {
    if (this.pbSplitsSec.length !== HURDLES_COUNT + 1) {
      this.ghostZ = 0;
      return;
    }
    const t = this.displayedTimeSec;
    const milestones = [...this.hurdles.map((h) => h.zMetres), HURDLES_TRACK_FINISH_METRES];
    let prevT = 0;
    let prevZ = 0;
    for (let i = 0; i < milestones.length; i++) {
      const nextT = this.pbSplitsSec[i];
      const nextZ = milestones[i];
      if (t <= nextT) {
        const span = Math.max(0.05, nextT - prevT);
        const frac = clamp((t - prevT) / span, 0, 1);
        this.ghostZ = prevZ + (nextZ - prevZ) * frac;
        return;
      }
      prevT = nextT;
      prevZ = nextZ;
    }
    this.ghostZ = HURDLES_TRACK_FINISH_METRES;
  }

  public getResultSummary(): HurdlesResultSummary {
    const spec = getEventById('hurdles-110m');
    const officialTimeSec = Number(this.displayedTimeSec.toFixed(2));
    const points = scoreHurdlesPoints(officialTimeSec);
    const medal = medalForPoints(points, spec.medalThresholds);
    const snappedCount = this.splits.filter((s) => s.outcome === 'snap').length;
    const clearedCount = this.splits.filter((s) => s.outcome === 'clear').length;
    const knockedCount = this.splits.filter((s) => s.outcome === 'hit').length;
    const avgVel =
      this.splits.length > 0
        ? this.splits.reduce((acc, s) => acc + s.takeoffVelocityMs, 0) / this.splits.length
        : 8.5;
    const velocityPreservedPct = Math.round(clamp((avgVel / 9.85) * 100, 45, 105));
    const pbSplitsSec = [...this.splits.map((s) => Number(s.splitTimeSec.toFixed(2))), officialTimeSec];

    return {
      rawClockSec: Number(this.raceClockSec.toFixed(2)),
      penaltySec: Number(this.penaltySec.toFixed(2)),
      dipBonusSec: Number(this.dipBonusSec.toFixed(2)),
      officialTimeSec,
      points,
      medal,
      snappedCount,
      clearedCount,
      knockedCount,
      velocityPreservedPct,
      blockReactionSec: this.blockReactionSec !== null ? Number(this.blockReactionSec.toFixed(2)) : null,
      splits: [...this.splits],
      reviews: [...this.reviews],
      pbSplitsSec,
      pbFinalTimeSec: officialTimeSec,
    };
  }
}
