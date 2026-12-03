import * as THREE from 'three';

/**
 * Shared 360-degree Queensland sky dome and seamless panoramic Glass House Mountains ring
 * so outdoor venues never show flat plane cutoff seams from any camera angle.
 */
export function addQueenslandBackdrop(
  scene: THREE.Scene,
  options: {
    topHex?: string;
    midHex?: string;
    horizonHex?: string;
    sunHex?: string;
    backdropZ?: number;
    backdropWidth?: number;
    backdropHeight?: number;
    backdropY?: number;
    showMountains?: boolean;
  } = {}
): void {
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 16;
  skyCanvas.height = 256;
  const sctx = skyCanvas.getContext('2d')!;
  const grad = sctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, options.topHex ?? '#1e4e79');
  grad.addColorStop(0.55, options.midHex ?? '#68b0d8');
  grad.addColorStop(0.84, options.horizonHex ?? '#fbd38d');
  grad.addColorStop(1, options.sunHex ?? '#f6ad55');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 16, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(265, 28, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
  scene.add(skyDome);

  if (options.showMountains !== false) {
    const height = options.backdropHeight ?? 74;
    const radius = 232;
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 512;
    const g = c.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, 'rgba(30, 78, 121, 0)');
    bg.addColorStop(0.32, 'rgba(125, 185, 224, 0.25)');
    bg.addColorStop(0.75, 'rgba(226, 236, 245, 0.52)');
    bg.addColorStop(1, 'rgba(148, 180, 168, 0.85)');
    g.fillStyle = bg;
    g.fillRect(0, 0, 2048, 512);

    // Periodic mountain range silhouettes (exact 2pi wrap -> zero seam anywhere!)
    const drawRidge = (baseY: number, amp: number, colour: string, freqShift: number) => {
      g.fillStyle = colour;
      g.beginPath();
      g.moveTo(0, 512);
      for (let x = 0; x <= 2048; x += 8) {
        const t = (x / 2048) * Math.PI * 2;
        const h =
          Math.sin(t * 3 + freqShift) * amp * 0.5 +
          Math.sin(t * 7 + freqShift * 1.7) * amp * 0.3 +
          Math.sin(t * 13 - freqShift) * amp * 0.2;
        g.lineTo(x, baseY - Math.max(-amp * 0.35, h));
      }
      g.lineTo(2048, 512);
      g.closePath();
      g.fill();
    };
    drawRidge(355, 68, '#7ca2bd', 0.4);
    drawRidge(400, 48, '#5a889b', 1.8);
    drawRidge(445, 28, '#3b6d6c', 3.1);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      side: THREE.BackSide,
      fog: true,
      depthWrite: false,
    });
    const cylGeo = new THREE.CylinderGeometry(radius, radius, height, 64, 1, true);
    const ring = new THREE.Mesh(cylGeo, mat);
    ring.position.set(0, options.backdropY ?? height * 0.34, 0);
    scene.add(ring);
  }
}

