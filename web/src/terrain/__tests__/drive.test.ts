import { describe, expect, it } from "vitest";
import {
  appendPathPoint,
  clearsTrees,
  driveReport,
  editedHeightAt,
  editVolumes,
  fencePosts,
  newEdit,
  outline,
  pathLand,
  pathLength,
  plantPoints,
  shapeArea,
  signedDistance,
  surfaceColorAt,
  SURFACES,
  type DriveEdit,
  type FenceEdit,
  type HeightAt,
  type LandShape,
  type PlantEdit,
  type SurfaceEdit,
} from "../edits";

const flat: HeightAt = () => 0;
/** Ground rising 20 % to the east. */
const hill: HeightAt = (x) => 0.2 * x;

const line = (pts: [number, number][], w = 3.6): LandShape => ({
  kind: "path",
  x: pts[0][0],
  z: pts[0][1],
  w,
  d: w,
  rot: 0,
  points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]]),
});

const drive = (pts: [number, number][], max_grade = 0.1): DriveEdit => ({
  id: "d",
  type: "drive",
  shape: line(pts),
  max_grade,
  batter: 2,
  surface: "gravel",
  depth: 0.15,
});

describe("paths", () => {
  it("measures distance to the centreline, and outlines the corridor", () => {
    const s = line(
      [
        [0, 0],
        [20, 0],
        [20, 20],
      ],
      4,
    );
    expect(pathLength(s)).toBeCloseTo(40);
    expect(shapeArea(s)).toBeCloseTo(160);
    expect(signedDistance(s, 10, 0)).toBeCloseTo(-2);
    expect(signedDistance(s, 10, 5)).toBeCloseTo(3);
    expect(signedDistance(s, 25, 10)).toBeCloseTo(3); // beside the second leg
    expect(outline(s)).toHaveLength(6); // three points down one side, back up the other
  });

  it("adds points in the land frame, whatever the shape's turn", () => {
    let s: LandShape = { kind: "path", x: 5, z: 5, w: 2, d: 2, rot: Math.PI / 2, points: [[0, 0]] };
    s = appendPathPoint(s, 15, 5);
    const land = pathLand(s);
    expect(land[1][0]).toBeCloseTo(15);
    expect(land[1][1]).toBeCloseTo(5);
    expect(pathLength(s)).toBeCloseTo(10);
  });
});

describe("driveways", () => {
  it("follows flat ground without moving earth", () => {
    const e = drive([
      [0, 0],
      [60, 0],
    ]);
    const r = driveReport(e, flat)!;
    expect(r.lengthM).toBeCloseTo(60);
    expect(r.maxGrade).toBeCloseTo(0);
    expect(r.surfaceM2).toBeCloseTo(60 * 3.6);
    expect(r.surfaceM3).toBeCloseTo(60 * 3.6 * 0.15);
    const v = editVolumes(e, flat)!;
    expect(v.cutM3 + v.fillM3).toBeLessThan(0.01);
  });

  it("holds the grade up a hill steeper than it, cutting in", () => {
    const e = drive(
      [
        [0, 0],
        [100, 0],
      ],
      0.1,
    );
    const r = driveReport(e, hill)!;
    expect(r.groundMaxGrade).toBeCloseTo(0.2, 2);
    expect(r.maxGrade).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(r.maxGrade).toBeCloseTo(0.1, 2);
    expect(r.endOffsetM).toBeCloseTo(-10, 0); // 10 m under the hilltop end
    const ground = editedHeightAt(hill, [e]);
    expect(ground(50, 0)).toBeCloseTo(5, 1); // on the drive
    expect(ground(50, 1.7)).toBeCloseTo(5, 1); // level across it
    // 3.2 m out from its edge, the 2:1 cut slope has risen 1.6 m.
    expect(ground(50, 5)).toBeCloseTo(6.6, 1);
    const v = editVolumes(e, hill)!;
    expect(v.cutM3).toBeGreaterThan(100);
  });

  it("leaves the road at the road's level", () => {
    const e = drive(
      [
        [10, 0],
        [80, 0],
      ],
      0.08,
    );
    expect(editedHeightAt(hill, [e])(10, 0)).toBeCloseTo(2, 1);
  });

  it("takes the trees out of what it grades", () => {
    const e = drive(
      [
        [0, 0],
        [100, 0],
      ],
      0.1,
    );
    const cleared = clearsTrees(e, hill)!;
    expect(cleared.kind).toBe("path");
    expect(cleared.w).toBeGreaterThan(e.shape.w);
  });

  it("is drawn in its surface's colour", () => {
    const e = drive([
      [0, 0],
      [30, 0],
    ]);
    expect(surfaceColorAt([e], 10, 0)).toBe("#a39d92");
    expect(surfaceColorAt([e], 10, 10)).toBeNull();
  });
});

describe("surfaces and fences", () => {
  it("lays a surface without changing the ground", () => {
    const shape: LandShape = { kind: "rect", x: 0, z: 0, w: 10, d: 6, rot: 0 };
    const lawn = newEdit("surface", shape, hill) as SurfaceEdit;
    expect(lawn.material).toBe("lawn");
    expect(lawn.depth).toBe(SURFACES.lawn.depth);
    expect(editedHeightAt(hill, [lawn])(3, 0)).toBeCloseTo(0.6);
    expect(surfaceColorAt([lawn], 0, 0)).toBe(SURFACES.lawn.color);
    expect(clearsTrees(lawn, hill)).toBeNull();
    const patio = { ...lawn, material: "paving" as const };
    expect(clearsTrees(patio, hill)).toEqual(shape);
    // The last one laid shows.
    expect(surfaceColorAt([lawn, patio], 0, 0)).toBe(SURFACES.paving.color);
  });

  it("starts a garden path as gravel", () => {
    const e = newEdit(
      "path",
      line(
        [
          [0, 0],
          [12, 0],
        ],
        1.2,
      ),
      flat,
    ) as SurfaceEdit;
    expect(e).toMatchObject({ type: "surface", material: "gravel" });
    expect(shapeArea(e.shape)).toBeCloseTo(14.4);
  });

  it("puts fence posts at the spacing and every corner", () => {
    const e: FenceEdit = {
      id: "f",
      type: "fence",
      shape: line(
        [
          [0, 0],
          [10, 0],
          [10, 4],
        ],
        0.3,
      ),
      kind: "wire",
      height: 1.2,
      post_spacing: 3,
    };
    const posts = fencePosts(e);
    // 10 m in 4 bays of 2.5 m, then 4 m in 2 of 2 m: 7 posts.
    expect(posts).toHaveLength(7);
    expect(posts[1][0]).toBeCloseTo(2.5);
    expect(posts[4]).toEqual([10, 0]);
    expect(posts[6]).toEqual([10, 4]);
  });

  it("plants a hedgerow along a path", () => {
    const e: PlantEdit = {
      id: "p",
      type: "plant",
      shape: line(
        [
          [0, 0],
          [20, 0],
        ],
        2,
      ),
      kind: "conifer",
      spacing: 4,
      height: 12,
    };
    expect(plantPoints(e)).toHaveLength(6);
  });
});
