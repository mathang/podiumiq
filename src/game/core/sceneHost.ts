import * as THREE from 'three';
import type { GraphicsQuality } from '../../shared/storage/progressStore';

export class SceneHost {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public camera: THREE.PerspectiveCamera;
  private resizeHandler: () => void;
  private quality: GraphicsQuality;

  constructor(private readonly container: HTMLElement, quality: GraphicsQuality) {
    this.quality = quality;
    const width = Math.max(320, container.clientWidth || window.innerWidth);
    const height = Math.max(200, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: quality === 'high',
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.applyQuality(quality);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.className = 'podium-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'PodiumIQ 3D Arena');

    this.container.replaceChildren(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 420);

    this.resizeHandler = () => this.resize();
    window.addEventListener('resize', this.resizeHandler);
  }

  public applyQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const dpr = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = quality === 'high';
    if (quality === 'high') {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public resize(): void {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(200, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  public clearScene(): void {
    const toRemove = [...this.scene.children];
    for (const child of toRemove) {
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && typeof m.dispose === 'function') {
              m.dispose();
            }
          }
        }
      });
      this.scene.remove(child);
    }
    this.scene.fog = null;
    this.scene.background = new THREE.Color('#09111f');
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.resizeHandler);
    this.clearScene();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
