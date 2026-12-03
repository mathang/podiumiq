import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { clamp } from '../../shared/rules/timing';
import {
  BAR_LOAD_OPTIONS,
  WEIGHTLIFTING_TOTAL_ATTEMPTS,
  WeightliftingSimulation,
} from '../../shared/rules/weightliftingPhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Stage Front', '45° Platform'] as const;

export function createWeightliftingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new WeightliftingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#0b101d');
  scene.fog = new THREE.Fog('#0b101d', 16, 42);
  scene.add(new THREE.HemisphereLight('#e2e8f0', '#334155', 1.3));
  const frontLight = new THREE.DirectionalLight('#fff8eb', 2.0);
  frontLight.position.set(4, 8, 9);
  scene.add(frontLight);
  const stageSpot = new THREE.SpotLight('#fff6db', 6.0, 26, Math.PI / 5, 0.4);
  stageSpot.position.set(0, 7.5, 4.0);
  stageSpot.target.position.set(0, 1.2, 0);
  scene.add(stageSpot);
  scene.add(stageSpot.target);

  // Dark theatrical lifting hall & oak platform
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.7 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.14, 4.2),
    new THREE.MeshStandardMaterial({ color: '#b47b47', roughness: 0.55 })
  );
  platform.position.set(0, 0.07, 0);
  scene.add(platform);

  // Three-judge Referee Lights board behind platform
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.8, 0.2),
    new THREE.MeshStandardMaterial({ color: '#0f172a' })
  );
  board.position.set(0, 2.2, -3.5);
  scene.add(board);

  const judgeLights: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  for (const sx of [-0.65, 0, 0.65]) {
    const lamp = new THREE.Mesh(
      new THREE.CircleGeometry(0.18, 20),
      new THREE.MeshBasicMaterial({ color: '#334155' })
    );
    lamp.position.set(sx, 2.2, -3.39);
    scene.add(lamp);
    judgeLights.push(lamp);
  }

  // Competition Barbell & Bumper Plates
  const barbellGroup = new THREE.Group();
  const barMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 2.2, 14),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.2 })
  );
  barMesh.rotation.z = Math.PI / 2;
  barbellGroup.add(barMesh);

  const plateRed = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.45 });
  const plateBlue = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.45 });
  for (const side of [-1, 1]) {
    const innerPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 24), plateRed);
    innerPlate.rotation.z = Math.PI / 2;
    innerPlate.position.x = side * 0.78;
    barbellGroup.add(innerPlate);

    const outerPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 24), plateBlue);
    outerPlate.rotation.z = Math.PI / 2;
    outerPlate.position.x = side * 0.86;
    barbellGroup.add(outerPlate);
  }
  barbellGroup.position.set(0, 0.24, 0.15);
  scene.add(barbellGroup);

  const lifter = new TrackAthlete3D(ctx.athlete);
  scene.add(lifter.root);

  const camPos = new THREE.Vector3(0, 1.85, 5.2);
  const camLook = new THREE.Vector3(0, 1.25, 0);

  return {
    eventId: 'weightlifting',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'lift-outcome' && prev === 'jerk-balance') {
        ctx.sound.playBarbellResult(sim.lastLiftValid);
      }

      barbellGroup.position.y = sim.barHeightMetres;
      barbellGroup.rotation.z = sim.barTiltRad;

      for (const l of judgeLights) {
        if (sim.phase === 'lift-outcome' || sim.phase === 'attempt-feedback') {
          l.material.color.set(sim.lastLiftValid ? '#ffffff' : '#ef4444');
        } else {
          l.material.color.set('#334155');
        }
      }

      lifter.updatePose({
        x: 0,
        y: 0.14 + (sim.phase === 'jerk-balance' ? 0.04 : 0),
        z: -0.25,
        speedMs: 0,
        mode: 'finished',
        dtSec: 0,
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3(0, 1.35, 0);
      if (cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(3.8, 2.2, 4.4);
      } else {
        targetPos.set(0, 1.9, 5.2);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const best = sim.bestValidKg;
      let controls: EventHudSnapshot['controls'] = { mode: 'none' };
      if (sim.phase === 'choose-load') {
        controls = {
          mode: 'weight-select',
          customOptions: BAR_LOAD_OPTIONS.map((o) => ({ id: o.id, label: o.label, sub: o.sub })),
        };
      } else if (sim.phase === 'jerk-balance') {
        controls = {
          mode: 'primary-cadence',
          primaryLabel: 'LOCK OUT LIFT! [SPACE]',
          cadenceCursorPct: Math.round(((sim.balancePos + 1) / 2) * 92),
        };
      }

      return {
        eventId: 'weightlifting',
        eventTitle: 'WEIGHTLIFTING',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `LIFT ${sim.currentAttempt}/${WEIGHTLIFTING_TOTAL_ATTEMPTS}`,
        rightStatText: `BEST ${best} kg`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.phase === 'choose-load'
            ? 'CHOOSE YOUR ATTEMPT BARBELL WEIGHT'
            : sim.phase === 'jerk-balance'
              ? `${sim.stabilityLabel} · LOCK AT CENTRE!`
              : sim.phase === 'lift-outcome'
                ? sim.lastLiftValid
                  ? 'THREE WHITE LIGHTS — GOOD LIFT!'
                  : 'RED LIGHTS — NO LIFT!'
                : null,
        toast: null,
        gauge:
          sim.phase === 'jerk-balance'
            ? {
                label: `OVERHEAD BALANCE (±${Math.round(sim.lockZoneHalf * 100)}%)`,
                pct: clamp((1 - Math.abs(sim.balancePos)) * 100, 0, 100),
                accent: Math.abs(sim.balancePos) <= sim.lockZoneHalf ? '#34d399' : '#f43f5e',
              }
            : null,
        controls,
        betweenRoundReview:
          sim.phase === 'attempt-feedback' && sim.lastAttemptRecord
            ? {
                title: `Attempt ${sim.lastAttemptRecord.attemptNumber}/3 · ${sim.lastAttemptRecord.kg} kg — ${sim.lastAttemptRecord.valid ? 'GOOD LIFT' : 'NO LIFT'}`,
                banner: sim.lastAttemptRecord.reflectionCue,
                review: sim.lastAttemptRecord.review,
                continueLabel:
                  sim.lastAttemptRecord.attemptNumber >= 3 ? 'View Lifting Telemetry' : 'Choose Next Attempt Weight',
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
      sim.lockOutLift();
    },
    selectCustomControl(actionId: string) {
      ctx.sound.unlock();
      const kg = Number(actionId);
      if (Number.isFinite(kg)) sim.chooseLoad(kg);
    },
    continueFromPause() {
      sim.continueAfterAttempt();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('weightlifting');
      const svg = buildBarChartSvg(
        '3-ATTEMPT LOAD & OUTCOME (kg)',
        summary.attempts.map((a, idx) => ({
          label: `L${idx + 1} (${a.kg})`,
          valueNorm: a.kg / 205,
          colour: a.valid ? '#34d399' : '#f43f5e',
        }))
      );
      return {
        eventId: 'weightlifting',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.bestKg} kg`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'BEST VALID LIFT', value: `${summary.bestKg} kg` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'WHITE LIGHTS', value: `${summary.validLifts}/3` },
          { label: 'TOP ATTEMPT', value: `${Math.max(...summary.attempts.map((a) => a.kg), 0)} kg` },
        ],
        labTitle: 'Week 8 Practice + Reflection Lifting Telemetry',
        labSummary: `Best valid split jerk: ${summary.bestKg} kg across ${summary.validLifts}/3 white-light lifts.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'weightlifting',
        phase: sim.phase,
        attempt: sim.currentAttempt,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      lifter.dispose();
    },
  };
}
