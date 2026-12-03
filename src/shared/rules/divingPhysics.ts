import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreDivingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type DivingPhase =
  | 'focus-reading'
  | 'focus-answering'
  | 'takeoff-spring'
  | 'flight-spin'
  | 'splash-result'
  | 'dive-feedback'
  | 'finished';

export type ArousalState = 'flow' | 'focused' | 'hyper-aroused';

export interface DiveAttemptRecord {
  readonly diveNumber: number;
  readonly degreeOfDifficulty: number;
  readonly targetSomersaults: number;
  readonly completedSomersaults: number;
  readonly arousalState: ArousalState;
  readonly heartRateBpm: number;
  readonly takeoffSpringQuality: number;
  readonly entryErrorDeg: number;
  readonly judgeScores: readonly number[];
  readonly executionScore: number;
  readonly divePoints: number;
  readonly review: QuestionAnswerReview;
}

export const DIVE_DIFFICULTIES = [2.6, 3.2, 3.8] as const;
export const TARGET_SOMERSAULTS = [1.5, 2.5, 3.5] as const;

export class DivingSimulation {
  public phase: DivingPhase = 'focus-reading';
  public currentDive = 1;
  public arousalState: ArousalState = 'focused';
  public heartRateBpm = 128;
  public spinDegPerSec = 360;
  public ripZoneHalfDeg = 22;

  public takeoffMeterPos = 0.5;
  public takeoffElapsedSec = 0;
  public takeoffQuality = 0.85;

  public diverX = -0.35;
  public diverY = 10.0;
  public rotationDeg = 0;
  public isTucked = false;
  public hasHeldTuck = false;
  public holdElapsedSec = 0;
  public flightElapsedSec = 0;
  public flightDurationSec = 2.45;
  public entryLocked = false;
  public splashTimerSec = 0;
  public lastExecutionScore = 0;
  public lastJudgeScores: readonly number[] = [8.5, 8.5, 8.5, 8.5, 8.5];

  public readonly dives: DiveAttemptRecord[] = [];
  public readonly focus: FocusQuestionController;
  public lastDiveRecord: DiveAttemptRecord | null = null;
  private lastReview: QuestionAnswerReview | null = null;
  private prevTuckHeld = false;

  constructor(
    deck: QuestionDeck,
    config: { presetId: TimingPresetId; adaptiveTimingEnabled: boolean }
  ) {
    this.focus = new FocusQuestionController(
      deck,
      config.presetId,
      config.adaptiveTimingEnabled,
      0.52
    );
    this.startDive(1);
  }

  public get totalDivePoints(): number {
    return Number(this.dives.reduce((acc, d) => acc + d.divePoints, 0).toFixed(1));
  }

  public get targetSomersaults(): number {
    return TARGET_SOMERSAULTS[this.currentDive - 1];
  }

  public get completedSomersaults(): number {
    return Number((this.rotationDeg / 360).toFixed(2));
  }

  /**
   * Shortest angular error (deg) from head-first vertical entry (180° mod 360°).
   * Standing upright = 0°, 1.5/2.5/3.5 forward somersaults = 180° mod 360° -> 0° entry error.
   */
  public get currentAngleWrapped(): number {
    const mod = (((this.rotationDeg - 180) % 360) + 360) % 360;
    return mod > 180 ? mod - 360 : mod;
  }

  private startDive(num: number): void {
    this.currentDive = num;
    this.diverX = -0.35;
    this.diverY = 10.0;
    this.rotationDeg = 0;
    this.isTucked = false;
    this.hasHeldTuck = false;
    this.holdElapsedSec = 0;
    this.prevTuckHeld = false;
    this.entryLocked = false;
    this.takeoffElapsedSec = 0;
    this.takeoffMeterPos = 0.2;
    this.focus.openNextPrompt();
    this.phase = 'focus-reading';
  }

  public triggerTakeoff(): boolean {
    if (this.phase !== 'takeoff-spring') return false;
    const distFromCentre = Math.abs(this.takeoffMeterPos - 0.5) * 2;
    this.takeoffQuality = clamp(1 - distFromCentre * 0.55, 0.55, 1.0);
    this.flightDurationSec =
      (this.arousalState === 'flow' ? 2.65 : this.arousalState === 'focused' ? 2.38 : 2.08) *
      (0.92 + this.takeoffQuality * 0.14);
    this.flightElapsedSec = 0;
    this.rotationDeg = 18;
    this.isTucked = true;
    this.hasHeldTuck = false;
    this.holdElapsedSec = 0;
    this.prevTuckHeld = false;
    this.entryLocked = false;
    this.phase = 'flight-spin';
    return true;
  }

