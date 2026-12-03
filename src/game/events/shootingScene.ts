import * as THREE from 'three';
import type { ShootingSimulation } from '../../shared/rules/shootingPhysics';
import { clamp } from '../../shared/rules/timing';
import { SceneHost } from '../core/sceneHost';

export const SHOOTING_CAMERA_NAMES = [
  'Diopter Sight',
  'Broadcast Shoulder',
] as const;

export class ShootingScene3D {
  private rifleGroup = new THREE.Group();
  private diopterHousing = new THREE.Group();
  private targetBoxCanvas = document.createElement('canvas');
  private targetBoxTex: THREE.CanvasTexture;
  private recoilKick = 0;
  private lastRecordedShotCount = 0;
  private camPos = new THREE.Vector3(0.55, 1.62, 1.35);
  private camLook = new THREE.Vector3(0, 1.38, -8.5);
  private muzzleFlash: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private flashTimer = 0;

  constructor(private readonly host: SceneHost) {
    const scene = this.host.scene;
    scene.background = new THREE.Color('#dde9f2');
    scene.fog = new THREE.Fog('#dde9f2', 24, 54);

    const hemi = new THREE.HemisphereLight('#ffffff', '#94a3b8', 2.1);
    scene.add(hemi);

    const hallKey = new THREE.DirectionalLight('#fff8eb', 2.3);
    hallKey.position.set(-4.8, 5.4, 3.2);
    if (this.host.getQuality() === 'high') {
      hallKey.castShadow = true;
      hallKey.shadow.mapSize.set(1024, 1024);
    }
    scene.add(hallKey);

    const targetSpot = new THREE.SpotLight('#ffffff', 4.5, 20, Math.PI / 5, 0.35);
    targetSpot.position.set(0, 3.4, -7.2);
    targetSpot.target.position.set(0, 1.4, -10.0);
    scene.add(targetSpot);
    scene.add(targetSpot.target);

    this.buildShootingHall(scene);
    this.targetBoxCanvas.width = 512;
    this.targetBoxCanvas.height = 512;
    this.targetBoxTex = new THREE.CanvasTexture(this.targetBoxCanvas);
    this.targetBoxTex.colorSpace = THREE.SRGBColorSpace;
    this.targetBoxTex.anisotropy = 8;
    this.redrawTargetBox([]);

    this.buildElectronicTargets(scene);
    this.buildCompetitionRifle(scene);

    this.muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0 })
    );
    this.muzzleFlash.position.set(0, 1.40, -1.05);
    scene.add(this.muzzleFlash);
  }

  private buildShootingHall(scene: THREE.Scene): void {
    // Polished sunlit concrete floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 24),
      new THREE.MeshStandardMaterial({ color: '#aeb9c7', roughness: 0.42, metalness: 0.08 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -5);
    floor.receiveShadow = true;
    scene.add(floor);

    // Coastal hardwood timber ceiling & right wall
    const timberMat = new THREE.MeshStandardMaterial({ color: '#bf8c5c', roughness: 0.6 });
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 24), timberMat);
    ceiling.position.set(0, 4.3, -5);
    scene.add(ceiling);

    // Ceiling acoustic timber slats + LED lights
    const ledMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    for (let z = 1; z >= -11; z -= 3) {
      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 0.18), ledMat);
      lightBar.position.set(0, 4.14, z);
      scene.add(lightBar);
    }

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.4, 24), timberMat);
    rightWall.position.set(5.4, 2.2, -5);
    scene.add(rightWall);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(14, 4.4, 0.4),
      new THREE.MeshStandardMaterial({ color: '#8f9dad', roughness: 0.72 })
    );
    backWall.position.set(0, 2.2, -12.2);
    scene.add(backWall);

    for (let x = -4.2; x <= 4.2; x += 1.4) {
      const batten = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 0.08), timberMat);
      batten.position.set(x, 2.1, -11.96);
      scene.add(batten);
    }

    // Tall coastal glass windows on the left wall framing ocean horizon
    const oceanCanvas = document.createElement('canvas');
    oceanCanvas.width = 512;
    oceanCanvas.height = 512;
    const octx = oceanCanvas.getContext('2d')!;
    const sky = octx.createLinearGradient(0, 0, 0, 320);
    sky.addColorStop(0, '#93c5fd');
    sky.addColorStop(1, '#fef3c7');
    octx.fillStyle = sky;
    octx.fillRect(0, 0, 512, 320);
    octx.fillStyle = '#0d9488';
    octx.fillRect(0, 320, 512, 192);
    const oceanTex = new THREE.CanvasTexture(oceanCanvas);
    oceanTex.colorSpace = THREE.SRGBColorSpace;

    const coastalBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 5),
      new THREE.MeshBasicMaterial({ map: oceanTex })
    );
    coastalBackdrop.position.set(-6.5, 2.2, -5);
    coastalBackdrop.rotation.y = Math.PI / 2;
    scene.add(coastalBackdrop);

    const mullionMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4 });
    for (let z = 2; z >= -11; z -= 3.2) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.4, 0.22), mullionMat);
      mullion.position.set(-5.2, 2.2, z);
      scene.add(mullion);
    }

    // Firing bench & lane markers
    const bench = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.85, 0.8), timberMat);
    bench.position.set(0, 0.425, -0.4);
    bench.receiveShadow = true;
    scene.add(bench);
  }

  private buildElectronicTargets(scene: THREE.Scene): void {
    const housingMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45 });
    for (const bx of [-2.4, 0, 2.4]) {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.38, 0.12), housingMat);
      stand.position.set(bx, 0.69, -10.05);
      scene.add(stand);

      const box = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.86, 0.14), housingMat);
      box.position.set(bx, 1.40, -10.0);
      scene.add(box);

      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(0.76, 0.76),
        new THREE.MeshBasicMaterial({ map: this.targetBoxTex })
      );
      face.position.set(bx, 1.40, -9.925);
      scene.add(face);
    }
  }

  private buildCompetitionRifle(scene: THREE.Scene): void {
    this.rifleGroup.position.set(0, 1.38, 0);

    const matteBlack = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.65, roughness: 0.35 });
    const brushedAlu = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.25 });
    const tealStock = new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.4 });

    // Stock / chassis
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.11, 0.62), tealStock);
    stock.position.set(0, -0.05, -0.18);
    this.rifleGroup.add(stock);

    // Barrel + compressed-air cylinder
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.78, 16), matteBlack);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.002, -0.62);
    this.rifleGroup.add(barrel);

    const airTube = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.56, 16), brushedAlu);
    airTube.rotation.x = Math.PI / 2;
    airTube.position.set(0, -0.035, -0.52);
    this.rifleGroup.add(airTube);

    // Precision diopter sight housing & knurled elevation/windage turrets
    const sightTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.11, 28, 1, true),
      matteBlack
    );
    sightTube.rotation.x = Math.PI / 2;
    sightTube.position.set(0, 0.048, -0.14);
    this.diopterHousing.add(sightTube);

    const topTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.032, 18), matteBlack);
    topTurret.position.set(0, 0.098, -0.14);
    this.diopterHousing.add(topTurret);

    const sideTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.032, 18), matteBlack);
    sideTurret.rotation.z = Math.PI / 2;
    sideTurret.position.set(0.055, 0.048, -0.14);
    this.diopterHousing.add(sideTurret);

    this.rifleGroup.add(this.diopterHousing);

    scene.add(this.rifleGroup);
  }

  public redrawTargetBox(shots: ReadonlyArray<{ xRings: number; yRings: number; wobbleTier: string }>): void {
    const ctx = this.targetBoxCanvas.getContext('2d')!;
    const cx = 256;
    const cy = 256;

    // Warm cream ISSF target card surround
    ctx.fillStyle = '#e7e2d5';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle card edge frame
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, 488, 488);

    const ringRadiusPx = 22; // 1 ring = 22px (10.9 spans ~230px radius)
    // Black bullseye core (rings 4..10)
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadiusPx * 7, 0, Math.PI * 2);
    ctx.fillStyle = '#111827';
    ctx.fill();

    // Concentric scoring rings (1 through 10)
    for (let r = 10; r >= 1; r--) {
      const px = (11 - r) * ringRadiusPx;
      ctx.beginPath();
      ctx.arc(cx, cy, px, 0, Math.PI * 2);
      ctx.strokeStyle = r >= 4 ? 'rgba(248, 250, 252, 0.42)' : 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = r === 10 ? 2.5 : 1.5;
      ctx.stroke();
    }

    // Inner X-ring dot
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    // Plot recorded shot impacts on the physical electronic box
    for (const s of shots) {
      const sx = cx + s.xRings * ringRadiusPx;
      const sy = cy - s.yRings * ringRadiusPx;
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fillStyle =
        s.wobbleTier === 'micro' ? '#22d3ee' : s.wobbleTier === 'moderate' ? '#fbbf24' : '#f43f5e';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    this.targetBoxTex.needsUpdate = true;
  }

  public triggerRecoil(): void {
    this.recoilKick = 1.0;
    this.flashTimer = 0.08;
  }

  public sync(sim: ShootingSimulation, dtSec: number, cameraIndex: number, reducedMotion: boolean): void {
    if (sim.shots.length !== this.lastRecordedShotCount) {
      this.lastRecordedShotCount = sim.shots.length;
      this.redrawTargetBox(sim.shots);
    }

    if (this.recoilKick > 0) {
      this.recoilKick = Math.max(0, this.recoilKick - dtSec * 5.2);
    }
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dtSec);
      this.muzzleFlash.material.opacity = clamp(this.flashTimer / 0.08, 0, 1) * 0.7;
    } else {
      this.muzzleFlash.material.opacity = 0;
    }

    // Apply live wobble angle to the 3D rifle barrel
    const wobbleYaw = sim.phase === 'aiming' ? -sim.reticleX * 0.0065 : 0;
    const wobblePitch = sim.phase === 'aiming' ? sim.reticleY * 0.0065 : 0;
    this.rifleGroup.rotation.set(wobblePitch + this.recoilKick * 0.055, wobbleYaw, 0);
    this.rifleGroup.position.z = this.recoilKick * 0.045;

    const cam = this.host.camera;
    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();
    let targetFov = 34;

    const opticalAiming = sim.phase === 'aiming' && cameraIndex === 0;
    this.diopterHousing.visible = !opticalAiming;

    if (opticalAiming) {
      // Crisp 2x optical magnification centred on the 10m electronic target box
      targetPos.set(0, 1.43, 0.16);
      targetLook.set(0, 1.40, -10.0);
      targetFov = 12.5;
    } else if (cameraIndex === 1 || sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
      // Over-the-shoulder broadcast range view during Focus question
      targetPos.set(0.58, 1.62, 0.95);
      targetLook.set(-0.08, 1.38, -8.5);
      targetFov = 44;
    } else {
      targetPos.set(0.28, 1.50, 0.55);
      targetLook.set(0, 1.40, -10.0);
      targetFov = 34;
    }

    const alpha = reducedMotion ? 1 : 1 - Math.exp(-9.0 * dtSec);
    cam.fov += (targetFov - cam.fov) * alpha;
    cam.updateProjectionMatrix();
    this.camPos.lerp(targetPos, alpha);
    this.camLook.lerp(targetLook, alpha);
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);

    this.host.render();
  }

  public dispose(): void {
    this.targetBoxTex.dispose();
  }
}
