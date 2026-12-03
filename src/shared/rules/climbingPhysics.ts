import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreClimbingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type ClimbingPhase =
  | 'climbing'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export interface ClimbingCruxRecord {
  readonly cruxIndex: number;
  readonly heightMetres: number;
  readonly forearmPumpPct: number;
  readonly outcome: 'dyno' | 'steady' | 'slip';
}

export const CLIMB_CRUX_HEIGHTS = [3.0, 6.0, 9.0, 12.0, 14.0] as const;
export const CLIMB_TOP_METRES = 15.0;

export class ClimbingSimulation {
  public phase: ClimbingPhase = 'climbing';
  public climbClockSec = 0;
  public heightMetres = 0.6;
  public forearmPumpPct = 18;
  public dynoCount = 0;
  public slipCount = 0;
  public chalkFlashSec = 0;
  public nextCruxIdx = 0;

  public readonly cruxRecords: ClimbingCruxRecord[] = [];
  public readonly focus: FocusQuestionController;
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;
  private cruxTriggered = new Set<number>();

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

  public pullUp(): void {
    if (this.phase !== 'climbing') return;
    const gain = this.forearmPumpPct >= 82 ? 0.35 : 0.72;
    this.heightMetres = clamp(this.heightMetres + gain, 0, CLIMB_TOP_METRES);
    this.forearmPumpPct = clamp(this.forearmPumpPct + 5.5, 0, 100);
  }

  public shakeChalk(): void {
    if (this.phase !== 'climbing') return;
    this.forearmPumpPct = clamp(this.forearmPumpPct - 18, 5, 100);
    this.chalkFlashSec = 0.75;
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.chalkFlashSec > 0) this.chalkFlashSec = Math.max(0, this.chalkFlashSec - dt);
    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'study-pause') return;

    this.climbClockSec += dt;
    // Steady overhang progression + forearm pump accumulation
    const pumpFactor = this.forearmPumpPct >= 80 ? 0.55 : 1.0;
    this.heightMetres = clamp(this.heightMetres + 0.62 * pumpFactor * dt, 0, CLIMB_TOP_METRES);
    this.forearmPumpPct = clamp(this.forearmPumpPct + 2.8 * dt, 0, 100);

    if (this.nextCruxIdx < CLIMB_CRUX_HEIGHTS.length) {
      const targetH = CLIMB_CRUX_HEIGHTS[this.nextCruxIdx];
      if (!this.cruxTriggered.has(this.nextCruxIdx) && this.heightMetres >= targetH) {
        this.cruxTriggered.add(this.nextCruxIdx);
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
        return;
      }
    }

    if (this.heightMetres >= CLIMB_TOP_METRES) {
      this.heightMetres = CLIMB_TOP_METRES;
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
    const idx = this.nextCruxIdx;
    let outcome: 'dyno' | 'steady' | 'slip';

    if (res.isFast) {
      outcome = 'dyno';
      this.dynoCount++;
      this.chalkFlashSec = 1.0;
      this.forearmPumpPct = clamp(this.forearmPumpPct - 35, 8, 100);
      this.heightMetres = clamp(this.heightMetres + 1.85, 0, CLIMB_TOP_METRES);
      this.verdictFlash = {
        title: 'CHALK RECOVERY + 2-HOLD DYNO SKIP!',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      outcome = 'steady';
      this.forearmPumpPct = clamp(this.forearmPumpPct - 12, 10, 100);
      this.heightMetres = clamp(this.heightMetres + 0.75, 0, CLIMB_TOP_METRES);
      this.verdictFlash = {
        title: 'CONTROLLED CRUX MOVE',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'slip';
      this.slipCount++;
      this.forearmPumpPct = clamp(this.forearmPumpPct + 34, 10, 100);
      this.heightMetres = Math.max(0.5, this.heightMetres - 0.85);
      this.verdictFlash = {
        title: res.isTimeout ? 'PUMPED OUT · SLIPPED HOLD' : 'FOREARM PUMP SPIKE · SLIP!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 1.9,
      };
    }

    this.cruxRecords.push({
      cruxIndex: idx,
      heightMetres: Number(this.heightMetres.toFixed(2)),
      forearmPumpPct: Math.round(this.forearmPumpPct),
      outcome,
    });
    this.nextCruxIdx++;
    this.phase =
      this.heightMetres >= CLIMB_TOP_METRES
        ? 'finished'
        : this.config.studyPauseInRaces
          ? 'study-pause'
          : 'climbing';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') {
      this.phase = this.heightMetres >= CLIMB_TOP_METRES ? 'finished' : 'climbing';
    }
  }

  public getSummary() {
    const officialTimeSec = Number(this.climbClockSec.toFixed(2));
    const spec = getEventById('sport-climbing');
    const points = scoreClimbingPoints(this.heightMetres, officialTimeSec);
    return {
      heightMetres: Number(this.heightMetres.toFixed(1)),
      officialTimeSec,
      dynoCount: this.dynoCount,
      slipCount: this.slipCount,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      cruxRecords: [...this.cruxRecords],
      reviews: [...this.focus.reviews],
    };
  }
}
