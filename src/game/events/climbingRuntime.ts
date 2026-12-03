import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { CLIMB_TOP_METRES, ClimbingSimulation } from '../../shared/rules/climbingPhysics';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Climber Follow', 'Pavilion Side'] as const;

export function createClimbingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new ClimbingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#c7e2ee');
  scene.fog = new THREE.Fog('#c7e2ee', 25, 80);
  scene.add(new THREE.HemisphereLight('#fff8eb', '#334155', 1.45));
  const sun = new THREE.DirectionalLight('#fff2d4', 2.2);
  sun.position.set(10, 18, 12);
  scene.add(sun);

  // Mat floor + glass/timber pavilion
  const matFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 })
  );
  matFloor.rotation.x = -Math.PI / 2;
  scene.add(matFloor);

  // 15.5m Geometric Overhang Climbing Wall
  const wallGroup = new THREE.Group();
  const tealWall = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 16.5, 0.4),
    new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.65 })
  );
  tealWall.position.set(0, 8.2, -1.6);
  tealWall.rotation.x = 0.14;
  wallGroup.add(tealWall);

  const coralPanel = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 14, 0.45),
    new THREE.MeshStandardMaterial({ color: '#f26b58', roughness: 0.65 })
  );
  coralPanel.position.set(-1.9, 7.6, -1.52);
  coralPanel.rotation.x = 0.14;
  wallGroup.add(coralPanel);

  // Holds up the overhang wall
  const holdMatA = new THREE.MeshStandardMaterial({ color: '#fbbf24' });
  const holdMatB = new THREE.MeshStandardMaterial({ color: '#f8fafc' });
  for (let i = 0; i < 30; i++) {
    const y = 1.0 + i * 0.48;
    const x = Math.sin(i * 1.4) * 1.3;
    const z = -1.35 + (y / 16.5) * 2.2;
    const hold = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13), i % 2 === 0 ? holdMatA : holdMatB);
    hold.position.set(x, y, z);
    wallGroup.add(hold);
  }

  // Top Buzzer Pad at 15m
  const buzzer = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.35, 0.25),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  buzzer.position.set(0, 15.1, 0.65);
  wallGroup.add(buzzer);
  scene.add(wallGroup);

  const climber = new TrackAthlete3D(ctx.athlete);
  scene.add(climber.root);

  const camPos = new THREE.Vector3(3.4, 3.0, 7.5);
  const camLook = new THREE.Vector3(0, 2.0, 0);

  return {
    eventId: 'sport-climbing',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'finished' && prev !== 'finished') ctx.sound.playChalkBuzzer(true);

      const wallZ = -1.1 + (sim.heightMetres / 16.5) * 2.2;
      climber.updatePose({
        x: Math.sin(sim.heightMetres * 1.1) * 0.35,
        y: sim.heightMetres,
        z: wallZ,
        speedMs: sim.phase === 'climbing' ? 2.4 : 0,
        mode: 'hurdle-clear',
        flightFraction: 0.5,
        dtSec: sim.phase === 'climbing' ? dtSec : 0,
      });

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(6.8, sim.heightMetres + 1.5, 4.2)
          : new THREE.Vector3(2.8, sim.heightMetres + 1.2, 7.4);
      const targetLook = new THREE.Vector3(0, sim.heightMetres + 0.6, wallZ);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';
      return {
        eventId: 'sport-climbing',
        eventTitle: 'SPORT CLIMBING',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${sim.climbClockSec.toFixed(2)}s`,
        rightStatText: `${sim.heightMetres.toFixed(1)}m / ${CLIMB_TOP_METRES}m`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.forearmPumpPct >= 80 ? 'HIGH FOREARM PUMP — SHAKE CHALK [SHIFT]!' : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `FOREARM PUMP ${Math.round(sim.forearmPumpPct)}%`,
          pct: sim.forearmPumpPct,
          accent: sim.forearmPumpPct >= 75 ? '#f43f5e' : sim.forearmPumpPct >= 50 ? '#fbbf24' : '#34d399',
        },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'chalk-climb',
                secondaryLabel: 'CHALK SHAKE [SHIFT]',
                primaryLabel: 'PULL UP [SPACE]',
              },
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: 'Climbing Crux Review',
                banner: sim.verdictFlash?.title ?? 'Crux Zone',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Climb On',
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
      sim.pullUp();
      ctx.sound.playFootstep(1.0);
    },
    triggerSecondaryAction() {
      ctx.sound.unlock();
      sim.shakeChalk();
      ctx.sound.playChalkBuzzer(false);
    },
    continueFromPause() {
      sim.continueStudyPause();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('sport-climbing');
      const svg = buildLineChartSvg(
        'FOREARM PUMP ACROSS 5 CRUXES (%)',
        summary.cruxRecords.map((c, idx) => ({
          xNorm: idx / 4,
          yNorm: c.forearmPumpPct / 100,
          colour: c.outcome === 'dyno' ? '#34d399' : c.outcome === 'steady' ? '#fbbf24' : '#f43f5e',
        })),
        '#f26b58'
      );
      return {
        eventId: 'sport-climbing',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.heightMetres.toFixed(1)}m (${summary.officialTimeSec.toFixed(1)}s)`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'TOP TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'DYNO SKIPS', value: `${summary.dynoCount}/5` },
          { label: 'WALL SLIPS', value: String(summary.slipCount) },
        ],
        labTitle: 'Week 10 Overload & Forearm Fatigue Telemetry',
        labSummary: `Topped 15 m overhang in ${summary.officialTimeSec.toFixed(2)}s with ${summary.dynoCount} clean Dyno skips.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'sport-climbing',
        phase: sim.phase,
        heightMetres: Number(sim.heightMetres.toFixed(1)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      climber.dispose();
    },
  };
}
