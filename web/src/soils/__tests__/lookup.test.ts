import { describe, expect, it } from "vitest";
import type { SoilMap, SoilUnit } from "../../api/types";
import { fromLandFrame, toLandFrame } from "../../parcel/geometry";
import { unitAt } from "../lookup";

const none = { rating: null, reasons: [] };
const unit = (mukey: string): SoilUnit => ({
  mukey,
  symbol: mukey,
  name: null,
  farmland_class: null,
  component: null,
  pct_of_map_unit: null,
  drainage: null,
  hydrologic_group: null,
  ratings: { septic: none, dwelling: none, road: none, solar: none },
  parcel_pct: null,
});
const ring = (w: number, s: number, e: number, n: number) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];

const map: SoilMap = {
  box: [0, 0, 10, 10],
  units: [unit("A"), unit("B")],
  features: {
    type: "FeatureCollection",
    features: [
      // A with a hole, and B filling the hole.
      {
        type: "Feature",
        properties: { mukey: "A" },
        geometry: { type: "Polygon", coordinates: [ring(0, 0, 10, 10), ring(4, 4, 6, 6)] },
      },
      {
        type: "Feature",
        properties: { mukey: "B" },
        geometry: { type: "MultiPolygon", coordinates: [[ring(4, 4, 6, 6)]] },
      },
    ],
  },
  parcel_unmapped_pct: null,
  source: "test",
  retrieved_at: "2026-10-25",
  note: null,
};

describe("soil lookup", () => {
  it("finds the unit at a point, holes and all", () => {
    expect(unitAt(map, [1, 1])?.mukey).toBe("A");
    expect(unitAt(map, [5, 5])?.mukey).toBe("B");
    expect(unitAt(map, [11, 5])).toBeNull();
  });

  it("round-trips the land frame", () => {
    const [x, z] = toLandFrame([-112.31, 34.62], 34.6, -112.3);
    const [lon, lat] = fromLandFrame(x, z, 34.6, -112.3);
    expect(lon).toBeCloseTo(-112.31, 10);
    expect(lat).toBeCloseTo(34.62, 10);
  });
});
