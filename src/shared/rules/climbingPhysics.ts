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

export type HoldLane = 'LEFT' | 'UP' | 'RIGHT';

export interface ClimbHoldNode {
  readonly index: number;
  readonly heightM: number;
  readonly lane: HoldLane;
  readonly holdX: number;
  readonly isCrux: boolean;
}

export interface ClimbingCruxRecord {
  readonly cruxIndex: number;
  readonly heightMetres: number;
  readonly forearmPumpPct: number;
  readonly outcome: 'dyno' | 'steady' | 'slip';
}

export const CLIMB_CRUX_HEIGHTS = [3.0, 6.0, 9.0, 12.0, 14.0] as const;
export const CLIMB_TOP_METRES = 15.0;

const ROUTE_PATTERN: readonly HoldLane[] = ['LEFT', 'UP', 'RIGHT', 'UP', 'LEFT', 'RIGHT'];

export class ClimbingSimulation {
  public phase: ClimbingPhase = 'climbing';
  public climbClockSec = 0;
  public heightMetres = 0.8;
  public lateralX = 0;
  public forearmPumpPct = 18;
  public dynoCount = 0;
  public slipCount = 0;
  public clipsCompleted = 0;
  public chalkFlashSec = 0;
  public slipDropTimerSec = 0;
  public nextCruxIdx = 0;
  public nextHoldIdx = 0;
  public moveAnimCount = 0;

  public readonly holds: ClimbHoldNode[];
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
    this.holds = Array.from({ length: 18 }, (_, i) => {
      const h = Number((1.4 + (i * (CLIMB_TOP_METRES - 1.4)) / 17).toFixed(2));
      const lane = ROUTE_PATTERN[i % ROUTE_PATTERN.length];
      const holdX = lane === 'LEFT' ? -1.05 : lane === 'RIGHT' ? 1.05 : 0;
      const isCrux = CLIMB_CRUX_HEIGHTS.some((ch) => Math.abs(ch - h) < 0.55);
      return { index: i, heightM: h, lane, holdX, isCrux };
    });
  }

  public get nextHold(): ClimbHoldNode | null {
    return this.holds[this.nextHoldIdx] ?? null;
  }

  public selectHoldDirection(dir: HoldLane): boolean {
    if (this.phase !== 'climbing' || this.slipDropTimerSec > 0) return false;
    const target = this.nextHold;
    if (!target) return false;

    if (dir === target.lane) {
      const fatigueScale = this.forearmPumpPct >= 82 ? 0.72 : 1.0;
      this.heightMetres = clamp(
        Math.max(this.heightMetres + 0.35, target.heightM * fatigueScale + this.heightMetres * (1 - fatigueScale)),
        0.6,
        CLIMB_TOP_METRES
      );
      this.lateralX = target.holdX;
      this.nextHoldIdx = Math.min(this.holds.length - 1, this.nextHoldIdx + 1);
      this.forearmPumpPct = clamp(this.forearmPumpPct + 5.2, 5, 100);
      this.moveAnimCount++;
      this.checkCruxOrTop();
      return true;
    }

    // Wrong hold direction slightly slips fingers and adds pump
    this.forearmPumpPct = clamp(this.forearmPumpPct + 10, 5, 100);
    this.verdictFlash = {
      title: `WRONG REACH — AIM ${target.lane}!`,
      detail: `Follow the glowing gold ${target.lane} hold to save forearm strength.`,
      isGood: false,
      remainingSec: 1.0,
    };
    return false;
  }

  public pullUp(): void {
    if (this.phase !== 'climbing') return;
    const target = this.nextHold;
    if (target) {
      this.selectHoldDirection(target.lane);
      return;
    }
    const gain = this.forearmPumpPct >= 82 ? 0.38 : 0.75;
    this.heightMetres = clamp(this.heightMetres + gain, 0, CLIMB_TOP_METRES);
    this.forearmPumpPct = clamp(this.forearmPumpPct + 5.0, 0, 100);
    this.checkCruxOrTop();
  }

  public shakeChalk(): void {
    if (this.phase !== 'climbing') return;
    this.forearmPumpPct = clamp(this.forearmPumpPct - 24, 5, 100);
    this.chalkFlashSec = 0.85;
  }

  private checkCruxOrTop(): void {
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

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.chalkFlashSec > 0) this.chalkFlashSec = Math.max(0, this.chalkFlashSec - dt);
    if (this.slipDropTimerSec > 0) this.slipDropTimerSec = Math.max(0, this.slipDropTimerSec - dt);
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
    // Gentle micro-creep upward on holds while pump gradually rises
    const creepRate = this.forearmPumpPct >= 82 ? 0.08 : 0.18;
    this.heightMetres = clamp(this.heightMetres + creepRate * dt, 0.5, CLIMB_TOP_METRES);
    this.forearmPumpPct = clamp(this.forearmPumpPct + 2.4 * dt, 5, 100);

    // Sync hold cursor with height if passive creep passed it
    while (this.nextHoldIdx < this.holds.length - 1 && this.heightMetres > this.holds[this.nextHoldIdx].heightM + 0.15) {
      this.nextHoldIdx++;
      this.lateralX = this.holds[this.nextHoldIdx].holdX * 0.5;
    }

    this.checkCruxOrTop();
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
      this.clipsCompleted++;
      this.forearmPumpPct = clamp(this.forearmPumpPct - 20, 5, 100);
      this.heightMetres = clamp(this.heightMetres + 1.45, 0.5, CLIMB_TOP_METRES);
      this.verdictFlash = {
        title: 'CLIPPED + 2-HOLD DYNO LEAP!',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.8,
      };
    } else if (res.isCorrect) {
      outcome = 'steady';
      this.clipsCompleted++;
      this.forearmPumpPct = clamp(this.forearmPumpPct - 8, 5, 100);
      this.heightMetres = clamp(this.heightMetres + 0.55, 0.5, CLIMB_TOP_METRES);
      this.verdictFlash = {
        title: 'QUICKDRAW CLIPPED · STEADY CLIMB',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.7,
      };
    } else {
      outcome = 'slip';
      this.slipCount++;
      this.slipDropTimerSec = 0.65;
      this.forearmPumpPct = clamp(this.forearmPumpPct + 22, 5, 100);
      this.heightMetres = clamp(this.heightMetres - 0.9, 0.6, CLIMB_TOP_METRES);
      this.verdictFlash = {
        title: 'GRIP SLIP — CAUGHT ON BELAY ROPE!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.cruxRecords.push({
      cruxIndex: idx + 1,
      heightMetres: Number(this.heightMetres.toFixed(1)),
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
      clipsCompleted: this.clipsCompleted,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      cruxRecords: [...this.cruxRecords],
      reviews: [...this.focus.reviews],
    };
  }
}
