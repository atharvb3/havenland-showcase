import { describe, expect, it } from "vitest";
import type { Zoning, ZoningRule } from "../../api/types";
import { edgeKinds, zoningChecks, type ZBuilding, type ZoningInput } from "../zoningCheck";

const FT = 0.3048;
const cite = { doc: "Ordinance", edition: "2025", url: "https://x", section: "§410", page: "38" };
const rule = (id: string, value: number | null): ZoningRule => ({
  id,
  label: id,
  value,
  unit: null,
  text: String(value),
  cite,
});
// Yavapai R1L-175's numbers.
const r1l175: Zoning = {
  status: "zoned",
  county: "Yavapai County",
  jurisdiction: "Yavapai County (unincorporated)",
  district: "R1L-175",
  district_name: null,
  source: null,
  rules: [
    rule("min_lot_sqft", 175_000),
    rule("front_ft", 50),
    rule("rear_ft", 50),
    rule("side_ft", 30),
    rule("street_side_ft", 50),
    rule("max_stories", 2),
    rule("max_height_ft", 30),
    rule("max_coverage_pct", 10),
    rule("building_spacing_ft", 5),
    rule("adu", 1000),
  ],
  other_rules: [],
  notes: [],
  licence: null,
  retrieved_at: "",
};

// A 130 m square parcel (4.18 ac, 181,900 sq ft), its north side along a road at z = -70.
const parcel: [number, number][] = [
  [-65, -65],
  [65, -65],
  [65, 65],
  [-65, 65],
];
const road: [number, number][][] = [
  [
    [-200, -70],
    [200, -70],
  ],
];
const house: ZBuilding = {
  name: "House",
  footprint: { x: 0, z: 0, halfW: 5.1, halfD: 4.1, rotY: 0 },
  dwelling: true,
  floorM2: 80,
  heightM: 7,
  storeys: 1,
};
const base: ZoningInput = {
  zoning: r1l175,
  parcel,
  lotM2: 130 * 130,
  lotSource: "mapped",
  roads: road,
  buildings: [house],
  disturbedM2: 0,
};
const get = (c: ReturnType<typeof zoningChecks>, id: string) => c.find((x) => x.id === id)!;

