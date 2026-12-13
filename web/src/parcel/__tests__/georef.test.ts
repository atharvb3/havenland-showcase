import { describe, expect, it } from "vitest";
import { fitImage, snapToCorner, type Match } from "../georef";

const LAT = 45.75;
const LON = -111.15;
const K = Math.cos((LAT * Math.PI) / 180) * 111_320;
/** A plat drawn north-up at 0.5 m a pixel, turned `deg` clockwise on the scan. */
function truth(deg: number, mPerPx = 0.5) {
  const t = (deg * Math.PI) / 180;
  return (x: number, y: number): [number, number] => {
    // Image y is down; ground north is up. Turn the image by t, then scale.
    const e = (x * Math.cos(t) + y * Math.sin(t)) * mPerPx;
    const n = (x * Math.sin(t) - y * Math.cos(t)) * mPerPx;
    return [LON + e / K, LAT + n / 111_320];
  };
}
const match = (f: ReturnType<typeof truth>, x: number, y: number): Match => ({
  px: [x, y],
  at: f(x, y),
});

describe("snapping a map click to a parcel corner", () => {
  const corners: [number, number][] = [
    [LON, LAT],
    [LON + 100 / K, LAT],
    [LON + 100 / K, LAT + 100 / 111_320],
  ];
  it("takes the nearest corner within 12 m", () => {
    const near = snapToCorner([LON + 95 / K, LAT + 5 / 111_320], corners);
    expect(near).toEqual({ at: corners[1], corner: 1 });
  });
  it("keeps the click when no corner is that close", () => {
    const p: [number, number] = [LON + 50 / K, LAT + 20 / 111_320];
    expect(snapToCorner(p, corners)).toEqual({ at: p, corner: null });
    expect(snapToCorner(p, [])).toEqual({ at: p, corner: null });
  });
});

describe("plat georeferencing", () => {
  it("fits a turned, scaled image from two matches", () => {
    const f = truth(12);
    const fit = fitImage([match(f, 100, 100), match(f, 900, 700)], 1000, 800)!;
    expect(fit.kind).toBe("similarity");
    expect(fit.rms).toBeNull(); // no spare match to check by
    expect(fit.mPerPx).toBeCloseTo(0.5, 4);
    const [lon, lat] = fit.toMap(400, 300);
    const [elon, elat] = f(400, 300);
    expect(Math.abs(lon - elon) * K).toBeLessThan(0.01);
    expect(Math.abs(lat - elat) * 111_320).toBeLessThan(0.01);
    expect(fit.corners[2][0]).toBeCloseTo(f(1000, 800)[0], 7);
  });

  it("shows the miss of a match that disagrees", () => {
    const f = truth(0);
    const bad = match(f, 500, 500);
    bad.at = [bad.at[0] + 10 / K, bad.at[1]]; // 10 m off to the east
    const fit = fitImage([match(f, 0, 0), match(f, 1000, 0), bad], 1000, 1000)!;
    expect(fit.rms).toBeGreaterThan(4);
    expect(Math.max(...fit.misses)).toBeGreaterThan(5);
  });

  it("takes a skewed scan with four matches, and refuses matches in a line", () => {
    // A 3% stretch across the page, as a photocopy adds.
    const base = truth(5);
    const f = (x: number, y: number) => base(x * 1.03, y);
    const fit = fitImage(
      [match(f, 0, 0), match(f, 800, 0), match(f, 800, 600), match(f, 0, 600)],
      800,
      600,
    )!;
    expect(fit.kind).toBe("affine");
    expect(fit.rms!).toBeLessThan(0.01);
    const line = fitImage(
      [match(f, 0, 0), match(f, 100, 100), match(f, 200, 200), match(f, 300, 300)],
      800,
      600,
    );
    expect(line).toBeNull();
    expect(fitImage([match(f, 10, 10)], 800, 600)).toBeNull();
  });
});
