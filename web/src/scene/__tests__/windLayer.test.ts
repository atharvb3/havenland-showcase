import { describe, expect, it } from "vitest";
import type { Wind } from "../../api/types";
import { bearingPoint, buildWindRose } from "../windLayer";

const wind: Wind = {
  station: "Test",
  station_id: "X",
  station_km: 1,
  mean_mph: 7,
  calm_pct: 10,
  prevailing: "S",
  rose: { N: 0, NE: 0, E: 10, SE: 0, S: 30, SW: 20, W: 0, NW: 0 },
  months: [],
};

describe("wind rose on the land", () => {
  it("measures bearings clockwise from north in the land frame (z is south)", () => {
    const [nx, nz] = bearingPoint(0, 0, 0, 10);
    expect(nx).toBeCloseTo(0, 9);
    expect(nz).toBeCloseTo(-10, 9); // north is -z
    const [ex] = bearingPoint(0, 0, 90, 10);
    expect(ex).toBeCloseTo(10, 9);
  });

  it("draws a petal per direction with wind, the longest toward where it most comes from", () => {
    const rose = buildWindRose(wind, 5, 5, () => 2, 40);
    expect(rose.object.children).toHaveLength(3);
    const extent = (i: number) => {
      const pos = (rose.object.children[i] as import("three").Mesh).geometry.getAttribute(
        "position",
      );
      let far = 0;
      for (let k = 0; k < pos.count; k++)
        far = Math.max(far, Math.hypot(pos.getX(k) - 5, pos.getZ(k) - 5));
      return far;
    };
    // Children follow octant order: E, S, SW.
    expect(extent(1)).toBeCloseTo(40, 1); // S: 30%, the maximum
    expect(extent(0)).toBeCloseTo(40 / 3, 1); // E: 10%
    // The S petal lies south (+z) of the centre, draped 0.35 m above the ground.
    const s = (rose.object.children[1] as import("three").Mesh).geometry.getAttribute("position");
    let zs = 0;
    for (let k = 0; k < s.count; k++) {
      zs += s.getZ(k) - 5;
      expect(s.getY(k)).toBeCloseTo(2.35, 6);
    }
    expect(zs / s.count).toBeGreaterThan(0);
    rose.dispose();
  });
});
