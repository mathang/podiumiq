import type { CourseCode } from '../content/packRegistry';
import { DODECATHLON_EVENTS, type EventId } from '../rules/dodecathlonEvents';
import type { QuestionAnswerReview } from '../rules/learningFeedback';
import type { MedalTier } from '../rules/scoring';
import type { TimingPresetId } from '../rules/timing';
import type { StorageLike } from '../rules/questionDeck';

export type AthleteModelId = 'river' | 'sky';
export type GraphicsQuality = 'high' | 'low';

export const KIT_PALETTES = [
  { id: 'suncoast-teal', name: 'SunCoast Teal', primary: '#14b8a6', accent: '#fbbf24' },
  { id: 'coral-flare', name: 'Coral Flare', primary: '#f26b58', accent: '#fde68a' },
  { id: 'unisc-cobalt', name: 'UniSC Cobalt', primary: '#2563eb', accent: '#facc15' },
  { id: 'eucalyptus-mint', name: 'Eucalyptus Mint', primary: '#10b981', accent: '#f8fafc' },
  { id: 'petrol-gold', name: 'Petrol & Gold', primary: '#1e3a5f', accent: '#f59e0b' },
] as const;

export const HAIR_PALETTES = [
  { id: 'obsidian', name: 'Obsidian', hex: '#201916' },
  { id: 'chestnut', name: 'Chestnut', hex: '#503023' },
  { id: 'copper', name: 'Copper', hex: '#ad612f' },
  { id: 'sun-blond', name: 'Sun Blond', hex: '#e6ba69' },
  { id: 'silver', name: 'Silver', hex: '#d8d4d2' },
] as const;

export interface EventBestRecord {
  readonly eventId: EventId;
  readonly bestPoints: number;
  readonly bestMedal: MedalTier;
  readonly bestMarkLabel: string;
  readonly attempts: number;
  readonly pbHurdlesSplitsSec?: readonly number[];
  readonly updatedAtIso: string;
}

export interface LearningSessionEntry {
  readonly timestampIso: string;
  readonly course?: CourseCode;
  readonly eventId: EventId;
  readonly eventName: string;
  readonly week: number;
  readonly points: number;
  readonly medal: MedalTier;
  readonly markLabel: string;
  readonly reviews: readonly QuestionAnswerReview[];
}

export interface CourseCampaignState {
  eventBests: Partial<Record<EventId, EventBestRecord>>;
  learningLog: LearningSessionEntry[];
  rossDefeated: boolean;
}

export interface PlayerSettings {
  timingPreset: TimingPresetId;
  adaptiveTimingEnabled: boolean;
  studyPauseInRaces: boolean;
  graphicsQuality: GraphicsQuality;
  reducedMotion: boolean;
  muted: boolean;
  cameraIndex: number;
}

export interface PlayerProgressState {
  version: 2;
  activeCourse: CourseCode;
  nickname: string;
  athleteModel: AthleteModelId;
  kitPaletteId: string;
  hairPaletteId: string;
  bibNumber: number;
  settings: PlayerSettings;
  courses: Record<CourseCode, CourseCampaignState>;
  /** Convenience mirrors of activeCourse for legacy callers & exports */
  eventBests: Partial<Record<EventId, EventBestRecord>>;
  learningLog: LearningSessionEntry[];
}

export const PROGRESS_STORAGE_KEY = 'podiumiq.progress.v1';

const MEDAL_RANK: Record<MedalTier, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

function emptyCourseState(): CourseCampaignState {
  return { eventBests: {}, learningLog: [], rossDefeated: false };
}

export function createDefaultProgress(): PlayerProgressState {
  const spx101 = emptyCourseState();
  return {
    version: 2,
    activeCourse: 'SPX101',
    nickname: 'SunCoast',
    athleteModel: 'river',
    kitPaletteId: 'suncoast-teal',
    hairPaletteId: 'chestnut',
    bibNumber: 24,
    settings: {
      timingPreset: 'standard',
      adaptiveTimingEnabled: true,
      studyPauseInRaces: false,
      graphicsQuality: 'high',
      reducedMotion: false,
      muted: false,
      cameraIndex: 0,
    },
    courses: {
      SPX101: spx101,
      SPX100: emptyCourseState(),
    },
    eventBests: spx101.eventBests,
    learningLog: spx101.learningLog,
  };
}

export function sanitiseNickname(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9 _-]/g, '').trim().slice(0, 14);
  return cleaned || 'SunCoast';
}

