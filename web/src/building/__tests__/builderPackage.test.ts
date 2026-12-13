import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import type { LandEdit } from "../../terrain/edits";
import { billOfMaterials, builderPackage } from "../builderPackage";
import { TEMPLATES } from "../templates";

const block = (type: Block["type"], x: number, z: number, extra: Partial<Block> = {}): Block => ({
  id: `${type}${x}`,
  type,
  position: [x, 0, z],
  rotation_y: 0,
  scale: 1,
  ...extra,
});
const blocks: Block[] = [
  block("house", 0, 0, { plan: TEMPLATES.house() }),
  block("house", 30, 0, { plan: TEMPLATES.house() }),
  block("well", -40, 0),
  block("solar_row", 0, 30, { kw: 4 }),
  block("solar_row", 0, 36, { kw: 4 }),
];
const edits = [
  { id: "d", type: "drive", surface: "gravel", grade_pct: 8, shape: { kind: "path", x: 0, z: 0, w: 3.66, d: 0, rot: 0, points: [[0, -10], [0, -110]] } },
  { id: "f", type: "fence", kind: "wire", height: 1.2, post_spacing: 3, shape: { kind: "path", x: 0, z: 0, w: 0.1, d: 0, rot: 0, points: [[-50, -50], [50, -50]] } },
  { id: "p", type: "level", y: 0, batter: 2, name: "House pad", shape: { kind: "rect", x: 0, z: 0, w: 14, d: 12, rot: 0 } },
  { id: "n", type: "note", text: "Big oak, keep", photo: "/files/photos/s1/oak.jpg", shape: { kind: "ellipse", x: 5, z: 5, w: 1, d: 1, rot: 0 } },
] as unknown as LandEdit[]; // prettier-ignore

describe("builder package", () => {
  const zip = unzipSync(
    builderPackage({
      site: { id: "s1", name: "Oak View", lat: 34.6822, lon: -112.5306, boundary: null, parcelId: "100-17-015G", county: "Yavapai", state: "AZ", acresAssessor: 4.27, acresMapped: 4.27, elevationM: 1491 },
      blocks,
      edits,
      base: (x, z) => 1500 + 0.05 * x + 0 * z,
      origin: "http://localhost:8080",
      photos: { "/files/photos/s1/oak.jpg": new Uint8Array([1, 2, 3]) },
      now: new Date("2026-10-31T00:00:00Z"),
    }),
  ); // prettier-ignore

  it("holds the README, BOM, earthworks, drawings, BIM, GIS and notes", () => {
    expect(Object.keys(zip).sort()).toEqual([
      "README.md", "bill-of-materials.csv", "bim/two-bedroom-house-2.ifc", "bim/two-bedroom-house.ifc",
      "drawings/site-plan.dxf", "drawings/two-bedroom-house-2.dxf", "drawings/two-bedroom-house.dxf",
      "earthworks.csv", "gis/layout.geojson", "notes.csv", "photos/oak.jpg",
    ]); // prettier-ignore
    const readme = strFromU8(zip["README.md"]);
    expect(readme).toContain("Parcel: 100-17-015G, Yavapai County, AZ; 4.27 acres (assessor)");
    expect(readme).toContain("http://localhost:8080/report/s1");
    expect(strFromU8(zip["bim/two-bedroom-house.ifc"])).toContain("IFCMAPCONVERSION");
    expect(strFromU8(zip["notes.csv"])).toContain('"Big oak, keep",5,5,photos/oak.jpg');
    expect(Array.from(zip["photos/oak.jpg"])).toEqual([1, 2, 3]);
    expect(strFromU8(zip["earthworks.csv"])).toMatch(/House pad,/);
  });

  it("lists each building's takeoff, the blocks and the site work", () => {
    const rows = billOfMaterials(blocks, edits);
    const groups = new Set(rows.slice(1).map((r) => r[0]));
    expect(groups).toEqual(new Set(["Two-bedroom house", "Two-bedroom house 2", "Homestead blocks", "Site work"]));
    const drive = rows.find((r) => String(r[1]).startsWith("Driveway"))!;
    expect(drive[2]).toBeCloseTo(100 / 0.3048, 0); // 100 m of drive in feet
    expect(rows.find((r) => r[1] === "Solar row")![2]).toBe(2);
    expect(rows.find((r) => r[1] === "Solar, total")![2]).toBe(8);
    expect(rows.find((r) => r[1] === "Fence (wire)")![4]).toBeCloseTo(100, 6);
  });
}); // prettier-ignore
