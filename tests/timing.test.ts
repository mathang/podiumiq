import { describe, expect, it } from 'vitest';
import {
  adaptiveQuestionWindowMs,
  createAdaptiveQuestionTimingState,
  updateAdaptiveQuestionTiming,
} from '../src/shared/rules/adaptiveQuestionTiming';
import { computeSpeedScore, TIMING_PRESETS } from '../src/shared/rules/timing';

describe('Timing presets and adaptive question window', () => {
  it('computes speed score bounded in [0, 1]', () => {
    expect(computeSpeedScore(2000, 2000, 12000)).toBe(1);
    expect(computeSpeedScore(7000, 2000, 12000)).toBeCloseTo(0.5, 5);
    expect(computeSpeedScore(12000, 2000, 12000)).toBe(0);
    expect(computeSpeedScore(15000, 2000, 12000)).toBe(0);
  });

  it('adapts timing upwards on mistakes and faster after 3 quick correct answers', () => {
    let state = createAdaptiveQuestionTimingState();
    expect(state.pacePercent).toBe(100);

    state = updateAdaptiveQuestionTiming(
      state,
      { optionId: 'a', acceptedTimeMs: 4000, isCorrect: false, locked: true },
      2000,
      12000
    );
    expect(state.pacePercent).toBe(120);
    expect(adaptiveQuestionWindowMs(12000, 2000, state)).toBe(14000);

    for (let i = 0; i < 3; i++) {
      state = updateAdaptiveQuestionTiming(
        state,
        { optionId: 'a', acceptedTimeMs: 3000, isCorrect: true, locked: true },
        2000,
        12000
      );
    }
    expect(state.pacePercent).toBe(110);
    expect(TIMING_PRESETS.untimed.untimed).toBe(true);
  });
});
