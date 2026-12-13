/**
 * Building plans (Phase 7): the single source of truth for a building's 3D model and blueprint.
 *
 * A plan is a rectangular footprint (width x depth, metres) split into rectangular rooms.
 * Plan coordinates: origin at the footprint's north-west corner, x runs east, y runs south.
 * Doors and windows are anchored to a room side, so they survive room edits. Walls are never
 * stored: they're derived from the rooms (footprint edges = exterior walls, shared room edges
 * = interior walls).
 */

import { fixtureWarnings } from "./fixtures";
import { dormerProblem } from "./roof";

export type RoomType =
  | "living"
  | "kitchen"
  | "dining"
  | "bedroom"
  | "bath"
  | "hall"
  | "office"
  | "storage"
  | "utility"
  | "workshop"
  | "greenhouse"
  | "commons"
  | "stair"
  | "garage";

export const ROOM_TYPES: RoomType[] = [
  "living",
  "kitchen",
  "dining",
  "bedroom",
  "bath",
  "hall",
  "office",
  "storage",
  "utility",
  "workshop",
  "greenhouse",
  "commons",
  "stair",
  "garage",
];

export type Side = "n" | "s" | "e" | "w";
export type OpeningType = "door" | "window" | "glass_door" | "garage_door";
export type RoofType = "gable" | "hip" | "shed" | "flat";

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  x: number;
  y: number;
  w: number;
  d: number;
}

export interface Opening {
  id: string;
  type: OpeningType;
  room: string;
  side: Side;
  /** Metres from the side's start: its west end for n/s sides, its north end for e/w sides. */
  offset: number;
  width: number;
  height: number;
  /** Height of the bottom above the floor (0 for doors). */
  sill: number;
  /**
   * Hinged doors: which jamb the hinges are on, the side's start (west or north; the default)
   * or its end. Other openings ignore it.
   */
  hinge?: "start" | "end" | null;
}

/**
 * US stock door sizes in metres, to the millimetre (nominal, the leaf; the rough opening is
 * the builder's): hinged doors 2′-6″, 2′-8″ and 3′-0″ wide, sliding glass doors 5′-0″, 6′-0″
 * and 8′-0″, all 6′-8″ high. Mirrored in api/app/plans.py.
 */
export const STOCK_DOORS = {
  height: 2.032,
  door: [0.762, 0.813, 0.914],
  glass_door: [1.524, 1.829, 2.438],
  /** Overhead sectional garage doors: 8′, 9′ and 16′ wide, 7′-0″ high. */
  garage_door: [2.438, 2.743, 4.877],
  garageHeight: 2.134,
} as const;

/** Whether a hinged door's hinges are on the side's end (east or south) jamb. */
export const hingedAtEnd = (o: Pick<Opening, "type" | "hinge">): boolean =>
  o.type === "door" && o.hinge === "end";

export interface Roof {
  type: RoofType;
  pitch_deg: number;
  /** The ridge runs along plan x or plan y (gable/hip); a shed roof slopes down toward +y if "x". */
  ridge: "x" | "y";
  overhang: number;
  /** Dormers out of a gable roof's slopes (see roof.ts dormerFaces). */
  dormers?: Dormer[] | null;
}

/**
 * A dormer on a gable roof: on the slope that faces `side` (n or s under a ridge along x, e or
 * w under one along y), its front wall flush with the wall below and rising `front` metres
 * over the wall top, `width` wide, centred `offset` metres along that wall from its west (or
 * north) end. A shed dormer's roof slopes back gently to the main roof; a gable dormer has
 * its own ridge, at the main roof's pitch. Each has a window in its front wall.
 */
export interface Dormer {
  id: string;
  kind: "shed" | "gable";
  side: Side;
  offset: number;
  width: number;
  front: number;
}

export interface Materials {
  exterior: string;
  roof: string;
  floor: string;
  trim: string;
}

