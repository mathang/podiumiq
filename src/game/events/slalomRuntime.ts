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
import {
  addQueenslandBackdrop,
  buildInstancedCrowd,
  ParticleBurstSystem,
} from '../core/stadiumProps';
import { buildLineChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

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
  scene.fog = new THREE.Fog('#bae6fd', 48, 185);
  scene.add(new THREE.HemisphereLight('#ffffff', '#0f766e', 1.45));
  const sun = new THREE.DirectionalLight('#fff5db', 2.2);
  sun.position.set(22, 32, -10);
  scene.add(sun);

  addQueenslandBackdrop(scene, { showMountains: true, backdropY: 22 });

  // Procedural swirling whitewater CanvasTexture
  const wc = document.createElement('canvas');
  wc.width = 512;
  wc.height = 512;
  const wctx = wc.getContext('2d')!;
  wctx.fillStyle = '#0e7490';
  wctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 750; i++) {
    wctx.fillStyle = i % 3 === 0 ? 'rgba(224,242,254,0.36)' : 'rgba(20,184,166,0.3)';
    wctx.fillRect((i * 89) % 512, (i * 173) % 512, 10, 48);
  }
  const waterTex = new THREE.CanvasTexture(wc);
  waterTex.wrapS = THREE.RepeatWrapping;
  waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(2, 16);
  waterTex.colorSpace = THREE.SRGBColorSpace;

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 150),
    new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.22, metalness: 0.12 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, 62);
  scene.add(water);

  // Concrete slalom channel banks, river boulders & coastal greenery
  const bankMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.85 });
  const grassMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.9 });
  const rockMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.92 });
  const foamMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.55 });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 150), bankMat);
    wall.position.set(side * 5.2, 0.55, 62);
    scene.add(wall);
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(45, 150), grassMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(side * 27.5, 0.9, 62);
    scene.add(lawn);
  }

  for (let b = 0; b < 14; b++) {
    const bz = 8 + b * 8.4;
    const side = b % 2 === 0 ? -1 : 1;
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62 + (b % 3) * 0.22), rockMat);
    boulder.scale.set(1.2, 0.72, 1.4);
    boulder.position.set(side * (3.85 - (b % 2) * 0.35), 0.18, bz);
    scene.add(boulder);

    const eddy = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.88, 16), foamMat);
    eddy.rotation.x = -Math.PI / 2;
    eddy.position.set(boulder.position.x - side * 0.35, 0.03, bz + 0.75);
    scene.add(eddy);
  }

  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -8.0, zStart: 8, zEnd: 112, rows: 2, cols: 26, stepXDir: -1, baseY: 1.0 },
    { xCenter: 8.0, zStart: 8, zEnd: 112, rows: 2, cols: 26, stepXDir: 1, baseY: 1.0 },
  ]);

  // Numbered Olympic Hanging Slalom Gates + Hydro Ribbons
  const wireMat = new THREE.MeshBasicMaterial({ color: '#334155' });
  const gateSignTextures: THREE.CanvasTexture[] = [];
  const hydroRibbons: THREE.Mesh[] = [];
  for (const g of sim.gates) {
    const wire = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.04, 0.04), wireMat);
    wire.position.set(0, 3.2, g.zMetres);
    scene.add(wire);

    const poleMat = new THREE.MeshStandardMaterial({
      color: g.isUpstream ? '#ef4444' : '#10b981',
      roughness: 0.38,
    });
    const whiteBandMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 });
    for (const sx of [-1.05, 1.05]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.55, 10), poleMat);
      pole.position.set(g.targetX + sx, 1.85, g.zMetres);
      scene.add(pole);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.55, 10), whiteBandMat);
      band.position.set(g.targetX + sx, 1.45, g.zMetres);
      scene.add(band);
    }

    // Gate number plaque
    const sc = document.createElement('canvas');
    sc.width = 64;
    sc.height = 64;
    const sctx = sc.getContext('2d')!;
    sctx.fillStyle = g.isUpstream ? '#991b1b' : '#065f46';
    sctx.fillRect(0, 0, 64, 64);
    sctx.strokeStyle = '#fbbf24';
    sctx.lineWidth = 4;
    sctx.strokeRect(2, 2, 60, 60);
    sctx.fillStyle = '#ffffff';
    sctx.font = '800 34px sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText(String(g.index + 1), 32, 44);
    const st = new THREE.CanvasTexture(sc);
    st.colorSpace = THREE.SRGBColorSpace;
    gateSignTextures.push(st);
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.06),
      new THREE.MeshBasicMaterial({ map: st })
    );
    plaque.position.set(g.targetX, 3.2, g.zMetres);
    scene.add(plaque);

    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 10),
      new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0,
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

  // Sculpted Carbon-Kevlar Slalom Kayak + Articulated Paddler + Double-Blade Paddle
  const kayakGroup = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: ctx.athlete.primaryHex,
    roughness: 0.26,
    metalness: 0.4,
  });
  const hullMid = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 1.5, 14), hullMat);
  hullMid.rotation.x = Math.PI / 2;
  hullMid.scale.set(1.22, 0.56, 1);
  hullMid.position.set(0, 0.14, 0);
  kayakGroup.add(hullMid);

  const bowCone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.15, 14), hullMat);
  bowCone.rotation.x = Math.PI / 2;
  bowCone.scale.set(1.1, 1, 0.54);
  bowCone.position.set(0, 0.15, 1.32);
  kayakGroup.add(bowCone);

  const sternCone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.05, 14), hullMat);
  sternCone.rotation.x = -Math.PI / 2;
  sternCone.scale.set(1.1, 1, 0.54);
  sternCone.position.set(0, 0.15, -1.27);
  kayakGroup.add(sternCone);

  const coaming = new THREE.Mesh(
    new THREE.TorusGeometry(0.26, 0.04, 8, 20),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.6 })
  );
  coaming.rotation.x = Math.PI / 2;
  coaming.scale.set(1.0, 1.35, 1);
  coaming.position.set(0, 0.29, 0);
  kayakGroup.add(coaming);

  const paddler = new TrackAthlete3D(ctx.athlete);
  paddler.setShadowVisible(false);
  kayakGroup.add(paddler.root);

  const paddlePivot = new THREE.Group();
  paddlePivot.position.set(0, 0.72, 0.36);
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 2.05, 8),
    new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.6 })
  );
  shaft.rotation.z = Math.PI / 2;
  paddlePivot.add(shaft);
  const bladeMat = new THREE.MeshStandardMaterial({ color: '#22d3ee', roughness: 0.35 });
  for (const sx of [-1.04, 1.04]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.03), bladeMat);
    blade.position.set(sx, 0, 0);
    paddlePivot.add(blade);
  }
  kayakGroup.add(paddlePivot);
  scene.add(kayakGroup);

  const sprayParticles = new ParticleBurstSystem(scene, 72, {
    colour: '#e0f2fe',
    size: 0.12,
    gravity: 6.5,
  });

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
      sprayParticles.step(dtSec);
      crowd.update(dtSec, sim.paddleBurstSec > 0 ? 0.8 : 0.18);

      if (sim.phase === 'focus-reading' && prevPhase !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.nextGateIndex > prevGate) {
        const passed = sim.gates[prevGate];
        if (passed.status === 'clean') ctx.sound.playGateSuccess();
        else ctx.sound.playWaterSplash(true);
      }

      waterTex.offset.y -= dtSec * 0.92;
      paddleClock += dtSec * (sim.paddleBurstSec > 0 ? 2.4 : 1.35);
      paddlePivot.rotation.y = Math.sin(paddleClock * Math.PI * 2) * 0.42;
      paddlePivot.rotation.z = Math.cos(paddleClock * Math.PI * 2) * 0.28;

      paddler.updatePose({
        x: 0,
        y: -0.44,
        z: -0.04,
        speedMs: sim.speedMs,
        mode: 'kayak-paddle',
        armPhase: paddleClock % 1,
        dtSec,
      });

      kayakGroup.position.set(sim.kayakX, Math.sin(paddleClock * 6.5) * 0.03, sim.kayakZ);
      kayakGroup.rotation.y = -sim.kayakVx * 0.095;
      kayakGroup.rotation.z = -sim.kayakVx * 0.075;

      if (sim.phase === 'paddling' && Math.random() < 0.65) {
        sprayParticles.emit(
          new THREE.Vector3(sim.kayakX, 0.14, sim.kayakZ + 1.45),
          new THREE.Vector3(-sim.kayakVx * 0.25, 1.35, -1.6),
          1.4,
          sim.paddleBurstSec > 0 ? 4 : 2,
          0.45
        );
      }

      hydroRibbons.forEach((r, idx) => {
        const g = sim.gates[idx];
        const mat = r.material as THREE.MeshBasicMaterial;
        mat.opacity = g.hydroRevealed && idx >= sim.nextGateIndex ? 0.58 : 0;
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
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number) {
      if (sim.phase !== 'paddling' || sim.nextGateIndex >= sim.gates.length) return;
      const g = sim.gates[sim.nextGateIndex];
      const barW = Math.min(250, w - 32);
      const bx = (w - barW) * 0.5;
      const by = 60;

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.86)';
      c.strokeStyle = Math.abs(sim.kayakX - g.targetX) <= 0.92 ? '#34d399' : '#fbbf24';
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(bx, by, barW, 34, 10);
      c.fill();
      c.stroke();

      const trackX = bx + 12;
      const trackW = barW - 24;
      const gateNorm = clamp((g.targetX + 3.5) / 7.0, 0.08, 0.92);
      const boatNorm = clamp((sim.kayakX + 3.5) / 7.0, 0, 1);

      c.fillStyle = 'rgba(148, 163, 184, 0.25)';
      c.fillRect(trackX, by + 18, trackW, 7);
      // Target gate corridor
      c.fillStyle = g.isUpstream ? 'rgba(244, 63, 94, 0.5)' : 'rgba(52, 211, 153, 0.5)';
      const gw = (1.84 / 7.0) * trackW;
      c.fillRect(trackX + gateNorm * trackW - gw * 0.5, by + 16, gw, 11);

      // Player kayak dot
      c.fillStyle = '#22d3ee';
      c.beginPath();
      c.arc(trackX + boatNorm * trackW, by + 21.5, 5, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#e2e8f0';
      c.font = '700 10px sans-serif';
      c.textAlign = 'center';
      c.fillText(
        `NEXT GATE ${g.index + 1} (${Math.max(0, Math.round(g.zMetres - sim.kayakZ))} m)`,
        bx + barW * 0.5,
        by + 12
      );
      c.restore();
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
      for (const st of gateSignTextures) st.dispose();
      paddler.dispose();
    },
  };
}
