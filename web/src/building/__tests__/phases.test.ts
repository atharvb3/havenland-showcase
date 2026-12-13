import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { insideRing } from "../setbacks";
import { phaseTotals } from "../phases";
import { cabinPlan, TEMPLATES } from "../templates";
import { takeoff } from "../takeoff";
import { newEdit, type HeightAt, type LandShape } from "../../terrain/edits";
import { easementReport } from "../../terrain/landwork";
import { lineProfile } from "../../terrain/measure";

const slope: HeightAt = (x) => 0.1 * x;
const block = (id: string, type: Block["type"], phase?: number): Block => ({
  id,
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  plan: type === "cabin" ? cabinPlan() : type === "house" ? TEMPLATES.house() : null,
  phase,
});
const line = (pts: [number, number][], w = 6): LandShape => ({
  kind: "path",
  x: pts[0][0],
  z: pts[0][1],
  w,
  d: w,
  rot: 0,
  points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]]),
});

describe("phases", () => {
  it("adds each phase's buildings, cost and land work", () => {
    const pad = newEdit("level", { kind: "rect", x: 0, z: 0, w: 10, d: 10, rot: 0 }, slope)!;
    const drive = {
      ...newEdit(
        "drive",
        line(
          [
            [-40, 0],
            [0, 0],
          ],
          3.6,
        ),
        slope,
      )!,
      phase: 2,
    };
    const t = phaseTotals(
      [block("c", "cabin"), block("h", "house", 2), block("w", "well")],
      [pad, drive],
      slope,
    );
    expect(t.map((p) => p.phase)).toEqual([1, 2]);
    expect(t[0].buildings).toBe(1);
    expect(t[0].buildingUsd).toBeCloseTo(takeoff(cabinPlan()).costUsd!);
    expect(t[0].wells).toBe(1);
    expect(t[0].cutM3).toBeGreaterThan(1);
    expect(t[1].buildingUsd).toBeCloseTo(takeoff(TEMPLATES.house()).costUsd!);
    expect(t[1].driveM).toBeCloseTo(40);
    expect(t[1].hardM2).toBeCloseTo(40 * 3.6);
    expect(t[1].cutM3 + t[0].cutM3).toBeGreaterThan(t[0].cutM3);
  });
});

describe("easements and line profiles", () => {
  const parcel: [number, number][] = [
    [-50, -50],
    [50, -50],
    [50, 50],
    [-50, 50],
  ];

  it("splits an easement's length between the parcel and the land beyond", () => {
    const r = easementReport(
      line([
        [0, 0],
        [100, 0],
      ]),
      parcel,
      insideRing,
    );
    expect(r.lengthM).toBeCloseTo(100);
    expect(r.onParcelM).toBeCloseTo(50, 0);
    expect(r.offParcelM).toBeCloseTo(50, 0);
    expect(r.areaM2).toBeCloseTo(600);
    expect(
      easementReport(
        line([
          [0, 0],
          [30, 0],
        ]),
        null,
        insideRing,
      ).offParcelM,
    ).toBe(0);
  });

  it("samples the ground along a line a metre apart", () => {
    const p = lineProfile(
      line([
        [0, 0],
        [20, 0],
        [20, 10],
      ]),
      slope,
    );
    expect(p[0]).toEqual({ s: 0, y: 0 });
    expect(p.at(-1)!.s).toBeCloseTo(30);
    expect(p.at(-1)!.y).toBeCloseTo(2);
    expect(p.length).toBe(31);
  });
});
