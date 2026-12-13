import { describe, expect, it } from "vitest";
import { bestOf, optionMetrics } from "../options";
import { TEMPLATES } from "../templates";

describe("option metrics", () => {
  it("measures each plan with the shared takeoff and envelope", () => {
    const house = TEMPLATES.house();
    const m = optionMetrics(house);
    expect(m.floorM2).toBeCloseTo(10.2 * 8.2, 6); // gross, to the walls' outside face
    expect(m.bedrooms).toBe(2);
    expect(m.costUsd).toBeGreaterThan(0);
    expect(m.uaWK).toBeGreaterThan(0);
    // South glass: windows and glass doors on the y = depth wall only.
    expect(m.southGlassM2).toBeGreaterThan(0);
    const noSouth = { ...house, openings: house.openings.filter((o) => o.side !== "s") };
    expect(optionMetrics(noSouth).southGlassM2).toBe(0);
  });

  it("names the best option on each measure, and no one on a tie", () => {
    const small = optionMetrics(TEMPLATES.cabin());
    const big = optionMetrics(TEMPLATES.house());
    const best = bestOf([small, big]);
    expect(best.floorM2).toEqual([1]);
    expect(best.costUsd).toEqual([0]);
    expect(best.uaWK).toEqual([0]);
    expect(bestOf([big, big]).floorM2).toEqual([]); // all the same: no one wins
    expect(bestOf([small, big, big]).floorM2).toEqual([1, 2]); // a tie for best: both marked
  });
});
