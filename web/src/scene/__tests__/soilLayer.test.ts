import { describe, expect, it } from "vitest";
import type { SoilMap, SoilUnit } from "../../api/types";
import { soilShapes } from "../soilLayer";

const LAT = 34.6;
const LON = -112.4;
const LAND_M_PER_DEG = 111_320; // the land frame's metres per degree (parcel/geometry.ts)
const deg = (m: number) => m / LAND_M_PER_DEG;
const degLon = (m: number) => m / (LAND_M_PER_DEG * Math.cos((LAT * Math.PI) / 180));

function unit(mukey: string, septic: string): SoilUnit {
  const none = { rating: null, reasons: [] };
  return {
    mukey,
    symbol: mukey,
    name: null,
    farmland_class: null,
    component: null,
    pct_of_map_unit: null,
    drainage: null,
    hydrologic_group: null,
    ratings: { septic: { rating: septic, reasons: [] }, dwelling: none, road: none, solar: none },
    parcel_pct: null,
  };
}

describe("soil shapes on the land", () => {
  // A 41-point grid over ±100 m: 5 m per pixel, the site at pixel (20.5, 20.5).
  const n = 41;
  const r = 100;
  const square = [
    [LON - degLon(50), LAT + deg(50)],
    [LON + degLon(50), LAT + deg(50)],
    [LON + degLon(50), LAT - deg(50)],
    [LON - degLon(50), LAT - deg(50)],
  ];
  const map: SoilMap = {
    box: [0, 0, 0, 0],
    units: [unit("1", "Very limited"), unit("2", "Not limited")],
    features: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { mukey: "1" },
          geometry: { type: "Polygon", coordinates: [square] },
        },
        {
          type: "Feature",
          properties: { mukey: "2" },
          geometry: { type: "MultiPolygon", coordinates: [[square], [square]] },
        },
      ],
    },
    parcel_unmapped_pct: null,
    source: "test",
    retrieved_at: "2026-10-25",
    note: null,
  };

  it("puts north at the top and west at the left, in grid pixels", () => {
    const shapes = soilShapes(map, "septic", LAT, LON, n, r);
    const [nw, ne, se] = shapes[0].rings[0];
    expect(nw[0]).toBeCloseTo(10.5, 5); // 50 m west of the site: 10 pixels left of 20.5
    expect(nw[1]).toBeCloseTo(10.5, 5); // 50 m north: 10 pixels up
    expect(ne[0]).toBeCloseTo(30.5, 5);
    expect(se[1]).toBeCloseTo(30.5, 5);
  });

  it("colours each polygon by its unit's class, one shape per polygon", () => {
    const shapes = soilShapes(map, "septic", LAT, LON, n, r);
    expect(shapes.map((s) => s.mukey)).toEqual(["1", "2", "2"]);
    expect(shapes[0].color).not.toBe(shapes[1].color);
  });
});
