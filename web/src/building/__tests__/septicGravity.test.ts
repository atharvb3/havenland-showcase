import { describe, expect, it } from "vitest";
import type { Block, SoilUnit } from "../../api/types";
import { septicParts } from "../septic";
import { buildingFootprint, fieldSoil, septicFall, setbackChecks } from "../setbacks";
import { placeSeptic, septicSiting, type SitingInput } from "../septicSiting";
import { housePlan, TEMPLATES } from "../templates";

const block = (id: string, type: Block["type"], x: number, z: number, rot = 0): Block => ({
  id,
  type,
  position: [x, 0, z],
  rotation_y: rot,
  scale: 1,
});
const house = (x: number, z: number) =>
  ({ ...block("h", "house", x, z), plan: housePlan() }) as Block;
// The ground rises to the north (z is south): 5 cm a metre.
const slope = (_x: number, z: number) => -0.05 * z;

describe("septic gravity", () => {
  it("flags a field uphill of its tank and a tank uphill of the house", () => {
    // Default turn: the field lies north of the tank, uphill; the house is south, downhill.
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0), house(0, 15)],
      heightAt: slope,
    });
    const get = (id: string) => checks.find((c) => c.id === id)!;
    expect(get("field0-fall")).toMatchObject({ status: "watch" });
    expect(get("field0-fall").value).toMatch(/needs a pump \/ pressure system/);
    expect(get("tank0-fall")).toMatchObject({ status: "watch" });
    expect(get("tank0-fall").value).toMatch(/higher: needs a pump/);
  });

  it("passes building → tank → field downhill", () => {
    // Turned round: the field is south (downhill) and the house north (uphill).
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0, Math.PI), house(0, -15)],
      heightAt: slope,
    });
    const get = (id: string) => checks.find((c) => c.id === id)!;
    expect(get("tank0-fall").status).toBe("pass");
    expect(get("field0-fall").status).toBe("pass");
    expect(get("tank0-order").status).toBe("pass");
  });

  it("measures the field's highest point, not just its centre", () => {
    const { tank, field } = septicParts(0, 0, Math.PI / 2); // field to the west, across the slope
    const fall = septicFall(tank, field, null, slope)!;
    // The field spans 9 m north-south: its north edge is 4.5 m north of the tank.
    expect(fall.fieldDropM).toBeCloseTo(-0.05 * 4.5, 6);
    expect(fall.fieldMidDropM).toBeCloseTo(0, 6);
    expect(fall.tankDropM).toBeNull();
  });

  it("serves the nearest building with plumbing, not a nearer greenhouse", () => {
    const greenhouse = {
      ...block("g", "greenhouse", 0, -14),
      plan: TEMPLATES.greenhouse(),
    } as Block;
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0, Math.PI), greenhouse, house(0, -30)],
      heightAt: slope,
    });
    expect(checks.find((c) => c.id === "tank0-fall")!.label).toBe(
      `Septic tank below ${housePlan().name}`,
    );
    expect(checks.find((c) => c.id === "tank0-fall")!.label).not.toMatch(/Greenhouse/i);
  });

  it("checks nothing without land heights", () => {
    const checks = setbackChecks({ blocks: [block("s", "septic", 0, 0), house(0, 15)] });
    expect(checks.some((c) => c.id.endsWith("-fall"))).toBe(false);
  });
});

const unit = (mukey: string, rating: string | null, reasons: string[] = []): SoilUnit =>
  ({
    mukey,
    symbol: mukey.toUpperCase(),
    component: `Soil ${mukey}`,
    ratings: { septic: { rating, reasons } },
  }) as unknown as SoilUnit;

