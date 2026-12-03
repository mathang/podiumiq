import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { DIVE_DIFFICULTIES, DivingSimulation } from '../../shared/rules/divingPhysics';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Spotlight Side', 'Pool Surface'] as const;

export function createDivingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new DivingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#071324');
  scene.fog = new THREE.Fog('#071324', 18, 65);
  scene.add(new THREE.HemisphereLight('#bae6fd', '#1e3a5f', 1.45));
  const keyLight = new THREE.DirectionalLight('#fff5e6', 2.1);
  keyLight.position.set(10, 18, 12);
  scene.add(keyLight);
  const beam = new THREE.SpotLight('#e0f2fe', 7.5, 40, Math.PI / 5, 0.55);
  beam.position.set(4, 18, 6);
  beam.target.position.set(0, 4, 0);
  scene.add(beam);
  scene.add(beam.target);

  // Luminous turquoise dive pool
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshStandardMaterial({ color: '#0891b2', emissive: '#0e7490', emissiveIntensity: 0.65, roughness: 0.15 })
  );
  pool.rotation.x = -Math.PI / 2;
  scene.add(pool);

  // 10m Concrete Platform Tower
  const towerMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.55 });
  const column = new THREE.Mesh(new THREE.BoxGeometry(2.2, 10.5, 2.8), towerMat);
  column.position.set(-2.6, 5.25, 0);
  scene.add(column);
  const board10m = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 1.8), towerMat);
  board10m.position.set(-1.3, 10.0, 0);
  scene.add(board10m);

  // Splash spray ring
  const splashRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.45, 0.18, 8, 20),
    new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0 })
  );
  splashRing.rotation.x = Math.PI / 2;
  splashRing.position.set(0.8, 0.15, 0);
  scene.add(splashRing);

  const diver = new TrackAthlete3D(ctx.athlete);
  scene.add(diver.root);

  const camPos = new THREE.Vector3(1.5, 5.5, 14.5);
  const camLook = new THREE.Vector3(0, 5.0, 0);
  let lastSplashDive = -1;

  return {
    eventId: 'platform-diving',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'splash-result' && lastSplashDive !== sim.currentDive) {
        lastSplashDive = sim.currentDive;
        ctx.sound.playWaterSplash(sim.lastExecutionScore < 8.0);
      }

      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
        diver.updatePose({ x: -0.2, y: 10.18, z: 0, speedMs: 0, mode: 'finished', dtSec: 0 });
        diver.root.rotation.set(0, 0, 0);
        splashRing.material.opacity = 0;
      } else if (sim.phase === 'flight-rip') {
        diver.updatePose({
          x: 0.85,
          y: sim.diverY,
          z: 0,
          speedMs: 0,
          mode: sim.entryLocked ? 'finished' : 'hurdle-clear',
          flightFraction: 0.5,
          dtSec: 0,
        });
        diver.root.rotation.set(0, 0, (sim.rotationDeg * Math.PI) / 180 + Math.PI);
      } else {
        diver.updatePose({ x: 0.85, y: -1.2, z: 0, speedMs: 0, mode: 'finished', dtSec: 0 });
        const ripClean = sim.lastExecutionScore >= 8.5;
        splashRing.scale.setScalar(ripClean ? 0.8 : 2.6);
        splashRing.material.opacity = sim.phase === 'splash-result' ? 0.75 : 0;
      }

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(5.5, 1.5, 10.5)
          : new THREE.Vector3(1.2, Math.max(2.6, sim.diverY * 0.75), 14.5);
      const targetLook = new THREE.Vector3(0.4, Math.max(1.5, sim.diverY * 0.85), 0);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const wrapped = sim.currentAngleWrapped;
      const inRip = Math.abs(wrapped) <= sim.ripZoneHalfDeg;
      return {
        eventId: 'platform-diving',
        eventTitle: '10M PLATFORM DIVING',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `DIVE ${sim.currentDive}/3 (DD ${DIVE_DIFFICULTIES[sim.currentDive - 1].toFixed(1)})`,
        rightStatText: `TOTAL ${sim.totalDivePoints.toFixed(1)}`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.phase === 'flight-rip'
            ? sim.entryLocked
              ? `ENTRY LOCKED (${Math.round(Math.abs(wrapped))}°)`
              : `AROUSAL ${sim.arousalState.toUpperCase()} (${sim.heartRateBpm} BPM) · OPEN NEAR 0°!`
            : sim.phase === 'splash-result'
              ? `JUDGES: ${sim.lastExecutionScore.toFixed(1)} / 10`
              : null,
        toast: null,
        gauge:
          sim.phase === 'flight-rip'
            ? {
                label: `VERTICAL ALIGNMENT (${Math.round(wrapped)}° · RIP ±${sim.ripZoneHalfDeg}°)` ,
                pct: clamp((1 - Math.abs(wrapped) / 180) * 100, 0, 100),
                accent: inRip ? '#34d399' : '#fbbf24',
              }
            : null,
        controls:
          sim.phase === 'flight-rip' && !sim.entryLocked
            ? {
                mode: 'primary-cadence',
                primaryLabel: 'OPEN FOR RIP! [SPACE]',
                cadenceCursorPct: Math.round(((wrapped + 180) / 360) * 92),
              }
            : { mode: 'none' },
        betweenRoundReview:
          sim.phase === 'dive-feedback' && sim.lastDiveRecord
            ? {
                title: `Dive ${sim.lastDiveRecord.diveNumber}/3 · Scored ${sim.lastDiveRecord.divePoints.toFixed(1)} pts (Exec ${sim.lastDiveRecord.executionScore.toFixed(1)})`,
                banner: `State: ${sim.lastDiveRecord.arousalState.toUpperCase()} (${sim.lastDiveRecord.heartRateBpm} BPM) · Entry Angle Error ${sim.lastDiveRecord.entryErrorDeg}°`,
                review: sim.lastDiveRecord.review,
                continueLabel:
                  sim.lastDiveRecord.diveNumber >= 3 ? 'View Psychology Telemetry' : `Climb Tower for Dive ${sim.lastDiveRecord.diveNumber + 1}`,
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
      sim.openOutForEntry();
    },
    continueFromPause() {
      sim.continueAfterDive();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('platform-diving');
      const svg = buildLineChartSvg(
        'INVERTED-U AROUSAL vs EXECUTION SCORE',
        summary.dives.map((d, idx) => ({
          xNorm: idx / 2,
          yNorm: d.executionScore / 10,
          colour: d.arousalState === 'flow' ? '#34d399' : d.arousalState === 'focused' ? '#22d3ee' : '#f43f5e',
        })),
        '#38bdf8'
      );
      return {
        eventId: 'platform-diving',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.totalDivePoints.toFixed(1)} pts`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'DIVE SERIES TOTAL', value: summary.totalDivePoints.toFixed(1) },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'BEST EXEC', value: `${Math.max(...summary.dives.map((d) => d.executionScore), 0).toFixed(1)}/10` },
          { label: 'FLOW STATES', value: `${summary.dives.filter((d) => d.arousalState === 'flow').length}/3` },
        ],
        labTitle: 'Week 11 Inverted-U Arousal & Entry Telemetry',
        labSummary: `Total 3-dive score: ${summary.totalDivePoints.toFixed(1)} across ascending DD (2.6, 3.2, 3.8).`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'platform-diving',
        phase: sim.phase,
        dive: sim.currentDive,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      diver.dispose();
    },
  };
}