  public step(realDtSec: number, tuckHeld = false): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'dive-feedback') return;

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'takeoff-spring') {
      this.takeoffElapsedSec += dt;
      this.takeoffMeterPos = 0.5 + 0.46 * Math.sin(this.takeoffElapsedSec * 5.2);
      if (this.takeoffElapsedSec >= 1.6) {
        this.takeoffMeterPos = 0.5;
        this.triggerTakeoff();
      }
      return;
    }

    if (this.phase === 'flight-spin') {
      this.flightElapsedSec += dt;
      const u = clamp(this.flightElapsedSec / this.flightDurationSec, 0, 1);
      // Realistic upward spring + parabolic drop off 10m platform to water surface
      this.diverX = -0.35 + u * 2.25;
      this.diverY = Math.max(0, 10.0 + 3.8 * u - 13.8 * u * u);

      if (tuckHeld) {
        this.hasHeldTuck = true;
        this.holdElapsedSec += dt;
      } else if (
        this.prevTuckHeld &&
        this.holdElapsedSec >= 0.18 &&
        !this.entryLocked &&
        Math.abs(this.currentAngleWrapped) <= this.ripZoneHalfDeg
      ) {
        // Releasing Space inside the vertical Rip window locks a clean 10-point Rip entry
        this.entryLocked = true;
      }
      this.prevTuckHeld = tuckHeld;

      if (!this.entryLocked) {
        this.isTucked = tuckHeld || (!this.hasHeldTuck && u < 0.72);
        const tuckMult = tuckHeld ? 1.18 : this.isTucked ? 0.96 : 0.48;
        const arousalJitter =
          this.arousalState === 'hyper-aroused'
            ? 1.18 + Math.sin(this.flightElapsedSec * 14) * 0.18
            : this.arousalState === 'focused'
              ? 1.04
              : 1.0;
        this.rotationDeg += this.spinDegPerSec * tuckMult * arousalJitter * dt;
      } else {
        this.isTucked = false;
      }

      if (u >= 1) {
        this.finishWaterEntry();
      }
      return;
    }

    if (this.phase === 'splash-result') {
      this.splashTimerSec -= dt;
      if (this.splashTimerSec <= 0) {
        this.phase = 'dive-feedback';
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
    const targetDeg = this.targetSomersaults * 360;
    if (res.isFast) {
      this.arousalState = 'flow';
      this.heartRateBpm = 112;
      this.spinDegPerSec = targetDeg / 1.95;
      this.ripZoneHalfDeg = 28;
    } else if (res.isCorrect) {
      this.arousalState = 'focused';
      this.heartRateBpm = 134;
      this.spinDegPerSec = (targetDeg / 1.8) * 1.06;
      this.ripZoneHalfDeg = 20;
    } else {
      this.arousalState = 'hyper-aroused';
      this.heartRateBpm = 182;
      this.spinDegPerSec = (targetDeg / 1.45) * 1.18;
      this.ripZoneHalfDeg = 10;
    }
    this.takeoffElapsedSec = 0;
    this.phase = 'takeoff-spring';
  }

  public openOutForEntry(): boolean {
    if (this.phase !== 'flight-spin' || this.entryLocked) return false;
    if (this.completedSomersaults < this.targetSomersaults - 0.4) return false;
    this.entryLocked = true;
    this.isTucked = false;
    return true;
  }

  private finishWaterEntry(): void {
    const err = Math.abs(this.currentAngleWrapped);
    const somersaultDiff = Math.abs(this.completedSomersaults - this.targetSomersaults);

    let entryScore = 4.0;
    if (err <= this.ripZoneHalfDeg) {
      entryScore = 9.0 + (1 - err / Math.max(1, this.ripZoneHalfDeg)) * 1.0;
    } else {
      entryScore = clamp(8.6 - (err - this.ripZoneHalfDeg) * 0.055, 3.0, 8.6);
    }

    // Small penalty if markedly under-rotated on somersaults (< target - 0.35)
    const underPenalty = somersaultDiff > 0.35 ? clamp((somersaultDiff - 0.35) * 1.8, 0, 2.2) : 0;
    const baseExec = clamp(entryScore - underPenalty + (this.takeoffQuality - 0.7) * 0.4, 2.5, 10.0);

    const offsets = [-0.5, 0, 0, 0, 0.5];
    const judges = offsets.map((off, idx) => {
      const n = baseExec + (idx % 2 === 0 ? off * 0.5 : 0);
      return Number(clamp(Math.round(n * 2) / 2, 2.0, 10.0).toFixed(1));
    });
    const sorted = [...judges].sort((a, b) => a - b);
    const trimmedMean = (sorted[1] + sorted[2] + sorted[3]) / 3;
    const exec = Number((Math.round(trimmedMean * 2) / 2).toFixed(1));

    const dd = DIVE_DIFFICULTIES[this.currentDive - 1];
    const divePoints = Number((trimmedMean * 3 * dd).toFixed(1));
    this.lastExecutionScore = exec;
    this.lastJudgeScores = judges;

    const rec: DiveAttemptRecord = {
      diveNumber: this.currentDive,
      degreeOfDifficulty: dd,
      targetSomersaults: this.targetSomersaults,
      completedSomersaults: this.completedSomersaults,
      arousalState: this.arousalState,
      heartRateBpm: this.heartRateBpm,
      takeoffSpringQuality: Number(this.takeoffQuality.toFixed(2)),
      entryErrorDeg: Math.round(err),
      judgeScores: judges,
      executionScore: exec,
      divePoints,
      review: this.lastReview!,
    };
    this.dives.push(rec);
    this.lastDiveRecord = rec;
    this.splashTimerSec = 1.25;
    this.phase = 'splash-result';
  }

  public continueAfterDive(): void {
    if (this.phase !== 'dive-feedback') return;
    if (this.currentDive >= DIVE_DIFFICULTIES.length) {
      this.phase = 'finished';
      return;
    }
    this.startDive(this.currentDive + 1);
  }

  public getSummary() {
    const totalDivePoints = this.totalDivePoints;
    const spec = getEventById('platform-diving');
    const points = scoreDivingPoints(totalDivePoints);
    return {
      totalDivePoints,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      dives: [...this.dives],
      reviews: [...this.focus.reviews],
    };
  }
}
