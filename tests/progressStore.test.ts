import { describe, expect, it } from 'vitest';
import {
  buildDodecathlonRadarData,
  buildLearningReportCsv,
  buildLearningReportJson,
  computeCompletionCode,
  computeMedalTally,
  createDefaultProgress,
  loadProgress,
  PROGRESS_STORAGE_KEY,
  recordEventSession,
  saveProgress,
  switchActiveCourse,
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

  it('tracks SPX100 independently, upgrades code on Ross defeat, builds 12-axis radar, and migrates v1 state', () => {
    const store = memoryStorage();
    let state = createDefaultProgress();
    state = { ...state, nickname: 'CoastKid' };

    state = recordEventSession(
      state,
      {
        timestampIso: '2026-12-03T07:00:00Z',
        course: 'SPX101',
        eventId: 'triathlon-finale',
        eventName: 'Coastal-to-Stadium Triathlon Finale',
        week: 12,
        points: 1000,
        medal: 'gold',
        markLabel: '74.10s (-5.40s vs Ross #15)',
        reviews: [],
      },
      undefined,
      true
    );

    expect(state.courses.SPX101.rossDefeated).toBe(true);
    expect(state.courses.SPX100.rossDefeated).toBe(false);
    expect(computeCompletionCode(state, 'SPX101')).toMatch(
      /^PODIUM-SPX101GOLD-COAS-1000-\d{4}$/
    );

    state = switchActiveCourse(state, 'SPX100');
    expect(computeMedalTally(state, 'SPX100').completedEvents).toBe(0);
    state = recordEventSession(state, {
      timestampIso: '2026-12-03T07:05:00Z',
      course: 'SPX100',
      eventId: 'sprint-100m',
      eventName: '100m Sprint',
      week: 1,
      points: 920,
      medal: 'gold',
      markLabel: '10.18s',
      reviews: [],
    });
    expect(computeMedalTally(state, 'SPX100').totalPoints).toBe(920);
    expect(computeMedalTally(state, 'SPX101').totalPoints).toBe(1000);

    const radar = buildDodecathlonRadarData(state, 'SPX101');
    expect(radar).toHaveLength(12);
    expect(radar[11].points).toBe(1000);
    expect(radar[11].medal).toBe('gold');

    // Legacy v1 migration -> v2
    store.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        nickname: 'LegacyAthlete',
        eventBests: {
          'air-rifle-10m': {
            eventId: 'air-rifle-10m',
            bestPoints: 890,
            bestMedal: 'silver',
            bestMarkLabel: '98.4',
            attempts: 1,
            updatedAtIso: '2026-12-03T01:00:00Z',
          },
        },
        learningLog: [],
      })
    );
    const migrated = loadProgress(store);
    expect(migrated.version).toBe(2);
    expect(migrated.courses.SPX101.eventBests['air-rifle-10m']?.bestPoints).toBe(890);
    expect(migrated.courses.SPX100.eventBests['air-rifle-10m']).toBeUndefined();
  });
});
