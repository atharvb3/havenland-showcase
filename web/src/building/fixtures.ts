import {
  clearRect,
  levelPlans,
  type BuildingPlan,
  type Furnishing,
  type Room,
  type RoomType,
} from "./plan";

/**
 * Furniture and fixtures a person can place by hand: what each kind is, its usual size, and
 * which can be stretched. The kinds match the 3D models (furnish.ts): library keys where a
 * Poly Haven model exists, "-procedural" pieces drawn in code otherwise.
 */
export interface FixtureKind {
  label: string;
  /** Plan label, a word or two. */
  short: string;
  w: number;
  d: number;
  /** Height, m: for windows (only what's lower than the sill goes under one). */
  h: number;
  /** Width can be set (a counter's run, a bed's size). */
  stretch?: [number, number];
  /** Rooms it usually goes in, for the add menu's order. */
  rooms: RoomType[];
}

export const FIXTURES: Record<string, FixtureKind> = {
  kitchen_run: { label: "Kitchen counter, sink and cooktop", short: "Counter", w: 2.4, d: 0.62, h: 0.9, stretch: [1.2, 6], rooms: ["kitchen", "living"] },
  "fridge-procedural": { label: "Fridge", short: "Fridge", w: 0.7, d: 0.68, h: 1.85, rooms: ["kitchen", "living"] },
  "toilet-procedural": { label: "Toilet", short: "WC", w: 0.42, d: 0.7, h: 0.8, rooms: ["bath"] },
  "vanity-procedural": { label: "Basin vanity", short: "Basin", w: 0.82, d: 0.5, h: 0.85, stretch: [0.6, 1.8], rooms: ["bath"] },
  "shower-procedural": { label: "Shower, 36 × 36 in", short: "Shower", w: 0.92, d: 0.92, h: 2.05, rooms: ["bath"] },
  "tub-procedural": { label: "Bathtub, 60 × 30 in", short: "Tub", w: 1.524, d: 0.762, h: 0.55, rooms: ["bath"] },
  "bed-procedural": { label: "Bed", short: "Bed", w: 1.72, d: 2.1, h: 1.0, stretch: [1.07, 2.05], rooms: ["bedroom"] },
  nightstand: { label: "Nightstand", short: "NS", w: 0.5, d: 0.5, h: 0.6, rooms: ["bedroom"] },
  cabinet: { label: "Wardrobe or dresser", short: "Dresser", w: 1.2, d: 0.55, h: 0.9, rooms: ["bedroom"] },
  sofa: { label: "Sofa", short: "Sofa", w: 2.0, d: 0.9, h: 0.8, rooms: ["living", "commons"] },
  armchair: { label: "Armchair", short: "Chair", w: 0.8, d: 0.9, h: 1.0, rooms: ["living"] },
  coffee_table: { label: "Coffee table", short: "Table", w: 1.1, d: 0.6, h: 0.45, rooms: ["living"] },
  dining_table: { label: "Dining table", short: "Table", w: 1.4, d: 0.8, h: 0.75, rooms: ["dining", "kitchen", "living"] },
  dining_chair: { label: "Chair", short: "Ch", w: 0.45, d: 0.45, h: 0.9, rooms: ["dining", "kitchen"] },
  desk: { label: "Desk", short: "Desk", w: 1.2, d: 0.6, h: 0.75, rooms: ["office", "bedroom"] },
  bookshelf: { label: "Bookshelf", short: "Shelf", w: 1.4, d: 0.4, h: 2.0, rooms: ["living", "office"] },
  "workbench-procedural": { label: "Workbench", short: "Bench", w: 2.0, d: 0.75, h: 0.9, rooms: ["workshop", "garage"] },
  steel_shelves: { label: "Steel shelves", short: "Shelves", w: 1.1, d: 0.5, h: 2.1, rooms: ["storage", "utility", "garage", "workshop"] },
  bench: { label: "Bench", short: "Bench", w: 1.2, d: 0.5, h: 0.5, rooms: ["hall"] },
  rug: { label: "Rug", short: "Rug", w: 2.2, d: 1.6, h: 0.01, rooms: ["living", "bedroom"] },
  plant: { label: "House plant", short: "Plant", w: 0.6, d: 0.6, h: 0.8, rooms: ["living"] },
  planter: { label: "Planting bed", short: "Bed", w: 3, d: 1, h: 0.5, stretch: [1, 12], rooms: ["greenhouse"] },
}; // prettier-ignore

