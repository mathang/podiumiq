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

export class WeightliftingSimulation {
  public phase: WeightliftingPhase = 'choose-load';
  public currentAttempt = 1;
  public selectedKg = 135;
  public balancePos = 0; // -1..+1 overhead bar balance
  public balanceTimerSec = 5.0;
  public lockZoneHalf = 0.28;
  public oscFreqHz = 0.9;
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

  public step(realDtSec: number): void {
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

    if (this.phase === 'jerk-balance') {
      this.oscClockSec += dt;
      this.balanceTimerSec = Math.max(0, this.balanceTimerSec - dt);
      const loadFactor = this.selectedKg >= 195 ? 1.18 : this.selectedKg >= 165 ? 1.0 : 0.85;
      this.balancePos = Math.sin(this.oscClockSec * Math.PI * 2 * this.oscFreqHz * loadFactor);
      this.barHeightMetres = 2.08;
      this.barTiltRad = this.balancePos * 0.16;

      if (this.balanceTimerSec <= 0) {
        this.lockOutLift();
      }
      return;
    }

    if (this.phase === 'lift-outcome') {
      this.outcomeTimerSec -= dt;
      if (this.lastLiftValid) {
        this.barHeightMetres = 2.15;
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
      this.lockZoneHalf = Math.max(0.18, 0.36 - weightPenalty);
      this.oscFreqHz = 0.68;
      this.stabilityLabel = 'LOCKED CORE · WIDE LOCK ZONE';
    } else if (res.isCorrect) {
      this.lockZoneHalf = Math.max(0.14, 0.25 - weightPenalty);
      this.oscFreqHz = 1.02;
      this.stabilityLabel = 'STEADY OVERHEAD SPLIT';
    } else {
      this.lockZoneHalf = 0.11;
      this.oscFreqHz = 1.82;
      this.stabilityLabel = 'UNSTABLE JERK · NARROW ZONE';
    }

    this.oscClockSec = 0.22;
    this.balanceTimerSec = 5.0;
    this.barHeightMetres = 2.08;
    this.phase = 'jerk-balance';
  }

  public lockOutLift(): LiftAttemptRecord | null {
    if (this.phase !== 'jerk-balance' || !this.lastReview) return null;
    const err = Math.abs(this.balancePos);
    const valid = err <= this.lockZoneHalf;
    this.lastLiftValid = valid;
    const reflectionCue = valid
      ? 'Three White Lights! Balanced line of gravity kept the barbell centred over the midfoot.'
      : 'Red Lights — reflect on your catch balance and core timing before adjusting bar weight.';

    const rec: LiftAttemptRecord = {
      attemptNumber: this.currentAttempt,
      kg: this.selectedKg,
      valid,
      balanceError: Number(err.toFixed(2)),
      lockZoneHalf: this.lockZoneHalf,
      reflectionCue,
      review: this.lastReview,
    };
    this.attempts.push(rec);
    this.lastAttemptRecord = rec;
    this.outcomeTimerSec = 1.15;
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
