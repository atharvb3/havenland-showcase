import { describe, expect, it } from "vitest";
import { entryPoint, wallBoxes } from "../walk";
import { TEMPLATES } from "../../building/templates";

const blocked = (boxes: ReturnType<typeof wallBoxes>, x: number, z: number) =>
  boxes.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);

describe("walking inside", () => {
  it("starts just inside the front door, facing into the room", () => {
    // Cabin: the living room's 6′-0″ glass door is on the south wall, starting 1.6 m from the west.
    const plan = TEMPLATES.cabin();
    const start = entryPoint(plan);
    expect(start.x).toBeCloseTo(1.6 + 1.829 / 2 - plan.width / 2);
    expect(start.z).toBeCloseTo(plan.depth / 2 - 1.2);
    expect(start.yaw).toBe(0); // facing north, into the house
    expect(blocked(wallBoxes(plan), start.x, start.z)).toBe(false);
  });

  it("walls stop you; doorways and the glass door let you through", () => {
    const plan = TEMPLATES.cabin();
    const boxes = wallBoxes(plan);
    const W = plan.width / 2;
    const D = plan.depth / 2;
    // The wall between the living room (x < 5) and the bedroom, away from its door.
    expect(blocked(boxes, 5 - W, 0.3 - D)).toBe(true);
    // The bedroom door in that wall is centred 1.65 m from the north.
    expect(blocked(boxes, 5 - W, 1.65 - D)).toBe(false);
    // The south wall at the glass door (open) and beside it (solid).
    expect(blocked(boxes, 2.5 - W, D)).toBe(false);
    expect(blocked(boxes, 0.5 - W, D)).toBe(true);
    // Windows are solid: the west window.
    expect(blocked(boxes, -W, 2.3 - D)).toBe(true);
  });

  it("every template has a free place to start", () => {
    for (const make of Object.values(TEMPLATES)) {
      const plan = make();
      const s = entryPoint(plan);
      expect(blocked(wallBoxes(plan), s.x, s.z)).toBe(false);
      expect(Math.abs(s.x)).toBeLessThan(plan.width / 2);
      expect(Math.abs(s.z)).toBeLessThan(plan.depth / 2);
    }
  });
});
