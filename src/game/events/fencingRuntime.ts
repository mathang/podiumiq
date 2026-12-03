import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import {
  FENCING_TARGET_SCORE,
  FencingSimulation,
  STRIKE_RANGE_MAX,
} from '../../shared/rules/fencingPhysics';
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
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

const CAMERA_NAMES = ['Broadcast Piste', 'Over-Shoulder Guard'] as const;

function buildFencingMaskMesh(trimHex: string): THREE.Group {
  const g = new THREE.Group();
  const meshMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.35 });
  const bibMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.65 });
  const faceDome = new THREE.Mesh(new THREE.SphereGeometry(0.172, 16, 14), meshMat);
  faceDome.scale.set(1.02, 1.2, 1.24);
  faceDome.position.set(0, 0.06, 0.03);
  g.add(faceDome);

  const bib = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.155, 0.14, 14), bibMat);
  bib.position.set(0, -0.09, 0.02);
  g.add(bib);

  const stripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.155, 0.013, 6, 20),
    new THREE.MeshBasicMaterial({ color: trimHex })
  );
  stripe.position.set(0, 0.06, 0.03);
  g.add(stripe);
  return g;
}

function buildEpeeMesh(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.18 });
  const guardMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.25 });

  // Bell guard
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), guardMat);
  bell.rotation.x = Math.PI / 2;
  bell.position.set(0, 0, 0.06);
  g.add(bell);

  // Pistol grip
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.014, 0.14, 8),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 })
  );
  grip.rotation.x = Math.PI / 2;
  grip.position.set(0, 0, -0.02);
  g.add(grip);

  // Tapered triangular steel blade pointing along +Z from hand
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.011, 1.08, 8), steelMat);
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0, 0, 0.60);
  g.add(blade);
  return g;
}

