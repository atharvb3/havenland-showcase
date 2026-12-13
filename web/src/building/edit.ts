import {
  floorName,
  isExterior,
  levelPlan,
  MAX_UPPER_FLOORS,
  mm,
  sideLength,
  stairFlight,
  STOCK_DOORS,
  sideSegment,
  storeys,
  type BuildingPlan,
  type Floor,
  type Opening,
  type OpeningType,
  type Room,
  type Side,
} from "./plan";

/**
 * Plan edits used by the blueprint editor. Every function returns a new plan (plans are
 * immutable so the layout store and the 3D model can compare by reference). Edits keep doors
 * and windows where they are in the world and clamp them to fit their wall.
 */

const MIN_ROOM = 1.2;
const SNAP = 0.05;
export const snap = (v: number) => Math.round(v / SNAP) * SNAP;
const clone = (p: BuildingPlan): BuildingPlan => structuredClone(p);

/** Openings that no longer fit their side get pulled back inside (and narrowed if needed). */
function clampOpenings(plan: BuildingPlan) {
  for (const o of plan.openings) {
    const room = plan.rooms.find((r) => r.id === o.room);
    if (!room) continue;
    const len = sideLength(room, o.side);
    o.width = mm(Math.min(o.width, Math.max(0.4, len - 0.2)));
    o.offset = mm(Math.min(Math.max(o.offset, 0.1), Math.max(0.1, len - 0.1 - o.width)));
  }
}

/**
 * Move an interior wall line (vertical at x = at, or horizontal at y = at) within [from, to]
 * to newAt. Rooms on both sides grow or shrink; returns the plan unchanged if a room would
 * become narrower than 1.2 m.
 */
export function moveWall(
  plan: BuildingPlan,
  orient: "h" | "v",
  at: number,
  from: number,
  to: number,
  newAt: number,
): BuildingPlan {
  const delta = snap(newAt) - at;
  if (Math.abs(delta) < 1e-6) return plan;
  const next = clone(plan);
  const within = (a: number, b: number) => a >= from - 0.01 && b <= to + 0.01;
  for (const r of next.rooms) {
    if (orient === "v") {
      if (Math.abs(r.x + r.w - at) < 0.01 && within(r.y, r.y + r.d)) r.w = mm(r.w + delta);
      else if (Math.abs(r.x - at) < 0.01 && within(r.y, r.y + r.d)) {
        r.x = mm(r.x + delta);
        r.w = mm(r.w - delta);
        for (const o of next.openings) {
          if (o.room === r.id && (o.side === "n" || o.side === "s"))
            o.offset = mm(o.offset - delta);
        }
      }
    } else {
      if (Math.abs(r.y + r.d - at) < 0.01 && within(r.x, r.x + r.w)) r.d = mm(r.d + delta);
      else if (Math.abs(r.y - at) < 0.01 && within(r.x, r.x + r.w)) {
        r.y = mm(r.y + delta);
        r.d = mm(r.d - delta);
        for (const o of next.openings) {
          if (o.room === r.id && (o.side === "e" || o.side === "w"))
            o.offset = mm(o.offset - delta);
        }
      }
    }
  }
  if (next.rooms.some((r) => r.w < MIN_ROOM - 0.001 || r.d < MIN_ROOM - 0.001)) return plan;
  clampOpenings(next);
  return next;
}

/** Resize the footprint by moving its east (width) or south (depth) edge. */
export function resizeFootprint(plan: BuildingPlan, edge: "e" | "s", size: number): BuildingPlan {
  const old = edge === "e" ? plan.width : plan.depth;
  const target = Math.min(40, Math.max(2, snap(size)));
  const delta = target - old;
  if (Math.abs(delta) < 1e-6) return plan;
  const next = clone(plan);
  for (const r of next.rooms) {
    if (edge === "e" && Math.abs(r.x + r.w - old) < 0.01) r.w = mm(r.w + delta);
    if (edge === "s" && Math.abs(r.y + r.d - old) < 0.01) r.d = mm(r.d + delta);
  }
  if (edge === "e") next.width = mm(target);
  else next.depth = mm(target);
  if (next.rooms.some((r) => r.w < MIN_ROOM - 0.001 || r.d < MIN_ROOM - 0.001)) return plan;
  clampOpenings(next);
  return next;
}

