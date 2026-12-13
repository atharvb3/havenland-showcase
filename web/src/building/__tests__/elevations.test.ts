import { describe, expect, it } from "vitest";
import { clipFace, elevation, ROOF_T, roofPlan, section, type View } from "../elevations";
import { deriveWalls, EXTERIOR_WALL } from "../plan";
import type { P3 } from "../roof";
import { TEMPLATES } from "../templates";

const VIEWS: View[] = ["south", "north", "east", "west"];

describe("clipping a roof face at the wall's plane", () => {
  const square: P3[] = [
    [0, 0, 0],
    [2, 0, 0],
    [2, 0, 2],
    [0, 0, 2],
  ];
  it("keeps the near part and marks only the new edge as the cut", () => {
    // Looking along -z (from the south): depth = -z; the near side of depth -1 is z >= 1.
    const { pts, cut } = clipFace(square, [0, 0, -1], -1, true);
    expect(pts.map((p) => p[2]).sort()).toEqual([1, 1, 2, 2]);
    expect(cut.filter(Boolean)).toHaveLength(1);
  });
  it("keeps all of a face on one side, with no cut", () => {
    const { pts, cut } = clipFace(square, [0, 0, -1], -5, false);
    expect(pts).toHaveLength(4);
    expect(cut.some(Boolean)).toBe(false);
  });
});

describe("elevations", () => {
  const t = EXTERIOR_WALL / 2;

  it("draws every template from all four sides, the roof's eaves past the walls", () => {
    for (const [kind, make] of Object.entries(TEMPLATES)) {
      const plan = make();
      for (const v of VIEWS) {
        const e = elevation(plan, v);
        const len = v === "south" || v === "north" ? plan.width : plan.depth;
        const pts = e.shapes.flatMap((s) => s.pts.flat());
        expect(pts.every(Number.isFinite), `${kind} ${v}`).toBe(true);
        // The eaves reach the overhang past the outside face, and the top is the ridge.
        expect(e.uMax - e.uMin).toBeGreaterThanOrEqual(len + 2 * t - 1e-9);
        expect(e.top).toBeCloseTo(e.ridge, 6);
        expect(e.ridge).toBeGreaterThanOrEqual(plan.wall_height - 1e-9);
      }
    }
  });

  it("shows each outside wall's openings at their sill and head, nowhere else", () => {
    const plan = TEMPLATES.house();
    const walls = deriveWalls(plan);
    for (const [v, id] of [["south", "ext-s"], ["north", "ext-n"], ["east", "ext-e"], ["west", "ext-w"]] as const) {
      const e = elevation(plan, v);
      const shown = e.shapes.filter((s) => s.kind !== "roof" && s.kind !== "wall");
      const wall = walls.find((w) => w.id === id)!;
      expect(shown).toHaveLength(wall.openings.length);
      for (const s of shown) {
        const ys = s.pts.map((p) => p[1]);
        expect(wall.openings.some((o) => Math.abs(Math.min(...ys) - o.sill) < 1e-9 && Math.abs(Math.max(...ys) - o.head) < 1e-9)).toBe(true);
      }
    }
  }); // prettier-ignore

  it("puts the eaves in front of the wall and the rest of the roof behind it", () => {
    const e = elevation(TEMPLATES.house(), "south");
    const order = e.shapes.map((s) => s.kind);
    const wallAt = order.indexOf("wall");
    expect(order.slice(0, wallAt).every((k) => k === "roof")).toBe(true);
    expect(order.slice(wallAt + 1).includes("roof")).toBe(true);
    // The eave strip in front reaches down to the eave, below the top of the wall.
    const front = e.shapes.slice(wallAt + 1).filter((s) => s.kind === "roof");
    const low = Math.min(...front.flatMap((s) => s.pts.map((p) => p[1])));
    expect(low).toBeLessThan(e.wallHeight);
  });

  it("carries a gable end's wall up to the ridge", () => {
    const plan = { ...TEMPLATES.cabin(), roof: { type: "gable" as const, pitch_deg: 30, ridge: "x" as const, overhang: 0.4 } };
    const end = elevation(plan, "east").shapes.find((s) => s.kind === "wall")!;
    const tan = Math.tan(Math.PI / 6);
    expect(Math.max(...end.pts.map((p) => p[1]))).toBeCloseTo(plan.wall_height + (plan.depth / 2 + t) * tan, 6);
    // The long side's wall stops at the plate.
    const side = elevation(plan, "south").shapes.find((s) => s.kind === "wall")!;
    expect(Math.max(...side.pts.map((p) => p[1]))).toBeCloseTo(plan.wall_height, 9);
  }); // prettier-ignore

  it("mirrors left and right as seen from the opposite side", () => {
    const plan = TEMPLATES.house();
    const s = elevation(plan, "south");
    const n = elevation(plan, "north");
    expect(s.uMin).toBeCloseTo(-n.uMax, 9);
  });
});

