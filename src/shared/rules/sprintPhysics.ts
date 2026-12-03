import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreSprintPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type SprintPhase =
  | 'countdown-ready'
  | 'countdown-set'
  | 'running'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export type SprintGateOutcome = 'surge' | 'clean' | 'tieup';

export interface SprintGateSplit {
  readonly gateIndex: number;
  readonly zMetres: number;
  readonly splitSec: number;
  readonly outcome: SprintGateOutcome;
  readonly velocityMs: number;
}

export interface SprintRival {
  readonly id: string;
  readonly lane: number;
  readonly targetTimeSec: number;
  zMetres: number;
  speedMs: number;
}

export const SPRINT_GATE_POSITIONS = [18, 42, 68, 88] as const;
export const SPRINT_FINISH_METRES = 100.0;

export class SprintSimulation {
  public phase: SprintPhase = 'countdown-ready';
  public raceClockSec = 0;
  public dipBonusSec = 0;
  public dipTriggered = false;
  public dipProgress = 0;
  public countdownElapsedSec = 0;
  public setTriggerDelaySec = 1.05;
  public startGunElapsedSec = 0;
  public falseStartFlashSec = 0;
  public blockReactionSec: number | null = null;

  public playerZ = 0;
  public velocityMs = 0;
  public cadencePhase = 0;
  public cadenceBoostSec = 0;
  public nextGateIndex = 0;

  public readonly focus: FocusQuestionController;
  public readonly splits: SprintGateSplit[] = [];
  public readonly rivals: SprintRival[];
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;

  private focusEntryZ = 0;

  constructor(
    deck: QuestionDeck,
    private readonly config: {
      presetId: TimingPresetId;
      adaptiveTimingEnabled: boolean;
      studyPauseInRaces: boolean;
    },
    rng: () => number = Math.random
  ) {
    this.focus = new FocusQuestionController(
      deck,
      config.presetId,
      config.adaptiveTimingEnabled,
      0.50
    );
    this.setTriggerDelaySec = 0.85 + rng() * 0.45;
    this.rivals = [
      { id: 'rival-gold', lane: 2, targetTimeSec: 10.25, zMetres: 0, speedMs: 0 },
      { id: 'rival-silver', lane: 3, targetTimeSec: 11.10, zMetres: 0, speedMs: 0 },
      { id: 'rival-bronze', lane: 5, targetTimeSec: 12.15, zMetres: 0, speedMs: 0 },
    ];
  }

  public get displayedTimeSec(): number {
    return Math.max(0, this.raceClockSec - this.dipBonusSec);
  }

  public get canDipNow(): boolean {
    return (
      this.phase === 'running' &&
      !this.dipTriggered &&
      this.nextGateIndex >= SPRINT_GATE_POSITIONS.length &&
      this.playerZ >= SPRINT_FINISH_METRES - 5.0
    );
  }

  public handlePrimaryAction(): 'started' | 'false-start' | 'cadence-boost' | 'dipped' | 'ignored' {
    if (this.phase === 'countdown-ready') {
      this.falseStartFlashSec = 1.2;
      this.countdownElapsedSec = 0;
      return 'false-start';
    }
    if (this.phase === 'countdown-set') {
      if (this.countdownElapsedSec < this.setTriggerDelaySec) {
        this.falseStartFlashSec = 1.2;
        this.countdownElapsedSec = 0;
        return 'false-start';
      }
      this.launch(clamp(this.startGunElapsedSec, 0.08, 0.8));
      return 'started';
    }
    if (this.canDipNow) {
      this.dipTriggered = true;
      this.dipBonusSec = SPRINT_FINISH_METRES - this.playerZ <= 2.3 ? 0.10 : 0.05;
      return 'dipped';
    }
    if (this.phase === 'running' && (this.cadencePhase >= 0.62 || this.cadencePhase <= 0.28)) {
      this.cadenceBoostSec = 1.3;
      this.velocityMs = clamp(this.velocityMs + 0.36, 7.0, 11.2);
      return 'cadence-boost';
    }
    return 'ignored';
  }

  private launch(reactionSec: number): void {
    this.blockReactionSec = reactionSec;
    this.velocityMs = 8.1 + clamp((0.42 - reactionSec) * 1.4, 0, 0.55);
    this.phase = 'running';
  }

