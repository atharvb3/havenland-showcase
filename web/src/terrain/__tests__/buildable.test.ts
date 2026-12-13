import { describe, expect, it } from "vitest";
import { buildable, type Ring } from "../buildable";
import { coverage } from "../../building/coverage";
import { cabinPlan } from "../../building/templates";
import type { Block } from "../../api/types";
import type { LandEdit } from "../edits";

const N = 101;
const R = 100; // a 200 m square, 2 m cells
const flat = new Float32Array(N * N);
/** A 120 x 120 m parcel centred on the site point. */
const parcel: Ring = [
  [-60, -60],
  [60, -60],
  [60, 60],
  [-60, 60],
];

describe("buildable area", () => {
  it("is the parcel less its setback strip on flat, clear ground", () => {
    const b = buildable({
      heights: flat,
      n: N,
      radius: R,
      parcel,
      setbackM: 10,
      maxSlopeDeg: 15,
      flood: [],
      wetlands: [],
      wetlandBufferM: 0,
    });
    expect(b.parcelM2).toBeCloseTo(120 * 120, -3);
    expect(b.buildableM2).toBeCloseTo(100 * 100, -3);
    expect(b.outM2.setback).toBeCloseTo(120 * 120 - 100 * 100, -3);
    expect(b.largestM2).toBeCloseTo(b.buildableM2);
    expect(b.unknown).toEqual([]);
  });

  it("takes out floodplain, wetlands with their buffer, and steep ground", () => {
    // Ground rising 1 m per metre (45°) in the east third.
    const heights = new Float32Array(N * N);
    for (let row = 0; row < N; row++)
      for (let col = 0; col < N; col++) {
        const x = col * 2 - R;
        heights[row * N + col] = x > 30 ? x - 30 : 0;
      }
    const flood: Ring[][] = [
      [
        [
          [-60, -60],
          [-20, -60],
          [-20, 60],
          [-60, 60],
        ],
      ],
    ]; // the west third
    const wetlands: Ring[][] = [
      [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
      ],
    ];
    const b = buildable({
      heights,
      n: N,
      radius: R,
      parcel,
      setbackM: 0,
      maxSlopeDeg: 15,
      flood,
      wetlands,
      wetlandBufferM: 10,
    });
    expect(b.outM2.flood).toBeCloseTo(40 * 120, -3);
    expect(b.outM2.slope).toBeCloseTo(30 * 120, -3);
    // A 10 m square grown by 10 m: about 30 x 30 with rounded corners.
    expect(b.outM2.wetland).toBeGreaterThan(700);
    expect(b.outM2.wetland).toBeLessThan(900);
  });

  it("says when a layer is unknown, instead of counting it clear", () => {
    const b = buildable({
      heights: flat,
      n: N,
      radius: R,
      parcel: null,
      setbackM: 0,
      maxSlopeDeg: 15,
      flood: null,
      wetlands: [],
      wetlandBufferM: 0,
    });
    expect(b.unknown).toEqual(["flood"]);
    expect(b.parcelM2).toBeCloseTo(202 * 202, -3); // the whole square, cell centres to the edges
  });
});

describe("impervious coverage", () => {
  it("adds roofs and paving, and lists gravel on its own", () => {
    const blocks = [
      { id: "c", type: "cabin", position: [0, 0, 0], rotation_y: 0, scale: 1, plan: cabinPlan() },
    ] as Block[];
    const line = {
      kind: "path" as const,
      x: 0,
      z: 0,
      w: 4,
      d: 4,
      rot: 0,
      points: [
        [0, 0],
        [50, 0],
      ] as [number, number][],
    };
    const edits: LandEdit[] = [
      {
        id: "d",
        type: "drive",
        shape: line,
        max_grade: 0.1,
        batter: 2,
        surface: "gravel",
        depth: 0.15,
      },
      {
        id: "p",
        type: "surface",
        shape: { kind: "rect", x: 0, z: 0, w: 5, d: 4, rot: 0 },
        material: "paving",
        depth: 0.15,
      },
      {
        id: "l",
        type: "surface",
        shape: { kind: "rect", x: 0, z: 0, w: 20, d: 20, rot: 0 },
        material: "lawn",
        depth: 0.1,
      },
    ];
    const c = coverage(blocks, edits);
    expect(c.roofM2).toBeCloseTo(8.2 * 6.2);
    expect(c.pavedM2).toBeCloseTo(20);
    expect(c.gravelM2).toBeCloseTo(200);
    expect(c.imperviousM2).toBeCloseTo(8.2 * 6.2 + 20);
    expect(c.items.map((i) => i.kind)).toEqual(["roof", "gravel", "paved"]);
  });
});
