import * as THREE from "three";
import { buildExisting, seatExisting } from "./existing";
import { walkoutDoor } from "../building/mesh";
import { walkoutSide } from "../building/basement";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { Block, BlockType } from "../api/types";
import type { Viewer } from "./spark";
import { buildBuilding } from "../building/mesh";
import { levelPlans, outsideSize, storeys, type BuildingPlan } from "../building/plan";
import { isBuildingKind, TEMPLATES } from "../building/templates";
import { furnish } from "../building/furnish";
import { buildProp } from "../building/props";

/** The Haven building blocks. Sizes are nominal; the GLBs are built to them (metres). */
export const BLOCK_CATALOG: Record<
  BlockType,
  { label: string; plural: string; size: string; defaultKw?: number }
> = {
  house: { label: "House", plural: "houses", size: "10 × 8 m, 2 bed" },
  cabin: { label: "Cabin", plural: "cabins", size: "8 × 6 m, 1 bed" },
  commons: { label: "Commons hall", plural: "commons halls", size: "12 × 8 m, kitchen" },
  greenhouse: { label: "Greenhouse", plural: "greenhouses", size: "8 × 4 m" },
  workshop: { label: "Workshop", plural: "workshops", size: "8 × 6 m" },
  garage: { label: "Garage", plural: "garages", size: "24 × 24 ft, two cars" },
  solar_row: { label: "Solar row", plural: "solar rows", size: "11 m, 10 panels", defaultKw: 4 },
  tank: { label: "Water tank", plural: "water tanks", size: "3 m Ø, ~17,000 L" },
  tree: { label: "Tree", plural: "trees", size: "6 m tall" },
  well: { label: "Well", plural: "wells", size: "drilled, with setbacks" },
  septic: { label: "Septic system", plural: "septic systems", size: "tank + 9 × 18 m field" },
  barn: { label: "Barn", plural: "barns", size: "40 × 30 ft pole barn" },
  garden: { label: "Garden", plural: "gardens", size: "6 raised beds, 4 × 16 ft" },
  cistern: { label: "Cistern", plural: "cisterns", size: "buried, 10,000 gal" },
  driveway: { label: "Driveway", plural: "driveway segments", size: "20 m of 12 ft gravel" },
  existing: { label: "Existing building", plural: "existing buildings", size: "mapped footprint" },
};
export const BLOCK_TYPES = Object.keys(BLOCK_CATALOG) as BlockType[];
/** What the palette offers: existing buildings come from the map, not the palette. */
export const PLACEABLE_TYPES = BLOCK_TYPES.filter((t) => t !== "existing");

/**
 * Ground height from the splat: the densest band of points in the lower half of the scan.
 * Ground is usually the largest roughly-flat surface, and sits below most other content.
 */
export function estimateGround(sample: Float32Array): {
  ground: number;
  yMin: number;
  yMax: number;
} {
  const n = sample.length / 3;
  const ys = new Float32Array(n);
  for (let i = 0; i < n; i++) ys[i] = sample[i * 3 + 1];
  ys.sort();
  const at = (q: number) => ys[Math.floor(q * (n - 1))];
  const lo = at(0.02);
  const hi = at(0.98);
  const median = at(0.5);
  const BINS = 64;
  const width = (hi - lo) / BINS || 1;
  const counts = new Array(BINS).fill(0);
  for (const y of ys) {
    if (y < lo || y > median) continue;
    counts[Math.min(BINS - 1, Math.floor((y - lo) / width))]++;
  }
  const best = counts.indexOf(Math.max(...counts));
  return { ground: lo + (best + 0.5) * width, yMin: at(0.01), yMax: at(0.99) };
}

/** A stable number from a block id, so procedural props keep their shape. */
const seedOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** Something blocks can stand on: real terrain, Google tiles, etc. */
export interface Surface {
  heightAt(x: number, z: number): number | null;
  raycast(raycaster: THREE.Raycaster): THREE.Vector3 | null;
}

export interface BlockLayerEvents {
  onSelect: (id: string | null) => void;
  onPlace: (type: BlockType, x: number, z: number) => void;
  /** A move / rotate / scale finished: persist it. */
  onCommit: (id: string, patch: Partial<Pick<Block, "position" | "rotation_y" | "scale">>) => void;
}

const loader = new GLTFLoader();
const models = new Map<BlockType, Promise<THREE.Object3D>>();

function model(type: BlockType): Promise<THREE.Object3D> {
  if (!models.has(type)) {
    models.set(
      type,
      loader.loadAsync(`/assets/blocks/${type}.glb`).then((gltf) => gltf.scene),
    );
  }
  return models.get(type)!;
}