/**
 * A basement under the footprint: its floor `depth` metres below the highest ground under the
 * building (the ground floor sits just above that ground). Rooms aren't laid out in it yet.
 */
export interface Basement {
  depth: number;
}
export const BASEMENT = { min: 1.5, max: 4, standard: 2.4 } as const;

/**
 * A piece of furniture or a fixture placed by hand: its kind (see fixtures.ts), the room it's
 * in, its centre on the plan (m), its own width (along its front) and depth, and its turn:
 * 0 faces south (+y), π/2 faces east, π north, −π/2 west.
 */
export interface Furnishing {
  id: string;
  kind: string;
  room: string;
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
}

/** An upper floor: rooms tiling the same footprint, and their doors and windows. */
export interface Floor {
  rooms: Room[];
  openings: Opening[];
  /** Furniture placed by hand; absent: furnished automatically from the rooms. */
  furniture?: Furnishing[] | null;
}

export interface BuildingPlan {
  version: 1;
  name: string;
  width: number;
  depth: number;
  wall_height: number;
  /** The ground floor's rooms and openings. */
  rooms: Room[];
  openings: Opening[];
  /** Upper floors, bottom up (floors[0] is the second storey). Absent or empty: one storey. */
  floors?: Floor[];
  roof: Roof;
  materials: Materials;
  /** A basement under it, if it has one. */
  basement?: Basement | null;
  /** The ground floor's furniture placed by hand; absent: furnished automatically. */
  furniture?: Furnishing[] | null;
}

// --- Storeys -------------------------------------------------------------------------------

/** Floor structure between storeys, metres: 2×10 joists, subfloor and the ceiling below. */
export const FLOOR_DEPTH = 0.3;
/** At most three storeys (the ground floor and two more). */
export const MAX_UPPER_FLOORS = 2;

export const storeys = (p: BuildingPlan) => 1 + (p.floors?.length ?? 0);
/** Floor to floor, metres. */
export const storeyHeight = (p: BuildingPlan) => p.wall_height + FLOOR_DEPTH;
/** A floor's finished level above the ground floor's, metres. */
export const levelElevation = (p: BuildingPlan, level: number) => level * storeyHeight(p);
/** Where the roof sits: the top of the top floor's walls, above the ground floor, metres. */
export const eaveHeight = (p: BuildingPlan) => levelElevation(p, storeys(p) - 1) + p.wall_height;
export const floorName = (level: number) => (level === 0 ? "Ground floor" : `Floor ${level + 1}`);

/**
 * One floor of the building as a single-storey plan (same footprint, walls, roof and
 * materials), for the parts that draw or measure a floor at a time. Level 0 is the ground.
 */
export function levelPlan(p: BuildingPlan, level: number): BuildingPlan {
  if (!p.floors?.length) return p;
  if (level === 0) return { ...p, floors: undefined };
  const f = p.floors[level - 1];
  return { ...p, rooms: f.rooms, openings: f.openings, furniture: f.furniture, floors: undefined };
}

export const levelPlans = (p: BuildingPlan) =>
  Array.from({ length: storeys(p) }, (_, k) => levelPlan(p, k));

/** Every room on every floor. */
export const allRooms = (p: BuildingPlan) => levelPlans(p).flatMap((v) => v.rooms ?? []);

/** Gross floor area of all storeys, to the outside face of the walls, m². */
export function grossFloorArea(p: BuildingPlan): number {
  const out = outsideSize(p);
  return out.w * out.d * storeys(p);
}

/**
 * IRC R311.7.5 stairs: risers at most 7¾″ (0.197 m), treads at least 10″ (0.254 m), at least
 * 36″ (0.914 m) wide. How many risers a floor-to-floor rise takes, and the straight run.
 */
export const STAIR = { maxRiser: 0.1969, minTread: 0.254, minWidth: 0.914 } as const;
export function stairFlight(p: BuildingPlan) {
  const rise = storeyHeight(p);
  const risers = Math.ceil(rise / STAIR.maxRiser - 1e-9);
  return {
    rise,
    risers,
    riser: rise / risers,
    tread: STAIR.minTread,
    run: (risers - 1) * STAIR.minTread,
  };
}