  public step(realDtSec: number): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.falseStartFlashSec > 0) this.falseStartFlashSec = Math.max(0, this.falseStartFlashSec - dt);
    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'countdown-ready') {
      this.countdownElapsedSec += dt;
      if (this.countdownElapsedSec >= 0.85) {
        this.phase = 'countdown-set';
        this.countdownElapsedSec = 0;
        this.startGunElapsedSec = 0;
      }
      return;
    }

    if (this.phase === 'countdown-set') {
      this.countdownElapsedSec += dt;
      if (this.countdownElapsedSec >= this.setTriggerDelaySec) {
        this.startGunElapsedSec += dt;
        if (this.startGunElapsedSec >= 0.8) this.launch(0.5);
      }
      return;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const gateZ = SPRINT_GATE_POSITIONS[this.nextGateIndex];
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (this.phase === 'focus-reading') {
        this.playerZ = Math.min(gateZ - 1.5, this.playerZ + 0.1 * dt);
      } else if (this.focus.active && !this.focus.active.untimed) {
        const span = Math.max(1, this.focus.active.answerWindowMs - this.focus.active.readingMs);
        const frac = clamp((this.focus.active.elapsedMs - this.focus.active.readingMs) / span, 0, 1);
        this.playerZ = Math.max(this.playerZ, this.focusEntryZ + frac * 1.6);
      }
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'study-pause') return;

    this.raceClockSec += dt;
    for (const r of this.rivals) {
      r.speedMs = SPRINT_FINISH_METRES / r.targetTimeSec;
      r.zMetres = clamp((this.raceClockSec / r.targetTimeSec) * SPRINT_FINISH_METRES, 0, SPRINT_FINISH_METRES);
    }

    const baseTarget = this.cadenceBoostSec > 0 ? 9.75 : 9.15;
    if (this.cadenceBoostSec > 0) this.cadenceBoostSec = Math.max(0, this.cadenceBoostSec - dt);
    if (this.velocityMs < baseTarget) this.velocityMs = Math.min(baseTarget, this.velocityMs + 3.1 * dt);
    else if (this.velocityMs > baseTarget) this.velocityMs = Math.max(baseTarget, this.velocityMs - 1.2 * dt);

    this.cadencePhase = (this.cadencePhase + dt * 3.1) % 1;
    this.playerZ += this.velocityMs * dt;
    if (this.dipTriggered) this.dipProgress = Math.min(1, this.dipProgress + dt * 5.0);

    if (this.nextGateIndex < SPRINT_GATE_POSITIONS.length) {
      const gateZ = SPRINT_GATE_POSITIONS[this.nextGateIndex];
      if (this.playerZ >= gateZ - 2.0) {
        this.focusEntryZ = this.playerZ;
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
        return;
      }
    }

    if (this.playerZ >= SPRINT_FINISH_METRES) {
      this.playerZ = SPRINT_FINISH_METRES;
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
    const gateIndex = this.nextGateIndex;
    const gateZ = SPRINT_GATE_POSITIONS[gateIndex];
    let outcome: SprintGateOutcome;

    if (res.isFast) {
      outcome = 'surge';
      this.velocityMs = clamp(this.velocityMs + 1.25, 9.5, 11.2);
      this.verdictFlash = {
        title: 'GOLDEN DRIVE GEAR · +15% SURGE',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      outcome = 'clean';
      this.velocityMs = clamp(this.velocityMs + 0.15, 8.8, 9.7);
      this.verdictFlash = {
        title: 'CLEAN STRIDE PHASE',
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'tieup';
      this.velocityMs = clamp(this.velocityMs - 1.75, 6.9, 8.0);
      this.verdictFlash = {
        title: res.isTimeout ? 'TIME EXPIRED · FORM TIE-UP' : 'MUSCLE TIE-UP · PACE DROP',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.splits.push({
      gateIndex,
      zMetres: gateZ,
      splitSec: Number(this.displayedTimeSec.toFixed(2)),
      outcome,
      velocityMs: Number(this.velocityMs.toFixed(2)),
    });

    this.nextGateIndex++;
    this.phase = this.config.studyPauseInRaces ? 'study-pause' : 'running';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') this.phase = 'running';
  }

  public getSummary() {
    const officialTimeSec = Number(this.displayedTimeSec.toFixed(2));
    const spec = getEventById('sprint-100m');
    const points = scoreSprintPoints(officialTimeSec);
    return {
      officialTimeSec,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      surges: this.splits.filter((s) => s.outcome === 'surge').length,
      tieups: this.splits.filter((s) => s.outcome === 'tieup').length,
      blockReactionSec: this.blockReactionSec !== null ? Number(this.blockReactionSec.toFixed(2)) : null,
      dipBonusSec: this.dipBonusSec,
      splits: [...this.splits],
      reviews: [...this.focus.reviews],
    };
  }
}
