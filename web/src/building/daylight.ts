import { declination, glazing } from "./overhangs";
import type { BuildingPlan } from "./plan";

/**
 * Direct sun through each room's windows on three days (the winter solstice, the March
 * equinox, the summer solstice): the hours the sun stands in front of a window's wall and
 * above the horizon, less the share of the glass its eave shades, summed every 10 minutes of
 * solar time. A room's hours are its sunniest window's. The horizon is taken as flat and trees
 * and other buildings aren't in it (the Sun hours map has those, for the ground).
 */

export const DAYS = [
  { label: "Midwinter", day: 355 },
  { label: "Equinox", day: 80 },
  { label: "Midsummer", day: 172 },
] as const;

const RAD = Math.PI / 180;
const STEP_H = 1 / 6;

export interface RoomDaylight {
  room: string;
  storey: number;
  /** Hours of direct sun on each of DAYS. */
  hours: number[];
}

/** The sun's altitude and azimuth (degrees clockwise from north) at an hour from solar noon. */
export function sunAt(lat: number, day: number, hourFromNoon: number) {
  const phi = lat * RAD;
  const dec = declination(day) * RAD;
  const h = hourFromNoon * 15 * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / RAD + 180;
  return { altDeg: alt / RAD, azDeg: (az + 360) % 360 };
} // prettier-ignore

export function daylight(plan: BuildingPlan, rotY: number, lat: number): RoomDaylight[] {
  const panes = glazing(plan, rotY);
  const rooms = new Map<string, RoomDaylight>();
  for (const g of panes) {
    const hours = DAYS.map(({ day }) => {
      let sum = 0;
      for (let t = -12; t < 12; t += STEP_H) {
        const sun = sunAt(lat, day, t + STEP_H / 2);
        if (sun.altDeg <= 0) continue;
        const cosG = Math.cos((sun.azDeg - g.facingDeg) * RAD);
        if (cosG <= 0) continue;
        const tanP = Math.tan(sun.altDeg * RAD) / cosG;
        const shaded = Math.min(1, Math.max(0, (g.overhangM * tanP - g.gapM) / g.heightM));
        sum += (1 - shaded) * STEP_H;
      }
      return sum;
    });
    const key = `${g.storey}:${g.roomId}`;
    const prev = rooms.get(key);
    rooms.set(key, {
      room: g.room,
      storey: g.storey,
      hours: prev ? prev.hours.map((h, i) => Math.max(h, hours[i])) : hours,
    });
  }
  return [...rooms.values()];
}