export const EXTERIOR_WALL = 0.2;
/** Margin around the footprint in the blueprint drawing, metres (overlays share its viewBox). */
export const BLUEPRINT_MARGIN = 1.6;
export const INTERIOR_WALL = 0.1;
const EPS = 0.01;

// --- Geometry helpers ----------------------------------------------------------------------

/** A room side as an absolute segment: horizontal ("h", at y) or vertical ("v", at x). */
export interface Segment {
  orient: "h" | "v";
  at: number;
  from: number;
  to: number;
}

export function sideSegment(room: Room, side: Side): Segment {
  switch (side) {
    case "n":
      return { orient: "h", at: room.y, from: room.x, to: room.x + room.w };
    case "s":
      return { orient: "h", at: room.y + room.d, from: room.x, to: room.x + room.w };
    case "w":
      return { orient: "v", at: room.x, from: room.y, to: room.y + room.d };
    case "e":
      return { orient: "v", at: room.x + room.w, from: room.y, to: room.y + room.d };
  }
}

export const sideLength = (room: Room, side: Side) =>
  side === "n" || side === "s" ? room.w : room.d;

/** Half the thickness of the wall on a room side: how far in from the side's line its face is. */
export function wallInset(plan: BuildingPlan, room: Room, side: Side): number {
  return (isExterior(plan, sideSegment(room, side)) ? EXTERIOR_WALL : INTERIOR_WALL) / 2;
}

/**
 * A room's clear inside rectangle, between the faces of its walls. Rooms are stored to the
 * wall centrelines; schedules and labels give the clear (net) size, as a plan reviewer
 * measures it.
 */
export function clearRect(plan: BuildingPlan, room: Room) {
  const n = wallInset(plan, room, "n");
  const s = wallInset(plan, room, "s");
  const w = wallInset(plan, room, "w");
  const e = wallInset(plan, room, "e");
  return { x: room.x + w, y: room.y + n, w: mm(room.w - w - e), d: mm(room.d - n - s) };
}

export const netRoomArea = (plan: BuildingPlan, room: Room) => {
  const c = clearRect(plan, room);
  return c.w * c.d;
};

/**
 * The footprint to the outside face of the exterior walls. Plan width and depth run to the
 * wall centrelines, and the 200 mm exterior walls are centred on them, so the outside is
 * 100 mm bigger on every side. Overall dimensions, gross floor area, the slab, site plans and
 * setbacks all use this.
 */
export function outsideSize(plan: BuildingPlan) {
  return { w: plan.width + EXTERIOR_WALL, d: plan.depth + EXTERIOR_WALL };
}

export function isExterior(plan: BuildingPlan, seg: Segment): boolean {
  if (seg.orient === "h") return near(seg.at, 0) || near(seg.at, plan.depth);
  return near(seg.at, 0) || near(seg.at, plan.width);
}

const near = (a: number, b: number) => Math.abs(a - b) < EPS;
/** Round to the millimetre (plans are edited in cm steps; this hides float noise). */
export const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Where an opening sits, as an interval on a wall line. */
export function openingSpan(plan: BuildingPlan, o: Opening) {
  const room = plan.rooms.find((r) => r.id === o.room);
  if (!room) return null;
  const seg = sideSegment(room, o.side);
  return { ...seg, from: seg.from + o.offset, to: seg.from + o.offset + o.width };
}

// --- Walls ---------------------------------------------------------------------------------

export interface WallOpening {
  id: string;
  type: OpeningType;
  /** Along the wall, measured from the wall's start (same axis as the wall). */
  start: number;
  end: number;
  sill: number;
  head: number;
}

