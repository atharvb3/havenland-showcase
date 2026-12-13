import { describe, expect, it } from "vitest";
import { lotChecks, measureLots, ringArea, splitParcel, type Ring } from "../lots";

/** A 200 x 100 m parcel. */
const parcel: Ring = [
  [0, 0],
  [200, 0],
  [200, 100],
  [0, 100],
];

describe("splitting a parcel into lots", () => {
  it("cuts with a straight line from edge to edge", () => {
    const lots = splitParcel(parcel, [
      [
        [100, 0],
        [100, 100],
      ],
    ]);
    expect(lots).toHaveLength(2);
    expect(lots.map(ringArea).sort()).toEqual([10000, 10000]);
  });

  it("reaches an edge from a line drawn just short of it", () => {
    const lots = splitParcel(parcel, [
      [
        [60, 1],
        [60, 99],
      ],
    ]);
    expect(lots.map(ringArea).sort((a, b) => a - b)).toEqual([6000, 14000]);
  });

  it("cuts with a bent line, and a second line ending on the first", () => {
    const bent: [number, number][] = [
      [50, -5],
      [50, 50],
      [150, 50],
      [150, 105],
    ];
    const two = splitParcel(parcel, [bent]);
    expect(two).toHaveLength(2);
    expect(two.map(ringArea).reduce((s, a) => s + a)).toBeCloseTo(20000);
    expect(two.map(ringArea).sort((a, b) => a - b)).toEqual([10000, 10000]);
    const three = splitParcel(parcel, [
      bent,
      [
        [100, 50],
        [100, -5],
      ],
    ]);
    expect(three).toHaveLength(3);
    expect(three.map(ringArea).reduce((s, a) => s + a)).toBeCloseTo(20000);
  });

  it("ignores a line that stops inside the parcel", () => {
    expect(
      splitParcel(parcel, [
        [
          [100, 0],
          [100, 50],
        ],
      ]),
    ).toHaveLength(1);
  });

  it("splits a concave (L-shaped) parcel where a line crosses it twice", () => {
    const L: Ring = [
      [0, 0],
      [100, 0],
      [100, 40],
      [40, 40],
      [40, 100],
      [0, 100],
    ];
    // A line across both arms of the L.
    const lots = splitParcel(L, [
      [
        [20, -5],
        [20, 20],
        [120, 20],
      ],
    ]);
    expect(lots.map(ringArea).reduce((s, a) => s + a)).toBeCloseTo(ringArea(L));
    expect(lots.length).toBeGreaterThanOrEqual(2);
  });

  it("measures frontage along a road and buildable ground per lot", () => {
    const lots = splitParcel(parcel, [
      [
        [100, 0],
        [100, 100],
      ],
    ]);
    // A road along the south edge, 5 m outside it.
    const road: [number, number][] = [
      [-50, 105],
      [250, 105],
    ];
    const n = 251;
    const radius = 250; // a 500 m grid with 2 m cells covering the parcel
    const cells = new Uint8Array(n * n);
    const m = measureLots(lots, [road], { cells, n, cellM: 2, radius });
    for (const lot of m) {
      expect(lot.frontageM).toBeCloseTo(100, 0);
      expect(lot.perimeterM).toBeCloseTo(400);
      expect(lot.buildableM2!).toBeCloseTo(10000, -3);
    }
  });
});

describe("a shared road and the person's minimums", () => {
  it("counts frontage along a shared road through the middle", () => {
    // A road up the middle, x = 100, with the lot line on it: each lot fronts it for 100 m.
    const lots = splitParcel(parcel, [
      [
        [100, 0],
        [100, 100],
      ],
    ]);
    const road: [number, number][] = [
      [100, -10],
      [100, 110],
    ];
    const measured = measureLots(lots, [road]);
    expect(measured.map((l) => Math.round(l.frontageM))).toEqual([100, 100]);
    const checks = lotChecks(measured, { minAreaM2: 12000, minFrontageM: 50 });
    expect(checks).toEqual([
      { small: true, narrow: false },
      { small: true, narrow: false },
    ]);
    expect(lotChecks(measured, { minAreaM2: null, minFrontageM: 150 })[0].narrow).toBe(true);
  });
});