describe("roof plan", () => {
  it("covers the walls with the eaves all round", () => {
    const plan = TEMPLATES.house();
    const r = roofPlan(plan);
    const xs = r.faces.flat().map((p) => p[0]);
    const wx = Math.max(...r.walls.map((p) => p[0]));
    expect(Math.max(...xs)).toBeCloseTo(
      wx - EXTERIOR_WALL / 2 + plan.roof.overhang + EXTERIOR_WALL / 2,
      6,
    );
  });
});

describe("building section", () => {
  const t = EXTERIOR_WALL / 2;

  it("cuts across the ridge through the middle, with both outside walls and the slab", () => {
    const plan = TEMPLATES.house(); // hip, ridge along x: cut at x = 5, looking west
    const s = section(plan);
    expect(s.cut).toEqual({ axis: "x", at: plan.width / 2 });
    expect(s.looking).toBe("west");
    const walls = s.shapes.filter((x) => x.kind === "wall");
    const us = walls.flatMap((w) => w.pts.map((p) => p[0]));
    // The outside walls' outside faces are the section's ends at floor level.
    expect(Math.min(...us)).toBeCloseTo(-t, 9);
    expect(Math.max(...us)).toBeCloseTo(plan.depth + t, 9);
    expect(s.shapes.some((x) => x.kind === "slab")).toBe(true);
    // The rooms it passes through span the inside, in order, without overlapping.
    for (let i = 1; i < s.rooms.length; i++) {
      expect(s.rooms[i].u0).toBeGreaterThanOrEqual(s.rooms[i - 1].u1 - 1e-9);
    }
  });

  it("draws the roof as a band on the roof line, up to the ridge", () => {
    const plan = { ...TEMPLATES.cabin(), roof: { type: "gable" as const, pitch_deg: 30, ridge: "x" as const, overhang: 0.4 } };
    const s = section(plan);
    const roof = s.shapes.filter((x) => x.kind === "roof");
    expect(roof).toHaveLength(2);
    const ridge = plan.wall_height + (plan.depth / 2 + t) * Math.tan(Math.PI / 6);
    expect(s.top).toBeCloseTo(ridge + ROOF_T, 6);
    // The eaves reach past the walls by the overhang.
    expect(s.uMax).toBeCloseTo(plan.depth + t + 0.4, 6);
  }); // prettier-ignore

  it("leaves a gap where the cut passes through an opening", () => {
    // Ridge along y: the cut is at y = depth / 2. Put a window on the west wall across it.
    const base = TEMPLATES.cabin();
    const room = base.rooms.find(
      (r) => r.x === 0 && r.y < base.depth / 2 && base.depth / 2 < r.y + r.d,
    )!;
    const win = {
      id: "cutwin",
      type: "window" as const,
      room: room.id,
      side: "w" as const,
      offset: base.depth / 2 - room.y - 0.6,
      width: 1.2,
      height: 1.3,
      sill: 0.9,
    };
    const plan = {
      ...base,
      roof: { ...base.roof, ridge: "y" as const },
      openings: [...base.openings.filter((o) => o.side !== "w" || o.room !== room.id), win],
    };
    const s = section(plan);
    expect(s.cut).toEqual({ axis: "y", at: base.depth / 2 });
    // The west wall (u near 0) shows below the sill and above the head, not between.
    const west = s.shapes.filter(
      (x) => x.kind === "wall" && Math.max(...x.pts.map((p) => p[0])) <= EXTERIOR_WALL / 2 + 1e-9,
    );
    const spans = west
      .map((w) => [Math.min(...w.pts.map((p) => p[1])), Math.max(...w.pts.map((p) => p[1]))])
      .sort((a, b) => a[0] - b[0]);
    expect(spans).toEqual([
      [0, 0.9],
      [0.9 + 1.3, plan.wall_height],
    ]);
  });
});
