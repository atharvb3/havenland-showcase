import * as THREE from "three";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CameraRig, type ControlMode } from "./controls";
import { Daylight } from "./daylight";
import type { WalkMode } from "./walk";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { N8AOPass } from "n8ao";
import type { LandLayer } from "./land";
import { material } from "../building/materials";
import { metricUV } from "../building/mesh";

const withMetricUV = (g: THREE.BufferGeometry) => {
  metricUV(g);
  return g;
};

export type SplatSource = { url: string } | { file: File };
export type LoadProgress = { loaded: number; total: number | null };

/** Percentile summary of splat centers in world space; robust to sky shells and floaters. */
export interface SplatStats {
  /** World-space centers of a sample of up to MAX_SAMPLES splats (x, y, z interleaved). */
  sample: Float32Array;
  median: THREE.Vector3;
  p10: THREE.Vector3;
  p90: THREE.Vector3;
}

const MAX_SAMPLES = 200_000;
const SKY = "#c9d8de";
const NIGHT = "#0f1512";

// Most splat exports (COLMAP/OpenCV convention) are upside down in three.js's Y-up world.
const FLIP = new THREE.Quaternion(1, 0, 0, 0);

/**
 * Owns the three.js renderer, the Spark splat renderer, the camera rig, and the
 * render loop. React components drive it through methods; it never touches React state.
 */
