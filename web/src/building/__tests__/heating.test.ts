import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { DEFAULT_ASSUMPTIONS, envelope, heatingKwhYear } from "../systems";

/** A 10 x 8 m, 2.7 m tall building with one 2 x 1.5 m window. */
const plan = (exterior = "stucco") => ({
  width: 10,
  depth: 8,
  wall_height: 2.7,
  rooms: [{ type: "living" }],
  openings: [
    { type: "window", width: 2, height: 1.5 },
    { type: "door", width: 0.9, height: 2.1 },
  ],
  materials: { exterior },
});
const block = (p: unknown): Block =>
  ({ id: "a", type: "house", position: [0, 0, 0], rotation_y: 0, scale: 1, plan: p }) as Block;

describe("heating", () => {
  it("adds up walls, glass, ceiling and air", () => {
    const e = envelope([block(plan())], DEFAULT_ASSUMPTIONS);
    expect(e.windowM2).toBe(3);
    expect(e.wallM2).toBeCloseTo(2 * 18 * 2.7 - 3, 9);
    expect(e.ceilingM2).toBe(80);
    expect(e.volumeM3).toBeCloseTo(216, 9);
    const ua = 0.35 * (97.2 - 3) + 0.2 * 80 + 2 * 3 + 0.33 * 0.35 * 216;
    expect(e.ua).toBeCloseTo(ua, 9);
  });

  it("turns degree days into a year's heat", () => {
    const e = { wallM2: 0, windowM2: 0, ceilingM2: 0, volumeM3: 1, ua: 100 };
    // 100 W/K over 1,800 °F-days = 1,000 K-days: 100 × 1,000 × 24 / 1,000 = 2,400 kWh.
    expect(heatingKwhYear(e, 1800)).toBeCloseTo(2400, 6);
  });

  it("leaves greenhouses and glass buildings unheated", () => {
    const sunroom = { ...plan("glass"), rooms: [{ type: "other" }] };
    expect(envelope([block(sunroom)], DEFAULT_ASSUMPTIONS).volumeM3).toBe(0);
  });

  it("heats a glass-walled home, its whole wall as glass", () => {
    const e = envelope([block(plan("glass"))], DEFAULT_ASSUMPTIONS);
    expect(e.volumeM3).toBeCloseTo(216, 9);
    expect(e.wallM2).toBe(0);
    expect(e.windowM2).toBeCloseTo(2 * 18 * 2.7, 9);
    // Far more than the same house in stucco: glass loses heat about six times as fast.
    expect(e.ua).toBeGreaterThan(envelope([block(plan())], DEFAULT_ASSUMPTIONS).ua * 2);
  });
});