/** The kind's entry, or a plain box for a kind this version doesn't list. */
export const fixtureKind = (kind: string): FixtureKind =>
  FIXTURES[kind] ?? {
    label: kind.replace(/[-_]/g, " "),
    short: kind.slice(0, 6),
    w: 0.6,
    d: 0.6,
    h: 0.9,
    rooms: [],
  };

/** The rectangle a placed piece covers on the plan (its turn swaps width and depth). */
export function footprintOf(f: Pick<Furnishing, "x" | "y" | "w" | "d" | "rot">) {
  const quarter = Math.round(f.rot / (Math.PI / 2));
  const turned = Math.abs(quarter) % 2 === 1;
  const [w, d] = turned ? [f.d, f.w] : [f.w, f.d];
  return { x0: f.x - w / 2, y0: f.y - d / 2, x1: f.x + w / 2, y1: f.y + d / 2 };
}

/** The room whose rectangle holds a point, for a piece moved across a wall. */
export const roomAt = (plan: BuildingPlan, x: number, y: number): Room | undefined =>
  plan.rooms.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.d);

/** A new piece of a kind in a room: centred, facing south. */
export function newFurnishing(kind: string, room: Room, plan: BuildingPlan): Furnishing {
  const k = fixtureKind(kind);
  const c = clearRect(plan, room);
  return {
    id: Math.random().toString(36).slice(2, 10),
    kind,
    room: room.id,
    x: c.x + c.w / 2,
    y: c.y + c.d / 2,
    w: k.w,
    d: k.d,
    rot: 0,
  };
}

// --- checks on placed fixtures ---------------------------------------------------------------

/** IRC R307.1 / Figure R307.2: a toilet's centre 15 in from a side wall or fixture, 21 in clear in front. */
export const TOILET_SIDE_M = 0.381;
export const TOILET_FRONT_M = 0.533;
/** IRC P2708.1: a shower at least 30 in across inside (900 in²). */
export const SHOWER_MIN_M = 0.762;
/** NEC 210.52(C)(1): counter receptacles so no point is more than 24 in from one: one per 4 ft. */
export const COUNTER_SPACING_M = 1.219;

/** Counter receptacles a room's placed counters need (NEC 210.52(C)), and the GFI ones. */
export function counterReceptacles(plan: BuildingPlan, roomId: string): number {
  return (plan.furniture ?? [])
    .filter((f) => f.room === roomId && f.kind === "kitchen_run" && f.w >= 0.305)
    .reduce((s, f) => s + Math.max(1, Math.ceil(f.w / COUNTER_SPACING_M)), 0);
}

/**
 * Warnings for placed fixtures, floor by floor: a toilet without its side and front room, a
 * shower under 30 in, a piece outside its room or over another.
 */
