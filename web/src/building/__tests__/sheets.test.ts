import { describe, expect, it } from "vitest";
import { roomWalls } from "../interiorElevations";
import { levelElevation, type BuildingPlan, type Furnishing } from "../plan";
import { cabinPlan, housePlan } from "../templates";
import { ASSEMBLY, FOUNDATION, wallSection } from "../wallSection";

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 3);

describe("interior elevations", () => {
  const plan = housePlan();
  const bath = plan.rooms.find((r) => r.id === "bath")!;
  // A toilet with its back to the east wall, facing west.
  const toilet: Furnishing = {
    id: "wc",
    kind: "toilet-procedural",
    room: "bath",
    x: 9.55,
    y: 3.0,
    w: 0.42,
    d: 0.7,
    rot: -Math.PI / 2,
  };
  const walls = roomWalls(plan, bath, [toilet]);
  const side = (s: string) => walls.find((w) => w.side === s)!;

  it("draws each wall face to face, floor to ceiling", () => {
    expect(walls.map((w) => w.side)).toEqual(["n", "e", "s", "w"]);
    near(side("n").length, 3.85); // 4 m less half an interior and half an exterior wall
    near(side("e").length, 1.4);
    expect(side("n").height).toBe(2.7);
  });

  it("includes a door stored on the room next door, seen from inside", () => {
    // The hall's door into the bath (y 2.6–3.362), looking west: u runs south to north.
    const [d] = side("w").openings;
    expect(d.id).toBe("h-bath");
    near(d.u0, 3.95 - 3.362);
    near(d.u1, 3.95 - 2.6);
    expect(d.head).toBeCloseTo(2.032);
  });

  it("places windows at their sill and fixtures against their wall", () => {
    const [w] = side("e").openings;
    expect(w.id).toBe("bte");
    near(w.u0, 2.9 - 2.55);
    near(w.sill, 1.5);
    near(w.head, 2.1);
    const [f] = side("e").fixtures;
    expect(f.label).toBe("WC");
    near(f.u0, 2.79 - 2.55);
    near(f.u1, 3.21 - 2.55);
    near(f.h, 0.8);
    // Not against the west wall, 3.85 m away.
    expect(side("w").fixtures).toEqual([]);
  });
});

describe("wall section", () => {
  it("builds the slab-on-grade wall to the plan's heights and the IRC minimums", () => {
    const plan = cabinPlan();
    const ws = wallSection(plan);
    near(ws.grade, -FOUNDATION.aboveGrade);
    // The footing's bottom at least 12 in under grade.
    const footing = ws.parts.filter((p) => p.kind === "concrete")[0];
    const bottom = Math.min(...footing.pts.map((p) => p[1]));
    near(ws.grade - bottom, FOUNDATION.belowGrade);
    // The plate line at the wall height, and the anchor bolt 7 in into the foundation.
    expect(ws.levels.at(-1)).toEqual({ y: 2.7, label: "Plate" });
    near(-ws.bolt.y0, FOUNDATION.boltEmbed);
    // The assembly fills the plans' 200 mm wall.
    const t =
      ASSEMBLY.siding + ASSEMBLY.rainscreen + ASSEMBLY.sheathing + ASSEMBLY.stud + ASSEMBLY.gypsum;
    expect(Math.abs(t - 0.2)).toBeLessThan(0.002);
    expect(ws.drain).toBeNull();
    // The overhang reaches past the wall by the plan's 0.5 m.
    expect(ws.bounds.x0).toBeLessThan(-0.5);
    expect(Object.keys(ws.anchors)).toEqual(
      expect.arrayContaining(["roof", "truss", "ceiling", "siding", "sill", "footing", "slab"]),
    );
  });

  it("puts a basement's floor its depth below grade, damp-proofed and drained", () => {
    const plan: BuildingPlan = { ...cabinPlan(), basement: { depth: 2.4 } };
    const ws = wallSection(plan);
    expect(ws.drain).not.toBeNull();
    expect(ws.lines.some((l) => l.kind === "damp")).toBe(true);
    const slab = ws.anchors.slab;
    expect(slab[1]).toBeLessThan(ws.grade - 2.4 + 0.001);
    expect(ws.anchors.floor0).toBeDefined();
  });

  it("stacks each storey with floor framing between", () => {
    const base = housePlan();
    const plan: BuildingPlan = { ...base, floors: [{ rooms: base.rooms, openings: [] }] };
    const ws = wallSection(plan);
    expect(ws.levels.map((l) => l.label)).toEqual(["Ground floor", "Floor 2", "Plate"]);
    near(ws.levels[1].y, levelElevation(plan, 1));
    expect(ws.anchors.floor).toBeDefined();
  });
});
