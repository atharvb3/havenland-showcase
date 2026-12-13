import { declination, glazing } from "./overhangs";
import { isExterior, levelPlans, sideSegment, type BuildingPlan, type Side } from "./plan";
import type { Assumptions } from "./systems";

/**
 * Cooling load room by room, hour by hour through the site's typical year (PVWatts' NSRDB
 * weather: outdoor temperature, beam and diffuse sun), the peak for the house and for each room:
 *
 * - Glass: the sun on each window (beam on its plane, less what the eave above shades; half the
 *   sky's diffuse; ground reflection at albedo 0.2) through its SHGC, plus conduction.
 * - Walls and the top floor's ceiling: conduction at the sol-air temperature (ASHRAE: outdoor air
 *   plus α/hₒ times the sun on the surface, α/hₒ = 0.052 m²K/W for a dark surface; less 3.9 K of
 *   sky radiation for the roof).
 * - Outside air leaking in, at the systems assumptions' air changes.
 * - People and appliances (ACCA Manual J): 230 Btu/h sensible a person (bedrooms + 1 people,
 *   in the bedrooms and living rooms) and 1,200 Btu/h for the kitchen.
 *
 * Indoors 75 °F (Manual J's cooling design). Sensible heat only: dehumidifying (latent) is on
 * top. Each hour stands alone, without the walls' heat storage that delays and flattens the
 * peak, and the typical year's hottest hour stands in for the 1 % design day, so the sizes are
 * an estimate to check, not a Manual J.
 */

export const INDOOR_C = (75 - 32) * (5 / 9);
export const COOLING = {
  shgc: 0.4, // low-e double glazing; IECC 2021 caps it at 0.25 in climate zones 0-3
  alphaOverHo: 0.052,
  skyK: 3.9,
  albedo: 0.2,
  personW: 230 / 3.412,
  kitchenW: 1200 / 3.412,
} as const;
const KW_PER_TON = 3.517;
const RAD = Math.PI / 180;
const SIDES: Side[] = ["n", "e", "s", "w"];
/** Which way a plan side faces before the building turns, degrees clockwise from north. */
const SIDE_DEG: Record<Side, number> = { n: 0, e: 90, s: 180, w: 270 };

export interface Weather {
  tz: number;
  tamb_c: number[];
  dni_wm2: number[];
  dhi_wm2: number[];
}

export interface RoomCooling {
  room: string;
  storey: number;
  /** The room's own peak, W, and the hour of the year it comes. */
  watts: number;
  hour: number;
}

export interface Cooling {
  rooms: RoomCooling[];
  /** The house's peak hour: W, the hour of the year, and the outdoor temperature then. */
  watts: number;
  hour: number;
  outdoorC: number;
  /** Of the peak: through the glass (sun and conduction), walls and roof, air, people and kitchen. */
  parts: { glass: number; envelope: number; air: number; internal: number };
  kw: number;
  tons: number;
  /** The typical year's hottest hour, °C. */
  hottestC: number;
}

/** The sun's altitude and azimuth for an hour of the typical year (local standard time). */
export function sunForHour(lat: number, lon: number, tz: number, hour: number) {
  const day = Math.floor(hour / 24) + 1;
  // Equation of time (Spencer 1971), minutes; the hour's middle.
  const b = (2 * Math.PI * (day - 1)) / 365;
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(b) - 0.032077 * Math.sin(b) - 0.014615 * Math.cos(2 * b) - 0.04089 * Math.sin(2 * b));
  const solar = (hour % 24) + 0.5 + (lon - 15 * tz) / 15 + eot / 60;
  const phi = lat * RAD;
  const dec = declination(day) * RAD;
  const h = (solar - 12) * 15 * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / RAD + 180;
  return { altDeg: alt / RAD, azDeg: (az + 360) % 360 };
} // prettier-ignore

/** Sun on a vertical surface facing `facingDeg`, W/m²: beam (to be shaded) and the rest. */
function onWall(dni: number, dhi: number, alt: number, az: number, facingDeg: number) {
  const ghi = dni * Math.max(0, Math.sin(alt * RAD)) + dhi;
  const cosInc = Math.cos(alt * RAD) * Math.cos((az - facingDeg) * RAD);
  return {
    beam: alt > 0 ? dni * Math.max(0, cosInc) : 0,
    rest: dhi * 0.5 + ghi * COOLING.albedo * 0.5,
    ghi,
  };
}

/** Share of a window in the eave's shadow: the shadow drops overhang × tan(profile angle). */
function shaded(
  alt: number,
  az: number,
  facingDeg: number,
  overhangM: number,
  gapM: number,
  heightM: number,
) {
  const gamma = Math.abs(((az - facingDeg + 540) % 360) - 180);
  if (overhangM <= 0 || alt <= 0 || gamma >= 90) return 0;
  const drop = overhangM * (Math.tan(alt * RAD) / Math.cos(gamma * RAD));
  return Math.max(0, Math.min(1, (drop - gapM) / heightM));
}

