import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { inFrame, siteDetailFrame } from "../siteFrame";
import { TEMPLATES } from "../templates";

const house = (x: number, z: number): Block => ({
  id: "h",
  type: "house",
  position: [x, 0, z],
  rotation_y: 0,
  scale: 1,
  plan: TEMPLATES.cabin(),
});

/** A square parcel of half-width r about the site point (metres east, south). */
const square = (r: number): [number, number][] => [
  [-r, -r],
  [r, -r],
  [r, r],
  [-r, r],
];

describe("the site plan's detail frame", () => {
  it("reaches out to a nearby property line", () => {
    // The house sits 60 m west of the parcel's east line; 25 m around it wouldn't show it.
    const f = siteDetailFrame([house(40, 0)], square(100));
    expect(f[2]).toBeGreaterThanOrEqual(100);
    expect(inFrame(f, [100, 0])).toBe(true);
  });
  it("leaves a far line to the key plan", () => {
    const f = siteDetailFrame([house(0, 0)], square(400));
    expect(f[2]).toBeLessThan(100);
  });
  it("shows the whole parcel with nothing placed", () => {
    expect(siteDetailFrame([], square(50))).toEqual([-60, -60, 60, 60]);
  });
});
