import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreTriathlonPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type TriathlonPhase =
  | 'racing'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export type TriathlonLeg = 'SWIM' | 'BIKE' | 'RUN';

export interface TriathlonSplit {
  readonly gateIndex: number;
  readonly leg: TriathlonLeg;
  readonly distanceMetres: number;
  readonly playerTimeSec: number;
  readonly rossTimeSec: number;
  readonly outcome: 'surge' | 'clean' | 'stall';
}

export const TRI_TOTAL_METRES = 1000;
export const TRI_SWIM_END = 250;
export const TRI_BIKE_END = 650;
export const TRI_GATES = [95, 220, 390, 620, 790, 920] as const;
export const ROSS_COACH_TIME_SEC = 79.5;
export const ROSS_CONCESSION = 'You got me. You should be the one teaching this course.';

export class TriathlonSimulation {
  public phase: TriathlonPhase = 'racing';
  public raceClockSec = 0;
  public distanceMetres = 0;
  public rossDistanceMetres = 0;
  public speedMs = 11.8;
  public surgeTimerSec = 0;
  public stallTimerSec = 0;
  public nextGateIdx = 0;
  public transitionBonusSec = 0;

  public readonly splits: TriathlonSplit[] = [];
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

  public get currentLeg(): TriathlonLeg {
    if (this.distanceMetres < TRI_SWIM_END) return 'SWIM';
    if (this.distanceMetres < TRI_BIKE_END) return 'BIKE';
    return 'RUN';
  }

  public get rossLeg(): TriathlonLeg {
    if (this.rossDistanceMetres < TRI_SWIM_END) return 'SWIM';
    if (this.rossDistanceMetres < TRI_BIKE_END) return 'BIKE';
    return 'RUN';
  }

  public get officialTimeSec(): number {
    return Math.max(0, this.raceClockSec - this.transitionBonusSec);
  }

  public kickBurst(): void {
    if (this.phase === 'racing') {
      this.surgeTimerSec = Math.max(this.surgeTimerSec, 0.85);
    }
  }

  public step(realDtSec: number): void {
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
        this.distanceMetres = Math.max(this.distanceMetres, this.focusEntryDist + frac * 6.0);
      }
      return;
    }

    if (this.phase === 'study-pause') return;

    this.raceClockSec += dt;
    this.rossDistanceMetres = clamp(
      (this.raceClockSec / ROSS_COACH_TIME_SEC) * TRI_TOTAL_METRES,
      0,
      TRI_TOTAL_METRES
    );

    if (this.surgeTimerSec > 0) this.surgeTimerSec = Math.max(0, this.surgeTimerSec - dt);
    if (this.stallTimerSec > 0) this.stallTimerSec = Math.max(0, this.stallTimerSec - dt);

    const legBase =
      this.currentLeg === 'SWIM' ? 9.8 : this.currentLeg === 'BIKE' ? 16.4 : 12.6;
    const targetSpeed =
      legBase + (this.surgeTimerSec > 0 ? 3.2 : 0) - (this.stallTimerSec > 0 ? 2.8 : 0);
    this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 4.2);
    this.distanceMetres += this.speedMs * dt;

    if (this.nextGateIdx < TRI_GATES.length) {
      if (this.distanceMetres >= TRI_GATES[this.nextGateIdx]) {
        this.focusEntryDist = this.distanceMetres;
        this.focus.openNextPrompt();
        this.phase = 'focus-reading';
        return;
      }
    }

    if (this.distanceMetres >= TRI_TOTAL_METRES) {
      this.distanceMetres = TRI_TOTAL_METRES;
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
    const idx = this.nextGateIdx;
    const dist = TRI_GATES[idx];
    const leg: TriathlonLeg = dist < TRI_SWIM_END ? 'SWIM' : dist < TRI_BIKE_END ? 'BIKE' : 'RUN';
    let outcome: 'surge' | 'clean' | 'stall';

    if (res.isFast) {
      outcome = 'surge';
      this.surgeTimerSec = 2.6;
      this.transitionBonusSec += 0.9;
      this.verdictFlash = {
        title: `${leg} SURGE · GAINING ON #15 ROSS CLARK!`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      outcome = 'clean';
      this.surgeTimerSec = 0.8;
      this.verdictFlash = {
        title: `SOLID ${leg} PACE`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      outcome = 'stall';
      this.stallTimerSec = 2.4;
      this.verdictFlash = {
        title: res.isTimeout ? 'TRANSITION STALL · #15 PULLS CLEAR!' : `${leg} HEADWIND FADE!`,
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 2.0,
      };
    }

    this.splits.push({
      gateIndex: idx,
      leg,
      distanceMetres: dist,
      playerTimeSec: Number(this.officialTimeSec.toFixed(2)),
      rossTimeSec: Number(((dist / TRI_TOTAL_METRES) * ROSS_COACH_TIME_SEC).toFixed(2)),
      outcome,
    });

    this.nextGateIdx++;
    this.phase = this.config.studyPauseInRaces ? 'study-pause' : 'racing';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') this.phase = 'racing';
  }

  public getSummary() {
    const time = Number(this.officialTimeSec.toFixed(2));
    const rossDefeated = time <= ROSS_COACH_TIME_SEC;
    const spec = getEventById('triathlon-finale');
    const points = scoreTriathlonPoints(time, ROSS_COACH_TIME_SEC);
    return {
      officialTimeSec: time,
      rossTimeSec: ROSS_COACH_TIME_SEC,
      rossDefeated,
      coachQuote: rossDefeated
        ? ROSS_CONCESSION
        : `Great effort! Catch me under ${ROSS_COACH_TIME_SEC.toFixed(1)}s on your next attempt.`,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      splits: [...this.splits],
      reviews: [...this.focus.reviews],
    };
  }
}
