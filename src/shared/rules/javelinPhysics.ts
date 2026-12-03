import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreJavelinPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type JavelinPhase =
  | 'runway-sprint'
  | 'focus-reading'
  | 'focus-answering'
  | 'release-aim'
  | 'flight'
  | 'impact-hold'
  | 'throw-feedback'
  | 'finished';

export interface JavelinThrowRecord {
  readonly attemptNumber: number;
  readonly isFoul: boolean;
  readonly releaseVelocityMs: number;
  readonly releaseAngleDeg: number;
  readonly sweetMinDeg: number;
  readonly sweetMaxDeg: number;
  readonly inSweetSpot: boolean;
  readonly distanceMetres: number;
  readonly review: QuestionAnswerReview;
}

export const JAVELIN_TOTAL_THROWS = 3;
export const JAVELIN_START_Z = -20.0;
export const JAVELIN_CROSSOVER_Z = -6.5;
export const JAVELIN_FOUL_LINE_Z = 0.0;

export class JavelinSimulation {
  public phase: JavelinPhase = 'runway-sprint';
  public currentAttempt = 1;
  public runwayZ = JAVELIN_START_Z;
  public approachSpeedMs = 4.2;
  public cadenceCursor = 0;

  public currentAngleDeg = 22;
  public angleDir = 1;
  public releaseVelocityMs = 28.0;
  public windMs = 0.4;
  public sweetMinDeg = 32;
  public sweetMaxDeg = 40;
  public lastQualityLabel = 'RUNWAY SPRINT';