describe("soil under the drain field", () => {
  const good = unit("a", "Not limited");
  const bad = unit("b", "Very limited", ["Depth to bedrock", "Seepage"]);
  // West of x = 0 is good soil, east is very limited.
  const soilAt = (x: number) => (x < 0 ? good : bad);

  it("fails a field that sits on very limited soil, with the engineered-system wording", () => {
    const checks = setbackChecks({ blocks: [block("s", "septic", 0, 0)], soilAt });
    const c = checks.find((x) => x.id === "septic-soil0")!;
    expect(c.status).toBe("fail");
    expect(c.value).toMatch(/^Very limited \(B Soil b, 50% of the field\): depth to bedrock/);
    expect(c.rule).toMatch(/percolation test and an engineered system/);
    // The site point's rating doesn't override the field's own soil.
    const withPoint = setbackChecks({
      blocks: [block("s", "septic", 0, 0)],
      soilAt,
      septicRating: "Not limited",
    });
    expect(withPoint.find((x) => x.id === "septic-soil0")!.status).toBe("fail");
    expect(withPoint.some((x) => x.id === "septic-soil")).toBe(false);
  });

  it("passes a field wholly on good soil, and ignores a sliver at the edge", () => {
    const checks = setbackChecks({ blocks: [block("s", "septic", -20, 0)], soilAt });
    expect(checks.find((x) => x.id === "septic-soil0")).toMatchObject({ status: "pass" });
    // A field 2 m west of the soil line: its east quarter is on the very limited soil.
    const { field } = septicParts(-2, 0, 0);
    const soil = fieldSoil(field, (x) => (x < 0 ? good : bad));
    expect(soil.rating).toBe("Very limited");
    expect(soil.share).toBeCloseTo(0.25);
    // One corner sample of 32 (3%) on bad soil: too small to decide the field.
    const sliver = fieldSoil(field, (x, z) => (x >= 0.5 && z < -18 ? bad : good));
    expect(sliver.units[0].share).toBeGreaterThan(0.9);
    expect(sliver.rating).toBe("Not limited");
  });

  it("says unknown, not a pass, where the survey has no polygon or rating", () => {
    const none = setbackChecks({ blocks: [block("s", "septic", 0, 0)], soilAt: () => null });
    expect(none.find((x) => x.id === "septic-soil0")).toMatchObject({
      status: "watch",
      value: "unknown (no soil survey polygon under the field)",
    });
    const unrated = setbackChecks({
      blocks: [block("s", "septic", 0, 0)],
      soilAt: () => unit("c", null),
    });
    expect(unrated.find((x) => x.id === "septic-soil0")!.value).toMatch(/isn't rated/);
  });
});

describe("placing the septic field downhill", () => {
  const n = 81;
  const r = 100;
  const cell = (2 * r) / (n - 1);
  const heights = new Float32Array(n * n);
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) heights[row * n + col] = slope(0, -r + row * cell);
  const square = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const input = (h: Block): SitingInput => ({
    heights,
    n,
    r,
    boundary: square(-80, -80, 80, 80),
    center: [0, 0],
    soils: [{ rings: [square(-100, -100, 100, 100)], rating: "Not limited" }],
    wells: [],
    buildings: [buildingFootprint(h)],
  });

  it("turns the tank toward the building, with the field below it", () => {
    const h = house(0, -40); // uphill, to the north
    const siting = septicSiting(input(h));
    const p = placeSeptic(siting, input(h), slope)!;
    expect(p.gravity).toBe(true);
    expect(p.fieldZ).toBeGreaterThan(-40); // the field is south of (below) the house
    expect(p.tankDropM!).toBeGreaterThanOrEqual(0);
    expect(p.fieldDropM!).toBeGreaterThanOrEqual(0);
    const checks = setbackChecks({
      blocks: [h, { ...block("s", "septic", p.x, p.z, p.rotY) }],
      heightAt: slope,
    });
    for (const id of ["tank0-order", "tank0-fall", "field0-fall", "tank0-bldg0", "field0-bldg0"])
      expect(checks.find((c) => c.id === id)!.status).toBe("pass");
  });

  it("says it can't drain by gravity when every spot is uphill of the building", () => {
    const h = house(0, 70); // at the parcel's low southern edge
    const siting = septicSiting(input(h));
    const p = placeSeptic(siting, input(h), slope)!;
    expect(p).not.toBeNull();
    expect(p.gravity).toBe(false);
  });
});
