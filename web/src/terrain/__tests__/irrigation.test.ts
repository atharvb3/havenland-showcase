import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { GARDEN_BED_M2 } from "../../building/sizes";
import { gardenWater, KC, plantedAreas } from "../irrigation";
import type { SurfaceEdit } from "../edits";

// A semi-arid year: evapotranspiration far over the rain in summer (mm a month).
const climate = {
  et0_mm_month: [50, 65, 105, 140, 180, 210, 205, 180, 145, 105, 65, 50],
  precip_mm_month: [30, 30, 25, 10, 8, 5, 60, 70, 35, 25, 20, 30],
};
const lawn: SurfaceEdit = {
  id: "l",
  type: "surface",
  material: "lawn",
  depth: 0.1,
  shape: { kind: "rect", x: 0, z: 0, w: 10, d: 10, rot: 0 },
};
const garden: Block = { id: "g", type: "garden", position: [0, 0, 0], rotation_y: 0, scale: 1 };

describe("garden water", () => {
  it("counts lawn surfaces and the garden blocks' beds", () => {
    expect(plantedAreas([garden], [lawn])).toEqual({ lawnM2: 100, bedsM2: GARDEN_BED_M2 });
  });

  it("adds what the plants use less the rain, month by month", () => {
    const w = gardenWater(climate, { lawnM2: 100, bedsM2: 0 })!;
    // June: 0.95 × 210 − 5 = 194.5 mm over 100 m² = 19,450 L.
    expect(w.monthlyL[5]).toBeCloseTo((KC.lawnCool * 210 - 5) * 100);
    // January: 0.95 × 50 = 47.5 mm, more than the 30 mm of rain: 1,750 L.
    expect(w.monthlyL[0]).toBeCloseTo((KC.lawnCool * 50 - 30) * 100);
    expect(w.peakMonth).toBe(5);
    expect(w.peakWeekL).toBeCloseTo((w.monthlyL[5] / 30) * 7);
    // Warm-season grass uses less.
    expect(gardenWater(climate, { lawnM2: 100, bedsM2: 0 }, "warm")!.yearL).toBeLessThan(w.yearL);
  });

  it("never counts rain over the need as negative, and is unknown without the record", () => {
    const wet = { et0_mm_month: Array(12).fill(20), precip_mm_month: Array(12).fill(100) };
    expect(gardenWater(wet, { lawnM2: 50, bedsM2: 10 })!.yearL).toBe(0);
    expect(
      gardenWater({ et0_mm_month: null, precip_mm_month: null }, { lawnM2: 1, bedsM2: 0 }),
    ).toBeNull();
    expect(gardenWater(null, { lawnM2: 1, bedsM2: 0 })).toBeNull();
  });
});
