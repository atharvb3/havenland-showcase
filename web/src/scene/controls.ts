import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SparkControls } from "@sparkjsdev/spark";

export type ControlMode = "orbit" | "fly";

/**
 * Two ways to move the camera: orbit around a target (default) or fly freely
 * (WASD + drag, Spark's FPS controls). Only one is active at a time.
 */
export class CameraRig {
  readonly orbit: OrbitControls;
  private readonly fly: SparkControls;
  private _mode: ControlMode = "orbit";

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
  ) {
    this.orbit = new OrbitControls(camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.fly = new SparkControls({ canvas });
    this.setFlyEnabled(false);
  }

  get mode(): ControlMode {
    return this._mode;
  }

  setMode(mode: ControlMode) {
    if (mode === this._mode) return;
    if (mode === "fly") {
      this.orbit.enabled = false;
      this.setFlyEnabled(true);
    } else {
      // Re-aim the orbit target straight ahead, as far away as it was before flying.
      const distance = Math.max(this.camera.position.distanceTo(this.orbit.target), 0.5);
      const forward = new THREE.Vector3();
      this.camera.getWorldDirection(forward);
      this.orbit.target.copy(this.camera.position).addScaledVector(forward, distance);
      this.setFlyEnabled(false);
      this.orbit.enabled = true;
    }
    this._mode = mode;
  }

  /** Fly speed in scene units per second; scaled to the loaded scene. */
  setFlySpeed(speed: number) {
    this.fly.fpsMovement.moveSpeed = speed;
  }

  /** Temporarily stop camera input (while dragging a block, or walking inside a building). */
  setInputEnabled(enabled: boolean) {
    if (this._mode === "orbit") this.orbit.enabled = enabled;
    else this.setFlyEnabled(enabled);
  }

  lookAt(position: THREE.Vector3, target: THREE.Vector3) {
    this.camera.position.copy(position);
    this.orbit.target.copy(target);
    this.camera.lookAt(target);
    this.orbit.update();
  }

  update() {
    if (this._mode === "orbit") this.orbit.update();
    else this.fly.update(this.camera);
  }

  dispose() {
    this.orbit.dispose();
    this.setFlyEnabled(false);
  }

  private setFlyEnabled(enabled: boolean) {
    this.fly.fpsMovement.enable = enabled;
    this.fly.pointerControls.enable = enabled;
  }
}
