import { describe, expect, it } from "vitest";
import {
  applyEdit,
  clearsTrees,
  editedHeightAt,
  plantPoints,
  editVolumes,
  newEdit,
  outline,
  rimLow,
  signedDistance,
  type DigEdit,
  type LandShape,
  type LevelEdit,
  type PlantEdit,
} from "../edits";

const flat = () => 0;
/** Ground rising 1 m per 10 m to the east. */
const slope = (x: number) => x / 10;

const rect = (w: number, d: number, extra: Partial<LandShape> = {}): LandShape => ({
  kind: "rect",
  x: 0,
  z: 0,
  w,
  d,
  rot: 0,
  ...extra,
});

describe("shapes", () => {
  it("measures the distance to a rectangle's and a circle's edge", () => {
    const r = rect(10, 6);
    expect(signedDistance(r, 0, 0)).toBeCloseTo(-3);
    expect(signedDistance(r, 8, 0)).toBeCloseTo(3);
    expect(signedDistance(r, 8, 7)).toBeCloseTo(5); // past the corner: 3-4-5
    const c: LandShape = { kind: "ellipse", x: 0, z: 0, w: 10, d: 10, rot: 0 };
    expect(signedDistance(c, 8, 0)).toBeCloseTo(3);
    expect(signedDistance(c, 0, -2)).toBeCloseTo(-3);
  });

  it("turns with its rotation, like a block", () => {
    // A 20 x 2 strip turned a quarter: it now runs north-south.
    const r = rect(20, 2, { rot: Math.PI / 2 });
    expect(signedDistance(r, 0, 9)).toBeLessThan(0);
    expect(signedDistance(r, 9, 0)).toBeGreaterThan(0);
    for (const [x, z] of outline(r)) expect(Math.abs(signedDistance(r, x, z))).toBeLessThan(1e-9);
  });
});

describe("a level pad", () => {
  const pad: LevelEdit = { id: "p", type: "level", shape: rect(10, 10), y: 0, batter: 2 };

  it("is flat inside and meets the slope with 2:1 cut and fill", () => {
    const h = editedHeightAt(slope, [pad]);
    expect(h(4, 0)).toBe(0);
    expect(h(-4, 0)).toBe(0);
    // 3 m east of the pad's edge the ground is at 0.8 m; a 2:1 cut has risen 1.5 m by then,
    // so it has met the ground already.
    expect(h(8, 0)).toBeCloseTo(0.8);
    // 1 m out: the cut slope is at 0.5 m, under the ground's 0.6 m.
    expect(h(6, 0)).toBeCloseTo(0.5);
    expect(h(-6, 0)).toBeCloseTo(-0.5); // the fill slope on the low side
  });

  it("balances cut and fill when set at the ground's mean", () => {
    const e = newEdit("level", rect(10, 10), slope)!;
    expect(e.type === "level" && e.y).toBeCloseTo(0, 5);
    const v = editVolumes(e, slope)!;
    // A wedge 5 m x 10 m rising to 0.5 m on each side: 12.5 m³ inside, plus the slopes.
    expect(v.cutM3).toBeGreaterThan(12);
    expect(v.cutM3).toBeCloseTo(v.fillM3, 0);
    expect(v.maxCutM).toBeCloseTo(0.5, 1);
  });

  it("is off the land when the ground is unknown", () => {
    expect(newEdit("level", rect(10, 10), () => null)).toBeNull();
  });
});

