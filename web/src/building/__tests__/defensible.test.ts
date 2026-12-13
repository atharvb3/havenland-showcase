import { describe, expect, it } from "vitest";
import { distanceTo, treesByZone, zoneOutline, ZONES, type Footprint } from "../defensible";

const house: Footprint = { x: 0, z: 0, halfW: 5, halfD: 4, rotY: 0 };

describe("defensible space", () => {
  it("measures from the walls, turned with the building", () => {
    expect(distanceTo(house, 0, 0)).toBe(0);
    expect(distanceTo(house, 8, 0)).toBeCloseTo(3, 9);
    expect(distanceTo(house, 8, 7)).toBeCloseTo(Math.hypot(3, 3), 9);
    const turned = { ...house, rotY: Math.PI / 2 };
    expect(distanceTo(turned, 8, 0)).toBeCloseTo(4, 9); // its 4 m half-depth now faces east
  });

  it("draws each zone's outline at its distance from the walls", () => {
    for (const rot of [0, 0.7]) {
      const f = { ...house, rotY: rot };
      for (const [x, z] of zoneOutline(f, 9.144)) expect(distanceTo(f, x, z)).toBeCloseTo(9.144, 6);
    }
  });

  it("counts each tree once, in the innermost zone its crown reaches", () => {
    const trees: [number, number, number, number][] = [
      [7, 0, 5, 1.5], // trunk 2 m off the wall, crown within half a metre: zone 0
      [12, 0, 8, 2], // crown edge 5 m out: zone 1
      [30, 0, 10, 3], // 22 m out: zone 2
      [60, 0, 10, 3], // beyond 100 ft
    ];
    expect(treesByZone(trees, [house])).toEqual([1, 1, 1]);
    // A second building 10 m from the far tree's trunk pulls it into zone 1.
    expect(treesByZone(trees, [house, { ...house, x: 75 }])).toEqual([1, 2, 1]);
    // A tree standing where a building goes is cleared for it, not counted.
    expect(treesByZone([[3, 0, 6, 2]], [house])).toEqual([0, 0, 0]);
    expect(ZONES.map((z) => z.outerM)).toEqual([1.524, 9.144, 30.48]);
  });
});

describe("zone colours", () => {
  // WCAG relative luminance and contrast ratio.
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const PARCEL = "#e0a548"; // the parcel line in 3D, on the map and in the report

  it("read apart from the amber parcel line and pass 3:1 on white and the dark keys", () => {
    for (const z of ZONES) {
      const d = Math.abs(hue(z.color) - hue(PARCEL));
      expect(Math.min(d, 360 - d)).toBeGreaterThan(30);
      expect(contrast(z.color, "#ffffff")).toBeGreaterThanOrEqual(3);
      expect(contrast(z.color, "#141414")).toBeGreaterThanOrEqual(3);
    }
  });
});
