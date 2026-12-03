import * as THREE from 'three';

/**
 * Shared Queensland sky dome and Glass House Mountains panorama backdrop
 * so outdoor venues never duplicate sky/backdrop builder code.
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
    new THREE.SphereGeometry(260, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
  scene.add(skyDome);

  if (options.showMountains !== false) {
    const muralTex = new THREE.TextureLoader().load('/assets/venues/range-mural.webp');
    muralTex.colorSpace = THREE.SRGBColorSpace;
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(options.backdropWidth ?? 310, options.backdropHeight ?? 82),
      new THREE.MeshBasicMaterial({ map: muralTex, fog: true })
    );
    backdrop.position.set(0, options.backdropY ?? 26, options.backdropZ ?? 174);
    backdrop.rotation.y = Math.PI;
    scene.add(backdrop);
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
