import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { atSolarHour, sunDirection } from "./sun";

const INDOOR_EXPOSURE = 1.3;

/**
 * Realistic outdoor light: a physical sky with the sun where it really is for the site and
 * time, a shadow-casting sun that follows the camera's focus, and sky-derived ambient light
 * and reflections (PMREM) so materials look right.
 */
export class Daylight {
  readonly sun = new THREE.DirectionalLight("#fff4e2", 3);
  private readonly sky = new Sky();
  private readonly fill = new THREE.HemisphereLight("#cfe0ee", "#6b5d48", 0.35);
  private indoor = false;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly skyScene = new THREE.Scene();
  private env: THREE.WebGLRenderTarget | null = null;
  private dir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
  /** The sun direction the sky's environment map was last built for. */
  private envDir: THREE.Vector3 | null = null;
  /** How bright the day is, 0.25 (dusk and night) to 1 (sun well up); land photos dim by it. */
  level = 1;
  /** Half-size of the shadow-casting box around the camera focus, in metres. */
  private shadowReach = 90;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
  ) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.55;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap; // (PCFSoft was removed in three r18x)

    this.sky.scale.setScalar(450_000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4;
    u.rayleigh.value = 1.2;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 3; // soften shadow edges
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 2000;
    this.setShadowReach(this.shadowReach);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.add(this.sun, this.sun.target, this.fill);
    scene.background = null;
  }

  /** Sun for the site at a local solar hour today (or on the given day). */
  setTime(lat: number, lon: number, solarHour: number, day = new Date()) {
    this.dir = sunDirection(lat, lon, atSolarHour(day, lon, solarHour));
    const up = Math.max(this.dir.y, 0);
    // Warmer, dimmer light near the horizon; nothing after sunset but a little sky glow.
    this.sun.intensity = 3.2 * Math.min(1, up * 3.5);
    this.sun.color.setHSL(0.09, 0.55 + 0.35 * (1 - up), 0.6 + 0.3 * up);
    this.fill.intensity = (0.15 + 0.35 * Math.min(1, up * 4)) * (this.indoor ? 0.25 : 1);
    this.sky.material.uniforms.sunPosition.value.copy(this.dir).multiplyScalar(450_000);
    this.renderer.toneMappingExposure =
      (0.35 + 0.25 * Math.min(1, up * 4)) * (this.indoor ? INDOOR_EXPOSURE : 1);
    this.level = 0.25 + 0.75 * Math.min(1, up * 3);

    // The sky lights and reflects the scene, so rebuild the environment map from it. (The sky
    // mesh moves into its own scene for that, then back into the main scene to be seen.) It's
    // the slow part, so a sun that moved less than ~1° (a playing sun study) keeps the old one.
    if (this.envDir && this.envDir.dot(this.dir) > 0.99985) return;
    this.envDir = this.dir.clone();
    this.env?.dispose();
    // Without the sun's disc: the sun already lights the scene directly (and casts shadows);
    // left in, its glare in the environment map lit everything a second time, washing out
    // walls, roofs and leaves.
    const disc = this.sky.material.uniforms.showSunDisc;
    disc.value = 0;
    this.skyScene.add(this.sky);
    this.env = this.pmrem.fromScene(this.skyScene, 0.02);
    disc.value = 1;
    this.scene.environment = this.env.texture;
    this.scene.add(this.sky);
  }

  /** Inside a building the open-sky fill light mostly goes (walls block it). */
  setIndoor(on: boolean) {
    if (on === this.indoor) return;
    this.indoor = on;
    this.fill.intensity *= on ? 0.25 : 4;
    // Eyes adapt indoors: a little more exposure, so lamp-lit rooms read as they would.
    this.renderer.toneMappingExposure *= on ? INDOOR_EXPOSURE : 1 / INDOOR_EXPOSURE;
  }

  setShadowReach(metres: number) {
    this.shadowReach = metres;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -metres;
    cam.right = cam.top = metres;
    cam.updateProjectionMatrix();
  }

  /** Keep the sharp shadow area around what the camera is looking at. */
  follow(focus: THREE.Vector3) {
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.dir, 600);
  }

  dispose() {
    this.scene.remove(this.sun, this.sun.target, this.fill, this.sky);
    this.scene.environment = null;
    this.scene.background = null;
    this.env?.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.sun.dispose();
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
  }
}