export interface Wall {
  id: string;
  orient: "h" | "v";
  at: number;
  /** The wall's line, between the centrelines of the walls at its ends. */
  from: number;
  to: number;
  /**
   * Where the wall's body starts and ends along its line: the north and south walls run past
   * the corners to the outside faces, the east and west walls fit between them, and interior
   * walls stop at the face of the wall they meet (so nothing overlaps or crosses).
   */
  solidFrom: number;
  solidTo: number;
  exterior: boolean;
  thickness: number;
  openings: WallOpening[];
}

/** Exterior walls are the footprint's four edges; interior walls are merged shared room edges. */
export function deriveWalls(plan: BuildingPlan): Wall[] {
  const t = EXTERIOR_WALL / 2;
  const walls: Wall[] = [
    { id: "ext-n", orient: "h", at: 0, from: 0, to: plan.width, solidFrom: -t, solidTo: plan.width + t, exterior: true, thickness: EXTERIOR_WALL, openings: [] },
    { id: "ext-s", orient: "h", at: plan.depth, from: 0, to: plan.width, solidFrom: -t, solidTo: plan.width + t, exterior: true, thickness: EXTERIOR_WALL, openings: [] },
    { id: "ext-w", orient: "v", at: 0, from: 0, to: plan.depth, solidFrom: t, solidTo: plan.depth - t, exterior: true, thickness: EXTERIOR_WALL, openings: [] },
    { id: "ext-e", orient: "v", at: plan.width, from: 0, to: plan.depth, solidFrom: t, solidTo: plan.depth - t, exterior: true, thickness: EXTERIOR_WALL, openings: [] },
  ]; // prettier-ignore

  // Interior: every room side not on the footprint edge, merged per line.
  const lines = new Map<string, { orient: "h" | "v"; at: number; spans: [number, number][] }>();
  for (const room of plan.rooms) {
    for (const side of ["n", "s", "e", "w"] as Side[]) {
      const seg = sideSegment(room, side);
      if (isExterior(plan, seg)) continue;
      const key = `${seg.orient}:${seg.at.toFixed(3)}`;
      const line = lines.get(key) ?? { orient: seg.orient, at: seg.at, spans: [] };
      line.spans.push([seg.from, seg.to]);
      lines.set(key, line);
    }
  }
  for (const line of lines.values()) {
    line.spans.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of line.spans) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    merged.forEach(([a, b], i) =>
      walls.push({
        id: `int-${line.orient}-${line.at.toFixed(2)}-${i}`,
        orient: line.orient,
        at: line.at,
        from: a,
        to: b,
        solidFrom: a,
        solidTo: b,
        exterior: false,
        thickness: INTERIOR_WALL,
        openings: [],
      }),
    );
  }

  for (const o of plan.openings) {
    const span = openingSpan(plan, o);
    if (!span) continue;
    const wall = walls.find(
      (w) =>
        w.orient === span.orient &&
        near(w.at, span.at) &&
        span.from >= w.from - EPS &&
        span.to <= w.to + EPS,
    );
    // Two rooms share an interior door; only add it once.
    if (
      !wall ||
      wall.openings.some(
        (x) => near(x.start, span.from - wall.from) && near(x.end, span.to - wall.from),
      )
    ) {
      continue;
    }
    wall.openings.push({
      id: o.id,
      type: o.type,
      start: mm(span.from - wall.from),
      end: mm(span.to - wall.from),
      sill: o.sill,
      head: o.sill + o.height,
    });
  }
  for (const w of walls) w.openings.sort((a, b) => a.start - b.start);

  // Interior walls stop at the face of the wall they run into (a T-junction).
  for (const w of walls) {
    if (w.exterior) continue;
    const meets = (end: number) =>
      walls.find(
        (o) =>
          o !== w &&
          o.orient !== w.orient &&
          near(o.at, end) &&
          w.at > o.from - EPS &&
          w.at < o.to + EPS,
      );
    w.solidFrom = mm(w.from + (meets(w.from)?.thickness ?? 0) / 2);
    w.solidTo = mm(w.to - (meets(w.to)?.thickness ?? 0) / 2);
  }
  return walls;
}

