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
import { buildInstancedCrowd, ParticleBurstSystem } from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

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
  scene.fog = new THREE.Fog('#0c4a6e', 30, 108);
  scene.add(new THREE.HemisphereLight('#e0f2fe', '#0284c7', 1.7));
  const skylights = new THREE.DirectionalLight('#ffffff', 2.1);
  skylights.position.set(8, 22, 20);
  scene.add(skylights);

  // Olympic 50m Aquatic Centre Pool Floor & Deck
  const poolFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 52),
    new THREE.MeshStandardMaterial({ color: '#0369a1', roughness: 0.4 })
  );
  poolFloor.rotation.x = -Math.PI / 2;
  poolFloor.position.set(0, -1.8, 25);
  scene.add(poolFloor);

  const deckMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78 });
  for (const side of [-1, 1]) {
    const deckSide = new THREE.Mesh(new THREE.BoxGeometry(10, 0.8, 56), deckMat);
    deckSide.position.set(side * 13, 0.1, 25);
    scene.add(deckSide);
  }
  const startDeck = new THREE.Mesh(new THREE.BoxGeometry(20, 0.9, 5), deckMat);
  startDeck.position.set(0, 0.12, -2.5);
  scene.add(startDeck);

  // Black lane T-lines + Glowing World-Record Laser Pace Line
  const blackMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
  for (const lx of [-3.5, 0, 3.5]) {
    const laneLine = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 48), blackMat);
    laneLine.rotation.x = -Math.PI / 2;
    laneLine.position.set(lx, -1.78, 25);
    scene.add(laneLine);
  }
  const laserLine = new THREE.Mesh(
    new THREE.BoxGeometry(11.5, 0.08, 0.18),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  laserLine.position.set(0, -1.62, 0);
  scene.add(laserLine);

  // Procedural Caustic Translucent Water Plane
  const wc = document.createElement('canvas');
  wc.width = 256;
  wc.height = 256;
  const wctx = wc.getContext('2d')!;
  wctx.fillStyle = '#0284c7';
  wctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 240; i++) {
    wctx.strokeStyle = 'rgba(224, 242, 254, 0.25)';
    wctx.lineWidth = 2;
    wctx.beginPath();
    wctx.arc((i * 53) % 256, (i * 97) % 256, 12 + (i % 8), 0, Math.PI * 2);
    wctx.stroke();
  }
  const waterTex = new THREE.CanvasTexture(wc);
  waterTex.wrapS = THREE.RepeatWrapping;
  waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(4, 14);
  waterTex.colorSpace = THREE.SRGBColorSpace;

  const waterSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 52),
    new THREE.MeshStandardMaterial({ map: waterTex, color: '#38bdf8', transparent: true, opacity: 0.42, roughness: 0.12 })
  );
  waterSurface.rotation.x = -Math.PI / 2;
  waterSurface.position.set(0, 0, 25);
  scene.add(waterSurface);

  // Tiled end turn walls & Starting Blocks (lanes -3.5, 0, +3.5)
  const wallMat = new THREE.MeshStandardMaterial({ color: '#bae6fd', roughness: 0.3 });
  for (const wz of [-0.5, 50.5]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 1.0), wallMat);
    wall.position.set(0, -0.6, wz);
    scene.add(wall);
  }
  const blockMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
  for (const bx of [-3.5, 0, 3.5]) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 0.72), blockMat);
    block.position.set(bx, 0.55, -0.7);
    scene.add(block);
  }

  // Segmented Wave-Breaker Lane Ropes + 5m Backstroke Pennant Flags
  const floatMatA = new THREE.MeshStandardMaterial({ color: '#f43f5e' });
  const floatMatB = new THREE.MeshStandardMaterial({ color: '#f8fafc' });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#fbbf24' });
  for (const rx of [-1.75, 1.75, -5.25, 5.25]) {
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 50, 8), ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.set(rx, 0.03, 25);
    scene.add(rope);
    for (let k = 0; k < 24; k++) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.35, 8),
        k % 2 === 0 ? floatMatA : floatMatB
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.set(rx, 0.03, 1.5 + k * 2.0);
      scene.add(disc);
    }
  }

  const cordMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
  for (const fz of [5, 45]) {
    const cord = new THREE.Mesh(new THREE.BoxGeometry(18, 0.03, 0.03), cordMat);
    cord.position.set(0, 2.15, fz);
    scene.add(cord);
    for (let px = -7; px <= 7; px += 1.4) {
      const flag = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.38, 3),
        new THREE.MeshBasicMaterial({ color: Math.abs(Math.round(px)) % 2 === 0 ? '#22d3ee' : '#fbbf24' })
      );
      flag.rotation.z = Math.PI;
      flag.position.set(px, 1.95, fz);
      scene.add(flag);
    }
  }

  // Skylight roof rafters + spectator seating on left & right decks
  const trussMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.45 });
  for (let rz = 0; rz <= 50; rz += 12.5) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(28, 0.55, 0.45), trussMat);
    beam.position.set(0, 10.5, rz);
    scene.add(beam);
  }
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -12.5, zStart: 4, zEnd: 46, rows: 3, cols: 16, stepXDir: -1, baseY: 1.0 },
    { xCenter: 12.5, zStart: 4, zEnd: 46, rows: 3, cols: 16, stepXDir: 1, baseY: 1.0 },
  ]);

  // Articulated 3D Swimmers (standing on blocks during dive-start, crawl swimming thereafter)
  const playerSwimmer = new TrackAthlete3D(ctx.athlete);
  playerSwimmer.setShadowVisible(false);
  scene.add(playerSwimmer.root);

  const rivals = [
    {
      x: -3.5,
      swimmer: new TrackAthlete3D({
        modelId: 'sky',
        nickname: 'RIVAL 1',
        primaryHex: '#f59e0b',
        accentHex: '#0f172a',
        hairHex: '#1e293b',
        bibNumber: 3,
      }),
    },
    {
      x: 3.5,
      swimmer: new TrackAthlete3D({
        modelId: 'river',
        nickname: 'RIVAL 2',
        primaryHex: '#1e293b',
        accentHex: '#22d3ee',
        hairHex: '#503023',
        bibNumber: 6,
      }),
    },
  ];
  for (const r of rivals) {
    r.swimmer.setShadowVisible(false);
    scene.add(r.swimmer.root);
  }

  const splashWake = new ParticleBurstSystem(scene, 96, {
    colour: '#e0f2fe',
    size: 0.13,
    gravity: 5.0,
  });

  const camPos = new THREE.Vector3(3.8, 2.5, -4.5);
  const camLook = new THREE.Vector3(0, 0.2, 5);
  let armClock = 0;

  return {
    eventId: 'swimming-200m',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      if (sim.phase === 'swimming') {
        // ~2.35x cruise pacing strictly while swimming so 200m flows crisply without altering Focus clocks
        for (const scale of [1.0, 1.0, 0.35]) {
          if (sim.phase !== 'swimming') break;
          sim.step(dtSec * scale);
        }
      } else {
        sim.step(dtSec);
      }

      splashWake.step(dtSec);
      crowd.update(dtSec, sim.turnBurstSec > 0 ? 0.8 : 0.2);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'swimming' && prev === 'dive-start') ctx.sound.playWaterSplash(false);
      if (sim.phase === 'swimming' && (prev === 'focus-reading' || prev === 'focus-answering')) {
        ctx.sound.playWaterSplash(sim.o2Pct < 55);
      }

      waterTex.offset.x = (waterTex.offset.x + dtSec * 0.04) % 1;
      waterTex.offset.y = (waterTex.offset.y + dtSec * 0.03) % 1;

      const pState = sim.poolZForDistance(sim.distanceMetres);
      armClock += dtSec * (sim.turnBurstSec > 0 ? 1.8 : 1.25);

      if (sim.phase === 'dive-start') {
        playerSwimmer.updatePose({
          x: 0,
          y: 0.9,
          z: -0.7,
          speedMs: 0,
          mode: 'diving-poise',
          rotationY: 0,
          dtSec,
        });
      } else {
        const animMode: AthletePoseMode =
          sim.phase === 'finished' ? 'finished' : 'swimming-crawl';
        playerSwimmer.updatePose({
          x: 0,
          y: sim.turnBurstSec > 1.2 ? -0.36 : -0.14,
          z: pState.z,
          speedMs: sim.speedMs,
          mode: animMode,
          armPhase: armClock % 1,
          rotationY: pState.dir === 1 ? 0 : Math.PI,
          dtSec,
        });
        if (sim.phase === 'swimming' && Math.random() < 0.7) {
          splashWake.emit(
            new THREE.Vector3(0, 0.06, pState.z - pState.dir * 0.7),
            new THREE.Vector3(0, 1.2, -pState.dir * 1.4),
            1.2,
            2,
            0.38
          );
        }
      }

      const pacePool = sim.poolZForDistance(sim.paceLineDistanceMetres());
      laserLine.position.z = pacePool.z;

      rivals.forEach((r, idx) => {
        if (sim.phase === 'dive-start') {
          r.swimmer.updatePose({
            x: r.x,
            y: 0.9,
            z: -0.7,
            speedMs: 0,
            mode: 'diving-poise',
            rotationY: 0,
            dtSec,
          });
        } else {
          const rs = sim.poolZForDistance(sim.rivalDistances[idx]);
          r.swimmer.updatePose({
            x: r.x,
            y: -0.14,
            z: rs.z,
            speedMs: 1.8,
            mode: sim.rivalDistances[idx] >= SWIM_TOTAL_DISTANCE ? 'finished' : 'swimming-crawl',
            armPhase: (armClock + idx * 0.3) % 1,
            rotationY: rs.dir === 1 ? 0 : Math.PI,
            dtSec,
          });
        }
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (sim.phase === 'dive-start') {
        targetPos.set(3.2, 2.2, -4.4);
        targetLook.set(0, 0.9, 4.0);
      } else if (cameraIndex % CAMERA_NAMES.length === 1 || sim.turnBurstSec > 1.5) {
        targetPos.set(2.4, -0.55, pState.z - pState.dir * 3.8);
        targetLook.set(0, -0.3, pState.z + pState.dir * 3.8);
      } else {
        targetPos.set(3.6, 2.45, pState.z - pState.dir * 4.6);
        targetLook.set(0, -0.1, pState.z + pState.dir * 5.2);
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
        calloutText:
          sim.phase === 'dive-start'
            ? 'TAKE YOUR MARKS — DIVE START [SPACE]!'
            : sim.turnBurstSec > 1.5
              ? 'STREAMLINED DOLPHIN KICK SURGE!'
              : null,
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
                primaryLabel: sim.phase === 'dive-start' ? 'DIVE START! [SPACE]' : 'STROKE PULSE [SPACE]',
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
      if (sim.phase === 'dive-start') {
        if (sim.triggerDiveStart()) ctx.sound.playWaterSplash(false);
        return;
      }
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
    dispose() {
      waterTex.dispose();
      playerSwimmer.dispose();
      for (const r of rivals) r.swimmer.dispose();
    },
  };
}
