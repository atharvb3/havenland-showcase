import { describe, expect, it } from "vitest";
import { siteEarthworks } from "../balance";
import {
  applyEdit,
  editVolumes,
  newEdit,
  type HeightAt,
  type LevelEdit,
  type SwaleEdit,
} from "../edits";
import { padWalls, siltFenceM, swaleReport } from "../landwork";

const flat: HeightAt = () => 0;
/** Ground falling 10 % to the east. */
const east: HeightAt = (x) => -0.1 * x;

const swale = (pts: [number, number][], depth = 0.4, side = 3): SwaleEdit => ({
  id: "s",
  type: "swale",
  shape: {
    kind: "path",
    x: pts[0][0],
    z: pts[0][1],
    w: 1,
    d: 1,
    rot: 0,
    points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]]),
  },
  depth,
  side,
});

describe("swales and ditches", () => {
  it("digs a channel with a flat bottom and gentle sides", () => {
    const s = swale([
      [0, 0],
      [20, 0],
    ]);
    expect(applyEdit(s, 0, 10, 0)).toBeCloseTo(-0.4); // on the centreline
    expect(applyEdit(s, 0, 10, 0.5 + 0.6)).toBeCloseTo(-0.2); // halfway up the 3:1 side
    expect(applyEdit(s, 0, 10, 3)).toBe(0); // past the side
    const v = editVolumes(s, flat)!;
    // A 1 m bottom and two 1.2 m sides at 0.4 m deep: 0.4 + 0.48 = 0.88 m² across, 20 m long.
    expect(v.cutM3).toBeGreaterThan(14);
    expect(v.cutM3).toBeLessThan(21);
    expect(v.fillM3).toBe(0);
  });

  it("follows the fall, and finds where water would sit", () => {
    const down = swaleReport(
      swale([
        [0, 0],
        [30, 0],
      ]),
      east,
    )!;
    expect(down.fallM).toBeCloseTo(3);
    expect(down.gradePct).toBeCloseTo(10);
    expect(down.pondsAt).toEqual([]);
    // A bump halfway: the ground rises 0.5 m at x = 15, then falls again.
    const bump: HeightAt = (x) => -0.05 * x + Math.max(0, 0.5 - Math.abs(x - 15) * 0.2);
    const r = swaleReport(
      swale([
        [0, 0],
        [30, 0],
      ]),
      bump,
    )!;
    expect(r.pondsAt.length).toBe(1);
    expect(r.pondsAt[0]).toBeGreaterThan(10);
    expect(r.pondsAt[0]).toBeLessThan(15);
  });
});

describe("retaining walls on a pad", () => {
  const pad = (walls: LevelEdit["walls"]): LevelEdit => ({
    id: "p",
    type: "level",
    shape: { kind: "rect", x: 0, z: 0, w: 10, d: 10, rot: 0 },
    y: 0,
    batter: 2,
    walls,
  });

  it("holds the walled side near vertical and keeps the slope elsewhere", () => {
    // 1 m past the east side, where the ground is 0.6 m below the pad.
    const withWall = pad(["e"]);
    const slope = pad([]);
    expect(applyEdit(slope, -0.6, 6, 0)).toBeCloseTo(-0.5); // still on the 2:1 fill slope
    expect(applyEdit(withWall, -0.6, 6, 0)).toBeCloseTo(-0.6); // the wall: the ground as it was
    expect(applyEdit(withWall, -0.6, 6, 3)).toBeCloseTo(-0.6);
    // The west side has no wall: its cut slope runs 2:1 as before.
    expect(applyEdit(withWall, 0.6, -6, 0)).toBeCloseTo(0.5);
    // The fill a wall saves: less earth than the sloped pad.
    expect(editVolumes(withWall, east)!.fillM3).toBeLessThan(editVolumes(slope, east)!.fillM3);
  });

  it("measures each wall's length, height and face", () => {
    const [w] = padWalls(pad(["e"]), east);
    expect(w.side).toBe("e");
    expect(w.lengthM).toBe(10);
    // The ground 0.3 m past x = 5 is 0.53 m below the pad all along that side.
    expect(w.maxHeightM).toBeCloseTo(0.53, 2);
    expect(w.faceM2).toBeCloseTo(5.3, 1);
    expect(padWalls({ ...pad(["e"]), shape: { ...pad([]).shape, kind: "ellipse" } }, east)).toEqual(
      [],
    );
  });
});

