import spx100W01 from '../../../content/approved-packs/spx100-w01-movement-and-professional-roles.json';
import spx100W02 from '../../../content/approved-packs/spx100-w02-measuring-activity.json';
import spx100W03 from '../../../content/approved-packs/spx100-w03-movement-guidelines.json';
import spx100W04 from '../../../content/approved-packs/spx100-w04-initial-consultation.json';
import spx100W05 from '../../../content/approved-packs/spx100-w05-activity-and-prevention.json';
import spx100W06 from '../../../content/approved-packs/spx100-w06-sedentary-behaviour.json';
import spx100W07 from '../../../content/approved-packs/spx100-w07-behaviour-change.json';
import spx100W08 from '../../../content/approved-packs/spx100-w08-social-determinants.json';
import spx100W09 from '../../../content/approved-packs/spx100-w09-movement-equity.json';
import spx100W10 from '../../../content/approved-packs/spx100-w10-behaviour-change-models.json';
import spx100W11 from '../../../content/approved-packs/spx100-w11-lifespan-and-inclusion.json';
import spx100W12 from '../../../content/approved-packs/spx100-w12-integrated-programming.json';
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

export type CourseCode = 'SPX101' | 'SPX100';
export const COURSE_CODES: readonly CourseCode[] = ['SPX101', 'SPX100'];

export const COURSE_INFO = Object.freeze({
  SPX101: {
    code: 'SPX101' as CourseCode,
    name: 'Introduction to Sport and Exercise Science',
    precinct: 'Sunshine Coast Sporting Precinct',
    weeks: 12,
  },
  SPX100: {
    code: 'SPX100' as CourseCode,
    name: 'Physical Activity and Health',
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

export const SPX100_PACKS: readonly QuestionPack[] = Object.freeze([
  assertValidPack(spx100W01, 'spx100-w01-movement-and-professional-roles'),
  assertValidPack(spx100W02, 'spx100-w02-measuring-activity'),
  assertValidPack(spx100W03, 'spx100-w03-movement-guidelines'),
  assertValidPack(spx100W04, 'spx100-w04-initial-consultation'),
  assertValidPack(spx100W05, 'spx100-w05-activity-and-prevention'),
  assertValidPack(spx100W06, 'spx100-w06-sedentary-behaviour'),
  assertValidPack(spx100W07, 'spx100-w07-behaviour-change'),
  assertValidPack(spx100W08, 'spx100-w08-social-determinants'),
  assertValidPack(spx100W09, 'spx100-w09-movement-equity'),
  assertValidPack(spx100W10, 'spx100-w10-behaviour-change-models'),
  assertValidPack(spx100W11, 'spx100-w11-lifespan-and-inclusion'),
  assertValidPack(spx100W12, 'spx100-w12-integrated-programming'),
]);

export function getPacksForCourse(course: CourseCode): readonly QuestionPack[] {
  return course === 'SPX100' ? SPX100_PACKS : SPX101_PACKS;
}

export function getWeekPack(week: number, course: CourseCode = 'SPX101'): QuestionPack {
  const pack = getPacksForCourse(course)[week - 1];
  if (!pack) {
    throw new RangeError(`Unknown ${course} week ${week}`);
  }
  return pack;
}

export function getPackById(packId: string): QuestionPack | undefined {
  return [...SPX101_PACKS, ...SPX100_PACKS].find((p) => p.packId === packId);
}
