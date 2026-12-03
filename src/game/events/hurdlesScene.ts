import * as THREE from 'three';
import type { HurdlesSimulation } from '../../shared/rules/hurdlesPhysics';
import { HURDLES_TRACK_FINISH_METRES } from '../../shared/rules/hurdlesPhysics';
import type { AthleteModelId } from '../../shared/storage/progressStore';
import { clamp } from '../../shared/rules/timing';
import { SceneHost } from '../core/sceneHost';
import { TrackAthlete3D, type AthletePoseMode } from '../core/trackAthlete';

export const HURDLES_CAMERA_NAMES = [
  'Action Chase',
  'Broadcast Rail',
  'Low Hurdle Cam',
] as const;

interface LaneHurdleVisual {
  readonly pivot: THREE.Group;
  readonly z: number;
}

export class HurdlesScene3D {
  private playerAthlete: TrackAthlete3D;
  private ghostAthlete: TrackAthlete3D | null = null;
  private rivalAthletes: Array<{ id: string; x: number; mesh: TrackAthlete3D }> = [];
  private playerHurdles: LaneHurdleVisual[] = [];
  private takeoffZoneMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private slipstreamPoints: THREE.Points;
  private slipstreamVel: Float32Array;
  private scoreboardTex: THREE.CanvasTexture;
  private scoreboardCanvas = document.createElement('canvas');
  private spectatorsMesh: THREE.InstancedMesh;
  private spectatorCount = 0;
  private spectatorX: Float32Array;
  private spectatorBaseY: Float32Array;
  private spectatorZ: Float32Array;
  private spectatorPhase: Float32Array;
  private spectatorTimer = 0;
  private cheerIntensity = 0;
  private lastScoreboardText = '';

  private camPos = new THREE.Vector3(0, 2.8, -5.2);
  private camLook = new THREE.Vector3(0, 1.2, 8);