function syncActiveCourseMirrors(state: PlayerProgressState): PlayerProgressState {
  const active = state.courses[state.activeCourse];
  return {
    ...state,
    eventBests: active.eventBests,
    learningLog: active.learningLog,
  };
}

export function loadProgress(storage?: StorageLike): PlayerProgressState {
  const fallback = createDefaultProgress();
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return fallback;
    const raw = store.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || (parsed.version !== 1 && parsed.version !== 2)) return fallback;

    const activeCourse: CourseCode = parsed.activeCourse === 'SPX100' ? 'SPX100' : 'SPX101';

    let courses: Record<CourseCode, CourseCampaignState>;
    if (parsed.version === 1) {
      courses = {
        SPX101: {
          eventBests: (parsed.eventBests as CourseCampaignState['eventBests']) ?? {},
          learningLog: Array.isArray(parsed.learningLog)
            ? (parsed.learningLog as LearningSessionEntry[]).slice(-60)
            : [],
          rossDefeated: false,
        },
        SPX100: emptyCourseState(),
      };
    } else {
      const rawCourses = parsed.courses as Partial<Record<CourseCode, Partial<CourseCampaignState>>> | undefined;
      courses = {
        SPX101: {
          eventBests: rawCourses?.SPX101?.eventBests ?? {},
          learningLog: Array.isArray(rawCourses?.SPX101?.learningLog)
            ? rawCourses!.SPX101!.learningLog!.slice(-60)
            : [],
          rossDefeated: Boolean(rawCourses?.SPX101?.rossDefeated),
        },
        SPX100: {
          eventBests: rawCourses?.SPX100?.eventBests ?? {},
          learningLog: Array.isArray(rawCourses?.SPX100?.learningLog)
            ? rawCourses!.SPX100!.learningLog!.slice(-60)
            : [],
          rossDefeated: Boolean(rawCourses?.SPX100?.rossDefeated),
        },
      };
    }

    const base: PlayerProgressState = {
      version: 2,
      activeCourse,
      nickname: sanitiseNickname(String(parsed.nickname ?? fallback.nickname)),
      athleteModel: parsed.athleteModel === 'sky' ? 'sky' : 'river',
      kitPaletteId: KIT_PALETTES.some((k) => k.id === parsed.kitPaletteId)
        ? String(parsed.kitPaletteId)
        : fallback.kitPaletteId,
      hairPaletteId: HAIR_PALETTES.some((h) => h.id === parsed.hairPaletteId)
        ? String(parsed.hairPaletteId)
        : fallback.hairPaletteId,
      bibNumber:
        typeof parsed.bibNumber === 'number' && parsed.bibNumber >= 1 && parsed.bibNumber <= 99
          ? Math.round(parsed.bibNumber)
          : fallback.bibNumber,
      settings: {
        ...fallback.settings,
        ...((parsed.settings as Partial<PlayerSettings>) ?? {}),
      },
      courses,
      eventBests: {},
      learningLog: [],
    };
    return syncActiveCourseMirrors(base);
  } catch {
    return fallback;
  }
}

export function saveProgress(state: PlayerProgressState, storage?: StorageLike): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Gracefully continue in-memory if browser storage is disabled.
  }
}

export function switchActiveCourse(
  state: PlayerProgressState,
  course: CourseCode
): PlayerProgressState {
  return syncActiveCourseMirrors({ ...state, activeCourse: course });
}

export function recordEventSession(
  state: PlayerProgressState,
  entry: LearningSessionEntry,
  pbHurdlesSplitsSec?: readonly number[],
  rossDefeatedNow = false
): PlayerProgressState {
  const course = entry.course ?? state.activeCourse;
  const cState = state.courses[course];
  const prev = cState.eventBests[entry.eventId];
  const isHigherPoints = !prev || entry.points >= prev.bestPoints;
  const bestMedal =
    prev && MEDAL_RANK[prev.bestMedal] > MEDAL_RANK[entry.medal] ? prev.bestMedal : entry.medal;

  const updatedBest: EventBestRecord = {
    eventId: entry.eventId,
    bestPoints: prev ? Math.max(prev.bestPoints, entry.points) : entry.points,
    bestMedal,
    bestMarkLabel: isHigherPoints ? entry.markLabel : prev!.bestMarkLabel,
    attempts: (prev?.attempts ?? 0) + 1,
    pbHurdlesSplitsSec:
      pbHurdlesSplitsSec && isHigherPoints ? [...pbHurdlesSplitsSec] : prev?.pbHurdlesSplitsSec,
    updatedAtIso: entry.timestampIso,
  };

  const nextCourse: CourseCampaignState = {
    eventBests: { ...cState.eventBests, [entry.eventId]: updatedBest },
    learningLog: [...cState.learningLog.slice(-59), { ...entry, course }],
    rossDefeated: cState.rossDefeated || rossDefeatedNow,
  };

  return syncActiveCourseMirrors({
    ...state,
    courses: { ...state.courses, [course]: nextCourse },
  });
}

