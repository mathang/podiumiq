export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export type TimingPresetId = 'arcade' | 'standard' | 'extended' | 'untimed';

export interface TimingPreset {
  readonly id: TimingPresetId;
  readonly label: string;
  readonly readingMs: number;
  readonly answerWindowMs: number;
  readonly untimed: boolean;
  readonly description: string;
}

export const TIMING_PRESETS: Readonly<Record<TimingPresetId, TimingPreset>> = Object.freeze({
  arcade: {
    id: 'arcade',
    label: 'Arcade',
    readingMs: 1500,
    answerWindowMs: 9000,
    untimed: false,
    description: '1.5 s reading lock, 7.5 s brisk answer window',
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    readingMs: 2000,
    answerWindowMs: 12000,
    untimed: false,
    description: '2.0 s reading lock, 10.0 s balanced answer window',
  },
  extended: {
    id: 'extended',
    label: 'Extended Reading',
    readingMs: 3500,
    answerWindowMs: 16000,
    untimed: false,
    description: '3.5 s reading lock, 12.5 s calm answer window',
  },
  untimed: {
    id: 'untimed',
    label: 'Untimed Practice',
    readingMs: 2000,
    answerWindowMs: 60000,
    untimed: true,
    description: '2.0 s reading lock, accuracy drives physics without time penalty',
  },
});

export interface PlayerAnswerRecord {
  readonly optionId: string;
  readonly acceptedTimeMs: number;
  readonly isCorrect: boolean;
  readonly locked: true;
}

/**
 * Normalised speed score S in [0, 1]:
 * S = 1 immediately after readingMs; S = 0 at answerWindowMs.
 */
export function computeSpeedScore(
  acceptedTimeMs: number,
  readingMs: number,
  answerWindowMs: number
): number {
  if (answerWindowMs <= readingMs) {
    return 1;
  }
  const raw = 1 - (acceptedTimeMs - readingMs) / (answerWindowMs - readingMs);
  return clamp(raw, 0, 1);
}