  constructor(
    private readonly host: SceneHost,
    athleteOpts: {
      modelId: AthleteModelId;
      nickname: string;
      primaryHex: string;
      accentHex: string;
      hairHex: string;
      bibNumber: number;
      hasGhost: boolean;
    }
  ) {
    const scene = this.host.scene;
    scene.background = new THREE.Color('#7db8da');
    scene.fog = new THREE.Fog('#c8d9e6', 85, 250);

    // Golden-hour Queensland stadium lighting
    const hemi = new THREE.HemisphereLight('#fff4d8', '#334155', 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff1d0', 2.45);
    sun.position.set(28, 42, -16);
    if (this.host.getQuality() === 'high') {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -20;
      sun.shadow.camera.right = 20;
      sun.shadow.camera.top = 50;
      sun.shadow.camera.bottom = -50;
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 140;
      sun.shadow.bias = -0.0005;
    }
    scene.add(sun);

    this.buildSkyAndMountains(scene);
    this.buildTrackAndInfield(scene);
    const { mesh, count, baseX, baseY, baseZ, phase } = this.buildStadiumBowl(scene);
    this.spectatorsMesh = mesh;
    this.spectatorCount = count;
    this.spectatorX = baseX;
    this.spectatorBaseY = baseY;
    this.spectatorZ = baseZ;
    this.spectatorPhase = phase;

    this.scoreboardCanvas.width = 512;
    this.scoreboardCanvas.height = 128;
    this.scoreboardTex = new THREE.CanvasTexture(this.scoreboardCanvas);
    this.scoreboardTex.colorSpace = THREE.SRGBColorSpace;
    this.buildFinishGantry(scene);

    // Takeoff highlight decal on player's lane (Lane 4 -> x = 0)
    const zoneGeo = new THREE.PlaneGeometry(1.14, 2.35);
    const zoneMat = new THREE.MeshBasicMaterial({
      color: '#10b981',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.takeoffZoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
    this.takeoffZoneMesh.rotation.x = -Math.PI / 2;
    this.takeoffZoneMesh.position.set(0, 0.015, 11.2);
    scene.add(this.takeoffZoneMesh);

    this.buildAllHurdles(scene);

    // Player athlete (Lane 4 -> x = 0)
    this.playerAthlete = new TrackAthlete3D({
      modelId: athleteOpts.modelId,
      nickname: athleteOpts.nickname,
      primaryHex: athleteOpts.primaryHex,
      accentHex: athleteOpts.accentHex,
      hairHex: athleteOpts.hairHex,
      bibNumber: athleteOpts.bibNumber,
    });
    scene.add(this.playerAthlete.root);

    if (athleteOpts.hasGhost) {
      this.ghostAthlete = new TrackAthlete3D({
        modelId: athleteOpts.modelId,
        nickname: 'PB',
        primaryHex: '#38bdf8',
        accentHex: '#e0f2fe',
        hairHex: '#bae6fd',
        bibNumber: athleteOpts.bibNumber,
        ghost: true,
      });
      scene.add(this.ghostAthlete.root);
    }

    // 3 AI Lane Rivals
    const rivalConfigs = [
      { id: 'rival-gold', x: -2.56, primary: '#f59e0b', accent: '#1e293b', hair: '#201916', bib: 7, model: 'sky' as const },
      { id: 'rival-silver', x: -1.28, primary: '#2563eb', accent: '#f8fafc', hair: '#503023', bib: 11, model: 'river' as const },
      { id: 'rival-bronze', x: 1.28, primary: '#1e293b', accent: '#f8fafc', hair: '#ad612f', bib: 19, model: 'sky' as const },
    ];
    for (const rc of rivalConfigs) {
      const rMesh = new TrackAthlete3D({
        modelId: rc.model,
        nickname: rc.id.split('-')[1].toUpperCase(),
        primaryHex: rc.primary,
        accentHex: rc.accent,
        hairHex: rc.hair,
        bibNumber: rc.bib,
      });
      rMesh.root.position.x = rc.x;
      scene.add(rMesh.root);
      this.rivalAthletes.push({ id: rc.id, x: rc.x, mesh: rMesh });
    }

    // Slipstream speed sparks behind player
    const countP = 48;
    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(countP * 3);
    this.slipstreamVel = new Float32Array(countP);
    for (let i = 0; i < countP; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 0.7;
      pos[i * 3 + 1] = 0.25 + Math.random() * 1.2;
      pos[i * 3 + 2] = -Math.random() * 2.5;
      this.slipstreamVel[i] = 0.5 + Math.random();
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.slipstreamPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        color: '#fde047',
        size: 0.11,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    scene.add(this.slipstreamPoints);
  }

  private buildSkyAndMountains(scene: THREE.Scene): void {
    // Sky dome gradient
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 16;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#1e4e79');
    grad.addColorStop(0.55, '#68b0d8');
    grad.addColorStop(0.84, '#fbd38d');
    grad.addColorStop(1, '#f6ad55');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 16, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    scene.add(skyDome);

    // Scenic Glass House Mountains backdrop at open south end of stadium
    const muralTex = new THREE.TextureLoader().load('/assets/venues/range-mural.webp');
    muralTex.colorSpace = THREE.SRGBColorSpace;
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(310, 82),
      new THREE.MeshBasicMaterial({ map: muralTex, fog: true })
    );
    backdrop.position.set(0, 26, 174);
    backdrop.rotation.y = Math.PI;
    scene.add(backdrop);
  }

  private buildTrackAndInfield(scene: THREE.Scene): void {
    // Rich stadium turf infield & outer apron
    const turf = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 260),
      new THREE.MeshStandardMaterial({ color: '#2b6a3e', roughness: 0.92 })
    );
    turf.rotation.x = -Math.PI / 2;
    turf.position.set(0, -0.02, 50);
    turf.receiveShadow = true;
    scene.add(turf);

    // 8-lane Terracotta Mondo Track CanvasTexture
    const tc = document.createElement('canvas');
    tc.width = 1024;
    tc.height = 2048;
    const ctx = tc.getContext('2d')!;
    ctx.fillStyle = '#a94432';
    ctx.fillRect(0, 0, 1024, 2048);

    // Rubber Mondo surface speckle
    for (let i = 0; i < 6500; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,200,0.06)' : 'rgba(40,10,5,0.09)';
      ctx.fillRect((i * 73) % 1024, (i * 197) % 2048, 3, 3);
    }

    // 8 Lanes across 1024px (128px per lane, Lane 4 sits cleanly at centre)
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i <= 8; i++) {
      const x = i * 128;
      ctx.fillRect(x - 3, 0, 6, 2048);
    }

    // Hurdle distance tick lines (yellow)
    const finishZ = HURDLES_TRACK_FINISH_METRES;
    const totalLen = 132;
    const zToY = (z: number) => ((z + 12) / totalLen) * 2048;
    for (let k = 0; k < 8; k++) {
      const y = zToY(13.72 + k * 9.14);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.fillRect(0, y - 3, 1024, 6);
    }

