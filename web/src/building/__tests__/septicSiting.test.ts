import { describe, expect, it } from "vitest";
import { septicParts } from "../septic";
import {
  clearance,
  FIELD_CLEAR_M,
  SITING_CLASSES,
  septicBlockFor,
  septicSiting,
  type SitingInput,
} from "../septicSiting";

// An 81-point grid over ±100 m: 2.5 m cells. West half rated not limited, east very limited.
const n = 81;
const r = 100;
const flat = new Float32Array(n * n);
const square = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const base: SitingInput = {
  heights: flat,
  n,
  r,
  boundary: square(-80, -80, 80, 80),
  center: [0, 0],
  soils: [
    { rings: [square(-100, -100, 0, 100)], rating: "Not limited" },
    { rings: [square(0, -100, 100, 100)], rating: "Very limited" },
  ],
  wells: [],
  buildings: [],
};
const at = (s: ReturnType<typeof septicSiting>, x: number, z: number) =>
  SITING_CLASSES[s.cls[Math.round((z + r) / 2.5) * n + Math.round((x + r) / 2.5)]].id;

describe("septic siting", () => {
  it("classes each point by setback, slope, then soil", () => {
    const s = septicSiting({
      ...base,
      wells: [[-50, 0]],
      buildings: [{ x: -40, z: 50, halfW: 5, halfD: 4, rotY: 0 }],
    });
    expect(at(s, -50, 10)).toBe("setback"); // 10 m from the well
    expect(at(s, -40, 55)).toBe("setback"); // 1 m off the building's south wall
    expect(at(s, -40, 57.5)).toBe("good"); // 3.5 m off: past 10 ft
    expect(at(s, -77.5, -60)).toBe("setback"); // 2.5 m inside the property line
    expect(at(s, -20, -60)).toBe("good");
    expect(at(s, 40, 0)).toBe("poor");
    expect(at(s, 90, 0)).toBe("outside"); // beyond the parcel
    expect(s.areaM2.good + s.areaM2.poor + s.areaM2.setback).toBeGreaterThan(0);
  });

  it("rules out ground steeper than 15%", () => {
    const steep = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) steep[row * n + col] = col * 2.5 * (col < 20 ? 0.2 : 0);
    const s = septicSiting({ ...base, heights: steep });
    expect(at(s, -60, 0)).toBe("steep"); // 20% grade in the far west
    expect(at(s, -20, 0)).toBe("good");
  });

  it("finds the roomiest good spot, and says whether a field fits there", () => {
    const s = septicSiting({ ...base, wells: [[-50, 0]] });
    expect(s.best!.soil).toBe("good");
    expect(s.best!.x).toBeLessThan(0);
    expect(s.best!.fits).toBe(s.best!.clearM >= FIELD_CLEAR_M);
    expect(s.best!.fits).toBe(true);
    // Only very limited soil: no spot at all.
    const none = septicSiting({
      ...base,
      soils: [{ rings: [square(-100, -100, 100, 100)], rating: "Very limited" }],
    });
    expect(none.best).toBeNull();
    expect(none.areaM2.poor).toBeGreaterThan(20_000);
  });

  it("falls back to somewhat limited soil, and looks around the point without a parcel", () => {
    const s = septicSiting({
      ...base,
      boundary: null,
      soils: [{ rings: [square(-100, -100, 100, 100)], rating: "Somewhat limited" }],
    });
    expect(s.best!.soil).toBe("fair");
    expect(at(s, 0, 0)).toBe("fair");
    expect(at(s, 0, -99)).toBe("fair"); // 99 m out, inside the 150 m look-around
    expect(at(s, 0, 0) === "fair" && s.areaM2.outside).toBe(0); // the whole ±100 m grid is in
  });

  it("measures clearance with a chamfer transform", () => {
    const m = new Uint8Array(25).fill(1); // a 5 x 5 block of ok cells
    const d = clearance(m, 5, (v) => v === 1);
    expect(d[12]).toBe(3); // the centre: 3 cells to the grid's edge
    expect(d[0]).toBe(1);
  });

  it("places the septic block so its field lands on the spot", () => {
    for (const rot of [0, Math.PI / 3]) {
      const [bx, bz] = septicBlockFor(12, -7, rot);
      const field = septicParts(bx, bz, rot).field;
      expect(field.x).toBeCloseTo(12, 9);
      expect(field.z).toBeCloseTo(-7, 9);
    }
  });
});
