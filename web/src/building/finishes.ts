import { clearRect, doorRooms, floorName, levelPlans, storeys, type BuildingPlan } from "./plan";

/**
 * A finish schedule: each room's floor, wall and ceiling areas to the inside faces of its
 * walls, the walls less their doors and windows (a door between two rooms comes off both).
 * Paint is the walls and ceilings × coats ÷ coverage; both are the person's numbers (a can
 * gives its coverage; 10 m²/L and two coats are common figures).
 */

export interface RoomFinish {
  room: string;
  storey: string | null;
  floorM2: number;
  wallM2: number;
  ceilingM2: number;
}

export interface Finishes {
  rooms: RoomFinish[];
  floorM2: number;
  wallM2: number;
  ceilingM2: number;
}

export function finishes(plan: BuildingPlan): Finishes {
  const many = storeys(plan) > 1;
  const rooms: RoomFinish[] = [];
  levelPlans(plan).forEach((lv, k) => {
    for (const r of lv.rooms) {
      const c = clearRect(lv, r);
      let openings = 0;
      for (const o of lv.openings) {
        const here = o.type === "window" ? o.room === r.id : doorRooms(lv, o).includes(r.id);
        if (here) openings += o.width * o.height;
      }
      rooms.push({
        room: r.name,
        storey: many ? floorName(k) : null,
        floorM2: c.w * c.d,
        wallM2: Math.max(0, 2 * (c.w + c.d) * lv.wall_height - openings),
        ceilingM2: c.w * c.d,
      });
    }
  });
  const sum = (f: (r: RoomFinish) => number) => rooms.reduce((s, r) => s + f(r), 0);
  return {
    rooms,
    floorM2: sum((r) => r.floorM2),
    wallM2: sum((r) => r.wallM2),
    ceilingM2: sum((r) => r.ceilingM2),
  };
}

/** Litres of paint for an area at a coverage (m² per litre per coat). */
export const paintLitres = (m2: number, coats = 2, coverage = 10) => (m2 * coats) / coverage;