describe("a pond", () => {
  it("digs to a flat bottom with 3:1 banks and holds water below its rim", () => {
    const shape: LandShape = { kind: "ellipse", x: 0, z: 0, w: 20, d: 20, rot: 0 };
    const pond = newEdit("pond", shape, flat, { depth: 2 }) as DigEdit;
    expect(pond.bottom_y).toBe(-2);
    expect(pond.side).toBe(3);
    expect(pond.water_y).toBeCloseTo(-0.3);
    expect(applyEdit(pond, 0, 0, 0)).toBe(-2);
    expect(applyEdit(pond, 0, 9, 0)).toBeCloseTo(-1 / 3); // 1 m in from the edge
    expect(applyEdit(pond, 0, 11, 0)).toBe(0); // outside
    const v = editVolumes(pond, flat)!;
    // A 10 m-radius basin with 6 m of bank: between the 4 m-radius floor cylinder and the
    // full cylinder (π·10²·2 ≈ 628 m³).
    expect(v.cutM3).toBeGreaterThan(Math.PI * 16 * 2);
    expect(v.cutM3).toBeLessThan(Math.PI * 100 * 2);
    expect(v.fillM3).toBe(0);
    expect(v.waterM3).toBeGreaterThan(0);
    expect(v.waterM3).toBeLessThan(v.cutM3);
  });

  it("keeps the water under the lowest point of a sloping rim", () => {
    const shape: LandShape = { kind: "ellipse", x: 0, z: 0, w: 20, d: 20, rot: 0 };
    expect(rimLow(slope, shape)).toBeCloseTo(-1);
    const pond = newEdit("pond", shape, slope, { depth: 3, water: 2.8 }) as DigEdit;
    expect(pond.water_y).toBeCloseTo(-1.15);
  });

  it("digs a steep-sided hole without water", () => {
    const hole = newEdit("hole", rect(8, 6), flat, { depth: 2.5 }) as DigEdit;
    expect(hole.water_y).toBeNull();
    expect(hole.side).toBe(0.5);
    expect(applyEdit(hole, 0, 3.5, 0)).toBeCloseTo(-1); // half a metre in, a metre down
  });
});

describe("a berm and a clearing", () => {
  it("raises the ground with side slopes and a flat top", () => {
    const berm = newEdit("raise", rect(30, 6), slope, { height: 1.2 })!;
    expect(applyEdit(berm, 0.5, 5, 0)).toBeCloseTo(1.7);
    expect(applyEdit(berm, 0.5, 5, 2.5)).toBeCloseTo(0.75); // half a metre in from the edge
    expect(editVolumes(berm, slope)!.cutM3).toBe(0);
  });

  it("leaves the ground alone when only clearing trees", () => {
    const clear = newEdit("clear", rect(30, 30), slope)!;
    expect(editedHeightAt(slope, [clear])).toBe(slope);
  });

  it("applies edits in order: a pad, then a hole dug into it", () => {
    const pad = newEdit("level", rect(20, 20), slope)!;
    const hole = newEdit("hole", rect(6, 6), editedHeightAt(slope, [pad]), { depth: 2 })!;
    const h = editedHeightAt(slope, [pad, hole]);
    expect(h(0, 0)).toBeCloseTo(-2);
    expect(h(8, 0)).toBeCloseTo(0);
  });
});

describe("planting", () => {
  it("plants one row down a narrow shape and offset rows across a wide one", () => {
    const row = newEdit("plant", rect(40, 4), flat) as PlantEdit;
    expect(row.kind).toBe("fruit");
    const one = plantPoints({ ...row, spacing: 8 });
    expect(one.map((p) => p[0])).toEqual([-16, -8, 0, 8, 16]);
    expect(one.every((p) => p[1] === 0 && p[2] === 4 && p[3] === 2)).toBe(true);
    // Turned a quarter, the row runs north-south.
    const turned = plantPoints({ ...row, spacing: 8, shape: rect(40, 4, { rot: Math.PI / 2 }) });
    expect(turned.every((p) => Math.abs(p[0]) < 1e-9)).toBe(true);

    const orchard = plantPoints({ ...row, shape: rect(30, 20), spacing: 6 });
    expect(orchard.length).toBeGreaterThan(12);
    for (const [x, z] of orchard)
      expect(signedDistance(rect(30, 20), x, z)).toBeLessThanOrEqual(-1);
    // Neighbours no closer than the spacing (offset rows: 0.866 x spacing apart, shifted half).
    let nearest = Infinity;
    for (let i = 0; i < orchard.length; i++)
      for (let j = i + 1; j < orchard.length; j++)
        nearest = Math.min(
          nearest,
          Math.hypot(orchard[i][0] - orchard[j][0], orchard[i][1] - orchard[j][1]),
        );
    expect(nearest).toBeGreaterThan(5.9);
  });

  it("scales the crown with the chosen height and never moves the ground", () => {
    const e = {
      ...(newEdit("plant", rect(40, 4), slope) as PlantEdit),
      kind: "shade" as const,
      height: 15,
    };
    expect(plantPoints(e)[0][3]).toBeCloseTo(6);
    expect(editedHeightAt(slope, [e])).toBe(slope);
    expect(clearsTrees(e, slope)).toBeNull();
  });
});
