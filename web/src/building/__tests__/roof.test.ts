import { describe, expect, it } from "vitest";
import { EXTERIOR_WALL } from "../plan";
import { faceArea, roofFaces } from "../roof";
import { TEMPLATES } from "../templates";

const total = (plan: ReturnType<typeof TEMPLATES.house>) =>
  roofFaces(plan).reduce((s, f) => s + faceArea(f), 0);

describe("roof faces", () => {
  const base = TEMPLATES.house(); // 10 x 8 m, 0.5 m overhang
  const plan = (type: "gable" | "hip" | "shed" | "flat", ridge: "x" | "y" = "x", pitch = 30) => ({
    ...base,
    roof: { ...base.roof, type, ridge, pitch_deg: pitch },
  });
  const eaves = (10 + EXTERIOR_WALL + 1) * (8 + EXTERIOR_WALL + 1);

  it.each(["gable", "hip", "shed"] as const)("a %s roof covers the eaves at its pitch", (type) => {
    // (A hip with its ridge along the short side comes to a point with steeper ends, as the 3D
    // model draws it, so only the long-ridge hip has one pitch all round.)
    for (const ridge of type === "hip" ? (["x"] as const) : (["x", "y"] as const)) {
      expect(total(plan(type, ridge))).toBeCloseTo(eaves / Math.cos(Math.PI / 6), 6);
    }
    if (type === "hip") {
      expect(total(plan("hip", "y"))).toBeGreaterThan(eaves / Math.cos(Math.PI / 6));
    }
  });

  it("a flat roof is the eaves rectangle at wall height", () => {
    const f = roofFaces(plan("flat"));
    expect(f).toHaveLength(1);
    expect(faceArea(f[0])).toBeCloseTo(eaves, 6);
    expect(f[0].every(([, y]) => y === base.wall_height)).toBe(true);
  });

  it("puts a gable's ridge in the middle at the right height, turning with the ridge", () => {
    const [north] = roofFaces(plan("gable", "x", 30));
    const ridgeY = Math.max(...north.map((p) => p[1]));
    const ez = 4 + EXTERIOR_WALL / 2 + 0.5;
    const y0 = base.wall_height - 0.5 * Math.tan(Math.PI / 6);
    expect(ridgeY).toBeCloseTo(y0 + ez * Math.tan(Math.PI / 6), 6);
    // Ridge along y: the high points sit on x = 0.
    const [first] = roofFaces(plan("gable", "y", 30));
    const high = first.filter((p) => Math.abs(p[1] - Math.max(...first.map((q) => q[1]))) < 1e-9);
    expect(high.every(([x]) => Math.abs(x) < 1e-9)).toBe(true);
  });
});
