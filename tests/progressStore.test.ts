import { describe, expect, it } from 'vitest';
import {
  buildLearningReportCsv,
  buildLearningReportJson,
  computeCompletionCode,
  computeMedalTally,
  createDefaultProgress,
  loadProgress,
  recordEventSession,
  saveProgress,
} from '../src/shared/storage/progressStore';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Progress persistence, medals, completion codes & CSV/JSON export', () => {
  it('saves best medals, prevents CSV formula injection, and builds deterministic verification code', () => {
    const store = memoryStorage();
    let state = createDefaultProgress();
    state = { ...state, nickname: 'CoastKid' };

    state = recordEventSession(
      state,
      {
        timestampIso: '2026-12-03T06:00:00Z',
        eventId: 'hurdles-110m',
        eventName: '110m Hurdles',
        week: 4,
        points: 965,
        medal: 'gold',
        markLabel: '13.92s',
        reviews: [
          {
            questionId: 'q1',
            week: 4,
            topic: 'Kinematics',
            questionStem: 'Test stem',
            correctOptionId: 'a',
            correctOptionText: '=SUM(A1)',
            explanation: 'Angles describe kinematics.',
            sourceRef: 'W04',
            answer: {
              status: 'correct',
              selectedOptionId: 'a',
              selectedOptionText: '=SUM(A1)',
              reason: 'Angles describe kinematics.',
            },
            responseTimeMs: 3100,
            speedScore: 0.89,
          },
        ],
      },
      [2.1, 3.2, 4.3, 5.4, 6.5, 7.6, 8.7, 9.8, 13.92]
    );

    saveProgress(state, store);
    const loaded = loadProgress(store);
    expect(loaded.eventBests['hurdles-110m']?.bestMedal).toBe('gold');

    const tally = computeMedalTally(loaded);
    expect(tally.gold).toBe(1);
    expect(tally.totalPoints).toBe(965);

    const code = computeCompletionCode(loaded);
    expect(code).toMatch(/^PODIUM-SPX101-COAS-965-\d{4}$/);

    const csv = buildLearningReportCsv(loaded);
    expect(csv).toContain("\"'=SUM(A1)\"");
    const json = JSON.parse(buildLearningReportJson(loaded));
    expect(json.completionCode).toBe(code);
  });
});
