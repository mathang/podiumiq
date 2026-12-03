import type { MedalThresholds } from './dodecathlonEvents';
import { clamp } from './timing';

export type MedalTier = 'gold' | 'silver' | 'bronze' | 'none';

/** World Athletics 100m Sprint: 25.4347 * (18 - T)^1.81 */
export function scoreSprintPoints(timeSec: number): number {
  const delta = Math.max(0, 18.0 - timeSec);
  return clamp(Math.round(25.4347 * Math.pow(delta, 1.81)), 0, 1200);
}

/** Kayak Slalom: 50s -> 1150, 72s -> 650 */
export function scoreSlalomPoints(totalTimeSec: number): number {
  const norm = clamp((86 - totalTimeSec) / 38, 0, 1.15);
  return clamp(Math.round(norm * 1000), 0, 1180);
}

/** World Athletics Javelin: 10.14 * (D - 7)^1.08 */
export function scoreJavelinPoints(distanceMetres: number): number {
  const delta = Math.max(0, distanceMetres - 7);
  return clamp(Math.round(10.14 * Math.pow(delta, 1.08)), 0, 1180);
}

/** World Athletics Decathlon 110m Hurdles: 5.74352 * (28.5 - T)^1.92 */
export function scoreHurdlesPoints(timeSec: number): number {
  const delta = Math.max(0, 28.5 - timeSec);
  return clamp(Math.round(5.74352 * Math.pow(delta, 1.92)), 0, 1250);
}

/** ISSF 10m Air Rifle decimal score per shot: 10.9 centre bullseye down to 0.0. */
export function scoreShotDecimal(radialErrorRings: number): number {
  if (!Number.isFinite(radialErrorRings) || radialErrorRings < 0) return 0;
  if (radialErrorRings <= 0.05) return 10.9;
  const raw = 10.95 - radialErrorRings;
  if (raw < 0.05) return 0;
  return clamp(Math.floor(raw * 10) / 10, 0, 10.9);
}

/** Maps a 5-shot decimal total (0.0 to 54.5) onto the 1,150-point scale. */
export function scoreShootingPoints(totalDecimalScore: number): number {
  if (totalDecimalScore <= 0) return 0;
  const norm = clamp(totalDecimalScore / 54.5, 0, 1);
  return clamp(Math.round(Math.pow(norm, 2.25) * 1150), 0, 1150);
}

/** 200m Freestyle Swimming: 103s -> 1080, 132s -> 650 */
export function scoreSwimmingPoints(timeSec: number): number {
  const norm = clamp((158 - timeSec) / 52, 0, 1.15);
  return clamp(Math.round(norm * 1000), 0, 1180);
}

/** Track Cycling Keirin (3 laps ~38–56s) */
export function scoreVelodromePoints(timeSec: number, placeBonus = 0): number {
  const base = clamp((62 - timeSec) / 24, 0, 1.05) * 950;
  return clamp(Math.round(base + placeBonus), 0, 1180);
}

/** Weightlifting Clean & Jerk best kg (0..205 kg) */
export function scoreWeightliftingPoints(bestKg: number, validLifts: number): number {
  if (bestKg <= 0) return validLifts > 0 ? 320 : 120;
  const base = (bestKg / 195) * 940 + validLifts * 45;
  return clamp(Math.round(base), 0, 1180);
}

/** Épée Fencing bout (first to 5 touches, touches differential + speed) */
export function scoreFencingPoints(playerScore: number, opponentScore: number, parriesLanded: number): number {
  const diff = playerScore - opponentScore;
  const raw = 660 + diff * 68 + parriesLanded * 32 + (playerScore >= 5 ? 90 : 0);
  return clamp(Math.round(raw), 180, 1180);
}

/** Sport Climbing Lead (height up to 15m + completion time) */
export function scoreClimbingPoints(heightMetres: number, timeSec: number): number {
  const heightScore = (clamp(heightMetres, 0, 15) / 15) * 860;
  const speedBonus = heightMetres >= 15 ? clamp((52 - timeSec) * 9, 0, 260) : 0;
  return clamp(Math.round(heightScore + speedBonus), 100, 1180);
}

/** 10m Platform Diving (sum of 3 DD-weighted dive scores, max ~280) */
export function scoreDivingPoints(totalDivePoints: number): number {
  return clamp(Math.round((totalDivePoints / 260) * 1020), 0, 1180);
}

