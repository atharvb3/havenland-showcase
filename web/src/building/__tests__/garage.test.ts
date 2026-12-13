import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { addOpening } from "../edit";
import { planToDxf } from "../dxf";
import { elevation } from "../elevations";
import { planToIfc } from "../ifc";
import { STOCK_DOORS, validatePlan, type BuildingPlan } from "../plan";
import { schedules } from "../schedules";
import { DEFAULT_ASSUMPTIONS, envelope } from "../systems";
import { garagePlan, TEMPLATES } from "../templates";

const block = (id: string, plan: BuildingPlan): Block => ({
  id,
  type: id === "g" ? "garage" : "cabin",
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  plan,
});

describe("garages and garage doors", () => {
  it("has a valid two-car template with a 16-foot overhead door", () => {
    const plan = garagePlan();
    expect(validatePlan(plan)).toEqual([]);
    const gd = plan.openings.find((o) => o.type === "garage_door")!;
    expect(gd.width).toBe(STOCK_DOORS.garage_door[2]);
    expect(gd.height).toBe(STOCK_DOORS.garageHeight);
    expect(TEMPLATES.garage).toBe(garagePlan);
  });

  it("schedules, draws and exports the overhead door", () => {
    const plan = garagePlan();
    const door = schedules(plan).doors.find((d) => d.operation === "overhead")!;
    expect(door.hand).toBeNull();
    expect(door.exterior).toBe(true);
    expect(planToIfc(plan)).toContain(".USERDEFINED.,'OVERHEAD')");
    expect(planToDxf(plan)).toContain("A-GLAZ"); // the door's panel, between the jambs
    // The south elevation shows its three section lines.
    const south = elevation(plan, "south");
    const gd = south.shapes.find((s) => s.kind === "garage_door")!;
    expect(gd.edges.length).toBe(4 + 3);
  });

  it("only goes in an outside wall, at the floor, on the ground floor", () => {
    const plan = garagePlan();
    const raised = {
      ...plan,
      openings: plan.openings.map((o) => (o.type === "garage_door" ? { ...o, sill: 0.3 } : o)),
    };
    expect(validatePlan(raised).join(" ")).toMatch(/must start at the floor/);
    const added = addOpening(plan, "bay", "n", 3.6, "garage_door");
    expect(added.plan.openings.at(-1)!.width).toBe(STOCK_DOORS.garage_door[2]);
    expect(validatePlan(added.plan)).toEqual([]);
  });

  it("isn't counted as heated", () => {
    const cabin = TEMPLATES.cabin();
    const one = envelope([block("c", cabin)], DEFAULT_ASSUMPTIONS);
    const both = envelope([block("c", cabin), block("g", garagePlan())], DEFAULT_ASSUMPTIONS);
    expect(both.ua).toBeCloseTo(one.ua);
  });
});
