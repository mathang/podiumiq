import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { JAVELIN_RUNWAY_LENGTH, JavelinSimulation } from '../../shared/rules/javelinPhysics';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { scoreJavelinPoints } from '../../shared/rules/scoring';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { addQueenslandBackdrop } from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Thrower Side', 'Flight Tracker'] as const;

export function createJavelinRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new JavelinSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#7ec2e6');
  scene.fog = new THREE.Fog('#c8d9e6', 90, 250);
  scene.add(new THREE.HemisphereLight('#fff8e6', '#334155', 1.3));
  const sun = new THREE.DirectionalLight('#fff2d4', 2.3);
  sun.position.set(18, 36, -12);
  scene.add(sun);

  addQueenslandBackdrop(scene, {
    backdropWidth: 380,
    backdropHeight: 96,
    backdropZ: 145,
  });

  // Lush stadium throwing sector
  const turf = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 220),
    new THREE.MeshStandardMaterial({ color: '#2b6a3e', roughness: 0.9 })
  );
  turf.rotation.x = -Math.PI / 2;
  turf.position.set(0, -0.02, 70);
  scene.add(turf);

  // Runway strip
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(4.0, JAVELIN_RUNWAY_LENGTH + 4),
    new THREE.MeshStandardMaterial({ color: '#a94432', roughness: 0.78 })
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(0, 0, JAVELIN_RUNWAY_LENGTH / 2);
  scene.add(runway);

  // Distance marker rings (40m, 60m, 80m, 90m)
  const lineMat = new THREE.MeshBasicMaterial({ color: '#f8fafc', side: THREE.DoubleSide });
  for (const dist of [40, 60, 80, 90]) {
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(dist - 0.14, dist + 0.14, 48, 1, Math.PI * 0.36, Math.PI * 0.28),
      lineMat
    );
    arc.rotation.x = -Math.PI / 2;
    arc.position.set(0, 0.015, JAVELIN_RUNWAY_LENGTH);
    scene.add(arc);
  }

  const thrower = new TrackAthlete3D(ctx.athlete);
  scene.add(thrower.root);

  // Competition Javelin spear
  const javelinGroup = new THREE.Group();
  const spearBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.012, 2.5, 10),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 })
  );
  spearBody.rotation.x = Math.PI / 2;
  javelinGroup.add(spearBody);
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.25, 10),
    new THREE.MeshStandardMaterial({ color: '#0d9488' })
  );
  grip.rotation.x = Math.PI / 2;
  javelinGroup.add(grip);
  scene.add(javelinGroup);

  const camPos = new THREE.Vector3(8.5, 2.8, 4);
  const camLook = new THREE.Vector3(0, 1.4, 14);
  let lastFeedbackAttempt = -1;

  return {
    eventId: 'javelin-throw',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);

      if (sim.phase === 'flight' && prev === 'runway-aim') {
        ctx.sound.playJavelinLaunch();
      }
      if (sim.phase === 'throw-feedback' && prev === 'flight' && sim.lastThrowRecord) {
        if (lastFeedbackAttempt !== sim.lastThrowRecord.attemptNumber) {
          lastFeedbackAttempt = sim.lastThrowRecord.attemptNumber;
          ctx.sound.playGateSuccess();
        }
      }

      thrower.updatePose({
        x: 0,
        y: 0,
        z: Math.min(JAVELIN_RUNWAY_LENGTH - 0.5, sim.runwayZ),
        speedMs: sim.phase === 'runway-aim' ? 6.5 : 0,
        mode: sim.phase === 'runway-aim' ? 'sprint' : 'finished',
        dtSec: sim.phase === 'runway-aim' ? dtSec : 0,
      });

      javelinGroup.position.set(sim.javelinPos.x, sim.javelinPos.y, sim.javelinPos.z);
      javelinGroup.rotation.x =
        sim.phase === 'flight' ? -sim.javelinPitchRad : -(sim.currentAngleDeg * Math.PI) / 180;

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (sim.phase === 'flight' || cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(9.5, Math.max(3.5, sim.javelinPos.y + 1.8), sim.javelinPos.z - 8.5);
        targetLook.set(0, sim.javelinPos.y, sim.javelinPos.z + 4.5);
      } else {
        targetPos.set(9.2, 2.6, sim.runwayZ + 2.5);
        targetLook.set(0, 1.5, sim.runwayZ + 6.5);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const best = sim.bestDistanceMetres;
      return {
        eventId: 'javelin-throw',
        eventTitle: 'JAVELIN THROW',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `THROW ${sim.currentAttempt}/3`,
        rightStatText: `BEST ${best.toFixed(2)}m`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.phase === 'runway-aim'
            ? `ANGLE ${sim.currentAngleDeg.toFixed(0)}° (SWEET ${sim.sweetMinDeg}°–${sim.sweetMaxDeg}°) · PRESS SPACE!`
            : sim.phase === 'flight'
              ? `FLYING · ${sim.targetDistanceMetres.toFixed(2)}m!`
              : null,
        toast: null,
        gauge:
          sim.phase === 'runway-aim'
            ? {
                label: `ANGLE ${sim.currentAngleDeg.toFixed(0)}°`,
                pct: clamp(((sim.currentAngleDeg - 16) / 42) * 100, 0, 100),
                accent:
                  sim.currentAngleDeg >= sim.sweetMinDeg && sim.currentAngleDeg <= sim.sweetMaxDeg
                    ? '#34d399'
                    : '#fbbf24',
              }
            : null,
        controls:
          sim.phase === 'runway-aim'
            ? { mode: 'primary-cadence', primaryLabel: 'THROW JAVELIN! [SPACE]', cadenceCursorPct: Math.round(((sim.currentAngleDeg - 16) / 42) * 100) }
            : { mode: 'none' },
        betweenRoundReview:
          sim.phase === 'throw-feedback' && sim.lastThrowRecord
            ? {
                title: `Throw ${sim.lastThrowRecord.attemptNumber}/3 — ${sim.lastThrowRecord.distanceMetres.toFixed(2)} m`,
                banner: `${sim.lastQualityLabel} · Released @ ${sim.lastThrowRecord.releaseAngleDeg.toFixed(1)}°`,
                review: sim.lastThrowRecord.review,
                continueLabel:
                  sim.lastThrowRecord.attemptNumber >= 3 ? 'View Ballistics Telemetry' : `Next Throw (${sim.lastThrowRecord.attemptNumber + 1}/3)`,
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
      sim.releaseJavelin(false);
    },
    continueFromPause() {
      sim.continueAfterThrow();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('javelin-throw');
      const svg = buildLineChartSvg(
        '3-THROW DISTANCE PROGRESSION (m)',
        summary.throws.map((t, idx) => ({
          xNorm: idx / 2,
          yNorm: (t.distanceMetres - 25) / 70,
          colour: t.inSweetSpot ? '#34d399' : '#fbbf24',
        })),
        '#fbbf24'
      );
      return {
        eventId: 'javelin-throw',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.bestDistanceMetres.toFixed(2)} m`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'BEST THROW', value: `${summary.bestDistanceMetres.toFixed(2)} m` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'SWEET-SPOT HITS', value: `${summary.throws.filter((t) => t.inSweetSpot).length}/3` },
          { label: 'TOP RELEASE VEL', value: `${Math.max(...summary.throws.map((t) => t.releaseVelocityMs), 0).toFixed(1)} m/s` },
        ],
        labTitle: 'Week 3 Coaching & Ballistic Release Telemetry',
        labSummary: `Official mark: ${summary.bestDistanceMetres.toFixed(2)} m (${scoreJavelinPoints(summary.bestDistanceMetres)} PTS). Optimal release corridor 34°–38° maximises aerodynamic lift.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'javelin-throw',
        phase: sim.phase,
        attempt: sim.currentAttempt,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      thrower.dispose();
    },
  };
}
