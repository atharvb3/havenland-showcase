import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

// Textures need a DOM; plain materials are enough to check the model's structure.
vi.mock("../materials", async () => {
  const T = await import("three");
  return {
    material: () => new T.MeshStandardMaterial(),
    paint: () => new T.MeshStandardMaterial(),
    loadManifest: async () => null,
  };
});
vi.mock("../interior", async () => {
  const T = await import("three");
  return {
    interiorFinish: () => ({
      finish: new T.Group(),
      ceilingExtras: new T.Group(),
      lights: new T.Group(),
    }),
  };
});
import {
  addFloor,
  mergeCandidates,
  mergeRooms,
  removeTopFloor,
  resizeFootprint,
  splitRoom,
  updateRoom,
  withLevel,
} from "../edit";
import {
  allRooms,
  eaveHeight,
  grossFloorArea,
  levelPlan,
  openingSpan,
  outsideSize,
  planWarnings,
  stairFlight,
  storeyHeight,
  storeys,
  validatePlan,
  type BuildingPlan,
} from "../plan";
import { cabinPlan } from "../templates";
import { takeoff } from "../takeoff";
import { schedules } from "../schedules";
import { buildBuilding } from "../mesh";
import { planToIfc } from "../ifc";
import { elevation, section } from "../elevations";

/** The cabin with a 1.2 m strip split off the west of its living room, made the stair. */
function withStair(): BuildingPlan {
  const { plan } = splitRoom(cabinPlan(), "living", "v", 1.2);
  return updateRoom(plan, "living", { type: "stair", name: "Stair" });
}

function twoStorey(): BuildingPlan {
  const res = addFloor(withStair());
  if ("error" in res) throw new Error(res.error);
  return res.plan;
}

describe("splitting and merging rooms", () => {
  it("splits a room with a door in the new wall, keeping openings where they are", () => {
    const plan = cabinPlan();
    const before = openingSpan(
      plan,
      plan.openings.find((o) => o.id === "ln")!,
    )!;
    const { plan: next, id } = splitRoom(plan, "living", "v", 1.2);
    expect(id).not.toBe("");
    expect(next.rooms).toHaveLength(4);
    expect(validatePlan(next)).toEqual([]);
    const ln = next.openings.find((o) => o.id === "ln")!;
    expect(ln.room).toBe(id); // its middle is east of the cut
    const after = openingSpan(next, ln)!;
    for (const k of ["at", "from", "to"] as const) expect(after[k]).toBeCloseTo(before[k]);
    // The west half keeps the west window; the new wall has a door.
    expect(next.openings.find((o) => o.id === "lw")!.room).toBe("living");
    expect(next.openings.filter((o) => o.room === "living" && o.side === "e")).toHaveLength(1);
  });

  it("won't split a room into halves under 1.2 m", () => {
    const plan = cabinPlan();
    expect(splitRoom(plan, "bath", "h").id).not.toBe(""); // 2.4 m deep: 1.2 each just fits
    expect(splitRoom(plan, "bath", "h", 3.6 + 1.0).plan).toBe(plan); // 1.0 + 1.4
  });

  it("merges two rooms that share a whole side, back to the room it was", () => {
    const plan = cabinPlan();
    const { plan: split, id } = splitRoom(plan, "living", "v", 1.2);
    expect(mergeCandidates(split, "living").map((r) => r.id)).toEqual([id]);
    const merged = mergeRooms(split, "living", id);
    expect(merged.rooms).toHaveLength(3);
    expect(merged.rooms.find((r) => r.id === "living")).toMatchObject({ x: 0, w: 5, d: 6 });
    expect(merged.openings.find((o) => o.id === "ln")!.offset).toBeCloseTo(1.4);
    expect(merged.openings).toHaveLength(plan.openings.length); // the split's door went
    expect(validatePlan(merged)).toEqual([]);
  });

  it("only merges rooms that make a rectangle", () => {
    const plan = cabinPlan();
    // The living room (6 m deep) and the bedroom (3.6 m) don't share a whole side.
    expect(mergeRooms(plan, "living", "bed")).toBe(plan);
    expect(mergeCandidates(plan, "bed").map((r) => r.id)).toEqual(["bath"]);
  });
});

