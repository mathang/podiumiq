import { FocusQuestionController, type FocusResolutionResult } from './focusQuestionSession';
import type { QuestionDeck } from './questionDeck';
import { getEventById } from './dodecathlonEvents';
import { medalForPoints, scoreSlalomPoints } from './scoring';
import { clamp, type TimingPresetId } from './timing';

export type SlalomPhase =
  | 'paddling'
  | 'focus-reading'
  | 'focus-answering'
  | 'study-pause'
  | 'finished';

export type SlalomGateStatus = 'pending' | 'clean' | 'touch' | 'miss';

export interface SlalomGate {
  readonly index: number;
  readonly zMetres: number;
  readonly targetX: number;
  readonly isUpstream: boolean;
  status: SlalomGateStatus;
  hydroRevealed: boolean;
}

export const SLALOM_FINISH_Z = 120.0;

const GATE_COORDS: ReadonlyArray<{ z: number; x: number; upstream: boolean }> = [
  { z: 18, x: -1.85, upstream: false },
  { z: 36, x: 1.95, upstream: false },
  { z: 54, x: -2.05, upstream: true },
  { z: 72, x: 1.80, upstream: false },
  { z: 90, x: -1.65, upstream: true },
  { z: 108, x: 1.75, upstream: false },
];

export class SlalomSimulation {
  public phase: SlalomPhase = 'paddling';
  public raceClockSec = 0;
  public penaltySec = 0;
  public kayakZ = 0;
  public kayakX = 0;
  public kayakVx = 0;
  public speedMs = 4.6;
  public paddleBurstSec = 0;
  public rudderMultiplier = 1.0;
  public boilTimerSec = 0;
  public boilPushDir = 1;

