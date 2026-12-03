import type { MedalThresholds } from './dodecathlonEvents';
import { clamp } from './timing';

export type MedalTier = 'gold' | 'silver' | 'bronze' | 'none';

/**
 * Authentic World Athletics Decathlon 110m Hurdles points formula:
 * P = floor(5.74352 * (28.5 - T)^1.92), clamped to [0, 1250].
 */
export function scoreHurdlesPoints(timeSec: number): number {
  const delta = Math.max(0, 28.5 - timeSec);
  return clamp(Math.round(5.74352 * Math.pow(delta, 1.92)), 0, 1250);
}

/**
 * ISSF 10m Air Rifle decimal score per shot: 10.9 centre bullseye down to 0.0.
 * Radial error is expressed in target-ring units (0 = dead centre, 1.0 = edge of 10-ring).
 */
export function scoreShotDecimal(radialErrorRings: number): number {
  if (!Number.isFinite(radialErrorRings) || radialErrorRings < 0) return 0;
  if (radialErrorRings <= 0.05) return 10.9;
  const raw = 10.95 - radialErrorRings;
  if (raw < 0.05) return 0;
  return clamp(Math.floor(raw * 10) / 10, 0, 10.9);
}

/**
 * Maps a 5-shot decimal total (0.0 to 54.5) onto the 1,150-point championship scale.
 * 54.5 -> 1150, 52.0 -> 960 (Gold), 47.0 -> 760 (Silver), 40.0 -> 580 (Bronze).
 */
export function scoreShootingPoints(totalDecimalScore: number): number {
  if (totalDecimalScore <= 0) return 0;
  const norm = clamp(totalDecimalScore / 54.5, 0, 1);
  return clamp(Math.round(Math.pow(norm, 2.25) * 1150), 0, 1150);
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

/**
 * Calculates live Week 5 Measurement Quality metrics directly from the 5-shot group:
 * - Validity (accuracy / systematic bias): centroid distance from true bullseye (0, 0).
 * - Reliability (precision / random error): radial spread (SD) around the shot group's own mean.
 */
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
  const meanRadialError =
    shots.reduce((acc, s) => acc + Math.hypot(s.xRings, s.yRings), 0) / n;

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
