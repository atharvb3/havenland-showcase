import { describe, expect, it } from "vitest";
import { autoFurniture } from "../furnish";
import { counterReceptacles, fixtureWarnings, footprintOf, newFurnishing } from "../fixtures";
import { electrical, powerLayout } from "../electrical";
import type { BuildingPlan } from "../plan";
import { cabinPlan } from "../templates";

describe("furniture placed by hand", () => {
  it("freezes the automatic layout into pieces with their kinds, inside their rooms", async () => {
    const plan = cabinPlan();
    const items = await autoFurniture(plan);
    const kinds = new Set(items.map((f) => f.kind));
    expect(kinds.has("toilet-procedural")).toBe(true);
    expect(kinds.has("sofa")).toBe(true);
    for (const f of items) {
      const room = plan.rooms.find((r) => r.id === f.room)!;
      const r = footprintOf(f);
      expect(r.x0).toBeGreaterThanOrEqual(room.x - 1e-6);
      expect(r.x1).toBeLessThanOrEqual(room.x + room.w + 1e-6);
      expect(r.y0).toBeGreaterThanOrEqual(room.y - 1e-6);
      expect(r.y1).toBeLessThanOrEqual(room.y + room.d + 1e-6);
    }
    // The automatic layout passes its own checks.
    expect(fixtureWarnings({ ...plan, furniture: items })).toEqual([]);
  });

  it("checks a toilet's side and front room, and pieces that overlap", () => {
    const plan = cabinPlan();
    const bath = plan.rooms.find((r) => r.type === "bath")!;
    const wc = { ...newFurnishing("toilet-procedural", bath, plan), id: "wc" };
    // Hard against the west wall: its centre only 0.21 m from it.
    const tight: BuildingPlan = { ...plan, furniture: [{ ...wc, x: bath.x + 0.1 + 0.21 }] };
    expect(fixtureWarnings(tight).join(" ")).toMatch(/15 in from its centre/);
    const ok: BuildingPlan = { ...plan, furniture: [{ ...wc, x: bath.x + 0.6, y: bath.y + 0.5 }] };
    expect(fixtureWarnings(ok)).toEqual([]);
    const tub = {
      ...newFurnishing("tub-procedural", bath, plan),
      id: "tub",
      x: bath.x + 0.6,
      y: bath.y + 0.5,
    };
    expect(
      fixtureWarnings({
        ...plan,
        furniture: [{ ...wc, x: bath.x + 0.6, y: bath.y + 0.5 }, tub],
      }).join(" "),
    ).toMatch(/overlap/);
  });

  it("counts counter receptacles every 4 ft, ground-fault protected", () => {
    const plan = cabinPlan();
    const kitchen = plan.rooms.find((r) => r.type === "living" || r.type === "kitchen")!;
    const counter = { ...newFurnishing("kitchen_run", kitchen, plan), w: 3.0 };
    const withCounter: BuildingPlan = { ...plan, furniture: [counter] };
    expect(counterReceptacles(withCounter, kitchen.id)).toBe(3); // 3 m = 9.8 ft
    const before = electrical(plan).rooms.find((r) => r.room === kitchen.name)!.receptacles;
    const after = electrical(withCounter).rooms.find((r) => r.room === kitchen.name)!.receptacles;
    expect(after).toBe(before + 3);
    const gfi = powerLayout(withCounter, 0).filter(
      (s) => s.room === kitchen.name && s.kind === "gfci",
    );
    expect(gfi.length).toBeGreaterThanOrEqual(3);
  });
});
