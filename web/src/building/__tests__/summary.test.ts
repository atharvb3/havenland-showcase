import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { delta, layoutSummary } from "../summary";
import { cabinPlan } from "../templates";
import { newEdit, type DriveEdit, type HeightAt } from "../../terrain/edits";

const slope: HeightAt = (x) => 0.1 * x;
const cabin = (id: string, x = 0): Block => ({
  id,
  type: "cabin",
  position: [x, 0, 0],
  rotation_y: 0,
  scale: 1,
  plan: cabinPlan(),
});
const get = (rows: ReturnType<typeof layoutSummary>, key: string) =>
  rows.find((r) => r.key === key)!.value;

describe("layout summary", () => {
  it("counts what's built and covered", () => {
    const rows = layoutSummary([cabin("a"), cabin("b", 30)], [], slope);
    expect(get(rows, "buildings")).toBe(2);
    expect(get(rows, "bedrooms")).toBe(2);
    expect(get(rows, "floor")).toBeGreaterThan(2 * 48);
    expect(get(rows, "roof")).toBeGreaterThan(2 * 48);
    expect(get(rows, "cut")).toBe(0);
    expect(get(rows, "grade")).toBeNull(); // no driveway
  });

  it("measures earthworks and drives on the ground, unknown without it", () => {
    const pad = newEdit("level", { kind: "rect", x: 0, z: 0, w: 10, d: 10, rot: 0 }, slope)!;
    const drive: DriveEdit = {
      id: "d",
      name: null,
      type: "drive",
      shape: {
        kind: "path",
        x: -40,
        z: 0,
        w: 3.6,
        d: 3.6,
        rot: 0,
        points: [
          [0, 0],
          [30, 0],
        ],
      },
      max_grade: 0.15,
      batter: 2,
      surface: "gravel",
      depth: 0.15,
    };
    const rows = layoutSummary([], [pad, drive], slope);
    expect(get(rows, "cut")).toBeGreaterThan(5);
    expect(get(rows, "fill")).toBeGreaterThan(5);
    expect(get(rows, "drive")).toBeCloseTo(30);
    expect(get(rows, "grade")).toBeCloseTo(10, 0);
    const blind = layoutSummary([], [pad], null);
    expect(get(blind, "cut")).toBeNull();
    expect(blind.find((r) => r.key === "cut")!.why).toBe("no elevation grid");
  });

  it("takes differences only between known values", () => {
    expect(delta(5, 3)).toBe(2);
    expect(delta(null, 3)).toBeNull();
  });
});
