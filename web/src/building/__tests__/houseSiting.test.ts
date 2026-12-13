import { describe, expect, it } from "vitest";
import { corners } from "../setbacks";
import { BARN } from "../sizes";
import {
  BUILDING_GAP_M,
  ROAD_CLEAR_M,
  OUT_CLASSES,
  SPOT_GAP_M,
  houseSiting,
  houseSitingImage,
  spotSummary,
  type HouseSitingInput,
} from "../houseSiting";

// A 101-point grid over ±150 m: 3 m cells, as the USGS land grid is. Flat unless said.
const n = 101;
const r = 150;
const cell = 3;
const flat = new Float32Array(n * n).fill(100);
const square = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const base: HouseSitingInput = {
  heights: flat,
  n,
  r,
  boundary: square(-120, -120, 120, 120),
  center: [0, 0],
  buildable: null,
  setbackM: 10,
  halfW: 5.1,
  halfD: 4.1,
  buildings: [],
  fields: [],
  wells: [],
  trees: null,
  roads: null,
  soils: [],
  sun: null,
};
const at = (s: ReturnType<typeof houseSiting>, x: number, z: number) =>
  OUT_CLASSES[s.cls[Math.round((z + r) / cell) * n + Math.round((x + r) / cell)]].id;
/** The noon sun of a northern winter: 25° up, due south. */
const winter = { dir: { x: 0, y: Math.sin(0.44), z: Math.cos(0.44) }, hours: 8 };

