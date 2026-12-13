import { isExterior, levelPlans, sideSegment, type BuildingPlan, type Side } from "./plan";
import type { Assumptions } from "./systems";

/**
 * Heating load room by room on the coldest night: what each room loses through its outside
 * walls, its windows and glass doors, the roof (top floor) and air leaking out, at the
 * envelope's U-values (the systems assumptions), and the heat pump that keeps up.
 *
 * The cold is the site's average yearly coldest night (the NOAA normals behind the hardiness
 * zone), colder than the 99 % design temperature an engineer's Manual J uses, so the sizes
 * err high. Indoors 70 °F. Floors and sun are left out, as in the yearly heat estimate.
 */

export const INDOOR_F = 70;
const KW_PER_TON = 3.517;
const SIDES: Side[] = ["n", "s", "e", "w"];

export interface RoomLoad {
  room: string;
  storey: number;
  /** Heat loss at the design cold, W. */
  watts: number;
  wallM2: number;
  glassM2: number;
}

export interface Loads {
  rooms: RoomLoad[];
  watts: number;
  /** ΔT used, K, and the outdoor design temperature, °F. */
  deltaK: number;
  outdoorF: number;
  /** A heat pump sized to the load: kW and tons (12,000 BTU/h). */
  kw: number;
  tons: number;
}

export function roomLoads(plan: BuildingPlan, a: Assumptions, outdoorF: number): Loads {
  const deltaK = ((INDOOR_F - outdoorF) * 5) / 9;
  const levels = levelPlans(plan);
  const top = levels.length - 1;
  const rooms: RoomLoad[] = [];
  levels.forEach((lv, k) => {
    for (const r of lv.rooms) {
      let wall = 0;
      for (const side of SIDES) {
        if (isExterior(lv, sideSegment(r, side)))
          wall += (side === "n" || side === "s" ? r.w : r.d) * lv.wall_height;
      }
      const glass = lv.openings
        .filter((o) => o.room === r.id && (o.type === "window" || o.type === "glass_door"))
        .reduce((s, o) => s + o.width * o.height, 0);
      const ceiling = k === top ? r.w * r.d : 0;
      const volume = r.w * r.d * lv.wall_height;
      const ua =
        a.wallU * Math.max(0, wall - glass) +
        a.windowU * glass +
        a.ceilingU * ceiling +
        0.33 * a.airChanges * volume;
      rooms.push({ room: r.name, storey: k, watts: ua * deltaK, wallM2: wall, glassM2: glass });
    }
  });
  const watts = rooms.reduce((s, r) => s + r.watts, 0);
  return { rooms, watts, deltaK, outdoorF, kw: watts / 1000, tons: watts / 1000 / KW_PER_TON };
}