  public flightElapsedSec = 0;
  public flightDurationSec = 2.0;
  public impactHoldSec = 0;
  public javelinPos = { x: 0, y: 1.9, z: JAVELIN_START_Z };
  public javelinPitchRad = 0.5;
  public targetDistanceMetres = 0;
  public lastThrowFoul = false;
  public markerFlagsZ: number[] = [];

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
    this.runwayZ = JAVELIN_START_Z;
    this.approachSpeedMs = 4.4;
    this.currentAngleDeg = 20;
    this.angleDir = 1;
    this.lastThrowFoul = false;
    this.lastReview = null;
    this.javelinPos = { x: 0, y: 1.9, z: JAVELIN_START_Z };
    this.phase = 'runway-sprint';
  }

  public driveRunwayStep(): boolean {
    if (this.phase !== 'runway-sprint') return false;
    const inGreen = this.cadenceCursor >= 0.58;
    this.approachSpeedMs = clamp(this.approachSpeedMs + (inGreen ? 1.55 : 0.85), 4.0, 9.8);
    return true;
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished' || this.phase === 'throw-feedback') return;

    if (this.phase === 'runway-sprint') {
      this.cadenceCursor = (this.cadenceCursor + dt * 1.9) % 1;
      this.runwayZ += this.approachSpeedMs * dt;
      this.javelinPos = { x: 0.28, y: 1.88, z: this.runwayZ };
      if (this.runwayZ >= JAVELIN_CROSSOVER_Z) {
        this.runwayZ = JAVELIN_CROSSOVER_Z;
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
      }
      return;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'release-aim') {
      this.runwayZ += 2.2 * dt;
      this.currentAngleDeg += this.angleDir * 52 * dt;
      if (this.currentAngleDeg >= 58) {
        this.currentAngleDeg = 58;
        this.angleDir = -1;
      } else if (this.currentAngleDeg <= 16) {
        this.currentAngleDeg = 16;
        this.angleDir = 1;
      }
      this.javelinPos = { x: 0.25, y: 1.95, z: this.runwayZ };

      if (this.runwayZ >= JAVELIN_FOUL_LINE_Z) {
        this.triggerFoul();
      }
      return;
    }

    if (this.phase === 'flight') {
      this.flightElapsedSec += dt;
      const u = clamp(this.flightElapsedSec / this.flightDurationSec, 0, 1);
      const startZ = Math.min(-0.25, this.runwayZ);
      const z = startZ + u * this.targetDistanceMetres;
      const peakH =
        Math.tan((this.currentAngleDeg * Math.PI) / 180) * this.targetDistanceMetres * 0.25 + 1.9;
      const y = 1.95 * (1 - u) + Math.max(2.6, peakH) * 4 * u * (1 - u) + 0.14 * u;
      const nextU = clamp(u + 0.03, 0, 1);
      const nextPeakZ = startZ + nextU * this.targetDistanceMetres;
      const nextY = 1.95 * (1 - nextU) + Math.max(2.6, peakH) * 4 * nextU * (1 - nextU) + 0.14 * nextU;
      this.javelinPitchRad = Math.atan2(nextY - y, Math.max(0.01, nextPeakZ - z));
      this.javelinPos = { x: 0, y, z };

      if (u >= 1) {
        this.recordCompletedThrow(false);
        this.markerFlagsZ.push(this.targetDistanceMetres);
        this.impactHoldSec = 0.85;
        this.phase = 'impact-hold';
      }
      return;
    }

    if (this.phase === 'impact-hold') {
      this.impactHoldSec -= dt;
      if (this.impactHoldSec <= 0) {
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
    const speedBonus = clamp((this.approachSpeedMs - 4.4) / 5.4, 0, 1) * 3.0;
    if (res.isFast) {
      this.releaseVelocityMs = 27.6 + speedBonus;
      this.windMs = 0.6;
      this.sweetMinDeg = 32;
      this.sweetMaxDeg = 40;
      this.lastQualityLabel = 'OPTIMAL CROSSOVER · WIDE 32°–40° ARC';
    } else if (res.isCorrect) {
      this.releaseVelocityMs = 25.4 + speedBonus * 0.85;
      this.windMs = 0.0;
      this.sweetMinDeg = 34;
      this.sweetMaxDeg = 38;
      this.lastQualityLabel = 'STEADY APPROACH · 34°–38° ARC';
    } else {
      this.releaseVelocityMs = 22.8 + speedBonus * 0.6;
      this.windMs = -2.4;
      this.sweetMinDeg = 35.5;
      this.sweetMaxDeg = 37.0;
      this.lastQualityLabel = 'HEADWIND DRAG · NARROW RELEASE';
    }
    this.phase = 'release-aim';
  }

  public releaseJavelin(): boolean {
    if (this.phase !== 'release-aim') return false;
    const rad = (this.currentAngleDeg * Math.PI) / 180;
    const vEff = this.releaseVelocityMs + this.windMs * 0.55;
    const inSweet =
      this.currentAngleDeg >= this.sweetMinDeg && this.currentAngleDeg <= this.sweetMaxDeg;
    const aeroBonus = inSweet ? 1.07 : Math.max(0.76, 1 - Math.abs(this.currentAngleDeg - 36) * 0.012);
    const g = 9.81;
    const rawRange = ((vEff * vEff * Math.sin(2 * rad)) / g) * aeroBonus;
    this.targetDistanceMetres = Number(clamp(rawRange, 28, 94.2).toFixed(2));
    this.flightElapsedSec = 0;
    this.flightDurationSec = clamp(this.targetDistanceMetres / 36, 1.35, 2.4);
    this.lastThrowFoul = false;
    this.phase = 'flight';
    return true;
  }

  private triggerFoul(): void {
    this.targetDistanceMetres = 0;
    this.lastThrowFoul = true;
    this.recordCompletedThrow(true);
    this.impactHoldSec = 0.85;
    this.phase = 'impact-hold';
  }

  private recordCompletedThrow(isFoul: boolean): void {
    const inSweet =
      !isFoul &&
      this.currentAngleDeg >= this.sweetMinDeg &&
      this.currentAngleDeg <= this.sweetMaxDeg;
    const rec: JavelinThrowRecord = {
      attemptNumber: this.currentAttempt,
      isFoul,
      releaseVelocityMs: Number(this.releaseVelocityMs.toFixed(1)),
      releaseAngleDeg: Number(this.currentAngleDeg.toFixed(1)),
      sweetMinDeg: this.sweetMinDeg,
      sweetMaxDeg: this.sweetMaxDeg,
      inSweetSpot: inSweet,
      distanceMetres: isFoul ? 0 : this.targetDistanceMetres,
      review: this.lastReview!,
    };
    this.throws.push(rec);
    this.lastThrowRecord = rec;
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
