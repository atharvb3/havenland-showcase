import { describe, expect, it } from "vitest";
import type { Rainfall } from "../../api/types";
import { stormDepthMm, stormwater } from "../stormwater";

// Two rows of NOAA Atlas 14's answer near Prescott, AZ (mm).
const prescott: Rainfall = {
  status: "ok",
  source: "NOAA Atlas 14 precipitation frequency (PFDS), partial-duration series",
  note: null,
  volume: "NOAA Atlas 14 Volume 1 Version 5",
  project_area: "Southwest",
  aris: [1, 2, 5, 10, 25, 50, 100, 200, 500, 1000],
  durations: [
    { label: "60-min", minutes: 60, depths_mm: [19, 24, 33, 40, 50, 58, 67, 76, 90, 101] },
    { label: "24-hr", minutes: 1440, depths_mm: [39, 49, 61, 71, 85, 95, 106, 117, 132, 144] },
  ],
  retrieved_at: "2026-10-28T08:46:09+00:00",
};

describe("stormwater", () => {
  it("reads the design storm from the atlas table", () => {
    expect(stormDepthMm(prescott, 10)).toBe(71);
    expect(stormDepthMm(prescott, 100, 60)).toBe(67);
    expect(stormDepthMm(prescott, 3)).toBeNull();
    expect(stormDepthMm({ ...prescott, status: "unknown" }, 10)).toBeNull();
    expect(stormDepthMm(null, 10)).toBeNull();
  });

  it("takes all the rain on hard surfaces as runoff and sizes a garden to hold it", () => {
    const w = stormwater(200, 71, 0.15);
    expect(w.runoffM3).toBeCloseTo(14.2);
    expect(w.gardenM2).toBeCloseTo(14.2 / 0.15);
  });
});
