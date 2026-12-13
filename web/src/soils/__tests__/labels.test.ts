import { describe, expect, it } from "vitest";
import { labelSpots, type Pt } from "../labels";

const box = (x0: number, z0: number, x1: number, z1: number): Pt[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
  [x0, z0],
];

describe("soil labels", () => {
  it("labels each unit on itself, even an L-shaped one whose centroid is outside it", () => {
    // An L: the bottom row and the left column of a 10 x 10 square.
    const ell: Pt[] = [
      [0, 0],
      [2, 0],
      [2, 8],
      [10, 8],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    const rest = box(2, 0, 10, 8);
    const spots = labelSpots(
      [
        { mukey: "L", rings: [ell] },
        { mukey: "R", rings: [rest] },
      ],
      [0, 0, 10, 10],
      null,
    );
    const [lx, lz] = spots.get("L")!;
    expect(lx < 2 || lz > 8).toBe(true);
    const [rx, rz] = spots.get("R")!;
    expect(rx > 2 && rz < 8).toBe(true);
  });

  it("prefers the part of a unit inside the parcel", () => {
    const spots = labelSpots(
      [{ mukey: "A", rings: [box(0, 0, 10, 10)] }],
      [0, 0, 10, 10],
      box(6, 6, 9, 9),
    );
    const [x, z] = spots.get("A")!;
    expect(x > 6 && x < 9 && z > 6 && z < 9).toBe(true);
  });

  it("skips holes and units out of view", () => {
    const donut = { mukey: "D", rings: [box(0, 0, 10, 10), box(2, 2, 8, 8)] };
    const far = { mukey: "F", rings: [box(50, 50, 60, 60)] };
    const spots = labelSpots([donut, far], [0, 0, 10, 10], null);
    const [x, z] = spots.get("D")!;
    expect(x > 2 && x < 8 && z > 2 && z < 8).toBe(false);
    expect(spots.has("F")).toBe(false);
  });
});
