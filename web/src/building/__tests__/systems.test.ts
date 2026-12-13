import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { computeSystems, DEFAULT_ASSUMPTIONS, roofArea } from "../systems";
import { TANK_LITRES } from "../sizes";
import { TEMPLATES } from "../templates";

const block = (type: Block["type"], extra: Partial<Block> = {}): Block => ({
  id: Math.random().toString(36).slice(2),
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  ...extra,
});

describe("systems sizing", () => {
  it("roof area is the footprint grown by the overhang", () => {
    // House template: 10 x 8 m, 0.5 m overhang → 11 x 9 m.
    expect(roofArea(block("house", { plan: TEMPLATES.house() }))).toBeCloseTo(99);
    expect(roofArea(block("tank"))).toBe(0);
  });

  it("works out water and power for a house, a tank and a solar row", () => {
    const s = computeSystems({
      blocks: [
        block("house", { plan: TEMPLATES.house() }),
        block("tank"),
        block("solar_row", { kw: 4 }),
      ],
      precipMmYear: 318,
      solarKwhYear: 7231,
    });
    expect(s.roofM2).toBeCloseTo(99);
    expect(s.harvestLYear).toBeCloseTo(99 * 318 * 0.8); // 25,185.6 L
    expect(s.bedrooms).toBe(2);
    expect(s.people).toBe(4);
    expect(s.needLYear).toBe(4 * 150 * 365); // 219,000 L
    expect(s.waterCoverage).toBeCloseTo((99 * 318 * 0.8) / 219_000);
    expect(s.storageL).toBeCloseTo(TANK_LITRES);
    expect(s.storageDays).toBeCloseTo(TANK_LITRES / 600);
    expect(s.homes).toBe(1);
    // Four people: the RECS 2020 average for a 4-person household.
    expect(s.demandKwhYear).toBe(13_072);
    expect(s.solarCoverage).toBeCloseTo(7231 / 13_072);
  });

  it("the tank holds what its 3 m x 2.5 m cylinder holds", () => {
    expect(TANK_LITRES).toBeCloseTo(17_671, 0);
  });

  it("unknown rainfall or no solar gives nulls, not guesses", () => {
    const s = computeSystems({
      blocks: [block("cabin", { plan: TEMPLATES.cabin() })],
      precipMmYear: null,
      solarKwhYear: 5000,
    });
    expect(s.harvestLYear).toBeNull();
    expect(s.waterCoverage).toBeNull();
    expect(s.solarKwhYear).toBeNull(); // no solar placed
    expect(s.solarCoverage).toBeNull();
    expect(s.storageDays).toBeNull();
  });

  it("greenhouse floor counts as growing area; assumptions change the sums", () => {
    const s = computeSystems({
      blocks: [block("greenhouse", { plan: TEMPLATES.greenhouse() })],
      precipMmYear: 600,
      solarKwhYear: null,
      assumptions: { ...DEFAULT_ASSUMPTIONS, runoff: 0.5 },
    });
    expect(s.growingM2).toBeCloseTo(32); // 8 x 4 m
    expect(s.people).toBe(0);
    expect(s.harvestLYear).toBeCloseTo(
      roofArea(block("x" as never, { plan: TEMPLATES.greenhouse() })) * 600 * 0.5,
    );
  });
});
