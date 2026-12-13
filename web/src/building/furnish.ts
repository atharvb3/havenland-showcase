import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { apiUrl } from "../api/client";
import { loadManifest, material, paint } from "./materials";
import {
  isExterior,
  openingSpan,
  sideSegment,
  type BuildingPlan,
  type Furnishing,
  type Room,
  type Side,
} from "./plan";
import { fixtureKind, footprintOf, TOILET_FRONT_M, TOILET_SIDE_M } from "./fixtures";

/**
 * Furniture for every room, by room type. Real photo-scanned models (Poly Haven, CC0) where the
 * library has them, procedural pieces with photo materials otherwise. Items stand against walls
 * (never across a door or its swing, and only under a window if lower than its sill), tables
 * sit in the middle with their chairs, and nothing overlaps.
 *
 * Models face +z (their front) and sit on y = 0, centred; placement turns them to face the room.
 */
export async function furnish(plan: BuildingPlan): Promise<THREE.Group> {
  const manifest = await loadManifest();
  const models = manifest?.models ?? {};
  const group = new THREE.Group();
  group.name = "furniture";
  if (plan.furniture) {
    // Placed by hand: each piece where it was put.
    for (const f of plan.furniture) {
      const obj = await pieceOf(f.kind, f.w, f.d, models);
      obj.position.set(f.x - plan.width / 2, 0, f.y - plan.depth / 2);
      obj.rotation.y = f.rot;
      group.add(obj);
      if (f.kind !== "rug") group.add(contactShadow(footprintOf(f), obj.position));
    }
  } else {
    for (const room of plan.rooms) {
      const placer = new Placer(plan, room, group);
      await RECIPES[room.type]?.(placer, room, models);
    }
  }
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.decal) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return group;
}

/**
 * The automatic layout of one floor (a level plan) as a list to edit by hand: each piece's kind,
 * room, centre, own size and turn, as furnish() would place them.
 */
export async function autoFurniture(plan: BuildingPlan): Promise<Furnishing[]> {
  const models = (await loadManifest())?.models ?? {};
  const out: Furnishing[] = [];
  const scratch = new THREE.Group();
  for (const room of plan.rooms) {
    const placer = new Placer(plan, room, scratch, out);
    await RECIPES[room.type]?.(placer, room, models);
  }
  return out.map((f) => ({ ...f, x: round(f.x), y: round(f.y), w: round(f.w), d: round(f.d) }));
}
const round = (v: number) => Math.round(v * 1000) / 1000;

/** A piece's 3D model by kind: the library model if there is one, else drawn in code. */
async function pieceOf(
  kind: string,
  w: number,
  d: number,
  models: Models,
): Promise<THREE.Object3D> {
  const made = PROCEDURAL[kind]?.(w, d);
  if (made) return made;
  const lib = await libraryModel(models, kind);
  if (lib) return lib.obj;
  const k = fixtureKind(kind);
  return box(w, k.h, d, paint("#b9b2a5", 0.7));
}

const PROCEDURAL: Record<string, (w: number, d: number) => THREE.Object3D> = {
  kitchen_run: (w) => kitchenRun(w),
  "fridge-procedural": () => fridge(),
  "toilet-procedural": () => toilet(),
  "vanity-procedural": () => vanity(),
  "shower-procedural": () => shower(),
  "tub-procedural": (w, d) => tub(w, d),
  "bed-procedural": (w) => bed(Math.max(0.9, w - 0.12)),
  "workbench-procedural": () => workbench(),
  planter: (w, d) => planterBed(w, d),
  rug: (w, d) => rug(w, d),
};

// --- placement -----------------------------------------------------------------------------

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const ROT: Record<Side, number> = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 };

class Placer {
  private readonly taken: Rect[] = [];
  /** Wall stretches unusable for anything (doors) or for tall things (windows). */
  private readonly blocked: { side: Side; from: number; to: number; tallOnly: number }[] = [];
  private readonly inset: Record<Side, number>;

