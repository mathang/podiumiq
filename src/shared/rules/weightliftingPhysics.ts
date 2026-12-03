import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreWeightliftingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type WeightliftingPhase =
  | 'choose-load'
  | 'focus-reading'
  | 'focus-answering'
  | 'clean-pull'
  | 'jerk-balance'
  | 'lift-outcome'
  | 'attempt-feedback'
  | 'finished';

export const BAR_LOAD_OPTIONS = [
  { id: '135', kg: 135, label: '135 kg', sub: 'Safe Opener' },
  { id: '165', kg: 165, label: '165 kg', sub: 'Gold Contender' },
  { id: '195', kg: 195, label: '195 kg', sub: 'Record Attempt' },
] as const;

export interface LiftAttemptRecord {
  readonly attemptNumber: number;
  readonly kg: number;
  readonly valid: boolean;
  readonly balanceError: number;
  readonly lockZoneHalf: number;
  readonly reflectionCue: string;
  readonly review: QuestionAnswerReview;
}

export const WEIGHTLIFTING_TOTAL_ATTEMPTS = 3;
export const HOLD_TARGET_SEC = 1.6;

export class WeightliftingSimulation {
  public phase: WeightliftingPhase = 'choose-load';
  public currentAttempt = 1;
  public selectedKg = 135;

  public cleanElapsedSec = 0;
  public cleanMeterPos = 0.5;
  public cleanQuality = 0.85;

  public balancePos = 0; // -1..+1 overhead bar CoM offset
  public balanceVel = 0;
  public balanceTimerSec = 5.5;
  public holdSteadySec = 0;
  public lockZoneHalf = 0.3;
  public oscFreqHz = 0.85;
  public oscClockSec = 0;
  public stabilityLabel = 'SELECT LOAD';

  public outcomeTimerSec = 0;
  public lastLiftValid = false;
  public barHeightMetres = 0.22;
  public barTiltRad = 0;

  public readonly attempts: LiftAttemptRecord[] = [];
  public readonly focus: FocusQuestionController;
  public lastAttemptRecord: LiftAttemptRecord | null = null;
  private lastReview: QuestionAnswerReview | null = null;

  constructor(
    deck: QuestionDeck,
    config: { presetId: TimingPresetId; adaptiveTimingEnabled: boolean }
  ) {
    this.focus = new FocusQuestionController(
      deck,
      config.presetId,
      config.adaptiveTimingEnabled,
      0.50
    );
  }

  public get bestValidKg(): number {
    return this.attempts.reduce((best, a) => (a.valid ? Math.max(best, a.kg) : best), 0);
  }

  public chooseLoad(kg: number): boolean {
    if (this.phase !== 'choose-load') return false;
    this.selectedKg = clamp(kg, 100, 210);
    this.focus.openNextPrompt();
    this.phase = 'focus-reading';
    return true;
  }

  public triggerCleanPull(): boolean {
    if (this.phase !== 'clean-pull') return false;
    const dist = Math.abs(this.cleanMeterPos - 0.5) * 2;
    this.cleanQuality = clamp(1 - dist * 0.65, 0.45, 1.0);
    this.lockZoneHalf = clamp(this.lockZoneHalf + (this.cleanQuality - 0.65) * 0.08, 0.11, 0.42);
    this.holdSteadySec = 0;
    this.balanceTimerSec = 5.5;
    this.barHeightMetres = 2.12;
    this.phase = 'jerk-balance';
    return true;
  }