export function fixtureWarnings(plan: BuildingPlan): string[] {
  const out: string[] = [];
  const levels = levelPlans(plan);
  levels.forEach((lv, k) => {
    const items = lv.furniture ?? [];
    if (!items.length) return;
    const pre = levels.length > 1 ? `${k === 0 ? "Ground floor" : `Floor ${k + 1}`}: ` : "";
    for (const f of items) {
      const room = lv.rooms.find((r) => r.id === f.room);
      const kind = fixtureKind(f.kind);
      if (!room) continue;
      const c = clearRect(lv, room);
      const r = footprintOf(f);
      if (r.x0 < c.x - 0.02 || r.y0 < c.y - 0.02 || r.x1 > c.x + c.w + 0.02 || r.y1 > c.y + c.d + 0.02)
        out.push(`${pre}${room.name}: the ${kind.label.toLowerCase()} runs past the walls`);
      if (f.kind === "shower-procedural" && Math.min(f.w, f.d) < SHOWER_MIN_M)
        out.push(`${pre}${room.name}: the shower is under 30 in across inside (IRC P2708.1)`);
      if (f.kind === "toilet-procedural") {
        // Its facing: the front is the +y side turned by rot.
        const q = ((Math.round(f.rot / (Math.PI / 2)) % 4) + 4) % 4; // 0 S, 1 E, 2 N, 3 W
        const others = items.filter((o) => o.id !== f.id && o.room === f.room && o.kind !== "rug").map(footprintOf);
        const across = q % 2 === 0 ? "x" : "y";
        // Clear distance from the toilet's centre line to the nearest wall or fixture each side.
        const side = (dir: -1 | 1) => {
          let wall = across === "x" ? (dir < 0 ? f.x - c.x : c.x + c.w - f.x) : dir < 0 ? f.y - c.y : c.y + c.d - f.y;
          for (const o of others) {
            const overlapsAlong = across === "x" ? o.y0 < r.y1 && o.y1 > r.y0 : o.x0 < r.x1 && o.x1 > r.x0;
            if (!overlapsAlong) continue;
            const gap = across === "x" ? (dir < 0 ? f.x - o.x1 : o.x0 - f.x) : dir < 0 ? f.y - o.y1 : o.y0 - f.y;
            if (gap >= 0) wall = Math.min(wall, gap);
          }
          return wall;
        };
        if (Math.min(side(-1), side(1)) < TOILET_SIDE_M - 0.005)
          out.push(`${pre}${room.name}: the toilet needs 15 in from its centre to a wall or fixture each side (IRC R307.1)`);
        // In front: from the toilet's front edge to the wall or the nearest fixture it faces.
        const dx = q === 1 ? 1 : q === 3 ? -1 : 0;
        const dy = q === 0 ? 1 : q === 2 ? -1 : 0;
        const edge = dy > 0 ? r.y1 : dy < 0 ? r.y0 : dx > 0 ? r.x1 : r.x0;
        let front = dy > 0 ? c.y + c.d - edge : dy < 0 ? edge - c.y : dx > 0 ? c.x + c.w - edge : edge - c.x;
        for (const o of others) {
          const inLane = dy !== 0 ? o.x0 < r.x1 && o.x1 > r.x0 : o.y0 < r.y1 && o.y1 > r.y0;
          if (!inLane) continue;
          const gap = dy > 0 ? o.y0 - edge : dy < 0 ? edge - o.y1 : dx > 0 ? o.x0 - edge : edge - o.x1;
          if (gap >= -0.01) front = Math.min(front, gap);
        }
        if (front < TOILET_FRONT_M - 0.005)
          out.push(`${pre}${room.name}: the toilet needs 21 in clear in front (IRC R307.1)`);
      }
    }
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a.kind === "rug" || b.kind === "rug" || a.room !== b.room) continue;
        const ra = footprintOf(a);
        const rb = footprintOf(b);
        if (ra.x0 < rb.x1 - 0.02 && rb.x0 < ra.x1 - 0.02 && ra.y0 < rb.y1 - 0.02 && rb.y0 < ra.y1 - 0.02) {
          const room = lv.rooms.find((r) => r.id === a.room);
          out.push(`${pre}${room?.name ?? "A room"}: the ${fixtureKind(a.kind).label.toLowerCase()} and ${fixtureKind(b.kind).label.toLowerCase()} overlap`);
        }
      }
  });
  return out;
} // prettier-ignore