describe("house siting", () => {
  it("rules out the setback strip, crowding and drainage lines", () => {
    // A valley: ground falls to z = 0 from both sides, so everything drains along it.
    const valley = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        valley[row * n + col] = 100 + Math.abs(row * cell - r) * 0.05 + col * 0.001;
    const s = houseSiting({
      ...base,
      heights: valley,
      buildings: [{ x: 60, z: -60, halfW: 5, halfD: 4, rotY: 0 }],
    });
    expect(at(s, -117, -60)).toBe("setback"); // the footprint reaches past the 10 m strip
    expect(at(s, 60, -60)).toBe("building"); // on the building
    expect(at(s, 60, -53)).toBe("building"); // the footprint overlaps its south wall
    expect(at(s, 60, -60 + 4 + BUILDING_GAP_M + 4.1 + 6)).toBe("candidate"); // 10 ft and more clear
    expect(at(s, 0, 0)).toBe("drainage"); // the valley floor
    expect(at(s, -60, 60)).toBe("candidate");
    expect(at(s, 140, 0)).toBe("outside");
    expect(s.passed).toBeGreaterThan(0);
    expect(s.passed).toBeLessThan(s.tried);
    expect(s.unknown).toEqual(["sun", "drive", "trees", "soil", "septic", "water"]);
  });

  it("prefers level ground, and turns the house along the contours", () => {
    // A hillside rising to the east at 12%, with a small flat shelf in the south-west corner.
    const hill = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const x = col * cell - r;
        const z = row * cell - r;
        hill[row * n + col] = x < -80 && z > 80 ? 100 + -80 * 0.12 : 100 + x * 0.12;
      }
    const s = houseSiting({ ...base, heights: hill });
    const best = s.spots[0];
    expect(best.x).toBeLessThan(-80);
    expect(best.z).toBeGreaterThan(80);
    expect(best.fallM).toBeLessThanOrEqual(0.3); // the shelf (its edge may catch a sample)
    expect(best.parts.ground.score).toBe(1);
    // On the slope itself the long side runs north–south, across the fall: the house is 10 m
    // long and 8 m deep, so that turn keeps the fall to the depth's share of the 12%.
    const onSlope = s.spots[1];
    expect(onSlope.fallM).toBeGreaterThan(0.5);
    expect(Math.abs(Math.abs(onSlope.rotY) - Math.PI / 2)).toBeLessThan(1e-6);
    expect(onSlope.fallM).toBeCloseTo(8.2 * 0.8 * 0.12, 1);
    expect(onSlope.slopePct).toBeCloseTo(12, 0);
    expect(spotSummary(best)).toMatch(/ground falls 0.[0-3] m/);
    for (let i = 1; i < s.spots.length; i++)
      expect(
        Math.hypot(s.spots[i].x - s.spots[0].x, s.spots[i].z - s.spots[0].z),
      ).toBeGreaterThanOrEqual(SPOT_GAP_M);
  });

  it("scores the sun past a ridge, the drive, trees, soil, septic and the well", () => {
    // A ridge along z = 60 shades everything just north of it from the low winter sun.
    const ridge = new Float32Array(n * n).fill(100);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        if (Math.abs(row * cell - r - 60) <= 3) ridge[row * n + col] = 130;
    const s = houseSiting({
      ...base,
      heights: ridge,
      sun: { heights: ridge, n, r, suns: [winter], crowns: [], boxes: [] },
      roads: [
        [
          [-150, -120],
          [150, -120],
        ],
      ],
      trees: [
        [-60, -60, 10, 3], // on a candidate footprint
        [-60, -52, 10, 3], // 3 m off it: near
      ],
      soils: [
        { rings: [square(-150, -150, 0, 150)], rating: "Not limited" },
        { rings: [square(0, -150, 150, 150)], rating: "Very limited" },
      ],
      wells: [[90, -90]],
      fields: [{ x: 90, z: 100, halfW: 4.5, halfD: 9, rotY: 0 }],
    });
    expect(s.unknown).toEqual([]);
    const spot = (x: number, z: number) =>
      s.spots.find((p) => Math.abs(p.x - x) < 4 && Math.abs(p.z - z) < 4);
    const best = s.spots[0];
    // North of the road, on the good soil, in the sun: nothing beats the north-west.
    expect(best.z).toBeLessThan(0);
    expect(best.x).toBeLessThan(0);
    expect(best.parts.sun.score).toBe(1);
    expect(best.parts.sun.text).toContain("8.0 of 8.0 daylight hours");
    expect(best.parts.soil.text).toContain("Not limited");
    expect(best.parts.drive.text).toContain("to the nearest mapped road");
    expect(best.parts.septic.text).toContain("level with the drain field");
    // The map shows it too: just north of the ridge is dark on the shortest day.
    const shaded = s.score[Math.round((54 + r) / cell) * n + Math.round((-60 + r) / cell)];
    const sunny = s.score[Math.round((-90 + r) / cell) * n + Math.round((-60 + r) / cell)];
    expect(shaded).toBeLessThan(sunny);
    expect(spot(60, 60)).toBeUndefined(); // on the ridge: too far from the best
    const img = houseSitingImage(s);
    expect(img.width).toBe(n);
    const px = (x: number, z: number) => {
      const i = (Math.round((z + r) / cell) * n + Math.round((x + r) / cell)) * 4;
      return [...img.data.slice(i, i + 4)];
    };
    expect(px(-60, -90)[3]).toBeGreaterThan(px(-60, 54)[3]); // the better spot is more solid
    expect(px(140, 0)[3]).toBe(0); // off the parcel: clear
  });

  it("without a parcel, looks 150 m around the centre", () => {
    const s = houseSiting({ ...base, boundary: null, center: [30, 30] });
    expect(at(s, 30, 30)).toBe("candidate");
    expect(at(s, -130, -130)).toBe("outside");
    expect(s.spots.length).toBe(3);
  });

  it("honours the buildable map when given", () => {
    const buildable = new Uint8Array(n * n).fill(3); // all out (as "flood")
    for (let row = 0; row < n; row++)
      for (let col = 0; col < 40; col++) buildable[row * n + col] = 0;
    const s = houseSiting({ ...base, buildable });
    expect(at(s, 60, 0)).toBe("setback");
    expect(at(s, -90, 0)).toBe("candidate");
    expect(s.spots.every((p) => p.x < -30)).toBe(true);
  });
});