export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.05, 40_000);
  readonly rig: CameraRig;
  readonly spark: SparkRenderer;

  splat: SplatMesh | null = null;
  /** The real land (Phase 6), when this view shows it. */
  land: LandLayer | null = null;
  /** Physical sky + sun + shadows, for the land and sandbox views. */
  daylight: Daylight | null = null;
  fps = 0;
  private flatGround: THREE.Mesh | null = null;
  private readonly basicLights = new THREE.Group();
  private stats: SplatStats | null = null;

  private home = { position: new THREE.Vector3(0, 2, 6), target: new THREE.Vector3() };
  private loadToken = 0;
  private readonly gltf = new GLTFLoader();
  private readonly resizeObserver: ResizeObserver;
  private frameCount = 0;
  private frameWindowStart = performance.now();

  constructor(
    private readonly container: HTMLElement,
    // Splats gain nothing from MSAA and lose speed; buildings and land look much better with it.
    { antialias = false }: { antialias?: boolean } = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias, logarithmicDepthBuffer: antialias });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true; // (land rings cut a hole for the finer land)
    this.renderer.setClearColor("#0f1512");
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";

    this.spark = new SparkRenderer({ renderer: this.renderer });
    this.scene.add(this.spark);

    // Simple lights for blocks over a splat scan (splats carry their own color). The land and
    // sandbox views switch to Daylight instead.
    const sun = new THREE.DirectionalLight("#fff6e0", 2.2);
    sun.position.set(30, 50, 20);
    this.basicLights.add(new THREE.HemisphereLight("#f4f1e6", "#4a4336", 1.6), sun);
    this.scene.add(this.basicLights);

    this.rig = new CameraRig(this.camera, this.renderer.domElement);
    this.rig.lookAt(this.home.position, this.home.target);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Load a splat, replacing the current one. Resolves to null if superseded by a newer load. */
  async loadSplat(
    source: SplatSource,
    { flip = true, onProgress }: { flip?: boolean; onProgress?: (p: LoadProgress) => void } = {},
  ): Promise<SplatMesh | null> {
    const token = ++this.loadToken;
    const progress = (e: ProgressEvent) =>
      onProgress?.({ loaded: e.loaded, total: e.lengthComputable ? e.total : null });

    const mesh =
      "url" in source
        ? new SplatMesh({ url: source.url, onProgress: progress })
        : new SplatMesh({
            fileBytes: await source.file.arrayBuffer(),
            fileName: source.file.name,
          });
    await mesh.initialized;

    if (token !== this.loadToken) {
      mesh.dispose();
      return null;
    }
    this.clearSplat();
    if (flip) mesh.quaternion.copy(FLIP);
    this.splat = mesh;
    this.scene.add(mesh);
    this.frameSplat();
    return mesh;
  }

  /**
   * Ambient occlusion for the realistic views (land and sandbox): the soft shading in corners,
   * under furniture, where walls meet and buildings meet the ground. N8AO (ISC) renders the
   * scene with it, SMAA smooths edges (hardware MSAA doesn't survive the pass), and the output
   * pass applies tone mapping and sRGB. Off for splat scans: splats don't write usable depth.
   *
   * The output pass tone-maps the whole frame, aerial photos included (their "not tone-mapped"
   * flag only works when drawing straight to the screen), which darkens real land by ~15%.
   * So on real land it's on only while walking inside, where rooms gain the most.
   */
  private composer: EffectComposer | null = null;
  private aoWanted: "always" | "indoors" | "never" = "never";

  setAmbientOcclusionMode(mode: "always" | "indoors" | "never") {
    this.aoWanted = mode;
    this.setAmbientOcclusion(mode === "always" || (mode === "indoors" && !!this.walk));
  }

  private setAmbientOcclusion(on: boolean) {
    if (on && !this.composer) {
      const { width, height } = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const composer = new EffectComposer(this.renderer);
      const ao = new N8AOPass(this.scene, this.camera, width, height);
      ao.configuration.aoRadius = 1.2; // metres: rooms and furniture, not whole hillsides
      ao.configuration.distanceFalloff = 1;
      ao.configuration.intensity = 2.5;
      ao.configuration.gammaCorrection = false; // the output pass does it
      ao.setQualityMode("Medium");
      composer.addPass(ao);
      composer.addPass(new SMAAPass());
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.resize();
    } else if (!on && this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
  }

  /** Walking inside a building: it drives the camera instead of orbit/fly. */
  private walk: WalkMode | null = null;
  private outdoor: { env: number; eye: THREE.Vector3; target: THREE.Vector3 } | null = null;

  setWalk(walk: WalkMode | null) {
    this.walk?.dispose();
    this.walk = walk;
    this.rig.setInputEnabled(!walk);
    this.setAmbientOcclusionMode(this.aoWanted);
    // Indoors the sky's ambient light (which ignores walls) mostly goes; daylight comes in
    // through the windows as direct sun, plus the rooms' own ceiling lights.
    if (walk && !this.outdoor) {
      this.outdoor = {
        env: this.scene.environmentIntensity,
        eye: this.camera.position.clone(),
        target: this.rig.orbit.target.clone(),
      };
      this.scene.environmentIntensity = 0.25;
      this.daylight?.setIndoor(true);
    } else if (!walk && this.outdoor) {
      this.scene.environmentIntensity = this.outdoor.env;
      this.daylight?.setIndoor(false);
      this.rig.lookAt(this.outdoor.eye, this.outdoor.target); // back where you were
      this.outdoor = null;
    }
  }

  /** Turn the physical sky, sun, and shadows on (land and sandbox) or off (splat scans). */
  setDaylight(on: boolean) {
    if (on && !this.daylight) {
      this.daylight = new Daylight(this.scene, this.renderer);
      this.basicLights.visible = false;
    } else if (!on && this.daylight) {
      this.daylight.dispose();
      this.daylight = null;
      this.basicLights.visible = true;
      this.renderer.setClearColor(NIGHT);
    }
  }

  /** Show the real land around a site (or nothing). The viewer owns and disposes the layer. */
  setLand(land: LandLayer | null) {
    if (this.land) {
      this.scene.remove(this.land.group);
      this.land.dispose();
    }
    this.land = land;
    if (!land) return;
    this.scene.add(land.group);
    // Aerial haze: clear over the parcel, thickening toward the far ring's horizon (~25 km).
    this.scene.fog = new THREE.Fog("#c4d2de", 2500, 38_000);
    this.frameLand();
    this.rig.setFlySpeed(25);
  }

  /**
   * A raised three-quarter view of the site point that stays above the terrain in between
   * (hilly parcels can rise hundreds of metres within the view).
   */
  frameLand() {
    const land = this.land;
    if (!land) return;
    const ground = (x: number, z: number) => land.heightAt(x, z) ?? 0;
    const target = new THREE.Vector3(0, ground(0, 0), 0);
    const dist = 240;
    // Look from whichever of 8 directions has the least terrain in the way.
    let best = { dir: new THREE.Vector3(0.55, 0, 0.83), clearance: Infinity };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.6;
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      let clearance = target.y;
      for (let t = 0.1; t <= 1.001; t += 0.1) {
        clearance = Math.max(clearance, ground(dir.x * dist * t, dir.z * dist * t));
      }
      if (clearance < best.clearance) best = { dir, clearance };
    }
    const eye = best.dir.clone().multiplyScalar(dist);
    eye.y = Math.max(target.y + 120, best.clearance + 70);
    this.home.target.copy(target);
    this.home.position.copy(eye);
    this.resetCamera();
  }

  /** Sandbox's sample plot: a plain ground plane at y = 0 in metres, under a daytime sky. */
  setFlatGround(on: boolean) {
    if (on && !this.flatGround) {
      const ground = new THREE.Mesh(
        withMetricUV(new THREE.CircleGeometry(400, 64).rotateX(-Math.PI / 2)),
        material("gravel"),
      );
      ground.position.y = -0.01; // just under the blocks' grid
      ground.receiveShadow = true;
      this.flatGround = ground;
      this.scene.add(ground);
      this.scene.fog = new THREE.Fog(SKY, 250, 1100);
      this.renderer.setClearColor(SKY);
      this.home.position.set(28, 20, 28);
      this.home.target.set(0, 0, 0);
      this.rig.setFlySpeed(8);
      this.resetCamera();
    } else if (!on && this.flatGround) {
      this.scene.remove(this.flatGround);
      this.flatGround.geometry.dispose(); // (its material is shared; keep it)
      this.flatGround = null;
      this.scene.fog = null;
      this.renderer.setClearColor(NIGHT);
    }
  }

  clearSplat() {
    this.stats = null;
    if (!this.splat) return;
    this.scene.remove(this.splat);
    this.splat.dispose();
    this.splat = null;
  }

  setFlip(flip: boolean) {
    if (!this.splat) return;
    this.splat.quaternion.copy(flip ? FLIP : new THREE.Quaternion());
    this.stats = null;
    this.frameSplat();
  }

  get splatCount(): number {
    return this.splat?.packedSplats?.numSplats ?? this.splat?.splats?.getNumSplats() ?? 0;
  }

  /** Sampled world-space splat centers with percentile bounds (cached until the splat changes). */
  splatStats(): SplatStats | null {
    if (this.stats) return this.stats;
    const mesh = this.splat;
    if (!mesh || this.splatCount === 0) return null;
    mesh.updateMatrixWorld(true);
    const stride = Math.max(1, Math.floor(this.splatCount / MAX_SAMPLES));
    const sample = new Float32Array(Math.ceil(this.splatCount / stride) * 3);
    const p = new THREE.Vector3();
    let n = 0;
    mesh.forEachSplat((i, center, _scales, _quat, opacity) => {
      if (i % stride !== 0 || opacity < 0.1) return;
      p.copy(center).applyMatrix4(mesh.matrixWorld);
      sample[n++] = p.x;
      sample[n++] = p.y;
      sample[n++] = p.z;
    });
    const trimmed = sample.subarray(0, n);
    const axis = (k: number) => {
      const vals = new Float32Array(n / 3);
      for (let j = 0; j < vals.length; j++) vals[j] = trimmed[j * 3 + k];
      return vals.sort();
    };
    const at = (sorted: Float32Array, q: number) => sorted[Math.floor(q * (sorted.length - 1))];
    const [xs, ys, zs] = [axis(0), axis(1), axis(2)];
    const pick = (q: number) => new THREE.Vector3(at(xs, q), at(ys, q), at(zs, q));
    this.stats = { sample: trimmed, median: pick(0.5), p10: pick(0.1), p90: pick(0.9) };
    return this.stats;
  }

  /** Point the camera at the bulk of the splat from a raised three-quarter view; remember it as "home". */
  frameSplat() {
    const stats = this.splatStats();
    if (!stats) return;
    const spread = stats.p90.clone().sub(stats.p10);
    const radius = Math.max(spread.x, spread.z, spread.y) * 0.5 || 1;
    // Phone scans and generated worlds are captured from inside, starting near the origin and
    // facing -Z (once flipped upright): start where the capture started.
    const origin = new THREE.Vector3();
    if (new THREE.Box3(stats.p10, stats.p90).containsPoint(origin)) {
      this.home.position.copy(origin);
      this.home.target
        .set(0, -0.2, -1)
        .normalize()
        .multiplyScalar(radius * 0.5);
    } else {
      this.home.target.copy(stats.median);
      this.home.position
        .copy(stats.median)
        .add(new THREE.Vector3(radius * 0.8, radius * 0.5, radius * 0.8));
    }
    this.rig.setFlySpeed(Math.max(radius * 0.15, 0.5));
    this.resetCamera();
  }

  resetCamera() {
    this.rig.setMode("orbit");
    this.rig.lookAt(this.home.position, this.home.target);
  }

  setControlMode(mode: ControlMode) {
    this.rig.setMode(mode);
  }

  /** The view as a JPEG, drawn now (the drawing buffer is read in the same task it's drawn). */
  snapshot(): string {
    this.land?.update?.(this.camera, this.renderer);
    if (this.composer && !this.splat) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/jpeg", 0.9);
  }

  async loadGlb(url: string): Promise<THREE.Group> {
    const gltf = await this.gltf.loadAsync(url);
    return gltf.scene;
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.walk?.dispose();
    this.setAmbientOcclusion(false);
    this.rig.dispose();
    this.clearSplat();
    this.setLand(null);
    this.setDaylight(false);
    this.setFlatGround(false);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  private frame() {
    const now = performance.now();
    if (this.walk) this.walk.update();
    else this.rig.update();
    this.land?.update?.(this.camera, this.renderer);
    if (this.daylight) this.land?.setDaylight?.(this.daylight.level);
    this.daylight?.follow(this.walk ? this.walk.eye : this.rig.orbit.target);
    if (this.composer && !this.splat) this.composer.render();
    else this.renderer.render(this.scene, this.camera);

    this.frameCount++;
    if (now - this.frameWindowStart >= 500) {
      this.fps = (this.frameCount * 1000) / (now - this.frameWindowStart);
      this.frameCount = 0;
      this.frameWindowStart = now;
    }
  }
}