describe("zoning checks", () => {
  it("names the front by the road, the rear opposite, the rest sides", () => {
    expect(edgeKinds(parcel, road)).toEqual(["front", "side", "rear", "side"]);
    expect(edgeKinds(parcel, null)).toBeNull();
    expect(edgeKinds(parcel, [[[500, 500], [600, 500]]])).toBeNull(); // prettier-ignore
  });

  it("passes a small house in the middle of a big enough lot", () => {
    const c = zoningChecks(base);
    expect(get(c, "lot").status).toBe("pass");
    expect(get(c, "coverage").status).toBe("pass");
    expect(get(c, "height-House").status).toBe("pass");
    expect(get(c, "setback-House").status).toBe("pass");
    expect(get(c, "lot").found).toContain("181,");
  });

  it("fails a house inside the front setback and a too-tall barn", () => {
    const near = { ...house, footprint: { ...house.footprint, z: -60 + 4.1 } }; // 9 m off the road line
    const barn: ZBuilding = {
      name: "Barn",
      footprint: { x: 40, z: 30, halfW: 6, halfD: 4.5, rotY: 0 },
      dwelling: false,
      floorM2: 108,
      heightM: 10,
      storeys: 1,
    };
    const c = zoningChecks({ ...base, buildings: [near, barn] });
    const s = get(c, "setback-House");
    expect(s.status).toBe("fail");
    expect(s.found).toContain("front line, 50 ft needed");
    expect(get(c, "height-Barn").status).toBe("fail");
    expect(get(c, "height-Barn").found).toContain("33 ft to the ridge against 30 ft");
  });

  it("without roads holds every line to the largest setback, as a watch", () => {
    const side = { ...house, footprint: { ...house.footprint, x: 65 - 5.1 - 12 } }; // 12 m (39 ft) off the east line
    const c = zoningChecks({ ...base, roads: null, buildings: [side] });
    const s = get(c, "setback-House");
    expect(s.status).toBe("watch");
    expect(s.found).toContain("50 ft needed");
    // With the road known, the east line is a 30 ft side: it passes.
    expect(get(zoningChecks({ ...base, buildings: [side] }), "setback-House").status).toBe("pass");
  });

  it("counts detached ADUs, their size, and their 5 ft side setback", () => {
    const cabin = (name: string, x: number, sqft: number): ZBuilding => ({
      name,
      footprint: { x, z: 30, halfW: 4, halfD: 3, rotY: 0 },
      dwelling: true,
      floorM2: sqft * FT * FT,
      heightM: 5,
      storeys: 1,
    });
    // An ADU 3 m (10 ft) from the east side line: within 30 ft, but over the ADU's 5 ft.
    const c = zoningChecks({ ...base, buildings: [house, cabin("Cabin", 65 - 4 - 3, 600)] });
    expect(get(c, "adu").status).toBe("pass");
    expect(get(c, "setback-Cabin").status).toBe("pass");
    // Three on an acre and more: two ADUs allowed; three is one too many; a 1,200 sq ft one is too big.
    const three = zoningChecks({ ...base, buildings: [house, cabin("A", -30, 600), cabin("B", 30, 600), cabin("C", 0, 600)] });
    expect(get(three, "adu").status).toBe("fail");
    const big = zoningChecks({ ...base, buildings: [{ ...house, floorM2: 200 }, cabin("A", -30, 1200)] });
    expect(get(big, "adu").status).toBe("fail");
  });

  it("checks lot size and spacing, and Baxter's grading permit", () => {
    const small = zoningChecks({ ...base, lotM2: 100_000 * FT * FT });
    expect(get(small, "lot").status).toBe("fail");
    const shed = { ...house, name: "Shed", dwelling: false, footprint: { ...house.footprint, x: 5.1 + 1 + 2 } };
    expect(get(zoningChecks({ ...base, buildings: [house, { ...shed, footprint: { ...shed.footprint, halfW: 2 } }] }), "spacing").status).toBe("fail");
    const baxter: Zoning = {
      ...r1l175,
      status: "no_county_zoning",
      rules: [],
      other_rules: [rule("grading_permit_acres", 1)],
    };
    const g = zoningChecks({ ...base, zoning: baxter, disturbedM2: 5000 });
    expect(g.map((x) => x.id)).toEqual(["grading"]);
    expect(get(g, "grading").status).toBe("watch");
    expect(get(zoningChecks({ ...base, zoning: baxter, disturbedM2: 1000 }), "grading").status).toBe("pass");
  });

  it("checks nothing where the zoning is unknown", () => {
    expect(zoningChecks({ ...base, zoning: { ...r1l175, status: "unknown" } })).toEqual([]);
  });
}); // prettier-ignore

describe("zoning checks: what the validation found", () => {
  it("fails a building outside the parcel, in part or whole", () => {
    const away = { ...house, footprint: { ...house.footprint, x: 200 } };
    const edge = { ...house, name: "Shed", footprint: { ...house.footprint, x: 63 } };
    const c = zoningChecks({ ...base, buildings: [away, edge] });
    expect(get(c, "setback-House").status).toBe("fail");
    expect(get(c, "setback-House").found).toBe("outside the parcel");
    expect(get(c, "setback-Shed").found).toBe("partly outside the parcel");
  });

  it("tells same-named buildings apart, and a house block is the house", () => {
    const twin = { ...house, footprint: { ...house.footprint, x: 30 } };
    const c = zoningChecks({ ...base, buildings: [house, twin] });
    expect(c.filter((x) => x.id.startsWith("height-")).map((x) => x.id)).toEqual(["height-House 1", "height-House 2"]);
    const cabin: ZBuilding = { ...house, name: "Cabin", floorM2: 120, footprint: { ...house.footprint, x: -30 } };
    const a = zoningChecks({ ...base, buildings: [{ ...house, house: true }, cabin] });
    expect(get(a, "adu").found).toMatch(/^House is the house; Cabin/);
  });
}); // prettier-ignore
