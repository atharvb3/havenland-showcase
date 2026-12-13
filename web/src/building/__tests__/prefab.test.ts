import { describe, expect, it } from "vitest";
import { validatePlan } from "../plan";
import { PREFABS, prefabById, prefabHalf, prefabPlan, zoningSays } from "../prefab";
import { houseSiting, steepestOnLine, type HouseSitingInput } from "../houseSiting";

const FT = 0.3048;

describe("prefab homes", () => {
  it("every preset makes a valid one-room plan at its size", () => {
    for (const p of PREFABS) {
      const plan = prefabPlan(p);
      expect(validatePlan(plan)).toEqual([]);
      expect(plan.width).toBeCloseTo(Math.max(p.wFt, p.lFt) * FT, 2);
      expect(plan.depth).toBeCloseTo(Math.min(p.wFt, p.lFt) * FT, 2);
    }
    expect(prefabHalf({ wFt: 16, lFt: 76 }).halfW).toBeCloseTo(11.58, 2);
  });

  it("reads only what the district's own name says", () => {
    const single = prefabById("single");
    const double = prefabById("double");
    const r1l = "Residential; Single Family Limited to site built structures only";
    const rmm =
      "Residential; Single Family; site built, factory built and Multi-Sectional Manufactured Homes, no single-wide manufactured homes";
    expect(zoningSays(r1l, double)).toMatch(/site-built homes only/);
    expect(zoningSays(rmm, single)).toMatch(/doesn't allow single-wide/);
    expect(zoningSays(rmm, double)).toMatch(/check the ordinance/);
    expect(zoningSays("Agricultural", single)).toBeNull();
    expect(zoningSays(null, single)).toBeNull();
    expect(zoningSays(rmm, prefabById("tiny"))).toBeNull();
  });
});

describe("delivery grade", () => {
  it("finds the steepest 10 m on the way in", () => {
    // Flat, then a 2 m rise between x = 40 and 50 (20%), then flat.
    const ground = (x: number) => (x < 40 ? 0 : x < 50 ? (x - 40) * 0.2 : 2);
    expect(steepestOnLine((x) => ground(x), 0, 0, 100, 0)).toBeCloseTo(20, 0);
    expect(steepestOnLine(() => 5, 0, 0, 100, 0)).toBe(0);
    expect(steepestOnLine(() => null, 0, 0, 100, 0)).toBeNull();
    expect(steepestOnLine(() => 0, 0, 0, 5, 0)).toBeNull(); // shorter than a step
  });

  it("scores a prefab spot by its haul from the road, and unknown without roads", () => {
    const n = 101;
    const r = 150;
    const heights = new Float32Array(n * n).fill(100);
    const input: HouseSitingInput = {
      kind: "prefab",
      heights,
      n,
      r,
      boundary: [
        [-120, -120],
        [120, -120],
        [120, 120],
        [-120, 120],
      ],
      center: [0, 0],
      buildable: null,
      setbackM: 10,
      ...prefabHalf(prefabById("single")),
      buildings: [],
      fields: [],
      wells: [],
      trees: null,
      roads: [
        [
          [-150, 140],
          [150, 140],
        ],
      ],
      soils: [],
      sun: null,
    };
    const s = houseSiting(input);
    expect(s.spots.length).toBeGreaterThan(0);
    expect(s.spots[0].parts.haul?.text).toMatch(/in from the nearest mapped road, steepest 0%/);
    const none = houseSiting({ ...input, roads: null });
    expect(none.unknown).toContain("haul");
  });
});