/** The pieces of a wall's body between its openings, as [from, to] along the wall's line. */
export function wallPieces(w: Wall, full = false): [number, number][] {
  const out: [number, number][] = [];
  let cursor = w.solidFrom;
  const gaps = full ? [] : w.openings.map((o) => [w.from + o.start, w.from + o.end]);
  for (const [a, b] of [...gaps, [w.solidTo, w.solidTo]]) {
    if (a - cursor > 0.005) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  return out;
}

// --- Validation ----------------------------------------------------------------------------

export function validatePlan(plan: BuildingPlan): string[] {
  const dormers = (plan.roof.dormers ?? []).flatMap((d) => {
    const why = dormerProblem(plan, d);
    return why ? [`Dormer at ${d.offset.toFixed(1)} m on the ${d.side} side: ${why}`] : [];
  });
  return [...validateLevels(plan), ...dormers];
}

function validateLevels(plan: BuildingPlan): string[] {
  const levels = levelPlans(plan);
  if (levels.length === 1) return checkLevel(plan, false);
  const errors: string[] = [];
  if (levels.length > 1 + MAX_UPPER_FLOORS) errors.push(`At most ${1 + MAX_UPPER_FLOORS} storeys`);
  levels.forEach((v, k) => {
    errors.push(...checkLevel(v, k > 0).map((e) => `${floorName(k)}: ${e}`));
    if (k === 0) return;
    const below = levels[k - 1].rooms.filter((r) => r.type === "stair");
    const here = v.rooms.filter((r) => r.type === "stair");
    if (!below.length) {
      errors.push(`${floorName(k - 1)} needs a stair room to reach ${floorName(k).toLowerCase()}`);
    } else if (!here.length) {
      errors.push(`${floorName(k)} needs a stair room where the stair arrives`);
    } else if (!here.some((a) => below.some((b) => overlapArea(a, b) > 1))) {
      errors.push(`${floorName(k)}'s stair room isn't over the stair below`);
    }
  });
  return errors;
}

export function overlapArea(a: Room, b: Room) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/** One floor's rules. An upper floor is entered by its stair, not from outside. */
function checkLevel(plan: BuildingPlan, upper: boolean): string[] {
  const errors: string[] = [];
  const { width, depth, wall_height } = plan;
  if (!upper) {
    if (!(width >= 2 && width <= 40)) errors.push(`Width ${width} m must be 2-40 m`);
    if (!(depth >= 2 && depth <= 40)) errors.push(`Depth ${depth} m must be 2-40 m`);
    if (!(wall_height >= 2.2 && wall_height <= 6))
      errors.push(`Wall height ${wall_height} m must be 2.2-6 m`);
  }
  if (!plan.rooms.length) errors.push("A building needs at least one room");

  const ids = new Set<string>();
  for (const r of plan.rooms) {
    if (ids.has(r.id)) errors.push(`Duplicate room id ${r.id}`);
    ids.add(r.id);
    if (r.w < 1.2 - EPS || r.d < 1.2 - EPS) errors.push(`${r.name} is too narrow (min 1.2 m)`);
    if (r.x < -EPS || r.y < -EPS || r.x + r.w > width + EPS || r.y + r.d > depth + EPS) {
      errors.push(`${r.name} sticks out of the footprint`);
    }
  }
  for (let i = 0; i < plan.rooms.length; i++) {
    for (let j = i + 1; j < plan.rooms.length; j++) {
      const a = plan.rooms[i];
      const b = plan.rooms[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
      if (ox > EPS && oy > EPS) errors.push(`${a.name} overlaps ${b.name}`);
    }
  }
  const area = plan.rooms.reduce((s, r) => s + r.w * r.d, 0);
  if (Math.abs(area - width * depth) > 0.02 * width * depth + EPS) {
    errors.push(
      `Rooms cover ${area.toFixed(1)} m² of the ${(width * depth).toFixed(1)} m² footprint; they must fill it`,
    );
  }

  for (const o of plan.openings) {
    const room = plan.rooms.find((r) => r.id === o.room);
    if (!room) {
      errors.push(`Opening ${o.id} is on a missing room`);
      continue;
    }
    const kind = o.type.replace("_", " ");
    const len = sideLength(room, o.side);
    if (!(o.width >= MIN_OPENING - EPS) || !(o.height >= MIN_OPENING - EPS)) {
      errors.push(
        `The ${kind} on ${room.name}'s ${SIDE_NAME[o.side]} wall is too small (min ${MIN_OPENING} m wide and high)`,
      );
    }
    if (!(o.sill >= -EPS)) {
      errors.push(`The ${kind} on ${room.name}'s ${SIDE_NAME[o.side]} wall starts below the floor`);
    }
    if (o.offset < 0.1 - EPS || o.offset + o.width > len - 0.1 + EPS) {
      errors.push(`The ${kind} on ${room.name}'s ${o.side} side doesn't fit`);
    }
    if (o.sill + o.height > wall_height - 0.1 + EPS) {
      errors.push(`The ${kind} on ${room.name} is taller than the wall`);
    }
    const exterior = isExterior(plan, sideSegment(room, o.side));
    if (o.type !== "door" && !exterior) {
      errors.push(`${room.name} has a ${kind} on an inside wall`);
    }
    if (o.type === "garage_door" && upper) {
      errors.push(`${room.name} has a garage door off the ground floor`);
    }
    if (o.type === "garage_door" && o.sill > EPS) {
      errors.push(`The garage door on ${room.name} must start at the floor`);
    }
  }

  // Openings on the same wall line can't overlap. The one exception is a door both rooms list:
  // the same span, so it's one door (deriveWalls keeps it once).
  const spans = plan.openings.flatMap((o) => {
    const span = openingSpan(plan, o);
    const room = plan.rooms.find((r) => r.id === o.room);
    return span && room ? [{ o, span, room }] : [];
  });
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i];
      const b = spans[j];
      if (a.span.orient !== b.span.orient || !near(a.span.at, b.span.at)) continue;
      const overlap = Math.min(a.span.to, b.span.to) - Math.max(a.span.from, b.span.from);
      if (overlap <= EPS) continue;
      const shared =
        a.o.type === b.o.type &&
        near(a.span.from, b.span.from) &&
        near(a.span.to, b.span.to) &&
        a.o.room !== b.o.room;
      if (shared) continue;
      errors.push(
        `The ${a.o.type.replace("_", " ")} on ${a.room.name}'s ${SIDE_NAME[a.o.side]} wall overlaps the ${b.o.type.replace("_", " ")} on ${b.room.name}'s ${SIDE_NAME[b.o.side]} wall`,
      );
    }
  }

  // Every room must be reachable from outside through doors (on an upper floor, from its
  // stair; a door out of an upper floor leads nowhere the plan draws).
  let links = doorLinks(plan);
  const stairs = plan.rooms.filter((r) => r.type === "stair").map((r) => r.id);
  if (upper) {
    if (!stairs.length) return errors; // the stair check says so
    links = links.filter(([a, b]) => a !== OUTSIDE && b !== OUTSIDE);
  } else if (!links.some(([a, b]) => a === OUTSIDE || b === OUTSIDE)) {
    errors.push("The building needs an outside door");
  }
  const reach = new Set<string>(upper ? stairs : [OUTSIDE]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [a, b] of links) {
      if (reach.has(a) !== reach.has(b)) {
        reach.add(a);
        reach.add(b);
        grew = true;
      }
    }
  }
  for (const r of plan.rooms) {
    if (!reach.has(r.id)) errors.push(`${r.name} can't be reached through a door`);
  }
  return errors;
}