/** Triathlon Finale vs Coach Ross Clark (#15) */
export function scoreTriathlonPoints(timeSec: number, rossTimeSec: number): number {
  const margin = rossTimeSec - timeSec;
  const base = clamp((132 - timeSec) / 42, 0.25, 1.05) * 920;
  const winBonus = margin >= 0 ? 120 + Math.min(80, margin * 12) : Math.max(-140, margin * 14);
  return clamp(Math.round(base + winBonus), 150, 1200);
}

export function medalForPoints(points: number, thresholds: MedalThresholds): MedalTier {
  if (points >= thresholds.gold) return 'gold';
  if (points >= thresholds.silver) return 'silver';
  if (points >= thresholds.bronze) return 'bronze';
  return 'none';
}

export interface ShotPositionSample {
  readonly xRings: number;
  readonly yRings: number;
  readonly score: number;
}

export type MeasurementClassification =
  | 'Valid & Reliable'
  | 'Reliable but Biased (Systematic Error)'
  | 'Valid Mean but Low Reliability (Random Error)'
  | 'Low Validity & Low Reliability';

export interface ShootingMeasurementQualityReport {
  readonly shotCount: number;
  readonly meanX: number;
  readonly meanY: number;
  readonly systematicBiasRings: number;
  readonly meanRadialError: number;
  readonly groupSpreadSD: number;
  readonly typicalErrorRings: number;
  readonly cvPercent: number;
  readonly classification: MeasurementClassification;
  readonly summaryText: string;
}

export function computeShootingMeasurementQuality(
  shots: readonly ShotPositionSample[]
): ShootingMeasurementQualityReport {
  if (shots.length === 0) {
    return {
      shotCount: 0,
      meanX: 0,
      meanY: 0,
      systematicBiasRings: 0,
      meanRadialError: 0,
      groupSpreadSD: 0,
      typicalErrorRings: 0,
      cvPercent: 0,
      classification: 'Low Validity & Low Reliability',
      summaryText: 'No shots recorded yet.',
    };
  }

  const n = shots.length;
  const meanX = shots.reduce((acc, s) => acc + s.xRings, 0) / n;
  const meanY = shots.reduce((acc, s) => acc + s.yRings, 0) / n;
  const systematicBiasRings = Math.hypot(meanX, meanY);
  const meanRadialError = shots.reduce((acc, s) => acc + Math.hypot(s.xRings, s.yRings), 0) / n;

  const sqDistFromCentroid = shots.reduce((acc, s) => {
    const dx = s.xRings - meanX;
    const dy = s.yRings - meanY;
    return acc + dx * dx + dy * dy;
  }, 0);
  const groupSpreadSD = Math.sqrt(sqDistFromCentroid / Math.max(1, n - 1));
  const typicalErrorRings = groupSpreadSD / Math.SQRT2;

  const meanScore = shots.reduce((acc, s) => acc + s.score, 0) / n;
  const scoreVar =
    shots.reduce((acc, s) => acc + Math.pow(s.score - meanScore, 2), 0) / Math.max(1, n - 1);
  const cvPercent = meanScore > 0 ? (Math.sqrt(scoreVar) / meanScore) * 100 : 100;

  const valid = systematicBiasRings <= 0.85;
  const reliable = groupSpreadSD <= 0.95;

  let classification: MeasurementClassification;
  let summaryText: string;

  if (valid && reliable) {
    classification = 'Valid & Reliable';
    summaryText =
      'Tight grouping centred on the 10.9 bullseye — minimal systematic bias and low random error.';
  } else if (!valid && reliable) {
    classification = 'Reliable but Biased (Systematic Error)';
    summaryText =
      'Consistent tight group, yet shifted off true centre — classic systematic error (consistent offset).';
  } else if (valid && !reliable) {
    classification = 'Valid Mean but Low Reliability (Random Error)';
    summaryText =
      'Average point sits near bullseye, but wide shot scatter shows elevated random error / wobble.';
  } else {
    classification = 'Low Validity & Low Reliability';
    summaryText =
      'Both centroid offset and shot-to-shot scatter are high — recalibrate aim and steady answers.';
  }

  return {
    shotCount: n,
    meanX,
    meanY,
    systematicBiasRings,
    meanRadialError,
    groupSpreadSD,
    typicalErrorRings,
    cvPercent,
    classification,
    summaryText,
  };
}
