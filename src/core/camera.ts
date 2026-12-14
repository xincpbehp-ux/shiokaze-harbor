/**
 * CameraRig — cinematic preset shots + free orbit exploration.
 *
 * Presets are smooth-fly destinations; after arrival OrbitControls takes over so
 * the visitor can drag to look around the harbor and scroll to zoom. Any pointer
 * interaction cancels an in-flight transition.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp, easeInOutCubic } from './utils';

export type CamKey = 'overview' | 'pier' | 'boat' | 'lighthouse' | 'cat' | 'town' | 'sea';

export interface CamPreset {
  key: CamKey;
  label: string;
  labelEn: string;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export const CAM_ORDER: CamKey[] = ['overview', 'pier', 'boat', 'lighthouse', 'cat', 'town', 'sea'];

export const CAM_PRESETS: Record<CamKey, CamPreset> = {
  // The postcard: panorama from the sea side, lighthouse left, pier center, boats & town behind.
  overview: {
    key: 'overview',
    label: '全景',
    labelEn: 'Harbor Panorama',
    pos: [21.6, 12.2, 43.5],
    target: [-7.4, 4.6, -8.2],
    fov: 37,
  },
  // Standing on the T-head looking back down the pier toward the town and the hero boat.
  pier: {
    key: 'pier',
    label: '桟橋',
    labelEn: 'The Pier',
    pos: [-5.0, 2.42, 27.4],
    target: [-4.6, 2.85, 7.2],
    fov: 44,
  },
  // Hero trawler moored alongside the pier, lighthouse in the distance.
  boat: {
    key: 'boat',
    label: '漁船',
    labelEn: 'Fishing Boat',
    pos: [12.2, 2.9, 20.2],
    target: [2.2, 1.95, 9.8],
    fov: 40,
  },
  // Lighthouse on the rocky headland, framed from the harbor basin.
  lighthouse: {
    key: 'lighthouse',
    label: '灯台',
    labelEn: 'Lighthouse',
    pos: [-21.0, 8.6, 22.5],
    target: [-36.6, 8.8, -2.6],
    fov: 36,
  },
  // Close-up on the calico kitten at the edge of the pier.
  cat: {
    key: 'cat',
    label: '小猫',
    labelEn: 'Harbor Kitten',
    pos: [-3.15, 2.16, 15.2],
    target: [-2.05, 1.9, 12.26],
    fov: 36,
  },
  // Down the promenade toward the fish market and the shopfronts.
  town: {
    key: 'town',
    label: '小镇',
    labelEn: 'Port Town',
    pos: [8.6, 3.1, 9.6],
    target: [1.2, 3.3, -11.4],
    fov: 43,
  },
  // From the T-head looking out to sea: sunset, moon path, islands and the lighthouse beam.
  sea: {
    key: 'sea',
    label: '海面',
    labelEn: 'Open Sea',
    pos: [-23.0, 4.2, 33.5],
    target: [-46.0, 5.0, 36.0],
    fov: 40,
  },
};

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  active: CamKey = 'overview';
  /** Called when the visitor grabs the camera themselves. */
  onUserTakeover: (() => void) | null = null;

  private baseFov = CAM_PRESETS.overview.fov;
  private flight: {
    t: number;
    dur: number;
    fromPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toPos: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null = null;

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.75;
    this.controls.panSpeed = 0.65;
    this.controls.screenSpacePanning = false;
    this.controls.enablePan = true;
    this.controls.minDistance = 3.4;
    this.controls.maxDistance = 105;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.target.set(...CAM_PRESETS.overview.target);
    this.camera.position.set(...CAM_PRESETS.overview.pos);
    this.baseFov = CAM_PRESETS.overview.fov;
    this.camera.fov = this.aspectFov(this.baseFov);
    this.camera.updateProjectionMatrix();
    this.controls.update();

    dom.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    this.controls.addEventListener('start', this.onControlStart);
  }

  private onPointerDown = (ev: PointerEvent): void => {
    // Ignore secondary buttons used for panning? Any drag is a takeover.
    if (ev.button === 2) return;
    this.cancelFlight();
    this.onUserTakeover?.();
  };

  private onWheel = (): void => {
    this.cancelFlight();
    this.onUserTakeover?.();
  };

  private onControlStart = (): void => {
    // Fired on touch as well.
    this.cancelFlight();
    this.onUserTakeover?.();
  };

  /** Wider vertical FOV in portrait orientation so the harbor still fits on phones. */
  private aspectFov(base: number): number {
    const a = this.camera.aspect;
    return base * (a < 0.9 ? 1 + (0.9 - a) * 1.35 : 1);
  }

  private cancelFlight(): void {
    this.flight = null;
  }

  /** Fly (or jump) to a preset camera. */
  flyTo(key: CamKey, instant = false): void {
    const p = CAM_PRESETS[key];
    this.active = key;
    this.baseFov = p.fov;
    const toPos = new THREE.Vector3(...p.pos);
    const toTarget = new THREE.Vector3(...p.target);
    if (instant) {
      this.flight = null;
      this.camera.position.copy(toPos);
      this.camera.fov = this.aspectFov(p.fov);
      this.camera.updateProjectionMatrix();
      this.controls.target.copy(toTarget);
      this.controls.update();
      return;
    }
    const dist = this.camera.position.distanceTo(toPos) + this.controls.target.distanceTo(toTarget);
    const dur = clamp(0.9 + dist * 0.028, 1.0, 2.4);
    this.flight = {
      t: 0,
      dur,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos,
      toTarget,
      fromFov: this.camera.fov,
      toFov: this.aspectFov(p.fov),
    };
    this.controls.enabled = false;
  }

  /** Debug / screenshot helper: set an arbitrary shot immediately. */
  setView(pos: [number, number, number], target: [number, number, number], fov?: number): void {
    this.flight = null;
    this.controls.enabled = true;
    this.camera.position.set(...pos);
    this.controls.target.set(...target);
    if (fov !== undefined) {
      this.baseFov = fov;
      this.camera.fov = this.aspectFov(fov);
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
  }

  update(dt: number): void {
    if (this.flight) {
      const f = this.flight;
      f.t += dt;
      const k = easeInOutCubic(clamp(f.t / f.dur));
      this.camera.position.lerpVectors(f.fromPos, f.toPos, k);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
      const fov = f.fromFov + (f.toFov - f.fromFov) * k;
      if (Math.abs(fov - this.camera.fov) > 0.001) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.lookAt(this.controls.target);
      if (f.t >= f.dur) {
        this.flight = null;
        this.controls.enabled = true;
        this.camera.fov = this.aspectFov(this.baseFov);
        this.camera.updateProjectionMatrix();
        this.controls.update();
      }
      return;
    }
    const wantFov = this.aspectFov(this.baseFov);
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov = wantFov;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
  }

  dispose(): void {
    this.controls.dispose();
  }
}
