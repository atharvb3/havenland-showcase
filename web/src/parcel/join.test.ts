import { describe, expect, it } from "vitest";
import { areaM2, type LonLat } from "./geometry";
import { joinRings } from "./join";

// ~100 m squares near Mountain Home, AR.
const D = 0.0009;
const square = (x0: number, y0: number, s = D): LonLat[] => [
  [x0, y0],
  [x0 + s * 1.24, y0],
  [x0 + s * 1.24, y0 + s],
  [x0, y0 + s],
];
const X = -92.44;
const Y = 36.26;

describe("joinRings", () => {
  it("joins two parcels sharing an edge into one outline with their combined area", () => {
    const a = square(X, Y);
    const b = square(X + D * 1.24, Y);
    const r = joinRings(a, b);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(areaM2(r.ring)).toBeCloseTo(areaM2(a) + areaM2(b), -1);
    expect(r.ring.length).toBe(4); // the shared edge's corners fall away
  });

  it("closes a few-centimetre gap from simplified outlines", () => {
    const a = square(X, Y);
    const gap = 0.3 / (111_320 * Math.cos((Y * Math.PI) / 180)); // 30 cm east
    const b = square(X + D * 1.24 + gap, Y);
    const r = joinRings(a, b);
    expect(r.ok).toBe(true);
    if (r.ok) expect(areaM2(r.ring)).toBeCloseTo(areaM2(a) + areaM2(b), -2);
  });

  it("refuses parcels that don't touch", () => {
    const r = joinRings(square(X, Y), square(X + D * 3, Y));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/don't share a boundary/);
  });

  it("refuses a join that would wrap around land in neither parcel", () => {
    // An L-shape and a bar that together ring a gap 100 m across.
    const l: LonLat[] = [
      [X, Y],
      [X + 3 * D, Y],
      [X + 3 * D, Y + D],
      [X + D, Y + D],
      [X + D, Y + 3 * D],
      [X, Y + 3 * D],
    ];
    const bar: LonLat[] = [
      [X + D, Y + 2 * D],
      [X + 3 * D, Y + 2 * D],
      [X + 3 * D, Y + D],
      [X + 4 * D, Y + D],
      [X + 4 * D, Y + 3 * D],
      [X + D, Y + 3 * D],
    ];
    const r = joinRings(l, bar);
    expect(r.ok).toBe(false);
  });
});
