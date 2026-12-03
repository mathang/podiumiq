import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import {
  JAVELIN_CROSSOVER_Z,
  JAVELIN_FOUL_LINE_Z,
  JAVELIN_START_Z,
  JavelinSimulation,
} from '../../shared/rules/javelinPhysics';
import { QuestionDeck } from '../../shared/rules/questionDeck';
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
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

const CAMERA_NAMES = ['Thrower Follow', 'Stadium Pan'] as const;

export function createJavelinRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new JavelinSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#7ec2e6');
  scene.fog = new THREE.Fog('#c8d9e6', 95, 250);
  scene.add(new THREE.HemisphereLight('#fff8e6', '#334155', 1.35));
  const sun = new THREE.DirectionalLight('#fff2d4', 2.4);
  sun.position.set(18, 36, -12);
  scene.add(sun);

  addQueenslandBackdrop(scene);

  // Lush stadium throwing sector
  const turf = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 250),
    new THREE.MeshStandardMaterial({ color: '#2b6a3e', roughness: 0.9 })
  );
  turf.rotation.x = -Math.PI / 2;
  turf.position.set(0, -0.02, 55);
  scene.add(turf);

  // Terracotta runway (-24..0m)
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(4.0, 26),
    new THREE.MeshStandardMaterial({ color: '#a94432', roughness: 0.78 })
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(0, 0, -13);
  scene.add(runway);

  // White foul line arc at z = 0m & yellow crossover mark at z = -6.5m
  const whiteMat = new THREE.MeshBasicMaterial({ color: '#f8fafc', side: THREE.DoubleSide });
  const foulArc = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.03, 0.24), whiteMat);
  foulArc.position.set(0, 0.015, JAVELIN_FOUL_LINE_Z);
  scene.add(foulArc);

  const crossLine = new THREE.Mesh(
    new THREE.BoxGeometry(4.0, 0.025, 0.18),
    new THREE.MeshBasicMaterial({ color: '#fde047' })
  );
  crossLine.position.set(0, 0.014, JAVELIN_CROSSOVER_Z);
  scene.add(crossLine);

  // Sector boundary lines (±14.5°) and painted distance arcs + stadium marker boards
  for (const side of [-1, 1]) {
    const angle = side * 0.25;
    const sLine = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 102), whiteMat);
    sLine.rotation.y = -angle;
    sLine.position.set(Math.sin(angle) * 51, 0.015, Math.cos(angle) * 51);
    scene.add(sLine);
  }
  const signTextures: THREE.CanvasTexture[] = [];
  for (const dist of [40, 50, 60, 70, 80, 90]) {
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(dist - 0.14, dist + 0.14, 48, 1, Math.PI * 0.5 - 0.25, 0.5),
      whiteMat
    );
    arc.rotation.x = Math.PI / 2;
    arc.position.set(0, 0.015, 0);
    scene.add(arc);

    if (dist % 10 === 0) {
      const sc = document.createElement('canvas');
      sc.width = 128;
      sc.height = 64;
      const ctx2 = sc.getContext('2d')!;
      ctx2.fillStyle = '#09111f';
      ctx2.fillRect(0, 0, 128, 64);
      ctx2.strokeStyle = '#fbbf24';
      ctx2.lineWidth = 4;
      ctx2.strokeRect(2, 2, 124, 60);
      ctx2.fillStyle = '#ffffff';
      ctx2.font = '800 32px sans-serif';
      ctx2.textAlign = 'center';
      ctx2.fillText(`${dist}m`, 64, 44);
      const st = new THREE.CanvasTexture(sc);
      st.colorSpace = THREE.SRGBColorSpace;
      signTextures.push(st);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 0.85, 0.1),
        new THREE.MeshBasicMaterial({ map: st })
      );
      board.position.set(-dist * 0.26 - 1.2, 0.45, dist * 0.96);
      board.rotation.y = Math.PI * 0.25;
      scene.add(board);
    }
  }

  // Spectator stadium stands flanking runway
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -14, zStart: -22, zEnd: 32, rows: 3, cols: 24, stepXDir: -1 },
    { xCenter: 14, zStart: -22, zEnd: 32, rows: 3, cols: 24, stepXDir: 1 },
  ]);

  // Animated Wind-Sock Pole at infield left
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.06, 4.2, 8),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0' })
  );
  pole.position.set(-5.8, 2.1, 14);
  scene.add(pole);
  const windSock = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.35, 10, 1, true),
    new THREE.MeshStandardMaterial({ color: '#f97316', side: THREE.DoubleSide })
  );
  windSock.position.set(-5.8, 3.9, 14.6);
  windSock.rotation.x = Math.PI / 2;
  scene.add(windSock);

  // Thrower & Attached/Flight Javelin
  const thrower = new TrackAthlete3D(ctx.athlete);
  scene.add(thrower.root);

  const javelinGroup = new THREE.Group();
  const spearBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.012, 2.6, 12),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', metalness: 0.85, roughness: 0.2 })
  );
  spearBody.rotation.x = Math.PI / 2;
  javelinGroup.add(spearBody);
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.26, 10),
    new THREE.MeshStandardMaterial({ color: '#0d9488' })
  );
  grip.rotation.x = Math.PI / 2;
  javelinGroup.add(grip);
  const spearTip = new THREE.Mesh(
    new THREE.ConeGeometry(0.022, 0.16, 10),
    new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.95 })
  );
  spearTip.rotation.x = Math.PI / 2;
  spearTip.position.z = 1.36;
  javelinGroup.add(spearTip);
  scene.add(javelinGroup);

  // Dotted glowing trajectory preview spheres during release-aim
  const previewDots: THREE.Mesh[] = [];
  const dotMat = new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.8 });
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), dotMat);
    m.visible = false;
    scene.add(m);
    previewDots.push(m);
  }

  // Flag markers for landed throws
  const landedMarkers: THREE.Mesh[] = [];
  const dirtParticles = new ParticleBurstSystem(scene, 50, { colour: '#854d0e', size: 0.12, gravity: 10 });

  const camPos = new THREE.Vector3(7.5, 2.6, JAVELIN_START_Z + 4);
  const camLook = new THREE.Vector3(0, 1.4, JAVELIN_START_Z + 12);
  let lastImpactPhase = '';
  let lastThrowCount = 0;
  let windClock = 0;

  return {
    eventId: 'javelin-throw',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, _input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec);
      dirtParticles.step(dtSec);
      crowd.update(dtSec, sim.phase === 'impact-hold' ? 0.9 : 0.15);

      windClock += dtSec * (4 + Math.abs(sim.windMs) * 3);
      windSock.rotation.x = Math.PI / 2 + (sim.windMs >= 0 ? -0.35 : 0.45) + Math.sin(windClock) * 0.12;
      windSock.rotation.z = Math.sin(windClock * 0.7) * 0.1;

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (sim.phase === 'flight' && prev === 'release-aim') ctx.sound.playJavelinLaunch();
      if (sim.phase === 'impact-hold' && lastImpactPhase !== 'impact-hold') {
        lastImpactPhase = 'impact-hold';
        if (!sim.lastThrowFoul) {
          dirtParticles.emit(
            new THREE.Vector3(0, 0.2, sim.targetDistanceMetres),
            new THREE.Vector3(0, 2.5, 0),
            3.5,
            26,
            0.75
          );
          ctx.sound.playGateSuccess();
        } else {
          ctx.sound.playHurdleCrash();
        }
      } else if (sim.phase !== 'impact-hold') {
        lastImpactPhase = '';
      }

      if (sim.markerFlagsZ.length > lastThrowCount) {
        lastThrowCount = sim.markerFlagsZ.length;
        const fz = sim.markerFlagsZ[lastThrowCount - 1];
        const flagPole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, 1.4, 8),
          new THREE.MeshBasicMaterial({ color: '#fbbf24' })
        );
        flagPole.position.set(0.3, 0.7, fz);
        scene.add(flagPole);
        landedMarkers.push(flagPole);
      }

      const mode: AthletePoseMode =
        sim.phase === 'runway-sprint'
          ? 'sprint'
          : sim.phase === 'flight' || sim.phase === 'impact-hold'
            ? 'javelin-throw'
            : 'javelin-windup';

      thrower.updatePose({
        x: 0,
        y: 0,
        z: sim.runwayZ,
        speedMs: sim.phase === 'runway-sprint' ? sim.approachSpeedMs : sim.phase === 'release-aim' ? 3.5 : 0,
        mode,
        flightFraction: sim.phase === 'flight' ? clamp(sim.flightElapsedSec * 1.4, 0, 1) : 0.5,
        dtSec: sim.phase === 'runway-sprint' || sim.phase === 'release-aim' ? dtSec : 0,
      });

      javelinGroup.position.set(sim.javelinPos.x, sim.javelinPos.y, sim.javelinPos.z);
      javelinGroup.rotation.x =
        sim.phase === 'flight' || sim.phase === 'impact-hold'
          ? -sim.javelinPitchRad
          : -(sim.currentAngleDeg * Math.PI) / 180;

      // Trajectory preview dots during release-aim
      const showDots = sim.phase === 'release-aim';
      const rad = (sim.currentAngleDeg * Math.PI) / 180;
      const inSweet = sim.currentAngleDeg >= sim.sweetMinDeg && sim.currentAngleDeg <= sim.sweetMaxDeg;
      dotMat.color.set(inSweet ? '#34d399' : '#22d3ee');
      for (let i = 0; i < previewDots.length; i++) {
        const d = previewDots[i];
        d.visible = showDots;
        if (showDots) {
          const t = (i + 1) * 0.14;
          const v = sim.releaseVelocityMs * 0.45;
          d.position.set(0, Math.max(0.1, 1.9 + v * Math.sin(rad) * t - 4.9 * t * t), sim.runwayZ + v * Math.cos(rad) * t);
        }
      }

      const targetPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3();
      if (sim.phase === 'flight' || sim.phase === 'impact-hold') {
        targetPos.set(8.5, Math.max(3.6, sim.javelinPos.y + 2.0), sim.javelinPos.z - 8.5);
        targetLook.set(0, Math.max(0.5, sim.javelinPos.y * 0.8), sim.javelinPos.z + 4.5);
      } else if (cameraIndex % CAMERA_NAMES.length === 1) {
        targetPos.set(11.5, 4.4, sim.runwayZ - 4.0);
        targetLook.set(0, 1.3, sim.runwayZ + 8.0);
      } else {
        targetPos.set(6.8, 2.5, sim.runwayZ - 3.2);
        targetLook.set(0, 1.5, sim.runwayZ + 8.5);
      }
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, h: number) {
      if (sim.phase !== 'release-aim' && sim.phase !== 'runway-sprint') return;
      c.save();
      if (sim.phase === 'release-aim') {
        // Protractor quadrant in lower-left clearance away from runner silhouette
        const cx = 132;
        const cy = h - 168;
        const r = 74;
        c.fillStyle = 'rgba(9, 17, 31, 0.82)';
        c.beginPath();
        c.arc(cx, cy, r + 14, -Math.PI * 0.55, 0.15);
        c.lineTo(cx, cy);
        c.closePath();
        c.fill();

        const degToRad = (deg: number) => -(deg * Math.PI) / 180;
        // Sweet spot corridor wedge
        c.strokeStyle = '#34d399';
        c.lineWidth = 10;
        c.beginPath();
        c.arc(cx, cy, r - 6, degToRad(sim.sweetMaxDeg), degToRad(sim.sweetMinDeg));
        c.stroke();

        // Live needle
        const na = degToRad(sim.currentAngleDeg);
        c.strokeStyle = '#fbbf24';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx + Math.cos(na) * (r + 4), cy + Math.sin(na) * (r + 4));
        c.stroke();

        c.fillStyle = '#f8fafc';
        c.font = '800 18px sans-serif';
        c.textAlign = 'center';
        c.fillText(`${sim.currentAngleDeg.toFixed(0)}°`, cx, cy + 28);
      } else {
        // Foul distance pill
        const distLeft = Math.max(0, JAVELIN_CROSSOVER_Z - sim.runwayZ);
        c.fillStyle = 'rgba(9, 17, 31, 0.85)';
        c.strokeStyle = '#38bdf8';
        c.lineWidth = 1.5;
        c.beginPath();
        c.roundRect((w - 240) / 2, 110, 240, 32, 9);
        c.fill();
        c.stroke();
        c.fillStyle = '#e0f2fe';
        c.font = '700 12px sans-serif';
        c.textAlign = 'center';
        c.fillText(`SPEED ${sim.approachSpeedMs.toFixed(1)} m/s · CROSSOVER IN ${distLeft.toFixed(1)} m`, w / 2, 130);
      }
      c.restore();
    },
    getHudSnapshot(): EventHudSnapshot {
      const best = sim.bestDistanceMetres;
      const distToFoul = Math.max(0, JAVELIN_FOUL_LINE_Z - sim.runwayZ);
      return {
        eventId: 'javelin-throw',
        eventTitle: 'JAVELIN THROW',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `THROW ${sim.currentAttempt}/3`,
        rightStatText: `BEST ${best.toFixed(2)}m`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.phase === 'runway-sprint'
            ? `TAP SPACE TO BUILD RUNWAY SPEED (${sim.approachSpeedMs.toFixed(1)} m/s)`
            : sim.phase === 'release-aim'
              ? `RELEASE @ ${sim.sweetMinDeg}°–${sim.sweetMaxDeg}° BEFORE FOUL (${distToFoul.toFixed(1)}m)!`
              : sim.phase === 'flight'
                ? `FLYING · ${sim.targetDistanceMetres.toFixed(2)}m!`
                : sim.phase === 'impact-hold'
                  ? sim.lastThrowFoul
                    ? 'RED FLAG — FOUL OVER LINE!'
                    : `LANDED · ${sim.targetDistanceMetres.toFixed(2)}m!`
                  : null,
        toast: null,
        gauge:
          sim.phase === 'release-aim'
            ? {
                label: `WIND ${sim.windMs >= 0 ? '+' : ''}${sim.windMs.toFixed(1)} m/s · ANGLE ${sim.currentAngleDeg.toFixed(0)}°`,
                pct: clamp(((sim.currentAngleDeg - 16) / 42) * 100, 0, 100),
                accent:
                  sim.currentAngleDeg >= sim.sweetMinDeg && sim.currentAngleDeg <= sim.sweetMaxDeg
                    ? '#34d399'
                    : '#fbbf24',
              }
            : null,
        controls:
          sim.phase === 'runway-sprint'
            ? {
                mode: 'primary-cadence',
                primaryLabel: 'SPRINT DRIVE [SPACE]',
                cadenceCursorPct: Math.round(sim.cadenceCursor * 92),
              }
            : sim.phase === 'release-aim'
              ? {
                  mode: 'primary-cadence',
                  primaryLabel: 'THROW JAVELIN! [SPACE]',
                  cadenceCursorPct: Math.round(((sim.currentAngleDeg - 16) / 42) * 100),
                }
              : { mode: 'none' },
        betweenRoundReview:
          sim.phase === 'throw-feedback' && sim.lastThrowRecord
            ? {
                title: sim.lastThrowRecord.isFoul
                  ? `Throw ${sim.lastThrowRecord.attemptNumber}/3 — FOUL LINE`
                  : `Throw ${sim.lastThrowRecord.attemptNumber}/3 — ${sim.lastThrowRecord.distanceMetres.toFixed(2)} m`,
                banner: `${sim.lastQualityLabel} · Angle ${sim.lastThrowRecord.releaseAngleDeg.toFixed(1)}°`,
                review: sim.lastThrowRecord.review,
                continueLabel:
                  sim.lastThrowRecord.attemptNumber >= 3
                    ? 'View Ballistics Telemetry'
                    : `Next Throw (${sim.lastThrowRecord.attemptNumber + 1}/3)`,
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
      if (sim.phase === 'runway-sprint') {
        sim.driveRunwayStep();
      } else {
        sim.releaseJavelin();
      }
    },
    continueFromPause() {
      sim.continueAfterThrow();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const s = sim.getSummary();
      return {
        eventId: 'javelin-throw',
        eventName: getEventById('javelin-throw').name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${s.bestDistanceMetres.toFixed(2)}m`,
        points: s.points,
        medal: s.medal,
        summaryTiles: [
          { label: 'BEST THROW', value: `${s.bestDistanceMetres.toFixed(2)}m` },
          { label: 'DECATHLON PTS', value: String(s.points) },
          { label: 'MEDAL', value: s.medal.toUpperCase() },
          { label: 'SWEET-SPOT HITS', value: `${s.throws.filter((t) => t.inSweetSpot).length}/3` },
        ],
        labTitle: 'Projectile Biomechanics & Coaching Cues',
        labSummary: `Best valid throw reached ${s.bestDistanceMetres.toFixed(2)} m across 3 Olympic runway attempts.`,
        labSvgHtml: buildBarChartSvg(
          'ATTEMPT DISTANCE (METRES)',
          s.throws.map((t) => ({
            label: `T${t.attemptNumber}`,
            valueNorm: t.distanceMetres / 95,
            colour: t.isFoul ? '#f43f5e' : t.inSweetSpot ? '#34d399' : '#fbbf24',
          }))
        ),
        reviews: s.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'javelin-throw',
        phase: sim.phase,
        attempt: sim.currentAttempt,
        runwayZ: Number(sim.runwayZ.toFixed(2)),
        currentAngleDeg: Number(sim.currentAngleDeg.toFixed(1)),
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      for (const t of signTextures) t.dispose();
      thrower.dispose();
    },
  };
}