  public nextGateIndex = 0;
  public readonly gates: SlalomGate[];
  public readonly focus: FocusQuestionController;
  public verdictFlash: { title: string; detail: string; isGood: boolean; remainingSec: number } | null = null;
  private focusEntryZ = 0;
  private gateQuestionAsked = new Set<number>();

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
    this.gates = GATE_COORDS.map((g, index) => ({
      index,
      zMetres: g.z,
      targetX: g.x,
      isUpstream: g.upstream,
      status: 'pending',
      hydroRevealed: false,
    }));
  }

  public get displayedTimeSec(): number {
    return this.raceClockSec + this.penaltySec;
  }

  public triggerPaddleBurst(): void {
    if (this.phase === 'paddling') {
      this.paddleBurstSec = 1.1;
    }
  }

  public step(realDtSec: number, steerX = 0): void {
    const dt = clamp(realDtSec, 0, 0.08);
    if (this.phase === 'finished') return;

    if (this.verdictFlash) {
      this.verdictFlash.remainingSec -= dt;
      if (this.verdictFlash.remainingSec <= 0) this.verdictFlash = null;
    }

    if (this.phase === 'focus-reading' || this.phase === 'focus-answering') {
      const gate = this.gates[this.nextGateIndex];
      const res = this.focus.step(dt);
      if (this.focus.phase === 'focus-answering') this.phase = 'focus-answering';
      if (this.phase === 'focus-reading') {
        this.kayakZ = Math.min(gate.zMetres - 5.0, this.kayakZ + 0.08 * dt);
      } else if (this.focus.active && !this.focus.active.untimed) {
        const span = Math.max(1, this.focus.active.answerWindowMs - this.focus.active.readingMs);
        const frac = clamp((this.focus.active.elapsedMs - this.focus.active.readingMs) / span, 0, 1);
        this.kayakZ = Math.max(this.kayakZ, this.focusEntryZ + frac * 1.4);
      }
      if (res) this.applyFocusResolution(res);
      return;
    }

    if (this.phase === 'study-pause') return;

    this.raceClockSec += dt;

    if (this.paddleBurstSec > 0) this.paddleBurstSec = Math.max(0, this.paddleBurstSec - dt);
    if (this.boilTimerSec > 0) this.boilTimerSec = Math.max(0, this.boilTimerSec - dt);

    const targetSpeed = (this.paddleBurstSec > 0 ? 5.65 : 4.75) - (this.boilTimerSec > 0 ? 0.55 : 0);
    this.speedMs += (targetSpeed - this.speedMs) * Math.min(1, dt * 3.0);

    // Lateral steering + mild current pull toward hydro-line when revealed
    const gate = this.nextGateIndex < this.gates.length ? this.gates[this.nextGateIndex] : null;
    let currentAssist = 0;
    if (gate && gate.hydroRevealed) {
      currentAssist = clamp((gate.targetX - this.kayakX) * 1.65, -2.1, 2.1);
    }
    const boilPush = this.boilTimerSec > 0 ? this.boilPushDir * 2.1 : 0;
    const desiredVx = clamp(steerX, -1, 1) * 3.9 * this.rudderMultiplier + currentAssist + boilPush;
    this.kayakVx += (desiredVx - this.kayakVx) * Math.min(1, dt * 6.5);

    this.kayakX = clamp(this.kayakX + this.kayakVx * dt, -3.5, 3.5);
    this.kayakZ += this.speedMs * dt;

    // Trigger Focus check ~7.2m upstream of each gate
    if (gate && !this.gateQuestionAsked.has(gate.index) && gate.zMetres - this.kayakZ <= 7.2) {
      this.gateQuestionAsked.add(gate.index);
      this.focusEntryZ = this.kayakZ;
      this.focus.openNextPrompt();
      this.phase = 'focus-reading';
      return;
    }

    // Score gate passage
    if (gate && this.kayakZ >= gate.zMetres) {
      const err = Math.abs(this.kayakX - gate.targetX);
      if (err <= 0.92) {
        gate.status = 'clean';
      } else if (err <= 1.52) {
        gate.status = 'touch';
        this.penaltySec += 2.0;
        this.verdictFlash = {
          title: `GATE ${gate.index + 1} POLE TOUCH (+2.0s)`,
          detail: 'Paddle clipped the slalom pole.',
          isGood: false,
          remainingSec: 1.4,
        };
      } else {
        gate.status = 'miss';
        this.penaltySec += 4.0;
        this.verdictFlash = {
          title: `GATE ${gate.index + 1} MISSED (+4.0s)`,
          detail: 'Swung outside the slalom corridor.',
          isGood: false,
          remainingSec: 1.5,
        };
      }
      this.nextGateIndex++;
    }

    if (this.kayakZ >= SLALOM_FINISH_Z) {
      this.kayakZ = SLALOM_FINISH_Z;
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
    const gate = this.gates[this.nextGateIndex];
    if (res.isFast) {
      gate.hydroRevealed = true;
      this.rudderMultiplier = 1.45;
      this.paddleBurstSec = 1.4;
      this.verdictFlash = {
        title: `GATE ${gate.index + 1} HYDRO-LINE LOCKED`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else if (res.isCorrect) {
      gate.hydroRevealed = true;
      this.rudderMultiplier = 1.15;
      this.verdictFlash = {
        title: `GATE ${gate.index + 1} LINE CLEAR`,
        detail: res.review.explanation,
        isGood: true,
        remainingSec: 1.75,
      };
    } else {
      gate.hydroRevealed = false;
      this.rudderMultiplier = 0.88;
      this.boilTimerSec = 2.0;
      this.boilPushDir = this.kayakX >= gate.targetX ? 1 : -1;
      this.verdictFlash = {
        title: res.isTimeout ? 'TIME UP · WHITEWATER EDDY' : 'TURBULENT BOIL · STEER HARD!',
        detail: res.review.answer.reason,
        isGood: false,
        remainingSec: 1.9,
      };
    }

    this.phase = this.config.studyPauseInRaces ? 'study-pause' : 'paddling';
  }

  public continueStudyPause(): void {
    if (this.phase === 'study-pause') this.phase = 'paddling';
  }

  public getSummary() {
    const officialTimeSec = Number(this.displayedTimeSec.toFixed(2));
    const spec = getEventById('kayak-slalom');
    const points = scoreSlalomPoints(officialTimeSec);
    return {
      rawTimeSec: Number(this.raceClockSec.toFixed(2)),
      penaltySec: Number(this.penaltySec.toFixed(2)),
      officialTimeSec,
      points,
      medal: medalForPoints(points, spec.medalThresholds),
      cleanGates: this.gates.filter((g) => g.status === 'clean').length,
      touches: this.gates.filter((g) => g.status === 'touch').length,
      misses: this.gates.filter((g) => g.status === 'miss').length,
      gates: this.gates.map((g) => ({ ...g })),
      reviews: [...this.focus.reviews],
    };
  }
}
