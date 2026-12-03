import { describe, expect, it } from 'vitest';
import { getWeekPack } from '../src/shared/content/packRegistry';
import { createSeededRng } from '../src/shared/content/question-schema';
import {
  HURDLE_CRASH_PENALTY_SEC,
  HurdlesSimulation,
} from '../src/shared/rules/hurdlesPhysics';
import { QuestionDeck } from '../src/shared/rules/questionDeck';
import { scoreHurdlesPoints } from '../src/shared/rules/scoring';

function advanceUntil(sim: HurdlesSimulation, predicate: () => boolean, maxSteps = 2000): void {
  for (let i = 0; i < maxSteps && !predicate(); i++) {
    sim.step(0.02);
  }
}

describe('110m Hurdles physics & learning loop', () => {
  it('protects reading period, snaps fast+correct hurdles cleanly, and penalises toppled hurdles', () => {
    const deck = new QuestionDeck(getWeekPack(4), createSeededRng(7));
    const sim = new HurdlesSimulation(
      deck,
      { presetId: 'standard', adaptiveTimingEnabled: false, studyPauseInRaces: false },
      createSeededRng(11)
    );

    // Advance through countdown into running
    advanceUntil(sim, () => sim.phase === 'running', 300);
    expect(sim.phase).toBe('running');

    // Approach Hurdle 1 -> focus-reading locks answers
    advanceUntil(sim, () => sim.phase === 'focus-reading', 400);
    expect(sim.phase).toBe('focus-reading');
    const q1 = sim.activeQuestion!;
    expect(sim.submitAnswer(q1.question.correctOptionId).accepted).toBe(false);

    // Finish reading period -> focus-answering allows fast snap clearance
    advanceUntil(sim, () => sim.phase === 'focus-answering', 250);
    const vBeforeSnap = sim.velocityMs;
    expect(sim.submitAnswer(q1.question.correctOptionId).accepted).toBe(true);
    expect(sim.phase).toBe('hurdle-clear');
    expect(sim.splits[0].outcome).toBe('snap');
    expect(sim.velocityMs).toBeGreaterThan(vBeforeSnap);
    expect(sim.penaltySec).toBe(0);

    // Approach Hurdle 2 -> answer incorrectly -> hurdle topples with +0.80s penalty
    advanceUntil(sim, () => sim.phase === 'focus-answering', 400);
    const q2 = sim.activeQuestion!;
    const wrongOpt = q2.options.find((o) => o.id !== q2.question.correctOptionId)!;
    expect(sim.submitAnswer(wrongOpt.id).accepted).toBe(true);
    expect(sim.phase).toBe('hurdle-crash');
    expect(sim.hurdles[1].knocked).toBe(true);
    expect(sim.splits[1].outcome).toBe('hit');
    expect(sim.penaltySec).toBeCloseTo(HURDLE_CRASH_PENALTY_SEC, 2);

    // Answer hurdles 3..8 quickly & finish race
    while (sim.phase !== 'finished') {
      sim.step(0.02);
      if (sim.phase === 'focus-answering' && sim.activeQuestion) {
        sim.submitAnswer(sim.activeQuestion.question.correctOptionId);
      }
      if (sim.canDipNow) sim.triggerFinishDip();
    }

    const summary = sim.getResultSummary();
    expect(summary.splits).toHaveLength(8);
    expect(summary.snappedCount).toBe(7);
    expect(summary.knockedCount).toBe(1);
    expect(summary.penaltySec).toBeCloseTo(0.80, 2);
    expect(summary.points).toBe(scoreHurdlesPoints(summary.officialTimeSec));
    expect(summary.points).toBeGreaterThan(700);
  });
});