  constructor(
    readonly plan: BuildingPlan,
    readonly room: Room,
    readonly group: THREE.Group,
    /** autoFurniture: where each tagged piece went. */
    readonly record?: Furnishing[],
  ) {
    const sides: Side[] = ["n", "s", "e", "w"];
    this.inset = Object.fromEntries(
      sides.map((s) => [s, isExterior(plan, sideSegment(room, s)) ? 0.12 : 0.07]),
    ) as Record<Side, number>;

    // Every opening on this room's sides, including doors that belong to the neighbouring room.
    for (const o of plan.openings) {
      const span = openingSpan(plan, o);
      if (!span) continue;
      for (const side of sides) {
        const seg = sideSegment(room, side);
        if (seg.orient !== span.orient || Math.abs(seg.at - span.at) > 0.01) continue;
        const from = Math.max(seg.from, span.from);
        const to = Math.min(seg.to, span.to);
        if (to <= from) continue;
        const isDoor = o.type !== "window";
        this.blocked.push({
          side,
          from: from - seg.from - (isDoor ? 0.15 : 0),
          to: to - seg.from + (isDoor ? 0.15 : 0),
          tallOnly: isDoor ? 0 : o.sill,
        });
        // Keep the floor in front of a door clear (its swing and the way through).
        if (isDoor) {
          const depth = Math.min(o.width + 0.2, 1.1);
          this.taken.push(this.rectAgainst(side, from - seg.from - 0.1, to - from + 0.2, depth));
        }
      }
    }
  }

  sideLength = (side: Side) => (side === "n" || side === "s" ? this.room.w : this.room.d);

  /** Sides ordered longest first, with the free length that doesn't hit a door. */
  sidesByFreeLength(): Side[] {
    const sides: Side[] = ["n", "s", "e", "w"];
    const free = (s: Side) =>
      this.sideLength(s) -
      this.blocked.filter((b) => b.side === s && b.tallOnly === 0).reduce((t, b) => t + (b.to - b.from), 0);
    return sides.sort((a, b) => free(b) - free(a));
  }

  private rectAgainst(side: Side, u: number, w: number, d: number): Rect {
    const r = this.room;
    const i = this.inset[side];
    switch (side) {
      case "n":
        return { x0: r.x + u, x1: r.x + u + w, y0: r.y + i, y1: r.y + i + d };
      case "s":
        return { x0: r.x + u, x1: r.x + u + w, y0: r.y + r.d - i - d, y1: r.y + r.d - i };
      case "w":
        return { x0: r.x + i, x1: r.x + i + d, y0: r.y + u, y1: r.y + u + w };
      case "e":
        return { x0: r.x + r.w - i - d, x1: r.x + r.w - i, y0: r.y + u, y1: r.y + u + w };
    }
  }

  private fitsRoom(rect: Rect) {
    const r = this.room;
    return rect.x0 >= r.x + 0.06 && rect.y0 >= r.y + 0.06 && rect.x1 <= r.x + r.w - 0.06 && rect.y1 <= r.y + r.d - 0.06;
  }

