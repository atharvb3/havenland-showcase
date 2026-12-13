import {
  clearRect,
  doorRooms,
  levelPlans,
  openingSpan,
  type BuildingPlan,
  type Room,
  type RoomType,
} from "./plan";
import { COUNTER_SPACING_M, counterReceptacles, footprintOf } from "./fixtures";

/**
 * The least electrical plan a home needs, room by room, counted from the plan:
 *
 * - Wall receptacles (NEC 210.52(A)): no point along a wall more than 6 ft from one, so one for
 *   every 12 ft of wall that isn't a doorway, and at least one; a bath, a laundry and a garage at
 *   least one each (210.52(D), (F), (G)); a hall of 10 ft or more one (210.52(H)).
 * - A switched light at each room's entry (IRC E3903): a light per room and a switch per door
 *   into it; a stair a light with a switch at each floor.
 * - Smoke alarms (IRC R314.3): one in each bedroom and one on each storey.
 * - Two outdoor receptacles, front and back (210.52(E)).
 *
 * - Kitchen counter receptacles where counters are placed by hand (NEC 210.52(C)): one per 4 ft
 *   of counter, ground-fault protected. Appliance circuits aren't counted.
 */

export interface RoomPower {
  room: string;
  storey: number;
  receptacles: number;
  switches: number;
  lights: number;
}

export interface Electrical {
  rooms: RoomPower[];
  receptacles: number;
  switches: number;
  lights: number;
  smokeAlarms: number;
  outdoor: number;
}

const SPACING_M = 3.658; // 12 ft
const ONE_EACH: ReadonlySet<RoomType> = new Set(["bath", "utility", "garage", "storage"]);
/** Receptacles that need ground-fault protection (NEC 210.8(A)): baths, kitchens, garages, laundries. */
const GFCI: ReadonlySet<RoomType> = new Set(["bath", "kitchen", "garage", "utility"]);

const doorsInto = (lv: BuildingPlan, r: Room) =>
  lv.openings.filter((o) => o.type !== "window" && doorRooms(lv, o).includes(r.id));

function receptaclesIn(lv: BuildingPlan, r: Room): number {
  const c = clearRect(lv, r);
  const wall = Math.max(0, 2 * (c.w + c.d) - doorsInto(lv, r).reduce((s, o) => s + o.width, 0));
  if (r.type === "stair" || r.type === "greenhouse") return 0;
  if (r.type === "hall") return Math.max(c.w, c.d) >= 3.048 ? 1 : 0;
  if (ONE_EACH.has(r.type) && r.type !== "garage") return 1;
  return Math.max(1, Math.ceil(wall / SPACING_M));
}

export function electrical(plan: BuildingPlan): Electrical {
  const rooms: RoomPower[] = [];
  let bedrooms = 0;
  const levels = levelPlans(plan);
  levels.forEach((lv, k) => {
    for (const r of lv.rooms) {
      const doors = doorsInto(lv, r);
      if (r.type === "bedroom") bedrooms++;
      const stair = r.type === "stair";
      rooms.push({
        room: r.name,
        storey: k,
        receptacles: receptaclesIn(lv, r) + counterReceptacles(lv, r.id),
        lights: 1,
        // A stair's light switches at each floor it joins; other rooms at each door in.
        switches: stair ? (k < levels.length - 1 ? 2 : 1) : Math.max(1, doors.length),
      });
    }
  });
  const sum = (f: (r: RoomPower) => number) => rooms.reduce((s, r) => s + f(r), 0);
  const dwelling = levels.some((v) => v.rooms.some((r) => r.type === "bedroom" || r.type === "living"));
  return {
    rooms,
    receptacles: sum((r) => r.receptacles),
    switches: sum((r) => r.switches),
    lights: sum((r) => r.lights),
    smokeAlarms: dwelling ? bedrooms + levels.length : 0,
    outdoor: dwelling ? 2 : 0,
  };
} // prettier-ignore

/** A symbol on the electrical plan, in the plan's metres (x east, y south of the north-west corner). */
export interface PowerSymbol {
  kind: "receptacle" | "gfci" | "outdoor" | "switch" | "light" | "smoke";
  x: number;
  y: number;
  /** For wall devices: the way the wall faces into the room, degrees (0 = the device's wall is north). */
  rot: number;
  room: string;
}