    // Finish line chequered strip
    const fy = zToY(finishZ);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, fy - 10, 1024, 20);
    ctx.fillStyle = '#0f172a';
    for (let x = 0; x < 1024; x += 32) {
      ctx.fillRect(x, fy - 10, 16, 10);
      ctx.fillRect(x + 16, fy, 16, 10);
    }

    const trackTex = new THREE.CanvasTexture(tc);
    trackTex.colorSpace = THREE.SRGBColorSpace;
    trackTex.anisotropy = 8;

    const trackMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10.24, 132),
      new THREE.MeshStandardMaterial({ map: trackTex, roughness: 0.78 })
    );
    trackMesh.rotation.x = -Math.PI / 2;
    trackMesh.position.set(0, 0, 54);
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    // Blue apron border on track sides
    const apronMat = new THREE.MeshStandardMaterial({ color: '#1b5a8a', roughness: 0.85 });
    for (const sx of [-6.4, 6.4]) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 132), apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(sx, -0.004, 54);
      apron.receiveShadow = true;
      scene.add(apron);
    }
  }

  private buildStadiumBowl(scene: THREE.Scene) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.5 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.4, roughness: 0.5 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.5 });

    // Left & Right tiered grandstands along track
    for (const side of [-1, 1]) {
      const baseX = side * 14.5;
      // Trackside perimeter board
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.05, 118), railMat);
      board.position.set(side * 8.2, 0.52, 48);
      scene.add(board);

      for (let tier = 0; tier < 4; tier++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 116), concreteMat);
        step.position.set(baseX + side * tier * 2.3, 1.2 + tier * 1.15, 48);
        step.receiveShadow = true;
        scene.add(step);
      }

      // Canopy roof on left main stand
      if (side === -1) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.4, 118), canopyMat);
        roof.position.set(-18.8, 9.6, 48);
        roof.rotation.z = -0.11;
        scene.add(roof);
      }

      // Stadium floodlight towers
      for (const pz of [16, 82]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 22, 10), pillarMat);
        pole.position.set(side * 25.5, 11, pz);
        scene.add(pole);

        const bank = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 1.8, 0.6),
          new THREE.MeshBasicMaterial({ color: '#fef3c7' })
        );
        bank.position.set(side * 24.4, 21.8, pz);
        bank.lookAt(0, 0, pz);
        scene.add(bank);
      }
    }

    // Instanced colourful spectators in grandstands
    const cols = 38;
    const rows = 4;
    const total = cols * rows * 2;
    const specGeo = new THREE.CapsuleGeometry(0.22, 0.45, 4, 6);
    const specMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    const inst = new THREE.InstancedMesh(specGeo, specMat, total);
    const dummy = new THREE.Object3D();
    const palette = ['#0d9488', '#f59e0b', '#f26b58', '#38bdf8', '#f8fafc', '#1e3a5f'];
    const baseX = new Float32Array(total);
    const baseY = new Float32Array(total);
    const baseZ = new Float32Array(total);
    const phase = new Float32Array(total);
    let idx = 0;

    for (const side of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = side * (14.4 + r * 2.3) + (Math.random() - 0.5) * 0.4;
          const y = 2.0 + r * 1.15;
          const z = -4 + c * 2.85 + (Math.random() - 0.5) * 0.7;
          dummy.position.set(x, y, z);
          dummy.lookAt(0, 1, z);
          dummy.updateMatrix();
          inst.setMatrixAt(idx, dummy.matrix);
          inst.setColorAt(idx, new THREE.Color(palette[(idx * 7) % palette.length]));
          baseX[idx] = x;
          baseY[idx] = y;
          baseZ[idx] = z;
          phase[idx] = idx * 0.63;
          idx++;
        }
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);

    return { mesh: inst, count: total, baseX, baseY, baseZ, phase };
  }

  private buildFinishGantry(scene: THREE.Scene): void {
    const gantryMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.5, roughness: 0.35 });
    for (const sx of [-6.0, 6.0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 0.35), gantryMat);
      post.position.set(sx, 2.6, HURDLES_TRACK_FINISH_METRES);
      scene.add(post);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(12.6, 1.55, 0.45), gantryMat);
    header.position.set(0, 5.1, HURDLES_TRACK_FINISH_METRES);
    scene.add(header);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.35),
      new THREE.MeshBasicMaterial({ map: this.scoreboardTex })
    );
    screen.position.set(0, 5.1, HURDLES_TRACK_FINISH_METRES - 0.24);
    screen.rotation.y = Math.PI;
    scene.add(screen);
  }

  private buildAllHurdles(scene: THREE.Scene): void {
    const legMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.5, roughness: 0.35 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.4 });
    const barCanvas = document.createElement('canvas');
    barCanvas.width = 256;
    barCanvas.height = 32;
    const bctx = barCanvas.getContext('2d')!;
    bctx.fillStyle = '#f8fafc';
    bctx.fillRect(0, 0, 256, 32);
    bctx.fillStyle = '#0f172a';
    for (let x = 0; x < 256; x += 64) {
      bctx.fillRect(x, 0, 32, 32);
    }
    const barTex = new THREE.CanvasTexture(barCanvas);
    barTex.colorSpace = THREE.SRGBColorSpace;
    const barMat = new THREE.MeshStandardMaterial({ map: barTex, roughness: 0.5 });

    const laneXs = [-2.56, -1.28, 0, 1.28, 2.56];
    for (let hIdx = 0; hIdx < 8; hIdx++) {
      const z = 13.72 + hIdx * 9.14;
      for (const lx of laneXs) {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0, z);

        // Two L-shaped base feet + upright posts + top bar (1.067 m height)
        for (const sx of [-0.52, 0.52]) {
          const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.64), legMat);
          foot.position.set(sx, 0.025, -0.22);
          foot.castShadow = true;
          pivot.add(foot);

          const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.04, 0.05), postMat);
          post.position.set(sx, 0.52, 0);
          post.castShadow = true;
          pivot.add(post);
        }
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.09, 0.04), barMat);
        topBar.position.set(0, 1.03, 0);
        topBar.castShadow = true;
        pivot.add(topBar);

        scene.add(pivot);
        if (lx === 0) {
          this.playerHurdles.push({ pivot, z });
        }
      }
    }
  }

  private updateScoreboard(timeSec: number): void {
    const label = `110M HURDLES   ${timeSec.toFixed(2)}s`;
    if (label === this.lastScoreboardText) return;
    this.lastScoreboardText = label;

    const ctx = this.scoreboardCanvas.getContext('2d')!;
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 120);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SUNSHINE COAST STADIUM · LIVE CLOCK', 256, 36);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '900 54px monospace';
    ctx.fillText(`${timeSec.toFixed(2)} s`, 256, 92);
    this.scoreboardTex.needsUpdate = true;
  }

  public sync(sim: HurdlesSimulation, dtSec: number, cameraIndex: number, reducedMotion: boolean): void {
    this.updateScoreboard(sim.displayedTimeSec);

    // Sync hurdle knockdown angles
    for (let i = 0; i < this.playerHurdles.length; i++) {
      this.playerHurdles[i].pivot.rotation.x = sim.hurdles[i].fallAngleRad;
    }

    // Highlight next hurdle's takeoff zone
    if (sim.nextHurdleIndex < sim.hurdles.length) {
      const nextZ = sim.hurdles[sim.nextHurdleIndex].zMetres;
      this.takeoffZoneMesh.visible = true;
      this.takeoffZoneMesh.position.z = nextZ - 1.65;
      const isFocus = sim.phase === 'focus-reading' || sim.phase === 'focus-answering';
      this.takeoffZoneMesh.material.color.set(isFocus ? '#4ade80' : '#10b981');
      this.takeoffZoneMesh.material.opacity = isFocus ? 0.62 : 0.34;
    } else {
      this.takeoffZoneMesh.visible = false;
    }

    // Player pose mapping
    let mode: AthletePoseMode = 'sprint';
    let flightFrac = 0;
    if (sim.phase === 'countdown-ready') mode = 'blocks-ready';
    else if (sim.phase === 'countdown-set') mode = 'blocks-set';
    else if (sim.phase === 'finished') mode = 'finished';
    else if (sim.phase === 'hurdle-clear' || sim.phase === 'hurdle-crash') {
      flightFrac = sim.hurdleFlightElapsed / Math.max(0.05, sim.hurdleFlightDuration);
      mode = sim.phase === 'hurdle-crash' ? 'hurdle-crash' : sim.hurdleCurrentOutcome === 'snap' ? 'hurdle-snap' : 'hurdle-clear';
    } else if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause') {
      mode = 'sprint';
    }

    const animDt =
      sim.phase === 'focus-reading' || sim.phase === 'study-pause'
        ? 0
        : sim.phase === 'focus-answering'
          ? dtSec * 0.14
          : dtSec;

    this.playerAthlete.updatePose({
      x: 0,
      y: sim.playerY,
      z: sim.playerZ,
      speedMs: sim.velocityMs,
      mode,
      flightFraction: flightFrac,
      dipProgress: sim.dipProgress,
      dtSec: animDt,
    });

    // Rivals
    for (const r of this.rivalAthletes) {
      const state = sim.rivals.find((sr) => sr.id === r.id);
      if (!state) continue;
      r.mesh.updatePose({
        x: r.x,
        y: state.yMetres,
        z: state.zMetres,
        speedMs: state.speedMs,
        mode: sim.phase === 'countdown-ready' ? 'blocks-ready' : sim.phase === 'countdown-set' ? 'blocks-set' : state.yMetres > 0.15 ? 'hurdle-clear' : 'sprint',
        flightFraction: 0.5,
        dtSec: animDt,
      });
    }

    // PB Ghost
    if (this.ghostAthlete && sim.ghostZ > 0) {
      this.ghostAthlete.root.visible = true;
      this.ghostAthlete.updatePose({
        x: 0.36,
        y: 0,
        z: sim.ghostZ,
        speedMs: 8.6,
        mode: 'sprint',
        dtSec: animDt,
      });
    } else if (this.ghostAthlete) {
      this.ghostAthlete.root.visible = false;
    }

    // Golden slipstream particles on surge
    const pMat = this.slipstreamPoints.material as THREE.PointsMaterial;
    if (sim.velocityMs >= 9.35 && (sim.phase === 'running' || sim.phase === 'hurdle-clear')) {
      pMat.opacity = clamp((sim.velocityMs - 9.0) * 0.65, 0, 0.85);
      this.slipstreamPoints.position.set(0, sim.playerY, sim.playerZ);
      const attr = this.slipstreamPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.slipstreamVel.length; i++) {
        let pz = attr.getZ(i) - dtSec * 8 * this.slipstreamVel[i];
        if (pz < -3.2) pz = -0.2;
        attr.setZ(i, pz);
      }
      attr.needsUpdate = true;
    } else {
      pMat.opacity = 0;
    }

    // Spectator wave reaction (throttled & zero-allocation matrix Y update)
    if (sim.verdictFlash?.outcome === 'snap' || sim.phase === 'finished') {
      this.cheerIntensity = 1.0;
    } else {
      this.cheerIntensity = Math.max(0.15, this.cheerIntensity - dtSec * 0.45);
    }
    this.spectatorTimer += dtSec;
    if (!reducedMotion && this.spectatorTimer >= 0.05) {
      this.spectatorTimer = 0;
      const nowSec = performance.now() * 0.001;
      const arr = this.spectatorsMesh.instanceMatrix.array as Float32Array;
      for (let i = 0; i < this.spectatorCount; i++) {
        const bob =
          Math.sin(nowSec * (3.2 + this.cheerIntensity * 5) + this.spectatorPhase[i]) *
          (0.04 + this.cheerIntensity * 0.16);
        arr[i * 16 + 13] = this.spectatorBaseY[i] + Math.max(0, bob);
      }
      this.spectatorsMesh.instanceMatrix.needsUpdate = true;
    }
    void this.spectatorX;
    void this.spectatorZ;

    this.updateCamera(sim, dtSec, cameraIndex, reducedMotion);
    this.host.render();
  }

  private updateCamera(
    sim: HurdlesSimulation,
    dtSec: number,
    cameraIndex: number,
    reducedMotion: boolean
  ): void {
    const cam = this.host.camera;
    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();
    const inFocus = sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';

    if (cameraIndex === 1) {
      // Broadcast Trackside Rail
      targetPos.set(6.8, 2.9, sim.playerZ - 2.2);
      targetLook.set(0, 1.15, sim.playerZ + 5.0);
    } else if (cameraIndex === 2) {
      // Low Hurdle Cam
      targetPos.set(-1.35, 1.05, sim.playerZ - 3.4);
      targetLook.set(0, 1.25, sim.playerZ + 6.5);
    } else {
      // Action Chase (frames lead runner in upper half above Focus card!)
      if (inFocus && !reducedMotion) {
        targetPos.set(0.65, 1.48, sim.playerZ - 3.6);
        targetLook.set(0, 0.72, sim.playerZ + 5.8);
      } else {
        targetPos.set(0.38, 2.25, sim.playerZ - 4.7);
        targetLook.set(0, 0.85, sim.playerZ + 6.5);
      }
    }

    const alpha = reducedMotion ? 1 : 1 - Math.exp(-8.5 * dtSec);
    this.camPos.lerp(targetPos, alpha);
    this.camLook.lerp(targetLook, alpha);
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
  }

  public dispose(): void {
    this.playerAthlete.dispose();
    this.ghostAthlete?.dispose();
    for (const r of this.rivalAthletes) r.mesh.dispose();
    this.scoreboardTex.dispose();
  }
}
