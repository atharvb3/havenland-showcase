import * as THREE from "three";
import { deriveWalls, isExterior, sideSegment, type BuildingPlan } from "../building/plan";

/**
 * Walk inside a building at eye height (Phase 7): drag to look around, WASD or the arrow keys
 * to walk (Shift to hurry), Esc to leave. Walls stop you; doorways and glass doors let you
 * through, so you can walk out into the land and back in.
 *
 * Works in the building's own frame (plan metres, origin at the footprint centre, x east,
 * z south, floor at y = 0) and places the camera through the building's world transform, so
 * it follows wherever the building stands and however it's turned.
 */

const EYE = 1.6;
const BODY = 0.25; // how close you can get to a wall
const WALK = 1.4; // m/s
const RUN = 3.2;
const LOOK = 0.0035; // radians per pixel dragged

interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Solid wall pieces (everything but door and glass-door gaps), grown by the body radius. */
export function wallBoxes(plan: BuildingPlan): Box[] {
  const boxes: Box[] = [];
  const W = plan.width / 2;
  const D = plan.depth / 2;
  for (const w of deriveWalls(plan)) {
    const t = w.thickness / 2 + BODY;
    const solid: [number, number][] = [];
    let cursor = w.from;
    for (const o of w.openings) {
      if (o.type === "window") continue;
      solid.push([cursor, w.from + o.start]);
      cursor = w.from + o.end;
    }
    solid.push([cursor, w.to]);
    for (const [a, b] of solid) {
      if (b - a < 0.01) continue;
      // Grown along the wall too, so a doorway narrows by 2 x BODY (0.9 m → 0.4 m to pass).
      if (w.orient === "h") {
        boxes.push({ x0: a - W - BODY, x1: b - W + BODY, z0: w.at - D - t, z1: w.at - D + t });
      } else {
        boxes.push({ x0: w.at - W - t, x1: w.at - W + t, z0: a - D - BODY, z1: b - D + BODY });
      }
    }
  }
  return boxes;
}

const inside = (b: Box, x: number, z: number) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;

/**
 * Where to stand on entering: just inside the front door (the main room's outside door, a
 * glass door first), facing into the room, as if you'd just walked in. Without an outside
 * door, the middle of the main room.
 */
export function entryPoint(plan: BuildingPlan): { x: number; z: number; yaw: number } {
  const rank = [
    "living",
    "commons",
    "kitchen",
    "dining",
    "workshop",
    "greenhouse",
    "hall",
    "garage",
  ];
  const score = (type: string) => (rank.indexOf(type) < 0 ? rank.length : rank.indexOf(type));
  const W = plan.width / 2;
  const D = plan.depth / 2;
  const doors = plan.openings
    .filter((o) => o.type !== "window")
    .map((o) => ({ o, room: plan.rooms.find((r) => r.id === o.room) }))
    .filter(({ o, room }) => room && isExterior(plan, sideSegment(room, o.side)))
    .sort(
      (a, b) =>
        score(a.room!.type) - score(b.room!.type) ||
        (a.o.type === "glass_door" ? 0 : 1) - (b.o.type === "glass_door" ? 0 : 1),
    );
  const front = doors[0];
  if (front) {
    const { o, room } = front;
    const seg = sideSegment(room!, o.side);
    const mid = seg.from + o.offset + o.width / 2;
    const step = Math.min(1.2, (o.side === "n" || o.side === "s" ? room!.d : room!.w) / 2);
    // yaw: 0 faces north (-z), PI south, -PI/2 east, PI/2 west. Face away from the door's wall.
    if (o.side === "s") return { x: mid - W, z: seg.at - step - D, yaw: 0 };
    if (o.side === "n") return { x: mid - W, z: seg.at + step - D, yaw: Math.PI };
    if (o.side === "e") return { x: seg.at - step - W, z: mid - D, yaw: Math.PI / 2 };
    return { x: seg.at + step - W, z: mid - D, yaw: -Math.PI / 2 };
  }
  const room = [...plan.rooms].sort((a, b) => score(a.type) - score(b.type))[0];
  return { x: room.x + room.w / 2 - W, z: room.y + room.d / 2 - D, yaw: Math.PI };
}

export class WalkMode {
  private x: number;
  private z: number;
  private yaw: number;
  private pitch = -0.05;
  private readonly keys = new Set<string>();
  private readonly boxes: Box[];
  private dragging: { x: number; y: number } | null = null;
  private last = performance.now();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement,
    private readonly building: THREE.Object3D,
    plan: BuildingPlan,
    private readonly onExit: () => void,
  ) {
    this.boxes = wallBoxes(plan);
    const start = entryPoint(plan);
    this.x = start.x;
    this.z = start.z;
    this.yaw = start.yaw;
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.camera.near = 0.05;
    this.camera.updateProjectionMatrix();
  }

  /** The eye in world space, e.g. for the sun's shadow box to follow. */
  readonly eye = new THREE.Vector3();

  update() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const k = this.keys;
    const fwd =
      (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const side =
      (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
    if (fwd || side) {
      const speed = (k.has("shift") ? RUN : WALK) * dt;
      const len = Math.hypot(fwd, side);
      // yaw = 0 looks toward -z (north); +x is to the right of that.
      const dx = (-Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * side) / len;
      const dz = (-Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * side) / len;
      this.step(dx * speed, dz * speed);
    }
    const local = new THREE.Vector3(this.x, EYE, this.z);
    const ahead = new THREE.Vector3(
      this.x - Math.sin(this.yaw) * Math.cos(this.pitch),
      EYE + Math.sin(this.pitch),
      this.z - Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    this.building.updateMatrixWorld();
    this.eye.copy(this.building.localToWorld(local));
    this.camera.position.copy(this.eye);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.building.localToWorld(ahead));
  }

  /** Move, sliding along walls: each axis is tried on its own. */
  private step(dx: number, dz: number) {
    if (!this.boxes.some((b) => inside(b, this.x + dx, this.z))) this.x += dx;
    if (!this.boxes.some((b) => inside(b, this.x, this.z + dz))) this.z += dz;
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = { x: e.clientX, y: e.clientY };
  };

  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.yaw += (e.clientX - this.dragging.x) * LOOK;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - (e.clientY - this.dragging.y) * LOOK,
      -1.2,
      1.2,
    );
    this.dragging = { x: e.clientX, y: e.clientY };
  };

  private onUp = () => {
    this.dragging = null;
  };

  private onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    if (e.key === "Escape") {
      this.onExit();
      return;
    }
    this.keys.add(e.key.toLowerCase());
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onBlur = () => this.keys.clear();
}
