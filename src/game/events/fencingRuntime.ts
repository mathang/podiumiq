import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { FENCING_TARGET_SCORE, FencingSimulation } from '../../shared/rules/fencingPhysics';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildBarChartSvg } from '../core/telemetrySvg';

const CAMERA_NAMES = ['Piste Side', 'En Garde Diagonal'] as const;

export function createFencingRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new FencingSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#070b14');
  scene.fog = new THREE.Fog('#070b14', 14, 38);
  scene.add(new THREE.HemisphereLight('#e2e8f0', '#1e293b', 1.45));
  const frontFill = new THREE.DirectionalLight('#fff8eb', 1.6);
  frontFill.position.set(0, 6, 8);
  scene.add(frontFill);
  const pisteSpot = new THREE.SpotLight('#ffffff', 6.5, 24, Math.PI / 4, 0.45);
  pisteSpot.position.set(0, 7.2, 2.5);
  scene.add(pisteSpot);

  // Copper & LED Illuminated Piste
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 16),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const piste = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.08, 1.5),
    new THREE.MeshStandardMaterial({ color: '#b45309', metalness: 0.65, roughness: 0.35 })
  );
  piste.position.set(0, 0.04, 0);
  scene.add(piste);

  const pisteLed = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.05, 1.62),
    new THREE.MeshBasicMaterial({ color: '#f59e0b' })
  );
  pisteLed.position.set(0, 0.025, 0);
  scene.add(pisteLed);

  // Glowing 3D cyan attack vector arrow revealed when Focus succeeds
  const arrowGroup = new THREE.Group();
  const arrowShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 1.25, 10),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  arrowShaft.rotation.z = Math.PI / 2;
  arrowGroup.add(arrowShaft);
  const arrowHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.24, 12),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  arrowHead.rotation.z = Math.PI / 2;
  arrowHead.position.x = -0.68;
  arrowGroup.add(arrowHead);
  arrowGroup.visible = false;
  scene.add(arrowGroup);

  const buildFencer = (facingDir: 1 | -1, jacketHex: string) => {
    const g = new THREE.Group();
    const whiteMat = new THREE.MeshStandardMaterial({ color: jacketHex, roughness: 0.45 });
    const maskMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.3 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.2 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.56, 6, 10), whiteMat);
    torso.position.y = 1.08;
    g.add(torso);
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 14), maskMat);
    mask.position.y = 1.56;
    g.add(mask);
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.52, 4, 8), whiteMat);
    legL.position.set(-0.22 * facingDir, 0.42, 0);
    legL.rotation.z = -0.25 * facingDir;
    g.add(legL);
    const legR = legL.clone();
    legR.position.set(0.24 * facingDir, 0.42, 0);
    legR.rotation.z = 0.28 * facingDir;
    g.add(legR);

    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 1.05, 8), bladeMat);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(0.68 * facingDir, 1.15, 0);
    blade.name = 'blade';
    g.add(blade);
    scene.add(g);
    return g;
  };

  const playerFencer = buildFencer(1, '#f8fafc');
  const rivalFencer = buildFencer(-1, '#cbd5e1');

  const camPos = new THREE.Vector3(0, 2.3, 6.2);
  const camLook = new THREE.Vector3(0, 1.1, 0);

  return {
    eventId: 'epee-fencing',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, input.steerX);
      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'clash-result' && prev === 'parry-window') {
        ctx.sound.playBladeClash(sim.lastTouchByPlayer);
      }

      playerFencer.position.x = sim.playerX;
      rivalFencer.position.x = sim.rivalX;
      arrowGroup.visible = sim.phase === 'parry-window' && sim.lineRevealed;
      arrowGroup.position.set(
        (sim.playerX + sim.rivalX) * 0.5,
        sim.rivalTargetLine === 'HIGH' ? 1.45 : 0.85,
        0.15
      );

      pisteLed.material.color.set(
        sim.phase === 'clash-result'
          ? sim.lastTouchByPlayer
            ? '#10b981'
            : '#f43f5e'
          : '#f59e0b'
      );

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(-4.2, 2.5, 5.4)
          : new THREE.Vector3(0, 2.2, 6.0);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.set(0, 1.15, 0);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      let controls: EventHudSnapshot['controls'] = { mode: 'none' };
      if (sim.phase === 'parry-window') {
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
              ? `GUARD ${sim.rivalTargetLine} NOW!`
              : 'GUARD HIGH OR LOW!'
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
      sim.attemptParry('AUTO');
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
      const summary = sim.getSummary();
      ctx.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
      const spec = getEventById('epee-fencing');
      const svg = buildBarChartSvg(
        'LUNGE FORCE-TIME & TOUCHES (N)',
        summary.exchanges.map((e, idx) => ({
          label: `E${idx + 1}`,
          valueNorm: e.peakLungeForceN / 1450,
          colour: e.playerParried ? '#34d399' : '#f43f5e',
        }))
      );
      return {
        eventId: 'epee-fencing',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.playerScore} – ${summary.rivalScore}`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'BOUT SCORE', value: `${summary.playerScore}–${summary.rivalScore}` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'PARRIES LANDED', value: String(summary.parriesLanded) },
          { label: 'EXCHANGES', value: String(summary.exchanges.length) },
        ],
        labTitle: 'Week 9 Performance Analysis & Lunge Telemetry',
        labSummary: `Scored ${summary.playerScore} touches against ${summary.rivalScore} (${summary.parriesLanded} clean parry-ripostes).`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'epee-fencing',
        phase: sim.phase,
        playerScore: sim.playerScore,
        rivalScore: sim.rivalScore,
        rivalTargetLine: sim.rivalTargetLine,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {},
  };
}
