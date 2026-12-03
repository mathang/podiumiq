import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { SLALOM_FINISH_Z, SlalomSimulation } from '../../shared/rules/slalomPhysics';
import { clamp } from '../../shared/rules/timing';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { addQueenslandBackdrop } from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';

const CAMERA_NAMES = ['Kayak Chase', 'Overhead Channel'] as const;

export function createSlalomRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new SlalomSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#7dd3fc');
  scene.fog = new THREE.Fog('#bae6fd', 45, 175);
  scene.add(new THREE.HemisphereLight('#ffffff', '#0f766e', 1.4));
  const sun = new THREE.DirectionalLight('#fff5db', 2.2);
  sun.position.set(22, 32, -10);
  scene.add(sun);

  addQueenslandBackdrop(scene, { showMountains: false });

  // Whitewater canvas texture animated continuously
  const wc = document.createElement('canvas');
  wc.width = 512;
  wc.height = 512;
  const wctx = wc.getContext('2d')!;
  wctx.fillStyle = '#0e7490';
  wctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 650; i++) {
    wctx.fillStyle = i % 3 === 0 ? 'rgba(224,242,254,0.34)' : 'rgba(20,184,166,0.28)';
    wctx.fillRect((i * 89) % 512, (i * 173) % 512, 10, 44);
  }
  const waterTex = new THREE.CanvasTexture(wc);
  waterTex.wrapS = THREE.RepeatWrapping;
  waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(2, 16);
  waterTex.colorSpace = THREE.SRGBColorSpace;

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 145),
    new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.25, metalness: 0.1 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, 62);
  scene.add(water);

  // Concrete slalom channel banks & coastal greenery
  const bankMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.85 });
  const grassMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.9 });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 145), bankMat);
    wall.position.set(side * 5.2, 0.55, 62);
    scene.add(wall);
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(40, 145), grassMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(side * 25.5, 0.9, 62);
    scene.add(lawn);
  }

  // Hanging Slalom Gates (2 vertical striped poles suspended from overhead wire)
  const wireMat = new THREE.MeshBasicMaterial({ color: '#334155' });
  const hydroRibbons: THREE.Mesh[] = [];
  for (const g of sim.gates) {
    const wire = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.04, 0.04), wireMat);
    wire.position.set(0, 3.2, g.zMetres);
    scene.add(wire);

    const poleMat = new THREE.MeshStandardMaterial({
      color: g.isUpstream ? '#ef4444' : '#10b981',
      roughness: 0.4,
    });
    for (const sx of [-1.05, 1.05]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.55, 10), poleMat);
      pole.position.set(g.targetX + sx, 1.85, g.zMetres);
      scene.add(pole);
    }

    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 10),
      new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    ribbon.rotation.x = -Math.PI / 2;
    ribbon.position.set(g.targetX, 0.03, g.zMetres - 3.5);
    scene.add(ribbon);
    hydroRibbons.push(ribbon);
  }

  // Finish banner
  const finishBar = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 0.7, 0.3),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  finishBar.position.set(0, 3.3, SLALOM_FINISH_Z);
  scene.add(finishBar);

  // Carbon Kayak + Paddler + Rotating Double-Blade Paddle
  const kayakGroup = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 2.6, 6, 14),
    new THREE.MeshStandardMaterial({ color: ctx.athlete.primaryHex, roughness: 0.3, metalness: 0.45 })
  );
  hull.rotation.x = Math.PI / 2;
  hull.scale.set(1.15, 0.52, 1);
  hull.position.y = 0.14;
  kayakGroup.add(hull);

  const paddlerTorso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 0.42, 6, 10),
    new THREE.MeshStandardMaterial({ color: ctx.athlete.accentHex, roughness: 0.5 })
  );
  paddlerTorso.position.set(0, 0.52, -0.05);
  kayakGroup.add(paddlerTorso);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 12),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 })
  );
  helmet.position.set(0, 0.94, -0.02);
  kayakGroup.add(helmet);

  const paddlePivot = new THREE.Group();
  paddlePivot.position.set(0, 0.62, 0.15);
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 2.0, 8),
    new THREE.MeshStandardMaterial({ color: '#0f172a' })
  );
  shaft.rotation.z = Math.PI / 2;
  paddlePivot.add(shaft);
  for (const sx of [-1.02, 1.02]) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.16, 0.03),
      new THREE.MeshStandardMaterial({ color: '#22d3ee' })
    );
    blade.position.set(sx, 0, 0);
    paddlePivot.add(blade);
  }
  kayakGroup.add(paddlePivot);
  scene.add(kayakGroup);

  const camPos = new THREE.Vector3(0, 3.8, -6);
  const camLook = new THREE.Vector3(0, 0.8, 10);
  let paddleClock = 0;

  return {
    eventId: 'kayak-slalom',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prevGate = sim.nextGateIndex;
      const prevPhase = sim.phase;
      sim.step(dtSec, input.steerX);

      if (sim.phase === 'focus-reading' && prevPhase !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.nextGateIndex > prevGate) {
        const passed = sim.gates[prevGate];
        if (passed.status === 'clean') ctx.sound.playGateSuccess();
        else ctx.sound.playWaterSplash(true);
      }

      waterTex.offset.y -= dtSec * 0.85;
      paddleClock += dtSec * (sim.paddleBurstSec > 0 ? 9 : 4.8);
      paddlePivot.rotation.y = Math.sin(paddleClock) * 0.45;
      paddlePivot.rotation.z = Math.cos(paddleClock) * 0.25;

      kayakGroup.position.set(sim.kayakX, Math.sin(paddleClock * 1.3) * 0.03, sim.kayakZ);
      kayakGroup.rotation.y = -sim.kayakVx * 0.09;
      kayakGroup.rotation.z = -sim.kayakVx * 0.07;

      hydroRibbons.forEach((r, idx) => {
        const g = sim.gates[idx];
        const mat = r.material as THREE.MeshBasicMaterial;
        mat.opacity = g.hydroRevealed && idx >= sim.nextGateIndex ? 0.55 : 0;
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(0, 12.5, sim.kayakZ - 6);
        targetLook.set(0, 0.4, sim.kayakZ + 12);
      } else {
        targetPos.set(sim.kayakX * 0.45, 3.4, sim.kayakZ - 6.8);
        targetLook.set(sim.kayakX * 0.65, 0.8, sim.kayakZ + 9);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const t = sim.displayedTimeSec;
      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';
      return {
        eventId: 'kayak-slalom',
        eventTitle: 'KAYAK SLALOM',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${t.toFixed(2)}s`,
        rightStatText: `GATE ${Math.min(6, sim.nextGateIndex + 1)}/6 · +${sim.penaltySec.toFixed(0)}s PEN`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText: sim.boilTimerSec > 0 ? 'TURBULENT EDDY — STEER INTO GATE!' : null,
        toast: sim.verdictFlash,
        gauge: {
          label: 'SPEED',
          pct: clamp((sim.speedMs / 6.2) * 100, 0, 100),
          accent: '#22d3ee',
        },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'steer-boost',
                leftLabel: 'LEFT [A]',
                rightLabel: 'RIGHT [D]',
                primaryLabel: 'PADDLE SURGE [SPACE]',
              },
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: 'Slalom Gate Review',
                banner: sim.verdictFlash?.title ?? 'Gate Check',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Paddle On',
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
      sim.triggerPaddleBurst();
      ctx.sound.playWaterSplash(false);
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
      const spec = getEventById('kayak-slalom');
      const svg = buildLineChartSvg(
        '6-GATE SLALOM LINE & CLEARANCE',
        summary.gates.map((g, idx) => ({
          xNorm: idx / 5,
          yNorm: g.status === 'clean' ? 0.92 : g.status === 'touch' ? 0.48 : 0.15,
          colour: g.status === 'clean' ? '#34d399' : g.status === 'touch' ? '#fbbf24' : '#f43f5e',
        })),
        '#22d3ee'
      );
      return {
        eventId: 'kayak-slalom',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'OFFICIAL TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'CLEAN GATES', value: `${summary.cleanGates}/6` },
          { label: 'PENALTIES', value: `+${summary.penaltySec.toFixed(1)}s` },
        ],
        labTitle: 'Week 2 Screening & Slalom Course Telemetry',
        labSummary: `Raw channel time: ${summary.rawTimeSec.toFixed(2)}s · Gate touches: ${summary.touches} (+2s) · Missed gates: ${summary.misses} (+4s).`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'kayak-slalom',
        phase: sim.phase,
        kayakZ: Number(sim.kayakZ.toFixed(2)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      waterTex.dispose();
    },
  };
}
