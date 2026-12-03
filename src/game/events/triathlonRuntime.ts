import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { clamp } from '../../shared/rules/timing';
import {
  ROSS_COACH_TIME_SEC,
  TRI_BIKE_END,
  TRI_SWIM_END,
  TRI_TOTAL_METRES,
  TriathlonSimulation,
} from '../../shared/rules/triathlonPhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { addQueenslandBackdrop } from '../core/stadiumProps';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Chase', 'Helicopter Coast'] as const;

export function createTriathlonRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new TriathlonSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#f4a261');
  scene.fog = new THREE.Fog('#e76f51', 80, 290);
  scene.add(new THREE.HemisphereLight('#fde68a', '#1e293b', 1.35));
  const sun = new THREE.DirectionalLight('#ffe8cc', 2.4);
  sun.position.set(20, 32, -25);
  scene.add(sun);

  addQueenslandBackdrop(scene, {
    topHex: '#1d3557',
    midHex: '#e76f51',
    horizonHex: '#f4a261',
    sunHex: '#ffd166',
    backdropZ: TRI_TOTAL_METRES + 75,
    backdropWidth: 360,
    backdropHeight: 96,
  });

  // Visual Leg 1 (0..250m): Alexandra Headland Ocean Surf + Norfolk Pines
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(60, TRI_SWIM_END + 10),
    new THREE.MeshStandardMaterial({
      color: '#0284c7',
      emissive: '#0369a1',
      emissiveIntensity: 0.35,
      roughness: 0.22,
    })
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(0, 0, TRI_SWIM_END / 2);
  scene.add(ocean);

  const sand = new THREE.Mesh(
    new THREE.PlaneGeometry(40, TRI_SWIM_END + 10),
    new THREE.MeshStandardMaterial({ color: '#e9c46a', roughness: 0.9 })
  );
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(26, 0.05, TRI_SWIM_END / 2);
  scene.add(sand);

  // Visual Leg 2 (250..650m): Coastal Sunset Bike Esplanade
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(10, TRI_BIKE_END - TRI_SWIM_END),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.02, (TRI_SWIM_END + TRI_BIKE_END) / 2);
  scene.add(road);

  // Visual Leg 3 (650..1000m): Floodlit Terracotta Stadium Straight + Arch
  const stadiumTrack = new THREE.Mesh(
    new THREE.PlaneGeometry(11, TRI_TOTAL_METRES - TRI_BIKE_END + 24),
    new THREE.MeshStandardMaterial({ color: '#a94432', roughness: 0.78 })
  );
  stadiumTrack.rotation.x = -Math.PI / 2;
  stadiumTrack.position.set(0, 0.03, (TRI_BIKE_END + TRI_TOTAL_METRES) / 2);
  scene.add(stadiumTrack);

  // Transition arches (T1 & T2) + Final Stadium Arch
  const archMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', metalness: 0.4 });
  for (const az of [TRI_SWIM_END, TRI_BIKE_END, TRI_TOTAL_METRES]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.32, 10, 32, Math.PI), archMat);
    arch.position.set(0, 0, az);
    scene.add(arch);
  }

  // Player Athlete + Coach Ross Clark (#15 in Navy & Gold)
  const player = new TrackAthlete3D(ctx.athlete);
  scene.add(player.root);

  const rossCoach = new TrackAthlete3D({
    modelId: 'river',
    nickname: 'R. CLARK',
    primaryHex: '#1948a2',
    accentHex: '#fbc644',
    hairHex: '#8d572f',
    bibNumber: 15,
  });
  scene.add(rossCoach.root);

  // Simple aero bike frame that activates cleanly during Leg 2
  const buildBikeFrame = (colourHex: string) => {
    const b = new THREE.Group();
    const wheel = new THREE.TorusGeometry(0.32, 0.04, 8, 20);
    const wMat = new THREE.MeshStandardMaterial({ color: '#0f172a' });
    const f = new THREE.Mesh(wheel, wMat);
    f.rotation.y = Math.PI / 2;
    f.position.set(0, 0.34, 0.55);
    const r = f.clone();
    r.position.z = -0.55;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.38, 1.0),
      new THREE.MeshStandardMaterial({ color: colourHex })
    );
    frame.position.set(0, 0.58, 0);
    b.add(f, r, frame);
    b.visible = false;
    scene.add(b);
    return b;
  };
  const playerBike = buildBikeFrame(ctx.athlete.primaryHex);
  const rossBike = buildBikeFrame('#1948a2');

  const camPos = new THREE.Vector3(0.8, 2.8, -6);
  const camLook = new THREE.Vector3(0, 1.0, 10);
  let commentary: string | null = 'Welcome to Alexandra Headland — catch Coach Ross Clark (#15)!';
  let commentaryTimer = 3.0;

  return {
    eventId: 'triathlon-finale',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      const prevLeg = sim.currentLeg;
      sim.step(dtSec);

      if (commentaryTimer > 0) {
        commentaryTimer -= dtSec;
        if (commentaryTimer <= 0) commentary = null;
      }
      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.currentLeg !== prevLeg) {
        ctx.sound.playGateSuccess();
        commentary =
          sim.currentLeg === 'BIKE'
            ? 'Out of the Alex Headland surf — fast T1 into the coastal bike leg!'
            : 'Into the floodlit Sunshine Coast Stadium — sprint down #15 Ross Clark!';
        commentaryTimer = 3.2;
      }

      const animDt =
        sim.phase === 'focus-reading' || sim.phase === 'study-pause'
          ? 0
          : sim.phase === 'focus-answering'
            ? dtSec * 0.14
            : dtSec;

      playerBike.visible = sim.currentLeg === 'BIKE';
      playerBike.position.set(-1.1, 0.02, sim.distanceMetres);
      player.updatePose({
        x: -1.1,
        y: sim.currentLeg === 'SWIM' ? -0.75 : sim.currentLeg === 'BIKE' ? 0.35 : 0.03,
        z: sim.distanceMetres,
        speedMs: sim.speedMs,
        mode: sim.phase === 'finished' ? 'finished' : 'sprint',
        dtSec: animDt,
      });

      rossBike.visible = sim.rossLeg === 'BIKE';
      rossBike.position.set(1.1, 0.02, sim.rossDistanceMetres);
      rossCoach.updatePose({
        x: 1.1,
        y: sim.rossLeg === 'SWIM' ? -0.75 : sim.rossLeg === 'BIKE' ? 0.35 : 0.03,
        z: sim.rossDistanceMetres,
        speedMs: 12.6,
        mode: sim.rossDistanceMetres >= TRI_TOTAL_METRES ? 'finished' : 'sprint',
        dtSec: animDt,
      });

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(9.5, 8.5, sim.distanceMetres - 11)
          : new THREE.Vector3(0.4, 2.7, sim.distanceMetres - 6.8);
      const targetLook = new THREE.Vector3(0, 1.0, sim.distanceMetres + 10);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const gapMetres = sim.distanceMetres - sim.rossDistanceMetres;
      const gapText =
        gapMetres >= 0
          ? `+${gapMetres.toFixed(0)}m AHEAD OF #15`
          : `${Math.abs(gapMetres).toFixed(0)}m BEHIND #15`;
      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';

      return {
        eventId: 'triathlon-finale',
        eventTitle: 'TRIATHLON FINALE',
        weekPill: `W${ctx.week} · vs ROSS CLARK (#15)`,
        clockText: `${sim.officialTimeSec.toFixed(2)}s`,
        rightStatText: `${sim.currentLeg} · ${gapText}`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.distanceMetres >= 880 && sim.phase === 'racing'
            ? 'STADIUM HOME STRAIGHT — KICK PAST #15 [SPACE]!'
            : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `COURSE PROGRESS ${Math.round((sim.distanceMetres / TRI_TOTAL_METRES) * 100)}%`,
          pct: clamp((sim.distanceMetres / TRI_TOTAL_METRES) * 100, 0, 100),
          accent: gapMetres >= 0 ? '#34d399' : '#fbbf24',
        },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'primary-cadence',
                primaryLabel: `${sim.currentLeg} SURGE [SPACE]`,
                cadenceCursorPct: Math.round(((sim.distanceMetres % 50) / 50) * 92),
              },
        commentaryText: commentary,
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: `Triathlon ${sim.currentLeg} Gate Review`,
                banner: sim.verdictFlash?.title ?? 'Transition Check',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Continue Finale',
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
      sim.kickBurst();
      ctx.sound.playFootstep(1.3);
    },
    continueFromPause() {
      sim.continueStudyPause();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.rossDefeated || summary.medal === 'gold');
      const spec = getEventById('triathlon-finale');
      const svg = buildBarChartSvg(
        'GATE SPLIT vs ROSS #15 (FASTEST SURGE)',
        summary.splits.map((s, idx) => ({
          label: `${s.leg[0]}${idx + 1}`,
          valueNorm: clamp((s.rossTimeSec / Math.max(1, s.playerTimeSec)) * 0.72, 0.15, 1),
          colour: s.outcome === 'surge' ? '#34d399' : s.outcome === 'clean' ? '#fbbf24' : '#f43f5e',
        }))
      );
      return {
        eventId: 'triathlon-finale',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'YOUR FINISH', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'ROSS CLARK #15', value: `${ROSS_COACH_TIME_SEC.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'DUEL VERDICT', value: summary.rossDefeated ? 'VICTORY!' : 'RUNNER-UP' },
        ],
        labTitle: summary.rossDefeated
          ? 'Championship Finale Victory — Course Crown Unlocked!'
          : 'Week 12 Triathlon Finale Telemetry',
        labSummary: `${summary.rossDefeated ? 'You out-sprinted Coach Ross Clark (#15) down the Sunshine Coast home straight!' : 'Finish under 79.50 s to defeat Ross Clark (#15).'} Transition bonus earned: -${sim.transitionBonusSec.toFixed(1)}s.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
        rossDefeated: summary.rossDefeated,
        coachQuote: summary.coachQuote,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'triathlon-finale',
        phase: sim.phase,
        distanceMetres: Number(sim.distanceMetres.toFixed(1)),
        rossDistanceMetres: Number(sim.rossDistanceMetres.toFixed(1)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      player.dispose();
      rossCoach.dispose();
    },
  };
}
