import { describe, expect, it } from "vitest";
import { sampleRing } from "../boundary";

describe("sampleRing", () => {
  it("follows the ground at most 3 m apart and closes the loop", () => {
    const ring: [number, number][] = [
      [0, 0],
      [30, 0],
      [30, 12],
    ];
    const pts = sampleRing(ring, (x) => x / 10); // ground rising to the east
    // 10 + 4 + ceil(32.3 / 3) = 11 samples, plus the closing point.
    expect(pts).toHaveLength(10 + 4 + 11 + 1);
    expect(pts[0].toArray()).toEqual([0, 0, 0]);
    expect(pts[5].y).toBeCloseTo(1.5);
    expect(pts.at(-1)!.equals(pts[0])).toBe(true);
    for (let i = 1; i < pts.length; i++) {
      expect(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)).toBeLessThanOrEqual(3);
    }
  });

  it("uses ground level 0 where the land has no height", () => {
    expect(
      sampleRing(
        [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
        () => null,
      )[1].y,
    ).toBe(0);
  });
});