const DEFAULTS: Record<OpeningType, Pick<Opening, "width" | "height" | "sill">> = {
  // US stock sizes: 3′-0″ × 6′-8″ doors, 6′-0″ × 6′-8″ sliding glass doors.
  door: { width: STOCK_DOORS.door[2], height: STOCK_DOORS.height, sill: 0 },
  glass_door: { width: STOCK_DOORS.glass_door[1], height: STOCK_DOORS.height, sill: 0 },
  window: { width: 1.2, height: 1.3, sill: 0.9 },
  // A 16′ × 7′ double garage door.
  garage_door: { width: STOCK_DOORS.garage_door[2], height: STOCK_DOORS.garageHeight, sill: 0 },
};

/** Add a door or window centred at `along` metres from the side's start. */
export function addOpening(
  plan: BuildingPlan,
  roomId: string,
  side: Side,
  along: number,
  type: OpeningType,
): { plan: BuildingPlan; id: string } {
  const next = clone(plan);
  const room = next.rooms.find((r) => r.id === roomId);
  if (!room) return { plan, id: "" };
  const d = DEFAULTS[type];
  const id = `${type[0]}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  next.openings.push({ id, type, room: roomId, side, offset: snap(along - d.width / 2), ...d });
  clampOpenings(next);
  return { plan: next, id };
}

export function updateOpening(
  plan: BuildingPlan,
  id: string,
  patch: Partial<Opening>,
): BuildingPlan {
  const next = clone(plan);
  const o = next.openings.find((x) => x.id === id);
  if (!o) return plan;
  Object.assign(o, patch);
  if (patch.type && !("sill" in patch))
    Object.assign(o, { ...DEFAULTS[patch.type], offset: o.offset });
  clampOpenings(next);
  return next;
}

export function removeOpening(plan: BuildingPlan, id: string): BuildingPlan {
  return { ...plan, openings: plan.openings.filter((o) => o.id !== id) };
}

export function updateRoom(
  plan: BuildingPlan,
  id: string,
  patch: Partial<Pick<Room, "name" | "type">>,
): BuildingPlan {
  return { ...plan, rooms: plan.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) };
}

/** Which room side (if any) a plan point is on, and how far along it. */
export function sideAt(plan: BuildingPlan, px: number, py: number, tolerance = 0.25) {
  let best: { room: Room; side: Side; along: number; dist: number } | null = null;
  for (const room of plan.rooms) {
    for (const side of ["n", "s", "e", "w"] as Side[]) {
      const seg = sideSegment(room, side);
      const [u, v] = seg.orient === "h" ? [px, py] : [py, px];
      if (u < seg.from || u > seg.to) continue;
      const dist = Math.abs(v - seg.at);
      if (dist <= tolerance && (!best || dist < best.dist))
        best = { room, side, along: u - seg.from, dist };
    }
  }
  return best;
}

// --- Remodelling: split and merge rooms ----------------------------------------------------

const newId = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/**
 * Split a room in two with a new wall: "v" runs north-south at x = at, "h" east-west at
 * y = at (plan metres; the middle if not given). Doors and windows stay where they are in the
 * world, on whichever half holds their middle, and a door goes in the new wall so both halves
 * are reached. Returns the plan unchanged if either half would be under 1.2 m.
 */
export function splitRoom(
  plan: BuildingPlan,
  id: string,
  orient: "h" | "v",
  at?: number,
): { plan: BuildingPlan; id: string } {
  const room = plan.rooms.find((r) => r.id === id);
  if (!room) return { plan, id: "" };
  const vertical = orient === "v";
  const start = vertical ? room.x : room.y;
  const size = vertical ? room.w : room.d;
  const cut = snap(at ?? start + size / 2);
  if (cut - start < MIN_ROOM - 0.001 || start + size - cut < MIN_ROOM - 0.001) {
    return { plan, id: "" };
  }
  const next = clone(plan);
  const a = next.rooms.find((r) => r.id === id)!;
  const bId = newId("r");
  const b: Room = vertical
    ? { ...a, id: bId, x: cut, w: mm(start + size - cut) }
    : { ...a, id: bId, y: cut, d: mm(start + size - cut) };
  b.name = `${a.name} 2`;
  if (vertical) a.w = mm(cut - start);
  else a.d = mm(cut - start);
  next.rooms.push(b);
  // The sides across the cut: openings go to the half holding their middle. The far side's
  // openings go with the new half.
  const across: Side[] = vertical ? ["n", "s"] : ["e", "w"];
  const far: Side = vertical ? "e" : "s";
  for (const o of next.openings) {
    if (o.room !== id) continue;
    if (o.side === far) o.room = bId;
    else if (across.includes(o.side)) {
      const from = start + o.offset;
      if (from + o.width / 2 > cut) {
        o.room = bId;
        o.offset = mm(from - cut);
      }
    }
  }
  const wall = sideLength(a, far);
  const door = STOCK_DOORS.door[1];
  if (wall >= door + 0.2) {
    next.openings.push({
      id: newId("d"),
      type: "door",
      room: id,
      side: far,
      offset: snap((wall - door) / 2),
      width: door,
      height: STOCK_DOORS.height,
      sill: 0,
    });
  }
  clampOpenings(next);
  return { plan: next, id: bId };
}

/** Whether two rooms share a whole side (together they make a rectangle): which is first
 * (west or north), and the wall between them ("v" north-south, "h" east-west). */
export function joinable(plan: BuildingPlan, aId: string, bId: string) {
  const a = plan.rooms.find((r) => r.id === aId);
  const b = plan.rooms.find((r) => r.id === bId);
  if (!a || !b || a === b) return null;
  const eq = (u: number, v: number) => Math.abs(u - v) < 0.01;
  if (eq(a.y, b.y) && eq(a.d, b.d)) {
    if (eq(a.x + a.w, b.x)) return { first: a, second: b, orient: "v" as const };
    if (eq(b.x + b.w, a.x)) return { first: b, second: a, orient: "v" as const };
  }
  if (eq(a.x, b.x) && eq(a.w, b.w)) {
    if (eq(a.y + a.d, b.y)) return { first: a, second: b, orient: "h" as const };
    if (eq(b.y + b.d, a.y)) return { first: b, second: a, orient: "h" as const };
  }
  return null;
}

/** The rooms `id` can merge with (they share a whole side). */
export const mergeCandidates = (plan: BuildingPlan, id: string) =>
  plan.rooms.filter((r) => joinable(plan, id, r.id));

/**
 * Take out the wall between two rooms that share a whole side. The merged room keeps the
 * first one's id, name and type; doors in the removed wall go, every other opening stays
 * where it is.
 */
export function mergeRooms(plan: BuildingPlan, keepId: string, otherId: string): BuildingPlan {
  const j = joinable(plan, keepId, otherId);
  if (!j) return plan;
  const next = clone(plan);
  const keep = next.rooms.find((r) => r.id === keepId)!;
  const { first, second, orient } = j;
  const [firstSide, secondSide]: [Side, Side] = orient === "v" ? ["e", "w"] : ["s", "n"];
  next.openings = next.openings.filter(
    (o) =>
      !(o.room === first.id && o.side === firstSide) &&
      !(o.room === second.id && o.side === secondSide),
  );
  // The second room's openings along the joined sides now count from the first room's start.
  const shift = orient === "v" ? first.w : first.d;
  const along: Side[] = orient === "v" ? ["n", "s"] : ["e", "w"];
  for (const o of next.openings) {
    if (o.room === second.id) {
      if (along.includes(o.side)) o.offset = mm(o.offset + shift);
      o.room = keepId;
    } else if (o.room === first.id) o.room = keepId;
  }
  Object.assign(keep, {
    x: first.x,
    y: first.y,
    w: orient === "v" ? mm(first.w + second.w) : first.w,
    d: orient === "h" ? mm(first.d + second.d) : first.d,
  });
  const gone = keepId === first.id ? second.id : first.id;
  next.rooms = next.rooms.filter((r) => r.id !== gone);
  clampOpenings(next);
  return next;
}

// --- Storeys ---------------------------------------------------------------------------------

/**
 * Put an edited floor (a single-storey view from levelPlan) back into the building. Shared
 * settings (name, walls, roof, materials) apply to every floor; a new footprint size resizes
 * the other floors too (their east and south rooms grow or shrink).
 */
export function withLevel(plan: BuildingPlan, level: number, view: BuildingPlan): BuildingPlan {
  if (!plan.floors?.length) return view;
  const { rooms, openings, furniture, floors: _ignored, ...shared } = view;
  void _ignored;
  const levels: Floor[] = [
    { rooms: plan.rooms, openings: plan.openings, furniture: plan.furniture },
    ...plan.floors,
  ];
  levels[level] = { rooms, openings, furniture };
  if (view.width !== plan.width || view.depth !== plan.depth) {
    levels.forEach((f, k) => {
      if (k === level) return;
      let lv: BuildingPlan = { ...plan, ...f, floors: undefined };
      lv = resizeFootprint(lv, "e", view.width);
      lv = resizeFootprint(lv, "s", view.depth);
      levels[k] = { rooms: lv.rooms, openings: lv.openings, furniture: f.furniture };
    });
  }
  const [ground, ...floors] = levels;
  return {
    ...plan,
    ...shared,
    rooms: ground.rooms,
    openings: ground.openings,
    furniture: ground.furniture,
    floors,
  };
}

/**
 * Add a storey on top. It starts with the floor below's room outlines (walls over walls,
 * plumbing over plumbing): the stair over the stair, baths over baths, the rest bedrooms to
 * rename; windows over windows, and an outside door below becomes a window. The floor below
 * needs a stair room.
 */
export function addFloor(plan: BuildingPlan): { plan: BuildingPlan } | { error: string } {
  const n = storeys(plan);
  if (n > MAX_UPPER_FLOORS) return { error: `Plans go up to ${MAX_UPPER_FLOORS + 1} storeys` };
  const top = levelPlan(plan, n - 1);
  if (!top.rooms.some((r) => r.type === "stair")) {
    const run = stairFlight(plan).run;
    return {
      error: `First make a room on the ${floorName(n - 1).toLowerCase()} the stair: one about 1 × ${(run + 0.2).toFixed(1)} m (split a room for it), with its type set to “stair”`,
    };
  }
  const tag = `f${n + 1}`;
  const ids = new Map(top.rooms.map((r) => [r.id, `${tag}${r.id}`.slice(0, 40)]));
  let beds = 0;
  let baths = 0;
  const rooms: Room[] = top.rooms.map((r) => {
    const type = r.type === "stair" || r.type === "bath" ? r.type : "bedroom";
    const name =
      type === "stair"
        ? "Stair"
        : type === "bath"
          ? `Bath${++baths > 1 ? ` ${baths}` : ""}`
          : `Bedroom ${++beds}`;
    return { ...r, id: ids.get(r.id)!, type, name };
  });
  const openings: Opening[] = top.openings.map((o) => {
    const room = top.rooms.find((r) => r.id === o.room)!;
    const base = { ...o, id: `${tag}${o.id}`.slice(0, 40), room: ids.get(o.room)! };
    if (o.type === "window" || !isExterior(top, sideSegment(room, o.side))) return base;
    return { ...base, type: "window" as const, height: 1.3, sill: 0.9, hinge: null };
  });
  return { plan: { ...plan, floors: [...(plan.floors ?? []), { rooms, openings }] } };
}

/** Take the top storey off. */
export function removeTopFloor(plan: BuildingPlan): BuildingPlan {
  if (!plan.floors?.length) return plan;
  const floors = plan.floors.slice(0, -1);
  return { ...plan, floors: floors.length ? floors : undefined };
}