const INSET = 0.14; // m in from the wall face
const CLEAR_OF_DOOR = 0.25; // m between a door's edge and a receptacle

/**
 * Where the counted devices go on one floor (a level plan from levelPlans): receptacles spaced
 * evenly round each room's clear perimeter and slid off doorways, a switch inside each door on
 * its latch side, a ceiling light per room, smoke alarms in each bedroom and one more on the
 * floor (in a hall if there is one), and on the ground floor the front and back outdoor ones.
 * The same counts as electrical(), so the plan and the table agree. `storey` is 0 for the
 * ground floor.
 */
export function powerLayout(plan: BuildingPlan, storey: number): PowerSymbol[] {
  const levels = levelPlans(plan);
  const lv = levels[storey];
  const storeys = levels.length;
  const out: PowerSymbol[] = [];
  if (!lv) return out;
  for (const r of lv.rooms) {
    const c = clearRect(lv, r);
    const doors = doorsInto(lv, r)
      .map((o) => ({ o, span: openingSpan(lv, o)! }))
      .filter((d) => d.span);
    // The clear perimeter, clockwise from the north-west corner: [start, end, rot] per side.
    const sides: { a: [number, number]; b: [number, number]; rot: number; orient: "h" | "v"; at: number }[] = [
      { a: [c.x, c.y], b: [c.x + c.w, c.y], rot: 0, orient: "h", at: r.y },
      { a: [c.x + c.w, c.y], b: [c.x + c.w, c.y + c.d], rot: 90, orient: "v", at: r.x + r.w },
      { a: [c.x + c.w, c.y + c.d], b: [c.x, c.y + c.d], rot: 180, orient: "h", at: r.y + r.d },
      { a: [c.x, c.y + c.d], b: [c.x, c.y], rot: 270, orient: "v", at: r.x },
    ];
    const lens = sides.map((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]));
    const perim = lens.reduce((a, b) => a + b, 0);
    const doorsOn = (side: (typeof sides)[number]) =>
      doors.filter((d) => d.span.orient === side.orient && Math.abs(d.span.at - side.at) < 0.01);
    const onWall = (t: number, slide: boolean, kind: PowerSymbol["kind"]) => {
      let i = 0;
      let u = ((t % perim) + perim) % perim;
      while (i < 3 && u > lens[i]) u -= lens[i++];
      const s = sides[i];
      const dir = s.orient === "h" ? Math.sign(s.b[0] - s.a[0]) : Math.sign(s.b[1] - s.a[1]);
      // Along the wall's own axis: slide off any doorway, toward the nearer end that has room.
      let pos = (s.orient === "h" ? s.a[0] : s.a[1]) + dir * u;
      if (slide) {
        const lo = Math.min(s.orient === "h" ? s.a[0] : s.a[1], s.orient === "h" ? s.b[0] : s.b[1]) + 0.15;
        const hi = Math.max(s.orient === "h" ? s.a[0] : s.a[1], s.orient === "h" ? s.b[0] : s.b[1]) - 0.15;
        for (const d of doorsOn(s)) {
          if (pos > d.span.from - CLEAR_OF_DOOR && pos < d.span.to + CLEAR_OF_DOOR) {
            const after = d.span.to + CLEAR_OF_DOOR;
            const before = d.span.from - CLEAR_OF_DOOR;
            pos = after <= hi && (pos - before > after - pos || before < lo) ? after : before >= lo ? before : pos;
          }
        }
        pos = Math.min(hi, Math.max(lo, pos));
      }
      const n = [Math.sin((s.rot * Math.PI) / 180), -Math.cos((s.rot * Math.PI) / 180)]; // out of the room
      const [x, y] = s.orient === "h" ? [pos, s.a[1] - n[1] * INSET] : [s.a[0] - n[0] * INSET, pos];
      out.push({ kind, x, y, rot: s.rot, room: r.name });
    };
    const n = receptaclesIn(lv, r);
    const kind = GFCI.has(r.type) ? "gfci" : "receptacle";
    for (let i = 0; i < n; i++) onWall(perim * ((i + 0.5) / n), true, kind);
    // Counter receptacles along each placed counter's back edge.
    for (const f of (lv.furniture ?? []).filter((x) => x.room === r.id && x.kind === "kitchen_run")) {
      const k = Math.max(1, Math.ceil(f.w / COUNTER_SPACING_M));
      const q = ((Math.round(f.rot / (Math.PI / 2)) % 4) + 4) % 4; // 0 faces S, 1 E, 2 N, 3 W
      const fp = footprintOf(f);
      for (let i = 0; i < k; i++) {
        const t = (i + 0.5) / k;
        const [x, y] =
          q === 0 ? [fp.x0 + t * (fp.x1 - fp.x0), fp.y0 + 0.1] : q === 2 ? [fp.x0 + t * (fp.x1 - fp.x0), fp.y1 - 0.1] : q === 1 ? [fp.x0 + 0.1, fp.y0 + t * (fp.y1 - fp.y0)] : [fp.x1 - 0.1, fp.y0 + t * (fp.y1 - fp.y0)];
        out.push({ kind: "gfci", x, y, rot: [0, 270, 180, 90][q], room: r.name });
      }
    }
    // Switches: inside each door, a hand's width past its latch edge; a stair's at its foot
    // and head (one at each floor it joins), placed on the room's first door or its north side.
    const stair = r.type === "stair";
    const switches = stair ? (storey < storeys - 1 ? 2 : 1) : Math.max(1, doors.length);
    for (let i = 0; i < switches; i++) {
      const d = doors[i % Math.max(1, doors.length)];
      if (!d) {
        onWall(0.3 + i * 0.3, false, "switch");
        continue;
      }
      const si = sides.findIndex((s) => s.orient === d.span.orient && Math.abs(s.at - d.span.at) < 0.01);
      if (si < 0) {
        onWall(0.3 + i * 0.3, false, "switch");
        continue;
      }
      const s = sides[si];
      const start = lens.slice(0, si).reduce((a, b) => a + b, 0);
      const a = s.orient === "h" ? s.a[0] : s.a[1];
      const dir = s.orient === "h" ? Math.sign(s.b[0] - s.a[0]) : Math.sign(s.b[1] - s.a[1]);
      // The edge away from the hinge: the latch side.
      const latch = d.o.hinge === "end" ? d.span.from - 0.12 : d.span.to + 0.12;
      const u = Math.min(lens[si] - 0.1, Math.max(0.1, (latch - a) * dir));
      onWall(start + u + i * 0.15 * (switches > doors.length ? 1 : 0), false, "switch");
    }
    // The light in the room's middle, a little north of the room's name.
    const cx = c.x + c.w / 2;
    const cy = c.y + c.d / 2;
    out.push({ kind: "light", x: cx, y: cy - Math.min(0.75, c.d * 0.3), rot: 0, room: r.name });
    if (r.type === "bedroom")
      out.push({ kind: "smoke", x: cx + Math.min(0.9, c.w * 0.3), y: cy - Math.min(0.75, c.d * 0.3), rot: 0, room: r.name });
  }
  // One more alarm on the floor, outside the bedrooms: a hall, else the largest other room.
  const dwelling = levels.some((v) => v.rooms.some((r) => r.type === "bedroom" || r.type === "living"));
  if (dwelling) {
    const others = lv.rooms.filter((r) => r.type !== "bedroom" && r.type !== "stair" && r.type !== "garage");
    const pick = others.find((r) => r.type === "hall") ?? [...others].sort((a, b) => b.w * b.d - a.w * a.d)[0] ?? lv.rooms[0];
    if (pick) {
      const c = clearRect(lv, pick);
      const cx = c.x + c.w / 2;
      const cy = c.y + c.d / 2;
      out.push({ kind: "smoke", x: cx + Math.min(0.9, c.w * 0.3), y: cy - Math.min(0.75, c.d * 0.3), rot: 0, room: pick.name });
    }
    if (storey === 0) {
      out.push({ kind: "outdoor", x: lv.width * 0.3, y: -0.3, rot: 180, room: "Outside" });
      out.push({ kind: "outdoor", x: lv.width * 0.7, y: lv.depth + 0.3, rot: 0, room: "Outside" });
    }
  }
  return out;
} // prettier-ignore