function ghostOf(object: THREE.Object3D): THREE.Object3D {
  const ghost = object.clone(true);
  ghost.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      // Buildings use material arrays (siding outside, plaster inside); fade each one.
      const fade = (mat: THREE.Material) => {
        const m = mat.clone();
        m.transparent = true;
        m.opacity = 0.5;
        m.depthWrite = false;
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(fade) : fade(o.material);
    }
  });
  return ghost;
}

/**
 * Block meshes in the splat scene: click to place, drag a block to move it along the ground
 * plane, and a rotate / uniform-scale gizmo on the selected block. React state is the source of
 * truth; this layer renders it and reports edits back through the events.
 */
export class BlockLayer {
  private readonly root = new THREE.Group();
  private readonly objects = new Map<string, THREE.Object3D>();
  private readonly gizmo: TransformControls;
  private readonly outline = new THREE.BoxHelper(new THREE.Object3D(), 0xf2c14e);
  private readonly grid: THREE.GridHelper;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ghost: THREE.Object3D | null = null;
  private placingType: BlockType | null = null;
  private selectedId: string | null = null;
  private unitsPerM = 1;
  private ground = 0;
  private drag: { id: string; offset: THREE.Vector3 } | null = null;
  private lastScale: number | null = null;
  private surface: Surface | null = null;
  private cutaway = false;
  private gridWanted = true;
  private down: { x: number; y: number } | null = null;
  /** Latest state of every block, so models that finish loading late use current data. */
  private latest = new Map<string, Block>();
  private readonly canvas: HTMLCanvasElement;

  constructor(
    private readonly viewer: Viewer,
    private readonly events: BlockLayerEvents,
  ) {
    this.canvas = viewer.renderer.domElement;
    viewer.scene.add(this.root);

    this.grid = new THREE.GridHelper(1, 20, 0x7cc2aa, 0x7cc2aa);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.18;
    viewer.scene.add(this.grid);

    this.outline.visible = false;
    viewer.scene.add(this.outline);

    this.gizmo = new TransformControls(viewer.camera, this.canvas);
    this.gizmo.setMode("rotate");
    this.gizmo.showX = false;
    this.gizmo.showZ = false;
    this.gizmo.addEventListener("dragging-changed", (e) =>
      viewer.rig.setInputEnabled(!(e as unknown as { value: boolean }).value),
    );
    this.gizmo.addEventListener("objectChange", () => this.onGizmoChange());
    this.gizmo.addEventListener("mouseUp", () => this.commitSelected());
    viewer.scene.add(this.gizmo.getHelper());

    // Capture phase so this runs before the camera controls see the pointer.
    this.canvas.addEventListener("pointerdown", this.onPointerDown, { capture: true });
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
  }

  /** The blocks' models as they stand (for export). */
  models(): THREE.Object3D[] {
    return [...this.objects.values()];
  }

  /** Sync meshes with the layout. */
  setBlocks(blocks: Block[], unitsPerM: number) {
    this.unitsPerM = unitsPerM;
    this.latest = new Map(blocks.map((b) => [b.id, b]));
    for (const [id, obj] of this.objects) {
      if (!this.latest.has(id)) {
        if (this.gizmo.object === obj) this.gizmo.detach();
        this.root.remove(obj);
        this.objects.delete(id);
      }
    }
    for (const block of blocks) {
      const existing = this.objects.get(block.id);
      // A building whose plan (or an existing building whose data) changed is rebuilt.
      if (
        existing &&
        ((block.plan && existing.userData.plan !== block.plan) ||
          (block.existing && existing.userData.existing !== block.existing))
      ) {
        if (this.gizmo.object === existing) this.gizmo.detach();
        this.root.remove(existing);
        this.objects.delete(block.id);
      } else if (existing) {
        this.applyBlock(existing, block);
        continue;
      }
      const prop = block.existing
        ? buildExisting(block.existing, block.rotation_y)
        : block.plan
          ? null
          : buildProp(block.type, seedOf(block.id));
      if (block.plan || prop) {
        const obj = block.plan ? this.building(block.plan) : prop!;
        obj.userData.blockId = block.id;
        this.applyBlock(obj, block);
        this.objects.set(block.id, obj);
        this.root.add(obj);
        if (this.selectedId === block.id) this.setSelected(block.id);
        continue;
      }
      model(block.type).then((m) => {
        const current = this.latest.get(block.id);
        if (!current || this.objects.has(block.id)) return;
        const obj = m.clone(true);
        obj.traverse((o) => {
          o.castShadow = true;
          o.receiveShadow = true;
        });
        obj.userData.blockId = block.id;
        this.applyBlock(obj, current);
        this.objects.set(block.id, obj);
        this.root.add(obj);
        if (this.selectedId === block.id) this.setSelected(block.id);
      });
    }
    this.refreshOutline();
  }