  /**
   * Put an item of width w (along the wall), depth d and height h against a side, trying
   * positions from the middle out ("center") or from a corner ("corner"). Returns the plan
   * rect it took, or null if it doesn't fit anywhere on that side.
   */
  againstWall(obj: THREE.Object3D, side: Side, w: number, d: number, h: number, prefer: "center" | "corner" = "center", own?: [number, number]): Rect | null {
    const len = this.sideLength(side);
    const candidates: number[] = [];
    if (prefer === "center") {
      const mid = (len - w) / 2;
      for (let k = 0; k <= len * 10; k++) {
        for (const sgn of k === 0 ? [0] : [-1, 1]) candidates.push(mid + sgn * k * 0.1);
      }
    } else {
      for (let u = this.inset.w; u <= len - w; u += 0.1) candidates.push(u);
      for (let u = len - w - this.inset.e; u >= 0; u -= 0.1) candidates.push(u);
    }
    for (const u of candidates) {
      if (u < 0.05 || u + w > len - 0.05) continue;
      if (this.blocked.some((b) => b.side === side && b.from < u + w && u < b.to && (b.tallOnly === 0 || h > b.tallOnly - 0.05))) continue;
      const rect = this.rectAgainst(side, u, w, d);
      if (!this.fitsRoom(rect) || this.taken.some((t) => overlaps(t, rect))) continue;
      this.taken.push(rect);
      // The piece itself against the wall, in the middle of what it claimed (its clearances).
      const shown = own ? this.rectAgainst(side, u + (w - own[0]) / 2, own[0], own[1]) : rect;
      this.put(obj, rect, ROT[side], shown);
      return rect;
    }
    return null;
  }

  /**
   * Put an item centred at plan point (cx, cy) with a footprint w x d (already rotated); `own`
   * is the item's own footprint when the claim is bigger (a table and room for its chairs).
   */
  at(obj: THREE.Object3D, cx: number, cy: number, w: number, d: number, rot = 0, claim = true, own?: [number, number]): boolean {
    const rect = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - d / 2, y1: cy + d / 2 };
    if (!this.fitsRoom(rect) || (claim && this.taken.some((t) => overlaps(t, rect)))) return false;
    if (claim) this.taken.push(rect);
    const shown = own ? { x0: cx - own[0] / 2, x1: cx + own[0] / 2, y0: cy - own[1] / 2, y1: cy + own[1] / 2 } : rect;
    this.put(obj, rect, rot, shown);
    return true;
  }

  private put(obj: THREE.Object3D, rect: Rect, rot: number, shown: Rect = rect) {
    const kind = obj.userData.kind as string | undefined;
    if (this.record && kind) {
      const turned = Math.abs(Math.round(rot / (Math.PI / 2))) % 2 === 1;
      const [rw, rd] = [shown.x1 - shown.x0, shown.y1 - shown.y0];
      this.record.push({
        id: Math.random().toString(36).slice(2, 10),
        kind,
        room: this.room.id,
        x: (shown.x0 + shown.x1) / 2,
        y: (shown.y0 + shown.y1) / 2,
        w: turned ? rd : rw,
        d: turned ? rw : rd,
        rot,
      });
    }
    obj.position.set((shown.x0 + shown.x1) / 2 - this.plan.width / 2, 0, (shown.y0 + shown.y1) / 2 - this.plan.depth / 2);
    obj.rotation.y = rot;
    this.group.add(obj);
    if (!this.record) this.group.add(contactShadow(shown, obj.position));
  }

  center() {
    return { cx: this.room.x + this.room.w / 2, cy: this.room.y + this.room.d / 2 };
  }
} // prettier-ignore

// --- contact shadows ---------------------------------------------------------------------

let blob: THREE.MeshBasicMaterial | null = null;

/**
 * The soft darkening right under a piece of furniture, where it meets the floor: room lights
 * don't cast shadows (too costly), so without it things look like they float.
 */
function contactShadow(rect: Rect, at: THREE.Vector3): THREE.Mesh {
  if (!blob) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,0.5)");
    g.addColorStop(0.6, "rgba(0,0,0,0.3)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    blob = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  }
  const w = (rect.x1 - rect.x0) * 1.25;
  const d = (rect.y1 - rect.y0) * 1.25;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), blob);
  mesh.position.set(at.x, 0.004, at.z);
  mesh.userData.decal = true;
  return mesh;
}

// --- models --------------------------------------------------------------------------------

type Models = Record<string, { url: string; size_m: [number, number, number] }>;
const gltf = new GLTFLoader();
const modelCache = new Map<string, Promise<THREE.Object3D | null>>();

