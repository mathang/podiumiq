import * as THREE from 'three';
import { getWeekPack } from '../../shared/content/packRegistry';
import { getEventById } from '../../shared/rules/dodecathlonEvents';
import { QuestionDeck } from '../../shared/rules/questionDeck';
import { VELODROME_LAP_METRES, VelodromeSimulation } from '../../shared/rules/velodromePhysics';
import type {
  EventCompletionPayload,
  EventHudSnapshot,
  EventLaunchContext,
  EventRuntimeController,
  LiveEventInput,
} from '../core/eventContract';
import {
  buildDetailedTrackBike,
  buildInstancedCrowd,
  ParticleBurstSystem,
} from '../core/stadiumProps';
import { buildBarChartSvg } from '../core/telemetrySvg';
import { TrackAthlete3D } from '../core/trackAthlete';

const CAMERA_NAMES = ['Banking Chase', 'Peloton Helo'] as const;

export function createVelodromeRuntime(ctx: EventLaunchContext): EventRuntimeController {
  const pack = getWeekPack(ctx.week, ctx.course);
  const deck = new QuestionDeck(pack);
  const sim = new VelodromeSimulation(deck, {
    presetId: ctx.progress.settings.timingPreset,
    adaptiveTimingEnabled: ctx.progress.settings.adaptiveTimingEnabled,
    studyPauseInRaces: ctx.progress.settings.studyPauseInRaces,
  });

  const scene = ctx.host.scene;
  scene.background = new THREE.Color('#1d1714');
  scene.fog = new THREE.Fog('#1d1714', 44, 130);
  scene.add(new THREE.HemisphereLight('#fef3c7', '#451a03', 1.7));
  const domeLight = new THREE.DirectionalLight('#fde68a', 2.2);
  domeLight.position.set(12, 32, 12);
  scene.add(domeLight);

  const trackCurve = (
    distMetres: number,
    laneOffset: number
  ): { pos: THREE.Vector3; tangent: THREE.Vector3; bankRad: number } => {
    const lapFrac = ((distMetres % VELODROME_LAP_METRES) / VELODROME_LAP_METRES) * Math.PI * 2;
    const rx = 34 + laneOffset * 5.6;
    const rz = 22 + laneOffset * 5.6;
    const x = Math.cos(lapFrac) * rx;
    const z = Math.sin(lapFrac) * rz;
    const y = laneOffset * 3.8 * (0.42 + 0.58 * Math.abs(Math.sin(lapFrac)));
    const tx = -Math.sin(lapFrac) * rx;
    const tz = Math.cos(lapFrac) * rz;
    const bankRad = 0.24 + 0.48 * Math.abs(Math.sin(lapFrac));
    return {
      pos: new THREE.Vector3(x, y, z),
      tangent: new THREE.Vector3(tx, 0, tz).normalize(),
      bankRad,
    };
  };

  // Procedural Siberian-Pine track boards CanvasTexture with regulation lines!
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 512;
  woodCanvas.height = 512;
  const wctx = woodCanvas.getContext('2d')!;
  wctx.fillStyle = '#c89258';
  wctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 64; i++) {
    wctx.fillStyle = i % 2 === 0 ? 'rgba(120, 62, 18, 0.14)' : 'rgba(255, 224, 180, 0.10)';
    wctx.fillRect(i * 8, 0, 8, 512);
  }
  // U axis maps laneOffset 0 -> 1 cleanly across each track quad!
  wctx.fillStyle = '#0f172a';
  wctx.fillRect(28, 0, 12, 512); // Black measurement line
  wctx.fillStyle = '#dc2626';
  wctx.fillRect(92, 0, 10, 512); // Red sprinter's line
  wctx.fillStyle = '#2563eb';
  wctx.fillRect(256, 0, 12, 512); // Blue stayer's line
  const woodTex = new THREE.CanvasTexture(woodCanvas);
  woodTex.wrapS = THREE.ClampToEdgeWrapping;
  woodTex.wrapT = THREE.RepeatWrapping;
  woodTex.colorSpace = THREE.SRGBColorSpace;
  woodTex.anisotropy = 8;

  const timberMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.48,
    side: THREE.DoubleSide,
  });
  const segments = 72;
  const posArr: number[] = [];
  const uvArr: number[] = [];
  for (let i = 0; i < segments; i++) {
    const d0 = (i / segments) * VELODROME_LAP_METRES;
    const d1 = ((i + 1) / segments) * VELODROME_LAP_METRES;
    const p0a = trackCurve(d0, 0).pos;
    const p0b = trackCurve(d0, 1).pos;
    const p1a = trackCurve(d1, 0).pos;
    const p1b = trackCurve(d1, 1).pos;
    posArr.push(p0a.x, p0a.y, p0a.z, p0b.x, p0b.y, p0b.z, p1b.x, p1b.y, p1b.z);
    posArr.push(p0a.x, p0a.y, p0a.z, p1b.x, p1b.y, p1b.z, p1a.x, p1a.y, p1a.z);
    const v0 = (i / segments) * 16;
    const v1 = ((i + 1) / segments) * 16;
    uvArr.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
  }
  const trackGeo = new THREE.BufferGeometry();
  trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  trackGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(trackGeo, timberMat));

  // Côte d'Azur blue inside apron & infield court
  const blueApron = new THREE.Mesh(
    new THREE.RingGeometry(24, 34.4, 64),
    new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.65, side: THREE.DoubleSide })
  );
  blueApron.rotation.x = -Math.PI / 2;
  blueApron.scale.set(1, 22 / 34, 1);
  scene.add(blueApron);

  const infieldFloor = new THREE.Mesh(
    new THREE.CircleGeometry(24.5, 48),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.85 })
  );
  infieldFloor.rotation.x = -Math.PI / 2;
  infieldFloor.scale.set(1, 22 / 34, 1);
  scene.add(infieldFloor);

  // Outer illuminated arena bowl fascia & glulam sweeping ceiling arches
  const arenaWall = new THREE.Mesh(
    new THREE.CylinderGeometry(40.4, 40.4, 7.2, 72, 1, true),
    new THREE.MeshStandardMaterial({
      color: '#334155',
      emissive: '#1e293b',
      emissiveIntensity: 0.45,
      roughness: 0.78,
      side: THREE.BackSide,
    })
  );
  arenaWall.scale.set(1, 1, 28.2 / 40.4);
  arenaWall.position.y = 4.6;
  scene.add(arenaWall);

  const ledRibbon = new THREE.Mesh(
    new THREE.TorusGeometry(40.0, 0.14, 8, 72),
    new THREE.MeshBasicMaterial({ color: '#22d3ee' })
  );
  ledRibbon.rotation.x = Math.PI / 2;
  ledRibbon.scale.set(1, 27.9 / 40.0, 1);
  ledRibbon.position.y = 4.9;
  scene.add(ledRibbon);

  const roofRibMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.7 });
  for (let a = 0; a < 12; a++) {
    const theta = (a / 12) * Math.PI;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(41, 0.45, 8, 28, Math.PI), roofRibMat);
    rib.rotation.y = theta;
    rib.position.y = 3.0;
    scene.add(rib);
  }
  const finishBar = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 0.04, 0.35),
    new THREE.MeshBasicMaterial({ color: '#ffffff' })
  );
  finishBar.position.set(36.8, 0.45, 0);
  finishBar.rotation.z = 0.25;
  scene.add(finishBar);

  // Spectators flanking straightaways outside track
  const crowd = buildInstancedCrowd(scene, [
    { xCenter: -14, zStart: -36, zEnd: -30, rows: 3, cols: 16, stepXDir: 1, baseY: 3.8 },
    { xCenter: 14, zStart: 30, zEnd: 36, rows: 3, cols: 16, stepXDir: -1, baseY: 3.8 },
  ]);

  // Build Detailed Bikes + Articulated Track Riders
  const riderList: Array<{
    athlete: TrackAthlete3D;
    bike: ReturnType<typeof buildDetailedTrackBike>;
    mount: THREE.Group;
  }> = [];

  const createMountedRider = (
    primaryHex: string,
    accentHex: string,
    bib: number,
    isPlayer: boolean
  ) => {
    const mount = new THREE.Group();
    const bike = buildDetailedTrackBike(primaryHex, true);
    mount.add(bike.group);
    const athlete = new TrackAthlete3D({
      modelId: isPlayer ? ctx.athlete.modelId : bib % 2 === 0 ? 'sky' : 'river',
      nickname: isPlayer ? ctx.athlete.nickname : `KEIRIN ${bib}`,
      primaryHex,
      accentHex,
      hairHex: '#1e293b',
      bibNumber: bib,
    });
    athlete.setShadowVisible(false);
    mount.add(athlete.root);
    scene.add(mount);
    riderList.push({ athlete, bike, mount });
    return { athlete, bike, mount };
  };

  const playerRig = createMountedRider(ctx.athlete.primaryHex, ctx.athlete.accentHex, ctx.athlete.bibNumber, true);
  const rivalRigs = [
    createMountedRider('#f59e0b', '#0f172a', 7, false),
    createMountedRider('#2563eb', '#f8fafc', 11, false),
    createMountedRider('#ef4444', '#fbbf24', 19, false),
  ];

  // Yellow Derny Pace Motorbike!
  const dernyGroup = new THREE.Group();
  const dernyWheelGeo = new THREE.TorusGeometry(0.24, 0.045, 8, 20);
  const dernyTireMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 });
  for (const wz of [-0.54, 0.54]) {
    const dw = new THREE.Mesh(dernyWheelGeo, dernyTireMat);
    dw.rotation.y = Math.PI / 2;
    dw.position.set(0, 0.28, wz);
    dernyGroup.add(dw);
  }
  const dernyBody = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 0.88, 6, 12),
    new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.4, roughness: 0.35 })
  );
  dernyBody.rotation.x = Math.PI / 2;
  dernyBody.position.set(0, 0.56, 0);
  dernyGroup.add(dernyBody);
  const dernyBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.56, 8),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.75 })
  );
  dernyBar.rotation.z = Math.PI / 2;
  dernyBar.position.set(0, 0.98, 0.38);
  dernyGroup.add(dernyBar);
  const dernyRider = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.20, 0.58, 6, 10),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 })
  );
  dernyRider.position.set(0, 1.12, -0.06);
  dernyRider.rotation.x = 0.25;
  dernyGroup.add(dernyRider);
  const dernyDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 12),
    new THREE.MeshStandardMaterial({ color: '#f8fafc' })
  );
  dernyDome.position.set(0, 1.56, 0.02);
  dernyGroup.add(dernyDome);
  scene.add(dernyGroup);

  const slipParticles = new ParticleBurstSystem(scene, 72, {
    colour: '#22d3ee',
    size: 0.11,
    gravity: 0.5,
  });

  const camPos = new THREE.Vector3(34, 4.5, -9);
  const camLook = new THREE.Vector3(34, 1.2, 4);
  let bellPlayed = false;
  let crankClock = 0;

  return {
    eventId: 'velodrome-keirin',
    cameraNames: CAMERA_NAMES,
    step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean) {
      const prev = sim.phase;
      sim.step(dtSec, input.steerX);
      slipParticles.step(dtSec);
      crowd.update(dtSec, sim.currentLap === 3 ? 0.9 : 0.2);

      if (sim.phase === 'focus-reading' && prev !== 'focus-reading') ctx.sound.playFocusEnter();
      if (!bellPlayed && sim.currentLap === 3) {
        bellPlayed = true;
        ctx.sound.playVelodromeBell();
      }

      if (sim.phase === 'cycling') {
        crankClock += dtSec * (sim.speedMs * 0.16);
      }

      const pt = trackCurve(sim.distanceMetres, sim.laneOffset);
      playerRig.mount.position.copy(pt.pos);
      playerRig.mount.lookAt(pt.pos.clone().add(pt.tangent));
      playerRig.mount.rotateZ(pt.bankRad * 0.72 + sim.steerLean);
      playerRig.bike.frontWheel.rotation.x += sim.speedMs * dtSec * 1.9;
      playerRig.bike.rearWheel.rotation.x += sim.speedMs * dtSec * 1.9;
      playerRig.bike.crankGroup.rotation.x = crankClock * Math.PI * 2;
      playerRig.athlete.updatePose({
        x: 0,
        y: 0.42,
        z: -0.06,
        speedMs: sim.speedMs,
        mode: 'cycling-aero',
        armPhase: crankClock % 1,
        dtSec,
      });

      if (sim.phase === 'cycling' && (sim.isDrafting || sim.kickBurstSec > 0 || sim.diveBoostSec > 0)) {
        slipParticles.emit(
          pt.pos.clone().add(new THREE.Vector3(0, 0.7, 0)),
          pt.tangent.clone().multiplyScalar(-5.5),
          1.2,
          2,
          0.35
        );
      }

      rivalRigs.forEach((rig, idx) => {
        const rp = trackCurve(sim.rivalDistances[idx], sim.rivalLanes[idx]);
        rig.mount.position.copy(rp.pos);
        rig.mount.lookAt(rp.pos.clone().add(rp.tangent));
        rig.mount.rotateZ(rp.bankRad * 0.72);
        rig.bike.frontWheel.rotation.x += sim.rivalSpeeds[idx] * dtSec * 1.9;
        rig.bike.rearWheel.rotation.x += sim.rivalSpeeds[idx] * dtSec * 1.9;
        rig.athlete.updatePose({
          x: 0,
          y: 0.42,
          z: -0.06,
          speedMs: sim.rivalSpeeds[idx],
          mode: 'cycling-aero',
          armPhase: (crankClock + idx * 0.25) % 1,
          dtSec,
        });
      });

      if (sim.dernyActive) {
        dernyGroup.visible = true;
        const dp = trackCurve(sim.dernyDistanceMetres, 0.14);
        dernyGroup.position.copy(dp.pos);
        dernyGroup.lookAt(dp.pos.clone().add(dp.tangent));
        dernyGroup.rotateZ(dp.bankRad * 0.65);
      } else {
        dernyGroup.visible = false;
      }

      // Dynamic speed FOV feel when sprinting/slingshotting!
      const targetFov = sim.kickBurstSec > 0 || sim.diveBoostSec > 0 ? 56 : sim.isDrafting ? 51 : 48;
      ctx.host.camera.fov += (targetFov - ctx.host.camera.fov) * Math.min(1, dtSec * 6);
      ctx.host.camera.updateProjectionMatrix();

      const targetPos =
        cameraIndex % CAMERA_NAMES.length === 1
          ? new THREE.Vector3(pt.pos.x * 0.5, 19, pt.pos.z * 0.5)
          : pt.pos
              .clone()
              .sub(pt.tangent.clone().multiplyScalar(5.8))
              .add(new THREE.Vector3(0, 2.55, 0));
      const targetLook = pt.pos.clone().add(pt.tangent.clone().multiplyScalar(7.5)).add(new THREE.Vector3(0, 0.85, 0));
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dtSec);
      camPos.lerp(targetPos, alpha);
      camLook.lerp(targetLook, alpha);
      ctx.host.camera.position.copy(camPos);
      ctx.host.camera.lookAt(camLook);
      ctx.host.render();
    },
    renderTacticalOverlay(c: CanvasRenderingContext2D, w: number, _h: number) {
      if (sim.phase !== 'cycling') return;
      const boxW = Math.min(310, w - 32);
      const bx = w - boxW - 18;
      const by = 64;

      c.save();
      c.fillStyle = 'rgba(9, 17, 31, 0.86)';
      c.strokeStyle = sim.diveBoostSec > 0 || sim.isDrafting ? '#22d3ee' : 'rgba(148, 163, 184, 0.35)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(bx, by, boxW, 44, 10);
      c.fill();
      c.stroke();

      c.font = '800 10px sans-serif';
      c.textAlign = 'left';
      c.fillStyle = sim.isDrafting ? '#22d3ee' : '#cbd5e1';
      c.fillText(
        sim.isDrafting
          ? 'SLIPSTREAM DRAFTING (-35% DRAG)'
          : sim.potentialCharge >= 0.42
            ? 'GRAVITY CHARGED — DIVE LOW [A]!'
            : 'RIDE HIGH [D] THEN DIVE LOW [A]',
        bx + 12,
        by + 16
      );

      c.textAlign = 'right';
      c.fillStyle = sim.bloodLactateMmol > 9.5 ? '#f43f5e' : '#fbbf24';
      c.fillText(`LACTATE ${sim.bloodLactateMmol.toFixed(1)} mmol`, bx + boxW - 12, by + 16);

      // Track banking gauge bar
      const tx = bx + 12;
      const tw = boxW - 24;
      c.fillStyle = '#0f172a';
      c.fillRect(tx, by + 25, tw, 9);
      c.fillStyle = 'rgba(34, 211, 238, 0.35)';
      c.fillRect(tx, by + 25, tw * 0.25, 9);
      c.fillStyle = 'rgba(251, 191, 36, 0.32)';
      c.fillRect(tx + tw * 0.55, by + 25, tw * 0.45, 9);
      c.fillStyle = '#ffffff';
      c.fillRect(tx + sim.laneOffset * (tw - 8), by + 24, 8, 11);
      c.restore();
    },
    getHudSnapshot(): EventHudSnapshot {
      const aheadCount = sim.rivalDistances.filter((d) => d < sim.distanceMetres).length;
      const place = 4 - aheadCount;
      return {
        eventId: 'velodrome-keirin',
        eventTitle: 'VELODROME KEIRIN',
        weekPill: `W${ctx.week} · ${pack.title.replace(/^SPX10[01] Week \d+:\s*/i, '')}`,
        clockText: `${sim.raceClockSec.toFixed(2)}s`,
        rightStatText: `LAP ${sim.currentLap}/3 · P${place} · ${Math.round(sim.speedMs * 3.6)} km/h`,
        phase: sim.phase,
        activeQuestion: sim.focus.active,
        pacePercent: sim.focus.adaptiveTiming.pacePercent,
        calloutText:
          sim.diveBoostSec > 0
            ? 'BANKING SLINGSHOT SURGE!'
            : sim.currentLap === 3 && !sim.dernyActive
              ? 'BELL LAP — ALL-OUT KEIRIN SPRINT!'
              : null,
        toast: sim.verdictFlash,
        gauge: {
          label: `ATP-PCR KICK ${Math.round(sim.atpPcrPct)}%`,
          pct: sim.atpPcrPct,
          accent: '#fbbf24',
        },
        secondaryGauge: {
          label: `GLYCOLYTIC ${Math.round(sim.glycolyticPct)}% · AERO ${Math.round(sim.aerobicPct)}%`,
          pct: sim.glycolyticPct,
          accent: sim.bloodLactateMmol > 9.5 ? '#f43f5e' : '#22d3ee',
        },
        controls: {
          mode: 'steer-boost',
          leftLabel: 'DIVE LOW [A]',
          rightLabel: 'CLIMB BANK [D]',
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
      sim.triggerKick();
    },
    continueFromPause() {
      sim.continueStudyPause();
    },
    isFinished() {
      return sim.phase === 'finished';
    },
    buildCompletionPayload(): EventCompletionPayload {
      const s = sim.getSummary();
      const spec = getEventById('velodrome-keirin');
      return {
        eventId: 'velodrome-keirin',
        eventName: spec.name,
        week: ctx.week,
        course: ctx.course,
        markLabel: `${s.officialTimeSec.toFixed(2)}s (P${s.place})`,
        points: s.points,
        medal: s.medal,
        summaryTiles: [
          { label: 'FINISH TIME', value: `${s.officialTimeSec.toFixed(2)}s` },
          { label: 'PLACING', value: `P${s.place}` },
          { label: 'SLINGSHOTS', value: `${s.slingshots}/4` },
          { label: 'DECATHLON PTS', value: String(s.points) },
        ],
        labTitle: 'Tri-System Power, Drafting & Lactate Telemetry',
        labSummary: `Finished P${s.place} in ${s.officialTimeSec.toFixed(2)}s with ${s.slingshots} clean Turn-4 banking slingshots.`,
        labSvgHtml: buildBarChartSvg(
          'CORNER GLYCOLYTIC RESERVES (%)',
          s.splits.map((sp) => ({
            label: `C${sp.cornerIndex}`,
            valueNorm: sp.glycolyticPct / 100,
            colour:
              sp.outcome === 'slingshot'
                ? '#34d399'
                : sp.outcome === 'draft'
                  ? '#22d3ee'
                  : '#f43f5e',
          }))
        ),
        reviews: s.reviews,
      };
    },
    getDebugState() {
      return {
        screen: 'arena',
        event: 'velodrome-keirin',
        phase: sim.phase,
        distanceMetres: Number(sim.distanceMetres.toFixed(1)),
        lap: sim.currentLap,
        isDrafting: sim.isDrafting,
        activeQuestionId: sim.focus.active?.question.id ?? null,
        correctOptionId: sim.focus.active?.question.correctOptionId ?? null,
      };
    },
    dispose() {
      woodTex.dispose();
      for (const r of riderList) r.athlete.dispose();
    },
  };
}
