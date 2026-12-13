import { describe, expect, it } from "vitest";
import { sunPathDays, sunTrack } from "../sunpath";

describe("sun path", () => {
  it("rises north of east in June and south of east in December (northern site)", () => {
    const [jun, , dec] = sunPathDays(2026);
    const j = sunTrack(34.6, -112.4, jun.day);
    const d = sunTrack(34.6, -112.4, dec.day);
    // x = east, z = south; at sunrise the sun is near the horizon.
    expect(j[0].x).toBeGreaterThan(0.5);
    expect(j[0].z).toBeLessThan(0); // north of east
    expect(d[0].z).toBeGreaterThan(0); // south of east
    expect(Math.abs(j[0].y)).toBeLessThan(0.05);
    // Noon is highest, and the June arc is longer than December's.
    const top = (t: typeof j) => Math.max(...t.map((v) => v.y));
    expect(top(j)).toBeGreaterThan(top(d));
    expect(j.length).toBeGreaterThan(d.length);
    for (const v of [...j, ...d]) expect(v.y).toBeGreaterThanOrEqual(-0.01);
  });

  it("has no arc on a polar night", () => {
    const dec = sunPathDays(2026)[2];
    expect(sunTrack(78, 15, dec.day)).toHaveLength(0);
  });
});
