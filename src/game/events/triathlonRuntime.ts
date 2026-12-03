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
import {
  addQueenslandBackdrop,
  buildDetailedTrackBike,
  buildInstancedCrowd,
  ParticleBurstSystem,
} from '../core/stadiumProps';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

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
  scene.fog = new THREE.Fog('#e76f51', 85, 310);
  scene.add(new THREE.HemisphereLight('#fde68a', '#1e293b', 1.4));
  const sun = new THREE.DirectionalLight('#ffe8cc', 2.4);
  sun.position.set(20, 32, -25);
  scene.add(sun);

  addQueenslandBackdrop(scene, {
    topHex: '#1d3557',
    midHex: '#e76f51',
    horizonHex: '#f4a261',
    sunHex: '#ffd166',
    backdropHeight: 96,
    backdropY: 32,
  });

  // Procedural Animated Ocean Surf Texture for Leg 1 (0..250m)
  const surfCanvas = document.createElement('canvas');
  surfCanvas.width = 256;
  surfCanvas.height = 256;
  const sctx = surfCanvas.getContext('2d')!;
  sctx.fillStyle = '#0284c7';
  sctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 240; i++) {
    sctx.fillStyle = i % 3 === 0 ? 'rgba(224,242,254,0.3)' : 'rgba(56,189,248,0.28)';
    sctx.fillRect((i * 71) % 256, (i * 113) % 256, 18, 5);
  }
  const surfTex = new THREE.CanvasTexture(surfCanvas);
  surfTex.wrapS = THREE.RepeatWrapping;
  surfTex.wrapT = THREE.RepeatWrapping;
  surfTex.repeat.set(4, 18);
  surfTex.colorSpace = THREE.SRGBColorSpace;

  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(66, TRI_SWIM_END + 14),
    new THREE.MeshStandardMaterial({
      map: surfTex,
      color: '#0ea5e9',
      emissive: '#0369a1',
      emissiveIntensity: 0.35,
      roughness: 0.2,
    })
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(0, 0, TRI_SWIM_END / 2);
  scene.add(ocean);

  const sand = new THREE.Mesh(
    new THREE.PlaneGeometry(44, TRI_SWIM_END + 14),
    new THREE.MeshStandardMaterial({ color: '#e9c46a', roughness: 0.9 })
  );
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(27, 0.05, TRI_SWIM_END / 2);
  scene.add(sand);

  // Whitewater Shoreline Foam Ribbon + Orange Surf Buoys + Norfolk Island Pines
  const foamStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, TRI_SWIM_END + 12),
    new THREE.MeshBasicMaterial({ color: '#f0f9ff', transparent: true, opacity: 0.65 })
  );
  foamStrip.rotation.x = -Math.PI / 2;
  foamStrip.position.set(5.4, 0.04, TRI_SWIM_END / 2);
  scene.add(foamStrip);

  const buoyMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.35 });
  for (const bz of [55, 115, 175, 235]) {
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 12), buoyMat);
    buoy.position.set(3.2, 0.35, bz);
    scene.add(buoy);
  }

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.9 });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.8 });
  for (let pz = 20; pz < TRI_SWIM_END; pz += 38) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 7.5, 8), trunkMat);
    trunk.position.set(14.5, 3.75, pz);
    scene.add(trunk);
    for (let k = 0; k < 3; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.3 - k * 0.45, 2.8, 8), pineMat);
      cone.position.set(14.5, 6.2 + k * 1.45, pz);
      scene.add(cone);
    }
  }

  // Visual Leg 2 (250..650m): Coastal Sunset Bike Esplanade + Centre Dashed Line + Guardrails
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(10.5, TRI_BIKE_END - TRI_SWIM_END),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.02, (TRI_SWIM_END + TRI_BIKE_END) / 2);
  scene.add(road);

  const stripeMat = new THREE.MeshBasicMaterial({ color: '#fbbf24' });
  for (let rz = TRI_SWIM_END + 10; rz < TRI_BIKE_END - 8; rz += 16) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 6.5), stripeMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.03, rz);
    scene.add(dash);
  }

  // Visual Leg 3 (650..1000m): Floodlit Terracotta Stadium Straight + Lanes + Pylons + Spectators
  const stadiumTrack = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, TRI_TOTAL_METRES - TRI_BIKE_END + 30),
    new THREE.MeshStandardMaterial({ color: '#a94432', roughness: 0.78 })
  );
  stadiumTrack.rotation.x = -Math.PI / 2;
  stadiumTrack.position.set(0, 0.03, (TRI_BIKE_END + TRI_TOTAL_METRES) / 2 + 4);
  scene.add(stadiumTrack);

  const laneLineMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  for (const lx of [-2.4, 0, 2.4]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, TRI_TOTAL_METRES - TRI_BIKE_END + 16), laneLineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(lx, 0.04, (TRI_BIKE_END + TRI_TOTAL_METRES) / 2);
    scene.add(line);
  }

  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -10.5, zStart: TRI_BIKE_END + 20, zEnd: TRI_TOTAL_METRES, rows: 3, cols: 30, stepXDir: -1, baseY: 0.6 },
    { xCenter: 10.5, zStart: TRI_BIKE_END + 20, zEnd: TRI_TOTAL_METRES, rows: 3, cols: 30, stepXDir: 1, baseY: 0.6 },
  ]);

  const poleMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.6 });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  for (const fz of [720, 840, 960]) {
    for (const side of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 15, 10), poleMat);
      mast.position.set(side * 16.5, 7.5, fz);
      scene.add(mast);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 0.4), lampMat);
      bank.position.set(side * 15.8, 14.8, fz);
      bank.rotation.y = side * 0.4;
      scene.add(bank);
    }
  }

  // Transition arches (T1 & T2) + Final Floodlit Stadium Finish Arch
  const archMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', metalness: 0.45 });
  for (const az of [TRI_SWIM_END, TRI_BIKE_END, TRI_TOTAL_METRES]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.32, 10, 32, Math.PI), archMat);
    arch.position.set(0, 0, az);
    scene.add(arch);
  }

  const tape = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 0.24, 0.08),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  tape.position.set(0, 1.15, TRI_TOTAL_METRES);
  scene.add(tape);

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

  const playerBike = buildDetailedTrackBike(ctx.athlete.primaryHex, true);
  playerBike.group.visible = false;
  scene.add(playerBike.group);

  const rossBike = buildDetailedTrackBike('#1948a2', false);
  rossBike.group.visible = false;
  scene.add(rossBike.group);

  const fxParticles = new ParticleBurstSystem(scene, 96, {
    colour: '#fde047',
    size: 0.16,
    gravity: 6.0,
  });

  const camPos = new THREE.Vector3(0.8, 2.8, -6);
  const camLook = new THREE.Vector3(0, 1.0, 10);
  let commentary: string | null = 'Welcome to Alexandra Headland — catch Coach Ross Clark (#15)!';
  let commentaryTimer = 3.0;
  let cycleClock = 0;
  let finishBurstFired = false;

  return {
    eventId: 'triathlon-finale',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      const prevLeg = sim.currentLeg;

      if (sim.phase === 'racing') {
        // ~1.75x brisk live action during racing while keeping Focus timers strictly 1.0x
        for (const scale of [1.0, 0.75]) {
          if (sim.phase !== 'racing') break;
          sim.step(dtSec * scale);
        }
      } else {
        sim.step(dtSec);
      }

      fxParticles.step(dtSec);
      crowd.update(dtSec, sim.currentLeg === 'RUN' ? 0.9 : 0.2);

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
      if (sim.phase === 'finished' && !finishBurstFired) {
        finishBurstFired = true;
        tape.visible = false;
        fxParticles.emit(
          new THREE.Vector3(-1.1, 1.6, TRI_TOTAL_METRES),
          new THREE.Vector3(0, 4.5, 0),
          6.0,
          48,
          1.4
        );
      }

      surfTex.offset.y = (surfTex.offset.y - dtSec * 0.25) % 1;
      const animDt =
        sim.phase === 'focus-reading' || sim.phase === 'study-pause'
          ? 0
          : sim.phase === 'focus-answering'
            ? dtSec * 0.14
            : dtSec;
      cycleClock += animDt * 1.45;

      // Player leg visuals (Swim crawl -> Aero road bike -> Stadium sprint)
      const pBikeOn = sim.currentLeg === 'BIKE';
      const pSwim = sim.currentLeg === 'SWIM';
      playerBike.group.visible = pBikeOn;
      playerBike.group.position.set(-1.1, 0.02, sim.distanceMetres);
      if (pBikeOn) {
        playerBike.frontWheel.rotation.x += sim.speedMs * animDt * 1.9;
        playerBike.rearWheel.rotation.x += sim.speedMs * animDt * 1.9;
        playerBike.crankGroup.rotation.x = cycleClock * Math.PI * 2;
      }
      player.setShadowVisible(!pSwim);
      const pMode: AthletePoseMode =
        sim.phase === 'finished'
          ? 'finished'
          : pSwim
            ? 'swimming-crawl'
            : pBikeOn
              ? 'cycling-aero'
              : 'sprint';
      player.updatePose({
        x: -1.1,
        y: pSwim ? -0.1 : pBikeOn ? 0.44 : 0.03,
        z: pBikeOn ? sim.distanceMetres - 0.06 : sim.distanceMetres,
        speedMs: sim.speedMs,
        mode: pMode,
        armPhase: cycleClock % 1,
        dtSec: animDt,
      });

      if (sim.phase === 'racing' && (pSwim || sim.surgeTimerSec > 0) && Math.random() < 0.65) {
        fxParticles.emit(
          new THREE.Vector3(-1.1, pSwim ? 0.08 : 0.5, sim.distanceMetres - 0.6),
          new THREE.Vector3(0, 1.3, -1.5),
          1.5,
          2,
          0.35
        );
      }

      // Coach Ross Clark (#15) leg visuals
      const rBikeOn = sim.rossLeg === 'BIKE';
      const rSwim = sim.rossLeg === 'SWIM';
      rossBike.group.visible = rBikeOn;
      rossBike.group.position.set(1.1, 0.02, sim.rossDistanceMetres);
      if (rBikeOn) {
        rossBike.frontWheel.rotation.x += 14 * animDt * 1.9;
        rossBike.rearWheel.rotation.x += 14 * animDt * 1.9;
      }
      rossCoach.setShadowVisible(!rSwim);
      const rMode: AthletePoseMode =
        sim.rossDistanceMetres >= TRI_TOTAL_METRES
          ? 'finished'
          : rSwim
            ? 'swimming-crawl'
            : rBikeOn
              ? 'cycling-aero'
              : 'sprint';
      rossCoach.updatePose({
        x: 1.1,
        y: rSwim ? -0.1 : rBikeOn ? 0.44 : 0.03,
        z: rBikeOn ? sim.rossDistanceMetres - 0.06 : sim.rossDistanceMetres,
        speedMs: 12.6,
        mode: rMode,
        armPhase: (cycleClock + 0.3) % 1,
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
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number) {
      if (sim.phase !== 'racing') return;
      const barW = Math.min(320, w - 32);
      const bx = w - barW - 18;
      const by = commentary ? 96 : 64;

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.86)';
      c.strokeStyle = 'rgba(251, 191, 36, 0.42)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(bx, by, barW, 34, 10);
      c.fill();
      c.stroke();

      const tx = bx + 14;
      const tw = barW - 28;
      // Coloured tri-leg segments (25% Swim, 40% Bike, 35% Run)
      c.fillStyle = 'rgba(14, 165, 233, 0.45)';
      c.fillRect(tx, by + 18, tw * 0.25, 7);
      c.fillStyle = 'rgba(148, 163, 184, 0.45)';
      c.fillRect(tx + tw * 0.25, by + 18, tw * 0.4, 7);
      c.fillStyle = 'rgba(225, 29, 72, 0.45)';
      c.fillRect(tx + tw * 0.65, by + 18, tw * 0.35, 7);

      const rossX = tx + clamp(sim.rossDistanceMetres / TRI_TOTAL_METRES, 0, 1) * tw;
      const playerX = tx + clamp(sim.distanceMetres / TRI_TOTAL_METRES, 0, 1) * tw;

      c.fillStyle = '#3b82f6';
      c.beginPath();
      c.arc(rossX, by + 21.5, 4.5, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#34d399';
      c.beginPath();
      c.arc(playerX, by + 21.5, 5.2, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#e2e8f0';
      c.font = '700 10px sans-serif';
      c.textAlign = 'left';
      c.fillText('SWIM · BIKE · RUN', bx + 14, by + 12);
      c.textAlign = 'right';
      const diff = sim.distanceMetres - sim.rossDistanceMetres;
      c.fillStyle = diff >= 0 ? '#34d399' : '#fbbf24';
      c.fillText(diff >= 0 ? `+${diff.toFixed(0)}m vs #15` : `${diff.toFixed(0)}m vs #15`, bx + barW - 14, by + 12);
      c.restore();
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
        leg: sim.currentLeg,
        distanceMetres: Number(sim.distanceMetres.toFixed(1)),
        rossDistanceMetres: Number(sim.rossDistanceMetres.toFixed(1)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      surfTex.dispose();
      player.dispose();
      rossCoach.dispose();
    },
  };
}
