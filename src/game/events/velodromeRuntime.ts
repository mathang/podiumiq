import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { scoreVelodromePoints } from '../../shared/rules/scoring';
import { VELODROME_LAP_METRES, VelodromeSimulation } from '../../shared/rules/velodromePhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import { buildBarChartSvg } from '../core/telemetrySvg';

const CAMERA_NAMES = ['Banking Chase', 'Roof Bowl'] as const;

export function createVelodromeRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new VelodromeSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#271c15');
  scene.fog = new THREE.Fog('#271c15', 38, 120);
  scene.add(new THREE.HemisphereLight('#fef3c7', '#451a03', 1.65));
  const domeLight = new THREE.DirectionalLight('#fde68a', 2.1);
  domeLight.position.set(10, 28, 10);
  scene.add(domeLight);

  // Siberian-Pine Oval Banked Velodrome Ring (Radius 26..36m)
  const trackCurve = (distMetres: number, laneOffset: number): { pos: THREE.Vector3; tangent: THREE.Vector3; bankRad: number } => {
    const lapFrac = ((distMetres % VELODROME_LAP_METRES) / VELODROME_LAP_METRES) * Math.PI * 2;
    const rx = 34 + laneOffset * 5.2;
    const rz = 22 + laneOffset * 5.2;
    const x = Math.cos(lapFrac) * rx;
    const z = Math.sin(lapFrac) * rz;
    const y = laneOffset * 3.6 * (0.45 + 0.55 * Math.abs(Math.sin(lapFrac)));
    const tx = -Math.sin(lapFrac) * rx;
    const tz = Math.cos(lapFrac) * rz;
    const bankRad = 0.25 + 0.42 * Math.abs(Math.sin(lapFrac));
    return {
      pos: new THREE.Vector3(x, y, z),
      tangent: new THREE.Vector3(tx, 0, tz).normalize(),
      bankRad,
    };
  };

  // Build timber banked bowl strips
  const timberMat = new THREE.MeshStandardMaterial({ color: '#c48f5a', roughness: 0.55, side: THREE.DoubleSide });
  const blueApronMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.7, side: THREE.DoubleSide });
  const segments = 64;
  for (let i = 0; i < segments; i++) {
    const d0 = (i / segments) * VELODROME_LAP_METRES;
    const d1 = ((i + 1) / segments) * VELODROME_LAP_METRES;
    const p0a = trackCurve(d0, 0).pos;
    const p0b = trackCurve(d0, 1).pos;
    const p1a = trackCurve(d1, 0).pos;
    const p1b = trackCurve(d1, 1).pos;

    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      p0a.x, p0a.y, p0a.z,
      p0b.x, p0b.y, p0b.z,
      p1b.x, p1b.y, p1b.z,
      p0a.x, p0a.y, p0a.z,
      p1b.x, p1b.y, p1b.z,
      p1a.x, p1a.y, p1a.z,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, timberMat));
  }
  const infield = new THREE.Mesh(new THREE.CircleGeometry(33.5, 48), blueApronMat);
  infield.rotation.x = -Math.PI / 2;
  scene.add(infield);

  // Build Track Cyclist + Aero Disc Wheels
  const buildCyclist = (colourHex: string) => {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: colourHex, metalness: 0.6, roughness: 0.3 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });
    const fWheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 8, 24), wheelMat);
    fWheel.rotation.y = Math.PI / 2;
    fWheel.position.set(0, 0.34, 0.55);
    g.add(fWheel);
    const rWheel = fWheel.clone();
    rWheel.position.set(0, 0.34, -0.55);
    g.add(rWheel);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 1.05), frameMat);
    body.position.set(0, 0.62, 0);
    g.add(body);
    const rider = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.48, 6, 10),
      new THREE.MeshStandardMaterial({ color: colourHex, roughness: 0.45 })
    );
    rider.position.set(0, 1.02, -0.05);
    rider.rotation.x = 0.72;
    g.add(rider);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#fbbf24' })
    );
    helmet.position.set(0, 1.24, 0.25);
    g.add(helmet);
    scene.add(g);
    return g;
  };

  const playerBike = buildCyclist(ctx.athlete.primaryHex);
  const rivals = [buildCyclist('#f59e0b'), buildCyclist('#2563eb'), buildCyclist('#ef4444')];

  const camPos = new THREE.Vector3(34, 4, -8);
  const camLook = new THREE.Vector3(34, 1.5, 4);
  let bellPlayed = false;

  return {
    eventId: 'velodrome-keirin',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, input.steerX);
      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (!bellPlayed && sim.currentLap === 3) {
        bellPlayed = true;
        ctx.sound.playVelodromeBell();
      }

      const pt = trackCurve(sim.distanceMetres, sim.laneOffset);
      playerBike.position.copy(pt.pos);
      playerBike.lookAt(pt.pos.clone().add(pt.tangent));
      playerBike.rotateZ(pt.bankRad * 0.75);

      rivals.forEach((rb, idx) => {
        const rp = trackCurve(sim.rivalDistances[idx], 0.12 + idx * 0.18);
        rb.position.copy(rp.pos);
        rb.lookAt(rp.pos.clone().add(rp.tangent));
        rb.rotateZ(rp.bankRad * 0.75);
      });

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(0, 19, 0);
        targetLook.copy(pt.pos);
      } else {
        targetPos.copy(pt.pos).addScaledVector(pt.tangent, -5.8).add(new THREE.Vector3(0, 2.5, 0));
        targetLook.copy(pt.pos).addScaledVector(pt.tangent, 6.0).add(new THREE.Vector3(0, 0.6, 0));
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-8 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    getHudSnapshot(): EventHudSnapshot {
      const inFocus =
        sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';
      return {
        eventId: 'velodrome-keirin',
        eventTitle: 'VELODROME KEIRIN',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${sim.raceClockSec.toFixed(2)}s`,
        rightStatText: `LAP ${sim.currentLap}/3 · ${Math.round(sim.speedMs * 3.6)} km/h`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText: sim.currentLap === 3 ? 'BELL LAP — SPEND ATP-PCR KICK!' : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `ATP-PCR KICK ${Math.round(sim.atpPcrPct)}%`,
          pct: sim.atpPcrPct,
          accent: '#fbbf24',
        },
        secondaryGauge: {
          label: `GLYCOLYTIC ${Math.round(sim.glycolyticPct)}%`,
          pct: sim.glycolyticPct,
          accent: sim.lactateWallSec > 0 ? '#f43f5e' : '#34d399',
        },
        controls:
          inFocus || sim.phase === 'finished'
            ? { mode: 'none' }
            : {
                mode: 'steer-boost',
                leftLabel: 'DIVE LOW [A]',
                rightLabel: 'DRIFT HIGH [D]',
                primaryLabel: 'ATP-PCR KICK [SPACE]',
              },
        betweenRoundReview:
          sim.phase === 'study-pause' && sim.focus.reviews.length > 0
            ? {
                title: 'Velodrome Energy Systems Review',
                banner: sim.verdictFlash?.title ?? 'Banking Check',
                review: sim.focus.reviews[sim.focus.reviews.length - 1],
                continueLabel: 'Roll On',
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
      if (sim.triggerKick()) ctx.sound.playHurdleSnap();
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
      const spec = getEventById('velodrome-keirin');
      const svg = buildBarChartSvg(
        'ATP-PCR ENERGY BY CORNER',
        summary.splits.map((s, idx) => ({
          label: `C${idx + 1}`,
          valueNorm: s.atpPcrPct / 100,
          colour: s.outcome === 'slingshot' ? '#fbbf24' : s.outcome === 'draft' ? '#34d399' : '#f43f5e',
        }))
      );
      return {
        eventId: 'velodrome-keirin',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${summary.officialTimeSec.toFixed(2)}s (P${summary.place})`,
        points: summary.points,
        medal: summary.medal,
        summaryTiles: [
          { label: 'FINISH TIME', value: `${summary.officialTimeSec.toFixed(2)}s` },
          { label: 'DECATHLON POINTS', value: String(summary.points) },
          { label: 'HEAT PLACE', value: `${summary.place}/4` },
          { label: 'SLINGSHOTS', value: `${summary.slingshots}/4` },
        ],
        labTitle: 'Week 7 Energy Systems & Lactate Telemetry',
        labSummary: `Finished ${summary.place} of 4 · Banking slingshots: ${summary.slingshots}/4 · Score combines finish time (${scoreVelodromePoints(summary.officialTimeSec)} base) with Keirin race placement.`,
        labSvgHtml: svg,
        reviews: summary.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'velodrome-keirin',
        phase: sim.phase,
        distanceMetres: Number(sim.distanceMetres.toFixed(1)),
        lap: sim.currentLap,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {},
  };
}
