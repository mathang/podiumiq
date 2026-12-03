import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { SWIM_TOTAL_DISTANCE, SwimmingSimulation } from '../../shared/rules/swimmingPhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildLineChartSvg } from '../core/telemetrySvg';

const CAMERA_NAMES = ['Poolside Follow', 'Underwater Turn Cam'] as const;

export function createSwimmingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new SwimmingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#0c4a6e');
  scene.fog = new THREE.Fog('#0c4a6e', 28, 100);
  scene.add(new THREE.HemisphereLight('#e0f2fe', '#0284c7', 1.65));
  const skylights = new THREE.DirectionalLight('#ffffff', 2.1);
  skylights.position.set(8, 22, 20);
  scene.add(skylights);

  // Olympic 50m tiled pool bottom & water surface
  const poolFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 52),
    new THREE.MeshStandardMaterial({ color: '#0369a1', roughness: 0.4 })
  );
  poolFloor.rotation.x = -Math.PI / 2;
  poolFloor.position.set(0, -1.8, 25);
  scene.add(poolFloor);

  // Black lane T-lines + Glowing World-Record Laser Pace Line
  const blackMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
  for (const lx of [-3.5, 0, 3.5]) {
    const laneLine = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 48), blackMat);
    laneLine.rotation.x = -Math.PI / 2;
    laneLine.position.set(lx, -1.78, 25);
    scene.add(laneLine);
  }
  const laserLine = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.08, 0.16),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  laserLine.position.set(0, -1.65, 0);
  scene.add(laserLine);

  // Translucent caustic water plane
  const waterSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 52),
    new THREE.MeshStandardMaterial({ color: '#38bdf8', transparent: true, opacity: 0.36, roughness: 0.12 })
  );
  waterSurface.rotation.x = -Math.PI / 2;
  waterSurface.position.set(0, 0, 25);
  scene.add(waterSurface);

  // Tiled end turn walls + lane ropes
  const wallMat = new THREE.MeshStandardMaterial({ color: '#bae6fd', roughness: 0.3 });
  for (const wz of [-0.5, 50.5]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 1.0), wallMat);
    wall.position.set(0, -0.6, wz);
    scene.add(wall);
  }
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#fbbf24' });
  for (const rx of [-1.75, 1.75]) {
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 50, 8), ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.set(rx, 0.02, 25);
    scene.add(rope);
  }

  const buildSwimmer = (colourHex: string) => {
    const g = new THREE.Group();
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.72, 6, 12),
      new THREE.MeshStandardMaterial({ color: colourHex, roughness: 0.4 })
    );
    torso.rotation.x = Math.PI / 2;
    g.add(torso);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.35 })
    );
    cap.position.z = 0.56;
    g.add(cap);
    const armL = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.06, 0.42, 4, 8),
      new THREE.MeshStandardMaterial({ color: '#d69c76' })
    );
    armL.position.set(-0.26, 0.05, 0.22);
    armL.name = 'arm_l';
    g.add(armL);
    const armR = armL.clone();
    armR.position.set(0.26, 0.05, 0.22);
    armR.name = 'arm_r';
    g.add(armR);
    scene.add(g);
    return g;
  };

  const playerMesh = buildSwimmer(ctx.athlete.primaryHex);
  const rivals = [
    { x: -3.5, mesh: buildSwimmer('#f59e0b') },
    { x: 3.5, mesh: buildSwimmer('#1e293b') },
  ];

  const camPos = new THREE.Vector3(3.6, 2.2, -3.5);
  const camLook = new THREE.Vector3(0, -0.3, 4);
  let armClock = 0;

  return {
    eventId: 'swimming-200m',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'swimming' && (prev === 'focus-reading' || prev === 'focus-answering')) {
        ctx.sound.playWaterSplash(sim.o2Pct < 55);
      }

      const pState = sim.poolZForDistance(sim.distanceMetres);
      armClock += dtSec * (sim.turnBurstSec > 0 ? 11 : 7.5);
      playerMesh.position.set(0, sim.turnBurstSec > 1.2 ? -0.45 : -0.1, pState.z);
      playerMesh.rotation.y = pState.dir === 1 ? 0 : Math.PI;
      const al = playerMesh.getObjectByName('arm_l');
      const ar = playerMesh.getObjectByName('arm_r');
      if (al && ar) {
        al.rotation.x = Math.sin(armClock) * 1.4;
        ar.rotation.x = -Math.sin(armClock) * 1.4;
      }

      const pacePool = sim.poolZForDistance(sim.paceLineDistanceMetres());
      laserLine.position.z = pacePool.z;

      rivals.forEach((r, idx) => {
        const rs = sim.poolZForDistance(sim.rivalDistances[idx]);
        r.mesh.position.set(r.x, -0.12, rs.z);
        r.mesh.rotation.y = rs.dir === 1 ? 0 : Math.PI;
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (cameraIndex % CAMERA_NAMES.length === 1 || sim.turnBurstSec > 1.5) {
        targetPos.set(2.4, -0.55, pState.z - pState.dir * 3.8);
        targetLook.set(0, -0.35, pState.z + pState.dir * 3.5);
      } else {
        targetPos.set(3.4, 2.35, pState.z - pState.dir * 4.5);
        targetLook.set(0, -0.1, pState.z + pState.dir * 5.0);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const pState = sim.poolZForDistance(sim.distanceMetres);
      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';
      return {
        eventId: 'swimming-200m',
        eventTitle: '200M SWIMMING',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${sim.raceClockSec.toFixed(2)}s`,
        rightStatText: `LAP ${pState.lap}/4 · ${Math.round(sim.distanceMetres)}/${SWIM_TOTAL_DISTANCE}m`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText: sim.turnBurstSec > 1.5 ? 'STREAMLINED DOLPHIN KICK SURGE!' : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `O₂ SATURATION ${Math.round(sim.o2Pct)}%`,
          pct: sim.o2Pct,
          accent: sim.o2Pct >= 70 ? '#22d3ee' : sim.o2Pct >= 45 ? '#fbbf24' : '#f43f5e',
        },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'primary-cadence',
                primaryLabel: 'STROKE PULSE [SPACE]',
                cadenceCursorPct: Math.round(sim.strokePhase * 92),
              },
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: 'Flip-Turn O₂ Physiology Review',
                banner: sim.verdictFlash?.title ?? 'Lap Turn',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Push Off Wall',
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
      if (sim.pulseStroke()) ctx.sound.playWaterSplash(false);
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
      const spec = getEventById('swimming-200m');
      const svg = buildLineChartSvg(
        'O₂ SATURATION ACROSS 4 LAPS (%)',
        summary.splits.map((s, idx) => ({
          xNorm: idx / 3,
          yNorm: s.o2Pct / 100,
          colour: s.outcome === 'rocket' ? '#22d3ee' : s.outcome === 'clean' ? '#34d399' : '#f43f5e',
        })),
        '#22d3ee'
      );
      return {
        eventId: 'swimming-200m',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'OFFICIAL TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'AVG O₂ SAT', value: `${summary.avgO2Pct}%` },
          { label: 'ROCKET TURNS', value: `${summary.rocketTurns}/4` },
        ],
        labTitle: 'Week 6 Cardiorespiratory & O₂ Delivery Telemetry',
        labSummary: `Mean turn O₂ saturation: ${summary.avgO2Pct}% · Streamlined rocket push-offs: ${summary.rocketTurns}/4.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'swimming-200m',
        phase: sim.phase,
        distanceMetres: Number(sim.distanceMetres.toFixed(1)),
        o2Pct: Math.round(sim.o2Pct),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {},
  };
}
