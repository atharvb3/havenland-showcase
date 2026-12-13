import { describe, expect, it } from "vitest";
import type { Block, MonthNormal } from "../../api/types";
import {
  computeSystems,
  DEFAULT_ASSUMPTIONS,
  heatPumpCopAt,
  homeKwh,
  liftKwh,
  monthlyHeatingCop,
  PUMP_WIRE_TO_WATER,
  RECS_KWH_ALL_HOMES,
  seasonalHeatingCop,
} from "../systems";
import { TEMPLATES } from "../templates";

const block = (type: Block["type"], extra: Partial<Block> = {}): Block => ({
  id: Math.random().toString(36).slice(2),
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  ...extra,
});

describe("household electricity by occupants (EIA RECS 2020, CE2.1)", () => {
  it("uses the table's average for each household size", () => {
    expect(homeKwh(1)).toBe(7_184);
    expect(homeKwh(2)).toBe(10_648);
    expect(homeKwh(4)).toBe(13_072);
    expect(homeKwh(6)).toBe(14_730);
    expect(homeKwh(9)).toBe(14_730); // "6 or more"
    expect(homeKwh(0.5)).toBe(7_184); // never below one person
    expect(homeKwh(1.5)).toBeCloseTo((7_184 + 10_648) / 2);
  });

  it("scales every home with the editable average-home figure", () => {
    const half = { ...DEFAULT_ASSUMPTIONS, homeKwhYear: RECS_KWH_ALL_HOMES / 2 };
    expect(homeKwh(2, half)).toBeCloseTo(10_648 / 2);
  });

  it("a 1-bed cabin isn't counted as a whole average house", () => {
    const s = computeSystems({
      blocks: [
        block("house", { plan: TEMPLATES.house() }),
        block("cabin", { plan: TEMPLATES.cabin() }),
      ],
      precipMmYear: null,
      solarKwhYear: null,
    });
    expect(s.homes).toBe(2);
    const cabin = s.homeLoads.find((h) => h.people === 2)!;
    const house = s.homeLoads.find((h) => h.people === 4)!;
    expect(cabin.kwhYear).toBe(10_648);
    expect(house.kwhYear).toBe(13_072);
    expect(s.demandKwhYear).toBe(10_648 + 13_072);
    // One person a bedroom: the cabin drops to a one-person home.
    const one = computeSystems({
      blocks: [block("cabin", { plan: TEMPLATES.cabin() })],
      precipMmYear: null,
      solarKwhYear: null,
      assumptions: { ...DEFAULT_ASSUMPTIONS, peoplePerBedroom: 1 },
    });
    expect(one.demandKwhYear).toBe(7_184);
  });
});

describe("heat pump COP falls with outdoor temperature (Staffell et al. 2012)", () => {
  it("follows the published air-source fit with a floor-heating supply", () => {
    // 47 °F: sink 25.8 °C, ΔT 17.5 K → 6.81 - 0.121·17.5 + 0.00063·17.5².
    expect(heatPumpCopAt(((47 - 32) * 5) / 9)).toBeCloseTo(4.885, 2);
    // 5 °F (-15 °C): sink 37.5 °C, ΔT 52.5 K.
    expect(heatPumpCopAt(-15)).toBeCloseTo(2.194, 2);
    // Colder is always worse, and never below resistance heat.
    let last = Infinity;
    for (let t = 20; t >= -60; t -= 5) {
      const cop = heatPumpCopAt(t);
      expect(cop).toBeLessThanOrEqual(last);
      expect(cop).toBeGreaterThanOrEqual(1);
      last = cop;
    }
  });

  it("weights a season's COP by each month's heating degree days", () => {
    const m = (month: number, tavg: number | null, hdd: number): MonthNormal => ({
      month,
      tavg_f: tavg,
      precip_in: 1,
      snow_in: null,
      heating_degree_days: hdd,
      cooling_degree_days: 0,
    });
    const cold = [m(1, 5, 1800), m(7, 65, 0)];
    expect(seasonalHeatingCop(cold)).toBeCloseTo(heatPumpCopAt(-15), 6);
    const two = [m(1, 5, 1000), m(4, 41, 1000)];
    const [a, b] = monthlyHeatingCop(two) as number[];
    expect(seasonalHeatingCop(two)).toBeCloseTo(2000 / (1000 / a + 1000 / b), 6);
    // A heating month without a temperature: unknown, not guessed.
    expect(seasonalHeatingCop([m(1, null, 900)])).toBeNull();
    expect(seasonalHeatingCop(null)).toBeNull();
  });
});

describe("well pumping energy", () => {
  it("is the lift's work over the Nebraska criteria's wire-to-water efficiency", () => {
    expect(PUMP_WIRE_TO_WATER).toBeCloseTo(0.66, 2);
    // 276 m³ lifted 70.7 m (232 ft): ρ g h V / η.
    const kwh = liftKwh(276_000, 70.7);
    expect(kwh).toBeCloseTo((276_000 * 9.80665 * 70.7) / 3.6e6 / PUMP_WIRE_TO_WATER, 6);
    expect(kwh).toBeGreaterThan(80);
    expect(kwh).toBeLessThan(81);
    expect(liftKwh(0, 70)).toBe(0);
  });
});
