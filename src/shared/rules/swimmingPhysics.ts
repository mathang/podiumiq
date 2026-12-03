import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreSwimmingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type SwimmingPhase =
  | 'dive-start'
  | 'swimming'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export interface SwimmingSplitRecord {
  readonly splitIndex: number;
  readonly distanceMetres: number;
  readonly splitTimeSec: number;
  readonly o2Pct: number;
  readonly outcome: 'rocket' | 'clean' | 'hypoxic';
}

export const SWIM_CHECKPOINTS = [46, 96, 146, 178] as const;
export const SWIM_TOTAL_DISTANCE = 200.0;
export const SWIM_PACE_TARGET_SEC = 106.0;

export class SwimmingSimulation {
  public phase: SwimmingPhase = 'dive-start';
  public diveWaitSec = 0;
  public raceClockSec = 0;
  public distanceMetres = 0;
  public speedMs = 1.82;
  public o2Pct = 92;
  public strokePhase = 0;
  public strokeBoostSec = 0;
  public turnBurstSec = 0;
  public nextCheckpointIdx = 0;

  public readonly paceLineDistanceMetres = () =>
    clamp((this.raceClockSec / SWIM_PACE_TARGET_SEC) * SWIM_TOTAL_DISTANCE, 0, SWIM_TOTAL_DISTANCE);

  public readonly rivalDistances = [0, 0, 0];
  public readonly rivalTargetTimes = [104.5, 114.0, 126.0];
  public readonly splits: SwimmingSplitRecord[] = [];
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

  /** Maps [0..200m] onto physical 50m Olympic pool Z in [0..50m] across 4 laps. */
  public poolZForDistance(d: number): { z: number; dir: 1 | -1; lap: number } {
    const clamped = clamp(d, 0, SWIM_TOTAL_DISTANCE);
    const lap = Math.min(3, Math.floor(clamped / 50));
    const rem = clamped - lap * 50;
    return lap % 2 === 0 ? { z: rem, dir: 1, lap: lap + 1 } : { z: 50 - rem, dir: -1, lap: lap + 1 };
  }

  public triggerDiveStart(): boolean {
    if (this.phase !== 'dive-start') return false;
    this.phase = 'swimming';
    this.turnBurstSec = 2.0;
    this.speedMs = 2.35;
    return true;
  }

  public pulseStroke(): boolean {
    if (this.phase === 'dive-start') {
      return this.triggerDiveStart();
    }
    if (this.phase !== 'swimming') return false;
    if (this.strokePhase >= 0.55 || this.strokePhase <= 0.30) {
      this.strokeBoostSec = 1.25;
      return true;
    }
    return false;
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'dive-start') {
      this.diveWaitSec += dt;
      if (this.diveWaitSec >= 2.2) {
        this.phase = 'swimming';
      }
      return;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      else if (this.focus.active && !this.focus.active.untimed && this.phase === 'focus-answering') {
        const span = Math.max(1, this.focus.active.answerWindowMs - this.focus.active.readingMs);
        const frac = clamp((this.focus.active.elapsedMs - this.focus.active.readingMs) / span, 0, 1);
        this.distanceMetres = Math.max(this.distanceMetres, this.focusEntryDist + frac * 1.8);
      }
      return;
    }

    if (this.phase === 'study-pause') return;

    this.raceClockSec += dt;
    for (let i = 0; i < 3; i++) {
      this.rivalDistances[i] = clamp(
        (this.raceClockSec / this.rivalTargetTimes[i]) * SWIM_TOTAL_DISTANCE,
        0,
        SWIM_TOTAL_DISTANCE
      );
    }

    if (this.strokeBoostSec > 0) this.strokeBoostSec = Math.max(0, this.strokeBoostSec - dt);
    if (this.turnBurstSec > 0) this.turnBurstSec = Math.max(0, this.turnBurstSec - dt);

    // O2 naturally depletes slowly across each 50m lap unless replenished at turns
    this.o2Pct = clamp(this.o2Pct - 0.85 * dt, 24, 100);
    const o2Factor = 0.72 + (this.o2Pct / 100) * 0.36;
    const targetSpeed =
      (1.74 * o2Factor) +
      (this.strokeBoostSec > 0 ? 0.14 : 0) +
      (this.turnBurstSec > 0 ? 0.48 : 0);
    this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 3.5);
    this.strokePhase = (this.strokePhase + dt * 1.9) % 1;
    this.distanceMetres += this.speedMs * dt;

    if (this.nextCheckpointIdx < SWIM_CHECKPOINTS.length) {
      if (this.distanceMetres >= SWIM_CHECKPOINTS[this.nextCheckpointIdx]) {
        this.focusEntryDist = this.distanceMetres;
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
        return;
      }
    }

    if (this.distanceMetres >= SWIM_TOTAL_DISTANCE) {
      this.distanceMetres = SWIM_TOTAL_DISTANCE;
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
    const dist = SWIM_CHECKPOINTS[idx];
    let outcome: 'rocket' | 'clean' | 'hypoxic';

    if (res.isFast) {
      outcome = 'rocket';
      this.o2Pct = 100;
      this.turnBurstSec = 3.2;
      this.verdictFlash = {
        title: 'STREAMLINED ROCKET PUSH · O₂ 100%',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      outcome = 'clean';
      this.o2Pct = clamp(this.o2Pct + 22, 65, 92);
      this.turnBurstSec = 1.2;
      this.verdictFlash = {
        title: 'CLEAN TURN · O₂ STEADY',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'hypoxic';
      this.o2Pct = clamp(this.o2Pct - 36, 26, 56);
      this.turnBurstSec = 0;
      this.verdictFlash = {
        title: res.isTimeout ? 'MISSED TURN BREATH · HYPOXIC DRAG' : 'OXYGEN DEBT · STROKE DRAG',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.splits.push({
      splitIndex: idx,
      distanceMetres: dist,
      splitTimeSec: Number(this.raceClockSec.toFixed(2)),
      o2Pct: Math.round(this.o2Pct),
      outcome,
    });

    this.nextCheckpointIdx++;
    this.phase = this.config.studyPauseInRaces ? 'study-pause' : 'swimming';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') this.phase = 'swimming';
  }

  public getSummary() {
    const officialTimeSec = Number(this.raceClockSec.toFixed(2));
    const spec = getEventById('swimming-200m');
    const points = scoreSwimmingPoints(officialTimeSec);
    return {
      officialTimeSec,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      avgO2Pct:
        this.splits.length > 0
          ? Math.round(this.splits.reduce((a, s) => a + s.o2Pct, 0) / this.splits.length)
          : Math.round(this.o2Pct),
      rocketTurns: this.splits.filter((s) => s.outcome === 'rocket').length,
      splits: [...this.splits],
      reviews: [...this.focus.reviews],
    };
  }
}
