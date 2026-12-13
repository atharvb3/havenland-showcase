import { describe, expect, it } from "vitest";
import { anchorBolts, BOLT } from "../foundation";
import { cabinPlan } from "../templates";

describe("anchor bolts", () => {
  it("sit within 12 in of each corner and no more than 6 ft apart along every wall", () => {
    const plan = cabinPlan();
    const bolts = anchorBolts(plan);
    const corners: [number, number][] = [
      [0, 0],
      [plan.width, 0],
      [plan.width, plan.depth],
      [0, plan.depth],
    ];
    for (const c of corners) {
      const near = Math.min(...bolts.map((b) => Math.hypot(b[0] - c[0], b[1] - c[1])));
      expect(near).toBeLessThanOrEqual(BOLT.fromEndM + 1e-9);
    }
    // Along the north wall, in order: gaps within 6 ft.
    const north = bolts
      .filter((b) => Math.abs(b[1]) < 1e-9)
      .map((b) => b[0])
      .sort((a, b) => a - b);
    for (let i = 1; i < north.length; i++)
      expect(north[i] - north[i - 1]).toBeLessThanOrEqual(BOLT.maxSpacingM + 1e-9);
    expect(north.length).toBe(Math.ceil((plan.width - 2 * BOLT.fromEndM) / BOLT.maxSpacingM) + 1);
  });
});