/** Doors and windows narrower or lower than this are drafting slips (a 0-width click). */
export const MIN_OPENING = 0.3;
export const SIDE_NAME = { n: "north", e: "east", s: "south", w: "west" } as const;

/**
 * Things a plan reviewer would query that don't stop the plan from working (warnings, not
 * errors): a home whose only outside doors are sliding glass doors (IRC R311.2 asks for a
 * side-hinged egress door), and a bedroom without a window (IRC R310 asks every sleeping
 * room for an emergency escape opening).
 */
export function planWarnings(plan: BuildingPlan): string[] {
  const levels = levelPlans(plan);
  if (levels.length === 1) return [...levelWarnings(plan, false), ...fixtureWarnings(plan)];
  const warnings = levels.flatMap((v, k) =>
    levelWarnings(v, k > 0).map((w) => `${floorName(k)}: ${w}`),
  );
  // Wet rooms stacked: an upstairs bath, kitchen or laundry over another one below shares its
  // drain stack; over a dry room, its drains run through the ceiling below.
  levels.forEach((v, k) => {
    if (!k) return;
    const below = levels[k - 1].rooms.filter((r) => WET.has(r.type));
    for (const r of v.rooms.filter((x) => WET.has(x.type))) {
      if (!below.some((b) => overlapArea(grow(b, 0.3), r) > 0)) {
        warnings.push(
          `${floorName(k)}: ${r.name} isn't over a bath, kitchen or utility room, so its drains run through the ceiling below. Stacking wet rooms shortens the plumbing`,
        );
      }
    }
  });
  const flight = stairFlight(plan);
  for (const v of levels.slice(0, -1)) {
    for (const r of v.rooms.filter((x) => x.type === "stair")) {
      const c = clearRect(plan, r);
      if (Math.max(c.w, c.d) < flight.run - 0.01 || Math.min(c.w, c.d) < STAIR.minWidth - 0.01) {
        warnings.push(
          `${r.name} is ${c.w.toFixed(2)} × ${c.d.toFixed(2)} m clear; a straight stair for the ${flight.rise.toFixed(2)} m rise takes ${flight.risers} risers over a ${flight.run.toFixed(2)} m run, at least ${STAIR.minWidth} m wide (IRC R311.7: 7¾″ risers, 10″ treads, 36″ wide)`,
        );
      }
    }
  }
  return [...warnings, ...fixtureWarnings(plan)];
}