  public step(realDtSec: number, steerX = 0): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'attempt-feedback' || this.phase === 'choose-load') {
      return;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'clean-pull') {
      this.cleanElapsedSec += dt;
      this.cleanMeterPos = 0.5 + 0.45 * Math.sin(this.cleanElapsedSec * 5.2);
      const liftFrac = clamp(this.cleanElapsedSec / 1.6, 0, 1);
      this.barHeightMetres = 0.24 + liftFrac * 1.15;
      if (this.cleanElapsedSec >= 1.6) {
        this.cleanMeterPos = 0.5;
        this.triggerCleanPull();
      }
      return;
    }

    if (this.phase === 'jerk-balance') {
      this.oscClockSec += dt;
      this.balanceTimerSec = Math.max(0, this.balanceTimerSec - dt);
      const loadFactor = this.selectedKg >= 195 ? 1.24 : this.selectedKg >= 165 ? 1.02 : 0.84;

      // Active overhead CoM balance: external perturbation sway countered smoothly by A/D steerX
      const swayAcc =
        Math.sin(this.oscClockSec * Math.PI * 2 * this.oscFreqHz * loadFactor) *
        (0.58 + (1 - this.cleanQuality) * 0.45) *
        loadFactor;
      const steerAcc = clamp(steerX, -1, 1) * 1.85;
      const restoringSpring = -this.balancePos * 0.65;
      this.balanceVel = (this.balanceVel + (swayAcc + steerAcc + restoringSpring) * dt) * Math.exp(-2.8 * dt);
      this.balancePos = clamp(this.balancePos + this.balanceVel * dt, -1, 1);

      if (Math.abs(this.balancePos) <= this.lockZoneHalf) {
        this.holdSteadySec = Math.min(HOLD_TARGET_SEC, this.holdSteadySec + dt);
      } else {
        this.holdSteadySec = Math.max(0, this.holdSteadySec - dt * 0.45);
      }

      this.barHeightMetres = 2.12;
      this.barTiltRad = this.balancePos * 0.19;

      if (this.holdSteadySec >= HOLD_TARGET_SEC || this.balanceTimerSec <= 0) {
        this.lockOutLift();
      }
      return;
    }

    if (this.phase === 'lift-outcome') {
      this.outcomeTimerSec -= dt;
      if (this.lastLiftValid) {
        this.barHeightMetres = 2.18;
        this.barTiltRad *= Math.exp(-8 * dt);
      } else {
        this.barHeightMetres = Math.max(0.24, this.barHeightMetres - 3.6 * dt);
        this.barTiltRad = clamp(this.barTiltRad + 0.5 * dt, -0.4, 0.4);
      }
      if (this.outcomeTimerSec <= 0) {
        this.phase = 'attempt-feedback';
      }
    }
  }

  public submitAnswer(optionId: string): { accepted: boolean; reason?: string } {
    const out = this.focus.submit(optionId);
    if (out.accepted && out.result) {
      this.applyFocusResolution(out.result);
    }
    return { accepted: out.accepted, reason: out.reason };
  }

  private applyFocusResolution(res: FocusResolutionResult): void {
    this.lastReview = res.review;
    const weightPenalty = this.selectedKg >= 195 ? 0.05 : this.selectedKg >= 165 ? 0.02 : 0;

    if (res.isFast) {
      this.lockZoneHalf = Math.max(0.22, 0.38 - weightPenalty);
      this.oscFreqHz = 0.65;
      this.stabilityLabel = 'LOCKED CORE · WIDE BALANCE ZONE';
    } else if (res.isCorrect) {
      this.lockZoneHalf = Math.max(0.16, 0.27 - weightPenalty);
      this.oscFreqHz = 0.95;
      this.stabilityLabel = 'STEADY OVERHEAD SPLIT';
    } else {
      this.lockZoneHalf = 0.12;
      this.oscFreqHz = 1.68;
      this.stabilityLabel = 'UNSTABLE JERK · COUNTER WITH A/D!';
    }

    this.cleanElapsedSec = 0;
    this.cleanMeterPos = 0.22;
    this.oscClockSec = 0.12;
    this.balancePos = res.isCorrect ? 0.08 : 0.24;
    this.balanceVel = 0;
    this.holdSteadySec = 0;
    this.balanceTimerSec = 5.5;
    this.barHeightMetres = 0.42;
    this.phase = 'clean-pull';
  }

  public lockOutLift(): LiftAttemptRecord | null {
    if (this.phase !== 'jerk-balance' || !this.lastReview) return null;
    const err = Math.abs(this.balancePos);
    const valid = err <= this.lockZoneHalf || this.holdSteadySec >= HOLD_TARGET_SEC;
    this.lastLiftValid = valid;
    const reflectionCue = valid
      ? 'Three White Lights! Centred line of gravity kept the barbell locked over the midfoot.'
      : 'Red Lights — reflect on bar path speed and active A/D balance recovery before picking load.';

    const rec: LiftAttemptRecord = {
      attemptNumber: this.currentAttempt,
      kg: this.selectedKg,
      valid,
      balanceError: Number(err.toFixed(2)),
      lockZoneHalf: Number(this.lockZoneHalf.toFixed(2)),
      reflectionCue,
      review: this.lastReview,
    };
    this.attempts.push(rec);
    this.lastAttemptRecord = rec;
    this.outcomeTimerSec = 1.25;
    this.phase = 'lift-outcome';
    return rec;
  }

  public continueAfterAttempt(): void {
    if (this.phase !== 'attempt-feedback') return;
    if (this.currentAttempt >= WEIGHTLIFTING_TOTAL_ATTEMPTS) {
      this.phase = 'finished';
      return;
    }
    this.currentAttempt++;
    this.barHeightMetres = 0.22;
    this.barTiltRad = 0;
    this.phase = 'choose-load';
  }

  public getSummary() {
    const validLifts = this.attempts.filter((a) => a.valid).length;
    const bestKg = this.bestValidKg;
    const spec = getEventById('weightlifting');
    const points = scoreWeightliftingPoints(bestKg, validLifts);
    return {
      bestKg,
      validLifts,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      attempts: [...this.attempts],
      reviews: [...this.focus.reviews],
    };
  }
}
