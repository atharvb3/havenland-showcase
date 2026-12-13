import { describe, expect, it } from "vitest";
import { toUtm, utmZone } from "../utm";

// Reference values from PROJ (rasterio.warp.transform, EPSG:4326 to EPSG:326xx/327xx).
const CASES: [number, number, number, number, number][] = [
  [34.6822, -112.5306, 32612, 359786.437, 3838867.013], // Oak View, AZ
  [46.0457, -111.3976, 32612, 469238.277, 5099201.934], // Old Coach, MT
  [36.3747, -92.4184, 32615, 552169.405, 4025666.498], // Webber Rd, AR
  [-33.86, 151.21, 32756, 334416.394, 6251925.36], // Sydney
  [64.84, -147.72, 32606, 465844.828, 7190817.338], // Fairbanks
];

describe("UTM", () => {
  it.each(CASES)("%f, %f to EPSG:%i agrees with PROJ to a millimetre", (lat, lon, epsg, e, n) => {
    const u = toUtm(lat, lon);
    expect(u.epsg).toBe(epsg);
    expect(u.easting).toBeCloseTo(e, 3);
    expect(u.northing).toBeCloseTo(n, 3);
  });

  it("zones, convergence and scale", () => {
    expect([utmZone(-180), utmZone(-112.53), utmZone(0), utmZone(179.9)]).toEqual([1, 12, 31, 60]);
    // On the central meridian: no convergence, scale 0.9996.
    const c = toUtm(40, -111);
    expect(c.convergence).toBeCloseTo(0, 9);
    expect(c.scale).toBeCloseTo(0.9996, 6);
    // West of it in the north, grid north lies west of true north (convergence negative):
    // about atan(tan(Δλ)·sin φ).
    const w = toUtm(34.6822, -112.5306);
    const approx = Math.atan(
      Math.tan((-1.5306 * Math.PI) / 180) * Math.sin((34.6822 * Math.PI) / 180),
    );
    expect(w.convergence).toBeCloseTo(approx, 4);
    expect(w.scale).toBeGreaterThan(0.9996);
  });
});
