import { describe, expect, it } from "vitest";
import { addFloor, addOpening, mergeRooms, moveWall, splitRoom, updateRoom } from "../edit";
import { remodelDiff } from "../remodel";
import { cabinPlan, housePlan } from "../templates";

describe("remodel diff", () => {
  it("finds nothing changed in the same plan", () => {
    const d = remodelDiff(housePlan(), housePlan());
    expect(d.same).toBe(true);
    expect(d.wallsRemoved).toEqual([]);
    expect(d.grossDeltaM2).toBe(0);
  });

  it("measures a wall taken out when two rooms are opened up", () => {
    const before = cabinPlan();
    const after = mergeRooms(before, "bed", "bath");
    const d = remodelDiff(before, after);
    expect(d.same).toBe(false);
    // The 3 m wall between the bedroom and the bath.
    expect(d.removedM.interior).toBeCloseTo(3);
    expect(d.addedM.interior).toBe(0);
    expect(d.rooms.map((r) => r.what)).toContain("taken out");
    expect(d.takeoff.intWallM2).toBeLessThan(0);
    expect(d.grossDeltaM2).toBe(0);
  });

  it("measures a new wall and its door when a room is split, without counting re-anchored windows", () => {
    const before = cabinPlan();
    const after = splitRoom(before, "living", "v", 1.2).plan;
    const d = remodelDiff(before, after);
    expect(d.addedM.interior).toBeCloseTo(6);
    expect(d.openings.filter((o) => o.what === "added")).toHaveLength(1);
    expect(d.openings.some((o) => o.what === "moved")).toBe(false);
    expect(d.rooms.some((r) => r.what.startsWith("new"))).toBe(true);
  });

  it("reports a window the new wall had to move", () => {
    // The north window spans 1.4-3.4 m; a wall at 2 m can't run through it.
    const before = cabinPlan();
    const d = remodelDiff(before, splitRoom(before, "living", "v", 2).plan);
    expect(d.openings.some((o) => o.kind === "window" && o.what === "moved")).toBe(true);
  });

  it("counts a moved wall as part out and part in", () => {
    const before = cabinPlan();
    const after = moveWall(before, "v", 5, 0, 6, 5.5);
    const d = remodelDiff(before, after);
    // The whole 6 m wall line moves; the bedroom/bath wall that meets it loses 0.5 m.
    expect(d.removedM.interior).toBeCloseTo(6.5);
    expect(d.addedM.interior).toBeCloseTo(6);
  });

  it("lists added windows and storeys", () => {
    const before = updateRoom(splitRoom(cabinPlan(), "living", "v", 1.2).plan, "living", {
      type: "stair",
    });
    const res = addFloor(before);
    if ("error" in res) throw new Error(res.error);
    const withWindow = addOpening(res.plan, "bed", "n", 2.5, "window").plan;
    const d = remodelDiff(before, withWindow);
    expect(d.storeysAdded).toBe(1);
    expect(d.grossDeltaM2).toBeGreaterThan(40);
    expect(
      d.openings.some((o) => o.kind === "window" && o.what === "added" && o.room === "Bedroom"),
    ).toBe(true);
    // A whole new floor's walls are all new.
    expect(d.addedM.exterior).toBeGreaterThan(25);
  });
});
