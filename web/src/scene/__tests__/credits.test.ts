import { describe, expect, it } from "vitest";
import { mergeCredits } from "../credits";

describe("land credits", () => {
  it("lists one imagery source once, with each ring's resolution", () => {
    expect(
      mergeCredits([
        "Elevation: USGS 3DEP (lidar where available, else 10 m)",
        "Imagery: USGS NAIP aerial imagery, shown at ~0.3 m per pixel",
        "Trees: Meta & WRI High Resolution Canopy Height Maps (~1 m; CC BY 4.0), heights estimated",
        "Imagery: USGS NAIP aerial imagery, shown at ~4.7 m per pixel",
        "Imagery: USGS NAIP aerial imagery, shown at ~47 m per pixel",
        "Elevation: USGS 3DEP (lidar where available, else 10 m)",
      ]),
    ).toEqual([
      "Elevation: USGS 3DEP (lidar where available, else 10 m)",
      "Imagery: USGS NAIP aerial imagery, shown at ~0.3 m, ~4.7 m, ~47 m per pixel",
      "Trees: Meta & WRI High Resolution Canopy Height Maps (~1 m; CC BY 4.0), heights estimated",
    ]);
  });
});
