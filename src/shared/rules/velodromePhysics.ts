import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreVelodromePoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type VelodromePhase =
  | 'cycling'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export interface VelodromeSplitRecord {
  readonly cornerIndex: number;
  readonly distanceMetres: number;
  readonly atpPcrPct: number;
  readonly glycolyticPct: number;
  readonly aerobicPct: number;
  readonly outcome: 'slingshot' | 'draft' | 'lactate-wall';
}

export const VELODROME_LAP_METRES = 250.0;
export const VELODROME_TOTAL_METRES = 750.0;
export const VELODROME_CHECKPOINTS = [150, 330, 510, 650] as const;

export class VelodromeSimulation {
  public phase: VelodromePhase = 'cycling';
  public raceClockSec = 0;
  public distanceMetres = 0;
  public speedMs = 15.8;
  /** Lateral banking lane: 0 = bottom sprinter's black line, 1 = high banking wind exposure */
  public laneOffset = 0.15;

  public aerobicPct = 82;
  public glycolyticPct = 78;
  public atpPcrPct = 65;
  public kickBurstSec = 0;
  public lactateWallSec = 0;
  public nextCheckpointIdx = 0;

  public readonly rivalDistances = [8, 4, 2];
  public readonly rivalSpeeds = [17.8, 16.4, 15.1];
  public readonly splits: VelodromeSplitRecord[] = [];
  public readonly focus: FocusQuestionController;
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;
  private focusEntryDist = 0;

  constructor(
    deck: QuestionDeck,
    private readonly config: {
      presetId: TimingPresetId;
      adaptiveTimingEnabled: boolean;
      studyPauseInRaces: boolean;
    }
  ) {
    this.focus = new FocusQuestionController(
      deck,
      config.presetId,
      config.adaptiveTimingEnabled,
      0.50
    );
  }

  public get currentLap(): number {
    return Math.min(3, Math.floor(this.distanceMetres / VELODROME_LAP_METRES) + 1);
  }

  public triggerKick(): boolean {
    if (this.phase !== 'cycling' || this.atpPcrPct < 15) return false;
    this.atpPcrPct = Math.max(0, this.atpPcrPct - 24);
    this.kickBurstSec = 1.65;
    return true;
  }

  public step(realDtSec: number, steerX = 0): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      else if (this.focus.active && !this.focus.active.untimed && this.phase === 'focus-answering') {
        const span = Math.max(1, this.focus.active.answerWindowMs - this.focus.active.readingMs);
        const frac = clamp((this.focus.active.elapsedMs - this.focus.active.readingMs) / span, 0, 1);
        this.distanceMetres = Math.max(this.distanceMetres, this.focusEntryDist + frac * 4.5);
      }
      return;
    }

    if (this.phase === 'study-pause') return;

    this.raceClockSec += dt;
    for (let i = 0; i < 3; i++) {
      this.rivalDistances[i] = Math.min(
        VELODROME_TOTAL_METRES,
        this.rivalDistances[i] + this.rivalSpeeds[i] * dt
      );
    }

    if (this.kickBurstSec > 0) this.kickBurstSec = Math.max(0, this.kickBurstSec - dt);
    if (this.lactateWallSec > 0) this.lactateWallSec = Math.max(0, this.lactateWallSec - dt);

    // Banking lane control + draft aerodynamics near the low black line
    const driftHigh = this.lactateWallSec > 0 ? 0.55 : 0;
    this.laneOffset = clamp(this.laneOffset + (steerX * 0.85 + driftHigh) * dt, 0.04, 0.95);
    const aeroBonus = (1 - this.laneOffset) * 1.45;
    const kickBonus = this.kickBurstSec > 0 ? 3.2 : 0;
    const lactatePenalty = this.lactateWallSec > 0 ? 2.4 : 0;

    const targetSpeed = clamp(15.3 + aeroBonus + kickBonus - lactatePenalty, 12.2, 20.6);
    this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 3.8);

    // Subtle energy system flux
    this.atpPcrPct = clamp(this.atpPcrPct + 2.2 * dt, 0, 100);
    this.glycolyticPct = clamp(this.glycolyticPct - 0.9 * dt, 25, 100);
    this.distanceMetres += this.speedMs * dt;

    if (this.nextCheckpointIdx < VELODROME_CHECKPOINTS.length) {
      if (this.distanceMetres >= VELODROME_CHECKPOINTS[this.nextCheckpointIdx]) {
        this.focusEntryDist = this.distanceMetres;
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
        return;
      }
    }

    if (this.distanceMetres >= VELODROME_TOTAL_METRES) {
      this.distanceMetres = VELODROME_TOTAL_METRES;
      this.phase = 'finished';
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
    const idx = this.nextCheckpointIdx;
    const dist = VELODROME_CHECKPOINTS[idx];
    let outcome: 'slingshot' | 'draft' | 'lactate-wall';

    if (res.isFast) {
      outcome = 'slingshot';
      this.atpPcrPct = clamp(this.atpPcrPct + 35, 0, 100);
      this.glycolyticPct = clamp(this.glycolyticPct + 18, 0, 100);
      this.kickBurstSec = 2.4;
      this.laneOffset = Math.max(0.08, this.laneOffset - 0.25);
      this.verdictFlash = {
        title: '42° BANKING SLINGSHOT · ATP-PCR CHARGED',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      outcome = 'draft';
      this.atpPcrPct = clamp(this.atpPcrPct + 15, 0, 100);
      this.verdictFlash = {
        title: 'AERODYNAMIC DRAFT HELD',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'lactate-wall';
      this.glycolyticPct = clamp(this.glycolyticPct - 28, 22, 100);
      this.lactateWallSec = 2.2;
      this.verdictFlash = {
        title: res.isTimeout ? 'TIME UP · DRIFTED HIGH' : 'LACTATE WALL · WIND DRAG',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.splits.push({
      cornerIndex: idx,
      distanceMetres: dist,
      atpPcrPct: Math.round(this.atpPcrPct),
      glycolyticPct: Math.round(this.glycolyticPct),
      aerobicPct: Math.round(this.aerobicPct),
      outcome,
    });

    this.nextCheckpointIdx++;
    this.phase = this.config.studyPauseInRaces ? 'study-pause' : 'cycling';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') this.phase = 'cycling';
  }

  public getSummary() {
    const officialTimeSec = Number(this.raceClockSec.toFixed(2));
    const aheadCount = this.rivalDistances.filter((d) => d < VELODROME_TOTAL_METRES).length;
    const placeBonus = aheadCount * 45;
    const spec = getEventById('velodrome-keirin');
    const points = scoreVelodromePoints(officialTimeSec, placeBonus);
    return {
      officialTimeSec,
      place: 4 - aheadCount,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      slingshots: this.splits.filter((s) => s.outcome === 'slingshot').length,
      splits: [...this.splits],
      reviews: [...this.focus.reviews],
    };
  }
}
