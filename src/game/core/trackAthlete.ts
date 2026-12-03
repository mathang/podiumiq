import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { AthleteModelId } from '../../shared/storage/progressStore';
import { clamp } from '../../shared/rules/timing';

export type AthletePoseMode =
  | 'blocks-ready'
  | 'blocks-set'
  | 'sprint'
  | 'hurdle-snap'
  | 'hurdle-clear'
  | 'hurdle-crash'
  | 'finished';

export interface AthleteAppearanceOptions {
  modelId: AthleteModelId;
  nickname: string;
  primaryHex: string;
  accentHex: string;
  hairHex: string;
  bibNumber: number;
  ghost?: boolean;
}

const gltfCache = new Map<string, Promise<GLTF>>();
const texCache = new Map<string, Promise<THREE.Texture | null>>();

function loadGltf(url: string): Promise<GLTF> {
  let pending = gltfCache.get(url);
  if (!pending) {
    pending = new GLTFLoader().loadAsync(url).catch((err) => {
      gltfCache.delete(url);
      throw err;
    });
    gltfCache.set(url, pending);
  }
  return pending;
}

function loadTex(url: string, srgb = true): Promise<THREE.Texture | null> {
  let pending = texCache.get(url);
  if (!pending) {
    pending = new THREE.TextureLoader()
      .loadAsync(url)
      .then((t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.flipY = false;
        t.anisotropy = 4;
        return t;
      })
      .catch(() => null);
    texCache.set(url, pending);
  }
  return pending;
}

function buildFallbackRunner(primaryHex: string, accentHex: string, ghost: boolean): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: ghost ? '#38bdf8' : primaryHex,
    roughness: 0.45,
    transparent: ghost,
    opacity: ghost ? 0.36 : 1,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: ghost ? '#67e8f9' : accentHex,
    roughness: 0.4,
    transparent: ghost,
    opacity: ghost ? 0.4 : 1,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 6, 12), bodyMat);
  torso.position.y = 1.08;
  torso.castShadow = !ghost;
  g.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 14), trimMat);
  head.position.y = 1.56;
  head.castShadow = !ghost;
  g.add(head);

  const legGeo = new THREE.CapsuleGeometry(0.065, 0.48, 4, 8);
  const legL = new THREE.Mesh(legGeo, trimMat);
  legL.position.set(-0.1, 0.48, 0);
  legL.name = 'fallback_leg_l';
  g.add(legL);

  const legR = new THREE.Mesh(legGeo, trimMat);
  legR.position.set(0.1, 0.48, 0);
  legR.name = 'fallback_leg_r';
  g.add(legR);

  return g;
}

export class TrackAthlete3D {
  public readonly root = new THREE.Group();
  public readonly ready: Promise<void>;

  private fallback: THREE.Group;
  private modelRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private sprintAction: THREE.AnimationAction | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private bones = new Map<string, { bone: THREE.Bone; baseQuat: THREE.Quaternion }>();
  private jerseyCanvas = document.createElement('canvas');
  private jerseyTexture: THREE.CanvasTexture;
  private shadowDisc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private ownedMaterials: THREE.Material[] = [];
  private disposed = false;
  private sprintTime = 0;

