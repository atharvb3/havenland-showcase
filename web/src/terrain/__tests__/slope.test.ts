import { describe, expect, it } from "vitest";
import { SLOPE_CLASSES, classOf, slopeBreakdown, slopeGrid } from "../slope";

/** A plane rising `grade` (rise/run) to the east, on an n x n grid of `cell` metres. */
function plane(n: number, cell: number, grade: number) {
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = c * cell * grade;
  return h;
}

describe("slope", () => {
  it("measures a known plane exactly, edges included", () => {
    const s = slopeGrid(plane(9, 2, 0.1), 9, 2);
    const deg = (Math.atan(0.1) * 180) / Math.PI; // 5.71°
    for (const v of s) expect(v).toBeCloseTo(deg, 4);
  });

  it("classes slopes by their upper bounds", () => {
    expect(classOf(0)).toBe(0);
    expect(classOf(7.99)).toBe(0);
    expect(classOf(8)).toBe(1);
    expect(classOf(30)).toBe(3);
    expect(SLOPE_CLASSES.length).toBe(4);
  });

  it("breaks a parcel down by class, counting only cells inside it", () => {
    // West half flat, east half a 1:2 slope (26.6°), on a 101 x 101 grid over ±50 m.
    const n = 101;
    const r = 50;
    const h = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let c = 0; c < n; c++) h[row * n + c] = c > 50 ? (c - 50) * 0.5 : 0;
    const s = slopeGrid(h, n, 1);
    const all = slopeBreakdown(s, n, r, null);
    expect(all.areaM2).toBeCloseTo(101 * 101, 6);
    expect(all.shares[0]).toBeGreaterThan(0.45);
    expect(all.shares[3]).toBeGreaterThan(0.45);
    // A parcel wholly in the flat west half.
    const west: [number, number][] = [
      [-40, -20],
      [-10, -20],
      [-10, 20],
      [-40, 20],
    ];
    const b = slopeBreakdown(s, n, r, west);
    expect(b.shares[0]).toBe(1);
    expect(b.areaM2).toBeCloseTo(30 * 40, -2); // ~1,200 m², to the cell
    expect(b.clipped).toBe(false);
    // A parcel running off the grid says so.
    const off = slopeBreakdown(s, n, r, [
      [40, 0],
      [80, 0],
      [80, 10],
    ]);
    expect(off.clipped).toBe(true);
  });
});