  /**
   * Real land to sit blocks on (Phase 6). With a surface, each block stands on the ground under
   * it and pointer placement raycasts the terrain; without one, the flat ground plane is used.
   */
  setSurface(surface: Surface | null) {
    this.surface = surface;
    for (const [id, obj] of this.objects) {
      const b = this.latest.get(id);
      if (b) this.applyBlock(obj, b);
    }
    this.refreshOutline();
  }

  /** Ground height under (x, z): the land surface if there is one, else the ground plane. */
  private yAt(x: number, z: number): number {
    return this.surface?.heightAt(x, z) ?? this.ground;
  }

  setGround(y: number, spread: number) {
    this.ground = y;
    this.plane.constant = -y;
    for (const obj of this.objects.values())
      obj.position.y = this.yAt(obj.position.x, obj.position.z);
    this.grid.position.y = y;
    const size = Math.max(spread, 1);
    this.grid.scale.setScalar(size);
    const stats = this.viewer.splatStats();
    if (stats) this.grid.position.set(stats.median.x, y, stats.median.z);
    this.refreshOutline();
  }

  setGridVisible(visible: boolean) {
    this.gridWanted = visible;
    this.grid.visible = visible && this.root.visible;
  }

  /** See inside: hide every building's roof and ceiling. */
  setCutaway(on: boolean) {
    this.cutaway = on;
    for (const obj of this.objects.values()) this.applyCutaway(obj);
  }

  /** Cut away: roofs, ceilings and upper storeys hidden, so the ground floor shows. */
  private applyCutaway(obj: THREE.Object3D) {
    obj.traverse((part) => {
      if (part.name === "roof" || part.name === "ceiling" || part.userData.upper === true)
        part.visible = !this.cutaway;
    });
  }

  private building(plan: BuildingPlan): THREE.Object3D {
    const obj = buildBuilding(plan);
    obj.userData.plan = plan;
    this.applyCutaway(obj);
    // Each storey's furniture goes in with it (so cutting away the upper ones hides theirs).
    levelPlans(plan).forEach((lv, k) => {
      void furnish(lv).then((furniture) => {
        const level = storeys(plan) > 1 ? obj.getObjectByName(`level-${k}`) : obj;
        if (obj.parent && level) level.add(furniture);
      });
    });
    return obj;
  }

  /** The building's 3D object (for walking inside it). */
  object(id: string): THREE.Object3D | undefined {
    return this.objects.get(id);
  }

  private walking: string | null = null;

  /**
   * Walking inside a building: no picking or dragging, no gizmo; its roof, ceiling and room
   * lights on; everything else as it was.
   */
  setWalking(id: string | null) {
    const prev = this.walking ? this.objects.get(this.walking) : undefined;
    prev?.traverse((part) => {
      if (part.name === "room-lights") part.visible = false;
    });
    if (prev) this.applyCutaway(prev);
    this.walking = id;
    const obj = id ? this.objects.get(id) : undefined;
    if (obj) {
      obj.traverse((part) => {
        if (["roof", "ceiling", "room-lights"].includes(part.name) || part.userData.upper === true)
          part.visible = true;
      });
    }
    this.gizmo.getHelper().visible = !id && this.root.visible;
    this.gizmo.enabled = !id && this.root.visible;
    this.refreshOutline();
  }

  /** Hide every block (e.g. while another view is showing). */
  setVisible(visible: boolean) {
    if (this.root.visible === visible) return;
    this.root.visible = visible;
    this.grid.visible = visible && this.gridWanted;
    // The gizmo only shows on a selected block.
    this.gizmo.getHelper().visible = visible && !!this.gizmo.object;
    this.gizmo.enabled = visible;
    this.refreshOutline();
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    const obj = id ? this.objects.get(id) : undefined;
    if (obj) this.gizmo.attach(obj);
    else this.gizmo.detach();
    this.refreshOutline();
  }

  setGizmoMode(mode: "rotate" | "scale") {
    this.gizmo.setMode(mode);
    // Rotation only about the vertical axis; scale is kept uniform in onGizmoChange.
    this.gizmo.showX = mode === "scale";
    this.gizmo.showZ = mode === "scale";
  }

