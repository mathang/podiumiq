import { describe, expect, it } from 'vitest';
import { getWeekPack } from '../src/shared/content/packRegistry';
import { createSeededRng } from '../src/shared/content/question-schema';
import { ClimbingSimulation } from '../src/shared/rules/climbingPhysics';
import { DivingSimulation } from '../src/shared/rules/divingPhysics';
import { FencingSimulation } from '../src/shared/rules/fencingPhysics';
import { JavelinSimulation } from '../src/shared/rules/javelinPhysics';
import { QuestionDeck } from '../src/shared/rules/questionDeck';
import { SlalomSimulation } from '../src/shared/rules/slalomPhysics';
import { SprintSimulation } from '../src/shared/rules/sprintPhysics';
import { SwimmingSimulation } from '../src/shared/rules/swimmingPhysics';
import { ROSS_CONCESSION, TriathlonSimulation } from '../src/shared/rules/triathlonPhysics';
import { VelodromeSimulation } from '../src/shared/rules/velodromePhysics';
import { WeightliftingSimulation } from '../src/shared/rules/weightliftingPhysics';

function makeDeck(week: number, seed = 101) {
  return new QuestionDeck(getWeekPack(week, 'SPX101'), createSeededRng(seed));
}

function advanceFocusAndAnswer(
  sim: {
    phase: string;
    focus: {
      active: {
        question: { correctOptionId: string };
        options: readonly { id: string }[];
      } | null;
    };
    submitAnswer: (id: string) => { accepted: boolean };
  },
  stepFn: () => void,
  correct: boolean,
  verifyLock = false
) {
  let sawReadingLock = false;
  for (let i = 0; i < 600 && sim.phase === 'focus-reading'; i++) {
    if (verifyLock && !sawReadingLock && sim.focus.active) {
      const early = sim.submitAnswer(sim.focus.active.question.correctOptionId);
      expect(early.accepted).toBe(false);
      sawReadingLock = true;
    }
    stepFn();
  }
  expect(sim.phase).toBe('focus-answering');
  if (verifyLock) expect(sawReadingLock).toBe(true);
  const active = sim.focus.active!;
  const chosenId = correct
    ? active.question.correctOptionId
    : active.options.find((o) => o.id !== active.question.correctOptionId)!.id;
  const res = sim.submitAnswer(chosenId);
  expect(res.accepted).toBe(true);
}