export function computeMedalTally(
  state: PlayerProgressState,
  course: CourseCode = state.activeCourse
): {
  gold: number;
  silver: number;
  bronze: number;
  completedEvents: number;
  totalPoints: number;
} {
  let gold = 0;
  let silver = 0;
  let bronze = 0;
  let completedEvents = 0;
  let totalPoints = 0;
  const bests = state.courses[course].eventBests;

  for (const ev of DODECATHLON_EVENTS) {
    const rec = bests[ev.id];
    if (!rec) continue;
    completedEvents++;
    totalPoints += rec.bestPoints;
    if (rec.bestMedal === 'gold') gold++;
    else if (rec.bestMedal === 'silver') silver++;
    else if (rec.bestMedal === 'bronze') bronze++;
  }
  return { gold, silver, bronze, completedEvents, totalPoints };
}

export interface RadarDatum {
  readonly week: number;
  readonly shortName: string;
  readonly points: number;
  readonly pct: number;
  readonly medal: MedalTier;
}

export function buildDodecathlonRadarData(
  state: PlayerProgressState,
  course: CourseCode = state.activeCourse
): RadarDatum[] {
  const bests = state.courses[course].eventBests;
  return DODECATHLON_EVENTS.map((ev) => {
    const rec = bests[ev.id];
    const points = rec?.bestPoints ?? 0;
    return {
      week: ev.week,
      shortName: ev.shortName,
      points,
      pct: Math.min(1, points / 1000),
      medal: rec?.bestMedal ?? 'none',
    };
  });
}

export function computeCompletionCode(
  state: PlayerProgressState,
  course: CourseCode = state.activeCourse
): string {
  const tally = computeMedalTally(state, course);
  const cState = state.courses[course];
  const answered = cState.learningLog.reduce((acc, e) => acc + e.reviews.length, 0);
  const correct = cState.learningLog.reduce(
    (acc, e) => acc + e.reviews.filter((r) => r.answer.status === 'correct').length,
    0
  );
  const cleanNick = state.nickname.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'SUN';
  const checksum = ((tally.totalPoints * 7 + correct * 13 + answered * 3) % 9000 + 1000).toString(10);
  const courseTag = cState.rossDefeated ? `${course}GOLD` : course;
  return `PODIUM-${courseTag}-${cleanNick}-${tally.totalPoints}-${checksum}`;
}

function csvEscape(cell: unknown): string {
  const raw = String(cell ?? '');
  const formulaSafe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function buildLearningReportCsv(
  state: PlayerProgressState,
  course: CourseCode = state.activeCourse
): string {
  const headers = [
    'timestamp_iso',
    'course',
    'nickname',
    'event_name',
    'week',
    'event_points',
    'medal',
    'mark',
    'question_id',
    'topic',
    'status',
    'chosen_option',
    'correct_option',
    'response_time_ms',
    'speed_score',
    'rationale',
    'source_ref',
  ];

  const rows: string[] = [headers.map(csvEscape).join(',')];
  for (const session of state.courses[course].learningLog) {
    for (const r of session.reviews) {
      rows.push(
        [
          session.timestampIso,
          session.course ?? course,
          state.nickname,
          session.eventName,
          session.week,
          session.points,
          session.medal,
          session.markLabel,
          r.questionId,
          r.topic,
          r.answer.status,
          r.answer.selectedOptionText ?? '(No answer)',
          r.correctOptionText,
          r.responseTimeMs ?? '',
          r.speedScore.toFixed(2),
          r.answer.reason,
          r.sourceRef,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }
  return rows.join('\n');
}

export function buildLearningReportJson(
  state: PlayerProgressState,
  course: CourseCode = state.activeCourse
): string {
  const tally = computeMedalTally(state, course);
  const cState = state.courses[course];
  return JSON.stringify(
    {
      game: 'PodiumIQ: The 12-Event Games',
      course,
      nickname: state.nickname,
      rossDefeated: cState.rossDefeated,
      completionCode: computeCompletionCode(state, course),
      tally,
      eventBests: cState.eventBests,
      learningLog: cState.learningLog,
      exportedAtIso: new Date().toISOString(),
    },
    null,
    2
  );
}