  async setPlacing(type: BlockType | null) {
    this.placingType = type;
    if (this.ghost) this.root.remove(this.ghost);
    this.ghost = null;
    this.canvas.style.cursor = type ? "crosshair" : "";
    if (!type) return;
    const source = isBuildingKind(type)
      ? buildBuilding(TEMPLATES[type]())
      : (buildProp(type) ?? (await model(type)));
    const ghost = ghostOf(source);
    if (this.placingType !== type) return;
    ghost.scale.setScalar(this.unitsPerM);
    ghost.visible = false;
    this.ghost = ghost;
    this.root.add(ghost);
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.onPointerDown, { capture: true });
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.gizmo.detach();
    this.gizmo.dispose();
    this.viewer.scene.remove(this.root, this.grid, this.outline, this.gizmo.getHelper());
  }

  private applyBlock(obj: THREE.Object3D, block: Block) {
    if (this.drag?.id === block.id) return; // don't fight an in-progress drag
    obj.rotation.set(0, block.rotation_y, 0);
    const plan = block.plan;
    if (block.existing) {
      obj.scale.setScalar(this.unitsPerM);
      seatExisting(
        obj,
        block.existing,
        block.position[0],
        block.position[2],
        block.rotation_y,
        (x, z) => this.yAt(x, z),
      );
      return;
    }
    if (!plan) {
      obj.position.set(
        block.position[0],
        this.yAt(block.position[0], block.position[2]),
        block.position[2],
      );
      obj.scale.setScalar(block.scale * this.unitsPerM);
      this.drape(obj);
      return;
    }
    // Buildings are true size. The floor sits a little above the highest ground under the
    // footprint, and the plinth reaches down to the lowest, so slopes look built-on.
    obj.scale.setScalar(this.unitsPerM);
    this.seatBuilding(obj, plan, block.position[0], block.position[2], block.rotation_y);
  }

  private seatBuilding(obj: THREE.Object3D, plan: BuildingPlan, x: number, z: number, rot: number) {
    const k = this.unitsPerM;
    const out = outsideSize(plan);
    const hw = (out.w / 2) * k;
    const hd = (out.d / 2) * k;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    let hi = -Infinity;
    let lo = Infinity;
    for (const [lx, lz] of [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
      [0, 0],
    ]) {
      const y = this.yAt(x + lx * c + lz * s, z - lx * s + lz * c);
      hi = Math.max(hi, y);
      lo = Math.min(lo, y);
    }
    const floor = hi + 0.18 * k;
    obj.position.set(x, floor, z);
    const plinth = obj.getObjectByName("plinth");
    const bsmt = plan.basement;
    // A basement: the plinth reaches its floor, `depth` below the highest ground.
    if (plinth) plinth.scale.y = Math.max((floor - lo) / k + 0.15, bsmt ? 0.18 + bsmt.depth : 0);
    obj.getObjectByName("walkout")?.removeFromParent();
    if (bsmt && plinth) {
      // A walkout where the ground along one side is down near the basement floor.
      const bottom = hi - bsmt.depth * k;
      const sides: [number, number, number][] = [
        [0, -hd, 0],
        [hw, 0, -Math.PI / 2],
        [0, hd, Math.PI],
        [-hw, 0, Math.PI / 2],
      ];
      const ground = sides.map(
        ([lx, lz]) => this.yAt(x + lx * c + lz * s, z - lx * s + lz * c) / k,
      );
      const i = walkoutSide(ground, bottom / k);
      if (i != null) {
        const door = walkoutDoor();
        const [lx, lz, turn] = sides[i];
        door.position.set(lx / k, (bottom - floor) / k, lz / k);
        door.rotation.y = turn;
        obj.add(door);
      }
    }
  }

  /**
   * Lay a draping prop's strips (a driveway) on the ground: each vertex rises or falls to the
   * ground under it, kept just above it. The block turns about y and scales uniformly.
   */
  private drape(obj: THREE.Object3D) {
    const c = Math.cos(obj.rotation.y);
    const s = Math.sin(obj.rotation.y);
    const k = obj.scale.x || 1;
    const groundAt = (lx: number, lz: number) =>
      this.yAt(obj.position.x + lx * c + lz * s, obj.position.z - lx * s + lz * c);
    obj.traverse((o) => {
      // A part built level (a raised bed): stands on the highest ground under its corners.
      if (o.userData.settle && o.parent === obj) {
        const { halfW = 0, halfD = 0 } = o.userData as { halfW?: number; halfD?: number };
        const [px, pz] = [o.position.x * k, o.position.z * k];
        let hi = -Infinity;
        for (const [u, v] of [
          [0, 0],
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          hi = Math.max(hi, groundAt(px + u * halfW * k, pz + v * halfD * k));
        }
        o.position.y = (hi - obj.position.y) / k;
        return;
      }
      const base = o.userData.base as Float32Array | undefined;
      if (!o.userData.drape || !base || !(o as THREE.Mesh).isMesh) return;
      const geo = (o as THREE.Mesh).geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const lx = base[i * 3] * k;
        const lz = base[i * 3 + 2] * k;
        const y = groundAt(lx, lz);
        pos.setY(i, (y - obj.position.y) / k + base[i * 3 + 1]);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    });
  }

  private refreshOutline() {
    const obj = this.selectedId ? this.objects.get(this.selectedId) : undefined;
    this.outline.visible = !!obj && this.root.visible;
    if (obj) this.outline.setFromObject(obj);
  }

  private groundPoint(e: PointerEvent): THREE.Vector3 | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.viewer.camera);
    if (this.surface) return this.surface.raycast(this.raycaster);
    return this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
  }

  private blockAt(e: PointerEvent): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.viewer.camera);
    const hits = this.raycaster.intersectObjects([...this.objects.values()], true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.blockId) o = o.parent;
      if (o) return o.userData.blockId as string;
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !this.root.visible || this.walking) return;
    this.down = { x: e.clientX, y: e.clientY };
    if (this.gizmo.axis) return; // the gizmo handles this drag

    if (this.placingType) {
      const p = this.groundPoint(e);
      if (p) this.events.onPlace(this.placingType, p.x, p.z);
      e.stopImmediatePropagation(); // keep the camera still
      return;
    }

    const id = this.blockAt(e);
    if (!id) return; // let the camera orbit
    const obj = this.objects.get(id)!;
    const p = this.groundPoint(e);
    if (!p) return;
    this.drag = { id, offset: obj.position.clone().sub(p) };
    this.viewer.rig.setInputEnabled(false);
    this.events.onSelect(id);
    e.stopImmediatePropagation(); // the drag moves the block, not the camera
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.placingType && this.ghost) {
      const p = this.groundPoint(e);
      this.ghost.visible = !!p;
      if (p) {
        this.ghost.position.set(p.x, this.yAt(p.x, p.z), p.z);
        this.drape(this.ghost);
      }
      return;
    }
    if (!this.drag) return;
    const obj = this.objects.get(this.drag.id);
    const p = this.groundPoint(e);
    if (!obj || !p) return;
    const nx = p.x + this.drag.offset.x;
    const nz = p.z + this.drag.offset.z;
    const plan = obj.userData.plan as BuildingPlan | undefined;
    if (plan) this.seatBuilding(obj, plan, nx, nz, obj.rotation.y);
    else {
      obj.position.set(nx, this.yAt(nx, nz), nz);
      this.drape(obj);
    }
    this.refreshOutline();
  };

  private onPointerUp = (e: PointerEvent) => {
    const moved = this.down ? Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) : 0;
    this.down = null;
    if (this.drag) {
      const obj = this.objects.get(this.drag.id);
      const id = this.drag.id;
      this.drag = null;
      this.viewer.rig.setInputEnabled(true);
      if (obj && moved > 2) {
        this.events.onCommit(id, { position: [obj.position.x, obj.position.y, obj.position.z] });
      }
      return;
    }
    // A click on empty ground (not an orbit drag) clears the selection.
    if (e.target === this.canvas && moved < 4 && !this.placingType && !this.gizmo.dragging) {
      if (!this.blockAt(e)) this.events.onSelect(null);
    }
  };

  private onGizmoChange() {
    const obj = this.gizmo.object;
    if (!obj) return;
    if (this.gizmo.mode === "scale") {
      // Keep scale uniform: follow whichever axis the user dragged.
      const s = obj.scale;
      const prev = this.lastScale ?? s.x;
      const pick = [s.x, s.y, s.z].reduce((a, b) =>
        Math.abs(b - prev) > Math.abs(a - prev) ? b : a,
      );
      const v = Math.max(pick, 0.05 * this.unitsPerM);
      s.setScalar(v);
      this.lastScale = v;
    } else {
      obj.rotation.x = 0;
      obj.rotation.z = 0;
    }
    if (!obj.userData.plan) this.drape(obj);
    this.refreshOutline();
  }

  private commitSelected() {
    const obj = this.gizmo.object;
    this.lastScale = null;
    if (!obj?.userData.blockId) return;
    this.events.onCommit(obj.userData.blockId, {
      rotation_y: obj.rotation.y,
      scale: obj.scale.x / this.unitsPerM,
    });
  }
}
