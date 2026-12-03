import w01PackJson from '../../../content/approved-packs/spx101-w01-professional-practice.json';
import w02PackJson from '../../../content/approved-packs/spx101-w02-apss-screening.json';
import w03PackJson from '../../../content/approved-packs/spx101-w03-coaching-science.json';
import w04PackJson from '../../../content/approved-packs/spx101-w04-biomechanics.json';
import w05PackJson from '../../../content/approved-packs/spx101-w05-measurement-quality.json';
import w06PackJson from '../../../content/approved-packs/spx101-w06-cardiorespiratory-physiology.json';
import w07PackJson from '../../../content/approved-packs/spx101-w07-physiology-2.json';
import w08PackJson from '../../../content/approved-packs/spx101-w08-practice-reflection.json';
import w09PackJson from '../../../content/approved-packs/spx101-w09-performance-analysis.json';
import w10PackJson from '../../../content/approved-packs/spx101-w10-training-principles.json';
import w11PackJson from '../../../content/approved-packs/spx101-w11-sport-exercise-psychology.json';
import w12PackJson from '../../../content/approved-packs/spx101-w12-careers.json';
import { type QuestionPack, validateQuestionPack } from './question-schema';

export const COURSE_INFO = Object.freeze({
  SPX101: {
    code: 'SPX101',
    name: 'Introduction to Sport and Exercise Science',
    precinct: 'Sunshine Coast Sporting Precinct',
    weeks: 12,
  },
});

function assertValidPack(raw: unknown, label: string): QuestionPack {
  const result = validateQuestionPack(raw);
  if (!result.valid) {
    throw new Error(`Bundled pack "${label}" failed validation:\n${result.errors.join('\n')}`);
  }
  return raw as QuestionPack;
}

export const SPX101_PACKS: readonly QuestionPack[] = Object.freeze([
  assertValidPack(w01PackJson, 'spx101-w01-professional-practice'),
  assertValidPack(w02PackJson, 'spx101-w02-apss-screening'),
  assertValidPack(w03PackJson, 'spx101-w03-coaching-science'),
  assertValidPack(w04PackJson, 'spx101-w04-biomechanics'),
  assertValidPack(w05PackJson, 'spx101-w05-measurement-quality'),
  assertValidPack(w06PackJson, 'spx101-w06-cardiorespiratory-physiology'),
  assertValidPack(w07PackJson, 'spx101-w07-physiology-2'),
  assertValidPack(w08PackJson, 'spx101-w08-practice-reflection'),
  assertValidPack(w09PackJson, 'spx101-w09-performance-analysis'),
  assertValidPack(w10PackJson, 'spx101-w10-training-principles'),
  assertValidPack(w11PackJson, 'spx101-w11-sport-exercise-psychology'),
  assertValidPack(w12PackJson, 'spx101-w12-careers'),
]);

export function getWeekPack(week: number): QuestionPack {
  const pack = SPX101_PACKS[week - 1];
  if (!pack) {
    throw new RangeError(`Unknown SPX101 week ${week}`);
  }
  return pack;
}

export function getPackById(packId: string): QuestionPack | undefined {
  return SPX101_PACKS.find((p) => p.packId === packId);
}
