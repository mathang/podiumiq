import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { scoreSprintPoints } from '../../shared/rules/scoring';
import { SPRINT_FINISH_METRES, SPRINT_GATE_POSITIONS, SprintSimulation } from '../../shared/rules/sprintPhysics';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import {
  addQueenslandBackdrop,
  buildInstancedCrowd,
  buildMondoTrackTexture,
  ParticleBurstSystem,
} from '../core/stadiumProps';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

const CAMERA_NAMES = ['Chase Track', 'Broadcast Rail', 'Finish Line'] as const;

export function createSprintRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new SprintSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#7ec2e6');
  scene.fog = new THREE.Fog('#c8d9e6', 90, 260);
  scene.add(new THREE.HemisphereLight('#fff8e6', '#334155', 1.3));
  const sun = new THREE.DirectionalLight('#fff2d4', 2.4);
  sun.position.set(24, 38, -14);
  if (ctx.host.getQuality() === 'high') {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
  }
  scene.add(sun);

  addQueenslandBackdrop(scene);

  const turf = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 260),
    new THREE.MeshStandardMaterial({ color: '#2b6a3e', roughness: 0.92 })
  );
  turf.rotation.x = -Math.PI / 2;
  turf.position.set(0, -0.02, 55);
  scene.add(turf);

  const trackTex = buildMondoTrackTexture({
    lanes: 8,
    lengthMetres: 136,
    zStart: -12,
    finishZ: SPRINT_FINISH_METRES,
    yellowLinesZ: SPRINT_GATE_POSITIONS,
  });
  const track = new THREE.Mesh(
    new THREE.PlaneGeometry(10.24, 136),
    new THREE.MeshStandardMaterial({ map: trackTex, roughness: 0.78 })
  );
  track.rotation.x = -Math.PI / 2;
  track.position.set(0, 0, 56);
  track.receiveShadow = true;
  scene.add(track);

  // Starting blocks + phase gate laser zones
  const blockMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.5 });
  for (const lx of [-2.56, -1.28, 0, 1.28]) {
    const blk = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.55), blockMat);
    blk.position.set(lx, 0.07, -0.35);
    scene.add(blk);
  }

  const gateZones = SPRINT_GATE_POSITIONS.map((gz) => {
    const zMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 2.2),
      new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.34, depthWrite: false })
    );
    zMesh.rotation.x = -Math.PI / 2;
    zMesh.position.set(0, 0.014, gz - 0.8);
    scene.add(zMesh);
    return zMesh;
  });

  // Grandstands, Floodlight Towers & Live Digital Finish Clock Gantry
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -12.8, zStart: 8, zEnd: 108, rows: 3, cols: 36, stepXDir: -1, baseY: 0.6 },
    { xCenter: 12.8, zStart: 8, zEnd: 108, rows: 3, cols: 36, stepXDir: 1, baseY: 0.6 },
  ]);

  const poleMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.55 });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  for (const fz of [24, 82]) {
    for (const side of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 16, 10), poleMat);
      mast.position.set(side * 20, 8, fz);
      scene.add(mast);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.4), lampMat);
      bank.position.set(side * 19.2, 15.8, fz);
      scene.add(bank);
    }
  }

  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = 512;
  clockCanvas.height = 96;
  const clockTex = new THREE.CanvasTexture(clockCanvas);
  clockTex.colorSpace = THREE.SRGBColorSpace;

  const updateGantryClock = () => {
    const c = clockCanvas.getContext('2d')!;
    c.fillStyle = '#09111f';
    c.fillRect(0, 0, 512, 96);
    c.strokeStyle = '#fbbf24';
    c.lineWidth = 4;
    c.strokeRect(2, 2, 508, 92);
    c.fillStyle = '#38bdf8';
    c.font = '800 22px sans-serif';
    c.textAlign = 'left';
    c.fillText('100M FINAL', 24, 58);
    c.fillStyle = '#fbbf24';
    c.font = '800 40px sans-serif';
    c.textAlign = 'right';
    c.fillText(`${sim.displayedTimeSec.toFixed(2)}s`, 488, 62);
    clockTex.needsUpdate = true;
  };
  updateGantryClock();

  for (const px of [-5.8, 5.8]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 5.4, 10), poleMat);
    post.position.set(px, 2.7, SPRINT_FINISH_METRES);
    scene.add(post);
  }
  const gantry = new THREE.Mesh(
    new THREE.BoxGeometry(12.2, 1.35, 0.42),
    new THREE.MeshBasicMaterial({ map: clockTex })
  );
  gantry.position.set(0, 4.9, SPRINT_FINISH_METRES);
  scene.add(gantry);

  const tape = new THREE.Mesh(
    new THREE.BoxGeometry(10.2, 0.12, 0.06),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  tape.position.set(0, 1.15, SPRINT_FINISH_METRES);
  scene.add(tape);

  const player = new TrackAthlete3D(ctx.athlete);
  scene.add(player.root);

  const rivals = [
    { id: 'rival-gold', x: -2.56, mesh: new TrackAthlete3D({ modelId: 'sky', nickname: 'GOLD', primaryHex: '#f59e0b', accentHex: '#0f172a', hairHex: '#201916', bibNumber: 4 }) },
    { id: 'rival-silver', x: -1.28, mesh: new TrackAthlete3D({ modelId: 'river', nickname: 'SILV', primaryHex: '#2563eb', accentHex: '#f8fafc', hairHex: '#503023', bibNumber: 8 }) },
    { id: 'rival-bronze', x: 1.28, mesh: new TrackAthlete3D({ modelId: 'sky', nickname: 'BRNZ', primaryHex: '#1e293b', accentHex: '#f8fafc', hairHex: '#ad612f', bibNumber: 12 }) },
  ];
  for (const r of rivals) scene.add(r.mesh.root);

  const surgeParticles = new ParticleBurstSystem(scene, 72, {
    colour: '#fde047',
    size: 0.14,
    gravity: 6.5,
  });

  const camPos = new THREE.Vector3(0.4, 2.2, -4.8);
  const camLook = new THREE.Vector3(0, 1.0, 8);
  let commentary: string | null = 'Settle in the blocks — wait for the gun!';
  let commentaryTimer = 2.6;
  let lastClockBucket = -1;
  let finishSparksFired = false;

  return {
    eventId: 'sprint-100m',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      surgeParticles.step(dtSec);
      crowd.update(dtSec, sim.playerZ >= 80 ? 1.0 : 0.2);

      const clockBucket = Math.floor(sim.displayedTimeSec * 10);
      if (clockBucket !== lastClockBucket) {
        lastClockBucket = clockBucket;
        updateGantryClock();
      }

      if (commentaryTimer > 0) {
        commentaryTimer -= dtSec;
        if (commentaryTimer <= 0) commentary = null;
      }
      if (sim.phase !== prev) {
        if (sim.phase === 'countdown-set') ctx.sound.playSetTone();
        if (sim.phase === 'running' && prev === 'countdown-set') {
          ctx.sound.playStarterGun();
          const rt = sim.blockReactionSec !== null ? ` · REACTION ${sim.blockReactionSec.toFixed(2)}s` : '';
          commentary = `Bang! Drive low for the first 18 m${rt}!`;
          commentaryTimer = 2.8;
        }
        if (sim.phase === 'focus-reading') ctx.sound.playFocusEnter();
        if (sim.phase === 'finished' && !finishSparksFired) {
          finishSparksFired = true;
          tape.visible = false;
          surgeParticles.emit(new THREE.Vector3(0, 1.4, SPRINT_FINISH_METRES), new THREE.Vector3(0, 4.5, 0), 5.5, 42, 1.2);
        }
      }

      gateZones.forEach((gz, idx) => {
        gz.visible = idx >= sim.nextGateIndex;
        gz.material.opacity = idx === sim.nextGateIndex ? 0.5 : 0.25;
      });

      const poseMode: AthletePoseMode =
        sim.phase === 'countdown-ready'
          ? 'blocks-ready'
          : sim.phase === 'countdown-set'
            ? 'blocks-set'
            : sim.phase === 'finished'
              ? 'finished'
              : 'sprint';
      const animDt =
        sim.phase === 'focus-reading' || sim.phase === 'study-pause'
          ? 0
          : sim.phase === 'focus-answering'
            ? dtSec * 0.14
            : dtSec;

      player.updatePose({
        x: 0,
        y: 0,
        z: sim.playerZ,
        speedMs: sim.velocityMs,
        mode: poseMode,
        dipProgress: sim.dipProgress,
        dtSec: animDt,
      });

      for (const r of rivals) {
        const st = sim.rivals.find((sr) => sr.id === r.id)!;
        r.mesh.updatePose({
          x: r.x,
          y: 0,
          z: st.zMetres,
          speedMs: st.speedMs,
          mode: sim.phase === 'countdown-ready' ? 'blocks-ready' : sim.phase === 'countdown-set' ? 'blocks-set' : 'sprint',
          dtSec: animDt,
        });
      }

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      const ci = cameraIndex % CAMERA_NAMES.length;
      if (ci === 1) {
        targetPos.set(6.5, 2.5, sim.playerZ - 1.5);
        targetLook.set(0, 1.0, sim.playerZ + 6);
      } else if (ci === 2) {
        targetPos.set(2.8, 1.6, SPRINT_FINISH_METRES + 4);
        targetLook.set(0, 1.0, sim.playerZ);
      } else {
        targetPos.set(0.35, 2.1, sim.playerZ - 4.5);
        targetLook.set(0, 0.85, sim.playerZ + 6.5);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8.5 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const t = sim.displayedTimeSec;
      const proj =
        sim.playerZ < 10
          ? 'GATE 1/4'
          : `~${scoreSprintPoints(clamp(sim.raceClockSec * (100 / sim.playerZ), 9.9, 17))} PTS`;
      let callout: string | null = null;
      if (sim.falseStartFlashSec > 0) callout = 'FALSE START — WAIT FOR THE GUN!';
      else if (sim.phase === 'countdown-ready') callout = 'ON YOUR MARKS…';
      else if (sim.phase === 'countdown-set') {
        callout = sim.countdownElapsedSec >= sim.setTriggerDelaySec ? 'GO! PRESS SPACE / TAP!' : 'SET…';
      } else if (sim.canDipNow) callout = 'FINISH TAPE — PRESS SPACE / DIP!';

      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';

      return {
        eventId: 'sprint-100m',
        eventTitle: '100M SPRINT',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${t.toFixed(2)}s`,
        rightStatText: sim.phase === 'finished' ? `${scoreSprintPoints(t)} PTS` : proj,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText: callout,
        toast: sim.verdictFlash,
        gauge: { label: 'SPEED', pct: clamp((sim.velocityMs / 11.2) * 100, 0, 100), accent: '#fbbf24' },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'primary-cadence',
                primaryLabel: sim.canDipNow
                  ? 'CHEST DIP! [SPACE]'
                  : sim.phase === 'countdown-set'
                    ? 'GO! [SPACE]'
                    : 'STRIDE PULSE [SPACE]',
                cadenceCursorPct: Math.round(sim.cadencePhase * 92),
              },
        commentaryText: commentary,
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: '100m Phase Gate Review',
                banner: sim.verdictFlash?.title ?? 'Phase Gate',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Continue Sprint',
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
      const r = sim.handlePrimaryAction();
      if (r === 'started') ctx.sound.playStarterGun();
      if (r === 'cadence-boost') ctx.sound.playFootstep(1.3);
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
      const spec = getEventById('sprint-100m');
      const svg = buildBarChartSvg(
        '4-PHASE VELOCITY PROFILE (m/s)',
        summary.splits.map((s, idx) => ({
          label: `P${idx + 1}`,
          valueNorm: (s.velocityMs - 5) / 6.5,
          colour: s.outcome === 'surge' ? '#34d399' : s.outcome === 'clean' ? '#fbbf24' : '#f43f5e',
        }))
      );
      return {
        eventId: 'sprint-100m',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'OFFICIAL TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'DRIVE SURGES', value: `${summary.surges}/4` },
          { label: 'REACTION TIME', value: `${(summary.blockReactionSec ?? 0.25).toFixed(2)}s` },
        ],
        labTitle: 'Week 1 Sprint Acceleration & Phase Telemetry',
        labSummary: `Golden Drive phases: ${summary.surges}/4 · Muscle tie-ups: ${summary.tieups} · Finish dip bonus: -${summary.dipBonusSec.toFixed(2)}s.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'sprint-100m',
        phase: sim.phase,
        canReactStart: sim.phase === 'countdown-set' && sim.countdownElapsedSec >= sim.setTriggerDelaySec,
        playerZ: Number(sim.playerZ.toFixed(2)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      trackTex.dispose();
      clockTex.dispose();
      player.dispose();
      for (const r of rivals) r.mesh.dispose();
    },
  };
}
