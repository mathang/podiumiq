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
  readonly bloodLactateMmol: number;
  readonly outcome: 'slingshot' | 'draft' | 'lactate-wall';
}

export const VELODROME_LAP_METRES = 250.0;
export const VELODROME_TOTAL_METRES = 750.0;
export const VELODROME_CHECKPOINTS = [150, 330, 510, 650] as const;
export const DERNY_PULLOFF_METRES = 500.0;

export class VelodromeSimulation {
  public phase: VelodromePhase = 'cycling';
  public raceClockSec = 0;
  public distanceMetres = 0;
  public speedMs = 18.2;
  /** Lateral banking lane: 0 = bottom black measurement line, 1 = 42° high timber rail */
  public laneOffset = 0.22;
  public steerLean = 0;

  public aerobicPct = 88;
  public glycolyticPct = 82;
  public atpPcrPct = 72;
  public bloodLactateMmol = 2.4;

  public potentialCharge = 0;
  public isDrafting = false;
  public diveBoostSec = 0;
  public kickBurstSec = 0;
  public lactateWallSec = 0;
  public nextCheckpointIdx = 0;

  public dernyDistanceMetres = 14;
  public dernyActive = true;
  public readonly rivalDistances = [10, 6, 3];
  public readonly rivalLanes = [0.18, 0.34, 0.52];
  public readonly rivalSpeeds = [20.4, 19.3, 18.0];
  public readonly splits: VelodromeSplitRecord[] = [];
  public readonly focus: FocusQuestionController;
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;
  private focusEntryDist = 0;
  private prevLane = 0.22;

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
    this.bloodLactateMmol = clamp(this.bloodLactateMmol + 1.1, 1.5, 18.0);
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

    // Derny pace motorbike leads pack on Lap 1-2 then peels off onto blue apron at 500m
    if (this.dernyActive) {
      this.dernyDistanceMetres += 19.6 * dt;
      if (this.dernyDistanceMetres >= DERNY_PULLOFF_METRES) {
        this.dernyActive = false;
      }
    }

    for (let i = 0; i < 3; i++) {
      const lapKick = this.rivalDistances[i] > 500 ? 2.1 : 0;
      this.rivalDistances[i] = Math.min(
        VELODROME_TOTAL_METRES,
        this.rivalDistances[i] + (this.rivalSpeeds[i] + lapKick) * dt
      );
    }

    if (this.kickBurstSec > 0) this.kickBurstSec = Math.max(0, this.kickBurstSec - dt);
    if (this.diveBoostSec > 0) this.diveBoostSec = Math.max(0, this.diveBoostSec - dt);
    if (this.lactateWallSec > 0) this.lactateWallSec = Math.max(0, this.lactateWallSec - dt);

    // Banking lane control + gravity slingshot dive
    this.prevLane = this.laneOffset;
    const driftHigh = this.lactateWallSec > 0 ? 0.45 : 0;
    this.laneOffset = clamp(this.laneOffset + (steerX * 0.95 + driftHigh) * dt, 0.04, 0.95);
    this.steerLean = clamp(steerX * 0.25, -0.3, 0.3);

    if (this.laneOffset > 0.5) {
      this.potentialCharge = clamp(this.potentialCharge + 0.55 * dt, 0, 1);
    } else if (this.laneOffset < 0.28 && this.prevLane >= 0.28 && this.potentialCharge >= 0.42) {
      this.diveBoostSec = 1.45;
      this.potentialCharge = 0;
    }

    // Slipstream draft check behind Derny or rivals
    let draftingNow = false;
    if (this.dernyActive) {
      const gap = this.dernyDistanceMetres - this.distanceMetres;
      if (gap >= 1.2 && gap <= 9.5 && Math.abs(0.15 - this.laneOffset) <= 0.24) {
        draftingNow = true;
      }
    }
    for (let i = 0; i < 3 && !draftingNow; i++) {
      const gap = this.rivalDistances[i] - this.distanceMetres;
      if (gap >= 1.2 && gap <= 9.5 && Math.abs(this.rivalLanes[i] - this.laneOffset) <= 0.24) {
        draftingNow = true;
      }
    }
    this.isDrafting = draftingNow;

    const aeroBonus = (1 - this.laneOffset) * 1.65;
    const draftBonus = this.isDrafting ? 1.55 : 0;
    const diveBonus = this.diveBoostSec > 0 ? 3.5 : 0;
    const kickBonus = this.kickBurstSec > 0 ? 3.8 : 0;
    const lactatePenalty = this.lactateWallSec > 0 ? 2.6 : 0;

    const targetSpeed = clamp(17.8 + aeroBonus + draftBonus + diveBonus + kickBonus - lactatePenalty, 14.2, 25.8);
    this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 4.0);

    // Three-energy-system telemetry update
    this.atpPcrPct = clamp(this.atpPcrPct + (this.isDrafting ? 4.8 : 2.6) * dt, 0, 100);
    this.glycolyticPct = clamp(this.glycolyticPct + (this.isDrafting ? 1.8 : -1.1) * dt, 25, 100);
    this.aerobicPct = clamp(this.aerobicPct + (this.isDrafting ? 1.5 : -0.45) * dt, 40, 100);
    this.bloodLactateMmol = clamp(this.bloodLactateMmol - (this.isDrafting ? 0.35 : 0.12) * dt, 1.5, 18.0);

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
    let outcome: 'slingshot' | 'draft' | 'lactate-wall';
    if (res.isFast) {
      outcome = 'slingshot';
      this.atpPcrPct = clamp(this.atpPcrPct + 32, 0, 100);
      this.glycolyticPct = clamp(this.glycolyticPct + 16, 0, 100);
      this.bloodLactateMmol = clamp(this.bloodLactateMmol - 3.0, 1.5, 18.0);
      this.diveBoostSec = 1.65;
      this.speedMs = Math.max(this.speedMs, 22.8);
      this.verdictFlash = {
        title: 'LACTATE CLEARED · BANKING SLINGSHOT!',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.9,
      };
    } else if (res.isCorrect) {
      outcome = 'draft';
      this.aerobicPct = clamp(this.aerobicPct + 10, 0, 100);
      this.bloodLactateMmol = clamp(this.bloodLactateMmol - 1.2, 1.5, 18.0);
      this.verdictFlash = {
        title: 'AERODYNAMIC POCKET LOCKED',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.7,
      };
    } else {
      outcome = 'lactate-wall';
      this.glycolyticPct = clamp(this.glycolyticPct - 20, 15, 100);
      this.bloodLactateMmol = clamp(this.bloodLactateMmol + 4.5, 1.5, 18.0);
      this.lactateWallSec = 2.0;
      this.speedMs = Math.min(this.speedMs, 15.2);
      this.verdictFlash = {
        title: 'GLYCOLYTIC LACTATE WALL · DRIFT HIGH!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.splits.push({
      cornerIndex: this.nextCheckpointIdx + 1,
      distanceMetres: Math.round(this.distanceMetres),
      atpPcrPct: Math.round(this.atpPcrPct),
      glycolyticPct: Math.round(this.glycolyticPct),
      aerobicPct: Math.round(this.aerobicPct),
      bloodLactateMmol: Number(this.bloodLactateMmol.toFixed(1)),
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
