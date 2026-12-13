import { describe, expect, it } from "vitest";
import { lotYield } from "../lots";
import { enclosedM2 } from "../../terrain/landwork";
import type { LandShape } from "../../terrain/edits";

describe("lot yield", () => {
  it("is the smaller of the area's and the frontage's counts", () => {
    // 20 acres, 5-acre lots, 1,000 ft of road frontage, 300 ft each.
    const y = lotYield({
      areaM2: 20 * 4046.86,
      frontageM: 1000 / 3.28084,
      minAreaM2: 5 * 4046.86,
      minFrontageM: 300 / 3.28084,
    });
    expect(y).toEqual({ byArea: 4, byFrontage: 3, most: 3 });
    // No frontage minimum: area alone.
    expect(
      lotYield({
        areaM2: 20 * 4046.86,
        frontageM: null,
        minAreaM2: 5 * 4046.86,
        minFrontageM: null,
      }).most,
    ).toBe(4);
  });
});

describe("paddocks", () => {
  const fence = (pts: [number, number][]): LandShape => ({
    kind: "path",
    x: pts[0][0],
    z: pts[0][1],
    w: 0.3,
    d: 0.3,
    rot: 0,
    points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]]),
  });

  it("measures a closed fence, not an open one", () => {
    expect(
      enclosedM2(
        fence([
          [0, 0],
          [50, 0],
          [50, 40],
          [0, 40],
          [0, 0],
        ]),
      ),
    ).toBeCloseTo(2000);
    expect(
      enclosedM2(
        fence([
          [0, 0],
          [50, 0],
          [50, 40],
          [0, 40],
        ]),
      ),
    ).toBeNull();
    // Ending within 2 m of the start counts as closed.
    expect(
      enclosedM2(
        fence([
          [0, 0],
          [50, 0],
          [50, 40],
          [0, 40],
          [1, 1],
        ]),
      )!,
    ).toBeGreaterThan(1900);
  });
});
