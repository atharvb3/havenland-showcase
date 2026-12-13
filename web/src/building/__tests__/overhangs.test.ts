import { describe, expect, it } from "vitest";
import { overhangs } from "../overhangs";
import { cabinPlan } from "../templates";

describe("passive-solar overhangs", () => {
  it("measures the eave over the south glass at the solstices' noons", () => {
    const r = overhangs(cabinPlan(), 0, 40)!;
    expect(r.summerAltDeg).toBeCloseTo(73.44);
    expect(r.winterAltDeg).toBeCloseTo(26.56);
    // Only the south glass door faces within 45° of south.
    expect(r.windows.map((w) => w.id)).toEqual(["front"]);
    const w = r.windows[0];
    expect(w.facingDeg).toBeCloseTo(180);
    expect(w.underEave).toBe(true);
    // 2.7 m wall, less the 0.5 m eave's drop at 30°, less the 2.032 m door: 0.38 m gap.
    expect(w.gapM).toBeCloseTo(2.7 - 0.5 * Math.tan(Math.PI / 6) - 2.032, 3);
    const tanS = Math.tan((73.44 * Math.PI) / 180);
    expect(w.summerShaded).toBeCloseTo((0.5 * tanS - w.gapM) / 2.032, 2);
    expect(w.winterSunlit).toBe(1);
    expect(w.needM).toBeCloseTo(0.717, 2);
    expect(w.maxM).toBeCloseTo(0.758, 2);
  });

  it("follows the building's turn and the hemisphere", () => {
    // Turned half round: the north windows face south.
    const turned = overhangs(cabinPlan(), Math.PI, 40)!;
    expect(turned.windows.map((w) => w.id).sort()).toEqual(["bn", "ln"]);
    // South of the equator the sunny side is the north.
    const south = overhangs(cabinPlan(), 0, -35)!;
    expect(south.windows.map((w) => w.id).sort()).toEqual(["bn", "ln"]);
    expect(south.windows[0].facingDeg).toBeCloseTo(0);
  });

  it("gives a gable end no eave and skips the tropics and the poles", () => {
    const plan = { ...cabinPlan(), roof: { ...cabinPlan().roof, ridge: "y" as const } };
    const w = overhangs(plan, 0, 40)!.windows[0];
    expect(w.underEave).toBe(false);
    expect(w.summerShaded).toBe(0);
    expect(overhangs(cabinPlan(), 0, 10)).toBeNull();
    expect(overhangs(cabinPlan(), 0, 70)).toBeNull();
  });
});

describe("noon sun by month", () => {
  it("follows the declination: shaded in midsummer, sunlit in midwinter", () => {
    const w = overhangs(cabinPlan(), 0, 40)!.windows[0];
    expect(w.monthlySunlit).toHaveLength(12);
    // June 21st matches the summer solstice figure; December the winter one.
    expect(w.monthlySunlit[5]).toBeCloseTo(1 - w.summerShaded, 1);
    expect(w.monthlySunlit[11]).toBeCloseTo(w.winterSunlit, 2);
    // More sun in March than in June.
    expect(w.monthlySunlit[2]).toBeGreaterThan(w.monthlySunlit[5]);
  });

  it("puts the declination near the solstices' tilt", async () => {
    const { declination } = await import("../overhangs");
    expect(declination(172)).toBeCloseTo(23.44, 0);
    expect(declination(355)).toBeCloseTo(-23.44, 0);
    expect(Math.abs(declination(80))).toBeLessThan(1);
  });
});
