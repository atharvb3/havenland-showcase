import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { outsideSize } from "../plan";
import { cabinPlan } from "../templates";
import { nearestTransmission, trenches } from "../trenches";
import type { DriveEdit } from "../../terrain/edits";

const cabin: Block = {
  id: "c",
  type: "cabin",
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  plan: cabinPlan(),
};
const well: Block = { id: "w", type: "well", position: [30, 0, 0], rotation_y: 0, scale: 1 };
const half = outsideSize(cabinPlan()).w / 2;

describe("trenches", () => {
  it("runs water from the well to the nearest wall, and power from the nearest pole", () => {
    const power = { local: [], poles: [[0, -50] as [number, number]], transmission: [] };
    const runs = trenches([cabin, well], [], power);
    const water = runs.find((r) => r.kind === "water")!;
    expect(water.lengthM).toBeCloseTo(30 - half, 1);
    const pw = runs.find((r) => r.kind === "power")!;
    expect(pw.lengthM).toBeCloseTo(50 - outsideSize(cabinPlan()).d / 2, 1);
    expect(runs.find((r) => r.kind === "sewer")).toBeUndefined();
  });

  it("says when a run crosses a drive, and measures to a transmission line", () => {
    const drive: DriveEdit = {
      id: "d",
      type: "drive",
      shape: {
        kind: "path",
        x: 15,
        z: -20,
        w: 3.6,
        d: 3.6,
        rot: 0,
        points: [
          [0, 0],
          [0, 40],
        ],
      },
      max_grade: 0.1,
      batter: 2,
      surface: "gravel",
      depth: 0.15,
    };
    const [water] = trenches([cabin, well], [drive], null);
    expect(water.crossesDrives).toBe(1);
    const t = nearestTransmission(cabin, {
      local: [],
      poles: [],
      transmission: [
        {
          kv: 230,
          points: [
            [-100, 200],
            [100, 200],
          ],
        },
      ],
    })!;
    expect(t.kv).toBe(230);
    expect(t.d).toBeCloseTo(200 - outsideSize(cabinPlan()).d / 2, 1);
  });
});