const WET: ReadonlySet<RoomType> = new Set(["bath", "kitchen", "utility"]);
const grow = (r: Room, m: number): Room => ({
  ...r,
  x: r.x - m,
  y: r.y - m,
  w: r.w + 2 * m,
  d: r.d + 2 * m,
});

/**
 * IRC R310.2 emergency escape openings: at least 5.7 ft² clear (5.0 ft² on a floor at grade),
 * 24″ clear high, 20″ clear wide, the sill at most 44″ above the floor.
 */
export const ESCAPE = { areaM2: 0.53, gradeAreaM2: 0.465, minH: 0.61, minW: 0.508, maxSill: 1.118 };

function levelWarnings(plan: BuildingPlan, upper: boolean): string[] {
  const warnings: string[] = [];
  const dwelling = plan.rooms.some((r) => r.type === "bedroom" || r.type === "living");
  const outsideDoors = plan.openings.filter((o) => {
    const room = plan.rooms.find((r) => r.id === o.room);
    return o.type !== "window" && room && isExterior(plan, sideSegment(room, o.side));
  });
  if (upper && outsideDoors.length) {
    warnings.push(
      "A door in an outside wall up here needs a balcony, deck or outside stair, which the plan doesn't draw",
    );
  } else if (dwelling && outsideDoors.length && !outsideDoors.some((o) => o.type === "door")) {
    warnings.push(
      "No side-hinged outside door: the only way out is a sliding glass door. IRC R311.2 asks a home for a side-hinged egress door",
    );
  }
  // Baths: a toilet needs 15″ either side of its centre (IRC R307.1), so 30″ clear across; a
  // tub, toilet and basin with their clearances take the classic 5 × 7 ft.
  for (const r of plan.rooms) {
    if (r.type !== "bath") continue;
    const c = clearRect(plan, r);
    const narrow = Math.min(c.w, c.d);
    if (narrow < 0.762 - 1e-6) {
      warnings.push(
        `${r.name} is ${Math.round(narrow * 39.37)}″ across: a toilet needs 30″ (IRC R307.1)`,
      );
    } else if (c.w * c.d < 1.524 * 2.134 - 1e-6) {
      warnings.push(
        `${r.name} is under 5 × 7 ft: room for a toilet, basin and shower stall, not a 5 ft tub as well`,
      );
    }
  }
  for (const r of plan.rooms) {
    if (r.type !== "bedroom") continue;
    if (!plan.openings.some((o) => o.room === r.id && o.type !== "door")) {
      warnings.push(
        `${r.name} has no window. IRC R310 asks every bedroom for an emergency escape opening`,
      );
      continue;
    }
    // Even opened all the way (a casement), none of its windows is big or low enough.
    const area = upper ? ESCAPE.areaM2 : ESCAPE.gradeAreaM2;
    const windows = plan.openings.filter((o) => o.room === r.id && o.type === "window");
    const escape = windows.some(
      (o) =>
        o.width >= ESCAPE.minW &&
        o.height >= ESCAPE.minH &&
        o.width * o.height >= area &&
        o.sill <= ESCAPE.maxSill,
    );
    if (windows.length && !escape) {
      warnings.push(
        `${r.name}: no window is big and low enough to escape through, even fully open. IRC R310.2 asks for ${upper ? "5.7" : "5.0"} ft² clear, 24″ high, 20″ wide, the sill at most 44″ up`,
      );
    }
  }
  return warnings;
}

