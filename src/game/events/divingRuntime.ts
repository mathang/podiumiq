import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import {
  DIVE_DIFFICULTIES,
  DivingSimulation,
  TARGET_SOMERSAULTS,
} from '../../shared/rules/divingPhysics';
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
import { buildInstancedCrowd, ParticleBurstSystem } from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

const CAMERA_NAMES = ['Spotlight Side', 'Tower Edge Cam'] as const;

export function createDivingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new DivingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#061121');
  scene.fog = new THREE.Fog('#061121', 20, 72);
  scene.add(new THREE.HemisphereLight('#bae6fd', '#0c4a6e', 1.55));

  const keyLight = new THREE.DirectionalLight('#fff5e6', 2.0);
  keyLight.position.set(10, 22, 14);
  scene.add(keyLight);

  const diveSpot = new THREE.SpotLight('#e0f2fe', 8.5, 45, Math.PI / 5, 0.5);
  diveSpot.position.set(4, 21, 7);
  diveSpot.target.position.set(0.6, 5, 0);
  scene.add(diveSpot);
  scene.add(diveSpot.target);

  // Pool deck & glowing aquatic dive well
  const deckMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78 });
  const deckFloor = new THREE.Mesh(new THREE.PlaneGeometry(46, 40), deckMat);
  deckFloor.rotation.x = -Math.PI / 2;
  deckFloor.position.set(0, -0.04, 0);
  scene.add(deckFloor);

  // Textured illuminated dive pool well
  const poolCanvas = document.createElement('canvas');
  poolCanvas.width = 512;
  poolCanvas.height = 512;
  const pctx = poolCanvas.getContext('2d')!;
  pctx.fillStyle = '#0369a1';
  pctx.fillRect(0, 0, 512, 512);
  pctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
  pctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 32) {
    pctx.beginPath();
    pctx.moveTo(i, 0);
    pctx.lineTo(i, 512);
    pctx.stroke();
    pctx.beginPath();
    pctx.moveTo(0, i);
    pctx.lineTo(512, i);
    pctx.stroke();
  }
  const poolTex = new THREE.CanvasTexture(poolCanvas);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  poolTex.wrapS = THREE.RepeatWrapping;
  poolTex.wrapT = THREE.RepeatWrapping;
  poolTex.repeat.set(3, 3);

  const poolSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 16),
    new THREE.MeshStandardMaterial({
      map: poolTex,
      color: '#06b6d4',
      emissive: '#0891b2',
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.15,
    })
  );
  poolSurface.rotation.x = -Math.PI / 2;
  poolSurface.position.set(5.0, 0.02, 0);
  scene.add(poolSurface);

  // Multi-Tier Olympic Concrete Dive Tower (3m, 5m, 7.5m, 10m platforms + rails + stairs)
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.55 });
  const padMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.45 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 });

  const mainSpine = new THREE.Mesh(new THREE.BoxGeometry(2.4, 10.6, 3.2), concreteMat);
  mainSpine.position.set(-3.2, 5.3, 0);
  scene.add(mainSpine);

  const rearPillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.2, 2.6), concreteMat);
  rearPillar.position.set(-5.2, 5.1, 0);
  scene.add(rearPillar);

  for (const tierH of [3.0, 5.0, 7.5, 10.0]) {
    const plat = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.36, 2.2), concreteMat);
    plat.position.set(-1.9, tierH - 0.18, 0);
    scene.add(plat);

    const blueMat = new THREE.Mesh(new THREE.BoxGeometry(3.75, 0.06, 2.05), padMat);
    blueMat.position.set(-1.9, tierH + 0.02, 0);
    scene.add(blueMat);

    // Chrome safety railings on back/sides of each platform
    for (const sz of [-0.95, 0.95]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.06), chromeMat);
      rail.position.set(-2.5, tierH + 0.9, sz);
      scene.add(rail);
      for (const px of [-3.6, -2.5, -1.4]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), chromeMat);
        post.position.set(px, tierH + 0.45, sz);
        scene.add(post);
      }
    }
  }

  // Aquatic roof trusses & LED light banks
  const trussMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.5 });
  for (const tx of [-8, 0, 8, 16]) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.7, 28), trussMat);
    truss.position.set(tx, 16.5, 0);
    scene.add(truss);
  }

  // Spectator seating along far right edge of pool
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: 15.2, zStart: -8.5, zEnd: 8.5, rows: 3, cols: 14, stepXDir: 1, baseY: 1.2 },
  ]);

  // Live 5-Judge Aquatic Scoreboard above pool wall
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 640;
  boardCanvas.height = 192;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  const scoreBoard = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 2.1, 0.22),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  scoreBoard.position.set(6.0, 5.2, -9.2);
  scene.add(scoreBoard);

  const updateJudgeBoard = () => {
    const c = boardCanvas.getContext('2d')!;
    c.fillStyle = '#09111f';
    c.fillRect(0, 0, 640, 192);
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 5;
    c.strokeRect(3, 3, 634, 186);

    c.fillStyle = '#94a3b8';
    c.font = '700 20px sans-serif';
    c.textAlign = 'left';
    c.fillText(
      `DIVE ${sim.currentDive}/3 · DD ${DIVE_DIFFICULTIES[sim.currentDive - 1].toFixed(1)} · ${sim.targetSomersaults}× TUCK`,
      24,
      36
    );
    c.textAlign = 'right';
    c.fillStyle = '#fbbf24';
    c.fillText(`SERIES ${sim.totalDivePoints.toFixed(1)} PTS`, 616, 36);

    const scores = sim.lastDiveRecord ? sim.lastDiveRecord.judgeScores : [0, 0, 0, 0, 0];
    const hasScore = Boolean(sim.lastDiveRecord);
    for (let i = 0; i < 5; i++) {
      const bx = 24 + i * 120;
      c.fillStyle = '#1e293b';
      c.fillRect(bx, 58, 108, 104);
      c.fillStyle = '#64748b';
      c.font = '700 16px sans-serif';
      c.textAlign = 'center';
      c.fillText(`J${i + 1}`, bx + 54, 84);
      c.fillStyle = hasScore ? (scores[i] >= 8.5 ? '#34d399' : '#f8fafc') : '#475569';
      c.font = '800 36px sans-serif';
      c.fillText(hasScore ? scores[i].toFixed(1) : '—', bx + 54, 138);
    }
    boardTex.needsUpdate = true;
  };
  updateJudgeBoard();

  // Dynamic whitewater splash ring + upward spray plume
  const splashRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.5, 0.16, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0 })
  );
  splashRing.rotation.x = Math.PI / 2;
  splashRing.position.set(1.9, 0.1, 0);
  scene.add(splashRing);

  const splashPlume = new ParticleBurstSystem(scene, 110, {
    colour: '#e0f2fe',
    size: 0.17,
    gravity: 12.0,
  });

  const diver = new TrackAthlete3D(ctx.athlete);
  diver.setShadowVisible(false);
  scene.add(diver.root);

  const camPos = new THREE.Vector3(2.8, 6.2, 16.5);
  const camLook = new THREE.Vector3(0.5, 5.2, 0);
  let lastSplashDive = -1;
  let lastLoggedDiveCount = 0;

  return {
    eventId: 'platform-diving',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, Boolean(input.primaryHeld));
      splashPlume.step(dtSec);
      crowd.update(dtSec, sim.phase === 'splash-result' ? 0.9 : 0.15);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'splash-result' && lastSplashDive !== sim.currentDive) {
        lastSplashDive = sim.currentDive;
        const clean = sim.lastExecutionScore >= 8.5;
        ctx.sound.playWaterSplash(!clean);
        ctx.sound.playDiveRip(clean);
        splashPlume.emit(
          new THREE.Vector3(sim.diverX, 0.18, 0),
          new THREE.Vector3(0, clean ? 3.2 : 6.4, 0),
          clean ? 2.2 : 5.4,
          clean ? 24 : 78,
          1.1
        );
      }
      if (sim.dives.length !== lastLoggedDiveCount) {
        lastLoggedDiveCount = sim.dives.length;
        updateJudgeBoard();
      }

      poolTex.offset.x = (poolTex.offset.x + dtSec * 0.025) % 1;
      poolTex.offset.y = (poolTex.offset.y + dtSec * 0.018) % 1;

      if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'takeoff-spring') {
        diver.updatePose({
          x: -0.35,
          y: 10.02,
          z: 0,
          speedMs: 0,
          mode: sim.phase === 'takeoff-spring' ? 'diving-poise' : 'finished',
          rotationY: Math.PI / 2,
          dtSec,
        });
        diver.root.rotation.z = 0;
        splashRing.material.opacity = 0;
      } else if (sim.phase === 'flight-spin') {
        const poseMode: AthletePoseMode = sim.isTucked && !sim.entryLocked ? 'diving-tuck' : 'diving-rip';
        diver.updatePose({
          x: sim.diverX,
          y: sim.diverY,
          z: 0,
          speedMs: 0,
          mode: poseMode,
          rotationY: Math.PI / 2,
          dtSec,
        });
        diver.root.rotation.z = -(sim.rotationDeg * Math.PI) / 180;
        splashRing.material.opacity = 0;
      } else {
        diver.updatePose({ x: sim.diverX, y: -1.4, z: 0, speedMs: 0, mode: 'finished', dtSec: 0 });
        const ripClean = sim.lastExecutionScore >= 8.5;
        splashRing.position.x = sim.diverX;
        splashRing.scale.setScalar(ripClean ? 0.9 : 2.9);
        splashRing.material.opacity = sim.phase === 'splash-result' ? 0.8 : 0;
      }

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(-4.2, 11.4, 5.2)
          : new THREE.Vector3(2.4, Math.max(3.2, sim.diverY * 0.68 + 1.2), 16.5);
      const targetLook = new THREE.Vector3(
        cameraIndex % CAMERA_NAMES.length === 1 ? 1.5 : 0.6,
        Math.max(1.8, sim.diverY * 0.72),
        0
      );
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, h: number) {
      if (sim.phase !== 'flight-spin' && sim.phase !== 'takeoff-spring') return;
      const cx = w - 116;
      const cy = Math.min(h * 0.42, 235);
      const r = 56;

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.88)';
      c.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(cx, cy, r + 14, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // Target green Rip Entry wedge at BOTTOM (vertical head-first 0° error = +Math.PI/2 in Canvas)
      const zoneRad = (sim.ripZoneHalfDeg * Math.PI) / 180;
      c.fillStyle = 'rgba(52, 211, 153, 0.34)';
      c.beginPath();
      c.moveTo(cx, cy);
      c.arc(cx, cy, r, Math.PI * 0.5 - zoneRad, Math.PI * 0.5 + zoneRad);
      c.closePath();
      c.fill();

      // Compass ticks
      c.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();

      // Diver body needle (-90° = upright top; +90° = head-first rip bottom)
      const diverRad = ((sim.rotationDeg - 90) * Math.PI) / 180;
      const inRip = Math.abs(sim.currentAngleWrapped) <= sim.ripZoneHalfDeg;
      c.strokeStyle = inRip ? '#34d399' : '#fbbf24';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(diverRad) * (r - 6), cy + Math.sin(diverRad) * (r - 6));
      c.stroke();

      c.fillStyle = '#e2e8f0';
      c.font = '800 11px sans-serif';
      c.textAlign = 'center';
      c.fillText(`${sim.completedSomersaults.toFixed(1)} / ${sim.targetSomersaults} TUCKS`, cx, cy - r - 20);
      c.fillStyle = inRip ? '#34d399' : '#fbbf24';
      c.fillText(
        sim.phase === 'takeoff-spring'
          ? 'SPRING BOARD [SPACE]'
          : inRip
            ? 'RIP WINDOW — RELEASE!'
            : `ERR ${Math.round(Math.abs(sim.currentAngleWrapped))}°`,
        cx,
        cy + r + 26
      );
      c.restore();
    },
    getHudSnapshot(): EventHudSnapshot {
      const wrapped = sim.currentAngleWrapped;
      const inRip = Math.abs(wrapped) <= sim.ripZoneHalfDeg;
      let controls: EventHudSnapshot['controls'] = { mode: 'none' };
      if (sim.phase === 'takeoff-spring') {
        controls = {
          mode: 'primary-cadence',
          primaryLabel: 'SPRING LAUNCH! [SPACE]',
          cadenceCursorPct: Math.round(sim.takeoffMeterPos * 92),
        };
      } else if (sim.phase === 'flight-spin' && !sim.entryLocked) {
        controls = {
          mode: 'primary-cadence',
          primaryLabel: 'HOLD TUCK / OPEN RIP [SPACE]',
          cadenceCursorPct: Math.round(((wrapped + 180) / 360) * 92),
        };
      }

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
          sim.phase === 'takeoff-spring'
            ? `AROUSAL ${sim.arousalState.toUpperCase()} (${sim.heartRateBpm} BPM) · SPRING OFF BOARD!`
            : sim.phase === 'flight-spin'
              ? sim.entryLocked
                ? `RIP ENTRY LOCKED (${Math.round(Math.abs(wrapped))}°)`
                : `TARGET ${TARGET_SOMERSAULTS[sim.currentDive - 1]} TUCKS · RELEASE NEAR 0°!`
              : sim.phase === 'splash-result'
                ? `JUDGES: ${sim.lastJudgeScores.map((s) => s.toFixed(1)).join(' · ')} → ${sim.lastExecutionScore.toFixed(1)}`
                : null,
        toast: null,
        gauge:
          sim.phase === 'flight-spin'
            ? {
                label: `SOMERSAULTS ${sim.completedSomersaults.toFixed(1)}/${sim.targetSomersaults} · ENTRY ${Math.round(wrapped)}°`,
                pct: clamp((1 - Math.abs(wrapped) / 180) * 100, 0, 100),
                accent: inRip ? '#34d399' : '#fbbf24',
              }
            : null,
        controls,
        betweenRoundReview:
          sim.phase === 'dive-feedback' && sim.lastDiveRecord
            ? {
                title: `Dive ${sim.lastDiveRecord.diveNumber}/3 · Scored ${sim.lastDiveRecord.divePoints.toFixed(1)} pts (Exec ${sim.lastDiveRecord.executionScore.toFixed(1)})`,
                banner: `State: ${sim.lastDiveRecord.arousalState.toUpperCase()} (${sim.lastDiveRecord.heartRateBpm} BPM) · ${sim.lastDiveRecord.completedSomersaults}/${sim.lastDiveRecord.targetSomersaults} Tucks · Entry ${sim.lastDiveRecord.entryErrorDeg}°`,
                review: sim.lastDiveRecord.review,
                continueLabel:
                  sim.lastDiveRecord.diveNumber >= 3
                    ? 'View Psychology Telemetry'
                    : `Climb Tower for Dive ${sim.lastDiveRecord.diveNumber + 1}`,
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
      if (sim.phase === 'takeoff-spring') {
        sim.triggerTakeoff();
      } else if (sim.phase === 'flight-spin' && sim.completedSomersaults >= sim.targetSomersaults - 0.38) {
        sim.openOutForEntry();
      }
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
        completedSomersaults: sim.completedSomersaults,
        targetSomersaults: sim.targetSomersaults,
        entryErrorDeg: Math.round(Math.abs(sim.currentAngleWrapped)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      poolTex.dispose();
      boardTex.dispose();
      diver.dispose();
    },
  };
}
