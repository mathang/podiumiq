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
  | 'finished'
  | 'fencing-guard'
  | 'fencing-lunge'
  | 'fencing-parry'
  | 'javelin-windup'
  | 'javelin-throw'
  | 'climbing-reach'
  | 'diving-poise'
  | 'diving-tuck'
  | 'diving-rip'
  | 'weightlift-setup'
  | 'weightlift-clean'
  | 'weightlift-overhead'
  | 'swimming-crawl'
  | 'cycling-aero'
  | 'kayak-paddle';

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
  private pendingAttachments: Array<{
    boneName: string;
    object: THREE.Object3D;
    localPos?: THREE.Vector3;
    localRot?: THREE.Euler;
  }> = [];

  public attachToBone(
    boneName: string,
    object: THREE.Object3D,
    localPos?: THREE.Vector3,
    localRot?: THREE.Euler
  ): void {
    const entry = this.bones.get(boneName);
    if (entry) {
      if (localPos) object.position.copy(localPos);
      if (localRot) object.rotation.copy(localRot);
      entry.bone.add(object);
      return;
    }
    // Keep visible on root/fallback until GLB bones resolve, then reparent onto exact bone
    this.pendingAttachments.push({ boneName, object, localPos, localRot });
    this.fallback.add(object);
    if (boneName === 'Head') object.position.set(0, 1.56, 0.04);
    else if (boneName === 'hand_r') object.position.set(0.32, 1.05, 0.35);
    else object.position.set(0, 1.1, 0.25);
  }

  public setShadowVisible(visible: boolean): void {
    this.shadowDisc.visible = visible;
  }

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

        for (const att of this.pendingAttachments) {
          const target = this.bones.get(att.boneName)?.bone;
          if (target) {
            att.object.position.copy(att.localPos ?? new THREE.Vector3(0, 0, 0));
            if (att.localRot) att.object.rotation.copy(att.localRot);
            target.add(att.object);
          } else {
            this.root.add(att.object);
          }
        }
        this.pendingAttachments.length = 0;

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
    armPhase?: number;
    rotationY?: number;
    dtSec: number;
  }): void {
    this.root.position.set(params.x, 0, params.z);
    if (params.rotationY !== undefined) {
      this.root.rotation.y = params.rotationY;
    }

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
      return;
    }

    const ap = params.armPhase ?? 0;

    if (params.mode === 'fencing-guard' || params.mode === 'fencing-lunge' || params.mode === 'fencing-parry') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      const lungeAmt = params.mode === 'fencing-lunge' ? 1.0 : 0.0;
      const isLow = params.mode === 'fencing-parry' && (params.flightFraction ?? 0) < 0.5;
      // En-garde bend & fencing lunge geometry in character-root frame (+Z forward, -X right arm, +X left arm)
      this.rotateBoneChar('spine_01', 0.14 + lungeAmt * 0.24, -0.25, 0);
      this.rotateBoneChar('thigh_r', -0.52 - lungeAmt * 0.58, 0, 0.12);
      this.rotateBoneChar('calf_r', 0.64 - lungeAmt * 0.16, 0, 0);
      this.rotateBoneChar('thigh_l', 0.34 + lungeAmt * 0.45, 0, -0.14);
      this.rotateBoneChar('calf_l', 0.38 - lungeAmt * 0.2, 0, 0);
      // Right weapon arm aimed forward (+Z): rotate -X arm around +Y by +1.25 rad
      this.rotateBoneChar('upperarm_r', 0, 1.32, isLow ? 0.36 : -0.12);
      this.rotateBoneChar('lowerarm_r', lungeAmt > 0.5 ? 0 : -0.45, 0, 0);
      // Left rear balance arm curled gracefully behind
      this.rotateBoneChar('upperarm_l', 0, -0.55, -0.35);
      this.rotateBoneChar('lowerarm_l', -1.25, 0, 0);
      return;
    }

    if (params.mode === 'javelin-windup' || params.mode === 'javelin-throw') {
      const u = clamp(params.flightFraction ?? 0.5, 0, 1);
      if (params.mode === 'javelin-windup') {
        this.rotateBoneChar('spine_01', -0.12, -0.35, 0);
        // Throwing right arm drawn back over shoulder, left lead arm pointing toward target (+Z)
        this.rotateBoneChar('upperarm_r', 0, -0.85, -0.55);
        this.rotateBoneChar('lowerarm_r', -0.3, 0, 0);
        this.rotateBoneChar('upperarm_l', 0, -1.2, -0.2);
      } else {
        const follow = Math.sin(u * Math.PI * 0.7);
        this.rotateBoneChar('spine_01', 0.38 * follow, 0.3 * follow, 0);
        this.rotateBoneChar('upperarm_r', 0, 1.45 * follow, -0.85 * follow);
        this.rotateBoneChar('upperarm_l', 0, 0.4 * follow, -0.95);
      }
      return;
    }

    if (params.mode === 'climbing-reach') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      const reachWave = Math.sin(ap * Math.PI * 2);
      const biasX = clamp(params.dipProgress ?? 0, -1, 1);
      this.rotateBoneChar('spine_01', -0.08, biasX * 0.22, biasX * 0.14);
      // Arms raised overhead reaching up (+Y / +Z)
      this.rotateBoneChar('upperarm_l', -0.25, -0.75, 1.1 + reachWave * 0.28);
      this.rotateBoneChar('lowerarm_l', -0.55 + reachWave * 0.3, 0, 0);
      this.rotateBoneChar('upperarm_r', -0.25, 0.75, -1.1 - reachWave * 0.28);
      this.rotateBoneChar('lowerarm_r', -0.55 - reachWave * 0.3, 0, 0);
      this.rotateBoneChar('thigh_l', -0.75 + reachWave * 0.32, 0, 0.18);
      this.rotateBoneChar('calf_l', 1.15 - reachWave * 0.3, 0, 0);
      this.rotateBoneChar('thigh_r', -0.75 - reachWave * 0.32, 0, -0.18);
      this.rotateBoneChar('calf_r', 1.15 + reachWave * 0.3, 0, 0);
      return;
    }

    if (params.mode === 'diving-poise' || params.mode === 'diving-tuck' || params.mode === 'diving-rip') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      if (params.mode === 'diving-poise') {
        this.rotateBoneChar('upperarm_l', -2.95, 0, 0.14);
        this.rotateBoneChar('upperarm_r', -2.95, 0, -0.14);
      } else if (params.mode === 'diving-tuck') {
        this.rotateBoneChar('spine_01', 0.62, 0, 0);
        this.rotateBoneChar('spine_02', 0.42, 0, 0);
        this.rotateBoneChar('thigh_l', -1.62, 0, 0);
        this.rotateBoneChar('calf_l', 2.02, 0, 0);
        this.rotateBoneChar('thigh_r', -1.62, 0, 0);
        this.rotateBoneChar('calf_r', 2.02, 0, 0);
        this.rotateBoneChar('upperarm_l', -1.35, 0, 0.14);
        this.rotateBoneChar('lowerarm_l', -0.55, 0, 0);
        this.rotateBoneChar('upperarm_r', -1.35, 0, -0.14);
        this.rotateBoneChar('lowerarm_r', -0.55, 0, 0);
      } else {
        // Streamlined Rip entry: arms locked overhead along +Y!
        this.rotateBoneChar('upperarm_l', -2.95, 0, 0.1);
        this.rotateBoneChar('upperarm_r', -2.95, 0, -0.1);
      }
      return;
    }

    if (params.mode === 'weightlift-setup' || params.mode === 'weightlift-clean' || params.mode === 'weightlift-overhead') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      if (params.mode === 'weightlift-setup') {
        this.rotateBoneChar('spine_01', 0.46, 0, 0);
        this.rotateBoneChar('thigh_l', -0.78, 0, 0.14);
        this.rotateBoneChar('calf_l', 0.95, 0, 0);
        this.rotateBoneChar('thigh_r', -0.78, 0, -0.14);
        this.rotateBoneChar('calf_r', 0.95, 0, 0);
        this.rotateBoneChar('upperarm_l', -0.52, 0, 0.14);
        this.rotateBoneChar('upperarm_r', -0.52, 0, -0.14);
      } else if (params.mode === 'weightlift-clean') {
        this.rotateBoneChar('spine_01', 0.1, 0, 0);
        this.rotateBoneChar('thigh_l', -0.35, 0, 0.1);
        this.rotateBoneChar('calf_l', 0.45, 0, 0);
        this.rotateBoneChar('thigh_r', -0.35, 0, -0.1);
        this.rotateBoneChar('calf_r', 0.45, 0, 0);
        this.rotateBoneChar('upperarm_l', -0.98, 0, 0.22);
        this.rotateBoneChar('lowerarm_l', -1.35, 0, 0);
        this.rotateBoneChar('upperarm_r', -0.98, 0, -0.22);
        this.rotateBoneChar('lowerarm_r', -1.35, 0, 0);
      } else {
        const tilt = clamp(params.dipProgress ?? 0, -0.4, 0.4);
        this.rotateBoneChar('spine_01', 0.08, 0, tilt);
        this.rotateBoneChar('thigh_l', -0.68, 0, 0);
        this.rotateBoneChar('calf_l', 0.85, 0, 0);
        this.rotateBoneChar('thigh_r', 0.52, 0, 0);
        this.rotateBoneChar('calf_r', 0.45, 0, 0);
        // Overhead lock holding barbell cleanly up (+Y)
        this.rotateBoneChar('upperarm_l', -2.95, 0, 0.14 + tilt * 0.4);
        this.rotateBoneChar('upperarm_r', -2.95, 0, -0.14 + tilt * 0.4);
      }
      return;
    }

    if (params.mode === 'swimming-crawl') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      const angle = ap * Math.PI * 2;
      this.rotateBoneChar('pelvis', 1.5, 0, Math.sin(angle) * 0.22);
      this.rotateBoneChar('upperarm_l', angle - Math.PI, 0, -0.18);
      this.rotateBoneChar('upperarm_r', angle, 0, 0.18);
      this.rotateBoneChar('thigh_l', Math.sin(angle * 3) * 0.25, 0, 0);
      this.rotateBoneChar('thigh_r', -Math.sin(angle * 3) * 0.25, 0, 0);
      return;
    }

    if (params.mode === 'cycling-aero') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      const crank = ap * Math.PI * 2;
      this.rotateBoneChar('spine_01', 0.62, 0, 0);
      this.rotateBoneChar('spine_02', 0.20, 0, 0);
      this.rotateBoneChar('Head', -0.48, 0, 0);
      // Negative rx rotates hanging -Y arms forward (+Z) onto bullhorn handlebars
      this.rotateBoneChar('upperarm_l', -1.26, 0.14, -0.14);
      this.rotateBoneChar('lowerarm_l', -0.25, 0, 0);
      this.rotateBoneChar('upperarm_r', -1.26, -0.14, 0.14);
      this.rotateBoneChar('lowerarm_r', -0.25, 0, 0);
      this.rotateBoneChar('thigh_l', -1.16 + Math.sin(crank) * 0.34, 0, -0.06);
      this.rotateBoneChar('calf_l', 1.24 - Math.cos(crank) * 0.34, 0, 0);
      this.rotateBoneChar('thigh_r', -1.16 - Math.sin(crank) * 0.34, 0, 0.06);
      this.rotateBoneChar('calf_r', 1.24 + Math.cos(crank) * 0.34, 0, 0);
      return;
    }

    if (params.mode === 'kayak-paddle') {
      this.resetAdditiveBones();
      if (this.idleAction) {
        this.idleAction.paused = false;
        this.idleAction.weight = 1;
        this.sprintAction && (this.sprintAction.weight = 0);
        this.mixer.update(0);
        this.idleAction.paused = true;
      }
      const stroke = Math.sin(ap * Math.PI * 2);
      this.rotateBoneChar('spine_01', 0.12, stroke * 0.28, 0);
      this.rotateBoneChar('upperarm_l', -1.05 + stroke * 0.32, 0.15, -0.22);
      this.rotateBoneChar('lowerarm_l', -0.45, 0, 0);
      this.rotateBoneChar('upperarm_r', -1.05 - stroke * 0.32, -0.15, 0.22);
      this.rotateBoneChar('lowerarm_r', -0.45, 0, 0);
    }
  }

  public getBoneWorldPosition(boneName: string, out: THREE.Vector3): boolean {
    if (!this.modelRoot) return false;
    const entry = this.bones.get(boneName);
    if (!entry) return false;
    this.root.updateMatrixWorld(true);
    entry.bone.getWorldPosition(out);
    return true;
  }

  private rotateBoneChar(name: string, rx: number, ry: number, rz: number): void {
    const entry = this.bones.get(name);
    if (!entry || !entry.bone.parent) return;
    this.root.updateMatrixWorld(true);
    const rootWorld = new THREE.Quaternion();
    this.root.getWorldQuaternion(rootWorld);
    const parentWorld = new THREE.Quaternion();
    entry.bone.parent.getWorldQuaternion(parentWorld);
    const toParentFromRoot = parentWorld.clone().invert().multiply(rootWorld);
    const charDelta = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
    const parentDelta = toParentFromRoot.clone().multiply(charDelta).multiply(toParentFromRoot.invert());
    entry.bone.quaternion.premultiply(parentDelta);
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
