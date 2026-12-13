import { describe, expect, it } from "vitest";
import {
  addOpening,
  moveWall,
  removeOpening,
  resizeFootprint,
  sideAt,
  updateOpening,
} from "../edit";
import { openingSpan, validatePlan } from "../plan";
import { cabinPlan, housePlan } from "../templates";

describe("moveWall", () => {
  it("moves the living/bedroom partition and keeps the plan valid", () => {
    const plan = cabinPlan();
    const next = moveWall(plan, "v", 5, 0, 6, 5.5);
    const living = next.rooms.find((r) => r.id === "living")!;
    const bed = next.rooms.find((r) => r.id === "bed")!;
    expect(living.w).toBe(5.5);
    expect([bed.x, bed.w]).toEqual([5.5, 2.5]);
    expect(validatePlan(next)).toEqual([]);
    expect(plan.rooms.find((r) => r.id === "living")!.w).toBe(5); // original untouched
  });

  it("keeps windows where they are in the world", () => {
    const plan = cabinPlan();
    const before = openingSpan(
      plan,
      plan.openings.find((o) => o.id === "bn")!,
    )!;
    const next = moveWall(plan, "v", 5, 0, 6, 5.3);
    const after = openingSpan(
      next,
      next.openings.find((o) => o.id === "bn")!,
    )!;
    expect(after.from).toBeCloseTo(before.from);
  });

  it("refuses to squeeze a room below 1.2 m", () => {
    const plan = cabinPlan();
    expect(moveWall(plan, "v", 5, 0, 6, 7.5)).toBe(plan);
  });
});

describe("resizeFootprint", () => {
  it("grows the rooms on the moved edge", () => {
    const next = resizeFootprint(housePlan(), "e", 11);
    expect(next.width).toBe(11);
    expect(
      next.rooms
        .filter((r) => r.x + r.w === 11)
        .map((r) => r.id)
        .sort(),
    ).toEqual(["bath", "bed1", "bed2"]);
    expect(validatePlan(next)).toEqual([]);
  });
});

describe("openings", () => {
  it("adds a window where you click and clamps it to fit", () => {
    const { plan, id } = addOpening(cabinPlan(), "bath", "s", 2.9, "window");
    const o = plan.openings.find((x) => x.id === id)!;
    expect(o.offset + o.width).toBeLessThanOrEqual(3 - 0.1 + 1e-9);
    expect(validatePlan(plan)).toEqual([]);
  });

  it("reports a window added over an existing one, rather than stacking them silently", () => {
    // The bedroom's north window spans 0.9-2.1 m; a click at 2.9 m clamps to 1.7-2.9 m.
    const { plan } = addOpening(cabinPlan(), "bed", "n", 2.9, "window");
    expect(validatePlan(plan).join()).toMatch(/window on Bedroom's north wall overlaps the window/);
  });

  it("updates and removes openings", () => {
    const plan = updateOpening(cabinPlan(), "lw", { width: 2.2 });
    expect(plan.openings.find((o) => o.id === "lw")!.width).toBe(2.2);
    expect(removeOpening(plan, "lw").openings.some((o) => o.id === "lw")).toBe(false);
  });

  it("finds the room side under a point", () => {
    const hit = sideAt(cabinPlan(), 6.5, 0.05)!;
    expect([hit.room.id, hit.side]).toEqual(["bed", "n"]);
    expect(hit.along).toBeCloseTo(1.5);
  });
});
