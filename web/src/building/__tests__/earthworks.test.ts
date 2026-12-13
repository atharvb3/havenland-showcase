import { describe, expect, it } from "vitest";
import { padEarthworks } from "../earthworks";

describe("pad earthworks", () => {
  it("balances cut and fill on an even slope", () => {
    // 10% fall to the east across a 10 x 8 m pad (no margin): cut = fill = g D W² / 8.
    const e = padEarthworks((x) => 0.1 * x, 0, 0, 0, 10, 8, 0)!;
    expect(e.areaM2).toBeCloseTo(80, 6);
    expect(e.cutM3).toBeCloseTo((0.1 * 8 * 100) / 8, 1);
    expect(e.fillM3).toBeCloseTo(e.cutM3, 6);
    expect(e.reliefM).toBeCloseTo(0.95, 2); // sample centres, 0.25 m in from each edge
    expect(e.maxCutM).toBeCloseTo(e.reliefM / 2, 6);
  });

  it("turns with the building", () => {
    // The same slope with the building turned 90°: its 8 m side now runs along the fall.
    const e = padEarthworks((x) => 0.1 * x, 0, 0, Math.PI / 2, 10, 8, 0)!;
    expect(e.cutM3).toBeCloseTo((0.1 * 10 * 64) / 8, 1);
  });

  it("is nothing on flat ground, and unknown off the land", () => {
    expect(padEarthworks(() => 5, 0, 0, 0, 10, 8)!.cutM3).toBe(0);
    expect(padEarthworks((x) => (x > 4 ? null : 0), 0, 0, 0, 10, 8)).toBeNull();
  });
});