describe("pools, cover and silt fence", () => {
  it("digs a filled pool with straight sides", () => {
    const pool = newEdit("pool", { kind: "rect", x: 0, z: 0, w: 10, d: 5, rot: 0 }, flat)!;
    expect(pool.type).toBe("dig");
    if (pool.type !== "dig") return;
    expect(pool.name).toBe("Pool");
    expect(pool.bottom_y).toBeCloseTo(-1.6);
    expect(pool.water_y).toBeCloseTo(-0.15);
    expect(pool.side).toBe(0.25);
    // About 10 × 5 × 1.45 m of water.
    expect(editVolumes(pool, flat)!.waterM3).toBeGreaterThan(60);
  });

  it("fences only the downhill edges, and tallies what covers the ground", () => {
    const pad = newEdit("level", { kind: "rect", x: 0, z: 0, w: 10, d: 10, rot: 0 }, east)!;
    // The ground falls east: the east edge (and the corners' share) needs fence, not the west.
    const fence = siltFenceM(pad, east);
    expect(fence).toBeGreaterThan(8);
    expect(fence).toBeLessThan(25);
    expect(siltFenceM(pad, flat)).toBe(0);
    const s = swale([
      [0, 30],
      [20, 30],
    ]);
    const w = siteEarthworks(east, [{ ...pad, cover: "seed" }, s]);
    expect(w.seededM2).toBeCloseTo(w.items[0].areaM2);
    expect(w.bareM2).toBeCloseTo(w.items[1].areaM2);
    expect(w.mulchedM2).toBe(0);
    expect(w.siltFenceM).toBeCloseTo(w.items[0].siltFenceM + w.items[1].siltFenceM);
  });
});

describe("thinning", () => {
  it("keeps the tallest trees and takes out crowns too close to them", async () => {
    const { thinTrees } = await import("../thinning");
    // A row 4 m apart, crowns 1 m across each side: 2 m between crowns.
    const trees: [number, number, number, number][] = [
      [0, 0, 10, 1],
      [4, 0, 8, 1],
      [8, 0, 12, 1],
      [12, 0, 6, 1],
      [100, 0, 9, 1], // outside the area
    ];
    const area = { kind: "rect" as const, x: 6, z: 0, w: 20, d: 10, rot: 0 };
    // 3 m between crowns: the tallest (x = 8) stays, its neighbours go, x = 0 stays (6 m clear).
    expect([...thinTrees(trees, area, 3)].sort()).toEqual([1, 3]);
    // 1 m: they're all far enough apart already.
    expect(thinTrees(trees, area, 1).size).toBe(0);
  });
});

describe("winter sun on a drive", () => {
  const drive = (pts: [number, number][]) => ({
    id: "d",
    type: "drive" as const,
    shape: {
      kind: "path" as const,
      x: pts[0][0],
      z: pts[0][1],
      w: 3.6,
      d: 3.6,
      rot: 0,
      points: pts.map(([x, z]) => [x - pts[0][0], z - pts[0][1]] as [number, number]),
    },
    max_grade: 0.15,
    batter: 2,
    surface: "gravel" as const,
    depth: 0.15,
  });

  it("is sunny on open ground and shady at the foot of a ridge to the south", async () => {
    const { driveWinterSun } = await import("../winterSun");
    const open = driveWinterSun(
      drive([
        [0, 0],
        [40, 0],
      ]),
      () => 0,
      40,
    )!;
    expect(open.stations.every((p) => p.hours > 8)).toBe(true);
    expect(open.shady).toEqual([]);
    // A 60 m ridge all along the south, 40 m off: the low winter sun never clears it.
    const ridge: HeightAt = (_x, z) => (z > 40 && z < 120 ? 60 : 0);
    const r = driveWinterSun(
      drive([
        [0, 0],
        [60, 0],
      ]),
      ridge,
      40,
    )!;
    expect(r.shady).toHaveLength(1);
    expect(r.shady[0].fromM).toBe(0);
    expect(r.shady[0].toM).toBeCloseTo(60);
    expect(r.shady[0].hours).toBeLessThan(1);
  });
});

describe("decks", () => {
  it("measures height, stairs, guards and framing", async () => {
    const { deckReport, DECK } = await import("../deck");
    const deck = {
      id: "k",
      type: "deck" as const,
      y: 0.5,
      shape: { kind: "rect" as const, x: 0, z: 0, w: 4.88, d: 3.66, rot: 0 },
    };
    // Ground falling 10 % to the east: about 0.26 m up at the west edge, 0.74 m at the east.
    const r = deckReport(deck, east)!;
    expect(r.areaM2).toBeCloseTo(4.88 * 3.66);
    expect(r.minHeightM).toBeCloseTo(0.5 - 0.1 * 2.44 + 0.03, 1);
    expect(r.maxHeightM).toBeGreaterThan(0.7);
    // The lowest edge is about 26 cm up: two 7¾″ risers.
    expect(r.risers).toBe(2);
    expect(r.stairRunM).toBeCloseTo(DECK.tread);
    // A guard only over 30″ (0.76 m): the east edge, at 0.74 m, just misses it.
    expect(r.guardM).toBe(0);
    const high = deckReport({ ...deck, y: 2 }, east)!;
    expect(high.guardM).toBeCloseTo(2 * (4.88 + 3.66), 0);
    expect(r.joists).toBe(Math.ceil(4.88 / DECK.joistOc) + 1);
    expect(r.posts).toBe(2 * (Math.ceil(4.88 / DECK.postOc) + 1));
    // At grade: no stairs.
    expect(deckReport({ ...deck, y: 0.1 }, flat)!.risers).toBe(0);
  });
});
