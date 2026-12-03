import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreJavelinPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type JavelinPhase =
  | 'focus-reading'
  | 'focus-answering'
  | 'runway-aim'
  | 'flight'
  | 'throw-feedback'
  | 'finished';

export interface JavelinThrowRecord {
  readonly attemptNumber: number;
  readonly releaseVelocityMs: number;
  readonly releaseAngleDeg: number;
  readonly sweetMinDeg: number;
  readonly sweetMaxDeg: number;
  readonly inSweetSpot: boolean;
  readonly distanceMetres: number;
  readonly review: QuestionAnswerReview;
}

export const JAVELIN_TOTAL_THROWS = 3;
export const JAVELIN_RUNWAY_LENGTH = 14.0;

export class JavelinSimulation {
  public phase: JavelinPhase = 'focus-reading';
  public currentAttempt = 1;
  public runwayZ = 0;
  public currentAngleDeg = 22;
  public angleDir = 1;
  public releaseVelocityMs = 28.0;
  public sweetMinDeg = 33;
  public sweetMaxDeg = 39;
  public lastQualityLabel = 'FOCUS CHECK';

  public flightElapsedSec = 0;
  public flightDurationSec = 2.0;
  public javelinPos = { x: 0, y: 1.85, z: 14 };
  public javelinPitchRad = 0.6;
  public targetDistanceMetres = 0;

  public readonly throws: JavelinThrowRecord[] = [];
  public readonly focus: FocusQuestionController;
  public lastThrowRecord: JavelinThrowRecord | null = null;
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
    this.startAttempt(1);
  }

  public get bestDistanceMetres(): number {
    return this.throws.reduce((best, t) => Math.max(best, t.distanceMetres), 0);
  }

  private startAttempt(num: number): void {
    this.currentAttempt = num;
    this.runwayZ = 0;
    this.currentAngleDeg = 20;
    this.angleDir = 1;
    this.javelinPos = { x: 0, y: 1.85, z: 0 };
    this.focus.openNextPrompt();
    this.phase = 'focus-reading';
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'throw-feedback') return;

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'runway-aim') {
      this.runwayZ += 4.3 * dt;
      this.currentAngleDeg += this.angleDir * 44 * dt;
      if (this.currentAngleDeg >= 58) {
        this.currentAngleDeg = 58;
        this.angleDir = -1;
      } else if (this.currentAngleDeg <= 16) {
        this.currentAngleDeg = 16;
        this.angleDir = 1;
      }
      this.javelinPos = { x: 0, y: 1.85, z: this.runwayZ };
      if (this.runwayZ >= JAVELIN_RUNWAY_LENGTH) {
        // Auto-release slightly late with minor velocity drop at the foul arc
        this.releaseJavelin(true);
      }
      return;
    }

    if (this.phase === 'flight') {
      this.flightElapsedSec += dt;
      const u = clamp(this.flightElapsedSec / Math.max(0.2, this.flightDurationSec), 0, 1);
      const startZ = JAVELIN_RUNWAY_LENGTH;
      const endZ = startZ + this.targetDistanceMetres;
      const maxH = clamp(this.targetDistanceMetres * 0.24, 6, 22);
      const z = startZ + (endZ - startZ) * u;
      const y = 1.9 * (1 - u) + 4 * maxH * u * (1 - u);
      this.javelinPos = { x: 0, y: Math.max(0.15, y), z };
      this.javelinPitchRad = 0.62 * (1 - 2 * u);

      if (u >= 1) {
        this.lastThrowRecord = {
          attemptNumber: this.currentAttempt,
          releaseVelocityMs: Number(this.releaseVelocityMs.toFixed(1)),
          releaseAngleDeg: Number(this.currentAngleDeg.toFixed(1)),
          sweetMinDeg: this.sweetMinDeg,
          sweetMaxDeg: this.sweetMaxDeg,
          inSweetSpot:
            this.currentAngleDeg >= this.sweetMinDeg && this.currentAngleDeg <= this.sweetMaxDeg,
          distanceMetres: this.targetDistanceMetres,
          review: this.lastReview!,
        };
        this.throws.push(this.lastThrowRecord);
        this.phase = 'throw-feedback';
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
      this.releaseVelocityMs = 30.2;
      this.sweetMinDeg = 32;
      this.sweetMaxDeg = 40;
      this.lastQualityLabel = 'OPTIMAL RUNWAY · WIDE 32°–40° ARC';
    } else if (res.isCorrect) {
      this.releaseVelocityMs = 27.6;
      this.sweetMinDeg = 34;
      this.sweetMaxDeg = 38;
      this.lastQualityLabel = 'STEADY RUNWAY · 34°–38° ARC';
    } else {
      this.releaseVelocityMs = 24.1;
      this.sweetMinDeg = 35.5;
      this.sweetMaxDeg = 36.8;
      this.lastQualityLabel = 'RUSHED APPROACH · NARROW ARC';
    }
    this.phase = 'runway-aim';
  }

  public releaseJavelin(lateAuto = false): boolean {
    if (this.phase !== 'runway-aim') return false;
    const rad = (this.currentAngleDeg * Math.PI) / 180;
    const vEff = lateAuto ? this.releaseVelocityMs * 0.90 : this.releaseVelocityMs;
    const inSweet =
      this.currentAngleDeg >= this.sweetMinDeg && this.currentAngleDeg <= this.sweetMaxDeg;
    const aeroBonus = inSweet ? 1.07 : Math.max(0.76, 1 - Math.abs(this.currentAngleDeg - 36) * 0.012);
    const g = 9.81;
    const rawRange = ((vEff * vEff * Math.sin(2 * rad)) / g) * aeroBonus;
    this.targetDistanceMetres = Number(clamp(rawRange, 28, 93.5).toFixed(2));
    this.flightElapsedSec = 0;
    this.flightDurationSec = clamp(this.targetDistanceMetres / 36, 1.35, 2.45);
    this.phase = 'flight';
    return true;
  }

  public continueAfterThrow(): void {
    if (this.phase !== 'throw-feedback') return;
    if (this.currentAttempt >= JAVELIN_TOTAL_THROWS) {
      this.phase = 'finished';
      return;
    }
    this.startAttempt(this.currentAttempt + 1);
  }

  public getSummary() {
    const best = Number(this.bestDistanceMetres.toFixed(2));
    const spec = getEventById('javelin-throw');
    const points = scoreJavelinPoints(best);
    return {
      bestDistanceMetres: best,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      throws: [...this.throws],
      reviews: [...this.focus.reviews],
    };
  }
}