export function createFencingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new FencingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#09101d');
  scene.fog = new THREE.Fog('#09101d', 18, 48);
  scene.add(new THREE.HemisphereLight('#e2e8f0', '#1e293b', 1.55));
  const frontFill = new THREE.DirectionalLight('#fff8eb', 1.85);
  frontFill.position.set(0, 8, 10);
  scene.add(frontFill);
  const pisteSpot = new THREE.SpotLight('#ffffff', 7.5, 28, Math.PI / 4, 0.42);
  pisteSpot.position.set(0, 8.5, 2.2);
  scene.add(pisteSpot);

  // Venue arena floor + copper conductive championship piste
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 24),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.72 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // Piste CanvasTexture with centre line, en-garde lines (±2m), warning zones (±5m)
  const pisteCanvas = document.createElement('canvas');
  pisteCanvas.width = 1024;
  pisteCanvas.height = 128;
  const pctx = pisteCanvas.getContext('2d')!;
  pctx.fillStyle = '#b45309';
  pctx.fillRect(0, 0, 1024, 128);
  pctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 0; x < 1024; x += 16) pctx.fillRect(x, 0, 2, 128);
  pctx.fillStyle = '#f8fafc';
  pctx.fillRect(510, 0, 4, 128); // Centre line
  pctx.fillRect(365, 22, 4, 84); // En garde left
  pctx.fillRect(655, 22, 4, 84); // En garde right
  pctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
  pctx.fillRect(0, 0, 110, 128);
  pctx.fillRect(914, 0, 110, 128);
  const pisteTex = new THREE.CanvasTexture(pisteCanvas);
  pisteTex.colorSpace = THREE.SRGBColorSpace;

  const piste = new THREE.Mesh(
    new THREE.BoxGeometry(14.0, 0.08, 1.55),
    new THREE.MeshStandardMaterial({ map: pisteTex, metalness: 0.55, roughness: 0.35 })
  );
  piste.position.set(0, 0.04, 0);
  scene.add(piste);

  const pisteLedMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  const pisteLed = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.05, 1.72), pisteLedMat);
  pisteLed.position.set(0, 0.025, 0);
  scene.add(pisteLed);

  // Overhead truss lighting rig
  const trussMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.75, roughness: 0.35 });
  const truss = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.28, 0.35), trussMat);
  truss.position.set(0, 5.4, 0);
  scene.add(truss);
  for (const sx of [-6.8, 6.8]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.5, 0.28), trussMat);
    leg.position.set(sx, 2.75, -1.6);
    scene.add(leg);
  }

  // Spectator crowd along back hall
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -4.8, zStart: -8.5, zEnd: -3.8, rows: 3, cols: 10, stepXDir: -1, baseY: 0.45 },
    { xCenter: 4.8, zStart: -8.5, zEnd: -3.8, rows: 3, cols: 10, stepXDir: 1, baseY: 0.45 },
  ]);

  // Live 3D Electronic Scoring Box mounted above back of piste
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 512;
  scoreCanvas.height = 160;
  const scoreTex = new THREE.CanvasTexture(scoreCanvas);
  scoreTex.colorSpace = THREE.SRGBColorSpace;
  const scoreBoard = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 1.15, 0.16),
    new THREE.MeshBasicMaterial({ map: scoreTex })
  );
  scoreBoard.position.set(0, 3.15, -3.6);
  scene.add(scoreBoard);

  const updateScoreboard = (pScore: number, rScore: number, flashState: 'idle' | 'player' | 'rival') => {
    const sc = scoreCanvas.getContext('2d')!;
    sc.fillStyle = '#09111f';
    sc.fillRect(0, 0, 512, 160);
    sc.strokeStyle = '#334155';
    sc.lineWidth = 6;
    sc.strokeRect(3, 3, 506, 154);

    // Player (Left) Green Lamp & Score
    sc.fillStyle = flashState === 'player' ? '#10b981' : '#1e293b';
    sc.fillRect(22, 18, 140, 28);
    sc.fillStyle = '#cbd5e1';
    sc.font = '800 15px sans-serif';
    sc.textAlign = 'center';
    sc.fillText('PLAYER', 92, 37);
    // Rival (Right) Red Lamp & Score
    sc.fillStyle = flashState === 'rival' ? '#ef4444' : '#1e293b';
    sc.fillRect(350, 18, 140, 28);
    sc.fillStyle = '#cbd5e1';
    sc.fillText('RIVAL', 420, 37);

    sc.fillStyle = '#f8fafc';
    sc.font = '800 66px sans-serif';
    sc.textAlign = 'center';
    sc.fillText(String(pScore), 92, 128);
    sc.fillText(String(rScore), 420, 128);

    sc.fillStyle = '#fbbf24';
    sc.font = '800 22px sans-serif';
    sc.fillText('ÉPÉE · TO 5', 256, 98);
    scoreTex.needsUpdate = true;
  };
  updateScoreboard(0, 0, 'idle');

  // Glowing 3D cyan attack vector arrow revealed when Focus succeeds
  const arrowGroup = new THREE.Group();
  const arrowShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 1.1, 10),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  arrowShaft.rotation.z = Math.PI / 2;
  arrowGroup.add(arrowShaft);
  const arrowHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.28, 12),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  arrowHead.rotation.z = Math.PI / 2;
  arrowHead.position.x = -0.64;
  arrowGroup.add(arrowHead);
  arrowGroup.visible = false;
  scene.add(arrowGroup);

  // Articulated 3D Fencers in white jackets + masks + steel épées synced to world bone anchors
  const playerFencer = new TrackAthlete3D({
    ...ctx.athlete,
    primaryHex: '#f1f5f9',
    accentHex: ctx.athlete.primaryHex,
  });
  scene.add(playerFencer.root);

  const playerMask = buildFencingMaskMesh(ctx.athlete.primaryHex);
  const playerEpee = buildEpeeMesh();
  scene.add(playerMask, playerEpee);

  const rivalFencer = new TrackAthlete3D({
    modelId: ctx.athlete.modelId === 'sky' ? 'river' : 'sky',
    nickname: 'RIVAL',
    primaryHex: '#cbd5e1',
    accentHex: '#ef4444',
    hairHex: '#1e293b',
    bibNumber: 88,
  });
  scene.add(rivalFencer.root);

  const rivalMask = buildFencingMaskMesh('#ef4444');
  const rivalEpee = buildEpeeMesh();
  scene.add(rivalMask, rivalEpee);

  const tmpPos = new THREE.Vector3();
  const sparks = new ParticleBurstSystem(scene, 72, { colour: '#fde047', size: 0.11, gravity: 11 });
  let lastClashes = 0;

  const camPos = new THREE.Vector3(0, 2.3, 6.2);
  const camLook = new THREE.Vector3(0, 1.1, 0);

  return {
    eventId: 'epee-fencing',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, input.steerX);
      sparks.step(dtSec);
      crowd.update(dtSec, sim.phase === 'clash-result' ? 1.0 : 0.15);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.clashCount > lastClashes) {
        lastClashes = sim.clashCount;
        ctx.sound.playBladeClash(sim.lastTouchByPlayer);
        ctx.sound.playSwordClash(sim.lastTouchByPlayer);
        sparks.emit(
          new THREE.Vector3((sim.playerX + sim.rivalX) * 0.5, 1.25, 0),
          new THREE.Vector3(0, 2.2, 0),
          4.2,
          28,
          0.55
        );
        updateScoreboard(
          sim.playerScore,
          sim.rivalScore,
          sim.lastTouchByPlayer ? 'player' : 'rival'
        );
      } else if (sim.phase === 'piste-footwork' && prev === 'clash-result') {
        updateScoreboard(sim.playerScore, sim.rivalScore, 'idle');
      }

      const pMode: AthletePoseMode =
        sim.phase === 'clash-result' && sim.lastTouchByPlayer
          ? 'fencing-lunge'
          : sim.phase === 'parry-window'
            ? 'fencing-parry'
            : 'fencing-guard';
      const rMode: AthletePoseMode =
        sim.phase === 'clash-result' && !sim.lastTouchByPlayer
          ? 'fencing-lunge'
          : sim.phase === 'parry-window'
            ? 'fencing-lunge'
            : 'fencing-guard';

      playerFencer.updatePose({
        x: sim.playerX - (sim.phase === 'clash-result' && sim.lastTouchByPlayer ? -0.35 : 0),
        y: 0.08,
        z: 0.18,
        speedMs: 0,
        mode: pMode,
        flightFraction: sim.rivalTargetLine === 'HIGH' ? 0.85 : 0.15,
        rotationY: Math.PI / 2,
        dtSec,
      });

      rivalFencer.updatePose({
        x: sim.rivalX - (sim.phase === 'parry-window' ? sim.rivalLungeAnim * 0.45 : 0),
        y: 0.08,
        z: -0.18,
        speedMs: 0,
        mode: rMode,
        flightFraction: sim.rivalTargetLine === 'HIGH' ? 0.85 : 0.15,
        rotationY: -Math.PI / 2,
        dtSec,
      });

      // Sync wire masks to Head world position & aim horizontal épées cleanly from hand_r!
      const pChestX = sim.playerX;
      const rChestX = sim.rivalX;
      if (playerFencer.getBoneWorldPosition('Head', tmpPos)) {
        playerMask.position.copy(tmpPos).add(new THREE.Vector3(0, 0.06, 0));
      } else {
        playerMask.position.set(pChestX, 1.66, 0.18);
      }
      playerMask.rotation.set(0, Math.PI / 2, 0);

      if (rivalFencer.getBoneWorldPosition('Head', tmpPos)) {
        rivalMask.position.copy(tmpPos).add(new THREE.Vector3(0, 0.06, 0));
      } else {
        rivalMask.position.set(rChestX, 1.66, -0.18);
      }
      rivalMask.rotation.set(0, -Math.PI / 2, 0);

      if (playerFencer.getBoneWorldPosition('hand_r', tmpPos)) {
        playerEpee.position.copy(tmpPos);
      } else {
        playerEpee.position.set(pChestX + 0.45, 1.24, 0.18);
      }
      const pTargetY =
        sim.phase === 'parry-window' || sim.phase === 'clash-result'
          ? sim.rivalTargetLine === 'LOW'
            ? 0.92
            : 1.48
          : 1.28;
      playerEpee.lookAt(rChestX - 0.15, pTargetY, -0.05);

      if (rivalFencer.getBoneWorldPosition('hand_r', tmpPos)) {
        rivalEpee.position.copy(tmpPos);
      } else {
        rivalEpee.position.set(rChestX - 0.45, 1.24, -0.18);
      }
      const rTargetY =
        sim.phase === 'parry-window'
          ? sim.rivalTargetLine === 'LOW'
            ? 0.78
            : 1.56
          : 1.26;
      rivalEpee.lookAt(pChestX + 0.12, rTargetY, 0.08);

      arrowGroup.visible = sim.phase === 'parry-window' && sim.lineRevealed;
      arrowGroup.position.set(
        (sim.playerX + sim.rivalX) * 0.5,
        sim.rivalTargetLine === 'HIGH' ? 1.52 : 0.88,
        0.22
      );

      pisteLed.material.color.set(
        sim.phase === 'clash-result'
          ? sim.lastTouchByPlayer
            ? '#10b981'
            : '#f43f5e'
          : sim.inStrikeRange
            ? '#22d3ee'
            : '#f59e0b'
      );

      const midX = (sim.playerX + sim.rivalX) * 0.5;
      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(sim.playerX - 2.3, 1.9, 1.8)
          : new THREE.Vector3(midX, 2.25, 5.8);
      const targetLook =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(sim.rivalX, 1.25, 0)
          : new THREE.Vector3(midX, 1.15, 0);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, _h: number) {
      if (sim.phase !== 'piste-footwork') return;
      const barW = Math.min(340, w - 40);
      const bx = (w - barW) * 0.5;
      const by = 60;

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.86)';
      c.strokeStyle = sim.inStrikeRange ? '#22d3ee' : 'rgba(148, 163, 184, 0.4)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(bx, by, barW, 38, 10);
      c.fill();
      c.stroke();

      c.fillStyle = '#94a3b8';
      c.font = '700 10px sans-serif';
      c.textAlign = 'left';
      c.fillText(`MEASURE: ${sim.distanceGap.toFixed(2)} m`, bx + 12, by + 15);

      c.textAlign = 'right';
      c.fillStyle = sim.inStrikeRange ? '#22d3ee' : '#fbbf24';
      c.fillText(
        sim.inStrikeRange ? 'STRIKE RANGE [SPACE LUNGE!]' : 'ADVANCE TO STRIKE RANGE',
        bx + barW - 12,
        by + 15
      );

      // Spacing visual meter
      const trackX = bx + 12;
      const trackW = barW - 24;
      const frac = clamp(1 - (sim.distanceGap - 1.0) / 5.5, 0, 1);
      c.fillStyle = 'rgba(148, 163, 184, 0.25)';
      c.fillRect(trackX, by + 23, trackW, 7);
      const strikeStart = clamp(1 - (STRIKE_RANGE_MAX - 1.0) / 5.5, 0, 1);
      c.fillStyle = 'rgba(34, 211, 238, 0.35)';
      c.fillRect(trackX + strikeStart * trackW, by + 23, (1 - strikeStart) * trackW, 7);
      c.fillStyle = '#fbbf24';
      c.fillRect(trackX + frac * (trackW - 8), by + 22, 8, 9);
      c.restore();
    },
    getHudSnapshot(): EventHudSnapshot {
      let controls: EventHudSnapshot['controls'] = { mode: 'none' };
      if (sim.phase === 'piste-footwork') {
        controls = {
          mode: 'fencing-footwork',
          leftLabel: 'RETREAT [A]',
          rightLabel: 'ADVANCE [D]',
          primaryLabel: sim.inStrikeRange ? 'LUNGE! [SPACE]' : 'STEP IN [SPACE]',
        };
      } else if (sim.phase === 'parry-window') {
        controls = {
          mode: 'parry-duel',
          leftLabel: 'PARRY HIGH [W/↑]',
          rightLabel: 'PARRY LOW [S/↓]',
          primaryLabel: sim.lineRevealed ? 'RIPOSTE! [SPACE]' : undefined,
        };
      }
      return {
        eventId: 'epee-fencing',
        eventTitle: 'ÉPÉE FENCING',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${sim.playerScore} – ${sim.rivalScore}`,
        rightStatText: `FIRST TO ${FENCING_TARGET_SCORE}`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.phase === 'parry-window'
            ? sim.lineRevealed
              ? `PARRY ${sim.rivalTargetLine} NOW!`
              : 'WATCH RIVAL BLADE (HIGH OR LOW)!'
            : sim.phase === 'clash-result'
              ? sim.lastClashBanner
              : null,
        toast: sim.verdictFlash,
        gauge:
          sim.phase === 'parry-window'
            ? {
                label: 'PARRY WINDOW',
                pct: clamp((sim.parryRemainingSec / Math.max(0.1, sim.parryMaxSec)) * 100, 0, 100),
                accent: sim.lineRevealed ? '#22d3ee' : '#f43f5e',
              }
            : null,
        controls,
      };
    },
    submitAnswer(optionId: string) {
      ctx.sound.unlock();
      sim.submitAnswer(optionId);
    },
    triggerPrimaryAction() {
      ctx.sound.unlock();
      if (sim.phase === 'piste-footwork') {
        sim.triggerLunge();
      } else {
        sim.attemptParry('AUTO');
      }
    },
    selectCustomControl(actionId: string) {
      ctx.sound.unlock();
      if (actionId === 'HIGH' || actionId === 'LOW') {
        sim.attemptParry(actionId);
      }
    },
    continueFromPause() {},
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const s = sim.getSummary();
      const won = s.playerScore > s.rivalScore;
      return {
        eventId: 'epee-fencing',
        eventName: getEventById('epee-fencing').name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${s.playerScore} – ${s.rivalScore} (${s.parriesLanded} parries)`,
        points: s.points,
        medal: s.medal,
        summaryTiles: [
          { label: 'BOUT SCORE', value: `${s.playerScore} – ${s.rivalScore}` },
          { label: 'PARRY-RIPOSTES', value: String(s.parriesLanded) },
          { label: 'DECATHLON PTS', value: String(s.points) },
          { label: 'OUTCOME', value: won ? 'VICTORY' : 'BOUT COMPLETE' },
        ],
        labTitle: 'Force-Time & Footwork Match Analysis',
        labSummary: `${s.parriesLanded} successful parry-ripostes landed with peak lunge drive across ${s.exchanges.length} tactical exchanges.`,
        labSvgHtml: buildBarChartSvg(
          'EXCHANGE PEAK LUNGE FORCE (N)',
          s.exchanges.map((ex, i) => ({
            label: `E${i + 1}`,
            valueNorm: ex.peakLungeForceN / 1400,
            colour: ex.playerParried ? '#22d3ee' : '#f43f5e',
          }))
        ),
        reviews: s.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'epee-fencing',
        phase: sim.phase,
        playerScore: sim.playerScore,
        rivalScore: sim.rivalScore,
        distanceGap: Number(sim.distanceGap.toFixed(2)),
        lineRevealed: sim.lineRevealed,
        rivalTargetLine: sim.rivalTargetLine,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      pisteTex.dispose();
      scoreTex.dispose();
      playerFencer.dispose();
      rivalFencer.dispose();
    },
  };
}
