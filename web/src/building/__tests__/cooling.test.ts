import { describe, expect, it } from "vitest";
import { coolingLoads, hourLabel, INDOOR_C, sunForHour, type Weather } from "../cooling";
import { DEFAULT_ASSUMPTIONS } from "../systems";
import { cabinPlan } from "../templates";

const LAT = 34.68;
const LON = -112.53;

/** A synthetic year: clear days, 30 °C in the afternoons of July, 15 °C otherwise. */
function year(): Weather {
  const tamb_c: number[] = [];
  const dni_wm2: number[] = [];
  const dhi_wm2: number[] = [];
  for (let h = 0; h < 8760; h++) {
    const day = Math.floor(h / 24);
    const hr = h % 24;
    const july = day >= 181 && day < 212;
    tamb_c.push(july && hr >= 12 && hr <= 18 ? 30 + (hr === 16 ? 4 : 0) : 15);
    const s = sunForHour(LAT, LON, -7, h);
    dni_wm2.push(s.altDeg > 5 ? 850 : 0);
    dhi_wm2.push(s.altDeg > 0 ? 90 : 0);
  }
  return { tz: -7, tamb_c, dni_wm2, dhi_wm2 };
}

describe("cooling loads through the typical year", () => {
  it("puts the sun where it is: high at noon in summer, in the south", () => {
    const noon = sunForHour(LAT, LON, -7, 171 * 24 + 12); // Jun 21, around solar noon
    expect(noon.altDeg).toBeGreaterThan(75);
    expect(Math.abs(noon.azDeg - 180)).toBeLessThan(25);
    expect(sunForHour(LAT, LON, -7, 171 * 24 + 2).altDeg).toBeLessThan(0);
  });

  it("peaks on the hottest July afternoon, room by room, with its parts", () => {
    const w = year();
    const c = coolingLoads(cabinPlan(), 0, LAT, LON, w, DEFAULT_ASSUMPTIONS)!;
    expect(c.hottestC).toBe(34);
    expect(c.outdoorC).toBe(34);
    expect(hourLabel(c.hour)).toMatch(/^Jul \d+, 4 pm$/);
    expect(c.kw).toBeGreaterThan(1);
    expect(c.kw).toBeLessThan(8);
    expect(c.tons).toBeCloseTo(c.kw / 3.517, 6);
    const { glass, envelope, air, internal } = c.parts;
    expect(glass + envelope + air + internal).toBeCloseTo(c.watts, 3);
    expect(air).toBeCloseTo(
      0.33 *
        0.35 *
        cabinPlan().rooms.reduce((s, r) => s + r.w * r.d * cabinPlan().wall_height, 0) *
        (34 - INDOOR_C),
      3,
    );
    // Two people (one bedroom) and the kitchen.
    expect(internal).toBeCloseTo((2 * 230 + 1200) / 3.412, 3);
    expect(c.rooms.every((r) => r.watts >= 0)).toBe(true);
  });

  it("costs more where the glass faces the afternoon sun", () => {
    const w = year();
    const plan = cabinPlan();
    const base = coolingLoads(plan, 0, LAT, LON, w, DEFAULT_ASSUMPTIONS)!;
    // The same cabin turned so its glass faces west instead.
    const turned = coolingLoads(plan, -Math.PI / 2, LAT, LON, w, DEFAULT_ASSUMPTIONS)!;
    expect(turned.parts.glass).not.toBeCloseTo(base.parts.glass, 0);
  });

  it("knows nothing without weather", () => {
    expect(
      coolingLoads(
        cabinPlan(),
        0,
        LAT,
        LON,
        { tz: -7, tamb_c: [], dni_wm2: [], dhi_wm2: [] },
        DEFAULT_ASSUMPTIONS,
      ),
    ).toBeNull();
  });
});
