import { describe, expect, it } from "vitest";
import { driveCrossings, naturalFlow } from "../crossings";
import type { DriveEdit } from "../edits";

/** A valley: ground rising 10 % either side of x = 0, and the whole thing falling 5 % south. */
const valley = (x: number, z: number) => 0.1 * Math.abs(x) - 0.05 * z;
const N = 101;
const R = 100;

const drive = (pts: [number, number][]): DriveEdit => ({
  id: "d",
  type: "drive",
  shape: {
    kind: "path",
    x: pts[0][0],
    z: pts[0][1],
    w: 4,
    d: 4,
    rot: 0,
    points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]]),
  },
  max_grade: 0.1,
  batter: 2,
  surface: "gravel",
  depth: 0.15,
});

describe("water crossing a driveway", () => {
  const flow = naturalFlow(valley, N, R)!;

  it("finds the valley's channel where a drive crosses it", () => {
    const c = driveCrossings(
      drive([
        [-60, 50],
        [60, 50],
      ]),
      flow,
    );
    expect(c).toHaveLength(1);
    expect(c[0].along).toBeGreaterThan(55);
    expect(c[0].along).toBeLessThan(65);
    // The valley above z = 50 drains through: most of the 200 m wide square's upper part.
    expect(c[0].areaM2).toBeGreaterThan(10000);
    expect(c[0].runM).toBeLessThan(15);
  });

  it("says when a drive runs down the channel itself", () => {
    const c = driveCrossings(
      drive([
        [0, -40],
        [0, 80],
      ]),
      flow,
    );
    expect(c.length).toBeGreaterThan(0);
    expect(Math.max(...c.map((x) => x.runM))).toBeGreaterThan(15);
  });

  it("finds nothing on a ridge", () => {
    const ridge = (x: number, z: number) => -0.1 * Math.abs(x) - 0.05 * z;
    const f = naturalFlow(ridge, N, R)!;
    expect(
      driveCrossings(
        drive([
          [0, -40],
          [0, 40],
        ]),
        f,
      ),
    ).toEqual([]);
  });
});