/** A library model, recentred so it stands on y = 0 with its footprint centred. */
async function libraryModel(models: Models, key: string): Promise<{ obj: THREE.Object3D; size: THREE.Vector3 } | null> {
  const entry = models[key];
  if (!entry) return null;
  if (!modelCache.has(key)) {
    modelCache.set(
      key,
      gltf
        .loadAsync(apiUrl(entry.url))
        .then((g) => {
          const scene = g.scene;
          const box = new THREE.Box3().setFromObject(scene);
          const c = box.getCenter(new THREE.Vector3());
          scene.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
          const holder = new THREE.Group();
          holder.add(scene);
          return holder;
        })
        .catch(() => null),
    );
  }
  const base = await modelCache.get(key)!;
  if (!base) return null;
  const obj = base.clone(true);
  const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  return { obj, size };
} // prettier-ignore

// --- procedural pieces (real sizes, photo materials) -----------------------------------------

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  return m;
}

const WOOD = () => material("oak_floor");
const WHITE = () => paint("#f2f1ec", 0.25);
const CERAMIC = () => paint("#f7f7f4", 0.12);

function bed(width: number): THREE.Group {
  const g = new THREE.Group();
  const len = 2.05;
  g.add(box(width + 0.08, 0.3, len + 0.05, WOOD(), 0, 0.05, 0));
  g.add(box(width, 0.22, len - 0.05, WHITE(), 0, 0.35, 0.02));
  g.add(box(width + 0.02, 0.06, len * 0.68, material("linen"), 0, 0.55, len * 0.16));
  g.add(box(width + 0.12, 1.0, 0.07, WOOD(), 0, 0, -len / 2 - 0.02));
  const pillows = width > 1.2 ? [-width / 4, width / 4] : [0];
  for (const px of pillows)
    g.add(box(Math.min(0.6, width - 0.2), 0.12, 0.38, WHITE(), px, 0.57, -len / 2 + 0.3));
  return g;
}

function kitchenRun(length: number): THREE.Group {
  const g = new THREE.Group();
  const front = paint("#3d4a44", 0.45);
  g.add(box(length, 0.1, 0.55, paint("#222", 0.8), 0, 0, 0.02)); // toe kick
  g.add(box(length, 0.78, 0.6, front, 0, 0.1, 0));
  g.add(box(length + 0.02, 0.04, 0.63, material("terrazzo"), 0, 0.88, 0.01));
  // Door gaps every 0.6 m.
  for (let x = -length / 2 + 0.6; x < length / 2 - 0.1; x += 0.6)
    g.add(box(0.01, 0.74, 0.605, paint("#1c1f1d", 0.6), x, 0.12, 0));
  const sinkX = -length / 4;
  g.add(box(0.7, 0.02, 0.42, material("steel"), sinkX, 0.915, 0.02));
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.32), material("steel"));
  tap.position.set(sinkX, 1.08, -0.2);
  g.add(tap);
  g.add(box(0.6, 0.01, 0.52, paint("#111", 0.15), length / 4, 0.92, 0.02)); // cooktop
  g.add(box(length, 0.72, 0.35, front, 0, 1.45, -0.125)); // upper cabinets
  return g;
}

function fridge() {
  const g = new THREE.Group();
  g.add(box(0.7, 1.85, 0.68, material("steel")));
  g.add(box(0.02, 0.6, 0.03, paint("#333", 0.3), 0.28, 1.0, 0.35));
  return g;
}

function toilet() {
  const g = new THREE.Group();
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.4, 24), CERAMIC());
  bowl.position.set(0, 0.2, 0.05);
  g.add(bowl);
  g.add(box(0.4, 0.38, 0.18, CERAMIC(), 0, 0.42, -0.18));
  g.add(box(0.38, 0.03, 0.45, CERAMIC(), 0, 0.4, 0.05));
  return g;
}

