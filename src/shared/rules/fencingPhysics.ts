import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreFencingPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type FencingPhase =
  | 'piste-footwork'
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
export const PISTE_MIN_X = -5.6;
export const PISTE_MAX_X = 5.6;
export const STRIKE_RANGE_MAX = 2.85;
export const AUTO_CLASH_DIST = 1.65;

export class FencingSimulation {
  public phase: FencingPhase = 'piste-footwork';
  public playerScore = 0;
  public rivalScore = 0;
  public exchangeNumber = 0;
  public parriesLanded = 0;

  public playerX = -2.8;
  public rivalX = 2.8;
  public rivalMoveDir = -1;
  public footworkElapsedSec = 0;

  public rivalTargetLine: FencingLine = 'HIGH';
  public lineRevealed = false;
  public parryRemainingSec = 1.4;
  public parryMaxSec = 1.4;
  public clashTimerSec = 0;
  public clashCount = 0;
  public lastTouchByPlayer = false;
  public lastClashBanner = '';
  public playerLungeAnim = 0;
  public rivalLungeAnim = 0;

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

  public get distanceGap(): number {
    return Math.max(0.4, this.rivalX - this.playerX);
  }

  public get inStrikeRange(): boolean {
    return this.distanceGap <= STRIKE_RANGE_MAX;
  }

  public triggerLunge(): boolean {
    if (this.phase !== 'piste-footwork') return false;
    if (this.inStrikeRange) {
      this.enterClashFocus();
      return true;
    }
    // Outside strike range -> quick advance step toward rival
    this.playerX = clamp(this.playerX + 0.65, PISTE_MIN_X, this.rivalX - 1.1);
    return true;
  }

  private enterClashFocus(): void {
    this.exchangeNumber++;
    this.rivalTargetLine = this.rng() < 0.5 ? 'HIGH' : 'LOW';
    this.focus.openNextPrompt();
    this.phase = 'focus-reading';
  }

  public step(realDtSec: number, steerX = 0): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'piste-footwork') {
      this.footworkElapsedSec += dt;
      // Player advances (+X) or retreats (-X) along the 14m piste
      this.playerX = clamp(this.playerX + steerX * 3.4 * dt, PISTE_MIN_X, this.rivalX - 1.0);
      // Rival stalks purposefully, lightly oscillating after brief hesitation
      const targetGap = 1.9 + Math.sin(this.footworkElapsedSec * 3.2) * 0.45;
      const desiredRivalX = clamp(this.playerX + targetGap, this.playerX + 1.15, PISTE_MAX_X);
      const stepDelta = clamp(desiredRivalX - this.rivalX, -2.5 * dt, 2.5 * dt);
      this.rivalX = clamp(this.rivalX + stepDelta, this.playerX + 1.05, PISTE_MAX_X);

      // Rival initiates clash lunge automatically once footwork closes or after 1.6s of measure duel
      if (this.distanceGap <= AUTO_CLASH_DIST || this.footworkElapsedSec >= 1.65) {
        this.rivalX = Math.max(this.playerX + 1.55, this.rivalX);
        this.enterClashFocus();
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
      this.rivalLungeAnim = clamp(1 - this.parryRemainingSec / Math.max(0.1, this.parryMaxSec), 0, 1);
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
          this.playerX = clamp(-2.6 + (this.rng() - 0.5) * 0.5, PISTE_MIN_X, -1.6);
          this.rivalX = clamp(2.6 + (this.rng() - 0.5) * 0.5, 1.6, PISTE_MAX_X);
          this.footworkElapsedSec = 0;
          this.playerLungeAnim = 0;
          this.rivalLungeAnim = 0;
          this.phase = 'piste-footwork';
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
      this.parryMaxSec = 1.75;
      this.verdictFlash = {
        title: `TELEGRAPH DECODED: RIVAL ${this.rivalTargetLine} LUNGE!`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.6,
      };
    } else if (res.isCorrect) {
      this.lineRevealed = true;
      this.parryMaxSec = 1.15;
      this.verdictFlash = {
        title: `ATTACK READ: PARRY ${this.rivalTargetLine}!`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.6,
      };
    } else {
      this.lineRevealed = false;
      this.parryMaxSec = 0.72;
      this.verdictFlash = {
        title: 'FEINT MASKED · WATCH RIVAL BLADE TIP!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 1.6,
      };
    }
    this.parryRemainingSec = this.parryMaxSec;
    this.rivalLungeAnim = 0.1;
    this.phase = 'parry-window';
  }

  public attemptParry(line: FencingLine | 'AUTO'): boolean {
    if (this.phase !== 'parry-window') return false;
    if (line === 'AUTO') {
      const ok = this.lineRevealed;
      this.resolveClash(ok, ok ? this.rivalTargetLine : 'BLIND');
      return true;
    }
    const ok = line === this.rivalTargetLine;
    this.resolveClash(ok, line);
    return true;
  }

  private resolveClash(playerWon: boolean, actionTaken: string): void {
    void actionTaken;
    this.lastTouchByPlayer = playerWon;
    this.clashCount++;
    this.playerLungeAnim = playerWon ? 1 : 0.2;
    this.rivalLungeAnim = playerWon ? 0.35 : 1;

    if (playerWon) {
      this.playerScore++;
      this.parriesLanded++;
      this.lastClashBanner = 'GREEN LAMP · PARRY-RIPOSTE TOUCH!';
    } else {
      this.rivalScore++;
      this.lastClashBanner = 'RED LAMP · RIVAL HIT!';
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
