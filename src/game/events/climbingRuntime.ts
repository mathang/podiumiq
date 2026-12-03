import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import {
  CLIMB_CRUX_HEIGHTS,
  CLIMB_TOP_METRES,
  ClimbingSimulation,
  type HoldLane,
} from '../../shared/rules/climbingPhysics';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildInstancedCrowd, ParticleBurstSystem } from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Climber Follow', 'Pavilion Wide'] as const;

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
  scene.fog = new THREE.Fog('#c7e2ee', 28, 85);
  scene.add(new THREE.HemisphereLight('#fff8eb', '#334155', 1.55));
  const sun = new THREE.DirectionalLight('#fff2d4', 2.3);
  sun.position.set(10, 19, 13);
  scene.add(sun);

  const wallFrontZ = (h: number): number => -1.35 + (h / 16.5) * 2.4;

  // Blue crash mat floor + pavilion surround
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.88 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const crashMat = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 0.36, 5.2),
    new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.75 })
  );
  crashMat.position.set(0, 0.18, 0.5);
  scene.add(crashMat);

  // Exposed Glulam Timber Pavilion Ceiling Beams
  const beamMat = new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.65 });
  for (const bx of [-6, 0, 6]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.7, 16), beamMat);
    beam.position.set(bx, 18.2, 2);
    scene.add(beam);
  }

  // Spectators flanking climbing hall
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -7.5, zStart: 3, zEnd: 11, rows: 3, cols: 8, stepXDir: -1, baseY: 0.35 },
    { xCenter: 7.5, zStart: 3, zEnd: 11, rows: 3, cols: 8, stepXDir: 1, baseY: 0.35 },
  ]);

  // Sculptural Geometric Overhang Climbing Wall
  const wallGroup = new THREE.Group();
  const tealWall = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 16.8, 0.45),
    new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.62 })
  );
  tealWall.position.set(0, 8.3, -1.6 + 1.15);
  tealWall.rotation.x = 0.145;
  wallGroup.add(tealWall);

  const coralPanel = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 13.8, 0.52),
    new THREE.MeshStandardMaterial({ color: '#f26b58', roughness: 0.6 })
  );
  coralPanel.position.set(-2.0, 7.6, -1.52 + 1.1);
  coralPanel.rotation.x = 0.145;
  wallGroup.add(coralPanel);

  // Triangular climbing volumes mounted on face
  const volMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.75 });
  for (const [vx, vh] of [
    [-1.4, 4.2],
    [1.35, 7.5],
    [-0.9, 10.8],
    [1.1, 13.0],
  ]) {
    const vol = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.1, 4), volMat);
    vol.rotation.set(0.7, 0.3, 0.4);
    vol.position.set(vx, vh, wallFrontZ(vh) + 0.05);
    wallGroup.add(vol);
  }

  // Exact interactive holds matching sim.holds!
  const holdMeshes: THREE.Mesh<THREE.DodecahedronGeometry, THREE.MeshStandardMaterial>[] = [];
  for (const h of sim.holds) {
    const mat = new THREE.MeshStandardMaterial({
      color: h.isCrux ? '#f43f5e' : h.lane === 'LEFT' ? '#38bdf8' : h.lane === 'RIGHT' ? '#34d399' : '#f8fafc',
      emissive: '#000000',
      roughness: 0.4,
    });
    const hm = new THREE.Mesh(new THREE.DodecahedronGeometry(h.isCrux ? 0.17 : 0.14), mat);
    hm.position.set(h.holdX, h.heightM, wallFrontZ(h.heightM) + 0.1);
    wallGroup.add(hm);
    holdMeshes.push(hm);
  }

  // Glowing Gold Target Halo around the active hold!
  const targetHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.035, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  scene.add(targetHalo);

  // 5 Silver Quickdraw Carabiners along crux heights
  const qdMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.2 });
  const quickdrawPositions: THREE.Vector3[] = [];
  for (const qh of CLIMB_CRUX_HEIGHTS) {
    const qz = wallFrontZ(qh) + 0.16;
    const qm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.05), qdMat);
    qm.position.set(0, qh, qz);
    wallGroup.add(qm);
    quickdrawPositions.push(new THREE.Vector3(0, qh, qz));
  }

  // Top Buzzer Pad at 15m
  const buzzer = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.42, 0.26),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  buzzer.position.set(0, CLIMB_TOP_METRES + 0.1, wallFrontZ(CLIMB_TOP_METRES) + 0.15);
  wallGroup.add(buzzer);
  scene.add(wallGroup);

  // Live Belay Climbing Rope connecting anchor -> clipped quickdraws -> harness!
  const ropePoints = Array.from({ length: 8 }, () => new THREE.Vector3());
  const ropeGeo = new THREE.BufferGeometry().setFromPoints(ropePoints);
  const ropeLine = new THREE.Line(
    ropeGeo,
    new THREE.LineBasicMaterial({ color: '#fbbf24', linewidth: 2 })
  );
  ropeLine.frustumCulled = false;
  scene.add(ropeLine);

  const climber = new TrackAthlete3D(ctx.athlete);
  climber.setShadowVisible(false);
  scene.add(climber.root);

  const chalkParticles = new ParticleBurstSystem(scene, 72, {
    colour: '#f8fafc',
    size: 0.14,
    gravity: 2.2,
  });

  const camPos = new THREE.Vector3(3.4, 3.2, 8.2);
  const camLook = new THREE.Vector3(0, 2.2, 0);
  let reachClock = 0;
  let lastChalk = false;
  let climberVisX = 0;

  return {
    eventId: 'sport-climbing',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      chalkParticles.step(dtSec);
      crowd.update(dtSec, sim.dynoCount > 0 ? 0.7 : 0.15);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'finished' && prev !== 'finished') ctx.sound.playChalkBuzzer(true);

      const wallZ = wallFrontZ(sim.heightMetres) + 0.42;
      climberVisX += (sim.lateralX * 0.85 - climberVisX) * Math.min(1, dtSec * 8);

      if (sim.chalkFlashSec > 0 && !lastChalk) {
        lastChalk = true;
        ctx.sound.playChalkClap();
        chalkParticles.emit(
          new THREE.Vector3(climberVisX, sim.heightMetres + 1.15, wallZ - 0.15),
          new THREE.Vector3(0, 0.8, 0.8),
          1.8,
          28,
          0.9
        );
      } else if (sim.chalkFlashSec <= 0) {
        lastChalk = false;
      }

      if (sim.phase === 'climbing') {
        reachClock += dtSec * 1.4;
      }
      const tremorX =
        sim.forearmPumpPct >= 75 ? Math.sin(performance.now() * 0.045) * 0.028 : 0;

      // Update active glowing hold halo
      const targetHold = sim.nextHold;
      if (targetHold) {
        targetHalo.visible = true;
        targetHalo.position.set(
          targetHold.holdX,
          targetHold.heightM,
          wallFrontZ(targetHold.heightM) + 0.14
        );
        const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.14;
        targetHalo.scale.setScalar(pulse);
      } else {
        targetHalo.visible = false;
      }

      // Highlight next hold material gently
      holdMeshes.forEach((hm, idx) => {
        const isNext = targetHold?.index === idx;
        hm.material.emissive.set(isNext ? '#fbbf24' : '#000000');
        hm.material.emissiveIntensity = isNext ? 0.7 : 0;
      });

      // Climber faces INTO wall (rotationY = Math.PI) with articulated overhead reach!
      climber.updatePose({
        x: climberVisX + tremorX,
        y: Math.max(0.35, sim.heightMetres - 0.72),
        z: wallZ,
        speedMs: 0,
        mode: 'climbing-reach',
        armPhase: (reachClock + sim.moveAnimCount * 0.35) % 1,
        dipProgress: sim.lateralX,
        rotationY: Math.PI,
        dtSec,
      });

      // Thread live belay rope from crash mat -> clipped quickdraws -> harness pelvis!
      const clipCount = Math.min(quickdrawPositions.length, sim.clipsCompleted);
      const pts: THREE.Vector3[] = [new THREE.Vector3(0.4, 0.36, 0.6)];
      for (let i = 0; i < clipCount; i++) {
        pts.push(quickdrawPositions[i]);
      }
      const harness = new THREE.Vector3(climberVisX, sim.heightMetres + 0.15, wallZ + 0.05);
      while (pts.length < 8) {
        pts.push(harness);
      }
      ropeGeo.setFromPoints(pts);

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(6.8, sim.heightMetres + 1.5, 5.4)
          : new THREE.Vector3(2.9, Math.max(2.6, sim.heightMetres + 0.8), 7.8);
      const targetLook = new THREE.Vector3(0, Math.max(2.0, sim.heightMetres + 0.5), wallZ - 0.5);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, _h: number) {
      if (sim.phase !== 'climbing' || !sim.nextHold) return;
      const lane = sim.nextHold.lane;
      const label =
        lane === 'LEFT' ? '← HOLD LEFT [A]' : lane === 'RIGHT' ? '→ HOLD RIGHT [D]' : '↑ REACH UP [W/SPACE]';

      c.save();
      const bw = 240;
      const bx = w - bw - 16;
      const by = 60;
      c.fillStyle = 'rgba(9, 17, 31, 0.88)';
      c.strokeStyle = '#fbbf24';
      c.lineWidth = 1.6;
      c.beginPath();
      c.roundRect(bx, by, bw, 56, 12);
      c.fill();
      c.stroke();

      c.fillStyle = '#94a3b8';
      c.font = '700 10px sans-serif';
      c.textAlign = 'left';
      c.fillText(`NEXT HOLD · ${sim.clipsCompleted}/5 QUICKDRAWS`, bx + 12, by + 18);

      c.fillStyle = '#fbbf24';
      c.font = '800 16px sans-serif';
      c.fillText(label, bx + 12, by + 42);
      c.restore();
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
          sim.forearmPumpPct >= 78 ? 'HIGH FOREARM PUMP — SHAKE CHALK [SHIFT]!' : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `FOREARM PUMP ${Math.round(sim.forearmPumpPct)}%`,
          pct: sim.forearmPumpPct,
          accent: sim.forearmPumpPct >= 75 ? '#f43f5e' : sim.forearmPumpPct >= 50 ? '#fbbf24' : '#34d399',
        },
        controls: inFocus
          ? { mode: 'none' }
          : {
              mode: 'climb-holds',
              secondaryLabel: 'CHALK [SHIFT]',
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
    },
    triggerSecondaryAction() {
      ctx.sound.unlock();
      sim.shakeChalk();
    },
    selectCustomControl(actionId: string) {
      ctx.sound.unlock();
      if (actionId === 'LEFT' || actionId === 'UP' || actionId === 'RIGHT') {
        sim.selectHoldDirection(actionId as HoldLane);
      }
    },
    continueFromPause() {
      sim.continueStudyPause();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const s = sim.getSummary();
      const spec = getEventById('sport-climbing');
      return {
        eventId: 'sport-climbing',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${s.heightMetres.toFixed(1)}m (${s.officialTimeSec.toFixed(2)}s)`,
        points: s.points,
        medal: s.medal,
        summaryTiles: [
          { label: 'HEIGHT', value: `${s.heightMetres.toFixed(1)}m` },
          { label: 'CLIMB TIME', value: `${s.officialTimeSec.toFixed(2)}s` },
          { label: 'DYNOS HIT', value: String(s.dynoCount) },
          { label: 'DECATHLON PTS', value: String(s.points) },
        ],
        labTitle: 'FITT Overload & Forearm Lactate Profile',
        labSummary: `${s.dynoCount} dynamic crux dynos & ${s.clipsCompleted}/5 quickdraw clips completed up the ${s.heightMetres.toFixed(1)}m overhang.`,
        labSvgHtml: buildLineChartSvg(
          'FOREARM PUMP ACROSS CRUX ZONES (%)',
          s.cruxRecords.map((r, i) => ({
            xNorm: i / Math.max(1, s.cruxRecords.length - 1),
            yNorm: r.forearmPumpPct / 100,
            colour: r.outcome === 'dyno' ? '#34d399' : r.outcome === 'steady' ? '#22d3ee' : '#f43f5e',
          })),
          '#fbbf24'
        ),
        reviews: s.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'sport-climbing',
        phase: sim.phase,
        heightMetres: Number(sim.heightMetres.toFixed(1)),
        nextHoldLane: sim.nextHold?.lane ?? 'UP',
        forearmPumpPct: Math.round(sim.forearmPumpPct),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      climber.dispose();
    },
  };
}
