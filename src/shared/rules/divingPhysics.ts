import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreDivingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type DivingPhase =
  | 'focus-reading'
  | 'focus-answering'
  | 'flight-rip'
  | 'splash-result'
  | 'dive-feedback'
  | 'finished';

export type ArousalState = 'flow' | 'focused' | 'hyper-aroused';

export interface DiveAttemptRecord {
  readonly diveNumber: number;
  readonly degreeOfDifficulty: number;
  readonly arousalState: ArousalState;
  readonly heartRateBpm: number;
  readonly entryErrorDeg: number;
  readonly executionScore: number;
  readonly divePoints: number;
  readonly review: QuestionAnswerReview;
}

export const DIVE_DIFFICULTIES = [2.6, 3.2, 3.8] as const;

export class DivingSimulation {
  public phase: DivingPhase = 'focus-reading';
  public currentDive = 1;
  public arousalState: ArousalState = 'focused';
  public heartRateBpm = 128;
  public spinDegPerSec = 360;
  public ripZoneHalfDeg = 18;

  public diverY = 10.0;
  public rotationDeg = 0;
  public flightElapsedSec = 0;
  public flightDurationSec = 2.35;
  public entryLocked = false;
  public splashTimerSec = 0;
  public lastExecutionScore = 0;

  public readonly dives: DiveAttemptRecord[] = [];
  public readonly focus: FocusQuestionController;
  public lastDiveRecord: DiveAttemptRecord | null = null;
  private lastReview: QuestionAnswerReview | null = null;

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

  public get currentAngleWrapped(): number {
    const mod = ((this.rotationDeg % 360) + 360) % 360;
    return mod > 180 ? mod - 360 : mod;
  }

  private startDive(num: number): void {
    this.currentDive = num;
    this.diverY = 10.0;
    this.rotationDeg = 0;
    this.entryLocked = false;
    this.focus.openNextPrompt();
    this.phase = 'focus-reading';
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'dive-feedback') return;

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'flight-rip') {
      this.flightElapsedSec += dt;
      const u = clamp(this.flightElapsedSec / this.flightDurationSec, 0, 1);
      // Realistic vertical fall from 10 m platform with dramatic slow-motion entry opening
      this.diverY = Math.max(0, 10.0 * (1 - u * u));
      if (!this.entryLocked) {
        const entrySlowdown = u > 0.68 ? 0.58 : 1.0;
        this.rotationDeg += this.spinDegPerSec * entrySlowdown * dt;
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
    if (res.isFast) {
      this.arousalState = 'flow';
      this.heartRateBpm = 112;
      this.spinDegPerSec = 250;
      this.ripZoneHalfDeg = 30;
    } else if (res.isCorrect) {
      this.arousalState = 'focused';
      this.heartRateBpm = 132;
      this.spinDegPerSec = 340;
      this.ripZoneHalfDeg = 20;
    } else {
      this.arousalState = 'hyper-aroused';
      this.heartRateBpm = 178;
      this.spinDegPerSec = 590;
      this.ripZoneHalfDeg = 9;
    }
    this.flightElapsedSec = 0;
    this.flightDurationSec = this.arousalState === 'flow' ? 2.55 : this.arousalState === 'focused' ? 2.25 : 1.95;
    // Start rotation offset so player crosses 0° cleanly around ~1.6–2.0s
    this.rotationDeg = 140;
    this.entryLocked = false;
    this.phase = 'flight-rip';
  }

  public openOutForEntry(): boolean {
    if (this.phase !== 'flight-rip' || this.entryLocked) return false;
    this.entryLocked = true;
    return true;
  }

  private finishWaterEntry(): void {
    const err = Math.abs(this.currentAngleWrapped);
    let exec = 4.0;
    if (err <= this.ripZoneHalfDeg) {
      exec = 9.0 + (1 - err / Math.max(1, this.ripZoneHalfDeg)) * 1.0;
    } else {
      exec = clamp(8.5 - (err - this.ripZoneHalfDeg) * 0.055, 3.0, 8.5);
    }
    exec = Number((Math.round(exec * 2) / 2).toFixed(1));
    const dd = DIVE_DIFFICULTIES[this.currentDive - 1];
    const divePoints = Number((exec * 3 * dd).toFixed(1));
    this.lastExecutionScore = exec;

    const rec: DiveAttemptRecord = {
      diveNumber: this.currentDive,
      degreeOfDifficulty: dd,
      arousalState: this.arousalState,
      heartRateBpm: this.heartRateBpm,
      entryErrorDeg: Math.round(err),
      executionScore: exec,
      divePoints,
      review: this.lastReview!,
    };
    this.dives.push(rec);
    this.lastDiveRecord = rec;
    this.splashTimerSec = 1.05;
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