  constructor(private readonly opts: AthleteAppearanceOptions) {
    this.jerseyCanvas.width = 512;
    this.jerseyCanvas.height = 512;
    this.jerseyTexture = new THREE.CanvasTexture(this.jerseyCanvas);
    this.jerseyTexture.colorSpace = THREE.SRGBColorSpace;
    this.jerseyTexture.flipY = false;
    this.paintJerseyTexture();

    this.shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 24),
      new THREE.MeshBasicMaterial({
        color: 0x09111f,
        transparent: true,
        opacity: opts.ghost ? 0.14 : 0.42,
        depthWrite: false,
      })
    );
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.y = 0.012;
    this.root.add(this.shadowDisc);

    this.fallback = buildFallbackRunner(opts.primaryHex, opts.accentHex, Boolean(opts.ghost));
    this.root.add(this.fallback);

    const isSky = opts.modelId === 'sky';
    const glbUrl = isSky ? '/assets/player/athlete-sky.glb' : '/assets/player/streetball-player.glb';
    const skinKey = isSky ? 'sky' : 'river';

    this.ready = Promise.all([
      loadGltf(glbUrl),
      loadTex(`/assets/player/${skinKey}-skin.webp`, true),
      loadTex(`/assets/player/${skinKey}-relief.webp`, false),
      loadTex('/assets/player/iris.webp', true),
    ])
      .then(([gltf, skinTex, reliefTex, irisTex]) => {
        if (this.disposed) return;
        const avatar = clone(gltf.scene);
        avatar.scale.setScalar(1.02);

        const kitDark = new THREE.Color(opts.primaryHex).multiplyScalar(0.32);
        const accent = new THREE.Color(opts.accentHex);

        avatar.traverse((obj) => {
          if (obj instanceof THREE.Bone) {
            this.bones.set(obj.name, { bone: obj, baseQuat: obj.quaternion.clone() });
            return;
          }
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = !opts.ghost;
          obj.receiveShadow = !opts.ghost;
          obj.frustumCulled = false;

          const src = obj.material as THREE.MeshStandardMaterial;
          const m = src.clone();
          this.ownedMaterials.push(m);
          obj.material = m;

          if (opts.ghost) {
            m.color.set('#38bdf8');
            m.emissive.set('#0284c7');
            m.emissiveIntensity = 0.45;
            m.transparent = true;
            m.opacity = 0.34;
            m.roughness = 0.25;
            return;
          }

          switch (m.name) {
            case 'Skin': {
              const skinHex = isSky ? '#c4835e' : '#d69c76';
              m.color.set(skinHex);
              if (skinTex) {
                m.map = skinTex;
                m.color.multiplyScalar(1.22);
              }
              if (reliefTex) {
                m.normalMap = reliefTex;
                m.normalScale.set(0.58, 0.58);
              }
              m.roughness = 0.64;
              break;
            }
            case 'Eyes':
              if (irisTex) m.map = irisTex;
              m.color.setHex(0xffffff);
              m.roughness = 0.28;
              break;
            case 'Hair':
            case 'Brow':
              m.color.set(opts.hairHex);
              break;
            case 'KitNavy':
              m.color.copy(kitDark);
              break;
            case 'TeamAccent':
              m.color.copy(accent);
              break;
            case 'Jersey':
              m.color.setHex(0xffffff);
              m.map = this.jerseyTexture;
              m.needsUpdate = true;
              break;
          }
        });

        this.modelRoot = avatar;
        this.root.remove(this.fallback);
        this.root.add(avatar);

        this.mixer = new THREE.AnimationMixer(avatar);
        const sprintClip =
          gltf.animations.find((a) => a.name === 'court_sprint') ??
          gltf.animations.find((a) => a.name === 'court_jog');
        const idleClip = gltf.animations.find((a) => a.name === 'court_idle');

        if (sprintClip) {
          this.sprintAction = this.mixer.clipAction(sprintClip);
          this.sprintAction.play();
          this.sprintAction.paused = true;
        }
        if (idleClip) {
          this.idleAction = this.mixer.clipAction(idleClip);
          this.idleAction.play();
          this.idleAction.paused = true;
        }
      })
      .catch(() => {
        // Fallback humanoid remains cleanly visible if GLB load fails.
      });
  }

  private paintJerseyTexture(): void {
    const ctx = this.jerseyCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = this.opts.primaryHex;
    ctx.fillRect(0, 0, 512, 512);

    // Diagonal racing slash
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 140);
    ctx.lineTo(512, 40);
    ctx.lineTo(512, 110);
    ctx.lineTo(0, 210);
    ctx.fill();

    // Accent trim band
    ctx.fillStyle = this.opts.accentHex;
    ctx.fillRect(0, 446, 512, 24);

    const lum = new THREE.Color(this.opts.primaryHex).getHSL({ h: 0, s: 0, l: 0 }).l;
    const ink = lum > 0.56 ? '#0f172a' : '#f8fafc';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bib = String(this.opts.bibNumber);
    const nick = this.opts.nickname.toUpperCase().slice(0, 10);

    for (const [cx, isBack] of [
      [128, false],
      [384, true],
    ] as const) {
      ctx.fillStyle = ink;
      ctx.font = '800 22px sans-serif';
      ctx.fillText(isBack ? nick : 'PODIUMIQ', cx, 122, 156);

      // White race bib rectangle on front & back
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(cx - 58, 212, 116, 108);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.strokeRect(cx - 58, 212, 116, 108);

      ctx.fillStyle = '#0f172a';
      ctx.font = '900 66px sans-serif';
      ctx.fillText(bib, cx, 266);

      ctx.fillStyle = ink;
      ctx.font = '700 13px sans-serif';
      ctx.fillText('SPX101 · SUNCOAST', cx, 408, 160);
    }

    this.jerseyTexture.needsUpdate = true;
  }

  public updatePose(params: {
    x: number;
    y: number;
    z: number;
    speedMs: number;
    mode: AthletePoseMode;
    flightFraction?: number;
    dipProgress?: number;
    dtSec: number;
  }): void {
    this.root.position.set(params.x, 0, params.z);

    // Shadow shrinks & softens smoothly as athlete rises over hurdles
    const heightNorm = clamp(params.y / 1.35, 0, 1);
    this.shadowDisc.scale.setScalar(1 - heightNorm * 0.34);
    this.shadowDisc.material.opacity = (this.opts.ghost ? 0.14 : 0.42) * (1 - heightNorm * 0.55);

    if (!this.modelRoot || !this.mixer) {
      this.fallback.position.y = params.y;
      const legL = this.fallback.getObjectByName('fallback_leg_l');
      const legR = this.fallback.getObjectByName('fallback_leg_r');
      const phase = this.sprintTime * 11;
      this.sprintTime += params.dtSec * Math.max(0.2, params.speedMs / 8.5);
      if (legL && legR) {
        if (params.mode === 'hurdle-snap' || params.mode === 'hurdle-clear') {
          legL.rotation.x = -1.15;
          legR.rotation.x = 0.65;
        } else {
          legL.rotation.x = Math.sin(phase) * 0.65;
          legR.rotation.x = -Math.sin(phase) * 0.65;
        }
      }
      return;
    }

    this.modelRoot.position.y = params.y;
    const dip = params.dipProgress ?? 0;

    if (params.mode === 'blocks-ready' || params.mode === 'blocks-set') {
      this.resetAdditiveBones();
      if (this.idleAction && this.sprintAction) {
        this.sprintAction.weight = 0;
        this.idleAction.weight = 1;
        this.idleAction.time = 0;
        this.idleAction.paused = false;
        this.sprintAction.paused = false;
      }
      this.mixer.update(0);
      if (this.idleAction && this.sprintAction) {
        this.idleAction.paused = true;
        this.sprintAction.paused = true;
      }
      if (params.mode === 'blocks-ready') {
        this.rotateBone('spine_01', 0.48, 0, 0);
        this.rotateBone('spine_02', 0.25, 0, 0);
        this.rotateBone('thigh_l', -0.75, 0, 0);
        this.rotateBone('calf_l', 1.15, 0, 0);
        this.rotateBone('thigh_r', -0.45, 0, 0);
        this.rotateBone('calf_r', 0.85, 0, 0);
      } else {
        this.rotateBone('spine_01', 0.72, 0, 0);
        this.rotateBone('spine_02', 0.35, 0, 0);
        this.rotateBone('thigh_l', -1.05, 0, 0);
        this.rotateBone('calf_l', 1.35, 0, 0);
        this.rotateBone('thigh_r', -0.68, 0, 0);
        this.rotateBone('calf_r', 0.98, 0, 0);
        this.modelRoot.position.y = -0.14;
      }
      return;
    }

    // Play sprinting clip scaled by live speed
    const cadenceRate = clamp(params.speedMs / 6.2, 0.35, 1.85);
    this.sprintTime += params.dtSec * cadenceRate;

    this.resetAdditiveBones();
    if (this.sprintAction && this.idleAction) {
      this.idleAction.paused = false;
      this.sprintAction.paused = false;
      if (params.mode === 'finished') {
        this.sprintAction.weight = 0.1;
        this.idleAction.weight = 0.9;
      } else {
        this.idleAction.weight = 0;
        this.sprintAction.weight = 1;
        this.sprintAction.time = this.sprintTime % Math.max(0.1, this.sprintAction.getClip().duration);
      }
    }
    this.mixer.update(0);
    if (this.sprintAction && this.idleAction) {
      this.idleAction.paused = true;
      this.sprintAction.paused = true;
    }

    if (params.mode === 'sprint') {
      // Lean forward slightly + crisp dip at finish tape
      this.rotateBone('spine_01', 0.14 + dip * 0.52, 0, 0);
      this.rotateBone('spine_02', dip * 0.35, 0, 0);
      return;
    }

    if (params.mode === 'hurdle-snap' || params.mode === 'hurdle-clear') {
      const u = clamp(params.flightFraction ?? 0.5, 0, 1);
      const peakBell = Math.sin(u * Math.PI);
      const lean = params.mode === 'hurdle-snap' ? 0.54 : 0.32;

      this.rotateBone('spine_01', lean * peakBell, 0, 0);
      this.rotateBone('spine_02', 0.24 * peakBell, 0, 0);
      // Lead leg snaps straight forward
      this.rotateBone('thigh_l', -1.42 * peakBell, 0, 0);
      this.rotateBone('calf_l', (params.mode === 'hurdle-snap' ? 0.18 : 0.58) * peakBell, 0, 0);
      // Trail leg abducts sideways & tucks
      this.rotateBone('thigh_r', -0.45 * peakBell, 0, -0.82 * peakBell);
      this.rotateBone('calf_r', 1.45 * peakBell, 0, 0);
      // Arms drive cleanly for balance
      this.rotateBone('upperarm_r', -0.85 * peakBell, 0, 0);
      this.rotateBone('upperarm_l', 0.55 * peakBell, 0, 0);
      return;
    }

    if (params.mode === 'hurdle-crash') {
      const u = clamp(params.flightFraction ?? 0.5, 0, 1);
      const stumble = Math.sin(u * Math.PI);
      this.rotateBone('spine_01', 0.65 * stumble, 0.18 * Math.sin(u * Math.PI * 2), 0);
      this.rotateBone('upperarm_l', -0.95 * stumble, 0, -0.55 * stumble);
      this.rotateBone('upperarm_r', -0.80 * stumble, 0, 0.55 * stumble);
      this.rotateBone('thigh_r', -0.55 * stumble, 0, 0);
      this.rotateBone('calf_r', 0.95 * stumble, 0, 0);
    }
  }

  private resetAdditiveBones(): void {
    for (const entry of this.bones.values()) {
      entry.bone.quaternion.copy(entry.baseQuat);
    }
  }

  private rotateBone(name: string, rx: number, ry: number, rz: number): void {
    const entry = this.bones.get(name);
    if (!entry) return;
    const euler = new THREE.Euler(rx, ry, rz, 'XYZ');
    const q = new THREE.Quaternion().setFromEuler(euler);
    entry.bone.quaternion.multiply(q);
  }

  public dispose(): void {
    this.disposed = true;
    this.jerseyTexture.dispose();
    for (const m of this.ownedMaterials) {
      m.dispose();
    }
  }
}
