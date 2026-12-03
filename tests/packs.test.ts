import { describe, expect, it } from 'vitest';
import { getWeekPack, SPX100_PACKS, SPX101_PACKS } from '../src/shared/content/packRegistry';
import { createSeededRng, validateQuestionPack } from '../src/shared/content/question-schema';
import { DODECATHLON_EVENTS } from '../src/shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../src/shared/rules/questionDeck';

describe('SPX101 & SPX100 question packs & 12-event mapping', () => {
  it('validates all 24 SPX101 + SPX100 packs and maps every week 1–12', () => {
    expect(SPX101_PACKS).toHaveLength(12);
    expect(SPX100_PACKS).toHaveLength(12);
    expect(DODECATHLON_EVENTS).toHaveLength(12);

    for (let w = 1; w <= 12; w++) {
      for (const course of ['SPX101', 'SPX100'] as const) {
        const pack = getWeekPack(w, course);
        const res = validateQuestionPack(pack);
        expect(res.valid, `${course} week ${w} validation failed`).toBe(true);
        expect(res.approvedQuestionCount).toBeGreaterThanOrEqual(20);
      }
      expect(DODECATHLON_EVENTS[w - 1].week).toBe(w);
      expect(DODECATHLON_EVENTS[w - 1].playableInPhase1).toBe(true);
    }
    expect(getWeekPack(5, 'SPX101').questions.length).toBeGreaterThanOrEqual(40);
    expect(getWeekPack(9, 'SPX101').questions.length).toBeGreaterThanOrEqual(45);
  });

  it('draws without repeating within a full pack cycle for both courses', () => {
    for (const course of ['SPX101', 'SPX100'] as const) {
      const pack = getWeekPack(4, course);
      const deck = new QuestionDeck(pack, createSeededRng(42));
      const seen = new Set<string>();
      const total = pack.questions.filter((q) => q.status === 'approved').length;
      for (let i = 0; i < total; i++) {
        const drawn = deck.draw();
        expect(seen.has(drawn.question.id)).toBe(false);
        seen.add(drawn.question.id);
        expect(drawn.options).toHaveLength(4);
      }
    }
  });
});