describe('All 10 additional Dodecathlon simulations (W1–W3, W6–W12)', () => {
  it('W1 100m Sprint: rewards Focus reading lock + fast surges over wrong answers', () => {
    const fast = new SprintSimulation(
      makeDeck(1, 1),
      { presetId: 'arcade', adaptiveTimingEnabled: false, studyPauseInRaces: false },
      createSeededRng(7)
    );
    const wrong = new SprintSimulation(
      makeDeck(1, 1),
      { presetId: 'arcade', adaptiveTimingEnabled: false, studyPauseInRaces: false },
      createSeededRng(7)
    );

    const runSprint = (sim: SprintSimulation, allCorrect: boolean, checkLock: boolean) => {
      for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
        if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
          advanceFocusAndAnswer(sim, () => sim.step(0.05), allCorrect, checkLock);
        } else {
          if (sim.phase === 'running' && i % 4 === 0) sim.handlePrimaryAction();
          sim.step(0.05);
        }
      }
      expect(sim.phase).toBe('finished');
      return sim.getSummary();
    };

    const fastRes = runSprint(fast, true, true);
    const wrongRes = runSprint(wrong, false, false);
    expect(fastRes.surges).toBeGreaterThan(wrongRes.surges);
    expect(fastRes.officialTimeSec).toBeLessThan(wrongRes.officialTimeSec);
    expect(fastRes.points).toBeGreaterThan(wrongRes.points);
    expect(fastRes.reviews.length).toBeGreaterThanOrEqual(4);
  });

  it('W2 Whitewater Kayak Slalom: steers clean gates and awards penalties only on mistakes', () => {
    const cleanSim = new SlalomSimulation(makeDeck(2, 2), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
      studyPauseInRaces: false,
    });
    for (let i = 0; i < 4000 && cleanSim.phase !== 'finished'; i++) {
      if (cleanSim.phase === 'focus-reading' || cleanSim.phase === 'focus-answering') {
        advanceFocusAndAnswer(cleanSim, () => cleanSim.step(0.05, 0), true, i < 100);
      } else {
        const nextGate = cleanSim.gates[cleanSim.nextGateIndex];
        const steer = nextGate ? Math.sign(nextGate.targetX - cleanSim.kayakX) : 0;
        if (i % 12 === 0) cleanSim.triggerPaddleBurst();
        cleanSim.step(0.05, steer);
      }
    }
    expect(cleanSim.phase).toBe('finished');
    const summary = cleanSim.getSummary();
    expect(summary.cleanGates).toBe(6);
    expect(summary.points).toBeGreaterThan(500);
    expect(summary.reviews.length).toBe(6);
  });

  it('W3 Javelin Throw: fast runway + Focus answers widen sweet spot & increase distance vs wrong', () => {
    const runJavelin = (allCorrect: boolean) => {
      const sim = new JavelinSimulation(makeDeck(3, 3), {
        presetId: 'arcade',
        adaptiveTimingEnabled: false,
      });
      for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
        if (sim.phase === 'runway-sprint') {
          if (sim.cadenceCursor >= 0.58) sim.driveRunwayStep();
          sim.step(0.05);
        } else if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
          advanceFocusAndAnswer(sim, () => sim.step(0.05), allCorrect, i < 150);
        } else if (sim.phase === 'release-aim') {
          if (sim.currentAngleDeg >= 35.5 && sim.currentAngleDeg <= 37.0) {
            sim.releaseJavelin();
          } else {
            sim.step(0.015);
          }
        } else if (sim.phase === 'throw-feedback') {
          sim.continueAfterThrow();
        } else {
          sim.step(0.05);
        }
      }
      expect(sim.phase).toBe('finished');
      return sim.getSummary();
    };

    const good = runJavelin(true);
    const bad = runJavelin(false);
    expect(good.bestDistanceMetres).toBeGreaterThan(bad.bestDistanceMetres);
    expect(good.points).toBeGreaterThan(bad.points);
    expect(good.throws).toHaveLength(3);
  });

  it('W6 200m Freestyle Swimming: finishes all 4 laps with higher O2 on correct answers', () => {
    const runSwim = (allCorrect: boolean) => {
      const sim = new SwimmingSimulation(makeDeck(6, 6), {
        presetId: 'arcade',
        adaptiveTimingEnabled: false,
        studyPauseInRaces: false,
      });
      for (let i = 0; i < 8000 && sim.phase !== 'finished'; i++) {
        if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
          advanceFocusAndAnswer(sim, () => sim.step(0.05), allCorrect);
        } else {
          if (sim.phase === 'swimming' && (sim.strokePhase >= 0.58 || sim.strokePhase <= 0.25)) {
            sim.pulseStroke();
          }
          sim.step(0.05);
        }
      }
      expect(sim.phase).toBe('finished');
      return sim.getSummary();
    };

    const good = runSwim(true);
    const bad = runSwim(false);
    expect(good.rocketTurns).toBeGreaterThan(bad.rocketTurns);
    expect(good.officialTimeSec).toBeLessThan(bad.officialTimeSec);
    expect(good.points).toBeGreaterThan(0);
  });

  it('W7 Track Cycling Keirin: slingshots and ATP-PCR kicks finish 3 laps cleanly', () => {
    const sim = new VelodromeSimulation(makeDeck(7, 7), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
      studyPauseInRaces: false,
    });
    for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05, 0), true);
      } else {
        if (sim.atpPcrPct >= 50 && i % 40 === 0) sim.triggerKick();
        sim.step(0.05, -0.5);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.slingshots).toBeGreaterThanOrEqual(4);
    expect(sum.points).toBeGreaterThan(400);
  });

  it('W8 Weightlifting Clean & Jerk: clean-pull + active CoM balance earn 3 White Lights', () => {
    const sim = new WeightliftingSimulation(makeDeck(8, 8), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
    });
    for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'choose-load') {
        sim.chooseLoad(165);
      } else if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05), true);
      } else if (sim.phase === 'clean-pull') {
        sim.triggerCleanPull();
      } else if (sim.phase === 'jerk-balance') {
        const steer = sim.balancePos > 0.02 ? -1 : sim.balancePos < -0.02 ? 1 : 0;
        if (Math.abs(sim.balancePos) <= sim.lockZoneHalf * 0.7) {
          sim.lockOutLift();
        } else {
          sim.step(0.02, steer);
        }
      } else if (sim.phase === 'attempt-feedback') {
        sim.continueAfterAttempt();
      } else {
        sim.step(0.05);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.validLifts).toBe(3);
    expect(sum.bestKg).toBe(165);
    expect(sum.points).toBeGreaterThan(500);
  });

  it('W9 Épée Fencing: footwork measure, Focus telegraph decode, and auto-riposte reach 5 touches', () => {
    const sim = new FencingSimulation(
      makeDeck(9, 9),
      { presetId: 'arcade', adaptiveTimingEnabled: false },
      createSeededRng(9)
    );
    for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'piste-footwork') {
        if (sim.inStrikeRange) sim.triggerLunge();
        else sim.step(0.05, 1);
      } else if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05, 0), true);
      } else if (sim.phase === 'parry-window') {
        expect(sim.lineRevealed).toBe(true);
        sim.attemptParry('AUTO');
      } else {
        sim.step(0.05, 0.5);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.playerScore).toBe(5);
    expect(sum.parriesLanded).toBe(5);
    expect(sum.points).toBeGreaterThan(600);
  });

  it('W10 Sport Climbing Lead: directional hold selection, dynos & chalk reach 15m top', () => {
    const sim = new ClimbingSimulation(makeDeck(10, 10), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
      studyPauseInRaces: false,
    });
    for (let i = 0; i < 4000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05), true);
      } else {
        if (sim.forearmPumpPct > 65) sim.shakeChalk();
        else if (sim.nextHold) sim.selectHoldDirection(sim.nextHold.lane);
        else sim.pullUp();
        sim.step(0.05);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.heightMetres).toBe(15);
    expect(sum.dynoCount).toBeGreaterThan(0);
    expect(sum.clipsCompleted).toBeGreaterThanOrEqual(4);
    expect(sum.points).toBeGreaterThan(500);
  });

  it('W11 10m Platform Diving: takeoff, tuck somersaults & Flow Rip entry across all 3 dives', () => {
    const sim = new DivingSimulation(makeDeck(11, 11), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
    });
    for (let i = 0; i < 6000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05), true);
      } else if (sim.phase === 'takeoff-spring') {
        if (Math.abs(sim.takeoffMeterPos - 0.5) < 0.25) sim.triggerTakeoff();
        sim.step(0.02);
      } else if (sim.phase === 'flight-spin') {
        expect(sim.arousalState).toBe('flow');
        const closeTucks = sim.completedSomersaults >= sim.targetSomersaults - 0.18;
        if (closeTucks && Math.abs(sim.currentAngleWrapped) <= sim.ripZoneHalfDeg * 0.7) {
          sim.openOutForEntry();
        }
        sim.step(0.015, !closeTucks);
      } else if (sim.phase === 'dive-feedback') {
        sim.continueAfterDive();
      } else {
        sim.step(0.05);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.dives).toHaveLength(3);
    expect(sum.totalDivePoints).toBeGreaterThan(200);
    expect(sum.points).toBeGreaterThan(600);
  });

  it('W12 Triathlon Finale: beats Ross Clark (#15) with fast+correct transitions and triggers concession', () => {
    const sim = new TriathlonSimulation(makeDeck(12, 12), {
      presetId: 'arcade',
      adaptiveTimingEnabled: false,
      studyPauseInRaces: false,
    });
    for (let i = 0; i < 6000 && sim.phase !== 'finished'; i++) {
      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        advanceFocusAndAnswer(sim, () => sim.step(0.05), true, i === 0);
      } else {
        if (i % 10 === 0) sim.kickBurst();
        sim.step(0.05);
      }
    }
    expect(sim.phase).toBe('finished');
    const sum = sim.getSummary();
    expect(sum.rossDefeated).toBe(true);
    expect(sum.coachQuote).toBe(ROSS_CONCESSION);
    expect(sum.points).toBeGreaterThan(800);
  });
});