export function buildMondoTrackTexture(options: {
  lanes: number;
  lengthMetres: number;
  zStart: number;
  finishZ: number;
  yellowLinesZ?: readonly number[];
}): THREE.CanvasTexture {
  const tc = document.createElement('canvas');
  tc.width = 1024;
  tc.height = 2048;
  const ctx = tc.getContext('2d')!;
  ctx.fillStyle = '#a94432';
  ctx.fillRect(0, 0, 1024, 2048);

  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,200,0.06)' : 'rgba(40,10,5,0.09)';
    ctx.fillRect((i * 73) % 1024, (i * 197) % 2048, 3, 3);
  }

  ctx.fillStyle = '#f8fafc';
  const lanePx = 1024 / options.lanes;
  for (let i = 0; i <= options.lanes; i++) {
    ctx.fillRect(i * lanePx - 3, 0, 6, 2048);
  }

  const zToY = (z: number) => ((z - options.zStart) / options.lengthMetres) * 2048;
  for (const zl of options.yellowLinesZ ?? []) {
    const y = zToY(zl);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.fillRect(0, y - 3, 1024, 6);
  }

  const fy = zToY(options.finishZ);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, fy - 10, 1024, 20);
  ctx.fillStyle = '#0f172a';
  for (let x = 0; x < 1024; x += 32) {
    ctx.fillRect(x, fy - 10, 16, 10);
    ctx.fillRect(x + 16, fy, 16, 10);
  }

  const tex = new THREE.CanvasTexture(tc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function buildFinishGantryMesh(zPos: number, canvas: HTMLCanvasElement): THREE.CanvasTexture {
  canvas.width = 512;
  canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  void zPos;
  return tex;
}

export interface CrowdBankSpec {
  readonly xCenter: number;
  readonly zStart: number;
  readonly zEnd: number;
  readonly rows: number;
  readonly cols: number;
  readonly baseY?: number;
  readonly stepXDir: 1 | -1;
}

export interface CrowdRig {
  update(dtSec: number, cheerAmount: number): void;
}

export function buildInstancedCrowd(scene: THREE.Scene, banks: readonly CrowdBankSpec[]): CrowdRig {
  const total = banks.reduce((sum, b) => sum + b.rows * b.cols, 0);
  if (total === 0) return { update: () => {} };

  const specMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 });
  const mesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.18, 0.36, 4, 6), specMat, total);
  const bx = new Float32Array(total);
  const by = new Float32Array(total);
  const bz = new Float32Array(total);
  const bphase = new Float32Array(total);

  const standMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });
  const colours = ['#38bdf8', '#fbbf24', '#f8fafc', '#14b8a6', '#f97316', '#f43f5e'];
  const cObj = new THREE.Color();
  const dummy = new THREE.Object3D();

  let idx = 0;
  for (const bank of banks) {
    const length = Math.abs(bank.zEnd - bank.zStart);
    const midZ = (bank.zStart + bank.zEnd) * 0.5;
    const baseY = bank.baseY ?? 0.55;
    for (let r = 0; r < bank.rows; r++) {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, length + 2), standMat);
      tier.position.set(bank.xCenter + bank.stepXDir * r * 1.15, baseY + r * 0.65, midZ);
      scene.add(tier);

      for (let c = 0; c < bank.cols; c++) {
        const u = bank.cols <= 1 ? 0.5 : c / (bank.cols - 1);
        const z = bank.zStart + u * (bank.zEnd - bank.zStart);
        bx[idx] = bank.xCenter + bank.stepXDir * r * 1.15 + (((idx * 7) % 10) - 5) * 0.03;
        by[idx] = baseY + 0.55 + r * 0.65;
        bz[idx] = z;
        bphase[idx] = (idx * 0.73) % (Math.PI * 2);
        dummy.position.set(bx[idx], by[idx], bz[idx]);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        cObj.set(colours[idx % colours.length]);
        mesh.setColorAt(idx, cObj);
        idx++;
      }
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  let clock = 0;
  return {
    update(dtSec: number, cheerAmount: number) {
      clock += dtSec * (3.2 + cheerAmount * 7.5);
      const amp = 0.04 + cheerAmount * 0.22;
      for (let i = 0; i < total; i++) {
        const hop = Math.abs(Math.sin(clock + bphase[i])) * amp;
        dummy.position.set(bx[i], by[i] + hop, bz[i]);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export class ParticleBurstSystem {
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly ages: Float32Array;
  private readonly maxLives: Float32Array;
  private cursor = 0;

  constructor(
    scene: THREE.Scene,
    private readonly count: number,
    options: { colour?: string; size?: number; gravity?: number } = {}
  ) {
    this.positions = new Float32Array(count * 3);
    this.velocities = new Float32Array(count * 3);
    this.ages = new Float32Array(count);
    this.maxLives = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.ages[i] = 99;
      this.maxLives[i] = 1;
      this.positions[i * 3 + 1] = -999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const mat = new THREE.PointsMaterial({
      color: options.colour ?? '#fbbf24',
      size: options.size ?? 0.14,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.gravity = options.gravity ?? 9.8;
    scene.add(this.points);
  }

  private readonly gravity: number;

  public emit(
    origin: THREE.Vector3,
    velBase: THREE.Vector3,
    spread: number,
    burstCount: number,
    lifeSec = 0.65
  ): void {
    for (let n = 0; n < burstCount; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      this.positions[i * 3] = origin.x + (Math.random() - 0.5) * 0.15;
      this.positions[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.15;
      this.positions[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.15;
      this.velocities[i * 3] = velBase.x + (Math.random() - 0.5) * spread;
      this.velocities[i * 3 + 1] = velBase.y + Math.random() * spread * 0.8;
      this.velocities[i * 3 + 2] = velBase.z + (Math.random() - 0.5) * spread;
      this.ages[i] = 0;
      this.maxLives[i] = lifeSec * (0.7 + Math.random() * 0.6);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  public step(dtSec: number): void {
    let dirty = false;
    for (let i = 0; i < this.count; i++) {
      if (this.ages[i] >= this.maxLives[i]) continue;
      dirty = true;
      this.ages[i] += dtSec;
      if (this.ages[i] >= this.maxLives[i]) {
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      this.velocities[i * 3 + 1] -= this.gravity * dtSec;
      this.positions[i * 3] += this.velocities[i * 3] * dtSec;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dtSec;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dtSec;
    }
    if (dirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
    }
  }
}

export interface TrackBikeRig {
  readonly group: THREE.Group;
  readonly frontWheel: THREE.Group;
  readonly rearWheel: THREE.Group;
  readonly crankGroup: THREE.Group;
}

export function buildDetailedTrackBike(colourHex: string, aeroDisc = true): TrackBikeRig {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: colourHex, metalness: 0.65, roughness: 0.25 });
  const carbonMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.35, roughness: 0.45 });
  const silverMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.2 });

  const makeWheel = (isRear: boolean) => {
    const wg = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.032, 10, 28), carbonMat);
    tyre.rotation.y = Math.PI / 2;
    wg.add(tyre);

    if (aeroDisc && isRear) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.31, 0.31, 0.025, 24),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.75, roughness: 0.22 })
      );
      disc.rotation.z = Math.PI / 2;
      wg.add(disc);
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.56, 0.06),
        new THREE.MeshBasicMaterial({ color: colourHex })
      );
      wg.add(stripe);
    } else {
      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.64, 0.024), silverMat);
        spoke.rotation.x = (s / 5) * Math.PI;
        wg.add(spoke);
      }
    }
    return wg;
  };

  const frontWheel = makeWheel(false);
  frontWheel.position.set(0, 0.35, 0.56);
  group.add(frontWheel);

  const rearWheel = makeWheel(true);
  rearWheel.position.set(0, 0.35, -0.56);
  group.add(rearWheel);

  // Diamond aero frame tubes
  const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.78, 8), frameMat);
  downTube.position.set(0, 0.55, 0.24);
  downTube.rotation.x = -0.82;
  group.add(downTube);

  const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.62, 8), frameMat);
  topTube.position.set(0, 0.80, 0.14);
  topTube.rotation.x = Math.PI / 2;
  group.add(topTube);

  const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.58, 8), frameMat);
  seatTube.position.set(0, 0.62, -0.18);
  seatTube.rotation.x = 0.24;
  group.add(seatTube);

  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 8), carbonMat);
  fork.position.set(0, 0.60, 0.49);
  fork.rotation.x = 0.22;
  group.add(fork);

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.24), carbonMat);
  saddle.position.set(0, 0.94, -0.25);
  group.add(saddle);

  const stemBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8), carbonMat);
  stemBar.rotation.z = Math.PI / 2;
  stemBar.position.set(0, 0.83, 0.45);
  group.add(stemBar);

  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, 0.35, -0.12);
  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.018, 16), silverMat);
  chainring.rotation.z = Math.PI / 2;
  crankGroup.add(chainring);
  group.add(crankGroup);

  return { group, frontWheel, rearWheel, crankGroup };
}
