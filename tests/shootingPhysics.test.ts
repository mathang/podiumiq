import { describe, expect, it } from 'vitest';
import { getWeekPack } from '../src/shared/content/packRegistry';
import { createSeededRng } from '../src/shared/content/question-schema';
import { QuestionDeck } from '../src/shared/rules/questionDeck';
import {
  computeShootingMeasurementQuality,
  scoreShotDecimal,
} from '../src/shared/rules/scoring';
import {
  computeWobbleProfile,
  SHOOTING_TOTAL_SHOTS,
  ShootingSimulation,
} from '../src/shared/rules/shootingPhysics';

describe('10m Air Rifle wobble scaling & Week 5 Measurement Quality lab', () => {
  it('scales sight wobble from micro (fast+correct) to heavy (wrong/slow)', () => {
    const micro = computeWobbleProfile(true, 0.9, false);
    const moderate = computeWobbleProfile(true, 0.25, false);
    const heavy = computeWobbleProfile(false, 0.95, false);

    expect(micro.tier).toBe('micro');
    expect(moderate.tier).toBe('moderate');
    expect(heavy.tier).toBe('heavy');
    expect(micro.amplitudeRings).toBeLessThan(moderate.amplitudeRings);
    expect(moderate.amplitudeRings).toBeLessThan(heavy.amplitudeRings);
    expect(micro.frequencyHz).toBeLessThan(heavy.frequencyHz);
  });

  it('scores ISSF decimal rings accurately and classifies Validity vs Reliability', () => {
    expect(scoreShotDecimal(0.02)).toBe(10.9);
    expect(scoreShotDecimal(0.45)).toBe(10.5);
    expect(scoreShotDecimal(2.5)).toBe(8.4);

    const validAndReliable = computeShootingMeasurementQuality([
      { xRings: 0.1, yRings: -0.1, score: 10.8 },
      { xRings: -0.2, yRings: 0.2, score: 10.6 },
      { xRings: 0.15, yRings: 0.1, score: 10.7 },
      { xRings: -0.1, yRings: -0.15, score: 10.7 },
      { xRings: 0.05, yRings: 0.05, score: 10.8 },
    ]);
    expect(validAndReliable.classification).toBe('Valid & Reliable');

    const systematicBias = computeShootingMeasurementQuality([
      { xRings: 2.1, yRings: 2.0, score: 8.0 },
      { xRings: 2.2, yRings: 2.1, score: 7.9 },
      { xRings: 2.0, yRings: 1.9, score: 8.1 },
      { xRings: 2.15, yRings: 2.05, score: 7.9 },
      { xRings: 2.05, yRings: 2.0, score: 8.0 },
    ]);
    expect(systematicBias.classification).toBe('Reliable but Biased (Systematic Error)');

    const randomError = computeShootingMeasurementQuality([
      { xRings: -3.2, yRings: 0.1, score: 7.7 },
      { xRings: 3.1, yRings: -0.2, score: 7.8 },
      { xRings: 0.1, yRings: 3.2, score: 7.7 },
      { xRings: -0.1, yRings: -3.1, score: 7.8 },
      { xRings: 0.0, yRings: 0.0, score: 10.9 },
    ]);
    expect(randomError.classification).toBe('Valid Mean but Low Reliability (Random Error)');
  });

  it('completes a full 5-shot series enforcing reading lock and between-shot feedback', () => {
    const deck = new QuestionDeck(getWeekPack(5), createSeededRng(5));
    const sim = new ShootingSimulation(
      deck,
      { presetId: 'standard', adaptiveTimingEnabled: false },
      createSeededRng(99)
    );

    for (let s = 1; s <= SHOOTING_TOTAL_SHOTS; s++) {
      expect(sim.phase).toBe('focus-reading');
      expect(sim.submitAnswer(sim.activeQuestion!.question.correctOptionId).accepted).toBe(false);

      while (sim.phase === 'focus-reading') sim.step(0.05);
      expect(sim.phase).toBe('focus-answering');
      const ok = s !== 2;
      const chosen = ok
        ? sim.activeQuestion!.question.correctOptionId
        : sim.activeQuestion!.options.find((o) => o.id !== sim.activeQuestion!.question.correctOptionId)!.id;
      expect(sim.submitAnswer(chosen).accepted).toBe(true);
      expect(sim.phase).toBe('aiming');
      if (!ok) expect(sim.currentWobble?.tier).toBe('heavy');
      else expect(sim.currentWobble?.tier).toBe('micro');

      sim.step(0.05, 0, 0, true);
      const fired = sim.fireShot();
      expect(fired?.shotNumber).toBe(s);
      expect(sim.phase).toBe('shot-feedback');
      sim.continueAfterShot();
    }

    expect(sim.phase).toBe('finished');
    const summary = sim.getResultSummary();
    expect(summary.shots).toHaveLength(5);
    expect(summary.reviews).toHaveLength(5);
  });
});
