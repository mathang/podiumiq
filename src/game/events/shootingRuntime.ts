import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { scoreShootingPoints } from '../../shared/rules/scoring';
import { ShootingSimulation } from '../../shared/rules/shootingPhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { SHOOTING_CAMERA_NAMES, ShootingScene3D } from './shootingScene';

function renderShootingLabTargetSvg(
  shots: ReturnType<ShootingSimulation['getResultSummary']>['shots'],
  mq: ReturnType<ShootingSimulation['getResultSummary']>['measurementQuality']
): string {
  const cx = 100;
  const cy = 100;
  const scale = 14;
  const rings = [6, 5, 4, 3, 2, 1]
    .map(
      (r) =>
        `<circle cx="${cx}" cy="${cy}" r="${r * scale}" fill="${r === 6 ? '#0f172a' : 'none'}" stroke="rgba(226,232,240,0.32)" stroke-width="1"/>`
    )
    .join('');

  const meanPxX = cx + Math.max(-6, Math.min(6, mq.meanX)) * scale;
  const meanPxY = cy - Math.max(-6, Math.min(6, mq.meanY)) * scale;
  const sdR = Math.max(4, Math.min(65, mq.groupSpreadSD * scale));
  const dots = shots
    .map((s) => {
      const sx = cx + Math.max(-6, Math.min(6, s.xRings)) * scale;
      const sy = cy - Math.max(-6, Math.min(6, s.yRings)) * scale;
      const col =
        s.wobbleTier === 'micro' ? '#22d3ee' : s.wobbleTier === 'moderate' ? '#fbbf24' : '#f43f5e';
      return `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.5" fill="${col}" stroke="#ffffff" stroke-width="1.1"/>`;
    })
    .join('');

  return `<svg viewBox="0 0 200 200" width="200" height="200" aria-label="Measurement Quality Shot Group">
    <rect x="0" y="0" width="200" height="200" rx="14" fill="#1e293b"/>
    <line x1="100" y1="8" x2="100" y2="192" stroke="rgba(148,163,184,0.24)" stroke-width="1"/>
    <line x1="8" y1="100" x2="192" y2="100" stroke="rgba(148,163,184,0.24)" stroke-width="1"/>
    ${rings}
    <circle cx="${meanPxX.toFixed(1)}" cy="${meanPxY.toFixed(1)}" r="${sdR.toFixed(1)}" fill="rgba(56, 189, 248, 0.14)" stroke="#38bdf8" stroke-dasharray="4 3" stroke-width="1.5"/>
    <line x1="${(meanPxX - 7).toFixed(1)}" y1="${meanPxY.toFixed(1)}" x2="${(meanPxX + 7).toFixed(1)}" y2="${meanPxY.toFixed(1)}" stroke="#fbbf24" stroke-width="2"/>
    <line x1="${meanPxX.toFixed(1)}" y1="${(meanPxY - 7).toFixed(1)}" x2="${meanPxX.toFixed(1)}" y2="${(meanPxY + 7).toFixed(1)}" stroke="#fbbf24" stroke-width="2"/>
    ${dots}
  </svg>`;
}