export const OUTSIDE = "__outside__";

/** Pairs of spaces a door connects (a room id, or OUTSIDE). */
export function doorLinks(plan: BuildingPlan): [string, string][] {
  const links: [string, string][] = [];
  for (const o of plan.openings) {
    if (o.type === "window") continue;
    const room = plan.rooms.find((r) => r.id === o.room);
    const span = openingSpan(plan, o);
    if (!room || !span) continue;
    if (isExterior(plan, sideSegment(room, o.side))) {
      links.push([room.id, OUTSIDE]);
      continue;
    }
    const mid = (span.from + span.to) / 2;
    for (const other of plan.rooms) {
      if (other.id === room.id) continue;
      for (const side of ["n", "s", "e", "w"] as Side[]) {
        const seg = sideSegment(other, side);
        if (seg.orient === span.orient && near(seg.at, span.at) && mid > seg.from && mid < seg.to) {
          links.push([room.id, other.id]);
        }
      }
    }
  }
  return links;
}

/** The rooms a door connects (OUTSIDE for an outside door), its own room last: it swings into it. */
export function doorRooms(plan: BuildingPlan, o: Opening): string[] {
  const room = plan.rooms.find((r) => r.id === o.room);
  const span = openingSpan(plan, o);
  if (!room || !span) return [];
  if (isExterior(plan, sideSegment(room, o.side))) return [OUTSIDE, room.id];
  const mid = (span.from + span.to) / 2;
  const others = plan.rooms.filter(
    (other) =>
      other.id !== room.id &&
      (["n", "s", "e", "w"] as Side[]).some((side) => {
        const seg = sideSegment(other, side);
        return (
          seg.orient === span.orient && near(seg.at, span.at) && mid > seg.from && mid < seg.to
        );
      }),
  );
  return [...others.map((r) => r.id), room.id];
}

/** Room area to the wall centrelines (half of each wall included); see netRoomArea. */
export const roomArea = (r: Room) => r.w * r.d;
export const planArea = (p: BuildingPlan) => p.width * p.depth;
