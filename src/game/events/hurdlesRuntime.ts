import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { HurdlesSimulation } from '../../shared/rules/hurdlesPhysics';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { scoreHurdlesPoints } from '../../shared/rules/scoring';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { HURDLES_CAMERA_NAMES, HurdlesScene3D } from './hurdlesScene';

export function createHurdlesRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const pbSplits = ctx.progress.courses[ctx.course].eventBests['hurdles-110m']?.pbHurdlesSplitsSec;

  const sim = new HurdlesSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
    pbSplitsSec: pbSplits,
  });

  const scene = new HurdlesScene3D(ctx.host, {
    ...ctx.athlete,
    hasGhost: Boolean(pbSplits && pbSplits.length === 9),
  });

  let lastPhase = sim.phase;
  let commentaryLine: string | null = null;
  let commentaryTimer = 0;

  return {
    eventId: 'hurdles-110m',
    cameraNames: HURDLES_CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      if (commentaryTimer > 0) {
        commentaryTimer -= dtSec;
        if (commentaryTimer <= 0) commentaryLine = null;
      }
      if (sim.phase !== prev) {
        lastPhase = sim.phase;
        if (sim.phase === 'countdown-set') ctx.sound.playSetTone();
        if (sim.phase === 'running' && prev === 'countdown-set') {
          ctx.sound.playStarterGun();
          commentaryLine = 'Clean out of the blocks! Build 3-stride rhythm into Hurdle 1.';
          commentaryTimer = 2.6;
        }
        if (sim.phase === 'focus-reading') ctx.sound.playFocusEnter();
        if (sim.phase === 'hurdle-clear') {
          ctx.sound.playHurdleSnap();
          if (sim.hurdleCurrentOutcome === 'snap') {
            commentaryLine = 'Textbook low lead-leg snap — minimal centre-of-mass rise!';
            commentaryTimer = 2.4;
          }
        }
        if (sim.phase === 'hurdle-crash') {
          ctx.sound.playHurdleCrash();
          commentaryLine = 'Clipped the top bar — momentum drops and +0.80 s penalty added.';
          commentaryTimer = 2.8;
        }
      }
      void lastPhase;
      scene.sync(sim, dtSec, cameraIndex % HURDLES_CAMERA_NAMES.length, reducedMotion);
    },
    getHudSnapshot(): EventHudSnapshot {
      const timeSec = sim.displayedTimeSec;
      let rightStat = 'H1/8 · RACE';
      if (sim.phase === 'finished') {
        rightStat = `${scoreHurdlesPoints(timeSec)} PTS`;
      } else if (sim.playerZ >= 12) {
        const proj = clamp(
          sim.raceClockSec * (110 / Math.max(12, sim.playerZ)) + sim.penaltySec,
          12.6,
          24
        );
        rightStat = `H${Math.min(8, sim.nextHurdleIndex + 1)}/8 · ~${scoreHurdlesPoints(proj)} PTS`;
      }

      let calloutText: string | null = null;
      if (sim.falseStartFlashSec > 0) calloutText = 'FALSE START — WAIT FOR THE GUN!';
      else if (sim.phase === 'countdown-ready') calloutText = 'ON YOUR MARKS…';
      else if (sim.phase === 'countdown-set') {
        calloutText = sim.countdownElapsedSec >= sim.setTriggerDelaySec ? 'GO! PRESS SPACE / TAP!' : 'SET…';
      } else if (sim.canDipNow) calloutText = 'FINISH TAPE — PRESS SPACE / DIP NOW!';

      const inFocus = sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';
      let primaryLabel = 'STRIDE PULSE [SPACE]';
      if (sim.phase === 'countdown-ready' || sim.phase === 'countdown-set') {
        primaryLabel =
          sim.phase === 'countdown-set' && sim.countdownElapsedSec >= sim.setTriggerDelaySec
            ? 'SPRINT! [SPACE]'
            : 'HOLD FOR GUN…';
      } else if (sim.canDipNow) {
        primaryLabel = 'CHEST DIP! [SPACE]';
      }

      const activeQ = sim.activeQuestion
        ? {
            index: sim.activeQuestion.hurdleIndex + 1,
            question: sim.activeQuestion.question,
            options: sim.activeQuestion.options,
            readingMs: sim.activeQuestion.readingMs,
            answerWindowMs: sim.activeQuestion.answerWindowMs,
            untimed: sim.activeQuestion.untimed,
            elapsedMs: sim.activeQuestion.elapsedMs,
          }
        : null;

      return {
        eventId: 'hurdles-110m',
        eventTitle: '110M HURDLES',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${timeSec.toFixed(2)}s`,
        rightStatText: rightStat,
        phase: sim.phase,
        activeQuestion: activeQ,
        pacePercent: sim.adaptiveTiming.pacePercent,
        calloutText,
        toast: sim.verdictFlash
          ? {
              title: sim.verdictFlash.title,
              detail: sim.verdictFlash.detail,
              isGood: sim.verdictFlash.isCorrect,
            }
          : null,
        gauge: null,
        controls: inFocus || sim.phase === 'finished'
          ? { mode: 'none' }
          : {
              mode: 'primary-cadence',
              primaryLabel,
              cadenceCursorPct: Math.round(sim.cadencePhase * 92),
            },
        commentaryText: commentaryLine,
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.reviews.length > 0
            ? {
                title: 'Hurdle Biomechanics Review',
                banner: sim.verdictFlash?.title ?? 'Hurdle Check',
                review: sim.reviews[sim.reviews.length - 1],
                continueLabel: 'Continue Race',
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
      const res = sim.handlePrimaryAction();
      if (res === 'started') ctx.sound.playStarterGun();
      if (res === 'cadence-boost') ctx.sound.playFootstep(1.2);
    },
    continueFromPause() {
      sim.continueStudyPause();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getResultSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('hurdles-110m');
      const svg = buildBarChartSvg(
        'CLEARANCE VELOCITY (H1–H8)',
        summary.splits.map((s, idx) => ({
          label: `H${idx + 1}`,
          valueNorm: (s.takeoffVelocityMs - 4) / 6.5,
          colour: s.outcome === 'snap' ? '#34d399' : s.outcome === 'clear' ? '#fbbf24' : '#f43f5e',
        }))
      );

      return {
        eventId: 'hurdles-110m',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'OFFICIAL TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'HURDLES SNAPPED', value: `${summary.snappedCount}/8` },
          { label: 'TIME PENALTY', value: `+${summary.penaltySec.toFixed(2)}s` },
        ],
        labTitle: 'Week 4 Biomechanics Telemetry',
        labSummary: `Horizontal velocity preserved: ${summary.velocityPreservedPct}% · Snap clearances: ${summary.snappedCount} · Safe clears: ${summary.clearedCount} · Toppled: ${summary.knockedCount}. Your splits have been saved as a Personal Best ghost runner.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
        pbHurdlesSplitsSec: summary.pbSplitsSec,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'hurdles-110m',
        phase: sim.phase,
        playerZ: Number(sim.playerZ.toFixed(2)),
        displayedTimeSec: Number(sim.displayedTimeSec.toFixed(2)),
        penaltySec: sim.penaltySec,
        nextHurdleIndex: sim.nextHurdleIndex,
        activeQuestionId: sim.activeQuestion?.question.id ?? null,
        correctOptionId: sim.activeQuestion?.question.correctOptionId ?? null,
        splitsCount: sim.splits.length,
      };
    },
    dispose() {
      scene.dispose();
    },
  };
}