export function coolingLoads(plan: BuildingPlan, rotY: number, lat: number, lon: number, w: Weather, a: Assumptions): Cooling | null {
  const n = w.tamb_c.length;
  if (!n) return null;
  const turn = (-rotY * 180) / Math.PI; // the building turns anticlockwise seen from above
  const facing = (side: Side) => (((SIDE_DEG[side] + turn) % 360) + 360) % 360;
  const levels = levelPlans(plan);
  const top = levels.length - 1;
  const panes = glazing(plan, rotY);
  const bedrooms = levels.reduce((s, v) => s + v.rooms.filter((r) => r.type === "bedroom").length, 0);
  const living = levels.flatMap((v) => v.rooms).filter((r) => r.type === "bedroom" || r.type === "living");
  const kitchen = levels.flatMap((v) => v.rooms).find((r) => r.type === "kitchen") ?? levels[0].rooms.find((r) => r.type === "living");
  const dwelling = bedrooms > 0 || living.length > 0;
  const people = dwelling ? bedrooms + 1 : 0;

  // Each room's fixed parts: its opaque walls by facing, ceiling, volume, glass and gains.
  type Part = { room: string; storey: number; walls: [number, number][]; ceiling: number; volume: number; glass: typeof panes; gain: number };
  const parts: Part[] = [];
  levels.forEach((lv, k) => {
    for (const r of lv.rooms) {
      const glass = panes.filter((p) => p.storey === k && p.roomId === r.id);
      const walls: [number, number][] = [];
      for (const side of SIDES) {
        if (!isExterior(lv, sideSegment(r, side))) continue;
        const gross = (side === "n" || side === "s" ? r.w : r.d) * lv.wall_height;
        const f = facing(side);
        const g = glass.filter((p) => Math.abs(((p.facingDeg - f + 540) % 360) - 180) < 1).reduce((s, p) => s + p.widthM * p.heightM, 0);
        walls.push([f, Math.max(0, gross - g)]);
      }
      let gain = 0;
      if (people && living.some((x) => x.id === r.id)) gain += (people * COOLING.personW) / living.length;
      if (dwelling && kitchen?.id === r.id) gain += COOLING.kitchenW;
      parts.push({ room: r.name, storey: k, walls, ceiling: k === top ? r.w * r.d : 0, volume: r.w * r.d * lv.wall_height, glass, gain });
    }
  });

  const roomPeak = parts.map(() => ({ watts: 0, hour: 0 }));
  let best = { watts: -Infinity, hour: 0, parts: { glass: 0, envelope: 0, air: 0, internal: 0 } };
  let hottest = -Infinity;
  for (let h = 0; h < n; h++) {
    const t = w.tamb_c[h];
    hottest = Math.max(hottest, t);
    const dT = t - INDOOR_C;
    const sun = sunForHour(lat, lon, w.tz, h);
    const dni = w.dni_wm2[h];
    const dhi = w.dhi_wm2[h];
    const ghi = dni * Math.max(0, Math.sin(sun.altDeg * RAD)) + dhi;
    // Skip cool, sunless hours: they can't be the peak.
    if (dT < -3 && ghi < 50) continue;
    let total = 0;
    const sum = { glass: 0, envelope: 0, air: 0, internal: 0 };
    parts.forEach((p, i) => {
      let glass = 0;
      for (const g of p.glass) {
        const s = onWall(dni, dhi, sun.altDeg, sun.azDeg, g.facingDeg);
        const lit = 1 - shaded(sun.altDeg, sun.azDeg, g.facingDeg, g.overhangM, g.gapM, g.heightM);
        const area = g.widthM * g.heightM;
        glass += area * (COOLING.shgc * (s.beam * lit + s.rest) + a.windowU * dT);
      }
      let envelope = 0;
      for (const [f, area] of p.walls) {
        const s = onWall(dni, dhi, sun.altDeg, sun.azDeg, f);
        envelope += a.wallU * area * (dT + COOLING.alphaOverHo * (s.beam + s.rest));
      }
      envelope += a.ceilingU * p.ceiling * (dT + COOLING.alphaOverHo * ghi - COOLING.skyK);
      const air = 0.33 * a.airChanges * p.volume * dT;
      const room = Math.max(0, glass + envelope + air + p.gain);
      if (room > roomPeak[i].watts) roomPeak[i] = { watts: room, hour: h };
      total += room;
      sum.glass += glass;
      sum.envelope += envelope;
      sum.air += air;
      sum.internal += p.gain;
    });
    if (total > best.watts) best = { watts: total, hour: h, parts: sum };
  }
  if (best.watts === -Infinity) return null;
  const watts = Math.max(0, best.watts);
  return {
    rooms: parts.map((p, i) => ({ room: p.room, storey: p.storey, ...roomPeak[i] })),
    watts,
    hour: best.hour,
    outdoorC: w.tamb_c[best.hour],
    parts: best.parts,
    kw: watts / 1000,
    tons: watts / 1000 / KW_PER_TON,
    hottestC: hottest,
  };
} // prettier-ignore

/** "Jul 14, 3 pm" for an hour of the typical year. */
export function hourLabel(hour: number): string {
  const d = new Date(Date.UTC(2023, 0, 1) + hour * 3_600_000);
  const h = d.getUTCHours();
  const clock = h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, ${clock}`;
}
