import { describe, expect, it } from "vitest";
import { contourInterval, contourLines } from "../contours";
import { channels, fillDepressions, flowAccumulation } from "../flow";

/** Heights on an n x n grid of 1 m cells from f(x east, z south). */
function grid(n: number, f: (x: number, z: number) => number) {
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = f(c, r);
  return h;
}

describe("contours", () => {
  it("picks a readable interval", () => {
    expect(contourInterval(100, 112)).toBe(0.5);
    expect(contourInterval(1500, 1580)).toBe(2);
    expect(contourInterval(0, 2000)).toBe(50);
  });

  it("draws straight lines across a plane, at the right places and heights", () => {
    // Rising 1 m per metre to the east over ±10 m: levels every 2 m cross at x = h - 10.
    const n = 21;
    const h = grid(n, (x) => x);
    const { minor, index, interval } = contourLines(h, n, 10, 2);
    expect(interval).toBe(2);
    const all = [...minor, ...index];
    expect(all.length % 6).toBe(0);
    for (let i = 0; i < all.length; i += 3) {
      const [x, y] = [all[i], all[i + 1]];
      expect(x).toBeCloseTo(y - 10, 6); // on the contour's own level
    }
    // Index lines: level 10 (every fifth multiple of 2) is one of them.
    expect([...index].filter((_, i) => i % 3 === 1).every((y) => y % 10 === 0)).toBe(true);
    expect(index.length).toBeGreaterThan(0);
  });

  it("closes rings around a hill", () => {
    const n = 41;
    // (Offset so no grid point sits exactly on a level, where rings legitimately touch.)
    const h = grid(n, (x, z) => 20.37 - Math.hypot(x - 20, z - 20));
    const { minor } = contourLines(h, n, 20, 1);
    // Every endpoint is shared by exactly two segments on a closed ring (level 14, say).
    const pts = new Map<string, number>();
    for (let i = 0; i < minor.length; i += 3) {
      if (minor[i + 1] !== 14) continue; // (15 is an index line)
      const k = `${minor[i].toFixed(4)},${minor[i + 2].toFixed(4)}`;
      pts.set(k, (pts.get(k) ?? 0) + 1);
    }
    expect(pts.size).toBeGreaterThan(8);
    for (const count of pts.values()) expect(count).toBe(2);
  });
});

describe("water flow", () => {
  it("fills a pit so it drains", () => {
    const n = 5;
    const h = grid(n, () => 10);
    h[2 * n + 2] = 5; // a pit in the middle
    const z = fillDepressions(h, n);
    expect(z[2 * n + 2]).toBeGreaterThan(10);
  });

  it("gathers a valley's water into its floor and out of the low end", () => {
    // A V-valley running south (down toward row n-1), sides rising east and west.
    const n = 31;
    const h = grid(n, (x, z) => Math.abs(x - 15) * 0.5 + (n - 1 - z) * 0.1);
    const { area, to } = flowAccumulation(h, n, 1);
    const outlet = (n - 1) * n + 15;
    // The valley floor's lowest cell carries the most water: a big share of the square.
    let max = 0;
    let at = -1;
    for (let i = 0; i < area.length; i++) if (area[i] > max) [max, at] = [area[i], i];
    expect(at).toBe(outlet);
    expect(max).toBeGreaterThan(n * n * 0.4);
    expect(to[outlet]).toBe(-1); // it leaves the square
    const { segs, areas } = channels({ area, to }, n, 15, 100);
    expect(areas.length).toBeGreaterThan(5);
    // Channel segments run along the valley floor (x = 0 in the land frame).
    for (let i = 0; i < segs.length; i += 4) expect(Math.abs(segs[i])).toBeLessThanOrEqual(1);
  });
});
