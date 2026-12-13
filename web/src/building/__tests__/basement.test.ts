import { describe, expect, it } from "vitest";
import type { Groundwater } from "../../api/types";
import { basementChecks, basementDig, OVERDIG } from "../basement";

const flat = () => 0;
const falling = (x: number) => -0.3 * x; // 30 % down to the east

describe("basement", () => {
  it("digs the footprint and its working room down below the highest ground", () => {
    const d = basementDig(flat, 0, 0, 0, 10, 8, 2.4)!;
    expect(d.bottomM).toBeCloseTo(-2.4);
    const box = (10 + 2 * OVERDIG) * (8 + 2 * OVERDIG) * 2.4;
    expect(d.cutM3).toBeGreaterThan(box);
    // The 1.5:1 sides on a 2.4 m dig add about 70 %.
    expect(d.cutM3).toBeLessThan(box * 1.8);
    expect(d.fallM).toBe(0);
  });

  it("sees a walkout on falling ground, and checks water and soil", () => {
    const d = basementDig(falling, 0, 0, 0, 10, 8, 2.4)!;
    expect(d.fallM).toBeCloseTo(3);
    const gw: Groundwater = {
      radius_km: 10,
      wells_with_levels: 1,
      nearest: [],
      nearest_recent: {
        id: "w",
        name: null,
        distance_km: 2.1,
        depth_to_water_ft: 10,
        measured: "2024-05-01",
        well_depth_ft: 200,
        approved: true,
      },
    };
    const c = Object.fromEntries(
      basementChecks(d, 2.4, gw, [
        {
          map_unit: null,
          component: "Wet",
          drainage: "Poorly drained",
          farmland_class: null,
          hydrologic_group: "D",
          pct_of_map_unit: 80,
        },
      ]).map((x) => [x.id, x.status]),
    );
    expect(c.walkout).toBe("pass");
    expect(c.water).toBe("fail"); // 3.0 m down against a 2.4 m dig: under a metre below the floor
    expect(c.soil).toBe("fail");
    const none = Object.fromEntries(
      basementChecks(d, 2.4, null, null).map((x) => [x.id, x.status]),
    );
    expect(none.water).toBe("unknown");
    expect(none.soil).toBe("unknown");
  });
});

describe("a walkout door", () => {
  it("goes on the lowest side whose ground is down near the basement floor", async () => {
    const { walkoutSide } = await import("../basement");
    // North, east, south, west; the floor at 100.
    expect(walkoutSide([102.4, 101.5, 100.2, 101.0], 100)).toBe(2);
    expect(walkoutSide([100.3, 101.5, 100.1, 101.0], 100)).toBe(2);
    expect(walkoutSide([102.4, 101.5, 100.6, 101.0], 100)).toBeNull();
  });
});