function vanity() {
  const g = new THREE.Group();
  g.add(box(0.8, 0.8, 0.48, material("oak_floor")));
  g.add(box(0.82, 0.04, 0.5, material("terrazzo"), 0, 0.8, 0));
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.12, 24), CERAMIC());
  basin.position.set(0, 0.9, 0.02);
  g.add(basin);
  g.add(box(0.7, 0.8, 0.02, paint("#c9d3d6", 0.02, 0.9), 0, 1.15, -0.25)); // mirror
  return g;
}

function shower() {
  const g = new THREE.Group();
  g.add(box(0.9, 0.05, 0.9, CERAMIC()));
  g.add(box(0.9, 2.0, 0.01, material("glass"), 0, 0.05, 0.45));
  g.add(box(0.01, 2.0, 0.9, material("glass"), 0.45, 0.05, 0));
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20), material("steel"));
  head.position.set(-0.3, 2.0, -0.3);
  g.add(head);
  return g;
}

function workbench() {
  const g = new THREE.Group();
  g.add(box(2.0, 0.06, 0.75, material("plank_floor"), 0, 0.86, 0));
  for (const [x, z] of [[-0.95, -0.32], [0.95, -0.32], [-0.95, 0.32], [0.95, 0.32]]) g.add(box(0.05, 0.86, 0.05, material("steel"), x, 0, z));
  g.add(box(1.9, 0.03, 0.68, material("plank_floor"), 0, 0.25, 0));
  return g;
} // prettier-ignore

/** A raised planting bed with rows of young plants. */
function planterBed(len: number, width = 1.0): THREE.Group {
  const g = new THREE.Group();
  const wood = material("deck");
  g.add(box(len, 0.45, 0.05, wood, 0, 0, -width / 2));
  g.add(box(len, 0.45, 0.05, wood, 0, 0, width / 2));
  g.add(box(0.05, 0.45, width, wood, -len / 2, 0, 0));
  g.add(box(0.05, 0.45, width, wood, len / 2, 0, 0));
  g.add(box(len - 0.05, 0.4, width - 0.05, paint("#3b2c20", 1), 0, 0, 0));
  const leaf = paint("#4f7a3a", 0.8);
  const plant = new THREE.SphereGeometry(0.11, 10, 8);
  const count = Math.floor(len / 0.3) * 2;
  const inst = new THREE.InstancedMesh(plant, leaf, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const x = -len / 2 + 0.2 + (i >> 1) * 0.3;
    const z = (i % 2 ? 0.22 : -0.22) * width;
    const s = 0.7 + ((i * 37) % 10) / 20;
    m.compose(
      new THREE.Vector3(x, 0.47, z),
      new THREE.Quaternion(),
      new THREE.Vector3(s, s * 0.8, s),
    );
    inst.setMatrixAt(i, m);
  }
  g.add(inst);
  return g;
}

function rug(w: number, d: number, tag = false) {
  const r = box(w, 0.012, d, material("linen"));
  if (tag) r.userData.kind = "rug";
  return r;
}

/** A 60 × 30 in alcove tub, its rim 0.5 m up. */
function tub(w = 1.524, d = 0.762) {
  const g = new THREE.Group();
  g.add(box(w, 0.5, d, CERAMIC()));
  g.add(box(w - 0.16, 0.02, d - 0.16, paint("#dfe9ec", 0.05), 0, 0.49, 0));
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.15), material("steel"));
  tap.position.set(-w / 2 + 0.1, 0.62, 0);
  g.add(tap);
  return g;
}

// --- recipes -------------------------------------------------------------------------------

type Recipe = (p: Placer, room: Room, models: Models) => Promise<void>;

/** Place a library model against the first wall it fits, or a procedural stand-in. */
async function wallItem(
  p: Placer,
  models: Models,
  key: string,
  fallback: (() => THREE.Object3D) | null,
  fallbackSize: [number, number, number],
  sides = p.sidesByFreeLength(),
  prefer: "center" | "corner" = "center",
  own?: [number, number],
) {
  const lib = await libraryModel(models, key);
  const obj = lib?.obj ?? fallback?.();
  if (!obj) return null;
  obj.userData.kind = key;
  const [w, h, d] = lib ? [lib.size.x, lib.size.y, lib.size.z] : fallbackSize;
  for (const side of sides) {
    const rect = p.againstWall(obj, side, w, d, h, prefer, own);
    if (rect) return { side, rect };
  }
  return null;
}

