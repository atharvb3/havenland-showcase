import { describe, expect, it } from "vitest";
import { decodeTerrarium, haversineM, profileStats, samplePath, tileXY } from "../profile";

describe("terrarium tiles", () => {
  it("decodes heights", () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0); // sea level
    expect(decodeTerrarium(134, 56, 128)).toBeCloseTo(1592.5, 3);
    expect(decodeTerrarium(127, 255, 0)).toBe(-1);
  });

  it("finds the tile a point is in", () => {
    const [x, y] = tileXY(-112.4235, 34.5905, 14);
    expect(Math.floor(x)).toBe(3075);
    expect(Math.floor(y)).toBe(6512); // as the API's tiles.lonlat_to_tile has it
  });
});

describe("profiles", () => {
  it("samples a path evenly, ending exactly at its end", () => {
    const path: [number, number][] = [
      [0, 0],
      [0.01, 0],
      [0.01, 0.01],
    ];
    const total = haversineM(path[0], path[1]) + haversineM(path[1], path[2]);
    const s = samplePath(path, 100);
    expect(s[0].d).toBe(0);
    expect(s.at(-1)!.d).toBeCloseTo(total, 6);
    expect(s.at(-1)!.p[0]).toBeCloseTo(0.01, 9);
    expect(s.at(-1)!.p[1]).toBeCloseTo(0.01, 9);
    const steps = s.slice(1).map((x, i) => x.d - s[i].d);
    expect(Math.max(...steps.slice(0, -1)) - Math.min(...steps.slice(0, -1))).toBeLessThan(1e-6);
    // The corner is on the path: halfway along, we're at the turn.
    const mid = s.reduce((a, b) => (Math.abs(b.d - total / 2) < Math.abs(a.d - total / 2) ? b : a));
    expect(mid.p[0]).toBeCloseTo(0.01, 3);
  });

  it("totals gain, loss and the steepest sustained grade", () => {
    // 0-100 m flat, 100-200 m up 15 m (15%), 200-300 m down 5 m, with one noisy spike.
    const pts = Array.from({ length: 61 }, (_, i) => {
      const d = i * 5;
      const h = d <= 100 ? 0 : d <= 200 ? (d - 100) * 0.15 : 15 - (d - 200) * 0.05;
      return { d, h: d === 50 ? 2 : h };
    });
    const s = profileStats(pts);
    expect(s.lengthM).toBe(300);
    expect(s.maxM).toBe(15);
    expect(s.gainM).toBeCloseTo(15 + 2, 6); // the spike's rise counts too
    expect(s.lossM).toBeCloseTo(5 + 2, 6);
    // Over a 20 m window the spike reads 10% at most; the real climb is 15% sustained.
    expect(s.maxGradePct).toBeCloseTo(15, 6);
    expect(s.maxGradeAtM).toBeGreaterThanOrEqual(100);
    expect(s.avgGradePct).toBeCloseTo((10 / 300) * 100, 6);
  });

  it("always ends at the route's end, even a short one", () => {
    const end: [number, number] = [0.0001, 0]; // ~11 m east
    const s = samplePath([[0, 0], end], 300, 5);
    expect(s.at(-1)!.p).toEqual(end);
    expect(s.at(-1)!.d).toBeCloseTo(haversineM([0, 0], end), 6);
  });

  it("has no steepest grade on a route shorter than the window", () => {
    const st = profileStats([
      { d: 0, h: 0 },
      { d: 5, h: 2 },
      { d: 10, h: 4 },
    ]);
    expect(st.maxGradePct).toBeNull();
    expect(st.maxGradeAtM).toBeNull();
    expect(st.avgGradePct).toBeCloseTo(40, 6);
  });
});
