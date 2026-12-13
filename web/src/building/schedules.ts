import {
  clearRect,
  deriveWalls,
  doorRooms,
  floorName,
  hingedAtEnd,
  levelPlans,
  netRoomArea,
  OUTSIDE,
  roomArea,
  type BuildingPlan,
  type OpeningType,
} from "./plan";

/**
 * A plan's door, window and room schedules, as on an architect's drawings. Each opening gets a
 * mark (D1, D2… for doors, W1… for windows): outside openings first, numbered clockwise round
 * the building from its north-west corner (north wall west to east, east wall north to south,
 * south wall east to west, west wall south to north), then interior doors from north to south
 * and west to east. A door shared by two rooms is listed once, with both rooms.
 */

export const MARK_ORDER =
  "Marks run clockwise from the north-west corner, outside openings first, then interior doors north to south";

export interface ScheduledOpening {
  mark: string;
  id: string;
  type: OpeningType;
  width: number;
  height: number;
  sill: number;
  /** The room it's anchored to (a window's room; the room a hinged door swings into). */
  room: string;
  /** The rooms a door connects, "Hall / Bedroom 1" ("Outside / Living" for an outside door). */
  rooms: string;
  side: "North" | "East" | "South" | "West";
  exterior: boolean;
  /** Doors: how they open. Sliding for glass doors, else hinged, swinging into `room`. */
  operation: "hinged" | "sliding" | "overhead" | null;
  /**
   * Hinged doors' hand, US convention: seen from the side the door swings away from, hinges on
   * the left (LH) or right (RH). Doors are hinged at their west or north jamb unless the plan
   * says `hinge: "end"`.
   */
  hand: "LH" | "RH" | null;
  /** Which floor, on a building of more than one storey ("Floor 2"). */
  storey?: string;
}

export interface ScheduledRoom {
  name: string;
  type: string;
  /** Clear inside size and area, between the wall faces. */
  w: number;
  d: number;
  areaM2: number;
  /** Area to the wall centrelines (half of each wall included). */
  grossM2: number;
  floor: string;
  ceilingM: number;
  /** Which floor, on a building of more than one storey. */
  storey?: string;
}

const SIDE = { n: "North", e: "East", s: "South", w: "West" } as const;

type Schedules = {
  doors: ScheduledOpening[];
  windows: ScheduledOpening[];
  rooms: ScheduledRoom[];
};

/** Every floor's schedules, floor by floor from the ground up, the marks running on. */
export function schedules(plan: BuildingPlan): Schedules {
  const levels = levelPlans(plan);
  if (levels.length === 1) return levelSchedules(plan);
  const all: Schedules = { doors: [], windows: [], rooms: [] };
  levels.forEach((lv, k) => {
    const s = levelSchedules(lv);
    const storey = floorName(k);
    const renumber = (list: ScheduledOpening[], prefix: string, from: number) =>
      list.map((o, i) => ({ ...o, mark: `${prefix}${from + i + 1}`, storey }));
    all.doors.push(...renumber(s.doors, "D", all.doors.length));
    all.windows.push(...renumber(s.windows, "W", all.windows.length));
    all.rooms.push(...s.rooms.map((r) => ({ ...r, storey })));
  });
  return all;
}

function levelSchedules(plan: BuildingPlan): Schedules {
  // Openings as the walls keep them: one entry for a door two rooms share.
  const walls = deriveWalls(plan);
  const W = plan.width;
  const D = plan.depth;
  const at = new Map<string, { exterior: boolean; key: number }>();
  for (const w of walls) {
    for (const o of w.openings) {
      const mid = w.from + (o.start + o.end) / 2;
      // Distance clockwise round the footprint from the north-west corner (exterior), or
      // position north to south then west to east (interior).
      const key = !w.exterior
        ? (w.orient === "h" ? w.at : mid) * 1000 + (w.orient === "h" ? mid : w.at)
        : w.id === "ext-n"
          ? mid
          : w.id === "ext-e"
            ? W + mid
            : w.id === "ext-s"
              ? W + D + (W - mid)
              : 2 * W + D + (D - mid);
      at.set(o.id, { exterior: w.exterior, key });
    }
  }
  const roomName = new Map<string, string>([
    ...plan.rooms.map((r): [string, string] => [r.id, r.name]),
    [OUTSIDE, "Outside"],
  ]);
  const listed = plan.openings
    .filter((o) => at.has(o.id))
    .map((o) => ({ o, ...at.get(o.id)! }))
    .sort((a, b) => Number(b.exterior) - Number(a.exterior) || a.key - b.key);
  const entry = (
    o: BuildingPlan["openings"][number],
    exterior: boolean,
    mark: string,
  ): ScheduledOpening => {
    const door = o.type !== "window";
    return {
      mark,
      id: o.id,
      type: o.type,
      width: o.width,
      height: o.height,
      sill: o.sill,
      room: roomName.get(o.room) ?? o.room,
      rooms: door
        ? doorRooms(plan, o)
            .map((id) => roomName.get(id) ?? id)
            .join(" / ")
        : (roomName.get(o.room) ?? o.room),
      side: SIDE[o.side],
      exterior,
      operation: !door
        ? null
        : o.type === "glass_door"
          ? "sliding"
          : o.type === "garage_door"
            ? "overhead"
            : "hinged",
      // Swinging south or west (from a room's north or east side) puts the west/north hinge
      // on the right of someone facing the way it swings; hinges on the other jamb flip it.
      hand:
        o.type !== "door"
          ? null
          : (o.side === "n" || o.side === "e") !== hingedAtEnd(o)
            ? "RH"
            : "LH",
    };
  };
  const doors = listed
    .filter(({ o }) => o.type !== "window")
    .map(({ o, exterior }, i) => entry(o, exterior, `D${i + 1}`));
  const windows = listed
    .filter(({ o }) => o.type === "window")
    .map(({ o, exterior }, i) => entry(o, exterior, `W${i + 1}`));
  const rooms = plan.rooms.map((r) => {
    const c = clearRect(plan, r);
    return {
      name: r.name,
      type: r.type,
      w: c.w,
      d: c.d,
      areaM2: netRoomArea(plan, r),
      grossM2: roomArea(r),
      floor: r.type === "bath" ? "tile" : plan.materials.floor.replace(/_/g, " "),
      ceilingM: plan.wall_height,
    };
  });
  return { doors, windows, rooms };
}