async function diningSet(p: Placer, models: Models, chairs: number, large = false) {
  const table = await libraryModel(models, large ? "dining_table_large" : "dining_table");
  const tw = table?.size.x ?? (large ? 2.4 : 1.4);
  const td = table?.size.z ?? (large ? 1.1 : 0.8);
  const { cx, cy } = p.center();
  const tObj = table?.obj ?? box(tw, 0.75, td, material("oak_floor"));
  tObj.userData.kind = large ? "dining_table_large" : "dining_table";
  // Claim the table plus room to pull the chairs out.
  if (!p.at(tObj, cx, cy, tw + 0.2, td + 1.1, 0, true, [tw, td])) return;
  const chair = await libraryModel(models, "dining_chair");
  if (!chair) return;
  const perSide = Math.max(1, Math.min(Math.floor(chairs / 2), Math.floor(tw / 0.6)));
  for (let i = 0; i < perSide; i++) {
    const x = cx - tw / 2 + (tw / perSide) * (i + 0.5);
    for (const [dy, rot] of [
      [-(td / 2 + 0.28), 0],
      [td / 2 + 0.28, Math.PI],
    ] as const) {
      const c = chair.obj.clone(true);
      c.userData.kind = "dining_chair";
      p.at(c, x, cy + dy, 0.45, 0.45, rot, false);
    }
  }
}

