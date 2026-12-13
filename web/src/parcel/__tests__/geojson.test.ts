import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { layoutGeoJson } from "../geojson";
import { toLandFrame } from "../geometry";
import { TEMPLATES } from "../../building/templates";
import type { LandEdit } from "../../terrain/edits";

const LAT = 34.6822;
const LON = -112.5306;
const block = (type: Block["type"], x: number, z: number, extra: Partial<Block> = {}): Block => ({
  id: type,
  type,
  position: [x, 0, z],
  rotation_y: 0,
  scale: 1,
  ...extra,
});

describe("layout GeoJSON", () => {
  const gj = layoutGeoJson({
    lat: LAT,
    lon: LON,
    name: "Oak View",
    boundary: [
      [-112.5317, 34.6815],
      [-112.5291, 34.6815],
      [-112.5291, 34.6832],
      [-112.5317, 34.6832],
    ],
    blocks: [
      block("house", 10, -20, { plan: TEMPLATES.house() }),
      block("septic", 10, 20),
      block("well", -40, 0),
      block("barn", 40, 30),
    ],
    edits: [
      { id: "n", type: "note", text: "Big oak, keep", shape: { kind: "ellipse", x: 5, z: 5, w: 1, d: 1, rot: 0 } },
      { id: "p", type: "level", y: 1500, batter: 2, shape: { kind: "rect", x: 10, z: -20, w: 16, d: 14, rot: 0 } },
    ] as LandEdit[],
  });
  const byLayer = (layer: string) => gj.features.filter((f) => f.properties.layer === layer);

  it("has every layer, in WGS 84 longitude and latitude", () => {
    expect(byLayer("parcel")).toHaveLength(1);
    expect(byLayer("building")).toHaveLength(1);
    expect(byLayer("septic tank")).toHaveLength(1);
    expect(byLayer("drain field")).toHaveLength(1);
    expect(byLayer("block").map((f) => f.properties.type).sort()).toEqual(["barn", "well"]);
    expect(byLayer("note")[0].properties.name).toBe("Big oak, keep");
    expect(byLayer("land edit")[0].properties.type).toBe("level");
  });

  it("puts each footprint back where it stands, as closed counter-clockwise rings", () => {
    const house = byLayer("building")[0];
    if (house.geometry.type !== "Polygon") throw new Error("polygon");
    const ring = house.geometry.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    // Its centre, back in the land frame, is the block's position.
    const pts = ring.slice(0, -1).map((p) => toLandFrame(p, LAT, LON));
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    expect(cx).toBeCloseTo(10, 1);
    expect(cz).toBeCloseTo(-20, 1);
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    expect(a).toBeGreaterThan(0);
    expect(house.properties.area_m2).toBe(Math.round(10.2 * 8.2));
  });
}); // prettier-ignore
