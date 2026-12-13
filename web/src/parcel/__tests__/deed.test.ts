import { describe, expect, it } from "vitest";
import { parseCall, parseDeed, plotDeed, whyUnread } from "../deed";
import { toLandFrame } from "../geometry";

const FT = 1200 / 3937;

describe("deed calls", () => {
  it.each([
    ["N 45°30'15\" E 210.50 feet", 45.504167, 210.5 * FT, "N 45°30'15\" E"],
    ["S 12 deg 30 min W, 100.00 ft", 192.5, 100 * FT, "S 12°30'00\" W"],
    [
      "North 89 degrees 59 minutes 30 seconds West 330 feet",
      270.008333,
      330 * FT,
      "N 89°59'30\" W",
    ],
    ["S45-00-00E 10 chains", 135, 660 * FT, "S 45°00'00\" E"],
    ["N 0° E 40 rods", 0, 660 * FT, "N 0°00'00\" E"],
    ["due east 1,320.5 feet", 90, 1320.5 * FT, "Due east"],
    ["S 30° W 100 varas", 210, (10000 / 36) * FT, "S 30°00'00\" W"],
    ["N 10 E 25.5 m", 10, 25.5, "N 10°00'00\" E"],
  ])("%s", (text, az, m, bearing) => {
    const c = parseCall(text)!;
    expect(c.azimuth).toBeCloseTo(az, 5);
    expect(c.metres).toBeCloseTo(m, 6);
    expect(c.bearing).toBe(bearing);
  });

  it("draws a curve by its chord, and skips what isn't a call", () => {
    const c = parseCall(
      "along a curve to the right having a radius of 500.00 feet, an arc length of 120.00 feet, a chord bearing N 10°00'00\" E and a chord of 119.71 feet",
    )!;
    expect(c.chord).toBe(true);
    expect(c.azimuth).toBeCloseTo(10, 6);
    expect(c.metres).toBeCloseTo(119.71 * FT, 6);
    expect(parseCall("to an iron pin found")).toBeNull();
    expect(parseCall("N 95° E 100 feet")).toBeNull(); // not a quadrant bearing
  });

  it("splits a description into calls and keeps the rest as skipped", () => {
    const d = parseDeed(
      "Beginning at an iron pin; thence N 0°00' E 660.00 feet to a pin; thence S 90° E 660 feet;\n" +
        "thence S 0° W 660.00 feet; thence N 90° W 660 feet to the point of beginning, containing 10 acres",
    );
    expect(d.calls).toHaveLength(4);
    expect(d.skipped).toEqual(["Beginning at an iron pin"]);
  });
});

describe("plotting a deed", () => {
  const pob: [number, number] = [-112.5306, 34.6822];
  const square = parseDeed("N 0° E 660 ft; S 90° E 660 ft; S 0° W 660 ft; N 90° W 660 ft").calls;

  it("closes a 10-acre square exactly, starting at the point of beginning", () => {
    const p = plotDeed(square, pob)!;
    expect(p.corners).toHaveLength(4);
    expect(p.misclosureM).toBeLessThan(1e-6);
    expect(p.precision).toBeNull();
    expect(p.areaM2 / 4046.8726).toBeCloseTo(10, 4); // US survey acre
    expect(p.ring[0][0]).toBeCloseTo(pob[0], 9);
    // The second corner is 660 ft north of the first.
    const [x, z] = toLandFrame(p.ring[1], pob[1], pob[0]);
    expect(x).toBeCloseTo(0, 3);
    expect(z).toBeCloseTo(-660 * FT, 2);
  });

  it("reports how far it misses, as distance and 1 in N", () => {
    const off = parseDeed("N 0° E 660 ft; S 90° E 660 ft; S 0° W 660 ft; N 90° W 659 ft").calls;
    const p = plotDeed(off, pob)!;
    expect(p.misclosureM).toBeCloseTo(FT, 6);
    expect(p.precision).toBeCloseTo(2639, 0);
    expect(p.corners).toHaveLength(4); // under half a metre: drawn closed, the miss reported
    const wide = plotDeed(
      parseDeed("N 0° E 660 ft; S 90° E 660 ft; S 0° W 660 ft; N 90° W 650 ft").calls,
      pob,
    )!;
    expect(wide.corners).toHaveLength(5); // a 10 ft gap is left open, not hidden
  });

  it("turns the figure by the basis of bearings", () => {
    const p = plotDeed(square, pob, 90)!;
    const [x, z] = toLandFrame(p.ring[1], pob[1], pob[0]);
    expect(x).toBeCloseTo(660 * FT, 2); // the first call now runs east
    expect(z).toBeCloseTo(0, 2);
  });
});

describe("curves and calls that can't be read", () => {
  const box = (curve: string) =>
    parseDeed(
      `thence N 0°00'00" E 200.00 feet; thence ${curve}; thence S 0°00'00" E 200.00 feet; thence S 90°00'00" W 200.00 feet`.replace(
        "S 90°00'00\" W",
        "due west",
      ),
    );

  it("counts a curve's arc in the area and the perimeter, on the side it turns", () => {
    const out = box(
      "along a curve to the right having a radius of 100.00 feet, a chord bearing N 90°00'00\" E and a chord of 200.00 feet",
    );
    expect(out.unread).toEqual([]);
    const right = plotDeed(out.calls, [-112.5, 34.6])!;
    const half = (Math.PI * 100 ** 2) / 2;
    expect(right.areaM2 / FT ** 2).toBeCloseTo(40000 + half, -1);
    expect(right.perimeterM / FT).toBeCloseTo(600 + Math.PI * 100, 1);
    const left = plotDeed(box(out.calls[1].text.replace("right", "left")).calls, [-112.5, 34.6])!;
    expect(left.areaM2 / FT ** 2).toBeCloseTo(40000 - half, -1);
    expect(right.corners.length).toBe(4); // the arc's points aren't corners
  });

  it("measures a short curve by its arc length, central angle or chord", () => {
    const c = parseCall(
      "along a curve to the left having a radius of 500.00 feet, a chord bearing N 75°00'00\" E and a chord of 258.82 feet",
    )!;
    expect(c.curve!.turns).toBe("left");
    expect((c.curve!.deltaRad * 180) / Math.PI).toBeCloseTo(30, 2);
    expect(c.curve!.arcM / FT).toBeCloseTo(261.8, 1);
    const byAngle = parseCall(
      "curve to the right, radius 500 feet, central angle of 30°00'00\", chord bearing N 75° E, chord 258.82 feet",
    )!;
    expect(byAngle.curve!.arcM / FT).toBeCloseTo(261.8, 1);
    expect(
      parseCall("a curve with a chord bearing N 75° E and a chord of 258.82 feet")!.curve,
    ).toBeNull();
  });

  it("marks a call it can't read, with the reason, instead of closing without it", () => {
    const out = parseDeed(
      "BEGINNING at an iron pin; thence N 95°10' E 300 feet; thence S 10° W along the fence; thence S 80° W 200 feet; thence N 10° E 300 feet; containing 2 acres",
    );
    expect(out.unread.map((u) => u.why)).toEqual([
      expect.stringContaining("0–90°"),
      expect.stringContaining("no distance"),
    ]);
    expect(out.skipped).toContain("BEGINNING at an iron pin");
    expect(whyUnread("containing 2 acres")).toBeNull();
  });
});