describe("homestead siting: other kinds", () => {
  const house = { x: 0, z: 0, halfW: 5.1, halfD: 4.1, rotY: 0 };
  const field = { x: 0, z: 60, halfW: 4.5, halfD: 9, rotY: 0 };
  const tank = { x: 0, z: 45, halfW: 1.2, halfD: 0.7, rotY: 0 };

  it("keeps a barn out of the house's 30 ft zone and scores the walk to it", () => {
    const s = houseSiting({ ...base, kind: "barn", house, buildings: [house] });
    // A barn is 40 × 30 ft: centred 12 m east, its west wall is 5.9 m from the house's east wall.
    expect(at(s, 18, 0)).toBe("building");
    expect(at(s, 45, 0)).toBe("candidate");
    const best = s.spots[0];
    expect(best.parts.house!.text).toContain("from the house");
    expect(best.parts.house!.score).toBe(1); // within 20 m
    expect(Object.keys(best.parts).sort()).toEqual(
      ["drive", "house", "soil", "trees", "ground"].sort(),
    );
    expect(s.unknown).toEqual(["drive", "trees", "soil"]);
  });

  it("keeps a well 100 ft from the drain field and 50 ft from the tank, uphill and out of low ground", () => {
    // Ground falls to the south (towards the field), so north is uphill of it.
    const tilt = new Float32Array(n * n);
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        tilt[row * n + col] = 100 - row * cell * 0.03 + col * 0.0001;
    const s = houseSiting({
      ...base,
      kind: "well",
      heights: tilt,
      house,
      buildings: [house],
      fields: [field],
      tanks: [tank],
    });
    expect(at(s, 30, 60)).toBe("building"); // 25 m from the field's side: under 100 ft
    expect(at(s, 0, 30)).toBe("building"); // 14 m from the tank: under 50 ft
    const best = s.spots[0];
    expect(best.z).toBeLessThan(0); // north of the house: uphill of the field
    expect(best.parts.septic!.text).toContain("above the drain field");
    expect(best.parts.low!.text).toContain("drains through the spot");
    expect(best.rotY).toBe(0);
  });

  it("sites a garden on farmland near water and the house, and a solar row facing south in the sun", () => {
    const soils = [
      {
        rings: [square(-150, -150, 0, 150)],
        rating: null,
        farmland: "All areas are prime farmland",
      },
      { rings: [square(0, -150, 150, 150)], rating: null, farmland: "Not prime farmland" },
    ];
    const g = houseSiting({
      ...base,
      kind: "garden",
      house,
      buildings: [house],
      soils,
      waters: [[-30, 0]],
      sun: { heights: flat, n, r, suns: [winter], crowns: [], boxes: [] },
    });
    const best = g.spots[0];
    expect(best.x).toBeLessThan(0); // on the prime farmland, west
    expect(best.parts.soil!.text).toBe("NRCS farmland class: all areas are prime farmland");
    expect(best.parts.water!.text).toContain("to the nearest well or tank");
    expect(best.parts.sun!.text).toContain("on the equinox");
    expect(g.unknown).toEqual(["trees"]);

    const solar = houseSiting({
      ...base,
      kind: "solar_row",
      house,
      buildings: [house],
      sun: { heights: flat, n, r, suns: [winter], crowns: [], boxes: [] },
    });
    expect(solar.spots.every((p) => p.rotY === 0)).toBe(true);
    expect(solar.spots[0].parts.house!.score).toBe(1);
  });
});

describe("homestead siting: corners and roads", () => {
  it("holds every corner out of the setback strip, exactly", () => {
    // The 120 m parcel's west line is at x = -120; a 10 m setback. A turned 10 x 8 m house
    // centred 15.5 m in has corners as close as 15.5 - 6.5 = 9 m: inside the strip.
    const s = houseSiting({ ...base, setbackM: 10 });
    for (const p of s.spots) {
      const f = { x: p.x, z: p.z, halfW: 5.1, halfD: 4.1, rotY: p.rotY };
      for (const [cx, cz] of corners(f))
        expect(Math.min(cx + 120, 120 - cx, cz + 120, 120 - cz)).toBeGreaterThanOrEqual(10 - 1e-9);
    }
  });

  it("keeps blocks off and beside mapped roads", () => {
    const road: [number, number][][] = [
      [
        [-150, 0],
        [150, 0],
      ],
    ];
    const s = houseSiting({ ...base, kind: "barn", roads: road });
    expect(at(s, 0, 0)).toBe("road");
    expect(at(s, 30, 3)).toBe("road");
    for (const p of s.spots) {
      const f = { x: p.x, z: p.z, halfW: BARN.width / 2, halfD: BARN.depth / 2, rotY: p.rotY };
      for (const [, cz] of corners(f))
        expect(Math.abs(cz)).toBeGreaterThanOrEqual(ROAD_CLEAR_M - 1e-9);
    }
  });
});