describe("storeys", () => {
  it("needs a stair before adding a floor", () => {
    const res = addFloor(cabinPlan());
    expect("error" in res && res.error).toMatch(/stair/);
  });

  it("adds a floor over the one below: stair over stair, baths over baths", () => {
    const plan = twoStorey();
    expect(storeys(plan)).toBe(2);
    expect(validatePlan(plan)).toEqual([]);
    const up = levelPlan(plan, 1);
    expect(up.rooms.map((r) => r.type).sort()).toEqual(["bath", "bedroom", "bedroom", "stair"]);
    // The glass door below became a window; no outside doors up here.
    expect(up.openings.some((o) => o.type !== "window" && o.id.endsWith("front"))).toBe(false);
    expect(up.openings.find((o) => o.id.endsWith("front"))!.type).toBe("window");
    expect(allRooms(plan).filter((r) => r.type === "bedroom")).toHaveLength(3);
    const out = outsideSize(plan);
    expect(grossFloorArea(plan)).toBeCloseTo(2 * out.w * out.d);
    expect(eaveHeight(plan)).toBeCloseTo(2 * 2.7 + 0.3);
    // A 1.05 m × 5.8 m clear stair room fits a straight flight for a 3 m rise.
    expect(stairFlight(plan)).toMatchObject({ risers: 16 });
    expect(planWarnings(plan).some((w) => /straight stair/.test(w))).toBe(false);
  });

  it("checks each upper floor is reached from a stair over the one below", () => {
    const plan = twoStorey();
    const up = levelPlan(plan, 1);
    const stair = up.rooms.find((r) => r.type === "stair")!;
    const bed = up.rooms.find((r) => r.type === "bedroom")!;
    const swapped = withLevel(
      plan,
      1,
      updateRoom(updateRoom(up, stair.id, { type: "bedroom" }), bed.id, { type: "stair" }),
    );
    expect(validatePlan(swapped)).toContain("Floor 2's stair room isn't over the stair below");
    const noStair = withLevel(plan, 1, updateRoom(up, stair.id, { type: "bedroom" }));
    expect(validatePlan(noStair)).toContain("Floor 2 needs a stair room where the stair arrives");
  });

  it("warns about a stair room too short for the flight", () => {
    const { plan: split } = splitRoom(cabinPlan(), "bath", "v", 6.5);
    const stair = updateRoom(split, "bath", { type: "stair" });
    const res = addFloor(stair);
    if ("error" in res) throw new Error(res.error);
    expect(planWarnings(res.plan).some((w) => /straight stair/.test(w))).toBe(true);
  });

  it("resizes every floor when the footprint changes on one", () => {
    const plan = twoStorey();
    const up = resizeFootprint(levelPlan(plan, 1), "e", 9);
    const next = withLevel(plan, 1, up);
    expect(next.width).toBe(9);
    expect(Math.max(...next.rooms.map((r) => r.x + r.w))).toBeCloseTo(9);
    expect(validatePlan(next)).toEqual([]);
  });

  it("takes the top floor off", () => {
    const plan = removeTopFloor(twoStorey());
    expect(storeys(plan)).toBe(1);
    expect(plan.floors).toBeUndefined();
  });

  it("measures every floor in the takeoff, the roof and slab once", () => {
    const one = takeoff(withStair());
    const two = takeoff(twoStorey());
    expect(two.floorM2).toBeCloseTo(2 * one.floorM2);
    expect(two.roofM2).toBeCloseTo(one.roofM2);
    expect(two.slabM3).toBeCloseTo(one.slabM3);
    const band = one.perimeterM * 0.3;
    expect(two.extWallGrossM2).toBeCloseTo(2 * one.extWallGrossM2 - one.gableM2 + band);
    expect(two.costUsd!).toBeCloseTo(2 * one.costUsd!);
  });

  it("numbers doors and windows through the building, floor by floor", () => {
    const s = schedules(twoStorey());
    const marks = s.windows.map((w) => w.mark);
    expect(new Set(marks).size).toBe(marks.length);
    expect(s.windows[0].storey).toBe("Ground floor");
    expect(s.windows[s.windows.length - 1].storey).toBe("Floor 2");
    expect(s.rooms.filter((r) => r.storey === "Floor 2")).toHaveLength(4);
  });

  it("stacks the 3D model: one roof on top, a stair below", () => {
    const plan = twoStorey();
    const g = buildBuilding(plan);
    const up = g.getObjectByName("level-1")!;
    expect(up.position.y).toBeCloseTo(storeyHeight(plan));
    expect(up.userData.upper).toBe(true);
    const roofs: THREE.Object3D[] = [];
    g.traverse((o) => o.name === "roof" && roofs.push(o));
    expect(roofs).toHaveLength(1);
    expect(g.getObjectByName("level-0")!.getObjectByName("stairs")).toBeTruthy();
    expect(g.getObjectByName("level-0")!.getObjectByName("plinth")).toBeTruthy();
    expect(up.getObjectByName("band")).toBeTruthy();
  });

  it("exports a storey per floor to IFC, and draws upper windows on the elevations", () => {
    const plan = twoStorey();
    const ifc = planToIfc(plan);
    expect(ifc.match(/IFCBUILDINGSTOREY\(/g)).toHaveLength(2);
    expect(ifc).toContain("'Floor 2'");
    const south = elevation(plan, "south");
    const above = south.shapes.filter((s) => s.kind === "window" && s.pts[0][1] > plan.wall_height);
    expect(above.length).toBeGreaterThan(0);
    expect(south.wallHeight).toBeCloseTo(eaveHeight(plan));
    const sec = section(plan);
    expect(sec.levels.map((l) => l.name)).toEqual(["Ground floor", "Floor 2"]);
    expect(sec.rooms.some((r) => r.y > 0)).toBe(true);
  });
});
