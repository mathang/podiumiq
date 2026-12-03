import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreFencingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type FencingPhase =
  | 'piste-approach'
  | 'focus-reading'
  | 'focus-answering'
  | 'parry-window'
  | 'clash-result'
  | 'finished';

export type FencingLine = 'HIGH' | 'LOW';

export interface FencingExchangeRecord {
  readonly exchangeNumber: number;
  readonly rivalLine: FencingLine;
  readonly lineRevealed: boolean;
  readonly playerParried: boolean;
  readonly peakLungeForceN: number;
}

export const FENCING_TARGET_SCORE = 5;

export class FencingSimulation {
  public phase: FencingPhase = 'piste-approach';
  public playerScore = 0;
  public rivalScore = 0;
  public exchangeNumber = 0;
  public parriesLanded = 0;

  public playerX = -2.2;
  public rivalX = 2.2;
  public approachTimerSec = 0.9;

  public rivalTargetLine: FencingLine = 'HIGH';
  public lineRevealed = false;
  public parryRemainingSec = 1.2;
  public parryMaxSec = 1.2;
  public clashTimerSec = 0;
  public lastTouchByPlayer = false;
  public lastClashBanner = '';

  public readonly exchanges: FencingExchangeRecord[] = [];
  public readonly focus: FocusQuestionController;
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;

  constructor(
    deck: QuestionDeck,
    config: { presetId: TimingPresetId; adaptiveTimingEnabled: boolean },
    private readonly rng: () => number = Math.random
  ) {
    this.focus = new FocusQuestionController(
      deck,
      config.presetId,
      config.adaptiveTimingEnabled,
      0.50
    );
  }

  public step(realDtSec: number, steerX = 0): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'piste-approach') {
      this.approachTimerSec -= dt;
      this.playerX = clamp(this.playerX + (1.2 + steerX * 1.4) * dt, -3.5, -0.75);
      this.rivalX = clamp(this.rivalX - 1.15 * dt, 0.75, 3.5);
      if (this.approachTimerSec <= 0 || this.rivalX - this.playerX <= 1.65) {
        this.exchangeNumber++;
        this.rivalTargetLine = this.rng() < 0.5 ? 'HIGH' : 'LOW';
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

    if (this.phase === 'parry-window') {
      this.parryRemainingSec -= dt;
      if (this.parryRemainingSec <= 0) {
        this.resolveClash(false, 'TIMEOUT');
      }
      return;
    }

    if (this.phase === 'clash-result') {
      this.clashTimerSec -= dt;
      if (this.clashTimerSec <= 0) {
        if (this.playerScore >= FENCING_TARGET_SCORE || this.rivalScore >= FENCING_TARGET_SCORE) {
          this.phase = 'finished';
        } else {
          this.playerX = -2.2;
          this.rivalX = 2.2;
          this.approachTimerSec = 0.85;
          this.phase = 'piste-approach';
        }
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
    if (res.isFast) {
      this.lineRevealed = true;
      this.parryMaxSec = 1.65;
      this.verdictFlash = {
        title: `TELEGRAPH DECODED: RIVAL ${this.rivalTargetLine} LUNGE!`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.6,
      };
    } else if (res.isCorrect) {
      this.lineRevealed = true;
      this.parryMaxSec = 1.10;
      this.verdictFlash = {
        title: `ATTACK READ: GUARD ${this.rivalTargetLine}!`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.6,
      };
    } else {
      this.lineRevealed = false;
      this.parryMaxSec = 0.45;
      this.verdictFlash = {
        title: 'FEINT MASKED · REACT FAST (HIGH OR LOW)!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 1.6,
      };
    }
    this.parryRemainingSec = this.parryMaxSec;
    this.phase = 'parry-window';
  }

  public attemptParry(line: FencingLine | 'AUTO'): boolean {
    if (this.phase !== 'parry-window') return false;
    if (line === 'AUTO') {
      // Smart Space riposte succeeds automatically only if tactical freeze decoded the attack
      const ok = this.lineRevealed;
      this.resolveClash(ok, ok ? this.rivalTargetLine : 'WRONG');
      return true;
    }
    const ok = line === this.rivalTargetLine;
    this.resolveClash(ok, line);
    return true;
  }

  private resolveClash(playerWon: boolean, actionTaken: string): void {
    void actionTaken;
    this.lastTouchByPlayer = playerWon;
    if (playerWon) {
      this.playerScore++;
      this.parriesLanded++;
      this.lastClashBanner = 'GREEN LAMP · PARRY-RIPOSTE TOUCH!';
    } else {
      this.rivalScore++;
      this.lastClashBanner = 'RED LAMP · RIVAL TOUCH!';
    }
    this.exchanges.push({
      exchangeNumber: this.exchangeNumber,
      rivalLine: this.rivalTargetLine,
      lineRevealed: this.lineRevealed,
      playerParried: playerWon,
      peakLungeForceN: Math.round(980 + (playerWon ? 320 : 120)),
    });
    this.clashTimerSec = 1.05;
    this.phase = 'clash-result';
  }

  public getSummary() {
    const spec = getEventById('epee-fencing');
    const points = scoreFencingPoints(this.playerScore, this.rivalScore, this.parriesLanded);
    return {
      playerScore: this.playerScore,
      rivalScore: this.rivalScore,
      parriesLanded: this.parriesLanded,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      exchanges: [...this.exchanges],
      reviews: [...this.focus.reviews],
    };
  }
}
