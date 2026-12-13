import { describe, expect, it } from "vitest";
import type { Rainfall } from "../../api/types";
import { channelSlope, driveCrossings, naturalFlow } from "../crossings";
import { depthOver, kirpichMin, pipeCapacity, sizeCulvert } from "../culvert";
import type { DriveEdit } from "../edits";

// NOAA Atlas 14 near Prescott, AZ, 10-year column only matters here (inches × 25.4).
const IN = 25.4;
const prescott: Rainfall = {
  status: "ok",
  source: "NOAA Atlas 14",
  note: null,
  volume: "NOAA Atlas 14 Volume 1 Version 5",
  project_area: "Southwest",
  aris: [2, 10],
  durations: [
    { label: "5-min", minutes: 5, depths_mm: [0.303 * IN, 0.5 * IN] },
    { label: "10-min", minutes: 10, depths_mm: [0.462 * IN, 0.761 * IN] },
    { label: "15-min", minutes: 15, depths_mm: [0.572 * IN, 0.944 * IN] },
    { label: "30-min", minutes: 30, depths_mm: [0.771 * IN, 1.27 * IN] },
    { label: "60-min", minutes: 60, depths_mm: [0.954 * IN, 1.57 * IN] },
    { label: "24-hr", minutes: 1440, depths_mm: [1.93 * IN, 2.81 * IN] },
  ],
  retrieved_at: "2026-10-28T08:46:09+00:00",
};

describe("culvert sizing", () => {
  it("reads the storm between its durations", () => {
    expect(depthOver(prescott, 10, 10)).toBeCloseTo(0.761 * IN);
    const d20 = depthOver(prescott, 10, 20)!;
    expect(d20).toBeGreaterThan(0.944 * IN);
    expect(d20).toBeLessThan(1.27 * IN);
    // Below 5 minutes it holds at the 5-minute depth; unknown storms are null.
    expect(depthOver(prescott, 10, 2)).toBeCloseTo(0.5 * IN);
    expect(depthOver(prescott, 25, 10)).toBeNull();
    expect(depthOver({ ...prescott, status: "unknown" }, 10, 10)).toBeNull();
  });

  it("times the drainage by Kirpich, at least 5 minutes", () => {
    // 1000 ft at 1 %: 0.0078 × 1000^0.77 × 0.01^-0.385 ≈ 9.4 min.
    expect(kirpichMin(304.8, 3.048)).toBeCloseTo(9.38, 1);
    expect(kirpichMin(50, 5)).toBe(5);
  });

  it("matches the textbook full-flow capacity", () => {
    // A 24-inch concrete pipe (n 0.013) at 1 % carries about 22.6 cfs flowing full.
    expect(pipeCapacity(24, 0.01, 0.013) * 35.3147).toBeCloseTo(22.6, 0);
  });

  it("picks the smallest stock pipe for the peak", () => {
    const small = sizeCulvert({
      rain: prescott,
      ari: 10,
      areaM2: 4047,
      pathM: 150,
      fallM: 6,
      channelSlope: 0.04,
      c: 0.3,
      pipe: "corrugated",
    })!;
    expect(small.tcMin).toBe(5);
    expect(small.intensityMmH).toBeCloseTo((0.5 * IN) / (5 / 60));
    expect(small.peakM3s).toBeCloseTo(0.3 * ((0.5 * IN) / (5 / 60) / 3.6e6) * 4047);
    expect(small.pipeIn).toBe(12);
    // Forty times the area on a flat channel needs a much bigger pipe, laid at 0.5 %.
    const big = sizeCulvert({
      rain: prescott,
      ari: 10,
      areaM2: 160000,
      pathM: 900,
      fallM: 9,
      channelSlope: 0,
      c: 0.3,
      pipe: "corrugated",
    })!;
    expect(big.slope).toBe(0.005);
    expect(big.pipeIn).toBeGreaterThan(24);
    expect(big.capacityM3s!).toBeGreaterThanOrEqual(big.peakM3s);
    expect(sizeCulvert({ ...big, rain: null } as never)).toBeNull();
  });
});

describe("the flow model's paths", () => {
  // A valley: 10 % either side of x = 0, the whole falling 5 % south.
  const valley = (x: number, z: number) => 0.1 * Math.abs(x) - 0.05 * z;
  const flow = naturalFlow(valley, 101, 100)!;
  const drive: DriveEdit = {
    id: "d",
    name: null,
    type: "drive",
    shape: {
      kind: "path",
      x: -60,
      z: 50,
      w: 4,
      d: 4,
      rot: 0,
      points: [
        [0, 0],
        [120, 0],
      ],
    },
    max_grade: 0.1,
    batter: 2,
    surface: "gravel",
    depth: 0.15,
  };

  it("gives a crossing its longest flow path, fall and channel slope", () => {
    const [c] = driveCrossings(drive, flow);
    // Water from the north edge (z = -100) down the valley to z = 50: at least 150 m.
    expect(flow.longest[c.cell]).toBeGreaterThan(150);
    expect(flow.top[c.cell] - flow.filled[c.cell]).toBeGreaterThan(5);
    expect(channelSlope(flow, c.cell)).toBeCloseTo(0.05, 1);
  });
});