const RECIPES: Partial<Record<Room["type"], Recipe>> = {
  async living(p, room, models) {
    const placed = await wallItem(
      p,
      models,
      "sofa",
      () => box(2.0, 0.8, 0.9, material("linen")),
      [2.0, 0.8, 0.9],
    );
    if (placed) {
      // Coffee table and rug in front of the sofa.
      const r = placed.rect;
      const cx = (r.x0 + r.x1) / 2;
      const cy = (r.y0 + r.y1) / 2;
      const out = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[placed.side];
      const ct = await libraryModel(models, "coffee_table");
      const along = placed.side === "n" || placed.side === "s";
      const dist = (along ? r.y1 - r.y0 : r.x1 - r.x0) / 2 + 0.75;
      const tx = cx + out[0] * dist;
      const ty = cy + out[1] * dist;
      const rot = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[placed.side];
      if (ct) {
        ct.obj.userData.kind = "coffee_table";
        p.at(ct.obj, tx, ty, along ? ct.size.x : ct.size.z, along ? ct.size.z : ct.size.x, rot);
      }
      p.at(
        rug(along ? 2.2 : 1.6, along ? 1.6 : 2.2, true),
        tx,
        ty,
        along ? 2.2 : 1.6,
        along ? 1.6 : 2.2,
        0,
        false,
      );
    }
    await wallItem(p, models, "armchair", null, [0.8, 1.0, 0.9]);
    await wallItem(p, models, "bookshelf", null, [1.4, 2.0, 0.6], undefined, "corner");
    await wallItem(p, models, "plant", null, [0.7, 0.8, 0.7], undefined, "corner");
    if (/kitchen/i.test(room.name)) await RECIPES.kitchen!(p, room, models);
  },
  async kitchen(p, room, models) {
    const side = p.sidesByFreeLength()[0];
    const len = Math.min(p.sideLength(side) - 1.0, 3.6);
    if (len >= 1.2) {
      const run = kitchenRun(len);
      run.userData.kind = "kitchen_run";
      if (p.againstWall(run, side, len, 0.62, 0.9, "corner")) {
        await wallItem(p, models, "fridge-procedural", fridge, [0.7, 1.85, 0.68], [side], "corner");
      }
    }
    if (room.w * room.d >= 10 && !/living/i.test(room.name)) await diningSet(p, models, 4);
  },
  async dining(p, _room, models) {
    await diningSet(p, models, 6);
  },
  async bedroom(p, room, models) {
    const double = Math.min(room.w, room.d) >= 2.8;
    const bw = double ? 1.6 : 0.95;
    const placed = await wallItem(p, models, "bed-procedural", () => bed(bw), [
      bw + 0.12,
      1.0,
      2.1,
    ]);
    if (placed) {
      for (let i = 0; i < (double ? 2 : 1); i++) {
        await wallItem(p, models, "nightstand", null, [0.5, 0.6, 0.5], [placed.side], "center");
      }
    }
    await wallItem(p, models, "cabinet", null, [2.4, 0.7, 0.5]);
    await wallItem(p, models, "plant", null, [0.7, 0.8, 0.7], undefined, "corner");
  },
  async bath(p, _room, models) {
    await wallItem(p, models, "shower-procedural", shower, [0.92, 2.05, 0.92], undefined, "corner");
    // A toilet claims its code clearances: 15 in each side of its centre, 21 in in front.
    await wallItem(
      p,
      models,
      "toilet-procedural",
      toilet,
      [2 * TOILET_SIDE_M, 0.8, 0.7 + TOILET_FRONT_M],
      undefined,
      "center",
      [0.42, 0.7],
    );
    await wallItem(p, models, "vanity-procedural", vanity, [0.82, 1.6, 0.5]);
  },
  async office(p, _room, models) {
    const desk = await wallItem(p, models, "desk", null, [0.8, 0.9, 0.6]);
    if (desk) await wallItem(p, models, "office_chair", null, [0.6, 1.0, 0.6], [desk.side]);
    await wallItem(p, models, "bookshelf", null, [1.4, 2.0, 0.6], undefined, "corner");
  },
  async workshop(p, _room, models) {
    await wallItem(p, models, "workbench-procedural", workbench, [2.0, 0.9, 0.75]);
    await wallItem(p, models, "steel_shelves", null, [1.1, 2.1, 0.5], undefined, "corner");
    await wallItem(p, models, "tool_cart", null, [1.3, 1.0, 0.75]);
    await wallItem(p, models, "drill_press", null, [0.4, 0.9, 0.6]);
    await wallItem(p, models, "steel_shelves", null, [1.1, 2.1, 0.5], undefined, "corner");
  },
  async storage(p, _room, models) {
    for (let i = 0; i < 4; i++)
      await wallItem(p, models, "steel_shelves", null, [1.1, 2.1, 0.5], undefined, "corner");
  },
  async utility(p, room, models) {
    await RECIPES.storage!(p, room, models);
  },
  async greenhouse(p, room) {
    // Two long beds along the long walls, with a path down the middle.
    const alongX = room.w >= room.d;
    const len = (alongX ? room.w : room.d) - 0.8;
    const depth = Math.min(1.0, ((alongX ? room.d : room.w) - 0.9) / 2);
    if (len < 1 || depth < 0.4) return;
    for (const side of (alongX ? ["n", "s"] : ["w", "e"]) as Side[]) {
      const bed = planterBed(len, depth);
      bed.userData.kind = "planter";
      p.againstWall(bed, side, len, depth, 0.5);
    }
  },
  async commons(p, _room, models) {
    await diningSet(p, models, 8, true);
    await wallItem(p, models, "sofa_large", null, [2.7, 1.1, 0.95]);
    await wallItem(p, models, "masonry_heater", null, [1.2, 2.4, 1.3], undefined, "corner");
    await wallItem(p, models, "bookshelf", null, [1.4, 2.0, 0.6], undefined, "corner");
    await wallItem(p, models, "plant", null, [0.7, 0.8, 0.7], undefined, "corner");
  },
  async hall(p, _room, models) {
    await wallItem(p, models, "bench", null, [1.2, 0.9, 0.5]);
  },
};