export function createShootingRuntime(ctx: EventLaunchContext): EventRuntimeController & { sim: ShootingSimulation } {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new ShootingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });
  const scene = new ShootingScene3D(ctx.host);

  let lastFeedbackIdx = -1;
  let commentaryLine: string | null = null;
  let commentaryTimer = 0;

  return {
    eventId: 'air-rifle-10m',
    cameraNames: SHOOTING_CAMERA_NAMES,
    sim,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      if (commentaryTimer > 0) {
        commentaryTimer -= dtSec;
        if (commentaryTimer <= 0) commentaryLine = null;
      }

      sim.step(dtSec, input.steerX, input.steerY, input.breathHeld);
      if (sim.phase === 'shot-feedback' && sim.lastShotRecord && lastFeedbackIdx !== sim.lastShotRecord.shotNumber) {
        lastFeedbackIdx = sim.lastShotRecord.shotNumber;
        scene.triggerRecoil();
        ctx.sound.playAirRifleShot(sim.lastShotRecord.score);
        commentaryLine =
          sim.lastShotRecord.score >= 10.2
            ? `Dead-centre ${sim.lastShotRecord.score.toFixed(1)}! Tight measurement reliability.`
            : `Scored ${sim.lastShotRecord.score.toFixed(1)} — settle the wobble before your next trigger press.`;
        commentaryTimer = 2.6;
      }
      scene.sync(sim, dtSec, cameraIndex % SHOOTING_CAMERA_NAMES.length, reducedMotion);
    },
    getHudSnapshot(): EventHudSnapshot {
      const shot = sim.lastShotRecord;
      const activeQ = sim.activeQuestion
        ? {
            index: sim.activeQuestion.shotNumber,
            question: sim.activeQuestion.question,
            options: sim.activeQuestion.options,
            readingMs: sim.activeQuestion.readingMs,
            answerWindowMs: sim.activeQuestion.answerWindowMs,
            untimed: sim.activeQuestion.untimed,
            elapsedMs: sim.activeQuestion.elapsedMs,
          }
        : null;

      return {
        eventId: 'air-rifle-10m',
        eventTitle: '10M AIR RIFLE',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `SHOT ${Math.min(5, sim.currentShotNumber)}/5`,
        rightStatText: `${scoreShootingPoints(sim.runningTotalScore)} PTS`,
        phase: sim.phase,
        activeQuestion: activeQ,
        pacePercent: sim.adaptiveTiming.pacePercent,
        calloutText: null,
        toast: null,
        gauge: null,
        controls: sim.phase === 'aiming' ? { mode: 'aim-fire' } : { mode: 'none' },
        commentaryText: commentaryLine,
        betweenRoundReview:
          sim.phase === 'shot-feedback' && shot
            ? {
                title: `Shot ${shot.shotNumber}/5 · Scored ${shot.score.toFixed(1)}`,
                banner: `Wobble Tier: ${shot.wobbleLabel}`,
                review: shot.review,
                continueLabel:
                  shot.shotNumber >= 5 ? 'View Measurement Quality Report' : `Load Shot ${shot.shotNumber + 1}/5`,
              }
            : null,
      };
    },
    submitAnswer(optionId: string) {
      ctx.sound.unlock();
      sim.submitAnswer(optionId);
    },
    triggerPrimaryAction() {
      ctx.sound.unlock();
      if (sim.phase === 'aiming') sim.fireShot();
    },
    continueFromPause() {
      sim.continueAfterShot();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getResultSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('air-rifle-10m');
      const mq = summary.measurementQuality;
      return {
        eventId: 'air-rifle-10m',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.totalScore.toFixed(1)} / 54.5`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'SERIES SCORE', value: summary.totalScore.toFixed(1) },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'SYSTEMATIC BIAS', value: `${mq.systematicBiasRings.toFixed(2)} r` },
          { label: 'GROUP SD (ERROR)', value: `${mq.groupSpreadSD.toFixed(2)} r` },
        ],
        labTitle: `Living Lab: ${mq.classification}`,
        labSummary: `${mq.summaryText} Validity (centroid bias): ${mq.systematicBiasRings.toFixed(2)} rings · Reliability (Typical Error): ${mq.typicalErrorRings.toFixed(2)} rings (CV ${mq.cvPercent.toFixed(1)}%).`,
        labSvgHtml: renderShootingLabTargetSvg(summary.shots, mq),
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'air-rifle-10m',
        phase: sim.phase,
        shotNumber: sim.currentShotNumber,
        wobbleTier: sim.currentWobble?.tier ?? null,
        wobbleLabel: sim.currentWobble?.label ?? null,
        runningTotalScore: sim.runningTotalScore,
        activeQuestionId: sim.activeQuestion?.question.id ?? null,
        correctOptionId: sim.activeQuestion?.question.correctOptionId ?? null,
        shotsCount: sim.shots.length,
      };
    },
    dispose() {
      scene.dispose();
    },
  };
}
