import { describe, expect, it } from "vitest";
import type { Block, SoilUnit } from "../../api/types";
import { DEFAULT_ASSUMPTIONS } from "../../building/systems";
import { housePlan } from "../../building/templates";
import { gridHeightAt } from "../../terrain/grid";
import { footprints, layoutAnalysis } from "../layout";
import { buildingFootprint } from "../../building/setbacks";

const block = (id: string, type: Block["type"], x: number, z: number, plan = false): Block => ({
  id,
  type,
  position: [x, 0, z],
  rotation_y: 0,
  scale: 1,
  plan: plan ? housePlan() : null,
});

const base = {
  boundary: null,
  heightAt: null,
  trees: null,
  hddF: null,
  assumptions: DEFAULT_ASSUMPTIONS,
};

const none = { rating: null, reasons: [] };
const soil: SoilUnit = {
  mukey: "1",
  symbol: "LoD",
  name: "Lonti complex",
  farmland_class: null,
  component: "Lonti",
  pct_of_map_unit: 60,
  drainage: "Well drained",
  hydrologic_group: "C",
  ratings: {
    septic: none,
    dwelling: { rating: "Very limited", reasons: ["Shrink-swell"] },
    road: none,
    solar: none,
  },
  parcel_pct: null,
};

describe("the report's layout analysis", () => {
  it("says what it can't know instead of guessing", () => {
    const a = layoutAnalysis({ ...base, blocks: [block("h", "house", 0, 0, true)] });
    expect(a.setbacks).toBeNull(); // no well or septic placed
    expect(a.earthworks).toEqual([{ name: housePlan().name, pad: null, soil: null }]); // no land heights
    expect(a.fire).toEqual({ counts: null, buildings: 1 }); // no tree map
    expect(a.heating!.kwhYear).toBeNull(); // no degree days
    expect(a.heating!.env.ua).toBeGreaterThan(0);
  });

  it("runs every analysis with land, trees and degree days", () => {
    // A 41 x 41 grid over ±100 m, rising 0.1 m per metre to the east.
    const n = 41;
    const heights = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) heights[row * n + col] = 100 + (col - 20) * 5 * 0.1;
    const heightAt = gridHeightAt(heights, n, 100, 100);
    expect(heightAt(10, 0)).toBeCloseTo(1, 6);
    expect(heightAt(150, 0)).toBeNull();

    const a = layoutAnalysis({
      ...base,
      blocks: [
        block("h", "house", 0, 0, true),
        block("s", "septic", 0, 40),
        block("w", "well", 0, -60),
        block("t", "tank", 30, 30),
      ],
      heightAt,
      trees: [
        [0, -12, 8, 2], // crown reaches into zone 1
        [0, -60, 8, 2], // beyond zone 2
      ],
      hddF: 4000,
      soilAt: (x, z) => (x === 0 && z === 0 ? soil : null),
    });
    expect(a.earthworks[0].soil).toBe(soil);
    expect(a.setbacks!.length).toBeGreaterThan(0);
    expect(a.earthworks).toHaveLength(1); // only buildings with plans get pads
    expect(a.earthworks[0].pad!.reliefM).toBeGreaterThan(1);
    expect(a.fire.counts).toEqual([0, 1, 0]);
    expect(a.heating!.kwhYear).toBeCloseTo((a.heating!.env.ua * 4000 * (5 / 9) * 24) / 1000, 6);
  });
});

describe("one footprint", () => {
  it("is the outside face of the walls, as the setbacks and drawings use", () => {
    const b = block("h", "house", 3, 4, true);
    const [f] = footprints([b]);
    // housePlan is 10 x 8 m on centrelines: 10.2 x 8.2 m outside.
    expect(f.halfW).toBeCloseTo(5.1, 9);
    expect(f.halfD).toBeCloseTo(4.1, 9);
    expect(f).toEqual(buildingFootprint(b));
  });
});
