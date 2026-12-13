import { fixtureKind, footprintOf } from "./fixtures";
import {
  clearRect,
  openingSpan,
  sideSegment,
  type BuildingPlan,
  type Furnishing,
  type OpeningType,
  type Room,
  type RoomType,
  type Side,
} from "./plan";

/**
 * Interior elevations: each wall of a room as seen standing inside it, face to face of the
 * walls at its ends, floor to ceiling, with the doors and windows in it and the fixtures and
 * furniture standing against it. u runs left to right as seen: looking north, west to east;
 * east, north to south; south, east to west; west, south to north.
 */

/** Rooms drawn on the interior elevation sheets: where the builder needs the walls' fittings. */
export const INTERIOR_ROOMS: RoomType[] = ["kitchen", "bath", "utility"];

/** How near a piece's back must be to a wall to stand against it, m. */
const AGAINST_M = 0.15;

export interface WallOpeningView {
  id: string;
  type: OpeningType;
  u0: number;
  u1: number;
  sill: number;
  head: number;
}

export interface WallFixtureView {
  id: string;
  kind: string;
  label: string;
  u0: number;
  u1: number;
  h: number;
}

export interface WallView {
  side: Side;
  /** Clear length, face to face of the walls at its ends, m. */
  length: number;
  /** Floor to ceiling, m. */
  height: number;
  openings: WallOpeningView[];
  fixtures: WallFixtureView[];
}

/** The order the walls are drawn: clockwise from north. */
const SIDES: Side[] = ["n", "e", "s", "w"];

/** A position along the wall's line (x for n/s, y for e/w) → u on the elevation. */
function toU(side: Side, c: ReturnType<typeof clearRect>, along: number): number {
  if (side === "n") return along - c.x;
  if (side === "s") return c.x + c.w - along;
  if (side === "e") return along - c.y;
  return c.y + c.d - along;
}

/**
 * A room's four walls (one level plan: its rooms, openings and furniture) as interior
 * elevations. Openings on the room's wall lines are included whichever room stores them (a
 * door into a bath is often the hall's); furniture is the room's own pieces whose back stands
 * within 15 cm of the wall.
 */
export function roomWalls(plan: BuildingPlan, room: Room, furniture: Furnishing[]): WallView[] {
  const c = clearRect(plan, room);
  return SIDES.map((side) => {
    const seg = sideSegment(room, side);
    const length = side === "n" || side === "s" ? c.w : c.d;
    const lo = side === "n" || side === "s" ? c.x : c.y;
    const hi = lo + length;
    const openings: WallOpeningView[] = [];
    for (const o of plan.openings) {
      const span = openingSpan(plan, o);
      if (!span || span.orient !== seg.orient || Math.abs(span.at - seg.at) > 0.01) continue;
      const a = Math.max(lo, span.from);
      const b = Math.min(hi, span.to);
      if (b - a < 0.05) continue;
      const [u0, u1] = [toU(side, c, a), toU(side, c, b)].sort((p, q) => p - q);
      openings.push({ id: o.id, type: o.type, u0, u1, sill: o.sill, head: o.sill + o.height });
    }
    const fixtures: WallFixtureView[] = [];
    for (const f of furniture) {
      if (f.room !== room.id || f.kind === "rug") continue;
      const r = footprintOf(f);
      const gap =
        side === "n" ? r.y0 - c.y : side === "s" ? c.y + c.d - r.y1 : side === "w" ? r.x0 - c.x : c.x + c.w - r.x1;
      if (gap > AGAINST_M) continue;
      const [a, b] = side === "n" || side === "s" ? [r.x0, r.x1] : [r.y0, r.y1];
      const [u0, u1] = [toU(side, c, Math.max(lo, a)), toU(side, c, Math.min(hi, b))].sort((p, q) => p - q);
      if (u1 - u0 < 0.05) continue;
      const k = fixtureKind(f.kind);
      fixtures.push({ id: f.id, kind: f.kind, label: k.short, u0, u1, h: Math.min(k.h, plan.wall_height) });
    }
    openings.sort((p, q) => p.u0 - q.u0);
    fixtures.sort((p, q) => p.u0 - q.u0);
    return { side, length, height: plan.wall_height, openings, fixtures };
  });
} // prettier-ignore
