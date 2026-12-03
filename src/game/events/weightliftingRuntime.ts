import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { clamp } from '../../shared/rules/timing';
import {
  BAR_LOAD_OPTIONS,
  HOLD_TARGET_SEC,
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
import { buildInstancedCrowd, ParticleBurstSystem } from '../core/stadiumProps';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

const CAMERA_NAMES = ['Stage Front', '45° Platform'] as const;

export function createWeightliftingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new WeightliftingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#090e1a');
  scene.fog = new THREE.Fog('#090e1a', 15, 42);
  scene.add(new THREE.HemisphereLight('#e2e8f0', '#1e293b', 1.4));
  const frontLight = new THREE.DirectionalLight('#fff8eb', 2.0);
  frontLight.position.set(4, 8, 9);
  scene.add(frontLight);
  const stageSpot = new THREE.SpotLight('#fff6db', 8.0, 28, Math.PI / 5, 0.4);
  stageSpot.position.set(0, 8.2, 4.2);
  stageSpot.target.position.set(0, 1.3, 0);
  scene.add(stageSpot);
  scene.add(stageSpot.target);

  // Dark theatrical lifting hall, rubber borders & oak competition deck
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.78 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const rubberMat = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 0.1, 4.8),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 })
  );
  rubberMat.position.set(0, 0.05, 0);
  scene.add(rubberMat);

  const oakDeck = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.14, 3.6),
    new THREE.MeshStandardMaterial({ color: '#b47b47', roughness: 0.5 })
  );
  oakDeck.position.set(0, 0.07, 0);
  scene.add(oakDeck);

  // Chalk bowl stand off-stage left
  const bowlPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.85, 12),
    new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.5 })
  );
  bowlPedestal.position.set(-2.35, 0.42, -0.7);
  scene.add(bowlPedestal);
  const chalkCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.16, 12),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.9 })
  );
  chalkCone.position.set(-2.35, 0.92, -0.7);
  scene.add(chalkCone);

  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -7.2, zStart: -5.5, zEnd: 2.5, rows: 3, cols: 10, stepXDir: -1, baseY: 0.5 },
    { xCenter: 7.2, zStart: -5.5, zEnd: 2.5, rows: 3, cols: 10, stepXDir: 1, baseY: 0.5 },
  ]);

  // Digital Load & Referee Light Scoreboard behind platform
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 512;
  boardCanvas.height = 176;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 1.35, 0.2),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  board.position.set(0, 2.75, -4.2);
  scene.add(board);

  const judgeLights: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  for (const sx of [-0.72, 0, 0.72]) {
    const lamp = new THREE.Mesh(
      new THREE.CircleGeometry(0.19, 20),
      new THREE.MeshBasicMaterial({ color: '#334155' })
    );
    lamp.position.set(sx, 2.38, -4.08);
    scene.add(lamp);
    judgeLights.push(lamp);
  }

  const updateBoard = () => {
    const c = boardCanvas.getContext('2d')!;
    c.fillStyle = '#09111f';
    c.fillRect(0, 0, 512, 176);
    c.strokeStyle = '#fbbf24';
    c.lineWidth = 4;
    c.strokeRect(3, 3, 506, 170);
    c.fillStyle = '#94a3b8';
    c.font = '700 20px sans-serif';
    c.textAlign = 'left';
    c.fillText(`ATTEMPT ${sim.currentAttempt}/${WEIGHTLIFTING_TOTAL_ATTEMPTS}`, 24, 38);
    c.textAlign = 'right';
    c.fillStyle = '#fbbf24';
    c.fillText(`BEST ${sim.bestValidKg} KG`, 488, 38);
    c.textAlign = 'center';
    c.fillStyle = '#f8fafc';
    c.font = '800 54px sans-serif';
    c.fillText(`${sim.selectedKg} KG`, 256, 98);
    boardTex.needsUpdate = true;
  };
  updateBoard();

  // Calibrated Competition Barbell & Dynamic Plate Stack
  const barbellGroup = new THREE.Group();
  const barMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 2.28, 14),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.18 })
  );
  barMesh.rotation.z = Math.PI / 2;
  barbellGroup.add(barMesh);

  const plateRed = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.42 });
  const plateBlue = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.42 });
  const plateGold = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.42 });
  const outerBluePlates: THREE.Mesh[] = [];
  const outerGoldPlates: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const innerRed = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 24), plateRed);
    innerRed.rotation.z = Math.PI / 2;
    innerRed.position.x = side * 0.76;
    barbellGroup.add(innerRed);

    const midBlue = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.065, 24), plateBlue);
    midBlue.rotation.z = Math.PI / 2;
    midBlue.position.x = side * 0.84;
    barbellGroup.add(midBlue);
    outerBluePlates.push(midBlue);

    const outerGold = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.055, 24), plateGold);
    outerGold.rotation.z = Math.PI / 2;
    outerGold.position.x = side * 0.91;
    barbellGroup.add(outerGold);
    outerGoldPlates.push(outerGold);
  }
  barbellGroup.position.set(0, 0.24, 0.14);
  scene.add(barbellGroup);

  const chalkCloud = new ParticleBurstSystem(scene, 72, {
    colour: '#f8fafc',
    size: 0.15,
    gravity: 2.6,
  });

  const lifter = new TrackAthlete3D(ctx.athlete);
  scene.add(lifter.root);

  const camPos = new THREE.Vector3(0, 1.95, 5.4);
  const camLook = new THREE.Vector3(0, 1.3, 0);
  let lastBoardKey = '';

  return {
    eventId: 'weightlifting',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, input.steerX);
      chalkCloud.step(dtSec);
      crowd.update(dtSec, sim.phase === 'lift-outcome' && sim.lastLiftValid ? 1.0 : 0.15);

      const boardKey = `${sim.currentAttempt}:${sim.selectedKg}:${sim.bestValidKg}`;
      if (boardKey !== lastBoardKey) {
        lastBoardKey = boardKey;
        updateBoard();
      }
      for (const p of outerBluePlates) p.visible = sim.selectedKg >= 165;
      for (const p of outerGoldPlates) p.visible = sim.selectedKg >= 195;

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'jerk-balance' && prev === 'clean-pull') {
        ctx.sound.playChalkClap();
        chalkCloud.emit(new THREE.Vector3(0, 1.5, 0.15), new THREE.Vector3(0, 1.2, 0.2), 2.4, 24, 0.85);
      }
      if (sim.phase === 'lift-outcome' && prev === 'jerk-balance') {
        ctx.sound.playBarbellResult(sim.lastLiftValid);
        if (sim.lastLiftValid) {
          chalkCloud.emit(new THREE.Vector3(0, 2.2, 0.14), new THREE.Vector3(0, 1.5, 0), 2.8, 32, 0.9);
        }
      }

      barbellGroup.position.y = sim.barHeightMetres;
      barbellGroup.position.x = sim.phase === 'jerk-balance' ? sim.balancePos * 0.22 : 0;
      barbellGroup.rotation.z = sim.barTiltRad;

      for (const l of judgeLights) {
        if (sim.phase === 'lift-outcome' || sim.phase === 'attempt-feedback') {
          l.material.color.set(sim.lastLiftValid ? '#ffffff' : '#ef4444');
        } else {
          l.material.color.set('#334155');
        }
      }

      const liftMode: AthletePoseMode =
        sim.phase === 'jerk-balance' || (sim.phase === 'lift-outcome' && sim.lastLiftValid)
          ? 'weightlift-overhead'
          : sim.phase === 'clean-pull'
            ? 'weightlift-clean'
            : sim.phase === 'choose-load' || sim.phase === 'focus-reading' || sim.phase === 'focus-answering'
              ? 'weightlift-setup'
              : 'finished';
      lifter.updatePose({
        x: sim.phase === 'jerk-balance' ? sim.balancePos * 0.12 : 0,
        y: 0.14,
        z: -0.06,
        speedMs: 0,
        mode: liftMode,
        dipProgress: sim.barTiltRad,
        dtSec,
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3(0, 1.38, -0.2);
      if (cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(3.9, 2.2, 4.5);
      } else {
        targetPos.set(0, 1.95, 5.4);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, h: number) {
      if (sim.phase !== 'jerk-balance') return;
      const barW = Math.min(310, w - 32);
      const bx = (w - barW) * 0.5;
      const by = Math.max(134, h - 142);

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.88)';
      c.strokeStyle = Math.abs(sim.balancePos) <= sim.lockZoneHalf ? '#34d399' : '#f43f5e';
      c.lineWidth = 1.6;
      c.beginPath();
      c.roundRect(bx, by, barW, 48, 10);
      c.fill();
      c.stroke();

      c.fillStyle = '#e2e8f0';
      c.font = '700 10px sans-serif';
      c.textAlign = 'left';
      c.fillText('← STEER [A]', bx + 12, by + 16);
      c.textAlign = 'right';
      c.fillText('STEER [D] →', bx + barW - 12, by + 16);

      c.textAlign = 'center';
      c.fillStyle = Math.abs(sim.balancePos) <= sim.lockZoneHalf ? '#34d399' : '#fbbf24';
      c.fillText(
        `HOLD STEADY ${(sim.holdSteadySec / HOLD_TARGET_SEC * 100).toFixed(0)}%`,
        bx + barW * 0.5,
        by + 16
      );

      // CoM Balance Beam track
      const tx = bx + 16;
      const tw = barW - 32;
      c.fillStyle = 'rgba(148, 163, 184, 0.25)';
      c.fillRect(tx, by + 26, tw, 10);

      // Green lock zone centred around 0.5
      const zoneW = sim.lockZoneHalf * tw;
      c.fillStyle = 'rgba(52, 211, 153, 0.42)';
      c.fillRect(tx + tw * 0.5 - zoneW * 0.5, by + 24, zoneW, 14);

      // Live barbell CoM indicator dot
      const puckX = tx + ((sim.balancePos + 1) * 0.5) * tw;
      c.fillStyle = Math.abs(sim.balancePos) <= sim.lockZoneHalf ? '#34d399' : '#f43f5e';
      c.beginPath();
      c.arc(puckX, by + 31, 6.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    },
    getHudSnapshot(): EventHudSnapshot {
      const best = sim.bestValidKg;
      let controls: EventHudSnapshot['controls'] = { mode: 'none' };
      if (sim.phase === 'choose-load') {
        controls = {
          mode: 'weight-select',
          customOptions: BAR_LOAD_OPTIONS.map((o) => ({ id: o.id, label: o.label, sub: o.sub })),
        };
      } else if (sim.phase === 'clean-pull') {
        controls = {
          mode: 'primary-cadence',
          primaryLabel: 'DRIVE & CLEAN! [SPACE]',
          cadenceCursorPct: Math.round(sim.cleanMeterPos * 92),
        };
      } else if (sim.phase === 'jerk-balance') {
        controls = {
          mode: 'steer-boost',
          leftLabel: 'BALANCE LEFT [A]',
          rightLabel: 'BALANCE RIGHT [D]',
          primaryLabel: 'LOCK OUT! [SPACE]',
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
            : sim.phase === 'clean-pull'
              ? 'PULL IN THE GREEN ZONE — PRESS SPACE!'
              : sim.phase === 'jerk-balance'
                ? `${sim.stabilityLabel} · HOLD WITH A/D!`
                : sim.phase === 'lift-outcome'
                  ? sim.lastLiftValid
                    ? 'THREE WHITE LIGHTS — GOOD LIFT!'
                    : 'RED LIGHTS — NO LIFT!'
                  : null,
        toast: null,
        gauge:
          sim.phase === 'jerk-balance'
            ? {
                label: `STEADY HOLD ${(sim.holdSteadySec).toFixed(1)}s / ${HOLD_TARGET_SEC}s`,
                pct: clamp((sim.holdSteadySec / HOLD_TARGET_SEC) * 100, 0, 100),
                accent: Math.abs(sim.balancePos) <= sim.lockZoneHalf ? '#34d399' : '#fbbf24',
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
                  sim.lastAttemptRecord.attemptNumber >= 3
                    ? 'View Lifting Telemetry'
                    : 'Choose Next Attempt Weight',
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
      if (sim.phase === 'clean-pull') {
        sim.triggerCleanPull();
      } else {
        sim.lockOutLift();
      }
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
        balanceError: Number(Math.abs(sim.balancePos).toFixed(2)),
        lockZoneHalf: Number(sim.lockZoneHalf.toFixed(2)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      boardTex.dispose();
      lifter.dispose();
    },
  };
}
