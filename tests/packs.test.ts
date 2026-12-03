import { describe, expect, it } from 'vitest';
import { getWeekPack, SPX101_PACKS } from '../src/shared/content/packRegistry';
import { createSeededRng, validateQuestionPack } from '../src/shared/content/question-schema';
import { DODECATHLON_EVENTS } from '../src/shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../src/shared/rules/questionDeck';

describe('SPX101 question packs & 12-event mapping', () => {
  it('validates all 12 SPX101 packs and maps every week 1–12', () => {
    expect(SPX101_PACKS).toHaveLength(12);
    expect(DODECATHLON_EVENTS).toHaveLength(12);
    for (let w = 1; w <= 12; w++) {
      const pack = getWeekPack(w);
      const res = validateQuestionPack(pack);
      expect(res.valid).toBe(true);
      expect(res.approvedQuestionCount).toBeGreaterThanOrEqual(20);
      expect(DODECATHLON_EVENTS[w - 1].week).toBe(w);
    }
    expect(getWeekPack(5).questions.length).toBeGreaterThanOrEqual(40);
    expect(getWeekPack(9).questions.length).toBeGreaterThanOrEqual(45);
  });

  it('draws without repeating within a full pack cycle', () => {
    const pack = getWeekPack(4);
    const deck = new QuestionDeck(pack, createSeededRng(42));
    const seen = new Set<string>();
    const total = pack.questions.filter((q) => q.status === 'approved').length;
    for (let i = 0; i < total; i++) {
      const drawn = deck.draw();
      expect(seen.has(drawn.question.id)).toBe(false);
      seen.add(drawn.question.id);
      expect(drawn.options).toHaveLength(4);
    }
  });
});
